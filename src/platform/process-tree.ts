import { execFile, spawnSync } from "node:child_process"
import { systemTool } from "./system-tool"

/**
 * What a command left running after its own process ended.
 *
 * `start /b cmd /c "server > log.txt"` on Windows, or `server &` elsewhere, ends the shell at once and leaves
 * the server running - holding the shell's output open, because it was handed it. Waiting for that output to
 * close waited for the server: a real model's 35-second command was waited on for its whole 2.5-minute limit,
 * eight times in one evening. And stopping it ended nothing: on Windows the tree is found from the shell's
 * process, which was gone, so `taskkill /T` found nothing and the server ran on for another 48 minutes.
 *
 * Elsewhere the command is its own process group, which outlives its first process, so the group is what is
 * left. On Windows a process keeps the number of the parent that started it after that parent ends, so what is
 * left is found by that number - and by its start time, since a number is given out again once it is free.
 */
export type Left = { pid: number; name: string }
type Row = { pid: number; parent: number; started: number; name: string }

const WINDOWS_QUERY =
  "Get-CimInstance Win32_Process | ForEach-Object { '{0}|{1}|{2}|{3}' -f $_.ProcessId, $_.ParentProcessId, " +
  "$(if ($_.CreationDate) { ([DateTimeOffset]$_.CreationDate).ToUnixTimeMilliseconds() } else { 0 }), $_.Name }"
const UNIX_QUERY = ["-A", "-o", "pid=,pgid=,comm="]

/** Windows PowerShell 5.1 with only its own module folders, so CimCmdlets loads whatever started CG-Next. */
function queryEnv(): NodeJS.ProcessEnv {
  const env = { ...process.env }
  for (const name of Object.keys(env)) if (name.toLowerCase() === "psmodulepath") delete env[name]
  return env
}

function parseWindows(text: string): Row[] {
  return text.split(/\r?\n/).flatMap((line) => {
    const [pid, parent, started, ...name] = line.trim().split("|")
    const row = { pid: Number(pid), parent: Number(parent), started: Number(started), name: name.join("|") }
    return Number.isSafeInteger(row.pid) && row.pid > 0 && Number.isSafeInteger(row.parent) ? [row] : []
  })
}

function parseUnix(text: string): Row[] {
  return text.split(/\r?\n/).flatMap((line) => {
    const match = line.trim().match(/^(\d+)\s+(\d+)\s+(.*)$/)
    // The group stands in for the parent: everything in the command's group is what it left.
    return match ? [{ pid: Number(match[1]), parent: Number(match[2]), started: 0, name: match[3]!.split("/").pop() ?? match[3]! }] : []
  })
}

/**
 * Everything still running that `root` started at or after `startedAt`, now that `root` itself has ended.
 * Windows: its descendants by recorded parent, each started after its parent (a parent number given to a new
 * process is not followed into that process's children). Elsewhere: the members of its process group.
 */
export function leftFrom(rows: Row[], root: number, startedAt: number, platform = process.platform): Left[] {
  const self = process.pid
  if (platform !== "win32") return rows.filter((row) => row.parent === root && row.pid !== root && row.pid !== self).map(({ pid, name }) => ({ pid, name }))
  // The root's number held by a live process means it was given out again: children that one started are its own.
  const reused = rows.find((row) => row.pid === root)
  const found: Left[] = []
  const queue: { pid: number; started: number; before: number }[] = [{ pid: root, started: startedAt - 2000, before: reused ? reused.started : Infinity }]
  const seen = new Set<number>([root, self])
  while (queue.length) {
    const parent = queue.shift()!
    for (const row of rows) {
      if (row.parent !== parent.pid || seen.has(row.pid)) continue
      if (row.started && (row.started < parent.started - 50 || row.started >= parent.before)) continue
      seen.add(row.pid)
      found.push({ pid: row.pid, name: row.name })
      queue.push({ pid: row.pid, started: row.started || parent.started, before: Infinity })
    }
  }
  return found
}

/** What `root` left running, read without holding up the app (a second or so on Windows). [] if it cannot tell. */
export function leftBehind(root: number, startedAt: number): Promise<Left[]> {
  return new Promise((resolve) => {
    const windows = process.platform === "win32"
    const [file, args] = windows ? [systemTool("powershell.exe"), ["-NoProfile", "-NonInteractive", "-Command", WINDOWS_QUERY]] : ["ps", UNIX_QUERY]
    execFile(file, args, { windowsHide: true, encoding: "utf8", timeout: 15_000, maxBuffer: 16 * 1024 * 1024, env: windows ? queryEnv() : process.env }, (error, stdout) => {
      if (error && !stdout) return resolve([])
      resolve(leftFrom(windows ? parseWindows(stdout) : parseUnix(stdout), root, startedAt))
    })
  })
}

/** The same, waited for: for stopping, and for an app on its way out. */
export function leftBehindNow(root: number, startedAt: number): Left[] {
  const windows = process.platform === "win32"
  const listed = windows
    ? spawnSync(systemTool("powershell.exe"), ["-NoProfile", "-NonInteractive", "-Command", WINDOWS_QUERY], { windowsHide: true, encoding: "utf8", timeout: 15_000, maxBuffer: 16 * 1024 * 1024, env: queryEnv() })
    : spawnSync("ps", UNIX_QUERY, { encoding: "utf8", timeout: 15_000, maxBuffer: 16 * 1024 * 1024 })
  const text = String(listed.stdout ?? "")
  return leftFrom(windows ? parseWindows(text) : parseUnix(text), root, startedAt)
}

/** Ends each of them and what each started, without holding up the app. Resolves once taskkill has answered. */
export function endLeftSoon(left: Left[]): Promise<void> {
  if (!left.length) return Promise.resolve()
  if (process.platform !== "win32") { endLeft(left); return Promise.resolve() }
  return new Promise((resolve) => {
    execFile(systemTool("taskkill.exe"), ["/T", "/F", ...left.flatMap((each) => ["/PID", String(each.pid)])], { windowsHide: true, timeout: 15_000 }, () => resolve())
  })
}

/** Ends each of them and what each started. Waited for: for an app on its way out. */
export function endLeft(left: Left[]): void {
  if (!left.length) return
  if (process.platform === "win32") {
    spawnSync(systemTool("taskkill.exe"), ["/T", "/F", ...left.flatMap((each) => ["/PID", String(each.pid)])], { stdio: "ignore", windowsHide: true })
    return
  }
  for (const each of left) { try { process.kill(each.pid, "SIGKILL") } catch {} }
}

/** Shells and console hosts in between, named last: "frida.exe" says more than the cmd.exe that started it. */
const GO_BETWEEN = /^(?:cmd|conhost|powershell|pwsh|sh|bash|zsh|dash)(?:\.exe)?$/i

/** "is" or "are", to go after describeLeft. */
export const leftVerb = (left: Left[]) => (left.length > 1 ? "are" : "is")

/** "PING.EXE (pid 4120)", "node (pid 77) and 2 more". */
export function describeLeft(left: Left[]): string {
  if (!left.length) return "something"
  const ordered = [...left].sort((a, b) => Number(GO_BETWEEN.test(a.name)) - Number(GO_BETWEEN.test(b.name)))
  const named = (each: Left) => `${each.name || "a process"} (pid ${each.pid})`
  return ordered.length === 1 ? named(ordered[0]!) : named(ordered[0]!) + ` and ${ordered.length - 1} more`
}
