import crypto from "node:crypto"
import fs from "node:fs/promises"
import path from "node:path"
import { Global } from "../platform/paths"
import { InstallationVersion } from "../platform/version"

/**
 * Anonymous usage stats: one "the app was started" a day for each of the terminal app and the web app, so the
 * people building CodeGoblin can tell whether anyone uses it. npm's download counts cannot: the same ~100 a week
 * land on every platform's package, which is mirrors and scanners, not people.
 *
 * Sent: the version, the OS, the processor type, terminal or web, and a random install id made on the first
 * start. Never: prompts, answers, code, file names, paths, keys, the model or provider, or anything about the
 * person or the machine. The server keeps no IP address; its code is telemetry/ in this repository.
 *
 * The first start sends nothing and says all this (a dialog in the terminal app, a note in the web app). After
 * that: Settings > Anonymous usage stats, DO_NOT_TRACK=1 or CODEGOBLIN_DISABLE_TELEMETRY=1 turn it off, and a
 * source checkout (a version ending in -dev, as every test run is) never sends.
 */
// The counter (telemetry/): a Cloudflare Worker on the CodeGoblin workers.dev subdomain.
const DEFAULT_URL = "https://codegoblin-usage.codegoblin.workers.dev/v1/start"

export type Surface = "terminal" | "web"
type State = { install: string; told?: boolean; sent?: Partial<Record<Surface, string>> }
const file = () => path.join(Global.Path.state, "usage-stats.json")
const today = () => new Date().toISOString().slice(0, 10)
const set = (value: string | undefined) => Boolean(value) && !/^(0|false|no)$/i.test(value!.trim())

/** The first-start notice, word for word in both apps. */
export const USAGE_NOTICE = [
  "CodeGoblin sends one anonymous \"app started\" message a day, so we can tell whether anyone uses it.",
  "Sent: the version, your OS, terminal or web, and a random id made now. Never your prompts, answers, code, files, paths or keys.",
  "Nothing was sent this time. Turn it off any time in Settings (Anonymous usage stats), or with DO_NOT_TRACK=1.",
]

/** Why nothing is sent, or undefined when it is on. */
export function usageOffBecause(setting: boolean | undefined, env: Record<string, string | undefined> = process.env, version = InstallationVersion): string | undefined {
  if (set(env.DO_NOT_TRACK)) return "DO_NOT_TRACK is set"
  if (set(env.CODEGOBLIN_DISABLE_TELEMETRY)) return "CODEGOBLIN_DISABLE_TELEMETRY is set"
  if (setting === false) return "turned off in settings"
  if (version.endsWith("-dev")) return "this is a source checkout, which never sends"
  if (!(env.CODEGOBLIN_USAGE_URL || DEFAULT_URL)) return "not set up in this build"
  return undefined
}

/** The /status row. */
export function usageStatusLine(setting: boolean | undefined): string {
  const off = usageOffBecause(setting)
  return off ? "off - " + off : "on - one anonymous \"app started\" a day (version, OS, terminal or web, random id); Settings turns it off"
}

/** Exactly what is sent - nothing else is. */
export function usagePayload(install: string, surface: Surface, version = InstallationVersion, platform = process.platform, arch = process.arch) {
  return {
    install,
    version,
    os: platform === "win32" ? "windows" : platform === "darwin" ? "macos" : platform === "linux" ? "linux" : "other",
    arch: arch === "x64" || arch === "arm64" ? arch : "other",
    surface,
  }
}

async function read(): Promise<State> {
  try {
    const state = JSON.parse(await fs.readFile(file(), "utf8")) as State
    if (typeof state.install === "string" && /^[A-Za-z0-9-]{8,64}$/.test(state.install)) return state
  } catch {}
  return { install: crypto.randomUUID() }
}
async function write(state: State) {
  await fs.mkdir(path.dirname(file()), { recursive: true })
  await fs.writeFile(file(), JSON.stringify(state, null, 2))
}

/**
 * At startup, after the app is up and never waited for. "notice": the first start - show USAGE_NOTICE and call
 * usageNoticeShown(); nothing was sent. "sent", "already" (today's went), "off" or "failed" otherwise.
 */
export async function usageStartup(
  surface: Surface,
  setting: boolean | undefined,
  /** Tests only: the environment and version to act as, since every test run is a -dev source checkout. */
  as: { env?: Record<string, string | undefined>; version?: string } = {},
): Promise<"notice" | "sent" | "already" | "off" | "failed"> {
  const env = as.env ?? process.env
  const version = as.version ?? InstallationVersion
  if (usageOffBecause(setting, env, version)) return "off"
  const state = await read()
  if (!state.told) return "notice"
  if (state.sent?.[surface] === today()) return "already"
  try {
    const response = await fetch(env.CODEGOBLIN_USAGE_URL || DEFAULT_URL, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(usagePayload(state.install, surface, version)),
      signal: AbortSignal.timeout(5000),
    })
    if (!response.ok) return "failed"
  } catch {
    return "failed"
  }
  await write({ ...state, sent: { ...state.sent, [surface]: today() } }).catch(() => {})
  return "sent"
}

/** The notice has been shown: from the next start, the day's message is sent (unless turned off). */
export async function usageNoticeShown(): Promise<void> {
  const state = await read()
  if (!state.told) await write({ ...state, told: true }).catch(() => {})
}
