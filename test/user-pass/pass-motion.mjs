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
// Replies to give before the answer - a tool call, say - one per model request.
const steps = []
const model = await fakeModel(async () => {
  if (slow) await delay(slow)
  if (steps.length) return steps.shift()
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
/** Every element.animate() the app starts is noted, so a short animation is seen even if it ends between two looks. */
const watchAnimate = () => page.evaluate(() => {
  if (window.__animated) return
  window.__animated = []
  const real = Element.prototype.animate
  Element.prototype.animate = function (...args) { window.__animated.push((this.id ? "#" + this.id : "") + "." + String(this.className || "").trim().split(/\s+/).join(".")); return real.apply(this, args) }
  const realShift = document.startViewTransition?.bind(document)
  if (realShift) document.startViewTransition = (update) => { window.__animated.push("view-transition"); return realShift(update) }
})
const animated = () => page.evaluate(() => window.__animated.splice(0))

try {
  await watchAnimate()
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
  steps.push({ tool: "glob", args: { pattern: "*.md" } })
  await animated()
  await page.keyboard.press("Enter")
  check("the composer glides from the home page to the foot of the conversation", (await moving(".composer")) > 0)
  check("your message rises into place", (await moving("#thread > .turn.user")) > 0)
  await delay(500)
  check("while it works, the working mark (four dots, the lit one going round) is at the foot of the conversation", (await style("#thread", "visibility", "::after")) === "visible" && (await style("#thread", "animation-name", "::after")) === "work")
  check("and the send button has turned into stop", await page.evaluate(() => document.getElementById("send").classList.contains("stopping")))
  await page.waitForFunction(() => /guard is in/.test(document.getElementById("thread").innerText), null, { timeout: 8000 })
  await delay(300)
  check("when the answer is done the dots go (their space stays, so nothing jumps)", (await style("#thread", "visibility", "::after")) === "hidden" && (await style("#thread", "height", "::after")) === "5px")
  const seen = await animated()
  check("the tool's tick popped in as it finished", seen.some((t) => t === ".spin"), seen.join(" "))
  check("the new conversation slid into the list, and its name faded in at the top", seen.some((t) => /row\.session/.test(t)) && seen.includes("#session-title."), seen.join(" "))
  slow = 0
  await beat(900)

  // Reloading lays the page out in place: a panel kept hidden does not slide out on load.
  await page.click("#sessions-toggle"); await settle()
  await page.reload(); await page.waitForTimeout(50)
  check("a reload does not replay the panel slide", (await moving("aside")) === 0 && (await style("aside", "visibility")) === "hidden")
  await page.waitForTimeout(600)
  await w.fixture()
  await watchAnimate()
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

  // The smaller things.
  await animated()
  await page.evaluate(() => { document.getElementById("hint").textContent = "a new hint" })
  check("a new hint under the composer fades in", (await animated()).includes("#hint."))
  await page.mouse.move(700, 300); await delay(100)
  await page.locator("#session-list .row.session").first().hover()
  check("a conversation's rename and delete fade in under the pointer", (await moving("#session-list .row.session .actions")) > 0)
  await page.mouse.move(700, 300)
  const dragOver = () => page.evaluate(() => { const files = new DataTransfer(); files.items.add(new File(["x"], "notes.txt", { type: "text/plain" })); for (let i = 0; i < 20; i++) document.querySelector(".box").dispatchEvent(new DragEvent("dragover", { dataTransfer: files, bubbles: true, cancelable: true })) })
  await dragOver()
  const lit = await page.evaluate(() => document.body.classList.contains("dropping") && getComputedStyle(document.querySelector(".box"), "::after").content.includes("Drop to attach"))
  await beat(); await delay(400)
  check("a file held over the app lights the composer up with 'Drop to attach', and it goes when the file does", lit && !(await page.evaluate(() => document.body.classList.contains("dropping"))))
  await page.evaluate(() => saveSettings({ appearance: "light" })); await delay(700); await beat()
  const toLight = (await animated()).includes("view-transition") && await page.evaluate(() => document.body.classList.contains("light"))
  await page.evaluate(() => saveSettings({ appearance: "dark" })); await delay(700)
  check("switching dark to light and back crossfades the page", toLight && (await animated()).includes("view-transition") && !(await page.evaluate(() => document.body.classList.contains("light"))))

  // A permission ask glows once as it arrives; answered, the answer fades in where the buttons were.
  steps.push({ tool: "shell", args: { command: "echo motion" } })
  await w.box.fill("run the check"); await page.keyboard.press("Enter")
  await page.locator(".permission .pallow").first().waitFor({ timeout: 8000 })
  check("a permission ask arrives with a soft gold glow", await page.evaluate(() => [...document.querySelectorAll(".permission")].some((box) => box.getAnimations().some((a) => a.animationName === "ask"))))
  await beat()
  await page.locator(".permission .pallow").first().click()
  // It is written once the app has the answer back, a moment after the click.
  check("answered, what was decided fades in where the buttons were", await page.waitForFunction(() => [...document.querySelectorAll(".permission .presolved")].some((el) => el.getAnimations().length), null, { timeout: 3000 }).then(() => true, () => false))
  await page.waitForFunction(() => document.getElementById("send").dataset.busy === "0", null, { timeout: 8000 }).catch(() => {})
  await settle(); await beat()

  // Mashed: every toggle hit faster than its animation, then checked whole - nothing stuck halfway, doubled, or
  // out of step with what the app thinks it shows.
  const mash = (sel, times, gap = 35) => page.evaluate(async ([s, n, g]) => { const b = document.querySelector(s); for (let i = 0; i < n; i++) { b.click(); await new Promise((r) => setTimeout(r, g)) } }, [sel, times, gap])
  await mash("#sessions-toggle", 7); await delay(600)
  const side = await page.evaluate(() => { const a = document.querySelector("aside"), st = getComputedStyle(a); return { open: document.getElementById("sessions-toggle").getAttribute("aria-expanded"), visibility: st.visibility, margin: st.marginLeft, moving: a.getAnimations().length } })
  check("conversation list button hit 7 times fast: it ends shut, out of sight, not halfway", side.open === "false" && side.visibility === "hidden" && parseFloat(side.margin) <= -180 && side.moving === 0, JSON.stringify(side))
  await mash("#activity-toggle", 5); await delay(600)
  const act = await page.evaluate(() => { const a = document.querySelector("section.activity"), st = getComputedStyle(a); return { open: document.getElementById("activity-toggle").getAttribute("aria-expanded"), visibility: st.visibility, margin: st.marginRight, moving: a.getAnimations().length } })
  check("activity button hit 5 times fast: it ends open, all the way in", act.open === "true" && act.visibility === "visible" && act.margin === "0px" && act.moving === 0, JSON.stringify(act))
  await page.click("#activity-toggle"); await page.click("#sessions-toggle"); await settle()
  await mash("#provider-btn", 9, 25); await delay(500)
  const menu = await page.evaluate(() => { const m = document.getElementById("provider-menu"); return { hidden: m.hidden, expanded: document.getElementById("provider-btn").getAttribute("aria-expanded"), opacity: getComputedStyle(m).opacity, moving: m.getAnimations().length } })
  check("model menu button hit 9 times fast: open or shut, it is all one or the other", menu.moving === 0 && (menu.hidden ? menu.expanded === "false" : menu.expanded === "true" && menu.opacity === "1"), JSON.stringify(menu))
  await page.keyboard.press("Escape"); await w.box.focus()
  for (let i = 0; i < 8; i++) { await page.keyboard.type("/"); await page.keyboard.press("Backspace") }
  await delay(400)
  const pal = await page.evaluate(() => { const p = document.querySelector(".palette"); return { hidden: p.hidden, moving: p.getAnimations().length, box: document.getElementById("input").value } })
  check("the command list opened and shut 8 times fast: it ends shut with the box empty", pal.hidden && pal.moving === 0 && pal.box === "", JSON.stringify(pal))
  await page.evaluate(async () => { for (let i = 0; i < 5; i++) { openSettingsDialog(); await new Promise((r) => setTimeout(r, 30)) } }); await delay(400)
  const dlg = await page.evaluate(() => ({ open: document.querySelectorAll("dialog[open]").length, all: document.querySelectorAll("dialog").length, opacity: getComputedStyle(document.querySelector("dialog[open]")).opacity }))
  check("settings opened 5 times fast: one dialog, fully shown", dlg.open === 1 && dlg.all === 1 && dlg.opacity === "1", JSON.stringify(dlg))
  await page.keyboard.press("Escape"); await delay(300)
  check("and Escape leaves none behind", (await page.evaluate(() => document.querySelectorAll("dialog").length)) === 0)
  slow = 1500
  await w.box.fill("a slow one"); await page.keyboard.press("Enter"); await delay(250)
  await mash("#send", 5, 40); await delay(2500)
  const btn = await page.evaluate(() => { const s = document.getElementById("send"); const o = (q) => getComputedStyle(s.querySelector(q)).opacity; return { busy: s.dataset.busy, stopping: s.classList.contains("stopping"), stop: o(".i-stop"), arrow: o(".i-send"), working: document.body.classList.contains("working"), dots: getComputedStyle(document.getElementById("thread"), "::after").visibility } })
  check("stop hit 5 times fast while it works: the button, the dots and the state still agree", btn.busy === "0" && !btn.stopping && btn.arrow === "1" && btn.stop === "0" && !btn.working && btn.dots === "hidden", JSON.stringify(btn))
  slow = 0
  for (let i = 0; i < 3; i++) { await w.box.fill("/clear"); await page.keyboard.press("Enter"); await delay(60); await w.box.fill("quick " + i); await page.keyboard.press("Enter"); await delay(60) }
  await page.waitForFunction(() => document.getElementById("send").dataset.busy === "0", null, { timeout: 10000 }).catch(() => {}); await delay(700)
  const comp = await page.evaluate(() => { const c = document.querySelector(".composer"); const r = c.getBoundingClientRect(); return { moving: c.getAnimations().length, translate: getComputedStyle(c).translate, top: Math.round(r.top), bottom: Math.round(r.bottom), height: innerHeight, home: document.body.classList.contains("home"), turns: document.querySelectorAll("#thread .turn").length } })
  check("clearing and sending in quick turns: the composer ends where it belongs, not mid-glide", comp.moving === 0 && comp.translate === "none" && comp.top >= 0 && comp.bottom <= comp.height && comp.home === (comp.turns === 0), JSON.stringify(comp))
  await page.evaluate(() => { for (const appearance of ["light", "dark", "light", "dark", "light"]) void saveSettings({ appearance }) }); await delay(1500)
  check("dark and light switched 5 times fast: the page shows what was saved last", await page.evaluate(() => document.body.classList.contains("light") === (webSettings.appearance === "light")))
  await page.evaluate(() => saveSettings({ appearance: "dark" })); await delay(800)
  await delay(400)
  const stuck = await page.evaluate(() => document.getAnimations().filter((a) => a.playState === "running" && a.effect?.getComputedTiming().iterations !== Infinity).map((a) => (a.effect?.target?.id || a.effect?.target?.className || "?") + ":" + (a.animationName || a.transitionProperty || "script")))
  check("after all the mashing, nothing is left mid-animation", stuck.length === 0, stuck.join(", "))
  const faint = await page.evaluate(() => [...document.querySelectorAll("#thread > :not(.worked), .composer, aside, .picker-menu:not([hidden]), #session-title, #hint")].filter((e) => getComputedStyle(e).opacity !== "1").map((e) => e.id || e.className))
  check("and nothing is left faded out", faint.length === 0, faint.join(", "))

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
