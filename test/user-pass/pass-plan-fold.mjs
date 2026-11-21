// User pass: the model's plan is one line above the prompt box - how far along it is and the step it is on -
// not every step for the whole task. Shawn: "it is annoying to see, the plan is really a back end thing for
// itself". A click on that line opens all of it (and folds it again); the choice is kept for next time.
import fs from "node:fs"
import path from "node:path"
import { check, failed, fakeModel, tempDir, tui, web, delay, plain } from "./harness.mjs"

const steps = ["survey the machine", "install the emulator", "push the server", "run the list"]
const model = await fakeModel((sent) => {
  const last = sent.messages.at(-1)
  if (last?.role === "tool") return { text: "Plan recorded." }
  return { tool: "todo_write", args: { todos: steps.map((content, n) => ({ content, status: n === 0 ? "completed" : n === 1 ? "in_progress" : "pending" })) } }
})
const screenOf = (t) => plain(t.out.split("\x1b[2J").at(-1)).replace(/\r/g, "")
const rowOf = (t, text) => { const rows = screenOf(t).split("\n"); const row = rows.findLastIndex((line) => line.includes(text)); return row < 0 ? undefined : row + 1 }
const click = (t, row) => { t.write(`\x1b[<0;6;${row}M`); t.write(`\x1b[<0;6;${row}m`) }
const shown = (t) => steps.filter((step) => screenOf(t).split("\n").some((line) => line.includes("] " + step)))
const profile = tempDir("cg-plan-profile-")
const cwd = tempDir("cg-plan-project-")

let t = await tui({ model, cwd, profile, cols: 120, rows: 36 })
try {
  t.write("make a plan\r"); await t.until(() => /Plan recorded/.test(screenOf(t)), 10000, "plan"); await delay(500)
  const line = screenOf(t).split("\n").find((l) => /plan 1\/4/.test(l)) ?? ""
  check("the plan is one line: progress and the step it is on", /plan 1\/4 · install the emulator/.test(line) && /click to show all/.test(line), line)
  check("and no other step is drawn", shown(t).length === 0, shown(t).join(", "))

  click(t, rowOf(t, "plan 1/4")); await delay(500)
  check("a click on it shows every step", shown(t).length === 4 && /click to fold/.test(screenOf(t)), shown(t).join(", "))
  const settings = JSON.parse(fs.readFileSync(path.join(profile, "state", "settings.json"), "utf8"))
  check("and that is remembered", settings.planOpen === true, JSON.stringify({ planOpen: settings.planOpen }))
} catch (error) { check("pass", false, error.message) } finally { t.kill() }

await delay(800)
t = await tui({ model, cwd, profile, cols: 120, rows: 36 })
try {
  t.write("make a plan\r"); await t.until(() => /Plan recorded/.test(screenOf(t)), 10000, "plan again"); await delay(500)
  check("opened once, it opens that way next time", shown(t).length === 4, shown(t).join(", "))
  click(t, rowOf(t, "plan 1/4")); await delay(500)
  check("and a click folds it back to one line", shown(t).length === 0 && /plan 1\/4 · install the emulator/.test(screenOf(t)), screenOf(t).split("\n").filter((l) => /plan|\] /.test(l)).join(" | "))
} catch (error) { check("pass 2", false, error.message) } finally { t.kill() }

// --- Web: the activity panel shows the step it is on; "show all" opens the rest, "fold" closes it. ---
const w = await web({ model, cwd: tempDir("cg-plan-web-") })
try {
  await w.send("make a plan", 2500)
  // The activity panel stays out of the way until it is asked for; the plan is in it.
  await w.page.locator("#activity-toggle").click(); await w.page.waitForTimeout(300)
  const rows = () => w.page.locator("#plan-list .act-row").allInnerTexts()
  const folded = await rows()
  check("web: the plan shows the step it is on", folded.length === 1 && /install the emulator/.test(folded[0] ?? ""), folded.join(" | "))
  check("web: and says it can show all", (await w.page.locator("#plan-toggle").innerText()) === "show all")
  await w.page.locator("#plan-toggle").click(); await w.page.waitForTimeout(500)
  const opened = await rows()
  check("web: show all opens every step", opened.length === 4 && (await w.page.locator("#plan-toggle").innerText()) === "fold", opened.join(" | "))
  await w.page.locator("#plan-toggle").click(); await w.page.waitForTimeout(500)
  check("web: fold closes it again", (await rows()).length === 1)
  check("web: no console errors", w.errors.length === 0, w.errors.join(" | "))
} catch (error) { check("web pass", false, error.message) } finally { await w.close() }
model.close()
console.log(failed() ? `\n${failed()} failed` : "\nall passed")
if (process.platform === "win32") process.kill(process.pid)
process.exit(failed() ? 1 : 0)
