/**
 * CodeGoblin TUI.
 *
 *   bun run tui
 *   bun run tui -- --model zai/glm-5.3
 *
 * Raw ANSI, no framework.
 */
import { ansi, theme, dim, invert, noInvert, applyTheme as paintTheme } from "./ansi"
import { APPEARANCES, effectiveTheme, terminalLooksLight } from "../core/theme"
import { LEADER_DEFAULTS, loadKeymap, type LeaderAction } from "./keybinds"
import os from "node:os"
import fs from "node:fs"
import path from "node:path"
import { Global } from "../platform/paths"
import { homeLayout, pickTip, setHomeTip } from "./wordmark"
import { toolDetail, type DetailLine } from "./tool-detail"
import { THEMES } from "../core/theme"
import { EFFORTS } from "../core/settings"
import { createKeyReader } from "./keys"
import { parseLaunch } from "./args"
import { lastUsedModel, resolveStartupModel } from "../core/model-selection"
import { isEmpty, paint, textOf, type Span } from "./screen-select"
import { wheelStep, type Wheel } from "./wheel"
import { carryOn, errorLine, errorText, farewell, logEntry, writeCrash } from "./crash"
import { isLiveCommand } from "./live-commands"
import { footerHeight, formatStatusBar } from "./layout"
import { copyText, ctrlCAction, dialogEscAt, dialogRowAt, insideDialog, readClipboardImage } from "./interaction"
import { keepPasted } from "../core/pasted"
import { activateCatalog, addressNotices, refreshCatalog, refreshExperientialModels, refreshLiveModels, refreshRefuselessModels, selectionsByKind, selectionsOfKind } from "../core/providers"
import { apiKey as storedKey } from "../core/auth"

// Set once the screen is first drawn. Startup waits on a file or two (the settings, for the model used
// last), and a task started before that wait - the catalogue below, which answers at once from its cache -
// can finish during it. Drawing then would read state this file has not reached yet, and that ended the app.
let started = false
// Kept up here for the same reason: an error can arrive before the end of this file has run.
const crashFile = path.join(Global.Path.log, "tui-crash.log")
const crashTimes: number[] = []
let ending = false

// Model lists that change often are read live once, without holding up startup.
void refreshExperientialModels()
void refreshRefuselessModels(undefined, storedKey("refuseless"))
void refreshLiveModels(storedKey)
// models.dev: every provider for /connect, and the ones with a key in the picker.
// Before the first draw there is nothing to refresh: startup reads the same lists itself when it gets there.
void refreshCatalog(storedKey).then(() => {
  if (!started) return
  refreshConnected()
  // A provider the catalog has moved to another host is still called at the old one; say so, once.
  const notice = addressNotices()[0]
  if (notice && !status) status = notice
  render()
})
import { isLocalChat } from "../core/local-provider"
import { localCommand } from "../core/local-command"
import { runTypedCommand, typedCommand } from "../core/user-shell"
import { LOCAL_CATALOG, currentDownload, downloadModel, gb as gbOf, isInstalled, lastDownload, progressText } from "../core/local-downloads"
import { ownedModelsDir } from "../core/local-runtime"
import { normalizeCommand } from "../core/commands"
import { USAGE_NOTICE, usageNoticeShown, usageStartup, usageStatusLine } from "../core/usage-stats"
import { cliAuthStatus, cliStatuses } from "../core/cli-status"
import { cliHandoff } from "../core/cli-handoff"
import { fetchBalance, balanceRows } from "../core/balance"
import { codexAccount, cachedCodexAccount, accountRows, startCodexLogin } from "../core/codex-account"
import { subscriptionAccount, cachedSubscriptionAccount, subscriptionRows } from "../core/subscription-account"
import { startCursorLogin } from "../core/cursor-sdk"
import { IMPORTERS, type ImportSource } from "../core/conversation-import"
import { openCodexLogin, openCursorLogin } from "../core/open-browser"
import * as Dialogs from "./dialog"
import { COMMA_NEEDS, VOICE_LANGUAGES, VOICE_NEEDS, addMissingCommas, commaState, prepareCommas, cancelVoiceSetup, prepareVoice, stopVoice, transcribe, voiceProblem, voiceState, warmVoice } from "../core/voice"
import { canRecord, record, stopRecorder, warmRecorder, type Recording } from "../core/voice-record"
import { contextTerms, recentText, tidyDictation } from "../core/voice-cleanup"
import { changesIn, summarise, countsOf, statusLetter, type Changes } from "../core/changes"
import {
  caretInComposer,
  charAfter,
  charBefore,
  ComposerHistory,
  deleteRange,
  INLINE_TOKEN,
  insert as insertText,
  layoutComposer,
  lineEdge,
  moveLine,
  moveTo,
  offsetInComposerLine,
  selectAll,
  selectedText,
  selection as composerSelection,
  wordEnd,
  wordStart,
  type Composer,
  type ComposerLine,
} from "./composer"
import { displayWidth, sliceFromWidth, truncateMiddle, truncateToWidth, padToWidth, padStartToWidth, wrapToWidth as wrapWords } from "./width"
import { renderMarkdown } from "./markdown"
import {
  paletteFor,
  renderPalette,
  setFileCache,
  setConnectedProviders,
  slashRange,
  type PaletteItem,
} from "./palette"
import { findMention, expandMentions, droppedMentions, droppedImages, imageTypeOf } from "../core/mention"
import { History, describe as describeCheckpoint, nothingToDo } from "../core/undo"
import * as settingsStore from "../core/settings"
import {
  loadMedia,
  saveMedia,
  withValue,
  requireMediaSetting,
  optionById,
  labelOf,
  optionsForModel,
  valueOf,
  DEFAULT as MEDIA_DEFAULT,
  type MediaSettings,
  type MediaChoice,
} from "../core/media-settings"
import { exportSession, sessionMarkdown } from "../core/export"
import { githubLogin, githubToken, NO_GITHUB, share, unshare } from "../core/share"
import { runMedia, describeMedia, mediaMessage, type MediaKind } from "../core/media"
import * as memory from "../core/memory"
import { globFiles } from "../core/search"
import { CONNECTABLE, KIND_LABEL, defaultSelection, resolveSelection, acceptsImages, effortFor, effortHint, effortLevels, effortProblem, takesEffort, type Selection, kindOf } from "../core/providers"
import { apiKey, connect, disconnect, connections, storePath, envVariable } from "../core/auth"
import { compactConversation, localChatMessages, runAgent, type Attachment, type Message } from "../core/agent"
import { idleCompaction, idleKeepWindow, idleNote } from "../core/idle-compact"
import type { Answer, AskUser, Question } from "../core/question"
import { COMMANDS, isCommand, runCommand } from "../core/commands"
import * as sessions from "../core/sessions"
import { normaliseActivity, recordActivity } from "../core/session-activity"
import {
  usage,
  shouldCompact, formatInput, costOf,
  planCompaction, boundSummaryInput,
  applyCompaction,
  addSpend,
  priceOf,
  formatSpend,
  formatContext,
  type Spend,
} from "../core/context"
import { marker, counts, currentStep, planDone, type Todo } from "../core/todo"
import { Permissions, decisionsFor, MODES, nextMode, askedFor, toolLabel, refusalLabel, decisionHints, type Decision, type PermissionMode } from "../core/permission"
import { McpManager, withoutServers } from "../core/mcp"
import { browserStatus, switchBrowser } from "../core/browser"
import { BOOST_NOTE, SubagentManager, listAgents, selectedAgent, agentSelection, type SubagentEvent } from "../core/subagents"
import { customCommands, invocationItems, resolveInvocation } from "../core/invocations"
import { listSkills, skillIndex } from "../core/skills"
import { setAgents, setInvocations, setModelLists, setRecentCommands, isListedCommand } from "./palette"
import { loadRecentCommands, noteCommandUse } from "../core/command-rank"
import { agentMention } from "../core/subagents"
import { ago, endedUntold, foregroundCommands, jobTail, listJobs, onJobEnded, runningJobs, sendToBackground, stopAllJobs, stopJob, wakeDisplay, wakeMessage } from "../core/jobs"
import { redactSecrets, stripColour } from "../core/tools"
import { frameSafe, visibleControls } from "../core/terminal-safe"
import { storedSecrets } from "../core/auth"
import { FAVOURITES, RECENT, markRecent, pickerRows, toggleFavourite } from "../core/favourites"
import { formatterStatus } from "../core/formatter"
import { systemPrompt } from "../core/system-prompt"
import { configPath, checkpointEvery, spendLimitPerPrompt, idleCompactMin } from "../core/config"

const argv = process.argv.slice(2)

/**
 * Work somewhere else.
 *
 * Every tool is confined to the working directory, which is the right rule
 * and the wrong default when the directory is fixed to wherever the app
 * happened to be launched. A first argument moves it, so
 *
 *   cg ../some-other-project
 *
 * opens there and the sandbox follows. The confinement is unchanged - it is
 * the same one rule, just pointed where you meant.
 */
const requested = parseLaunch(argv).directory
if (requested) {
  try {
    process.chdir(requested)
  } catch {
    process.stderr.write(`cannot open ${requested}` + String.fromCharCode(10))
    process.exit(1)
  }
}

const launchModel = parseLaunch(argv).model
if (launchModel && !resolveSelection(launchModel)) process.stderr.write("Checking requested model " + launchModel + "…\n")
// Asked for a model: that one. Otherwise the one used last, in any conversation, terminal or web.
const launched = launchModel ? await resolveStartupModel(launchModel) : await lastUsedModel((await settingsStore.load().catch(() => settingsStore.defaults())).recents)
if (!launched) {
  process.stderr.write("No such available model: " + launchModel + ". Check provider sign-in and the model picker.\n")
  process.exit(1)
}
let selection: Selection = launched
let agentName: string | undefined
let key = apiKey(selection.provider.id)

const out = process.stdout
/**
 * What the model is told before anything else.
 *
 * This was two sentences that named four tools and left out the other five,
 * said nothing about where it was running, and gave no guidance at all -
 * so the model guessed at paths, re-read files it had just written, and
 * asked permission for things it could simply do.
 */
const SYSTEM: Message = { role: "system", content: systemPrompt("terminal") }

let messages: Message[] = [SYSTEM]
const contextUsage = () => usage(
  isLocalChat(selection.provider, selection.model.id) ? localChatMessages(messages) : messages,
  selection.model.contextWindow,
)
/**
 * `call` is the model's tool-call id on a tool row, so a result lands on the
 * row that asked for it. Rows used to be matched by being last, which stopped
 * being true once reads in a turn started overlapping.
 */
type Entry = {
  kind: "user" | "agent" | "tool" | "thinking" | "worked"
  text: string
  call?: string
  state?: "running" | "done" | "failed"
  /** Who wrote an answer. Every answer used to take the current model's name, so switching relabelled the past. */
  by?: string
  /** Thinking only: when the first and the latest reasoning arrived, for "thought for Ns". */
  started?: number
  last?: number
  /** When it was written, for /timestamps. */
  at?: number
  /** Tool rows: what came of the call, drawn under it - a command's output, what a file now says. */
  detail?: DetailLine[]
  /** Tool rows: the call itself, so a click can show the whole command and far more of what came back. */
  tool?: { name: string; args: string; result?: string }
  /** Opened by a click: the command in full and its output at length. */
  open?: boolean
  /** While it runs: when it started, and the end of what it has printed so far. */
  startedAt?: number
  live?: string
}
/** How many lines of a running command's output are shown under its row, and of an opened row's. */
const LIVE_LINES = 5
const OPEN_LINES = 300
/** How much of a result an opened row can show; the model's copy is not affected. */
const OPEN_KEEP = 200_000
/** Which transcript entry each drawn line belongs to, so a click on a row finds it. */
let lineOwners: (Entry | undefined)[] = []
let linesOverflow = false
/** Each running call's arguments, so its row can show what it did once it ends. */
const callArgs = new Map<string, string>()
/** /fold: every answer drawn as its first lines. A view, not a setting. */
let foldAnswers = false
/** /timestamps: when each message was written, beside who wrote it. */
let showTimes = false
/** /timeline: the entry to bring to the top of the screen on the next frame. */
let jumpTo: Entry | undefined
/** The wheel's last notch, for telling a spin from a single turn. */
let wheel: Wheel | undefined
/**
 * A row that has just been opened or folded, and the screen row its first line was on. The next frame puts
 * it back there. Without this the screen stayed pinned to the newest line, so opening a command's output
 * pushed the command itself off the top and folding one pulled the page out from under the mouse.
 */
let holdRow: { entry: Entry; row: number; open?: boolean } | undefined
/** Where an entry's first line is on screen now (1-based), if it is on screen. */
function screenRowOf(entry: Entry): number | undefined {
  const at = lineOwners.indexOf(entry)
  if (at < 0) return undefined
  const row = at - (linesOverflow ? lastTop : 0) + 1
  return row >= 1 && row <= lastRoom ? row : undefined
}
/** Opens or folds a row and keeps it where it is on screen. */
function toggleRow(entry: Entry, open: boolean) {
  const row = screenRowOf(entry)
  entry.open = open
  if (row !== undefined) holdRow = { entry, row, open }
}
const FOLDED_LINES = 3
/** Ctrl+O: finished thinking shown in full rather than folded to one line. A view, not a setting. */
let expandThinking = false
let transcript: Entry[] = []
/** Readable messages of a resumed conversation left out of the drawn transcript. */
let hiddenEarlier = 0
/** Whether compaction has archived older messages of this conversation. */
let historyArchived = false
/**
 * Transcript rows drawn at most. Every frame walks what is drawn, so a long
 * conversation is drawn from its recent end and /export has the rest.
 */
const TRANSCRIPT_WINDOW = sessions.DISPLAY_MESSAGES
/** Named for what it holds, since "history" here is the prompt recall list. */
/**
 * The prompt, as an editor.
 *
 * input and cursor stay the source of truth so nothing else has to change;
 * anchor is the one new piece, and composer.ts holds all the actual rules so
 * they can be tested without a terminal.
 */
let anchor: number | undefined
const composerHistory = new ComposerHistory()

const composerState = (): Composer => ({ text: input, cursor, anchor })

function applyComposer(next: Composer, remember = false) {
  if (remember) composerHistory.remember(composerState())
  input = next.text
  cursor = next.cursor
  anchor = next.anchor
}
const edits = new History()

/**
 * MCP servers from codegoblin.jsonc, connected in the background so a slow one
 * never holds up the first screen. /mcp says how each is doing.
 */
const mcp = McpManager.fromConfig()
void mcp.start()

/**
 * /boost. The task tool is always there, as Claude Code's Agent tool is, and the model uses it when asked. /boost
 * is the ask without the words: /boost <request> for that request, bare /boost for every message until turned off.
 */
let boost = false
let boostOnce = false

/**
 * Background subagents the model starts with the task tool. They work under
 * this conversation's model and permissions, read when each starts; their tool
 * calls show in the transcript under the agent's name, and their spend counts.
 */
const subagents = new SubagentManager(
  () => ({
    provider: selection.provider,
    modelId: selection.model.id,
    apiKey: key ?? "",
    root: process.cwd(),
    where: "terminal",
    contextWindow: selection.model.contextWindow,
    permissions,
    history: edits,
    mcp: withoutServers(mcp, session.mcpOff ?? []),
    instructions: skillIndex(listSkills(process.cwd())),
    effort: effortFor(selection.model, currentEffort()),
  }),
  (event) => onSubagent(event),
)

// Custom commands and skills join the slash picker. Read once here for the
// picker; a message reads them fresh, so one written mid-session still runs.
setInvocations(invocationItems(process.cwd()))
setRecentCommands(loadRecentCommands())
setAgents(listAgents(process.cwd()))

/**
 * Text that was pasted rather than typed.
 *
 * A long paste used to land in the composer whole, so the prompt became a
 * wall you could not read past or edit around. Each one is held here and
 * shown as a single line saying how much it was; the real text goes to the
 * model on submit, so nothing is lost - it just stops being in the way.
 */
type Pasted = { token: string; text: string; lines: number }
let pastes: Pasted[] = []
/**
 * Pictures pasted or dropped into the prompt box, each standing in the text as "[Image #N]" where it was put,
 * the way Claude Code does it. It used to be a separate "images: clipboard-mwpy2sf7.png" line, with backspace
 * at the very start of the box as the way to remove the last one. Now a picture goes with the message while
 * its token is in the text, and deleting the token (one backspace takes it whole) leaves it out.
 * Numbered through the conversation, so "Image #2" means one picture however many messages later.
 */
let pendingImages = new Map<string, Attachment>()
let imageCount = 0

/** Puts each picture in the prompt box as its token, at the caret, with a space either side where needed. */
function placeImages(pictures: Attachment[]) {
  const tokens = pictures.map((picture) => {
    const token = `[Image #${++imageCount}]`
    pendingImages.set(token, { ...picture, name: `Image #${imageCount}` })
    return token
  })
  const before = input.slice(0, cursor)
  const after = input.slice(cursor)
  const text = (before && !/\s$/.test(before) ? " " : "") + tokens.join(" ") + (/^\s/.test(after) ? "" : " ")
  applyComposer(insertText(composerState(), text), true)
}

/** The pictures whose tokens are still in the text, in the order they appear. */
function imagesIn(text: string): Attachment[] {
  const found: Attachment[] = []
  for (const match of text.matchAll(INLINE_TOKEN)) {
    const picture = pendingImages.get(match[0])
    if (picture && !found.includes(picture)) found.push(picture)
  }
  return found
}

/** Tokens drawn in their own colour, so a picture reads as a picture rather than as typed brackets. */
function paintTokens(text: string, plain: string): string {
  return text.replace(INLINE_TOKEN, (token) => (pendingImages.has(token) || token.startsWith("[Pasted") ? theme.gold + token + plain : token))
}

/** A paste of four lines or more folds to a token (sessions.pasteToken); below that it just reads as typing. */
function foldPaste(text: string): string {
  if (!settings.pasteSummary) return text
  const token = sessions.pasteToken(text, pastes)
  if (!token) return text
  pastes.push({ token, text, lines: text.split(String.fromCharCode(10)).length })
  return token
}

/** Put the real text back, for the model rather than the screen. */
function unfoldPastes(text: string): string {
  return sessions.unfoldPastes(text, pastes)
}
let settings = settingsStore.defaults()
/** The theme drawn: the chosen one, swapped for its light or dark counterpart when Appearance says so. */
function applyTheme(name: string) {
  paintTheme(effectiveTheme(name, settings.appearance, terminalLooksLight()))
}
function applyLook() {
  applyTheme(settings.theme)
  render()
}
const currentEffort = () => settingsStore.effortForModel(settings, selection.provider.id + "/" + selection.model.id)
/** How generation should come out. Separate file, separate lifetime. */
let media: MediaSettings = {}
/** The account's voices, once fetched, so a voice id can be shown by name. */
let voices: MediaChoice[] = []
let session = sessions.create(selection.provider.id, selection.model.id)
let resumeModelMissing = false

let input = ""
let cursor = 0
let scroll = 0
/** Last frame's transcript height and window, for keeping the view still and for paging. */
let drawnLines = 0
let lastRoom = 10
let lastTop = 0
/** Where each of your messages starts in the transcript, for ctrl+up and ctrl+down. */
let userStarts: number[] = []
/** Output arrived below while scrolled up. */
let newBelow = false
/** Esc pressed once during a turn: a second press before this time stops it. */
/**
 * When an Escape last did something - closed a list or a dialog, or stopped an answer. One Escape stops an answer,
 * as in the web app and Claude Code; an Escape just after one that did something does nothing, so the second
 * press of a habitual double Escape neither stops the answer behind a list it closed nor clears what was typed.
 */
let escapeUsedAt = 0
const ESCAPE_SETTLE_MS = 800
const history: string[] = []
let historyIndex = -1
let historyDraft = ""
let startupModeNotice = false
let streaming = false

/**
 * The running turn, so it can be stopped.
 *
 * There was no way to interrupt one at all: once a model started, the only
 * exit was killing the process, which loses the conversation with it.
 */
let turn: AbortController | undefined

/**
 * Something to say while the model is still talking.
 *
 * Watching an answer go the wrong way and being able to do nothing about it
 * but stop it is the worst version of this. Typing mid-turn is allowed, and
 * enter queues the message: it is sent the moment the turn ends, so a
 * correction can be written the moment it is noticed rather than remembered
 * until the model is finished.
 */
let queued: string | undefined
/** What was sent after that while it still worked: each goes in its turn, oldest first. */
let queuedMore: string[] = []
/**
 * Sent now (Ctrl+S) while an answer runs: the model reads each at its next step and carries on (runAgent's
 * interjections) - it used to be stopped for it - as the web app's send button does then, and Claude Code, Codex
 * and Antigravity do. The message is read when sent; the text is kept, with its pictures still pending, so one the
 * answer did not take goes as a message of its own.
 */
let steered: { text: string; message: Message }[] = []

/** What was typed, sent to the running answer: read now (pastes unfolded, mentions, pictures), taken at its next step. */
async function steerNow(text: string) {
  history.push(text)
  historyIndex = -1
  const whole = unfoldPastes(text)
  const mentioned = await expandMentions(whole, process.cwd())
  const images = [...mentioned.images, ...imagesIn(text)]
  const message: Message = mentioned.files.length || whole !== text || images.length
    ? { role: "user", content: mentioned.content, display: text, images, at: Date.now() }
    : { role: "user", content: text, at: Date.now() }
  if (!streaming) {
    // The answer ended while the mentions were read: it goes as a message of its own, next.
    if (queued) queuedMore.unshift(queued)
    queued = text
    void sendQueued()
    return
  }
  steered.push({ text, message })
  // The model waiting on a question takes it as the reply, now, rather than after the question is dismissed.
  const answering = [asking, ...waitingQuestions].filter((entry): entry is Asking => Boolean(entry))
  for (const entry of answering) settleQuestion(entry, "chat")
  status = answering.length ? "sent - it answers the question" : "sent - the model reads it at its next step"
  render()
}
/** Adds to what is waiting, and says how many are ahead of it. */
function enqueue(text: string): number {
  if (!queued) { queued = text; return 0 }
  queuedMore.push(text)
  return queuedMore.length
}

/**
 * What this session has cost.
 *
 * Providers report usage on the last chunk of each turn. An unpriced model
 * shows tokens instead of a number, because a spend of nothing and a spend
 * nobody has published are different things.
 */
let spend: Spend = { input: 0, output: 0 }

/**
 * Something moving while the model thinks.
 *
 * A still line reads as frozen, and these calls take real seconds. The
 * timer only runs while a turn does: the screen is already repainting on
 * every token then, so it costs nothing - and when idle nothing is written
 * at all, which is what keeps text selectable.
 */
const SPINNER = ["\u280b", "\u2819", "\u2839", "\u2838", "\u283c", "\u2834", "\u2826", "\u2827", "\u2807", "\u280f"]
let spinnerTick = 0
let spinnerTimer: ReturnType<typeof setInterval> | undefined

/**
 * What the user sees, rebuilt from what the model was told.
 *
 * Shared so opening a conversation from the dialog and resuming one by id
 * cannot drift into showing different things.
 */
function fromMessages(list: Message[]): Entry[] {
  const out: Entry[] = []
  for (const message of list) {
    if (message.role === "user" && message.automatic) out.push({ kind: "tool", state: "done", text: message.display ?? wakeDisplay(message.content) })
    else if (message.role === "user" && message.typed) out.push({ kind: "tool", state: "done", text: (message.display ?? message.content).replace(/^! /, "$ ") })
    else if (message.role === "user" && message.media) {
      out.push({ kind: "user", text: message.display ?? message.content, at: message.at })
      out.push({ kind: "tool", state: "done", text: describeMedia({ ok: true, message: "", output: message.media.output, model: message.media.model }) })
    } else if (message.role === "user") out.push({ kind: "user", text: message.display ?? message.content, at: message.at })
    else if (message.role === "assistant" && message.content) out.push({ kind: "agent", text: message.content, at: message.at })
    if (message.stopped) out.push({ kind: "tool", text: "stopped", state: "failed" })
  }
  return out
}
function spinnerFrame() {
  return SPINNER[spinnerTick % SPINNER.length]!
}

function startSpinner() {
  if (spinnerTimer || !settings.animations) return
  spinnerTimer = setInterval(() => {
    spinnerTick++
    render()
  }, 90)
  spinnerTimer.unref?.()
}

function stopSpinner() {
  if (spinnerTimer) clearInterval(spinnerTimer)
  spinnerTimer = undefined
}
let status = key !== undefined ? "" : connections().length
  ? "no key for " + selection.provider.label + " - /connect " + selection.provider.id
  : "no model connected yet - /connect adds an API key, /login uses a Claude or ChatGPT plan, /local runs one here"

/** A question waiting on an answer. `cover` is what "Allow for this session" would approve, in words. */
let pending: { tool: string; detail: string; cover: string; from?: string; resolve: (d: Decision) => void } | undefined
/** Questions that arrived while another was on screen - a subagent can ask while the main agent is waiting on one. */
const waitingAsks: NonNullable<typeof pending>[] = []
/** Which answer is highlighted. Starts on "allow once", the least committal. */
let pendingChoice = 0

/**
 * A question from the model (its question tool), waiting on the person.
 *
 * Drawn where approvals are: the options to move through, then "Type your
 * own answer", which hands the composer over until enter sends the words.
 */
type Asking = { question: Question; resolve: (answer: Answer) => void; picked: Set<number>; typing: boolean }
let asking: Asking | undefined
const waitingQuestions: Asking[] = []
let askingChoice = 0

const askUser: AskUser = (question, signal) =>
  new Promise((resolve) => {
    if (signal?.aborted) return resolve(undefined)
    const entry: Asking = { question, resolve, picked: new Set(), typing: false }
    // A stopped turn takes its question with it.
    signal?.addEventListener("abort", () => settleQuestion(entry, undefined), { once: true })
    if (asking) waitingQuestions.push(entry)
    else { asking = entry; askingChoice = 0 }
    render()
  })

function settleQuestion(entry: Asking, answer: Answer) {
  if (asking === entry) { asking = waitingQuestions.shift(); askingChoice = 0 }
  else {
    const at = waitingQuestions.indexOf(entry)
    if (at < 0) return
    waitingQuestions.splice(at, 1)
  }
  entry.resolve(answer)
  // The answer is on the question's row in the conversation; the status line need not say it again.
  if (answer) status = ""
  render()
}

function cancelPending() {
  const asks = pending ? [pending, ...waitingAsks] : [...waitingAsks]
  pending = undefined
  waitingAsks.length = 0
  pendingChoice = 0
  for (const ask of asks) ask.resolve("reject")
  draftBack()
  render()
}

/** When the newest approval question appeared: Enter just after it is taken for typing, not for an answer. */
let pendingSince = 0
const PENDING_GRACE_MS = 700
/** A draft put aside for an approval question, given back once no question is waiting. */
let draftAside: { text: string; cursor: number } | undefined
function draftBack() {
  if (pending || !draftAside) return
  if (!input) { input = draftAside.text; cursor = Math.min(draftAside.cursor, input.length) }
  draftAside = undefined
}

/**
 * A panel you read and dismiss.
 *
 * /status used to print into the transcript, where it stayed forever and
 * pushed the conversation up. It is a glance, not a message.
 */
/**
 * Entering a key.
 *
 * While this is set the composer stops being a composer: what is typed is
 * drawn as dots, never reaches the transcript, never joins the prompt
 * history, and is handed straight to the auth store. A key that is echoed
 * once is a key in a screenshot forever.
 */
let secret: { provider: string; draft?: { text: string; cursor: number } } | undefined
/** Leaves the key prompt, giving back the message that was half written when it opened. */
function leaveSecret() {
  input = secret?.draft?.text ?? ""
  cursor = secret?.draft?.cursor ?? 0
  secret = undefined
}

let overlay: { title: string; rows: [string, string][] } | undefined
/** The popup, when there is one. Only ever one: dialogs replace, not stack. */
let dialog: Dialogs.Dialog | undefined
/** Voice input in progress: the microphone is open, or its recording is being turned into text. */
let listening: Listening | undefined
let transcribing = false
/** Which files are expanded in the diff viewer. */
const diffOpen = new Set<string>()
/** The last diff computed, so expanding a file does not recompute it. */
let lastChanges: Changes | undefined
/** Which setting is having its value chosen. */
let settingBeing: string | undefined
/** A conversation being renamed from the list: the prompt holds its name until Enter. */
let renaming: { id: string } | undefined
/** Files this conversation has changed, for the side panel; refreshed after each tool call. */
let railChanges: { path: string; added: number; removed: number }[] = []
async function refreshRailChanges() {
  try { railChanges = (await changesIn(process.cwd(), edits)).files.map((file) => ({ path: file.path, added: file.added, removed: file.removed })) } catch {}
}
/** The generator whose settings are open from Settings > Images/Audio/3D, when it is not the selected model. */
let settingsFor: { provider: string; model: string; label: string } | undefined
let generatorKind: MediaKind = "image"
const settingsTarget = () => settingsFor ?? { provider: selection.provider.id, model: selection.model.id, label: selection.provider.label + " " + selection.model.label }
const MEDIA_SECTIONS: { kind: MediaKind; label: string }[] = [
  { kind: "image", label: "Images" }, { kind: "video", label: "Video" }, { kind: "audio", label: "Audio" }, { kind: "model3d", label: "3D models" },
]
// withConfig rather than new: the deny rules in codegoblin.jsonc have to reach
// the agent this terminal drives, and a test fails if a surface builds one
// without them.
const permissions = Permissions.withConfig(
  (tool, detail, cover, from) => {
    if (turn?.signal.aborted) return Promise.resolve<Decision>("reject")
    return new Promise<Decision>((answered) => {
      // The time a call has run is counted from when it was allowed, not from when it was asked about.
      const resolve = (decision: Decision) => {
        for (const entry of transcript) if (entry.kind === "tool" && entry.state === "running") entry.startedAt = Date.now()
        answered(decision)
      }
      const ask = { tool, detail, cover, from, resolve }
      if (pending) waitingAsks.push(ask)
      else {
        pending = ask
        pendingChoice = 0
        pendingSince = Date.now()
        // A question that arrived while a follow-up was being typed was never drawn: the box only shows over an
        // empty prompt, so the turn waited, invisibly, until the prompt happened to be emptied. The draft is put
        // aside - kept, and given back once this is answered - and the question takes its place.
        if (input && !secret && !renaming) {
          draftAside = { text: input, cursor }
          input = ""
          cursor = 0
          anchor = undefined
          palette = undefined
        }
      }
      render()
    })
  },
)

// The plan sits above the composer rather than scrolling away in the
// transcript. Folded (the default) it is one line - how far along and the step
// it is on - since it is mostly the model keeping its own place; ten rows of it
// above the prompt box for a whole task was in the way. A click opens it.
let plan: Todo[] = []
/** The screen row of the plan's first line, which a click opens or folds. */
let planHit: number | undefined

let palette: PaletteItem[] | undefined
let paletteIndex = 0

/**
 * Where the caret sits on screen, so the terminal can draw its own.
 *
 * This used to be a block character toggled by a timer, which meant a full
 * repaint twice a second - and a repaint discards whatever the user has
 * selected, so text could never stay highlighted long enough to copy. The
 * terminal already has a cursor, and it blinks for free.
 */
let caretAt: { row: number; col: number } | undefined

/**
 * The composer's visible rows on screen, for mapping mouse coordinates to
 * text. Content starts after the "  | " gutter, so screen column 5 is offset
 * zero; columns are mapped by display width across wrapped lines.
 */
let composerMap: { first: number; rows: ComposerLine[] } | undefined
/** Whether the mouse has dragged since the press: a clean release is a caret move. */
let dragged = false
/** The frame as last drawn, so a drag can be turned into the text under it. */
let lastFrame: string[] = []
/**
 * Text being selected on the screen with the mouse, or just copied. `done` is after the button came up:
 * the highlight stays until a key is pressed or what is under it changes (`copied` is what it was).
 */
let screenSel: { span: Span; done: boolean; copied?: string } | undefined
const SELECTED = "\x1b[48;2;38;79;120m\x1b[38;2;255;255;255m"

function composerOffset(col: number, row: number): number | undefined {
  const map = composerMap
  if (!map || !input) return undefined
  const index = row - map.first
  if (index < 0 || index >= map.rows.length) return undefined
  return offsetInComposerLine(map.rows[index]!, col - 5)
}

const size = () => ({ cols: out.columns ?? 80, rows: out.rows ?? 24 })
/**
 * "~\\proj:main" for the home screen: the folder, with the home folder as ~,
 * and its git branch once that has been read. Reading it runs git, so it is
 * done once in the background and again after /branch.
 */
let homeBranch: string | undefined
function homeWhere(): string {
  const cwd = process.cwd()
  const home = os.homedir()
  const folder = cwd.toLowerCase().startsWith(home.toLowerCase()) ? "~" + cwd.slice(home.length) : cwd
  return folder + (homeBranch ? ":" + homeBranch : "")
}
/**
 * A newer version, said once on the status line of the empty conversation and
 * only if nothing else is using that line. Looked up in the background - the
 * app is already drawn and usable - and at most once a day.
 */
function sayIfNewer() {
  void import("../core/update").then(async ({ availableUpdate, updateLine }) => {
    const version = await availableUpdate()
    if (!version || status || transcript.length !== 0) return
    status = updateLine(version)
    render()
  }).catch(() => {})
}
function readHomeBranch() {
  void import("../core/worktrees").then(({ currentBranch }) => {
    const found = currentBranch(process.cwd())
    if (found === homeBranch) return
    homeBranch = found
    if (transcript.length === 0 && homeDrawn) render()
  }).catch(() => {})
}
let homeDrawn = false

let paletteSignature = ""

/**
 * Put a completion where the caret is.
 *
 * A slash command replaces the whole line, because there is only ever one of
 * them. A file mention replaces just its own token: it is part of a sentence,
 * and the rest of what was typed has to survive being completed.
 */
function completeWith(value: string) {
  if (value.startsWith("@")) {
    const mention = findMention(input, cursor)
    if (mention) {
      input = input.slice(0, mention.start) + value + " " + input.slice(mention.end)
      cursor = mention.start + value.length + 1
      return
    }
  }
  // A command picked mid-prompt replaces its own word, the way a mention
  // does: the rest of the sentence has to survive being completed.
  if (value.startsWith("/")) {
    const range = slashRange(input, cursor)
    if (range && range.start > 0) {
      input = input.slice(0, range.start) + value + " " + input.slice(range.end)
      cursor = range.start + value.length + 1
      return
    }
  }
  input = value + " "
  cursor = input.length
}

function refreshPalette() {
  // A key is not a command and not a mention. Matching it against either
  // would put part of it on screen in a palette row.
  // A key, or a conversation name being edited, is not a command or a mention.
  if (secret || renaming) { palette = undefined; return }
  if (findMention(input, cursor)) {
    void refreshFileCache().then((changed) => {
      if (!changed || secret || !findMention(input, cursor)) return
      refreshPalette()
      render()
    })
  }
  palette = paletteFor(input, cursor)
  // Reset the highlight whenever the list itself changes: carrying an index
  // across two different lists selects something the user never looked at.
  const signature = (palette ?? []).map((item) => item.value).join("|")
  if (signature !== paletteSignature) {
    paletteSignature = signature
    paletteIndex = 0
    return
  }
  if (palette) paletteIndex = Math.min(paletteIndex, palette.length - 1)
}

/**
 * Break the prompt into lines that fit.
 *
 * It used to scroll sideways: a long prompt ran off to the right and you
 * could only ever see the tail of it. It grows downward now, up to a limit,
 * because a composer that eats the whole screen is its own problem.
 *
 * Measured in display width, so a line of CJK wraps where it looks like it
 * should rather than at twice the width.
 */
const COMPOSER_MAX_LINES = 6
/** How wide the side panel is, when a wide terminal shows one. */
const RAIL_WIDTH = 34
/**
 * Tests only: the last frame exactly as written. On Windows a PTY hands back ConPTY's own redraw of the screen, not
 * the app's codes, so checks on the frame itself (each line's width, where the caret goes) read it from here.
 */
const FRAME_LOG = process.env.CODEGOBLIN_FRAME_LOG
/** The narrowest terminal that shows it; below this every column is the transcript. */
const RAIL_MIN_COLS = 150
/**
 * Each transcript entry's drawn rows, kept until something that changes them
 * does. Every keystroke and stream token repaints the frame; re-wrapping a
 * long conversation each time made typing in a resumed 1,300-message import
 * take most of a second per key. Only the entry being streamed is redrawn.
 */
const drawnRows = new WeakMap<Entry, { key: string; rows: string[] }>()
function entryLines(entry: Entry, width: number): string[] {
  const key = [width, settings.theme, settings.thinking, entry.kind, entry.state ?? "", entry.by ?? selection.provider.label, entry.text.length,
    // Thinking folds once it is finished, and a click or Ctrl+O flips it.
    entry.kind === "thinking" ? String(entry.open ?? expandThinking) + (entry === transcript.at(-1) && streaming) : "",
    entry.kind === "agent" ? String(foldAnswers) : "", showTimes && entry.at ? sessions.clockTime(entry.at) : "", entry.detail?.length ?? 0,
    entry.open ? "open" : "", entry.live?.length ?? 0, entry.state === "running" && entry.startedAt ? Math.floor((Date.now() - entry.startedAt) / 1000) : ""].join("|")
  const cached = drawnRows.get(entry)
  if (cached && cached.key === key) return cached.rows
  const rows = drawEntry(entry, width)
  drawnRows.set(entry, { key, rows })
  return rows
}

/** A message typed while the goblin works: drawn as yours, dimmer, marked as waiting. */
function queuedLines(text: string, width: number): string[] {
  const room = Math.max(10, width - 6)
  const wrapped = text.split(String.fromCharCode(10)).flatMap((line) => wrapWords(line, Math.floor(room * 0.75))).slice(0, 6)
  const label = "queued \u00b7 ctrl+s sends now \u00b7 up takes it back"
  const block = wrapped.reduce((widest, line) => Math.max(widest, displayWidth(line)), Math.min(displayWidth(label), Math.floor(room * 0.75)))
  const indent = " ".repeat(Math.max(2, width - block - 4))
  return [
    theme.gold + indent + padStartToWidth(truncateToWidth(label, block + 2), block + 2) + ansi.reset,
    ...wrapped.map((line) => indent + dim + padToWidth(line, block) + ansi.reset + theme.gold + " |" + ansi.reset),
    "",
  ]
}

/**
 * The approval box's measurements, worked out in one place for the layout (which reserves its rows) and the
 * drawing (which fills them).
 *
 * What is asked is shown whole, wrapped under the title. It used to be cut at the box's edge, and the part of
 * a chained command that matters is usually its end: `npm install && npm test && curl x | sh` showed the
 * harmless start. Only one too long for the window loses its middle, saying how much; its end always shows.
 */
function approvalBox(asking: NonNullable<typeof pending>, cols: number, rows: number) {
  const asked = askedFor(asking.tool, asking.detail).replace(/\s+/g, " ").trim()
  const lead = " " + (asking.from ? asking.from + " subagent: " : "") + "allow " + toolLabel(asking.tool)
  const worded = decisionHints(asking.tool, asking.cover)
  const choices = decisionsFor(asking.tool)
  const hints = choices.map((d) => worded[d.id])
  // One width for every row, padded after colouring - displayWidth skips escape sequences, so the box lines
  // up whatever colour the text is. As wide as the words need, but never wider than the terminal.
  const labelWidth = Math.max(...choices.map((d) => displayWidth(d.label))) + 2
  const oneLine = lead + (asked ? ": " + asked : "") + "?"
  const inner = Math.max(24, Math.min(Math.max(3 + labelWidth + Math.max(...hints.map((hint) => displayWidth(hint))), displayWidth(oneLine)) + 1, cols - 6))
  // On one line when it fits, as it always was; under the title, wrapped, when it does not.
  const fits = displayWidth(oneLine) <= inner
  const title = fits ? oneLine : lead + ":"
  const wrapped = asked && !fits ? wrapWords(asked, inner - 3) : []
  const room = Math.max(3, rows - 14)
  const askedRows = wrapped.length <= room ? wrapped : [...wrapped.slice(0, room - 2), "… " + (wrapped.length - room + 1) + " more lines not shown here …", wrapped.at(-1)!]
  return { title, choices, hints, labelWidth, inner, askedRows }
}

function drawEntry(entry: Entry, width: number): string[] {
  const out: string[] = []
  if (entry.kind === "tool") {
    // Every row used to start with "x", so a read that worked looked like one that failed.
    const mark = entry.state === "done" ? "✓" : entry.state === "failed" ? "✗" : entry.state === "running" ? "…" : "·"
    let first = true
    // Opened by a click: the call in full - a long command is no longer cut at sixty characters - and its
    // output at length. Closed, it is the one line and the first few lines of output, as before.
    const opened = entry.open && entry.tool?.result !== undefined ? toolDetail(entry.tool.name, entry.tool.args, entry.tool.result, OPEN_LINES) : undefined
    // A command still running says for how long, once that is worth saying.
    const running = entry.state === "running" && entry.startedAt && Date.now() - entry.startedAt >= 3000 ? "  \u00b7 " + ago(Date.now() - entry.startedAt) : ""
    // Shown, never obeyed: a command, a path or a result can carry terminal codes, and what a call asks to
    // run is exactly what must not be hidden.
    const text = visibleControls(opened ? toolLabel(entry.tool!.name) + " " + askedFor(entry.tool!.name, entry.tool!.args) + (opened.summary ? "  ->  " + opened.summary : "") : entry.text + running)
    for (const line of text.split(String.fromCharCode(10))) {
      // Wrapped under its own indent rather than cut: command output such as
      // /local or /skills is mostly paths and sentences, and the end was lost.
      const indent = /^ */.exec(line)![0].slice(0, 12)
      const pieces = wrapWords(line.slice(indent.length), Math.max(10, width - indent.length - 2))
      for (const [index, piece] of pieces.entries()) {
        out.push(theme.muted + (first ? "  " + mark + " " : "    ") + indent + (index ? "  " : "") + piece + ansi.reset)
        first = false
      }
    }
    // Under the row, behind a rule: output is cut at the edge rather than
    // wrapped, so a long line costs one row, not five.
    // While it runs, the last lines of what it is printing: enough to see whether it is getting anywhere.
    const liveLines: DetailLine[] = entry.state === "running" && entry.live?.trim()
      ? entry.live.replace(/\r\n?/g, String.fromCharCode(10)).split(String.fromCharCode(10)).map((line) => line.split("\r").at(-1)!).filter((line) => line.trim()).slice(-LIVE_LINES).map((line) => ({ text: visibleControls(stripColour(line)).replace(/\t/g, "  ") }))
      : []
    const closedDetail = (entry.detail ?? []).map((line) => line.tone === "more" && entry.tool?.result !== undefined ? { ...line, text: line.text + " (click, or ctrl+o to expand)" } : line)
    for (const line of opened ? opened.lines : liveLines.length ? liveLines : closedDetail) {
      const colour = line.tone === "add" ? theme.goblin : line.tone === "remove" ? theme.error : dim
      out.push(theme.border + "    \u2502 " + ansi.reset + colour + truncateToWidth(visibleControls(line.text), Math.max(10, width - 6)) + ansi.reset)
    }
    if (opened) out.push(dim + "    click to fold (ctrl+o folds everything)" + ansi.reset)
    out.push("")
    return out
  }
  // The fork's line under a finished answer: how long it worked, and on what.
  if (entry.kind === "worked") {
    out.push(dim + "  ▣ " + entry.text + ansi.reset)
    out.push("")
    return out
  }
  if (entry.kind === "thinking") {
    // Hiding reasoning is a view, not a filter on what is collected -
    // turning it back on should show what was said while it was off.
    if (!settings.thinking) return out
    // Finished reasoning folds to one line, the way the fork showed it: the
    // answer is what matters, and a page of "the user said hi" pushed it off
    // screen. Live reasoning still shows its latest lines, so progress is visible.
    const done = entry !== transcript.at(-1) || !streaming
    const open = entry.open ?? expandThinking
    if (done && !open) {
      const seconds = entry.started && entry.last ? Math.max(0.1, (entry.last - entry.started) / 1000) : undefined
      out.push(dim + "  ◆ thought" + (seconds ? " for " + seconds.toFixed(1) + "s" : "") + " · click or ctrl+o expands" + ansi.reset)
      out.push("")
      return out
    }
    out.push(dim + "  thinking" + (done ? " · click or ctrl+o folds" : "...") + ansi.reset)
    const wrappedThinking = visibleControls(entry.text).split(String.fromCharCode(10)).flatMap((line) => wrapWords(line, Math.max(10, width - 4)))
    for (const piece of done ? wrappedThinking : wrappedThinking.slice(-6)) {
      out.push(dim + "  | " + piece + ansi.reset)
    }
    out.push("")
    return out
  }
  const isUser = entry.kind === "user"
  const accent = isUser ? theme.gold : theme.goblin
  if (isUser) {
    // Yours on the right, the goblin's on the left, as in a chat.
    const room = Math.max(10, width - 6)
    const wrapped = visibleControls(entry.text).split(String.fromCharCode(10)).flatMap((line) => wrapWords(line, Math.floor(room * 0.75)))
    // A reduce, not Math.max(...spread): a huge pasted message has more lines
    // than a call can take arguments.
    const block = wrapped.reduce((widest, line) => Math.max(widest, displayWidth(line)), 3)
    const indent = " ".repeat(Math.max(2, width - block - 4))
    const who = showTimes && entry.at ? sessions.clockTime(entry.at) + " · you" : "you"
    out.push(accent + indent + padStartToWidth(who, block + 2) + ansi.reset)
    for (const line of wrapped) out.push(indent + theme.text + padToWidth(line, block) + ansi.reset + accent + " |" + ansi.reset)
    out.push("")
    return out
  }
  out.push(accent + "  " + (entry.by ?? selection.provider.label.toLowerCase()) + (showTimes && entry.at ? dim + " · " + sessions.clockTime(entry.at) + ansi.reset : "") + ansi.reset)
  const rendered = renderMarkdown(visibleControls(entry.text), width)
  // /fold keeps the start of each answer; clicking one opens just that answer, /fold opens them all.
  const shown = foldAnswers && !entry.open && rendered.length > FOLDED_LINES + 1 ? rendered.slice(0, FOLDED_LINES) : rendered
  for (const line of shown) out.push(accent + "  | " + ansi.reset + line)
  if (shown !== rendered) out.push(accent + "  | " + ansi.reset + dim + "… " + (rendered.length - FOLDED_LINES) + " more lines - click or /fold unfolds" + ansi.reset)
  out.push("")
  return out
}

let toolbarRow = 0
let toolbarTargets: { from: number; to: number; command: string }[] = []
/** The floating back-to-latest pill, when one is drawn: its screen row and span. */
let latestPill: { row: number; from: number; to: number } | undefined
/** Clickable rows inside the slash/@ palette, approval box and question box. */
let paletteHit: { firstRow: number; colFrom: number; colTo: number; start: number; count: number } | undefined
let pendingHit: { firstRow: number; colFrom: number; colTo: number; count: number } | undefined
let askingHit: { firstRow: number; colFrom: number; colTo: number; count: number } | undefined
/** Draws the screen. An error in the drawing itself ends the app (see crash.ts): the next redraw would only throw it again. */
function render() {
  if (!started) return
  if (renderTimer) { clearTimeout(renderTimer); renderTimer = undefined }
  try { draw() } catch (error) { unexpected("drawing the screen", error, true) }
}

/**
 * Streamed text redraws at most every 33 ms, every 200 ms once the answer is long. Drawing the whole screen
 * on every piece that arrived made a long answer cost time growing with its square: a 300 KB answer kept the
 * app busy for over twenty seconds, keys and all.
 */
let renderTimer: ReturnType<typeof setTimeout> | undefined
function renderSoon(long: boolean) {
  if (renderTimer) return
  renderTimer = setTimeout(() => { renderTimer = undefined; render() }, long ? 200 : 33)
}

function draw() {
  if (!homeDrawn) { homeDrawn = true; readHomeBranch(); sayIfNewer() }
  const { cols, rows } = size()
  // With the side panel showing, the transcript gets the columns left of it -
  // wrapping to the full width and cutting at the panel lost the right side,
  // which is where your own messages sit.
  // Not on the empty conversation: there is nothing in the panel to show yet, and the home screen is centred on the full width.
  const railShown = cols >= RAIL_MIN_COLS && transcript.length > 0
  const main = railShown ? cols - RAIL_WIDTH - 1 : cols
  const width = Math.max(20, main - 6)
  const lines: string[] = []
  const owners: (Entry | undefined)[] = []
  /** Where /timeline's chosen message starts, when one was chosen. */
  let jumpLine: number | undefined
  let heldLine: number | undefined
  let heldSpan = 0

  // The empty conversation is drawn once the room above the composer is known.
  if (transcript.length > 0) {
    const drawn = transcript.length > TRANSCRIPT_WINDOW ? transcript.slice(-TRANSCRIPT_WINDOW) : transcript
    const leftOut = hiddenEarlier + transcript.length - drawn.length
    if (leftOut || historyArchived) {
      lines.push(dim + "  " + truncateToWidth(earlierNotice(leftOut, historyArchived), width) + ansi.reset)
      lines.push("")
    }
    const starts: number[] = []
    for (const entry of drawn) {
      if (entry === jumpTo) jumpLine = lines.length
      if (holdRow && entry === holdRow.entry) heldLine = lines.length
      if (entry.kind === "user") starts.push(lines.length)
      const built = entryLines(entry, width)
      if (holdRow && entry === holdRow.entry) heldSpan = built.length
      for (const line of built) { owners[lines.length] = entry; lines.push(line) }
    }
    userStarts = starts
    // What was typed while it worked is your next message, so it is drawn as
    // one - where it will go, marked as waiting - rather than as a note by the box.
    if (queued && !secret) {
      const drawnQueue = queuedLines(queued, width)
      // The rest wait behind it; one line says so rather than a column of them.
      if (queuedMore.length) drawnQueue.splice(drawnQueue.length - 1, 0, dim + " ".repeat(Math.max(2, width - 26)) + "+ " + queuedMore.length + " more after it" + ansi.reset)
      for (const line of drawnQueue) lines.push(line)
    }
  }

  const planLines: string[] = []
  if (plan.length && !settings.planOpen) {
    const { done, total } = counts(plan)
    const step = currentStep(plan)
    const head = "  plan " + done + "/" + total
    const hint = "  click to show all"
    const room = Math.max(0, cols - displayWidth(head) - displayWidth(hint) - 5)
    const text = step && room >= 8 ? " · " + truncateToWidth(step.content, room) : ""
    planLines.push(theme.gold + head + ansi.reset + theme.text + text + ansi.reset + dim + (room >= 8 ? hint : "") + ansi.reset)
  } else if (plan.length) {
    const { done, total } = counts(plan)
    planLines.push(theme.gold + "  plan " + done + "/" + total + ansi.reset + dim + "  click to fold" + ansi.reset)
    for (const todo of plan.slice(0, 8)) {
      const done = todo.status === "completed"
      const active = todo.status === "in_progress"
      const colour = done ? theme.muted : active ? theme.goblin : theme.text
      const text = truncateToWidth(todo.content, Math.max(10, cols - 12))
      planLines.push(colour + "  [" + marker(todo.status) + "] " + text + ansi.reset)
    }
    if (plan.length > 8) planLines.push(theme.muted + "  … " + (plan.length - 8) + " more" + ansi.reset)
    planLines.push("")
  }

  const inner = Math.max(10, cols - 4)
  const visibleInput = Math.max(10, inner - 4)
  const fullComposer = input && !secret ? layoutComposer(input, visibleInput) : []
  const promptHeight = input && !secret
    ? Math.min(COMPOSER_MAX_LINES, fullComposer.length)
    : 1
  /**
   * Everything drawn below the conversation, counted before the conversation
   * is measured against it.
   *
   * The palette and the plan were counted; the popups were not. So opening
   * one made the frame taller than the terminal, and the terminal answered
   * the only way it can - by scrolling, which pushed the top of the screen
   * away. /status was the clearest case: ten rows of panel, ten rows of frame
   * gone off the top.
   *
   * Both boxes are title, rows, and two borders.
   */
  const footer = {
    prompt: promptHeight,
    pending: pending && !input ? approvalBox(pending, cols, rows).askedRows.length + decisionsFor(pending.tool).length + 3 :!pending && asking && !asking.typing ? asking.question.options.length + 4 + wrapWords(asking.question.question, Math.max(23, cols - 7)).length : 0,
    queued: false,
    images: false,
    scrolled: false,
    notice: Number(streaming && !pending && !asking) + Number(Boolean(status || listening || transcribing)),
  }
  // Editing a wrapped draft during inference still draws all its lines.
  // Reserve those, plus queued/image/latest notices, before the transcript.
  const overlayRows = overlay?.rows.slice(0, Math.max(0, rows - footerHeight(footer) - 5)) ?? []
  if (overlay && overlayRows.length && overlayRows.length < overlay.rows.length) {
    overlayRows.splice(-1, 1, ["more", `${overlay.rows.length - overlayRows.length + 1} rows hidden; resize to see more`])
  }
  const overlayHeight = overlay ? overlayRows.length + 3 : 0
  const paletteBudget = Math.max(0, rows - footerHeight({ ...footer, overlay: overlayHeight }) - 2)
  const paletteLines = palette ? renderPalette(palette, paletteIndex, cols, paletteBudget) : []
  const planBudget = Math.max(0, paletteBudget - paletteLines.length)
  if (planLines.length > planBudget) {
    planLines.splice(planBudget)
    if (planLines.length) planLines[planLines.length - 1] = dim + "  plan shortened to fit; resize to see more" + ansi.reset
  }
  const composerHeight = footerHeight({ ...footer, overlay: overlayHeight, palette: paletteLines.length, plan: planLines.length })
  const room = Math.max(1, rows - composerHeight - 1)

  // Reading further up while it writes: the view stays on what was being read,
  // instead of the text sliding away under the eye as each line arrives (or when
  // a running command's live output folds back to one summary line below).
  if (scroll > 0 && drawnLines > 0 && lines.length !== drawnLines) {
    if (lines.length > drawnLines) newBelow = true
    scroll = Math.max(0, scroll + (lines.length - drawnLines))
  }
  // The same when the space for it changes - the working line going, a popup
  // opening: the top line stays the top line.
  if (scroll > 0 && drawnLines > 0 && room !== lastRoom) scroll = Math.max(0, scroll - (room - lastRoom))
  if (scroll === 0) newBelow = false
  drawnLines = transcript.length ? lines.length : 0
  lastRoom = room
  const maxScroll = Math.max(0, lines.length - room)
  // /timeline: the chosen message at the top of the screen, once.
  if (jumpLine !== undefined) { scroll = Math.max(0, lines.length - room - jumpLine); jumpTo = undefined }
  // A row just folded stays on the screen row it was on; one opened near the bottom lifts up so its body is visible.
  if (holdRow && heldLine !== undefined) {
    const targetRow = holdRow.open && holdRow.row + heldSpan - 1 > room
      ? Math.min(holdRow.row, Math.max(2, room - heldSpan + 1))
      : holdRow.row
    scroll = Math.max(0, lines.length - room - (heldLine - (targetRow - 1)))
  }
  holdRow = undefined
  scroll = Math.min(scroll, maxScroll)
  const cut = lines.length - room - scroll
  lastTop = Math.max(0, cut)
  lineOwners = transcript.length ? owners : []
  linesOverflow = lines.length > room
  // The empty conversation puts the composer under the wordmark; what is left of the window goes below it.
  const home = transcript.length === 0
    ? homeLayout(main, room + paletteLines.length + footer.notice, paletteLines.length + footer.notice, homeWhere(), { goblin: theme.goblin, gold: theme.gold, dim, reset: ansi.reset }, footer.notice)
    : undefined
  const body = home ? home.above : lines.length > room ? lines.slice(Math.max(0, cut), Math.max(0, cut) + room) : lines
  if (!home) while (body.length < room) body.push("")
  // Scrolled up: a way back down, on the last line of the conversation, as
  // Claude Code has it - shown from the first line up, and saying when there
  // is new output it has not seen. Text either side of the pill stays visible.
  latestPill = undefined
  if (!home && scroll > 0 && body.length) {
    const label = newBelow ? " New output \u00b7 jump to bottom (ctrl+end) \u2193 " : " Jump to bottom (ctrl+end) \u2193 "
    const pillWidth = displayWidth(label)
    const from = Math.max(0, Math.floor((main - pillWidth) / 2))
    const under = padToWidth(Dialogs.plain(body[body.length - 1] ?? ""), main)
    const leftSide = from > 1 ? dim + padToWidth(truncateToWidth(under, from - 1), from - 1) + " " + ansi.reset : " ".repeat(from)
    const rightStart = from + pillWidth
    const rightSide = rightStart + 1 < main ? dim + " " + truncateToWidth(sliceFromWidth(under, rightStart + 1), main - rightStart - 1) + ansi.reset : ""
    body[body.length - 1] = leftSide + theme.text + invert + label + noInvert + ansi.reset + rightSide
    latestPill = { row: body.length, from: from + 1, to: from + pillWidth }
  }

  // A side panel on wide terminals: session, spend and servers at a glance,
  // the way the original shows them beside the conversation. Narrow screens
  // keep every column for the transcript - it is only ever display, never
  // clickable, so nothing below has to learn new coordinates.
  if (railShown) {
    const rail = railLines(room)
    for (let index = 0; index < body.length; index++) {
      body[index] =
        padToWidth(truncateToWidth(body[index]!, main), main) +
        theme.border + "│" + ansi.reset + padToWidth(truncateToWidth(rail[index] ?? "", RAIL_WIDTH), RAIL_WIDTH)
    }
  }

  planHit = planLines.length ? body.length + 1 : undefined
  for (const line of planLines) body.push(line)
  paletteHit = undefined
  if (palette && paletteLines.length) {
    const visibleRows = Math.max(1, Math.min(9, Math.floor(paletteBudget) - 3))
    const start = palette.length <= visibleRows ? 0 : Math.max(0, Math.min(paletteIndex - Math.floor(visibleRows / 2), palette.length - visibleRows))
    const count = Math.min(visibleRows, palette.length - start)
    paletteHit = {
      firstRow: body.length + 2,
      colFrom: 3,
      colTo: displayWidth(Dialogs.plain(paletteLines[0] ?? "")),
      start,
      count,
    }
  }
  for (const line of paletteLines) body.push(line)

  if (overlay) {
    const labelWidth = Math.max(...overlay.rows.map(([label]) => displayWidth(label))) + 2
    const valueWidth = Math.min(
      Math.max(...overlay.rows.map(([, value]) => displayWidth(value))),
      Math.max(20, cols - labelWidth - 12),
    )
    // Wide enough for the title too: a heading longer than the widest row
    // used to run straight through the right-hand border.
    const overlayInner = Math.max(labelWidth + valueWidth + 4, displayWidth(overlay.title) + 8)
    body.push(theme.border + "  ╭" + "─".repeat(overlayInner) + "╮" + ansi.reset)
    body.push(
      theme.border + "  │" + ansi.reset +
        theme.gold + padToWidth("  " + overlay.title, overlayInner - 4) + ansi.reset +
        dim + "esc " + ansi.reset +
        theme.border + "│" + ansi.reset,
    )
    for (const [label, value] of overlayRows) {
      const row =
        "  " + theme.muted + padToWidth(label, labelWidth) + ansi.reset +
        theme.text + truncateToWidth(value, valueWidth) + ansi.reset
      body.push(
        theme.border + "  │" + ansi.reset + padToWidth(row, overlayInner) + theme.border + "│" + ansi.reset,
      )
    }
    body.push(theme.border + "  ╰" + "─".repeat(overlayInner) + "╯" + ansi.reset)
  }

  // Consent is a list you move through, not a letter you have to know. It
  // sits where the palette does, so the answer is next to the question.
  askingHit = undefined
  if (!pending && asking && !asking.typing) {
    const entry = asking
    const options = entry.question.options
    const title = " " + entry.question.question
    const rows = [
      ...options.map((option, index) => ({
        label: (index + 1) + ". " + (entry.question.multiple ? (entry.picked.has(index) ? "[x] " : "[ ] ") : "") + option.label,
        hint: option.description ?? "",
      })),
      { label: (options.length + 1) + ". Type your own answer", hint: "" },
    ]
    const count = options.length + 1
    const keys = entry.question.multiple ? "1-" + options.length + " or space picks · enter sends · esc dismisses" : "1-" + count + " or enter picks · esc dismisses"
    const labelWidth = Math.max(...rows.map((row) => displayWidth(row.label))) + 2
    const wanted = Math.max(3 + labelWidth + Math.max(0, ...rows.map((row) => displayWidth(row.hint))), displayWidth(title), displayWidth(keys) + 2) + 1
    const boxInner = Math.max(24, Math.min(wanted, cols - 6))
    body.push(theme.border + "  ╭" + "─".repeat(boxInner) + "╮" + ansi.reset)
    // A question longer than the window wraps: in a 44-column terminal it used to be cut mid-word.
    for (const piece of wrapWords(entry.question.question, boxInner - 1))
      body.push(theme.border + "  │" + ansi.reset + theme.gold + padToWidth(" " + piece, boxInner) + ansi.reset + theme.border + "│" + ansi.reset)
    askingHit = { firstRow: body.length + 1, colFrom: 3, colTo: boxInner + 4, count: rows.length }
    for (const [index, row] of rows.entries()) {
      const active = index === askingChoice
      const marker = active ? theme.goblin + " ❯ " + ansi.reset : "   "
      const label = (active ? theme.text : theme.muted) + padToWidth(row.label, labelWidth) + ansi.reset
      const hint = truncateToWidth(row.hint, Math.max(0, boxInner - 3 - labelWidth))
      body.push(theme.border + "  │" + ansi.reset + padToWidth(marker + label + dim + hint + ansi.reset, boxInner) + theme.border + "│" + ansi.reset)
    }
    body.push(theme.border + "  │" + ansi.reset + dim + padToWidth("   " + keys, boxInner) + ansi.reset + theme.border + "│" + ansi.reset)
    body.push(theme.border + "  ╰" + "─".repeat(boxInner) + "╯" + ansi.reset)
  }

  pendingHit = undefined
  if (pending && !input) {
    // The box names what is being asked and what "for this session" would
    // cover. It used to say only "allow this?", with the command down in the
    // input line, and the session hint said "calls like this" - which told you
    // nothing once an approval covered one command rather than the whole tool.
    const { title, choices, hints, labelWidth, inner: boxInner, askedRows } = approvalBox(pending, cols, rows)

    body.push(theme.border + "  " + "╭" + "─".repeat(boxInner) + "╮" + ansi.reset)
    body.push(
      theme.border + "  │" + ansi.reset +
        theme.gold + padToWidth(truncateToWidth(title, boxInner), boxInner) + ansi.reset +
        theme.border + "│" + ansi.reset,
    )
    for (const line of askedRows) {
      body.push(theme.border + "  │" + ansi.reset + theme.text + padToWidth("   " + line, boxInner) + ansi.reset + theme.border + "│" + ansi.reset)
    }
    pendingHit = { firstRow: body.length + 1, colFrom: 3, colTo: boxInner + 4, count: choices.length }
    for (const [index, choice] of choices.entries()) {
      const active = index === pendingChoice
      const marker = active ? theme.goblin + " ❯ " + ansi.reset : "   "
      const label = (active ? theme.text : theme.muted) + padToWidth(choice.label, labelWidth) + ansi.reset
      const hint = truncateToWidth(hints[index]!, Math.max(0, boxInner - 3 - labelWidth))
      const row = marker + label + dim + hint + ansi.reset
      body.push(
        theme.border + "  │" + ansi.reset + padToWidth(row, boxInner) + theme.border + "│" + ansi.reset,
      )
    }
    body.push(theme.border + "  " + "╰" + "─".repeat(boxInner) + "╯" + ansi.reset)
  }

  /** Columns from the start of the composer content to the caret. */
  let caretOffset: number | undefined
  /** The prompt as it will be drawn, one entry per visible line. */
  let composerRows: ComposerLine[] = []
  let caretLine = 0
  let shown: string
  if (pending && !input) {
    shown =
      theme.gold + pending.tool + ansi.reset + " " +
      dim + truncateToWidth(askedFor(pending.tool, pending.detail).replace(/\s+/g, " "), Math.max(10, visibleInput - displayWidth(pending.tool) - 2)) + ansi.reset
  } else if (asking && !pending && !input) {
    caretOffset = 0
    shown = dim + (asking.typing ? "type your answer..." : "pick an answer above") + ansi.reset
  } else if (streaming && !input) {
    caretOffset = 0
    shown = dim + (cols < 60 ? "type to queue a message" : "type to queue a message for when this finishes") + ansi.reset
  } else if (secret) {
    // Dots, and one per character rather than a fixed run, so backspace is
    // visible without the key ever being. Clamped so a long pasted key never
    // sends the terminal cursor past the end of the line.
    const dots = Math.min(input.length, Math.max(4, visibleInput - 24))
    caretOffset = displayWidth(secret.provider) + 7 + dots
    shown =
      theme.gold + secret.provider + " key: " + ansi.reset +
      theme.text + "\u00b7".repeat(dots) + ansi.reset
  } else if (!input) {
    caretOffset = 0
    shown = dim + "ask the goblin anything..." + ansi.reset
  } else {
    const spot = caretInComposer(fullComposer, cursor)
    // Keep the caret's line on screen when the prompt outgrows the box.
    const first = Math.max(0, Math.min(spot.line - COMPOSER_MAX_LINES + 1, fullComposer.length - COMPOSER_MAX_LINES))
    composerRows = fullComposer.slice(first, first + COMPOSER_MAX_LINES)
    caretLine = spot.line - first
    caretOffset = spot.column
    shown = ""
  }

  // Working: said where the eye is, in colour, with how long it has been and
  // how to stop it. It used to be a dim spinner inside the prompt box, which
  // on a blank screen read as nothing happening.
  if (streaming && !pending && !asking) {
    body.push(
      theme.goblin + "  " + spinnerFrame() + " working" + ansi.reset +
        dim + " \u00b7 " + sessions.workedFor(Date.now() - workingSince) + " \u00b7 " + ansi.reset +
        dim + "esc to stop" + ansi.reset,
    )
  }
  // What just happened - "switched to ...", "no key for ..." - on a line of
  // its own. Sharing the status line, it pushed the model's name off the end.
  // While recording, this line is the recorder's: a red dot, the seconds, and how to finish.
  const heard = listeningLine()
  if (heard) body.push(truncateToWidth(heard, Math.max(10, cols - 2)) + ansi.reset)
  else if (status) body.push(theme.muted + "  " + truncateToWidth(status, Math.max(10, cols - 4)) + ansi.reset)
  // The box takes the colour of how much it may do without asking, as the
  // fork's does: plain when it asks, gold, red at full access, orange while planning.
  const ruleColour = permissions.planning ? theme.warning : permissions.mode === "full" ? theme.error : permissions.mode === "approve" ? theme.gold : theme.border
  body.push(ruleColour + "  " + "\u2500".repeat(inner) + ansi.reset)

  // Pictures stand in the text as "[Image #N]" (see placeImages), so there is no separate line for them.
  if (composerRows.length) {
    const span = composerSelection(composerState())
    for (const row of composerRows) {
      if (!span || span.to <= row.start || span.from >= row.end) {
        body.push(theme.goblin + "  | " + ansi.reset + theme.text + paintTokens(row.text, theme.text) + ansi.reset)
        continue
      }
      const from = Math.max(0, Math.min(span.from - row.start, row.text.length))
      const to = Math.max(0, Math.min(span.to - row.start, row.text.length))
      body.push(
        theme.goblin + "  | " + ansi.reset +
          theme.text + row.text.slice(0, from) +
          invert + row.text.slice(from, to) + noInvert +
          row.text.slice(to) + ansi.reset,
      )
    }
  } else {
    body.push(theme.goblin + "  | " + ansi.reset + shown)
  }

  // Where the composer's visible rows sit, so a mouse press or drag maps to
  // a text offset. Recorded per frame because wrapping and scroll move them.
  composerMap =
    input && composerRows.length
      ? { first: body.length - composerRows.length + 1, rows: [...composerRows] }
      : undefined
  body.push(ruleColour + "  " + "\u2500".repeat(inner) + ansi.reset)

  const context = contextUsage()
  // How much it will ask before acting is always on show, coloured by how
  // much it is trusted with: it changes what the next prompt can do.
  const modeLabel = permissions.mode === "ask" ? "ask" : permissions.mode === "approve" ? "approve for me" : "full access"
  const modeColour = permissions.mode === "ask" ? theme.muted : permissions.mode === "approve" ? theme.gold : theme.error
  const subCount = subagents.running().length
  const jobCount = runningJobs(process.cwd())
  const statusTags: { full: string; short: string }[] = [
    ...(permissions.planning ? [{ full: "[planning]", short: "[plan]" }] : []),
    ...(boost || boostOnce ? [{ full: "[boost]", short: "[boost]" }] : []),
    ...(subCount ? [{ full: `[${subCount} subagent${subCount === 1 ? "" : "s"} running]`, short: `[${subCount} agent${subCount === 1 ? "" : "s"}]` }] : []),
    ...(jobCount ? [{ full: `[${jobCount} job${jobCount === 1 ? "" : "s"} running]`, short: `[${jobCount} job${jobCount === 1 ? "" : "s"}]` }] : []),
  ]
  // Nothing spent on a model that costs nothing is not worth a column.
  const spendText = spend.input + spend.output > 0 && !(spend.dollars === 0 && !spend.unpriced) ? formatSpend(spend) : ""
  const contextText = context.limit > 0 ? "~" + context.percent + "% ctx" : "ctx window unknown"
  const rightFor = (compactHints: boolean) => dialog
    ? compactHints ? "enter · esc close" : "up/down · enter choose · esc close"
    : pending && !input
    ? compactHints ? "enter confirm · esc reject" : "up/down · enter confirm · esc reject"
    // A question waits behind what is being typed (a / command, say): said, so the turn is not left waiting unseen.
    : pending
    ? compactHints ? "a question waits · empty the box" : "a question about a tool call waits - empty the box to answer it"
    : asking && !pending
    ? asking.typing ? "enter answers \u00b7 esc back to the choices" : compactHints ? "number or enter \u00b7 esc" : "up/down \u00b7 number or enter picks \u00b7 esc dismiss"
    : streaming
    ? (queued ? (compactHints ? "ctrl+s now · up edit" : "ctrl+s sends now · up takes it back · esc stops") : settings.enterWhileWorking === "now" ? (compactHints ? "enter now · esc stop" : "enter sends now · ctrl+s queues · esc stops") : compactHints ? "enter queue · esc stop" : "enter queue · ctrl+s now · esc stops")
    : renaming
    ? compactHints ? "enter save · esc" : "enter saves the name · esc cancels"
    : secret
    ? compactHints ? "enter save · esc" : "enter saves · esc cancels · nothing is echoed"
    : overlay
    ? compactHints ? "any key closes" : "any key or click closes"
    : scroll > 0
      ? compactHints ? "ctrl+end bottom" : "pgup/pgdn page \u00b7 ctrl+\u2191\u2193 your messages \u00b7 ctrl+end bottom"
      : palette
        ? compactHints ? "tab completes" : "tab complete · up/down pick"
        : compactHints ? "ctrl+g actions" : "shift+tab mode \u00b7 ctrl+g actions \u00b7 ctrl+c copy/quit"
  const bar = formatStatusBar({
    cols,
    modeLabel,
    providerLabel: selection.provider.label,
    modelLabel: selection.model.label,
    contextText,
    spendText,
    tags: statusTags,
    rightFull: rightFor(false),
    rightCompact: rightFor(true),
  })
  body.push(
    "  " + modeColour + bar.mode + ansi.reset +
      (bar.plain ? dim + " \u00b7 " + bar.plain + ansi.reset : "") +
      (bar.right ? " ".repeat(bar.gap) + theme.muted + bar.right + ansi.reset : ""),
  )
  toolbarRow = body.length + 1
  toolbarTargets = []
  let toolbar = "  "
  for (const item of [
    { label: "[+]", command: "attach" }, { label: "[Model]", command: "model" },
    { label: "[Settings]", command: "settings" }, { label: "[Sessions]", command: "sessions" },
    { label: "[Usage]", command: "usage" },
    // What is running, where it can be clicked: the command this answer is waiting on (click, or ctrl+b, to
    // stop waiting and let it carry on in the background) and the jobs already there (click to see each
    // one's command, how long it has run and what it has printed).
    ...(foregroundCommands(process.cwd()).length
      ? [{ label: "[Waiting on a command " + ago(Date.now() - foregroundCommands(process.cwd())[0]!.startedAt) + " \u00b7 ctrl+b backgrounds it]", command: "background" }]
      : []),
    ...(runningJobs(process.cwd()) ? [{ label: "[Jobs: " + runningJobs(process.cwd()) + " running]", command: "jobs" }] : []),
  ]) {
    const from = displayWidth(toolbar) + 1
    if (from + displayWidth(item.label) > cols) break
    toolbar += item.label + " "
    toolbarTargets.push({ from, to: from + displayWidth(item.label) - 1, command: item.command })
  }
  body.push(theme.muted + toolbar + ansi.reset)

  // Clamp on display width: CJK and emoji are two columns, so a line that
  // looks short by .length can still overflow and wrap.
  const clamped = body.map((line) => (displayWidth(line) <= cols ? line : truncateToWidth(line, cols - 1) + ansi.reset))

  // rule, prompt lines, rule, status - so the caret's row counts back past
  // however many lines the prompt currently takes.
  const promptLines = Math.max(1, composerRows.length)
  caretAt =
    caretOffset === undefined
      ? undefined
      : { row: body.length - promptLines - 2 + caretLine, col: 5 + caretOffset }

  // A dialog goes over the top, with the conversation dimmed behind it.
  // The caret is hidden while one is open: the composer is not where the
  // keys are going, and a blinking caret there would say it was.
  // Added after the caret and the toolbar were placed, so neither has to know about it.
  const framed = home ? [...clamped, ...home.below] : clamped
  // The last guard before the terminal: whatever text got this far by a way not made safe where it came in -
  // a dialog's list, a title, a provider's message - leaves with colour and style codes only. Nothing in a
  // frame may set the clipboard or the window title, move the cursor or hide text.
  const painted = (dialog ? Dialogs.compose(framed, Dialogs.box(dialog, cols, rows), cols, rows) : framed).map(frameSafe)
  const showCaret = caretAt && !dialog
  lastFrame = painted
  // A finished selection is dropped once the text under it is no longer what was copied.
  if (screenSel && (dialog || (screenSel.done && textOf(painted, screenSel.span) !== screenSel.copied))) screenSel = undefined

  const frame =
    theme.ground + ansi.wrapOff + ansi.hideCursor + ansi.clear + painted.join(String.fromCharCode(10)) +
    (screenSel && !isEmpty(screenSel.span) ? paint(painted, screenSel.span, SELECTED, ansi.reset) : "") +
    (showCaret ? ansi.moveTo(caretAt!.row, caretAt!.col) + ansi.showCursor : "")
  out.write(frame)
  if (FRAME_LOG) try { fs.writeFileSync(FRAME_LOG, frame) } catch {}
}

/**
 * Run a generator and put the result in the transcript.
 *
 * The selected model is passed through, which is the whole mechanism: there
 * is one list of models, and the one you picked decides what a prompt turns
 * into. Without this /image fell back to a default provider and choosing
 * Tripo changed nothing at all.
 */
/** Ends the wait for a generation in progress (Esc); a video otherwise held the app for up to 15 minutes. */
let mediaStop: AbortController | undefined

async function generate(kind: MediaKind, line: string) {
  const stop = new AbortController()
  mediaStop = stop
  streaming = true
  status = "generating..."
  startSpinner()
  transcript.push({ kind: "user", text: line })
  render()
  const generated = await runMedia(
    kind,
    line,
    process.cwd(),
    { provider: selection.provider.id, model: selection.model.id },
    media,
    stop.signal,
  )
  if (mediaStop === stop) mediaStop = undefined
  streaming = false
  stopSpinner()
  transcript.push({ kind: "tool", text: describeMedia(generated) })
  // Kept in the conversation: it is still there when the conversation is opened again, and the next prompt
  // can refer to it.
  const made = mediaMessage(kind, line, generated)
  if (made) {
    messages.push(made)
    session.messages = messages
    void saveSession().then(refreshSessionCache)
  }
  status = generated.ok ? "" : "generation failed"
  render()
}

/**
 * Fetch the account's voices, once, the first time somebody looks.
 *
 * Not at startup: most sessions never generate a sound, and a network call
 * on launch to fill a list nobody opens is a launch that is slower for no
 * reason. The palette says it is loading in the meantime.
 */
let loadingVoices = false
let voicesLoaded = false
/** Why the list is empty, when it is: no key and none saved read differently. */
let voicesNote = ""
async function loadVoices() {
  if (loadingVoices) return
  loadingVoices = true
  try {
    const { CodeGoblinAudioCommand } = await import("../domain/audio-command")
    const result = await CodeGoblinAudioCommand.voices({ cwd: process.cwd() })
    voices = result.ok ? result.voices.map((voice) => ({ id: voice.id, label: voice.name })) : []
    // An empty list because there is no key reads very differently from an
    // empty list because the account has none, so the reason is kept.
    voicesNote = result.ok ? "" : result.message
    voicesLoaded = true
  } catch {
    // A voice list that will not load is a shorter list, not an error worth
    // interrupting anyone over.
    voices = []
    voicesNote = "could not reach the voice list"
    voicesLoaded = true
  }
  refreshPalette()
  // A settings dialog opened before the voices landed is rebuilt with them.
  if (dialog?.kind === "setting-value" && settingBeing) openSettingValues(settingBeing)
  render()
}

/**
 * The dialogs.
 *
 * All three are the same widget with different rows, which is the point of
 * having a widget at all - the last version of settings was two slash
 * commands where one had to know the other's grammar, and every list here
 * would have needed its own version of that.
 */

/** Files this session has changed, newest and largest first. */
async function openDiff() {
  const changes = await changesIn(process.cwd(), edits)
  if (!changes.files.length) {
    status = "no file has been changed this session"
    return
  }
  diffOpen.clear()
  dialog = Dialogs.open("diff", "Changes  " + summarise(changes), diffRows(changes), {
    footer: "enter opens a file · n/p next and previous · q or esc closes",
    size: "full",
  })
  lastChanges = changes
}

/** One row per file, plus the lines of whichever files are open. */
function diffRows(changes: Changes): Dialogs.DialogRow[] {
  const rows: Dialogs.DialogRow[] = []
  for (const file of changes.files) {
    const open = diffOpen.has(file.path)
    rows.push({
      label: (open ? "\u25be " : "\u25b8 ") + statusLetter(file) + "  " + file.path,
      hint: countsOf(file) + (file.truncated ? "  (summary)" : ""),
      value: file.path,
      tone: file.status === "added" ? "added" : file.status === "removed" ? "removed" : "text",
    })
    if (!open) continue
    for (const hunk of file.hunks) {
      rows.push({
        label: "    @@ -" + hunk.beforeStart + "," + hunk.beforeCount + " +" + hunk.afterStart + "," + hunk.afterCount + " @@",
        tone: "gold",
        inert: true,
      })
      for (const line of hunk.lines) {
        const sign = line.kind === "add" ? "+" : line.kind === "remove" ? "-" : " "
        const number = String(line.after ?? line.before ?? "").padStart(5)
        const tone = line.kind === "add" ? "added" as const : line.kind === "remove" ? "removed" as const : "muted" as const
        // Diff wrapping on: a long line continues under itself instead of being cut at the box's edge.
        const room = Math.max(20, Math.min(size().cols - 6, 88) - 14)
        const pieces = settings.diffWrap && displayWidth(line.text) > room ? wrapWords(line.text, room) : [line.text]
        for (const [index, piece] of pieces.entries()) {
          rows.push({ label: (index ? "        " : "  " + number + " " + sign) + piece, tone, inert: true })
        }
      }
    }
    if (!file.hunks.length) {
      rows.push({ label: "    (no line changes)", tone: "muted", inert: true })
    }
  }
  return rows
}

/** Saved conversations, with the one you are in marked. */
async function openSessions(selectedValue?: string) {
  const saved = await sessions.list(60)
  if (!saved.length) {
    status = "no saved conversations yet"
    return
  }
  dialog = Dialogs.open(
    "sessions",
    "Conversations",
    saved.map((entry) => ({
      label: (entry.id === session.id ? "\u2022 " : "  ") + (entry.pinned ? "\u2605 " : "") + entry.title,
      // The age tells apart conversations that share a title, as the web sidebar does.
      hint: (entry.id === session.id ? "open · " : "") + sessions.ago(entry.updated),
      value: entry.id,
    })),
    { footer: "type to search · enter opens · ctrl+p pins · ctrl+r renames · ctrl+d twice deletes", size: "large", filterable: true, ...(selectedValue ? { selectedValue } : {}) },
  )
}

/**
 * Which key to forget.
 *
 * /disconnect used to demand the provider id typed from memory, and the id is
 * not the label - "zai" is GLM, "google" is Gemini. The list already existed
 * for /connect; this makes it something you can choose from.
 */
function openConnect() {
  const rows: Dialogs.DialogRow[] = []
  const have = new Set(connections().map((item) => item.id))
  const entries = CONNECTABLE.map((entry) => ({ ...entry, connected: have.has(entry.id) }))
  const section = (title: string, list: typeof entries) => {
    if (!list.length) return
    rows.push({ label: title, tone: "heading", inert: true })
    for (const entry of list) rows.push({ label: "  " + entry.label, hint: entry.connected ? "connected \u00b7 enter replaces the key" : entry.about, value: entry.id, search: entry.id + " " + entry.label + " " + entry.about })
  }
  section("Connected", entries.filter((entry) => entry.connected))
  section("Providers", entries.filter((entry) => !entry.connected && !entry.more))
  section("More, from models.dev", entries.filter((entry) => !entry.connected && entry.more))
  dialog = Dialogs.open("connect", "Connect a provider", rows, { size: "large", filterable: true, footer: "type to search \u00b7 enter adds a key \u00b7 esc closes" })
}

function openDisconnect() {
  const stored = connections().filter((item) => item.source === "file")
  if (!stored.length) {
    status = "no stored keys to remove"
    return
  }
  dialog = Dialogs.open(
    "disconnect",
    "Remove a stored key",
    stored.map((item) => ({
      label: item.id,
      hint: item.type + (item.hint ? "  " + item.hint : ""),
      value: item.id,
    })),
    { footer: "enter twice removes this key · esc closes", size: "medium" },
  )
}

/**
 * Which colours.
 *
 * Five schemes is a list to look at, not a set of names to memorise, and
 * typing one from a printed list is the interaction a picker exists to
 * replace. Each row carries its own description, so the choice is made on
 * what the theme is rather than on what it is called.
 */
/** A subagent's progress, into the transcript under its name. */
function onSubagent(event: SubagentEvent) {
  session.activity ??= normaliseActivity(undefined)
  recordActivity(session.activity, event)
  const rowFor = (id: string) => [...transcript].reverse().find((entry) => entry.kind === "tool" && entry.call === id)
  if (event.type === "subagent_start") {
    transcript.push({ kind: "tool", text: event.agent + " subagent started: " + event.description })
  } else if (event.type === "subagent_end") {
    const first = event.result.split(String.fromCharCode(10)).find((line) => line.trim()) ?? ""
    transcript.push({
      kind: "tool",
      text: event.agent + " subagent " + (event.status === "done" ? "finished" : event.status) + ": " + first.slice(0, 90),
    })
  } else {
    const inner = event.event
    const id = event.task + ":" + ("id" in inner ? inner.id : "")
    if (inner.type === "tool_start") {
      transcript.push({ kind: "tool", call: id, text: "  " + event.agent + " > " + inner.name + " " + inner.args.slice(0, 50) })
    } else if (inner.type === "tool_denied") {
      const row = rowFor(id)
      if (row) row.text += "  (" + refusalLabel(inner) + ")"
    } else if (inner.type === "tool_end") {
      const row = rowFor(id)
      if (row) row.text += "  ->  " + (inner.result.split(String.fromCharCode(10))[0] ?? "").slice(0, 50)
    } else if (inner.type === "spend") {
      spend = addSpend(spend, { input: inner.input, output: inner.output, ...(inner.cached ? { cached: inner.cached } : {}), dollars: costOf(inner, selection.model.price) })
    }
  }
  render()
}

/** What is not drawn and where the whole conversation is. Same words as the web. */
function earlierNotice(hidden: number, archived: boolean): string {
  const parts: string[] = []
  if (hidden) parts.push(hidden.toLocaleString() + " earlier messages aren't shown here")
  if (archived) parts.push((hidden ? "older " : "earlier ") + "history was compacted into a summary for the model")
  return parts.join("; ") + ". /export saves the whole conversation as Markdown."
}

/**
 * What /status says about autonomy checkpoints: the configured window, or off.
 * Read fresh like the rules, so editing codegoblin.jsonc shows up immediately.
 */
function checkpointStatus(): string {
  const every = checkpointEvery()
  const spend = spendLimitPerPrompt()
  const parts = [
    ...(every > 0 ? ["every " + every + " tool calls"] : []),
    ...(spend > 0 ? ["at " + formatSpend({ input: 0, output: 0, dollars: spend }) + " per prompt"] : []),
  ]
  if (!parts.length) return "off"
  return "ask " + parts.join(" and ") + (permissions.checkpointsOff ? "  (off for this session)" : "")
}

/** The focused spend readout: tokens, cost, context - not session config. */
function usageRows(): [string, string][] {
  const context = contextUsage()
  return [
    ["context", formatContext(context)],
    ["tokens", formatInput(spend) + " input / " + spend.output.toLocaleString() + " output"],
    ["cost", spend.dollars === undefined ? "unknown / subscription; not zero" : formatSpend(spend)],
    ["subscription quota", "/account codex, claude or cursor (dashboard)"],
  ]
}

/** Keep the composer responsive; don't let a late result replace another popup. */
function openUsage(provider = selection.provider.id, accountOnly = false) {
  const view = { title: accountOnly ? "Provider balance" : "Usage (context is estimated)", rows: [
    ...(accountOnly ? [] : usageRows()),
    ["provider balance", "checking " + provider + "…"],
  ] as [string, string][] }
  overlay = view
  void fetchBalance(provider, apiKey(provider)).then((snapshot) => {
    if (overlay !== view) return
    view.rows = [...(accountOnly ? [] : view.rows.slice(0, -1)), ...balanceRows(snapshot)]
    render()
  })
}

let accountRequest = 0
let accountSource: "codex" | "claude" | "cursor" = "codex"
let codexLogin: Awaited<ReturnType<typeof startCodexLogin>> | undefined
let cursorLogin: Awaited<ReturnType<typeof startCursorLogin>> | undefined
let mcpLogin: Awaited<ReturnType<McpManager["login"]>> | undefined

function openMcp(selectedValue?: string) {
  const servers = mcp.statuses()
  const off = new Set(session.mcpOff ?? [])
  dialog = Dialogs.open("mcp", "MCP servers", servers.length ? servers.flatMap(server => [
    { label: server.name + ": " + server.status + (off.has(server.name) ? " · off in this conversation" : ""), hint: server.tools.length ? server.tools.length + " tools" : server.error, inert: true },
    { label: (off.has(server.name) ? "Turn on " : "Turn off ") + server.name + " for this conversation", value: "toggle:" + server.name },
    ...(server.oauth ? [{ label: "Sign in to " + server.name, value: server.name }] : []),
  ]) : [{ label: "No servers; add mcp entries in " + configPath(), inert: true }], { footer: "enter turns a server on or off, or opens sign-in · esc closes", size: "large", ...(selectedValue ? { selectedValue } : {}) })
}

/**
 * Saves this conversation. A save that fails says so - once, in the conversation, and again when saving
 * works again. Every save used to drop its failure: with the disk full or the folder not writable the
 * conversation simply stopped being saved, and that was found out only after closing the app.
 * Never rejects, so a caller can fire and forget.
 */
let saveTrouble: string | undefined
function saveSession(): Promise<void> {
  const saving = session
  return sessions.save(saving).then((saved) => {
    // The same conversation was carried on in another window too: both are kept, and this one is now a copy.
    if (saved.copiedFrom) {
      transcript.push({ kind: "tool", state: "done", text: "This conversation was also carried on in another window since it was opened here. Both are kept: what is here is saved as \"" + saving.title + "\", and the other window's stays as it was (/resume lists both)." })
      void refreshSessionCache()
      render()
    }
    if (!saveTrouble) return
    saveTrouble = undefined
    transcript.push({ kind: "tool", state: "done", text: "this conversation is being saved again" })
    render()
  }, (error: unknown) => {
    const reason = error instanceof Error ? error.message : String(error)
    status = "this conversation could not be saved: " + reason
    if (saveTrouble === undefined) transcript.push({ kind: "tool", state: "failed", text: "This conversation could not be saved (" + reason + "). It is still here, and saving is tried again after each message - but it is not on disk until a save works. Check the disk has room and " + Global.Path.state + " can be written." })
    saveTrouble = reason
    render()
  })
}

/** Switches a server off or on for this conversation only; saved with it. */
function setMcpForSession(server: string, on: boolean) {
  const off = new Set(session.mcpOff ?? [])
  if (on) off.delete(server)
  else off.add(server)
  session.mcpOff = [...off]
  status = (on ? "turned on " : "turned off ") + server + " for this conversation"
  if (messages.some((message) => message.role === "user")) void saveSession()
}

function openMcpLogin(name: string) {
  dialog = Dialogs.open("mcp-login-start", "Authorize " + name + "?", [
    { label: "Only authorize a remote server you trust.", inert: true },
    { label: "It can read/change what your account grants there.", inert: true },
    { label: "Start registers a public OAuth client; browser asks consent.", inert: true },
    { label: "Tokens stay in this CG profile, not other apps' logins.", inert: true },
    { label: "Cancel stops waiting; revoke completed grants at provider.", inert: true },
    { label: "Start sign-in", value: name },
    { label: "Cancel", value: "ui:cancel" },
  ], { size: "large", footer: "enter chooses · esc cancels" })
}

function accountDialog(rows: [string, string][]) {
  return Dialogs.open("codex-account", (accountSource === "claude" ? "Claude" : accountSource === "cursor" ? "Cursor" : "Codex") + " account / subscription quotas", [
    { label: "Refresh quotas", value: "refresh" },
    { label: accountSource === "cursor" ? "Cursor Spending: https://cursor.com/dashboard (copy)" : "Sign in through official CLI", value: "login" },
    ...rows.map(([label, value]) => ({ label: label + ": " + value, value: "info" })),
  ], { size: "large", footer: "up/down scroll · enter refresh/sign-in · esc closes" })
}

function openAccount(source: "codex" | "claude" | "cursor" = "codex") {
  accountSource = source
  const request = ++accountRequest
  dialog = accountDialog([["status", "Checking official CLI…"]])
  void (async () => {
    const cached = source === "codex" ? await cachedCodexAccount() : await cachedSubscriptionAccount(source)
    if (request !== accountRequest || dialog?.kind !== "codex-account") return
    if (cached) { dialog = accountDialog([["refresh", "checking…"], ...(source === "codex" ? accountRows(cached) : subscriptionRows(cached as Awaited<ReturnType<typeof subscriptionAccount>>))]); render() }
    const snapshot = source === "codex" ? await codexAccount() : await subscriptionAccount(source)
    if (request !== accountRequest || dialog?.kind !== "codex-account") return
    dialog = accountDialog(source === "codex" ? accountRows(snapshot) : subscriptionRows(snapshot as Awaited<ReturnType<typeof subscriptionAccount>>))
    render()
  })()
}

function openLogin(source: "codex" | "cursor" = "codex") {
  dialog = Dialogs.open(source + "-login-start", source === "cursor" ? "Cursor SDK / user-plan sign-in" : "Official Codex sign-in", [
    { label: "Start official browser sign-in", value: "start" },
    { label: "Cancel", value: "cancel" },
    { label: source === "cursor" ? "SDK login is separate from Cursor CLI login" : "Signing in changes the official CLI's shared account", inert: true },
    { label: source === "cursor" ? "Creates a named SDK key billed to your Cursor plan" : "No token or password is copied into CG-Next", inert: true },
    ...(source === "cursor" ? [{ label: "Key stored in this CG profile; native SDK tools disabled", inert: true }, { label: "Replaces this profile's SDK sign-in on completion", inert: true }, { label: "For an existing key: /connect cursor-api", inert: true }] : []),
  ], { footer: "enter chooses · esc closes", size: "large" })
}

async function beginLogin(source: "codex" | "cursor" = "codex") {
  if (source === "cursor") await cursorLogin?.cancel()
  if (source === "codex") await codexLogin?.cancel()
  const title = source === "cursor" ? "Cursor SDK / user-plan sign-in" : "Official Codex sign-in"
  const view = Dialogs.open(source + "-login", title, [{ label: "Starting official sign-in…", inert: true }])
  dialog = view
  status = "starting official " + source + " sign-in…"
  render()
  try {
    const login = await (source === "cursor" ? startCursorLogin() : startCodexLogin())
    if (dialog !== view) { await login.cancel(); return }
    if (source === "cursor") cursorLogin = login
    if (source === "codex") codexLogin = login
    dialog = Dialogs.open(source + "-login", title, [
      { label: "Open official sign-in in browser", value: "open" },
      { label: source === "cursor" ? "Check sign-in / models" : "Check sign-in / quotas", value: "check" },
      { label: "Cancel sign-in", value: "cancel" },
      { label: source === "cursor" ? "Creates a profile-local SDK key; expires in 5 minutes" : "Uses the official CLI's shared sign-in; expires in 5 minutes", inert: true },
      { label: source === "cursor" ? "Billed to your user plan; native SDK tools disabled" : "No token or password is copied into CG-Next", inert: true },
      ...(source === "cursor" ? [{ label: "Cancel stops pending login; a completed key stays stored", inert: true }] : []),
    ], { footer: "enter chooses · esc cancels", size: "large" })
  } catch { status = source === "cursor" ? "Could not start Cursor SDK sign-in; check SDK compatibility" : "Could not start Codex sign-in; run codex login" }
  render()
}

/** Which CLI the open import picker and its confirmation are about. */
let importFrom: ImportSource = "codex"
// Who /share asked GitHub about, kept from the question to the answer.
let shareAuth: { token: string; login: string } | undefined

async function openImport(source: ImportSource, cursor?: string) {
  importFrom = source
  const name = IMPORTERS[source].label
  const view = Dialogs.open("codex-import", "Import a " + name + " text conversation", [{ label: "Reading this project's conversations…", inert: true }])
  dialog = view
  status = "reading this project's " + name + " conversation list…"
  render()
  try {
    const result = await IMPORTERS[source].list(process.cwd(), cursor)
    if (dialog !== view) return
    dialog = Dialogs.open("codex-import", "Import a " + name + " text conversation (new copy)", [
      // Titles are often a whole first prompt; capped so the date and id that
      // tell same-named conversations apart are not the part that gets cut.
      ...result.sessions.map((entry) => ({
        label: entry.title.length > 56 ? entry.title.slice(0, 55) + "…" : entry.title,
        hint: (entry.updatedAt === undefined ? "" : new Date(entry.updatedAt * 1000).toLocaleDateString() + " · ") + entry.id.slice(-8),
        value: entry.id,
      })),
      ...(result.next ? [{ label: "More conversations…", value: "page:" + result.next }] : []),
      ...(!result.sessions.length ? [{ label: "No " + name + " conversations for this project", inert: true }] : []),
    ], { size: "large", footer: "enter selects · confirmation before copying · esc closes" })
    status = "Choose a conversation; source stays unchanged"
  } catch { if (dialog === view) status = "Could not list " + name + " sessions; check CLI compatibility" }
  render()
}

function confirmImport(source: ImportSource, id: string, title: string) {
  importFrom = source
  dialog = Dialogs.open("codex-import-confirm", "Copy selected " + IMPORTERS[source].label + " conversation?", [
    { label: "Copy as a new text conversation", value: id },
    { label: "Cancel", value: "cancel" },
    { label: title, inert: true },
    { label: "Source ID ends in " + id.slice(-8), inert: true },
    { label: IMPORTERS[source].omitted, inert: true },
    { label: "Source untouched; current conversation not replaced", inert: true },
    { label: "Continuing sends copied text to your selected model", inert: true },
  ], { size: "large", footer: "enter confirms · esc cancels" })
}

/**
 * A picture from the clipboard, attached to the next message.
 *
 * Reached from the + menu and from Ctrl+V. Windows Terminal keeps Ctrl+V for
 * its own paste, and with only an image on the clipboard that paste arrives
 * empty - so an empty paste means "look for a picture", the way the fork did it.
 */
async function attachClipboardImage(fromPaste = false) {
  status = "reading the clipboard…"
  render()
  try {
    // Kept as a file too, so a tool that needs one (crop, zoom, a script) can be pointed at it.
    const picture = await keepPasted(await readClipboardImage())
    placeImages([picture])
    status = (acceptsImages(selection) ? "" : "this model cannot see images; pick a vision model to send it")
  } catch (error) {
    // Ctrl+V with nothing pasteable is not worth an error message.
    status = fromPaste ? "nothing to paste - the clipboard has no text or image" : error instanceof Error ? error.message : "could not read the clipboard"
  }
  render()
}

/** The models CG-Next can download, as a list to pick from. */
function openLocalPull() {
  const running = currentDownload()
  dialog = Dialogs.open("local-pull", "Download a local model", LOCAL_CATALOG.map((entry) => ({
    label: `${entry.label} · ${gbOf(entry.bytes)} · ${entry.about}`,
    value: entry.id,
    hint: isInstalled(entry) ? "installed" : running?.entry.id === entry.id ? "downloading" : undefined,
  })), { size: "large", footer: "enter chooses · esc closes · official Qwen files, checked against a pinned SHA-256" })
}

/** /share: asks GitHub who is signed in, and shows it with what sharing means. Nothing is uploaded before Enter. */
async function confirmShare() {
  const token = githubToken()
  if (!token) { status = NO_GITHUB; render(); return }
  status = "asking GitHub who is signed in…"
  render()
  let login: string
  try { login = await githubLogin(token) }
  catch (error) { status = "could not share: " + (error instanceof Error ? error.message : String(error)); render(); return }
  shareAuth = { token, login }
  const again = session.share
  dialog = Dialogs.open("share-confirm", again ? "Update the shared copy?" : "Share this conversation?", [
    { label: again ? "Update it, at the same link" : "Upload it as a secret gist", value: "share" },
    { label: "Cancel", value: "cancel" },
    { label: "On GitHub as " + login, inert: true },
    { label: "Anyone with the link can read it; it is not listed or searchable", inert: true },
    { label: "Stored keys are taken out; everything else in it is uploaded", inert: true },
    ...(again ? [{ label: "Now at " + again.url, inert: true }] : []),
    { label: "/unshare deletes it", inert: true },
  ], { size: "large", footer: "enter confirms · esc cancels" })
  render()
}

/** Nothing is fetched until this is answered: it says how big, from where, and to where. */
function confirmLocalPull(entry: (typeof LOCAL_CATALOG)[number]) {
  if (isInstalled(entry)) { status = entry.label + " is already installed; pick it under Local models"; return }
  dialog = Dialogs.open("local-pull-confirm", "Download " + entry.label + "?", [
    { label: `Download ${gbOf(entry.bytes)}`, value: entry.id },
    { label: "Cancel", value: "cancel" },
    { label: "From huggingface.co/" + entry.repo, inert: true },
    { label: "To " + ownedModelsDir(), inert: true },
    { label: "Kept only if size and SHA-256 match", inert: true },
    { label: "/local cancel stops it; /local pull resumes it", inert: true },
  ], { size: "large", footer: "enter confirms · esc cancels" })
}

/** Session, spend and servers beside the transcript on wide terminals. */
function railLines(height: number): string[] {
  const context = contextUsage()
  const every = checkpointEvery()
  const spendLimit = spendLimitPerPrompt()
  const filled = Math.max(0, Math.min(10, Math.round(context.percent / 10)))
  const barTone = context.percent >= 90 ? theme.error : context.percent >= 70 ? theme.gold : theme.text
  const bar = barTone + "█".repeat(filled) + "░".repeat(10 - filled) + ansi.reset
  const servers = mcp.statuses()
  const rows: [string, string][] = [
    ["session", session.title],
    // The id is what /resume, the session files and a bug report name; the title is not unique.
    ["id", session.id],
    ["model", selection.provider.label + " " + selection.model.label],
    ["context", context.limit > 0 ? bar + " " + context.percent + "%" : formatContext(context)],
    ["tokens", formatInput(spend) + " in / " + spend.output.toLocaleString() + " out"],
    ["cost", spend.dollars === undefined ? "unknown" : formatSpend(spend)],
    ["mode", permissions.mode + (permissions.planning ? " +planning" : "") + (boost || boostOnce ? " +boost" : "")],
    ["checkpoints", permissions.checkpointsOff ? "off this session" : [every > 0 ? "every " + every : "", spendLimit > 0 ? formatSpend({ input: 0, output: 0, dollars: spendLimit }) : ""].filter(Boolean).join(" · ") || "off"],
    ["activity", (session.activity?.items.length || 0) + " recent tool calls"],
    ["mcp", servers.length ? "" : "none yet"],
    ...servers.slice(0, 4).map((server): [string, string] => [
      server.name,
      server.status === "connected" ? server.tools.length + " tools" : server.status,
    ]),
  ]
  const out = [
    theme.gold + padToWidth(" goblin", RAIL_WIDTH) + ansi.reset,
    ...rows.map(([label, value]) => {
      const cell = " " + label + " " + value
      return dim + truncateToWidth(cell, RAIL_WIDTH) + ansi.reset
    }),
  ]
  // What this conversation has changed, as the original shows beside the chat. /diff opens them.
  if (railChanges.length) {
    out.push("", theme.gold + padToWidth(" changed files  (/diff)", RAIL_WIDTH) + ansi.reset)
    const room = Math.max(1, height - out.length - 1)
    for (const file of railChanges.slice(0, room)) {
      const counts = (file.added ? "+" + file.added : "") + (file.removed ? " -" + file.removed : "")
      const name = file.path.length > RAIL_WIDTH - counts.length - 3 ? "\u2026" + file.path.slice(-(RAIL_WIDTH - counts.length - 4)) : file.path
      out.push(dim + " " + padToWidth(name, RAIL_WIDTH - counts.length - 2) + ansi.reset + theme.goblin + counts + ansi.reset)
    }
    if (railChanges.length > room) out.push(dim + " \u2026 " + (railChanges.length - room) + " more" + ansi.reset)
  }
  while (out.length < height) out.push("")
  return out.slice(0, height)
}

/** Ask for approval, Approve for me, Full access - the same three Shift+Tab cycles through. */
function openApprovalsPicker() {
  dialog = Dialogs.open(
    "approvals",
    "How much to ask",
    MODES.map((mode) => ({
      label: (mode.id === permissions.mode ? "• " : "  ") + mode.label,
      hint: mode.hint,
      value: mode.id,
    })),
    { footer: "enter chooses · esc closes · shift+tab cycles", size: "medium" },
  )
}

/** After a planned answer: carry the plan out, keep planning, or stop. */
function openPlanPicker() {
  const mode = MODES.find((entry) => entry.id === permissions.mode)!
  dialog = Dialogs.open(
    "plan",
    "Carry out this plan?",
    [
      { label: "Yes, carry it out", hint: "planning ends, and " + mode.label.toLowerCase() + " applies", value: "go" },
      { label: "Keep planning", hint: "say what to change about the plan", value: "stay" },
      { label: "Stop planning", hint: "planning ends and nothing is sent", value: "stop" },
    ],
    { footer: "enter chooses · esc keeps planning", size: "medium" },
  )
}

function openThemePicker() {
  dialog = Dialogs.open(
    "theme",
    "Colours",
    Object.entries(THEMES).map(([name, entry]) => ({
      label: (name === settings.theme ? "• " : "  ") + name,
      hint: entry.label,
      value: name,
    })),
    { footer: "enter applies · esc closes", size: "medium" },
  )
}

/**
 * How hard the model should think.
 *
 * Says up front whether the model on the picker takes it at all, because
 * "high" on a model that does not reason is a preference with no effect, and
 * finding that out from the status line afterwards is finding it out late.
 */
/** This model's own levels - not a fixed list: "high" on one model is not "high" on another. */
function openEffortPicker() {
  const levels = effortLevels(selection.model)
  const name = selection.provider.label + " " + selection.model.label
  const saved = currentEffort()
  dialog = Dialogs.open(
    "effort",
    levels.length ? "Effort  ·  " + selection.model.label : "Effort  ·  " + name + " takes no effort level",
    (levels.length ? ["auto", ...levels] : ["auto"]).map((level) => ({
      label: (level === saved ? "• " : "  ") + level,
      // Said in words where there is something to say; "sent as reasoning_effort" told nobody anything.
      hint: effortHint(selection.model, level) || undefined,
      value: level,
    })),
    // A level saved for this model that it does not have (left from before) is said, not hidden.
    { footer: (saved !== "auto" && !levels.includes(saved) ? `saved "${saved}" is not one of this model's levels, so nothing is sent · ` : "") + "enter applies · esc closes", size: "medium", selectedValue: saved },
  )
}

/** How generation comes out. A popup, because a settings screen should be one. */
/** Opens Settings; `selectedValue` keeps the cursor on the row just changed. */
function openSettings(selectedValue?: string) {
  dialog = Dialogs.open("settings", "Settings  ·  " + settingsTarget().label, settingsFor ? generatorRows() : settingsRows(), {
    footer: "enter changes this setting · esc closes",
    size: "large",
    ...(selectedValue ? { selectedValue } : {}),
  })
}

function openAgents() {
  dialog = Dialogs.open("agents", "Agent profile · " + (agentName || "default"), [
    { label: "Default", hint: "no profile; keep selected model", value: "ui:default-agent" },
    ...listAgents(process.cwd()).map(agent => ({ label: agent.name, hint: (agent.model || "inherit model") + " · " + agent.description, value: agent.name })),
  ], { footer: "enter chooses · /agents default resets · esc closes", size: "large" })
}

async function chooseAgent(name?: string) {
  try {
    const profile = selectedAgent(name, process.cwd())
    const next = await agentSelection(profile, selection)
    if (kindOf(next.model) !== "text") throw new Error("Choose a text model before selecting an agent")
    selection = next
    key = apiKey(next.provider.id)
    agentName = profile?.name
    resumeModelMissing = false
    status = "agent: " + (agentName || "default") + " · " + selection.provider.id + "/" + selection.model.id
  } catch (error) {
    status = error instanceof Error ? error.message : "Agent selection unavailable"
    transcript.push({ kind: "tool", state: "failed", text: status })
  }
}

/**
 * The settings the selected model takes, and nothing else.
 *
 * This was every knob for every generator in one list, so a voice-clone
 * setting sat beside 3D topology whatever was selected, and a value chosen for
 * one model applied to another that might not take it. Settings belong to a
 * model: pick the model, and these are its settings.
 */
function settingsRows(): Dialogs.DialogRow[] {
  const provider = selection.provider.id
  const model = selection.model.id
  const options = optionsForModel(provider, model)
  const general: Dialogs.DialogRow[] = [
    { label: "Theme", hint: settings.theme, value: "ui:theme" },
    { label: "Show thinking", hint: settings.thinking ? "on" : "off", value: "ui:thinking" },
    { label: "Mouse controls", hint: settings.mouse ? "on (Shift+drag selects)" : "off (terminal selection)", value: "ui:mouse" },
    { label: "Appearance", hint: settings.appearance + (settings.appearance === "system" ? " (" + (terminalLooksLight() ? "light" : "dark") + " here)" : ""), value: "ui:appearance" },
    { label: "Paste summary", hint: settings.pasteSummary ? "on - long pastes fold to [Pasted ~N lines]" : "off - pastes go in whole", value: "ui:pasteSummary" },
    { label: "Animations", hint: settings.animations ? "on" : "off - a still marker while working", value: "ui:animations" },
    { label: "Diff wrapping", hint: settings.diffWrap ? "on - long lines wrap" : "off - long lines are cut at the edge", value: "ui:diffWrap" },
    { label: "Enter while it works", hint: settings.enterWhileWorking === "now" ? "sends now - Ctrl+S queues for after" : "queues for after - Ctrl+S sends now", value: "ui:enterWhileWorking" },
    { label: "Model's plan", hint: settings.planOpen ? "every step above the prompt box" : "one line - the step it is on (click it to open)", value: "ui:planOpen" },
    { label: "Reasoning effort", hint: currentEffort() + (currentEffort() === "auto" && selection.model.defaultEffort ? " (" + selection.model.defaultEffort + ")" : ""), value: "ui:effort" },
    { label: "Approvals", hint: permissions.mode, value: "ui:approvals" },
    { label: "Agent profile", hint: agentName || "default", value: "ui:agents" },
  ]
  // Every generator's settings are reachable from here, whichever model is selected.
  for (const section of MEDIA_SECTIONS) {
    const count = selectionsOfKind(section.kind).length
    general.push({ label: section.label, hint: count + (count === 1 ? " model" : " models") + " - each keeps its own settings", value: "ui:media:" + section.kind })
  }
  general.push({ label: "Memory", hint: "what is remembered for this project", value: "ui:memory" })
  general.push({ label: "Model memory", hint: settings.modelMemory ? "on - the model can save and forget notes itself" : "off - only you add them (/memory)", value: "ui:modelMemory" })
  general.push({ label: "Error checks", hint: settings.diagnostics ? "on - after an edit the model is told the type and syntax errors in the file" : "off - edits are not checked", value: "ui:diagnostics" })
  general.push({ label: "Anonymous usage stats", hint: settings.usageStats ? "on - one \"app started\" a day: version, OS, terminal or web, random id" : "off - nothing is sent", value: "ui:usageStats" })
  general.push({ label: "Voice input", hint: voiceState().ready ? (settings.voiceHold ? "ready - hold space to talk" : "ready - /voice records") : "not set up - speak instead of typing", value: "ui:voice" })
  if (!options.length) {
    // Say why the list is empty - a chat model has no generation settings at
    // all, which is a different answer from a generator we send nothing to.
    const why =
      kindOf(selection.model) === "text"
        ? "a chat model has no generation settings - pick an image, voice or 3D model"
        : "nothing on this model's request can be changed from here"
    return [...general, { label: "  " + why, tone: "muted", inert: true }]
  }
  return [...general, ...options.map((option) => ({
    label: "  " + option.label,
    hint: labelOf(option, valueOf(media, provider, model, option.id), voices),
    value: option.id,
  }))]
}

/** One generator's settings, opened from Settings > Images / Audio / 3D models. */
function generatorRows(): Dialogs.DialogRow[] {
  const target = settingsTarget()
  const options = optionsForModel(target.provider, target.model)
  if (!options.length) return [{ label: "nothing on this model's request can be changed from here", tone: "muted", inert: true }]
  return options.map((option) => ({ label: option.label, hint: labelOf(option, valueOf(media, target.provider, target.model, option.id), voices), value: option.id }))
}

/** The models of one kind, to pick whose settings to change. */
function openGenerators(kind: MediaKind) {
  const section = MEDIA_SECTIONS.find((entry) => entry.kind === kind)!
  generatorKind = kind
  settingsFor = undefined
  const rows: Dialogs.DialogRow[] = selectionsOfKind(kind).map((entry) => {
    const changed = optionsForModel(entry.provider.id, entry.model.id).filter((option) => valueOf(media, entry.provider.id, entry.model.id, option.id) !== MEDIA_DEFAULT).length
    return { label: entry.provider.label + " " + entry.model.label, hint: (apiKey(entry.provider.id) ? "" : "not connected · ") + (changed ? changed + " changed" : "defaults"), value: entry.provider.id + "/" + entry.model.id }
  })
  dialog = Dialogs.open("generators", section.label, rows.length ? rows : [{ label: "no models of this kind yet", tone: "muted", inert: true }], {
    footer: "enter opens a model's settings · type to search · esc closes", size: "large", filterable: true,
  })
}

/** What is remembered for this project: add one, or forget one with two presses. */
async function openMemory() {
  const entries = await memory.list({ project: process.cwd() }).catch(() => [])
  dialog = Dialogs.open("memory", "Memory  ·  told to the model on every turn here", [
    { label: "+ Remember something…", hint: "/memory add ...", value: "ui:add" },
    ...(entries.length ? entries.map((entry) => ({ label: (entry.pinned ? "* " : "") + entry.content, hint: entry.scope === "user" ? "every project" : "this project", value: entry.id }))
      : [{ label: "nothing remembered yet", tone: "muted" as const, inert: true }]),
  ], { footer: "enter on a memory forgets it (twice) · esc closes", size: "large" })
  render()
}

/** The values one setting takes. Replaces the list rather than stacking on it. */
function openSettingValues(id: string) {
  const option = optionById(id)
  if (!option) return
  if (option.dynamic === "voices" && !voicesLoaded) void loadVoices()
  const current = valueOf(media, settingsTarget().provider, settingsTarget().model, option.id)
  const pool = option.dynamic === "voices"
    ? [{ id: MEDIA_DEFAULT, label: "account default" }, ...voices]
    : option.choices
  const rows: Dialogs.DialogRow[] = pool.map((choice) => ({
    label: choice.label,
    hint: choice.id === current ? "\u2713 set" : "",
    value: choice.id,
  }))
  if (option.dynamic === "voices" && !voicesLoaded) {
    rows.push({ label: "loading voices from your account\u2026", tone: "muted", inert: true })
  } else if (option.dynamic === "voices" && voicesNote) {
    rows.push({ label: voicesNote, tone: "muted", inert: true })
  }
  dialog = Dialogs.open("setting-value", option.label, rows, {
    footer: option.about,
    size: "large",
  })
  settingBeing = option.id
}
/**
 * Jump to the next or previous file header.
 *
 * A file header is a row with a value; everything under an expanded file is
 * inert. So "the next file" is simply the next row that can be selected at
 * all, which is what the arrow keys would eventually reach.
 */
function toFile(dialog: Dialogs.Dialog, direction: number): Dialogs.Dialog {
  const headers = dialog.rows
    .map((row, index) => (row.inert ? -1 : index))
    .filter((index) => index >= 0)
  if (!headers.length) return dialog
  const at = headers.findIndex((index) => index === dialog.index)
  const next = Math.max(0, Math.min(headers.length - 1, (at === -1 ? 0 : at) + direction))
  return { ...dialog, index: headers[next]!, armed: undefined }
}

/**
 * The model picker: favourites, then recent models, then everything by
 * section. Headings are rows the cursor skips. Read fresh from disk, so a
 * model starred in the browser shows here too.
 */
function modelPickerRows(): Dialogs.DialogRow[] {
  const current = selection.provider.id + "/" + selection.model.id
  const rows: Dialogs.DialogRow[] = []
  const have = new Set(connections().map((item) => item.id))
  const usable = (s: Selection) => Boolean(s.provider.local || s.provider.runtime || s.provider.cli || have.has(s.provider.id))
  // Chat models sit under their provider, as in the fork, so a row is the model's own name and not
  // "Refuseless DeepSeek V4.1 Flash 1017 Abliterated (free route)" cut short. Providers with a key come first.
  const all = pickerRows(selectionsByKind(), settings).map((row) => {
    const grouped = row.section === KIND_LABEL.text
    return { ...row, grouped, heading: grouped ? row.selection.provider.label + (usable(row.selection) ? "" : "  \u00b7 no key, /connect " + row.selection.provider.id) : row.section }
  })
  const ordered = [
    ...all.filter((row) => row.section === FAVOURITES || row.section === RECENT),
    ...all.filter((row) => row.grouped && usable(row.selection)),
    ...all.filter((row) => !row.grouped && row.section !== FAVOURITES && row.section !== RECENT),
    ...all.filter((row) => row.grouped && !usable(row.selection)),
  ]
  let section = ""
  for (const row of ordered) {
    if (row.heading !== section) {
      section = row.heading
      rows.push({ label: section, tone: "heading", inert: true })
    }
    const s = row.selection
    const id = s.provider.id + "/" + s.model.id
    rows.push({
      label: (row.favourite ? "\u2605 " : "  ") + (row.grouped ? "" : s.provider.label + " ") + s.model.label,
      value: id,
      hint: [id === current ? "current" : "", s.provider.runtime ? "runs here" : "", modelFacts(s)].filter(Boolean).join(" \u00b7 ") || undefined,
      search: id + " " + s.provider.label + " " + s.model.label,
      // Searching drops the provider headings, and "DeepSeek V4.1 Flash" is sold by three providers.
      ...(row.grouped ? { searchLabel: (row.favourite ? "★ " : "  ") + s.provider.label + " · " + s.model.label } : {}),
    })
  }
  return rows
}

/** A model in a few words for the picker: how much it holds, whether it sees, what a million tokens cost. */
function modelFacts(s: Selection): string {
  if (kindOf(s.model) !== "text") return ""
  const size = s.model.contextWindow
  const holds = size >= 1_000_000 ? Math.round(size / 100_000) / 10 + "M" : size >= 1000 ? Math.round(size / 1000) + "K" : ""
  const money = (n: number) => "$" + (n >= 10 ? Math.round(n) : Number(n.toFixed(n < 0.1 ? 3 : 2)))
  const price = s.model.price && s.model.price.input + s.model.price.output > 0 ? money(s.model.price.input) + "/" + money(s.model.price.output) : ""
  return [price, holds, s.model.capabilities?.input?.image ? "sees images" : ""].filter(Boolean).join(" \u00b7 ")
}

function openModelPicker(selectedValue = selection.provider.id + "/" + selection.model.id) {
  dialog = Dialogs.open("model-picker", "Choose model", modelPickerRows(), {
    size: "large",
    selectedValue,
    filterable: true,
    footer: "type to search · enter choose · ctrl+f favourite · $/M tokens in/out",
  })
}

/** /timeline: your messages, newest first; choosing one scrolls it to the top. */
function openTimeline() {
  const drawn = transcript.length > TRANSCRIPT_WINDOW ? transcript.slice(-TRANSCRIPT_WINDOW) : transcript
  const asked = drawn.map((entry, index) => ({ entry, index })).filter(({ entry }) => entry.kind === "user").reverse()
  if (!asked.length) { status = "nothing to jump to yet"; return }
  dialog = Dialogs.open("timeline", "Jump to a message", asked.map(({ entry, index }) => ({
    label: entry.text.replace(/\s+/g, " ").slice(0, 70),
    hint: entry.at ? sessions.clockTime(entry.at) : undefined,
    value: String(transcript.length - drawn.length + index),
  })), { size: "large", footer: "type to search · enter jumps there · esc closes", filterable: true })
}

/**
 * /search: every message in the conversation - yours and the answers - to
 * search as you type, each shown around where it matches; enter goes there.
 * The timeline lists only what you asked; an answer is often what you want
 * back.
 */
function openSearch(query = "") {
  const drawn = transcript.length > TRANSCRIPT_WINDOW ? transcript.slice(-TRANSCRIPT_WINDOW) : transcript
  const messages = drawn.map((entry, index) => ({ entry, index })).filter(({ entry }) => entry.kind === "user" || entry.kind === "agent")
  if (!messages.length) { status = "nothing to search yet"; return }
  dialog = Dialogs.open("search", "Search this conversation", messages.reverse().map(({ entry, index }) => ({
    label: entry.text.replace(/\s+/g, " ").slice(0, 90),
    hint: (entry.kind === "user" ? "you" : "goblin") + (entry.at ? " · " + sessions.clockTime(entry.at) : ""),
    value: String(transcript.length - drawn.length + index),
    search: entry.text,
    snippet: true,
  })), { size: "large", footer: "type to search · enter goes to it · esc closes", filterable: true })
  if (query) dialog = Dialogs.filter(dialog, query)
}

/** Stars or unstars a model; the change is written straight to the shared settings file. */
async function starModel(id: string) {
  try {
    const { favourite, favourites } = await toggleFavourite(id)
    settings = { ...settings, favourites }
    setModelLists(settings)
    status = (favourite ? "\u2605 favourite: " : "no longer a favourite: ") + id
  } catch (error) {
    status = "could not save the favourite: " + (error instanceof Error ? error.message : "unknown")
  }
}

/**
 * F2 and shift+F2: the next or previous recently used model, as in the fork. The order of Recent is left
 * alone while cycling - reordering on every press would bounce between the same two models.
 */
function cycleRecentModel(direction: 1 | -1) {
  if (streaming) { status = "the model can change once this turn ends"; return }
  const current = selection.provider.id + "/" + selection.model.id
  const recent = settings.recents.filter((id) => resolveSelection(id))
  if (recent.filter((id) => id !== current).length === 0) { status = "no other recent model yet - /model picks one"; return }
  const at = recent.indexOf(current)
  const next = resolveSelection(recent[(at + direction + recent.length) % recent.length]!)!
  selection = next
  resumeModelMissing = false
  key = apiKey(next.provider.id)
  status = next.provider.label + " " + next.model.label + "  (F2 for the next recent model)"
}

/** The model just switched to goes to the top of Recent. */
function rememberRecent() {
  const id = selection.provider.id + "/" + selection.model.id
  void markRecent(id).then((recents) => { settings = { ...settings, recents }; setModelLists(settings) })
}

function closeDialog() {
  settingsFor = undefined
  // Seen, whichever way it was closed: the next start sends (unless it was turned off).
  if (dialog?.kind === "usage-stats") void usageNoticeShown()
  if (dialog?.kind === "mcp-login" && mcpLogin) { mcpLogin.cancel(); mcpLogin = undefined }
  if (dialog?.kind === "codex-login" && codexLogin) {
    const login = codexLogin
    codexLogin = undefined
    void login.cancel()
  }
  if (dialog?.kind === "cursor-login" && cursorLogin) {
    const login = cursorLogin
    cursorLogin = undefined
    void login.cancel()
  }
  dialog = undefined
  settingBeing = undefined
}

/** Enter, whatever the dialog happens to be. */
async function chooseInDialog() {
  if (!dialog) return
  const row = Dialogs.selected(dialog)
  if (!row || !row.value) { render(); return }
  if (dialog.kind === "actions") {
    closeDialog()
    if (row.value.startsWith("leader:")) await LEADER_RUN[row.value.slice("leader:".length) as LeaderAction]()
    else await runQuick(row.value)
    render(); return
  }
  if (dialog.kind === "agents") {
    closeDialog()
    await chooseAgent(row.value === "ui:default-agent" ? undefined : row.value)
    render(); return
  }
  if (dialog.kind === "mcp" && row.value.startsWith("toggle:")) {
    const server = row.value.slice("toggle:".length)
    setMcpForSession(server, (session.mcpOff ?? []).includes(server))
    openMcp(row.value); render(); return
  }
  if (dialog.kind === "mcp") { openMcpLogin(row.value); render(); return }
  if (dialog.kind === "mcp-login-start") {
    if (row.value === "ui:cancel") { closeDialog(); render(); return }
    const view = Dialogs.open("mcp-login", "MCP sign-in · " + row.value, [{ label: "Discovering authorization server…", inert: true }], { size: "large" })
    dialog = view; render()
    try {
      const login = await mcp.login(row.value)
      if (dialog !== view) { login.cancel(); return }
      mcpLogin = login
      view.rows = [
        { label: "Copy sign-in URL", value: "copy" },
        { label: "Check sign-in / reconnect", value: "check" },
        { label: "Cancel waiting", value: "cancel" },
        { label: "Paste the URL in your browser and authorize there.", inert: true },
        { label: "Expires in five minutes. Completed grants need provider revoke.", inert: true },
      ]
      view.index = 0
    } catch (error) {
      if (dialog === view) view.rows = [{ label: error instanceof Error ? error.message : "MCP sign-in unavailable", inert: true }]
    }
    render(); return
  }
  if (dialog.kind === "mcp-login") {
    if (row.value === "copy" && mcpLogin) { await copyText(mcpLogin.url); status = "MCP sign-in URL copied; paste it in your browser" }
    if (row.value === "check") {
      const state = mcpLogin?.status()
      if (state === "complete") { closeDialog(); openMcp() }
      else status = state === "pending" || state === "exchanging" ? "Waiting for browser sign-in/token exchange" : "Sign-in failed, expired or cancelled; retry /mcp"
    }
    if (row.value === "cancel") closeDialog()
    render(); return
  }
  if (dialog.kind === "codex-account") {
    if (row.value === "refresh") openAccount(accountSource)
    if (row.value === "login" && accountSource === "codex") await openLogin()
    if (row.value === "login" && accountSource === "claude") {
      closeDialog()
      const handoff = cliHandoff("claude")
      dialog = Dialogs.open("cli-login", handoff.label + " sign-in handoff", [
        {label:"Copy official sign-in command",value:handoff.command},
        {label:handoff.command,inert:true}, {label:handoff.warning,inert:true},
        {label:"Run in your terminal; check afterward: " + handoff.statusCommand,inert:true},
      ], {size:"large",footer:"enter copies command · esc closes"})
    }
    if (row.value === "login" && accountSource === "cursor") { await copyText("https://cursor.com/dashboard"); status="Cursor Spending dashboard URL copied" }
    render(); return
  }
  if (dialog.kind === "cli-login") {
    if (row.value) await copyText(row.value)
    status = "Official sign-in command copied; run it in your own terminal"
    closeDialog()
    render()
    return
  }
  if (dialog.kind === "codex-login-start" || dialog.kind === "cursor-login-start") {
    if (row.value === "start") await beginLogin(dialog.kind === "cursor-login-start" ? "cursor" : "codex")
    if (row.value === "cancel") closeDialog()
    render(); return
  }
  if (dialog.kind === "cursor-login") {
    if (row.value === "open" && cursorLogin) {
      try { await openCursorLogin(cursorLogin.url); status = "Complete SDK sign-in in the browser, then check here" }
      catch { status = "Could not open official Cursor sign-in in the browser" }
    }
    if (row.value === "check") {
      const state = cursorLogin?.status()
      if (state === "pending") status = "Complete the browser sign-in first; this attempt is still pending"
      if (state === "complete") { closeDialog(); refreshConnected(); status = "Cursor SDK signed in; select /model cursor/default" }
      if (state !== "pending" && state !== "complete") status = "Sign-in failed, expired or cancelled; close and retry /login cursor"
    }
    if (row.value === "cancel") closeDialog()
    render(); return
  }
  if (dialog.kind === "codex-login") {
    if (row.value === "open" && codexLogin) {
      try { await openCodexLogin(codexLogin.url); status = "Complete sign-in in your browser, then check sign-in here" }
      catch { status = "Browser could not open; run codex login" }
    }
    if (row.value === "check") {
      if (codexLogin?.status() === "pending") status = "Complete the browser sign-in first; this attempt is still pending"
      else { closeDialog(); openAccount() }
    }
    if (row.value === "cancel") closeDialog()
    render(); return
  }
  if (dialog.kind === "codex-import") {
    if (row.value.startsWith("page:")) { await openImport(importFrom, row.value.slice(5)); return }
    confirmImport(importFrom, row.value, row.label)
    render(); return
  }
  if (dialog.kind === "local-pull") {
    const entry = LOCAL_CATALOG.find((item) => item.id === row.value)
    closeDialog()
    if (entry && isInstalled(entry)) status = entry.label + " is already installed; pick it under Local models"
    else if (entry) confirmLocalPull(entry)
    render(); return
  }
  if (dialog.kind === "local-pull-confirm") {
    const entry = LOCAL_CATALOG.find((item) => item.id === row.value)
    closeDialog()
    if (!entry) { status = "Download cancelled; nothing was fetched"; render(); return }
    status = "starting the download of " + entry.label + "…"
    void downloadModel(entry, { onProgress: (progress) => { status = progressText(progress); render() } })
      .then((file) => { transcript.push({ kind: "tool", state: "done", text: lastDownload()?.message ?? "downloaded " + file }); status = entry.label + " downloaded and verified" })
      .catch((error: unknown) => { transcript.push({ kind: "tool", state: "failed", text: error instanceof Error ? error.message : String(error) }); status = "download of " + entry.label + " stopped" })
      .finally(render)
    render(); return
  }
  if (dialog.kind === "share-confirm") {
    closeDialog()
    const auth = shareAuth
    shareAuth = undefined
    if (row.value !== "share" || !auth) { status = "not shared; nothing was uploaded"; render(); return }
    status = "uploading to GitHub…"
    render()
    try {
      session.messages = messages
      const before = session.share?.url
      session.share = await share(session, auth.token, auth.login)
      await saveSession()
      const url = session.share.url
      const copied = await copyText(url).then(() => true, () => false)
      transcript.push({ kind: "tool", state: "done", text: (before === url ? "updated the shared copy: " : "shared: ") + url + " (a secret gist as " + auth.login + "; /unshare deletes it)" })
      status = copied ? "link copied" : "shared; the link is above"
    } catch (error) {
      status = "could not share: " + (error instanceof Error ? error.message : String(error))
    }
    render(); return
  }
  if (dialog.kind === "codex-import-confirm") {
    const id = row.value
    closeDialog()
    if (id === "cancel") { status = "Import cancelled; no conversation copied"; render(); return }
    status = "Copying selected text conversation…"
    render()
    try {
      const result = await IMPORTERS[importFrom].copy(id, process.cwd(), selection.provider.id)
      await refreshSessionCache()
      // With nothing open there is nothing to keep in front of it, so the copy
      // opens - as it does in the browser. A conversation in progress stays put.
      const copy = transcript.length === 0 && !streaming ? await sessions.load(result.id) : undefined
      if (copy) { await restoreSession(copy); status = "Copied " + result.messages + " messages; this is the new copy" }
      else status = "Copied " + result.messages + " messages; use /resume to open the new copy"
    } catch { status = "Import failed; source and current conversation unchanged" }
    render(); return
  }
  if (dialog.kind === "attach") {
    closeDialog()
    if (row.value === "image") {
      await attachClipboardImage()
      return
    }
    applyComposer(insertText(composerState(), row.value === "file" ? "@" : "/"), true)
    refreshPalette()
    render()
    return
  }
  if (dialog.kind === "timeline" || dialog.kind === "search") {
    jumpTo = transcript[Number(row.value)]
    closeDialog(); render(); return
  }
  if (dialog.kind === "model-picker") {
    const next = resolveSelection(row.value)
    if (next) {
      if (streaming) { enqueue("/model " + row.value); status = "model switch queued until this turn ends" }
      else {
        selection = next; resumeModelMissing = false; key = apiKey(next.provider.id); status = next.provider.label + " " + next.model.label; rememberRecent()
        // As the fork does: a model with effort levels asks for one the first time it is chosen.
        // Any answer, "auto" included, is remembered for that model, so it asks once.
        if (effortLevels(next.model).length && !(row.value in settings.effortByModel)) { closeDialog(); openEffortPicker(); render(); return }
      }
    }
    closeDialog(); render(); return
  }

  if (dialog.kind === "diff") {
    // Opening a file rebuilds the rows in place rather than pushing a
    // second dialog, so escape still means "done reviewing".
    if (diffOpen.has(row.value)) diffOpen.delete(row.value)
    else diffOpen.add(row.value)
    if (lastChanges) dialog = Dialogs.withRows(dialog, diffRows(lastChanges))
    render()
    return
  }

  if (dialog.kind === "sessions") {
    const loaded = await sessions.load(row.value)
    if (!loaded) { status = "could not open that conversation"; closeDialog(); render(); return }
    await restoreSession(loaded)
    closeDialog()
    render()
    return
  }

  if (dialog.kind === "connect") {
    closeDialog()
    await runQuick("/connect " + row.value)
    return
  }

  if (dialog.kind === "disconnect") {
    // Two presses, like deleting a conversation. A key is not recoverable
    // from here - once it is gone the only way back is finding it again
    // wherever it came from - and one keystroke is not enough of a gap
    // between "which one is this?" and "that one is gone".
    if (dialog.armed !== row.value) {
      dialog = { ...dialog, armed: row.value }
      render()
      return
    }
    const gone = await disconnect(row.value)
    refreshConnected()
    status = gone ? "disconnected " + row.value : "no stored key for " + row.value
    closeDialog()
    render()
    return
  }

  // /help and /skills: zero-argument commands run or open their picker straight away;
  // skills and commands expecting an argument go into the prompt ready for typing.
  if (dialog.kind === "invoke") {
    closeDialog()
    const direct = new Set([
      "/status", "/usage", "/diff", "/clear", "/approvals", "/mode", "/settings",
      "/resume", "/jobs", "/timeline", "/fold", "/timestamps", "/thinking",
      "/undo", "/redo", "/version", "/upgrade", "/skills", "/editor", "/fork",
    ])
    if (row.value === "/model" || row.value === "/connect") {
      if (row.value === "/model") openModelPicker(); else openConnect()
      render(); return
    }
    if (direct.has(row.value)) {
      await runQuick(row.value)
      return
    }
    input = row.value + " "
    cursor = input.length
    refreshPalette()
    render()
    return
  }

  if (dialog.kind === "usage-stats") {
    if (row.value === "off") {
      settings = { ...settings, usageStats: false }
      void settingsStore.save(settings)
      status = "anonymous usage stats off - nothing will be sent"
    } else status = "anonymous usage stats on - /settings turns them off"
    closeDialog()
    render()
    return
  }

  if (dialog.kind === "approvals") {
    changePermissionMode(row.value as PermissionMode)
    closeDialog()
    render()
    return
  }

  if (dialog.kind === "plan") {
    closeDialog()
    if (row.value === "stay") {
      status = "still planning - say what to change"
      render()
      return
    }
    permissions.planning = false
    if (row.value === "stop") {
      status = "planning off"
      render()
      return
    }
    input = "Go ahead and carry out the plan."
    cursor = input.length
    render()
    void send()
    return
  }

  if (dialog.kind === "theme") {
    settings = { ...settings, theme: row.value }
    applyTheme(row.value)
    void settingsStore.save(settings)
    status = "theme: " + row.value
    closeDialog()
    render()
    return
  }

  if (dialog.kind === "effort") {
    settings = settingsStore.withModelEffort(settings, selection.provider.id + "/" + selection.model.id, row.value)
    void settingsStore.save(settings)
    status = "effort: " + row.value + (effortHint(selection.model, row.value) ? " - " + effortHint(selection.model, row.value) : "") + " · " + selection.model.label
    closeDialog()
    render()
    return
  }

  if (dialog.kind === "settings") {
    if (row.value.startsWith("ui:")) {
      const action = row.value.slice(3)
      if (action === "theme") openThemePicker()
      if (action === "effort") openEffortPicker()
      if (action === "approvals") openApprovalsPicker()
      if (action === "agents") openAgents()
      if (action.startsWith("media:")) openGenerators(action.slice(6) as MediaKind)
      if (action === "memory") void openMemory()
      if (action === "voice") openVoiceSetup()
      if (action === "thinking" || action === "mouse" || action === "pasteSummary" || action === "animations" || action === "diffWrap" || action === "planOpen" || action === "modelMemory" || action === "diagnostics" || action === "usageStats") {
        settings = { ...settings, [action]: !settings[action] }
        void settingsStore.save(settings)
        if (action === "mouse") applyMouse()
        openSettings(row.value)
      }
      if (action === "enterWhileWorking") {
        settings = { ...settings, enterWhileWorking: settings.enterWhileWorking === "now" ? "queue" : "now" }
        void settingsStore.save(settings)
        openSettings(row.value)
      }
      if (action === "appearance") {
        settings = { ...settings, appearance: APPEARANCES[(APPEARANCES.indexOf(settings.appearance) + 1) % APPEARANCES.length]! }
        void settingsStore.save(settings)
        applyLook()
        openSettings(row.value)
      }
      render(); return
    }
    openSettingValues(row.value)
    render()
    return
  }

  if (dialog.kind === "generators") {
    const chosen = selectionsOfKind(generatorKind).find((entry) => entry.provider.id + "/" + entry.model.id === row.value)
    if (chosen) { settingsFor = { provider: chosen.provider.id, model: chosen.model.id, label: chosen.provider.label + " " + chosen.model.label }; openSettings() }
    render()
    return
  }

  if (dialog.kind === "jobs") {
    if (row.value === "stop-all") { const count = stopAllJobs(process.cwd()); status = "stopped " + count + " job" + (count === 1 ? "" : "s"); await new Promise((resolve) => setTimeout(resolve, 300)); openJobs(); render(); return }
    if (row.value.startsWith("stop:")) {
      const id = row.value.slice(5)
      status = (await stopJob(id, process.cwd())).split(String.fromCharCode(10))[0] ?? ""
      openJobs(); render(); return
    }
    // The job's last output, in the conversation where it can be scrolled and copied. The model is not told.
    const job = listJobs(process.cwd()).find((each) => each.id === row.value)
    closeDialog()
    if (job) transcript.push({ kind: "tool", text: job.id + " · " + job.command + String.fromCharCode(10) + (redactSecrets(stripColour(jobTail(job.id, 40)), storedSecrets()) || "(no output)") })
    render(); return
  }

  if (dialog.kind === "voice") {
    if (row.value === "setup") { closeDialog(); setUpVoice(); return }
    if (row.value === "cancel") { cancelVoiceSetup(); closeDialog(); status = "stopping the download…"; render(); return }
    if (row.value === "record") { closeDialog(); await startListening(false); return }
    if (row.value === "hold") { settings = { ...settings, voiceHold: !settings.voiceHold }; void settingsStore.save(settings); if (settings.voiceHold) warmRecorder(); openVoiceSetup(); render(); return }
    if (row.value === "words") { await openVoiceWords(); return }
    if (row.value === "commas") {
      if (commaState().ready) { settings = { ...settings, voiceCommas: !settings.voiceCommas }; void settingsStore.save(settings); openVoiceSetup(); render(); return }
      closeDialog(); status = "voice: downloading the comma model…"; render()
      void prepareCommas({ onProgress: () => { const now = commaState().preparing; if (now) { status = "voice: downloading the comma model - " + Math.floor((now.received / now.total) * 100) + "% of " + COMMA_NEEDS.download; render() } } })
        .then(() => { status = "voice input now puts in missing commas" }, (error: unknown) => { status = "voice: " + (error instanceof Error ? error.message : "could not get the comma model") }).finally(render)
      return
    }
    if (row.value === "words-back") { openVoiceSetup(); render(); return }
    if (row.value === "word-add") { closeDialog(); applyComposer({ text: "/voice add ", cursor: 11 }, true); status = "type the word as it should be written, then enter"; render(); return }
    if (row.value?.startsWith("word:")) { await settingsStore.saveVocabulary({ remove: row.value.slice(5) }); await openVoiceWords(); return }
    if (row.value === "language") {
      settings = { ...settings, voiceLanguage: VOICE_LANGUAGES[(VOICE_LANGUAGES.indexOf(settings.voiceLanguage as (typeof VOICE_LANGUAGES)[number]) + 1) % VOICE_LANGUAGES.length]! }
      void settingsStore.save(settings); openVoiceSetup(); render(); return
    }
    closeDialog(); render(); return
  }

  if (dialog.kind === "memory") {
    if (row.value === "ui:add") { closeDialog(); input = "/memory add "; cursor = input.length; status = "type what to remember, then Enter"; render(); return }
    // Two presses, as deleting a conversation takes: the row says so in between.
    if (dialog.armed !== row.value) { dialog = { ...dialog, armed: row.value }; render(); return }
    await memory.remove(row.value)
    await openMemory()
    render()
    return
  }

  if (dialog.kind === "setting-value" && settingBeing) {
    media = withValue(media, settingsTarget().provider, settingsTarget().model, settingBeing, row.value)
    void saveMedia(media)
    const option = optionById(settingBeing)
    status = option ? option.label + ": " + labelOf(option, row.value, voices) : "saved"
    // Back to the list it came from, so several can be changed in a row.
    settingBeing = undefined
    openSettings()
    render()
    return
  }

  closeDialog()
  render()
}

/** ctrl+p in the conversation list: keep this one at the top, or let it go. */
async function pinInDialog() {
  if (!dialog || dialog.kind !== "sessions") return
  const row = Dialogs.selected(dialog)
  if (!row?.value) return
  const pinned = !row.label.includes("\u2605")
  await sessions.pin(row.value, pinned)
  if (row.value === session.id) { if (pinned) session.pinned = true; else delete session.pinned }
  await openSessions(row.value)
  status = pinned ? "pinned - it stays at the top of the list" : "unpinned"
  render()
}

/** ctrl+r in the conversation list: the name goes into the prompt to edit; Enter saves it. */
function renameInDialog() {
  if (!dialog || dialog.kind !== "sessions") return
  const row = Dialogs.selected(dialog)
  if (!row?.value) return
  const title = row.label.replace(/^[\u2022 ]+/, "").replace(/^\u2605 /, "")
  closeDialog()
  renaming = { id: row.value }
  input = title
  cursor = input.length
  status = "edit the name · enter saves · esc cancels"
  render()
}

/**
 * ctrl+d, which only means anything in the session list.
 *
 * Two presses, the way the original does it: the row says so in between.
 * A confirmation dialog stacked on a dialog is worse than what it guards.
 */
async function deleteInDialog() {
  if (!dialog || dialog.kind !== "sessions") { render(); return }
  const row = Dialogs.selected(dialog)
  if (!row || !row.value) { render(); return }

  if (dialog.armed !== row.value) {
    dialog = { ...dialog, armed: row.value }
    render()
    return
  }

  const gone = await sessions.remove(row.value)
  if (!gone) {
    status = "could not delete that conversation"
    dialog = { ...dialog, armed: undefined }
    render()
    return
  }
  // Deleting the one you are in leaves you somewhere real rather than in a
  // conversation whose file is gone.
  if (row.value === session.id) {
    session = sessions.create(selection.provider.id, selection.model.id)
    resumeModelMissing = false
    messages = []
    transcript = []
    edits.reset(); railChanges = []
  }
  await refreshSessionCache()
  const saved = await sessions.list(60)
  if (!saved.length) {
    status = "deleted - no conversations left"
    closeDialog()
    render()
    return
  }
  dialog = Dialogs.withRows(
    dialog,
    saved.map((entry) => ({
      label: (entry.id === session.id ? "\u2022 " : "  ") + (entry.pinned ? "\u2605 " : "") + entry.title,
      // The age tells apart conversations that share a title, as the web sidebar does.
      hint: (entry.id === session.id ? "open · " : "") + sessions.ago(entry.updated),
      value: entry.id,
    })),
  )
  status = "deleted"
  render()
}

/**
 * Idle compaction: once a turn ends, a timer is set for shortly before the
 * provider's cache would expire - only where compacting then saves real money
 * on the next message (core/idle-compact.ts decides, per model). Anything the
 * person does first cancels it; so does a draft in the box, since someone
 * typing is not away.
 */
/** When the turn now running began, for the working line. */
let workingSince = 0
let idleTimer: ReturnType<typeof setTimeout> | undefined
let idleCompacting = false
/** The conversation the timer was set for; a different one when it fires means the person moved on. */
let idleStamp = ""
const idleStampNow = () => session.id + ":" + messages.length
function cancelIdleCompact() {
  clearTimeout(idleTimer)
  idleTimer = undefined
}
function scheduleIdleCompact() {
  cancelIdleCompact()
  const due = idleCompaction({ messages, provider: selection.provider, model: selection.model, min: idleCompactMin() })
  if (!due) return
  idleStamp = idleStampNow()
  idleTimer = setTimeout(() => void runIdleCompact(), due.afterMs)
  // A pending compaction must not keep the app alive after quit.
  idleTimer.unref?.()
}
async function runIdleCompact() {
  idleTimer = undefined
  if (streaming || idleCompacting || dialog || pending || asking || secret || input.trim() || queued || idleStamp !== idleStampNow()) return
  // Decided again now: the model or the conversation may have changed since the timer was set.
  const due = idleCompaction({ messages, provider: selection.provider, model: selection.model, min: idleCompactMin() })
  if (!due) return
  idleCompacting = true
  const working = [...messages]
  const forSession = session.id
  let spent = spend
  try {
    for await (const event of compactConversation({
      provider: selection.provider, modelId: selection.model.id, apiKey: key ?? "", messages: working,
      contextWindow: selection.model.contextWindow, keepWindow: due.keepWindow, strict: true,
      archive: (replaced) => sessions.appendArchive(forSession, replaced),
    })) {
      if (event.type === "spend") spent = addSpend(spent, { input: event.input, output: event.output, ...(event.cached ? { cached: event.cached } : {}), dollars: costOf(event, selection.model.price) })
    }
    // The person came back while it ran, or opened another conversation: theirs stands.
    if (streaming || session.id !== forSession || input.trim()) return
    messages = working
    spend = spent
    historyArchived = true
    session.messages = messages
    session.spend = spend
    transcript.push({ kind: "tool", text: idleNote(due.saving) })
    void saveSession()
    render()
  } catch {
    // Unattended, so nothing is said and nothing is changed; the next turn simply costs what it costs.
  } finally {
    idleCompacting = false
  }
}

async function send() {
  cancelIdleCompact()
  // A message from the person starts the count of automatic follow-ups again.
  if (!waking) wakes = 0
  // Sent by the app for a background job that ended, not typed by the person: kept and drawn as a notice.
  const automatic = waking
  waking = false
  // The person's own answer to the model's question, not a new prompt.
  if (asking?.typing) {
    const typed = input.trim()
    if (!typed) return
    input = ""
    cursor = 0
    settleQuestion(asking, [typed])
    return
  }
  if (renaming) {
    const { id } = renaming
    const title = input.trim().slice(0, 80)
    renaming = undefined
    input = ""
    cursor = 0
    if (!title) { status = "not renamed"; await openSessions(id); render(); return }
    if (id === session.id) { session.title = title; await saveSession() }
    else await sessions.rename(id, title)
    await openSessions(id)
    status = "renamed to " + title
    render()
    return
  }
  if (secret) {
    const provider = secret.provider
    const typed = input
    // Cleared before the await, so a slow disk cannot leave it on screen.
    leaveSecret()
    try {
      await connect(provider, typed)
      // A models.dev provider joins the picker as soon as it has a key.
      activateCatalog(apiKey, provider)
      refreshConnected()
      // The key this terminal sends is read once at startup and on model
      // switches - storing one without re-reading it left every later prompt
      // answering "no key" for a provider that was just connected.
      if (provider === selection.provider.id) key = apiKey(provider)
      status = "connected " + provider + " - stored in " + storePath()
      // The model on show cannot answer (a first start opens on DeepSeek): move to the one that now can.
      const usable = key === undefined ? resolveSelection(provider) : undefined
      if (usable && kindOf(usable.model) === "text") {
        await runQuick("/model " + usable.provider.id + "/" + usable.model.id)
        status = "connected " + provider + " - now on " + selection.provider.label + " " + selection.model.label + (input.trim() ? ", enter sends your message" : "")
      }
    } catch (error) {
      status = error instanceof Error ? error.message : "could not store the key"
    }
    render()
    return
  }

  const text = normalizeCommand(input.trim())
  if (!text) return
  // Commands and skills used lead the / list next time, here and in the browser.
  for (const word of text.match(/(?:^|\s)\/[^\s/]+/g) ?? []) {
    if (isListedCommand(word.trim())) setRecentCommands(noteCommandUse(word.trim()))
  }
  // What was in the composer when this send began. Resolving an agent profile
  // awaits, and a queued prompt restores the newer draft while that runs - so
  // clearing afterwards must only take away the text being sent, never the
  // draft typed since.
  const sending = input
  const clearSent = () => {
    if (input === sending) { input = ""; cursor = 0 }
  }

  // A custom command or a skill reads like a command but is a message: its
  // text is what the model gets, and the line typed is what the transcript shows.
  // Asked before isCommand: a custom command in a subfolder ("/frontend/component") has a slash in its name
  // and would otherwise read as a path.
  const invoked = text.trim().startsWith("/") ? resolveInvocation(text, process.cwd()) : undefined

  if (streaming && (invoked || !isLiveCommand(text))) {
    const ahead = enqueue(text)
    applyComposer({ text: "", cursor: 0 }, true)
    palette = undefined
    status = ahead
      // The message itself shows in the conversation, marked as waiting; this says what else can be done with it.
      ? "queued behind " + ahead + " other" + (ahead === 1 ? "" : "s") + " · they send in order when this finishes"
      : "Ctrl+S sends it now"
    render()
    return
  }

  // `!command` runs it here, as you: no model, nothing asked, deny rules still apply.
  const typed = typedCommand(text)
  if (typed) {
    clearSent()
    palette = undefined
    history.push(text)
    const row: Entry = { kind: "tool", state: "running", text: "$ " + typed }
    transcript.push(row)
    status = "running " + typed.slice(0, 60) + " ... (yours, not the model's)"
    render()
    const run = await runTypedCommand(typed, process.cwd(), permissions)
    row.state = run.refused ? "failed" : "done"
    row.text = run.message?.display?.replace(/^! /, "$ ") ?? "$ " + typed + "\n" + run.output
    if (run.message) {
      messages.push(run.message)
      session.messages = messages
      void saveSession().then(refreshSessionCache)
      void refreshFileCache(true)
    }
    status = run.refused ? "not run: a deny rule in codegoblin.jsonc blocks it" : "ran " + typed.slice(0, 60) + " - the output is in the conversation for your next prompt"
    render()
    return
  }

  if (isCommand(text) && !invoked) {
    input = ""
    cursor = 0
    palette = undefined
    const result = runCommand(text)
    if (result.kind === "quit") return shutdown()
    if (result.kind === "clear") {
      agentName = undefined
      transcript = []
      hiddenEarlier = 0
      historyArchived = false
      messages = [SYSTEM]
      plan = []
      session = sessions.create(selection.provider.id, selection.model.id)
      resumeModelMissing = false
      permissions.reset()
      subagents.reset()
      edits.reset(); railChanges = []
      pastes = []
      pendingImages = new Map()
      imageCount = 0
      spend = { input: 0, output: 0 }
      overlay = undefined
      status = "new conversation"
      setHomeTip(pickTip())
    }
    // /help is a picker too. Printed, it was twenty-five lines that stayed in
    // the conversation for good; "/help <words>" opens it already narrowed.
    if (result.kind === "message" && /^\/help(?:\s|$)/.test(text.trim())) {
      const query = text.trim().slice(5).trim()
      dialog = Dialogs.open(
        "invoke",
        "Commands",
        COMMANDS.map((command) => ({ label: command.name, hint: command.description, value: command.name })),
        { footer: "type to search · enter runs or puts in prompt · esc closes", size: "large", filterable: true },
      )
      if (query) dialog = Dialogs.filter(dialog, query)
      render()
      return
    }
    if (result.kind === "message") transcript.push({ kind: "tool", text: result.text })
    // A mistyped command comes back to the prompt to be fixed, rather than gone with the note.
    if (result.kind === "message" && result.text.startsWith("unknown command") && !input) { input = text; cursor = text.length }
    if (result.kind === "agents") {
      if (!result.name) openAgents()
      else await chooseAgent(result.name === "default" ? undefined : result.name)
      render(); return
    }
    if (result.kind === "theme") {
      if (!result.name) { openThemePicker(); render(); return }
      settings = { ...settings, theme: result.name }
      applyTheme(result.name)
      void settingsStore.save(settings)
      status = "theme: " + result.name
    }
    if (result.kind === "effort") {
      if (!result.level) { openEffortPicker(); render(); return }
      // A level this model does not have is refused, never sent as its nearest neighbour.
      const problem = effortProblem(selection.model, selection.provider.label + " " + selection.model.label, result.level)
      if (problem) { status = problem; render(); return }
      settings = settingsStore.withModelEffort(settings, selection.provider.id + "/" + selection.model.id, result.level)
      void settingsStore.save(settings)
      status = "effort: " + result.level + (effortHint(selection.model, result.level) ? " - " + effortHint(selection.model, result.level) : "") + " · " + selection.model.label
    }
    if (result.kind === "settings") {
      if (!result.argument) { openSettings(); render(); return }
      const [id, ...parts] = result.argument.split(/\s+/)
      const value = parts.join(" ") || MEDIA_DEFAULT
      try {
        const option = requireMediaSetting(selection.provider.id, selection.model.id, id!, value)
        media = withValue(media, selection.provider.id, selection.model.id, option.id, value)
        await saveMedia(media)
        status = option.label + ": " + labelOf(option, value, voices)
      } catch (error) {
        status = error instanceof Error ? error.message : "Could not save setting"
      }
      render(); return
    }
    if (result.kind === "diff") { await openDiff(); render(); return }
    if (result.kind === "thinking") {
      settings = { ...settings, thinking: !settings.thinking }
      void settingsStore.save(settings)
      status = settings.thinking ? "showing the model's reasoning" : "hiding the model's reasoning"
    }
    if (result.kind === "rename") {
      session.title = result.title.slice(0, 80)
      void saveSession().then(refreshSessionCache)
      status = "renamed to " + session.title
      transcript.push({ kind: "tool", text: "renamed this conversation to " + session.title })
    }
    if (result.kind === "share") {
      if (!messages.some((message) => message.role === "user")) { status = "nothing to share yet - say something first"; render(); return }
      await confirmShare()
      return
    }
    if (result.kind === "unshare") {
      const shared = session.share
      if (!shared) { status = "this conversation is not shared"; render(); return }
      const token = githubToken()
      if (!token) { status = NO_GITHUB; render(); return }
      status = "deleting the shared gist…"
      render()
      try {
        const how = await unshare(shared, token)
        delete session.share
        await saveSession()
        transcript.push({ kind: "tool", state: "done", text: how === "deleted" ? "deleted the shared gist; " + shared.url + " no longer opens" : "the shared gist was already gone from GitHub; forgotten here too" })
        status = "unshared"
      } catch (error) {
        status = "could not unshare: " + (error instanceof Error ? error.message : String(error))
      }
      render(); return
    }
    if (result.kind === "export") {
      session.messages = messages
      try {
        const name = await exportSession(session, process.cwd(), Date.now(), result.path)
        status = "wrote " + name
      } catch (error) {
        status = "export failed: " + (error instanceof Error ? error.message.slice(0, 80) : "unknown")
      }
    }
    if (result.kind === "media") {
      await generate(result.media, result.line)
      return
    }
    if (result.kind === "memory") {
      try {
        if (result.action === "add") {
          const entry = await memory.add({ scope: "project", content: result.text!, project: process.cwd() })
          transcript.push({ kind: "tool", text: "remembered: " + entry.content })
          status = "remembered"
        } else if (result.action === "forget") {
          const gone = await memory.remove(result.text!)
          status = gone ? "forgotten" : "no memory with that id"
        } else if (result.action === "clear") {
          const count = await memory.clear()
          status = count ? "forgot " + count + (count === 1 ? " memory" : " memories") : "nothing to forget"
        } else {
          const entries = await memory.list({ project: process.cwd(), query: result.text })
          overlay = entries.length
            ? { title: result.text ? "memory matching " + result.text : "memory", rows: entries.map((entry) => [entry.id, (entry.pinned ? "* " : "") + entry.content] as [string, string]) }
            : { title: "memory", rows: [["", result.text ? "nothing matches" : "nothing remembered yet"]] }
        }
      } catch (error) {
        status = error instanceof Error ? error.message.slice(0, 90) : "memory failed"
      }
    }
    if (result.kind === "connect") {
      if (result.provider) {
        secret = { provider: result.provider }
        status = envVariable(result.provider) + " would also work, without storing anything"
      } else {
        const rows = connections().map(
          (item) =>
            [item.id, item.type + "  " + item.source + (item.hint ? "  " + item.hint : "")] as [string, string],
        )
        overlay = {
          title: "connected providers  (/connect <name> to add)",
          rows: rows.length ? rows : [["", "nothing connected yet"]],
        }
      }
    }
    if (result.kind === "disconnect") {
      if (!result.provider) {
        openDisconnect()
      } else {
        const gone = await disconnect(result.provider)
        refreshConnected()
        status = gone ? "disconnected " + result.provider : "no stored key for " + result.provider
      }
    }
    if (result.kind === "boost") {
      if (!result.text) {
        boost = !boost
        status = boost ? "boost on - each message asks the model to hand work to subagents" : "boost off"
        render()
        return
      }
      boostOnce = true
      input = result.text
      cursor = input.length
      render()
      void send()
      return
    }
    if (result.kind === "approvals") {
      openApprovalsPicker()
      render()
      return
    }
    if (result.kind === "plan") {
      if (!result.text) {
        permissions.planning = !permissions.planning
        status = permissions.planning ? "planning on - nothing changes until you agree a plan" : "planning off"
        render()
        return
      }
      // The request goes out as an ordinary message, with planning on.
      permissions.planning = true
      input = result.text
      cursor = input.length
      render()
      void send()
      return
    }
    if (result.kind === "skills") {
      // A picker, like every other list. Printed into the transcript it was
      // ninety lines that stayed in the conversation for good and pushed
      // everything else off the screen.
      const skills = listSkills(process.cwd())
      const commands = customCommands(process.cwd())
      if (!skills.length && !commands.length) {
        status = "no skills or custom commands yet - a skill is a folder with a SKILL.md in ~/.claude/skills"
      } else {
        const heading = (label: string): Dialogs.DialogRow => ({ label, tone: "heading", inert: true })
        dialog = Dialogs.open(
          "invoke",
          skills.length + " skills, " + commands.length + " custom commands",
          [
            ...(commands.length ? [heading("custom commands")] : []),
            ...[...commands]
              .sort((a, b) => a.name.localeCompare(b.name))
              .map((command) => ({ label: "/" + command.name, hint: command.scope + (command.description ? " - " + command.description : ""), value: "/" + command.name })),
            ...(skills.length ? [heading("skills")] : []),
            ...[...skills]
              .sort((a, b) => a.name.localeCompare(b.name))
              .map((skill) => ({
                label: "/" + skill.name,
                hint: skill.scope + (skill.modelInvocable ? "" : ", only you can start it") + (skill.userInvocable ? "" : ", only the model can start it"),
                value: "/" + skill.name,
              })),
          ],
          { footer: "type to search · enter puts it in the prompt · esc closes", size: "large", filterable: true },
        )
      }
    }
    if (result.kind === "mcp" && result.toggle) {
      if (!mcp.statuses().some((server) => server.name === result.toggle!.server)) status = "no MCP server called " + result.toggle.server + " - /mcp lists them"
      else setMcpForSession(result.toggle.server, result.toggle.on)
      render(); return
    }
    if (result.kind === "mcp") {
      openMcp()
    }
    if (result.kind === "browser") {
      if (!result.mode) { transcript.push({ kind: "tool", text: browserStatus(mcp) }); render(); return }
      status = result.mode === "off" ? "closing the browser..." : "starting the browser - the first time downloads it..."
      render()
      const line = await switchBrowser(mcp, result.mode)
      status = ""
      transcript.push({ kind: "tool", text: line })
      render(); return
    }
    // The terminal works in the folder it was started in, so worktrees and
    // branches are listed and made here, and opened by starting cgn there.
    if (result.kind === "editor") {
      openEditor()
      return
    }
    if (result.kind === "fold") {
      foldAnswers = !foldAnswers
      status = foldAnswers ? "answers folded to their first lines - /fold unfolds" : "answers shown in full"
      render(); return
    }
    if (result.kind === "jobs") {
      openJobs()
      render(); return
    }
    if (result.kind === "voice") {
      await voiceCommand(result.argument)
      render(); return
    }
    if (result.kind === "timestamps") {
      showTimes = !showTimes
      status = showTimes ? "showing when each message was written" : "timestamps hidden"
      render(); return
    }
    if (result.kind === "timeline") {
      openTimeline()
      render(); return
    }
    if (result.kind === "search") {
      openSearch(result.query)
      render(); return
    }
    if (result.kind === "project") {
      status = "the terminal works in the folder it started in - run cgn in another folder, or use /project in the web app"
      render(); return
    }
    if (result.kind === "worktree") {
      const { createWorktree, listWorktrees, repoRoot } = await import("../core/worktrees")
      if (!repoRoot(process.cwd())) { status = "this folder is not in a git repository"; render(); return }
      if (result.action === "new") {
        if (streaming) { status = "wait for the answer to finish first"; render(); return }
        try {
          const made = createWorktree(process.cwd(), result.name!)
          transcript.push({ kind: "tool", text: `made worktree ${result.name} on ${made.branch}: ${made.path}  - open it with: cgn "${made.path}"` })
          status = "worktree ready"
        } catch (error) { status = "worktree failed: " + (error instanceof Error ? error.message : "unknown") }
        render(); return
      }
      const trees = listWorktrees(process.cwd())
      overlay = { title: "Worktrees  (/worktree new <name> makes one)", rows: trees.map((tree) => [tree.main ? "main" : tree.ours ? "cg" : "other", (tree.branch ?? tree.head ?? "") + "  " + tree.path] as [string, string]) }
      render(); return
    }
    if (result.kind === "branch") {
      const { currentBranch, localBranches, repoRoot, switchBranch } = await import("../core/worktrees")
      if (!repoRoot(process.cwd())) { status = "this folder is not in a git repository"; render(); return }
      if (result.name) {
        if (streaming) { status = "wait for the answer to finish first"; render(); return }
        try { switchBranch(process.cwd(), result.name); status = "switched to " + result.name; void refreshFileCache(true); readHomeBranch() }
        catch (error) { status = "could not switch: " + (error instanceof Error ? error.message : "unknown") }
        render(); return
      }
      const here = currentBranch(process.cwd())
      overlay = { title: "Branches  (/branch <name> switches)", rows: localBranches(process.cwd()).map((branch) => [branch === here ? "current" : "", branch] as [string, string]) }
      render(); return
    }
    if (result.kind === "status") {
      const cli = selection.provider.cli ? await cliAuthStatus(selection.provider.id) : undefined
      const context = contextUsage()
      const approved = permissions.summary()
      const rows: [string, string][] = [
        ["model", selection.provider.label + " " + selection.model.label],
        ["session", session.title + "  (" + messages.length + " messages)"],
        ["id", session.id + "  (/resume " + session.id + " opens it again)"],
        ["context", formatContext(context)],
        [
          "spent",
          spend.input + spend.output > 0
            ? formatSpend(spend) + "  (" + formatInput(spend) + " in, " + spend.output.toLocaleString() + " out)"
            : "nothing yet",
        ],
        ["theme", settings.theme],
        ["agent", agentName || "default"],
        ["thinking", settings.thinking ? "shown" : "hidden"],
        [
          "effort",
          currentEffort() === "auto"
            ? "auto" + (selection.model.defaultEffort ? " (= " + selection.model.defaultEffort + " on this model)" : "")
            : currentEffort() + (effortFor(selection.model, currentEffort()) ? "" : "  (not sent - not one of this model's levels)"),
        ],
        ["approved", approved.length ? approved.join(", ") : "nothing yet"],
        ...(permissions.refusedSummary().length ? [["never", permissions.refusedSummary().join(", ")] as [string, string]] : []),
        ["formatter", formatterStatus(process.cwd())],
        ["checkpoints", checkpointStatus()],
        ["undo", edits.canUndo() ? "available" : "nothing to take back"],
        ["working in", process.cwd()],
        ["usage stats", usageStatusLine(settings.usageStats)],
      ]
      overlay = { title: "status", rows }
      if (cli) rows.push(["CLI", cli.detail])
    }
    // /usage is the spend readout, not session config: tokens, cost and
    // context on their own, the way the [Usage] button shows them.
    if (result.kind === "usage") {
      openUsage()
    }
    if (result.kind === "account") { openAccount(result.source); render(); return }
    if (result.kind === "login") { openLogin(result.source); render(); return }
    if (result.kind === "cli-login") {
      const handoff = cliHandoff(result.source)
      dialog = Dialogs.open("cli-login", handoff.label + " sign-in handoff", [
        { label: "Copy official sign-in command", value: handoff.command },
        { label: handoff.command, inert: true },
        { label: "Completing sign-in can change the shared CLI account", inert: true },
        { label: "Run in your terminal; official CLI opens the browser", inert: true },
        { label: "CG-Next does not read or copy passwords/tokens", inert: true },
        { label: "Check afterward: " + handoff.statusCommand, inert: true },
        { label: "Closing does not cancel an externally started login", inert: true },
      ])
      render(); return
    }
    if (result.kind === "import") {
      if (kindOf(selection.model) !== "text") { status = "Select a text model before importing"; render(); return }
      if (result.id) {
        confirmImport(result.source, result.id, "Selected " + IMPORTERS[result.source].label + " conversation")
        render(); return
      }
      await openImport(result.source); return
    }
    if (result.kind === "balance") {
      openUsage(result.provider || selection.provider.id, true)
    }
    if (result.kind === "copy" && result.what === "last") {
      const answer = sessions.lastAnswer(messages)
      if (!answer) status = "nothing to copy yet - no answer in this conversation"
      else {
        try { await copyText(answer); status = "copied the last answer (" + answer.length + " characters)" }
        catch { status = "could not reach the clipboard" }
      }
      render(); return
    }
    if (result.kind === "copy") {
      if (!messages.some((message) => message.role === "user")) { status = "nothing to copy yet - say something first"; render(); return }
      const text = await sessionMarkdown({ ...session, messages }, Date.now())
      try { await copyText(text); status = "copied the whole conversation (" + text.length.toLocaleString("en-US") + " characters); /copy last copies just the latest answer" }
      catch { status = "could not reach the clipboard - /export saves it to a file instead" }
      render(); return
    }
    if (result.kind === "fork") {
      if (messages.filter((message) => message.role !== "system").length === 0) { status = "nothing to fork yet - say something first"; render(); return }
      session.messages = messages
      session.spend = spend
      await saveSession()
      try {
        const copy = await sessions.fork(session)
        session = copy
        messages = copy.messages
        spend = { input: 0, output: 0 }
        edits.reset(); railChanges = []
        await refreshSessionCache()
        transcript.push({ kind: "tool", text: "forked: you are now in a copy of this conversation; the original is unchanged (/resume to go back)" })
        status = "now in " + copy.title
      } catch { status = "could not fork this conversation" }
      render(); return
    }
    if (result.kind === "local" && /^pull\b/.test(result.argument)) {
      const named = LOCAL_CATALOG.find((entry) => entry.id === result.argument.split(/\s+/)[1])
      if (named) confirmLocalPull(named)
      else openLocalPull()
      render(); return
    }
    if (result.kind === "local") {
      const text = await localCommand(result.argument, selection.provider.id + "/" + selection.model.id)
      transcript.push({ kind: "tool", text })
      // A tools or context choice changes the model's label and window.
      if (selection.provider.runtime) selection = resolveSelection(selection.provider.id + "/" + selection.model.id) ?? selection
      status = result.argument ? text.split("\n")[0]!.slice(0, 90) : "local runtime"
    }
    if (result.kind === "undo" || result.kind === "redo") {
      const forward = result.kind === "redo"
      try {
        const checkpoint = forward ? await edits.redo(process.cwd()) : await edits.undo(process.cwd())
        void refreshRailChanges().then(() => render())
        status = checkpoint
          ? (forward ? "redid " : "undid ") + describeCheckpoint(checkpoint)
          : nothingToDo(edits, forward)
        // Saved straight away, so a restart does not undo the same turn twice.
        if (checkpoint && messages.some((message) => message.role === "user")) {
          session.review = edits.reviewState(process.cwd())
          void saveSession()
        }
      } catch (error) {
        status = "undo failed: " + (error instanceof Error ? error.message.slice(0, 90) : "unknown")
      }
    }
    if (result.kind === "provider") {
      const next = resolveSelection(result.id)
      if (next) {
        selection = next
        resumeModelMissing = false
        key = apiKey(selection.provider.id)
        status = selection.provider.label + " " + selection.model.label
        rememberRecent()
      }
    }
    if (result.kind === "favourite") {
      const target = result.id ? resolveSelection(result.id) : selection
      if (!target) { status = "no such model: " + result.id + " - /favourite lists them"; render(); return }
      await starModel(target.provider.id + "/" + target.model.id)
      render(); return
    }
    if (result.kind === "compact") {
      const window = selection.model.contextWindow
      // Kept word for word: about the last 30K tokens (a quarter of idleKeepWindow), as the web app's /compact keeps -
      // a quarter of the whole window left 250K tokens of a 1M model's conversation as it was, saving little.
      const keepWindow = idleKeepWindow(window)
      const plan = planCompaction(messages, keepWindow)
      // Says why: the most recent part is always kept word for word, so a short conversation has nothing older to
      // summarise.
      if (window <= 0) status = "context window unavailable; history unchanged (CLI transport compaction remains automatic)"
      else if (!plan.summarise.length) status = "nothing to compact yet - the whole conversation still fits in the recent part that is kept as it is"
      else {
        // The model writes the summary, as it does when the window fills; a
        // list of the first words of each prompt was all /compact used to
        // leave. Every replaced message goes to the archive first.
        status = "compacting..."
        render()
        try {
          for await (const event of compactConversation({
            provider: selection.provider, modelId: selection.model.id, apiKey: key ?? "", messages, contextWindow: window, keepWindow,
            archive: (replaced) => sessions.appendArchive(session.id, replaced),
          })) {
            if (event.type === "spend") spend = addSpend(spend, { input: event.input, output: event.output, ...(event.cached ? { cached: event.cached } : {}), dollars: costOf(event, selection.model.price) })
          }
          historyArchived = true
          session.messages = messages
          session.spend = spend
          void saveSession()
          status = "compacted to " + messages.length + " messages"
        } catch (error) {
          status = "could not compact: " + (error instanceof Error ? error.message : "unknown") + " - history unchanged"
        }
      }
    }
    if (result.kind === "resume") {
      await refreshSessionCache()
      // No id opens the picker, which is also the only place a conversation
      // can be deleted. Printing a list of ids to copy was never the plan.
      if (!result.id) {
        await openSessions()
        render()
        return
      } else {
        const loaded = await sessions.load(result.id)
        if (!loaded) status = "no such conversation: " + result.id
        else {
          await restoreSession(loaded)
        }
      }
    }
    render()
    return
  }

  // A generation model has no chat endpoint, so a plain prompt belongs to it
  // rather than to a conversation. Picking one and typing is how you make a
  // picture without remembering a command.
  if (resumeModelMissing) {
    status = "choose /model to continue"
    render()
    return
  }
  let profile: ReturnType<typeof selectedAgent>
  try {
    profile = selectedAgent(agentName, process.cwd())
    selection = await agentSelection(profile, selection)
    key = apiKey(selection.provider.id)
  } catch (error) {
    status = error instanceof Error ? error.message : "Agent unavailable; choose /agents default"
    transcript.push({ kind: "tool", state: "failed", text: status })
    render(); return
  }
  const selectedKind = kindOf(selection.model)
  if (selectedKind !== "text") {
    clearSent()
    palette = undefined
    history.push(text)
    historyIndex = -1
    await generate(selectedKind, text)
    return
  }

  // Says how to fix it, not only what is wrong - and in the transcript, not
  // only the status bar, where the next status replaced it before it was read.
  if (key === undefined) {
    const missing =
      "No key for " + selection.provider.label + " - add one with /connect " + selection.provider.id +
      " (stored in " + storePath() + "), or set " + envVariable(selection.provider.id) + " and resend."
    status = "no key for " + selection.provider.label + " - /connect " + selection.provider.id + " to add one"
    transcript.push({ kind: "tool", state: "failed", text: missing })
    // Nothing connected at all: the list to choose from, with the message kept in the box.
    if (!connections().length) openConnect()
    render()
    return
  }

  clearSent()
  palette = undefined
  scroll = 0
  if (!automatic) history.push(text)
  historyIndex = -1
  session.provider = selection.provider.id
  session.model = selection.model.id
  session.agent = profile?.name
  // The model a message was sent to is the one the app opens on next time.
  if (settings.recents[0] !== selection.provider.id + "/" + selection.model.id) rememberRecent()
  // Mentions are read here rather than in the agent so the stored message
  // carries the files with it: a resumed conversation keeps its context.
  // What was folded away goes back before anything sees it.
  // "@explore <task>" hands the task to that agent, with subagents on for this message.
  const delegated = invoked ? undefined : agentMention(unfoldPastes(text), process.cwd())
  if (delegated) boostOnce = true
  const whole = invoked ? invoked.content : delegated ? delegated.content : unfoldPastes(text) + (boost || boostOnce ? BOOST_NOTE : "")
  const mentioned = await expandMentions(whole, process.cwd())
  const seeing = acceptsImages(selection)
  // The pictures whose "[Image #N]" is still in what was sent; a deleted token left its picture out.
  const placed = imagesIn(text)
  for (const token of [...text.matchAll(INLINE_TOKEN)].map((match) => match[0])) pendingImages.delete(token)
  const images = [...mentioned.images, ...placed]
  messages.push(
    automatic
      ? { role: "user", content: text, display: wakeDisplay(text), automatic: true, at: Date.now() }
      : mentioned.files.length || whole !== text || images.length
      ? { role: "user", content: mentioned.content, display: text, images, at: Date.now() }
      : { role: "user", content: text, at: Date.now() },
  )
  transcript.push(automatic ? { kind: "tool", state: "done", text: wakeDisplay(text) } : { kind: "user", text, at: Date.now() })
  if (mentioned.files.length) transcript.push({ kind: "tool", text: "attached " + mentioned.files.join(", ") })
  // Attaching a picture to a model that cannot see one is a mistake worth
  // catching here, where the model is named, rather than leaving it to be
  // inferred from an answer that does not mention the image.
  if (images.length && !seeing) {
    transcript.push({
      kind: "tool",
      text: selection.model.label + " cannot see images - pick a vision model to send " +
        images.map((image) => image.name).join(", "),
    })
  }
  streaming = true
  status = ""
  startSpinner()
  render()

  let current: Entry | undefined
  /**
   * This step's reasoning and answer - one model response, up to a tool call.
   * Some providers send a sliver of reasoning in the middle of the answer;
   * it joins the step's reasoning, and the answer carries on where it was.
   * Opening a new block for each switch split one answer into two that read
   * as the reply being sent twice.
   */
  let stepThinking: Entry | undefined
  let stepAnswer: Entry | undefined
  turn = new AbortController()
  const turnStarted = Date.now()
  workingSince = turnStarted
  // The user message is already pushed; everything from it on is this turn's.
  const turnFrom = Math.max(0, messages.length - 1)
  // Every stop path must wake consent, not only the Ctrl+S interrupt path.
  turn.signal.addEventListener("abort", cancelPending, { once: true })
  // Everything this turn writes is captured under one checkpoint, so /undo
  // takes back the whole answer rather than its last file.
  edits.begin(text)
  /**
   * The turn so far, on disk. A conversation used to be saved only when a turn ended, so a terminal closed,
   * a crash or a power cut part way through a long turn lost the prompt and every step - while the files it
   * had changed stayed changed, with no record of what was done or why. Saved as the prompt is sent, then
   * after each finished step, no oftener than every two seconds.
   */
  let settle!: () => void
  turnSettled = new Promise<void>((resolve) => { settle = resolve })
  let progressSavedAt = 0
  let progressLater: ReturnType<typeof setTimeout> | undefined
  const saveProgress = (force = false) => {
    const wait = 2000 - (Date.now() - progressSavedAt)
    // Too soon after the last: saved when the two seconds are up, not dropped - the step that just finished
    // may be the last thing to happen before the window is closed.
    if (!force && wait > 0) { progressLater ??= setTimeout(() => { progressLater = undefined; if (streaming) saveProgress(true) }, wait); return }
    clearTimeout(progressLater)
    progressLater = undefined
    progressSavedAt = Date.now()
    session.messages = messages
    session.spend = spend
    void saveSession()
  }
  saveProgress(true)
  try {
    // Servers still starting get a moment, so a first message can use their tools.
    const starting = mcp.connecting()
    if (starting.length) {
      status = "waiting for MCP servers: " + starting.join(", ")
      render()
    }
    await mcp.settled(10_000)
    if (starting.length) status = ""
    /** A note about the provider (busy, or silent) is on the status line; anything that arrives takes it off. */
    let providerNote = false
    for await (const event of runAgent({
      provider: selection.provider,
      modelId: selection.model.id,
      apiKey: key,
      messages,
      root: process.cwd(),
      contextWindow: selection.model.contextWindow,
      images: seeing,
      permissions,
      history: edits,
      // Compaction archives what it replaces, so /export still has every word.
      archive: sessions.appendArchive.bind(null, session.id),
      extraTools: withoutServers(mcp, session.mcpOff ?? []),
      askUser,
      // Always offered, unless an agent profile limits the tools - or while subagents started before are still out.
      subagents: !profile?.tools || subagents.running().length ? subagents : undefined,
      tools: profile?.tools,
      // The profile's model override already changed `selection`, so this is
      // the target model's own saved effort, never the parent model's.
      effort: effortFor(selection.model, currentEffort()),
      signal: turn.signal,
      onToolOutput: showToolOutput,
      // Sent now while it ran (Ctrl+S): shown where the model took them, and its answer goes under them.
      interjections: () => {
        const taken = steered.splice(0)
        for (const each of taken) {
          for (const token of [...each.text.matchAll(INLINE_TOKEN)].map((match) => match[0])) pendingImages.delete(token)
          transcript.push({ kind: "user", text: each.text, at: Date.now() })
        }
        if (taken.length) { current = undefined; stepThinking = undefined; stepAnswer = undefined }
        return taken.map((each) => each.message)
      },
      memory: await memory.recall({ project: process.cwd(), session: session.id }),
      memoryTool: settings.modelMemory,
      diagnostics: settings.diagnostics,
      instructions: [profile ? "Active agent: " + profile.name + "\n" + profile.prompt : undefined, skillIndex(listSkills(process.cwd())), withoutServers(mcp, session.mcpOff ?? []).notice()].filter(Boolean).join(String.fromCharCode(10, 10)) || undefined,
    })) {
      session.activity ??= normaliseActivity(undefined)
      recordActivity(session.activity, event)
      // Silence from the provider, said as that: a spinner alone looks the same whether a model is thinking
      // or the provider has stopped answering.
      if (event.type === "quiet") {
        status = selection.provider.local
          ? "no output from the local model for " + ago(event.ms) + " - reading a long prompt on the CPU can take minutes. Esc stops"
          : "no reply from " + selection.provider.label + " for " + ago(event.ms) + " - it may be busy, or thinking without showing it. Esc stops; it is given up on after 5m"
        providerNote = true
        render()
        continue
      }
      if (providerNote && event.type !== "retry") { status = ""; providerNote = false }
      if (event.type === "thinking") {
        if (!stepThinking) {
          stepThinking = { kind: "thinking", text: "", started: Date.now() }
          // Reasoning that only starts once the answer has: it still goes above the answer.
          const at = stepAnswer ? transcript.indexOf(stepAnswer) : -1
          if (at >= 0) transcript.splice(at, 0, stepThinking)
          else transcript.push(stepThinking)
        }
        stepThinking.text += event.delta
        stepThinking.last = Date.now()
        current = stepAnswer ?? stepThinking
      }
      if (event.type === "text") {
        if (!stepAnswer) {
          stepAnswer = { kind: "agent", text: "", by: selection.provider.label.toLowerCase(), at: Date.now() }
          transcript.push(stepAnswer)
        }
        stepAnswer.text += event.delta
        current = stepAnswer
      }
      if (event.type === "interjected") { status = ""; render() }
      if (event.type === "tool_start") {
        current = undefined
        stepThinking = undefined
        stepAnswer = undefined
        callArgs.set(event.id, event.args)
        // Summarised as approvals are, so an edit's row names its file before the cut.
        transcript.push({ kind: "tool", call: event.id, text: toolLabel(event.name) + " " + askedFor(event.name, event.args).replace(/\s+/g, " ").slice(0, 60), state: "running", startedAt: Date.now(), tool: { name: event.name, args: event.args } })
      }
      if (event.type === "spend") {
        spend = addSpend(spend, {
          input: event.input,
          output: event.output,
          ...(event.cached ? { cached: event.cached } : {}),
          dollars: costOf(event, selection.model.price),
        })
      }
      if (event.type === "plan") {
        plan = event.todos
      }
      if (event.type === "retry") {
        status = selection.provider.label + " " + (event.reason === "no connection" ? "could not be reached" : event.reason === "no reply" ? "never answered" : "is busy (" + event.reason + ")") + " - trying again in " + Math.round(event.waitMs / 1000) + "s (" + event.attempt + " of " + event.of + ")"
        providerNote = true
        render()
        continue
      }
      if (event.type === "compacted") {
        historyArchived = true
        transcript.push({ kind: "tool", text: "compacted context: " + event.before + " -> " + event.after + " messages" })
      }
      if (event.type === "runtime") {
        if (event.state === "loading") status = "loading " + event.model + " into llama.cpp..."
        else transcript.push({ kind: "tool", text: `local model ${event.model} loaded in ${((event.ms ?? 0) / 1000).toFixed(1)} s${event.gpu ? " on the GPU" : " on the CPU"}` })
      }
      // The loop ran out of turns while the model was still calling tools, so
      // whatever is above is unfinished. It used to end exactly like a
      // finished answer, which made a half-done turn impossible to spot.
      if (event.type === "limit") {
        current = undefined
        transcript.push({
          kind: "tool",
          text: "stopped after " + event.turns + " tool turns - the answer may be unfinished, ask it to continue",
        })
        status = "hit the turn limit"
      }
      if (event.type === "output_limit") {
        current = undefined
        transcript.push({ kind: "tool", text: "The model reached its output-token limit. The answer is unfinished; ask it to continue or increase the server's output budget." })
        status = "hit the output limit"
      }
      // An autonomy checkpoint fired: the turn paused to ask whether it may
      // keep going. Either way the transcript says what happened, because a
      // turn that stopped here is unfinished work, not a finished answer.
      if (event.type === "checkpoint") {
        const why = event.spent !== undefined ? formatSpend({ input: 0, output: 0, dollars: event.spent }) + " spent on this prompt" : event.toolCalls + " tool calls"
        transcript.push({
          kind: "tool",
          text: "paused at the autonomy checkpoint (" + why + ") - " +
            (event.stopped ? "stopped; ask it to continue" : "continuing"),
        })
        if (event.stopped) status = "stopped at the autonomy checkpoint"
      }
      // Found by call id rather than by being last: several tools can be open
      // at once now, so "the most recent row" is no longer the right one.
      const rowFor = (id: string) =>
        [...transcript].reverse().find((entry) => entry.kind === "tool" && entry.call === id)

      if (event.type === "tool_denied") {
        const row = rowFor(event.id)
        // Whose decision it was: a rule, plan mode, or you. It said "refused"
        // for all three, so a command a rule stopped read as one you declined.
        if (row) {
          row.text += "  (" + refusalLabel(event) + ")"
          row.state = "failed"
        }
      }
      if (event.type === "tool_end") {
        saveProgress()
        // The side panel's changed-files list follows what the tools do.
        void refreshRailChanges().then(() => render())
        const row = rowFor(event.id)
        if (row) {
          if (row.state !== "failed") row.state = /^(error|stopped)/.test(event.result) ? "failed" : "done"
          const shown = toolDetail(event.name, callArgs.get(event.id) ?? "", event.result)
          callArgs.delete(event.id)
          row.live = undefined
          if (row.tool) row.tool.result = event.result.length > OPEN_KEEP ? event.result.slice(0, OPEN_KEEP / 2) + String.fromCharCode(10) + "\u2026 the middle is not kept here \u2026" + String.fromCharCode(10) + event.result.slice(-OPEN_KEEP / 2) : event.result
          if (shown.summary) row.text += "  ->  " + shown.summary
          if (shown.lines.length) row.detail = shown.lines
        }
      }
      if (event.type === "text" || event.type === "thinking") renderSoon((stepAnswer?.text.length ?? 0) > 50_000)
      else render()
    }
  } catch (error) {
    // Stopping is not a failure, and the runtime word for it is not one
    // anybody asked to read.
    status = turn?.signal.aborted
      ? "stopped"
      : error instanceof Error
        ? error.message.slice(0, 120)
        : "request failed"
    // A failed request is part of the conversation, not only the status bar,
    // where the next status replaced it. Seen with a real provider: "Insufficient
    // Balance" showed for a moment and then a message simply had no answer.
    if (!turn?.signal.aborted) {
      transcript.push({ kind: "tool", state: "failed", text: error instanceof Error ? error.message.slice(0, 400) : "request failed" })
    }
  } finally {
    if (turn?.signal.aborted && !messages.at(-1)?.stopped) messages.push({ role: "assistant", content: "", stopped: true })
    if (messages.at(-1)?.stopped) transcript.push({ kind: "tool", text: "stopped", state: "failed" })
    else transcript.push({ kind: "worked", text: "worked for " + sessions.workedFor(Date.now() - turnStarted) + " · " + selection.provider.label + " " + selection.model.label })
    streaming = false
    stopSpinner()
    turn = undefined
    edits.commit(process.cwd())
    sessions.stampNew(messages, turnFrom)
    session.messages = messages
    session.spend = spend
    session.review = edits.reviewState(process.cwd())
    session.activity = normaliseActivity(session.activity, true)
    // A finished plan stays for the answer that finished it, then goes.
    if (planDone(plan)) { plan = []; if (session.activity) session.activity.plan = [] }
    const finalSave = saveSession()
    void finalSave.then(refreshSessionCache)
    // Quitting waits for this: it used to exit while the stopped turn was still being saved.
    void finalSave.finally(settle)
    void refreshFileCache(true)
    scheduleIdleCompact()
    // A job that ended while this answer was being written, and that the model was not told about.
    setTimeout(wakeForEndedJobs, 600)

    boostOnce = false

    // A planned answer ends with the choice of what happens next, so agreeing
    // to a plan is one keystroke rather than a sentence.
    const answered = messages.at(-1)
    if (permissions.planning && !queued && status !== "stopped" && answered?.role === "assistant" && answered.content.trim()) {
      openPlanPicker()
    }

    // Sent now but not taken before the answer ended (or was stopped): they go next, as messages of their own.
    if (steered.length) {
      const waiting = [...steered.splice(0).map((each) => each.text), ...(queued ? [queued] : []), ...queuedMore]
      queued = waiting.shift()
      queuedMore = waiting
    }
    // Anything typed mid-turn goes now, without a keystroke to remind it.
    if (queued) {
      void sendQueued()
      return
    }
    render()
  }
}

function shutdown() {
  stopAllJobs()
  stopRecorder()
  stopVoice()
  turn?.abort()
  subagents.stopAll()
  out.write("[0m" + ansi.pasteOff + "\x1b[?1002l\x1b[?1006l" + ansi.releaseMouse + ansi.showCursor + ansi.wrapOn + ansi.mainScreen)
  // MCP servers started as child processes go with the app, but one that will
  // not close is not allowed to keep the terminal waiting. A turn stopped by quitting is saved first, with
  // what it had written so far: the app used to exit while that save was still under way.
  void Promise.race([Promise.all([mcp.close(), codexLogin?.cancel(), cursorLogin?.cancel(), turnSettled]), new Promise((done) => setTimeout(done, 3500))]).finally(() => process.exit(0))
}
/** Settles once the running turn has wound down and been saved. */
let turnSettled: Promise<void> | undefined

async function restoreSession(loaded: sessions.Session) {
  const requested = loaded.model ? loaded.provider + "/" + loaded.model : loaded.provider
  const restored = await resolveStartupModel(requested)
  session = loaded
  agentName = loaded.agent
  spend = loaded.spend ?? { input: 0, output: 0 }
  messages = loaded.messages
  // Picture numbers carry on from the conversation's last, so "Image #2" still means one picture in it.
  pendingImages = new Map()
  imageCount = Math.max(0, ...messages.flatMap((message) => (message.images ?? []).map((image) => Number(/^Image #(\d+)$/.exec(image.name)?.[1] ?? 0))))
  // The model keeps the whole conversation; the screen draws its recent end.
  const shown = sessions.displayWindow(messages)
  transcript = fromMessages(shown.messages)
  hiddenEarlier = shown.hidden
  historyArchived = await sessions.hasArchive(loaded.id)
  scroll = 0
  edits.reset(); railChanges = []
  edits.restoreReview(process.cwd(), loaded.review)
  void refreshRailChanges().then(() => render())
  session.activity = normaliseActivity(loaded.activity, true)
  plan = planDone(session.activity.plan) ? [] : session.activity.plan
  if (session.activity.items.length) {
    transcript.push({ kind: "tool", text: "Saved activity (latest 12 calls)" })
    transcript.push(...session.activity.items.slice(-12).map(item => ({ kind: "tool" as const, text: item.label + (item.state === "interrupted" ? " · not completed" : ""), state: item.state === "done" ? "done" as const : "failed" as const })))
  }
  if (edits.reviewNotice) transcript.push({ kind: "tool", state: "failed", text: edits.reviewNotice })
  // Any model that still exists comes back, a generator too: a conversation of videos goes on making videos.
  resumeModelMissing = !restored
  if (resumeModelMissing) transcript.push({ kind: "tool", state: "failed", text: "Saved model unavailable: " + requested + ". Use /model to continue." })
  if (restored && !resumeModelMissing) {
    selection = restored
    key = apiKey(restored.provider.id)
  }
  status = resumeModelMissing ? "choose /model to continue"
    : "resumed: " + loaded.title + (loaded.model ? "" : " (older session: provider default)")
}

async function refreshSessionCache() {
  // Kept as a hook: the picker reads the store directly now, but saving a
  // session still wants somewhere to say so as the list grows other readers.
  await sessions.list(1)
}
void refreshSessionCache()

let filesReadAt = 0
let filesReading: Promise<boolean> | undefined
async function refreshFileCache(force = false): Promise<boolean> {
  if (filesReading) return filesReading
  if (!force && Date.now() - filesReadAt < 1000) return false
  // Share one bounded walk across keystrokes; failed walks keep the useful cache.
  filesReading = globFiles(process.cwd(), "**/*", 4000).then((files) => {
    setFileCache(files)
    filesReadAt = Date.now()
    return true
  }).catch(() => false).finally(() => { filesReading = undefined })
  return filesReading
}
void refreshFileCache()

/**
 * Hand the mouse to the app, or leave it to the terminal.
 *
 * Taking it gets the wheel and clickable things; leaving it keeps the
 * terminal's own drag-to-select. The original makes this a setting rather
 * than a choice, which is the right call - so does this.
 */
function applyMouse() {
  out.write(settings.mouse ? ansi.takeMouse : "\x1b[?1002l\x1b[?1006l" + ansi.ownMouse)
}

function refreshConnected() {
  setConnectedProviders([...connections().map((item) => item.id), "local"])
  void cliStatuses().then((cli) => {
    setConnectedProviders([...connections().map((item) => item.id), "local", ...Object.keys(cli).filter((id) => cli[id]?.ready)])
  }).catch(() => {})
}
refreshConnected()
setHomeTip(pickTip())

async function loadSettings() {
  settings = await settingsStore.load()
  setModelLists(settings)
  media = await loadMedia()
  applyTheme(settings.theme)
  applyMouse()
  // Open in the approval mode it was left in. Anything looser than "ask" is said once (without repeating
  // HOME_TIP's shift+tab hint right above it) and cleared as soon as typing begins.
  if (settings.approvalMode !== permissions.mode) {
    permissions.mode = settings.approvalMode
    if (!status) {
      status = "approvals: " + MODES.find((entry) => entry.id === settings.approvalMode)!.label.toLowerCase() + ", as you left it"
      startupModeNotice = true
    }
  }
  // The recorder takes about a second to come up; started now, the first hold of the space bar is instant.
  if (settings.voiceHold && voiceUsable()) warmRecorder()
  render()
  startUsageStats()
}
void loadSettings()

/**
 * Anonymous usage stats (core/usage-stats.ts). The first start sends nothing: it says what is sent and what never
 * is, and asks whether to keep it on. Asked over an empty screen only; if something is already open, the next
 * start asks. Later starts send the day's one message in the background.
 */
function startUsageStats() {
  void usageStartup("terminal", settings.usageStats).then((result) => {
    if (result !== "notice" || dialog || transcript.length || input) return
    const width = 80
    dialog = Dialogs.open("usage-stats", "Anonymous usage stats", [
      ...USAGE_NOTICE.flatMap((line, index) => [...(index ? [{ label: "", inert: true }] : []), ...wrapWords(line, width).map((part) => ({ label: part, inert: true }))]),
      { label: "", inert: true },
      { label: "Keep it on", hint: "one anonymous message a day", value: "on" },
      { label: "Turn it off", hint: "nothing is ever sent", value: "off" },
    ], { size: "large", footer: "enter chooses · esc keeps it on · /settings changes it later" })
    render()
  }).catch(() => {})
}

out.write(ansi.altScreen + ansi.ownMouse + ansi.pasteOn)
started = true
render()
out.on("resize", render)

process.stdin.setRawMode?.(true)
// Read as text, whole characters only. A big paste arrives in several chunks, and each was decoded on its
// own: a character that straddled two - é, 日, an emoji - became two replacement marks. A 26,000-character
// paste of such text reached the model with forty of them, and nothing on screen said so.
process.stdin.setEncoding("utf8")
process.stdin.resume()
// One reader for the whole session, so a paste split across chunks is still
// one paste.
const readKeys = createKeyReader()

/**
 * Sends what was typed while it worked, in the order it was typed. A message starts a turn, and the turn's
 * own end comes back here for the next; a command (/jobs, /fold) is over at once, so the loop carries on.
 */
async function sendQueued() {
  while (queued && !streaming) {
    const next = queued
    queued = queuedMore.shift()
    status = "sending now"
    const draft = composerState()
    input = next
    cursor = next.length
    const sent = send()
    if (!isCommand(next) || draft.text) {
      applyComposer(draft)
      refreshPalette()
      render()
    }
    await sent.catch(() => {})
  }
}

/** What a running command prints, kept on its row; drawn at most ten times a second however fast it prints. */
let outputDraw: ReturnType<typeof setTimeout> | undefined
function showToolOutput(id: string, text: string) {
  const row = [...transcript].reverse().find((entry) => entry.kind === "tool" && entry.call === id)
  if (!row || row.state !== "running") return
  row.live = ((row.live ?? "") + redactSecrets(text, storedSecrets())).slice(-8000)
  if (outputDraw) return
  outputDraw = setTimeout(() => { outputDraw = undefined; render() }, 100)
}

/** The transcript entry drawn on a screen row (1-based), if that row is part of the conversation. */
function entryAtRow(row: number): Entry | undefined {
  if (!transcript.length || row < 1 || row > lastRoom) return undefined
  return lineOwners[(linesOverflow ? lastTop : 0) + row - 1]
}

function changePermissionMode(mode: PermissionMode) {
  permissions.mode = mode
  if (settings.approvalMode !== mode) { settings = { ...settings, approvalMode: mode }; void settingsStore.save(settings).catch(() => {}) }
  const entry = MODES.find((entry) => entry.id === mode)!
  status = "mode: " + entry.label + " - " + entry.hint
  if (dialog?.kind === "approvals") {
    openApprovalsPicker()
    dialog!.index = MODES.findIndex((entry) => entry.id === mode)
  }
  // A mode change can release queued requests, but never overrides explicit
  // ask/deny rules or planning restrictions.
  const asks = pending ? [pending, ...waitingAsks] : [...waitingAsks]
  waitingAsks.length = 0
  pending = undefined
  pendingChoice = 0
  for (const ask of asks) {
    const verdict = permissions.automaticVerdict(ask.tool, ask.detail)
    if (verdict) ask.resolve(verdict.allowed ? "once" : "reject")
    else if (!pending) pending = ask
    else waitingAsks.push(ask)
  }
  draftBack()
}

/**
 * The fork's leader keys: ctrl+x, then a letter, within a second and a half.
 * Each is a shortcut for something a slash command already does, so nothing
 * here behaves differently from typing the command.
 */
const LEADER_RUN: Record<LeaderAction, () => void | Promise<void>> = {
  model: () => openModelPicker(),
  sessions: () => runQuick("/resume"),
  new: () => runQuick("/clear"),
  status: () => runQuick("/status"),
  theme: () => { applyComposer({ text: "/theme ", cursor: 7 }, true); refreshPalette() },
  agents: () => runQuick("/agents"),
  compact: () => runQuick("/compact"),
  undo: () => runQuick("/undo"),
  redo: () => runQuick("/redo"),
  copy: () => runQuick("/copy last"),
  export: () => runQuick("/export"),
  editor: () => openEditor(),
  timeline: () => { openTimeline(); render() },
  quit: () => shutdown(),
}
/** The leader and its letters: the defaults, with tui.json's keybinds over them (the fork's file). */
const keymap = loadKeymap()
// A binding it could not use is said once, rather than silently doing nothing.
if (keymap.problems.length) status = "tui.json: " + keymap.problems[0]
const leaderLabel = (action: LeaderAction) => LEADER_DEFAULTS.find((entry) => entry.action === action)!.label
let leaderUntil = 0

/**
 * Ctrl+G: everything there is to do, each with the keys that do it - the
 * fork's "goblin commands". The leader letters are read from the keymap, so a
 * letter moved in tui.json shows where it went.
 */
const ACTIONS: { label: string; run: string; leader?: LeaderAction; keys?: string }[] = [
  { label: "Switch model", run: "leader:model", leader: "model" },
  { label: "Approval mode", run: "/approvals", keys: "shift+tab" },
  { label: "Settings", run: "/settings" },
  { label: "Conversations", run: "leader:sessions", leader: "sessions" },
  { label: "New conversation", run: "leader:new", leader: "new" },
  { label: "Status", run: "leader:status", leader: "status" },
  { label: "Usage and balance", run: "/usage" },
  { label: "Undo the last change", run: "leader:undo", leader: "undo" },
  { label: "Redo", run: "leader:redo", leader: "redo" },
  { label: "Review changes", run: "/diff" },
  { label: "Compact the conversation", run: "leader:compact", leader: "compact" },
  { label: "Copy the last answer", run: "leader:copy", leader: "copy" },
  { label: "Export as Markdown", run: "leader:export", leader: "export" },
  { label: "Search this conversation", run: "/search" },
  { label: "Jump to a message", run: "leader:timeline", leader: "timeline" },
  { label: "Write the prompt in your editor", run: "leader:editor", leader: "editor" },
  { label: "Browser", run: "/browser" },
  { label: "MCP servers", run: "/mcp" },
  { label: "Theme", run: "leader:theme", leader: "theme" },
  { label: "Agents", run: "leader:agents", leader: "agents" },
  { label: "All commands", run: "/help" },
  { label: "Quit", run: "leader:quit", leader: "quit", keys: "ctrl+c twice" },
]
function openActions() {
  const keysFor = (action: { leader?: LeaderAction; keys?: string }) => {
    const letter = action.leader ? Object.entries(keymap.letters).find(([, each]) => each === action.leader)?.[0] : undefined
    return [letter ? "ctrl+" + keymap.leader + " " + letter : "", action.keys ?? ""].filter(Boolean).join(" \u00b7 ")
  }
  dialog = Dialogs.open("actions", "goblin commands", ACTIONS.map((action) => ({ label: action.label, hint: keysFor(action), value: action.run })), { footer: "type to search \u00b7 enter runs \u00b7 esc closes", size: "medium", filterable: true })
}

/**
 * Ctrl+Up and Ctrl+Down: your previous or next message at the top of the
 * screen - the quick way through a long conversation. Down past the last one
 * goes back to the latest output.
 */
function jumpMessage(direction: -1 | 1) {
  const target = direction < 0 ? [...userStarts].reverse().find((start) => start < lastTop) : userStarts.find((start) => start > lastTop)
  if (target === undefined) { if (direction > 0) scroll = 0; return }
  scroll = Math.max(0, drawnLines - lastRoom - target)
}

/** Runs a slash command as if typed, keeping whatever was being written. */
async function runQuick(command: string) {
  const draft = { text: input, cursor }
  input = command
  cursor = command.length
  palette = undefined
  await send()
  // Asking for a key: the box is the key field now, and a draft put back in it became the start of the key.
  if (secret) secret.draft = draft
  else if (!input && draft.text) { input = draft.text; cursor = draft.cursor }
  render()
}

/**
 * /editor: the prompt in an editor of your own. $VISUAL or $EDITOR, else
 * Notepad on Windows and vi elsewhere. The terminal is handed over while it
 * runs - out of the app's screen and raw mode - and taken back after, with
 * what was written in the composer, unsent, to read before pressing enter.
 */
function openEditor() {
  if (secret) return
  const fsMod = require("node:fs") as typeof import("node:fs")
  const os = require("node:os") as typeof import("node:os")
  const pathMod = require("node:path") as typeof import("node:path")
  const { spawnSync } = require("node:child_process") as typeof import("node:child_process")
  const file = pathMod.join(os.tmpdir(), "cg-prompt-" + process.pid + ".md")
  fsMod.writeFileSync(file, input)
  const editor = process.env.VISUAL || process.env.EDITOR || (process.platform === "win32" ? "notepad.exe" : "vi")
  out.write(ansi.pasteOff + "\x1b[?1002l\x1b[?1006l" + ansi.releaseMouse + ansi.showCursor + ansi.wrapOn + ansi.mainScreen)
  process.stdin.setRawMode?.(false)
  // Through the shell on Windows (EDITOR is often "code --wait", a .cmd), the draft's path in quotes: given as
  // an argument it was joined on unquoted, and a temp folder under "C:\Users\John Smith" opened two wrong files.
  const viaShell = process.platform === "win32" && !/\.exe$/i.test(editor)
  const result = viaShell ? spawnSync(editor + ' "' + file + '"', { stdio: "inherit", shell: true }) : spawnSync(editor, [file], { stdio: "inherit" })
  process.stdin.setRawMode?.(true)
  out.write(ansi.altScreen + ansi.ownMouse + ansi.pasteOn)
  applyMouse()
  if (result.error || result.status !== 0) status = "the editor did not finish cleanly (" + (result.error?.message ?? "exit " + result.status) + "); the draft is unchanged"
  else {
    const text = fsMod.readFileSync(file, "utf8").replace(/\r\n/g, String.fromCharCode(10)).replace(/\s+$/, "")
    applyComposer({ text, cursor: text.length }, true)
    // Named by its program: VISUAL may be "code --wait" or a quoted path with arguments.
    const program = pathMod.basename(editor.match(/^"([^"]+)"/)?.[1] ?? editor.split(" ")[0] ?? editor).replace(/\.(exe|cmd|bat)$/i, "")
    status = text ? "edited in " + program + " - enter sends it" : "the editor came back empty"
  }
  try { fsMod.rmSync(file, { force: true }) } catch {}
  render()
}


// --- voice input ------------------------------------------------------------------------------------------

/**
 * Speaking into the prompt box.
 *
 * Two ways in: hold the space bar and let go when done, or /voice to start and Enter (or space) to finish.
 * A terminal is never told that a key was released, only that it was pressed; a held key shows up as the
 * same key arriving again and again at the keyboard's repeat rate. So "held" is several spaces close
 * together, each alone in what the terminal sent, and "let go" is the repeats stopping.
 */
type Listening = { recording?: Recording; hold: boolean; startedAt: number; lastSpace: number; ticker: ReturnType<typeof setInterval>; cancelled?: boolean }
/** Spaces typed so far in what may turn out to be a held space bar, and when the last one came. */
let heldSpaces = 0
let lastSpaceAt = 0
/** A held key repeats about thirty times a second; this is generous to slow keyboards. */
const REPEAT_GAP_MS = 130
/** The pause before a held key begins to repeat. */
const FIRST_GAP_MS = 900
/** How many spaces in a row, at repeat speed, mean the bar is being held. */
const HOLD_SPACES = 4
/** Repeats this long gone mean the bar was let go. */
const RELEASE_MS = 320

const voiceUsable = () => !voiceProblem() && canRecord()

/** A space that arrived alone. Returns true when it was taken as part of holding the bar. */
function spaceHeld(now: number): boolean {
  const gap = now - lastSpaceAt
  lastSpaceAt = now
  heldSpaces = heldSpaces === 0 || gap > (heldSpaces === 1 ? FIRST_GAP_MS : REPEAT_GAP_MS) ? 1 : heldSpaces + 1
  if (heldSpaces < HOLD_SPACES) return false
  // The spaces typed while finding out are taken back: they were the bar being held, not text.
  const typed = heldSpaces
  heldSpaces = 0
  let state = composerState()
  for (let i = 0; i < typed && state.cursor > 0 && state.text[state.cursor - 1] === " "; i++) state = deleteRange(state, "back")
  applyComposer(state, true)
  void startListening(true)
  return true
}

async function startListening(hold: boolean) {
  if (listening || transcribing) return
  const why = voiceProblem()
  if (why) { status = why; render(); return }
  if (!canRecord()) { status = "no recorder found: install arecord (alsa-utils) or sox to use voice here"; render(); return }
  const mine: Listening = { hold, startedAt: Date.now(), lastSpace: Date.now(), ticker: setInterval(() => {
    // Let go of the bar: the repeats have stopped.
    if (listening === mine && mine.hold && mine.recording && Date.now() - mine.lastSpace > RELEASE_MS) void finishListening()
    else if (listening === mine) render()
  }, 80) }
  listening = mine
  palette = undefined
  status = ""
  render()
  // The engine loads while you talk, so it is ready by the time you stop.
  warmVoice()
  try {
    const recording = await record()
    if (mine.cancelled || listening !== mine) { recording.cancel(); return }
    mine.recording = recording
    mine.startedAt = Date.now()
    mine.lastSpace = Date.now()
    render()
  } catch (error) {
    clearInterval(mine.ticker)
    if (listening === mine) listening = undefined
    status = error instanceof Error ? error.message : "could not start recording"
    render()
  }
}

function cancelListening() {
  const mine = listening
  if (!mine) return
  mine.cancelled = true
  clearInterval(mine.ticker)
  mine.recording?.cancel()
  listening = undefined
  status = "recording discarded"
  render()
}

async function finishListening() {
  const mine = listening
  if (!mine?.recording) { cancelListening(); return }
  clearInterval(mine.ticker)
  listening = undefined
  transcribing = true
  status = "turning speech into text…"
  render()
  let wav: Uint8Array | undefined
  try {
    wav = await mine.recording.stop()
  } catch (error) {
    status = "voice: " + (error instanceof Error ? error.message : "could not save that recording")
  }
  transcribing = false
  render()
  if (wav) await intoPrompt(wav, mine.hold)
}

/** A recording that could not be turned into text, kept in memory for /voice retry. */
let keptRecording: Uint8Array | undefined

/** What was said, at the cursor. A recording that cannot be turned into text is kept: saying it all again was the only way. */
async function intoPrompt(wav: Uint8Array, hold: boolean) {
  transcribing = true
  status = "turning speech into text…"
  render()
  try {
    // Tidied as the web app does: filler out, the conversation's names spelled as written (voice-cleanup.ts).
    const heard = await transcribe(wav, settings.voiceLanguage)
    if (keptRecording === wav) keptRecording = undefined
    const saved = await settingsStore.load()
    const tidied = tidyDictation(heard, contextTerms(recentText(messages)), saved.vocabulary)
    const text = saved.voiceCommas ? await addMissingCommas(tidied) : tidied
    if (!text) status = "heard nothing - is the microphone on? " + (hold ? "hold space, wait for the red dot, then speak" : "/voice tries again")
    else {
      const state = composerState()
      const before = state.text.slice(0, state.cursor)
      applyComposer(insertText(state, (before && !/\s$/.test(before) ? " " : "") + text), true)
      status = "from your voice - read it over, then enter sends it"
    }
  } catch (error) {
    keptRecording = wav
    // What to do first: the line is cut at the window's width.
    status = "recording kept, /voice retry tries it again - " + (error instanceof Error ? error.message : "could not turn it into text")
  } finally {
    transcribing = false
    render()
  }
}

/** The line shown above the prompt box while recording. */
function listeningLine(): string | undefined {
  if (transcribing) return theme.gold + "  ● turning speech into text…" + ansi.reset
  if (!listening) return undefined
  if (!listening.recording) return dim + "  ○ starting the microphone…" + ansi.reset
  const seconds = Math.floor((Date.now() - listening.startedAt) / 1000)
  return theme.error + "  ● listening " + ansi.reset + dim + seconds + "s  ·  " + (listening.hold ? "let go of space to finish" : "enter or space finishes · esc discards") + ansi.reset
}

/** The commands left running, newest first: enter on one shows its last output, the row under it stops it. */
/** Ctrl+B, or a click on the waiting command: it carries on as a job and the answer goes on without it. */
function backgroundNow() {
  const sent = sendToBackground(process.cwd())
  status = sent
    ? (sent === 1 ? "the command carries on in the background - the answer goes on without waiting" : sent + " commands carry on in the background")
    : foregroundCommands(process.cwd()).length ? "8 background jobs are already running - stop one first (/jobs)" : "no command is being waited for"
}

/**
 * A background job has finished and nothing is being answered: tell the model, so the work carries on.
 *
 * Without this a conversation that started a build and went quiet stayed quiet - the model only heard that a
 * job had ended if it happened to be using a tool at the time. Only when the app is idle and nothing is typed
 * or asked; a job that is stopped by hand is not news. Each wake is one ordinary turn, with the same
 * checkpoints as any other, and at most MAX_WAKES in a row without a message from the person, so a job that
 * starts a job that starts a job cannot run on by itself for ever.
 */
const MAX_WAKES = 4
let wakes = 0
/** Set for the one send that a finished job caused, so it is not taken for the person's own. */
let waking = false
onJobEnded(() => { setTimeout(wakeForEndedJobs, 400) })
function wakeForEndedJobs() {
  if (!started || ending || streaming || idleCompacting || dialog || pending || asking || secret || renaming || input.trim() || queued) return
  if (wakes >= MAX_WAKES) { status = "a background job ended - say something to carry on (" + MAX_WAKES + " in a row were followed up automatically)"; render(); return }
  const note = endedUntold(process.cwd(), true)
  if (!note) return
  wakes++
  waking = true
  queued = wakeMessage(note)
  status = "a background job ended - telling the model"
  void sendQueued()
}

function openJobs() {
  const all = listJobs(process.cwd()).reverse()
  const rows: Dialogs.DialogRow[] = []
  if (!all.length) {
    rows.push({ label: "No background jobs.", inert: true })
    rows.push({ label: "The model starts one when a command should keep running:", inert: true })
    rows.push({ label: "a dev server, a watcher, a long build. They end when CG-Next closes.", inert: true })
  }
  for (const job of all) {
    const state = job.running ? "running " + ago(Date.now() - job.startedAt) : job.stopped ? "stopped" : job.exitCode === 0 ? "finished" : "ended, exit code " + (job.exitCode ?? "unknown")
    rows.push({ label: job.id + "  " + job.command, hint: state + " · enter shows its output", value: job.id, ...(job.running ? {} : { tone: "muted" as const }) })
    if (job.running) rows.push({ label: "   Stop " + job.id, value: "stop:" + job.id })
  }
  if (all.filter((job) => job.running).length > 1) rows.push({ label: "Stop all of them", value: "stop-all" })
  dialog = Dialogs.open("jobs", "Background jobs", rows, { size: "large", footer: all.length ? "enter shows output or stops · esc closes · they end when CG-Next closes" : "esc closes" })
}

/** What voice input needs, and the button that gets it. A page to read before a 229 MB download, not after. */
function openVoiceSetup() {
  const state = voiceState()
  const rows: Dialogs.DialogRow[] = []
  const say = (label: string) => rows.push({ label, inert: true })
  if (!state.runtime) {
    say("Voice input is not available on this computer.")
    say("Its speech engine is made for Windows, Linux and macOS on Apple chips")
    say("(x64 and arm64).")
  } else if (state.ready) {
    say("Voice input is set up. Speech is turned into text on this computer;")
    say("nothing you say is sent anywhere.")
    rows.push({ label: "Hold space to talk", hint: settings.voiceHold ? "on" : "off - /voice still records", value: "hold" })
    rows.push({ label: "Language", hint: settings.voiceLanguage === "auto" ? "auto - the model tells" : settings.voiceLanguage, value: "language" })
    const commas = commaState()
    rows.push({ label: "Missing commas", value: "commas", hint: commas.ready ? (settings.voiceCommas ? "put in" : "off") : commas.preparing ? "downloading" : "add a small model: " + COMMA_NEEDS.download + " download, " + COMMA_NEEDS.disk + " kept" })
    rows.push({ label: "Voice words", hint: "names and terms, spelled your way", value: "words" })
    rows.push({ label: "Record now", hint: "enter or space finishes, esc discards", value: "record" })
    say("Model: " + state.dir)
  } else if (state.preparing) {
    say("Downloading the " + state.preparing.label + ": " + Math.floor((state.preparing.received / state.preparing.total) * 100) + "%")
    rows.push({ label: "Stop the download", hint: "what is downloaded is kept", value: "cancel" })
  } else {
    say("Speak instead of typing. Speech is turned into text on this computer,")
    say("by a small model (SenseVoice); nothing you say is sent anywhere.")
    say("")
    say("Download   " + VOICE_NEEDS.download + ", once, from Hugging Face (checked against a fixed SHA-256)")
    if (!state.engine) say("           and its engine, 10 MB, from the npm registry (fixed SHA-512)")
    say("Disk       " + VOICE_NEEDS.disk)
    say("Memory     " + VOICE_NEEDS.memory)
    say("Takes      " + VOICE_NEEDS.time)
    say("Languages  English, Chinese, Cantonese, Japanese, Korean")
    if (state.problem) say("Last try:  " + state.problem)
    say("")
    rows.push({ label: "Download and set up", hint: "then hold space to talk", value: "setup" })
    rows.push({ label: "Later", value: "later" })
  }
  dialog = Dialogs.open("voice", "Voice input", rows, { size: "large", footer: "enter chooses · esc closes" })
}

function setUpVoice() {
  status = "voice: starting the download…"
  render()
  void prepareVoice({ onProgress: (state) => {
    if (state.preparing) status = "voice: downloading the " + state.preparing.label + " - " + Math.floor((state.preparing.received / state.preparing.total) * 100) + "% of " + VOICE_NEEDS.download + " · /voice cancel stops it"
    render()
  } }).then(() => {
    warmRecorder()
    status = "voice is ready - hold space and speak, or /voice"
    render()
  }).catch((error: unknown) => {
    status = "voice: " + (error instanceof Error ? error.message : "setup failed")
    render()
  })
}

/** Your own names and terms for dictation, as a list: choosing one takes it out. */
async function openVoiceWords() {
  const words = (await settingsStore.load()).vocabulary
  dialog = Dialogs.open("voice", "Voice words", [
    { label: "Add a word", hint: "a name or term, as it should be written", value: "word-add" },
    ...words.map((word) => ({ label: word, hint: "enter removes it", value: "word:" + word })),
    { label: "Back", value: "words-back" },
  ], { size: "large", footer: "enter chooses · esc closes" })
  render()
}

async function voiceCommand(given: string) {
  const argument = given.toLowerCase()
  if (argument === "words") { await openVoiceWords(); return }
  const edit = given.match(/^(add|forget)\b\s*(.*)$/i)
  if (edit) {
    const adding = edit[1]!.toLowerCase() === "add"
    const word = adding ? settingsStore.vocabularyWord(edit[2]) : edit[2]!.trim()
    if (!word) { status = "/voice add Riemann hypothesis - at least three letters, at most three words"; return }
    await settingsStore.saveVocabulary(adding ? { add: word } : { remove: word })
    status = adding ? "voice input now spells it " + word : "removed " + word + " from your voice words"
    return
  }
  if (argument === "cancel") { status = cancelVoiceSetup() ? "stopping the download…" : "no voice download is running"; return }
  if (argument === "setup" || argument === "settings") { openVoiceSetup(); return }
  if (argument === "hold") {
    settings = { ...settings, voiceHold: !settings.voiceHold }
    void settingsStore.save(settings)
    status = settings.voiceHold ? "hold space to talk: on" : "hold space to talk: off - /voice still records"
    return
  }
  if (argument === "retry") {
    if (!keptRecording) status = "there is no recording to try again"
    else if (!listening && !transcribing) await intoPrompt(keptRecording, false)
    return
  }
  if (argument) { status = "/voice records · /voice setup · /voice words · /voice add · /voice hold · /voice retry · /voice cancel"; return }
  if (voiceProblem()) { openVoiceSetup(); return }
  await startListening(false)
}

process.stdin.on("data", (chunk) => {
  // For the crash walkthrough only (test/user-pass/pass-crash.mjs): F12 throws, in the way the variable names.
  if (process.env.CODEGOBLIN_DEBUG_CRASH && chunk.toString() === "\x1b[24~") {
    if (process.env.CODEGOBLIN_DEBUG_CRASH === "later") { void Promise.reject(new Error("a made-up background failure")); return }
    if (process.env.CODEGOBLIN_DEBUG_CRASH === "draw") { status = { length: 1 } as unknown as string; render(); return }
    throw new Error("a made-up failure")
  }
  let dirty = false
  // A held space bar repeats alone; spaces inside typed or pasted text come with other characters.
  const onlySpaces = /^ +$/.test(chunk.toString())

  // While an answer runs, Esc to stop it and the next letter typed can arrive in one read, which reads as
  // Alt+letter. Alt does nothing in this app, so there it is taken as what it most likely was: Esc, then the letter.
  const keys = readKeys(chunk.toString()).flatMap((key) =>
    // Not while a question or a dialog is open: there Esc answers it (refuses, closes), which an Alt press is not.
    key.type === "alt" && streaming && !pending && !asking && !dialog ? [{ type: "escape" as const }, { type: "char" as const, value: key.value }] : [key])
  for (const pressed of keys) {
    // A selection made with the mouse: Ctrl+C copies it again, and any key lets it go.
    if (screenSel && pressed.type !== "press" && pressed.type !== "drag" && pressed.type !== "click" && pressed.type !== "wheelup" && pressed.type !== "wheeldown") {
      const held = screenSel
      screenSel = undefined
      if (held.done && held.copied && pressed.type === "ctrl" && pressed.value === "c") {
        void copyText(held.copied).then(() => { status = "copied " + held.copied!.length + " chars to clipboard"; render() }).catch(() => {})
        render(); continue
      }
      render()
    }
    // While recording, the keyboard is the recorder's: space keeps a hold alive or ends a /voice recording,
    // enter ends it, escape throws it away. Nothing typed by accident lands in the prompt.
    if (listening) {
      if (pressed.type === "char" && pressed.value === " ") {
        listening.lastSpace = Date.now()
        if (!listening.hold && listening.recording && Date.now() - listening.startedAt > 400) void finishListening()
      } else if (pressed.type === "enter") void finishListening()
      else if (pressed.type === "escape" || (pressed.type === "ctrl" && pressed.value === "c")) cancelListening()
      continue
    }
    if (transcribing && pressed.type === "char" && pressed.value === " " && onlySpaces) continue
    // ctrl+x arms the leader; the next letter picks the shortcut.
    if (pressed.type === "ctrl" && pressed.value === keymap.leader && !secret) {
      leaderUntil = Date.now() + 1500
      status = "ctrl+" + keymap.leader + "  " + Object.entries(keymap.letters).map(([key, action]) => key + " " + leaderLabel(action)).join(" · ")
      render(); continue
    }
    if (leaderUntil) {
      const armed = Date.now() < leaderUntil
      leaderUntil = 0
      const action = pressed.type === "char" ? keymap.letters[pressed.value.toLowerCase()] : undefined
      if (armed && action) {
        status = ""
        dialog = undefined
        void LEADER_RUN[action]()
        render(); continue
      }
      if (armed) { status = ""; render(); continue }
    }
    const answerPending = (decision: Decision) => {
      if (!pending) return
      const ask = pending
      pending = waitingAsks.shift()
      pendingChoice = 0
      if (pending) pendingSince = Date.now()
      ask.resolve(decision)
      draftBack()
      render()
    }
    const pickPalette = (atIndex: number): "sent" | "handled" => {
      const selected = palette?.[atIndex]
      if (!selected) { palette = undefined; render(); return "handled" }
      const chosen = selected.value
      if (chosen.startsWith("@")) {
        completeWith(chosen)
        refreshPalette()
        render()
        return "handled"
      }
      if (chosen.startsWith("/") && !input.startsWith("/")) {
        completeWith(chosen)
        refreshPalette()
        render()
        return "handled"
      }
      const isBareCommand = !chosen.includes(" ")
      if (chosen === "/model" || chosen === "/connect") {
        input = ""; cursor = 0; palette = undefined
        if (chosen === "/model") openModelPicker(); else openConnect()
        render()
        return "handled"
      }
      const expanded = isBareCommand ? paletteFor(chosen + " ") : undefined
      if (expanded) {
        input = chosen + " "
        cursor = input.length
        refreshPalette()
        render()
        return "handled"
      }
      input = chosen
      cursor = input.length
      palette = undefined
      void send()
      return "sent"
    }
    const clearStartupNotice = () => {
      if (!startupModeNotice) return
      startupModeNotice = false
      if (status.startsWith("approvals:")) status = ""
    }

    if (pressed.type === "ctrl" && pressed.value === "g" && !secret) {
      if (dialog?.kind === "actions") closeDialog()
      else { overlay = undefined; openActions() }
      render(); continue
    }
    if (pressed.type === "ctrl" && pressed.value === "c") {
      const span = composerSelection(composerState())
      const action = ctrlCAction({ selected: Boolean(span), busy: streaming, draft: Boolean(input), secret: Boolean(secret) })
      if (action === "copy" && span) {
        void copyText(input.slice(span.from, span.to)).then(() => { status = "selection copied"; render() }).catch((error) => { status = error.message; render() })
      }
      if (action === "stop") { turn?.abort(); mediaStop?.abort(); subagents.stopAll(); status = "stopped" }
      if (action === "clear") { applyComposer({ text: "", cursor: 0 }, true); status = "draft cleared; Ctrl+C again quits" }
      if (action === "quit") return shutdown()
      render(); continue
    }
    // Ctrl+B: stop waiting for the command that is running and let it carry on in the background.
    if (pressed.type === "ctrl" && pressed.value === "b" && !secret && !dialog) {
      backgroundNow()
      render(); continue
    }
    // "Enter while it works" set to send now (settings): Enter and Ctrl+S trade places while an answer runs. Enter
    // hands the words to it (a command or a !line still queues), and Ctrl+S with words typed queues them; with the
    // box empty, Ctrl+S still sends the waiting message now.
    const enterNow = streaming && settings.enterWhileWorking === "now" && !secret && !dialog && !palette
    if (enterNow && pressed.type === "enter" && input.trim() && !isCommand(input) && !/^\s*!/.test(input)) {
      const sending = input
      input = ""; cursor = 0; palette = undefined
      void steerNow(sending)
      render(); continue
    }
    if (enterNow && pressed.type === "ctrl" && pressed.value === "s" && input.trim()) { void send(); return }
    if (pressed.type === "ctrl" && pressed.value === "s") {
      // Words typed (or the message waiting, with nothing typed) go to the running answer, which reads them at its
      // next step and carries on. A command or a !line is not for the model: for those the answer is stopped and
      // it is sent next, as before.
      const sending = input.trim() ? input : queued
      if (streaming && !secret && !dialog && sending && !isCommand(sending) && !/^\s*!/.test(sending)) {
        if (input.trim()) { input = ""; cursor = 0; palette = undefined }
        else { queued = queuedMore.shift() }
        void steerNow(sending)
        render(); continue
      }
      if (streaming && !secret && !dialog && (input.trim() || queued)) {
        if (input.trim()) {
          // Sent now means next: ahead of anything already waiting.
          if (queued) queuedMore.unshift(queued)
          queued = input
          input = ""
          cursor = 0
          palette = undefined
        }
        turn?.abort()
        subagents.stopAll()
        status = "interrupted - sending now"
        render(); continue
      }
      if (streaming && !secret && !dialog) status = "nothing to send - type a prompt first, Enter queues, Ctrl+S sends now"
      render()
      continue
    }
    // A press or drag in the composer starts or extends a mouse selection,
    // the way shift+arrows do from the keyboard. Backspace deletes it, typing
    // replaces it, Ctrl+C copies it; Escape below drops it.
    if (pressed.type === "press" || pressed.type === "drag") {
      // Outside the prompt box a press and drag selects what is on the screen, as a terminal does; letting
      // go copies it. The app has the mouse, so the terminal's own selection never sees the drag.
      if (!dialog && pressed.type === "press") {
        screenSel = !secret && composerOffset(pressed.col, pressed.row) !== undefined ? undefined : { span: { from: { row: pressed.row, col: pressed.col }, to: { row: pressed.row, col: pressed.col } }, done: false }
        if (screenSel) { render(); continue }
      }
      if (!dialog && pressed.type === "drag" && screenSel && !screenSel.done) {
        screenSel.span = { from: screenSel.span.from, to: { row: pressed.row, col: pressed.col } }
        render(); continue
      }
      if (!dialog && !secret) {
        const hit = composerOffset(pressed.col, pressed.row)
        if (hit !== undefined) {
          if (pressed.type === "press") {
            applyComposer({ text: input, cursor: hit, anchor: hit })
            dragged = false
          } else {
            applyComposer({ text: input, cursor: hit, anchor })
            dragged = true
          }
          refreshPalette()
          render()
        }
      }
      continue
    }
    if (pressed.type === "click" && screenSel && !screenSel.done) {
      const text = isEmpty(screenSel.span) ? "" : textOf(lastFrame, screenSel.span)
      // A press and release in one place is a click, handled below; a drag over nothing selects nothing.
      if (!text) screenSel = undefined
      else {
        screenSel = { ...screenSel, done: true, copied: text }
        void copyText(text).then(() => { status = "copied " + text.length + " chars to clipboard"; render() }).catch(() => { status = "could not reach the clipboard"; render() })
        render(); continue
      }
    }
    if (pressed.type === "click") {
      if (dialog) {
        const screen = size()
        const height = Dialogs.dialogHeight(dialog, screen.rows)
        const width = Dialogs.dialogWidth(dialog, screen.cols)
        const boxHeight = Dialogs.box(dialog, screen.cols, screen.rows).length
        const geometry = { ...pressed, ...screen, width, boxHeight }
        const index = dialogRowAt({
          ...geometry,
          height,
          first: Dialogs.firstVisible(dialog, height),
          filterable: dialog.filterable,
          rowCount: dialog.rows.length,
        })
        if (dialogEscAt(geometry)) { closeDialog(); render(); continue }
        if (index !== undefined && !dialog.rows[index]?.inert) { dialog.index = index; void chooseInDialog(); render(); continue }
        if (insideDialog(geometry)) { render(); continue }
        const openKind = dialog.kind
        closeDialog()
        // A click directly on another toolbar button switches popups in one click instead of two.
        const toolbarTarget = !secret && pressed.row === toolbarRow
          ? toolbarTargets.find((item) => pressed.col >= item.from && pressed.col <= item.to)?.command
          : undefined
        const sameToolbar =
          (toolbarTarget === "model" && openKind === "model-picker") ||
          (toolbarTarget === "usage" && openKind === "usage") ||
          toolbarTarget === openKind
        if (!toolbarTarget || sameToolbar) { render(); continue }
      } else if (overlay) {
        const wasUsage = overlay.title.startsWith("Usage")
        overlay = undefined
        const toolbarTarget = !secret && pressed.row === toolbarRow
          ? toolbarTargets.find((item) => pressed.col >= item.from && pressed.col <= item.to)?.command
          : undefined
        if (!toolbarTarget || (toolbarTarget === "usage" && wasUsage)) { render(); continue }
      }
      // Clicking a row in the slash/@ palette picks it.
      if (palette && paletteHit && pressed.col >= paletteHit.colFrom && pressed.col <= paletteHit.colTo) {
        const offset = pressed.row - paletteHit.firstRow
        if (offset >= 0 && offset < paletteHit.count) {
          paletteIndex = paletteHit.start + offset
          if (pickPalette(paletteIndex) === "sent") return
          continue
        }
      }
      // Clicking a choice in an approval or question box answers it.
      if (pending && !input && pendingHit && pressed.col >= pendingHit.colFrom && pressed.col <= pendingHit.colTo) {
        const offset = pressed.row - pendingHit.firstRow
        const choices = decisionsFor(pending.tool)
        if (offset >= 0 && offset < choices.length) {
          // A box that appears just as the mouse is pressed - to focus the window, to select text - would be
          // answered by a click meant for something else, "allow for this session" included, before it was read.
          if (Date.now() - pendingSince < PENDING_GRACE_MS) continue
          pendingChoice = offset
          answerPending(choices[offset]!.id)
          continue
        }
      }
      if (!pending && asking && !asking.typing && askingHit && pressed.col >= askingHit.colFrom && pressed.col <= askingHit.colTo) {
        const offset = pressed.row - askingHit.firstRow
        const options = asking.question.options
        const own = options.length
        if (offset >= 0 && offset <= own) {
          askingChoice = offset
          if (offset === own) { asking.typing = true; status = ""; render(); continue }
          if (asking.question.multiple) {
            if (asking.picked.has(offset)) asking.picked.delete(offset)
            else asking.picked.add(offset)
            render(); continue
          }
          settleQuestion(asking, [options[offset]!.label])
          continue
        }
      }
      // The plan's first line opens it or folds it back to one line, and that is how it stays next time.
      if (plan.length && planHit !== undefined && pressed.row === planHit) {
        settings = { ...settings, planOpen: !settings.planOpen }
        void settingsStore.save(settings)
        render(); continue
      }
      // The floating pill goes back to the latest output.
      if (latestPill && pressed.row === latestPill.row && pressed.col >= latestPill.from && pressed.col <= latestPill.to) {
        scroll = 0
        render(); continue
      }
      // A finished call, reasoning block or folded answer opens and folds in place.
      const clicked = entryAtRow(pressed.row)
      if (clicked?.kind === "tool" && clicked.tool?.result !== undefined) {
        toggleRow(clicked, !clicked.open)
        status = clicked.open ? "opened - click it again to fold" : ""
        render(); continue
      }
      if (clicked?.kind === "thinking" && (clicked !== transcript.at(-1) || !streaming)) {
        toggleRow(clicked, !(clicked.open ?? expandThinking))
        render(); continue
      }
      if (clicked?.kind === "agent" && foldAnswers) {
        toggleRow(clicked, !clicked.open)
        render(); continue
      }
      // Letting go after dragging over text in the prompt box copies it, exactly as letting go over the
      // conversation does.
      if (!secret && dragged && anchor !== undefined) {
        const picked = selectedText(composerState())
        dragged = false
        if (picked) void copyText(picked).then(() => { status = "copied " + picked.length + " chars to clipboard"; render() }).catch(() => { status = "could not reach the clipboard"; render() })
        refreshPalette()
        render(); continue
      }
      // A release in the composer ends the gesture: dragged keeps its
      // selection for backspace or copy, a clean click is a caret move.
      if (!secret) {
        const hit = composerOffset(pressed.col, pressed.row)
        if (hit !== undefined) {
          if (!dragged) applyComposer({ text: input, cursor: hit })
          dragged = false
          refreshPalette()
          render(); continue
        }
      }
      // Clicks elsewhere drop a keyboard or mouse selection.
      anchor = undefined
      dragged = false
      if (pressed.row !== toolbarRow || secret) { render(); continue }
      const target = toolbarTargets.find((item) => pressed.col >= item.from && pressed.col <= item.to)?.command
      if (target) overlay = undefined
      if (target === "attach") dialog = Dialogs.open("attach", "Add to the prompt", [{ label: "Mention a project file", value: "file" }, { label: "Paste image from clipboard", value: "image" }, { label: "Run a slash command", value: "command" }])
      if (target === "model") openModelPicker()
      if (target === "settings") openSettings()
      if (target === "sessions") {
        if (streaming) { status = "sessions cannot change during a turn; use /resume to queue" }
        else void openSessions().then(render)
      }
      if (target === "usage") openUsage()
      if (target === "jobs") openJobs()
      if (target === "background") backgroundNow()
      render(); continue
    }
    if (pressed.type === "fn" && pressed.n === 2 && !dialog && !secret) {
      cycleRecentModel(pressed.shift ? -1 : 1)
      render()
      continue
    }
    if (pressed.type === "shifttab" && !secret) {
      changePermissionMode(nextMode(permissions.mode))
      render()
      continue
    }

    // A dialog owns the keyboard while it is open. Nothing behind it moves,
    // which is the difference between a popup and a panel.
    if (dialog) {
      const height = Dialogs.dialogHeight(dialog, size().rows)
      if (pressed.type === "escape") { escapeUsedAt = Date.now(); closeDialog(); render(); continue }
      if (pressed.type === "up") { dialog = Dialogs.move(dialog, -1); render(); continue }
      if (pressed.type === "down") { dialog = Dialogs.move(dialog, 1); render(); continue }
      if (pressed.type === "wheelup") { dialog = Dialogs.move(dialog, -3); render(); continue }
      if (pressed.type === "wheeldown") { dialog = Dialogs.move(dialog, 3); render(); continue }
      if (pressed.type === "pageup") { dialog = Dialogs.move(dialog, -height); render(); continue }
      if (pressed.type === "pagedown") { dialog = Dialogs.move(dialog, height); render(); continue }
      if (pressed.type === "home") { dialog = Dialogs.move(dialog, -dialog.rows.length); render(); continue }
      if (pressed.type === "end") { dialog = Dialogs.move(dialog, dialog.rows.length); render(); continue }
      if (pressed.type === "enter") { void chooseInDialog(); continue }
      if (pressed.type === "ctrl" && pressed.value === "d") { void deleteInDialog(); continue }
      if (dialog.kind === "sessions" && pressed.type === "ctrl" && pressed.value === "p") { void pinInDialog(); continue }
      if (dialog.kind === "sessions" && pressed.type === "ctrl" && pressed.value === "r") { renameInDialog(); continue }
      // In a list you can search, typing narrows it and backspace widens it again.
      if (dialog.filterable && pressed.type === "char") { dialog = Dialogs.filter(dialog, (dialog.query ?? "") + pressed.value); render(); continue }
      if (dialog.filterable && pressed.type === "backspace") { dialog = Dialogs.filter(dialog, (dialog.query ?? "").slice(0, -1)); render(); continue }
      if (dialog.filterable && pressed.type === "ctrl" && pressed.value === "u") { dialog = Dialogs.filter(dialog, ""); render(); continue }
      // ctrl+f stars the highlighted model, as in the fork's model dialog.
      if (dialog.kind === "model-picker" && pressed.type === "ctrl" && pressed.value === "f") {
        const value = Dialogs.selected(dialog)?.value
        if (value) void starModel(value).then(() => { if (dialog?.kind === "model-picker") openModelPicker(value); render() })
        continue
      }
      // q closes the diff viewer, the way the original binds it.
      if (dialog.kind === "diff" && pressed.type === "char" && pressed.value === "q") {
        closeDialog()
        render()
        continue
      }
      // n and p jump between files in the diff.
      if (dialog.kind === "diff" && pressed.type === "char" && (pressed.value === "n" || pressed.value === "p")) {
        dialog = toFile(dialog, pressed.value === "n" ? 1 : -1)
        render()
        continue
      }
      // Anything else is swallowed rather than typed into the composer behind.
      continue
    }
    if (overlay) {
      // Anything at all closes it: it is a panel to read, not one to operate.
      overlay = undefined
      if (pressed.type === "escape" || pressed.type === "enter") { render(); continue }
    }

    // A question from the model owns the keys while its choices are up. While
    // the person types their own answer, the composer is theirs and escape
    // goes back to the choices.
    if (asking && !pending) {
      const entry = asking
      if (entry.typing) {
        if (pressed.type === "escape" && !palette) { entry.typing = false; input = ""; cursor = 0; status = ""; render(); continue }
      } else {
        const options = entry.question.options
        const own = options.length
        if (pressed.type === "up") { askingChoice = Math.max(0, askingChoice - 1); render(); continue }
        if (pressed.type === "down") { askingChoice = Math.min(own, askingChoice + 1); render(); continue }
        // The settle mark: the second press of a double Esc must not go on to stop the whole answer.
        if (pressed.type === "escape") {
          if (Date.now() - escapeUsedAt < ESCAPE_SETTLE_MS) continue
          escapeUsedAt = Date.now(); settleQuestion(entry, undefined); continue
        }
        let picked = false
        if (pressed.type === "char" && /^[1-9]$/.test(pressed.value) && Number(pressed.value) <= own + 1) {
          const index = Number(pressed.value) - 1
          askingChoice = index
          if (entry.question.multiple && index < own) {
            if (entry.picked.has(index)) entry.picked.delete(index)
            else entry.picked.add(index)
            render(); continue
          }
          picked = true
        }
        if (pressed.type === "char" && pressed.value === " " && entry.question.multiple && askingChoice < own) {
          if (entry.picked.has(askingChoice)) entry.picked.delete(askingChoice)
          else entry.picked.add(askingChoice)
          render(); continue
        }
        if (pressed.type === "enter" || picked) {
          if (askingChoice === own) {
            entry.typing = true
            status = ""
            render(); continue
          }
          const chosen = entry.question.multiple && entry.picked.size
            ? [...entry.picked].sort((a, b) => a - b).map((index) => options[index]!.label)
            : [options[askingChoice]!.label]
          settleQuestion(entry, chosen)
          continue
        }
        continue
      }
    }

    if (pending && !input && !palette && !(pressed.type === "char" && pressed.value === "/")) {
      // Letters typed while a question waits are kept for after it, as they are in the moment it appears; they
      // used to vanish. The status line says what is being kept, and Backspace takes a letter off it.
      if (pressed.type === "char" || (pressed.type === "backspace" && draftAside?.text)) {
        draftAside ??= { text: "", cursor: 0 }
        draftAside.text = pressed.type === "char" ? draftAside.text + pressed.value : draftAside.text.slice(0, -1)
        draftAside.cursor = draftAside.text.length
        status = draftAside.text ? "kept for after this question: " + draftAside.text.slice(-50) : ""
        render(); continue
      }
      // A question that has only just appeared is not answered by a key meant for what was there before - the
      // second Enter of a double Enter approved the next command, unseen. Escape (Reject) is always safe.
      // Nor the second press of a double Esc: the next approval of the same step appears at once, and rejecting it
      // unseen is still answering for the person.
      if (Date.now() - pendingSince < PENDING_GRACE_MS && (pressed.type !== "escape" || Date.now() - escapeUsedAt < ESCAPE_SETTLE_MS)) continue
      if (pressed.type === "up") { pendingChoice = Math.max(0, pendingChoice - 1); render(); continue }
      const choices = decisionsFor(pending.tool)
      if (pressed.type === "down") { pendingChoice = Math.min(choices.length - 1, pendingChoice + 1); render(); continue }
      if (pressed.type === "enter") { answerPending(choices[pendingChoice]!.id); continue }
      if (pressed.type === "escape") { escapeUsedAt = Date.now(); answerPending("reject"); continue }
      continue
    }

    // While the palette is open it owns up, down, tab and escape.
    if (palette) {
      if (pressed.type === "up") { paletteIndex = Math.max(0, paletteIndex - 1); dirty = true; continue }
      if (pressed.type === "down") { paletteIndex = Math.min(palette.length - 1, paletteIndex + 1); dirty = true; continue }
      if (pressed.type === "escape") { escapeUsedAt = Date.now(); palette = undefined; render(); continue }
      if (pressed.type === "wheelup") { paletteIndex = Math.max(0, paletteIndex - 1); dirty = true; continue }
      if (pressed.type === "wheeldown") { paletteIndex = Math.min(palette.length - 1, paletteIndex + 1); dirty = true; continue }
      if (pressed.type === "pageup") { paletteIndex = Math.max(0, paletteIndex - 8); dirty = true; continue }
      if (pressed.type === "pagedown") { paletteIndex = Math.min(palette.length - 1, paletteIndex + 8); dirty = true; continue }
      if (pressed.type === "enter") {
        if (pickPalette(paletteIndex) === "sent") return
        continue
      }
      if (pressed.type === "ctrl" && pressed.value === "i") {
        const selected = palette[paletteIndex]
        if (!selected) { palette = undefined; render(); continue }
        completeWith(selected.value)
        refreshPalette()
        dirty = true
        continue
      }
    }

    const composerWidth = Math.max(10, Math.max(10, size().cols - 4) - 4)
    switch (pressed.type) {
      case "paste": {
        clearStartupNotice()
        if (!pressed.value.trim()) { void attachClipboardImage(true); break }
        const pastedText = visibleControls(stripColour(pressed.value.replace(/\r\n?/g, String.fromCharCode(10))))
        const insertPaste = () => applyComposer(insertText(composerState(), droppedMentions(pastedText, process.cwd()) ?? foldPaste(pastedText)), true)
        if (!pastedText.trim().includes(String.fromCharCode(10)) && imageTypeOf(pastedText.trim().replace(/"$/, ""))) {
          void droppedImages(pastedText, process.cwd()).then((pictures) => {
            if (pictures) {
              placeImages(pictures)
              status = acceptsImages(selection) ? "" : "this model cannot see images; pick a vision model to send " + (pictures.length > 1 ? "them" : "it")
            } else insertPaste()
            render()
          })
          break
        }
        insertPaste()
        dirty = true
        break
      }
      case "escape":
        // The second press of a double Escape: the first already did what was meant.
        if (Date.now() - escapeUsedAt < ESCAPE_SETTLE_MS) break
        if (secret) { leaveSecret(); anchor = undefined; status = "cancelled"; dirty = true; break }
        if (renaming) { renaming = undefined; input = ""; cursor = 0; anchor = undefined; status = "not renamed"; dirty = true; break }
        if (anchor !== undefined) { anchor = undefined; dragged = false; dirty = true; break }
        if (input && !streaming) { historyIndex = -1; historyDraft = ""; applyComposer({ text: "", cursor: 0 }, true); dirty = true }
        else if (streaming) {
          escapeUsedAt = Date.now()
          turn?.abort()
          mediaStop?.abort()
          subagents.stopAll()
          status = "stopped"
          dirty = true
        }
        break
      case "newline":
        if (secret || renaming) break
        clearStartupNotice()
        applyComposer(insertText(composerState(), "\n"), true)
        dirty = true
        refreshPalette()
        break
      case "enter": void send(); return
      case "backspace":
        applyComposer(deleteRange(composerState(), "back"), true)
        dirty = true
        refreshPalette()
        break
      case "delete":
        applyComposer(deleteRange(composerState(), "forward"), true)
        dirty = true
        refreshPalette()
        break
      case "left": {
        const state = composerState()
        const to = pressed.ctrl ? wordStart(input, cursor) : charBefore(input, cursor)
        applyComposer(moveTo(state, { to, select: Boolean(pressed.shift) }))
        dirty = true
        break
      }
      case "right": {
        const state = composerState()
        const to = pressed.ctrl ? wordEnd(input, cursor) : charAfter(input, cursor)
        applyComposer(moveTo(state, { to, select: Boolean(pressed.shift) }))
        dirty = true
        break
      }
      case "home": {
        if (pressed.ctrl && !input) { scroll = Number.MAX_SAFE_INTEGER; dirty = true; break }
        const to = !secret && input && !pressed.ctrl ? lineEdge(layoutComposer(input, composerWidth), cursor, "start") : 0
        applyComposer(moveTo(composerState(), { to, select: Boolean(pressed.shift) }))
        dirty = true
        break
      }
      case "end": {
        if (scroll > 0 && (pressed.ctrl || !input)) { scroll = 0; dirty = true; break }
        const to = !secret && input && !pressed.ctrl ? lineEdge(layoutComposer(input, composerWidth), cursor, "end") : input.length
        applyComposer(moveTo(composerState(), { to, select: Boolean(pressed.shift) }))
        dirty = true
        break
      }
      case "up": {
        if (pressed.ctrl) { jumpMessage(-1); dirty = true; break }
        if (!secret && historyIndex < 0 && input) {
          const moved = moveLine(composerState(), composerWidth, -1, Boolean(pressed.shift))
          if (moved) { applyComposer(moved); dirty = true; break }
        }
        if (queued !== undefined && !input) {
          const back = queuedMore.length ? queuedMore.pop()! : queued
          if (back === queued && !queuedMore.length) queued = undefined
          input = back
          cursor = input.length
          anchor = undefined
          historyIndex = -1
          historyDraft = ""
          status = "taken back from the queue - enter queues it again, ctrl+u clears it"
          dirty = true
          break
        }
        if (history.length && !secret) {
          if (historyIndex < 0) {
            historyDraft = input
            if (input) composerHistory.remember(composerState())
            historyIndex = history.length - 1
          } else {
            historyIndex = Math.max(0, historyIndex - 1)
          }
          input = history[historyIndex] ?? ""
          cursor = input.length
          anchor = undefined
          dirty = true
        }
        break
      }
      case "down": {
        if (pressed.ctrl) { jumpMessage(1); dirty = true; break }
        if (!secret && historyIndex < 0 && input) {
          const moved = moveLine(composerState(), composerWidth, 1, Boolean(pressed.shift))
          if (moved) { applyComposer(moved); dirty = true; break }
        }
        if (historyIndex >= 0) {
          historyIndex++
          if (historyIndex >= history.length) {
            historyIndex = -1
            input = historyDraft
            historyDraft = ""
          } else {
            input = history[historyIndex] ?? ""
          }
          cursor = input.length
          anchor = undefined
          dirty = true
        }
        break
      }
      case "wheelup":
      case "wheeldown": {
        const turned = wheelStep(wheel, pressed.type === "wheelup" ? 1 : -1, Date.now(), lastRoom)
        wheel = turned.wheel
        scroll = Math.max(0, scroll + (pressed.type === "wheelup" ? turned.lines : -turned.lines))
        dirty = true
        break
      }
      case "shiftup": scroll += 1; dirty = true; break
      case "shiftdown": scroll = Math.max(0, scroll - 1); dirty = true; break
      case "pageup": scroll += Math.max(3, lastRoom - 2); dirty = true; break
      case "pagedown": scroll = Math.max(0, scroll - Math.max(3, lastRoom - 2)); dirty = true; break
      case "ctrl":
        if (pressed.value === "v") void attachClipboardImage(true)
        if (pressed.value === "o") {
          expandThinking = !expandThinking
          const top = lineOwners[linesOverflow ? lastTop : 0]
          for (const entry of transcript) {
            if ((entry.kind === "tool" && entry.tool?.result !== undefined) || entry.kind === "thinking") {
              entry.open = expandThinking
            }
          }
          if (top) holdRow = { entry: top, row: 1 }
          status = expandThinking ? "showing everything in full - ctrl+o folds it again" : "folded - ctrl+o shows everything in full"
          dirty = true
        }
        if (pressed.value === "u") { historyIndex = -1; historyDraft = ""; applyComposer({ text: "", cursor: 0 }, true); dirty = true; refreshPalette() }
        if (pressed.value === "k") { applyComposer(deleteRange(composerState(), "toEnd"), true); dirty = true; refreshPalette() }
        if (pressed.value === "z") {
          const back = composerHistory.undo(composerState())
          if (back) { applyComposer(back); dirty = true; refreshPalette() }
        }
        if (pressed.value === "y") {
          const forward = composerHistory.redo(composerState())
          if (forward) { applyComposer(forward); dirty = true; refreshPalette() }
        }
        if (pressed.value === "l") { applyComposer(selectAll(composerState())); dirty = true }
        if (pressed.value === "w") {
          // The word before the caret and the spaces after it, as a shell does: "alpha beta gamma" leaves
          // "alpha beta ", so the next word typed is not run into the last. Ctrl+Z brings it back.
          const kept = input.slice(0, cursor).replace(/\S+\s*$/, "")
          applyComposer({ text: kept + input.slice(cursor), cursor: kept.length }, true)
          dirty = true
          refreshPalette()
        }
        if (pressed.value === "a") { applyComposer(moveTo(composerState(), { to: 0, select: false })); dirty = true }
        if (pressed.value === "e") { applyComposer(moveTo(composerState(), { to: input.length, select: false })); dirty = true }
        break
      case "char":
        clearStartupNotice()
        if (historyIndex >= 0) { historyIndex = -1; historyDraft = "" }
        applyComposer(insertText(composerState(), pressed.value), true)
        dirty = true
        refreshPalette()
        if (pressed.value === " " && onlySpaces && settings.voiceHold && !secret && !renaming && !dialog && !pending && !asking && voiceUsable()) {
          if (spaceHeld(Date.now())) { dirty = false; break }
        } else heldSpaces = 0
        break
    }
  }

  if (dirty) { refreshPalette(); render() }
})

process.on("SIGINT", shutdown)

// Anything thrown that nothing caught. It used to be printed into the app's own screen, painted over by the
// next redraw, and the process ended with the terminal still in that screen: a dead picture of the app with
// a shell prompt through it and no word of why. Now it is logged, shown, and survived where it can be.
function unexpected(kind: string, error: unknown, drawing = false) {
  if (ending) return
  const file = writeCrash(crashFile, logEntry(kind, error, new Date(), "bun " + Bun.version + ", " + process.cwd()))
  if (started && carryOn(crashTimes, Date.now(), drawing)) {
    // The whole of it goes in the conversation, where it can be read and copied; the model is not sent it.
    transcript.push({ kind: "tool", text: "something went wrong (" + kind + ")" + String.fromCharCode(10) + errorText(error) + (file ? String.fromCharCode(10) + "saved in " + file : "") })
    status = "something went wrong: " + errorLine(error) + " - the details are above"
    render()
    return
  }
  ending = true
  try { stopAllJobs(); stopRecorder(); stopVoice(); turn?.abort(); subagents.stopAll() } catch {}
  try { process.stdin.setRawMode?.(false) } catch {}
  try { out.write("\x1b[0m" + ansi.pasteOff + "\x1b[?1002l\x1b[?1006l" + ansi.releaseMouse + ansi.showCursor + ansi.wrapOn + ansi.mainScreen) } catch {}
  try { process.stderr.write(farewell(kind, error, file)) } catch {}
  process.exit(1)
}
process.on("uncaughtException", (error) => unexpected("an error nothing caught", error))
process.on("unhandledRejection", (error) => unexpected("a background task failed", error))
