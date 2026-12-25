// User pass, web app: looking at another conversation while an answer runs. Clicking one was "Queued until this turn
// finishes", so a long answer held you in its conversation - and one opened while it ran elsewhere locked you in too.
// Now the page leaves at once, the answer works on (the list says so), and opening it again follows it. And what the
// model waits on - an approval, a question - is there again after a reload or on the way back; it was sent only once,
// so the page showed nothing and the answer hung until Stop.
import { check, failed, fakeModel, tempDir, web, delay } from "./harness.mjs"

const model = await fakeModel(async (sent) => {
  const last = sent.messages.at(-1)
  const said = sent.messages.filter((m) => m.role === "user").at(-1)?.content ?? ""
  const text = typeof said === "string" ? said : JSON.stringify(said)
  if (last.role === "tool") return { text: "after the tool: " + text.slice(0, 30) }
  if (/slow/.test(text)) await delay(5000)
  if (/ask first/.test(text)) return { tool: "shell", args: { command: "node -e \"console.log('ran-it')\"" } }
  if (/which one/.test(text)) return { tool: "question", args: { question: "Red or blue?", options: [{ label: "Red" }, { label: "Blue" }] } }
  return { text: "seen: " + text.slice(0, 40) }
})
const w = await web({ model, cwd: tempDir("cg-leave-") })
const page = w.page
page.setDefaultTimeout(5000)
const until = async (fn, ms) => { const end = Date.now() + ms; while (Date.now() < end) { if (await fn()) return true; await delay(100) } return false }
const rows = (p = page) => p.evaluate(() => [...document.querySelectorAll("#session-list .row.session")].map((r) => ({ title: r.querySelector(".label")?.textContent ?? "", state: r.dataset.state ?? "", active: r.classList.contains("active") })))
const state = async (title) => (await rows()).find((r) => r.title.includes(title))
const open = (title, p = page) => p.locator("#session-list .row.session .label", { hasText: title }).first().click()
const busy = (p = page) => p.evaluate(() => document.getElementById("send").dataset.busy === "1")
const card = (p = page) => p.locator(".permission:not(.question)").filter({ has: p.locator(".pallow") })
try {
  await w.send("first conversation", 1500)
  await w.send("/clear", 400)

  // 1. Leaving an answer this page asked for.
  await w.send("slow alpha", 1200)
  await open("first conversation")
  const left = await until(async () => /seen: first conversation/.test(await w.thread()), 2000)
  check("another conversation opens at once while an answer runs", left && !/Queued until/.test(await w.thread()) && !(await busy()), (await w.thread()).slice(-200))
  check("the one left is marked working", (await state("slow alpha"))?.state === "working", JSON.stringify(await rows()))
  check("when it ends, it gets a dot", await until(async () => (await state("slow alpha"))?.state === "unread", 9000), JSON.stringify(await rows()))
  check("nothing of it was drawn into the open conversation", !/slow alpha|_?stopped_?/.test(await w.thread()), await w.thread())
  await open("slow alpha")
  check("its answer is whole when opened", await until(async () => /seen: slow alpha/.test(await w.thread()), 2000), await w.thread())

  // 2. The New button, and an answer in each conversation at once.
  await w.send("/clear", 400)
  await w.send("slow beta", 1000)
  await page.locator("#new-session").click(); await delay(400)
  check("New conversation is new at once", !/slow beta/.test(await w.thread()) && !(await busy()))
  await w.send("quick gamma", 1500)
  check("a message there is answered while the other still works", /seen: quick gamma/.test(await w.thread()) && (await state("slow beta"))?.state === "working", JSON.stringify(await rows()))

  // 3. Back to the one still running: followed, and Stop stops it.
  await open("slow beta")
  check("going back follows it, with Stop", await until(busy, 2000), JSON.stringify(await rows()))
  await delay(600); await page.locator("#send").click()
  check("Stop there stops it", await until(async () => !(await busy()), 2500))

  // 4. A message waiting for the answer's end still belongs to its conversation.
  await w.send("/clear", 400)
  await w.send("slow delta", 900)
  await w.box.fill("after delta"); await page.keyboard.press("Enter"); await delay(200)
  await open("quick gamma"); await delay(300)
  check("with a message waiting, opening another waits behind it", /Queued behind/.test(await w.thread()), (await w.thread()).slice(-200))
  await until(async () => /seen: quick gamma/.test(await w.thread()), 9000)
  await open("slow delta")
  check("the waiting message went to its own conversation", await until(async () => /seen: after delta/.test(await w.thread()), 2500), await w.thread())

  // 5. An approval is there again on the way back, after a reload, and in a second window; answered once, closed in both.
  await w.send("/clear", 400)
  await w.send("ask first please", 300)
  await until(async () => (await card().count()) === 1, 4000)
  await open("quick gamma"); await until(async () => /seen: quick gamma/.test(await w.thread()), 2000)
  await open("ask first")
  check("the approval is shown again when you come back", await until(async () => (await card().count()) === 1, 3000), await w.thread())
  await page.reload(); await delay(1200)
  if (!(await card().count())) await open("ask first").catch(() => {})
  check("and after a reload", await until(async () => (await card().count()) === 1, 4000), await w.thread())
  const second = await page.context().newPage()
  second.on("pageerror", (error) => w.errors.push("second window: " + error))
  await second.goto(w.url); await delay(900); await open("ask first", second)
  check("and in a second window", await until(async () => (await card(second).count()) === 1, 4000))
  await page.locator(".permission .pallow").first().click()
  check("allowed, the answer goes on", await until(async () => /after the tool: ask first/.test(await w.thread()), 6000), (await w.thread()).slice(-300))
  check("the second window's card closed too", (await card(second).count()) === 0)
  await second.close()

  // 6. A question, the same.
  await w.send("/clear", 400)
  await w.send("which one do you want", 300)
  await until(async () => (await page.locator(".permission.question .qoptions .pallow").count()) === 2, 4000)
  await open("quick gamma"); await delay(700); await open("which one")
  check("a question is shown again when you come back", await until(async () => (await page.locator(".permission.question .qoptions .pallow").count()) === 2, 3000), await w.thread())
  await page.locator(".permission.question .pallow", { hasText: "Blue" }).click()
  check("answered, the answer goes on", await until(async () => /after the tool: which one/.test(await w.thread()), 5000), (await w.thread()).slice(-300))
  check("no page errors", w.errors.length === 0, w.errors.join("\n"))
} catch (error) { check("leaving an answer", false, error.stack) } finally { await w.close(); model.close() }
console.log(failed() ? `\n${failed()} FAILED` : "\nall passed")
process.exit(failed() ? 1 : 0)
