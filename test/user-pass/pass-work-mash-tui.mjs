// Mash keys where the work happens, terminal app: Enter mashed at approvals, keys pressed the moment one
// appears, letters typed while one waits, Escape, undo and redo in a burst, planning on. Judged by the files on
// disk: every approved command ran exactly once, nothing refused ran, undo puts files back.
import fs from "node:fs"
import path from "node:path"
import { check, delay, failed, fakeModel, plain, tempDir, tui } from "./harness.mjs"

const said = []
const model = await fakeModel((sent) => {
  const last = sent.messages.at(-1)
  const asked = String(sent.messages.filter((m) => m.role === "user").at(-1)?.content ?? "")
  said.push(asked)
  if (last?.role === "tool") return { text: "results: " + sent.messages.filter((m) => m.role === "tool").slice(-3).map((m) => String(m.content).slice(0, 30).replace(/\s+/g, " ")).join(" / ") }
  if (/three commands/.test(asked)) return { tools: ["one", "two", "three"].map((word) => ({ name: "shell", args: { command: `echo ${word}>>log.txt` } })) }
  if (/write notes/.test(asked)) return { tool: "write_file", args: { path: "notes.md", content: "first draft\n" } }
  if (/plan it/.test(asked)) return { tool: "write_file", args: { path: "planned.md", content: "should not exist\n" } }
  if (/think slowly/.test(asked)) return new Promise((resolve) => setTimeout(() => resolve({ text: "far too late" }), 5000))
  return { text: "answer to: " + asked.slice(0, 50) }
})
const project = tempDir("cg-work-mash-tui-")
fs.writeFileSync(path.join(project, "keep.md"), "original\n")
const t = await tui({ model, cwd: project, cols: 140, rows: 42 })
const screen = () => plain(t.out.split("\x1b[2J").at(-1)).replace(/\r/g, "")
const log = () => (fs.existsSync(path.join(project, "log.txt")) ? fs.readFileSync(path.join(project, "log.txt"), "utf8").split(/\r?\n/).map((l) => l.trim()).filter(Boolean) : [])
const waitFor = async (test, ms = 10000) => { for (let waited = 0; waited < ms; waited += 100) { if (test()) return true; await delay(100) } return false }
const asking = (what) => waitFor(() => new RegExp("allow shell: echo " + what).test(screen()))
const type = async (text) => { for (const char of text) { t.write(char); await delay(10) } }
const ENTER = "\r", ESC = "\x1b", DOWN = "\x1b[B"
const GRACE = 900

try {
  await type("run three commands please"); t.write(ENTER)
  check("the first approval appears", await asking("one"))
  // Enter mashed the moment it appears answers nothing: that Enter was meant for what was there before.
  t.write(ENTER + ENTER); await delay(300)
  check("Enter mashed as it appears answers nothing", /allow shell: echo one/.test(screen()) && !log().length)
  await delay(GRACE)
  // Twice now: the first answers this one; the second reaches the next as it appears and must not approve a
  // command nobody has seen.
  t.write(ENTER); await delay(40); t.write(ENTER)
  check("the second approval waits, not approved by the second Enter", await asking("two"), screen().slice(-300))
  // Letters typed while it waits are kept for after it.
  await type("a note for later")
  check("letters typed while it waits are kept, and it says so", await waitFor(() => /kept for after this question: a note for later/.test(screen()), 3000), screen().split("\n").filter((l) => /kept/.test(l)).join(" | "))
  await delay(GRACE)
  // A double Esc, as the old tip taught: the first rejects, the second must not stop the whole answer.
  t.write(ESC); await delay(60); t.write(ESC)
  check("a double Escape rejects it, and the third follows", await asking("three"))
  // The third came at once (same step); the double Esc's second press must not reject it unseen.
  await delay(400)
  check("and the second press did not reject the third, which still waits", /allow shell: echo three/.test(screen()) && /Allow once/.test(screen()), screen().slice(-400))
  // Alt+y while an approval waits (an answer is running): read as Esc + y it refused the approval.
  await delay(GRACE)
  t.write(ESC + "y"); await delay(400)
  check("Alt+y while an approval waits answers nothing", /allow shell: echo three/.test(screen()) && /Allow once/.test(screen()), screen().slice(-400))
  await delay(GRACE)
  t.write(DOWN + DOWN + DOWN); await delay(150); t.write(ENTER)
  await waitFor(() => /results:/.test(screen()), 10000)
  await delay(600)
  check("Enter mashed at the first approval ran it once", JSON.stringify(log()) === JSON.stringify(["one"]), JSON.stringify(log()))
  check("Escape refused the second and Never the third: neither ran", !log().includes("two") && !log().includes("three"), JSON.stringify(log()))
  check("the model was told and carried on", /results:.*refused/.test(screen().replace(/\s+/g, " ")), screen().split("\n").filter((l) => /results/.test(l)).slice(-1).join(""))
  check("the kept note is back in the box", /\| a note for later/.test(screen()), screen().split("\n").filter((l) => /^\s*\|/.test(l)).slice(-1).join(""))
  t.write(ENTER)
  check("and it sends", await waitFor(() => said.includes("a note for later"), 8000))
  await delay(500)

  // A file, then undo and redo in a burst.
  await type("write notes please"); t.write(ENTER)
  await waitFor(() => /allow write_file/.test(screen()))
  await delay(GRACE); t.write(ENTER)
  await waitFor(() => fs.existsSync(path.join(project, "notes.md")), 8000)
  await delay(800)
  check("the approved write is on disk", fs.existsSync(path.join(project, "notes.md")) && fs.readFileSync(path.join(project, "notes.md"), "utf8") === "first draft\n")
  for (const command of ["/undo", "/undo", "/redo", "/undo"]) { await type(command); t.write(ENTER); await delay(80) }
  await delay(2000)
  check("undo, undo, redo, undo in a burst: the file the turn wrote is gone again", !fs.existsSync(path.join(project, "notes.md")))
  check("and a file the turns never touched is exactly as it was", fs.readFileSync(path.join(project, "keep.md"), "utf8") === "original\n")

  // Planning on (/plan): a write is refused before anything is asked.
  await type("/plan"); t.write(ENTER); await delay(600)
  await type("plan it out please"); t.write(ENTER)
  await delay(2500)
  check("planning on: the model's write was refused, nothing written, nothing asked", !fs.existsSync(path.join(project, "planned.md")) && !/allow write_file/.test(screen()), screen().split("\n").filter((l) => /plan|refus/i.test(l)).slice(-3).join(" | "))
  // Esc to stop and the next letter typed, arriving in one read while an answer runs, read as Alt+letter: lost.
  await type("/plan"); t.write(ENTER); await delay(600)
  await type("think slowly please"); t.write(ENTER)
  await delay(1200)
  t.write(ESC + "n")
  await delay(800)
  check("Esc and a letter in one read while it answers: it stops, and the letter is typed", /stopped/.test(screen()) && /\| n\b/.test(screen()), screen().split("\n").filter((l) => /stopped|^\s*\|/.test(l)).slice(-3).join(" | "))
  await delay(5000)
  check("and the stopped answer never arrives", !/far too late/.test(screen()))
  check("nothing went wrong in the app", !/something went wrong/.test(plain(t.out)) && !fs.existsSync(path.join(t.profile, "log", "tui-crash.log")))
} catch (error) {
  check("pass ran to the end", false, (error?.stack ?? String(error)) + "\n" + screen().slice(-600))
} finally {
  t.kill(); model.close()
}
console.log(failed() ? `\n${failed()} failed` : "\nall passed")
process.exit(failed() ? 1 : 0)
