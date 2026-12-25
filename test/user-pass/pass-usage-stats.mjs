// Anonymous usage stats, as a new person meets them in a released build (CODEGOBLIN_VERSION=0.4.1, a fake counter):
// the first start says what is sent and sends nothing, keeping it on sends one message a day per app with only the
// five fields, turning it off sends nothing, and /status says which it is. Both apps.
// Shawn, 2026-12-12: "set up that tracker... make it very clear that it's set up. like super duper clear."
import { execFileSync } from "node:child_process"
import fs from "node:fs"
import http from "node:http"
import path from "node:path"
import { check, delay, failed, fakeModel, plain, tempDir, tui, web } from "./harness.mjs"

const received = []
const counter = http.createServer((request, response) => {
  let body = ""
  request.on("data", (chunk) => { body += chunk })
  request.on("end", () => { try { received.push(JSON.parse(body)) } catch { received.push({ unreadable: body }) } response.writeHead(204); response.end() })
})
await new Promise((resolve) => counter.listen(0, "127.0.0.1", resolve))
// The harness turns usage stats off for every pass (DO_NOT_TRACK=1); this one acts as a released build instead.
// A built program (CG_BIN) reports its own version, whatever the environment says.
const VERSION = process.env.CG_BIN ? execFileSync(process.env.CG_BIN, ["--version"], { encoding: "utf8" }).trim() : "0.4.1"
const released = { CODEGOBLIN_VERSION: VERSION, DO_NOT_TRACK: "", CODEGOBLIN_USAGE_URL: `http://127.0.0.1:${counter.address().port}/v1/start`, CODEGOBLIN_DISABLE_AUTOUPDATE: "1" }
const model = await fakeModel(async () => ({ text: "ok" }))
const screenOf = (t) => plain(t.out.split("\x1b[2J").at(-1)).replace(/\r/g, "")
const waitFor = async (test, ms) => { for (let waited = 0; waited < ms; waited += 100) { if (test()) return true; await delay(100) } return test() }
const FIELDS = '["arch","install","os","surface","version"]'
const cwd = tempDir("cg-usage-project-")

try {
  // ---- terminal app: first start, keep it on ----
  const kept = tempDir("cg-usage-kept-")
  let t = await tui({ model, cwd, profile: kept, extraEnv: released })
  const asked = await waitFor(() => /Anonymous usage stats/.test(screenOf(t)) && /Keep it on/.test(screenOf(t)), 10000)
  const first = screenOf(t)
  check("terminal, first start: a dialog says what is sent", asked && /one anonymous "app started" message a day/.test(first) && /random id/.test(first), first.split("\n").filter((line) => /usage|Sent|Never|Nothing/.test(line)).join(" | "))
  check("terminal, first start: ...what never is, and how to turn it off", /Never/.test(first) && /prompts, answers, code, files, paths or keys/.test(first) && /DO_NOT_TRACK=1/.test(first) && /Turn it off/.test(first))
  check("terminal, first start: nothing was sent", received.length === 0, JSON.stringify(received))
  t.write("\r"); await delay(700)
  check("keeping it on says how to turn it off later", /usage stats on - \/settings turns them off/.test(screenOf(t)))
  t.kill(); await delay(800)

  t = await tui({ model, cwd, profile: kept, extraEnv: released })
  await waitFor(() => received.length >= 1, 8000)
  await delay(800)
  check("terminal, second start: no dialog this time", !/Keep it on/.test(screenOf(t)))
  check("terminal, second start: one message, with only the five fields", received.length === 1 && JSON.stringify(Object.keys(received[0]).sort()) === FIELDS && received[0].surface === "terminal" && received[0].version === VERSION, JSON.stringify(received))
  t.write("/status"); await delay(300); t.write("\r"); await delay(900)
  check("terminal /status: usage stats on, and what that means", /usage stats\s+on - one anonymous "app started" a day/.test(screenOf(t)), screenOf(t).split("\n").filter((line) => /usage/.test(line)).join(" | "))
  t.kill(); await delay(800)

  // ---- web app, same profile: the notice was already seen, so it sends ----
  let w = await web({ model, cwd, profile: kept, extraEnv: released })
  await waitFor(() => received.length >= 2, 8000)
  check("web, same profile: one message for the web app, the same random id", received.length === 2 && received[1].surface === "web" && received[1].install === received[0].install && JSON.stringify(Object.keys(received[1]).sort()) === FIELDS, JSON.stringify(received))
  check("web, same profile: no notice again", !/sends one anonymous/.test(await w.thread()))
  await w.send("/status", 900)
  check("web /status: usage stats on", /usage stats on - one anonymous "app started" a day/.test(await w.note()), await w.note())
  await w.close(); await delay(800)

  // ---- terminal app, a new person who turns it off ----
  const off = tempDir("cg-usage-off-")
  t = await tui({ model, cwd, profile: off, extraEnv: released })
  await waitFor(() => /Turn it off/.test(screenOf(t)), 10000)
  t.write("\x1b[B"); await delay(250); t.write("\r"); await delay(700)
  const saved = JSON.parse(fs.readFileSync(path.join(off, "state", "settings.json"), "utf8"))
  check("turning it off is saved in settings", saved.usageStats === false, JSON.stringify(saved))
  check("turning it off is said", /anonymous usage stats off - nothing will be sent/.test(screenOf(t)))
  t.kill(); await delay(800)
  const before = received.length
  t = await tui({ model, cwd, profile: off, extraEnv: released })
  await delay(3000)
  t.write("/status"); await delay(300); t.write("\r"); await delay(900)
  check("turned off: the next start sends nothing", received.length === before, JSON.stringify(received.slice(before)))
  check("turned off: /status says so", /usage stats\s+off - turned off in settings/.test(screenOf(t)))
  t.kill(); await delay(800)

  // ---- web app first: the notice is the first thing on the page ----
  const webFirst = tempDir("cg-usage-web-")
  const sentBefore = received.length
  w = await web({ model, cwd, profile: webFirst, extraEnv: released })
  await w.page.waitForFunction(() => /sends one anonymous/.test(document.querySelector("#thread")?.textContent ?? ""), null, { timeout: 8000 }).catch(() => {})
  const thread = await w.thread()
  check("web, first start: the page says what is sent, what never is, and how to turn it off", /sends one anonymous "app started" message a day/.test(thread) && /Never your prompts, answers, code, files, paths or keys/.test(thread) && /Nothing was sent this time/.test(thread) && /DO_NOT_TRACK=1/.test(thread), thread.slice(0, 400))
  check("web, first start: nothing was sent", received.length === sentBefore)
  // The setting is where the notice says it is.
  await w.send("/settings", 900)
  const panel = (await w.page.locator("dialog[open]").first().innerText().catch(() => "")).replace(/\s+/g, " ")
  check("web settings: the switch is there, with what it sends", /Anonymous usage stats/.test(panel) && /Never your prompts/.test(panel), panel.slice(0, 200))
  check("no page errors", w.errors.length === 0, w.errors.join(" | "))
  await w.close()
} catch (error) {
  check("pass", false, error.stack ?? String(error))
} finally {
  model.close()
  counter.close()
}

console.log(failed() ? failed() + " FAILED" : "all passed")
process.exit(failed() ? 1 : 0)
