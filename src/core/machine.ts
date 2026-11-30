import fs from "node:fs"
import os from "node:os"
import path from "node:path"

/**
 * What this computer has left: memory and graphics memory, asked at the moments it matters (a model about to load,
 * something that just failed), never on a timer. `undefined` means it cannot be told here, and nothing is then assumed.
 */

const MB = 1024 ** 2, GB = 1024 ** 3

/** Memory a program could have now. Windows' and Linux's own "available" figure; a Mac's free pages say nothing useful. */
export function freeMemory(): number | undefined {
  // Tests, and only tests: how a full machine behaves, without filling one.
  const fake = Number(process.env.CG_FAKE_FREE_MB)
  if (process.env.CG_FAKE_FREE_MB && Number.isFinite(fake)) return fake * MB
  if (process.platform === "darwin") return undefined
  if (process.platform === "linux") {
    try { return Number(/MemAvailable:\s+(\d+) kB/.exec(fs.readFileSync("/proc/meminfo", "utf8"))![1]) * 1024 } catch {}
  }
  const free = os.freemem()
  return free > 0 ? free : undefined
}

/** Under this, the whole computer is swapping or about to: what is not in use is given back. */
export const TIGHT = GB
export const memoryTight = () => { const free = freeMemory(); return free !== undefined && free < TIGHT }

/** "0.5 GB", "230 MB". */
export const amount = (bytes: number) => bytes < 1000 * MB ? Math.round(bytes / MB) + " MB" : (bytes / GB).toFixed(1) + " GB"

/** The graphics memory of the NVIDIA card with the most free. Undefined without one, or when its driver does not answer. */
export async function graphicsMemory(): Promise<{ free: number; total: number } | undefined> {
  const fake = /^(\d+)\/(\d+)$/.exec(process.env.CG_FAKE_VRAM_MB ?? "")
  if (fake) return { free: Number(fake[1]) * MB, total: Number(fake[2]) * MB }
  if (process.env.CG_FAKE_VRAM_MB === "none" || process.platform === "darwin") return undefined
  const system = path.join(process.env.SystemRoot || "C:\Windows", "System32", "nvidia-smi.exe")
  const tool = process.platform === "win32" && fs.existsSync(system) ? system : Bun.which("nvidia-smi")
  if (!tool) return undefined
  try {
    const proc = Bun.spawn([tool, "--query-gpu=memory.free,memory.total", "--format=csv,noheader,nounits"], { stdin: "ignore", stdout: "pipe", stderr: "ignore", windowsHide: true })
    const slow = setTimeout(() => proc.kill(), 3000)
    const text = await new Response(proc.stdout).text().finally(() => clearTimeout(slow))
    const cards = text.trim().split("\n").map((line) => line.split(",").map((part) => Number(part.trim()))).filter(([free, total]) => free! >= 0 && total! > 0)
    const best = cards.sort((a, b) => b[0]! - a[0]!)[0]
    return best && { free: best[0]! * MB, total: best[1]! * MB }
  } catch { return undefined }
}

/** Whether a message or a log ends in "there was no memory", in the words the engines, Windows and Linux use for it. */
export const OUT_OF_MEMORY = /out of (?:device |host |gpu |video )?memory|OutOf(?:Device|Host)Memory|bad[_ ]alloc(?:ation)?|(?:failed|unable|cannot|could not) to allocate|alloc(?:ation)? (?:of .{0,40})?failed|failed to (?:allocate|create|initialize) (?:the )?(?:\w+ )?(?:buffer|context|kv|memory)|not enough (?:memory|space to)|insufficient memory|ENOMEM|paging file is too small|ErrorOutOf|cannot meet free memory/i

/** An exit code that means the process was ended for want of memory, where one does. */
export const memoryExit = (code: number | null | undefined) =>
  code != null && (code === 137 || (code >>> 0) === 0xc0000017 || (code >>> 0) === 0xc000012d || (code >>> 0) === 0xe0000008)

/** An exit code as it is told to the model and the person: 137 and Windows' 3221225495 mean nothing to most of either. */
export const exitSaid = (code: number | null | undefined) =>
  code == null ? "unknown" : memoryExit(code) ? `${code} (${code === 137 ? "killed, which is usually a lack of memory" : "the system had no memory left for it"})` : String(code)
