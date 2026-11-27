// Mash buttons where the work happens: approvals clicked twice, answered two ways at once, a message typed while
// one waits, Escape while one waits, undo and redo pressed in a burst, the diff opened mid-turn, planning on.
// Judged by the files on disk - every approved command ran exactly once, nothing refused ran, undo puts the
// files back exactly - not by what the screen says.
import fs from "node:fs"
import path from "node:path"
import { check, delay, failed, fakeModel, tempDir, web } from "./harness.mjs"

const said = []
const model = await fakeModel((sent) => {
  const last = sent.messages.at(-1)
  const asked = String(sent.messages.filter((m) => m.role === "user").at(-1)?.content ?? "")
  said.push(asked)
  if (last?.role === "tool") return { text: "results: " + sent.messages.filter((m) => m.role === "tool").slice(-3).map((m) => String(m.content).slice(0, 40).replace(/\s+/g, " ")).join(" / ") }
  if (/three commands/.test(asked)) return { tools: ["one", "two", "three"].map((word) => ({ name: "shell", args: { command: `echo ${word}>>log.txt` } })) }
  // Not echo: Never for this session on an echo above refuses every echo without asking, as it should.
  if (/one more/.test(asked)) return { tool: "shell", args: { command: "hostname>>log.txt" } }
  if (/write notes/.test(asked)) return { tool: "write_file", args: { path: "notes.md", content: "first draft\n" } }
  if (/ask me/.test(asked)) return { tool: "question", args: { question: "Which colour should it be?", options: [{ label: "Red" }, { label: "Blue" }] } }
  if (/plan it/.test(asked)) return { tool: "write_file", args: { path: "planned.md", content: "should not exist\n" } }
  return { text: "answer to: " + asked.slice(0, 50) }
})
const project = tempDir("cg-work-mash-")
fs.writeFileSync(path.join(project, "keep.md"), "original\n")
const h = await web({ model, cwd: project })
const { page, box } = h
const log = () => (fs.existsSync(path.join(project, "log.txt")) ? fs.readFileSync(path.join(project, "log.txt"), "utf8").split(/\r?\n/).map((l) => l.trim()).filter(Boolean) : [])
const prompt = () => page.locator(".permission").last()
const nextPrompt = async (count) => { for (let i = 0; i < 60; i++) { if ((await page.locator(".permission").count()) >= count) return prompt(); await delay(100) } throw new Error("no approval appeared") }
const idle = async (ms = 15000) => { for (let waited = 0; waited < ms; waited += 150) { if (!(await page.evaluate("busy"))) return; await delay(150) } }
const type = async (text) => { await box.fill(text); await page.keyboard.press("Enter") }

try {
  // ---- three approvals, mashed ----
  await type("run three commands please")
  let asked = await nextPrompt(1)
  await asked.getByRole("button", { name: "Allow once" }).dblclick()
  asked = await nextPrompt(2)
  // A message typed while an approval waits is kept, not lost and not taken as the answer.
  await type("a note typed while it asked")
  const reject = asked.getByRole("button", { name: "Reject" })
  await reject.click(); await reject.click({ force: true }).catch(() => {})
  asked = await nextPrompt(3)
  // Two answers at once: whichever lands first counts, and the other button is already disabled.
  await Promise.allSettled([asked.getByRole("button", { name: "Allow once" }).click({ timeout: 1500 }), asked.getByRole("button", { name: "Never for this session" }).click({ force: true, timeout: 1500 })])
  await idle()
  await delay(800)
  check("approvals: a double click on Allow ran the command once", log().filter((l) => l === "one").length === 1, JSON.stringify(log()))
  check("approvals: Reject clicked twice ran nothing", !log().includes("two"), JSON.stringify(log()))
  check("approvals: Allow and Never at once - the first answer counts, once", log().filter((l) => l === "three").length <= 1, JSON.stringify(log()))
  const results = said.length
  check("the message typed while it asked was kept and sent after", await (async () => { for (let i = 0; i < 40; i++) { if (said.includes("a note typed while it asked")) return true; await delay(150) } return false })(), JSON.stringify(said.slice(-4)))
  await idle()

  // ---- Escape while an approval waits: rejects it (as in the terminal app), the command does not run ----
  const lines = log().length
  await type("one more command")
  await nextPrompt((await page.locator(".permission").count()) + 1)
  await page.locator("#thread").click({ position: { x: 5, y: 5 } })
  await page.keyboard.press("Escape")
  await idle(); await delay(600)
  check("Escape while an approval waits rejects that call, and the command never runs", log().length === lines, JSON.stringify(log()))
  check("and the model is told it was refused, and answers", /refused/i.test(await h.thread()) && /results:/.test((await h.thread()).slice(-300)), (await h.thread()).slice(-300))

  // ---- Escape on the model's question: dismisses it, and the answer carries on (it used to stop the turn) ----
  await type("ask me something")
  for (let i = 0; i < 60 && !(await page.locator('.question[data-permission-state="pending"]').count()); i++) await delay(100)
  await page.locator("#thread").click({ position: { x: 5, y: 5 } })
  await page.keyboard.press("Escape"); await delay(60); await page.keyboard.press("Escape")
  await idle(); await delay(600)
  const afterQuestion = await h.thread()
  check("Escape (even twice) on the model's question dismisses it, and the model carries on", /dismissed/.test(afterQuestion) && /results:/.test(afterQuestion.slice(-200)) && !/stopped/i.test(afterQuestion.slice(-200)), afterQuestion.slice(-300))

  // ---- a file, then undo and redo in a burst ----
  await type("write notes please")
  await (await nextPrompt((await page.locator(".permission").count()) + 1)).getByRole("button", { name: "Allow once" }).click()
  await idle(); await delay(500)
  check("the approved write is on disk", fs.readFileSync(path.join(project, "notes.md"), "utf8") === "first draft\n")
  // The diff, opened while nothing runs and closed again, changes nothing.
  await page.locator("#review-diff").click().catch(() => {}); await delay(500); await page.keyboard.press("Escape"); await delay(300)
  for (const command of ["/undo", "/undo", "/redo", "/undo"]) { await box.fill(command); await page.keyboard.press("Escape"); await page.keyboard.press("Enter"); await delay(60) }
  await delay(2500)
  check("undo, undo, redo, undo pressed in a burst: the file the turn wrote is gone again", !fs.existsSync(path.join(project, "notes.md")), fs.existsSync(path.join(project, "notes.md")) ? fs.readFileSync(path.join(project, "notes.md"), "utf8") : "")
  check("and a file the turns never touched is exactly as it was", fs.readFileSync(path.join(project, "keep.md"), "utf8") === "original\n")
  check("and the commands that ran stay run (undo is for files, said so)", log().includes("one"))

  // ---- planning on: a write is refused before anything is asked ----
  await box.fill("/plan"); await page.keyboard.press("Escape"); await page.keyboard.press("Enter"); await delay(500)
  await type("plan it out please")
  await idle(); await delay(800)
  check("planning on: the model's write was refused and nothing was written", !fs.existsSync(path.join(project, "planned.md")) && /planning is on|plan/i.test(await h.thread()))
  check("no errors in the page", h.errors.filter((e) => !/Failed to load resource/.test(e)).length === 0, h.errors.join("\n").slice(0, 500))
} catch (error) {
  check("pass ran to the end", false, (error?.stack ?? String(error)) + "\n" + (await h.thread()).slice(-500))
} finally {
  await h.close(); model.close()
}
console.log(failed() ? `\n${failed()} failed` : "\nall passed")
process.exit(failed() ? 1 : 0)
