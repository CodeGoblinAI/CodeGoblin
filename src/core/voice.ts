import fs from "node:fs"
import { replaceFileSync } from "../platform/replace-file"
import os from "node:os"
import path from "node:path"
import { createHash } from "node:crypto"
import { workerCommand } from "../platform/self"
import { Global } from "../platform/paths"
import { downloadModel, cancelDownload, type CatalogEntry, type Progress } from "./local-downloads"
import { withCommas } from "./grammar"
import { engineBytes, engineEntry, engineFetchable, installEngine } from "./voice-engine"
import { amount, freeMemory, memoryExit, memoryTight, OUT_OF_MEMORY, TIGHT } from "./machine"

/**
 * Voice input: speech turned into text on this machine, for the prompt box.
 *
 * SenseVoice Small through sherpa-onnx, on the CPU: no Python, no account, and the recording never leaves
 * the computer. The approach is DeepSeek Harness's (its experimental voice bundle); the pieces here are ours:
 * the model is pinned to an exact revision, size and SHA-256 like the local chat models, and recognition runs
 * in its own process so loading a 230 MB model never freezes the terminal.
 *
 * The text goes into the prompt box to be read before it is sent.
 */
const REPO = "csukuangfj/sherpa-onnx-sense-voice-zh-en-ja-ko-yue-2024-07-17"
const REVISION = "2365baeacb507f821a0c8120fcee3d484dba7a07"
export const VOICE_ASSETS: CatalogEntry[] = [
  { id: "voice-tokens", label: "speech model vocabulary", repo: REPO, revision: REVISION, file: "tokens.txt", bytes: 315_894,
    sha256: "f449eb28dc567533d7fa59be34e2abca8784f771850c78a47fb731a31429a1dc", about: "tokens" },
  { id: "voice-model", label: "speech model (SenseVoice Small)", repo: REPO, revision: REVISION, file: "model.int8.onnx", bytes: 239_233_841,
    sha256: "c71f0ce00bec95b07744e116345e33d8cbbe08cef896382cf907bf4b51a2cd51", about: "recognition weights" },
]
export const VOICE_BYTES = VOICE_ASSETS.reduce((sum, asset) => sum + asset.bytes, 0)
/** Languages the model takes a hint for; "auto" lets it tell. */
export const VOICE_LANGUAGES = ["auto", "en", "zh", "yue", "ja", "ko"] as const
/** What to tell someone before they download, in plain numbers. */
export const VOICE_NEEDS = {
  /** The model, plus the engine when this copy has to fetch that too (the built program, the first time). */
  get download() { return engineEntry() ? "229 MB" : "about 240 MB" },
  disk: "about 250 MB", memory: "about 0.5 GB while it is listening and for a few minutes after (less long when memory is short)", time: "a few minutes (about four on a typical connection)" }

/** Where the model is kept. CG_VOICE_MODEL_DIR points at an existing copy instead (it is not verified). */
export const voiceDir = () => process.env.CG_VOICE_MODEL_DIR || path.join(Global.Path.data, "voice", "sensevoice")

/**
 * Whether voice input can work on this computer at all: the speech engine is here, or there is one to fetch
 * (see voice-engine.ts). False only on a system the engine is not made for.
 */
export function voiceRuntime(): boolean {
  return Boolean(engineEntry()) || engineFetchable()
}

const present = (asset: CatalogEntry) => {
  try {
    return fs.statSync(path.join(voiceDir(), asset.file)).size === asset.bytes
  } catch {
    return false
  }
}

// --- commas: a second, very small model, only if asked for ----------------------------------------------------
/**
 * The speech model drops many commas. This one (7.5 MB, Apache-2.0: frankyoujian/Edge-Punct-Casing, as packed by
 * sherpa-onnx) tags words with the mark after them, on the same engine; grammar.ts takes only the commas a rule
 * explains. Its archive is fetched from sherpa-onnx's GitHub release, checked, and only the two files used are kept.
 */
export const COMMA_ARCHIVE: CatalogEntry = { id: "voice-commas", label: "comma model", repo: "k2-fsa/sherpa-onnx", file: "commas.tar.bz2", bytes: 30_667_839,
  sha256: "9f5e5a72c7d2829635bd074fce92b6bbd5b78da8a52e7ad8ed1be933f366b99d", about: "missing commas in dictation", done: "comma model is here",
  url: "https://github.com/k2-fsa/sherpa-onnx/releases/download/punctuation-models/sherpa-onnx-online-punct-en-2024-08-06.tar.bz2" }
export const COMMA_FILES = [
  { file: "model.int8.onnx", bytes: 7_490_500, sha256: "9d611f445fe4a46186080fe161be6059d87d72eb88d3a8cb00c1a06e83a6067e" },
  { file: "bpe.vocab", bytes: 149_430, sha256: "e118b7ad88c54db562517df49e1cffd4836d166c34fb190fd311d7f34eb238f5" },
]
const COMMA_FOLDER = "sherpa-onnx-online-punct-en-2024-08-06"
/** What to tell someone first. */
export const COMMA_NEEDS = { download: "31 MB", disk: "8 MB", memory: "about 35 MB while you dictate" }
export const commaDir = () => process.env.CG_VOICE_COMMA_DIR || path.join(Global.Path.data, "voice", "commas-2024-08-06")
export const commasReady = () => COMMA_FILES.every((each) => { try { return fs.statSync(path.join(commaDir(), each.file)).size === each.bytes } catch { return false } })
let commaDownload: { received: number; total: number } | undefined
let commaProblem: string | undefined
export const commaState = () => ({ ready: commasReady(), needs: COMMA_NEEDS, ...(commaDownload ? { preparing: commaDownload } : {}), ...(commaProblem && !commasReady() ? { problem: commaProblem } : {}) })

/** Gets the comma model: the archive, checked, then its two files, checked again; the archive is not kept. */
export async function prepareCommas(options: { onProgress?: () => void; signal?: AbortSignal; fetch?: (url: URL, init: RequestInit) => Promise<Response>; archive?: CatalogEntry } = {}): Promise<void> {
  if (commasReady()) return
  if (commaDownload) throw new Error("The comma model is already downloading.")
  const archive = options.archive ?? COMMA_ARCHIVE
  const dir = commaDir()
  commaProblem = undefined
  commaDownload = { received: 0, total: archive.bytes }
  try {
    const file = await downloadModel(archive, { dir, headroom: 100 * 1024 ** 2, signal: options.signal, ...(options.fetch ? { fetch: options.fetch } : {}),
      onProgress: (progress: Progress) => { commaDownload = { received: progress.received, total: archive.bytes }; options.onProgress?.() } })
    // The system's own tar (Windows has had one since 2018; Git's, first on many PATHs there, reads "C:" as a host).
    const tar = process.platform === "win32" ? path.join(process.env.SystemRoot || "C:\\Windows", "System32", "tar.exe") : "tar"
    const proc = Bun.spawn([tar, "-xjf", file, "-C", dir, ...COMMA_FILES.map((each) => "./" + COMMA_FOLDER + "/" + each.file)], { stdout: "ignore", stderr: "pipe", windowsHide: true })
    if (await proc.exited) throw new Error("The comma model could not be unpacked: " + (await new Response(proc.stderr).text()).trim().split("\n")[0])
    for (const each of COMMA_FILES) {
      const from = path.join(dir, COMMA_FOLDER, each.file)
      if (fs.statSync(from).size !== each.bytes || (await sha256Of(from)) !== each.sha256) throw new Error("The comma model did not match its pinned SHA-256 and was not used.")
      replaceFileSync(from, path.join(dir, each.file), { keep: true })
    }
    fs.rmSync(file, { force: true })
    try { fs.rmdirSync(path.join(dir, COMMA_FOLDER)) } catch {}
    // A speech process already running does not know about it; the next recording starts one that does.
    if (worker && !worker.pending.size) stopVoice()
  } catch (error) {
    commaProblem = error instanceof Error ? error.message.replace(/ ?\/local pull \S+ resumes it\.?| ?\/local cancel stops it\.?/g, "") : String(error)
    throw new Error(commaProblem)
  } finally {
    commaDownload = undefined
    options.onProgress?.()
  }
}

/** Stops the comma model's download; what came is kept and carried on from. */
export const cancelCommas = () => Boolean(commaDownload) && cancelDownload()

export type VoiceState = {
  /** Ready to transcribe: the engine and the model are both on disk. */
  ready: boolean
  /** Voice can work on this computer: the engine is here or can be fetched. */
  runtime: boolean
  /** The engine is on disk now. */
  engine: boolean
  model: boolean
  dir: string
  /** A download in progress. */
  preparing?: { label: string; received: number; total: number }
  /** How the last setup ended, when it did not end well. */
  problem?: string
}

let preparing: { label: string; received: number; total: number } | undefined
let problem: string | undefined

export function voiceState(): VoiceState {
  const engine = Boolean(engineEntry())
  const runtime = engine || engineFetchable()
  const model = VOICE_ASSETS.every(present)
  return { ready: engine && model, runtime, engine, model, dir: voiceDir(), ...(preparing ? { preparing } : {}), ...(problem && !(engine && model) ? { problem } : {}) }
}

/** Why voice cannot be used yet, as a sentence, or nothing when it can. */
export function voiceProblem(state = voiceState()): string | undefined {
  if (!state.runtime) return "Voice input is not available on this computer: its speech engine is made for Windows, Linux and macOS on Apple chips (x64 and arm64)."
  if (state.preparing) return "The speech model is still downloading."
  if (!state.model) return "Voice input is not set up yet: /voice downloads the speech model (" + VOICE_NEEDS.download + ")."
  if (!state.engine) return "Voice input needs its speech engine: /voice downloads it (about 10 MB)."
  return undefined
}

async function sha256Of(file: string): Promise<string> {
  const hash = createHash("sha256")
  await new Promise<void>((resolve, reject) => fs.createReadStream(file).on("data", (chunk) => hash.update(chunk)).on("end", resolve).on("error", reject))
  return hash.digest("hex")
}

/** A copy another app already downloaded (DeepSeek Harness keeps the same file); used only if its bytes match. */
const elsewhere = (asset: CatalogEntry) => path.join(os.homedir(), ".dsh", "speech-to-text", "sensevoice", "models", "sensevoice-onnx", asset.file)

/**
 * Gets the model onto disk: verified, resumable, one file at a time. A matching copy already on this
 * machine is copied rather than downloaded again. Resolves when voice is ready; rejects with a sentence.
 */
export async function prepareVoice(options: { onProgress?: (state: VoiceState) => void; signal?: AbortSignal; fetch?: (url: URL, init: RequestInit) => Promise<Response>; engineFetch?: typeof fetch; reuse?: boolean } = {}): Promise<void> {
  if (preparing) throw new Error("The speech model is already downloading.")
  const needEngine = !engineEntry()
  if (process.env.CG_VOICE_MODEL_DIR && !needEngine) throw new Error("CG_VOICE_MODEL_DIR is set, so the model there is used as it is; nothing to download.")
  problem = undefined
  const dir = voiceDir()
  const total = VOICE_BYTES + (needEngine ? engineBytes() : 0)
  let before = 0
  try {
    // The engine first: it is small, and without it the large download that follows would be for nothing.
    if (needEngine) {
      if (!engineFetchable()) throw new Error(voiceProblem({ ...voiceState(), runtime: false }))
      const label = "speech engine"
      preparing = { label, received: 0, total }
      options.onProgress?.(voiceState())
      engineStop = new AbortController()
      const signal = options.signal ? AbortSignal.any([options.signal, engineStop.signal]) : engineStop.signal
      await installEngine({ signal, ...(options.engineFetch ? { fetch: options.engineFetch } : {}), onProgress: (received) => { preparing = { label, received, total }; options.onProgress?.(voiceState()) } })
      engineStop = undefined
      before = engineBytes()
    }
    if (process.env.CG_VOICE_MODEL_DIR) return
    fs.mkdirSync(dir, { recursive: true })
    for (const asset of VOICE_ASSETS) {
      preparing = { label: asset.label, received: before, total }
      options.onProgress?.(voiceState())
      if (!present(asset)) {
        const other = elsewhere(asset)
        let copied = false
        if (options.reuse !== false && fs.existsSync(other) && fs.statSync(other).size === asset.bytes && (await sha256Of(other)) === asset.sha256) {
          const part = path.join(dir, asset.file + ".copy")
          await fs.promises.copyFile(other, part)
          replaceFileSync(part, path.join(dir, asset.file), { keep: true })
          copied = true
        }
        if (!copied) {
          await downloadModel(asset, {
            dir, headroom: 200 * 1024 ** 2, signal: options.signal, ...(options.fetch ? { fetch: options.fetch } : {}),
            onProgress: (progress: Progress) => { preparing = { label: asset.label, received: before + progress.received, total }; options.onProgress?.(voiceState()) },
          })
        }
      }
      before += asset.bytes
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    problem = /cancel|abort/i.test(message) ? "Stopped. What was downloaded is kept, and setting up again carries on from there." : message.replace(/ ?\/local pull \S+ resumes it\.?| Pick it under Local models\.| ?\/local cancel stops it\.?/g, "")
    throw new Error(problem)
  } finally {
    preparing = undefined
    engineStop = undefined
    options.onProgress?.(voiceState())
  }
}

let engineStop: AbortController | undefined

/** Stops a download in progress: the engine's, or the model's. */
export function cancelVoiceSetup(): boolean {
  if (!preparing) return false
  if (engineStop) { engineStop.abort(); return true }
  return cancelDownload()
}

// --- recognition, in its own process ---------------------------------------------------------------------

type Pending = { resolve: (text: string) => void; reject: (error: Error) => void }
type Worker = { proc: ReturnType<typeof Bun.spawn>; pending: Map<number, Pending>; idle?: ReturnType<typeof setTimeout> }
let worker: Worker | undefined
let nextId = 1
/** The engine is let go after this long unused; the model stays on disk and loads again in about a second. */
const IDLE_MS = 5 * 60_000
/** How often an unused engine looks whether the computer needs its memory back sooner. */
const lookMs = () => Number(process.env.CG_VOICE_LOOK_MS) || 30_000
/** Loading and recognising take a second or two, and tens of them on a computer that is swapping. Past this it is stuck: out of memory, the engine can hang rather than fail. */
const stuckMs = (seconds: number) => Number(process.env.CG_VOICE_STUCK_MS) || 45_000 + seconds * 4_000
/** After the process dies, it is started without the comma model for a while: whatever ended it, that is one thing less. */
let leanUntil = 0

const script = () => process.env.CG_VOICE_WORKER ? [process.execPath, process.env.CG_VOICE_WORKER] : workerCommand("voice", new URL("./voice-worker.ts", import.meta.url))

function startWorker(): Worker {
  const proc = Bun.spawn(script(), {
    stdin: "pipe", stdout: "pipe", stderr: "ignore", windowsHide: true,
    env: { ...process.env, CG_VOICE_DIR: voiceDir(), CG_VOICE_ENGINE: engineEntry() ?? "", CG_VOICE_COMMAS: commasReady() && Date.now() >= leanUntil ? commaDir() : "" },
  })
  const pending = new Map<number, Pending>()
  const mine: Worker = { proc, pending }
  void (async () => {
    let buffer = ""
    const decoder = new TextDecoder()
    try {
      for await (const chunk of proc.stdout as ReadableStream<Uint8Array>) {
        buffer += decoder.decode(chunk, { stream: true })
        for (let end = buffer.indexOf("\n"); end >= 0; end = buffer.indexOf("\n")) {
          const line = buffer.slice(0, end)
          buffer = buffer.slice(end + 1)
          let reply: { id?: number; text?: string; error?: string }
          try { reply = JSON.parse(line) } catch { continue }
          const waiting = reply.id === undefined ? undefined : pending.get(reply.id)
          if (!waiting) continue
          pending.delete(reply.id!)
          if (typeof reply.text === "string") waiting.resolve(reply.text)
          else waiting.reject(new Error(reply.error || "the speech engine gave no answer"))
        }
      }
    } catch {}
    const code = await Promise.race([proc.exited, new Promise<undefined>((done) => setTimeout(done, 1000))])
    // Not one of ours (stopVoice forgets it first): it died.
    if (worker === mine) { worker = undefined; leanUntil = Date.now() + IDLE_MS }
    for (const each of pending.values()) each.reject(new Error("the speech engine stopped unexpectedly" + (memoryExit(code) ? " (out of memory)" : "")))
    pending.clear()
  })()
  return mine
}

/** Loads the speech model ahead of the first recording, so that one is not kept waiting. */
export function warmVoice() {
  if (worker || !voiceState().ready) return
  void ask({ warm: true }, { limit: stuckMs(0) }).catch(() => {})
  if (commasReady()) void ask({ words: "ready" }).catch(() => {})
}

/**
 * Text for a recording: 16 kHz, mono, 16-bit PCM WAV. The audio is handed to the engine in memory and
 * is not written anywhere. A process that fails is replaced once, without anyone being told: short of memory, the
 * second start often works. Whoever calls keeps the recording until this has answered.
 */
export async function transcribe(wav: Uint8Array, language: string = "auto", signal?: AbortSignal): Promise<string> {
  const why = voiceProblem()
  if (why) throw new Error(why)
  const seconds = wavSeconds(wav)
  // Silence is not sent to the model: handed a quiet recording it invents a word ("Okay.").
  if (seconds < 0.3 || !heardSomething(wav)) return ""
  const request = { language: (VOICE_LANGUAGES as readonly string[]).includes(language) ? language : "auto", wav: Buffer.from(wav).toString("base64") }
  for (let again = false; ; again = true) {
    const fresh = !worker
    try {
      const answer = ask(request, { signal, limit: stuckMs(seconds) })
      // The comma model is loaded behind the first stretch (0.2 s), so that stopping never waits for it.
      if (fresh && commasReady()) void ask({ words: "ready" }).catch(() => {})
      return tidy(await answer)
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error)
      if (signal?.aborted || reason === CANCELLED) throw error
      if (again || reason === STUCK) throw new Error(voiceFailure(reason))
      await new Promise((resolve) => setTimeout(resolve, 400))
    }
  }
}

const CANCELLED = "cancelled", STUCK = "took too long"

/** Why speech could not be turned into text, as a sentence somebody can act on. */
export function voiceFailure(reason: string, free = freeMemory()): string {
  const have = free === undefined ? "" : amount(free) + " is free"
  if (reason === STUCK) return "Turning speech into text took too long and was stopped" + (free !== undefined && free < TIGHT ? ": the computer is out of memory (" + have + ")." : ".")
  if (free !== undefined && free < TIGHT / 2) return "There is not enough memory to turn speech into text: " + have + ", and the speech model needs about 0.5 GB. Closing something frees some."
  // A model that does not fit is reported by the engine as a bad configuration; its files were checked when they were downloaded.
  if (OUT_OF_MEMORY.test(reason) || /check your config/i.test(reason)) return "The speech model did not load, which is nearly always a lack of memory (it needs about 0.5 GB" + (have ? "; " + have : "") + "). Closing something frees some."
  return "The speech engine failed: " + reason + "."
}

/** `text` with the commas it is missing, if the comma model is here; as it was if not, or if it takes over a second. */
export async function addMissingCommas(text: string): Promise<string> {
  if (!commasReady() || !engineEntry() || !text.trim() || Date.now() < leanUntil) return text
  let timer: ReturnType<typeof setTimeout> | undefined
  const late = new Promise<string>((resolve) => { timer = setTimeout(() => resolve(text), 1500) })
  try { return await Promise.race([withCommas(text, (words) => ask({ words })), late]) } catch { return text } finally { clearTimeout(timer) }
}

/** One question to the speech process, started if need be. */
async function ask(request: { language: string; wav: string } | { words: string } | { warm: true }, { signal, limit }: { signal?: AbortSignal; limit?: number } = {}): Promise<string> {
  signal?.throwIfAborted()
  const using = (worker ??= startWorker())
  if (using.idle) clearTimeout(using.idle)
  const id = nextId++
  let timer: ReturnType<typeof setTimeout> | undefined
  let stop: (() => void) | undefined
  try {
    return await new Promise<string>((resolve, reject) => {
      using.pending.set(id, { resolve, reject })
      stop = () => reject(new Error(CANCELLED))
      signal?.addEventListener("abort", stop, { once: true })
      if (limit) timer = setTimeout(() => { reject(new Error(STUCK)); if (worker === using) stopVoice() }, limit)
      const stdin = using.proc.stdin as { write: (text: string) => unknown; flush?: () => unknown }
      // A process that has just died refuses the writing later, as a rejection nothing would catch.
      const refused = (error: unknown) => reject(error instanceof Error ? error : new Error(String(error)))
      Promise.resolve(stdin.write(JSON.stringify({ id, ...request }) + "\n")).catch(refused)
      Promise.resolve(stdin.flush?.()).catch(refused)
    })
  } catch (error) {
    // Whatever state it is in, the next try starts clean - but only this process goes, never one started since.
    if ("wav" in request && worker === using && !signal?.aborted) stopVoice()
    throw error
  } finally {
    clearTimeout(timer)
    if (stop) signal?.removeEventListener("abort", stop)
    using.pending.delete(id)
    // However it ended. Only after an answer, a recording that was cancelled or failed left the model loaded for good.
    if (worker === using && !using.pending.size) rest(using)
  }
}

/** Lets an unused engine go: after five minutes, or at the next look once the computer is short of memory. */
function rest(using: Worker) {
  const since = Date.now()
  const look = () => {
    if (worker !== using || using.pending.size) return
    if (Date.now() - since >= IDLE_MS || memoryTight()) stopVoice()
    else using.idle = setTimeout(look, lookMs())
  }
  clearTimeout(using.idle)
  using.idle = setTimeout(look, lookMs())
}

/** Whether the speech process is running now (its memory is in use). */
export const voiceLoaded = () => Boolean(worker)

/** Ends the speech engine's process; the next recording starts it again. */
export function stopVoice() {
  if (!worker) return
  const gone = worker
  worker = undefined
  if (gone.idle) clearTimeout(gone.idle)
  try { gone.proc.kill() } catch {}
}

/** The model marks language and mood (<|en|><|NEUTRAL|>…); only the words are wanted. */
export const tidy = (text: string) => text.replace(/<\|[^|>]*\|>/g, "").replace(/\s+/g, " ").trim()

// --- WAV ------------------------------------------------------------------------------------------------

/** Seconds of audio in a canonical 16 kHz mono PCM16 WAV; throws on anything else. */
export function wavSeconds(wav: Uint8Array): number {
  const view = new DataView(wav.buffer, wav.byteOffset, wav.byteLength)
  const tag = (at: number) => String.fromCharCode(wav[at]!, wav[at + 1]!, wav[at + 2]!, wav[at + 3]!)
  if (wav.byteLength < 44 || tag(0) !== "RIFF" || tag(8) !== "WAVE") throw new Error("That is not a WAV recording.")
  const data = dataChunk(wav)
  if (view.getUint16(20, true) !== 1 || view.getUint16(22, true) !== 1 || view.getUint32(24, true) !== 16000 || view.getUint16(34, true) !== 16) {
    throw new Error("The recording has to be 16 kHz, mono, 16-bit.")
  }
  return data.length / 2 / 16000
}

/** Where the samples are. Recorders differ in what they put before them (LIST, fact), so the chunk is found, not assumed at 44. */
export function dataChunk(wav: Uint8Array): { offset: number; length: number } {
  const view = new DataView(wav.buffer, wav.byteOffset, wav.byteLength)
  for (let at = 12; at + 8 <= wav.byteLength;) {
    const size = view.getUint32(at + 4, true)
    if (wav[at] === 0x64 && wav[at + 1] === 0x61 && wav[at + 2] === 0x74 && wav[at + 3] === 0x61) {
      return { offset: at + 8, length: Math.min(size, wav.byteLength - at - 8) & ~1 }
    }
    at += 8 + size + (size & 1)
  }
  throw new Error("The recording has no audio in it.")
}

/**
 * Whether anyone spoke: at least a fifth of a second, in all, of 20 ms frames louder than a quiet room.
 * A muted or missing microphone records zeros, and a quiet room a faint hiss; neither is speech.
 */
export function heardSomething(wav: Uint8Array): boolean {
  const { offset, length } = dataChunk(wav)
  const view = new DataView(wav.buffer, wav.byteOffset + offset, length)
  const frame = 320
  let loud = 0
  for (let at = 0; at + frame * 2 <= length; at += frame * 2) {
    let energy = 0
    for (let i = 0; i < frame; i++) { const sample = view.getInt16(at + i * 2, true) / 32768; energy += sample * sample }
    if (Math.sqrt(energy / frame) > 0.012) loud++
  }
  return loud >= 10
}

/** A canonical WAV around 16 kHz mono samples. */
export function wavFromPcm16(samples: Int16Array): Uint8Array {
  const out = new Uint8Array(44 + samples.length * 2)
  const view = new DataView(out.buffer)
  const put = (at: number, text: string) => { for (let i = 0; i < text.length; i++) out[at + i] = text.charCodeAt(i) }
  put(0, "RIFF"); view.setUint32(4, 36 + samples.length * 2, true); put(8, "WAVE"); put(12, "fmt ")
  view.setUint32(16, 16, true); view.setUint16(20, 1, true); view.setUint16(22, 1, true); view.setUint32(24, 16000, true)
  view.setUint32(28, 32000, true); view.setUint16(32, 2, true); view.setUint16(34, 16, true); put(36, "data"); view.setUint32(40, samples.length * 2, true)
  for (let i = 0; i < samples.length; i++) view.setInt16(44 + i * 2, samples[i]!, true)
  return out
}
