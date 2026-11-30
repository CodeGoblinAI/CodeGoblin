import fs from "node:fs"
import { replaceFileSync } from "../platform/replace-file"
import net from "node:net"
import path from "node:path"
import { randomBytes } from "node:crypto"
import type { ChildProcess } from "node:child_process"
import { spawn } from "../platform/process"
import { Global } from "../platform/paths"
import { contextBytes, ggufSettings } from "./gguf"
import { amount, freeMemory, graphicsMemory, memoryExit, OUT_OF_MEMORY } from "./machine"

/**
 * CG-Next's own llama.cpp runtime.
 *
 * Pick an installed GGUF under Local and CG-Next starts llama-server for it,
 * swaps it when another local model is picked, and stops it when this process
 * ends. One server per CG-Next process, as a child rather than a detached
 * daemon: a server that outlives the window that started it holds gigabytes of
 * VRAM and RAM nobody remembers asking for.
 *
 * Ownership is proven, never assumed from a port. Each start gets a random API
 * key, and a server is only ours if it answers to that key. The fork's runtime
 * (runtime/runtime.json, port 8787) is read for its engine and models and is
 * never treated as ours, stopped or swapped.
 *
 * The external route (CODEGOBLIN_LOCAL_URL, provider "local") is untouched:
 * that server belongs to whoever started it.
 */

type Env = Record<string, string | undefined>

export type ModelFile = {
  /** The filename without .gguf, made safe to use as a model id. */
  id: string
  path: string
  sizeBytes: number
  /** Owned files are CG-Next's to replace; shared ones are only read. */
  source: "owned" | "shared"
}

export type Engine = { path: string; source: "owned" | "configured" | "shared"; gpu: boolean }

/** keep: minutes it stays loaded unused; 0 is until CG-Next exits. */
export type ModelPrefs = { tools?: boolean; context?: number; keep?: number }

const exe = (platform: NodeJS.Platform = process.platform) => platform === "win32" ? "llama-server.exe" : "llama-server"
const sharedRuntime = () => path.join(Global.Path.home, ".local", "share", "codegoblin", "runtime")

export const ownedDir = () => path.join(Global.Path.data, "local")
export const ownedModelsDir = () => path.join(ownedDir(), "models")
export const ownedEngineDir = () => path.join(ownedDir(), "engine")
const stateDir = () => path.join(Global.Path.state, "local")
const serversDir = () => path.join(stateDir(), "servers")
export const logPath = () => path.join(stateDir(), "llama-server.log")
const prefsPath = () => path.join(stateDir(), "models.json")

/**
 * Where GGUFs are looked for, owned first.
 *
 * By default that is CG-Next's own folder, the folder earlier CG-Next tests
 * downloaded into, and the fork's model folder - read, never written, so a
 * 6 GB model already on disk is not downloaded twice.
 * CODEGOBLIN_LOCAL_MODEL_DIRS replaces the shared ones (empty means none).
 */
export function modelDirs(env: Env = process.env): { dir: string; source: ModelFile["source"] }[] {
  const shared = env.CODEGOBLIN_LOCAL_MODEL_DIRS !== undefined
    ? env.CODEGOBLIN_LOCAL_MODEL_DIRS.split(path.delimiter).map((entry) => entry.trim()).filter(Boolean)
    : [path.join(Global.Path.home, ".local", "share", "cg-next", "models"), path.join(sharedRuntime(), "models")]
  return [{ dir: ownedModelsDir(), source: "owned" as const }, ...shared.map((dir) => ({ dir: path.resolve(dir), source: "shared" as const }))]
}

/** Vision projectors and the later parts of a split model are not models to pick. */
function pickable(name: string) {
  if (!name.toLowerCase().endsWith(".gguf") || /mmproj/i.test(name)) return false
  const shard = /-(\d{5})-of-\d{5}\.gguf$/i.exec(name)
  return !shard || shard[1] === "00001"
}

export const modelIdOf = (file: string) => file.replace(/\.gguf$/i, "").replace(/[^A-Za-z0-9._-]+/g, "-").slice(0, 120)

let scan: { at: number; models: ModelFile[] } = { at: 0, models: [] }

/**
 * Every installed GGUF, deduplicated by id with owned copies winning.
 *
 * Cheap enough to call from a picker - a few directory reads - and cached for
 * two seconds anyway, since a palette asks on every keystroke.
 */
export function installedModels(options: { env?: Env; fresh?: boolean } = {}): ModelFile[] {
  if (!options.env && !options.fresh && Date.now() - scan.at < 2000) return scan.models
  const seen = new Set<string>()
  const models: ModelFile[] = []
  for (const { dir, source } of modelDirs(options.env)) {
    let entries: fs.Dirent[]
    try { entries = fs.readdirSync(dir, { withFileTypes: true }) } catch { continue }
    for (const entry of entries.sort((a, b) => a.name.localeCompare(b.name))) {
      if (!entry.isFile() || !pickable(entry.name)) continue
      const id = modelIdOf(entry.name)
      if (!id || seen.has(id.toLowerCase())) continue
      const full = path.join(dir, entry.name)
      let sizeBytes = 0
      try { sizeBytes = fs.statSync(full).size } catch { continue }
      seen.add(id.toLowerCase())
      models.push({ id, path: full, sizeBytes, source })
    }
  }
  if (!options.env) scan = { at: Date.now(), models }
  return models
}

/**
 * The llama-server to run.
 *
 * CODEGOBLIN_LOCAL_ENGINE, when set, is the only candidate - an explicit
 * choice that is missing is reported, not quietly replaced. Otherwise
 * CG-Next's own engine folder, then the fork's (read-only use: running an
 * executable changes nothing on disk).
 */
export function findEngine(env: Env = process.env, platform: NodeJS.Platform = process.platform, modelId?: string): Engine | undefined {
  const configured = env.CODEGOBLIN_LOCAL_ENGINE?.trim()
  const owned: [string, Engine["source"]] = [path.join(ownedEngineDir(), exe(platform)), "owned"]
  const shared: [string, Engine["source"]] = [path.join(sharedRuntime(), "engine", exe(platform)), "shared"]
  // Bonsai's ternary weights need the fork's own engine build; llama.cpp's release cannot load them.
  const candidates: [string, Engine["source"]][] = configured
    ? [[path.resolve(configured), "configured"]]
    : modelId && isBonsai(modelId) ? [shared, owned] : [owned, shared]
  for (const [file, source] of candidates) {
    if (!fs.existsSync(file)) continue
    return { path: file, source, gpu: hasGpuBackend(path.dirname(file), platform) && env.CODEGOBLIN_LOCAL_GPU !== "0" }
  }
  return undefined
}

/** Whether an engine folder can put layers on a GPU: a CUDA, Vulkan or ROCm backend beside it, or a Mac (Metal). */
export function hasGpuBackend(dir: string, platform: NodeJS.Platform = process.platform): boolean {
  if (platform === "darwin") return true
  const names = platform === "win32" ? ["ggml-cuda.dll", "ggml-vulkan.dll", "ggml-hip.dll"] : ["libggml-cuda.so", "libggml-vulkan.so", "libggml-hip.so"]
  return names.some((name) => fs.existsSync(path.join(dir, name)))
}

export function readPrefs(): Record<string, ModelPrefs> {
  try {
    const raw = JSON.parse(fs.readFileSync(prefsPath(), "utf8"))
    return raw && typeof raw === "object" && !Array.isArray(raw) ? raw : {}
  } catch { return {} }
}

export function savePrefs(id: string, patch: ModelPrefs) {
  const all = readPrefs()
  const next = { ...all[id], ...patch }
  for (const key of Object.keys(next) as (keyof ModelPrefs)[]) if (next[key] === undefined) delete next[key]
  all[id] = next
  fs.mkdirSync(stateDir(), { recursive: true })
  const temp = prefsPath() + "." + process.pid + ".tmp"
  fs.writeFileSync(temp, JSON.stringify(all, null, 2))
  replaceFileSync(temp, prefsPath())
}

/** Large enough to be worth offering tools to: under this, small models mostly misuse them. */
const TOOLS_FROM_BYTES = 4 * 1024 ** 3
export const isBonsai = (id: string) => /bonsai/i.test(id)

/**
 * Whether a local model is offered CG's tools.
 *
 * A choice made with /local tools wins. Otherwise size decides, and says so:
 * a 1.7B model handed fourteen tool schemas spends its context reading them
 * and then calls the wrong one.
 */
export function toolsFor(model: Pick<ModelFile, "id" | "sizeBytes">, prefs = readPrefs()): { on: boolean; chosen: boolean } {
  const chosen = prefs[model.id]?.tools
  if (typeof chosen === "boolean") return { on: chosen, chosen: true }
  return { on: model.sizeBytes >= TOOLS_FROM_BYTES || isBonsai(model.id), chosen: false }
}

export const DEFAULT_CONTEXT = 16384

export function contextFor(model: Pick<ModelFile, "id">, prefs = readPrefs()): number {
  const chosen = prefs[model.id]?.context
  if (typeof chosen === "number" && Number.isInteger(chosen) && chosen >= 2048) return chosen
  return isBonsai(model.id) ? 32768 : DEFAULT_CONTEXT
}

/**
 * Flags Bonsai's ternary weights need on the fork's engine: a Q4 KV cache so
 * 32k context fits in 8 GB, flash attention, and its base sampling. Carried
 * over from the fork, where they were measured.
 */
const BONSAI_ARGS = ["--cache-type-k", "q4_0", "--cache-type-v", "q4_0", "-fa", "on", "--temp", "1.0", "--top-p", "0.95", "--top-k", "20"]

/** Minutes a model stays loaded with nothing asked of it. It can be most of a graphics card, held from everything else. */
export const DEFAULT_KEEP = 15
export function keepFor(model: Pick<ModelFile, "id">, prefs = readPrefs()): number {
  const chosen = prefs[model.id]?.keep
  return typeof chosen === "number" && chosen >= 0 ? chosen : DEFAULT_KEEP
}

/**
 * `fit`: this llama.cpp can work out for itself how many layers the graphics card has room for now, and does as long as
 * no number is given; the value is the megabytes of the card to leave alone. "99" was always given, which beside other
 * work on the card never finished an answer and halved the other work's speed.
 *
 * How much is left alone matters as much (Qwen3-8B, 8 GB card, nothing else on it): all layers given 42 tokens/s; fitted
 * with llama.cpp's own 1 GB left 17; with 128 MB left 43.
 */
export function serverArgs(input: { model: ModelFile; port: number; context: number; gpu: boolean; fit?: number }): string[] {
  return [
    "--model", input.model.path,
    "--alias", input.model.id,
    "--host", "127.0.0.1",
    "--port", String(input.port),
    "--ctx-size", String(input.context),
    ...(input.gpu && input.fit !== undefined ? ["--fit", "on", "--fit-target", String(input.fit)] : ["--n-gpu-layers", input.gpu ? "99" : "0"]),
    // One slot: follow-up turns reuse its prompt cache instead of re-reading
    // the whole conversation, and a summary waits rather than fighting for VRAM.
    "--parallel", "1",
    "--jinja",
    "--no-webui",
    ...(isBonsai(input.model.id) ? BONSAI_ARGS : []),
  ]
}

export function logTail(lines = 6): string {
  try {
    const raw = fs.readFileSync(logPath(), "utf8")
    return raw.slice(-4000).trimEnd().split(/\r?\n/).filter((line) => line.trim()).slice(-lines).join("\n")
  } catch { return "" }
}

const fits = new Map<string, boolean>()
/** Whether this engine can fit a model to the graphics memory that is free (llama.cpp since December 2025). Asked of it once. */
export async function engineFits(engine: string): Promise<boolean> {
  let key: string
  try { key = engine + ":" + fs.statSync(engine).mtimeMs } catch { return false }
  const known = fits.get(key)
  if (known !== undefined) return known
  let can = false
  try {
    const proc = Bun.spawn([engine, "--help"], { cwd: path.dirname(engine), stdin: "ignore", stdout: "pipe", stderr: "ignore", windowsHide: true })
    const slow = setTimeout(() => proc.kill(), 15_000)
    can = /--fit\b/.test(await new Response(proc.stdout).text().finally(() => clearTimeout(slow)))
  } catch {}
  fits.set(key, can)
  return can
}

/**
 * Megabytes of the card left alone. Next to nothing when the card is the model's; a gigabyte when something else is
 * working on it - more of it taken than a desktop and a browser take - and will want more as it goes.
 */
const marginFor = (graphics: { free: number; total: number } | undefined) => !graphics ? 256 : graphics.total - graphics.free > 2 * 1024 ** 3 ? 1024 : 128
const SPARE_MEMORY = 1024 ** 3
/** What llama.cpp works in, beside the weights and the context. */
const WORKSPACE = 300 * 1024 ** 2

/** Room for a model now, on the card and in memory together; undefined when it cannot be told. */
async function roomFor(gpu: boolean, graphics = gpu ? graphicsMemory() : Promise.resolve(undefined)): Promise<{ bytes: number; said: string; graphics?: { free: number; total: number } } | undefined> {
  const memory = freeMemory()
  const card = await graphics
  // A card that cannot be asked (AMD, Intel): the engine sees to it.
  if (memory === undefined || (gpu && !card)) return undefined
  return {
    graphics: card,
    bytes: (card ? Math.max(0, card.free - marginFor(card) * 1024 ** 2) : 0) + Math.max(0, memory - SPARE_MEMORY),
    said: (card ? `${amount(card.free)} of graphics memory and ` : "") + `${amount(memory)} of memory ${card ? "are" : "is"} free`,
  }
}

/** What a model takes at this much context; its weights alone where its header does not say. */
export function needsOf(model: ModelFile, context: number): { bytes: number; context?: number } {
  const taken = contextBytes(ggufSettings(model.path), context, isBonsai(model.id) ? 0.5625 : 2)
  return taken === undefined ? { bytes: model.sizeBytes } : { bytes: model.sizeBytes + taken + WORKSPACE, context: taken }
}

/** Why a load or an answer ended, in a sentence, where it was for want of memory; what follows it is the engine's own log. */
const memoryTrouble = (code: number | null, tail: string) => memoryExit(code) || OUT_OF_MEMORY.test(tail)
const WHAT_HELPS = "Closing something frees some; a smaller model or less context (/local context 8192) needs less."

const alive = (pid: number) => { try { process.kill(pid, 0); return true } catch (error) { return (error as NodeJS.ErrnoException).code === "EPERM" } }

const sleep = (ms: number, signal?: AbortSignal) => new Promise<void>((resolve, reject) => {
  const timer = setTimeout(resolve, ms)
  signal?.addEventListener("abort", () => { clearTimeout(timer); reject(signal.reason) }, { once: true })
})

function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const probe = net.createServer()
    probe.once("error", reject)
    probe.listen(0, "127.0.0.1", () => {
      const address = probe.address()
      probe.close(() => typeof address === "object" && address ? resolve(address.port) : reject(new Error("no free port")))
    })
  })
}

/** Does the server on this port answer to this key with this model? Then it is ours. */
async function answersAsOurs(port: number, key: string, model: string): Promise<boolean> {
  try {
    const response = await fetch(`http://127.0.0.1:${port}/v1/models`, { headers: { authorization: "Bearer " + key }, signal: AbortSignal.timeout(1500) })
    if (!response.ok) return false
    const body = await response.json() as { data?: { id?: string; aliases?: string[] }[] }
    return Array.isArray(body.data) && body.data.some((entry) => entry.id === model || entry.aliases?.includes(model))
  } catch { return false }
}

type OwnerRecord = { ownerPid: number; pid: number; port: number; key: string; model: string; startedAt: number }

export type RuntimeStatus =
  | { state: "stopped"; lastError?: string; reclaimed: string[] }
  | { state: "loading" | "ready"; model: string; port: number; pid: number; context: number; gpu: boolean; since: number; busy: number; reclaimed: string[]; lastError?: undefined }

export type Lease = { baseUrl: string; key: string; model: ModelFile; tools: boolean; release(): void }

type Running = {
  child: ChildProcess; model: ModelFile; port: number; key: string; context: number; gpu: boolean
  startedAt: number; ready: boolean; leases: number; stopping: boolean; idle?: ReturnType<typeof setTimeout>
}

export type RuntimeDeps = {
  spawn: (command: string[], options: Parameters<typeof spawn>[1]) => ChildProcess
  env: Env
  readyTimeoutMs: number
  /** Milliseconds in a "minute" of keeping a model loaded; a test makes them short. */
  minuteMs?: number
}

export class LocalRuntime {
  private running?: Running
  private chain: Promise<unknown> = Promise.resolve()
  private lastError?: string
  private reclaimedOnce = false
  private reclaimed: string[] = []
  private exitHooked = false
  private allowed = new Set<string>()

  constructor(private deps: RuntimeDeps = { spawn, env: process.env, readyTimeoutMs: 180_000 }) {}

  status(): RuntimeStatus {
    const run = this.running
    if (!run) return { state: "stopped", lastError: this.lastError, reclaimed: this.reclaimed }
    return {
      state: run.ready ? "ready" : "loading", model: run.model.id, port: run.port, pid: run.child.pid ?? 0,
      context: run.context, gpu: run.gpu, since: run.startedAt, busy: run.leases, reclaimed: this.reclaimed,
    }
  }

  /** Load this model at its next prompt whatever room there is for it. */
  allow(modelId: string) { this.allowed.add(modelId) }

  /** What the server died of, if it has; its end can arrive a moment after its connection's. */
  async whyStopped(): Promise<string | undefined> {
    for (let waited = 0; this.running && waited < 1000; waited += 50) await sleep(50)
    return this.running ? undefined : this.lastError
  }

  /** True when this model is already loaded and answering - nothing to wait for. */
  serving(modelId: string): boolean {
    return Boolean(this.running?.ready && this.running.model.id === modelId && this.running.child.exitCode === null)
  }

  /**
   * The server for this model, started or swapped as needed, held until
   * release(). Serialized: a second request while a model loads waits for the
   * same load. A different model while another conversation holds the server
   * is refused rather than pulled out from under that answer.
   */
  acquire(modelId: string, options: { signal?: AbortSignal } = {}): Promise<Lease> {
    const next = this.chain.catch(() => {}).then(() => this.acquireNow(modelId, options.signal))
    this.chain = next
    return next
  }

  private async acquireNow(modelId: string, signal?: AbortSignal): Promise<Lease> {
    signal?.throwIfAborted()
    await this.reclaim()
    const model = installedModels({ env: this.deps.env === process.env ? undefined : this.deps.env, fresh: true }).find((entry) => entry.id === modelId)
    if (!model) throw new Error(`Local model ${modelId} is not installed. /local lists installed models and where they are looked for.`)
    let run = this.running
    if (run && (run.child.exitCode !== null || run.stopping)) run = this.running = undefined
    if (run && run.model.id !== modelId) {
      if (run.leases > 0) throw new Error(`The local runtime is answering with ${run.model.id} in another conversation. Wait for it to finish, or pick ${run.model.id}.`)
      await this.stopNow()
      run = undefined
    }
    if (!run) run = await this.start(model, signal)
    clearTimeout(run.idle)
    run.leases++
    let released = false
    const held = run
    return {
      baseUrl: `http://127.0.0.1:${run.port}/v1`, key: run.key, model: run.model, tools: toolsFor(run.model).on,
      release: () => {
        if (released) return
        released = true
        held.leases = Math.max(0, held.leases - 1)
        if (!held.leases) this.rest(held)
      },
    }
  }

  /** Unloads a model nothing has been asked of for a while: what it holds is most of a graphics card. */
  private rest(run: Running) {
    clearTimeout(run.idle)
    const keep = keepFor(run.model)
    if (!keep) return
    run.idle = setTimeout(() => {
      // In the queue, so it cannot meet a prompt that is just being answered.
      const next = this.chain.catch(() => {}).then(() => this.running === run && !run.leases ? this.stopNow() : false)
      this.chain = next
    }, keep * (this.deps.minuteMs ?? 60_000))
    run.idle.unref?.()
  }

  /** Refuses a model there is plainly no room for: loading it anyway starves whatever else is running, a render among them. */
  private async checkRoom(model: ModelFile, gpu: boolean, graphics: Promise<{ free: number; total: number } | undefined>) {
    if (this.allowed.delete(model.id)) return
    const room = await roomFor(gpu, graphics)
    if (!room) return
    const context = contextFor(model)
    const needs = needsOf(model, context)
    if (needs.bytes <= room.bytes) return
    const count = (value: number) => value.toLocaleString("en-US")
    const less = [8192, 4096].find((tokens) => tokens < context && needs.context !== undefined && needsOf(model, tokens).bytes <= room.bytes)
    const smaller = less ? undefined : installedModels({ env: this.deps.env === process.env ? undefined : this.deps.env })
      .filter((each) => each.id !== model.id && needsOf(each, contextFor(each)).bytes <= room.bytes).sort((a, b) => b.sizeBytes - a.sizeBytes)[0]
    const others = this.otherServers()
    throw new Error(`${model.id} was not loaded: it needs ${needs.context === undefined ? "at least" : "about"} ${amount(needs.bytes)}` +
      (needs.context === undefined ? "" : ` (${amount(needs.context)} of it for ${count(context)} tokens of context)`) +
      `, and ${room.said}, some of which is left for what else is running.` +
      (others.length ? ` Another CodeGoblin window has ${others.join(" and ")} loaded; /local stop there frees it.` : "") +
      (less ? ` /local context ${less} makes it fit.` : smaller ? ` ${smaller.id} would fit.` : " Closing something frees some.") +
      ` /local anyway loads it regardless.`)
  }

  /** Models other CG-Next windows on this computer are serving now. */
  private otherServers(): string[] {
    try {
      return fs.readdirSync(serversDir()).filter((name) => name.endsWith(".json")).flatMap((name) => {
        try {
          const record = JSON.parse(fs.readFileSync(path.join(serversDir(), name), "utf8")) as OwnerRecord
          return record.ownerPid !== process.pid && alive(record.ownerPid) && alive(record.pid) ? [record.model] : []
        } catch { return [] }
      })
    } catch { return [] }
  }

  private async start(model: ModelFile, signal?: AbortSignal, onCpu = false): Promise<Running> {
    const found = findEngine(this.deps.env, process.platform, model.id)
    const engine = found && { ...found, gpu: found.gpu && !onCpu }
    if (!engine) {
      throw new Error(this.deps.env.CODEGOBLIN_LOCAL_ENGINE?.trim()
        ? `CODEGOBLIN_LOCAL_ENGINE points at ${this.deps.env.CODEGOBLIN_LOCAL_ENGINE}, which does not exist.`
        : `No llama.cpp engine yet. /local engine install sets one up (about 36 MB), or put a llama-server in ${ownedEngineDir()}.`)
    }
    const graphics = engine.gpu ? graphicsMemory() : Promise.resolve(undefined)
    if (!onCpu) await this.checkRoom(model, engine.gpu, graphics)
    const fit = engine.gpu && await engineFits(engine.path) ? marginFor(await graphics) : undefined
    signal?.throwIfAborted()
    const context = contextFor(model)
    const key = randomBytes(24).toString("hex")
    const port = await freePort()
    fs.mkdirSync(serversDir(), { recursive: true })
    const log = fs.openSync(logPath(), "w")
    let child: ChildProcess
    try {
      child = this.deps.spawn([engine.path, ...serverArgs({ model, port, context, gpu: engine.gpu, fit })], {
        cwd: path.dirname(engine.path),
        stdio: ["ignore", log, log],
        // The key travels in the environment so it is not on the command line.
        env: { ...process.env, LLAMA_API_KEY: key },
      })
    } finally { fs.closeSync(log) }
    // A one-shot prompt should exit when its answer is done; the exit hook
    // below still takes the server with it.
    child.unref()
    const run: Running = { child, model, port, key, context, gpu: engine.gpu, startedAt: Date.now(), ready: false, leases: 0, stopping: false }
    this.running = run
    this.lastError = undefined
    this.hookExit()
    const record: OwnerRecord = { ownerPid: process.pid, pid: child.pid ?? 0, port, key, model: model.id, startedAt: run.startedAt }
    fs.writeFileSync(this.recordPath(), JSON.stringify(record))
    child.once("exit", (code) => {
      if (this.running === run) {
        this.running = undefined
        clearTimeout(run.idle)
        if (!run.stopping) this.lastError = (memoryTrouble(code, logTail(40)) ? `There was not enough memory to keep ${model.id} running. ${WHAT_HELPS}\n` : "") +
          `llama-server stopped unexpectedly (exit ${code ?? "signal"}) serving ${model.id}.` + (logTail() ? "\n" + logTail() : "")
        this.removeRecord()
      }
    })

    const deadline = Date.now() + this.deps.readyTimeoutMs
    try {
      while (true) {
        signal?.throwIfAborted()
        if (child.exitCode !== null || this.running !== run) {
          const tail = logTail()
          const starved = memoryTrouble(child.exitCode, logTail(40))
          const error = new Error((starved ? `There was not enough ${engine.gpu ? "graphics memory or memory" : "memory"} to load ${model.id}. ${WHAT_HELPS}\n` : "") +
            `llama-server stopped while loading ${model.id}.` + (tail ? "\nLast log lines:\n" + tail : ""))
          if (starved && engine.gpu) throw Object.assign(error, { starvedOnGpu: true })
          throw error
        }
        try {
          const health = await fetch(`http://127.0.0.1:${port}/health`, { signal: AbortSignal.timeout(1000) })
          if (health.ok && await answersAsOurs(port, key, model.id)) break
        } catch {}
        if (Date.now() > deadline) throw new Error(`llama-server did not become ready within ${Math.round(this.deps.readyTimeoutMs / 1000)} s loading ${model.id}.`)
        await sleep(250, signal)
      }
    } catch (error) {
      await this.stopNow()
      // The card was too full: the processor runs it instead, slower, if ordinary memory has room.
      if ((error as { starvedOnGpu?: boolean }).starvedOnGpu && !signal?.aborted) {
        const free = freeMemory()
        if (free === undefined || model.sizeBytes <= free - SPARE_MEMORY) return this.start(model, signal, true)
      }
      if (!signal?.aborted) this.lastError = error instanceof Error ? error.message : String(error)
      throw error
    }
    run.ready = true
    return run
  }

  /** Stop our server, if there is one. Waits until it has gone, so its VRAM is free. */
  stop(): Promise<boolean> {
    const next = this.chain.catch(() => {}).then(() => this.stopNow())
    this.chain = next
    return next
  }

  private async stopNow(): Promise<boolean> {
    const run = this.running
    if (!run) return false
    run.stopping = true
    clearTimeout(run.idle)
    const exited = run.child.exitCode !== null ? Promise.resolve() : new Promise<void>((resolve) => run.child.once("exit", () => resolve()))
    run.child.kill()
    await Promise.race([exited, sleep(5000)])
    if (this.running === run) this.running = undefined
    this.removeRecord()
    return true
  }

  /**
   * Servers an earlier CG-Next run left behind when it was killed outright.
   *
   * Only ones whose owning CG-Next process is gone, and only if the server on
   * the recorded port still answers to the recorded key with the recorded
   * model. Anything else - a live window's server, a stranger that took the
   * port - is left alone; only the stale record is dropped.
   */
  private async reclaim() {
    if (this.reclaimedOnce) return
    this.reclaimedOnce = true
    let files: string[]
    try { files = fs.readdirSync(serversDir()).filter((name) => name.endsWith(".json")) } catch { return }
    for (const name of files) {
      const file = path.join(serversDir(), name)
      let record: OwnerRecord
      try { record = JSON.parse(fs.readFileSync(file, "utf8")) } catch { fs.rmSync(file, { force: true }); continue }
      if (record.ownerPid === process.pid || alive(record.ownerPid)) continue
      if (record.pid && alive(record.pid) && await answersAsOurs(record.port, record.key, record.model)) {
        try { process.kill(record.pid) } catch {}
        this.reclaimed.push(`${record.model} (pid ${record.pid})`)
      }
      fs.rmSync(file, { force: true })
    }
  }

  private recordPath() { return path.join(serversDir(), `${process.pid}.json`) }
  private removeRecord() { try { fs.rmSync(this.recordPath(), { force: true }) } catch {} }

  /** A child is not killed when its parent exits on Windows; this does it. */
  private hookExit() {
    if (this.exitHooked) return
    this.exitHooked = true
    process.on("exit", () => {
      const run = this.running
      if (!run) return
      run.stopping = true
      try { run.child.kill() } catch {}
      this.removeRecord()
    })
  }
}

export const localRuntime = new LocalRuntime()
