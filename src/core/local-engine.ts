import fs from "node:fs"
import path from "node:path"
import { spawn } from "node:child_process"
import { downloadModel, type CatalogEntry } from "./local-downloads"
import { localRuntime, ownedEngineDir, type LocalRuntime } from "./local-runtime"

/**
 * Installs llama.cpp's server for CG-Next's Local models.
 *
 * Until this, a new install had no engine unless the 0.3 fork had left one behind, and a Local model could
 * only fail with "No llama-server found". The engine is llama.cpp's own release, pinned like the models are:
 * one build, each file's size and SHA-256 as GitHub reports them, downloaded from GitHub only, and unpacked
 * only once it matches.
 *
 * Vulkan is the default on Windows and Linux: 36 MB, and it runs on NVIDIA, AMD and Intel graphics, falling
 * back to the processor where there is no GPU. CUDA is the choice for an NVIDIA card that wants the last bit of
 * speed, at 678 MB with its runtime. On a Mac the default build uses Metal.
 */

/** llama.cpp v1.0.0 (2026-11-13), whose binaries are build b12359's. */
export const ENGINE_BUILD = "b12359"
const RELEASE = `https://github.com/ggml-org/llama.cpp/releases/download/${ENGINE_BUILD}/`

export type Flavor = "vulkan" | "cuda" | "cpu" | "metal"
type Asset = { file: string; bytes: number; sha256: string }
export type EngineBuild = { flavor: Flavor; label: string; about: string; assets: Asset[] }

const asset = (file: string, bytes: number, sha256: string): Asset => ({ file, bytes, sha256 })

/** Per platform, the default first. */
export const ENGINE_BUILDS: Record<string, EngineBuild[]> = {
  "win32-x64": [
    { flavor: "vulkan", label: "Vulkan", about: "any GPU (NVIDIA, AMD, Intel), or the processor", assets: [asset("llama-b12359-bin-win-vulkan-x64.zip", 38_090_643, "e8d18c6e4210cca87e7307c2ea78363ac8d158e4e1397358ec96ab70b53a0d5e")] },
    { flavor: "cuda", label: "CUDA 12.4", about: "NVIDIA only, fastest there; driver 551 or newer", assets: [
      asset("llama-b12359-bin-win-cuda-12.4-x64.zip", 318_976_332, "e9c0abf442e8339c06728366c1ad2c711332f9939c0c00603fb75d85fd44c914"),
      asset("cudart-llama-bin-win-cuda-12.4-x64.zip", 391_443_627, "8c79a9b226de4b3cacfd1f83d24f962d0773be79f1e7b75c6af4ded7e32ae1d6"),
    ] },
    { flavor: "cpu", label: "CPU", about: "the processor only", assets: [asset("llama-b12359-bin-win-cpu-x64.zip", 25_097_509, "837c1655e87df3b66989f4be33a792a1399c785bf259038dc75c900096683e69")] },
  ],
  "win32-arm64": [
    { flavor: "vulkan", label: "Vulkan", about: "the GPU, or the processor", assets: [asset("llama-b12359-bin-win-vulkan-arm64.zip", 26_027_698, "62cd50089cffdd825524a91c5a8819041eb75d8e2beacd6eca68194dba50574f")] },
    { flavor: "cpu", label: "CPU", about: "the processor only", assets: [asset("llama-b12359-bin-win-cpu-arm64.zip", 13_455_326, "d27564c754478d2832789dfcebfc5ace018e36a224c41d810b7cbc1ba8243ec0")] },
  ],
  "linux-x64": [
    { flavor: "vulkan", label: "Vulkan", about: "any GPU with a Vulkan driver, or the processor", assets: [asset("llama-b12359-bin-ubuntu-vulkan-x64.tar.gz", 36_153_377, "19b60f00395a3f4954e46a5037695bc1d843404fc9d3124f82a612ecd8fbe9f0")] },
    { flavor: "cuda", label: "CUDA 12.8", about: "NVIDIA only, fastest there", assets: [
      asset("llama-b12359-bin-ubuntu-cuda-12.8-x64.tar.gz", 199_223_370, "50c937bec5bbd9f74c99138034f7403283ee21f1943f2429d7b1e4c079eafc11"),
      asset("cudart-llama-b12359-bin-ubuntu-cuda-12.8-x64.tar.gz", 594_371_571, "75a12d227f44a391608992329241765343bd143ee9445b90dc62e154ee726e5d"),
    ] },
    { flavor: "cpu", label: "CPU", about: "the processor only", assets: [asset("llama-b12359-bin-ubuntu-x64.tar.gz", 23_311_084, "0bc1f091e8916102b6d8f2cf944233a620e90a0f856c72d0ce41150c65c2e72e")] },
  ],
  "linux-arm64": [
    { flavor: "vulkan", label: "Vulkan", about: "the GPU, or the processor", assets: [asset("llama-b12359-bin-ubuntu-vulkan-arm64.tar.gz", 29_435_221, "3f8ae812a58ac92e5a596ca9fbc988f52854d147c5a7fe1264dddc90c1d085b4")] },
    { flavor: "cpu", label: "CPU", about: "the processor only", assets: [asset("llama-b12359-bin-ubuntu-arm64.tar.gz", 18_949_862, "dc7aa17a67884619b7223870aca9fd6addbc01717713b04a714add1c31137359")] },
  ],
  "darwin-arm64": [
    { flavor: "metal", label: "Metal", about: "Apple silicon's GPU", assets: [asset("llama-b12359-bin-macos-arm64.tar.gz", 16_907_811, "82b00abc740160e1b9980e6cc79c117345fa34af058c80e6c0a69aa8ddccde75")] },
  ],
  "darwin-x64": [
    { flavor: "metal", label: "Intel Mac", about: "the processor, Metal where it helps", assets: [asset("llama-b12359-bin-macos-x64.tar.gz", 12_661_621, "25320d529077ef5a3d16e7b5da26438f221d88c8c0930a32b0c79457f5eede56")] },
  ],
}

export const buildsFor = (platform: NodeJS.Platform = process.platform, arch: string = process.arch) => ENGINE_BUILDS[`${platform}-${arch}`] ?? []
export const totalBytes = (build: EngineBuild) => build.assets.reduce((sum, each) => sum + each.bytes, 0)
/** "36 MB", "0.7 GB": an engine is mostly smaller than a gigabyte, and "0.0 GB" says nothing. */
export const size = (bytes: number) => (bytes < 1024 ** 3 ? Math.round(bytes / 1024 ** 2) + " MB" : (bytes / 1024 ** 3).toFixed(1) + " GB")
const exe = (platform: NodeJS.Platform) => (platform === "win32" ? "llama-server.exe" : "llama-server")

/** What CG-Next's own engine folder holds, from the note the installer leaves there. */
export type InstalledEngine = { build: string; flavor: Flavor; label: string; installedAt: number }
export function installedEngine(dir = ownedEngineDir()): InstalledEngine | undefined {
  try {
    const note = JSON.parse(fs.readFileSync(path.join(dir, "engine.json"), "utf8"))
    return note && typeof note.build === "string" ? note : undefined
  } catch { return undefined }
}

type InstallState = { state: "downloading" | "unpacking" | "done" | "failed"; label: string; message: string; at: number }
let install: InstallState | undefined
/** How the latest install is going, or how it ended, for /local. */
export const engineInstall = () => install

export type InstallOptions = {
  flavor?: string
  platform?: NodeJS.Platform
  arch?: string
  /** Where the engine goes; the real one unless a test says otherwise. */
  dir?: string
  runtime?: Pick<LocalRuntime, "status">
  download?: (entry: CatalogEntry, options: { dir: string; signal?: AbortSignal }) => Promise<string>
  unpack?: (archive: string, into: string) => Promise<void>
  signal?: AbortSignal
}

/**
 * Download, check, unpack and put in place. Resolves with what to tell the person; never throws.
 *
 * Unpacked into a folder beside the engine and swapped in only when llama-server is there, so a failure
 * leaves the engine that was working. The one it replaces is kept as engine.previous until the next install.
 */
export async function installEngine(options: InstallOptions = {}): Promise<string> {
  const platform = options.platform ?? process.platform
  const arch = options.arch ?? process.arch
  const builds = buildsFor(platform, arch)
  if (!builds.length) return `There is no llama.cpp build for ${platform} ${arch} to install. Put a llama-server in ${options.dir ?? ownedEngineDir()} or set CODEGOBLIN_LOCAL_ENGINE.`
  const build = options.flavor ? builds.find((each) => each.flavor === options.flavor) : builds[0]
  if (!build) return `No ${options.flavor} build for this computer. Choose from: ${builds.map((each) => each.flavor).join(", ")}.`
  if (install && (install.state === "downloading" || install.state === "unpacking")) return `Already installing the ${install.label} engine; /local shows how far it is.`
  const runtime = options.runtime ?? localRuntime
  const running = runtime.status()
  if (running.state !== "stopped") return `llama-server is running ${running.model}; /local stop it first, since a running engine cannot be replaced.`

  const target = options.dir ?? ownedEngineDir()
  const parent = path.dirname(target)
  const cache = path.join(parent, "engine-downloads")
  const staging = path.join(parent, "engine.installing")
  const previous = path.join(parent, "engine.previous")
  const say = (state: InstallState["state"], message: string) => { install = { state, label: build.label, message, at: Date.now() }; return message }
  say("downloading", `downloading the ${build.label} engine (${size(totalBytes(build))})`)
  try {
    const archives: string[] = []
    for (const [index, each] of build.assets.entries()) {
      const entry: CatalogEntry = {
        id: "engine-" + build.flavor + (build.assets.length > 1 ? "-" + (index + 1) : ""),
        label: `llama.cpp ${build.label} engine` + (build.assets.length > 1 ? ` (${index + 1} of ${build.assets.length})` : ""),
        repo: "ggml-org/llama.cpp", file: each.file, bytes: each.bytes, sha256: each.sha256, about: build.about,
        url: RELEASE + each.file, done: `Downloaded and verified ${each.file}; unpacking.`,
      }
      archives.push(await (options.download ?? downloadModel)(entry, { dir: cache, signal: options.signal }))
    }
    say("unpacking", `unpacking the ${build.label} engine`)
    fs.rmSync(staging, { recursive: true, force: true })
    fs.mkdirSync(staging, { recursive: true })
    for (const archive of archives) {
      const into = path.join(staging, "unpacked-" + path.basename(archive))
      fs.mkdirSync(into)
      await (options.unpack ?? unpack)(archive, into)
    }
    // Every archive's files end up side by side, where llama-server is: the CUDA runtime beside the engine.
    const server = findFile(staging, exe(platform))
    if (!server) throw new Error(`the ${build.label} download has no ${exe(platform)} in it`)
    const ready = path.join(staging, "engine")
    fs.mkdirSync(ready)
    for (const folder of fs.readdirSync(staging).filter((name) => name.startsWith("unpacked-"))) {
      const root = path.join(staging, folder)
      const top = findFile(root, exe(platform)) ? path.dirname(findFile(root, exe(platform))!) : soleFolder(root)
      for (const name of fs.readdirSync(top)) fs.renameSync(path.join(top, name), path.join(ready, name))
    }
    if (platform !== "win32") fs.chmodSync(path.join(ready, exe(platform)), 0o755)
    const note: InstalledEngine = { build: ENGINE_BUILD, flavor: build.flavor, label: build.label, installedAt: Date.now() }
    fs.writeFileSync(path.join(ready, "engine.json"), JSON.stringify(note, null, 2))

    // The engine that works is set aside, not removed, until the new one is in place: a rename refused while an
    // antivirus scans the new files (EPERM/EBUSY) left no engine at all. It is retried, then put back.
    tidy(previous)
    const hadOne = fs.existsSync(target)
    if (hadOne) await renameRetrying(target, previous)
    try {
      await renameRetrying(ready, target)
    } catch (error) {
      if (hadOne && !fs.existsSync(target)) { try { fs.renameSync(previous, target) } catch { /* the error below says what happened */ } }
      throw error
    }
    // Installed. Tidying up after it cannot turn that into a failure.
    tidy(staging)
    // The archives have done their job; a later install of the same build downloads again, which is rare.
    for (const archive of archives) tidy(archive)
    return say("done", `Installed llama.cpp ${ENGINE_BUILD} (v1.0.0), ${build.label}: ${build.about}. Local models start with it on their next prompt.`)
  } catch (error) {
    tidy(staging)
    const message = error instanceof Error ? error.message : String(error)
    return say("failed", stoppedOnPurpose(error, options.signal)
      ? `Stopped installing the ${build.label} engine; /local engine install ${build.flavor} resumes the download.`
      : `Could not install the ${build.label} engine: ${message}`)
  }
}

/** A rename, tried again for a few seconds while Windows reports the file busy (an antivirus scan holding it). */
async function renameRetrying(from: string, to: string): Promise<void> {
  for (let attempt = 0; ; attempt++) {
    try {
      fs.renameSync(from, to)
      return
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code
      if (attempt >= 10 || (code !== "EPERM" && code !== "EBUSY" && code !== "EACCES")) throw error
      await new Promise((resolve) => setTimeout(resolve, 300))
    }
  }
}

/**
 * Removed if it can be. On Windows an antivirus scan holds a newly unpacked .exe for a moment (EBUSY, EPERM), and
 * a throw here, in a function that promises not to, became an unhandled rejection that could end the web server.
 */
function tidy(target: string) {
  try { fs.rmSync(target, { recursive: true, force: true }) } catch { /* left for the next install, which clears it */ }
}

/**
 * Whether the install was stopped by the person (/local cancel). The download says so in its own words ("Stopped
 * downloading ...; /local pull resumes it"), which named the wrong command, so the cause is looked at as well.
 */
function stoppedOnPurpose(error: unknown, signal?: AbortSignal): boolean {
  if (signal?.aborted) return true
  for (let each: unknown = error, depth = 0; each && depth < 5; each = each instanceof Error ? each.cause : undefined, depth++) {
    if (each instanceof Error && each.name === "AbortError") return true
    if (/cancel|abort/i.test(each instanceof Error ? each.message : String(each))) return true
  }
  return false
}

/** The first file of that name anywhere under a folder. */
function findFile(dir: string, name: string): string | undefined {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name)
    if (entry.isFile() && entry.name === name) return full
    if (entry.isDirectory()) { const found = findFile(full, name); if (found) return found }
  }
  return undefined
}

/** An archive of one folder (a runtime with no server in it): that folder; otherwise the archive's root. */
function soleFolder(dir: string): string {
  const entries = fs.readdirSync(dir, { withFileTypes: true })
  return entries.length === 1 && entries[0]!.isDirectory() ? path.join(dir, entries[0]!.name) : dir
}

/**
 * tar reads both .zip and .tar.gz: Windows has bsdtar in System32 since 2018, and Linux and macOS have tar.
 * Windows' own is named outright, since a Git for Windows tar earlier on PATH cannot read a zip.
 */
function unpack(archive: string, into: string): Promise<void> {
  const tar = process.platform === "win32" ? path.join(process.env.SystemRoot ?? "C:\\Windows", "System32", "tar.exe") : "tar"
  return new Promise((resolve, reject) => {
    const child = spawn(tar, ["-xf", archive, "-C", into], { windowsHide: true, stdio: ["ignore", "ignore", "pipe"] })
    let said = ""
    child.stderr.on("data", (chunk) => { said += chunk })
    child.on("error", reject)
    child.on("close", (code) => code === 0 ? resolve() : reject(new Error(`unpacking ${path.basename(archive)} failed: ${said.trim().slice(0, 300) || "tar exit " + code}`)))
  })
}

/** For /local engine: what is installed and what could be. */
export function engineChoices(platform: NodeJS.Platform = process.platform, arch = process.arch): string[] {
  return buildsFor(platform, arch).map((build, index) => `  ${build.flavor}${index === 0 ? " (default)" : ""} · ${build.label} · ${size(totalBytes(build))} · ${build.about}`)
}

