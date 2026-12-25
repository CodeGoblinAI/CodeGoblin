// Mash buttons, terminal app: every key a person presses without thinking, and then what holds - what is in
// the box, what the model was sent, that the app is still there - not only that nothing threw.
// The web app's is pass-web-mash.mjs. This one keeps the Windows clipboard and puts it back (a drag copies).
import fs from "node:fs"
import path from "node:path"
import { check, delay, failed, fakeModel, keepClipboard, plain, tempDir, tui } from "./harness.mjs"

const said = []
const model = await fakeModel(async (sent) => {
  const text = String(sent.messages.filter((m) => m.role === "user").at(-1)?.content ?? "")
  said.push(text)
  if (/^slow/.test(text)) await delay(3500)
  return { text: "answer to: " + text.slice(0, 60).replace(/\s+/g, " ") }
})
const restoreClipboard = keepClipboard()
let restored = false
const putBack = () => { if (!restored) { restored = true; try { console.log("clipboard:", restoreClipboard()) } catch (error) { console.log("clipboard: could not put it back -", error.message) } } }
process.on("SIGINT", () => { putBack(); process.exit(130) })

const ESC = "\x1b", ENTER = "\r", UP = "\x1b[A", DOWN = "\x1b[B", LEFT = "\x1b[D", HOME = "\x1b[H", END = "\x1b[F", DEL = "\x1b[3~", BACKSPACE = "\x7f"
const ctrl = (letter) => String.fromCharCode(letter.toLowerCase().charCodeAt(0) - 96)
const screenOf = (t) => plain(t.out.split("\x1b[2J").at(-1)).replace(/\r/g, "")
const boxOf = (t) => (screenOf(t).split("\n").filter((line) => /^\s*\| /.test(line)).at(-1) ?? "").replace(/^\s*\| /, "").trimEnd()
const waitFor = async (t, test, ms = 12000) => { for (let waited = 0; waited < ms; waited += 100) { if (test()) return true; await delay(100) } return false }
const type = async (t, text, gap = 12) => { for (const char of text) { t.write(char); await delay(gap) } }
const sent = async (t, text, ms = 12000) => waitFor(t, () => said.includes(text), ms)
const empty = (t) => /ask the goblin|^$/.test(boxOf(t))
const project = tempDir("cg-tui-mash-")
const t = await tui({ model, cwd: project, cols: 140, rows: 42 })

try {
  // ---- typing ----
  const every = "Every key: " + Array.from({ length: 94 }, (_, n) => String.fromCharCode(33 + n)).join("") + " end"
  await type(t, every, 8); t.write(ENTER)
  check("typing: every printable character reaches the model as typed", await sent(t, every), JSON.stringify(said.at(-1)))
  const unicode = "café naïve 日本語 🎉 Ω ñ — “quotes”"
  t.write(unicode); await delay(300); t.write(ENTER)
  check("typing: accents, CJK, emoji and curly quotes arrive whole", await sent(t, unicode), JSON.stringify(said.at(-1)))
  await type(t, "line one"); t.write(ESC + "\r"); await type(t, "line two"); t.write(ENTER)
  check("typing: Alt+Enter makes a new line, Enter sends both", await sent(t, "line one\nline two"), JSON.stringify(said.at(-1)))
  const long = "x".repeat(1500) + " the end of a very long line"
  t.write(long); await delay(800); t.write(ENTER)
  check("typing: a 1,500-character line arrives whole", await sent(t, long), String(said.at(-1)?.length))

  // ---- editing keys ----
  await type(t, "hello world"); t.write(HOME); await type(t, "X"); t.write(END); t.write(BACKSPACE)
  for (let n = 0; n < 5; n++) t.write(LEFT)
  t.write(DEL); await delay(200); t.write(ENTER)
  check("editing: Home, End, Backspace, Left and Delete edit where the caret is", await sent(t, "Xhelloworl"), JSON.stringify(said.at(-1)))
  await type(t, "alpha beta gamma"); t.write(ctrl("w")); await type(t, "delta"); t.write(ENTER)
  check("editing: Ctrl+W takes the last word", await sent(t, "alpha beta delta"), JSON.stringify(said.at(-1)))
  await type(t, "cut the tail"); t.write(ctrl("a")); t.write("\x1b[C\x1b[C\x1b[C"); t.write(ctrl("k")); await delay(200); t.write(ENTER)
  check("editing: Ctrl+A goes to the start, Ctrl+K cuts to the end", await sent(t, "cut"), JSON.stringify(said.at(-1)))
  await type(t, "keep this please"); t.write(ctrl("u")); await delay(250)
  const clearedByU = empty(t)
  t.write(ctrl("z")); await delay(250)
  check("editing: Ctrl+U clears the box and Ctrl+Z brings it back", clearedByU && boxOf(t) === "keep this please", boxOf(t))
  t.write(ctrl("u")); await delay(150)

  // ---- Escape and the draft ----
  await type(t, "a long thought I do not want to lose"); t.write(ESC); await delay(300)
  const clearedByEsc = empty(t)
  t.write(ctrl("z")); await delay(300)
  check("Esc: one Esc empties the box, and Ctrl+Z puts it back", clearedByEsc && boxOf(t) === "a long thought I do not want to lose", boxOf(t))
  t.write(ENTER)
  check("Esc: what came back is what is sent", await sent(t, "a long thought I do not want to lose"))

  // ---- pasting ----
  const thirty = Array.from({ length: 30 }, (_, n) => "pasted line " + (n + 1)).join("\n")
  t.write("\x1b[200~" + thirty + "\x1b[201~"); await delay(400)
  const folded = /\[Pasted ~?30 lines\]/.test(boxOf(t))
  t.write(ctrl("z")); await delay(300)
  check("paste: a long paste folds to a token, and Ctrl+Z takes it out again", folded && empty(t), boxOf(t))
  t.write("\x1b[200~" + thirty + "\x1b[201~"); await delay(300); await type(t, " count them"); t.write(ENTER)
  check("paste: the model gets every pasted line", await waitFor(t, () => said.at(-1)?.includes("pasted line 30") && said.at(-1)?.includes("pasted line 1\n") && said.at(-1)?.endsWith(" count them")), JSON.stringify(said.at(-1)?.slice(-60)))

  // ---- slashes in a sentence ----
  await type(t, "look in /src please"); t.write(ENTER)
  check("slash: a path mid-sentence is sent as typed", await sent(t, "look in /src please"), JSON.stringify(said.at(-1)))
  await type(t, "/src/app.ts is broken"); t.write(ENTER)
  check("slash: a message that starts with a path is sent, not called a command", await sent(t, "/src/app.ts is broken"), JSON.stringify(said.at(-1)))
  await type(t, "/hepl x"); t.write(ENTER); await delay(500)
  check("slash: a mistyped command comes back to the box to fix", boxOf(t) === "/hepl x" && /unknown command/i.test(screenOf(t)), boxOf(t))
  t.write(ctrl("u")); await delay(150)
  await type(t, "/sett"); t.write("\t"); await delay(300)
  check("slash: Tab completes a command without running it", /^\/settings\s*$/.test(boxOf(t)) && !/General/.test(screenOf(t)), boxOf(t))
  t.write(ctrl("u")); t.write(ESC); await delay(900)

  // ---- Enter mashed ----
  const before = said.length
  t.write(ENTER); await delay(400)
  check("Enter: on an empty box it sends nothing", said.length === before)
  await type(t, "only once"); t.write(ENTER + ENTER + ENTER + ENTER); await delay(1500)
  check("Enter: pressed four times, the message is sent once and nothing empty follows", said.slice(before).filter((s) => s === "only once").length === 1 && said.length === before + 1, JSON.stringify(said.slice(before)))

  // ---- history ----
  t.write(UP); await delay(250)
  const first = boxOf(t)
  t.write(UP); await delay(250)
  const second = boxOf(t)
  t.write(DOWN); t.write(DOWN); await delay(250)
  check("history: Up brings back what was sent, newest first, and Down returns to the empty box", first === "only once" && second === "/src/app.ts is broken" && empty(t), [first, second, boxOf(t)].join(" | "))

  // ---- stopping ----
  await type(t, "slow one"); t.write(ENTER)
  await waitFor(t, () => /esc to stop/.test(screenOf(t)), 5000)
  t.write(ESC); await delay(900)
  check("stop: one Esc stops a running answer", /stopped/.test(screenOf(t)) && !/esc to stop/.test(screenOf(t)), screenOf(t).split("\n").filter((l) => /stop/.test(l)).slice(-2).join(" | "))
  await delay(3200)
  check("stop: the stopped answer is not shown when it arrives late", !/answer to: slow one/.test(screenOf(t)))
  await type(t, "slow two"); t.write(ENTER)
  await waitFor(t, () => /esc to stop/.test(screenOf(t)), 5000)
  t.write("/")
  // Open when a boxed row lists a command; which commands lead depends on what was used recently.
  let listOpen = false
  for (let i = 0; i < 20 && !listOpen; i++) { listOpen = screenOf(t).split("\n").some((line) => /│\s*\/[a-z]/.test(line)); if (!listOpen) await delay(100) }
  t.write(ESC); await delay(120); t.write(ESC); await delay(500)
  check("stop: a double Esc that closes the / list does not stop the answer", listOpen && /esc to stop/.test(screenOf(t)), screenOf(t).split("\n").filter((l) => /stop|working/.test(l)).slice(-2).join(" | "))
  check("stop: and the answer still arrives", await waitFor(t, () => /answer to: slow two/.test(screenOf(t)), 8000))
  t.write(ctrl("u")); await delay(200)
  await type(t, "slow three"); t.write(ENTER)
  await waitFor(t, () => /esc to stop/.test(screenOf(t)), 5000)
  await type(t, "the follow up"); t.write(ENTER)
  check("queue: a message typed during an answer waits, then is sent by itself", await waitFor(t, () => /queued/.test(screenOf(t)), 2500) && await sent(t, "the follow up", 12000))

  // ---- Ctrl+C once ----
  await delay(800)
  await type(t, "a draft"); await waitFor(t, () => boxOf(t) === "a draft", 2500); t.write(ctrl("c"))
  const clearedByC = await waitFor(t, () => empty(t), 2500)
  t.write(ctrl("z"))
  check("Ctrl+C: once, it clears the draft (Ctrl+Z brings it back) and the app stays", clearedByC && await waitFor(t, () => boxOf(t) === "a draft", 2500) && /Ctrl\+C again quits|ask ·/.test(screenOf(t)), boxOf(t))
  t.write(ctrl("u")); await delay(200)

  // ---- keys with no job here ----
  t.write(ESC); await delay(900)
  await type(t, "base")
  const junk = ["\x1bOP", "\x1bOR", "\x1bOS", "\x1b[15~", "\x1b[17~", "\x1b[18~", "\x1b[19~", "\x1b[20~", "\x1b[21~", "\x1b[23~", "\x1b[24~", "\x1b[2~", "\x1b[99~", "\x1ba", "\x1bz", "\x1b ",
    ctrl("b"), ctrl("d"), ctrl("f"), ctrl("n"), ctrl("p"), ctrl("r"), ctrl("t"), ctrl("x"), ctrl("o"), ctrl("o"), "\x1b[5~", "\x1b[6~", "\x1b[1;5H", "\x1b[1;5F"]
  for (const key of junk) { t.write(key); await delay(40) }
  await delay(500)
  check("junk keys: function keys, Alt and spare Ctrl keys type nothing into the box", boxOf(t) === "base", JSON.stringify(boxOf(t)))
  t.write(ENTER)
  check("junk keys: and the app still sends", await sent(t, "base"))

  // ---- resizing ----
  for (const [cols, rows] of [[60, 20], [200, 60], [30, 10], [120, 30], [45, 50], [180, 15], [80, 24], [140, 42]]) { t.term.resize(cols, rows); await delay(60) }
  await delay(600)
  await type(t, "after resize"); t.write(ENTER)
  check("resize: thrashing the window size leaves it working", await sent(t, "after resize") && await waitFor(t, () => /ask ·/.test(screenOf(t)), 3000))

  // ---- mouse ----
  for (let n = 0; n < 40; n++) {
    const col = 1 + ((n * 37) % 140), row = 1 + ((n * 11) % 42)
    if (n % 7 === 3) t.write(`\x1b[<${n % 2 ? 64 : 65};${col};${row}M`)
    else { t.write(`\x1b[<0;${col};${row}M`); await delay(20); t.write(`\x1b[<0;${col};${row}m`) }
    await delay(60)
    if (n % 5 === 4) { t.write(ESC); await delay(300) }
  }
  t.write(ESC); await delay(400); t.write(ESC); await delay(900)
  t.write(ctrl("u")); await delay(200)
  await type(t, "after clicks"); t.write(ENTER)
  check("mouse: clicks and wheel all over the screen leave it working", await sent(t, "after clicks"), screenOf(t).slice(-300))

  check("nothing went wrong on the way", !/something went wrong/.test(plain(t.out)), plain(t.out).split("\n").filter((l) => /went wrong/.test(l)).slice(0, 3).join(" | "))
  check("no crash log was written", !fs.existsSync(path.join(t.profile, "log", "tui-crash.log")))
} catch (error) {
  check("pass ran to the end", false, (error?.stack ?? String(error)) + "\n" + screenOf(t).slice(-800))
} finally {
  t.kill()
  model.close()
  await delay(500)
  putBack()
}
console.log(failed() ? `\n${failed()} failed` : "\nall passed")
process.exit(failed() ? 1 : 0)
