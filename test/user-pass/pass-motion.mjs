// User pass, web app: motion. Panels slide, menus and dialogs rise in, what arrives in the conversation rises
// into place, the composer glides off the home page, three dots say the model is working - and with the
// Animations setting off or the system asking for less motion, none of it moves. Fixture model only.
// Run: node test/user-pass/pass-motion.mjs [--video]   (--video records it to output/motion/ to watch)
import fs from "node:fs"
import path from "node:path"
import { check, delay, failed, fakeModel, tempDir, web } from "./harness.mjs"

const record = process.argv.includes("--video")
const out = path.join(import.meta.dirname, "../../output/motion")
if (record) fs.mkdirSync(out, { recursive: true })
// While watching, a beat after each step so the eye can follow it; the checks themselves need none.
const beat = (ms = 700) => (record ? delay(ms) : Promise.resolve())

let slow = 0
const model = await fakeModel(async () => {
  if (slow) await delay(slow)
  return { text: "Done - the guard is in `src/core/agent.ts`, and the tests pass." }
})
const project = tempDir("cg-motion-project-")
fs.writeFileSync(path.join(project, "README.md"), "# demo\n")
const w = await web({ model, cwd: project, video: record ? out : null })
const page = w.page
/** How many animations or transitions are running on what the selector finds (or the element itself). */
const moving = (sel) => page.evaluate((s) => [...document.querySelectorAll(s)].reduce((n, el) => n + el.getAnimations().length, 0), sel)
const style = (sel, prop, pseudo = null) => page.evaluate(([s, p, ps]) => getComputedStyle(document.querySelector(s), ps).getPropertyValue(p), [sel, prop, pseudo])
const settle = () => delay(450)

try {
  await w.send("/clear", 700)
  await beat()

  // Menus unfold from their button, and its caret turns over.
  await page.click("#provider-btn")
  check("the model menu rises in when it opens", (await moving("#provider-menu")) > 0)
  await settle()
  check("and ends fully shown, its caret turned over", (await style("#provider-menu", "opacity")) === "1" && (await style("#provider-btn .picker-caret", "rotate")) === "180deg", await style("#provider-btn .picker-caret", "rotate"))
  await beat()
  await page.keyboard.press("Escape")
  check("closing it, it is gone at once - nothing half-faded left in the way", await page.evaluate(() => document.getElementById("provider-menu").hidden))
  await beat(400)
  await page.click("#mode-btn"); await beat(); await page.keyboard.press("Escape"); await beat(400)

  // Dialogs rise out of a dimming page, and leave at once.
  await page.click("#settings-open")
  check("a dialog rises in", (await moving("dialog[open]")) > 0)
  await settle(); await beat()
  await page.locator("dialog .set-close").click()
  check("and closing it, it is gone at once", await page.evaluate(() => !document.querySelector("dialog[open]")))
  await delay(100)
  check("a dialog that replaces another just appears (no second dimming), and only it is open", await page.evaluate(() => { makeDialog("First"); makeDialog("Second"); const open = [...document.querySelectorAll("dialog[open]")]; const ok = open.length === 1 && open[0].getAttribute("aria-label") === "Second" && open[0].classList.contains("swap") && open[0].getAnimations().length === 0; open.forEach((d) => d.close()); return ok }))
  await beat(400)

  // Side panels slide; out of sight they take no clicks.
  await page.click("#sessions-toggle")
  check("hiding the conversation list slides it out", (await moving("aside")) > 0 && (await style("aside", "pointer-events")) === "none")
  await settle()
  check("and it ends out of sight", (await style("aside", "visibility")) === "hidden" && parseFloat(await style("aside", "margin-left")) < -200, await style("aside", "margin-left"))
  await beat()
  await page.click("#sessions-toggle")
  check("showing it slides it back", (await moving("aside")) > 0 && (await style("aside", "visibility")) === "visible")
  await settle(); await beat()
  check("and it is back in place", (await style("aside", "margin-left")) === "0px")
  await page.click("#activity-toggle")
  check("the activity panel slides in too", (await moving("section.activity")) > 0)
  await settle(); await beat()
  await page.click("#activity-toggle"); await settle(); await beat(400)

  // Sending from the home page: the composer glides down, your message rises in, the dots say it is working.
  await w.box.fill("Add a guard to the agent loop"); await beat(400)
  slow = 2500
  await page.keyboard.press("Enter")
  check("the composer glides from the home page to the foot of the conversation", (await moving(".composer")) > 0)
  check("your message rises into place", (await moving("#thread > .turn.user")) > 0)
  await delay(500)
  check("while it works, three dots pulse at the foot of the conversation", (await style("#thread", "visibility", "::after")) === "visible" && (await style("#thread", "animation-name", "::after")) === "working")
  check("and the send button has turned into stop", await page.evaluate(() => document.getElementById("send").classList.contains("stopping")))
  await page.waitForFunction(() => /guard is in/.test(document.getElementById("thread").innerText), null, { timeout: 8000 })
  await delay(300)
  check("when the answer is done the dots go (their space stays, so nothing jumps)", (await style("#thread", "visibility", "::after")) === "hidden" && (await style("#thread", "height", "::after")) === "5px")
  slow = 0
  await beat(900)

  // Reloading lays the page out in place: a panel kept hidden does not slide out on load.
  await page.click("#sessions-toggle"); await settle()
  await page.reload(); await page.waitForTimeout(50)
  check("a reload does not replay the panel slide", (await moving("aside")) === 0 && (await style("aside", "visibility")) === "hidden")
  await page.waitForTimeout(600)
  await w.fixture()
  await page.click("#sessions-toggle"); await settle(); await beat()

  // Opening another conversation: it fades in.
  await w.send("/clear", 700)
  await page.locator("#session-list .row.session .label").first().click()
  const faded = await page.waitForFunction(() => {
    const thread = document.getElementById("thread")
    return Boolean(thread.querySelector(".turn")) && [thread, ...thread.children].some((el) => el.getAnimations().length)
  }, null, { timeout: 4000 }).then(() => true, () => false)
  check("opening a conversation from the list brings it in with a fade", faded)
  await settle(); await beat()

  // Animations off: still.
  await page.evaluate(() => saveSettings({ animations: false })); await delay(200)
  await page.click("#provider-btn")
  const menuStill = (await moving("#provider-menu")) === 0
  await page.keyboard.press("Escape")
  await page.click("#sessions-toggle")
  const asideStill = (await moving("aside")) === 0 && (await style("aside", "visibility")) === "hidden"
  await page.click("#sessions-toggle")
  await page.click("#settings-open")
  const dialogStill = (await moving("dialog[open]")) === 0
  await page.locator("dialog .set-close").click()
  check("with Animations off, menus, panels and dialogs just appear", menuStill && asideStill && dialogStill, JSON.stringify({ menuStill, asideStill, dialogStill }))
  await page.evaluate(() => saveSettings({ animations: true })); await delay(200)

  // The system asking for less motion is obeyed too.
  await page.emulateMedia({ reducedMotion: "reduce" })
  await page.click("#provider-btn")
  const reduced = (await moving("#provider-menu")) === 0
  await page.keyboard.press("Escape")
  await w.send("one more", 1200)
  check("with the system set to reduce motion, nothing moves", reduced && (await moving("#thread > *, .composer")) === 0)
  await page.emulateMedia({ reducedMotion: "no-preference" })

  // A phone: the panels are drawers over the conversation.
  await page.setViewportSize({ width: 390, height: 844 }); await delay(500)
  await page.click("#sessions-toggle")
  check("on a phone the conversation list slides in as a drawer", (await moving("aside")) > 0 || (await moving("#panel-backdrop")) > 0)
  await settle(); await beat()
  check("and sits over the conversation, in place", (await style("aside", "translate")) === "none" || (await style("aside", "translate")) === "0px", await style("aside", "translate"))
  await page.click("#panel-backdrop", { position: { x: 370, y: 400 } }); await settle(); await beat()
  check("tapping beside it slides it away", (await style("aside", "visibility")) === "hidden")

  check("no console errors", w.errors.length === 0, w.errors.join(" | "))
} catch (error) { check("motion pass", false, error.stack || error.message) } finally { await w.close(); model.close() }
if (record) console.log("video in", out)
console.log(failed() ? `\n${failed()} failed` : "\nall passed")
process.exit(0)
