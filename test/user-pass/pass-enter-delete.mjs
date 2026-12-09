// User pass: "Enter while it works" and deleting a conversation. Shawn: "Enter should send based on what people put
// in the settings. It should just default to queue, but you can have it as send now also" - and delete asks in
// place, twice-click, instead of the browser's confirm box.
// Whether a message went in now or after is told at the model: one sent now reaches it inside the running answer
// (no reply given since the prompt), one queued only after that answer is done.
//   web: queue by default (Enter) and the hint says so; set to send now in settings, Enter sends now and Ctrl+Enter
//        queues (Ctrl+S until 2026-12-09, when it opened the browser's save dialog outside the box); delete turns into "Delete?", lapses, and two clicks delete with no browser dialog.
//   terminal, same profile: the setting is shared - its hint says Enter sends now, Enter sends now, Ctrl+S queues.
import { check, failed, fakeModel, tempDir, web, tui, delay } from "./harness.mjs"

const requests = []
const model = await fakeModel(async (sent) => {
  const messages = sent.messages
  requests.push(messages)
  const last = messages.at(-1)
  if (last?.role === "user" && /start the/i.test(JSON.stringify(last.content))) { await delay(2600); return { tool: "glob", args: { pattern: "*.md" } } }
  await delay(300)
  return { text: "Done with that." }
})
/** "during" if the first request carrying `token` came before any reply to the prompt it was typed under. */
const how = (token) => {
  const first = requests.find((messages) => JSON.stringify(messages).includes(token))
  if (!first) return "never"
  const prompt = first.findLastIndex((m) => m.role === "user" && /start the/i.test(JSON.stringify(m.content)))
  return first.slice(prompt + 1).some((m) => m.role === "assistant" && JSON.stringify(m.content ?? "").includes("Done with that")) ? "after" : "during"
}
const arrived = async (token, timeout = 15000) => { for (const end = Date.now() + timeout; Date.now() < end; await delay(150)) if (how(token) !== "never") return how(token); return "never" }

const project = tempDir("cg-enter-project-")
const profile = tempDir("cg-enter-profile-")
const w = await web({ model, cwd: project, profile })
const page = w.page
const dialogs = []
page.on("dialog", (d) => { dialogs.push(d.message()); void d.dismiss() })
const hint = () => page.locator("#composer-hint").innerText()
const idle = () => page.waitForFunction(() => document.getElementById("send").dataset.busy === "0", null, { timeout: 20000 }).catch(() => {})
try {
  await w.send("/clear", 600)
  // Default: Enter queues.
  await w.send("start the first job", 800)
  const queueHint = await hint()
  await w.box.fill("PING-WEB-QUEUED"); await page.keyboard.press("Enter")
  check("by default, while it works the hint says Enter queues", /Enter to queue for after/.test(queueHint), queueHint)
  check("and Enter queues what you typed for after the answer", (await arrived("PING-WEB-QUEUED")) === "after", how("PING-WEB-QUEUED"))
  await idle(); await delay(800); await idle()

  // Set to send now.
  await w.send("/settings", 600)
  const field = page.locator("dialog .set-row", { hasText: "Enter while it works" }).locator("select")
  check("settings has 'Enter while it works', set to queue", (await field.inputValue()) === "queue")
  await field.selectOption("now"); await delay(500)
  await page.locator("dialog .set-close").click(); await delay(300)
  await w.send("start the second job", 800)
  const nowHint = await hint()
  await w.box.fill("PING-WEB-NOW"); await page.keyboard.press("Enter")
  check("set to send now, the hint says so", /Enter sends now/.test(nowHint) && /Ctrl\+Enter queues/.test(nowHint), nowHint)
  check("and Enter hands the words to the running answer", (await arrived("PING-WEB-NOW")) === "during", how("PING-WEB-NOW"))
  await idle(); await delay(500)
  await w.send("start the third job", 800)
  await w.box.fill("PING-WEB-CTRLS"); await page.keyboard.press("Control+Enter")
  check("while Ctrl+Enter queues instead", (await arrived("PING-WEB-CTRLS")) === "after", how("PING-WEB-CTRLS"))
  await idle(); await delay(800); await idle()

  // Delete asks in place.
  await w.send("/clear", 500)
  await w.send("start the throwaway job", 400); await idle(); await delay(600)
  const rows = () => page.locator("#session-list .row.session").count()
  const before = await rows()
  const row = page.locator("#session-list .row.session").first()
  await row.hover()
  const del = row.locator(".actions .danger")
  await del.click(); await delay(200)
  check("delete's first click only asks: the x turns into 'Delete?' and nothing is gone", /Delete\?/.test(await del.innerText()) && (await rows()) === before)
  await page.mouse.move(700, 400); await delay(3800)
  check("the question lapses after a few seconds", !(await del.evaluate((b) => b.classList.contains("confirm"))) && (await del.locator("svg").count()) === 1)
  await row.hover(); await del.click(); await delay(150); await del.click(); await delay(900)
  check("two clicks delete it", (await rows()) === before - 1, before + " -> " + (await rows()))
  check("and no browser dialog ever came up", dialogs.length === 0, dialogs.join(" | "))
  check("no page errors", w.errors.length === 0, w.errors.join(" | "))
} catch (error) {
  check("web pass", false, error.stack ?? String(error))
} finally {
  await w.close()
}

// The terminal, same profile: the setting is shared.
const t = await tui({ model, cwd: project, profile })
try {
  for (const char of "start the tui job") { t.write(char); await delay(15) }
  await delay(200); t.write("\r"); await delay(900)
  check("terminal: with the shared setting, its hint says Enter sends now", /enter sends now/i.test(t.screen()), t.screen().split("\n").slice(-4).join(" | "))
  for (const char of "PING-TUI-NOW") { t.write(char); await delay(15) }
  await delay(150); t.write("\r")
  check("terminal: Enter hands the words to the running answer", (await arrived("PING-TUI-NOW")) === "during", how("PING-TUI-NOW"))
  await delay(2500)
  for (const char of "start the tui job two") { t.write(char); await delay(15) }
  await delay(200); t.write("\r"); await delay(900)
  for (const char of "PING-TUI-CTRLS") { t.write(char); await delay(15) }
  await delay(150); t.write("\x13")
  check("terminal: Ctrl+S queues instead", (await arrived("PING-TUI-CTRLS")) === "after", how("PING-TUI-CTRLS"))
} catch (error) {
  check("terminal pass", false, error.stack ?? String(error))
} finally {
  t.kill(); model.close()
}
console.log(failed() ? `\n${failed()} failed` : "\nall passed")
if (process.platform === "win32") process.kill(process.pid)
process.exit(failed() ? 1 : 0)
