// User pass, web app: a message sent while the model waits on its question is the reply. Shawn: "when I hit enter
// on a queued message, it doesn't send that queued message right away ... after I hit dismiss on the question, then
// it gets the queued question, or even if I click Control Enter to send it right away."
// 1. Enter in the box while the question is up: sent now, the question ends ("answered by your message"), and the
//    model's next request has the message, with the question's result saying it was answered in the chat.
// 2. Ctrl+Enter does the same.
// 3. A message queued before the model asked goes as the reply when the question appears.
// 4. The question tool and the system prompt tell the model not to end an answer with a question.
import { check, failed, fakeModel, tempDir, web, delay } from "./harness.mjs"

const text = (content) => typeof content === "string" ? content : JSON.stringify(content ?? "")
const model = await fakeModel(async (sent) => {
  const last = sent.messages.at(-1)
  // A fresh prompt asks; anything after the question answers with what it got.
  if (last.role === "user" && /ask me/.test(text(last.content))) {
    if (/slow/.test(text(last.content))) await delay(2500)
    return { tool: "question", args: { question: "Which database should it use?", options: [{ label: "Postgres (Recommended)" }, { label: "SQLite" }] } }
  }
  const tool = [...sent.messages].reverse().find((m) => m.role === "tool")
  return { text: "REPLY tool=[" + text(tool?.content).slice(0, 160) + "] said=[" + text(last.content).slice(0, 40) + "]" }
})
const w = await web({ model, cwd: tempDir("cg-qreply-") })
const page = w.page
const card = () => page.locator(".permission.question").last()
const busy = () => page.evaluate(() => document.getElementById("send").dataset.busy === "1")
const until = async (fn, ms) => { const end = Date.now() + ms; while (Date.now() < end) { if (await fn()) return true; await delay(150) } return false }
const replied = (said) => until(async () => new RegExp("REPLY tool=\\[[^\\]]*chat instead[^\\]]*\\] said=\\[" + said).test(await w.thread()), 5000)
try {
  await w.send("ask me which one", 1200)
  check("the question is up", (await card().count()) === 1 && /Which database/.test(await card().innerText()))
  const tools = JSON.stringify(model.seen.at(-1)?.tools ?? [])
  const system = text(model.seen.at(-1)?.messages[0]?.content)
  check("the question tool says not to end an answer with it", /Never end an answer with it/.test(tools), tools.slice(0, 200))
  check("and so does the system prompt", /Do not end\s+an answer with a question/.test(system.replace(/\s+/g, " ")), system.slice(0, 120))

  // 1. Enter.
  const asked = model.seen.length
  const started = Date.now()
  await w.box.fill("use postgres please"); await page.keyboard.press("Enter")
  check("Enter while the model waits on its question sends the message as the reply, now", await replied("use postgres please"), (await w.thread()).slice(-300))
  check("quickly, with no other step first", Date.now() - started < 4000 && model.seen.length === asked + 1, `${Date.now() - started} ms, ${model.seen.length - asked} requests`)
  check("the card says it was answered by the message", /answered by your message/.test(await card().innerText()), await card().innerText())
  await until(async () => !(await busy()), 3000)
  check("nothing is left waiting in the queue", await page.evaluate(() => document.getElementById("queued").hidden))

  // 2. Ctrl+Enter.
  await w.send("ask me again", 1200)
  await w.box.fill("sqlite this time"); await page.keyboard.press("Control+Enter")
  check("Ctrl+Enter does the same", await replied("sqlite this time"), (await w.thread()).slice(-300))
  await until(async () => !(await busy()), 3000)

  // 3. Queued before the question appeared.
  await w.send("slow ask me", 400)
  await w.box.fill("queued thought"); await page.keyboard.press("Enter"); await delay(200)
  check("typed while it works, the message is queued", (await page.locator("#queued .q-row").count()) === 1)
  check("when the model asks, the queued message goes as the reply", await replied("queued thought"), (await w.thread()).slice(-300))
  await until(async () => !(await busy()), 3000)
  check("and the queue is empty", await page.evaluate(() => document.getElementById("queued").hidden))
  const sentTwice = model.seen.filter((body) => text(body.messages.at(-1)?.content) === "queued thought").length
  check("it reached the model once", sentTwice === 1, String(sentTwice))

  // The model takes the reply before the page hears it arrived: it used to go again as a message of its own.
  await page.route("**/api/steer", async (route) => { const response = await route.fetch(); await delay(1500); await route.fulfill({ response }) })
  await w.send("ask me once more", 1200)
  await w.box.fill("late receipt"); await page.keyboard.press("Enter")
  await delay(3500)
  await page.unroute("**/api/steer")
  const late = model.seen.filter((body) => text(body.messages.at(-1)?.content) === "late receipt").length
  check("a slow receipt does not send it twice", late === 1, String(late))
  await until(async () => !(await busy()), 3000)
  check("no page errors", w.errors.length === 0, w.errors.join(" | "))
} catch (error) { check("question reply pass", false, error.stack || error.message) } finally { await w.close() }
model.close()
console.log(failed() ? `\n${failed()} failed` : "\nall passed")
process.exit(0)
