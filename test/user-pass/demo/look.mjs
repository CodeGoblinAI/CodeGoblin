// A promo clip of the consistency pass: one shape, one set of drawn icons, and the conversation list's marks
// (working, and answered while you were elsewhere - here, in a second tab the video does not show).
// Fixture model, temp profile and project. Run, then post.py, as in record.mjs:
//   node test/user-pass/demo/look.mjs output/promo/raw-look && python test/user-pass/demo/post.py output/promo/raw-look output/promo/<date>-look.mp4
import fs from "node:fs"
import http from "node:http"
import path from "node:path"
import { delay, fakeModel, tempDir, web } from "../harness.mjs"

const out = process.argv[2]
fs.mkdirSync(out, { recursive: true })

const ANSWER = `Added the guard to \`src/core/agent.ts\`.

| File | Change |
| --- | --- |
| agent.ts | a step limit on the loop |
| agent.test.ts | three tests for it |

The loop now stops after **40 steps** and says why.`
const replies = []
const model = await fakeModel(async () => {
  const next = replies.shift() ?? { wait: 300, reply: { text: "Done." } }
  if (next.wait) await delay(next.wait)
  return next.reply
})
// A page for the browser panel to show.
const site = http.createServer((request, response) => {
  response.setHeader("content-type", "text/html; charset=utf-8")
  response.end(`<!doctype html><title>Step limit - docs</title><body style="margin:0;font:16px system-ui;background:#fbfaf7;color:#222">
    <div style="max-width:560px;margin:40px auto;padding:0 24px"><h1 style="font-size:26px">Step limit</h1>
    <p>The agent stops after 40 steps in one answer and tells you, so a loop that repeats itself cannot burn through the context.</p>
    <p style="color:#666">Change it per project in Settings.</p></div></body>`)
})
await new Promise((resolve) => site.listen(0, "127.0.0.1", resolve))
const docsUrl = `http://127.0.0.1:${site.address().port}/`

const project = tempDir("cg-demo-look-")
fs.mkdirSync(path.join(project, "src"))
fs.writeFileSync(path.join(project, "src", "agent.ts"), "export const MAX_STEPS = 40\n")
const w = await web({ model, cwd: project, video: out, viewport: { width: 1280, height: 800 } })
const page = w.page
const caps = []
const cap = (text) => caps.push({ t: Date.now(), text })
const labelOf = (p) => p.evaluate(() => document.querySelector("#provider-btn .picker-label")?.textContent ?? "")
const sendOn = async (p, text) => {
  if (!text.startsWith("/") && !/fixture/i.test(await labelOf(p))) throw new Error("not on the fixture model")
  const box = p.getByRole("textbox", { name: "Message or slash command" })
  await box.fill(text); await p.keyboard.press("Escape"); await p.keyboard.press("Enter")
}
const type = async (text) => { await w.box.focus(); await page.keyboard.type(text, { delay: 32 }) }
const enter = async () => { if (!/fixture/i.test(await labelOf(page))) throw new Error("not on the fixture model"); await page.keyboard.press("Enter") }
const centre = async (target) => { const loc = typeof target === "string" ? page.locator(target).first() : target; const b = await loc.boundingBox(); return [b.x + b.width / 2, b.y + b.height / 2] }
const glide = async (target, steps = 18) => { const [x, y] = await centre(target); await page.mouse.move(x, y, { steps }); return [x, y] }
const clickOn = async (target, pause = 140) => { await glide(target); await delay(pause); await page.mouse.down(); await delay(70); await page.mouse.up() }
const idle = (p = page) => p.waitForFunction(() => document.getElementById("send").dataset.busy === "0", null, { timeout: 30000 }).catch(() => {})
const rowState = (title) => page.evaluate((t) => [...document.querySelectorAll("#session-list .row.session")].find((r) => r.querySelector(".label")?.textContent?.includes(t))?.dataset.state ?? "", title)
const until = async (test, timeout = 8000) => { for (const end = Date.now() + timeout; Date.now() < end; await delay(100)) if (await test()) return true; return false }
// A pointer you can see (headless video has none), kept in the top layer so dialogs do not hide it.
const pointer = () => page.evaluate(() => {
  let c = document.getElementById("demo-pointer")
  if (!c) {
    c = document.createElement("div"); c.id = "demo-pointer"; c.popover = "manual"
    c.style.cssText = "position:fixed;inset:auto;left:0;top:0;width:18px;height:18px;margin:-9px 0 0 -9px;padding:0;border-radius:50%;background:rgba(255,255,255,.88);border:2px solid rgba(0,0,0,.5);box-shadow:0 1px 5px rgba(0,0,0,.45);pointer-events:none;overflow:visible;transition:scale .12s;translate:-100px -100px"
    document.body.appendChild(c)
    addEventListener("mousemove", (e) => { c.style.translate = e.clientX + "px " + e.clientY + "px" }, true)
    addEventListener("mousedown", () => { c.style.scale = ".65" }, true)
    addEventListener("mouseup", () => { c.style.scale = "1" }, true)
  }
  try { c.hidePopover() } catch {}
  c.showPopover()
})

let t0 = 0
let b
try {
  await w.send("/clear", 700)
  await pointer()
  await page.mouse.move(900, 520)
  await delay(500)
  // The sync mark for post.py: a magenta block, then the clip proper.
  await page.evaluate(() => { const m = document.createElement("div"); m.id = "demo-mark"; m.style.cssText = "position:fixed;inset:0;background:#ff00ff;z-index:2147483647"; document.body.appendChild(m) })
  t0 = Date.now()
  await delay(400)
  await page.evaluate(() => document.getElementById("demo-mark").remove())
  await delay(300)

  cap("One shape, one set of drawn icons, and marks that say what is working")
  await delay(1800)

  // 1. Working: the new conversation is listed at once, with the mark; the same mark at the foot of the thread.
  replies.push({ wait: 1800, reply: { tool: "glob", args: { pattern: "src/**/*.ts" } } }, { wait: 1600, reply: { text: ANSWER } })
  await type("Add a guard to the agent loop"); await delay(250)
  cap("Send: the new conversation is listed at once, with the working mark")
  await enter(); await delay(2600)
  cap("The same four-dot mark at the foot of the conversation")
  await idle(); await delay(1500)

  // 2. A permission with pill buttons; then a running tool with the same mark.
  const slow = process.platform === "win32" ? "ping -n 4 127.0.0.1 > nul & echo 3 tests pass" : "sleep 3; echo 3 tests pass"
  replies.push({ wait: 600, reply: { tool: "shell", args: { command: slow } } }, { wait: 700, reply: { text: "All 3 tests pass." } })
  await type("Run the tests"); await delay(200)
  await enter()
  await page.locator(".permission .pallow").first().waitFor({ timeout: 10000 })
  cap("A permission: pill buttons, like the composer's")
  await glide(page.locator(".permission .pdeny").last(), 16); await delay(700)
  await clickOn(page.locator(".permission .pallow").first(), 300)
  cap("A running tool shows the same working mark")
  await idle(); await delay(1500)

  // 3. Hover: drawn icons for rename and delete.
  cap("Hover a conversation: drawn icons to rename and delete it")
  await glide("#session-list .row.session", 20); await delay(1700)
  await page.mouse.move(760, 520, { steps: 14 }); await delay(300)

  // 4. Another tab's answer: working here too, then a dot when it lands; the list's button carries it while hidden.
  b = await page.context().newPage()
  await b.goto(w.url); await b.waitForTimeout(800)
  await b.waitForFunction(() => { const t = document.querySelector("#provider-btn .picker-label")?.textContent ?? ""; return t.trim() && !/loading/i.test(t) }, null, { timeout: 20000 }).catch(() => {})
  if (!/fixture/i.test(await labelOf(b))) { await sendOn(b, "/model local/fixture"); await b.waitForTimeout(600) }
  await sendOn(b, "/clear"); await b.waitForTimeout(500)
  replies.push({ wait: 6500, reply: { text: "Added a Step limit section to the README." } })
  await sendOn(b, "Write the README section")
  cap("An answer running in another tab shows here too")
  await until(async () => (await rowState("Write the README")) === "working", 5000)
  await glide("#session-list .row.session", 16); await delay(1800)
  cap("Hide the list: its button gets a dot when that answer lands")
  await clickOn("#sessions-toggle", 200)
  await idle(b)
  await until(async () => (await rowState("Write the README")) === "unread", 6000)
  await glide("#sessions-toggle", 6); await delay(2000)
  cap("Show it: the conversation that answered has a green dot")
  await clickOn("#sessions-toggle", 150); await delay(1800)
  cap("Open it and the dot clears")
  await clickOn(page.locator("#session-list .row.session .label", { hasText: "Write the README" }).first(), 250); await delay(1800)

  // 5. Icons and pills around the app.
  cap("Model menu: drawn stars, filled once you favourite a model")
  await clickOn("#provider-btn", 150); await delay(700)
  // The list opens scrolled to the model in use, so its star is the one in view.
  const star = page.locator('#provider-menu .picker-item[aria-selected="true"] .picker-star').first()
  await star.scrollIntoViewIfNeeded(); await delay(200)
  await clickOn(star, 400); await delay(1600)
  await page.keyboard.press("Escape"); await delay(400)
  cap("Settings: a pill search, and dropdowns with the composer's chevron")
  await clickOn("#settings-open", 200); await delay(400)
  await pointer()
  await clickOn(page.locator("dialog .set-tab", { hasText: "Appearance" }).first(), 150); await delay(600)
  await glide(page.locator("dialog select:visible").first(), 14); await delay(700)
  await glide(page.locator("dialog select:visible").nth(1), 12); await delay(900)
  await clickOn("dialog .set-close", 200); await delay(600)
  cap("Browser: pill tabs; back and forward are the send arrow, turned")
  await clickOn("#browser-toggle", 200)
  await page.locator("#bp-url").waitFor({ state: "visible", timeout: 15000 })
  await delay(1500)
  await clickOn("#bp-url", 150); await page.keyboard.type(docsUrl, { delay: 12 }); await page.keyboard.press("Enter")
  await delay(2200)
  for (const id of ["#bp-back", "#bp-forward", "#bp-reload", "#bp-window"]) { await glide(id, 10); await delay(450) }
  await glide("#send", 24); await delay(1100)
  await clickOn("#bp-close", 200); await delay(800)
  cap("Terminal: a rounded card")
  await w.box.focus(); await page.keyboard.press("Control+Backquote"); await delay(2200)
  await clickOn("#terminal-close", 250); await delay(900)
  cap("")
  await delay(500)
  console.log("errors:", w.errors.length, w.errors.join(" | "))
} finally {
  const end = Date.now()
  const video = await page.video()?.path().catch(() => null)
  fs.writeFileSync(path.join(out, "captions.json"), JSON.stringify({ t0, end, caps, video }, null, 1))
  await w.close(); model.close(); site.close()
}
await delay(500)
console.log("video in", out)
process.exit(0)
