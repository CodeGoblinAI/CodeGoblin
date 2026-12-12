import { exitSaid } from "./machine"
import path from "node:path"
import type { ChildProcess } from "node:child_process"
import { shellCommand, spawn } from "../platform/process"
import { killTree, shellEnvironment } from "./tools"
import { endWithApp, endedAlready } from "../platform/reaper"
import { describeLeft, endLeft, endLeftSoon, leftBehind, leftBehindNow, leftVerb, type Left } from "../platform/process-tree"

/**
 * Background jobs: commands that keep running while the agent carries on.
 *
 * The shell tool waits for its command and ends it after a timeout, which is right for a test run and wrong
 * for a dev server, a watcher or a long build: the model either lost thirty seconds and the server with it,
 * or could not start one at all. A job is started, answers at once with its first output, and is then read
 * (job_output) and ended (job_stop) by id.
 *
 * Jobs belong to this process and to the project folder they were started in. They end when CG-Next closes -
 * nothing is left running that nobody can see - and the person can list and stop them with /jobs.
 */

/** How much of a job's output is kept: the end of it, which is where a server says what is happening now. */
const KEEP = 400_000
/** A runaway loop of servers is a mistake, not a workload. */
export const MAX_RUNNING = 8
/** Finished jobs kept so their last output can still be read. */
const MAX_FINISHED = 20
/** How long a new job is watched before the tool answers: long enough to catch "command not found". */
const FIRST_LOOK_MS = 1500
const MAX_WAIT_MS = 120_000
/**
 * Output can still be arriving when a command's own process ends. Past this, what keeps its output open is
 * something it started and left running (`start /b …`, `… &`), and the command is not waited on any longer.
 */
const DRAIN_MS = 500
const NEWLINE = String.fromCharCode(10)

/**
 * A child's output as text, whole characters only.
 *
 * Each chunk used to be decoded on its own, so a character that straddled two chunks - é, 日, an emoji - came
 * out as two replacement marks: 300,000 characters of accented output had sixteen. stdout and stderr each
 * keep their own unfinished character, and what is left when a stream ends is handed on then.
 */
function readText(child: ReturnType<typeof spawn>, take: (text: string) => void) {
  for (const stream of [child.stdout, child.stderr]) {
    if (!stream) continue
    const decoder = new TextDecoder()
    stream.on("data", (chunk: Buffer) => { const text = decoder.decode(chunk, { stream: true }); if (text) take(text) })
    stream.on("end", () => { const rest = decoder.decode(); if (rest) take(rest) })
  }
}

type Job = {
  id: string
  command: string
  root: string
  startedAt: number
  endedAt?: number
  exitCode?: number | null
  /** Ended by job_stop, /jobs or the app closing, rather than by itself. */
  stopped?: boolean
  /** The kept end of the output; `total` counts every character there ever was. */
  output: string
  total: number
  /** How far the model has read, as a count from the very start. */
  seen: number
  /** Whether the model has been told this job ended. */
  told: boolean
  child: { pid?: number; kill: () => boolean }
  waiters: Set<() => void>
  /** When the command's own process ended, while something it started still holds its output open. */
  exitedAt?: number
  exitCode0?: number | null
  /** What it left running, as last found. */
  left?: Left[]
}

export type JobInfo = {
  id: string
  command: string
  running: boolean
  startedAt: number
  endedAt?: number
  exitCode?: number | null
  stopped: boolean
  lines: number
}

const jobs = new Map<string, Job>()
let counter = 0
let hooked = false

/**
 * Commands being waited for right now, each with the way to stop waiting for it.
 *
 * A person watching a build crawl should not have to choose between sitting through the wait and stopping
 * the whole answer. Sending the command to the background ends the wait at once: it carries on as a job, and
 * the model is told so and goes on with something else, exactly as if its own wait had run out.
 */
type Waited = { command: string; root: string; startedAt: number; background: (why: string) => boolean; kill: () => void }
const waited = new Set<Waited>()

/** The commands an answer is waiting on in this folder (all folders when none is given). */
export function foregroundCommands(root?: string): { command: string; startedAt: number }[] {
  return [...waited].filter((each) => !root || sameRoot(each.root, root)).map(({ command, startedAt }) => ({ command, startedAt }))
}

/** Stops waiting for every command being waited on here; each carries on as a background job. Returns how many. */
export function sendToBackground(root?: string): number {
  let sent = 0
  for (const each of [...waited]) if ((!root || sameRoot(each.root, root)) && each.background("sent to the background by the user")) sent++
  return sent
}

/**
 * Called when a background job ends by itself - not when it is stopped, and not when the app closes. This is
 * how a conversation that has gone quiet hears that the build it was waiting for has finished.
 */
const endListeners = new Set<(job: JobInfo) => void>()
export function onJobEnded(listener: (job: JobInfo) => void): () => void {
  endListeners.add(listener)
  return () => endListeners.delete(listener)
}
function announce(job: Job) {
  if (job.stopped || !job.id) return
  for (const listener of [...endListeners]) { try { listener(info(job)) } catch {} }
}

/**
 * Nothing started here outlives the app: background jobs, and commands still being waited for.
 *
 * Closing the terminal window ends the app by a signal (SIGHUP; on Windows the window's close event arrives
 * as one), and an ending by signal runs no exit handlers. The commands it started have hidden consoles of
 * their own on Windows, and process groups of their own elsewhere, so they never heard of it either: a dev
 * server and a command still running were both found alive after the window closed, invisible, one of them
 * holding its port. So those signals end everything first. Windows allows a few seconds for it.
 */
function hookExit() {
  if (hooked) return
  hooked = true
  process.on("exit", () => stopEverything())
  for (const signal of ["SIGHUP", "SIGBREAK"] as const) {
    process.on(signal, () => {
      stopEverything()
      // Left to its default, the signal would have ended the app; an app that also listens for it ends itself.
      if (process.listenerCount(signal) === 1) process.exit(128 + (signal === "SIGHUP" ? 1 : 21))
    })
  }
}

/** Ends every job and every command being waited for, in every folder. */
export function stopEverything(): void {
  for (const each of [...waited]) { try { each.kill() } catch {} }
  stopAllJobs()
}

const sameRoot = (a: string, b: string) => path.resolve(a).toLowerCase() === path.resolve(b).toLowerCase()
const running = (job: Job) => job.endedAt === undefined
const wake = (job: Job) => { for (const waiter of [...job.waiters]) waiter() }

function info(job: Job): JobInfo {
  return {
    id: job.id, command: job.command, running: running(job), startedAt: job.startedAt, stopped: job.stopped === true,
    ...(job.endedAt !== undefined ? { endedAt: job.endedAt, exitCode: job.exitCode ?? null } : {}),
    lines: job.output ? job.output.split(NEWLINE).length : 0,
  }
}

/** "3s", "4m 10s", "2h 5m". */
export function ago(ms: number): string {
  const seconds = Math.max(0, Math.round(ms / 1000))
  if (seconds < 60) return seconds + "s"
  if (seconds < 3600) return Math.floor(seconds / 60) + "m" + (seconds % 60 ? " " + (seconds % 60) + "s" : "")
  return Math.floor(seconds / 3600) + "h" + (Math.floor((seconds % 3600) / 60) ? " " + Math.floor((seconds % 3600) / 60) + "m" : "")
}

function state(job: Job): string {
  if (running(job) && job.exitedAt !== undefined) {
    const code = job.exitCode0 === 0 ? "" : ` with exit code ${exitSaid(job.exitCode0)}`
    return `the command ended${code} after ${ago(job.exitedAt - job.startedAt)}; ${describeLeft(job.left ?? [])} that it started ${leftVerb(job.left ?? [])} still running`
  }
  if (running(job)) return "running for " + ago(Date.now() - job.startedAt)
  const how = job.stopped ? "stopped" : job.exitCode === 0 ? "finished, exit code 0" : "ended with exit code " + exitSaid(job.exitCode)
  return how + " after " + ago(job.endedAt! - job.startedAt)
}

/** Resolves when the job says something new, ends, the wait runs out or the turn is stopped. */
function wait(job: Job, ms: number, signal?: AbortSignal): Promise<void> {
  if (!running(job) || ms <= 0 || signal?.aborted) return Promise.resolve()
  return new Promise((resolve) => {
    const done = () => {
      clearTimeout(timer)
      job.waiters.delete(done)
      signal?.removeEventListener("abort", done)
      resolve()
    }
    const timer = setTimeout(done, ms)
    job.waiters.add(done)
    signal?.addEventListener("abort", done, { once: true })
  })
}

/** What the model has not read yet, and marks it read. */
function unread(job: Job): string {
  const start = job.total - job.output.length
  const lost = Math.max(0, start - job.seen)
  const text = job.output.slice(Math.max(0, job.seen - start))
  job.seen = job.total
  return (lost ? `… ${lost} earlier characters were not kept …` + NEWLINE : "") + text
}

function forget() {
  const finished = [...jobs.values()].filter((job) => !running(job))
  for (const job of finished.slice(0, Math.max(0, finished.length - MAX_FINISHED))) jobs.delete(job.id)
}

/** Jobs of this project (all of them when no folder is given), oldest first. */
export function listJobs(root?: string): JobInfo[] {
  return [...jobs.values()].filter((job) => !root || sameRoot(job.root, root)).map(info)
}

export const runningJobs = (root?: string) => listJobs(root).filter((job) => job.running).length

/** The last lines of a job's output, for a person to look at. */
export function jobTail(id: string, lines = 40): string {
  const job = jobs.get(id)
  if (!job) return ""
  return job.output.replace(/\r\n?/g, NEWLINE).trimEnd().split(NEWLINE).slice(-lines).join(NEWLINE)
}

/**
 * Starts a command that keeps running. Answers after a first look, so a command that fails at once is seen
 * to fail here rather than three calls later.
 */
export async function startJob(command: string, root: string, options: { signal?: AbortSignal; firstLookMs?: number } = {}): Promise<string> {
  if (!command.trim()) return "error: empty command"
  if (options.signal?.aborted) return "stopped by the user before it ran"
  if (runningJobs() >= MAX_RUNNING) {
    return `error: ${MAX_RUNNING} background jobs are already running - job_output lists them; stop one with job_stop first`
  }
  hookExit()

  const isWindows = process.platform === "win32"
  const shell = shellCommand(command)
  const child = spawn(shell.argv, { cwd: root, stdio: ["ignore", "pipe", "pipe"], env: shellEnvironment(), detached: !isWindows, ...shell.options })
  const job: Job = { id: "job" + ++counter, command, root, startedAt: Date.now(), output: "", total: 0, seen: 0, told: false, child, waiters: new Set() }
  jobs.set(job.id, job)
  trackForApp(job, child)

  const take = (text: string) => {
    job.total += text.length
    job.output += text
    if (job.output.length > KEEP * 1.5) job.output = job.output.slice(-KEEP)
    wake(job)
  }
  const end = (code: number | null) => {
    if (!running(job)) return
    job.endedAt = Date.now()
    job.exitCode = code
    wake(job)
    forget()
    announce(job)
  }
  readText(child, take)
  child.once("error", (error: Error) => { take("error: " + error.message); end(null) })
  child.once("close", (code: number | null) => end(code))
  // Its own process ended and its output is still open: something it started is holding it. Named, for /jobs and job_output.
  child.once("exit", (code: number | null) => {
    if (!running(job)) return
    job.exitedAt = Date.now()
    job.exitCode0 = code
    setTimeout(() => {
      if (running(job) && child.pid) void leftBehind(child.pid, job.startedAt).then((left) => { if (running(job)) holdLeft(job, left) })
    }, DRAIN_MS).unref?.()
  })

  // Until it ends or the look is over; output alone does not cut the look short, so a quick failure shows whole.
  const until = Date.now() + (options.firstLookMs ?? FIRST_LOOK_MS)
  while (running(job) && Date.now() < until && !options.signal?.aborted) await wait(job, until - Date.now(), options.signal)

  const first = unread(job).trim()
  if (!running(job)) {
    job.told = true
    return `${job.id} ended straight away (${state(job)}): ${command}` + NEWLINE + (first || "(no output)")
  }
  return (
    `started ${job.id} in the background: ${command}` + NEWLINE +
    (first ? first + NEWLINE : "(no output yet)" + NEWLINE) +
    `(still running. job_output with id "${job.id}" reads what it prints next - give it "until" to wait for a line such as the one a server prints when it is ready; job_stop ends it. It ends when CG-Next closes.)`
  )
}

/** How much of a waited-for command's output is handed back: the whole of it up to this, then its two ends. */
const MAX_KEPT = 4_000_000

/**
 * Runs a command and waits for it - but only so long.
 *
 * A command that outlives its wait used to be killed, which threw away whatever it had done and taught
 * models to ask for enormous timeouts; then a loop over far more files than anyone expected held the whole
 * turn, with the model unable to notice. Now the wait ending does not end the command: it becomes a
 * background job, and the model gets back what it has printed so far and the job's id. From there it is the
 * model's call - read on, wait longer, or stop it and do the thing another way.
 *
 * `onOutput` is given everything the command prints as it prints it, so a person can watch.
 */
export async function runForeground(
  command: string,
  root: string,
  options: { timeoutMs: number; signal?: AbortSignal; onOutput?: (text: string) => void },
): Promise<string> {
  if (!command.trim()) return "error: empty command"
  if (options.signal?.aborted) return "stopped by the user before it ran"

  const isWindows = process.platform === "win32"
  const shell = shellCommand(command)
  // Its own process group off Windows, so ending it ends everything it started.
  const child = spawn(shell.argv, { cwd: root, stdio: ["ignore", "pipe", "pipe"], env: shellEnvironment(), detached: !isWindows, ...shell.options })
  // Not in the list of jobs unless it outlives the wait.
  const job: Job = { id: "", command, root, startedAt: Date.now(), output: "", total: 0, seen: 0, told: false, child, waiters: new Set() }
  trackForApp(job, child)
  let whole = ""
  let waiting = true

  return new Promise<string>((resolve) => {
    let settled = false
    const bounded = (text: string) => text.length > MAX_KEPT ? text.slice(0, MAX_KEPT / 2) + `\n… ${text.length - MAX_KEPT} characters dropped …\n` + text.slice(-MAX_KEPT / 2) : text
    // kill: "soon" ends it without holding up the app (the answer does not wait for that); "now" waits, for an
    // app on its way out, which would be gone before a query it did not wait for answered.
    const finish = (text: string, kill: false | "soon" | "now" = false) => {
      if (settled) return
      settled = true
      waiting = false
      clearTimeout(timer)
      options.signal?.removeEventListener("abort", onStop)
      waited.delete(entry)
      if (kill === "now") endEverything(job)
      else if (kill === "soon") void endEverythingSoon(job)
      resolve(bounded(text))
    }

    const take = (text: string) => {
      job.total += text.length
      job.output += text
      if (job.output.length > KEEP * 1.5) job.output = job.output.slice(-KEEP)
      if (waiting) {
        whole += text
        // A command that never stops printing must not grow this without limit: past twice the bound, the middle goes.
        if (whole.length > MAX_KEPT * 2) whole = whole.slice(0, MAX_KEPT / 2) + `\n… output dropped …\n` + whole.slice(-MAX_KEPT / 2)
        try { options.onOutput?.(text) } catch {}
      }
      wake(job)
    }
    const end = (code: number | null) => {
      if (running(job)) {
        job.endedAt = Date.now()
        job.exitCode = code
        wake(job)
        if (job.id) { forget(); announce(job) }
      }
      finish((whole.trim() || "(no output)") + (code === 0 ? "" : NEWLINE + `exit code ${exitSaid(code)}`))
    }

    /** Stops waiting and leaves it running as a job: when the wait runs out, or when the person says so. */
    const carryOn = (why?: string): boolean => {
      if (settled) return false
      const waitedFor = ago(why ? Date.now() - job.startedAt : options.timeoutMs)
      if (runningJobs() >= MAX_RUNNING) {
        // Asked for by the person, with no room for another job: keep waiting rather than end it.
        if (why) return false
        finish(whole + NEWLINE + `... ended after ${waitedFor}: it was still running, and ${MAX_RUNNING} background jobs are already running, so it could not be left to carry on (job_output lists them)`, "soon")
        return false
      }
      // It carries on, as a job. What it has printed so far is in this answer, so job_output starts after it.
      job.id = "job" + ++counter
      job.seen = job.total
      jobs.set(job.id, job)
      hookExit()
      finish(
        (whole.trim() ? whole.trimEnd() + NEWLINE : "(no output yet)" + NEWLINE) +
        (why ? `... ${why} after ${waitedFor}. It was not stopped: it carries on in the background as ${job.id}.` : `... still running after ${waitedFor}. It was not stopped: it carries on in the background as ${job.id}.`) + NEWLINE +
        `(job_output with id "${job.id}" reads what it prints next - wait_ms waits for more, "until" for a particular line; job_stop ends it.)`,
      )
      return true
    }
    const entry: Waited = { command, root, startedAt: job.startedAt, background: (why) => carryOn(why), kill: () => finish("stopped: CG-Next closed", "now") }
    hookExit()
    waited.add(entry)
    const timer = setTimeout(() => { carryOn() }, options.timeoutMs)
    // Stopping the turn ends a command that is being waited for.
    const onStop = () => finish("stopped by the user" + (whole.trim() ? NEWLINE + whole.trim() : ""), "soon")
    options.signal?.addEventListener("abort", onStop, { once: true })

    /**
     * The command has ended but something it started still holds its output open - `start /b`, `&`. That is not
     * waited for: the answer is what it printed and how it ended, and what it left is kept as a job, so it can be
     * read and stopped. It used to be waited on until the time limit, and then could not be stopped at all.
     */
    const leftRunning = async (code: number | null) => {
      const left = child.pid ? await leftBehind(child.pid, job.startedAt) : []
      if (settled || !running(job)) return
      holdLeft(job, left)
      const ended = (whole.trim() || "(no output)") + (code === 0 ? "" : NEWLINE + `exit code ${exitSaid(code)}`) + NEWLINE
      const what = describeLeft(left) + " that it started " + leftVerb(left)
      if (runningJobs() >= MAX_RUNNING) {
        finish(ended + `(the command has ended, but ${what} still running; it is not kept as a job, because ${MAX_RUNNING} are already running)`)
        return
      }
      job.id = "job" + ++counter
      job.seen = job.total
      jobs.set(job.id, job)
      hookExit()
      finish(ended + `(the command has ended, but ${what} still running and holding its output open, so it was not waited for. It is kept as ${job.id}: job_output reads anything more it prints, job_stop ends it.)`)
    }

    readText(child, take)
    child.once("error", (error: Error) => {
      if (running(job)) { job.endedAt = Date.now(); job.exitCode = null; wake(job) }
      finish("error: " + error.message)
    })
    child.once("close", (code: number | null) => end(code))
    child.once("exit", (code: number | null) => {
      if (!running(job)) return
      job.exitedAt = Date.now()
      job.exitCode0 = code
      setTimeout(() => {
        if (!running(job) || !child.pid) return
        if (!settled) void leftRunning(code)
        // Already handed over as a job (it outlived its wait): what it left is still found and held, so job_stop
        // and a hard close can end it.
        else void leftBehind(child.pid, job.startedAt).then((left) => { if (running(job)) holdLeft(job, left) })
      }, DRAIN_MS).unref?.()
    })
  })
}

/** What a job has printed since it was last read. With no id, the list of this project's jobs. */
export async function readJob(args: { id?: unknown; wait_ms?: unknown; until?: unknown }, root: string, signal?: AbortSignal): Promise<string> {
  const mine = [...jobs.values()].filter((job) => sameRoot(job.root, root))
  const id = typeof args.id === "string" ? args.id.trim() : ""
  if (!id) {
    if (!mine.length) return "no background jobs in this project (shell with background: true starts one)"
    for (const job of mine) if (!running(job)) job.told = true
    return mine.map((job) => `${job.id}  ${state(job)}  ${job.command}`).join(NEWLINE)
  }
  const job = mine.find((each) => each.id === id)
  if (!job) {
    const known = mine.map((each) => each.id).join(", ")
    return `error: no job called ${id} - ` + (known ? `this project has ${known}` : "this project has none; jobs end when CG-Next closes, so one from an earlier session is gone and has to be started again")
  }

  const needle = typeof args.until === "string" && args.until ? args.until.toLowerCase() : ""
  const asked = Number(args.wait_ms)
  const waitMs = Math.min(MAX_WAIT_MS, Number.isFinite(asked) && asked > 0 ? asked : needle ? 15_000 : 0)
  // Looked for in everything kept, not only what is unread: the line a model waits for has often been
  // handed to it already, in the answer that started the job.
  const found = () => !needle || job.output.toLowerCase().includes(needle)
  const deadline = Date.now() + waitMs
  const before = job.total
  // Waiting for a line: until it is there. Waiting without one: until anything new is there.
  while (running(job) && Date.now() < deadline && !signal?.aborted && (needle ? !found() : job.total === before)) {
    await wait(job, deadline - Date.now(), signal)
  }
  // A line rarely arrives alone; give the rest of it a moment.
  if (running(job) && job.total !== before && !signal?.aborted) await new Promise((resolve) => setTimeout(resolve, 150))

  const missed = !needle ? "" : found() ? ` - "${args.until}" is in its output` : ` - "${args.until}" has not appeared` + (running(job) ? " yet" : "")
  const text = unread(job).trimEnd()
  if (!running(job)) job.told = true
  return `${job.id}: ${state(job)}${missed}` + NEWLINE + (text || "(nothing new since it was last read)")
}

/** Ends a job, waited for in step: for an app on its way out. */
function endJob(job: Job) {
  if (!running(job)) return
  job.stopped = true
  endEverything(job)
}

/**
 * Ends a command and everything it started. Its own process gone, ending the tree from its number finds nothing
 * on Windows - or, the number since given to another process, ends that one: what it left is found by the number
 * they still give as their parent. Elsewhere the process group outlives its first process, and killTree ends it.
 * Stopping a waited-for command (Esc) after its shell had exited used to leave a `start /b` server running.
 */
function endEverything(job: Job) {
  if (afterShell(job)) {
    // What was already found stands in when the query finds nothing (it failed, or timed out).
    const left = leftBehindNow(job.child.pid!, job.startedAt)
    endLeft(left.length ? left : job.left ?? [])
    return
  }
  killTree(job.child)
}

/**
 * The same without holding up the app, for Esc and job_stop. Finding what is left takes a PowerShell query of
 * a second or more on Windows (up to its 15 s limit on a busy machine); done in step, it froze the web server for
 * every conversation and the terminal app's screen on each stop. Only an app on its way out still waits for it.
 */
function endEverythingSoon(job: Job): Promise<void> {
  if (!afterShell(job)) { killTree(job.child); return Promise.resolve() }
  return leftBehind(job.child.pid!, job.startedAt).then((left) => endLeftSoon(left.length ? left : job.left ?? []))
}

/** Its shell has exited on Windows: what is left is found by the shell's number, not ended from it. */
const afterShell = (job: Job) => job.exitedAt !== undefined && process.platform === "win32" && !!job.child.pid

/**
 * Held by the reaper, which ends them if the app is closed hard: the command's own process until it exits - after
 * that its number may be given to an unrelated process, which the reaper would then end - and from then on what
 * it left running, until its output closes.
 */
function trackForApp(job: Job, child: ChildProcess) {
  endWithApp(child.pid)
  // Windows: let go of the shell's number once what it left has been looked for (holdLeft), and in any case a
  // short while after it exits - a lookup that never ran, or ran and timed out, must not keep a number that
  // Windows may give to an unrelated process, which a hard close would then end with its children.
  if (process.platform === "win32") child.once("exit", () => { setTimeout(() => endedAlready(child.pid), RELEASE_AFTER_EXIT_MS).unref?.() })
  child.once("close", () => {
    endedAlready(child.pid)
    for (const each of job.left ?? []) endedAlready(each.pid)
  })
}

/**
 * What a command left running, kept on the job and held by the reaper in its place. On Windows its own number is let
 * go only now that they are held - its number may be given to another process - and kept when nothing was found:
 * the reaper's sweep by parent number still finds them from it. Off Windows the number is the process group's,
 * which is not given out while the group lives, so it stays until the output closes.
 */
function holdLeft(job: Job, left: Left[]) {
  job.left = left
  for (const each of left) endWithApp(each.pid)
  if (process.platform === "win32") endedAlready(job.child.pid)
}

/** How long after a shell exits its number is still held, at most (see trackForApp). */
const RELEASE_AFTER_EXIT_MS = 20_000

/**
 * Ends a job and everything it started. The answer starts with the job, not with "stopped": every surface
 * reads a result that starts with "stopped" as a call the person cut short.
 */
export async function stopJob(id: string, root?: string): Promise<string> {
  const job = jobs.get(id.trim())
  if (!job || (root && !sameRoot(job.root, root))) return `error: no job called ${id.trim() || "(nothing)"}`
  if (!running(job)) { job.told = true; return `${job.id} had already ended (${state(job)})` }
  job.stopped = true
  // Waited for, but not in step: the app goes on answering while what it left is found and ended.
  await endEverythingSoon(job)
  // Then a moment for its output to close, which is what says it has ended.
  const until = Date.now() + 3000
  while (running(job) && Date.now() < until) await wait(job, until - Date.now())
  if (running(job)) return `error: ${job.id} was told to stop and has not ended yet`
  job.told = true
  const last = unread(job).trim().split(NEWLINE).slice(-10).join(NEWLINE)
  return `${job.id} stopped: ${job.command}` + (last ? NEWLINE + last : "")
}

/** Ends every running job (of one project, or all). Returns how many. Safe in an exit handler. */
export function stopAllJobs(root?: string): number {
  let count = 0
  for (const job of jobs.values()) {
    if (!running(job) || (root && !sameRoot(job.root, root))) continue
    endJob(job)
    count++
  }
  return count
}

/**
 * Jobs that ended without the model being told, as a note for its next tool result. A server that died while
 * the model was editing files is something it has to hear about without asking.
 */
export function endedUntold(root: string, onlyByItself = false): string {
  // `onlyByItself`: for waking an idle conversation, where a job the person stopped by hand is not news.
  const ended = [...jobs.values()].filter((job) => sameRoot(job.root, root) && !running(job) && !job.told && !(onlyByItself && job.stopped))
  for (const job of ended) job.told = true
  return ended.map((job) => `(background ${job.id} - ${job.command} - ${state(job)}. job_output with id "${job.id}" shows its last output.)`).join(NEWLINE)
}

/** What an idle conversation is sent when a job ends by itself: the note, and what to do about it. */
export function wakeMessage(note: string): string {
  return note + NEWLINE + NEWLINE + "The background job above has ended. Carry on with what you were doing, or say what this means if nothing is left to do."
}

/**
 * That message as the person sees it: a notice from the app, not a "you" message - Shawn read the old one as the app
 * prompting on his behalf. One line a job, its state before its (often long) command.
 */
export function wakeDisplay(content: string): string {
  const jobs = content.split(NEWLINE)
    .map((line) => /^\(background (\S+) - (.*) - (.*?)\. job_output with id "[^"]*" shows its last output\.\)$/.exec(line))
    .filter((found): found is RegExpExecArray => !!found)
    .map(([, id, command, how]) => id + " " + how + ": " + command)
  if (!jobs.length) return "a background job ended - the model was told, so it can carry on"
  return (jobs.length === 1 ? "a background job ended" : jobs.length + " background jobs ended") + " - the model was told, so it can carry on" + NEWLINE + jobs.join(NEWLINE)
}

/** Tests only: forget everything, ending what runs. */
export function resetJobs() {
  stopAllJobs()
  jobs.clear()
  counter = 0
}
