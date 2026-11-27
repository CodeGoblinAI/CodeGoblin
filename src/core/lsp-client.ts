/**
 * A language server's errors for a file, for languages other than TypeScript: Python (pyright, basedpyright, ty),
 * Go (gopls), Rust (rust-analyzer), C and C++ (clangd). Only a server already installed (on PATH) is used -
 * nothing is downloaded - and without one a file is simply not checked.
 *
 * Speaks the Language Server Protocol over the server's stdin and stdout: opens the file (or sends its new text),
 * then waits for the diagnostics the server publishes for it. One server per project and language, kept while it is
 * used and stopped when it has not been for a while.
 */
import fs from "node:fs"
import path from "node:path"
import { pathToFileURL } from "node:url"
import type { Subprocess } from "bun"
import { endWithApp, endedAlready } from "../platform/reaper"
import type { FileErrors } from "./diagnostics-worker"

/** A server: how to start it, the files it checks, and their language id. */
export type ServerSpec = { name: string; command: string[]; extensions: string[]; languageId: (extension: string) => string }

const SERVERS: { name: string; extensions: string[]; languageId: (extension: string) => string; candidates: string[][] }[] = [
  { name: "python", extensions: [".py", ".pyi"], languageId: () => "python", candidates: [["pyright-langserver", "--stdio"], ["basedpyright-langserver", "--stdio"], ["ty", "server"]] },
  { name: "go", extensions: [".go"], languageId: () => "go", candidates: [["gopls"]] },
  { name: "rust", extensions: [".rs"], languageId: () => "rust", candidates: [["rust-analyzer"]] },
  { name: "c", extensions: [".c", ".h", ".cc", ".cpp", ".cxx", ".hpp", ".hh", ".hxx"], languageId: (extension) => (extension === ".c" || extension === ".h" ? "c" : "cpp"), candidates: [["clangd"]] },
]

/** The installed server for a file, if there is one. */
export function serverFor(file: string, which: (bin: string) => string | null = (bin) => Bun.which(bin)): ServerSpec | undefined {
  const extension = path.extname(file).toLowerCase()
  const entry = SERVERS.find((each) => each.extensions.includes(extension))
  if (!entry) return undefined
  for (const [bin, ...args] of entry.candidates) {
    const found = which(bin!)
    // An npm shim (pyright-langserver.cmd) is a batch file, which only cmd can start.
    if (found) return { name: entry.name, extensions: entry.extensions, languageId: entry.languageId, command: /\.(cmd|bat)$/i.test(found) ? ["cmd.exe", "/d", "/s", "/c", found, ...args] : [found, ...args] }
  }
  return undefined
}

type Diagnostic = { range: { start: { line: number; character: number } }; severity?: number; message: string }
type Published = { version?: number; diagnostics: Diagnostic[]; at: number }

const IDLE_MS = 10 * 60_000

class Server {
  private proc: Subprocess<"pipe", "pipe", "ignore">
  private next = 1
  private calls = new Map<number, (result: unknown) => void>()
  private published = new Map<string, Published>()
  private watchers = new Set<() => void>()
  private opened = new Map<string, number>()
  private idle?: ReturnType<typeof setTimeout>
  ready: Promise<void>
  dead = false

  constructor(readonly spec: ServerSpec, readonly root: string, private onGone: () => void) {
    this.proc = Bun.spawn(spec.command, { cwd: root, stdin: "pipe", stdout: "pipe", stderr: "ignore", windowsHide: true })
    endWithApp(this.proc.pid)
    void this.proc.exited.then(() => this.gone())
    void this.read()
    const rootUri = pathToFileURL(root).href
    this.ready = this.request("initialize", {
      processId: process.pid,
      rootUri,
      workspaceFolders: [{ uri: rootUri, name: path.basename(root) }],
      capabilities: {
        textDocument: { synchronization: { didSave: true }, publishDiagnostics: { versionSupport: true } },
        workspace: { configuration: true, workspaceFolders: true },
      },
    }).then(() => this.notify("initialized", {}))
  }

  private gone() {
    if (this.dead) return
    this.dead = true
    clearTimeout(this.idle)
    endedAlready(this.proc.pid)
    for (const resolve of this.calls.values()) resolve(undefined)
    this.calls.clear()
    for (const watch of this.watchers) watch()
    this.onGone()
  }

  stop() {
    if (this.dead) return
    // Ended, not asked to exit: a message written as it dies fails with EPIPE, an error nothing would catch.
    this.gone()
    try { this.proc.kill() } catch {}
  }

  /** Kept while used; stopped once it has not been for ten minutes, so an idle server holds no memory. */
  touch() {
    clearTimeout(this.idle)
    this.idle = setTimeout(() => this.stop(), IDLE_MS)
    ;(this.idle as { unref?: () => void }).unref?.()
  }

  private send(message: object) {
    if (this.dead) return
    const body = Buffer.from(JSON.stringify({ jsonrpc: "2.0", ...message }), "utf8")
    // A server that has died since leaves a broken pipe: the write fails, here or when flushed, and is let go -
    // uncaught, an EPIPE ends the whole app.
    try {
      this.proc.stdin.write(`Content-Length: ${body.length}\r\n\r\n`)
      this.proc.stdin.write(body)
      const flushed = this.proc.stdin.flush()
      if (flushed instanceof Promise) flushed.catch(() => {})
    } catch {
      this.stop()
    }
  }

  private request(method: string, params: unknown): Promise<unknown> {
    const id = this.next++
    return new Promise((resolve) => {
      this.calls.set(id, resolve)
      this.send({ id, method, params })
    })
  }

  private notify(method: string, params: unknown) {
    this.send({ method, params })
  }

  private async read() {
    let pending = Buffer.alloc(0)
    for await (const chunk of this.proc.stdout) {
      pending = Buffer.concat([pending, Buffer.from(chunk)])
      for (;;) {
        const split = pending.indexOf("\r\n\r\n")
        if (split < 0) break
        const length = Number(/content-length:\s*(\d+)/i.exec(pending.subarray(0, split).toString("ascii"))?.[1] ?? NaN)
        if (!Number.isFinite(length)) { pending = pending.subarray(split + 4); continue }
        if (pending.length < split + 4 + length) break
        const body = pending.subarray(split + 4, split + 4 + length).toString("utf8")
        pending = pending.subarray(split + 4 + length)
        try { this.received(JSON.parse(body)) } catch { /* a message that is not JSON is skipped */ }
      }
    }
  }

  private received(message: { id?: number | string; method?: string; params?: any; result?: unknown }) {
    if (message.method === "textDocument/publishDiagnostics") {
      const params = message.params as { uri: string; version?: number; diagnostics: Diagnostic[] }
      this.published.set(params.uri.toLowerCase(), { version: params.version, diagnostics: params.diagnostics ?? [], at: Date.now() })
      for (const watch of this.watchers) watch()
      return
    }
    // A request from the server: answered plainly, so it does not wait on a client that will never reply.
    if (message.method && message.id !== undefined) {
      const result = message.method === "workspace/configuration" ? ((message.params?.items as unknown[]) ?? []).map(() => null) : null
      this.send({ id: message.id, result })
      return
    }
    if (typeof message.id === "number") {
      this.calls.get(message.id)?.(message.result)
      this.calls.delete(message.id)
    }
  }

  /** The file's errors once the server has published diagnostics for its current text, or undefined by `timeoutMs`. */
  async errors(file: string, timeoutMs: number): Promise<FileErrors | undefined> {
    this.touch()
    const deadline = Date.now() + timeoutMs
    const started = await Promise.race([this.ready.then(() => true), new Promise<false>((resolve) => setTimeout(() => resolve(false), timeoutMs))])
    if (!started || this.dead) return undefined
    let text: string
    try { text = fs.readFileSync(file, "utf8") } catch { return undefined }
    const uri = pathToFileURL(file).href
    const key = uri.toLowerCase()
    const sentAt = Date.now()
    const version = (this.opened.get(key) ?? 0) + 1
    if (version === 1) this.notify("textDocument/didOpen", { textDocument: { uri, languageId: this.spec.languageId(path.extname(file).toLowerCase()), version, text } })
    else this.notify("textDocument/didChange", { textDocument: { uri, version }, contentChanges: [{ text }] })
    this.notify("textDocument/didSave", { textDocument: { uri }, text })
    this.opened.set(key, version)
    // Fresh: published after this text was sent, for this version when the server says which. Then a short settle,
    // since some servers publish twice (syntax first, then types).
    const fresh = () => {
      const seen = this.published.get(key)
      return seen && seen.at >= sentAt && (seen.version === undefined || seen.version >= version) ? seen : undefined
    }
    await new Promise<void>((resolve) => {
      let settle: ReturnType<typeof setTimeout> | undefined
      const done = () => { clearTimeout(settle); clearTimeout(limit); this.watchers.delete(watch); resolve() }
      const watch = () => {
        if (this.dead) return done()
        if (!fresh()) return
        clearTimeout(settle)
        settle = setTimeout(done, 300)
      }
      const limit = setTimeout(done, Math.max(0, deadline - Date.now()))
      this.watchers.add(watch)
      watch()
    })
    const seen = fresh()
    if (!seen) return undefined
    const errors = seen.diagnostics
      .filter((diagnostic) => (diagnostic.severity ?? 1) === 1)
      .map((diagnostic) => ({ line: diagnostic.range.start.line + 1, col: diagnostic.range.start.character + 1, message: diagnostic.message.replace(/\s+/g, " ").trim() }))
    return { file, errors }
  }
}

const servers = new Map<string, Server>()

/** A file's errors from its installed language server, or undefined: none installed, or no answer in time. */
export async function lspErrors(root: string, file: string, options: { timeoutMs?: number; spec?: ServerSpec } = {}): Promise<FileErrors | undefined> {
  const spec = options.spec ?? serverFor(file)
  if (!spec) return undefined
  const key = root.toLowerCase() + "|" + spec.command.join(" ")
  let server = servers.get(key)
  const first = !server
  if (!server) {
    try {
      server = new Server(spec, root, () => servers.delete(key))
    } catch {
      return undefined
    }
    servers.set(key, server)
  }
  // A server's first answer includes starting it and reading the project: given longer.
  return server.errors(file, options.timeoutMs ?? (first ? 20_000 : 6_000))
}

/** Stops every language server (the app closing, or a test done with them). */
export function stopLanguageServers() {
  for (const server of servers.values()) server.stop()
  servers.clear()
}
