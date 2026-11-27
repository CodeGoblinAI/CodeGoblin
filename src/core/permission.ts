import { homedir } from "node:os"
import { fileURLToPath, pathToFileURL } from "node:url"
import { statSync } from "node:fs"
import path from "node:path"
import { loadConfig, type RuleAction } from "./config"
import { mostSpecific } from "./wildcard"
import { isSecretPath, partsWithFolders, pathArgument, remotePath, secretPathsIn, secretsByPattern, secretsInScripts, unescapeCmdCarets } from "./secret-files"
import { patchPaths } from "./patch"
import { visibleCall } from "./terminal-safe"

function patchOnlyEdits(detail: string): boolean {
  try {
    const patch = (JSON.parse(detail) as { patch?: unknown }).patch
    if (typeof patch !== "string") return false
    const { paths, deletes } = patchPaths(patch)
    return paths.length > 0 && !deletes
  } catch {
    return false
  }
}

/**
 * Consent for tools that change things.
 *
 * Reading is free; writing and running commands are not. The model decides
 * what to call, so the guard belongs here rather than in the prompt - a
 * prompt can be talked around, this cannot.
 *
 * There are three answers, not two. "Allow once" lets a single call through
 * and asks again next time; "always" covers calls like this one for the rest
 * of the conversation, because asking on every write trains people to
 * approve without reading; "reject" refuses this call only. Only "always" is
 * sticky, which makes the rule easy to hold in your head: nothing is
 * remembered unless you said to remember it.
 *
 * Above all of that sit the rules in codegoblin.jsonc. A deny rule is never
 * asked about and no mode or earlier approval gets past it.
 */
export type Decision = "once" | "always" | "reject" | "never"

/**
 * What each answer is called where a person has to read it.
 *
 * "Never" is the mirror of "for this session", as in the fork: without it the
 * only answer that sticks is the permissive one, so a model that keeps asking
 * for the same thing wears people down into allowing it.
 */
export const DECISIONS: { id: Decision; label: string; hint: string }[] = [
  { id: "once", label: "Allow once", hint: "just this one call" },
  { id: "always", label: "Allow for this session", hint: "stop asking about calls like this" },
  { id: "reject", label: "Reject", hint: "refuse, and tell the model so" },
  { id: "never", label: "Never for this session", hint: "refuse calls like this without asking" },
]

/** What an autonomy checkpoint asks under, in place of a tool name. */
export const CHECKPOINT_TOOL = "autonomous run"

/** The answers offered for this question. A checkpoint has no "never": rejecting it already stops the turn. */
export function decisionsFor(tool: string): typeof DECISIONS {
  return tool === CHECKPOINT_TOOL ? DECISIONS.filter((choice) => choice.id !== "never") : DECISIONS
}

/**
 * The hint beside each answer, worded for what is being asked.
 *
 * A checkpoint reuses the tool prompt, but "just this one call" is wrong
 * there: allowing it once lets the turn run on to the next checkpoint, and
 * rejecting it stops the turn rather than refusing a call.
 */
export function decisionHints(tool: string, cover?: string): Record<Decision, string> {
  if (tool === CHECKPOINT_TOOL) {
    return { once: "keep going until the next checkpoint", always: "stop asking about checkpoints this session", reject: "stop the turn here", never: "stop the turn here" }
  }
  return {
    once: "just this one call",
    always: "stop asking about " + (cover || "calls like this"),
    reject: "refuse, and tell the model so",
    never: "refuse " + (cover || "calls like this") + " without asking",
  }
}

/** Patterns and what to do when a shell command matches one. */
export type Rules = Record<string, RuleAction>

/** Who stopped a call: a rule in codegoblin.jsonc, plan mode, or the person asked. */
export type RefusedBy = "rule" | "plan" | "user"

/** Whether a call may run, and if not, the words the model is told and who stopped it. */
export type Verdict = { allowed: true } | { allowed: false; reason: string; by: RefusedBy; rule?: string }

/**
 * How a person is asked. `cover` is what "Allow for this session" would
 * approve, in words: `"git status"`, `github.com`, `every write_file call`.
 */
export type Ask = (tool: string, detail: string, cover: string, from?: string) => Promise<Decision>

/**
 * Tools that change nothing outside the conversation never prompt.
 *
 * Reading and searching are observation. todo_write sounds like a write but
 * only records the plan the user is already watching, so asking permission
 * for it is friction with nothing behind it.
 */
// Starting a subagent and collecting its result change nothing themselves; what
// a subagent then does is asked about call by call, the same as anything else.
// A question to the user is the opposite of acting without asking.
const HARMLESS = new Set(["read_file", "list_files", "grep", "glob", "todo_write", "skill", "task", "task_result", "question", "repo_overview", "job_output", "job_stop"])

/**
 * The browser's tools that only look at what is already open: reading the page, listing and choosing tabs,
 * waiting for text, reading its console. In "approve for me" they run, as read-only commands do, and planning lets
 * them look; going somewhere, clicking, typing and running a script in the page still ask. A real five-step browser
 * task asked five times in a row before this, two of them only to read the page. Not the network log: its requests
 * carry cookies and Authorization headers, and in /browser mine those are the person's own sign-ins.
 */
export const BROWSER_LOOKS = new Set(
  ["take_snapshot", "list_pages", "select_page", "wait_for", "list_console_messages", "get_console_message"].map((tool) => "mcp__browser__" + tool),
)

/** The browser tools that go to an address the model names. */
const BROWSER_GOES = new Set(["open_browser", "mcp__browser__navigate_page", "mcp__browser__new_page"])

/**
 * The web app's own address, set by the web server once it listens. Its page open in the model's browser can call
 * its API - /api/shell runs any command, with no approval and no secret-file check - so going there asks in every
 * mode, as a secret file does.
 */
let appPort: number | undefined
export function setAppPort(port: number | undefined): void {
  appPort = port
}

const LOOPBACK = /^(localhost|127(?:\.\d{1,3}){3}|\[::1\]|0\.0\.0\.0)$/i
/** The ports the web server tries first (serve.ts): known to the terminal app too, which never set appPort. */
const APP_PORTS = new Set([4400, 4401, 4402, 4403])

/**
 * A browser sent to a file on this computer, or to one of the browser's own pages, is asked about in every mode,
 * like a secret file: a file:// address opens any file and the snapshot tools then hand it to the model, which in
 * full access reached ~/.aws/credentials without a word. A page in the project that is not a secret is not asked.
 *
 * The address is read as the browser reads it (the WHATWG URL rules): tabs and line breaks anywhere and control
 * characters at either end are dropped first. "f<tab>ile:///C:/Users/x/.aws/credentials" read as words here and
 * as a file to Chrome, and nothing asked.
 */
function browserScopes(tool: string, detail: string, root?: string): Scope[] {
  if (!BROWSER_GOES.has(tool)) return []
  let raw = ""
  let script = false
  try {
    const parsed = JSON.parse(detail) as { url?: unknown; initScript?: unknown } | null
    raw = typeof parsed?.url === "string" ? parsed.url : ""
    script = typeof parsed?.initScript === "string" && parsed.initScript.trim() !== ""
  } catch {
    return []
  }
  // A script run in every page it opens is a script, asked about as evaluate_script is - not covered by a
  // "for this session" on navigating.
  const scripted = script ? [{ key: "mcp__browser__evaluate_script", words: "running a script in the page" }] : []
  const url = raw.replace(/[\t\n\r]/g, "").replace(/^[\u0000-\u0020]+|[\u0000-\u0020]+$/g, "")
  if (!url) return scripted
  // Anything else unprintable left inside: no ordinary address has one.
  if (/[\u0000-\u001f\u007f]/.test(url)) return [...scripted, { key: "secret:" + url.toLowerCase(), words: "opening " + JSON.stringify(raw) + " in the browser" }]
  let file: string | undefined
  if (/^[a-z]:[\\/]/i.test(url) || url.startsWith(BACKSLASH + BACKSLASH)) {
    // A Windows path given as the address: the browser opens it as a file.
    file = url
  } else {
    // A bare host ("localhost:4400", "example.com/x") is an http address to the panel; words become a search.
    const scheme = /^[a-z][a-z0-9+.-]*:/i.test(url) && !/^[^/:]+:\d+(\/|$)/.test(url)
    let parsed: URL | undefined
    try { parsed = new URL(scheme ? url : "http://" + url) } catch { parsed = undefined }
    if (!parsed) return scheme ? [...scripted, { key: "secret:" + url.toLowerCase(), words: "opening " + url + " in the browser" }] : scripted
    const protocol = parsed.protocol.toLowerCase()
    if (protocol === "http:" || protocol === "https:") {
      const port = Number(parsed.port || (protocol === "https:" ? 443 : 80))
      if ((port === appPort || APP_PORTS.has(port)) && LOOPBACK.test(parsed.hostname)) {
        return [...scripted, { key: "secret:app:" + port, words: "opening CodeGoblin's own page in the browser (from there a page can run commands)" }]
      }
      return scripted
    }
    if (protocol === "about:" && parsed.href === "about:blank") return scripted
    if (protocol === "data:") return scripted
    if (protocol === "file:") {
      try {
        file = fileURLToPath(parsed)
      } catch {
        try { file = decodeURIComponent(parsed.pathname) } catch { return [...scripted, { key: "secret:" + parsed.href.toLowerCase(), words: "opening " + parsed.href + " in the browser" }] }
      }
    } else {
      // chrome://, edge://, view-source:, chrome-extension://, devtools:// - the browser's own pages.
      return [...scripted, { key: "secret:" + parsed.href.toLowerCase(), words: "opening " + parsed.href + " in the browser" }]
    }
  }
  const relative = root ? path.relative(root, path.resolve(root, file)) : ".."
  const inside = !relative.startsWith("..") && !path.isAbsolute(relative)
  if (inside && !isSecretPath(file)) return scripted
  return [...scripted, { key: "secret:" + file.split(BACKSLASH).join("/").toLowerCase(), words: "opening " + file + " in the browser" }]
}

/**
 * Whether a page at this address is one going to would have been asked about (browserScopes): a file outside the
 * project, a secret file, a browser page, CodeGoblin's own page. The browser panel blanks a tab that lands on one
 * by itself - a redirect, a click, a script - since only the address the model named was checked.
 */
export function browserAddressAsks(url: string, root?: string): boolean {
  return browserScopes("mcp__browser__navigate_page", JSON.stringify({ url }), root).length > 0
}

/** An address as the browser will report it, for telling one apart from another: cleaned, parsed, lower case. */
export function normalAddress(url: string): string {
  const clean = url.replace(/[\t\n\r]/g, "").replace(/^[\u0000-\u0020]+|[\u0000-\u0020]+$/g, "")
  try {
    // Without a fragment or a trailing slash: Chrome reports chrome://version as chrome://version/ and a folder as
    // .../out/, and an approved address was blanked for the difference.
    const bare = (href: string) => href.toLowerCase().replace(/#.*$/, "").replace(/\/+$/, "")
    if (/^[a-z]:[\\/]/i.test(clean) || clean.startsWith(BACKSLASH + BACKSLASH)) return bare(pathToFileURL(clean).href)
    const scheme = /^[a-z][a-z0-9+.-]*:/i.test(clean) && !/^[^/:]+:\d+(\/|$)/.test(clean)
    return bare(new URL(scheme ? clean : "http://" + clean).href)
  } catch {
    return clean.toLowerCase().replace(/#.*$/, "").replace(/\/+$/, "")
  }
}

const NEWLINE = String.fromCharCode(10)
const RETURN = String.fromCharCode(13)
const TAB = String.fromCharCode(9)
const BACKSLASH = String.fromCharCode(92)

/** The command a shell call carries, whether it arrived as the tool's JSON arguments or as plain text. */
export function commandOf(detail: string): string {
  try {
    const parsed = JSON.parse(detail) as { command?: unknown } | null
    if (parsed && typeof parsed === "object" && typeof parsed.command === "string") return parsed.command
  } catch {
    // Not JSON, so the detail is the command itself.
  }
  return detail
}

/**
 * What an approval is for, in words a person can check at a glance.
 *
 * Prompts used to show the raw arguments. An edit's JSON puts the path last,
 * so a narrow box showed `{"new_string":...,"old_string":...` and cut off the
 * one thing you need to know before allowing it: which file. Arguments that
 * are not recognised are shown as they came.
 */
/** A tool's name as a row shows it: an MCP tool is `mcp__server__tool` on the wire and "server: tool" to a person. */
export function toolLabel(name: string): string {
  const mcp = /^mcp__(.+?)__(.+)$/.exec(name)
  return mcp ? mcp[1] + ": " + mcp[2] : name
}

/**
 * Shown to a person deciding whether to allow it, so nothing in it may be hidden or reordered: a command
 * with a terminal code in it, or a right-to-left override, could otherwise look like a different command
 * in the very box that asks about it.
 */
export function askedFor(tool: string, detail: string): string {
  return visibleCall(describeCall(tool, detail))
}

function describeCall(tool: string, detail: string): string {
  let args: Record<string, unknown> | undefined
  try {
    const parsed: unknown = JSON.parse(detail)
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) args = parsed as Record<string, unknown>
  } catch {
    // Not JSON, so the detail already says it in words.
  }
  if (!args) return detail
  // A command that will keep running says so, where it is approved and on its row.
  if (typeof args.command === "string") return args.command + (tool === "shell" && args.background === true ? "  (kept running in the background)" : "")
  const flat = (value: string, max: number) => {
    const text = value.replace(/\s+/g, " ").trim()
    return text.length > max ? text.slice(0, max - 1) + "…" : text
  }
  const file = typeof args.path === "string" ? args.path : undefined
  if (tool === "edit_file" && file && typeof args.old_string === "string" && typeof args.new_string === "string") {
    return `${file}: "${flat(args.old_string, 40)}" -> "${flat(args.new_string, 40)}"`
  }
  if (tool === "write_file" && file && typeof args.content === "string") {
    const lines = args.content.split(String.fromCharCode(10)).filter((line, index, all) => line || index < all.length - 1).length
    return `${file} (${lines} ${lines === 1 ? "line" : "lines"})`
  }
  if (tool === "webfetch" && typeof args.url === "string") return args.url
  if (tool === "websearch" && typeof args.query === "string") return `"${flat(args.query, 120)}"`
  if (tool === "question" && typeof args.question === "string") return flat(args.question, 120)
  if (tool === "repo_clone" && typeof args.repository === "string") return flat(args.repository, 120) + (args.refresh === true ? " (refresh)" : "")
  if (tool === "read_file" && file) return file
  if (tool === "apply_patch" && typeof args.patch === "string") {
    const { paths, deletes } = patchPaths(args.patch)
    return (deletes ? "deletes or moves files: " : "") + (paths.length ? paths.join(", ") : "a patch it could not read")
  }
  if ((tool === "glob" || tool === "grep") && typeof args.pattern === "string") {
    const where = [typeof args.include === "string" ? args.include : "", file ? "in " + file : ""].filter(Boolean).join(" ")
    return (tool === "grep" ? `"${flat(args.pattern, 80)}"` : flat(args.pattern, 80)) + (where ? " " + where : "")
  }
  if (tool === "list_files" && file) return file
  // The plan's row said `todos: [{"content":"Fix add in app.js (it subtracts)","statu` - its JSON, cut off. It is
  // the step being worked on; the plan itself is on show above the prompt box.
  if (tool === "todo_write" && Array.isArray(args.todos)) {
    const todos = args.todos as { content?: unknown; status?: unknown }[]
    const active = todos.find((todo) => todo?.status === "in_progress") ?? todos.find((todo) => todo?.status === "pending")
    const done = todos.filter((todo) => todo?.status === "completed").length
    return `${done}/${todos.length}` + (active && typeof active.content === "string" ? " - " + flat(active.content, 80) : done === todos.length ? " - all done" : "")
  }
  // Anything else - an MCP server's tool, say - as its arguments in words
  // rather than the JSON they travelled in: `url: https://example.com`.
  const entries = Object.entries(args).filter(([, value]) => value !== undefined && value !== null && value !== "")
  if (!entries.length) return ""
  const words = (value: unknown) => (typeof value === "string" ? flat(value, 80) : flat(JSON.stringify(value) ?? "", 60))
  if (entries.length === 1 && typeof entries[0]![1] === "string") return words(entries[0]![1])
  return flat(entries.map(([key, value]) => key + ": " + words(value)).join(", "), 200)
}

/**
 * A command broken at the places a shell starts another command.
 *
 * `git status & rd /s /q dist` is two commands to cmd.exe, and an approval for
 * the first must not quietly cover the second. Quoted text is kept whole, so an
 * ampersand inside a commit message stays part of the message. A redirect such
 * as `2>&1` is not a break.
 */
export function segmentsOf(command: string): string[] {
  const segments: string[] = []
  let current = ""
  let quote: string | undefined
  for (let index = 0; index < command.length; index++) {
    const char = command[index]!
    if (quote) {
      current += char
      if (char === quote) quote = undefined
      continue
    }
    if (char === '"' || char === "'") {
      quote = char
      current += char
      continue
    }
    const redirect = char === "&" && (command[index - 1] === ">" || command[index + 1] === ">")
    const isBreak = !redirect && (char === "&" || char === "|" || char === ";" || char === NEWLINE || char === RETURN)
    if (!isBreak) {
      current += char
      continue
    }
    if (current.trim()) segments.push(current.trim())
    current = ""
    // && and || are one operator, not two breaks with nothing between them.
    if ((char === "&" || char === "|") && command[index + 1] === char) index++
  }
  if (current.trim()) segments.push(current.trim())
  return segments
}

/** Words of one command, with quotes taken off, quoted spaces kept, and Windows cmd.exe carets unescaped. */
function tokensOf(segment: string, platform: string = process.platform): string[] {
  const source = platform === "win32" ? unescapeCmdCarets(segment) : segment
  const tokens: string[] = []
  let current = ""
  let quote: string | undefined
  let started = false
  for (const char of source) {
    if (quote) {
      if (char === quote) quote = undefined
      else current += char
      continue
    }
    if (char === '"' || char === "'") {
      quote = char
      started = true
      continue
    }
    if (char === " " || char === TAB) {
      if (started) tokens.push(current)
      current = ""
      started = false
      continue
    }
    current += char
    started = true
  }
  if (started) tokens.push(current)
  return tokens
}

/** A program as a person would name it: no directory, no Windows extension, any case. */
function programName(token: string): string {
  const last = token.split(BACKSLASH).join("/").split("/").pop() ?? ""
  return last.toLowerCase().replace(/\.(exe|cmd|bat)$/, "")
}

/**
 * Interpreters that take the program to run as an argument.
 *
 * Approving one of these must never widen into approving the interpreter:
 * `node -e "console.log(1)"` and `node -e "require('fs').rmSync('x')"` share
 * every word a prefix would keep. The list is the fork's, which learned this
 * the hard way; cmd /c is added, because every shell call here runs in cmd.exe.
 */
const INLINE_RUNNERS = new Set([
  "ash", "bash", "bun", "dash", "deno", "node", "osascript", "perl", "php",
  "powershell", "pwsh", "py", "python", "python2", "python3", "ruby", "sh", "zsh",
])
const INLINE_FLAGS = new Set(["-c", "-e", "-p", "-r", "--eval", "--print", "-command", "-encodedcommand"])

export function runsInlineCode(tokens: string[]): boolean {
  const runner = tokens[0]
  if (!runner) return false
  const name = programName(runner)
  const rest = tokens.slice(1).map((token) => token.toLowerCase())
  if (name === "cmd") return rest.includes("/c") || rest.includes("/k")
  return INLINE_RUNNERS.has(name) && rest.some((token) => INLINE_FLAGS.has(token))
}

/**
 * How many words name a command, where the first word is not enough.
 *
 * `git status` and `git push` are different requests, and approving the first
 * must not approve the second. Curated for the tools used on this machine
 * rather than copied from the fork's generated table; anything not listed is
 * named by its first word. Interpreters take two, so approving one script is
 * not approving every script.
 */
const ARITY: Record<string, number> = {
  git: 2,
  gh: 3,
  npm: 2,
  "npm run": 3,
  pnpm: 2,
  "pnpm run": 3,
  yarn: 2,
  "yarn run": 3,
  bun: 2,
  "bun run": 3,
  bunx: 2,
  npx: 2,
  docker: 2,
  "docker compose": 3,
  cargo: 2,
  go: 2,
  pip: 2,
  pip3: 2,
  uv: 2,
  kubectl: 2,
  dotnet: 2,
  winget: 2,
  choco: 2,
  brew: 2,
  apt: 2,
  "apt-get": 2,
  node: 2,
  deno: 2,
  python: 2,
  python3: 2,
  py: 2,
  ruby: 2,
  perl: 2,
  php: 2,
  sh: 2,
  bash: 2,
  zsh: 2,
  powershell: 2,
  pwsh: 2,
}

function prefixOf(tokens: string[]): string[] {
  const named = [programName(tokens[0] ?? ""), ...tokens.slice(1)]
  for (let length = named.length; length > 0; length--) {
    const arity = ARITY[named.slice(0, length).join(" ")]
    if (arity !== undefined) return named.slice(0, arity)
  }
  return named.slice(0, 1)
}

function webfetchScope(detail: string): string {
  try {
    const parsed = JSON.parse(detail) as { url?: unknown }
    return "webfetch:" + new URL(String(parsed.url ?? "")).host
  } catch {
    // An unreadable target gets a scope of its own, so a malformed URL cannot
    // inherit the approval that was given to a real host.
    return "webfetch:?" + detail.slice(0, 80)
  }
}

/** One thing an approval can cover: its key among the approvals, and how a person would name it. */
type Scope = { key: string; words: string }

/**
 * What an approval for this call covers - every scope must be approved for the
 * call to pass without asking.
 *
 * For most tools it is the tool itself. webfetch is scoped to the host, because
 * "yes, fetch github.com" must never quietly become "yes, fetch anywhere".
 * shell is scoped to each command in the chain: its first words, or the exact
 * text when it runs inline code. It used to be the tool, so one approval for
 * `ls` approved every shell command for the rest of the session.
 */
function scopesFor(tool: string, detail: string, root?: string): Scope[] {
  const secrets = secretScopes(tool, detail, root)
  if (HARMLESS.has(tool) && secrets.length) return secrets
  return [...ownScopes(tool, detail), ...secrets]
}

function patchSecretPaths(detail: string): string[] {
  try {
    const patch = (JSON.parse(detail) as { patch?: unknown })?.patch
    return typeof patch === "string" ? patchPaths(patch).paths.filter(isSecretPath) : []
  } catch {
    return []
  }
}

/**
 * Reading or changing a file that holds secrets, as its own scope: approved
 * per file, and asked about in every mode. Full access and Approve for me are
 * for working without interruptions, not for handing the model the user's
 * keys - and a prompt can be talked around, this cannot.
 */
function secretScopes(tool: string, detail: string, root?: string): Scope[] {
  const files =
    tool === "shell"
      ? secretPathsIn(commandOf(detail))
      : tool === "read_file" || tool === "write_file" || tool === "edit_file"
        ? [pathArgument(detail) ?? ""].filter(isSecretPath)
        : tool === "apply_patch"
          ? patchSecretPaths(detail)
          : []
  const verb = tool === "read_file" || tool === "shell" ? "reading " : "changing "
  const named = files.map((file) => ({ key: "secret:" + file.split(BACKSLASH).join("/").toLowerCase(), words: verb + file }))
  // A script the command runs, read for the secret files it names (secretsInScripts): a path built in code passed.
  const scripted = tool === "shell" && root
    ? secretsInScripts(commandOf(detail), root).filter((each) => !files.includes(each.file)).map((each) => ({ key: "secret:" + each.file.split(BACKSLASH).join("/").toLowerCase(), words: `reading ${each.file} (named in ${each.script})` }))
    : []
  // A wildcard or a short name that reaches one (secretsByPattern): `copy "...\L*.*" a.txt` got round a refusal.
  const patterned = tool === "shell" && root
    ? secretsByPattern(commandOf(detail), root).filter((file) => !files.includes(file)).map((file) => ({ key: "secret:" + file.split(BACKSLASH).join("/").toLowerCase(), words: `reading ${file} (by a wildcard or short name)` }))
    : []
  // A plain name after a cd: `cd %USERPROFILE%\.ssh && type deploy_key` names a key only with its folder.
  const moved = tool === "shell" && root
    ? partsWithFolders(commandOf(detail), root)
      .filter((part) => part.dir !== root)
      .flatMap((part) => part.words.slice(1).filter((word) => !/^-/.test(word) && !/^\/[a-z?]{1,3}$/i.test(word)).map((word) => path.resolve(part.dir, word)))
      .filter((file) => isSecretPath(file) && !files.includes(file))
      .map((file) => ({ key: "secret:" + file.split(BACKSLASH).join("/").toLowerCase(), words: "reading " + file }))
    : []
  const seen = new Set<string>()
  return [...named, ...scripted, ...patterned, ...moved, ...browserScopes(tool, detail, root)].filter((scope) => !seen.has(scope.key) && Boolean(seen.add(scope.key)))
}

function ownScopes(tool: string, detail: string): Scope[] {
  // Approving patches that edit never covers one that deletes or moves files.
  if (tool === "apply_patch") {
    return patchOnlyEdits(detail)
      ? [{ key: "apply_patch", words: "patches that only add and edit files" }]
      : [{ key: "apply_patch:deletes", words: "patches that delete or move files" }]
  }
  if (tool === "webfetch") {
    const key = webfetchScope(detail)
    return [{ key, words: key.startsWith("webfetch:?") ? "this exact address" : key.slice("webfetch:".length) }]
  }
  if (tool !== "shell") return [{ key: tool, words: "every " + toolLabel(tool) + " call" }]
  const segments = segmentsOf(commandOf(detail))
  if (!segments.length) return [{ key: tool, words: "an empty command" }]
  const scopes = new Map<string, Scope>()
  for (const segment of segments) {
    const tokens = tokensOf(segment)
    let scope: Scope
    if (!tokens.length) {
      scope = { key: tool, words: "an empty command" }
    } else if (!runsInlineCode(tokens) && !(INLINE_RUNNERS.has(programName(tokens[0]!)) && (tokens[1] ?? "").startsWith("-")) && tokens.slice(1).some(leavesTheProject)) {
      // Reaching outside the project is approved for that program in those
      // folders. It used to be the exact command, so "Allow for this session"
      // on a write to Downloads asked again for the next command in Downloads.
      // It never widens to the program everywhere: approving type src\math.js
      // once covered type C:\anything.
      const prefix = prefixOf(tokens).join(" ")
      const folders = [...new Set(tokens.slice(1).filter(leavesTheProject).map(folderOf))].sort()
      scope = { key: tool + ":" + prefix + "@" + folders.join("|").toLowerCase(), words: '"' + prefix + '" in ' + folders.join(" and ") }
    } else if (runsInlineCode(tokens) || (INLINE_RUNNERS.has(programName(tokens[0]!)) && (tokens[1] ?? "").startsWith("-"))) {
      // An interpreter given flags before its script - powershell -NoProfile
      // -File x.ps1 - is approved exactly too. By its first two words, one
      // approved script covered every "powershell -NoProfile" command after it.
      scope = { key: tool + ":" + segment, words: "this exact " + programName(tokens[0]!) + " command" }
    } else {
      const prefix = prefixOf(tokens).join(" ")
      scope = { key: tool + ":" + prefix, words: '"' + prefix + '"' }
    }
    if (!scopes.has(scope.key)) scopes.set(scope.key, scope)
  }
  return [...scopes.values()]
}

const inWords = (scopes: Scope[]) => scopes.map((scope) => scope.words).join(" and ")

export function scopesOf(tool: string, detail: string): string[] {
  return scopesFor(tool, detail).map((scope) => scope.key)
}

/** The scopes as one line, for showing a person. */
export function scopeOf(tool: string, detail: string): string {
  return scopesOf(tool, detail).join(" & ")
}

/**
 * What "Allow for this session" would approve, in the words a person reads.
 *
 * The hint used to say "calls like this", which said nothing once an approval
 * stopped covering the whole tool: here it covers `git status`, there
 * github.com, and for a file write it really is every write.
 */
export function coverOf(tool: string, detail: string): string {
  return inWords(scopesFor(tool, detail))
}

/**
 * A refused call, labelled for a person: whose decision it was.
 *
 * Both surfaces used to say "refused" whatever happened, so a command a rule
 * stopped read as one you had turned down.
 */
export function refusalLabel(refusal: { by?: RefusedBy; rule?: string }): string {
  if (refusal.by === "rule") return refusal.rule ? `blocked by "${refusal.rule}"` : "blocked by a rule"
  if (refusal.by === "plan") return "not run while planning"
  return "refused"
}

type Match = { pattern: string; action: RuleAction }

/**
 * The strictest rule this command meets: deny, then ask, then nothing.
 *
 * Checked against the whole command and against each command in a chain. An
 * allow only means the rules do not block it - it never skips consent, so a
 * config file can refuse or ask on your behalf but can never approve.
 */
function ruleFor(command: string, rules: Rules): Match | undefined {
  const labelled: Record<string, Match> = {}
  for (const [pattern, action] of Object.entries(rules)) labelled[pattern] = { pattern, action }
  let strictest: Match | undefined
  for (const text of [command, ...segmentsOf(command)]) {
    const found = mostSpecific(text, labelled)
    if (!found || found.action === "allow") continue
    if (found.action === "deny") return found
    strictest ??= found
  }
  return strictest
}

/**
 * Commands that only look, which Approve for me runs without asking.
 *
 * Deliberately short. A command earns its place by being unable to change
 * anything however it is called. Anything that can - git branch -D, find
 * -delete, a test runner, which runs project code - still asks. Output sent to
 * a file, or a command run inside another, disqualifies the whole line.
 */
const READ_ONLY_PROGRAMS = new Set(["ls", "dir", "pwd", "cd", "cat", "type", "head", "tail", "wc", "rg", "grep", "findstr", "where", "which", "echo", "tree"])

/**
 * Whether an argument points outside the working directory: a drive, a share,
 * the home directory, an environment variable, a way up, or an absolute path.
 * Short Windows switches such as /s and /a:h are not paths.
 */
function leavesTheProject(token: string): boolean {
  const argument = /^\/[A-Za-z?]{1,2}:/.test(token) ? token.slice(token.indexOf(":") + 1) : token
  const value = argument.startsWith("-") && argument.includes("=") ? argument.slice(argument.indexOf("=") + 1) : argument
  if (/^[A-Za-z]:/.test(value)) return true
  if (value.startsWith(BACKSLASH + BACKSLASH) || value.startsWith("~")) return true
  if (value.includes("%") || value.includes("$")) return true
  if (value.split(BACKSLASH).join("/").split("/").includes("..")) return true
  if (value.startsWith("/") && !/^\/[A-Za-z?]{1,2}(:\S*)?$/.test(value)) return true
  return false
}
/**
 * The folder an outside argument names, spelled one way: %USERPROFILE%\Downloads
 * and C:\Users\me\Downloads are the same place, and a file stands for its folder.
 */
function folderOf(token: string): string {
  let value = token.startsWith("-") && token.includes("=") ? token.slice(token.indexOf("=") + 1) : token
  value = value.replace(/%([^%]+)%/g, (whole, name: string) => {
    const found = Object.keys(process.env).find((key) => key.toLowerCase() === name.toLowerCase())
    return found ? process.env[found]! : whole
  })
  value = value.replace(/\$\{?([A-Za-z_][A-Za-z0-9_]*)\}?/g, (whole, name: string) => process.env[name] ?? whole)
  if (value.startsWith("~")) value = homedir() + value.slice(1)
  const normal = path.resolve(value)
  // What is there decides, when something is: /etc/hosts is a file with no dot in its name, and was taken
  // for a folder. For what does not exist yet, a dot in the last part is the guess.
  try {
    if (!remotePath(normal)) return statSync(normal).isDirectory() ? normal : path.dirname(normal)
  } catch { /* not there: guess from the name */ }
  const last = normal.split(/[\\/]/).pop() ?? ""
  return last.includes(".") ? path.dirname(normal) : normal
}

const READ_ONLY_GIT = new Set(["status", "log", "diff", "show", "rev-parse", "ls-files", "blame"])

export function isReadOnlyCommand(command: string, platform: string = process.platform): boolean {
  // Joining one output stream to another (2>&1) or throwing output away
  // (>nul, 2>/dev/null) writes no file, so neither disqualifies the line. A
  // real model reached for git log ... 2>&1 while planning and was refused.
  const writesNothing = command
    .replace(/\d?>&\d/g, "")
    .replace(/\d?>\s*(nul|\/dev\/null)(?=\s|$|[&|;])/gi, "")
  if (writesNothing.includes(">") || command.includes("`") || command.includes("$(")) return false
  // Process substitution runs a command in the place of a file name: cat <(rm x) is not a read.
  if (command.includes("<(")) return false
  const segments = segmentsOf(command)
  if (!segments.length) return false
  return segments.every((segment) => {
    const tokens = tokensOf(segment, platform)
    if (!tokens.length || runsInlineCode(tokens)) return false
    const program = programName(tokens[0]!)
    // A read-only command still reads, and outside the project that can be
    // the key store or ~/.ssh - cat of either would have run unasked. Only
    // arguments that stay in the working directory go through; anywhere else asks.
    if (tokens.slice(1).some(leavesTheProject)) return false
    if (program === "git") {
      // The first word that is not a flag is the subcommand; git -c can set a
      // pager or an alias, and its value is not a subcommand this list knows.
      const sub = tokens.slice(1).find((token) => !token.startsWith("-"))
      // -C, --git-dir and --work-tree point git at another repository.
      const unsafeFlag = tokens.some(
        (token) =>
          token.startsWith("--output") || token === "--ext-diff" || token === "-c" || token === "-C" ||
          token.startsWith("--git-dir") || token.startsWith("--work-tree"),
      )
      return sub !== undefined && READ_ONLY_GIT.has(sub) && !unsafeFlag
    }
    // rg --pre runs a program on every file it searches, and --hostname-bin runs one to name this computer.
    if (program === "rg" && tokens.some((token) => token.startsWith("--pre") || token.startsWith("--hostname-bin"))) return false
    return READ_ONLY_PROGRAMS.has(program)
  })
}

/**
 * How much to ask - the three choices Codex offers.
 *
 * ask      Ask for approval: changes, commands and fetches all ask, and "Allow
 *          for this session" covers calls like the one approved.
 * approve  Approve for me: edits inside the working directory and plainly
 *          read-only commands go through; anything that could do harm asks.
 * full     Full access: nothing asks. The rules in codegoblin.jsonc still stop
 *          what they deny and ask about what they ask about.
 *
 * Planning is not a mode but a flag beside it, set by /plan: while it is on
 * nothing that changes anything runs, whichever mode is chosen.
 *
 * Per session and never persisted. Full access that quietly survived a
 * restart would be a nasty surprise, and it is the kind of setting people turn
 * on for one task and forget.
 */
export type PermissionMode = "ask" | "approve" | "full"

export const MODES: { id: PermissionMode; label: string; hint: string }[] = [
  { id: "ask", label: "Ask for approval", hint: "ask before changing files, running commands or using the internet" },
  { id: "approve", label: "Approve for me", hint: "only ask for actions that could be unsafe" },
  { id: "full", label: "Full access", hint: "don't ask, except for secret files, checkpoints and codegoblin.jsonc rules" },
]

export function nextMode(mode: PermissionMode): PermissionMode {
  const at = MODES.findIndex((entry) => entry.id === mode)
  return MODES[(at + 1) % MODES.length]!.id
}

export class Permissions {
  private granted = new Set<string>()
  /** Scopes answered "never", with their words: refused without asking until the session is reset. */
  private refused = new Map<string, string>()
  mode: PermissionMode = "ask"
  /** Set by /plan: nothing that changes anything runs until the plan is agreed. */
  planning = false
  /**
   * Set by answering "for this session" to an autonomy checkpoint: the turn
   * is never paused again. Per session like everything else, and cleared by
   * reset with the standing approvals.
   */
  checkpointsOff = false

  /**
   * `rules` is where deny and ask patterns come from. Nothing by default, so a
   * Permissions built in a test is not governed by whoever runs the tests. The
   * app builds its own with `withConfig`, and a test holds both surfaces to it.
   */
  constructor(
    private ask: Ask,
    private rules: () => Rules = () => ({}),
  ) {}

  /** The rules in codegoblin.jsonc, read fresh on every call so an edit applies to the next command. */
  static withConfig(ask: Ask, file?: string): Permissions {
    return new Permissions(ask, () => {
      const config = loadConfig(file)
      // A partial parse must never turn a broken deny policy into full access.
      return config.problems.length ? { "*": "deny" } : config.permission.bash
    })
  }

  /**
   * The permissions a subagent works under: this conversation's rules, and its
   * mode, planning and approvals read live - switching mode mid-task applies to
   * the subagent's next call too, and an approval either of them gets holds for
   * both. Its questions carry its name, because a person can no longer tell
   * from the conversation which agent is asking.
   */
  forSubagent(name: string): Permissions {
    const parent = this
    const child = new Permissions((tool, detail, cover) => parent.ask(tool, detail, cover, name), this.rules)
    child.granted = this.granted
    child.refused = this.refused
    Object.defineProperty(child, "mode", { get: () => parent.mode, set: (value: PermissionMode) => (parent.mode = value) })
    Object.defineProperty(child, "planning", { get: () => parent.planning, set: (value: boolean) => (parent.planning = value) })
    Object.defineProperty(child, "checkpointsOff", { get: () => parent.checkpointsOff, set: (value: boolean) => (parent.checkpointsOff = value) })
    return child
  }

  needsConsent(tool: string, detail = ""): boolean {
    // Looking memories up changes nothing; saving or forgetting one changes every later prompt, so in Ask
    // mode the person sees exactly what is to be kept.
    if (tool === "memory") {
      try { return !["list", "search"].includes(JSON.parse(detail).action) } catch { return true }
    }
    return !HARMLESS.has(tool)
  }

  /**
   * A command the person typed with `!` is theirs, so nothing is asked - but a
   * deny rule still stops it. A rule written to keep `rm -rf` from ever
   * running should not be one keystroke from irrelevant.
   */
  typedCommandVerdict(command: string): Verdict {
    const rule = ruleFor(command, this.rules())
    if (rule?.action !== "deny") return { allowed: true }
    return { allowed: false, by: "rule", rule: rule.pattern, reason: `not run: blocked by a rule in codegoblin.jsonc - "${rule.pattern}" denies this command` }
  }

  /** Re-evaluate a waiting request after a mode change, without prompting again. */
  automaticVerdict(tool: string, detail: string, root: string | undefined = this.root): Verdict | undefined {
    const secrets = secretScopes(tool, detail, root)
    if (!this.needsConsent(tool, detail) && !secrets.length) return { allowed: true }

    // The rules come first - before the mode, before anything approved earlier
    // in the session, before anyone is asked. The fork learned that a command
    // which skipped rule evaluation was a command no rule could stop.
    const rule = tool === "shell" ? ruleFor(commandOf(detail), this.rules()) : undefined
    if (rule?.action === "deny") {
      return {
        allowed: false,
        by: "rule",
        rule: rule.pattern,
        reason: `not run: blocked by a rule in codegoblin.jsonc - "${rule.pattern}" denies this command`,
      }
    }

    // "Never" holds in every mode, like a rule, but only for this session.
    const never = scopesFor(tool, detail, root).find((scope) => this.refused.has(scope.key))
    if (never) {
      return { allowed: false, by: "user", reason: `refused: the user said never to ${never.words} for this session - do not ask for it again` }
    }

    // Planning refuses before anything is asked: the point is that nothing
    // changes until the plan is agreed. Looking still works - a read-only
    // command, or a page - so the plan can rest on what is actually there.
    const onlyLooks = !this.needsConsent(tool, detail) || tool === "webfetch" || tool === "websearch" || tool === "repo_clone" || BROWSER_LOOKS.has(tool) || (tool === "shell" && isReadOnlyCommand(commandOf(detail)))
    if (this.planning && !onlyLooks) {
      return {
        allowed: false,
        by: "plan",
        reason: "not run: planning is on, so nothing that changes files or runs commands is executed until the plan is agreed",
      }
    }

    // A secret file is asked about in every mode, full access included, until
    // that file is approved for the session.
    if (secrets.some((scope) => !this.granted.has(scope.key))) return undefined
    if (!this.needsConsent(tool, detail)) return { allowed: true }

    // An ask rule means ask - in every mode, and even after an approval.
    const forced = rule?.action === "ask"
    if (!forced && this.mode === "full") return { allowed: true }
    // A patch that only adds and updates is an edit; one that deletes or moves files asks.
    const harmless = tool === "write_file" || tool === "edit_file" || (tool === "apply_patch" && patchOnlyEdits(detail)) || BROWSER_LOOKS.has(tool) || (tool === "shell" && isReadOnlyCommand(commandOf(detail)))
    if (!forced && this.mode === "approve" && harmless) return { allowed: true }

    const scopes = scopesFor(tool, detail, root)
    if (!forced && scopes.every((scope) => this.granted.has(scope.key))) return { allowed: true }
    return undefined
  }

  /**
   * The folder the last call was decided for. A prompt still waiting is decided again when the mode changes
   * (automaticVerdict, from both surfaces); without the folder a script's secret files were not seen, and switching
   * to full access would have let it run.
   */
  private root?: string

  /** The secret files a call reaches (secretScopes) that are not approved for this session, by key. */
  unapprovedSecrets(tool: string, detail: string, root?: string): string[] {
    return secretScopes(tool, detail, root ?? this.root).map((scope) => scope.key).filter((key) => !this.granted.has(key))
  }

  /** `root`: the folder a command runs in, so a script it runs can be read for the secret files it names. */
  async decide(tool: string, detail: string, root?: string): Promise<Verdict> {
    if (root) this.root = root
    const automatic = this.automaticVerdict(tool, detail, root ?? this.root)
    if (automatic) return automatic
    const scopes = scopesFor(tool, detail, root ?? this.root)
    const decision = await this.ask(tool, detail, inWords(scopes))
    // A refused secret is said as one: a real model refused "Login Data" tried fourteen other ways to read it.
    const secret = scopes.filter((scope) => scope.key.startsWith("secret:"))
    if (decision === "reject" && secret.length) {
      return { allowed: false, by: "user", reason: `refused by the user: ${inWords(secret)} was not allowed. Do not reach it another way - a copy, a wildcard, a script, another tool; the user said no to the file, not to that command. Tell the user what you needed it for instead.` }
    }
    if (decision === "reject") return { allowed: false, by: "user", reason: "refused by the user" }
    if (decision === "never") {
      for (const scope of scopes) this.refused.set(scope.key, scope.words)
      return { allowed: false, by: "user", reason: `refused by the user, who said never to ${inWords(scopes)} for this session - do not ask for it again` }
    }
    if (decision === "always") for (const scope of scopes) this.granted.add(scope.key)
    return { allowed: true }
  }

  /** Returns true when the tool may run. */
  async check(tool: string, detail: string, root?: string): Promise<boolean> {
    return (await this.decide(tool, detail, root)).allowed
  }

  /** A new conversation starts with no standing approvals. */
  reset() {
    this.granted.clear()
    this.refused.clear()
    this.checkpointsOff = false
  }

  /**
   * Whether a long turn may keep going after this many tool calls.
   *
   * Asked through the same prompt as any tool, so both surfaces render it
   * with no new UI: "once" continues until the next window, "for this
   * session" turns checkpoints off, and anything else stops the turn.
   */
  async checkpoint(toolCalls: number, every: number): Promise<"continue" | "stop"> {
    if (this.checkpointsOff) return "continue"
    const decision = await this.ask(
      CHECKPOINT_TOOL,
      `${toolCalls} tool calls this turn - keep going`,
      "future checkpoints",
    )
    if (decision === "always") this.checkpointsOff = true
    return decision === "reject" || decision === "never" ? "stop" : "continue"
  }

  /** The same question when one prompt has spent `spent` (already formatted, "$0.25"). */
  async spendCheckpoint(spent: string): Promise<"continue" | "stop"> {
    if (this.checkpointsOff) return "continue"
    const decision = await this.ask(CHECKPOINT_TOOL, `${spent} spent on this prompt - keep going`, "future checkpoints")
    if (decision === "always") this.checkpointsOff = true
    return decision === "reject" || decision === "never" ? "stop" : "continue"
  }

  summary(): string[] {
    return [...this.granted].sort()
  }

  /** What was answered "never", in the words the prompt used. */
  refusedSummary(): string[] {
    return [...this.refused.values()].sort()
  }
}

/** Used where consent is not applicable, such as tests. */
export const allowAll = () => new Permissions(async () => "always")
