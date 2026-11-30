// A promo clip of the web app: a scripted run (fixture model, temp profile and project) recorded to video, with a
// caption log for post.py, which trims it and draws the captions in a bar under the app. Shawn keeps these for
// release posts on X. Run: node test/user-pass/demo/record.mjs output/promo/raw && python test/user-pass/demo/post.py
//   output/promo/raw output/promo/<date>-<name>.mp4   (h264_nvenc; ffmpeg on PATH)
// Fixture model only; the app runs in a temp profile and a temp project.
import fs from "node:fs"
import path from "node:path"
import { delay, fakeModel, tempDir, web } from "../harness.mjs"

const out = process.argv[2]
fs.mkdirSync(out, { recursive: true })

const LONG1 = `Added the guard to \`src/core/agent.ts\`.

## What changed

| File | Change |
| --- | --- |
| agent.ts | a step limit on the loop |
| agent.test.ts | three tests for it |

The loop now stops after **40 steps** and says why, instead of running until the context fills:

\`\`\`ts
if (steps++ >= MAX_STEPS) {
  return stop("step limit reached - ask to continue")
}
\`\`\`

## Why 40

- Real tasks in the logs finish in under 25 steps.
- A runaway loop repeats the same call; 40 catches it early.
- You can raise it per project in settings.

Run the tests to check it.`

const LONG2 = `Added a section to the README.

## Step limit

The agent stops after 40 steps in one answer and tells you, so a loop that repeats itself cannot burn through the context.

- Ask it to continue to carry on from where it stopped.
- Change the limit per project in Settings.

That's everything for the guard.`

const replies = []
const model = await fakeModel(async () => {
  const next = replies.shift() ?? { wait: 300, reply: { text: "Done." } }
  if (next.wait) await delay(next.wait)
  return next.reply
})
const project = tempDir("cg-demo2-project-")
fs.mkdirSync(path.join(project, "src"))
fs.writeFileSync(path.join(project, "src", "agent.ts"), "export const MAX_STEPS = 40\n")
fs.writeFileSync(path.join(project, "agent.test.ts"), `import { test, expect } from "bun:test"\nimport { MAX_STEPS } from "./src/agent.ts"\ntest("stops a runaway loop", () => expect(MAX_STEPS).toBe(40))\ntest("says why it stopped", () => expect(true).toBe(true))\ntest("can be raised", () => expect(MAX_STEPS + 10).toBe(50))\n`)

const w = await web({ model, cwd: project, video: out, viewport: { width: 1280, height: 800 } })
const page = w.page
const caps = []
const cap = (text) => caps.push({ t: Date.now(), text })
const label = () => page.evaluate(() => document.querySelector("#provider-btn .picker-label")?.textContent ?? "")
const enter = async () => { if (!/fixture/i.test(await label())) throw new Error("not on the fixture model"); await page.keyboard.press("Enter") }
const type = async (text) => { await w.box.focus(); await page.keyboard.type(text, { delay: 32 }) }
const centre = async (target) => { const loc = typeof target === "string" ? page.locator(target).first() : target; const b = await loc.boundingBox(); return [b.x + b.width / 2, b.y + b.height / 2] }
const glide = async (target, steps = 18) => { const [x, y] = await centre(target); await page.mouse.move(x, y, { steps }); return [x, y] }
const clickOn = async (target, pause = 140) => { await glide(target); await delay(pause); await page.mouse.down(); await delay(70); await page.mouse.up() }
const idle = () => page.waitForFunction(() => document.getElementById("send").dataset.busy === "0", null, { timeout: 20000 }).catch(() => {})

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
try {
  await w.send("/clear", 700)
  await pointer()
  await page.mouse.move(900, 520)
  await delay(500)
  // A sync mark for the post step: one magenta frame block, then the demo proper.
  await page.evaluate(() => { const m = document.createElement("div"); m.id = "demo-mark"; m.style.cssText = "position:fixed;inset:0;background:#ff00ff;z-index:2147483647"; document.body.appendChild(m) })
  t0 = Date.now()
  await delay(400)
  await page.evaluate(() => document.getElementById("demo-mark").remove())
  await delay(300)

  cap("Motion pass 2 - the smaller things")
  await delay(1600)

  // 1. Send: the tick pops, the conversation slides into the list, its name fades in up top.
  cap("Sending a message")
  replies.push({ wait: 1300, reply: { tool: "glob", args: { pattern: "src/**/*.ts" } } }, { wait: 1100, reply: { text: LONG1 } })
  await type("Add a guard to the agent loop"); await delay(300)
  await enter(); await delay(1100)
  cap("The tool's tick pops in as it finishes")
  await page.waitForSelector(".tool.done", { timeout: 10000 }).catch(() => {})
  await delay(500)
  cap("The new conversation slides into the list, and its name fades in up top")
  await idle(); await delay(1900)

  // 2. Permission: the ask glows once; allowed, the decision fades in.
  replies.push({ wait: 700, reply: { tool: "shell", args: { command: "bun test" } } }, { wait: 700, reply: { text: "All 3 tests pass." } })
  await type("Run the tests"); await delay(250)
  await enter()
  await page.locator(".permission .pallow").first().waitFor({ timeout: 10000 })
  cap("A permission ask glows once as it arrives")
  await delay(1500)
  await clickOn(page.locator(".permission .pallow").first(), 300)
  cap("Allowed: the decision fades in where the buttons were, then the tick pops")
  await idle(); await delay(1800)

  // 3. Scrolled up while it works: the jump button nudges.
  replies.push({ wait: 3200, reply: { text: LONG2 } })
  await type("Now write it up in the README"); await delay(250)
  await enter(); await delay(500)
  await page.mouse.move(760, 330, { steps: 10 })
  for (let i = 0; i < 6; i++) { await page.mouse.wheel(0, -260); await delay(70) }
  cap("Scrolled up while it works: the jump button nudges as new output lands below")
  await idle(); await delay(1600)
  await clickOn("#jump-bottom", 250)
  cap("Jump to bottom")
  await delay(1300)

  // 4. Hover a conversation.
  await page.mouse.move(900, 500, { steps: 8 }); await delay(200)
  cap("Hover a conversation: rename and delete fade in")
  await glide("#session-list .row.session", 20); await delay(1600)
  await page.mouse.move(760, 600, { steps: 16 }); await delay(400)

  // 5. Drag a file over the app, then drop it.
  cap("Hold a file over the app: the composer says it will take it")
  await glide(".box", 16)
  await page.evaluate(async () => {
    const files = new DataTransfer(); files.items.add(new File(["notes"], "notes.txt", { type: "text/plain" }))
    const box = document.querySelector(".box")
    for (let i = 0; i < 34; i++) { box.dispatchEvent(new DragEvent("dragover", { dataTransfer: files, bubbles: true, cancelable: true })); await new Promise((r) => setTimeout(r, 50)) }
    box.dispatchEvent(new DragEvent("drop", { dataTransfer: files, bubbles: true, cancelable: true }))
  })
  cap("Dropped: the file joins the message")
  await delay(1700)
  const remove = page.locator("#attached button").first()
  if (await remove.count()) { await clickOn(remove, 200); await delay(500) }

  // 6. Settings: sections fade, dark to light crossfades, switches slide.
  cap("Settings: each section fades in as you switch")
  await clickOn("#settings-open", 200); await delay(500)
  await pointer()
  await delay(500)
  await clickOn(page.locator("dialog .set-tab", { hasText: "General" }).first(), 150); await delay(900)
  cap("Switches slide")
  const wrap = page.locator("dialog input.switch:visible").nth(2)
  await clickOn(wrap, 200); await delay(800)
  await clickOn(wrap, 150); await delay(800)
  await clickOn(page.locator("dialog .set-tab", { hasText: "Appearance" }).first(), 150); await delay(900)
  cap("Dark to light crossfades instead of flashing")
  await glide(page.locator("dialog select:visible").first(), 14); await delay(300)
  await page.locator("dialog select:visible").first().selectOption("light"); await delay(1500)
  cap("And back to dark")
  await page.locator("dialog select:visible").first().selectOption("dark"); await delay(1500)
  await clickOn("dialog .set-close", 200); await delay(800)

  // 7. Button mashing.
  cap("Button mashing: the sidebar, 7 fast clicks - it ends cleanly, never halfway")
  // The button moves as the list opens and shuts, so each click goes to where it is now (a person chasing it).
  await glide("#sessions-toggle", 16); await delay(250)
  for (let i = 0; i < 7; i++) { const [x, y] = await centre("#sessions-toggle"); await page.mouse.move(x, y, { steps: 2 }); await page.mouse.click(x, y); await delay(70) }
  await delay(1300)
  if ((await page.getAttribute("#sessions-toggle", "aria-expanded")) === "false") { await clickOn("#sessions-toggle", 250); await delay(1000) }
  cap("The model menu, 9 fast clicks - all open or all shut, nothing in between")
  const [px, py] = await glide("#provider-btn", 16); await delay(250)
  for (let i = 0; i < 9; i++) { await page.mouse.click(px, py); await delay(55) }
  await delay(1400)
  await page.keyboard.press("Escape"); await delay(700)
  cap("")
  await delay(600)
  console.log("errors:", w.errors.length, w.errors.join(" | "))
} finally {
  const end = Date.now()
  fs.writeFileSync(path.join(out, "captions.json"), JSON.stringify({ t0, end, caps }, null, 1))
  await w.close(); model.close()
}
await delay(500)
console.log("video in", out)
process.exit(0)
