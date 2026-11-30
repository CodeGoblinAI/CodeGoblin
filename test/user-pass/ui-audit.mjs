// Screenshots of the web app in every everyday state, for a look-and-feel pass: home, a finished answer, an
// answer running (empty box and with a draft), the pickers, the palette, settings, light, and a phone.
// Fixture model only. Run: node test/user-pass/ui-audit.mjs [label]   -> output/ui-audit/<label>/
import fs from "node:fs"
import path from "node:path"
import { fakeModel, tempDir, web, delay } from "./harness.mjs"
const label = process.argv[2] ?? "now"
const out = path.join(import.meta.dirname, "../../output/ui-audit", label); fs.mkdirSync(out, { recursive: true })
const reply = "Here is what I found.\n\n## Plan\n\n1. Read `src/core/agent.ts`\n2. Add the guard\n\n```ts\nexport function guard(n: number) {\n  return n > 0\n}\n```\n\n| File | Change |\n| --- | --- |\n| agent.ts | guard added |\n\nDone: **1 file** changed."
let n = 0, slow = false
// Replies to give first, one per model request (a tool call that needs asking, say).
const queue = []
const model = await fakeModel(async () => {
  if (queue.length) return queue.shift()
  n++
  if (slow) { await delay(6000); return { text: "Still on it - done now." } }
  return n % 2 === 1 ? { tool: "glob", args: { pattern: "*.md" } } : { text: reply, usage: { prompt_tokens: 4300, completion_tokens: 120 } }
})
const project = tempDir("cg-ui-project-")
fs.writeFileSync(path.join(project, "README.md"), "# demo\n")
const w = await web({ model, cwd: project, scale: 2 })
const page = w.page
const shot = (name) => page.screenshot({ path: path.join(out, name + ".png") })
const composer = (name) => page.locator(".composer").screenshot({ path: path.join(out, name + ".png") })
// Where each control in the composer's bottom row sits: a misaligned one shows as a different centre.
const row = () => page.evaluate(() => [...document.querySelectorAll(".box-row > *:not([hidden])")].filter((e) => e.offsetParent).map((e) => {
  const r = e.getBoundingClientRect()
  return `${(e.id || e.className).toString().padEnd(14)} x=${Math.round(r.x)} w=${Math.round(r.width)} h=${Math.round(r.height)} centreY=${(r.y + r.height / 2).toFixed(1)}`
}).join("\n"))
const report = []
try {
  await w.send("/clear", 800)
  await shot("01-home"); await composer("01-home-composer")
  report.push("home row:\n" + await row())
  await w.box.fill("Add a guard to the agent loop"); await shot("02-home-draft"); await composer("02-home-draft-composer")
  await w.box.fill("")
  await page.locator("#provider-btn").click(); await page.waitForTimeout(300); await shot("03-model-picker"); await page.keyboard.press("Escape")
  await page.locator("#mode-btn").click(); await page.waitForTimeout(300); await shot("04-mode-picker"); await page.keyboard.press("Escape")
  await w.box.fill("/"); await page.waitForTimeout(300); await shot("05-palette"); await w.box.fill("")
  await w.send("Add a guard to the agent loop", 3000)
  await shot("06-chat"); await composer("06-chat-composer")
  report.push("chat row:\n" + await row())
  slow = true
  await w.send("Now check the tests", 700)
  await shot("07-busy-empty"); await composer("07-busy-empty-composer")
  report.push("busy row:\n" + await row())
  await w.box.fill("also look at the docs"); await page.waitForTimeout(150)
  await composer("08-busy-draft-composer")
  report.push("busy+draft row:\n" + await row())
  await w.box.fill("")
  await page.waitForTimeout(6500); slow = false
  await w.send("/settings", 700); await shot("09-settings")
  await page.locator("dialog .set-close").click(); await page.waitForTimeout(200)
  await page.locator("#activity-toggle").click(); await page.waitForTimeout(300); await shot("10-activity"); await page.locator("#activity-toggle").click()
  // The rest of the furniture: a conversation's own buttons, dropdowns, the + dialog, a permission, the terminal,
  // the browser, and a conversation that answered while you were in another tab.
  await page.locator("#session-list .row.session").first().hover(); await page.waitForTimeout(300)
  await page.locator("aside").screenshot({ path: path.join(out, "15-row-hover.png") })
  await page.mouse.move(700, 400)
  await w.send("/settings", 500); await page.locator("dialog .set-tab", { hasText: "Appearance" }).click(); await page.waitForTimeout(300); await shot("16-settings-appearance")
  await page.locator("dialog .set-close").click(); await page.waitForTimeout(200)
  await page.locator("#attach").click(); await page.waitForTimeout(400); await shot("17-attach"); await page.keyboard.press("Escape"); await page.waitForTimeout(300)
  queue.push({ tool: "shell", args: { command: "echo audit" } })
  await w.send("Run the check", 1500); await shot("18-permission")
  await page.locator(".permission .pdeny").first().click(); await page.waitForTimeout(1500)
  await w.box.focus(); await page.keyboard.press("Control+Backquote"); await page.waitForTimeout(1500); await shot("19-terminal")
  await page.locator("#terminal-close").click().catch(() => {}); await page.waitForTimeout(300)
  await page.locator("#browser-toggle").click(); await page.waitForTimeout(5000); await shot("20-browser")
  await page.locator("#bp-close").click().catch(() => {}); await page.waitForTimeout(500)
  await page.evaluate(() => Object.defineProperty(document, "visibilityState", { configurable: true, get: () => "hidden" }))
  await w.send("One more", 2500)
  await page.locator("#sessions-toggle").click(); await page.waitForTimeout(400); await shot("21-unread-list-hidden")
  await page.locator("#sessions-toggle").click(); await page.waitForTimeout(400); await shot("22-unread")
  report.push("title while unread: " + await page.title())
  await page.evaluate(() => { delete document.visibilityState; document.dispatchEvent(new Event("visibilitychange")) }); await page.waitForTimeout(2200)
  report.push("title after looking: " + await page.title() + " / dots left: " + await page.locator("#session-list .state.unread").count())
  await w.send("/settings", 500)
  await page.evaluate(() => saveSettings({ appearance: "light" })); await page.waitForTimeout(400)
  await page.locator("dialog .set-close").click(); await page.waitForTimeout(200)
  await shot("11-light-chat"); await composer("11-light-composer")
  await w.send("/clear", 600); await shot("12-light-home")
  await page.evaluate(() => saveSettings({ appearance: "dark" })); await page.waitForTimeout(300)
  await page.setViewportSize({ width: 390, height: 844 }); await page.waitForTimeout(400)
  await shot("13-phone-home")
  await w.send("Add a guard to the agent loop", 3000); await shot("14-phone-chat")
  report.push("web errors: " + w.errors.length + (w.errors.length ? "\n" + w.errors.join("\n") : ""))
} finally { await w.close(); model.close() }
fs.writeFileSync(path.join(out, "report.txt"), report.join("\n\n"))
console.log(report.join("\n\n"))
console.log("shots in", out)
process.exit(0)
