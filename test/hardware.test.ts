// What happens when the computer is short: of memory, of graphics memory, or of time.
import { afterAll, afterEach, describe, expect, test } from "bun:test"
import fs from "node:fs"
import path from "node:path"
import type { ChildProcess } from "node:child_process"
import { spawn } from "../src/platform/process"
import { Global } from "../src/platform/paths"
import { amount, exitSaid, freeMemory, graphicsMemory, memoryExit, memoryTight, OUT_OF_MEMORY } from "../src/core/machine"
import { contextBytes, ggufSettings } from "../src/core/gguf"
import { LocalRuntime, engineFits, keepFor, needsOf, savePrefs, serverArgs, type RuntimeDeps } from "../src/core/local-runtime"
import { localCommand } from "../src/core/local-command"
import { runAgent } from "../src/core/agent"
import { PROVIDERS } from "../src/core/providers"
import { stopVoice, transcribe, voiceFailure, voiceLoaded, voiceState, warmVoice, wavFromPcm16, VOICE_ASSETS } from "../src/core/voice"

const root = fs.mkdtempSync(path.join(process.env.CODEGOBLIN_TEST_SANDBOX!, "hardware-"))
const kept = { ...process.env }
const NAMES = ["CG_FAKE_FREE_MB", "CG_FAKE_VRAM_MB", "CG_VOICE_WORKER", "CG_VOICE_MODEL_DIR", "CG_VOICE_LOOK_MS", "CG_VOICE_STUCK_MS", "FAKE_VOICE"]
afterEach(() => { for (const name of NAMES) { if (kept[name] === undefined) delete process.env[name]; else process.env[name] = kept[name] } })

describe("what the machine has left", () => {
  test("free memory and the card's, read or said to be unknown", async () => {
    const free = freeMemory()
    if (process.platform !== "darwin") expect(free!).toBeGreaterThan(0)
    process.env.CG_FAKE_FREE_MB = "300"
    expect(freeMemory()).toBe(300 * 1024 ** 2)
    expect(memoryTight()).toBe(true)
    process.env.CG_FAKE_FREE_MB = "4000"
    expect(memoryTight()).toBe(false)
    process.env.CG_FAKE_VRAM_MB = "2905/8188"
    expect(await graphicsMemory()).toEqual({ free: 2905 * 1024 ** 2, total: 8188 * 1024 ** 2 })
    process.env.CG_FAKE_VRAM_MB = "none"
    expect(await graphicsMemory()).toBeUndefined()
    expect([amount(230 * 1024 ** 2), amount(0.5 * 1024 ** 3), amount(4.68 * 1024 ** 3)]).toEqual(["230 MB", "512 MB", "4.7 GB"])
  })
  test("the engines' and systems' own words for no memory are known, and ordinary failures are not", () => {
    for (const said of ["CUDA error: out of memory", "ggml_vulkan: Device memory allocation of size 2147483648 failed.", "vk::Device::allocateMemory: ErrorOutOfDeviceMemory", "std::bad_alloc", "bad allocation",
      "ggml_backend_cuda_buffer_type_alloc_buffer: failed to allocate CUDA0 buffer of size 4920000000", "unable to allocate CUDA0 buffer", "llama_init_from_model: failed to initialize the context: failed to allocate buffer for kv cache", "Error: ENOMEM: not enough memory", "The paging file is too small for this operation to complete."]) expect([said, OUT_OF_MEMORY.test(said)]).toEqual([said, true])
    for (const said of ["error: failed to load model", "unknown model architecture: 'foo'", "invalid magic number", "llama_model_load: error loading model: tensor not found", "couldn't bind HTTP server socket", "no CUDA devices found"]) expect([said, OUT_OF_MEMORY.test(said)]).toEqual([said, false])
    for (const code of [137, 0xc0000017, -1073741801, 0xc000012d]) expect(memoryExit(code)).toBe(true)
    for (const code of [0, 1, 143, null, undefined, 0xc0000005]) expect(memoryExit(code)).toBe(false)
    expect([exitSaid(1), exitSaid(null), exitSaid(137), exitSaid(3221225495)]).toEqual(["1", "unknown", "137 (killed, which is usually a lack of memory)", "3221225495 (the system had no memory left for it)"])
  })
})

// --- voice ----------------------------------------------------------------------------------------------------
const modelDir = path.join(root, "model")
fs.mkdirSync(modelDir)
for (const asset of VOICE_ASSETS) { const fd = fs.openSync(path.join(modelDir, asset.file), "w"); fs.ftruncateSync(fd, asset.bytes); fs.closeSync(fd) }
const speech = (seconds: number) => wavFromPcm16(Int16Array.from({ length: 16000 * seconds }, (_, i) => Math.round(6000 * Math.sin(i / 8))))
let plans = 0
const plan = (words: string) => {
  const file = path.join(root, "plan-" + plans++)
  fs.writeFileSync(file, words)
  Object.assign(process.env, { FAKE_VOICE: file, CG_VOICE_WORKER: path.join(import.meta.dir, "fixtures", "fake-voice-worker.ts"), CG_VOICE_MODEL_DIR: modelDir })
  return () => fs.existsSync(file + ".starts") ? fs.readFileSync(file + ".starts", "utf8").trim().split("\n") : []
}
const ready = (() => { process.env.CG_VOICE_MODEL_DIR = modelDir; const state = voiceState(); delete process.env.CG_VOICE_MODEL_DIR; if (kept.CG_VOICE_MODEL_DIR) process.env.CG_VOICE_MODEL_DIR = kept.CG_VOICE_MODEL_DIR; return state.ready })()

describe.skipIf(!ready)("the speech process", () => {
  afterEach(() => stopVoice())
  test("one that dies, or cannot load its model, is replaced once and nobody is told", async () => {
    for (const first of ["die", "error", "nomemory"]) {
      const starts = plan(first + " ok")
      expect([first, await transcribe(speech(2))]).toEqual([first, "heard 2 s"])
      expect(starts().length).toBe(2)
      stopVoice()
    }
  })
  test("one that keeps failing says it is memory, with how much there is; the next recording starts clean", async () => {
    process.env.CG_FAKE_FREE_MB = "300"
    const starts = plan("error")
    await expect(transcribe(speech(1))).rejects.toThrow(/not enough memory to turn speech into text: 300 MB is free.*about 0\.5 GB/)
    expect(starts().length).toBe(2)
    expect(voiceLoaded()).toBe(false)
    process.env.CG_FAKE_FREE_MB = "4000"
    await expect(transcribe(speech(1))).rejects.toThrow(/did not load, which is nearly always a lack of memory/)
    fs.writeFileSync(process.env.FAKE_VOICE!, "ok")
    expect(await transcribe(speech(1))).toBe("heard 1 s")
  })
  test("one that hangs is stopped, not waited for", async () => {
    process.env.CG_VOICE_STUCK_MS = "400"
    const starts = plan("hang ok")
    const began = Date.now()
    await expect(transcribe(speech(1))).rejects.toThrow(/took too long and was stopped/)
    expect(Date.now() - began).toBeLessThan(3000)
    expect(voiceLoaded()).toBe(false)
    process.env.CG_VOICE_STUCK_MS = "20000"
    expect(await transcribe(speech(1))).toBe("heard 1 s")
    expect(starts().length).toBe(2)
  })
  test("several at once, through a process that dies under them, all get their text", async () => {
    plan("die ok")
    const all = await Promise.all([1, 2, 3, 4].map((seconds) => transcribe(speech(seconds))))
    expect(all).toEqual(["heard 1 s", "heard 2 s", "heard 3 s", "heard 4 s"])
  })
  test("a cancelled recording is not tried again, and the model is still let go when unused", async () => {
    process.env.CG_VOICE_LOOK_MS = "150"
    process.env.CG_FAKE_FREE_MB = "300"
    const starts = plan("slow")
    const stop = new AbortController()
    const pending = transcribe(speech(1), "auto", stop.signal)
    await Bun.sleep(300)
    stop.abort()
    await expect(pending).rejects.toThrow("cancelled")
    expect(starts().length).toBe(1)
    await Bun.sleep(1600)
    expect(voiceLoaded()).toBe(false)
  })
  test("unused, it gives its memory back at once when the computer is short, and is kept when it is not", async () => {
    process.env.CG_VOICE_LOOK_MS = "150"
    process.env.CG_FAKE_FREE_MB = "4000"
    plan("ok")
    await transcribe(speech(1))
    await Bun.sleep(700)
    expect(voiceLoaded()).toBe(true)
    process.env.CG_FAKE_FREE_MB = "300"
    await Bun.sleep(500)
    expect(voiceLoaded()).toBe(false)
  })
  test("warming loads it once; a failed warming is nobody's problem", async () => {
    const starts = plan("ok")
    warmVoice(); warmVoice()
    expect(await transcribe(speech(1))).toBe("heard 1 s")
    expect(starts().length).toBe(1)
    stopVoice()
    plan("die ok")
    warmVoice()
    await Bun.sleep(600)
    expect(await transcribe(speech(1))).toBe("heard 1 s")
  })
})

test("a failure that is not memory is reported as what it is", () => {
  expect(voiceFailure("the socket closed", 8 * 1024 ** 3)).toBe("The speech engine failed: the socket closed.")
  expect(voiceFailure("std::bad_alloc", 8 * 1024 ** 3)).toMatch(/lack of memory/)
  expect(voiceFailure("took too long", 200 * 1024 ** 2)).toMatch(/out of memory \(200 MB is free\)/)
  expect(voiceFailure("took too long", undefined)).toBe("Turning speech into text took too long and was stopped.")
})

// --- local models ---------------------------------------------------------------------------------------------
const FAKE = path.join(import.meta.dir, "fixtures", "fake-llama-server.ts")
const models = path.join(root, "models")
fs.mkdirSync(models)
const gguf = (name: string, bytes: number) => { const fd = fs.openSync(path.join(models, name), "w"); fs.ftruncateSync(fd, bytes); fs.closeSync(fd) }
gguf("big.gguf", 600 * 1024 ** 2)
gguf("small.gguf", 40 * 1024 ** 2)
const engineDir = path.join(root, "engine")
fs.mkdirSync(engineDir)
const engine = path.join(engineDir, process.platform === "win32" ? "llama-server.exe" : "llama-server")
fs.writeFileSync(engine, "")
fs.writeFileSync(path.join(engineDir, process.platform === "win32" ? "ggml-vulkan.dll" : "libggml-vulkan.so"), "")
const spawned: { child: ChildProcess; args: string[] }[] = []
const deps = (extra: Record<string, string> = {}, minuteMs?: number): RuntimeDeps => ({
  env: { CODEGOBLIN_LOCAL_MODEL_DIRS: models, CODEGOBLIN_LOCAL_ENGINE: engine }, readyTimeoutMs: 10_000, minuteMs,
  spawn: (command, options) => {
    const child = spawn([process.execPath, FAKE, ...command.slice(1)], { ...options, env: { ...options?.env, ...extra } })
    spawned.push({ child, args: command.slice(1) })
    return child
  },
})
const gone = (child: ChildProcess) => child.exitCode !== null || child.signalCode !== null
afterAll(() => { for (const { child } of spawned) if (!gone(child)) child.kill() })
const roomy = () => { process.env.CG_FAKE_FREE_MB = "16000"; process.env.CG_FAKE_VRAM_MB = "7000/8188" }
const layers = () => { const { args } = spawned.at(-1)!; const at = args.indexOf("--n-gpu-layers"); return at < 0 ? "fit" : args[at + 1] }

/** A GGUF header: settings as they are written, a vocabulary after them, then nothing. */
function header(settings: Record<string, number | string | number[]>): Buffer {
  const parts: Buffer[] = []
  const u32 = (v: number) => { const b = Buffer.alloc(4); b.writeUInt32LE(v); parts.push(b) }
  const u64 = (v: number) => { const b = Buffer.alloc(8); b.writeBigUInt64LE(BigInt(v)); parts.push(b) }
  const text = (v: string) => { u64(Buffer.byteLength(v)); parts.push(Buffer.from(v)) }
  parts.push(Buffer.from("GGUF")); u32(3); u64(0); u64(Object.keys(settings).length + 1)
  for (const [key, value] of Object.entries(settings)) {
    text(key)
    if (typeof value === "string") { u32(8); text(value) }
    else if (Array.isArray(value)) { u32(9); u32(4); u64(value.length); value.forEach(u32) }
    else { u32(4); u32(value) }
  }
  text("tokenizer.ggml.tokens"); u32(9); u32(8); u64(3); ["a", "b", "c"].forEach(text)
  return Buffer.concat(parts)
}
const qwen8b = { "general.architecture": "qwen3", "qwen3.block_count": 36, "qwen3.embedding_length": 4096, "qwen3.attention.head_count": 32, "qwen3.attention.head_count_kv": 8, "qwen3.attention.key_length": 128, "qwen3.attention.value_length": 128 }

describe("what a model's context takes", () => {
  const write = (name: string, bytes: Buffer) => { const file = path.join(root, name); fs.writeFileSync(file, bytes); return file }
  test("from its header, as llama.cpp allocates it", () => {
    expect(contextBytes(ggufSettings(write("q.gguf", header(qwen8b))), 16384)).toBe(36 * 8 * 256 * 16384 * 2) // 2.25 GB, what the card showed
    expect(contextBytes(ggufSettings(write("q.gguf", header({ ...qwen8b, "qwen3.attention.head_count_kv": Array(36).fill(8) }))), 4096, 0.5625)).toBe(36 * 8 * 256 * 4096 * 0.5625)
    // No head size of its own: the width shared between its heads.
    expect(contextBytes(ggufSettings(write("l.gguf", header({ "general.architecture": "llama", "llama.block_count": 2, "llama.embedding_length": 64, "llama.attention.head_count": 8 }))), 100)).toBe(2 * 8 * 16 * 100 * 2)
  })
  test("where it cannot be told, nothing is guessed", () => {
    for (const bytes of [Buffer.alloc(0), Buffer.from("GGUF"), Buffer.from("not a model at all, only text"), Buffer.concat([header(qwen8b).subarray(0, 40), Buffer.alloc(200, 255)]), Buffer.from(header({ "general.architecture": "qwen3" }))]) expect(contextBytes(ggufSettings(write("x.gguf", bytes)), 16384)).toBeUndefined()
    expect(contextBytes(ggufSettings(write("g.gguf", header({ ...qwen8b, "qwen3.attention.sliding_window": 4096 }))), 16384)).toBeUndefined()
    expect(contextBytes(ggufSettings(path.join(root, "missing.gguf")), 16384)).toBeUndefined()
    // Cut anywhere, it neither throws nor hangs.
    const whole = header(qwen8b)
    for (let cut = 0; cut < whole.length; cut += 3) ggufSettings(write("cut.gguf", whole.subarray(0, cut)))
  })
  test("a model the file of which would fit, but not its context, is refused, and told the context that fits", async () => {
    const file = path.join(models, "deep.gguf")
    fs.writeFileSync(file, header(qwen8b)); fs.truncateSync(file, 200 * 1024 ** 2)
    try {
      expect(Math.round(needsOf({ id: "deep", path: file, sizeBytes: 200 * 1024 ** 2, source: "shared" }, 16384).bytes / 1024 ** 2)).toBe(200 + 2304 + 300)
      process.env.CG_FAKE_FREE_MB = "1200"; process.env.CG_FAKE_VRAM_MB = "2600/8188"
      const error = await new LocalRuntime(deps()).acquire("deep").then(() => undefined, (e: Error) => e)
      expect(error!.message).toMatch(/needs about 2\.7 GB \(2\.3 GB of it for 16,384 tokens of context\)/)
      expect(error!.message).toContain("/local context 8192 makes it fit")
    } finally { fs.rmSync(file) }
  })
})

describe("local models", () => {
  test("layers are left to an engine that can fit them; an older one is still told", async () => {
    const at = { model: { id: "m", path: "m.gguf", sizeBytes: 1, source: "shared" as const }, port: 1, context: 4096 }
    expect(serverArgs({ ...at, gpu: true, fit: 128 }).join(" ")).toContain("--fit on --fit-target 128")
    expect(serverArgs({ ...at, gpu: true, fit: 128 })).not.toContain("--n-gpu-layers")
    expect(serverArgs({ ...at, gpu: true }).join(" ")).toContain("--n-gpu-layers 99")
    expect(serverArgs({ ...at, gpu: false, fit: 128 }).join(" ")).toContain("--n-gpu-layers 0")
    expect(await engineFits(path.join(root, "no-such-engine"))).toBe(false)
    expect(await engineFits(engine)).toBe(false)
  })
  test("a model with plainly no room is refused, with what there is, what would fit and how to insist", async () => {
    const runtime = new LocalRuntime(deps())
    // As Shawn's machine was: an animation rendering.
    process.env.CG_FAKE_FREE_MB = "400"; process.env.CG_FAKE_VRAM_MB = "1500/8188"
    const before = spawned.length
    const error = await runtime.acquire("big").then(() => undefined, (e: Error) => e)
    expect(error!.message).toMatch(/^big was not loaded: it needs at least 600 MB, and 1\.5 GB of graphics memory and 400 MB of memory are free/)
    expect(error!.message).toContain("small would fit")
    expect(error!.message).toContain("/local anyway")
    expect(spawned.length).toBe(before)
    expect(runtime.status()).toMatchObject({ state: "stopped" })
    const small = await runtime.acquire("small")
    small.release()
    runtime.allow("big")
    const lease = await runtime.acquire("big")
    expect(runtime.status()).toMatchObject({ state: "ready", model: "big" })
    lease.release()
    await runtime.stop()
    // Insisting is for one load, not for good.
    await expect(runtime.acquire("big")).rejects.toThrow("was not loaded")
  })
  test("where free memory cannot be told, or the card cannot be asked, nothing is refused", async () => {
    process.env.CG_FAKE_FREE_MB = "100"; process.env.CG_FAKE_VRAM_MB = "none"
    const runtime = new LocalRuntime(deps())
    const lease = await runtime.acquire("big")
    lease.release()
    await runtime.stop()
  })
  test("a full card: the processor runs it instead; no memory anywhere: it says so, with what helps", async () => {
    roomy()
    const full = { FAKE_LLAMA_EXIT: "1", FAKE_LLAMA_LOAD_MS: "300", FAKE_LLAMA_SAYS: "ggml_vulkan: Device memory allocation of size 2147483648 failed." }
    const runtime = new LocalRuntime(deps({ ...full, FAKE_LLAMA_GPU_ONLY: "1" }))
    const lease = await runtime.acquire("big")
    expect(layers()).toBe("0")
    expect(runtime.status()).toMatchObject({ state: "ready", gpu: false })
    lease.release()
    await runtime.stop()
    const hopeless = new LocalRuntime(deps({ ...full, FAKE_LLAMA_LOAD_MS: "60000" }))
    await expect(hopeless.acquire("big")).rejects.toThrow(/not enough memory to load big\. Closing something.*\/local context 8192[\s\S]*allocation of size/)
    // Not for want of memory: no second try, no talk of memory.
    const before = spawned.length
    const broken = new LocalRuntime(deps({ FAKE_LLAMA_EXIT: "1", FAKE_LLAMA_LOAD_MS: "60000" }))
    const error = await broken.acquire("big").then(() => undefined, (e: Error) => e)
    expect(error!.message).toMatch(/^llama-server stopped while loading big/)
    expect(spawned.length).toBe(before + 1)
  })
  test("a full card and no memory either: not tried on the processor", async () => {
    roomy()
    const before = spawned.length
    const runtime = new LocalRuntime({ ...deps({ FAKE_LLAMA_EXIT: "1", FAKE_LLAMA_LOAD_MS: "60000", FAKE_LLAMA_SAYS: "CUDA error: out of memory" }) })
    const pending = runtime.acquire("big").then(() => undefined, (e: Error) => e)
    await Bun.sleep(20)
    process.env.CG_FAKE_FREE_MB = "300"
    expect((await pending)!.message).toContain("not enough graphics memory or memory")
    expect(spawned.length).toBe(before + 1)
  })
  test("unused, it is unloaded; a prompt in time keeps it; /local keep changes that", async () => {
    roomy()
    const runtime = new LocalRuntime(deps({}, 20)) // 15 min is 300 ms here
    const first = await runtime.acquire("small")
    await Bun.sleep(600)
    expect(runtime.status().state).toBe("ready") // answering: never unloaded
    first.release()
    await Bun.sleep(150)
    const second = await runtime.acquire("small")
    await Bun.sleep(400)
    expect(runtime.status().state).toBe("ready")
    second.release()
    await Bun.sleep(900)
    expect(runtime.status()).toMatchObject({ state: "stopped", lastError: undefined })
    expect(gone(spawned.at(-1)!.child)).toBe(true)

    expect(keepFor({ id: "small" })).toBe(15)
    savePrefs("small", { keep: 0 })
    expect(keepFor({ id: "small" })).toBe(0)
    const third = await runtime.acquire("small")
    third.release()
    await Bun.sleep(700)
    expect(runtime.status().state).toBe("ready")
    expect(await localCommand("", undefined, runtime)).toContain("stays loaded until CG-Next exits")
    savePrefs("small", { keep: undefined })
    await runtime.stop()
    expect(await localCommand("keep soon", "llama/small", runtime)).toContain("1 to 1440")
    expect(await localCommand("anyway nope", undefined, runtime)).toContain("not an installed local model")
  })
  test("a prompt that arrives as it is being unloaded is answered", async () => {
    roomy()
    const runtime = new LocalRuntime(deps({}, 10)) // 150 ms
    for (let i = 0; i < 6; i++) {
      const lease = await runtime.acquire("small")
      const answer = await fetch(lease.baseUrl + "/models", { headers: { authorization: "Bearer " + lease.key } })
      expect(answer.status).toBe(200)
      lease.release()
      await Bun.sleep(135 + i * 6)
    }
    await runtime.stop()
  }, 30_000)
  test("a model that runs out of memory in the middle of an answer says so in the conversation", async () => {
    roomy()
    const { localRuntime } = await import("../src/core/local-runtime")
    const holder = localRuntime as unknown as { deps: RuntimeDeps }
    const original = holder.deps
    holder.deps = deps({ FAKE_LLAMA_DIE_MID: "1", FAKE_LLAMA_SAYS: "ggml_backend_cuda_graph_compute: CUDA error: out of memory" })
    try {
      const messages = [{ role: "system" as const, content: "agent instructions" }, { role: "user" as const, content: "hi" }]
      const events: unknown[] = []
      const error = await (async () => { for await (const event of runAgent({ provider: PROVIDERS.llama!, modelId: "small", apiKey: "", root: process.cwd(), messages })) events.push(event) })().then(() => undefined, (e: Error) => e)
      expect(error?.message ?? "").toMatch(/not enough memory to keep small running/)
    } finally { await localRuntime.stop(); holder.deps = original }
  })
})
