/**
 * Files that hold secrets, recognised by name.
 *
 * Reading one asks first in every mode, full access included: full access is
 * for getting work done without interruptions, not for handing the model the
 * user's keys. A real run started in the home folder printed the key store with
 * `type auth.json` and sent every stored key to the provider. The fork asks
 * before `*.env` reads for the same reason.
 *
 * This matches names, so a script that builds a path at runtime gets past it.
 * Scrubbing stored keys from tool output (`redactSecrets`) still covers the
 * known keys; a sandbox is what would close it properly.
 */
import fs from "node:fs"
import os from "node:os"
import path from "node:path"

const BACKSLASH = String.fromCharCode(92)

const NAMES = new Set([
  ".env", "auth.json", "credentials", "credentials.json", ".netrc", "_netrc", ".npmrc", ".pypirc",
  ".git-credentials", "id_rsa", "id_dsa", "id_ecdsa", "id_ed25519", ".pgpass", "secrets.json",
])
const EXTENSIONS = [".pem", ".key", ".p12", ".pfx", ".keystore", ".jks"]
const FOLDERS = new Set([".ssh", ".aws", ".gnupg", ".azure"])
/**
 * A browser's saved passwords, cookies, card and form data, and the key that unlocks them (Chromium's Local State;
 * Firefox's key4.db). A model driving a browser copied a whole Chrome profile, then went for its cookie and login
 * databases; a person would want to be asked first. Names this specific are browser stores wherever they are.
 */
const BROWSER_NAMES = new Set(["login data", "login data for account", "web data", "logins.json", "key4.db", "cookies.sqlite", "signons.sqlite"])
/** Names too ordinary alone, a browser store inside a browser's profile folder. */
const BROWSER_PROFILE_NAMES = new Set(["cookies", "local state"])
/**
 * A path on another computer (\\host\share, //host/share) or a device path (\\?\, \\.\). Looking at one opens a
 * connection to that host - and Windows signs in to it with the user's NTLM hash - so the permission check must
 * never touch one: it runs before the person is asked, and a refused command would already have leaked it.
 */
export function remotePath(target: string): boolean {
  return /^[\\/]{2}/.test(target.trim())
}

/** Every secret file's own name, for a wildcard in a folder that cannot be looked in. */
const secretNames = () => [...NAMES, ...BROWSER_NAMES, ...BROWSER_PROFILE_NAMES]
const BROWSER_FOLDER = /^(user data|google-chrome|chromium|chrome|microsoft-edge|edge|brave-browser|bravesoftware|vivaldi|opera.*|firefox|profiles)$/
/** Templates that hold no values, which projects commit on purpose. */
const TEMPLATE = /\.(example|sample|template|dist|defaults?)$/i

/**
 * A path's parts as Windows reads them. `.env::$DATA` names the file's own contents (an NTFS stream), and
 * `.env.` or `.env ` open `.env` itself in cmd.exe, which drops a name's trailing dots and spaces. Each was a
 * way to read a secret file without its name matching.
 */
function partsOf(target: string): string[] {
  return target.split(BACKSLASH).join("/").split("/").filter(Boolean).map((part, index) => {
    const lower = part.toLowerCase()
    if (index === 0 && /^[a-z]:$/.test(lower)) return lower
    return lower.replace(/:.*$/, "").replace(/[. ]+$/, "")
  }).filter(Boolean)
}

export function isSecretPath(target: string): boolean {
  const parts = partsOf(target)
  const name = parts.at(-1)
  if (!name) return false
  if (TEMPLATE.test(name)) return false
  if (parts.slice(0, -1).some((part) => FOLDERS.has(part)) && !name.endsWith(".pub") && name !== "known_hosts") return true
  if (NAMES.has(name)) return true
  if (BROWSER_NAMES.has(name)) return true
  if (BROWSER_PROFILE_NAMES.has(name) && parts.slice(0, -1).some((part) => BROWSER_FOLDER.test(part))) return true
  if (name.startsWith(".env.")) return true
  if (parts.at(-2) === ".docker" && name === "config.json") return true
  return EXTENSIONS.some((extension) => name.endsWith(extension))
}

/**
 * Strip unquoted cmd.exe caret escapes (`type .e^nv` -> `type .env`).
 * Inside double quotes cmd.exe keeps `^` literal; outside them `^x` is `x`.
 */
export function unescapeCmdCarets(command: string): string {
  if (!command.includes("^")) return command
  let out = ""
  let inDouble = false
  for (let i = 0; i < command.length; i++) {
    const ch = command[i]!
    if (ch === '"') {
      inDouble = !inDouble
      out += ch
    } else if (!inDouble && ch === "^" && i + 1 < command.length) {
      out += command[++i]!
    } else {
      out += ch
    }
  }
  return out
}

/**
 * The secret files a shell command names. Words are split on spaces, quotes,
 * redirects and separators, so `type "C:\x\auth.json"`, `cat .env|more` and
 * `copy .env x` are all caught - along with `cmd.exe` caret escapes (`type .e^nv`) on Windows.
 */
export function secretPathsIn(command: string, platform: string = process.platform): string[] {
  const candidates = platform === "win32" && command.includes("^") ? [command, unescapeCmdCarets(command)] : [command]
  // A quoted path is also taken whole: "…\User Data\Default\Login Data" has spaces in it.
  // Each kind of quote on its own: a PowerShell -Command "…" holds its paths in '…'.
  const quoted = candidates.flatMap((text) => [...text.matchAll(/"([^"]+)"/g), ...text.matchAll(/'([^']+)'/g)].map((match) => match[1]!))
  const words = [...quoted, ...candidates.flatMap((text) => text.split(/[\s"'`|&;<>()=,]+/).filter(Boolean))]
  return [...new Set(words.filter((word) => !/^[a-z]+:\/\//i.test(word) && isSecretPath(word)))]
}

/**
 * Environment variables and ~ in a word, as cmd (%VAR%), PowerShell ($env:VAR) and sh ($VAR) would expand them.
 * One left as written is one this cannot know. A browser profile is normally reached as
 * %LOCALAPPDATA%\Google\Chrome\User Data, and that was read as a folder inside the project.
 */
export function expandWord(word: string, env: NodeJS.ProcessEnv = process.env, home: string = os.homedir()): string {
  const lookup = (name: string) => {
    const key = name in env ? name : Object.keys(env).find((each) => each.toLowerCase() === name.toLowerCase())
    if (key !== undefined && env[key] !== undefined) return env[key]
    return name.toLowerCase() === "home" || name.toLowerCase() === "userprofile" ? home : undefined
  }
  let out = word.replace(/%([A-Za-z_][\w()]*)%/g, (whole, name: string) => lookup(name) ?? whole)
  out = out.replace(/\$\{env:([A-Za-z_]\w*)\}|\$env:([A-Za-z_]\w*)/gi, (whole, a?: string, b?: string) => lookup((a ?? b)!) ?? whole)
  // A bare $name is the environment only in sh, and with its exact case. On Windows it is PowerShell's own
  // variable ($tmp = "...Chrome\User Data"), which read as %TMP% made a secret folder look like Temp. Only
  // $HOME, which both shells give, is known; any other is left as written, which this check cannot know.
  const windows = process.platform === "win32"
  out = out.replace(/\$\{([A-Za-z_]\w*)\}|\$([A-Za-z_]\w*)/g, (whole, a?: string, b?: string) => {
    const name = (a ?? b)!
    if (name.toLowerCase() === "home") return home
    if (windows) return whole
    return env[name] ?? whole
  })
  if (out === "~" || /^~[\\/]/.test(out)) out = home + out.slice(1)
  return out
}

const CHANGES_FOLDER = new Set(["cd", "chdir", "pushd", "set-location", "sl", "push-location"])

/**
 * A command's parts, each with its words (variables and ~ expanded) and the folder it runs in: a `cd` earlier in
 * the chain moves it. `cd "%LOCALAPPDATA%\Google\Chrome\User Data\Default" && copy L*.* a.txt` read Login Data
 * as a file of the project, which it is not.
 */
export function partsWithFolders(command: string, root: string, depth = 0, singleQuotes = process.platform !== "win32"): { words: string[]; dir: string }[] {
  let dir = root
  const parts: { words: string[]; dir: string }[] = []
  const wordsOf = singleQuotes ? /"([^"]+)"|'([^']+)'|(\S+)/g : /"([^"]+)"|()(\S+)/g
  for (const segment of outsideQuotes(command, singleQuotes)) {
    const raw = [...segment.matchAll(wordsOf)].map((match) => match[1] || match[2] || match[3]!)
    const words = raw.map((word) => expandWord(word))
    if (!words.length) continue
    if (CHANGES_FOLDER.has(words[0]!.toLowerCase())) {
      const target = folderOfCd(words.slice(1))
      if (target) dir = path.resolve(dir, target)
      continue
    }
    parts.push({ words, dir })
    // A shell given its command as one string - cmd /c "cd ... && copy L*.*", powershell -Command "...", bash -c
    // '...' - runs its own chain, cd included, in the folder it starts in. Read as one word, its cd was missed.
    const flag = raw.findIndex((word, index) => index > 0 && /^([/-]c|[/-]k|-command|-c(o(m(m(a(nd?)?)?)?)?)?)$/i.test(word))
    const shell = programOf(raw[0]!)
    if (depth < 3 && flag > 0 && INNER_SHELLS.has(shell)) {
      parts.push(...partsWithFolders(raw.slice(flag + 1).join(" "), dir, depth + 1, shell !== "cmd"))
    }
  }
  return parts
}

/**
 * The folder a cd names. cmd's cd takes the rest of its line, spaces and all (cd /d C:\x\User Data\Default), but
 * not a redirect after it (`2>nul`, `>nul`); PowerShell's Set-Location takes -Path or -LiteralPath's value, or its
 * first words, and its other parameters (-ErrorAction Stop) are not the folder. Joined in, they made a folder that
 * does not exist, and the secret files reached from the real one were let through.
 */
function folderOfCd(rest: string[]): string {
  const named = rest.findIndex((word) => /^-(path|literalpath)$/i.test(word))
  if (named >= 0) return rest[named + 1] ?? ""
  const plain: string[] = []
  for (const word of rest) {
    if (/^\/d$/i.test(word)) continue
    if (/^(\d?>>?|<|\d?>&|&>)/.test(word) || /^-[a-z]/i.test(word)) break
    plain.push(word)
  }
  return plain.join(" ")
}

const INNER_SHELLS = new Set(["cmd", "powershell", "pwsh", "bash", "sh", "zsh", "dash"])

/** A command's parts, split at && || ; & | and line breaks - not inside quotes, where they belong to a string. */
function outsideQuotes(command: string, singleQuotes: boolean): string[] {
  const parts: string[] = []
  let current = ""
  let quote = ""
  for (let i = 0; i < command.length; i++) {
    const char = command[i]!
    if (quote) {
      if (char === quote) quote = ""
      current += char
      continue
    }
    // In cmd (the shell commands run in on Windows) an apostrophe is a letter: `echo don't & cd ...` once swallowed
    // the rest of the command as a quoted string, and the cd after it was missed. PowerShell and sh quote with it.
    if (char === '"' || (singleQuotes && char === "'")) { quote = char; current += char; continue }
    const pair = command.slice(i, i + 2)
    if (pair === "&&" || pair === "||") { parts.push(current); current = ""; i++; continue }
    if (";&|\r\n".includes(char)) { parts.push(current); current = ""; continue }
    current += char
  }
  parts.push(current)
  return parts
}

/** Programs that run the script named after them: python dump.py, powershell -File x.ps1, npx tsx x.ts. */
const RUNNERS = new Set([
  "python", "python3", "py", "pythonw", "node", "bun", "bunx", "deno", "tsx", "ts-node", "npx", "uv", "poetry", "pipenv",
  "ruby", "perl", "php", "lua", "luajit", "bash", "sh", "zsh", "dash", "ksh", "fish", "pwsh", "powershell", "cmd",
  "call", "start", "source", ".", "start-process", "invoke-expression", "iex",
  // Wrappers that run what follows them: `nohup ./dump.sh`, `cscript dump.js`.
  "nohup", "sudo", "doas", "time", "env", "exec", "timeout", "xargs", "watch", "nice", "cscript", "wscript",
  "start-job", "invoke-command", "&",
])
const programOf = (word: string) => path.basename(word.split(BACKSLASH).join("/")).toLowerCase().replace(/\.(exe|cmd|bat)$/, "")

/** A file a command runs as a script, by its extension. */
const SCRIPT = /\.(py|js|mjs|cjs|ts|mts|rb|pl|php|sh|bash|ps1|bat|cmd|lua)$/i
/** A string written in a script: "…", '…' or `…`, on one line. */
const LITERAL = /"([^"\r\n]{1,400})"|'([^'\r\n]{1,400})'|`([^`\r\n]{1,400})`/g

/**
 * Secret files a script names, for a command that runs one. A real model asked to show a browser's "Login Data"
 * wrote a Python script that built the path with os.path.join("User Data", "Default", "Login Data") and ran it:
 * `python dump.py` names no secret file, so nothing asked, in full access. A script in the project that the
 * command runs is read (up to a megabyte), and each string in it that is a secret file's path or name counts
 * as the command reading that file. A bare word such as "credentials" counts only as part of a path - it is a
 * common key in code - while a browser store's name ("Login Data") counts alone.
 */
export function secretsInScripts(command: string, root: string, read: (file: string) => string | undefined = readScript): { file: string; script: string }[] {
  const found: { file: string; script: string }[] = []
  // Only a script the command runs: the first word, or one after a program that runs scripts. `git diff env.ts`
  // and `cat build.mjs` mention a script and run nothing, and asked about a .env.local named inside it.
  const scripts = new Map<string, string>()
  for (const part of partsWithFolders(command, root)) {
    part.words.forEach((word, index) => {
      if (!SCRIPT.test(word)) return
      if (index > 0 && !part.words.slice(0, index).some((before) => RUNNERS.has(programOf(before)))) return
      const shown = word.replace(/^[.][\\/]/, "")
      scripts.set(path.resolve(part.dir, shown), shown)
    })
  }
  for (const [file, word] of scripts) {
    const text = read(file)
    if (!text) continue
    for (const match of text.matchAll(LITERAL)) {
      const literal = (match[1] ?? match[2] ?? match[3]!).trim()
      const pathLike = /[\\/.]/.test(literal) || /^(login data|login data for account|web data)$/i.test(literal)
      if (pathLike && isSecretPath(literal) && !found.some((each) => each.file === literal)) found.push({ file: literal, script: word })
    }
  }
  return found
}

/**
 * Secret files a wildcard or a short name in a command reaches. Refused a read of "Login Data", a real model ran
 * `copy "User Data\Default\L*.*" a.txt` and read the copy - saying itself that the check matched names and a
 * wildcard got round it. A word with * or ? is matched against the folder it names (cmd's way: `*.*` takes a name
 * without a dot too), and a short 8.3 name (LOGIND~1) is resolved to the file's real name.
 */
export function secretsByPattern(command: string, root: string): string[] {
  const found = new Set<string>()
  for (const { words, dir: folder } of partsWithFolders(command, root)) for (const word of words) {
    const full = path.isAbsolute(word) ? word : path.join(folder, word)
    const couldBeSecret = () => secretNames().some((name) => wildcardPattern(path.basename(full)).test(name))
    if (remotePath(full)) {
      // Not looked at (see remotePath): a wildcard there that could be a secret file's name counts as one.
      if (WILDCARD.test(word) && couldBeSecret()) found.add(word)
      continue
    }
    if (WILDCARD.test(full.slice(path.parse(full).root.length))) {
      const { files, unknown } = expandWildcards(full)
      for (const file of files) if (isSecretPath(file)) found.add(shownFrom(root, file))
      // A folder only known when the command runs ($p = ...; copy $p\L*.*): if the wildcard could be a secret
      // file's name, it counts as one rather than being let through.
      if (unknown && couldBeSecret()) found.add(word)
    } else if (/~\d/.test(word)) {
      try {
        const real = fs.realpathSync.native(full)
        if (isSecretPath(real)) found.add(shownFrom(root, real))
      } catch {}
    }
  }
  return [...found]
}

/** cmd's and PowerShell's wildcards: * and ?, and PowerShell's [abc] and [a-z] classes ("Login[ ]Data"). */
const WILDCARD = /[*?[]/

/** A wildcard name as a pattern. A trailing .* may be no dot at all, as cmd reads `*.*`. */
export function wildcardPattern(base: string): RegExp {
  const loose = base.endsWith(".*")
  const body = loose ? base.slice(0, -2) : base
  let out = ""
  for (let i = 0; i < body.length; i++) {
    const char = body[i]!
    if (char === "*") { out += ".*"; continue }
    if (char === "?") { out += "."; continue }
    const close = char === "[" ? body.indexOf("]", i + 1) : -1
    if (close > i + 1) {
      out += "[" + wildcardClass(body.slice(i + 1, close)) + "]"
      i = close
      continue
    }
    out += char.replace(/[.+^${}()|[\]\\]/g, "\\$&")
  }
  return new RegExp("^" + out + (loose ? "(?:\\..*)?" : "") + "$", "i")
}

/**
 * The inside of a [ ] class, every character literal except an in-order a-z range.
 *
 * Every shell word is read as a possible wildcard, so Python inside `python -c` lands here too: `d[:-1]` was the
 * class ":-1", a range from ":" down to "1", and the regex error ended a real nine-minute turn. PowerShell refuses
 * a backwards range too, so reading its letters one by one only matters for not crashing.
 */
function wildcardClass(inner: string): string {
  const chars = [...inner]
  const literal = (char: string) => char.replace(/[\\\]\[^-]/g, "\\$&")
  let out = ""
  for (let i = 0; i < chars.length; i++) {
    const from = chars[i]!
    const to = chars[i + 2]
    if (chars[i + 1] === "-" && to !== undefined && from.length === 1 && to.length === 1 && from <= to) {
      out += literal(from) + "-" + literal(to)
      i += 2
    } else out += literal(from)
  }
  return out
}

/**
 * The files a wildcard path names, a wildcard in a folder part included (`Chrome\User?Data\Def*\Login?Data`),
 * looking at no more than a few thousand names. `unknown`: a folder named by a variable this could not expand.
 */
function expandWildcards(full: string): { files: string[]; unknown: boolean } {
  const top = path.parse(full).root
  const parts = full.slice(top.length).split(/[\\/]+/).filter(Boolean)
  let current = [top]
  let budget = 20_000
  let unknown = false
  for (const [index, part] of parts.entries()) {
    const last = index === parts.length - 1
    const next: string[] = []
    for (const base of current) {
      if (!WILDCARD.test(part)) { next.push(path.join(base, part)); continue }
      let names: string[] = []
      try {
        names = fs.readdirSync(base)
      } catch {
        if (/[%$]/.test(base)) unknown = true
        continue
      }
      budget -= names.length
      const pattern = wildcardPattern(part)
      for (const name of names) if (pattern.test(name)) next.push(path.join(base, name))
      if (budget < 0) break
    }
    // Too broad to look through all of it: what was not looked at may be a secret file, so it is not let through.
    // The last level is the files themselves, each checked by name however many there are: `git add *` in a folder
    // of 250 files asked about secret files there were none of. Only folders past the first 200 are not followed.
    if (budget < 0 || (!last && next.length > 200)) unknown = true
    current = last ? next : next.slice(0, 200)
    if (!current.length || budget < 0) break
  }
  return { files: current.length && current[0] !== top ? current : [], unknown }
}

/** A file as the person would recognise it: relative inside the project, whole outside it. */
function shownFrom(root: string, file: string): string {
  const relative = path.relative(root, file)
  return relative && !relative.startsWith("..") && !path.isAbsolute(relative) ? relative : file
}

function readScript(file: string): string | undefined {
  if (remotePath(file)) return undefined
  try {
    const stat = fs.statSync(file)
    return stat.isFile() && stat.size <= 1_000_000 ? fs.readFileSync(file, "utf8") : undefined
  } catch {
    return undefined
  }
}

/** The path a file tool's JSON arguments name, if it names one. */
export function pathArgument(detail: string): string | undefined {
  try {
    const parsed = JSON.parse(detail) as { path?: unknown } | null
    return parsed && typeof parsed.path === "string" ? parsed.path : undefined
  } catch {
    return undefined
  }
}
