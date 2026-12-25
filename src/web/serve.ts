/**
 * Web server.
 *
 * Serves the UI and exposes the same agent the TUI uses, so both surfaces
 * share one implementation rather than drifting apart.
 *
 *   bun run web
 */
import { file } from "bun"
import path from "node:path"
import { ASSETS } from "./assets"
import { compactConversation, localChatMessages, runAgent, type Message } from "../core/agent"
import { idleCompaction, idleKeepWindow, idleNote } from "../core/idle-compact"
import { keepPasted } from "../core/pasted"
import { cliStatuses } from "../core/cli-status"
import { isLocalChat } from "../core/local-provider"
import { findEngine, ownedModelsDir } from "../core/local-runtime"
import { LOCAL_CATALOG, currentDownload, downloadModel, gb as gbOf, isInstalled, lastDownload, progressText } from "../core/local-downloads"
import { localCommand } from "../core/local-command"
import { resolveStartupModel } from "../core/model-selection"
import { cliHandoff } from "../core/cli-handoff"
import { fetchBalance, balanceRows } from "../core/balance"
import { codexAccount, cachedCodexAccount, accountRows, startCodexLogin } from "../core/codex-account"
import { startCursorLogin } from "../core/cursor-sdk"
import { subscriptionAccount, cachedSubscriptionAccount, subscriptionRows } from "../core/subscription-account"
import { IMPORTERS, importSource } from "../core/conversation-import"
import { addSpend, conversationTokens, costOf, planCompaction, usage } from "../core/context"
import {
  PROVIDERS,
  resolveSelection,
  acceptsImages,
  allSelections,
  defaultSelection,
  selectionsByKind,
  kindOf,
  effortFor,
  effortLevels,
  effortProblem,
  takesEffort,
  exactSelection,
  pickerSection,
  refreshExperientialModels,
  refreshRefuselessModels,
  refreshLiveModels,
  refreshCatalog,
  activateCatalog,
  addressNotices,
  CONNECTABLE,
  keyPage,
  connectChoices,
} from "../core/providers"
import type { Model, Provider } from "../core/providers"
import { apiKey } from "../core/auth"
import * as auth from "../core/auth"
import * as sessions from "../core/sessions"
import { normaliseActivity, recordActivity } from "../core/session-activity"
import { DECISIONS, MODES, Permissions, askedFor, browserAddressAsks, refusalLabel, setAppPort, type Decision, type PermissionMode } from "../core/permission"
import { runTypedCommand, typedCommand } from "../core/user-shell"
import { BrowserConsent } from "./consent"
import { McpManager, withoutServers } from "../core/mcp"
import { BROWSER_SERVER, browserMode, browserStatus, panelBrowserServer, switchBrowser } from "../core/browser"
import { BrowserPanel, addressFor } from "./browser-panel"
import { loadRecentCommands, noteCommandUse } from "../core/command-rank"
import { BOOST_NOTE, SubagentManager, agentMention, listAgents, selectedAgent, agentSelection, type SubagentContext } from "../core/subagents"
import { configPath, checkpointEvery, idleCompactMin } from "../core/config"
import { customCommands, invocationItems, resolveInvocation } from "../core/invocations"
import { listSkills, skillIndex } from "../core/skills"
import { systemPrompt } from "../core/system-prompt"
import { expandMentions } from "../core/mention"
import { globFiles } from "../core/search"
import { History, describe as describeCheckpoint, nothingToDo } from "../core/undo"
import { changesIn, summarise } from "../core/changes"
import { THEMES, paletteOf } from "../core/theme"
import { withLook } from "./look"
import * as settingsStore from "../core/settings"
import { USAGE_NOTICE, usageNoticeShown, usageStartup, usageStatusLine } from "../core/usage-stats"
import { endTerminal, releaseTerminal, reserveTerminal, startTerminal, terminalMessage, type TerminalSocket } from "./terminal"
import { isDirectory, recentProjects, rememberProject, sameFolder } from "../core/projects"
import { createWorktree, currentBranch, listWorktrees, localBranches, removeWorktree, repoRoot, switchBranch } from "../core/worktrees"
import { markRecent, pickerRows, toggleFavourite } from "../core/favourites"
import * as voice from "../core/voice"
import { contextTerms, joinStretches, recentText, tidyDictation } from "../core/voice-cleanup"
import * as jobs from "../core/jobs"
import { redactSecrets } from "../core/tools"
import { storedSecrets } from "../core/auth"
import { exportSession, sessionMarkdown } from "../core/export"
import { runMedia, MEDIA_KINDS, mediaMessage, withinMediaOutput } from "../core/media"
import {
  MEDIA_OPTIONS,
  optionsForModel,
  withValue,
  requireMediaSetting,
  loadMedia,
  saveMedia,
  DEFAULT,
} from "../core/media-settings"
import * as memory from "../core/memory"
import { runCommand, COMMANDS, COMMAND_ALIASES, PENDING_COMMANDS } from "../core/commands"
import { resolveInside } from "../core/tools"
import { InstallationVersion } from "../platform/version"

// The page and its files, as paths that hold from source and inside the built program (see assets.ts).
const page = ASSETS.page
/**
 * The project this server works in. It starts as the folder it was launched
 * from and changes with the project switcher; the process's own working
 * directory follows it, so everything that reads process.cwd() agrees.
 */
let root = process.cwd()
rememberProject(root)

/** Opens another project: only between turns, and only an existing folder. */
function switchProject(target: string): string | undefined {
  if (activeTurns.size) return "an answer is still running; switch once it finishes"
  const resolved = path.resolve(target)
  if (!isDirectory(resolved)) return "no such folder: " + target
  process.chdir(resolved)
  root = resolved
  // Undo history and the file list belong to the old tree.
  editsBySession.clear()
  fileList = { files: [], at: 0 }
  rememberProject(root)
  return undefined
}

function projectInfo() {
  const repo = repoRoot(root)
  return {
    current: { path: root, name: path.basename(root) || root, branch: repo ? currentBranch(root) : undefined, repo: Boolean(repo) },
    recent: recentProjects().filter((project) => !sameFolder(project.path, root)).slice(0, 12),
    worktrees: repo ? listWorktrees(root) : [],
    branches: repo ? localBranches(root) : [],
  }
}

/** Consent for every browser conversation; web/consent.ts says why it lives there. */
const consent = new BrowserConsent()

/**
 * The page sends its mode, and whether it is planning, with every message;
 * neither is kept between messages here. Anything unrecognised is Ask for
 * approval, never something that asks less.
 */
function withMode(permissions: Permissions, body: { mode?: string; planning?: boolean }): Permissions {
  permissions.mode = MODES.some((entry) => entry.id === body.mode) ? (body.mode as PermissionMode) : "ask"
  permissions.planning = body.planning === true
  return permissions
}

/**
 * MCP servers from codegoblin.jsonc, one set for every browser conversation,
 * connected in the background from startup. /mcp says how each is doing.
 */
const mcp = McpManager.fromConfig()

/**
 * The browser panel: one Chrome beside every conversation of this server (web/browser-panel.ts). The model drives it
 * through the DevTools MCP server, connected to that Chrome; when the Chrome goes - closed, or it crashed - so do
 * the model's browser tools.
 */
const panel = new BrowserPanel(undefined, undefined, process.env.CODEGOBLIN_DOWNLOADS || undefined)
// A page that goes by itself where going would have been asked about - a file outside the project, a secret, a
// browser page, this app's own page - is blanked (BrowserPanel.guard).
panel.guard = (url) => browserAddressAsks(url, root)
// Taken out to a window for a sign-in, it comes back by itself once that closes, and the model's browser tools with
// it, as opening the panel connects them - unless another browser was chosen meanwhile (/browser on or mine).
let backFromWindow = false
panel.onState = (state) => {
  if ((state === "off" || state === "failed" || state === "window") && browserMode(mcp) === "panel") void mcp.remove(BROWSER_SERVER).catch(() => {})
  if (state === "window") backFromWindow = true
  else if (state === "failed") backFromWindow = false
  else if (state === "on" && backFromWindow) {
    backFromWindow = false
    if (!browserMode(mcp)) void openPanel().catch(() => {})
  }
}

/**
 * Opens the panel's Chrome and connects the model's browser tools to it. Says how it went. A second call while the
 * tools are still connecting (the panel opened by hand, then the model asking) waits for the same connection.
 */
let connectingTools: Promise<string | undefined> | undefined
async function openPanel(url?: string): Promise<string> {
  await panel.start()
  if (browserMode(mcp) !== "panel" && !connectingTools) {
    connectingTools = (async () => {
      // /browser on or mine gives way: one browser for the model, and this is the one the person can see.
      if (browserMode(mcp)) await mcp.remove(BROWSER_SERVER)
      else if (mcp.clients.some((client) => client.name === BROWSER_SERVER)) return "the panel is open, but an MCP server of your own is called browser, so the model's browser tools are that one's - /mcp shows it"
      await mcp.add(BROWSER_SERVER, panelBrowserServer(panel.browserUrl()!))
      return undefined
    })().finally(() => { connectingTools = undefined })
  }
  const problem = connectingTools ? await connectingTools : undefined
  if (problem) return problem
  if (url) await panel.navigate(url)
  return browserStatus(mcp)
}

/** Offered to the model while the panel is not open: the browser is one call away rather than a command to type. */
const OPEN_BROWSER = {
  type: "function" as const,
  function: {
    name: "open_browser",
    description:
      "Open the browser panel beside the conversation: a Chrome the user can see and use, with its own profile (sites " +
      "signed in to there stay signed in). Use it when a task needs a page driven - clicking, filling forms, signing in, " +
      "what a script renders - not to read a page, which webfetch does. Its tools (mcp__browser__*) are yours from your next step.",
    parameters: { type: "object", properties: { url: { type: "string", description: "A page to open first." } } },
  },
}

/**
 * The model's MCP tools, with open_browser among them while the panel is not open - not in a conversation where
 * the person switched the browser server off: calling it there reconnected the browser for every conversation.
 */
function withBrowserPanel(base: McpManager, off: string[] = []): McpManager {
  if (off.includes(BROWSER_SERVER)) return base
  const open = () => browserMode(mcp) === "panel" && mcp.statuses().some((server) => server.name === BROWSER_SERVER && server.status === "connected")
  return Object.assign(Object.create(base) as McpManager, {
    schema: () => (open() ? base.schema() : [OPEN_BROWSER, ...base.schema()]),
    // Still answered once open, to open a page in it: a model that calls it again should not be told it does not exist.
    has: (name: string) => name === "open_browser" || base.has(name),
    call: async (name: string, args: unknown) => {
      if (name !== "open_browser") {
        if (name.startsWith("mcp__browser__") && browserMode(mcp) === "panel") {
          // A navigation the model was allowed to make may stay where it lands (it was asked about if it had to be).
          const target = (args as { url?: unknown } | null)?.url
          if (typeof target === "string" && /^mcp__browser__(navigate_page|new_page)$/.test(name)) panel.allow(target)
          // Going somewhere else, closing or listing tabs is always let through: they are how the model gets away
          // from a page it may not read, and refusing them too left it stuck.
          const leaving = /^mcp__browser__(navigate_page|new_page|list_pages|close_page|select_page)$/.test(name)
          // A page that went somewhere it may not (a redirect, a click) is not read, whatever the tool.
          const stray = leaving ? undefined : (await panel.addresses()).find((address) => !panel.mayShow(address))
          if (stray) return `error: a page in the browser went to ${stray} by itself (a redirect, a link or a script). Opening that needs the user's approval: ask for it with navigate_page, which asks them. Nothing was read from it.`
          if (panel.blocked && Date.now() - panel.blocked.at < 60_000 && !leaving) {
            const was = panel.blocked.url
            panel.blocked = undefined
            return `error: a page in the browser went to ${was} by itself (a redirect, a link or a script) and was stopped there: going there needs the user's approval - ask for it with navigate_page. Look again once you have navigated somewhere else.`
          }
          // And after: a tool that moves the page and reads it in one go (a click that returns a snapshot) could
          // otherwise hand back the page it went to before the tab was blanked.
          const began = Date.now()
          const result = await base.call(name, args)
          const wentAway = panel.blocked && panel.blocked.at >= began ? panel.blocked.url : (await panel.addresses()).find((address) => !panel.mayShow(address))
          if (wentAway) {
            panel.blocked = undefined
            return `error: during ${name.slice("mcp__browser__".length)} a page in the browser went to ${wentAway} by itself (a redirect, a link or a script). What the tool returned is not shown, since it may come from that page: going there needs the user's approval - ask for it with navigate_page.`
          }
          return result
        }
        return base.call(name, args)
      }
      const url = typeof (args as { url?: unknown })?.url === "string" ? String((args as { url: string }).url) : undefined
      try {
        const said = await openPanel(url)
        if (browserMode(mcp) !== "panel" || !/^browser: on/.test(said)) return "error: " + said
        return `The browser panel is open beside the conversation${url ? " on " + addressFor(url) : ""}, and the user can see and use it. ` +
          "Its tools (mcp__browser__*) are yours from your next step: take_snapshot reads the page, click and fill act on its elements. " +
          "If a page asks the user to sign in or prove they are human, ask them to do it in the panel. Google refuses " +
          "to sign in there: for a Google sign-in, ask them to use the panel's \"Open in a window\" button (↗)."
      } catch (error) {
        return "error: the browser panel could not open: " + (error instanceof Error ? error.message : String(error))
      }
    },
  })
}
// The live model lists are read once, without holding up startup: Experiential Labs' changes often, models.dev
// gives every provider for /connect. On a first run nothing is cached, so a page that loaded before they came in
// has none of them; it asks /api/lists-ready and draws its lists again (Experiential's 10 catalog pages take ~5 s).
let listsArriving = true
const liveLists = Promise.allSettled([
  refreshExperientialModels(),
  refreshRefuselessModels(undefined, apiKey("refuseless")),
  refreshLiveModels(apiKey),
  refreshCatalog(apiKey),
]).finally(() => { listsArriving = false })
void mcp.start()

// Anonymous usage stats (core/usage-stats.ts): the day's one message, in the background. On the first start nothing
// is sent, and the notice goes to the first page that asks /api/update; once it has, the next start sends.
let usageNotice = false
void settingsStore.load().then((loaded) => usageStartup("web", loaded.usageStats)).then((result) => { usageNotice = result === "notice" }).catch(() => {})

/**
 * Background subagents, one manager per browser conversation. Each message
 * refreshes what they work under - model, permissions, the stream to send on -
 * and a turn waits for its subagents before it ends, so there is always a
 * stream open for their events.
 */
const subagentsBySession = new Map<string, SubagentManager>()
const subagentContexts = new Map<string, SubagentContext>()

/**
 * Turns that can be cancelled.
 *
 * Aborting the browser fetch only closes the reader; without this the agent
 * kept running server-side, spending tokens on a turn nobody would see.
 */
/**
 * A turn running in a conversation. `steer`: messages sent while it runs ("send now"), waiting for the model's next
 * step (runAgent's interjections); `over` once it will take no more.
 */
type ActiveTurn = {
  controller: AbortController; done: Promise<void>; steer: { id: string; message: Message }[]; over?: boolean
  /** Pages following this turn after their own stream was lost, or opened while it ran (/api/follow). */
  listeners?: Set<(event: unknown) => void>
}
const activeTurns = new Map<string, ActiveTurn>()

/** Pictures the page attached (data URLs), up to ten, each kept as a file too so a tool can be pointed at it. */
async function attachedImages(images: { name?: string; dataUrl?: string }[] | undefined) {
  return Promise.all((Array.isArray(images) ? images : [])
    .filter((image) => typeof image?.dataUrl === "string" && image.dataUrl.startsWith("data:image/"))
    .slice(0, 10)
    .map((image) => keepPasted({ name: String(image.name ?? "image"), dataUrl: String(image.dataUrl) })))
}

/** Text files attached in the page, as the model reads them: each one's contents after what was typed. */
function attachedFilesText(files: { name?: unknown; text?: unknown }[] | undefined): string {
  let budget = 2_000_000
  const attachedFiles = (Array.isArray(files) ? files : []).slice(0, 10).flatMap((entry) => {
    const name = typeof entry?.name === "string" ? entry.name.replace(/[\r\n`]/g, "").slice(0, 120) : ""
    const content = typeof entry?.text === "string" ? entry.text : undefined
    if (!name || content === undefined || content.includes("\u0000") || content.length > 512_000 || content.length > budget) return []
    budget -= content.length
    return [{ name, content }]
  })
  const fence = "````"
  return attachedFiles.map((file) => `\n\nAttached file ${file.name}:\n${fence}\n${file.content}\n${fence}`).join("")
}

const codexLogins = new Map<string, Awaited<ReturnType<typeof startCodexLogin>>>()
let codexLoginsStarting = 0
const cursorLogins = new Map<string, Awaited<ReturnType<typeof startCursorLogin>>>()
const mcpLogins = new Map<string, Awaited<ReturnType<McpManager["login"]>>>()
let mcpLoginsStarting = 0
let cursorLoginsStarting = 0

/**
 * What each session has written, so /undo can put it back.
 *
 * Per session rather than per server: two conversations editing the same tree
 * would otherwise undo each other's work.
 */
const editsBySession = new Map<string, History>()
/** MCP servers switched off before a conversation is first saved, by session id ("" for a new one). */
const pendingMcpOff = new Map<string, string[]>()
function editsFor(sessionId: string, review?: unknown): History {
  const existing = editsBySession.get(sessionId)
  if (existing) return existing
  const created = new History()
  created.restoreReview(root, review)
  editsBySession.set(sessionId, created)
  return created
}

/**
 * Idle compaction, per conversation: after a turn is saved, a timer is set for
 * shortly before the provider's cache would expire, where compacting then
 * saves real money on the next message (core/idle-compact.ts decides, per
 * model). A new turn cancels it. It works on the saved conversation and only
 * writes it back if nothing else has touched it meanwhile.
 */
const idleTimers = new Map<string, ReturnType<typeof setTimeout>>()
function cancelIdleCompact(id: string) {
  clearTimeout(idleTimers.get(id))
  idleTimers.delete(id)
}
function scheduleIdleCompact(session: sessions.Session, provider: Provider, model: Model, key: string) {
  cancelIdleCompact(session.id)
  const due = idleCompaction({ messages: session.messages as Message[], provider, model, min: idleCompactMin() })
  if (!due) return
  const id = session.id
  const timer = setTimeout(() => void runIdleCompact(id, provider, model, key), due.afterMs)
  timer.unref?.()
  idleTimers.set(id, timer)
}
async function runIdleCompact(id: string, provider: Provider, model: Model, key: string) {
  idleTimers.delete(id)
  if (activeTurns.has(id)) return
  const saved = await sessions.load(id).catch(() => undefined)
  if (!saved) return
  const due = idleCompaction({ messages: saved.messages as Message[], provider, model, min: idleCompactMin() })
  if (!due) return
  const stamp = saved.updated
  const working = [...(saved.messages as Message[])]
  let spend = saved.spend ?? { input: 0, output: 0 }
  try {
    for await (const event of compactConversation({
      provider, modelId: model.id, apiKey: key, messages: working, contextWindow: model.contextWindow, keepWindow: due.keepWindow, strict: true,
      archive: sessions.appendArchive.bind(null, id),
    })) {
      if (event.type === "spend") spend = addSpend(spend, { ...event, dollars: costOf(event, model.price) })
    }
    // A turn started, or the conversation was changed or deleted, while the summary was written: theirs stands.
    const now = await sessions.load(id).catch(() => undefined)
    if (!now || now.updated !== stamp || activeTurns.has(id)) return
    now.messages = working
    now.spend = spend
    now.idleCompacted = { at: Date.now(), saving: due.saving }
    await sessions.save(now)
  } catch {
    // Unattended: nothing is changed and nothing is said.
  }
}

async function saveReviewSession(session: sessions.Session): Promise<{ copiedFrom?: string }> {
  session.review = editsFor(session.id, session.review).reviewState(root)
  session.activity = normaliseActivity(session.activity, true)
  return sessions.save(session)
}

/**
 * This server hands a model read and write access to the working directory,
 * so it is deliberately hard to reach:
 *
 * - bound to loopback, not 0.0.0.0, so nothing on the LAN can drive it
 * - same-origin only. Without this, any web page you happen to visit could
 *   POST to localhost and make the agent read your files and return the
 *   contents to the page.
 *
 * Three things are checked. The Host must be this computer, which stops a
 * name that was made to resolve here (DNS rebinding). An Origin, when there
 * is one, must be this page's. And the browser's own account of where a
 * request came from (Sec-Fetch-Site) must be this page or the address bar:
 * an <img>, <script> or link on another site sends no Origin at all, so
 * without it every GET was open to any page - including one on another port
 * of this computer, which counts as the "same site" but is not this app.
 * Programs that are not browsers send neither header and are let through;
 * anything already running on this computer can do far more than ask.
 */
const LOOPBACK = new Set(["localhost", "127.0.0.1", "[::1]", "::1"])

function hostnameOf(request: Request): string {
  const host = request.headers.get("host") ?? ""
  // Strip the port without a regex; an escaped d is easy to lose in tooling
  // and silently turns this check into deny-everything.
  if (host.startsWith("[")) return host.slice(0, host.indexOf("]") + 1)
  return host.includes(":") ? host.slice(0, host.lastIndexOf(":")) : host
}

function sameOrigin(request: Request, url: URL): boolean {
  const host = request.headers.get("host") ?? ""
  if (!LOOPBACK.has(hostnameOf(request))) return false

  const origin = request.headers.get("origin")
  if (origin) {
    try {
      if (new URL(origin).host !== host) return false
    } catch {
      return false
    }
  }
  const from = request.headers.get("sec-fetch-site")
  if (from && from !== "same-origin" && from !== "none") return false
  return true
}

/**
 * What every page and file this server sends says to the browser: load nothing from anywhere else, run no
 * script but the app's own file, and never show this inside another site's frame - a frame is how a page
 * gets someone to click "Allow" without knowing it. 'wasm-unsafe-eval' lets the 3D viewer compile its
 * WebAssembly mesh decoder (compressed models need it); it does not allow eval or any script but our files.
 * worker-src blob: is for its Draco and KTX2 decoders, which run in a worker made from our own vendored files.
 */
const PAGE_HEADERS = {
  "content-security-policy": "default-src 'none'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; media-src 'self' data: blob:; font-src 'self' data:; connect-src 'self' ws://localhost:* ws://127.0.0.1:*; worker-src 'self' blob:; form-action 'self'; base-uri 'none'; frame-ancestors 'none'",
  "x-content-type-options": "nosniff",
  "x-frame-options": "DENY",
  "referrer-policy": "no-referrer",
}

/**
 * Generated media is served from the app's own address, and the model can write any file into that folder.
 * An HTML or SVG file opened from here would run its script as the app - whose page may open a shell with
 * nobody asked. So only real media is sent as what it is; anything else is sent as text to download, and
 * every one of them is sandboxed: whatever it is, the browser runs no script in it.
 */
const MEDIA_TYPES: Record<string, string> = {
  ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".webp": "image/webp", ".gif": "image/gif",
  ".mp3": "audio/mpeg", ".wav": "audio/wav", ".ogg": "audio/ogg", ".opus": "audio/ogg", ".flac": "audio/flac", ".m4a": "audio/mp4",
  ".mp4": "video/mp4", ".webm": "video/webm",
  ".glb": "model/gltf-binary", ".gltf": "model/gltf+json", ".obj": "model/obj", ".stl": "model/stl", ".fbx": "application/octet-stream", ".usdz": "model/vnd.usdz+zip",
}
function mediaHeaders(name: string): Record<string, string> {
  const type = MEDIA_TYPES[path.extname(name).toLowerCase()]
  return {
    "cache-control": "no-store",
    "content-type": type ?? "text/plain; charset=utf-8",
    "content-security-policy": "sandbox; default-src 'none'; style-src 'unsafe-inline'; img-src 'self' data:; media-src 'self'",
    "x-content-type-options": "nosniff",
    ...(type ? {} : { "content-disposition": "attachment" }),
  }
}

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", "cache-control": "no-store" } })

let fileList: { files: string[]; at: number } = { files: [], at: 0 }
let fileWalk: Promise<string[]> | undefined
async function projectFiles(force = false): Promise<string[]> {
  if (fileWalk) return fileWalk
  if (!force && Date.now() - fileList.at < 1000) return fileList.files
  fileWalk = globFiles(root, "**/*", 4000).then((files) => {
    fileList = { files, at: Date.now() }
    return files
  }).catch(() => fileList.files).finally(() => { fileWalk = undefined })
  return fileWalk
}

/** The xterm.js files the terminal panel loads and the 3D viewer, served from node_modules and nothing else. */
const VENDOR: Record<string, { file: string; type: string }> = {
  "/vendor/model-viewer.js": { file: ASSETS.modelViewer, type: "text/javascript; charset=utf-8" },
  "/vendor/xterm.js": { file: ASSETS.xtermJs, type: "text/javascript; charset=utf-8" },
  "/vendor/xterm.css": { file: ASSETS.xtermCss, type: "text/css; charset=utf-8" },
  "/vendor/addon-fit.js": { file: ASSETS.addonFit, type: "text/javascript; charset=utf-8" },
  "/vendor/draco/draco_wasm_wrapper.js": { file: ASSETS.dracoWrapper, type: "text/javascript; charset=utf-8" },
  "/vendor/draco/draco_decoder.wasm": { file: ASSETS.dracoWasm, type: "application/wasm" },
  "/vendor/basis/basis_transcoder.js": { file: ASSETS.basisJs, type: "text/javascript; charset=utf-8" },
  "/vendor/basis/basis_transcoder.wasm": { file: ASSETS.basisWasm, type: "application/wasm" },
}

/**
 * Requests answered only when long work ends, with nothing sent before: a video (up to 15 minutes), a typed !
 * command, a long recording to transcribe. Bun closes a connection quiet for idleTimeout (255 s at most). Bun 1.4
 * was seen to close a quiet GET but not a POST whose body it had read, which these are; they are exempted anyway,
 * so a change in Bun cannot turn a finished video into "could not reach the server". pass-media-web checks it.
 */
const LONG_QUIET = new Set(["/api/media", "/api/shell", "/api/voice/transcribe"])

async function handle(request: Request, server?: Bun.Server<TerminalSocket["data"]>): Promise<Response | undefined> {
  const url = new URL(request.url)
  if (LONG_QUIET.has(url.pathname) && request.method === "POST") server?.timeout(request, 0)

  // The terminal: a WebSocket that must come from this page itself. Same
  // origin as every other API call, and an Origin header is required - a
  // browser always sends one on a WebSocket, so its absence means it is not
  // this page asking.
  if (url.pathname === "/api/terminal") {
    if (!sameOrigin(request, url) || !request.headers.get("origin")) return json({ error: "refused: local same-origin requests only" }, 403)
    if (!reserveTerminal()) return json({ error: "too many terminals open" }, 429)
    const cols = Number(url.searchParams.get("cols")) || 100
    const rows = Number(url.searchParams.get("rows")) || 30
    if (server?.upgrade(request, { data: { cwd: root, cols, rows, reserved: true } as TerminalSocket["data"] & { cols: number; rows: number } })) return undefined
    releaseTerminal()
    return json({ error: "a terminal needs a WebSocket" }, 400)
  }
  // The browser panel's picture and input: a WebSocket from this page only, as the terminal's is.
  if (url.pathname === "/api/browser/live") {
    if (!sameOrigin(request, url) || !request.headers.get("origin")) return json({ error: "refused: local same-origin requests only" }, 403)
    if (server?.upgrade(request, { data: { cwd: root, browser: true } as TerminalSocket["data"] & { browser: true } })) return undefined
    return json({ error: "the browser panel needs a WebSocket" }, 400)
  }
  if (VENDOR[url.pathname]) {
    const entry = VENDOR[url.pathname]!
    return new Response(file(entry.file), { headers: { "content-type": entry.type, "cache-control": "max-age=3600" } })
  }

  if (url.pathname.startsWith("/api/") && !sameOrigin(request, url)) {
    return json({ error: "refused: local same-origin requests only" }, 403)
  }
  // The page and its files are not secrets, but a name made to resolve here gets nothing at all.
  if (!LOOPBACK.has(hostnameOf(request))) return json({ error: "refused: this address is not this computer" }, 403)

  if (url.pathname === "/api/codex/account" && request.method === "GET") {
    const cached = url.searchParams.get("cached") === "1"
    const snapshot = cached ? await cachedCodexAccount() : await codexAccount()
    const response = json(snapshot ? { ...snapshot, rows: accountRows(snapshot) } : { rows: [["Codex account", "No cached snapshot; refresh to check"]] })
    response.headers.set("cache-control", "no-store")
    return response
  }
  if (url.pathname === "/api/subscription/account" && request.method === "GET") {
    const source = url.searchParams.get("source")
    if (source !== "claude" && source !== "cursor") return json({message:"Unknown subscription source"},400)
    const snapshot = url.searchParams.get("cached") === "1" ? await cachedSubscriptionAccount(source) : await subscriptionAccount(source)
    const response = json(snapshot ? {...snapshot,rows:subscriptionRows(snapshot)} : {rows:[["account","No cached snapshot; refresh to check"]]})
    response.headers.set("cache-control","no-store")
    return response
  }
  if (url.pathname === "/api/codex/login") {
    if (request.method === "GET") return json({ state: codexLogins.get(url.searchParams.get("id") || "")?.status() || "expired" })
    if (request.method === "POST") {
      if (codexLogins.size + codexLoginsStarting >= 2) return json({ message: "Finish or cancel the existing sign-in first" }, 409)
      codexLoginsStarting++
      try {
        const login = await startCodexLogin()
        const id = crypto.randomUUID()
        codexLogins.set(id, login)
        setTimeout(() => { codexLogins.delete(id); void login.cancel() }, 5 * 60_000).unref()
        return json({ id, url: login.url, expiresAt: login.expiresAt })
      } catch { return json({ message: "Could not start official Codex sign-in; run codex login" }, 503) }
      finally { codexLoginsStarting-- }
    }
    if (request.method === "DELETE") {
      const id = url.searchParams.get("id") || ""
      const login = codexLogins.get(id)
      codexLogins.delete(id)
      await login?.cancel()
      return json({ cancelled: true })
    }
  }
  if (url.pathname === "/api/cursor/login") {
    if (request.method === "GET") return json({ state: cursorLogins.get(url.searchParams.get("id") || "")?.status() || "expired" })
    if (request.method === "POST") {
      if (cursorLogins.size + cursorLoginsStarting >= 2) return json({ message: "Finish or cancel the existing sign-in first" }, 409)
      cursorLoginsStarting++
      try {
        const login = await startCursorLogin()
        const id = crypto.randomUUID()
        cursorLogins.set(id, login)
        setTimeout(() => { cursorLogins.delete(id); void login.cancel() }, 5 * 60_000).unref()
        return json({ id, url: login.url, expiresAt: login.expiresAt })
      } catch { return json({ message: "Could not start Cursor SDK sign-in; check SDK compatibility" }, 503) }
      finally { cursorLoginsStarting-- }
    }
    if (request.method === "DELETE") {
      const id = url.searchParams.get("id") || ""
      const login = cursorLogins.get(id)
      cursorLogins.delete(id)
      await login?.cancel()
      return json({ cancelled: true })
    }
  }
  // /api/codex/import is the original path; /api/import?source= serves every importer.
  if (url.pathname === "/api/import" || url.pathname === "/api/codex/import") {
    const source = url.pathname === "/api/codex/import" ? "codex" : importSource(url.searchParams.get("source") ?? undefined)
    if (!source) return json({ message: "Unknown import source" }, 400)
    const importer = IMPORTERS[source]
    try {
      if (request.method === "GET") return json(await importer.list(root, url.searchParams.get("cursor") || undefined))
      if (request.method === "POST") {
        const body = await request.json() as { id?: string; model?: string }
        const selected = exactSelection(String(body.model || ""))
        if (!selected || kindOf(selected.model) !== "text") return json({ message: "Select a text model before importing" }, 400)
        const imported = await importer.copy(String(body.id || ""), root, selected.provider.id)
        return json({ ...imported, message: "Imported a new text conversation. " + importer.omitted + ". Source untouched." })
      }
    } catch { return json({ message: "Could not read/import this project's " + importer.label + " conversation; check CLI compatibility and selected session" }, 400) }
  }

  if (url.pathname === "/api/cli/login" && request.method === "GET") {
    const source = url.searchParams.get("source")
    return source === "claude" || source === "cursor" ? json(cliHandoff(source)) : json({ message: "Unknown CLI sign-in handoff" }, 400)
  }
  // Favourites and recents are shared with the terminal through the settings file.
  if (url.pathname === "/api/favourite" && request.method === "POST") {
    const body = (await request.json().catch(() => ({}))) as { id?: unknown }
    if (typeof body.id !== "string" || !exactSelection(body.id)) return json({ message: "Select a model to favourite" }, 400)
    return json(await toggleFavourite(body.id))
  }
  if (url.pathname === "/api/recent" && request.method === "POST") {
    const body = (await request.json().catch(() => ({}))) as { id?: unknown }
    if (typeof body.id !== "string" || !exactSelection(body.id)) return json({ message: "Unknown model" }, 400)
    return json({ recents: await markRecent(body.id) })
  }

  if (url.pathname === "/api/providers") {
    const cli = await cliStatuses()
    const engine = findEngine()
    const stored = await settingsStore.load()
    return json({
      // The model used last, in the terminal or here: what a newly opened page starts on.
      last: stored.recents.find((id) => exactSelection(id)) ?? null,
      providers: pickerRows(selectionsByKind(), stored).map(({ selection: s, section, favourite }) => ({
        kind: kindOf(s.model),
        section,
        favourite,
        id: s.provider.id + "/" + s.model.id,
        label: s.provider.label + " " + s.model.label,
        reasoning: Boolean(s.model.reasoning),
        effort: takesEffort(s.model),
        /** This model's own levels and what "auto" means on it - not a shared list. */
        efforts: effortLevels(s.model),
        ...(s.model.defaultEffort ? { defaultEffort: s.model.defaultEffort } : {}),
        ready: s.provider.cli ? cli[s.provider.id]?.ready === true : s.provider.runtime ? Boolean(engine) : apiKey(s.provider.id) !== undefined,
        connectionHint: s.provider.cli ? cli[s.provider.id]?.detail
          : s.provider.runtime ? (engine ? "Runs on this machine; CG-Next starts llama.cpp for it" : "No llama.cpp engine yet; /local engine install sets one up") : undefined,
        /** Can be shown a picture, as distinct from one that draws them. */
        vision: acceptsImages(s),
        /**
         * The settings this model takes, by id.
         *
         * Sent with the model rather than worked out in the browser, so the rule
         * about which knobs belong to which model lives in one file.
         */
        settings: optionsForModel(s.provider.id, s.model.id).map((option) => option.id),
      })),
    })
  }

/**
 * The file list behind the @ picker.
 *
 * Walking the tree per keystroke is out of the question, and walking it once
 * for the life of the server would never notice a new file - so it is cached
 * briefly and re-walked when the browser next asks.
 */
  if (url.pathname === "/api/files") return json({ files: await projectFiles(url.searchParams.get("refresh") === "1") })

  // Answers once the live model lists are in (at most 30 s), for a page that asked before they were.
  if (url.pathname === "/api/lists-ready") {
    await Promise.race([liveLists, Bun.sleep(30_000)])
    return json({ ready: !listsArriving })
  }

  // The web composer needs the same command set the TUI has, so it comes
  // from one place rather than being duplicated in the browser.
  if (url.pathname === "/api/commands") {
    const models = pickerRows(selectionsByKind(), await settingsStore.load()).map(({ selection: s, section, favourite }) => ({
      value: "/model " + s.provider.id + "/" + s.model.id,
      hint: (favourite ? "\u2605 " : "") + section + " \u00b7 " + s.provider.label + " " + s.model.label,
    }))
    const saved = await sessions.list(20, root)
    return json({
      version: InstallationVersion,
      listsArriving,
      usageStats: usageStatusLine((await settingsStore.load()).usageStats),
      project: path.basename(root),
      commands: [
        ...COMMANDS.filter((c) => !["/quit"].includes(c.name)).map((c) => ({ value: c.name, hint: c.description, expands: ["/model", "/favourite", "/resume", "/connect", "/disconnect", "/theme", "/effort"].includes(c.name) })),
        // Marked, so the page sends them to the model rather than calling them unknown.
        ...invocationItems(root).map((item) => ({ ...item, invocation: true })),
      ],
      agents: listAgents(root).map(({ name, description }) => ({ name, description })),
      // Used last, newest first, shared with the terminal: they lead the / list.
      recentCommands: loadRecentCommands(),
      models,
      aliases: COMMAND_ALIASES,
      pending: PENDING_COMMANDS,
      sessions: saved.map((entry) => ({ value: "/resume " + entry.id, hint: entry.title })),
      files: await projectFiles(),
      themes: Object.entries(THEMES).map(([name, entry]) => ({
        value: "/theme " + name,
        hint: entry.label,
        palette: entry.palette,
      })),
      settings: await settingsStore.load(),
      mediaOptions: MEDIA_OPTIONS,
      media: await loadMedia(),
      decisions: DECISIONS,
      modes: MODES,
      checkpoint: checkpointEvery(),
      connectable: CONNECTABLE.map((entry) => ({
        ...entry,
        env: auth.envVariable(entry.id),
        page: keyPage(entry.id),
        connected: auth.isConnected(entry.id),
      })),
      // What /connect shows before anything is typed: built-ins, featured and connected providers.
      connectShort: connectChoices("", (id) => auth.isConnected(id)),
    })
  }

  if (url.pathname === "/api/skills") {
    return json({
      skills: listSkills(root).map(({ name, description, scope, modelInvocable, userInvocable }) => ({
        name,
        description,
        scope,
        modelInvocable,
        userInvocable,
      })),
      commands: customCommands(root).map(({ name, description, scope }) => ({ name, description, scope })),
    })
  }
  if (url.pathname === "/api/agents" && request.method === "GET") return json({agents:listAgents(root).map(({name,description,source,model,tools})=>({name,description,source,model,tools}))})
  if (url.pathname === "/api/agent/selection" && request.method === "POST") {
    const body=await request.json() as {name?:string;model?:string}
      if (typeof body.name !== "string" || body.name.length > 128 || typeof body.model !== "string") return json({error:"Invalid agent selection"},400)
    try {
      const inherited=await resolveStartupModel(body.model)
      if (!inherited) return json({error:"Choose an available model"},400)
      const profile=selectedAgent(body.name || undefined,root)
      const next=await agentSelection(profile,inherited)
      if (kindOf(next.model)!=="text") return json({error:"Choose a text model before selecting an agent"},400)
      return json({agent:profile?.name || "",model:next.provider.id + "/" + next.model.id})
    } catch(error) {return json({error:error instanceof Error ? error.message : "Agent unavailable"},400)}
  }

  if (url.pathname === "/api/mcp" && request.method === "GET") {
    const id = url.searchParams.get("sessionId") ?? ""
    const saved = /^[a-zA-Z0-9_-]+$/.test(id) ? await sessions.load(id).catch(() => undefined) : undefined
    return json({ servers: mcp.statuses(), config: configPath(), off: saved?.mcpOff ?? pendingMcpOff.get(id) ?? [] })
  }
  if (url.pathname === "/api/commands/used" && request.method === "POST") {
    const body = (await request.json().catch(() => ({}))) as { value?: unknown }
    return json({ recentCommands: typeof body.value === "string" ? noteCommandUse(body.value) : loadRecentCommands() })
  }
  // A file picked in the panel for a page's upload button: kept for the page, answered with a token for it.
  if (url.pathname === "/api/browser/file" && request.method === "POST") {
    if (panel.state !== "on") return json({ error: "the browser is not open" }, 409)
    try { return json({ token: await panel.upload(decodeURIComponent(request.headers.get("x-file-name") ?? "file"), request.body) }) } catch (error) { return json({ error: error instanceof Error ? error.message : String(error) }, 500) }
  }
  // /browser: status, or on (here: the panel) / mine (the person's Chrome) / off, for this run of the server.
  if (url.pathname === "/api/browser") {
    if (request.method === "GET") return json({ message: browserStatus(mcp), mode: browserMode(mcp) ?? "off" })
    if (request.method === "POST") {
      const body = (await request.json().catch(() => ({}))) as { mode?: unknown }
      if (body.mode !== "own" && body.mode !== "mine" && body.mode !== "off" && body.mode !== "panel") return json({ message: "usage: /browser, /browser on, /browser mine or /browser off" }, 400)
      if (body.mode === "panel" || body.mode === "own") {
        try { return json({ message: await openPanel(), mode: browserMode(mcp) ?? "off", panel: true }) } catch (error) { return json({ message: "the browser panel could not open: " + (error instanceof Error ? error.message : String(error)), mode: "off" }) }
      }
      if (body.mode === "off" && panel.state !== "off") panel.stop()
      if (body.mode === "off" && !browserMode(mcp)) return json({ message: "browser: off.", mode: "off" })
      return json({ message: await switchBrowser(mcp, body.mode), mode: browserMode(mcp) ?? "off" })
    }
  }
  // /mcp off|on <server>: for this conversation only, saved with it.
  if (url.pathname === "/api/mcp/session" && request.method === "POST") {
    const body = (await request.json().catch(() => ({}))) as { sessionId?: unknown; server?: unknown; on?: unknown }
    if (typeof body.server !== "string" || !mcp.statuses().some((server) => server.name === body.server)) return json({ ok: false, message: "No MCP server called " + String(body.server) })
    const id = typeof body.sessionId === "string" && /^[a-zA-Z0-9_-]+$/.test(body.sessionId) ? body.sessionId : ""
    const saved = id ? await sessions.load(id).catch(() => undefined) : undefined
    const off = new Set(saved?.mcpOff ?? pendingMcpOff.get(id) ?? [])
    if (body.on === true) off.delete(body.server)
    else off.add(body.server)
    if (saved) { saved.mcpOff = [...off]; await sessions.save(saved) }
    else pendingMcpOff.set(id, [...off])
    return json({ ok: true, off: [...off] })
  }
  if (url.pathname === "/api/mcp/login") {
    if (request.method === "GET") return json({ state: mcpLogins.get(url.searchParams.get("id") || "")?.status() || "expired", servers: mcp.statuses() })
    if (request.method === "DELETE") {
      const id = url.searchParams.get("id") || ""
      mcpLogins.get(id)?.cancel()
      mcpLogins.delete(id)
      return json({ cancelled: true })
    }
    if (request.method === "POST") {
      if (mcpLogins.size + mcpLoginsStarting >= 2) return json({ message: "Close the previous MCP sign-in popup first" }, 409)
      mcpLoginsStarting++
      try {
        const body = await request.json() as { server?: unknown }
        if (typeof body.server !== "string" || body.server.length > 128) return json({ message: "Choose a configured MCP server" }, 400)
        const login = await mcp.login(body.server)
        const id = crypto.randomUUID()
        mcpLogins.set(id, login)
        setTimeout(() => { mcpLogins.delete(id); login.cancel() }, 5 * 60_000).unref()
        return json({ id, url: login.url })
      } catch (error) { return json({ message: error instanceof Error ? error.message : "MCP sign-in unavailable" }, 400) }
      finally { mcpLoginsStarting-- }
    }
  }

  // The project switcher, worktrees and branches. Each change is refused while
  // a turn is running, so no answer ever finds its folder moved under it.
  if (url.pathname === "/api/projects" && request.method === "GET") return json(projectInfo())
  if (url.pathname === "/api/project" && request.method === "POST") {
    const body = (await request.json().catch(() => ({}))) as { path?: unknown }
    // A refusal is an answer, not a failure: ok:false with words, so the page says it in place.
    if (typeof body.path !== "string" || !body.path.trim()) return json({ ok: false, message: "Choose a folder" })
    const problem = switchProject(body.path.trim())
    return problem ? json({ ok: false, message: problem }) : json({ ok: true, ...projectInfo() })
  }
  if (url.pathname === "/api/worktree" && request.method === "POST") {
    const body = (await request.json().catch(() => ({}))) as { action?: unknown; name?: unknown; path?: unknown }
    if (activeTurns.size) return json({ ok: false, message: "an answer is still running; try once it finishes" })
    try {
      if (body.action === "create" && typeof body.name === "string") {
        const made = createWorktree(root, body.name.trim())
        const problem = switchProject(made.path)
        return problem ? json({ ok: false, message: problem }) : json({ ok: true, message: `made worktree ${body.name.trim()} on ${made.branch} and opened it`, ...projectInfo() })
      }
      if (body.action === "remove" && typeof body.path === "string") {
        if (sameFolder(body.path, root)) return json({ ok: false, message: "open another project before removing this one" })
        removeWorktree(root, body.path)
        return json({ ok: true, message: "removed the worktree" + (process.platform === "win32" ? " (its folder is in the Recycle Bin)" : ""), ...projectInfo() })
      }
      return json({ ok: false, message: "Unknown worktree action" })
    } catch (error) {
      return json({ ok: false, message: error instanceof Error ? error.message : "worktree failed" })
    }
  }
  if (url.pathname === "/api/branch" && request.method === "POST") {
    const body = (await request.json().catch(() => ({}))) as { name?: unknown }
    if (activeTurns.size) return json({ ok: false, message: "an answer is still running; switch once it finishes" })
    if (typeof body.name !== "string") return json({ ok: false, message: "Choose a branch" })
    try {
      switchBranch(root, body.name)
      fileList = { files: [], at: 0 }
      return json({ ok: true, message: "switched to " + body.name, ...projectInfo() })
    } catch (error) {
      return json({ ok: false, message: error instanceof Error ? error.message : "switch failed" })
    }
  }

  if (url.pathname === "/api/sessions") {
    const all = await sessions.list(30, root)
    // running: an answer is going on in it now, from this page or any other.
    return json({ sessions: all.map(({ id, title, updated, pinned }) => ({ id, title, updated, running: activeTurns.has(id), ...(pinned ? { pinned } : {}) })) })
  }

  if (url.pathname === "/api/session" && request.method === "GET") {
    const session = await sessions.load(url.searchParams.get("id") ?? "")
    const resolved = session ? await resolveStartupModel(session.model ? session.provider + "/" + session.model : session.provider) : undefined
    // Any model that still exists comes back, a generator too; only a chat model has a context to measure.
    const selected = resolved
    const chat = selected && kindOf(selected.model) === "text" ? selected : undefined
    if (session) session.activity = normaliseActivity(session.activity, true)
    // The page draws the recent end; the full record is one /export away.
    const shown = session ? sessions.displayWindow(session.messages) : undefined
    return session ? json({
      session: { ...session, messages: shown!.messages },
      hiddenMessages: shown!.hidden,
      archived: await sessions.hasArchive(session.id),
      idleNote: session.idleCompacted ? idleNote(session.idleCompacted.saving) : undefined,
      selection: selected ? selected.provider.id + "/" + selected.model.id : undefined,
      context: chat ? usage(isLocalChat(chat.provider, chat.model.id) ? localChatMessages(session.messages) : session.messages, chat.model.contextWindow) : undefined,
      reviewNotice: editsFor(session.id, session.review).reviewNotice,
      // An answer running in it now, which the page follows (/api/follow) rather than sit idle beside.
      running: (() => { const active = activeTurns.get(session.id); return Boolean(active && !active.over && !active.controller.signal.aborted) })(),
    }) : json({ error: "not found" }, 404)
  }

  if (url.pathname === "/api/session" && request.method === "DELETE") {
    const ok = await sessions.remove(url.searchParams.get("id") ?? "")
    return json({ ok })
  }

  if (url.pathname === "/api/session" && request.method === "PATCH") {
    // A new name, a pin, or both. A pin alone leaves the name as it is.
    const body = (await request.json().catch(() => ({}))) as { id?: string; title?: string; pinned?: unknown }
    let ok = typeof body.pinned === "boolean" || typeof body.title === "string"
    if (typeof body.title === "string") ok = await sessions.rename(body.id ?? "", body.title.trim() || "Untitled")
    if (ok && typeof body.pinned === "boolean") ok = await sessions.pin(body.id ?? "", body.pinned)
    return json({ ok })
  }

  // /share and /unshare: a secret gist under the user's own GitHub login (core/share). GET says who that would
  // be; POST uploads only as that same login, so an account switched in between is not posted as unseen.
  if (url.pathname === "/api/share" && ["GET", "POST", "DELETE"].includes(request.method)) {
    const { githubLogin, githubToken, NO_GITHUB, share, unshare } = await import("../core/share")
    const body = request.method === "GET" ? {} : ((await request.json().catch(() => ({}))) as { id?: unknown; login?: unknown })
    const id = request.method === "GET" ? url.searchParams.get("id") ?? "" : typeof body.id === "string" ? body.id : ""
    const session = await sessions.load(id)
    if (!session || !session.messages.some((message) => message.role === "user")) return json({ message: "Nothing to share yet - say something first." })
    if (request.method === "DELETE" && !session.share) return json({ message: "This conversation is not shared." })
    const token = githubToken()
    if (!token) return json({ message: NO_GITHUB[0]!.toUpperCase() + NO_GITHUB.slice(1) + "." })
    try {
      if (request.method === "GET") return json({ login: await githubLogin(token), ...(session.share ? { shared: session.share } : {}) })
      if (request.method === "DELETE") {
        const how = await unshare(session.share!, token)
        await sessions.setShare(session.id, undefined)
        return json({ ok: true, message: how === "deleted" ? "Deleted the shared gist; the link no longer opens." : "The shared gist was already gone from GitHub; forgotten here too." })
      }
      const login = await githubLogin(token)
      if (typeof body.login === "string" && body.login.toLowerCase() !== login.toLowerCase()) {
        return json({ message: "GitHub is now signed in as " + login + ", not " + body.login + ". Nothing was uploaded; open /share again." })
      }
      const shared = await share(session, token, login)
      await sessions.setShare(session.id, shared)
      return json({ ...shared, updated: session.share?.url === shared.url })
    } catch (error) {
      return json({ message: (request.method === "DELETE" ? "Could not unshare: " : "Could not share: ") + (error instanceof Error ? error.message : String(error)) })
    }
  }

  // A newer published version, or nothing. Asked once by the page after it has loaded.
  if (url.pathname === "/api/update" && request.method === "GET") {
    const { availableUpdate, updateLine } = await import("../core/update")
    const version = await availableUpdate()
    const usage = usageNotice ? [USAGE_NOTICE.join(String.fromCharCode(10))] : []
    if (usageNotice) { usageNotice = false; void usageNoticeShown() }
    return json({ ...(version ? { version, message: updateLine(version) } : {}), notices: [...usage, ...addressNotices()] })
  }

  // Preferences live on the server so the TUI and the browser agree about
  // which theme is current rather than each remembering its own.
  if (url.pathname === "/api/settings" && request.method === "POST") {
    const body = (await request.json()) as { theme?: unknown; thinking?: unknown; effort?: unknown; model?: string; appearance?: unknown; pasteSummary?: unknown; animations?: unknown; diffWrap?: unknown; enterWhileWorking?: unknown; approvalMode?: unknown; planOpen?: unknown; modelMemory?: unknown; diagnostics?: unknown; usageStats?: unknown; voiceHold?: unknown; voiceCommas?: unknown }
    const current = await settingsStore.load()
    if (body.approvalMode !== undefined && !settingsStore.isApprovalMode(body.approvalMode)) return json({ message: "Unknown approval mode" }, 400)
    if (body.effort !== undefined && (!settingsStore.isEffort(body.effort) || !exactSelection(body.model || ""))) return json({ message: "Select a valid model and effort level" }, 400)
    if (body.effort !== undefined) {
      // A level the model does not have is refused, never saved to be quietly ignored.
      const chosen = exactSelection(body.model || "")!
      const problem = effortProblem(chosen.model, chosen.provider.label + " " + chosen.model.label, String(body.effort))
      if (problem) return json({ message: problem }, 400)
    }
    const changed = {
      ...current,
      theme: body.theme ?? current.theme,
      thinking: body.thinking ?? current.thinking,
      appearance: body.appearance ?? current.appearance,
      pasteSummary: body.pasteSummary ?? current.pasteSummary,
      modelMemory: body.modelMemory ?? current.modelMemory,
      diagnostics: body.diagnostics ?? current.diagnostics,
      usageStats: body.usageStats ?? current.usageStats,
      animations: body.animations ?? current.animations,
      diffWrap: body.diffWrap ?? current.diffWrap,
      enterWhileWorking: (body.enterWhileWorking ?? current.enterWhileWorking) as typeof current.enterWhileWorking,
      approvalMode: body.approvalMode ?? current.approvalMode,
      planOpen: body.planOpen ?? current.planOpen,
      voiceHold: body.voiceHold ?? current.voiceHold,
      voiceCommas: body.voiceCommas ?? current.voiceCommas,
    }
    const next = body.effort !== undefined
      ? settingsStore.withModelEffort(settingsStore.normalise(changed), body.model!, body.effort)
      : settingsStore.normalise(changed)
    await settingsStore.save(next)
    return json({ settings: next, palette: paletteOf(next.theme) })
  }

  if (url.pathname === "/api/export" && request.method === "POST") {
    const body = (await request.json()) as { sessionId?: string; path?: unknown }
    if (body.path !== undefined && typeof body.path !== "string") return json({ message: "export path must be text" }, 400)
    const session = await sessions.load(body.sessionId ?? "")
    if (!session) return json({ message: "nothing to export yet - say something first" })
    try {
      const name = await exportSession(session, root, Date.now(), body.path)
      return json({ message: "wrote " + name })
    } catch (error) {
      return json({ message: "export failed: " + (error instanceof Error ? error.message : "unknown") }, 500)
    }
  }

  // Generating takes real seconds and is the same work in both surfaces, so
  // the browser asks the server to do it rather than reimplementing any of it.
  // Memory is the same store the TUI writes, so both surfaces remember the
  // same things about the same project.
  /**
   * Connecting a provider.
   *
   * The key crosses one loopback hop from the page to this process and is
   * written to the same file the terminal writes. It is never echoed back,
   * never put in a session, and the listing only ever carries a masked hint.
   */
  if (url.pathname === "/api/connect" && request.method === "GET") {
    return json({ connections: auth.connections(), store: auth.storePath() })
  }

  if (url.pathname === "/api/balance" && request.method === "GET") {
    const provider = url.searchParams.get("provider") ?? ""
    if (!Object.hasOwn(PROVIDERS, provider)) return json({ message: "Unknown provider" }, 400)
    const snapshot = await fetchBalance(provider, apiKey(provider))
    const response = json({ ...snapshot, rows: balanceRows(snapshot) })
    response.headers.set("cache-control", "no-store")
    return response
  }

  if (url.pathname === "/api/local/catalog" && request.method === "GET") {
    const active = currentDownload()
    return json({
      dir: ownedModelsDir(),
      active: active ? progressText(active) : undefined,
      catalog: LOCAL_CATALOG.map((entry) => ({ id: entry.id, label: entry.label, repo: entry.repo, size: gbOf(entry.bytes), about: entry.about, installed: isInstalled(entry) })),
    })
  }

  if (url.pathname === "/api/local/download" && request.method === "GET") {
    const active = currentDownload()
    return json({ active: active ? progressText(active) : undefined, last: lastDownload() })
  }

  // Starts and returns; the download runs in this server and the browser polls it.
  if (url.pathname === "/api/local/pull" && request.method === "POST") {
    const body = (await request.json().catch(() => ({}))) as { id?: unknown }
    const entry = LOCAL_CATALOG.find((item) => item.id === body.id)
    if (!entry) return json({ message: "Not a model CG-Next offers to download" }, 400)
    if (isInstalled(entry)) return json({ message: entry.label + " is already installed; pick it under Local models." })
    if (currentDownload()) return json({ message: "Already downloading " + currentDownload()!.entry.label + "; cancel it first." })
    downloadModel(entry).catch(() => {})
    return json({ started: true, message: "Downloading " + entry.label })
  }

  // /local runs against this server's own llama-server, which is the one the browser's prompts use.
  if (url.pathname === "/api/local" && request.method === "POST") {
    const body = (await request.json().catch(() => ({}))) as { argument?: unknown; model?: unknown }
    const argument = typeof body.argument === "string" ? body.argument.slice(0, 200) : ""
    const model = typeof body.model === "string" ? body.model.slice(0, 200) : undefined
    const response = json({ message: await localCommand(argument, model) })
    response.headers.set("cache-control", "no-store")
    return response
  }

  if (url.pathname === "/api/connect" && request.method === "POST") {
    const body = (await request.json()) as { provider?: string; key?: string }
    const provider = (body.provider ?? "").trim()
    if (provider === "cursor") return json({ message: "Use /login cursor for SDK user-plan sign-in, or /connect cursor-api for an existing key" }, 400)
    if (!provider) return json({ message: "which provider?" }, 400)
    try {
      await auth.connect(provider, String(body.key ?? ""))
      // A models.dev provider joins the picker as soon as it has a key.
      activateCatalog(auth.apiKey, provider)
      return json({ message: "connected " + provider })
    } catch (error) {
      return json({ message: error instanceof Error ? error.message : "could not store the key" }, 400)
    }
  }

  if (url.pathname === "/api/connect" && request.method === "DELETE") {
    const provider = url.searchParams.get("provider") ?? ""
    if (provider === "cursor") return json({ message: "Revoke the SDK user-plan key in Cursor's account dashboard; /disconnect cursor-api only removes a CG-stored API key" }, 400)
    const gone = await auth.disconnect(provider)
    return json({ message: gone ? "disconnected " + provider : "no stored key for " + provider })
  }

  // Commands the model left running in this project: listed with their last output, and stopped.
  if (url.pathname === "/api/jobs" && request.method === "GET") {
    const secrets = storedSecrets()
    return json({ jobs: jobs.listJobs(root).map((job) => ({ ...job, tail: redactSecrets(jobs.jobTail(job.id, 14), secrets) })) })
  }
  // Stop waiting for the command an answer is waiting on: it carries on as a job and the answer goes on.
  if (url.pathname === "/api/jobs/background" && request.method === "POST") {
    return json({ sent: jobs.sendToBackground(root), waiting: jobs.foregroundCommands(root).length })
  }
  // Jobs that ended by themselves and that the model has not been told about, as a note for it. Asking marks
  // them told, so the page asks only when it is about to pass the note on.
  if (url.pathname === "/api/jobs/ended" && request.method === "POST") {
    const note = jobs.endedUntold(root, true)
    return json(note ? { note, text: jobs.wakeMessage(note), display: jobs.wakeDisplay(jobs.wakeMessage(note)) } : { note })
  }
  if (url.pathname === "/api/jobs/stop" && request.method === "POST") {
    const body = (await request.json().catch(() => ({}))) as { id?: unknown; all?: unknown }
    if (body.all === true) return json({ stopped: jobs.stopAllJobs(root) })
    const message = await jobs.stopJob(String(body.id ?? ""), root)
    return json({ message }, message.startsWith("error") ? 404 : 200)
  }

  // Voice input: whether it is set up, setting it up, and turning one recording into text.
  if (url.pathname === "/api/voice" && request.method === "GET") {
    const settings = await settingsStore.load()
    return json({ ...voice.voiceState(), needs: voice.VOICE_NEEDS, problem: voice.voiceState().problem ?? null, language: settings.voiceLanguage, languages: voice.VOICE_LANGUAGES, commas: voice.commaState(), commasOn: settings.voiceCommas })
  }
  // The comma model: fetched only when asked for, or its download stopped.
  if (url.pathname === "/api/voice/commas" && request.method === "POST") {
    const body = (await request.json().catch(() => ({}))) as { stop?: unknown }
    if (body.stop === true) return json({ cancelled: voice.commaState().preparing ? voice.cancelCommas() : false })
    if (!voice.voiceState().ready) return json({ message: "Set up voice input first." }, 409)
    if (!voice.commaState().ready && !voice.commaState().preparing) void voice.prepareCommas().catch(() => {})
    return json(voice.commaState())
  }
  // Your own names and terms, which dictation is spelled with: listed, one added, one removed.
  if (url.pathname === "/api/voice/words" && request.method === "GET") return json({ words: (await settingsStore.load()).vocabulary })
  if (url.pathname === "/api/voice/words" && request.method === "POST") {
    const body = (await request.json().catch(() => ({}))) as { add?: unknown; remove?: unknown }
    if (typeof body.remove === "string") return json({ words: await settingsStore.saveVocabulary({ remove: body.remove }) })
    const add = settingsStore.vocabularyWord(body.add)
    if (!add) return json({ message: "A word or short phrase: at least three letters, at most three words." }, 400)
    return json({ words: await settingsStore.saveVocabulary({ add }) })
  }
  if (url.pathname === "/api/voice/prepare" && request.method === "POST") {
    if (!voice.voiceRuntime()) return json({ message: voice.voiceProblem() }, 400)
    if (!voice.voiceState().preparing && !voice.voiceState().ready) void voice.prepareVoice().catch(() => {})
    return json(voice.voiceState())
  }
  if (url.pathname === "/api/voice/cancel" && request.method === "POST") {
    return json({ cancelled: voice.cancelVoiceSetup() })
  }
  if (url.pathname === "/api/voice/warm" && request.method === "POST") {
    voice.warmVoice()
    return json({ warming: true })
  }
  if (url.pathname === "/api/voice/transcribe" && request.method === "POST") {
    const why = voice.voiceProblem()
    if (why) return json({ message: why }, 409)
    // Ten minutes of 16 kHz mono is 19 MB; nobody dictates a prompt longer than that.
    if (Number(request.headers.get("content-length") ?? 0) > 20_000_000) return json({ message: "That recording is too long; ten minutes is the limit." }, 413)
    try {
      const wav = new Uint8Array(await request.arrayBuffer())
      if (wav.byteLength > 20_000_000) return json({ message: "That recording is too long; ten minutes is the limit." }, 413)
      const settings = await settingsStore.load()
      return json({ text: await voice.transcribe(wav, url.searchParams.get("language") || settings.voiceLanguage, request.signal) })
    } catch (error) {
      return json({ message: error instanceof Error ? error.message : "could not transcribe that" }, 400)
    }
  }

  // The page's last step with a recording: the words it heard, put together from the stretches between your pauses,
  // tidied with the conversation's own words and the project's file names (voice-cleanup.ts). Text in, text out.
  if (url.pathname === "/api/voice/tidy" && request.method === "POST") {
    const body = (await request.json().catch(() => ({}))) as { heard?: unknown; parts?: unknown; session?: unknown }
    // Stretch by stretch, so a pause for thought is not taken for the end of a sentence.
    const parts = Array.isArray(body.parts) ? body.parts.filter((p): p is string => typeof p === "string").slice(0, 2000) : undefined
    const heard = (parts ? joinStretches(parts) : typeof body.heard === "string" ? body.heard : "").slice(0, 20_000)
    if (!heard.trim()) return json({ text: "" })
    const session = typeof body.session === "string" && body.session ? await sessions.load(body.session).catch(() => undefined) : undefined
    const terms = contextTerms(recentText(session?.messages ?? []), await projectFiles().catch(() => []))
    const settings = await settingsStore.load()
    const text = tidyDictation(heard, terms, settings.vocabulary)
    return json({ text: settings.voiceCommas ? await voice.addMissingCommas(text) : text })
  }

  // What is remembered for this project, as a list the Settings page can draw and forget from.
  if (url.pathname === "/api/memory" && request.method === "GET") {
    const entries = await memory.list({ project: root }).catch(() => [])
    return json({ entries: entries.map((entry) => ({ id: entry.id, content: entry.content, scope: entry.scope, pinned: Boolean(entry.pinned) })) })
  }

  if (url.pathname === "/api/memory" && request.method === "POST") {
    const body = (await request.json()) as { argument?: string; sessionId?: string }
    const parsed = runCommand("/memory " + (body.argument ?? "").trim())
    if (parsed.kind === "message") return json({ message: parsed.text })
    if (parsed.kind !== "memory") return json({ message: "not a memory command" }, 400)
    try {
      if (parsed.action === "add") {
        const entry = await memory.add({ scope: "project", content: parsed.text!, project: root })
        return json({ message: "remembered: " + entry.content })
      }
      if (parsed.action === "forget") {
        const gone = await memory.remove(parsed.text!)
        return json({ message: gone ? "forgotten" : "no memory with that id" })
      }
      if (parsed.action === "clear") {
        const count = await memory.clear()
        return json({ message: count ? "forgot " + count + (count === 1 ? " memory" : " memories") : "nothing to forget" })
      }
      const entries = await memory.list({ project: root, query: parsed.text })
      const NEWLINE = String.fromCharCode(10)
      return json({
        message: entries.length
          ? entries.map((entry) => entry.id + "  " + (entry.pinned ? "* " : "") + entry.content).join(NEWLINE)
          : parsed.text ? "nothing matches" : "nothing remembered yet",
      })
    } catch (error) {
      return json({ message: error instanceof Error ? error.message : "memory failed" })
    }
  }

  /**
   * The generation settings, and the voices an account has.
   *
   * GET hands the page the whole table so it can build the same two-level
   * list the terminal builds; POST changes one. Voices are a separate route
   * because they cost a network call, and a page that never opens the voice
   * list should never pay for it.
   */
  if (url.pathname === "/api/media-settings") {
    if (request.method === "POST") {
      const body = (await request.json()) as { option?: string; value?: string; model?: string }
      // A value belongs to a model, so saving one without saying which model is
      // saving it nowhere - refuse rather than guess.
      const named = typeof body.model === "string" ? body.model.trim() : ""
      // Exactly the model named, or nowhere. The forgiving resolver would pick
      // the default for nothing at all and write this onto a model nobody chose.
      const selected = exactSelection(named)
      if (!selected) return json({ ok: false, message: named ? "no such model: " + named : "which model?" }, 400)
      const value = String(body.value ?? DEFAULT)
      const id = String(body.option ?? "")
      try {
        requireMediaSetting(selected.provider.id, selected.model.id, id, value)
      } catch (error) {
        return json({ ok: false, message: error instanceof Error ? error.message : "Invalid setting" }, 400)
      }
      const next = withValue(await loadMedia(), selected.provider.id, selected.model.id, id, value)
      await saveMedia(next)
      return json({ ok: true, settings: next })
    }
    return json({ options: MEDIA_OPTIONS, settings: await loadMedia() })
  }

  if (url.pathname === "/api/voices") {
    try {
      const { CodeGoblinAudioCommand } = await import("../domain/audio-command")
      const result = await CodeGoblinAudioCommand.voices({ cwd: root })
      if (!result.ok) return json({ ok: false, message: result.message, voices: [] })
      return json({ ok: true, voices: result.voices.map((voice) => ({ id: voice.id, label: voice.name })) })
    } catch {
      return json({ ok: false, message: "could not reach the voice list", voices: [] })
    }
  }
  if (url.pathname === "/api/media" && request.method === "POST") {
    const body = (await request.json()) as { kind?: string; line?: string; model?: string; sessionId?: string }
    const kind = MEDIA_KINDS.find((entry) => entry.kind === body.kind)
    if (!kind) return json({ ok: false, message: "unknown media kind" }, 400)
    // The browser sends whichever model the picker is on, so the generator
    // uses the selection rather than a default nobody chose.
    const selected = resolveSelection(body.model)
    const result = await runMedia(
      kind.kind,
      String(body.line ?? ""),
      root,
      { provider: selected?.provider.id, model: selected?.model.id },
      // Read fresh rather than held: the terminal writes the same file, and
      // a page left open overnight should not generate with last night's
      // settings.
      await loadMedia(),
    )
    // Kept in the conversation, so it is still there after a reload and the next prompt can refer to it. Not
    // while an answer runs there: that turn saves the conversation as it holds it, which would drop this.
    const made = mediaMessage(kind.kind, String(body.line ?? ""), result)
    const sessionId = typeof body.sessionId === "string" ? body.sessionId : ""
    if (made && selected && !(sessionId && activeTurns.has(sessionId))) {
      const session = (sessionId ? await sessions.load(sessionId) : undefined) ?? sessions.create(selected.provider.id, selected.model.id, root)
      if (session.messages.length === 0) session.messages.push({ role: "system", content: systemPrompt("browser") })
      session.messages.push(made)
      await saveReviewSession(session)
      return json({ ...result, sessionId: session.id })
    }
    return json(result)
  }

  /**
   * Serve a generated file back to the page.
   *
   * An image nobody can look at is barely an image, so the browser has to be
   * able to fetch what was just written.
   *
   * Confined to the media output directory rather than the working tree. The
   * first version allowed anything resolveInside allowed, which meant this
   * would happily hand over .git/config - a file that quite often has a token
   * in a remote URL. This endpoint exists to show generated media and now it
   * can do nothing else.
   */
  // /open: a project file's text, for the person to read in the page. Inside
  // the project only, text only, and cut at 1 MB.
  if (url.pathname === "/api/view" && request.method === "GET") {
    const target = url.searchParams.get("path") ?? ""
    let absolute: string
    try { absolute = resolveInside(root, target) } catch { return json({ ok: false, message: "outside the project" }) }
    const handle = file(absolute)
    if (!(await handle.exists())) return json({ ok: false, message: "no such file: " + target })
    const bytes = new Uint8Array(await handle.slice(0, 1_000_000).arrayBuffer())
    if (bytes.includes(0)) return json({ ok: false, message: target + " is not a text file" })
    return json({ ok: true, path: target, text: new TextDecoder().decode(bytes), truncated: handle.size > 1_000_000 })
  }

  if (url.pathname === "/api/file" && request.method === "GET") {
    const target = url.searchParams.get("path") ?? ""
    let absolute: string
    try {
      absolute = resolveInside(root, target)
    } catch {
      return json({ error: "outside the working directory" }, 403)
    }
    if (!withinMediaOutput(root, absolute)) {
      return json({ error: "only generated media is served here" }, 403)
    }
    const handle = file(absolute)
    if (!(await handle.exists())) return json({ error: "not found" }, 404)
    return new Response(handle, { headers: mediaHeaders(absolute) })
  }
  if (url.pathname === "/api/undo" && request.method === "POST") {
    const body = (await request.json()) as { sessionId?: string; direction?: string }
    const id = body.sessionId ?? ""
    if (id && activeTurns.has(id)) return json({ message: "an answer is still running; undo once it finishes" }, 409)
    // After a restart the conversation's undo history comes back from its saved file.
    const saved = /^[a-zA-Z0-9_-]+$/.test(id) ? await sessions.load(id).catch(() => undefined) : undefined
    const edits = editsBySession.get(id) || (saved ? editsFor(id, saved.review) : undefined)
    const forward = body.direction === "redo"
    if (!edits) return json({ message: "nothing to undo - no file has been changed this session" })
    try {
      const checkpoint = forward ? await edits.redo(root) : await edits.undo(root)
      if (!checkpoint) return json({ message: nothingToDo(edits, forward) })
      // Saved straight away, so a restart does not undo the same turn twice.
      if (saved) await saveReviewSession(saved).catch(() => {})
      return json({ message: (forward ? "redid " : "undid ") + describeCheckpoint(checkpoint) })
    } catch (error) {
      return json({ message: "undo failed: " + (error instanceof Error ? error.message : "unknown") }, 500)
    }
  }

  if (url.pathname === "/api/diff" && request.method === "GET") {
    const id = url.searchParams.get("sessionId") ?? ""
    const saved = !editsBySession.has(id) && id ? await sessions.load(id) : undefined
    const edits = editsBySession.get(id) || (saved ? editsFor(id, saved.review) : undefined)
    if (!edits) return json({ files: [], added: 0, removed: 0, message: id ? "No edit history is available for this conversation in this server run." : "No conversation is selected." })
    const changes = await changesIn(root, edits)
    return json({ ...changes, message: [edits.reviewNotice, summarise(changes)].filter(Boolean).join(" ") })
  }

  if (url.pathname === "/api/stop" && request.method === "POST") {
    const body = (await request.json()) as { sessionId?: string }
    const id = body.sessionId ?? ""
    const active = activeTurns.get(id)
    if (active) {
      active.controller.abort()
      subagentsBySession.get(id)?.stopAll()
      // Unblock a turn waiting on consent, or it will hang forever.
      consent.abandon(id)
      // Wait for the aborted turn to commit its undo checkpoint and save the
      // session before releasing the lock or answering Stop.
      await Promise.race([active.done, Bun.sleep(2000)])
      return json({ ok: true })
    }
    return json({ ok: false, error: "no turn running" }, 404)
  }

  if (url.pathname === "/api/mode" && request.method === "POST") {
    const body = await request.json() as { sessionId?: string; mode?: string }
    if (!MODES.some((mode) => mode.id === body.mode)) return json({ ok: false, error: "invalid mode" }, 400)
    const ok = consent.setMode(body.sessionId ?? "", body.mode as PermissionMode)
    return json({ ok }, ok ? 200 : 404)
  }

  if (url.pathname === "/api/permission" && request.method === "POST") {
    const body = (await request.json()) as { id?: string; decision?: Decision }
    // answer() refuses anything unrecognised, so a malformed answer can never
    // be read as consent.
    if (!consent.answer(body.id ?? "", body.decision)) {
      return json({ ok: false, error: "no pending request" }, 404)
    }
    return json({ ok: true })
  }

  // The answer to the model's question tool: labels picked, words typed, or null for dismissed.
  if (url.pathname === "/api/question" && request.method === "POST") {
    const body = (await request.json().catch(() => ({}))) as { id?: string; answer?: unknown }
    if (!consent.answerQuestion(body.id ?? "", body.answer)) return json({ ok: false, error: "no pending question" }, 404)
    return json({ ok: true })
  }

  // /fork: a saved copy of the conversation to carry on in; the original is not touched.
  if (url.pathname === "/api/session/fork" && request.method === "POST") {
    const body = (await request.json().catch(() => ({}))) as { id?: unknown }
    const id = typeof body.id === "string" ? body.id : ""
    if (id && activeTurns.has(id)) return json({ message: "An answer is still running; fork once it finishes" }, 409)
    const source = id ? await sessions.load(id).catch(() => undefined) : undefined
    if (!source || !source.messages.some((message) => message.role === "user")) return json({ message: "Nothing to fork yet - say something first" }, 400)
    const copy = await sessions.fork(source)
    return json({ id: copy.id, title: copy.title })
  }

  // /copy: the whole conversation as Markdown, stored keys scrubbed - the same text /export writes.
  if (url.pathname === "/api/session/transcript" && request.method === "POST") {
    const body = (await request.json().catch(() => ({}))) as { id?: unknown }
    const id = typeof body.id === "string" ? body.id : ""
    const source = id ? await sessions.load(id).catch(() => undefined) : undefined
    if (!source || !source.messages.some((message) => message.role === "user")) return json({ message: "Nothing to copy yet - say something first" }, 400)
    return json({ text: await sessionMarkdown(source, Date.now()) })
  }

  // `!command` from the composer: run as the person, kept in the conversation for the next prompt.
  if (url.pathname === "/api/shell" && request.method === "POST") {
    const body = (await request.json().catch(() => ({}))) as { text?: unknown; sessionId?: unknown; provider?: unknown }
    const command = typedCommand(typeof body.text === "string" ? body.text : "")
    if (!command) return json({ error: "Type ! and then a command" }, 400)
    const sessionId = typeof body.sessionId === "string" ? body.sessionId : ""
    if (sessionId && activeTurns.has(sessionId)) return json({ error: "An answer is still running in this conversation; the command waits for it" }, 409)
    const loaded = sessionId ? await sessions.load(sessionId) : undefined
    const selection = (typeof body.provider === "string" ? exactSelection(body.provider) : undefined)
      ?? (loaded ? exactSelection(loaded.provider + "/" + loaded.model) : undefined)
      ?? defaultSelection()
    const session = loaded ?? sessions.create(selection.provider.id, selection.model.id, root)
    if (session.messages.length === 0) session.messages.push({ role: "system", content: systemPrompt("browser") })
    // Only the deny rules matter here; nothing is asked about a command the person typed.
    const run = await runTypedCommand(command, root, Permissions.withConfig(async () => "reject"), request.signal)
    if (run.message) {
      session.messages.push(run.message)
      await saveReviewSession(session)
    }
    return json({ sessionId: session.id, display: run.message?.display ?? "! " + command + "\n\n" + run.output, refused: run.refused })
  }

  // A page following an answer it did not start, or lost: the reload mid-answer, the stream that broke, the other
  // window. Without it the page sat idle while the server worked on, with no Stop, and every message it sent was
  // refused as "an answer is still running". What happened before is in the saved conversation; from here on, the
  // same events the page that started it gets. Ends when the answer does.
  if (url.pathname === "/api/follow" && request.method === "GET") {
    const id = url.searchParams.get("session") ?? ""
    const active = activeTurns.get(id)
    // One that is ending is waited out, so "not running" means a message sent now is taken, not refused.
    if (active && (active.over || active.controller.signal.aborted)) await Promise.race([active.done, Bun.sleep(5000)])
    if (!active || active.over || active.controller.signal.aborted) return json({ running: false })
    const stream = new ReadableStream({
      start(controller) {
        const encoder = new TextEncoder()
        const push = (event: unknown) => { try { controller.enqueue(encoder.encode("data: " + JSON.stringify(event) + "\n\n")) } catch {} }
        const beat = setInterval(() => { try { controller.enqueue(encoder.encode(": keepalive\n\n")) } catch { clearInterval(beat) } }, 5000)
        ;(active.listeners ??= new Set()).add(push)
        let ended = false
        const end = () => {
          if (ended) return
          ended = true
          clearInterval(beat)
          active.listeners?.delete(push)
          try { controller.close() } catch {}
        }
        push({ type: "following", id })
        for (const event of consent.unanswered(id)) push(event)
        void active.done.then(() => setTimeout(end, 20))
        request.signal.addEventListener("abort", end)
      },
    })
    return new Response(stream, { headers: { "content-type": "text/event-stream", "cache-control": "no-cache", connection: "keep-alive" } })
  }

  // /compact: the older part of the conversation summarised now, by the conversation's own model. It only said
  // "compaction runs automatically" - at three quarters of a 1M window, while every step re-read a third of one.
  // Kept word for word: the recent part an idle compaction keeps (about 30K tokens), not a quarter of the window,
  // which on a 1M model left almost everything. A summary that fails changes nothing.
  if (url.pathname === "/api/compact" && request.method === "POST") {
    const body = (await request.json().catch(() => ({}))) as { sessionId?: unknown }
    const id = typeof body.sessionId === "string" ? body.sessionId : ""
    if (activeTurns.has(id)) return json({ ok: false, message: "An answer is running in this conversation; /compact once it ends." }, 409)
    const session = id ? await sessions.load(id).catch(() => undefined) : undefined
    if (!session) return json({ ok: false, message: "Nothing to compact yet - send a message first." })
    const selection = await resolveStartupModel(session.model ? session.provider + "/" + session.model : session.provider).catch(() => undefined)
    if (!selection || kindOf(selection.model) !== "text") return json({ ok: false, message: "This conversation's model is not available, so it cannot write the summary. Pick a model and try again." })
    const { provider, model } = selection
    if (model.contextWindow <= 0) return json({ ok: false, message: "This model's context window is unknown, so there is no telling what to keep; history unchanged." })
    const key = apiKey(provider.id)
    if (key === undefined) return json({ ok: false, message: `No API key for ${provider.label}.` })
    const keepWindow = idleKeepWindow(model.contextWindow)
    const messages = [...(session.messages as Message[])]
    if (!planCompaction(messages, keepWindow).summarise.length) return json({ ok: false, message: "Nothing to compact yet - the whole conversation still fits in the recent part that is kept word for word." })
    // Held like an answer, so a message sent meanwhile waits and Stop reaches it.
    const stop = new AbortController()
    let finish!: () => void
    const running: ActiveTurn = { controller: stop, done: new Promise<void>((resolve) => { finish = resolve }), steer: [], over: true }
    activeTurns.set(id, running)
    cancelIdleCompact(id)
    try {
      const before = conversationTokens(messages)
      let spend = session.spend ?? { input: 0, output: 0 }
      // Undefined once a request has no known price (a local model): no made-up figure is given.
      let cost: number | undefined = 0
      for await (const event of compactConversation({
        provider, modelId: model.id, apiKey: key, messages, contextWindow: model.contextWindow, keepWindow, strict: true, signal: stop.signal,
        archive: sessions.appendArchive.bind(null, id),
      })) {
        if (event.type === "spend") {
          const dollars = costOf(event, model.price)
          cost = cost === undefined || dollars === undefined ? undefined : cost + dollars
          spend = addSpend(spend, { ...event, dollars })
        }
      }
      const now = (await sessions.load(id).catch(() => undefined)) ?? session
      now.messages = messages
      now.spend = spend
      await sessions.save(now)
      const after = conversationTokens(messages)
      const DOLLAR = String.fromCharCode(36)
      return json({
        ok: true,
        message: `Compacted: about ${Math.round(before / 1000)}K tokens of conversation to ${Math.round(after / 1000)}K - each step now sends that much less.${cost === undefined ? "" : ` The summary cost about ${DOLLAR}${cost.toFixed(3)}.`} /export still has every word.`,
        spend, context: usage(messages, model.contextWindow),
      })
    } catch (error) {
      if (stop.signal.aborted) return json({ ok: false, message: "Compaction stopped; history unchanged." })
      return json({ ok: false, message: "Could not compact: " + (error instanceof Error ? error.message : "the summary failed") + " - history unchanged." })
    } finally {
      if (activeTurns.get(id) === running) activeTurns.delete(id)
      finish()
    }
  }

  // Sent while an answer runs - the send button or Ctrl+S with words in the box: handed to the model at its next step,
  // the answer carrying on (runAgent's interjections). Refused when no answer is running, and the page sends it as
  // a message of its own instead. Commands and !shell lines are not sent this way: the page queues those.
  if (url.pathname === "/api/steer" && request.method === "POST") {
    const body = (await request.json().catch(() => ({}))) as { sessionId?: string; text?: string; pastes?: unknown; images?: { name?: string; dataUrl?: string }[]; files?: { name?: unknown; text?: unknown }[] }
    const id = typeof body.sessionId === "string" ? body.sessionId : ""
    const text = typeof body.text === "string" ? body.text.trim() : ""
    // A picture or a file with no words is a message: a screenshot on its own often says it all.
    if (!text && !body.images?.length && !body.files?.length) return json({ ok: false, error: "empty message" }, 400)
    const active = activeTurns.get(id)
    if (!active || active.over || active.controller.signal.aborted) return json({ ok: false, error: "no answer is running" }, 409)
    const whole = sessions.unfoldPastes(text, body.pastes)
    const mentioned = await expandMentions(whole, root)
    const images = [...(await attachedImages(body.images)), ...mentioned.images]
    const content = mentioned.content + attachedFilesText(body.files)
    // Looked at again after reading the mentions: the answer may have ended meanwhile, with nothing left to take it.
    if (activeTurns.get(id) !== active || active.over || active.controller.signal.aborted) return json({ ok: false, error: "no answer is running" }, 409)
    const message: Message = mentioned.files.length || images.length || content !== text
      ? { role: "user", content, display: text, images, at: Date.now() }
      : { role: "user", content: text, at: Date.now() }
    const steerId = crypto.randomUUID()
    active.steer.push({ id: steerId, message })
    // The model waiting on a question takes this as the reply, now: the question ends, and this is read next.
    const answered = consent.answerInChat(id)
    return json({ ok: true, id: steerId, ...(answered ? { answered } : {}) })
  }

  if (url.pathname === "/api/chat" && request.method === "POST") {
    const body = (await request.json()) as {
      text?: string
      sessionId?: string
      provider?: string
      agent?: string
      /** Pictures the page attached, already data URLs. */
      images?: { name?: string; dataUrl?: string }[]
      /** Ask for approval, Approve for me or Full access - ask when missing. */
      mode?: string
      planning?: boolean
      /** /boost: the person asks for subagents on this message (the tool itself is always offered). */
      boost?: boolean
      /** Long pastes the page folded to tokens; the text shown keeps the tokens. */
      pastes?: unknown
      /** Text files attached in the page: sent to the model as their contents. */
      files?: { name?: unknown; text?: unknown }[]
      /** Sent by the page for a background job that ended, not typed: kept and drawn as a notice. */
      automatic?: boolean
    }
    const text = (body.text ?? "").trim()
    if (!text && !body.images?.length && !body.files?.length) return json({ error: "empty prompt" }, 400)
    const requestedId = typeof body.sessionId === "string" ? body.sessionId.trim() : ""
    if (requestedId && activeTurns.has(requestedId)) {
      return json({ error: "An answer is still running in this conversation; wait for it to finish or stop it first.", running: true }, 409)
    }

    const turn = new AbortController()
    let finishTurn!: () => void
    const done = new Promise<void>((resolve) => { finishTurn = resolve })
    const running: ActiveTurn = { controller: turn, done, steer: [] }
    if (requestedId) activeTurns.set(requestedId, running)
    let streamStarted = false
    /** The id the turn is held under once the session is known - a new conversation's own id. */
    let lockedId = requestedId
    try {
    const whole = sessions.unfoldPastes(text, body.pastes)

    const loaded = requestedId ? await sessions.load(requestedId) : undefined
    if (body.agent !== undefined && (typeof body.agent !== "string" || body.agent.length > 128)) return json({error:"Invalid agent profile"},400)
    let profile: ReturnType<typeof selectedAgent>
    let selection
    try {
      profile=selectedAgent(body.agent===undefined ? loaded?.agent : body.agent || undefined,root)
      const inherited=body.provider ? await resolveStartupModel(body.provider) : defaultSelection()
      selection=inherited ? await agentSelection(profile,inherited) : undefined
    } catch(error) {return json({error:error instanceof Error ? error.message : "Agent unavailable"},400)}
    if (!selection || kindOf(selection.model) !== "text") return json({ error: "Requested chat model is unavailable; choose a model before continuing." }, 400)
    const { provider, model } = selection
    const key = apiKey(provider.id)
    if (key === undefined) return json({ error: `No API key for ${provider.label}.` }, 400)

    const session =
      loaded ?? sessions.create(provider.id, model.id, root)
    if (requestedId && requestedId !== session.id && activeTurns.get(requestedId)?.controller === turn) {
      activeTurns.delete(requestedId)
    }
    if (activeTurns.has(session.id) && activeTurns.get(session.id)?.controller !== turn) {
      return json({ error: "An answer is still running in this conversation; wait for it to finish or stop it first.", running: true }, 409)
    }
    activeTurns.set(session.id, running)
    cancelIdleCompact(session.id)
    // The note about an idle compaction is for the next time it is opened, once.
    delete session.idleCompacted
    lockedId = session.id
    // Switched off before the conversation had been saved: carried into it now.
    if (!loaded && pendingMcpOff.has("")) { session.mcpOff = pendingMcpOff.get(""); pendingMcpOff.delete("") }
    session.provider = provider.id
    session.model = model.id
    session.agent = profile?.name

    if (session.messages.length === 0) {
      session.messages.push({
        role: "system",
        content: systemPrompt("browser"),
      })
    }
    // Mentions are read here, so the stored message carries its files and a
    // resumed conversation still has the context it was answered with.
    // A custom command or a skill is sent as its text; the line typed is what is shown.
    const invoked = whole.startsWith("/") ? resolveInvocation(whole, root) : undefined
    // "@explore <task>" hands the task to that agent, with subagents on for this message.
    const delegated = invoked ? undefined : agentMention(whole, root)
    if (delegated) body.boost = true
    const boosted = body.boost === true && !invoked && !delegated
    const mentioned = await expandMentions(invoked ? invoked.content : delegated ? delegated.content : boosted ? whole + BOOST_NOTE : whole, root)

    // Pictures arrive two ways and mean the same thing once they are here:
    // attached in the page, or @mentioned by path like any other file.
    // Kept as files too, so a tool that needs one (crop, zoom, a script) can be pointed at it.
    const images = [...(await attachedImages(body.images)), ...mentioned.images]
    // Attached text files go to the model as their contents, after what was typed.
    const filesText = attachedFilesText(body.files)
    mentioned.content += filesText

    session.messages.push(
      body.automatic === true
        ? { role: "user", content: text, display: jobs.wakeDisplay(text), automatic: true, at: Date.now() }
        : mentioned.files.length || images.length || invoked || delegated || boosted || filesText || whole !== text
        ? { role: "user", content: mentioned.content, display: text, images, at: Date.now() }
        : { role: "user", content: text, at: Date.now() },
    )
    // Everything after it is this turn's; stamped when the turn is saved, for /timestamps.
    const turnFrom = session.messages.length

    // Server-sent events: the browser gets the same event stream the TUI sees.
    const stream = new ReadableStream({
      async start(controller) {
        const encoder = new TextEncoder()
        const send = (event: unknown) => {
          try {
            controller.enqueue(encoder.encode(`data: ${JSON.stringify(event)}

`))
          } catch {}
          for (const listen of running.listeners ?? []) listen(event)
        }

        const encoderPing = new TextEncoder()
        const heartbeat = setInterval(() => {
          try {
            controller.enqueue(encoderPing.encode(": keepalive" + String.fromCharCode(10, 10)))
          } catch {
            clearInterval(heartbeat)
          }
        }, 5000)

        send({ type: "session", id: session.id, model:provider.id + "/" + model.id, agent:profile?.name || "" })
        // One checkpoint per turn, so undo takes back the whole answer.
        const edits = editsFor(session.id, session.review)
        session.activity = normaliseActivity(session.activity, true)
        edits.begin(text)
        // Say what was attached: a mention that silently did nothing and a
        // mention that worked would otherwise look exactly the same.
        if (mentioned.files.length) send({ type: "attached", files: mentioned.files })
        const permissions = withMode(consent.forSession(session.id, send), body)
        const askUser = consent.askerFor(session.id, send)
        // Register live controls before waiting for external servers to start.
        await mcp.settled(10_000)
        subagentContexts.set(session.id, {
          provider,
          modelId: model.id,
          apiKey: key,
          root,
          where: "browser",
          contextWindow: model.contextWindow,
          permissions,
          history: edits,
          mcp: withoutServers(mcp, session.mcpOff ?? []),
          instructions: [skillIndex(listSkills(root)), withoutServers(mcp, session.mcpOff ?? []).notice()].filter(Boolean).join(String.fromCharCode(10, 10)) || undefined,
          effort: effortFor(model, settingsStore.effortForModel(await settingsStore.load(), provider.id + "/" + model.id)),
        })
        let subagents = subagentsBySession.get(session.id)
        if (!subagents) {
          const id = session.id
          subagents = new SubagentManager(() => subagentContexts.get(id)!)
          subagentsBySession.set(id, subagents)
        }
        subagents.onEvent = (event) => {
          recordActivity(session.activity!, event)
          send(
            event.type === "subagent_event" && event.event.type === "tool_denied"
              ? { ...event, event: { ...event.event, label: refusalLabel(event.event) } }
              : event,
          )
        }
        // What a running command prints, for its row in the browser: gathered for a moment so a chatty
        // command is a few events a second, and scrubbed of stored keys. It never goes to the model.
        const printed = new Map<string, string>()
        let printedTimer: ReturnType<typeof setTimeout> | undefined
        const outputSecrets = storedSecrets()
        const sendPrinted = () => {
          printedTimer = undefined
          for (const [id, text] of printed) send({ type: "tool_output", id, text: redactSecrets(text, outputSecrets).slice(-8000) })
          printed.clear()
        }
        // The turn so far, on disk, as the terminal does it: saved as the prompt is sent and after each finished
        // step, no oftener than every two seconds (a step inside the two seconds is saved when they are up).
        // The server closed part way through a turn used to lose the prompt and every step, while the files the
        // steps had changed stayed changed. A save that made this conversation a copy is remembered for the end.
        let progressSavedAt = 0
        let progressLater: ReturnType<typeof setTimeout> | undefined
        let turnOver = false
        let copiedMidTurn: string | undefined
        const saveProgress = (force = false) => {
          const wait = 2000 - (Date.now() - progressSavedAt)
          if (!force && wait > 0) { progressLater ??= setTimeout(() => { progressLater = undefined; if (!turnOver) saveProgress(true) }, wait); return }
          clearTimeout(progressLater)
          progressLater = undefined
          progressSavedAt = Date.now()
          void sessions.save(session).then((saved) => { copiedMidTurn ??= saved.copiedFrom }, () => {})
        }
        saveProgress(true)
        try {
          for await (const event of runAgent({
            onToolOutput: (id, text) => { printed.set(id, (printed.get(id) ?? "") + text); printedTimer ??= setTimeout(sendPrinted, 120) },
            provider,
            modelId: model.id,
            apiKey: key,
            messages: session.messages as Message[],
            root,
            contextWindow: model.contextWindow,
            images: acceptsImages(selection),
            permissions,
            // Always offered, unless an agent profile limits the tools - or while subagents started before are still out.
            subagents: !profile?.tools || subagents.running().length ? subagents : undefined,
            tools: profile?.tools,
            extraTools: withBrowserPanel(withoutServers(mcp, session.mcpOff ?? []), session.mcpOff ?? []),
            askUser,
            memory: await memory.recall({ project: root, session: session.id }),
            // Read fresh: the switch in Settings applies from the next answer.
            memoryTool: (await settingsStore.load()).modelMemory,
            diagnostics: (await settingsStore.load()).diagnostics,
            // Servers that are configured but down are named, so the model says so
            // rather than reaching for an unrelated tool in their place.
            instructions: [profile ? "Active agent: " + profile.name + "\n" + profile.prompt : undefined, skillIndex(listSkills(root)), withoutServers(mcp, session.mcpOff ?? []).notice()].filter(Boolean).join(String.fromCharCode(10, 10)) || undefined,
            history: edits,
            // Compaction archives what it replaces, so /export still has every word.
            archive: sessions.appendArchive.bind(null, session.id),
            effort: effortFor(model, settingsStore.effortForModel(await settingsStore.load(), provider.id + "/" + model.id)),
            signal: turn.signal,
            // Sent while it ran: taken at the next step, and said to the page by id so it can show them there.
            interjections: () => {
              const taken = running.steer.splice(0)
              if (taken.length) send({ type: "interjected", ids: taken.map((each) => each.id), shown: taken.map((each) => each.message.display ?? each.message.content) })
              return taken.map((each) => each.message)
            },
          })) {
            recordActivity(session.activity!, event)
            // Said to the page as they were taken (interjections); saved with the step they joined.
            if (event.type === "interjected") { saveProgress(); continue }
            if (event.type === "tool_end" && printed.size) { clearTimeout(printedTimer); sendPrinted() }
            if (event.type === "tool_end") saveProgress()
            // A refused call carries who refused it; the label is composed here
            // so the browser and the terminal say the same words about it.
            if (event.type === "spend") {
              session.spend = addSpend(session.spend ?? { input: 0, output: 0 }, { ...event, dollars: costOf(event, model.price) })
            }
            send(
              event.type === "tool_denied" ? { ...event, label: refusalLabel(event) }
                // The row says which file, not the raw JSON that cut the path off.
                : event.type === "tool_start" ? { ...event, asked: askedFor(event.name, event.args) }
                : event,
            )
            if (event.type === "spend" || event.type === "turn_end") send({
              type: "usage",
              spend: session.spend,
              context: usage(isLocalChat(provider, model.id) ? localChatMessages(session.messages) : session.messages, model.contextWindow),
            })
          }
          // Nothing sent from here on is taken: the page sends those as messages of their own.
          running.over = true
          // Committed before saving, so the turn's undo checkpoint is saved with it.
          edits.commit(root)
          sessions.stampNew(session.messages, turnFrom)
          // Carried on in another window as well while this turn ran: both are kept, and this one is a copy now.
          turnOver = true
          clearTimeout(progressLater)
          const saved = await saveReviewSession(session)
          const copiedFrom = saved.copiedFrom ?? copiedMidTurn
          if (session.messages.at(-1)?.stopped) send({ type: "stopped" })
          else scheduleIdleCompact(session, provider, model, key)
          send({ type: "saved", id: session.id, title: session.title, ...(copiedFrom ? { copiedFrom } : {}) })
        } catch (error) {
          // Stopping mid-stream throws out of the loop. The TUI keeps the
          // conversation when that happens; here it used to vanish - the
          // prompt never reached Sessions and could not be resumed. A stop
          // is also not an error worth reporting. A provider failure is saved
          // too: an approved write may already be on disk, and losing the
          // conversation would lose the only record of it and its diff.
          if (turn.signal.aborted && !session.messages.at(-1)?.stopped) session.messages.push({ role: "assistant", content: "", stopped: true })
          edits.commit(root)
          await saveReviewSession(session).catch(() => {})
          if (turn.signal.aborted) send({ type: "stopped" })
          else send({ type: "error", message: error instanceof Error ? error.message : "request failed" })
        } finally {
          running.over = true
          turnOver = true
          clearTimeout(progressLater)
          edits.commit(root)
          clearInterval(heartbeat)
          // By the id it was held under: a save that made a copy has changed session.id.
          if (activeTurns.get(lockedId ?? session.id)?.controller === turn) activeTurns.delete(lockedId ?? session.id)
          finishTurn()
          try { controller.close() } catch {}
        }
      },
    })

    streamStarted = true
    return new Response(stream, {
      headers: { "content-type": "text/event-stream", "cache-control": "no-cache", connection: "keep-alive" },
    })
    } finally {
      if (!streamStarted) {
        // Anything that ended this request before the stream - a refusal or a throw - lets the conversation go.
        for (const id of new Set([requestedId, lockedId])) if (id && activeTurns.get(id)?.controller === turn) activeTurns.delete(id)
        finishTurn()
      }
    }
  }

  if (url.pathname === "/logo.png") {
    return new Response(file(ASSETS.logo), {
      headers: { "content-type": "image/png", "cache-control": "max-age=86400", "x-content-type-options": "nosniff" },
    })
  }

  if (url.pathname === "/app.js" || url.pathname === "/voice-capture.js") {
    return new Response(file(url.pathname === "/app.js" ? ASSETS.appJs : ASSETS.voiceCapture), {
      headers: { "content-type": "text/javascript; charset=utf-8", "cache-control": "no-store", "x-content-type-options": "nosniff" },
    })
  }

  // With the chosen theme already in it, so it does not draw in the default colours first (look.ts).
  return new Response(withLook(await file(page).text(), await settingsStore.load()), {
    headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store", ...PAGE_HEADERS },
  })
}

let server
for (const port of [4400, 4401, 4402, 4403, 0]) {
  try {
    server = Bun.serve<TerminalSocket["data"]>({
      port,
      hostname: "127.0.0.1",
      // Seconds a quiet connection is kept (Bun's most is 255). The passes set it short to show LONG_QUIET holds.
      idleTimeout: Math.min(255, Math.max(1, Number(process.env.CODEGOBLIN_WEB_IDLE_SECONDS) || 255)),
      fetch: handle as (request: Request, server: Bun.Server<TerminalSocket["data"]>) => Promise<Response>,
      websocket: {
        open(socket) {
          const size = socket.data as TerminalSocket["data"] & { cols?: number; rows?: number; browser?: boolean }
          if (size.browser) { panel.addViewer(socket as unknown as { send: (text: string) => void }); return }
          startTerminal(socket as unknown as TerminalSocket, size.cols, size.rows)
        },
        message(socket, message) {
          if ((socket.data as { browser?: boolean }).browser) {
            const text = String(message)
            // Opening it from the panel connects the model's tools too; closing it ends Chrome.
            if (text === '{"t":"start"}') void openPanel().catch(() => {})
            else if (text === '{"t":"stop"}') panel.stop()
            else void panel.message(text, socket as unknown as { send: (text: string) => void })
            return
          }
          terminalMessage(socket as unknown as TerminalSocket, message as string)
        },
        close(socket) {
          if ((socket.data as { browser?: boolean }).browser) { panel.removeViewer(socket as unknown as { send: (text: string) => void }); return }
          endTerminal(socket as unknown as TerminalSocket)
        },
      },
    })
    break
  } catch (error) {
    const inUse = error instanceof Error && /in use|EADDRINUSE/i.test(error.message)
    if (!inUse) throw error
    console.log(`port ${port} busy, trying the next one`)
  }
}

if (!server) {
  console.error("Could not bind any port.")
  process.exit(1)
}

// The model's browser going to this page asks in every mode: from it a page could call /api/shell.
setAppPort(server.port)
console.log(`CodeGoblin web -> http://localhost:${server.port}  (loopback only)`)

// MCP servers started as child processes go when this server does.
// SIGHUP: the console window closed (Windows gives a few seconds) - Chrome is closed properly then too, so a sign-in
// made just before is kept (BrowserPanel.stop).
for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"] as const) {
  process.on(signal, () => {
    void Promise.all([panel.stop(), mcp.close(),...[...codexLogins.values(), ...cursorLogins.values()].map((login) => login.cancel())]).finally(() => process.exit(0))
  })
}
