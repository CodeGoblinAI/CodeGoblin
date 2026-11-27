import { describe, expect, spyOn, test } from "bun:test"
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { execFileSync } from "node:child_process"
import { ENGINE_BUILD, ENGINE_BUILDS, buildsFor, installEngine, installedEngine, size, totalBytes } from "../src/core/local-engine"
import { downloadModel, type CatalogEntry } from "../src/core/local-downloads"
import { hasGpuBackend } from "../src/core/local-runtime"
import { localCommand } from "../src/core/local-command"

const temp = (prefix = "cg-engine-") => fs.mkdtempSync(path.join(os.tmpdir(), prefix))
const stopped = { status: () => ({ state: "stopped" }) as any }
const server = process.platform === "win32" ? "llama-server.exe" : "llama-server"

/** A .tar.gz of these files under one top folder, as llama.cpp's archives are laid out. */
function archive(files: Record<string, string>, top = "build"): string {
  const dir = temp("cg-engine-src-")
  for (const [name, text] of Object.entries(files)) {
    fs.mkdirSync(path.join(dir, top, path.dirname(name)), { recursive: true })
    fs.writeFileSync(path.join(dir, top, name), text)
  }
  const out = path.join(temp("cg-engine-arc-"), top + ".tar.gz")
  // Relative names only: GNU tar reads "C:" in a path as a remote host.
  execFileSync(process.platform === "win32" ? path.join(process.env.SystemRoot ?? "C:\\Windows", "System32", "tar.exe") : "tar", ["-czf", path.basename(out), "-C", path.relative(path.dirname(out), dir) || ".", top], { cwd: path.dirname(out) })
  return out
}

describe("the pinned builds", () => {
  test("every platform has one, the default first, each file pinned to this build", () => {
    expect(buildsFor("win32", "x64").map((b) => b.flavor)).toEqual(["vulkan", "cuda", "cpu"])
    expect(buildsFor("linux", "x64")[0]!.flavor).toBe("vulkan")
    expect(buildsFor("darwin", "arm64")[0]!.flavor).toBe("metal")
    expect(buildsFor("freebsd", "x64")).toEqual([])
    for (const builds of Object.values(ENGINE_BUILDS)) {
      for (const build of builds) {
        for (const each of build.assets) {
          expect([each.file, /^[0-9a-f]{64}$/.test(each.sha256), each.bytes > 1_000_000]).toEqual([each.file, true, true])
          expect(each.file.includes(ENGINE_BUILD) || each.file.startsWith("cudart-llama-bin-win")).toBe(true)
        }
      }
    }
    // CUDA is the engine and its runtime.
    expect(buildsFor("win32", "x64")[1]!.assets.length).toBe(2)
    expect(size(totalBytes(buildsFor("win32", "x64")[0]!))).toBe("36 MB")
    expect(size(totalBytes(buildsFor("win32", "x64")[1]!))).toBe("678 MB")
  })
})

describe("installing", () => {
  test("downloads each file, unpacks them side by side and leaves a note", async () => {
    const dir = path.join(temp(), "engine")
    const asked: CatalogEntry[] = []
    const engine = archive({ [server]: "server", "ggml-cuda.dll": "cuda", "lib/extra.txt": "x" })
    const runtime = archive({ "cudart64_12.dll": "rt", "cublas64_12.dll": "blas" }, "cudart")
    const message = await installEngine({
      flavor: "cuda", platform: process.platform === "win32" ? "win32" : "linux", arch: "x64", dir, runtime: stopped,
      download: async (entry) => { asked.push(entry); return entry.file.startsWith("cudart") ? runtime : engine },
    })
    expect(message).toMatch(/^Installed llama\.cpp b12359 \(v1\.0\.0\), CUDA/)
    expect(asked.map((entry) => entry.url!.startsWith("https://github.com/ggml-org/llama.cpp/releases/download/b12359/"))).toEqual([true, true])
    expect(asked[0]!.sha256).toMatch(/^[0-9a-f]{64}$/)
    expect(fs.readdirSync(dir).sort()).toEqual(["cublas64_12.dll", "cudart64_12.dll", "engine.json", "ggml-cuda.dll", "lib", server].sort())
    expect(installedEngine(dir)).toMatchObject({ build: "b12359", flavor: "cuda" })
    expect(fs.existsSync(path.join(path.dirname(dir), "engine.installing"))).toBe(false)
  })

  test("a reinstall keeps the engine it replaces as engine.previous", async () => {
    const root = temp()
    const dir = path.join(root, "engine")
    fs.mkdirSync(dir)
    fs.writeFileSync(path.join(dir, server), "old")
    const message = await installEngine({ dir, runtime: stopped, download: async () => archive({ [server]: "new", "ggml-vulkan.dll": "v" }) })
    expect(message).toMatch(/^Installed/)
    expect(fs.readFileSync(path.join(dir, server), "utf8")).toBe("new")
    expect(fs.readFileSync(path.join(root, "engine.previous", server), "utf8")).toBe("old")
  })

  test("a download with no server in it changes nothing", async () => {
    const root = temp()
    const dir = path.join(root, "engine")
    fs.mkdirSync(dir)
    fs.writeFileSync(path.join(dir, server), "working")
    const message = await installEngine({ dir, runtime: stopped, download: async () => archive({ "readme.txt": "no server here" }) })
    expect(message).toMatch(/Could not install the .+ engine: the .+ download has no llama-server/)
    expect(fs.readFileSync(path.join(dir, server), "utf8")).toBe("working")
    expect(fs.readdirSync(root).sort()).toEqual(["engine", "engine-downloads"].filter((name) => fs.existsSync(path.join(root, name))))
  })

  test("not while a local model is running, and not a build this computer has none of", async () => {
    const running = { status: () => ({ state: "ready", model: "qwen3-4b" }) as any }
    expect(await installEngine({ dir: path.join(temp(), "engine"), runtime: running, download: async () => { throw new Error("must not download") } })).toMatch(/running qwen3-4b; \/local stop it first/)
    expect(await installEngine({ flavor: "cuda", platform: "darwin", arch: "arm64", dir: path.join(temp(), "engine"), runtime: stopped })).toBe("No cuda build for this computer. Choose from: metal.")
  })

  test("a failed or stopped download says what to do next", async () => {
    const dir = path.join(temp(), "engine")
    expect(await installEngine({ dir, runtime: stopped, download: async () => { throw new Error("download cancelled") } })).toMatch(/^Stopped installing the .+ engine; \/local engine install \w+ resumes the download\.$/)
    expect(await installEngine({ dir, runtime: stopped, download: async () => { throw new Error("did not match its pinned SHA-256") } })).toMatch(/Could not install .+ SHA-256/)
  })

  // The download reports a cancel in its own words, which named /local pull - a command that lists models.
  test("a cancel the download words its own way still says how to resume the engine", async () => {
    const own = new Error("Stopped downloading llama.cpp Vulkan engine; the partial file is kept and /local pull resumes it.", { cause: new Error("download cancelled") })
    expect(await installEngine({ dir: path.join(temp(), "engine"), runtime: stopped, download: async () => { throw own } })).toMatch(/^Stopped installing the .+ engine; \/local engine install \w+ resumes the download\.$/)
    const signal = AbortSignal.abort()
    expect(await installEngine({ dir: path.join(temp(), "engine"), runtime: stopped, signal, download: async () => { throw new Error("socket closed") } })).toMatch(/^Stopped installing/)
  })

  // Windows: an antivirus scan holds a just-unpacked .exe, the cleanup threw EBUSY, and a function that promises
  // never to throw became an unhandled rejection in the web server.
  test("a cleanup that fails does not throw, and does not undo an install that worked", async () => {
    const busy = spyOn(fs, "rmSync").mockImplementation(() => { throw Object.assign(new Error("EBUSY: resource busy or locked"), { code: "EBUSY" }) })
    try {
      expect(await installEngine({ dir: path.join(temp(), "engine"), runtime: stopped, download: async () => { throw new Error("did not match its pinned SHA-256") } })).toMatch(/Could not install .+ SHA-256/)
    } finally {
      busy.mockRestore()
    }
    const dir = path.join(temp(), "engine")
    const realRm = fs.rmSync.bind(fs)
    let swapped = false
    const late = spyOn(fs, "rmSync").mockImplementation(((target: fs.PathLike, options?: fs.RmOptions) => {
      // Everything removed after the new engine is in place is busy.
      if (swapped) throw Object.assign(new Error("EPERM: operation not permitted"), { code: "EPERM" })
      return realRm(target, options)
    }) as any)
    const rename = fs.renameSync.bind(fs)
    const swap = spyOn(fs, "renameSync").mockImplementation(((from: fs.PathLike, to: fs.PathLike) => { rename(from, to); if (String(to) === dir) swapped = true }) as any)
    try {
      expect(await installEngine({ dir, runtime: stopped, download: async () => archive({ [server]: "new" }) })).toMatch(/^Installed llama.cpp/)
    } finally {
      late.mockRestore()
      swap.mockRestore()
    }
    expect(swapped).toBe(true)
    expect(fs.readFileSync(path.join(dir, server), "utf8")).toBe("new")
  })

  // The working engine was moved aside, the new one's rename was refused (an antivirus holding it), and the
  // cleanup removed the new one: no engine at all after an upgrade from a working one.
  test("a new engine that cannot be put in place leaves the old one working", async () => {
    const dir = path.join(temp(), "engine")
    fs.mkdirSync(dir, { recursive: true })
    fs.writeFileSync(path.join(dir, server), "old")
    const rename = fs.renameSync.bind(fs)
    const held = spyOn(fs, "renameSync").mockImplementation(((from: fs.PathLike, to: fs.PathLike) => {
      if (String(to) === dir && String(from).includes("engine.installing")) throw Object.assign(new Error("EPERM: operation not permitted, rename"), { code: "EPERM" })
      rename(from, to)
    }) as any)
    try {
      expect(await installEngine({ dir, runtime: stopped, download: async () => archive({ [server]: "new" }) })).toMatch(/^Could not install .+ EPERM/)
    } finally {
      held.mockRestore()
    }
    expect(fs.readFileSync(path.join(dir, server), "utf8")).toBe("old")
  }, 15_000)

  test("/local engine install while one is running says so instead of starting another", async () => {
    let release!: () => void
    const first = installEngine({ dir: path.join(temp(), "engine"), runtime: stopped, download: () => new Promise((_, reject) => { release = () => reject(new Error("download cancelled")) }) })
    await new Promise((resolve) => setTimeout(resolve, 20))
    expect(await localCommand("engine install", undefined, stopped)).toMatch(/^Already installing the .+ engine/)
    release()
    await first
  })
})

describe("the download itself", () => {
  const entry = (url?: string): CatalogEntry => ({ id: "x", label: "X", repo: "r", file: "x.bin", bytes: 4, sha256: "0".repeat(64), about: "", ...(url ? { url } : {}) })
  const redirectTo = (location: string) => async () => new Response(null, { status: 302, headers: { location } })

  test("an engine file is fetched from GitHub only", async () => {
    await expect(downloadModel(entry("https://github.com/ggml-org/llama.cpp/releases/download/b1/x.bin"), { dir: temp(), fetch: redirectTo("https://evil.example/x.bin") })).rejects.toThrow(/Refusing to download from evil\.example: only GitHub is trusted for the engine/)
    await expect(downloadModel(entry("https://huggingface.co/x.bin"), { dir: temp(), fetch: redirectTo("https://github.com/x") })).rejects.toThrow(/only GitHub/)
  })

  test("a model is still fetched from Hugging Face only", async () => {
    await expect(downloadModel(entry(), { dir: temp(), fetch: redirectTo("https://objects.githubusercontent.com/x.bin") })).rejects.toThrow(/only Hugging Face is trusted for models/)
  })
})

test("an engine counts as using the GPU when a CUDA, Vulkan or ROCm backend is beside it", () => {
  const dir = temp()
  expect(hasGpuBackend(dir, "win32")).toBe(false)
  fs.writeFileSync(path.join(dir, "ggml-vulkan.dll"), "")
  expect(hasGpuBackend(dir, "win32")).toBe(true)
  expect(hasGpuBackend(temp(), "darwin")).toBe(true)
})
