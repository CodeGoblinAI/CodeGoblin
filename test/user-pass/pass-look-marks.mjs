// User pass, web app: one family of shapes and icons, and the conversation list's marks. Shawn: "if we have a general
// rounding bubble theme, then everything ... should kind of follow that rounded bubble theme. And if we have a
// certain type of arrow, that arrow should also apply elsewhere" - and, from Antigravity, the "little loading
// animation" beside a conversation that is working and the "little purple dot" on one that has just answered.
//   1. Every corner on screen comes from the scale, in every everyday state; no button is a typed symbol; every icon
//      is from the sprite at one stroke weight; send, back, forward, open-in-a-window and jump-to-bottom are one arrow.
//   2. While an answer runs, its conversation shows the working mark (a new one too, from the start); done with you
//      looking, nothing.
//   3. Done while you were in another tab: a dot on the row, one on the list's button while the list is hidden, and
//      "●" in the tab title; back in the tab, all three go.
//   4. Another tab's answer: this tab marks it working within moments, keeps the mark through conversations opened
//      in a hurry, and turns it into a dot when it ends; opening it clears the dot.
import { check, failed, fakeModel, tempDir, web, delay } from "./harness.mjs"

const plan = []
const model = await fakeModel(async () => {
  const next = plan.shift() ?? { wait: 0, reply: { text: "Done." } }
  if (next.wait) await delay(next.wait)
  return next.reply
})
const REPLY = "Added the guard.\n\n```ts\nif (steps++ >= 40) return stop()\n```\n\n| File | Change |\n| --- | --- |\n| `agent.ts` | guard |\n\nDone."
const w = await web({ model, cwd: tempDir("cg-marks-project-") })
const page = w.page

// ---- what is on screen ----
const SCALE = ["0px", "6px", "8px", "12px", "16px", "20px", "999px", "50%"]
const oddCorners = (p) => p.evaluate((scale) => {
  const allowed = new Set(scale)
  const odd = []
  for (const el of document.querySelectorAll("body *")) {
    if (!el.getClientRects().length || el.closest("svg") || el.matches(".i-stop")) continue
    const corners = getComputedStyle(el).borderRadius.split(" ")
    if (corners.some((c) => !allowed.has(c))) odd.push((el.id ? "#" + el.id : el.tagName.toLowerCase() + "." + String(el.className).trim().split(/\s+/).join(".")) + " " + corners.join(" "))
  }
  return odd
}, SCALE)
const glyphButtons = (p) => p.evaluate(() => [...document.querySelectorAll("button, .bp-tab b")]
  .filter((b) => b.getClientRects().length && !b.querySelector("svg") && /^[^\p{L}\p{N}\s]{1,3}$/u.test(b.textContent.trim()))
  .map((b) => (b.id || b.className || "button") + " " + JSON.stringify(b.textContent.trim())))
const iconsOn = (p) => p.evaluate(() => [...document.querySelectorAll("svg.i")].filter((s) => s.getClientRects().length).map((s) => {
  const href = s.querySelector("use")?.getAttribute("href") ?? ""
  return { href, found: Boolean(href && document.querySelector(href + " > *")), stroke: getComputedStyle(s).strokeWidth }
}))
const odd = new Set(), glyphs = new Set(), icons = []
const look = async (p = page) => {
  for (const o of await oddCorners(p)) odd.add(o)
  for (const g of await glyphButtons(p)) glyphs.add(g)
  icons.push(...await iconsOn(p))
}

// ---- the conversation list ----
const rows = (p) => p.evaluate(() => [...document.querySelectorAll("#session-list .row.session")].map((r) => ({
  title: r.querySelector(".label")?.textContent ?? "", state: r.dataset.state ?? "", active: r.classList.contains("active"),
  mark: r.querySelector(".state")?.className ?? "",
})))
// Looked at from here every 100 ms (the page's own policy refuses code built from a string, rightly).
const waitRows = async (p, test, timeout = 8000) => {
  for (const end = Date.now() + timeout; Date.now() < end; await delay(100)) if (test(await rows(p))) return true
  return false
}
const label = (p) => p.evaluate(() => document.querySelector("#provider-btn .picker-label")?.textContent ?? "")
const sendOn = async (p, text) => {
  const box = p.getByRole("textbox", { name: "Message or slash command" })
  if (!text.startsWith("/") && !/fixture/i.test(await label(p))) throw new Error("refusing to send: the model is not the fixture (" + (await label(p)) + ")")
  await box.fill(text); await p.keyboard.press("Escape"); await p.keyboard.press("Enter")
}
const idle = (p) => p.waitForFunction(() => document.getElementById("send").dataset.busy === "0", null, { timeout: 15000 }).catch(() => {})
const hide = (p) => p.evaluate(() => Object.defineProperty(document, "visibilityState", { configurable: true, get: () => "hidden" }))
const show = (p) => p.evaluate(() => { delete document.visibilityState; document.dispatchEvent(new Event("visibilitychange")) })

let b
try {
  await w.send("/clear", 700)
  await look()

  // 2. Working, from the very start of a new conversation.
  plan.push({ wait: 1200, reply: { tool: "glob", args: { pattern: "*.md" } } }, { wait: 1500, reply: { text: REPLY } })
  await sendOn(page, "Add a guard to the agent loop")
  check("a conversation just begun is in the list at once, with the working mark", await waitRows(page, (list) => list.some((r) => r.active && r.state === "working"), 2500), JSON.stringify(await rows(page)))
  await idle(page); await delay(500)
  check("done while you look: no mark, no dot, and the title is plain", (await rows(page)).every((r) => !r.state) && (await page.title()) === "CodeGoblin", JSON.stringify(await rows(page)) + " " + (await page.title()))
  await look()

  // 1. The furniture, open: menus, the + dialog, settings with its dropdowns, a permission.
  await page.click("#provider-btn"); await delay(400); await look(); await page.keyboard.press("Escape"); await delay(200)
  await page.click("#mode-btn"); await delay(400); await look(); await page.keyboard.press("Escape"); await delay(200)
  await page.click("#attach"); await delay(400); await look(); await page.keyboard.press("Escape"); await delay(300)
  await w.send("/settings", 600)
  for (const tab of ["General", "Appearance", "Model"]) { await page.locator("dialog .set-tab", { hasText: tab }).first().click(); await delay(300); await look() }
  const dropdowns = await page.locator("dialog .set-tab", { hasText: "Appearance" }).first().click().then(() => page.evaluate(() =>
    [...document.querySelectorAll("dialog select")].filter((s) => s.getClientRects().length).map((s) => { const st = getComputedStyle(s); return st.appearance === "none" && st.backgroundImage.includes("svg") && parseFloat(st.paddingRight) >= 26 })))
  check("a dropdown in settings has the composer's chevron, with room for it", dropdowns.length >= 2 && dropdowns.every(Boolean), JSON.stringify(dropdowns))
  await page.locator("dialog .set-close").click(); await delay(300)
  // A command that takes a moment, so its row is seen running.
  const slowCommand = process.platform === "win32" ? "ping -n 3 127.0.0.1 > nul & echo marks" : "sleep 2; echo marks"
  plan.push({ wait: 0, reply: { tool: "shell", args: { command: slowCommand } } })
  await w.send("Run the check", 1500); await look()
  await page.locator(".permission .pallow").first().click()
  const toolMark = await page.waitForFunction(() => {
    const spin = document.querySelector(".tool.running .spin")
    return spin ? getComputedStyle(spin).animationName : false
  }, null, { timeout: 4000 }).then((h) => h.jsonValue(), () => "never seen running")
  check("a running tool shows the same working mark", toolMark === "work", String(toolMark))
  await idle(page); await delay(400)
  await page.locator("#session-list .row.session").first().hover(); await delay(300); await look(); await page.mouse.move(700, 400)
  check("every corner on screen comes from the one scale", odd.size === 0, [...odd].slice(0, 12).join(" | "))
  check("no button is a typed symbol: each is a drawn icon", glyphs.size === 0, [...glyphs].join(" | "))
  check("every icon is from the sprite, all at one stroke weight", icons.length > 10 && icons.every((i) => i.found) && new Set(icons.map((i) => i.stroke)).size === 1,
    icons.length + " icons; strokes " + [...new Set(icons.map((i) => i.stroke))].join(",") + "; missing " + icons.filter((i) => !i.found).map((i) => i.href).join(","))
  const arrows = await page.evaluate(() => ["#send .i-send", "#jump-bottom .i", "#bp-back .i", "#bp-forward .i", "#bp-window .i"].map((q) => document.querySelector(q + " use")?.getAttribute("href")))
  check("send, jump to bottom, back, forward and open-in-a-window are one arrow, turned", arrows.every((h) => h === "#i-arrow"), JSON.stringify(arrows))

  // The panel buttons stay put (as Claude's): a real mouse clicks the same spot twice and the panel shuts and opens
  // again; nothing on screen sits under a button, panel open or shut.
  const covered = () => page.evaluate(() => {
    const hits = []
    const buttons = ["sessions-toggle", "browser-toggle", "activity-toggle"].map((id) => document.getElementById(id).getBoundingClientRect())
    for (const el of document.querySelectorAll(".brand img, .brand span, #new-session, #session-title, #usage-readout, .act-head > *, .bp-tabs > *")) {
      const r = el.getBoundingClientRect()
      if (!r.width || !el.getClientRects().length || getComputedStyle(el).visibility === "hidden") continue
      if (buttons.some((b) => r.left < b.right && r.right > b.left && r.top < b.bottom && r.bottom > b.top)) hits.push(el.id || el.className || el.tagName)
    }
    return hits
  })
  for (const id of ["sessions-toggle", "activity-toggle"]) {
    const at = await page.locator("#" + id).boundingBox()
    const was = await page.getAttribute("#" + id, "aria-expanded")
    await page.mouse.click(at.x + at.width / 2, at.y + at.height / 2); await delay(450)
    const middle = { state: await page.getAttribute("#" + id, "aria-expanded"), box: await page.locator("#" + id).boundingBox(), covered: await covered() }
    await page.mouse.click(at.x + at.width / 2, at.y + at.height / 2); await delay(450)
    check(`the ${id === "sessions-toggle" ? "conversation list" : "activity"} button stays put: the same spot clicked twice shuts and reopens it, nothing under it`,
      middle.state !== was && (await page.getAttribute("#" + id, "aria-expanded")) === was && Math.abs(middle.box.x - at.x) < 1 && Math.abs(middle.box.y - at.y) < 1 && middle.covered.length === 0 && (await covered()).length === 0,
      JSON.stringify({ was, middle }))
  }

  // 3. Answered while you were in another tab.
  await hide(page)
  plan.push({ wait: 1200, reply: { text: "All three pass." } })
  await sendOn(page, "Now run the tests")
  await idle(page); await delay(600)
  const away = await rows(page)
  check("answered while you were in another tab: its row has the dot", away.some((r) => r.active && r.state === "unread" && /unread/.test(r.mark)), JSON.stringify(away))
  check("and the tab's title says so", (await page.title()).startsWith("●"), await page.title())
  await page.click("#sessions-toggle"); await delay(450)
  const toggleDot = await page.evaluate(() => getComputedStyle(document.getElementById("sessions-toggle"), "::after").content)
  await page.click("#sessions-toggle"); await delay(450)
  check("with the list hidden, its button carries the dot", toggleDot !== "none" && toggleDot !== "normal", toggleDot)
  await show(page); await delay(2200)
  check("back in the tab, the dot and the title's mark go once you have seen it", (await rows(page)).every((r) => !r.state) && (await page.title()) === "CodeGoblin", JSON.stringify(await rows(page)) + " " + (await page.title()))

  // 4. Another tab's answer.
  b = await page.context().newPage()
  b.on("pageerror", (e) => w.errors.push("tab B: " + e))
  await b.goto(w.url); await b.waitForTimeout(800)
  await b.waitForFunction(() => { const t = document.querySelector("#provider-btn .picker-label")?.textContent ?? ""; return t.trim() && !/loading/i.test(t) }, null, { timeout: 20000 }).catch(() => {})
  if (!/fixture/i.test(await label(b))) { await sendOn(b, "/model local/fixture"); await b.waitForTimeout(600) }
  await sendOn(b, "/clear"); await b.waitForTimeout(600)
  plan.push({ wait: 6000, reply: { text: "The other tab's answer." } })
  await sendOn(b, "A long one in the other tab")
  const elsewhere = await waitRows(page, (list) => list.some((r) => !r.active && r.state === "working"), 4000)
  check("another tab's answer: this tab marks that conversation working within moments", elsewhere, JSON.stringify(await rows(page)))
  // Opened in a hurry, back and forth, ending where we started: the mark stays put, no dot appears early.
  const ours = (await rows(page)).find((r) => r.active)?.title
  for (let i = 0; i < 6; i++) {
    const target = page.locator("#session-list .row.session .label", { hasText: i % 2 === 0 ? "A long one" : ours }).first()
    await target.click({ timeout: 2000 }).catch(() => {}); await delay(120)
  }
  await page.locator("#session-list .row.session .label", { hasText: ours }).first().click(); await delay(900)
  const mashed = await rows(page)
  check("conversations opened six times in a hurry: still one row each, the other still working, no dot yet",
    mashed.length === new Set(mashed.map((r) => r.title)).size && mashed.some((r) => /A long one/.test(r.title) && r.state === "working") && !mashed.some((r) => r.state === "unread"), JSON.stringify(mashed))
  await idle(b)
  const ended = await waitRows(page, (list) => list.some((r) => /A long one/.test(r.title) && r.state === "unread"), 6000)
  check("when it ends there, this tab turns the mark into a dot", ended, JSON.stringify(await rows(page)))
  check("the tab that ran it, looking at it, shows no dot", (await rows(b)).every((r) => r.state !== "unread"), JSON.stringify(await rows(b)))
  await page.locator("#session-list .row.session .label", { hasText: "A long one" }).first().click(); await delay(900)
  check("opening it clears the dot and the title", (await rows(page)).every((r) => !r.state) && (await page.title()) === "CodeGoblin", JSON.stringify(await rows(page)) + " " + (await page.title()))
  check("no page errors in either tab", w.errors.length === 0, w.errors.join(" | "))
} catch (error) {
  check("look and marks pass", false, error.stack ?? String(error))
} finally {
  await w.close(); model.close()
}
console.log(failed() ? `\n${failed()} failed` : "\nall passed")
process.exit(failed() ? 1 : 0)
