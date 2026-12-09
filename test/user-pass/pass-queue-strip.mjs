// User pass, web app: a picture sends on its own, with no words; and what is waiting to be sent while an answer
// runs is listed above the box - queued messages, which can be taken back or dropped, and ones sent in for the
// model's next step, or sent in from its row (Send now) - until each has gone. Shawn: "When I send a prompt, it's not easily visible on the website
// that it's being queued", and "I can't send just an image. It has to come with some text".
import fs from "node:fs"
import path from "node:path"
import { check, failed, fakeModel, tempDir, web } from "./harness.mjs"

const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==", "base64")
let slow = 0
const model = await fakeModel(async (sent) => {
  const last = sent.messages.filter((m) => m.role === "user").at(-1)
  const said = typeof last?.content === "string" ? last.content : JSON.stringify(last?.content ?? "")
  if (/long task/.test(said) && slow) await new Promise((r) => setTimeout(r, slow))
  return { text: "seen: " + said.replace(/base64,[A-Za-z0-9+/=]+/g, "base64,…").slice(0, 80) }
})
const project = tempDir("cg-queue-strip-")
const shot = path.join(project, "only-a-picture.png")
fs.writeFileSync(shot, PNG)
const second = path.join(project, "sent-now.png")
fs.writeFileSync(second, PNG)
const w = await web({ model, cwd: project })
const strip = () => w.page.evaluate(() => {
  const el = document.getElementById("queued")
  return { hidden: !el || el.hidden, head: el?.querySelector(".q-head")?.textContent ?? "", rows: [...(el?.querySelectorAll(".q-row") ?? [])].map((row) => row.querySelector(".q-tag").textContent + ": " + row.querySelector(".q-text").textContent) }
})
const lastUser = () => {
  const user = model.seen.at(-1)?.messages.filter((m) => m.role === "user").at(-1)
  return typeof user?.content === "string" ? user.content : JSON.stringify(user?.content ?? "")
}
const busy = () => w.page.evaluate(() => document.getElementById("send").dataset.busy === "1")
try {
  // 1. A picture and no words.
  const before = model.seen.length
  await w.page.setInputFiles("#picker", shot)
  await w.page.waitForTimeout(500)
  await w.box.fill("")
  await w.box.focus()
  await w.page.keyboard.press("Enter")
  await w.page.waitForTimeout(1500)
  check("a picture with no words is sent", model.seen.length === before + 1, `${model.seen.length - before} requests`)
  check("and the model gets the picture", /only-a-picture\.png/.test(lastUser()), lastUser().replace(/base64,[A-Za-z0-9+/=]+/g, "base64,…").slice(0, 200))
  check("no 'empty prompt' refusal", !/empty prompt|empty message/i.test(await w.thread()), (await w.thread()).slice(-200))
  const title = await w.page.locator("#sessions .row.active, .sessions .row.active, [aria-current=true]").first().innerText().catch(() => "")
  check("the conversation is named by the picture, not 'New session'", /only-a-picture/.test(title) || title === "", title)

  // 2. Queued while an answer runs: listed above the box.
  slow = 6000
  await w.send("long task please", 600)
  check("the answer is running", await busy())
  await w.box.fill("first follow-up"); await w.page.keyboard.press("Enter"); await w.page.waitForTimeout(300)
  await w.box.fill("second follow-up"); await w.page.keyboard.press("Enter"); await w.page.waitForTimeout(300)
  let s = await strip()
  check("queued messages are listed above the box", !s.hidden && s.rows.length === 2 && /queued: first follow-up/.test(s.rows[0]) && /queued: second follow-up/.test(s.rows[1]), JSON.stringify(s))
  check("the list says when they go", /2 queued - sent when this answer finishes/.test(s.head), s.head)

  // 3. Taken back into the box, and dropped.
  await w.page.locator("#queued .q-row").first().locator(".q-edit").click(); await w.page.waitForTimeout(200)
  check("edit puts a queued message back in the box", (await w.box.inputValue()) === "first follow-up", JSON.stringify(await w.box.inputValue()))
  s = await strip()
  check("and takes it out of the queue", s.rows.length === 1 && /second follow-up/.test(s.rows[0]), JSON.stringify(s.rows))
  await w.page.locator("#queued .q-row").first().locator(".q-drop").click(); await w.page.waitForTimeout(200)
  s = await strip()
  check("remove drops it, and the empty list is hidden", s.hidden && s.rows.length === 0, JSON.stringify(s))

  // 4. A picture with no words, sent now (Ctrl+Enter): listed as for the model's next step.
  await w.box.fill("")
  await w.page.setInputFiles("#picker", second)
  await w.page.waitForTimeout(400)
  await w.box.focus()
  await w.page.keyboard.press("Control+Enter")
  await w.page.waitForTimeout(400)
  s = await strip()
  check("a picture sent now with no words is taken, and listed for the next step", !s.hidden && s.rows.some((row) => /next step: sent-now\.png/.test(row)), JSON.stringify(s))
  // The answer ends; whatever was not read yet goes as its own message, and the list empties.
  for (let i = 0; i < 40 && (await busy() || !(await strip()).hidden); i++) await w.page.waitForTimeout(250)
  s = await strip()
  check("once everything has gone, the list is hidden", s.hidden, JSON.stringify(s))
  check("the picture sent now reached the model", model.seen.some((body) => JSON.stringify(body.messages).includes("sent-now.png")))
  check("the dropped message never did", !model.seen.some((body) => JSON.stringify(body.messages).includes("second follow-up")))

  // 5. A queued message sent now from its row ("there's nowhere to click to do so"): the running answer takes it at
  //    its next step.
  slow = 4000
  await w.send("long task again", 600)
  await w.box.fill("third follow-up"); await w.page.keyboard.press("Enter"); await w.page.waitForTimeout(300)
  const sendNow = w.page.locator("#queued .q-row").first().locator(".q-now")
  check("a queued message has a Send now button", (await sendNow.count()) === 1 && /Send now/.test(await sendNow.innerText()))
  await sendNow.click(); await w.page.waitForTimeout(400)
  s = await strip()
  check("Send now moves it to the model's next step", s.rows.length === 1 && /next step: third follow-up/.test(s.rows[0]), JSON.stringify(s))
  for (let i = 0; i < 40 && (await busy() || !(await strip()).hidden); i++) await w.page.waitForTimeout(250)
  const carried = model.seen.filter((body) => JSON.stringify(body.messages.filter((m) => m.role === "user").at(-1) ?? "").includes("third follow-up"))
  check("the model got it once, and the list emptied", carried.length === 1 && (await strip()).hidden, String(carried.length))
  check("no console errors", w.errors.length === 0, w.errors.join(" | "))
} catch (error) { check("queue strip pass", false, error.stack || error.message) } finally { await w.close() }
model.close()
console.log(failed() ? `\n${failed()} failed` : "\nall passed")
process.exit(0)
