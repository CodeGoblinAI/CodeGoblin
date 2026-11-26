// Seeded monkey run: hundreds of random keys, clicks, pastes and resizes, the same ones again for the same seed,
// then: is the app still there, did anything break, and does a plain message still reach the model.
//
//   node test/user-pass/pass-monkey.mjs tui|web [seed] [steps]
//
// Kept safe on purpose: the fake model only ever answers with text (no tools), nothing typed starts with "!"
// (a shell command) or "/" (a command) except a short list of harmless commands, the terminal panel, the
// browser and the project switcher are never touched, the Claude, Codex and Cursor command-line tools are taken
// off the app's PATH and no local model files are visible, and before any Enter the model is checked to be the
// fake one. The actions are written to a log, so a failure can be read back step by step.
import fs from "node:fs"
import path from "node:path"
import { check, delay, failed, fakeModel, keepClipboard, plain, tempDir, tui, web } from "./harness.mjs"

const [surface = "tui", seedArg = String(Date.now() % 100000), stepsArg = "300"] = process.argv.slice(2)
const seed = Number(seedArg), steps = Number(stepsArg)
let state = seed >>> 0
const random = () => { state = (state + 0x6d2b79f5) >>> 0; let t = state; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296 }
const pick = (list) => list[Math.floor(random() * list.length)]
const int = (low, high) => low + Math.floor(random() * (high - low + 1))
const weighted = (table) => { const total = table.reduce((sum, [w]) => sum + w, 0); let roll = random() * total; for (const [w, value] of table) { if ((roll -= w) < 0) return value } return table.at(-1)[1] }
// Letters, digits, punctuation (no "!"), accents, CJK and an emoji.
const CHARS = "abcdefghijklmnopqrstuvwxyz ABCDEFGHIJKLMNOPQRSTUVWXYZ 0123456789 .,;:?'\"()[]{}<>-_=+*&^%$#@~`|\\ éüñçø 日本語 🎉"
const text = (length) => { let out = ""; while (out.length < length) out += pick([...CHARS]); return out.replace(/^[\s/!]+/, "x") }
// Not /settings: Enter there can start the speech model's download. Not /browser, /editor or /quit either.
const SAFE_COMMANDS = ["/help", "/status", "/usage", "/timeline", "/jobs", "/new", "/model local/fixture", "/diff", "/memory"]

// The command-line tools that would use the person's own accounts, off the app's PATH.
const pathKey = Object.keys(process.env).find((key) => key.toLowerCase() === "path") ?? "PATH"
process.env[pathKey] = process.env[pathKey].split(path.delimiter).filter((dir) => !["claude.exe", "codex.exe", "cursor-agent.cmd", "claude", "codex", "cursor-agent"].some((name) => fs.existsSync(path.join(dir, name)))).join(path.delimiter)
const extraEnv = { CODEGOBLIN_LOCAL_MODEL_DIRS: "", CODEGOBLIN_OLLAMA_URL: "http://127.0.0.1:9", CODEGOBLIN_LMSTUDIO_URL: "http://127.0.0.1:9" }

const said = []
const model = await fakeModel((sent) => { said.push(String(sent.messages.filter((m) => m.role === "user").at(-1)?.content ?? "")); return { text: "ok " + said.length } })
const restoreClipboard = keepClipboard()
const logFile = path.join(tempDir("cg-monkey-log-"), `monkey-${surface}-${seed}.log`)
const log = (line) => fs.appendFileSync(logFile, line + "\n")
console.log(`monkey ${surface}, seed ${seed}, ${steps} steps; actions logged to ${logFile}`)
const project = tempDir("cg-monkey-project-")
fs.writeFileSync(path.join(project, "notes.md"), "# notes\nsome text to mention\n")

async function runTui() {
  const t = await tui({ model, cwd: project, cols: 120, rows: 36, extraEnv })
  const screen = () => plain(t.out.split("\x1b[2J").at(-1)).replace(/\r/g, "")
  const onFixture = () => /fixture/.test(screen().split("\n").slice(-4).join(" "))
  let size = [120, 36], exited = false
  t.term.onExit(() => { exited = true })
  const KEYS = { enter: "\r", esc: "\x1b", bs: "\x7f", del: "\x1b[3~", up: "\x1b[A", down: "\x1b[B", left: "\x1b[D", right: "\x1b[C", home: "\x1b[H", end: "\x1b[F", tab: "\t", pgup: "\x1b[5~", pgdn: "\x1b[6~", altEnter: "\x1b\r", shiftTab: "\x1b[Z" }
  // Not ctrl+x (the leader: ctrl+x e opens an editor on screen, ctrl+x q quits) or ctrl+g (actions: /browser, quit).
  const CTRL = ["a", "e", "w", "u", "k", "z", "y", "l", "o", "b", "s", "f", "n", "p", "r", "t"]
  try {
    for (let step = 0; step < steps && !exited; step++) {
      const action = weighted([[20, "type"], [10, "enter"], [8, "esc"], [10, "key"], [8, "ctrl"], [4, "paste"], [4, "command"], [8, "click"], [3, "wheel"], [2, "resize"], [3, "alt"], [4, "wait"]])
      let detail = ""
      if (action === "type") { detail = text(int(1, 40)); t.write(detail) }
      else if (action === "enter") {
        // Before anything is sent, make sure it would go to the fake model.
        if (!onFixture()) { t.write("\x1b"); await delay(900); t.write("\x15/model local/fixture\r"); await delay(400); detail = "(back to the fixture first)" }
        t.write("\r")
      }
      else if (action === "esc") t.write("\x1b")
      else if (action === "key") { detail = pick(Object.keys(KEYS)); t.write(KEYS[detail]) }
      else if (action === "ctrl") { detail = pick(CTRL); t.write(String.fromCharCode(detail.charCodeAt(0) - 96)) }
      else if (action === "alt") { detail = pick([..."abcxyz0 "]); t.write("\x1b" + detail) }
      else if (action === "paste") { detail = int(1, 40) + " lines"; t.write("\x1b[200~" + Array.from({ length: Number(detail.split(" ")[0]) }, (_, n) => "pasted " + n + " " + text(10)).join("\n") + "\x1b[201~") }
      else if (action === "command") { detail = pick(SAFE_COMMANDS); t.write("\x15" + detail + "\r") }
      // Not the bottom rows: the button bar opens Settings and the actions behind it.
      else if (action === "click") { const [c, r] = [int(1, size[0]), int(1, Math.max(1, size[1] - 3))]; detail = c + "," + r; t.write(`\x1b[<0;${c};${r}M`); await delay(15); t.write(`\x1b[<0;${c};${r}m`) }
      else if (action === "wheel") { detail = pick(["up", "down"]); t.write(`\x1b[<${detail === "up" ? 64 : 65};10;10M`) }
      else if (action === "resize") { size = [int(30, 200), int(10, 60)]; detail = size.join("x"); t.term.resize(...size) }
      else if (action === "wait") { detail = int(100, 800) + "ms"; await delay(Number(detail.replace("ms", ""))) }
      log(`${step} ${action} ${JSON.stringify(detail)}`)
      await delay(int(10, 90))
    }
    check("the app is still running after " + steps + " random actions", !exited)
    check("nothing went wrong on the way", !/something went wrong/.test(plain(t.out)), plain(t.out).split("\n").filter((l) => /went wrong/.test(l)).slice(0, 3).join(" | "))
    check("no crash log", !fs.existsSync(path.join(t.profile, "log", "tui-crash.log")))
    check("nothing empty was ever sent", said.every((each) => each.trim().length > 0), JSON.stringify(said.filter((each) => !each.trim())))
    // Liveness: put it back to an ordinary state the way a person would, then send something.
    t.term.resize(120, 36)
    for (let i = 0; i < 4; i++) { t.write("\x1b"); await delay(900) }
    t.write("\x15/model local/fixture\r"); await delay(600); t.write("\x15")
    const marker = "monkey done " + seed
    t.write(marker + "\r")
    let reached = false
    for (let i = 0; i < 100 && !reached; i++) { reached = said.includes(marker); await delay(150) }
    check("afterwards a plain message still reaches the model", reached, screen().slice(-600))
  } finally { t.kill() }
}

async function runWeb() {
  const h = await web({ model, cwd: project, extraEnv })
  const { page, box } = h
  // Not Settings (its buttons connect providers and set up voice), the project switcher, the terminal, the
  // browser, the microphone or the file picker.
  const SAFE_CLICKS = ["#new-session", "#help-open", "#sessions-toggle", "#activity-toggle", "#jump-bottom", "#mode-btn", "#send", "#review-diff", "#plan-toggle", "#thread", ".composer", "#sessions .session", "#mode-menu [role=option]"]
  const label = () => page.locator("#provider-btn .picker-label").innerText().catch(() => "")
  const KEYS = ["Enter", "Escape", "Backspace", "Delete", "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "Home", "End", "Tab", "PageUp", "PageDown", "Shift+Enter", "Control+z", "Control+y", "Control+a", "Control+s", "Control+o", "Alt+a", "F1", "F3"]
  try {
    await box.focus()
    for (let step = 0; step < steps; step++) {
      const action = weighted([[20, "type"], [10, "enter"], [8, "escape"], [12, "key"], [4, "paste"], [4, "command"], [12, "click"], [2, "resize"], [3, "wait"]])
      let detail = ""
      if (action === "type") { detail = text(int(1, 40)); await page.keyboard.type(detail, { delay: 2 }) }
      else if (action === "enter") {
        if (!/fixture/i.test(await label())) { await page.keyboard.press("Escape"); await delay(900); await box.fill("/model local/fixture"); await page.keyboard.press("Enter"); await delay(400); detail = "(back to the fixture first)" }
        await page.keyboard.press("Enter")
      }
      else if (action === "escape") await page.keyboard.press("Escape")
      else if (action === "key") { detail = pick(KEYS); await page.keyboard.press(detail) }
      else if (action === "paste") { detail = int(1, 40) + " lines"; await box.focus().catch(() => {}); await page.keyboard.insertText(Array.from({ length: Number(detail.split(" ")[0]) }, (_, n) => "pasted " + n + " " + text(10)).join("\n")) }
      else if (action === "command") { detail = pick(SAFE_COMMANDS); await box.fill(detail).catch(() => {}); await page.keyboard.press("Enter") }
      else if (action === "click") {
        detail = pick(SAFE_CLICKS)
        const targets = page.locator(detail)
        const count = await targets.count()
        if (count) await targets.nth(int(0, count - 1)).click({ timeout: 800, force: true }).catch(() => {})
      }
      else if (action === "resize") { const size = { width: int(360, 1600), height: int(480, 1000) }; detail = size.width + "x" + size.height; await page.setViewportSize(size) }
      else if (action === "wait") { detail = int(100, 800) + "ms"; await delay(Number(detail.replace("ms", ""))) }
      log(`${step} ${action} ${JSON.stringify(detail)}`)
      await delay(int(10, 60))
    }
    const errors = h.errors.filter((text) => !/Failed to load resource/i.test(text))
    check("no errors in the page after " + steps + " random actions", errors.length === 0, errors.slice(0, 5).join("\n"))
    check("nothing empty was ever sent", said.every((each) => each.trim().length > 0), JSON.stringify(said.filter((each) => !each.trim())))
    await page.setViewportSize({ width: 1280, height: 860 })
    for (let i = 0; i < 4; i++) { await page.keyboard.press("Escape"); await delay(900) }
    await box.fill("/model local/fixture"); await page.keyboard.press("Enter"); await delay(600)
    const marker = "monkey done " + seed
    await box.fill(marker); await page.keyboard.press("Enter")
    let reached = false
    for (let i = 0; i < 100 && !reached; i++) { reached = said.includes(marker); await delay(150) }
    check("afterwards a plain message still reaches the model", reached, (await h.thread()).slice(-400))
  } finally { await h.close() }
}

try {
  await (surface === "web" ? runWeb() : runTui())
} catch (error) {
  check("monkey ran to the end", false, error?.stack ?? String(error))
} finally {
  model.close()
  await delay(400)
  try { console.log("clipboard:", restoreClipboard()) } catch (error) { console.log("clipboard: could not put it back -", error.message) }
}
console.log(`${said.length} messages reached the model; log: ${logFile}`)
console.log(failed() ? `\n${failed()} failed (replay: node test/user-pass/pass-monkey.mjs ${surface} ${seed} ${steps})` : "\nall passed")
process.exit(failed() ? 1 : 0)
