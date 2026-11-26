// The things that are not supposed to happen, on purpose: a refused key, no credit, rate limits, a provider
// failing or sending an HTML error page, a connection dropped mid-answer, an error inside the stream, a content
// filter or a refusal, an empty answer, a broken line, broken and unknown tool calls, a huge answer, thinking
// with no answer, a provider that is not there, and no internet at all. For each, in the web app and the
// terminal app: is the person told something readable, is what they asked still there, and does the next
// ordinary message work.
import fs from "node:fs"
import path from "node:path"
import { check, delay, failed, plain, tempDir, tui, web } from "./harness.mjs"
import { FAULTS, faultModel } from "./fake-faults.mjs"

const JUNK = /<html|<!DOCTYPE|TypeError|ReferenceError|\[object Object\]|\bundefined\b|at \w+ \(.*:\d+:\d+\)/i
const only = process.argv[2] ? new Set(process.argv[2].split(",")) : undefined
const faults = Object.keys(FAULTS).filter((name) => !only || only.has(name))
const model = await faultModel()
const report = []

// ---- web ----
{
  const h = await web({ model, cwd: tempDir("cg-faults-web-") })
  const { page, box } = h
  const idle = async (ms = 20000) => { for (let waited = 0; waited < ms; waited += 200) { if (!(await page.evaluate("busy"))) return true; await delay(200) } return false }
  try {
    for (const name of faults) {
      const before = (await h.thread()).length
      await h.send(`fault:${name} please`, 300)
      await idle()
      await delay(400)
      const shown = (await h.thread()).slice(before)
      const kept = shown.includes(`fault:${name} please`) || (await box.inputValue()).includes(`fault:${name}`)
      // Judged on what the app said, not on the question (which has the fault's own name in it).
      const said = shown.split(`fault:${name} please`).join("")
      const readable = FAULTS[name].expect.test(said) && !JUNK.test(said)
      await box.fill("")
      await h.send(`fault:none recover after ${name}`, 300)
      await idle(10000)
      const recovered = (await h.thread()).includes(`answer to: fault:none recover after ${name}`)
      report.push(["web", name, readable, kept, recovered, shown.replace(/\s+/g, " ").slice(0, 220)])
      check(`web, ${FAULTS[name].about}: told plainly, the question kept, and the next message works`, readable && kept && recovered, `readable=${readable} kept=${kept} recovered=${recovered} | ${shown.replace(/\s+/g, " ").slice(0, 240)}`)
    }
    check("web: no errors in the page through all of it", h.errors.filter((e) => !/Failed to load resource/.test(e)).length === 0, h.errors.join("\n").slice(0, 600))
  } catch (error) { check("web faults ran to the end", false, error?.stack ?? String(error)) } finally { await h.close() }
}

// ---- terminal ----
{
  const t = await tui({ model, cwd: tempDir("cg-faults-tui-"), cols: 140, rows: 42 })
  const screen = () => plain(t.out.split("\x1b[2J").at(-1)).replace(/\r/g, "")
  const idle = async (ms = 20000) => { await delay(500); for (let waited = 0; waited < ms; waited += 200) { if (!/esc to stop|working/.test(screen())) return; await delay(200) } }
  try {
    for (const name of faults) {
      t.clear()
      for (const char of `fault:${name} please`) { t.write(char); await delay(8) }
      t.write("\r")
      await idle()
      await delay(400)
      const shown = plain(t.out)
      const kept = shown.includes(`fault:${name} please`)
      // The screen wraps and redraws: judged on the latest frame, with lines joined and the question taken out.
      const said = screen().split(`fault:${name} please`).join("").replace(/[│|]/g, " ").replace(/\s+/g, " ")
      const readable = FAULTS[name].expect.test(said) && !JUNK.test(said)
      t.write("\x15")
      for (const char of `fault:none recover after ${name}`) { t.write(char); await delay(8) }
      t.write("\r")
      let recovered = false
      for (let waited = 0; waited < 10000 && !recovered; waited += 200) { recovered = plain(t.out).includes(`answer to: fault:none recover after ${name}`); await delay(200) }
      report.push(["terminal", name, readable, kept, recovered, screen().split("\n").filter((l) => l.trim()).slice(-10, -4).join(" | ").slice(0, 220)])
      check(`terminal, ${FAULTS[name].about}: told plainly, the question kept, and the next message works`, readable && kept && recovered, `readable=${readable} kept=${kept} recovered=${recovered} | ${screen().split("\n").filter((l) => l.trim()).slice(-12, -4).join(" | ").slice(0, 300)}`)
    }
    check("terminal: nothing went wrong in the app itself", !/something went wrong/.test(plain(t.out)) && !fs.existsSync(path.join(t.profile, "log", "tui-crash.log")))
  } catch (error) { check("terminal faults ran to the end", false, error?.stack ?? String(error)) } finally { t.kill() }
}

// ---- a provider that is not there ----
if (!only || only.has("unreachable")) {
  const gone = { url: "http://127.0.0.1:9/v1" }
  const t = await tui({ model: gone, cwd: tempDir("cg-faults-gone-"), cols: 140, rows: 42 }).catch((error) => ({ error }))
  if (t.error) check("terminal starts even when its model server is not there", false, String(t.error))
  else {
    t.write("hello there\r"); await delay(4000)
    const shown = plain(t.out)
    check("terminal, the model server is not there: says so, and keeps the question", /cannot reach|not running|start it/i.test(shown) && shown.includes("hello there") && !JUNK.test(shown), shown.split("\n").filter((l) => /reach|start|hello/i.test(l)).slice(-3).join(" | "))
    t.kill()
  }
}

// ---- no internet ----
if (!only || only.has("offline")) {
  // Every request that would leave the computer goes to a proxy that is not there; this computer still answers.
  const offline = { HTTPS_PROXY: "http://127.0.0.1:9", HTTP_PROXY: "http://127.0.0.1:9", https_proxy: "http://127.0.0.1:9", http_proxy: "http://127.0.0.1:9", NO_PROXY: "127.0.0.1,localhost", no_proxy: "127.0.0.1,localhost" }
  const started = Date.now()
  const h = await web({ model, cwd: tempDir("cg-faults-offline-"), extraEnv: offline }).catch((error) => ({ error }))
  if (h.error) check("web starts with no internet", false, String(h.error))
  else {
    check("web starts with no internet, in reasonable time", Date.now() - started < 30000, `${Date.now() - started} ms`)
    await h.send("fault:none offline hello", 2000)
    check("and a model on this computer still answers", (await h.thread()).includes("answer to: fault:none offline hello"))
    await h.send("/connect", 800)
    const listed = await h.page.locator(".composer .palette").innerText().catch(() => "")
    check("the provider list is still there, from the copy carried inside the app", /OpenAI|Google|DeepSeek|GLM/.test((await h.thread()) + listed), listed.slice(0, 200))
    check("no errors in the page offline", h.errors.filter((e) => !/Failed to load resource/.test(e)).length === 0, h.errors.join("\n").slice(0, 400))
    await h.close()
  }
}

model.close()
console.log("\nwhat each fault showed:")
for (const [where, name, readable, kept, recovered, shown] of report) console.log(`  ${where.padEnd(8)} ${name.padEnd(15)} ${readable ? "readable" : "NOT READABLE"} ${kept ? "kept" : "LOST"} ${recovered ? "recovered" : "STUCK"}  ${shown.slice(0, 150)}`)
console.log(failed() ? `\n${failed()} failed` : "\nall passed")
process.exit(failed() ? 1 : 0)
