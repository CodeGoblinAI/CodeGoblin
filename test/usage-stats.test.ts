import { afterAll, beforeEach, describe, expect, test } from "bun:test"
import fs from "node:fs"
import path from "node:path"
import { Global } from "../src/platform/paths"
import { USAGE_NOTICE, usageNoticeShown, usageOffBecause, usagePayload, usageStartup } from "../src/core/usage-stats"
import { requireSandbox } from "./sandbox"

// Shawn, 2026-12-12: "set up that tracker... make it very clear that it's set up". Anonymous, opt-out, said on the
// first start before anything is sent.
const stateFile = path.join(Global.Path.state, "usage-stats.json")
const received: Record<string, unknown>[] = []
let failing = false
const server = Bun.serve({
  port: 0,
  async fetch(request) {
    received.push((await request.json()) as Record<string, unknown>)
    return new Response(null, { status: failing ? 500 : 204 })
  },
})
const as = { env: { CODEGOBLIN_USAGE_URL: "http://127.0.0.1:" + server.port + "/v1/start" }, version: "0.4.1" }
afterAll(() => server.stop(true))
beforeEach(() => {
  requireSandbox(stateFile, "the usage stats tests")
  fs.rmSync(stateFile, { force: true })
  received.length = 0
  failing = false
})

describe("when nothing is sent", () => {
  test("DO_NOT_TRACK, CODEGOBLIN_DISABLE_TELEMETRY, the setting, and a source checkout each turn it off", () => {
    const url = { CODEGOBLIN_USAGE_URL: "http://x/v1/start" }
    expect(usageOffBecause(true, { ...url }, "0.4.1")).toBeUndefined()
    expect(usageOffBecause(true, { ...url, DO_NOT_TRACK: "1" }, "0.4.1")).toBe("DO_NOT_TRACK is set")
    expect(usageOffBecause(true, { ...url, DO_NOT_TRACK: "true" }, "0.4.1")).toBe("DO_NOT_TRACK is set")
    expect(usageOffBecause(true, { ...url, DO_NOT_TRACK: "0" }, "0.4.1")).toBeUndefined()
    expect(usageOffBecause(true, { ...url, CODEGOBLIN_DISABLE_TELEMETRY: "1" }, "0.4.1")).toBe("CODEGOBLIN_DISABLE_TELEMETRY is set")
    expect(usageOffBecause(false, { ...url }, "0.4.1")).toBe("turned off in settings")
    expect(usageOffBecause(true, { ...url }, "0.4.1-dev")).toContain("source checkout")
  })

  test("a released build knows where the counter is, with nothing set", () => {
    expect(usageOffBecause(true, {}, "0.4.2")).toBeUndefined()
    expect(usageOffBecause(true, {}, "0.4.2-dev")).toContain("source checkout")
  })

  test("every test run is off without being told", async () => {
    expect(await usageStartup("terminal", true)).toBe("off")
    expect(received).toHaveLength(0)
  })
})

test("what is sent is these five fields and nothing else", () => {
  expect(usagePayload("abcd-1234-efgh", "web", "0.4.1", "win32", "x64")).toEqual({ install: "abcd-1234-efgh", version: "0.4.1", os: "windows", arch: "x64", surface: "web" })
  expect(usagePayload("abcd-1234-efgh", "terminal", "0.4.1", "darwin", "arm64")).toEqual({ install: "abcd-1234-efgh", version: "0.4.1", os: "macos", arch: "arm64", surface: "terminal" })
  expect(usagePayload("abcd-1234-efgh", "terminal", "0.4.1", "freebsd" as NodeJS.Platform, "ia32")).toMatchObject({ os: "other", arch: "other" })
})

test("the notice says what is sent, what never is, and how to turn it off", () => {
  const text = USAGE_NOTICE.join(" ")
  for (const words of ["anonymous", "version", "random id", "Never your prompts", "code", "keys", "Nothing was sent this time", "Settings", "DO_NOT_TRACK=1"]) expect(text).toContain(words)
})

describe("the first start, and the ones after", () => {
  test("the first start sends nothing: the notice comes first", async () => {
    expect(await usageStartup("terminal", true, as)).toBe("notice")
    expect(await usageStartup("terminal", true, as)).toBe("notice")
    expect(received).toHaveLength(0)
  })

  test("once the notice is shown: one message a day for each app, with the same random id", async () => {
    await usageNoticeShown()
    expect(await usageStartup("terminal", true, as)).toBe("sent")
    expect(await usageStartup("terminal", true, as)).toBe("already")
    expect(await usageStartup("web", true, as)).toBe("sent")
    expect(received).toHaveLength(2)
    expect(Object.keys(received[0]!).sort()).toEqual(["arch", "install", "os", "surface", "version"])
    expect(received.map((each) => each.surface)).toEqual(["terminal", "web"])
    expect(received[0]!.install).toBe(received[1]!.install)
    expect(String(received[0]!.install)).toMatch(/^[0-9a-f-]{36}$/)
    expect(received[0]!.version).toBe("0.4.1")
  })

  test("turned off after the notice: nothing", async () => {
    await usageNoticeShown()
    expect(await usageStartup("terminal", false, as)).toBe("off")
    expect(await usageStartup("terminal", true, { ...as, env: { ...as.env, DO_NOT_TRACK: "1" } })).toBe("off")
    expect(received).toHaveLength(0)
  })

  test("a message the server refused is tried again on the next start, not counted as sent", async () => {
    await usageNoticeShown()
    failing = true
    expect(await usageStartup("terminal", true, as)).toBe("failed")
    failing = false
    expect(await usageStartup("terminal", true, as)).toBe("sent")
    expect(received).toHaveLength(2)
  })
})
