import { afterEach, beforeEach, describe, expect, test } from "bun:test"
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { generateVideo, parseVideoLine } from "../src/domain/video-command"
import { mediaMessage, runMedia } from "../src/core/media"
import { PROVIDERS, kindOf } from "../src/core/providers"
import { optionsForModel, videoOverrides } from "../src/core/media-settings"

const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==", "base64")
const MP4 = Buffer.from("....ftypisom fake video bytes")
const temp = () => fs.mkdtempSync(path.join(os.tmpdir(), "cg-video-"))

type Seen = { url: string; method: string; headers: Record<string, string>; body?: any }
let seen: Seen[] = []
let answer: (call: Seen) => Response
const realFetch = globalThis.fetch
const saved = { xai: process.env.XAI_API_KEY, google: process.env.GOOGLE_API_KEY }

beforeEach(() => {
  seen = []
  process.env.XAI_API_KEY = "test-xai-key"
  process.env.GOOGLE_API_KEY = "test-google-key"
  globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input instanceof Request ? input.url : input)
    const headers = Object.fromEntries(new Headers(init?.headers).entries())
    const call: Seen = { url, method: init?.method ?? "GET", headers, body: typeof init?.body === "string" ? JSON.parse(init.body) : undefined }
    seen.push(call)
    return answer(call)
  }) as typeof fetch
})
afterEach(() => {
  globalThis.fetch = realFetch
  process.env.XAI_API_KEY = saved.xai
  process.env.GOOGLE_API_KEY = saved.google
  if (saved.xai === undefined) delete process.env.XAI_API_KEY
  if (saved.google === undefined) delete process.env.GOOGLE_API_KEY
})
const json = (value: unknown, status = 200) => new Response(JSON.stringify(value), { status, headers: { "content-type": "application/json" } })

describe("the video models", () => {
  test("are in the list as video, and each takes its provider's settings", () => {
    for (const [provider, id] of [["xai", "grok-imagine-video-1.5-lite"], ["xai", "grok-imagine-video-1.5"], ["xai", "grok-imagine-video"], ["google", "gemini-omni-1.2-flash"]]) {
      const model = PROVIDERS[provider]!.models.find((each) => each.id === id)!
      expect([id, kindOf(model)]).toEqual([id, "video"])
    }
    expect(optionsForModel("xai", "grok-imagine-video-1.5-lite").map((o) => o.id)).toEqual(["video.duration", "video.aspect", "video.resolution", "video.sound"])
    expect(optionsForModel("google", "gemini-omni-1.2-flash").map((o) => o.id)).toEqual(["video.duration", "video.aspect", "video.quality"])
    // Resolution is read from the provider's own option.
    const settings = { "google/gemini-omni-1.2-flash:video.quality": "4k", "google/gemini-omni-1.2-flash:video.duration": "5" }
    expect(videoOverrides(settings, { provider: "google", model: "gemini-omni-1.2-flash" })).toEqual({ seconds: 5, resolution: "4k" })
    expect(videoOverrides({}, { provider: "xai", model: "grok-imagine-video-1.5-lite" })).toEqual({})
  })

  test("the line's flags are read and the rest is the prompt", () => {
    expect(parseVideoLine('/video a boat --seconds 5 --aspect 9:16 --image "my pic.png" --silent')).toEqual({
      prompt: "a boat", images: ["my pic.png"], lastImage: false, seconds: 5, aspect: "9:16", silent: true, dryRun: false,
    })
    expect(parseVideoLine("a boat --duration=4s --resolution 720P --last-image --dry-run")).toMatchObject({ prompt: "a boat", seconds: 4, resolution: "720p", lastImage: true, dryRun: true })
  })
})

describe("nothing is sent when it cannot work", () => {
  const nothingSent = () => expect(seen).toEqual([])
  test("no video model selected", async () => {
    expect((await generateVideo({ line: "a boat", cwd: temp(), provider: "openai", model: "gpt-5.6" })).message).toMatch(/Select a video model/)
    nothingSent()
  })
  test("a length the provider does not make", async () => {
    const result = await generateVideo({ line: "a boat --seconds 20", cwd: temp(), provider: "xai", model: "grok-imagine-video-1.5-lite" })
    expect(result.message).toBe("grok-imagine-video-1.5-lite makes 1 to 15 whole seconds; 20 is not one of them. Nothing was sent.")
    expect((await generateVideo({ line: "a boat --seconds 2", cwd: temp(), provider: "google", model: "gemini-omni-1.2-flash" })).message).toMatch(/3 to 15/)
    nothingSent()
  })
  test("a shape or resolution it does not take", async () => {
    expect((await generateVideo({ line: "a boat --aspect 4:3", cwd: temp(), provider: "google", model: "gemini-omni-1.2-flash" })).message).toMatch(/16:9, 9:16; not 4:3/)
    expect((await generateVideo({ line: "a boat --resolution 4k", cwd: temp(), provider: "xai", model: "grok-imagine-video-1.5" })).message).toMatch(/not 4k/)
    nothingSent()
  })
  test("no key", async () => {
    delete process.env.XAI_API_KEY
    expect((await generateVideo({ line: "a boat", cwd: temp(), provider: "xai", model: "grok-imagine-video-1.5-lite" })).message).toBe("No xAI key. Connect one with /connect xai, or set XAI_API_KEY. Nothing was sent.")
    nothingSent()
  })
  test("--last-image with no picture made here", async () => {
    expect((await generateVideo({ line: "make it move --last-image", cwd: temp(), provider: "xai", model: "grok-imagine-video-1.5-lite" })).message).toMatch(/No picture has been made here yet/)
    nothingSent()
  })
  test("a dry run says the length and roughly the price", async () => {
    const result = await generateVideo({ line: "a boat --seconds 5 --dry-run", cwd: temp(), provider: "xai", model: "grok-imagine-video-1.5" })
    expect(result.ok).toBe(true)
    expect(result.message).toMatch(/would make 5 s with xai\/grok-imagine-video-1\.5 \(about \$0\.40\) and save to codegoblin-output[\\/]videos[\\/].*-a-boat\.mp4\. Nothing was sent\./)
    nothingSent()
  })
})

describe("xAI", () => {
  test("starts a job, waits for it, downloads the file without the key, and reports the billed cost", async () => {
    let polls = 0
    answer = (call) => {
      if (call.url === "https://api.x.ai/v1/videos/generations") return json({ request_id: "req-1" })
      if (call.url === "https://api.x.ai/v1/videos/req-1") {
        return ++polls < 2 ? json({ status: "pending", progress: 40 }) : json({ status: "done", video: { url: "https://vidgen.x.ai/out/a.mp4", duration: 5 }, usage: { cost_in_usd_ticks: 1_000_000_000 } })
      }
      if (call.url === "https://vidgen.x.ai/out/a.mp4") return new Response(MP4)
      return new Response("unexpected", { status: 500 })
    }
    const root = temp()
    fs.writeFileSync(path.join(root, "cat.png"), PNG)
    const result = await generateVideo({ line: "/video the cat walks --seconds 5 --image cat.png --silent", cwd: root, provider: "xai", model: "grok-imagine-video-1.5-lite", aspect: "9:16", pollMs: 1 })
    expect(result).toMatchObject({ ok: true, provider: "xai", model: "grok-imagine-video-1.5-lite", seconds: 5, cost: 0.1 })
    expect(fs.readFileSync(path.join(root, result.output!))).toEqual(MP4)
    const [create] = seen
    expect(create!.headers.authorization).toBe("Bearer test-xai-key")
    // A picture brings its own shape, so the ratio from settings is not sent with it.
    expect(create!.body).toEqual({ model: "grok-imagine-video-1.5-lite", prompt: "the cat walks", duration: 5, generate_audio: false, image: { url: "data:image/png;base64," + PNG.toString("base64") } })
    expect(seen.find((call) => call.url.startsWith("https://vidgen.x.ai"))!.headers.authorization).toBeUndefined()
  })

  test("sends only what was chosen", async () => {
    answer = (call) => call.url.endsWith("/generations") ? json({ request_id: "r" }) : call.url.endsWith("/videos/r") ? json({ status: "done", video: { url: "https://vidgen.x.ai/b.mp4" } }) : new Response(MP4)
    await generateVideo({ line: "a boat", cwd: temp(), provider: "xai", model: "grok-imagine-video-1.5-lite", pollMs: 1 })
    expect(seen[0]!.body).toEqual({ model: "grok-imagine-video-1.5-lite", prompt: "a boat" })
  })

  test("a video held back by moderation, and a failed one, say so", async () => {
    answer = (call) => call.url.endsWith("/generations") ? json({ request_id: "r" }) : json({ status: "done", video: { url: "", respect_moderation: false } })
    expect((await generateVideo({ line: "a boat", cwd: temp(), provider: "xai", model: "grok-imagine-video", pollMs: 1 })).message).toMatch(/held it back under its moderation rules/)
    answer = (call) => call.url.endsWith("/generations") ? json({ request_id: "r" }) : json({ status: "failed", error: { code: "invalid_argument", message: "prompt too long" } })
    expect((await generateVideo({ line: "a boat", cwd: temp(), provider: "xai", model: "grok-imagine-video", pollMs: 1 })).message).toBe("xAI could not make the video: prompt too long")
    answer = () => json({ error: "Incorrect API key provided" }, 401)
    expect((await generateVideo({ line: "a boat", cwd: temp(), provider: "xai", model: "grok-imagine-video", pollMs: 1 })).message).toBe("xAI refused the video (401): Incorrect API key provided")
  })
})

describe("Google Omni", () => {
  test("one interaction; a file on Google's API is downloaded with the key", async () => {
    answer = (call) => {
      if (call.url === "https://generativelanguage.googleapis.com/v1beta/interactions") {
        return json({ id: "v1_x", status: "completed", steps: [{ type: "user_input" }, { type: "model_output", content: [{ type: "video", mime_type: "video/mp4", uri: "https://generativelanguage.googleapis.com/v1beta/files/abc123" }] }] })
      }
      if (call.url === "https://generativelanguage.googleapis.com/v1beta/files/abc123:download?alt=media") return new Response(MP4)
      return new Response("unexpected " + call.url, { status: 500 })
    }
    const root = temp()
    const result = await generateVideo({ line: "a boat", cwd: root, provider: "google", model: "gemini-omni-1.2-flash", seconds: 5, resolution: "1080p" })
    expect(result).toMatchObject({ ok: true, seconds: 5, cost: 0.35 })
    expect(fs.readFileSync(path.join(root, result.output!))).toEqual(MP4)
    expect(seen[0]!.headers["x-goog-api-key"]).toBe("test-google-key")
    expect(seen[0]!.url).not.toContain("key=")
    expect(seen[0]!.body).toEqual({ model: "gemini-omni-1.2-flash", input: [{ type: "text", text: "a boat" }], response_format: { type: "video", delivery: "uri", resolution: "1080p", duration: "5s" } })
    expect(seen[1]!.headers["x-goog-api-key"]).toBe("test-google-key")
  })

  test("a picture goes first, an inline answer is decoded, and an early answer is polled", async () => {
    let polled = 0
    answer = (call) => {
      if (call.method === "POST") return json({ id: "v1_y", status: "in_progress" })
      polled++
      return json({ id: "v1_y", status: "completed", steps: [{ type: "model_output", content: [{ type: "video", data: MP4.toString("base64") }] }] })
    }
    const root = temp()
    fs.writeFileSync(path.join(root, "cat.png"), PNG)
    const result = await generateVideo({ line: "make it walk --image cat.png", cwd: root, provider: "google", model: "gemini-omni-1.2-flash", pollMs: 1 })
    expect(result.ok).toBe(true)
    expect(polled).toBe(1)
    expect(seen[1]!.url).toBe("https://generativelanguage.googleapis.com/v1beta/interactions/v1_y")
    expect(seen[0]!.body.input).toEqual([{ type: "image", data: PNG.toString("base64"), mime_type: "image/png" }, { type: "text", text: "make it walk" }])
    expect(fs.readFileSync(path.join(root, result.output!))).toEqual(MP4)
  })

  // A finished interaction with no video (Omni's safety filter) was asked about every 10 s for 15 minutes.
  test("finished without a video is said at once, by both providers", async () => {
    let polls = 0
    answer = (call) => {
      if (call.method === "POST") return json({ id: "v1_z", status: "in_progress" })
      polls++
      return json({ id: "v1_z", status: "completed", steps: [{ type: "model_output", content: [{ type: "text", text: "I can't make that." }] }] })
    }
    const google = await generateVideo({ line: "a boat", cwd: temp(), provider: "google", model: "gemini-omni-1.2-flash", pollMs: 1 })
    expect(google.message).toMatch(/^Google finished without a video \(completed\)/)
    expect(polls).toBe(1)
    polls = 0
    answer = (call) => { if (call.url.endsWith("/generations")) return json({ request_id: "r" }); polls++; return json({ status: "blocked" }) }
    const xai = await generateVideo({ line: "a boat", cwd: temp(), provider: "xai", model: "grok-imagine-video", pollMs: 1 })
    expect(xai.message).toMatch(/^xAI finished without a video \(blocked\)/)
    expect(polls).toBe(1)
  })

  test("a video on any other host is fetched without the key", async () => {
    answer = (call) => call.method === "POST"
      ? json({ status: "completed", steps: [{ type: "model_output", content: [{ type: "video", uri: "https://storage.example.com/v.mp4" }] }] })
      : new Response(MP4)
    await generateVideo({ line: "a boat", cwd: temp(), provider: "google", model: "gemini-omni-1.2-flash" })
    expect(seen[1]!.url).toBe("https://storage.example.com/v.mp4")
    expect(seen[1]!.headers["x-goog-api-key"]).toBeUndefined()
  })
})

describe("in the conversation", () => {
  test("/video runs through the shared media path and is kept as a message", async () => {
    answer = (call) => call.url.endsWith("/generations") ? json({ request_id: "r" }) : call.url.endsWith("/videos/r") ? json({ status: "done", video: { url: "https://vidgen.x.ai/c.mp4", duration: 8 } }) : new Response(MP4)
    const root = temp()
    // The shared runner's default poll is 5 s; the first poll here is already done.
    const result = await runMedia("video", "/video a boat", root, { provider: "xai", model: "grok-imagine-video-1.5-lite" })
    expect(result.ok).toBe(true)
    expect(result.output).toMatch(/^codegoblin-output[\\/]videos[\\/].+\.mp4$/)
    const message = mediaMessage("video", "/video a boat", result)!
    expect(message.media).toEqual({ kind: "video", output: result.output!, model: "grok-imagine-video-1.5-lite" })
    expect(message.content).toContain("I generated a video myself with xai/grok-imagine-video-1.5-lite")
    expect(message.content).toContain(result.output!)
    expect(mediaMessage("video", "/video a boat", { ok: false, message: "no" })).toBeUndefined()
    expect(mediaMessage("video", "/video a boat --dry-run", { ...result, dryRun: true })).toBeUndefined()
  })
})

// /video started by mistake: Esc said "stopped" while the wait went on for up to 15 minutes and the result
// arrived later anyway.
test("stopping a video ends the wait at once and says what stopping does", async () => {
  const { runMedia } = await import("../src/core/media")
  answer = (call) => call.url.endsWith("/generations") ? json({ request_id: "r" }) : json({ status: "pending" })
  const stop = new AbortController()
  const began = Date.now()
  setTimeout(() => stop.abort(), 200)
  const result = await runMedia("video", "/video a boat", temp(), { provider: "xai", model: "grok-imagine-video" }, {}, stop.signal)
  expect(Date.now() - began).toBeLessThan(5000)
  expect(result.ok).toBe(false)
  expect(result.message).toMatch(/^stopped waiting for it - the provider may still finish/)
})

// Esc during /image said "stopped" and the picture was added a few seconds later anyway.
test("stopping any generation ends the wait, and a result that comes later is not used", async () => {
  const { runMedia } = await import("../src/core/media")
  process.env.OPENAI_API_KEY = process.env.OPENAI_API_KEY ?? "test-openai-key"
  answer = () => new Promise<Response>(() => {}) as unknown as Response
  const stop = new AbortController()
  setTimeout(() => stop.abort(), 100)
  const began = Date.now()
  const result = await runMedia("image", "/image a boat", temp(), { provider: "openai", model: "gpt-image-1-mini" }, {}, stop.signal)
  expect(Date.now() - began).toBeLessThan(3000)
  expect(result.message).toMatch(/^stopped waiting for it/)
})
