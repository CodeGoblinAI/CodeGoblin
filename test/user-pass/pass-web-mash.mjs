// User pass, web app: mash buttons in the app itself (the browser panel has its own, pass-browser-keys.mjs).
// Shawn: "you mash buttons and see if they work, and if they don't, there's a problem." Every key and button a
// person presses without thinking is pressed here, and each is checked by what then holds - the text the composer
// keeps, what the model was actually sent, which conversation is on screen - not only that nothing threw.
//   1. every printable character, accents, emoji and CJK, Shift+Enter - and the model gets exactly that
//   2. the editing keys and undo, the clipboard in and out, a long paste and its undo
//   3. / and @ in the middle of a sentence, a message that starts with a path, Tab and Escape in the lists
//   4. Enter and Send mashed: one message is one send; a double click on Send does not stop the answer;
//      Escape stops an answer, but not the second Escape of two that closed a list; a message typed while one
//      runs waits its turn; Ctrl+Enter, or the button (Send again once words are typed), sends it in to the running
//      answer, which reads it at its next step without being stopped
//   5. conversations: New pressed five times, two conversations clicked back and forth fast
//   6. dialogs: Escape, a click outside, and typing straight after lands in the composer
//   7. typing with nothing focused goes to the composer; the page keys scroll the conversation
//   8. the model and mode lists by keyboard, and finding a model by typing its name
//   9. the terminal: keys typed in it are the shell's
//  10. Up and Down go through what was sent; a file dropped on the message box or the list is attached;
//      a narrow window's panels open and close; a draft survives a reload
// Uses the Windows clipboard (the page's Chrome shares it): what was on it is put back at the end.
import fs from "node:fs"
import path from "node:path"
import { check, failed, fakeModel, tempDir, web, delay, keepClipboard } from "./harness.mjs"

const PRINTABLE = "x" + Array.from({ length: 95 }, (_, i) => String.fromCharCode(32 + i)).join("")

// The Windows clipboard, kept and put back. A pass cut short (Ctrl+C, a pipe closed early) still puts it back.
const restoreClipboard = keepClipboard()
let restored = false
const putBack = () => { if (!restored) { restored = true; console.log("clipboard:", restoreClipboard()) } }
process.on("SIGINT", () => { putBack(); process.exit(130) })
process.stdout.on("error", () => {})

const project = tempDir("cg-web-mash-")
fs.writeFileSync(path.join(project, "README.md"), "# Mash\n")
fs.mkdirSync(path.join(project, "src"))
fs.writeFileSync(path.join(project, "src", "app.ts"), "export const x = 1\n")

const textOf = (message) => typeof message?.content === "string" ? message.content
  : Array.isArray(message?.content) ? message.content.map((part) => part.text ?? "").join("") : ""
const model = await fakeModel(async (sent) => {
  const said = textOf(sent.messages.at(-1))
  if (/slow/.test(said)) { await delay(2500); return { text: "slow done" } }
  return { text: "got it" }
})
/** What each turn sent as the person's message, oldest first (the title request is not a turn). */
const sends = () => model.seen.filter((body) => body.stream !== false).map((body) => body.messages.at(-1)).filter((m) => m?.role === "user").map(textOf)
const sentCount = (text) => sends().filter((each) => each.includes(text)).length

const w = await web({ model, cwd: project, viewport: { width: 1280, height: 860 } })
const page = w.page
const keys = page.keyboard
const value = () => page.evaluate(() => document.getElementById("input").value)
const setValue = (text) => page.evaluate((text) => { const box = document.getElementById("input"); box.value = text; box.dispatchEvent(new Event("input")) }, text)
// The button looks like Send again once words are typed while it works, so its look is not the test.
const isBusy = () => page.evaluate(() => document.getElementById("send").dataset.busy === "1")
const paletteOpen = () => page.evaluate(() => !document.querySelector(".palette, #palette")?.hidden && document.querySelectorAll(".prow").length > 0)
const dialogOpen = () => page.evaluate(() => Boolean(document.querySelector("dialog[open]")))
const clipboard = () => page.evaluate(() => navigator.clipboard.readText()).catch((error) => "(" + error.message + ")")
async function until(read, test, ms = 4000) {
  let last
  for (let waited = 0; waited < ms; waited += 100) { last = await read().catch((error) => "(" + error.message + ")"); try { if (test(last)) return last } catch {} await delay(100) }
  return last
}
async function expect(name, read, test, ms) {
  const last = await until(read, test, ms)
  let ok = false
  try { ok = test(last) } catch {}
  check(name, ok, JSON.stringify(typeof last === "string" && last.length > 120 ? last.slice(0, 120) + "…" : last))
  return ok
}
const idle = () => until(isBusy, (busy) => !busy, 15000)
const clear = async () => { await page.click("#input"); await keys.press("Control+a"); await keys.press("Delete"); await until(paletteOpen, (open) => !open, 1000) }
const section = async (name, body) => { try { await body() } catch (error) { check(name, false, error.message.split("\n")[0]) } finally { await idle(); while (await dialogOpen()) { await keys.press("Escape"); await delay(100) } } }

try {
  await page.click("#mode-btn"); await delay(150)
  await page.click("#mode-option-2"); await delay(200)

  await section("typing", async () => {
    await page.click("#input")
    await keys.type(PRINTABLE)
    await expect("every printable character types into the composer", value, (text) => text === PRINTABLE)
    await keys.press("Enter")
    await expect("and the model is sent exactly that", async () => sends().at(-1), (text) => text === PRINTABLE.trimEnd())
    await idle()
    const accents = "café naïve — “quoted” ½ 你好 🙂"
    await page.click("#input")
    await keys.insertText(accents)
    await expect("accents, CJK and emoji go in as typed", value, (text) => text === accents)
    await keys.press("Enter")
    await expect("and reach the model whole", async () => sends().at(-1), (text) => text === accents)
    await idle()
    await page.click("#input")
    await keys.type("line one"); await keys.press("Shift+Enter"); await keys.type("line two")
    await expect("Shift+Enter makes a new line, not a send", value, (text) => text === "line one\nline two")
    await keys.press("Enter")
    await expect("and both lines are sent", async () => sends().at(-1), (text) => text === "line one\nline two")
  })

  await section("editing keys", async () => {
    await clear()
    await keys.type("hello world")
    await keys.press("Home"); await keys.type("X"); await keys.press("End"); await keys.type("Y")
    await expect("Home and End move the caret", value, (text) => text === "Xhello worldY")
    await keys.press("Control+Backspace")
    await expect("Ctrl+Backspace deletes a word", value, (text) => text === "Xhello ")
    await keys.press("Control+ArrowLeft"); await keys.type("_")
    await expect("Ctrl+Left moves back a word", value, (text) => text === "_Xhello ")
    await keys.press("Control+a"); await keys.type("fresh")
    await expect("Ctrl+A then typing replaces everything", value, (text) => text === "fresh")
    await keys.press("Control+z")
    await expect("Ctrl+Z undoes typing", value, (text) => text !== "fresh")
    await clear()
  })

  await section("clipboard", async () => {
    await keys.type("copy me please")
    await keys.press("Control+a"); await keys.press("Control+c")
    await expect("Ctrl+C copies the composer's text", clipboard, (text) => text === "copy me please")
    await keys.press("Delete")
    await keys.press("Control+v")
    await expect("Ctrl+V pastes it back", value, (text) => text === "copy me please")
    await keys.press("Control+a"); await keys.press("Control+x")
    await expect("Ctrl+X cuts it", value, (text) => text === "")
    const lines = Array.from({ length: 40 }, (_, i) => "pasted line " + (i + 1)).join("\n")
    await page.evaluate((text) => navigator.clipboard.writeText(text), lines)
    await keys.type("before ")
    await keys.press("Control+v")
    await expect("a long paste folds to one token", value, (text) => /^before \[Pasted ~40 lines/.test(text))
    await keys.press("Control+z")
    await expect("Ctrl+Z takes the long paste off again", value, (text) => text === "before ")
    await clear()
    await keys.press("Control+v")
    await keys.press("Enter")
    await expect("and sent, the model gets every line", async () => sends().at(-1), (text) => text.includes("pasted line 1\n") && text.includes("pasted line 40"))
    await idle()
    const answer = page.locator("#thread .turn.agent, #thread .agent").last()
    await answer.click({ clickCount: 3 })
    await keys.press("Control+c")
    await expect("text selected in an answer copies with Ctrl+C", clipboard, (text) => /got it/.test(text))
  })

  await section("lists mid-sentence", async () => {
    await clear()
    await keys.type("look in /src")
    await keys.press("Enter")
    await expect("a path mid-sentence is sent as typed, not swapped for a command", async () => sends().at(-1), (text) => text === "look in /src")
    await idle(); await clear()
    await keys.type("/src/app.ts is broken")
    await keys.press("Enter")
    await expect("a message that starts with a path goes to the model", async () => sends().at(-1), (text) => text === "/src/app.ts is broken")
    await idle(); await clear()
    await keys.type("mail shawn@example.com")
    await keys.press("Enter")
    await expect("an email address is sent as typed", async () => sends().at(-1), (text) => text === "mail shawn@example.com")
    await idle(); await clear()
    await keys.type("see @READ")
    await expect("@ offers the project's files", paletteOpen, (open) => open)
    await keys.press("Enter")
    await expect("Enter on the list fills the file in and does not send", value, (text) => text === "see @README.md ")
    await keys.press("Enter")
    await expect("and a second Enter sends it", async () => sends().at(-1), (text) => text.includes("@README.md"))
    await idle(); await clear()
    await keys.type("/hel")
    await expect("/ offers commands", paletteOpen, (open) => open)
    await keys.press("Escape")
    await expect("Escape closes the list and keeps the text", async () => [await paletteOpen(), await value()], ([open, text]) => !open && text === "/hel")
    await clear()
    await keys.type("/hel")
    await keys.press("Tab")
    await expect("Tab completes the command without running it", async () => [await value(), await dialogOpen()], ([text, open]) => /^\/help\s?$/.test(text) && !open)
    await clear()
  })

  await section("mashing send", async () => {
    await clear()
    await keys.type("double tap slow")
    await keys.press("Enter"); await keys.press("Enter")
    await idle()
    check("Enter pressed twice sends once", sentCount("double tap slow") === 1, String(sentCount("double tap slow")))
    await clear()
    await keys.type("button tap slow")
    await page.locator("#send").dblclick()
    await expect("a double click on Send sends once and lets the answer finish", async () => [sentCount("button tap slow"), (await w.thread()).includes("slow done")], ([count, done]) => count === 1 && done, 6000)
    await idle(); await clear()
    await keys.type("keep running slow")
    await keys.press("Enter")
    await until(isBusy, (busy) => busy, 2000)
    await keys.type("/hel")
    await until(paletteOpen, (open) => open, 2000)
    await keys.press("Escape"); await keys.press("Escape")
    await expect("Escape pressed twice to close a list leaves the answer running", async () => [await paletteOpen(), await isBusy()], ([open, busy]) => !open && busy, 500)
    await idle(); await clear()
    await delay(900)
    await keys.type("escape me slow")
    await keys.press("Enter")
    await until(isBusy, (busy) => busy, 2000)
    await delay(300)
    await keys.press("Escape")
    await expect("Escape stops a running answer", isBusy, (busy) => !busy, 1500)
    await idle(); await clear()
    await keys.type("first of two slow")
    await keys.press("Enter")
    await until(isBusy, (busy) => busy, 2000)
    await keys.type("second of two")
    await keys.press("Enter")
    await expect("a message sent while one runs is not lost from view", value, (text) => text === "", 1000)
    await idle()
    await expect("and goes to the model after the first, once", async () => sends().slice(-2), (two) => /first of two/.test(two[0]) && two[1] === "second of two" && sentCount("second of two") === 1, 8000)
  })

  await section("conversations", async () => {
    const rows = () => page.locator("#session-list .row.session .label").allInnerTexts()
    await page.click("#new-session"); await delay(300)
    await keys.type("alpha marker"); await keys.press("Enter"); await idle()
    await page.click("#new-session"); await delay(300)
    await keys.type("bravo marker"); await keys.press("Enter"); await idle()
    await until(rows, (all) => all.some((t) => /alpha marker/.test(t)) && all.some((t) => /bravo marker/.test(t)), 6000)
    const before = (await rows()).length
    for (let n = 0; n < 5; n++) await page.click("#new-session", { noWaitAfter: true })
    await delay(1200)
    await expect("New pressed five times makes no empty conversations", rows, (all) => all.length === before)
    await expect("and leaves an empty conversation on screen", () => w.thread(), (text) => !/alpha marker|bravo marker/.test(text))
    const alpha = page.locator("#session-list .row.session .label", { hasText: "alpha marker" })
    const bravo = page.locator("#session-list .row.session .label", { hasText: "bravo marker" })
    for (const row of [alpha, bravo, alpha, bravo, alpha]) await row.click({ noWaitAfter: true })
    await expect("clicking two conversations back and forth fast ends on the last one clicked", () => w.thread(), (text) => /alpha marker/.test(text) && !/bravo marker/.test(text), 6000)
    await clear()
    await keys.type("which one am I in")
    await keys.press("Enter")
    await idle()
    const last = model.seen.filter((body) => body.stream !== false).at(-1)
    const history = last.messages.map(textOf).join(" | ")
    check("and the next message continues that conversation", /alpha marker/.test(history) && !/bravo marker/.test(history), history.slice(0, 200))
  })

  await section("dialogs", async () => {
    for (const opener of ["#settings-open", "#help-open"]) {
      await clear()
      await page.click(opener)
      await until(dialogOpen, (open) => open, 3000)
      await keys.press("Escape")
      await until(dialogOpen, (open) => !open, 2000)
      await keys.type("q")
      await expect(`after ${opener.slice(1)} closes with Escape, typing lands in the composer`, value, (text) => text === "q")
    }
    await clear()
    await page.click("#settings-open")
    await until(dialogOpen, (open) => open, 3000)
    await page.mouse.click(8, 8)
    await expect("a click outside a dialog closes it", dialogOpen, (open) => !open, 1500)
  })

  await section("focus and scrolling", async () => {
    await clear()
    for (let n = 0; n < 4; n++) { await setValue("fill " + n + " slow"); await keys.press("Enter"); await idle() }
    await page.locator("#thread").click({ position: { x: 5, y: 5 } })
    await page.evaluate(() => document.activeElement?.blur())
    await keys.type("hi")
    await expect("typing with nothing focused goes to the composer", value, (text) => text === "hi")
    await clear()
    await page.evaluate(() => { const t = document.getElementById("thread"); t.scrollTop = t.scrollHeight })
    const bottom = await page.evaluate(() => document.getElementById("thread").scrollTop)
    await keys.press("PageUp")
    await expect("PageUp with an empty composer scrolls the conversation up", () => page.evaluate(() => document.getElementById("thread").scrollTop), (top) => top < bottom)
    await keys.press("Control+End")
    await expect("Ctrl+End goes back down", () => page.evaluate(() => { const t = document.getElementById("thread"); return t.scrollHeight - t.clientHeight - t.scrollTop }), (gap) => gap < 4)
  })

  await section("pickers", async () => {
    const label = () => page.evaluate(() => document.querySelector("#provider-btn .picker-label")?.textContent ?? "")
    const before = await label()
    await page.focus("#provider-btn")
    await keys.press("ArrowDown")
    await expect("ArrowDown on the model button opens the list", () => page.evaluate(() => !document.getElementById("provider-menu").hidden), (open) => open)
    const count = await page.locator("#provider-menu .picker-item").count()
    await keys.press("End"); await keys.press("Home"); await keys.press("PageDown"); await keys.press("ArrowUp")
    await keys.press("Escape")
    await expect("Escape closes it, keeps the model and gives focus back to the button", async () => [await page.evaluate(() => document.getElementById("provider-menu").hidden), await label(), await page.evaluate(() => document.activeElement?.id)], ([hidden, now, focused]) => hidden && now === before && focused === "provider-btn")
    await page.click("#provider-btn")
    await keys.press("Home")
    await keys.type("local server fix")
    await keys.press("Enter")
    await expect(`typing a name in the model list (${count} models) finds it`, label, (now) => /fixture/i.test(now))
    if (!/fixture/i.test(await label())) await w.fixture()
    await page.focus("#mode-btn")
    await keys.press("ArrowDown")
    await keys.press("Home")
    await keys.press("Enter")
    await expect("the mode list works from the keyboard", () => page.locator("#mode-btn").innerText(), (text) => /ask|approval/i.test(text))
    await page.click("#mode-btn"); await delay(100); await page.click("#mode-option-2"); await delay(150)
  })

  await section("terminal", async () => {
    await clear()
    await page.click("#input")
    await keys.press("Control+`")
    await until(() => page.evaluate(() => !document.getElementById("terminal-panel").hidden && Boolean(document.querySelector("#terminal-view .xterm"))), (open) => open, 8000)
    await delay(1500)
    await page.click("#terminal-view")
    const folds = () => page.evaluate(() => document.querySelectorAll("#thread .tool.open, #thread .thinking.open").length)
    const foldsBefore = await folds()
    await keys.type("echo mashed-" + "ok")
    await keys.press("Enter")
    await expect("the terminal runs what is typed in it", () => page.locator("#terminal-view").innerText(), (text) => /\n\s*mashed-ok/.test(text) || (text.match(/mashed-ok/g) || []).length >= 2, 8000)
    await keys.press("Control+o")
    await keys.press("Escape")
    await expect("keys typed in the terminal stay in it (composer, folds and panel untouched)", async () => [await value(), await folds(), await page.evaluate(() => !document.getElementById("terminal-panel").hidden)], ([text, open, shown]) => text === "" && open === foldsBefore && shown)
    await keys.press("Control+`")
    await expect("Ctrl+` closes it again and the composer has the keys", () => page.evaluate(() => [document.getElementById("terminal-panel").hidden, document.activeElement?.id]), ([hidden, focused]) => hidden && focused === "input")
  })

  await section("send now", async () => {
    await clear()
    await keys.type("a long one slow")
    await keys.press("Enter")
    await until(isBusy, (busy) => busy, 2000)
    // The icon you see - the stop square or the arrow, which crossfade in one cell - and what a screen reader hears.
    const button = () => page.evaluate(() => { const send = document.getElementById("send"); const seen = (sel) => Number(getComputedStyle(send.querySelector(sel)).opacity); const stop = seen(".i-stop"), arrow = seen(".i-send"); return (stop === 1 && arrow === 0 ? "■" : arrow === 1 && stop === 0 ? "↑" : "?") + " " + send.getAttribute("aria-label") })
    await expect("while it works and the box is empty, the button stops", button, (look) => look === "■ Stop")
    await keys.type("urgent")
    await expect("with words in the box it is Send again (Shawn: \"make the button the enter button\")", button, (look) => look === "↑ Send now")
    await keys.press("Control+Enter")
    await expect("Ctrl+Enter sends it to the running answer, which reads it at its next step", async () => sentCount("urgent"), (count) => count === 1, 6000)
    await expect("without stopping it: its own answer is there, then the one to this", () => page.locator("#thread").innerText(), (text) => /slow done[\s\S]*urgent[\s\S]*got it/.test(text) && !/stopped/i.test(text.split("a long one slow").at(-1)), 6000)
    await idle()
    await keys.type("a long two slow")
    await keys.press("Enter")
    await until(isBusy, (busy) => busy, 2000)
    await keys.type("by the button")
    await page.locator("#send").click()
    await expect("clicking the button with words in the box sends them in too", async () => sentCount("by the button"), (count) => count === 1, 6000)
    await expect("and they show in the conversation where the model took them", () => page.locator("#thread").innerText(), (text) => /a long two slow[\s\S]*slow done[\s\S]*by the button[\s\S]*got it/.test(text), 6000)
    await idle()
    check("nothing was sent twice", sentCount("urgent") === 1 && sentCount("by the button") === 1, JSON.stringify(sends().slice(-6)))
  })

  await section("history", async () => {
    await clear()
    for (const said of ["first recall", "second recall"]) { await keys.type(said); await keys.press("Enter"); await idle() }
    await keys.type("half typed")
    await keys.press("ArrowUp"); await keys.press("ArrowUp")
    await expect("Up brings back the last message sent", value, (text) => text === "second recall")
    await keys.press("ArrowUp")
    await expect("and Up again the one before it", value, (text) => text === "first recall")
    await keys.press("ArrowDown"); await keys.press("ArrowDown")
    await expect("Down goes forward, back to what was being typed", value, (text) => text === "half typed")
    await setValue("one\ntwo\nthree")
    await page.evaluate(() => document.getElementById("input").setSelectionRange(9, 9))
    await keys.press("ArrowUp")
    await expect("Up in a message of several lines moves between its lines", async () => [await value(), await page.evaluate(() => document.getElementById("input").selectionStart)], ([text, at]) => text === "one\ntwo\nthree" && at < 8)
    await clear()
  })

  await section("dropping a file", async () => {
    await clear()
    const dropOn = (selector) => page.evaluate((selector) => {
      const transfer = new DataTransfer()
      transfer.items.add(new File(["dropped words"], "dropped.txt", { type: "text/plain" }))
      const target = document.querySelector(selector)
      const over = new DragEvent("dragover", { dataTransfer: transfer, bubbles: true, cancelable: true })
      target.dispatchEvent(over)
      target.dispatchEvent(new DragEvent("drop", { dataTransfer: transfer, bubbles: true, cancelable: true }))
      return over.defaultPrevented
    }, selector)
    check("a file dragged over the message box is taken, not left for the browser to open", await dropOn("#input"))
    await expect("dropped there, it is attached", () => page.locator("#attached").innerText(), (text) => /dropped\.txt/.test(text))
    await keys.type("what is in it")
    await keys.press("Enter")
    await expect("and its words reach the model with the message", async () => sends().at(-1), (text) => /what is in it/.test(text) && /dropped words/.test(text))
    await idle()
    check("a file dropped on the conversation list is taken too", await dropOn("#session-list"))
    await expect("and attached", () => page.locator("#attached").innerText(), (text) => /dropped\.txt/.test(text))
    await page.evaluate(() => document.querySelectorAll("#attached .shot button, #attached button").forEach((button) => button.click()))
  })

  await section("narrow window", async () => {
    await clear()
    await page.setViewportSize({ width: 390, height: 844 })
    await delay(300)
    const backdrop = () => page.evaluate(() => !document.getElementById("panel-backdrop").hidden)
    for (let n = 0; n < 3; n++) { await page.click("#sessions-toggle"); await delay(150) }
    await expect("the conversation list, toggled three times, ends open over a narrow window", backdrop, (shown) => shown)
    await keys.press("Escape")
    await expect("Escape closes it", backdrop, (shown) => !shown)
    await page.click("#activity-toggle"); await delay(150)
    await page.click("#panel-backdrop", { position: { x: 5, y: 400 } })
    await expect("a tap beside the activity panel closes it", backdrop, (shown) => !shown)
    await keys.type("x")
    await expect("and typing straight after goes to the composer", value, (text) => text === "x")
    await expect("nothing scrolls sideways", () => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), (ok) => ok)
    await page.setViewportSize({ width: 1280, height: 860 })
    await delay(300)
    await clear()
  })

  await section("reload", async () => {
    await clear()
    await keys.type("a draft I have not sent")
    await delay(600)
    await page.reload()
    await page.waitForSelector("#input")
    await expect("a draft survives a reload", value, (text) => text === "a draft I have not sent", 6000)
    await clear()
  })

  check("no console errors", w.errors.length === 0, w.errors.join(" | ").slice(0, 600))
} catch (error) { check("web mash pass", false, error.message) } finally {
  await w.close()
  model.close()
  putBack()
}
console.log(failed() ? `\n${failed()} failed` : "\nall passed")
process.exit(failed() ? 1 : 0)
