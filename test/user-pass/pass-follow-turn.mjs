// User pass, web app: an answer the page lost sight of is followed again, and /compact compacts. Shawn: after
// "Connection interrupted" the page sat idle while the answer ran on - no Stop, and every message refused with "An
// answer is still running in this conversation" - and "/compact ... just doesn't work. It says it needs to do it at
// a certain token level, but it's burning a lot of money".
// 1. The stream breaks mid-answer: the page says so, keeps Stop, and follows the answer to its end; what was typed
//    meanwhile waits and then goes, with no "still running" refusal.
// 2. Drawing one event fails: that event is lost, not the answer.
// 3. A conversation opened while its answer runs (a reload) is followed, and Stop there stops it.
// 4. A second window sends into a conversation the first is answering: the message waits for it, not refused.
// 5. /compact summarises the older part now, by the conversation's model; the next request carries the summary.
import { check, failed, fakeModel, tempDir, web, delay } from "./harness.mjs"

const SLOW = 3500
const model = await fakeModel(async (sent) => {
  if (sent.stream === false) return { text: "SUMMARY-OF-EARLIER: the user sent padding blocks one to four." }
  const last = sent.messages.filter((m) => m.role === "user").at(-1)
  const said = typeof last?.content === "string" ? last.content : JSON.stringify(last?.content ?? "")
  if (/long task/.test(said)) await delay(SLOW)
  return { text: "seen: " + said.slice(0, 40) }
})
const w = await web({ model, cwd: tempDir("cg-follow-") })
const page = w.page
const busy = (p = page) => p.evaluate(() => document.getElementById("send").dataset.busy === "1")
const button = (p = page) => p.evaluate(() => document.getElementById("send").getAttribute("aria-label"))
const until = async (fn, ms) => { const end = Date.now() + ms; while (Date.now() < end) { if (await fn()) return true; await delay(150) } return false }
const refused = (text) => /still running in this conversation/.test(text)
try {
  // 1. The stream breaks after its first piece.
  await page.evaluate(() => {
    const real = ReadableStreamDefaultReader.prototype.read
    window.__breakAfter = 1
    ReadableStreamDefaultReader.prototype.read = function () {
      if (window.__breakAfter !== undefined && window.__breakAfter-- <= 0) { window.__breakAfter = undefined; return Promise.reject(new TypeError("network error")) }
      return real.call(this)
    }
  })
  await w.send("/clear", 400)
  await w.send("long task one", 900)
  let thread = await w.thread()
  check("the lost stream is said, and not as an interrupted answer", /Lost the live view/.test(thread) && !/Connection interrupted/.test(thread), thread.slice(-300))
  check("the page still shows the answer running, with Stop", (await busy()) && (await button()) === "Stop", JSON.stringify({ busy: await busy(), button: await button() }))
  await w.box.fill("after the first"); await page.keyboard.press("Enter"); await delay(300)
  const queuedRow = await page.locator("#queued .q-row").count()
  check("a message typed meanwhile waits in the queue", queuedRow === 1, String(queuedRow))
  check("the followed answer ends and is drawn", await until(async () => /seen: long task one/.test(await w.thread()), SLOW + 4000), (await w.thread()).slice(-300))
  check("then the waiting message goes and is answered", await until(async () => /seen: after the first/.test(await w.thread()), 6000), (await w.thread()).slice(-300))
  thread = await w.thread()
  check("nothing was refused as still running", !refused(thread), thread.slice(-400))
  await until(async () => !(await busy()), 4000)

  // 2. One event fails to draw.
  const errorsBefore = w.errors.length
  await page.evaluate(() => { const real = window.showUsage; window.showUsage = function () { window.showUsage = real; throw new Error("drawing failed on purpose") } })
  await w.send("short question two", 1500)
  thread = await w.thread()
  check("an event that fails to draw loses that event, not the answer", /seen: short question two/.test(thread) && !/Connection interrupted|Lost the live view.*short/.test(thread.split("short question two").at(-1)), thread.slice(-300))
  check("and the page is ready for the next message", !(await busy()))
  check("the failure is logged for whoever looks", w.errors.slice(errorsBefore).some((e) => /could not draw a usage event/.test(e)), w.errors.slice(errorsBefore).join(" | "))
  w.errors.splice(errorsBefore)

  // 3. Reloaded mid-answer, then the conversation opened again: followed, and Stop stops it.
  await w.send("long task three", 600)
  await page.reload(); await delay(1200)
  await w.fixture()
  const row = page.locator("#session-list .row.session").first()
  await row.locator(".label").click()
  check("opened while its answer runs, the page follows it with Stop", await until(async () => (await busy()) && (await button()) === "Stop", 3000), JSON.stringify({ busy: await busy(), button: await button() }))
  check("and says so", /still running in this conversation - following it/.test(await w.thread()), (await w.thread()).slice(-200))
  await delay(600)
  await page.locator("#send").click()
  check("Stop there stops it", await until(async () => !(await busy()), 4000) && /stopped/i.test(await w.thread()), (await w.thread()).slice(-200))
  await delay(SLOW)

  // 4. A second window sends while the first one's answer runs.
  const second = await page.context().newPage()
  second.on("pageerror", (e) => w.errors.push("second: " + e))
  await second.goto(w.url); await delay(1200)
  await second.locator("#session-list .row.session").first().locator(".label").click(); await delay(800)
  check("the second window opened the same conversation idle", !(await busy(second)))
  await w.send("long task four", 500)
  const secondBox = second.getByRole("textbox", { name: "Message or slash command" })
  await secondBox.fill("from the other window"); await second.keyboard.press("Enter")
  check("the second window's message waits for the running answer, which it follows", await until(async () => (await busy(second)) && (await second.locator("#queued .q-row").count()) === 1, 3000),
    JSON.stringify({ busy: await busy(second), rows: await second.locator("#queued .q-row").count() }))
  const secondText = async () => (await second.locator("#thread").innerText()).replace(/\s+/g, " ")
  check("once it ends, the message goes and is answered", await until(async () => /seen: from the other window/.test(await secondText()), SLOW + 6000), (await secondText()).slice(-300))
  check("and nothing in either window was refused as still running", !refused(await secondText()) && !refused(await w.thread()))
  await second.close()
  await until(async () => !(await busy()), 6000)

  // 5. /compact.
  await w.send("/clear", 400)
  await w.send("/compact", 600)
  check("nothing to compact in an empty conversation says so", /Nothing to compact yet/.test(await w.note()), await w.note())
  const block = (n) => "padding block " + n + " " + "lorem ipsum dolor sit amet ".repeat(55)
  for (let n = 1; n <= 4; n++) await w.send(block(n), 900)
  const asked = model.seen.length
  await w.send("/compact", 2000)
  const said = await w.note()
  check("/compact compacts now", /Compacted: about \d+K tokens of conversation to \d+K/.test(said), said)
  const summaryCall = model.seen.slice(asked).find((body) => body.stream === false)
  check("the conversation's own model wrote the summary", Boolean(summaryCall) && /Summarise the conversation so far/.test(JSON.stringify(summaryCall?.messages ?? [])), String(model.seen.length - asked))
  await w.send("what next", 1200)
  const next = JSON.stringify(model.seen.at(-1)?.messages ?? [])
  check("the next request carries the summary, not the oldest messages", /SUMMARY-OF-EARLIER/.test(next) && !/padding block 1 /.test(next), next.slice(0, 300))
  check("no page errors", w.errors.length === 0, w.errors.join(" | "))
} catch (error) { check("follow pass", false, error.stack || error.message) } finally { await w.close() }
model.close()
console.log(failed() ? `\n${failed()} failed` : "\nall passed")
process.exit(0)
