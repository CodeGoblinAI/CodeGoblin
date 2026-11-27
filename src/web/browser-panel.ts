import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { spawn } from "../platform/process"
import { endWithApp, endedAlready } from "../platform/reaper"
import { Global } from "../platform/paths"
import { killTree } from "../core/tools"
import { normalAddress } from "../core/permission"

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
  Backspace: 8, Tab: 9, Enter: 13, Shift: 16, Control: 17, Alt: 18, Pause: 19, CapsLock: 20, Escape: 27, " ": 32, PageUp: 33, PageDown: 34, End: 35, Home: 36,
  ArrowLeft: 37, ArrowUp: 38, ArrowRight: 39, ArrowDown: 40, Insert: 45, Delete: 46, Meta: 91, ContextMenu: 93,
}

/** The same, by the physical key, for the punctuation and keypad keys (US layout, as Windows numbers them). */
const CODE_KEYS: Record<string, number> = {
  Semicolon: 186, Equal: 187, Comma: 188, Minus: 189, Period: 190, Slash: 191, Backquote: 192, BracketLeft: 219, Backslash: 220,
  BracketRight: 221, Quote: 222, IntlBackslash: 226, NumpadMultiply: 106, NumpadAdd: 107, NumpadSubtract: 109, NumpadDecimal: 110,
  NumpadDivide: 111, NumpadEnter: 13,
  ...Object.fromEntries(Array.from({ length: 10 }, (_, digit) => ["Numpad" + digit, 96 + digit])),
  ...Object.fromEntries(Array.from({ length: 12 }, (_, n) => ["F" + (n + 1), 112 + n])),
}

/**
 * The Windows key number for a key. The browser the panel is shown in already knows it (KeyboardEvent.keyCode),
 * so that comes first; then the key's name, then where it is on the keyboard. A character's own code is not one:
 * "." is 46, which is Delete, and ' ( % & $ # " ! are the arrows, Home, End and Page Up/Down - typed as text, they
 * did what those keys do instead (Shawn: "I can't select the period key").
 */
export function virtualKeyCode(key: string, code: string, keyCode?: number): number {
  if (keyCode && Number.isInteger(keyCode) && keyCode > 0 && keyCode !== 229) return keyCode
  if (KEY_CODES[key] !== undefined) return KEY_CODES[key]
  if (CODE_KEYS[code] !== undefined) return CODE_KEYS[code]
  const physical = /^Key([A-Z])$/.exec(code)?.[1] ?? /^Digit(\d)$/.exec(code)?.[1]
  if (physical) return physical.charCodeAt(0)
  return /^[a-z0-9]$/i.test(key) ? key.toUpperCase().charCodeAt(0) : 0
}

/** What a copy takes from the page: the selected text of the field being typed in, else of the page. A password's is not taken. */
const SELECTED_TEXT = `(() => {
  const pick = (doc) => {
    let el = doc.activeElement
    while (el && el.shadowRoot && el.shadowRoot.activeElement) el = el.shadowRoot.activeElement
    if (el && el.tagName === "IFRAME") { try { return el.contentDocument ? pick(el.contentDocument) : "" } catch { return "" } }
    if (el && (el.tagName === "TEXTAREA" || el.tagName === "INPUT")) {
      if (el.type === "password") return ""
      try { if (typeof el.selectionStart === "number") return el.value.slice(el.selectionStart, el.selectionEnd) } catch {}
    }
    return String(doc.getSelection ? doc.getSelection() : "")
  }
  return pick(document)
})()`

/**
 * The dropdown under a point, if one is there. A Chrome without a window draws a <select>'s list nowhere, so the
 * panel draws it instead; pages in frames of the same site are looked into, and a shadow root's.
 */
const SELECT_AT = `function (x, y) {
  let doc = document, left = 0, top = 0
  for (let depth = 0; depth < 6 && doc; depth++) {
    let el = doc.elementFromPoint(x - left, y - top)
    while (el && el.shadowRoot) { const inner = el.shadowRoot.elementFromPoint(x - left, y - top); if (!inner || inner === el) break; el = inner }
    if (!el) return null
    if (el.tagName === "IFRAME") {
      let inner = null
      try { inner = el.contentDocument } catch {}
      const box = el.getBoundingClientRect()
      left += box.left + el.clientLeft
      top += box.top + el.clientTop
      doc = inner
      continue
    }
    const select = el.closest("select")
    return select && !select.multiple && select.size <= 1 && !select.disabled ? select : null
  }
  return null
}`

const DESCRIBE_SELECT = `function () {
  const box = this.getBoundingClientRect()
  let x = box.left, y = box.top
  for (let view = this.ownerDocument.defaultView; view && view.frameElement; view = view.parent) {
    const frame = view.frameElement.getBoundingClientRect()
    x += frame.left + view.frameElement.clientLeft
    y += frame.top + view.frameElement.clientTop
  }
  this.focus()
  return {
    x, y, width: box.width, height: box.height, selected: this.selectedIndex,
    options: Array.from(this.options, (option) => ({
      label: option.label || option.text,
      disabled: option.disabled || !!option.closest("optgroup[disabled]"),
      group: option.parentElement && option.parentElement.tagName === "OPTGROUP" ? option.parentElement.label : "",
    })),
  }
}`

/** Choosing as a person does: the value changes, and the page hears input and change. */
const CHOOSE = `function (index) {
  if (this.selectedIndex === index) return
  this.selectedIndex = index
  this.dispatchEvent(new Event("input", { bubbles: true }))
  this.dispatchEvent(new Event("change", { bubbles: true }))
}`

/** A file picked for a page's upload button keeps its own name, in a folder of its own. */
export function uploadName(name: string): string {
  // Not path.basename: on Windows it reads "a:" as a drive and drops it.
  const base = String(name).split(/[\\/]/).pop() ?? ""
  return base.replace(/[<>:"/\\|?*\u0000-\u001f]/g, "_").replace(/^\.+$/, "_").slice(-150) || "file"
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

  /**
   * Where a page must not go by itself (web/serve.ts: browserAddressAsks). Only the address the model names is asked
   * about; a page it opens can redirect, be clicked through or set location to a file outside the project or to
   * CodeGoblin's own page, and the snapshot tools then read it. A tab that lands on one is blanked, unless that
   * address was approved or typed by the person (allow).
   */
  guard?: (url: string) => boolean
  private allowed = new Set<string>()
  /** The last page a tab was stopped from showing, for the model's next look to be told. */
  blocked?: { url: string; at: number }
  /** An address the person typed, or a navigation the model was allowed to make: not blanked. */
  allow(url: string) {
    if (url) this.allowed.add(normalAddress(url))
  }
  /** Whether a page at this address may stay. */
  mayShow(url: string): boolean {
    // chrome-error:// is a page that failed to load, not somewhere it went: the model is told the load failed.
    if (/^chrome-error:/i.test(url)) return true
    return !url || !this.guard || this.allowed.has(normalAddress(url)) || !this.guard(url)
  }
  private landed(tab: Tab, url: string) {
    if (this.mayShow(url) || !tab.session) return
    this.blocked = { url, at: Date.now() }
    void this.send("Page.navigate", { url: "about:blank" }, tab.session).catch(() => {})
  }
  /** Every open page's address, asked of the browser now. */
  async addresses(): Promise<string[]> {
    if (this.state !== "on") return []
    const { targetInfos } = await this.send("Target.getTargets").catch(() => ({ targetInfos: [] }))
    return (targetInfos as { type: string; url: string }[]).filter((info) => info.type === "page").map((info) => info.url)
  }
  private shown?: string
  private viewers = new Set<Viewer>()
  /** The panel's size in CSS pixels, and how many screen pixels each one is where it is shown. */
  private size = { width: 1000, height: 700, ratio: 1 }
  /** Whether a panel has said its size yet, and the density Chrome was started at (see density). */
  private sized = false
  private launchedRatio = 1
  private agent = ""
  private metadata?: Record<string, unknown>
  private starting?: Promise<void>
  private dialog?: { session: string; message: string; type: string }
  /** PNG while the page is still, JPEG while it moves (see paced). */
  private format: "png" | "jpeg" = "png"
  private frameTimes: number[] = []
  private settle?: ReturnType<typeof setTimeout>
  /** The person's clicks, wheel turns and keys, in the order they were made: a key up overtaking its key down sticks the key. */
  private inputs: Promise<void> = Promise.resolve()
  /** Who last used the page by hand, and when: an upload button they press asks them for a file, one the model presses does not. */
  private lastHand?: { viewer: Viewer; at: number }
  private choosing?: { session: string; objectId: string }
  private pressHeld = false
  private chooser?: { session: string; backendNodeId: number }
  private uploads = new Map<string, string>()
  private downloads = new Map<string, string>()
  /** Told whenever the state changes, so the model's tools can follow the browser on and off. */
  onState?: (state: PanelState) => void

  constructor(
    private profileDir: string = path.join(Global.Path.state, "browser-profile"),
    private chrome?: string,
    /** Where a page's downloads are saved, as a browser saves them. */
    readonly downloadDir: string = path.join(os.homedir(), "Downloads"),
  ) {
    // The title check must not keep a process alive on its own.
    ;(this.watching as { unref?: () => void }).unref?.()
  }

  private get uploadDir() {
    return path.join(path.dirname(this.profileDir), "browser-uploads")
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
      this.launchedRatio = this.density()
      this.child = spawn([
        chrome, "--headless=new", "--remote-debugging-port=0", "--remote-debugging-address=127.0.0.1", `--user-data-dir=${this.profileDir}`,
        "--no-first-run", "--no-default-browser-check", "--disable-blink-features=AutomationControlled",
        `--force-device-scale-factor=${this.launchedRatio}`,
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
      // A Chrome without a window saves nothing it downloads unless told where; it goes where a browser puts it.
      await this.send("Browser.setDownloadBehavior", { behavior: "allow", downloadPath: this.downloadDir, eventsEnabled: true }).catch(() => {})
      this.pruneUploads()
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
        if (tab) { tab.title = params.targetInfo.title; tab.url = params.targetInfo.url; this.broadcastState(); this.landed(tab, tab.url) }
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
        const png = typeof params.data === "string" && params.data.startsWith("iVBOR")
        const frame = JSON.stringify({ t: "frame", data: params.data, type: png ? "png" : "jpeg", width: params.metadata.deviceWidth, height: params.metadata.deviceHeight })
        for (const viewer of this.viewers) { try { viewer.send(frame) } catch {} }
        this.paced()
        break
      }
      case "Page.fileChooserOpened": {
        // Only for a person's own click: the model's upload_file answers its own chooser.
        const hand = this.lastHand
        if (!hand || Date.now() - hand.at > 2500 || !params.backendNodeId || !this.viewers.has(hand.viewer)) break
        this.chooser = { session: message.sessionId!, backendNodeId: params.backendNodeId }
        try { hand.viewer.send(JSON.stringify({ t: "files", multiple: params.mode === "selectMultiple" })) } catch {}
        break
      }
      case "Browser.downloadWillBegin":
        this.downloads.set(params.guid, params.suggestedFilename || "a file")
        this.note({ t: "download", state: "started", name: this.downloads.get(params.guid), folder: this.downloadDir })
        break
      case "Browser.downloadProgress":
        if (params.state === "completed" || params.state === "canceled") {
          this.note({ t: "download", state: params.state, name: this.downloads.get(params.guid) ?? "a file", folder: this.downloadDir })
          this.downloads.delete(params.guid)
        }
        break
      case "Page.frameNavigated": {
        // A page the panel is not showing went somewhere: it is what the model is working on, so the panel follows it.
        if (params.frame.parentId) break
        const tab = [...this.tabs.values()].find((each) => each.session === message.sessionId)
        if (tab) this.landed(tab, params.frame.url)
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
      // An upload button opens no picker in a Chrome without a window; the panel asks for the file instead.
      await this.send("Page.setInterceptFileChooserDialog", { enabled: true }, sessionId).catch(() => {})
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
    // Laid out at the panel's size and drawn at the screen's own density, so a picture pixel is a screen pixel.
    await this.send("Emulation.setDeviceMetricsOverride", { width: this.size.width, height: this.size.height, deviceScaleFactor: this.size.ratio, mobile: false }, tab.session)
    this.format = "png"
    this.frameTimes = []
    clearTimeout(this.settle)
    await this.cast(tab.session)
    this.broadcastState()
  }

  private cast(session: string) {
    return this.send("Page.startScreencast", {
      format: this.format, ...(this.format === "jpeg" ? { quality: 85 } : {}),
      maxWidth: Math.round(this.size.width * this.launchedRatio), maxHeight: Math.round(this.size.height * this.launchedRatio), everyNthFrame: 1,
    }, session)
  }

  /**
   * Sharp while still, quick while moving. JPEG blurred small text - it drops the colour detail Chrome draws text
   * with, and "it seems blurry" was the result - while PNG keeps every pixel and is smaller still for a page of
   * text. A page that keeps moving (a video, an animation, a long scroll) switches to JPEG, and back to PNG once it
   * has been still for a moment, which also sends the still page again, sharp.
   */
  private paced() {
    const now = Date.now()
    this.frameTimes = this.frameTimes.filter((at) => now - at < 1000)
    this.frameTimes.push(now)
    // Typing makes a frame a key, a few a second; a video or a scroll makes far more.
    if (this.format === "png" && this.frameTimes.length >= 14) void this.recast("jpeg")
    if (this.format === "jpeg") {
      clearTimeout(this.settle)
      this.settle = setTimeout(() => void this.recast("png"), 350)
    }
  }

  private async recast(format: "png" | "jpeg") {
    const session = this.tabs.get(this.shown ?? "")?.session
    if (this.format === format || !session) return
    this.format = format
    this.frameTimes = []
    await this.send("Page.stopScreencast", {}, session).catch(() => {})
    if (this.tabs.get(this.shown ?? "")?.session === session) await this.cast(session).catch(() => {})
  }

  /**
   * The screen's density (1.25 at 125% scaling) to start Chrome at. Its live picture is drawn at the density its
   * window was started with, whatever a page is told: started at 1 and shown on a 125% screen, every frame was
   * stretched by a quarter, and blurred. It is what the panel last said, kept for a Chrome the model starts before
   * a panel is open. One moved to a screen of another density keeps working, a little soft until Chrome restarts.
   */
  private density(): number {
    if (this.sized) return this.size.ratio
    try {
      const kept = Number(JSON.parse(fs.readFileSync(this.densityFile, "utf8")).ratio)
      if (kept >= 0.5 && kept <= 3) return kept
    } catch {}
    return 1
  }
  private get densityFile() {
    return path.join(path.dirname(this.profileDir), "browser-panel.json")
  }
  private rememberDensity(ratio: number) {
    try { fs.mkdirSync(path.dirname(this.densityFile), { recursive: true }); fs.writeFileSync(this.densityFile, JSON.stringify({ ratio })) } catch {}
  }

  /** Something for whoever is watching: a download started or finished. */
  private note(message: Record<string, unknown>) {
    const text = JSON.stringify(message)
    for (const viewer of this.viewers) { try { viewer.send(text) } catch {} }
  }

  /** A file the person picked for a page's upload button, kept until the page has it. Answers a token for it. */
  async upload(name: string, body: ReadableStream<Uint8Array> | null): Promise<string> {
    const token = crypto.randomUUID()
    const folder = path.join(this.uploadDir, Date.now() + "-" + token.slice(0, 8))
    fs.mkdirSync(folder, { recursive: true })
    const file = path.join(folder, uploadName(name))
    const out = fs.createWriteStream(file)
    try {
      if (body) for await (const chunk of body as unknown as AsyncIterable<Uint8Array>) if (!out.write(chunk)) await new Promise<void>((resolve) => out.once("drain", () => resolve()))
    } finally {
      await new Promise((resolve) => out.end(resolve))
    }
    this.uploads.set(token, file)
    return token
  }

  /** Uploads from before today go: a page that wanted one has long since read it. Only this folder's own are touched. */
  private pruneUploads() {
    try {
      const cutoff = Date.now() - 86_400_000
      for (const name of fs.readdirSync(this.uploadDir)) {
        const made = Number(/^(\d{13})-[0-9a-f]{8}$/.exec(name)?.[1])
        if (made && made < cutoff) fs.rmSync(path.join(this.uploadDir, name), { recursive: true, force: true })
      }
    } catch {}
  }

  /** The dropdown at a point, described for the panel to draw; undefined when the point is not on one. */
  private async choicesAt(session: string, x: number, y: number) {
    try {
      const found = await this.send("Runtime.evaluate", { expression: `(${SELECT_AT})(${x}, ${y})`, objectGroup: "cg-panel-select" }, session)
      const objectId = found.result?.objectId
      if (!objectId) return undefined
      const described = await this.send("Runtime.callFunctionOn", { objectId, functionDeclaration: DESCRIBE_SELECT, returnByValue: true }, session)
      if (!described.result?.value) return undefined
      this.choosing = { session, objectId }
      return described.result.value as Record<string, unknown>
    } catch {
      return undefined
    }
  }

  private async selectedText(session: string): Promise<string> {
    try {
      const found = await this.send("Runtime.evaluate", { expression: SELECTED_TEXT, returnByValue: true }, session)
      return typeof found.result?.value === "string" ? found.result.value : ""
    } catch {
      return ""
    }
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
    // Typed by the person, or opened by the model's open_browser, which was asked about: it may stay.
    this.allow(addressFor(address))
    await this.send("Page.navigate", { url: addressFor(address) }, tab.session)
  }

  /** What the panel sends: a click, a wheel turn, a key, an address, a tab chosen, a new size. `from` is the panel that sent it. */
  async message(text: string, from?: Viewer) {
    let input: Record<string, any>
    try { input = JSON.parse(text) } catch { return }
    if (input.t === "mouse" || input.t === "wheel" || input.t === "key" || input.t === "text") {
      if (from && (input.t !== "mouse" || input.type !== "mouseMoved")) this.lastHand = { viewer: from, at: Date.now() }
      const turn = this.inputs.then(() => this.hand(input, from)).catch(() => {})
      this.inputs = turn
      return turn
    }
    const session = this.tabs.get(this.shown ?? "")?.session
    try {
      switch (input.t) {
        case "start": await this.start(); break
        case "resize": {
          const width = Math.max(320, Math.min(2400, Math.round(Number(input.width) || 0)))
          const height = Math.max(240, Math.min(1800, Math.round(Number(input.height) || 0)))
          const ratio = Math.max(0.5, Math.min(3, Math.round((Number(input.ratio) || 1) * 100) / 100))
          if (ratio !== this.size.ratio || !this.sized) this.rememberDensity(ratio)
          this.sized = true
          if (width === this.size.width && height === this.size.height && ratio === this.size.ratio) break
          this.size = { width, height, ratio }
          if (this.shown) await this.show(this.shown)
          break
        }
        case "choose": {
          const choosing = this.choosing
          this.choosing = undefined
          if (!choosing) break
          const index = Number(input.index)
          if (Number.isInteger(index) && index >= 0) await this.send("Runtime.callFunctionOn", { objectId: choosing.objectId, functionDeclaration: CHOOSE, arguments: [{ value: index }] }, choosing.session).catch(() => {})
          await this.send("Runtime.releaseObjectGroup", { objectGroup: "cg-panel-select" }, choosing.session).catch(() => {})
          break
        }
        case "files": {
          const chooser = this.chooser
          this.chooser = undefined
          const files = (Array.isArray(input.tokens) ? input.tokens : []).map((token: unknown) => this.uploads.get(String(token))).filter(Boolean) as string[]
          if (chooser && files.length) await this.send("DOM.setFileInputFiles", { files, backendNodeId: chooser.backendNodeId }, chooser.session)
          break
        }
        case "navigate": await this.navigate(String(input.url ?? "")); break
        case "visit": {
          // A link from the conversation: a tab of its own, so the page the model is working in stays.
          await this.start()
          await Promise.all(this.adopting.values()).catch(() => {})
          const shown = this.tabs.get(this.shown ?? "")
          const address = addressFor(String(input.url ?? ""))
          // The person clicked it: it may stay.
          this.allow(address)
          if (shown?.session && (!shown.url || shown.url === "about:blank")) await this.send("Page.navigate", { url: address }, shown.session)
          else await this.send("Target.createTarget", { url: address })
          break
        }
        case "back": case "forward": {
          if (!session) break
          const history = await this.send("Page.getNavigationHistory", {}, session)
          const entry = history.entries[history.currentIndex + (input.t === "back" ? -1 : 1)]
          if (entry) await this.send("Page.navigateToHistoryEntry", { entryId: entry.id }, session)
          break
        }
        case "reload": if (session) await this.send("Page.reload", { ignoreCache: input.hard === true }, session); break
        case "tab": if (this.tabs.has(String(input.id))) await this.show(String(input.id)); break
        case "newTab": await this.send("Target.createTarget", { url: "about:blank" }); break
        case "closeTab": if (this.tabs.has(String(input.id))) await this.send("Target.closeTarget", { targetId: String(input.id) }); break
        case "dialog": if (this.dialog) await this.send("Page.handleJavaScriptDialog", { accept: input.accept === true, ...(typeof input.text === "string" ? { promptText: input.text } : {}) }, this.dialog.session); break
      }
    } catch (error) {
      // An input that fails (a page closing under it) is not worth ending anything over.
      if (input.t === "start" || input.t === "navigate" || input.t === "visit") { this.error = error instanceof Error ? error.message : String(error); this.broadcastState() }
    }
  }

  /** A click, a wheel turn, a key or pasted text, one at a time. */
  private async hand(input: Record<string, any>, from?: Viewer) {
    const session = this.tabs.get(this.shown ?? "")?.session
    if (!session) return
    switch (input.t) {
      case "mouse": {
        const x = Number(input.x) || 0, y = Number(input.y) || 0
        // A dropdown is drawn by the panel: the press opens its list there, and the page gets neither press nor release.
        if (input.type === "mousePressed" && (input.button ?? "left") === "left" && from) {
          const choices = await this.choicesAt(session, x, y)
          if (choices) { this.pressHeld = true; from.send(JSON.stringify({ t: "choices", ...choices })); return }
        }
        if (input.type === "mouseReleased" && this.pressHeld) { this.pressHeld = false; return }
        await this.send("Input.dispatchMouseEvent", {
          type: input.type, x, y, modifiers: Number(input.modifiers) || 0,
          button: input.button ?? "none", buttons: Number(input.buttons) || 0, clickCount: Number(input.clickCount) || 0,
        }, session)
        return
      }
      case "wheel":
        await this.send("Input.dispatchMouseEvent", { type: "mouseWheel", x: Number(input.x) || 0, y: Number(input.y) || 0, deltaX: Number(input.dx) || 0, deltaY: Number(input.dy) || 0, modifiers: Number(input.modifiers) || 0 }, session)
        return
      case "key": {
        const key = String(input.key ?? "")
        const code = String(input.code ?? "")
        const modifiers = Number(input.modifiers) || 0
        // AltGr is Ctrl+Alt on Windows: what it types (@ € { on many keyboards) is text, not a shortcut.
        const altGraph = input.altGraph === true
        const shortcut = !altGraph && (modifiers & 6) !== 0
        const down = input.type !== "keyUp"
        const typed = down && !shortcut ? (key === "Enter" ? "\r" : [...key].length === 1 ? key : undefined) : undefined
        // The page's clipboard is not this computer's: a copy or cut hands its selection to the panel, which puts it
        // on the clipboard. Read before the key, which for a cut removes it.
        if (down && shortcut && from && (/^[cx]$/i.test(key) || (key === "Insert" && modifiers & 2))) {
          const text = await this.selectedText(session)
          if (text) { try { from.send(JSON.stringify({ t: "copied", text })) } catch {} }
        }
        await this.send("Input.dispatchKeyEvent", {
          type: !down ? "keyUp" : typed ? "keyDown" : "rawKeyDown",
          key, code, windowsVirtualKeyCode: virtualKeyCode(key, code, Number(input.keyCode)), modifiers: altGraph ? modifiers & ~3 : modifiers,
          ...(typed ? { text: typed, unmodifiedText: typed } : {}),
          ...(input.location === 3 ? { isKeypad: true } : input.location === 1 || input.location === 2 ? { location: input.location } : {}),
          ...(input.repeat === true ? { autoRepeat: true } : {}),
        }, session)
        return
      }
      case "text":
        if (typeof input.text === "string") await this.send("Input.insertText", { text: input.text.slice(0, 100_000) }, session)
        return
    }
  }

  private ended(why: string) {
    // Already failed (a launch step threw, then its kill ended Chrome): the reason it failed stays on screen,
    // not "Chrome closed", which hid it.
    if (this.state === "off" || this.state === "failed") return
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
    this.choosing = undefined
    this.chooser = undefined
    this.pressHeld = false
    clearTimeout(this.settle)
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
