// Emoji in an answer and in the prompt box: every line of the terminal app's frame fits the terminal, so nothing
// scrolls it, and the caret sits on the line being typed on.
//
// Shawn, 2026-12-12: "the typing line is like above where you're supposed to type". GPT-6.3 Astra answered with a
// table of 🟢 / 🟡 rows. The width table counted those as one column; the terminal draws two. Each row beside the
// sidebar (which pads every row to the full width) came out a column too long and took two rows, the frame scrolled,
// the sidebar's top rows went off the screen and the caret was drawn a row above the prompt.
//
// Widths here come from the Unicode properties, not from the app's own measuring, so the check does not agree with
// the code it is checking by construction.
import fs from "node:fs"
import path from "node:path"
import { check, delay, failed, fakeModel, tempDir, tui } from "./harness.mjs"

const COLS = 180
const ROWS = 45
const ESC = "\x1b"
const segmenter = new Intl.Segmenter(undefined, { granularity: "grapheme" })
const stripAnsi = (text) => text.replace(/\x1b\[[0-9;?]*[A-Za-z]/g, "")
/** Columns a terminal gives the text: two for an emoji (or a symbol made one by U+FE0F) and for CJK. */
function cells(text) {
  let width = 0
  for (const { segment } of segmenter.segment(stripAnsi(text))) {
    const code = segment.codePointAt(0)
    if (code < 32) continue
    const wide = /\p{Emoji_Presentation}|️/u.test(segment) ||
      (code >= 0x1100 && code <= 0x115f) || (code >= 0x2e80 && code <= 0xa4cf) || (code >= 0xac00 && code <= 0xd7a3) ||
      (code >= 0xf900 && code <= 0xfaff) || (code >= 0xff00 && code <= 0xff60) || (code >= 0x20000 && code <= 0x3fffd)
    width += wide ? 2 : 1
  }
  return width
}

const TABLE = [
  "Good thing we checked! Only two of your six subagents inherit my current model.",
  "",
  "| Subagent | Configured model | Effective model |",
  "|---|---|---|",
  "| general | inherit | 🟢 Astra Free |",
  "| explore | inherit | 🟢 Astra Free |",
  "| search-worker | haiku | 🟡 Claude Haiku |",
  "| browser-scout | haiku | 🟡 Claude Haiku |",
  "| google-video-worker | haiku | ✅ checked |",
  "| phone-worker | haiku | ⚠️ careful |",
  "",
  "Mixed run, long enough to wrap: " + "🟢 ok 🟡 ok ✅ ok ❌ no ⚠️ careful ✔️ fine 🟥 stop ".repeat(9) + "end.",
].join("\n")

const model = await fakeModel(async () => ({ text: TABLE }))
const project = tempDir("cg-wide-chars-")
// The app's own frames: through a PTY on Windows only ConPTY's redraw of the screen comes back (see FRAME_LOG in app.ts).
const frameFile = path.join(tempDir("cg-wide-frames-"), "frame.txt")
const t = await tui({ model, cwd: project, cols: COLS, rows: ROWS, extraEnv: { CODEGOBLIN_FRAME_LOG: frameFile } })

/** The last frame once output has gone quiet: its lines, the caret, and whether auto-wrap was turned off for it. */
async function lastFrame() {
  for (let stamp = -1; ;) { await delay(350); const now = fs.statSync(frameFile).mtimeMs; if (now === stamp) break; stamp = now }
  const raw = fs.readFileSync(frameFile, "utf8")
  const at = raw.indexOf(ESC + "[2J" + ESC + "[H")
  const before = raw.slice(0, at)
  let body = raw.slice(at + 7)
  const caretMatch = /\x1b\[(\d+);(\d+)H\x1b\[\?25h$/.exec(body)
  if (caretMatch) body = body.slice(0, caretMatch.index)
  const lines = body.split("\n")
  return { lines, caret: caretMatch ? { row: Number(caretMatch[1]), col: Number(caretMatch[2]) } : undefined, wrapOff: before.includes(ESC + "[?7l") }
}

/** Every line fits, so with or without auto-wrap the frame cannot take more rows than the terminal has. */
function fits(frame, label) {
  const over = frame.lines.map((line, index) => ({ index, width: cells(line), text: stripAnsi(line).trimEnd() })).filter((line) => line.width > COLS)
  check(label + ": no line is wider than the terminal", over.length === 0, over.slice(0, 3).map((line) => "line " + (line.index + 1) + " is " + line.width + " columns: " + line.text.slice(0, 90)).join(" | "))
  check(label + ": the frame has no more lines than the terminal has rows", frame.lines.length <= ROWS, frame.lines.length + " lines")
  check(label + ": auto-wrap is off while the app draws", frame.wrapOff)
}

try {
  t.write("which model do the subagents use?"); await delay(200); t.write("\r")
  await t.until((screen) => screen.includes("browser-scout") && screen.includes("end."), 15000, "the answer")

  const answered = await lastFrame()
  fits(answered, "answer with emoji")
  const plainLines = answered.lines.map(stripAnsi)
  const prompt = plainLines.findIndex((line) => /^\s*\| ask the goblin/.test(line))
  check("answer with emoji: the caret is on the prompt line", prompt >= 0 && answered.caret?.row === prompt + 1 && answered.caret?.col === 5, "prompt on line " + (prompt + 1) + ", caret " + JSON.stringify(answered.caret))
  check("answer with emoji: the sidebar's first row is still on screen", /│ goblin/.test(plainLines.join("\n")) && plainLines.some((line) => /│ session /.test(line)))
  // The table's borders line up: the same columns on the header row and on every emoji row.
  const tableRows = plainLines.filter((line) => /Subagent|general |explore |search-worker|browser-scout|google-video-worker|phone-worker/.test(line) && line.includes("│"))
  const borders = (line) => { const found = []; let width = 0; for (const { segment } of segmenter.segment(line)) { if (segment === "│") found.push(width); width += cells(segment) } return found.slice(0, 4).join(",") }
  const shapes = new Set(tableRows.map(borders))
  check("answer with emoji: the table's borders line up on every row", tableRows.length >= 7 && shapes.size === 1, tableRows.length + " rows, border columns " + [...shapes].join(" / "))

  // The prompt box: a long line of emoji wraps inside the box and the caret ends where the text ends.
  const typed = "🟢 ⚠️ ✅ ".repeat(30) + "end"
  t.write(typed); await delay(400)
  const typing = await lastFrame()
  fits(typing, "typing emoji")
  // The box is what sits between the last two rules.
  const all = typing.lines.map((line, index) => ({ index, text: stripAnsi(line) }))
  const rules = all.filter((line) => /^\s*─{20,}\s*$/.test(line.text)).slice(-2)
  const boxRows = rules.length === 2 ? all.slice(rules[0].index + 1, rules[1].index) : []
  const last = boxRows.at(-1)
  const endCol = last ? cells(last.text.replace(/\s+$/, "")) + 1 : -1
  check("typing emoji: the text wraps inside the box", boxRows.length >= 2, boxRows.length + " rows")
  check("typing emoji: the caret is on the box's last row, right after 'end'", !!last && typing.caret?.row === last.index + 1 && typing.caret?.col === endCol && /end\s*$/.test(last.text), "last box row " + (last ? last.index + 1 : "none") + ", end column " + endCol + ", caret " + JSON.stringify(typing.caret))
} finally {
  t.kill()
  model.close()
}

console.log(failed() ? failed() + " FAILED" : "all passed")
process.exit(failed() ? 1 : 0)
