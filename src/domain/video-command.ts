import fs from "node:fs/promises"
import path from "node:path"
import { apiKey } from "../core/auth"
import { lastGeneratedImage, normalizeInputImages, tokenize } from "./image-command"

/**
 * Video: a prompt, or a picture and a prompt, becomes an .mp4 in codegoblin-output/videos.
 *
 * Two providers, because those are the two whose video APIs are open as of 2026-11:
 * - xAI Grok Imagine Video: start a job, poll it, download a temporary URL (docs.x.ai, videos reference).
 * - Google Gemini Omni 1.2 Flash, which replaced Veo 3.1's previews when they closed on 2026-10-22: one
 *   long POST to /v1beta/interactions that answers with the video (aistudio.google.com/docs/omni).
 * OpenAI's Sora 2 API closed on 2026-09-24, so it is not here.
 *
 * Video is paid by the second and costs far more than a picture, so the length used, and roughly what it
 * cost, are said every time.
 */

export type VideoProvider = "xai" | "google"

export type VideoRequest = {
  /** The whole line, `/video` and flags included, or a plain prompt. */
  line: string
  cwd: string
  provider?: string
  model?: string
  /** From the model's settings; a flag on the line wins. */
  seconds?: number
  aspect?: string
  resolution?: string
  sound?: boolean
  /** Between polls. Tests shorten it. */
  pollMs?: number
  signal?: AbortSignal
}

export type VideoResult = {
  ok: boolean
  message: string
  output?: string
  model?: string
  provider?: string
  cost?: number
  seconds?: number
}

export const VIDEO_DIR = "codegoblin-output/videos"

/** Dollars a second, from the providers' price lists (xAI 2026-11; Omni's as reported at launch). */
const PER_SECOND: Record<string, number> = {
  "grok-imagine-video-1.5-lite": 0.02,
  "grok-imagine-video-1.5": 0.08,
  "grok-imagine-video": 0.05,
  "gemini-omni-1.2-flash": 0.07,
}
const DEFAULT_SECONDS: Record<VideoProvider, number> = { xai: 8, google: 10 }
const LIMITS: Record<VideoProvider, [number, number]> = { xai: [1, 15], google: [3, 15] }
const ASPECTS: Record<VideoProvider, string[]> = {
  xai: ["1:1", "16:9", "9:16", "4:3", "3:4", "3:2", "2:3", "21:9", "5:2"],
  google: ["16:9", "9:16"],
}
const RESOLUTIONS: Record<VideoProvider, string[]> = { xai: ["480p", "720p", "1080p"], google: ["360p", "720p", "1080p", "4k"] }
/** How long a video may take before we stop waiting; a 15 s 4K clip can take several minutes. */
const WAIT_MS = 15 * 60_000
const XAI = "https://api.x.ai/v1"
const GOOGLE = "https://generativelanguage.googleapis.com/v1beta"

export const VIDEO_MODEL_HINT =
  "Select a video model with /model first, such as xai/grok-imagine-video-1.5-lite or google/gemini-omni-1.2-flash. Nothing was sent."

export function videoProviderFor(provider?: string, model?: string): VideoProvider | undefined {
  if (provider === "xai" && /video/i.test(model ?? "")) return "xai"
  if (provider === "google" && /omni/i.test(model ?? "")) return "google"
  return undefined
}

type Parsed = {
  prompt: string
  images: string[]
  lastImage: boolean
  seconds?: number
  aspect?: string
  resolution?: string
  silent: boolean
  dryRun: boolean
}

export function parseVideoLine(line: string): Parsed {
  const trimmed = line.trim()
  const body = /^\/video\b/i.test(trimmed) ? trimmed.slice(6) : trimmed
  const tokens = tokenize(body)
  const parsed: Parsed = { prompt: "", images: [], lastImage: false, silent: false, dryRun: false }
  const rest: string[] = []
  for (let i = 0; i < tokens.length; i++) {
    const token = tokens[i]!
    const value = (name: string) => (token === name ? tokens[++i] : token.startsWith(name + "=") ? token.slice(name.length + 1) : undefined)
    const image = value("--image") ?? value("--input")
    if (image !== undefined) { if (image) parsed.images.push(image); continue }
    const seconds = value("--seconds") ?? value("--duration")
    if (seconds !== undefined) { parsed.seconds = Number(String(seconds).replace(/s$/i, "")); continue }
    const aspect = value("--aspect")
    if (aspect !== undefined) { parsed.aspect = aspect; continue }
    const resolution = value("--resolution")
    if (resolution !== undefined) { parsed.resolution = resolution.toLowerCase(); continue }
    if (token === "--last" || token === "--last-image") { parsed.lastImage = true; continue }
    if (token === "--silent" || token === "--no-sound") { parsed.silent = true; continue }
    if (token === "--dry-run") { parsed.dryRun = true; continue }
    rest.push(token)
  }
  parsed.prompt = rest.join(" ").trim()
  return parsed
}

function keyFor(provider: VideoProvider): string | undefined {
  if (provider === "google") return apiKey("google") || process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY || undefined
  return apiKey("xai") || undefined
}

const fail = (message: string, extra: Partial<VideoResult> = {}): VideoResult => ({ ok: false, message, ...extra })

/** The provider's own words for an error, when it gave any. */
async function said(response: Response): Promise<string> {
  const text = await response.text().catch(() => "")
  try {
    const json = JSON.parse(text) as { error?: { message?: string } | string; message?: string }
    const message = typeof json.error === "string" ? json.error : json.error?.message ?? json.message
    if (message) return message.slice(0, 400)
  } catch {}
  return text.slice(0, 200)
}

function slug(prompt: string) {
  return prompt.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 40) || "video"
}

const pause = (ms: number, signal?: AbortSignal) =>
  new Promise<void>((resolve, reject) => {
    const stop = () => { clearTimeout(timer); reject(signal?.reason ?? new Error("stopped")) }
    const timer = setTimeout(() => { signal?.removeEventListener("abort", stop); resolve() }, ms)
    signal?.addEventListener("abort", stop, { once: true })
  })

export async function generateVideo(request: VideoRequest): Promise<VideoResult> {
  const provider = videoProviderFor(request.provider, request.model)
  if (!provider || !request.model) return fail(VIDEO_MODEL_HINT)
  const model = request.model
  const root = path.resolve(request.cwd)
  const parsed = parseVideoLine(request.line)
  if (!parsed.prompt && !parsed.images.length && !parsed.lastImage) return fail("say what to film: /video a paper boat on a rainy street")

  // A flag on the line wins over the model's settings, which win over the provider's default.
  const seconds = parsed.seconds ?? request.seconds
  const [low, high] = LIMITS[provider]
  if (seconds !== undefined && !(Number.isInteger(seconds) && seconds >= low && seconds <= high)) {
    return fail(`${model} makes ${low} to ${high} whole seconds; ${seconds} is not one of them. Nothing was sent.`)
  }
  const aspect = parsed.aspect ?? request.aspect
  if (aspect && !ASPECTS[provider].includes(aspect)) return fail(`${model} takes the shapes ${ASPECTS[provider].join(", ")}; not ${aspect}. Nothing was sent.`)
  const resolution = parsed.resolution ?? request.resolution
  if (resolution && !RESOLUTIONS[provider].includes(resolution)) return fail(`${model} makes ${RESOLUTIONS[provider].join(", ")}; not ${resolution}. Nothing was sent.`)
  const sound = parsed.silent ? false : request.sound

  // A picture to animate: one named on the line, or the last one made here.
  const named = [...parsed.images]
  if (parsed.lastImage) {
    const last = await lastGeneratedImage(root)
    if (!last) return fail("No picture has been made here yet for --last-image. Make one with an image model, or name one with --image <path>. Nothing was sent.")
    named.push(last.path)
  }
  let images: { data: string; dataUrl: string; mime: string }[]
  try {
    images = (await normalizeInputImages(root, named.slice(0, 1).map((each) => ({ path: each })))).slice(0, 1)
  } catch (error) {
    return fail((error instanceof Error ? error.message : "could not read the picture") + " Nothing was sent.")
  }
  if (named.length && !images.length) return fail(`${named[0]} is not a picture that can be animated. Nothing was sent.`)

  const length = seconds ?? DEFAULT_SECONDS[provider]
  const estimate = Math.round(length * (PER_SECOND[model] ?? 0) * 10000) / 10000
  const output = path.join(root, VIDEO_DIR, `${new Date().toISOString().replace(/[:.]/g, "-")}-${slug(parsed.prompt)}.mp4`)
  const shown = path.relative(root, output)
  const about = estimate ? ` (about $${estimate.toFixed(2)})` : ""

  if (parsed.dryRun) {
    return { ok: true, model, provider, seconds: length, output: shown,
      message: `Video dry run OK. CodeGoblin would make ${length} s with ${provider}/${model}${images.length ? " from 1 picture" : ""}${about} and save to ${shown}. Nothing was sent.` }
  }

  const key = keyFor(provider)
  if (!key) {
    return fail(provider === "xai"
      ? "No xAI key. Connect one with /connect xai, or set XAI_API_KEY. Nothing was sent."
      : "No Google key. Connect one with /connect google, or set GEMINI_API_KEY. Nothing was sent.", { model, provider })
  }

  const made = provider === "xai"
    ? await viaXai({ key, model, prompt: parsed.prompt, seconds, aspect, resolution, sound, image: images[0], pollMs: request.pollMs ?? 5000, signal: request.signal })
    : await viaGoogle({ key, model, prompt: parsed.prompt, seconds, aspect, resolution, image: images[0], pollMs: request.pollMs ?? 10_000, signal: request.signal })
  if (!made.ok) return { ...made, model, provider }

  await fs.mkdir(path.dirname(output), { recursive: true })
  await fs.writeFile(output, made.bytes)
  const cost = made.cost ?? estimate
  const finalSeconds = made.seconds ?? length
  return {
    ok: true, model, provider, output: shown, cost, seconds: finalSeconds,
    message: `Saved a ${finalSeconds} s video to ${shown} (${provider}/${model}${cost ? `, $${cost.toFixed(2)}` : ""}).`,
  }
}

type Made = { ok: true; bytes: Uint8Array; cost?: number; seconds?: number } | { ok: false; message: string }

async function viaXai(input: {
  key: string; model: string; prompt: string; seconds?: number; aspect?: string; resolution?: string; sound?: boolean
  image?: { dataUrl: string }; pollMs: number; signal?: AbortSignal
}): Promise<Made> {
  const headers = { authorization: `Bearer ${input.key}`, "content-type": "application/json" }
  const created = await fetch(`${XAI}/videos/generations`, {
    method: "POST",
    headers,
    signal: input.signal,
    body: JSON.stringify({
      model: input.model,
      ...(input.prompt ? { prompt: input.prompt } : {}),
      ...(input.seconds !== undefined ? { duration: input.seconds } : {}),
      // A picture brings its own shape; xAI ignores a ratio sent with one.
      ...(input.aspect && !input.image ? { aspect_ratio: input.aspect } : {}),
      ...(input.resolution ? { resolution: input.resolution } : {}),
      ...(input.sound === false ? { generate_audio: false } : {}),
      ...(input.image ? { image: { url: input.image.dataUrl } } : {}),
    }),
  })
  if (!created.ok) return { ok: false, message: `xAI refused the video (${created.status}): ${await said(created)}` }
  const id = ((await created.json()) as { request_id?: string }).request_id
  if (!id) return { ok: false, message: "xAI did not return a request id for the video." }

  const deadline = Date.now() + WAIT_MS
  while (Date.now() < deadline) {
    const polled = await fetch(`${XAI}/videos/${encodeURIComponent(id)}`, { headers, signal: input.signal })
    if (!polled.ok) return { ok: false, message: `xAI could not say how the video is going (${polled.status}): ${await said(polled)}` }
    const state = (await polled.json()) as {
      status?: string
      video?: { url?: string; duration?: number; respect_moderation?: boolean }
      error?: { message?: string; code?: string }
      usage?: { cost_in_usd_ticks?: number }
    }
    if (state.status === "done") {
      if (!state.video?.url) return { ok: false, message: "xAI made the video but held it back under its moderation rules, so there is nothing to download." }
      // A temporary public URL on xAI's own host: no key goes with it.
      const file = await fetch(state.video.url, { signal: input.signal })
      if (!file.ok) return { ok: false, message: `The finished video could not be downloaded (${file.status}).` }
      const ticks = state.usage?.cost_in_usd_ticks
      return {
        ok: true,
        bytes: new Uint8Array(await file.arrayBuffer()),
        ...(typeof ticks === "number" ? { cost: ticks / 1e10 } : {}),
        ...(typeof state.video.duration === "number" ? { seconds: state.video.duration } : {}),
      }
    }
    if (state.status === "failed" || state.status === "expired") {
      return { ok: false, message: `xAI could not make the video: ${state.error?.message ?? state.error?.code ?? state.status}` }
    }
    // Any other finished state is an answer too: it was waited on for the whole fifteen minutes before.
    if (!stillWorking(state.status)) {
      return { ok: false, message: `xAI finished without a video (${state.status})${state.error?.message ? ": " + state.error.message : ""}.` }
    }
    await pause(input.pollMs, input.signal)
  }
  return { ok: false, message: `xAI's video was not ready after ${WAIT_MS / 60_000} minutes; request ${id}.` }
}

/** A job still being worked on. Anything else - completed, blocked, whatever a provider adds - is an answer. */
const stillWorking = (status: string | undefined) => !status || /pending|queued|progress|processing|running|started|created|waiting/i.test(status)

type Part = { type?: string; data?: string; uri?: string; mime_type?: string }

/** The video part of an interaction, wherever in its steps it is. */
function videoPart(value: unknown, depth = 0): Part | undefined {
  if (!value || typeof value !== "object" || depth > 6) return undefined
  const part = value as Part
  if (part.type === "video" && (part.data || part.uri)) return part
  for (const child of Array.isArray(value) ? value : Object.values(value)) {
    const found = videoPart(child, depth + 1)
    if (found) return found
  }
  return undefined
}

async function viaGoogle(input: {
  key: string; model: string; prompt: string; seconds?: number; aspect?: string; resolution?: string
  image?: { data: string; mime: string }; pollMs: number; signal?: AbortSignal
}): Promise<Made> {
  const headers = { "x-goog-api-key": input.key, "content-type": "application/json" }
  const signal = input.signal ? AbortSignal.any([input.signal, AbortSignal.timeout(WAIT_MS)]) : AbortSignal.timeout(WAIT_MS)
  const created = await fetch(`${GOOGLE}/interactions`, {
    method: "POST",
    headers,
    signal,
    body: JSON.stringify({
      model: input.model,
      input: [
        ...(input.image ? [{ type: "image", data: input.image.data, mime_type: input.image.mime }] : []),
        ...(input.prompt ? [{ type: "text", text: input.prompt }] : []),
      ],
      response_format: {
        type: "video",
        // Inline answers stop at 4 MB, which a long clip passes.
        delivery: "uri",
        ...(input.aspect ? { aspect_ratio: input.aspect } : {}),
        ...(input.resolution ? { resolution: input.resolution } : {}),
        ...(input.seconds !== undefined ? { duration: `${input.seconds}s` } : {}),
      },
    }),
  })
  if (!created.ok) return { ok: false, message: `Google refused the video (${created.status}): ${await said(created)}` }
  let interaction = (await created.json()) as { id?: string; status?: string; error?: { message?: string } }
  const deadline = Date.now() + WAIT_MS
  // Documented as one call that answers when the video is done; polled anyway if it answers early.
  while (!videoPart(interaction)) {
    if (interaction.status === "failed" || interaction.status === "cancelled") return { ok: false, message: `Google could not make the video (${interaction.status}).` }
    if (!interaction.id || Date.now() > deadline) return { ok: false, message: "Google answered without a video." }
    // Finished with no video (a safety block, an empty answer): said now, not after fifteen minutes of asking.
    if (!stillWorking(interaction.status)) return { ok: false, message: `Google finished without a video (${interaction.status})${interaction.error?.message ? ": " + interaction.error.message : ""}.` }
    await pause(input.pollMs, input.signal)
    const polled = await fetch(`${GOOGLE}/interactions/${encodeURIComponent(interaction.id)}`, { headers, signal })
    if (!polled.ok) return { ok: false, message: `Google could not say how the video is going (${polled.status}): ${await said(polled)}` }
    interaction = await polled.json()
  }
  const part = videoPart(interaction)!
  if (part.data) return { ok: true, bytes: new Uint8Array(Buffer.from(part.data, "base64")) }

  // The key goes only to Google's own API host; any other address is fetched without it.
  const uri = new URL(part.uri!)
  const file = uri.hostname === "generativelanguage.googleapis.com"
    ? await fetch(/\/files\/[^/:]+$/.test(uri.pathname) ? `${uri.origin}${uri.pathname}:download?alt=media` : uri.href, { headers: { "x-goog-api-key": input.key }, signal })
    : await fetch(uri.href, { signal })
  if (!file.ok) return { ok: false, message: `The finished video could not be downloaded (${file.status}).` }
  return { ok: true, bytes: new Uint8Array(await file.arrayBuffer()) }
}
