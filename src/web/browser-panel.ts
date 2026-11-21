import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { spawn } from "../platform/process"
import { endWithApp, endedAlready } from "../platform/reaper"
import { Global } from "../platform/paths"
import { killTree } from "../core/tools"

/**
 * The browser beside the conversation, in the web app.
 *
 * Antigravity, Claude and Codex show a browser in their own window; this app is a page in the person's browser, which
 * cannot frame most sites (they forbid it). So the browser is a Chrome CG-Next starts without a window, and the panel is
 * a live picture of its page: frames come over the DevTools protocol's screencast, and clicks, wheel turns and keys go
 * back the same way. The model drives the same Chrome through the DevTools MCP server (--browserUrl), so the person
 * watches it work and can take over - sign in, solve a check, click something - in the same page.
 *
 * Its profile is CG-Next's own (state/browser-profile, shared with /browser on): sites signed in to there stay signed
 * in. Nothing of the person's everyday Chrome is touched. Started when the panel is opened or the model asks for it,
 * and ended with the app: a Chrome nobody asked for is memory taken for nothing.
 */

export type PanelState = "off" | "starting" | "on" | "failed"
type Tab = { id: string; title: string; url: string; session?: string }
export type Viewer = { send: (text: string) => void }

const NEWLINE = String.fromCharCode(10)

/** Chrome, else Edge or Chromium: a browser the DevTools protocol can drive. Undefined when there is none. */
export function findChrome(env: NodeJS.ProcessEnv = process.env, platform: string = process.platform, exists: (file: string) => boolean = fs.existsSync): string | undefined {
  const candidates: string[] = []
  if (platform === "win32") {
    for (const base of [env.PROGRAMFILES, env["PROGRAMFILES(X86)"], env.LOCALAPPDATA].filter(Boolean) as string[]) {
      candidates.push(path.join(base, "Google", "Chrome", "Application", "chrome.exe"))
    }
    for (const base of [env["PROGRAMFILES(X86)"], env.PROGRAMFILES].filter(Boolean) as string[]) candidates.push(path.join(base, "Microsoft", "Edge", "Application", "msedge.exe"))
  } else if (platform === "darwin") {
    candidates.push("/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", "/Applications/Chromium.app/Contents/MacOS/Chromium", "/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge")
  } else {
    for (const dir of (env.PATH ?? "").split(":").filter(Boolean)) {
      for (const name of ["google-chrome", "google-chrome-stable", "chromium", "chromium-browser", "microsoft-edge"]) candidates.push(path.join(dir, name))
    }
  }
  return candidates.find((file) => exists(file))
}

/**
 * What the address bar was given, as an address: a URL as it is, a bare host with https in front, anything else a
 * search. "localhost:3000" is a host; "how to cook rice" is not.
 */
export function addressFor(typed: string): string {
  const text = typed.trim()
  if (!text) return "about:blank"
  if (/^[a-z][a-z0-9+.-]*:/i.test(text) && !/^localhost:\d/i.test(text)) return text
  if (!/\s/.test(text) && (/^localhost(:\d+)?(\/|$)/i.test(text) || /^\d{1,3}(\.\d{1,3}){3}(:\d+)?(\/|$)/.test(text) || /^[^/]+\.[a-z]{2,}(:\d+)?(\/|$)/i.test(text))) {
    return (/^(localhost|\d)/i.test(text) ? "http://" : "https://") + text
  }
  return "https://www.google.com/search?q=" + encodeURIComponent(text)
}

/**
 * The browser's name and version as client hints say them (navigator.userAgentData, Sec-CH-UA). Overriding only the
 * user agent string empties those, and Google then took the panel for "not Chrome" and showed its "Choose Chrome"
 * box. They are filled in to match the browser actually running.
 */
export function agentMetadata(browser: string, executable: string, platform: string = process.platform, arch: string = process.arch, release: string = os.release()) {
  const full = /\/([\d.]+)/.exec(browser)?.[1] ?? "0.0.0.0"
  const major = full.split(".")[0]!
  const name = /msedge|edge/i.test(path.basename(executable)) ? "Microsoft Edge" : /chromium/i.test(executable) ? undefined : "Google Chrome"
  const brands = [...(name ? [{ brand: name, version: major }] : []), { brand: "Chromium", version: major }, { brand: "Not_A Brand", version: "24" }]
  const build = Number(release.split(".")[2] ?? 0)
  return {
    brands,
    fullVersionList: brands.map((brand) => ({ brand: brand.brand, version: brand.brand === "Not_A Brand" ? "24.0.0.0" : full })),
    fullVersion: full,
    platform: platform === "win32" ? "Windows" : platform === "darwin" ? "macOS" : "Linux",
    // Windows 11 says 15 or more, 10 says 10; elsewhere it is left out.
    platformVersion: platform === "win32" ? (build >= 22000 ? "15.0.0" : "10.0.0") : "",
    architecture: arch === "arm64" ? "arm" : "x86",
    bitness: arch === "ia32" ? "32" : "64",
    model: "",
    mobile: false,
    wow64: false,
  }
}

/** windowsVirtualKeyCode the protocol wants for keys a page reacts to by code rather than text. */
const KEY_CODES: Record<string, number> = {
  Backspace: 8, Tab: 9, Enter: 13, Shift: 16, Control: 17, Alt: 18, Escape: 27, " ": 32, PageUp: 33, PageDown: 34, End: 35, Home: 36,
  ArrowLeft: 37, ArrowUp: 38, ArrowRight: 39, ArrowDown: 40, Delete: 46, Meta: 91,
}

export class BrowserPanel {
  state: PanelState = "off"
  error?: string
  port = 0
  private child?: ReturnType<typeof spawn>
  private socket?: WebSocket
  private calls = new Map<number, { resolve: (value: any) => void; reject: (error: Error) => void }>()
  private counter = 0
  private tabs = new Map<string, Tab>()
  private shown?: string
  private viewers = new Set<Viewer>()
  private size = { width: 1000, height: 700 }
  private agent = ""
  private metadata?: Record<string, unknown>
  private starting?: Promise<void>
  private dialog?: { session: string; message: string; type: string }
  /** Told whenever the state changes, so the model's tools can follow the browser on and off. */
  onState?: (state: PanelState) => void

  constructor(private profileDir: string = path.join(Global.Path.state, "browser-profile"), private chrome?: string) {
    // The title check must not keep a process alive on its own.
    ;(this.watching as { unref?: () => void }).unref?.()
  }

  /** The address the DevTools MCP server connects to, once the panel is on. */
  browserUrl(): string | undefined {
    return this.state === "on" && this.port ? `http://127.0.0.1:${this.port}` : undefined
  }

  /** Starts it, once; a second call waits for the first. */
  start(): Promise<void> {
    if (this.state === "on") return Promise.resolve()
    if (this.starting) return this.starting
    this.starting = this.launch().finally(() => { this.starting = undefined })
    return this.starting
  }

  private async launch() {
    this.state = "starting"
    this.error = undefined
    this.broadcastState()
    try {
      const chrome = this.chrome ?? findChrome()
      if (!chrome) throw new Error("no Chrome, Edge or Chromium was found on this computer - install Chrome and open the browser again")
      fs.mkdirSync(this.profileDir, { recursive: true })
      // A port number left from the last run would be read before the new one is written.
      try { fs.rmSync(path.join(this.profileDir, "DevToolsActivePort"), { force: true }) } catch {}
      this.child = spawn([
        chrome, "--headless=new", "--remote-debugging-port=0", "--remote-debugging-address=127.0.0.1", `--user-data-dir=${this.profileDir}`,
        "--no-first-run", "--no-default-browser-check", "--disable-blink-features=AutomationControlled",
        "about:blank",
      ], { stdio: "ignore" })
      endWithApp(this.child.pid)
      // Chrome handed a profile another Chrome has open passes its arguments to that one and ends at once.
      const exited = new Promise<never>((_, reject) => this.child!.once("exit", (code) => reject(new Error(`Chrome ended at once (exit code ${code}) - if a /browser on Chrome is still open, it holds the same profile: close it and open the panel again`))))
      exited.catch(() => {})
      this.port = await Promise.race([this.readPort(), exited])
      const version = (await (await fetch(`http://127.0.0.1:${this.port}/json/version`)).json()) as { webSocketDebuggerUrl: string; "User-Agent": string }
      // A page told it is "HeadlessChrome" is a page that shows a bot check; the same Chrome, said plainly, is not.
      this.agent = version["User-Agent"].replace("HeadlessChrome", "Chrome")
      this.metadata = agentMetadata(String((version as { Browser?: string }).Browser ?? ""), chrome)
      await this.connect(version.webSocketDebuggerUrl)
      this.child.once("exit", () => this.ended("Chrome closed"))
      await this.send("Target.setDiscoverTargets", { discover: true })
      const { targetInfos } = await this.send("Target.getTargets")
      for (const info of targetInfos as { targetId: string; type: string; title: string; url: string }[]) if (info.type === "page") await this.adopt(info)
      await Promise.all(this.adopting.values())
      if (!this.tabs.size) await this.send("Target.createTarget", { url: "about:blank" })
      this.state = "on"
      this.broadcastState()
    } catch (error) {
      this.state = "failed"
      this.error = error instanceof Error ? error.message : String(error)
      this.kill()
      this.broadcastState()
      throw error
    }
  }

  private async readPort(): Promise<number> {
    const file = path.join(this.profileDir, "DevToolsActivePort")
    for (let waited = 0; waited < 20_000; waited += 100) {
      try {
        const port = Number(fs.readFileSync(file, "utf8").split(NEWLINE)[0])
        if (port > 0) return port
      } catch {}
      await new Promise((resolve) => setTimeout(resolve, 100))
    }
    throw new Error("Chrome did not open its DevTools port in 20 seconds")
  }

  private connect(url: string): Promise<void> {
    return new Promise((resolve, reject) => {
      const socket = new WebSocket(url)
      socket.onopen = () => { this.socket = socket; resolve() }
      socket.onerror = () => reject(new Error("could not connect to Chrome's DevTools"))
      socket.onclose = () => { if (this.socket === socket) this.ended("Chrome's DevTools connection closed") }
      socket.onmessage = (message) => this.received(JSON.parse(String(message.data)))
    })
  }

  private send(method: string, params: Record<string, unknown> = {}, session?: string): Promise<any> {
    const socket = this.socket
    if (!socket || socket.readyState !== WebSocket.OPEN) return Promise.reject(new Error("the browser is not running"))
    const id = ++this.counter
    socket.send(JSON.stringify({ id, method, params, ...(session ? { sessionId: session } : {}) }))
    return new Promise((resolve, reject) => {
      this.calls.set(id, { resolve, reject })
      setTimeout(() => { if (this.calls.delete(id)) reject(new Error(method + " got no answer")) }, 15_000)
    })
  }

  private received(message: { id?: number; result?: any; error?: { message: string }; method?: string; params?: any; sessionId?: string }) {
    if (message.id) {
      const call = this.calls.get(message.id)
      if (!call) return
      this.calls.delete(message.id)
      if (message.error) call.reject(new Error(message.error.message))
      else call.resolve(message.result ?? {})
      return
    }
    const params = message.params ?? {}
    switch (message.method) {
      case "Target.targetCreated":
        if (params.targetInfo.type === "page") void this.adopt(params.targetInfo, true).catch(() => {})
        break
      case "Target.targetInfoChanged": {
        const tab = this.tabs.get(params.targetInfo.targetId)
        if (tab) { tab.title = params.targetInfo.title; tab.url = params.targetInfo.url; this.broadcastState() }
        break
      }
      case "Target.targetDestroyed":
        this.adopting.delete(params.targetId)
        if (this.tabs.delete(params.targetId)) {
          if (this.shown === params.targetId) { this.shown = undefined; const next = [...this.tabs.keys()].at(-1); if (next) void this.show(next).catch(() => {}) }
          this.broadcastState()
        }
        break
      case "Page.screencastFrame": {
        void this.send("Page.screencastFrameAck", { sessionId: params.sessionId }, message.sessionId).catch(() => {})
        if (message.sessionId !== this.tabs.get(this.shown ?? "")?.session) break
        const frame = JSON.stringify({ t: "frame", data: params.data, width: params.metadata.deviceWidth, height: params.metadata.deviceHeight })
        for (const viewer of this.viewers) { try { viewer.send(frame) } catch {} }
        break
      }
      case "Page.frameNavigated": {
        // A page the panel is not showing went somewhere: it is what the model is working on, so the panel follows it.
        if (params.frame.parentId) break
        const tab = [...this.tabs.values()].find((each) => each.session === message.sessionId)
        if (tab && tab.id !== this.shown && params.frame.url !== "about:blank") void this.show(tab.id).catch(() => {})
        break
      }
      case "Page.loadEventFired":
      case "Page.domContentEventFired":
      case "Page.navigatedWithinDocument": {
        const tab = [...this.tabs.values()].find((each) => each.session === message.sessionId)
        if (tab) void this.refresh(tab)
        break
      }
      case "Page.javascriptDialogOpening":
        this.dialog = { session: message.sessionId!, message: params.message, type: params.type }
        this.broadcastState()
        break
      case "Page.javascriptDialogClosed":
        this.dialog = undefined
        this.broadcastState()
        break
    }
  }

  /**
   * A page to show and drive: attached to, told the plain user agent, and shown when it is new. Once per page:
   * Chrome reports a page that is already open both in the target list and as "created", and the second report
   * returning before the first had attached left the panel "on" with a page it could not yet navigate.
   */
  private adopting = new Map<string, Promise<void>>()
  private adopt(info: { targetId: string; title: string; url: string }, fresh = false): Promise<void> {
    const already = this.adopting.get(info.targetId)
    if (already) return already
    const work = (async () => {
      const tab: Tab = { id: info.targetId, title: info.title, url: info.url }
      this.tabs.set(tab.id, tab)
      const { sessionId } = await this.send("Target.attachToTarget", { targetId: tab.id, flatten: true })
      tab.session = sessionId
      await this.send("Emulation.setUserAgentOverride", { userAgent: this.agent, ...(this.metadata ? { userAgentMetadata: this.metadata } : {}) }, sessionId)
      await this.send("Page.enable", {}, sessionId)
      if (fresh || !this.shown) await this.show(tab.id)
      this.broadcastState()
    })()
    this.adopting.set(info.targetId, work)
    return work
  }

  private async show(id: string) {
    const tab = this.tabs.get(id)
    if (!tab?.session) return
    const before = this.tabs.get(this.shown ?? "")
    this.shown = id
    if (before?.session && before.id !== id) await this.send("Page.stopScreencast", {}, before.session).catch(() => {})
    await this.send("Emulation.setDeviceMetricsOverride", { width: this.size.width, height: this.size.height, deviceScaleFactor: 1, mobile: false }, tab.session)
    await this.send("Page.startScreencast", { format: "jpeg", quality: 72, maxWidth: this.size.width, maxHeight: this.size.height, everyNthFrame: 1 }, tab.session)
    this.broadcastState()
  }

  /**
   * A tab's title and address, read again. Chrome does not report a title as it changes (a page's own title is set
   * after it is "created", and scripts change it), so it is read when a page loads and, while the panel is watched,
   * every second and a half for the page on show.
   */
  private async refresh(tab: Tab) {
    try {
      const { targetInfo } = await this.send("Target.getTargetInfo", { targetId: tab.id })
      if (targetInfo.title === tab.title && targetInfo.url === tab.url) return
      tab.title = targetInfo.title
      tab.url = targetInfo.url
      this.broadcastState()
    } catch {}
  }
  private watching = setInterval(() => {
    const tab = this.tabs.get(this.shown ?? "")
    if (tab && this.viewers.size && this.state === "on") void this.refresh(tab)
  }, 1500)

  /** What the panel needs to draw its tabs and address bar. */
  snapshot() {
    const shown = this.tabs.get(this.shown ?? "")
    return {
      t: "state", state: this.state, error: this.error,
      tabs: [...this.tabs.values()].map(({ id, title, url }) => ({ id, title: title || url, url })),
      shown: this.shown, url: shown?.url ?? "",
      dialog: this.dialog ? { message: this.dialog.message, type: this.dialog.type } : undefined,
    }
  }

  private lastState?: PanelState
  private broadcastState() {
    if (this.lastState !== this.state) { this.lastState = this.state; try { this.onState?.(this.state) } catch {} }
    const text = JSON.stringify(this.snapshot())
    for (const viewer of this.viewers) { try { viewer.send(text) } catch {} }
  }

  addViewer(viewer: Viewer) {
    this.viewers.add(viewer)
    viewer.send(JSON.stringify(this.snapshot()))
  }

  removeViewer(viewer: Viewer) {
    this.viewers.delete(viewer)
  }

  /** Opens an address in the page being shown. */
  async navigate(address: string) {
    await this.start()
    await Promise.all(this.adopting.values()).catch(() => {})
    const tab = this.tabs.get(this.shown ?? "")
    if (!tab?.session) throw new Error("the browser has no page open")
    await this.send("Page.navigate", { url: addressFor(address) }, tab.session)
  }

  /** What the panel sends: a click, a wheel turn, a key, an address, a tab chosen, a new size. */
  async message(text: string) {
    let input: Record<string, any>
    try { input = JSON.parse(text) } catch { return }
    const session = this.tabs.get(this.shown ?? "")?.session
    try {
      switch (input.t) {
        case "start": await this.start(); break
        case "resize": {
          const width = Math.max(320, Math.min(2400, Math.round(Number(input.width) || 0)))
          const height = Math.max(240, Math.min(1800, Math.round(Number(input.height) || 0)))
          if (width === this.size.width && height === this.size.height) break
          this.size = { width, height }
          if (this.shown) await this.show(this.shown)
          break
        }
        case "mouse":
          if (!session) break
          await this.send("Input.dispatchMouseEvent", {
            type: input.type, x: Number(input.x) || 0, y: Number(input.y) || 0, modifiers: Number(input.modifiers) || 0,
            button: input.button ?? "none", buttons: Number(input.buttons) || 0, clickCount: Number(input.clickCount) || 0,
          }, session)
          break
        case "wheel":
          if (session) await this.send("Input.dispatchMouseEvent", { type: "mouseWheel", x: Number(input.x) || 0, y: Number(input.y) || 0, deltaX: Number(input.dx) || 0, deltaY: Number(input.dy) || 0 }, session)
          break
        case "key": {
          if (!session) break
          const key = String(input.key ?? "")
          const printable = [...key].length === 1
          const code = KEY_CODES[key] ?? (printable ? key.toUpperCase().charCodeAt(0) : Number(input.keyCode) || 0)
          const typed = input.type === "keyDown" && !(Number(input.modifiers) & 2 || Number(input.modifiers) & 4) ? (key === "Enter" ? "\r" : printable ? key : undefined) : undefined
          await this.send("Input.dispatchKeyEvent", {
            type: input.type === "keyUp" ? "keyUp" : typed ? "keyDown" : "rawKeyDown",
            key, code: String(input.code ?? ""), windowsVirtualKeyCode: code, modifiers: Number(input.modifiers) || 0,
            ...(typed ? { text: typed, unmodifiedText: typed } : {}),
          }, session)
          break
        }
        case "text": if (session && typeof input.text === "string") await this.send("Input.insertText", { text: input.text.slice(0, 100_000) }, session); break
        case "navigate": await this.navigate(String(input.url ?? "")); break
        case "back": case "forward": {
          if (!session) break
          const history = await this.send("Page.getNavigationHistory", {}, session)
          const entry = history.entries[history.currentIndex + (input.t === "back" ? -1 : 1)]
          if (entry) await this.send("Page.navigateToHistoryEntry", { entryId: entry.id }, session)
          break
        }
        case "reload": if (session) await this.send("Page.reload", {}, session); break
        case "tab": if (this.tabs.has(String(input.id))) await this.show(String(input.id)); break
        case "newTab": await this.send("Target.createTarget", { url: "about:blank" }); break
        case "closeTab": if (this.tabs.has(String(input.id))) await this.send("Target.closeTarget", { targetId: String(input.id) }); break
        case "dialog": if (this.dialog) await this.send("Page.handleJavaScriptDialog", { accept: input.accept === true, ...(typeof input.text === "string" ? { promptText: input.text } : {}) }, this.dialog.session); break
      }
    } catch (error) {
      // An input that fails (a page closing under it) is not worth ending anything over.
      if (input.t === "start" || input.t === "navigate") { this.error = error instanceof Error ? error.message : String(error); this.broadcastState() }
    }
  }

  private ended(why: string) {
    if (this.state === "off") return
    this.state = "failed"
    this.error = why
    this.kill()
    this.broadcastState()
  }

  private kill() {
    const socket = this.socket
    this.socket = undefined
    try { socket?.close() } catch {}
    for (const call of this.calls.values()) call.reject(new Error("the browser closed"))
    this.calls.clear()
    this.tabs.clear()
    this.adopting.clear()
    this.shown = undefined
    this.dialog = undefined
    if (this.child) { killTree(this.child); endedAlready(this.child.pid); this.child = undefined }
    this.port = 0
  }

  /** Closes Chrome; the panel says it is off. */
  stop() {
    this.kill()
    this.state = "off"
    this.error = undefined
    this.broadcastState()
  }
}
