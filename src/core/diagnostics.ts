/**
 * Errors in the files the model just changed, told to it in the same tool result, as the fork's edit tools did
 * ("LSP errors detected in this file, please fix"): a type error is fixed in the same turn, not found at the next
 * test run. TypeScript and JavaScript go to the project's own TypeScript, checked in a helper process
 * (diagnostics-worker.ts); Python, Go, Rust and C/C++ to their language server when one is installed
 * (lsp-client.ts). Nothing is downloaded, and a file neither can check costs nothing.
 */
import fs from "node:fs"
import path from "node:path"
import type { Subprocess } from "bun"
import { workerCommand } from "../platform/self"
import { endWithApp, endedAlready } from "../platform/reaper"
import { typescriptFor, type FileErrors } from "./diagnostics-worker"
import { lspErrors, stopLanguageServers } from "./lsp-client"

const TYPESCRIPT = /\.(ts|tsx|mts|cts|js|jsx|mjs|cjs)$/i
const MAX_PER_FILE = 20
const IDLE_MS = 10 * 60_000

/** The errors as the model reads them: each file's, up to twenty, under one line saying what they are. */
export function report(root: string, results: FileErrors[]): string {
  const blocks = results.filter((result) => result.errors.length).map((result) => {
    const shown = path.relative(root, result.file).split(path.sep).join("/") || result.file
    const lines = result.errors.slice(0, MAX_PER_FILE).map((error) => `ERROR [${error.line}:${error.col}] ${error.message.slice(0, 400)}`)
    const more = result.errors.length - MAX_PER_FILE
    return `<diagnostics file="${shown}">\n${lines.join("\n")}${more > 0 ? `\n... and ${more} more` : ""}\n</diagnostics>`
  })
  if (!blocks.length) return ""
  return `Errors the language server reports in ${blocks.length === 1 ? "this file" : "these files"} now - fix them:\n` + blocks.join("\n")
}

type Checker = { proc: Subprocess<"pipe", "pipe", "ignore">; waiting: Map<number, (results: FileErrors[] | undefined) => void>; answered: boolean; idle?: ReturnType<typeof setTimeout> }
let checker: Checker | undefined
let asked = 0

/** The TypeScript checker, started on first use and stopped after ten minutes unused (it holds the project's types). */
function typescriptChecker(): Checker {
  if (checker) return checker
  const proc = Bun.spawn(workerCommand("diagnostics", new URL("./diagnostics-worker.ts", import.meta.url)), { stdin: "pipe", stdout: "pipe", stderr: "ignore", windowsHide: true })
  endWithApp(proc.pid)
  const made: Checker = { proc, waiting: new Map(), answered: false }
  checker = made
  void (async () => {
    let buffer = ""
    const decoder = new TextDecoder()
    for await (const chunk of proc.stdout) {
      buffer += decoder.decode(chunk, { stream: true })
      for (let end = buffer.indexOf("\n"); end >= 0; end = buffer.indexOf("\n")) {
        const line = buffer.slice(0, end)
        buffer = buffer.slice(end + 1)
        try {
          const answer = JSON.parse(line) as { id: number; results?: FileErrors[] }
          made.answered = true
          made.waiting.get(answer.id)?.(answer.results)
          made.waiting.delete(answer.id)
        } catch { /* not an answer */ }
      }
    }
  })()
  void proc.exited.then(() => {
    endedAlready(proc.pid)
    for (const resolve of made.waiting.values()) resolve(undefined)
    made.waiting.clear()
    if (checker === made) checker = undefined
  })
  return made
}

async function typescriptErrors(files: string[], signal?: AbortSignal): Promise<FileErrors[]> {
  const using = typescriptChecker()
  clearTimeout(using.idle)
  using.idle = setTimeout(() => { try { using.proc.kill() } catch {} }, IDLE_MS)
  ;(using.idle as { unref?: () => void }).unref?.()
  // The first check reads the whole project; later ones only what changed. Past this the edit's answer goes back
  // without them rather than holding the turn.
  const timeoutMs = using.answered ? 10_000 : 25_000
  const id = ++asked
  return new Promise((resolve) => {
    const finish = (results: FileErrors[] | undefined) => {
      clearTimeout(timer)
      signal?.removeEventListener("abort", stop)
      using.waiting.delete(id)
      resolve(results ?? [])
    }
    const stop = () => finish(undefined)
    const timer = setTimeout(() => finish(undefined), timeoutMs)
    signal?.addEventListener("abort", stop, { once: true })
    using.waiting.set(id, finish)
    try {
      using.proc.stdin.write(JSON.stringify({ id, files }) + "\n")
      // A checker that has died leaves a broken pipe; an EPIPE nothing catches would end the app.
      const flushed = using.proc.stdin.flush()
      if (flushed instanceof Promise) flushed.catch(() => finish(undefined))
    } catch {
      finish(undefined)
    }
  })
}

/**
 * What to add to an edit's result: the errors in the files it changed, or "" when there are none or nothing could
 * check them. `files` may be relative to `root`; deleted ones are skipped.
 */
export async function diagnosticsAfterEdit(root: string, files: string[], options: { signal?: AbortSignal } = {}): Promise<string> {
  const changed = [...new Set(files.map((file) => path.resolve(root, file)))].filter((file) => {
    try { return fs.statSync(file).isFile() } catch { return false }
  })
  const scripts = changed.filter((file) => TYPESCRIPT.test(file) && !/[\\/]node_modules[\\/]/.test(file) && typescriptFor(file))
  const others = changed.filter((file) => !TYPESCRIPT.test(file))
  if (!scripts.length && !others.length) return ""
  try {
    const [typed, served] = await Promise.all([
      scripts.length ? typescriptErrors(scripts, options.signal) : Promise.resolve([]),
      Promise.all(others.map((file) => lspErrors(root, file).catch(() => undefined))),
    ])
    if (options.signal?.aborted) return ""
    return report(root, [...typed, ...served.filter((each): each is FileErrors => Boolean(each))])
  } catch {
    return ""
  }
}

/** Stops the checker and every language server. */
export function stopDiagnostics() {
  if (checker) { try { checker.proc.kill() } catch {} }
  stopLanguageServers()
}
