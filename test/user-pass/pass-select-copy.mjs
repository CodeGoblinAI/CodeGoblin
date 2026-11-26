// User pass, terminal: the three things a person does without thinking.
// 1. Drag over text in the conversation: it is highlighted, and letting go copies it (checked on the real clipboard).
// 2. A pasted picture stands in the text as [Image #N] where it was put; one backspace takes it off again.
// 3. Closing the app and opening it again comes back on the model used last, not the built-in default.
import fs from "node:fs"
import path from "node:path"
import { execFileSync } from "node:child_process"
import { check, failed, fakeModel, keepClipboard, tempDir, tui, delay, plain } from "./harness.mjs"

let lastSent
const model = await fakeModel((sent) => { lastSent = sent; return { text: "The quick brown fox jumps over the lazy dog.\n\nSecond paragraph, with `code` in it." } })
const screenOf = (t) => plain(t.out.split("\x1b[2J").at(-1)).replace(/\r/g, "")
const rawOf = (t) => t.out.split("\x1b[2J").at(-1)
const waitFor = async (t, pattern, ms = 15000) => { for (let waited = 0; waited < ms; waited += 200) { if (pattern.test(screenOf(t))) return true; await delay(200) } return false }
// Another program can hold the Windows clipboard open for a moment; both directions retry instead of failing.
const retried = (run, fallback) => { for (let n = 0; n < 12; n++) { try { return run() } catch { execFileSync("powershell.exe", ["-NoProfile", "-Command", "Start-Sleep -Milliseconds 300"]) } } return fallback }
const clipboard = () => process.platform === "win32" ? retried(() => execFileSync("powershell.exe", ["-NoProfile", "-Command", "Get-Clipboard -Raw"], { encoding: "utf8", windowsHide: true }).replace(/\r/g, "").trimEnd(), "") : ""
/** Where a piece of text is on the screen, 1-based. */
const find = (t, text) => { const rows = screenOf(t).split("\n"); const row = rows.findIndex((line) => line.includes(text)); return row < 0 ? undefined : { row: row + 1, col: rows[row].indexOf(text) + 1 } }
const mouse = (t, kind, col, row) => t.write(`\x1b[<${kind === "drag" ? 32 : 0};${col};${row}${kind === "up" ? "m" : "M"}`)

const profile = tempDir("cg-pass-profile-")
const project = tempDir("cg-select-project-")
// What was on the clipboard, image or text, is put back at the end by the shared helper.
const restoreClipboard = process.platform === "win32" ? keepClipboard() : () => "not Windows"
let t = await tui({ model, cwd: project, profile, cols: 110, rows: 30 })
try {
  await waitFor(t, /ask · /)
  t.write("say something\r"); await waitFor(t, /Second paragraph/); await delay(500)

  // --- drag to select ---
  const from = find(t, "quick brown"), to = find(t, "lazy dog")
  check("the answer is on screen", Boolean(from && to), screenOf(t).slice(0, 400))
  mouse(t, "down", from.col, from.row); await delay(80)
  for (let col = from.col + 4; col < to.col + 7; col += 6) { mouse(t, "drag", col, from.row); await delay(30) }
  mouse(t, "drag", to.col + 7, to.row); await delay(300)
  const during = rawOf(t)
  check("dragging highlights the text under it", /48;2;38;79;120m/.test(during), JSON.stringify(during.slice(-260)))
  mouse(t, "up", to.col + 7, to.row)
  check("letting go says how much was copied", await waitFor(t, /copied 39 chars to clipboard/, 12000), screenOf(t).split("\n").filter((l) => /copied|clipboard/.test(l)).join(" | "))
  if (process.platform === "win32") check("and it is on the clipboard", clipboard() === "quick brown fox jumps over the lazy dog", JSON.stringify(clipboard()))
  check("the highlight stays after copying", /48;2;38;79;120m/.test(rawOf(t)))
  t.write("x"); await delay(300)
  check("typing lets the selection go, and types", !/48;2;38;79;120m/.test(rawOf(t)) && /\| x/.test(screenOf(t)))
  t.write("\x7f"); await delay(200)

  // Two rows: from the middle of one paragraph to the middle of the next.
  const second = find(t, "Second paragraph")
  mouse(t, "down", to.col, to.row); await delay(60); mouse(t, "drag", second.col + 5, second.row); await delay(200); mouse(t, "up", second.col + 5, second.row)
  await waitFor(t, /copied \d+ chars to clipboard/, 12000); await delay(400)
  if (process.platform === "win32") check("a drag across rows copies them as lines, without the margin", clipboard() === "lazy dog.\n\nSecond", JSON.stringify(clipboard()))
  t.write("\x1b"); await delay(200)

  // A plain click still does what it did: the toolbar opens Settings.
  const settingsAt = find(t, "[Settings]")
  mouse(t, "down", settingsAt.col + 2, settingsAt.row); await delay(60); mouse(t, "up", settingsAt.col + 2, settingsAt.row)
  check("a click without a drag is still a click", await waitFor(t, /Settings[\s\S]*Theme/, 4000))
  t.write("\x1b"); await delay(300)

  // --- a pasted picture stands in the text as [Image #N], as in Claude Code, and goes with it ---
  if (process.platform === "win32") {
    const box = () => screenOf(t).split("\n").filter((line) => /^\s*\| /.test(line)).join(" / ")
    const pasteImage = async () => {
      execFileSync("powershell.exe", ["-NoProfile", "-STA", "-Command", "Add-Type -AssemblyName System.Windows.Forms, System.Drawing; $b = New-Object System.Drawing.Bitmap 8, 8; for ($n = 0; $n -lt 15; $n++) { try { [System.Windows.Forms.Clipboard]::SetImage($b); break } catch { Start-Sleep -Milliseconds 200 } }; $b.Dispose()"], { windowsHide: true })
      t.write("\x1b[200~\x1b[201~")
    }
    for (const char of "look at") { t.write(char); await delay(30) }
    await pasteImage()
    check("a pasted picture goes into the text where the caret is, as [Image #1]", await waitFor(t, /\| look at \[Image #1\]/, 8000), box())
    check("there is no separate images line any more", !/images: /.test(screenOf(t)))
    check("the token is drawn in its own colour", /\x1b\[[0-9;]*m\[Image #1\]/.test(rawOf(t)))
    for (const char of "and") { t.write(char); await delay(30) }
    await pasteImage()
    check("the next is [Image #2]", await waitFor(t, /look at \[Image #1\] and \[Image #2\]/, 8000), box())
    // The caret is after "[Image #2] ": one backspace takes the space, the next the whole token.
    t.write("\x7f"); await delay(150); t.write("\x7f"); await delay(300)
    check("one backspace takes a whole token, not a bracket", /\| look at \[Image #1\] and\s*$/m.test(screenOf(t)) && !/\[Image #2/.test(box()), box())
    t.write("\r")
    await waitFor(t, /Second paragraph[\s\S]*Second paragraph/, 8000); await delay(300)
    const user = lastSent?.messages?.filter((m) => m.role === "user").at(-1)
    // The fixture model cannot see, so it is told which pictures came rather than sent them; a vision model gets
    // the same names beside the pictures themselves (agent.test.ts covers that shape).
    const said = typeof user?.content === "string" ? user.content : JSON.stringify(user?.content ?? "")
    check("only the picture whose token is still there goes, named as in the text", /look at \[Image #1\] and/.test(said) && /an image was attached - Image #1 -/.test(said) && !/Image #2/.test(said), said.slice(0, 300))
  }

  // --- the model used last is the one it opens on ---
  check("it starts on the model it was launched with", /Local server fixture/.test(screenOf(t)))
} catch (error) { check("select pass", false, error.message) } finally { t.kill() }

// The settings file now names that model as most recent; a start with no --model must come back on it.
const settingsFile = fs.readdirSync(profile, { recursive: true }).map(String).find((name) => /settings\.json$/.test(name))
const stored = settingsFile ? JSON.parse(fs.readFileSync(path.join(profile, settingsFile), "utf8")) : {}
check("sending a message recorded its model as the most recent", /^local\//.test(stored.recents?.[0] ?? ""), JSON.stringify(stored.recents))
t = await tui({ model, cwd: project, profile, cols: 110, rows: 30, args: [] })
try {
  check("opened again with no model asked for, it is on the one used last", await waitFor(t, /ask · Local server fixture/, 8000), screenOf(t).split("\n").slice(-3).join(" | "))
} catch (error) { check("reopen pass", false, error.message) } finally { t.kill() }
try { console.log("clipboard:", restoreClipboard()) } catch (error) { console.log("clipboard: could not put it back -", error.message) }
model.close()
// Ended outright once the result is written: after the second terminal, a plain process.exit never returns
// here (the pseudo-console library's exit handler waits on a console that is already gone).
process.stdout.write((failed() ? `\n${failed()} failed` : "\nall passed") + "\n", () => process.kill(process.pid, "SIGKILL"))
