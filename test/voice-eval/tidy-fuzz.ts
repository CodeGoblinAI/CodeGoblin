// Does tidying damage text that was already right? Thousands of correct sentences go through tidyDictation, with the
// names of a conversation and a personal vocabulary in play, and any word lost, added or re-spelled is counted. Words
// are all that count here; capitals and commas are the checker's business. Also: garbage in, timing, and idempotence.
//   bun test/voice-eval/tidy-fuzz.ts [how many to show]
import fs from "node:fs"
import path from "node:path"
import { contextTerms, joinStretches, tidyDictation } from "../../src/core/voice-cleanup"

const ROOT = path.join(import.meta.dirname, "..", "..")
const show = Number(process.argv[2] ?? 25)
const grammar = JSON.parse(fs.readFileSync(path.join(import.meta.dirname, "grammar.json"), "utf8")) as { wrong: string[][]; clean: string[] }
const files = ["README.md", ...fs.readdirSync(path.join(ROOT, "docs"), { recursive: true }).map(String).filter((f) => f.endsWith(".md")).map((f) => "docs/" + f)]
const prose = files.flatMap((f) => fs.readFileSync(path.join(ROOT, f), "utf8").replace(/```[\s\S]*?```/g, "").replace(/[`*_>#]/g, "").split(/\n\s*\n|\n\s*[-\d]+[.)]?\s/))
  .flatMap((p) => p.replace(/\s+/g, " ").split(/(?<=[.?!])\s+(?=[A-Z])/)).map((s) => s.trim())
  .filter((s) => /^[A-Z][^|<\[\]{}=→]{15,220}[.?!]$/.test(s))
// "held": text no rule was written against - other projects' documents (node_modules) and Python's docstrings.
function held(): string[] {
  const roots = process.argv[3] === "held2" ? [path.join(ROOT, "..", "CodeGoblin", "packages"), path.join(ROOT, "..", "CodeGoblin", "specs"), path.join(ROOT, "..", "CodeGoblin", "docs")]
    : [path.join(ROOT, "node_modules"), "C:/Users/shawn/AppData/Local/Programs/Python/Python312/Lib"].filter((r) => fs.existsSync(r))
  const out = new Set<string>()
  for (const root of roots) for (const f of fs.readdirSync(root, { recursive: true }).map(String)) {
    const full = path.join(root, f)
    if (!/\.(mdx?|py)$/.test(f) || /node_modules/.test(f) || /test|idlelib/.test(f) || out.size > 12000 || fs.statSync(full).size > 400_000) continue
    const text = fs.readFileSync(full, "utf8").replace(/```[\s\S]*?```/g, "")
    const blocks = f.endsWith(".py") ? [...text.matchAll(/"""([\s\S]*?)"""/g)].map((m) => m[1]!) : [text]
    for (const block of blocks) for (const p of block.replace(/[`*_>#]/g, "").split(/\r?\n\s*\n/)) for (const s of p.replace(/\s+/g, " ").split(/(?<=[.?!])\s+(?=[A-Z])/)) {
      if (/^[A-Z][^|<\[\]{}=\u2192()\\]{20,200}[.?!]$/.test(s.trim())) out.add(s.trim())
    }
  }
  return [...out]
}
const sentences = process.argv[3]?.startsWith("held") ? held() : [...new Set([...grammar.clean, ...grammar.wrong.map((w) => w[2]!), ...prose])]
const words = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}\s]/gu, "").split(/\s+/).filter(Boolean).join(" ")

// The conversations a person could be in: the repo's own names, a chat full of proper names, a chat that shouts.
const chats: Record<string, string[]> = {
  "no conversation": [],
  "this project's own words": contextTerms(prose.slice(0, 200), fs.readdirSync(path.join(ROOT, "src", "core"))),
  "names that are also words": contextTerms(["we use Cursor and Swift, also Rust, Claude, Gemini, Riemann, Kling, Chrome, Windows, Discord, Slack, Notion, Linear, Vercel, Bun, Node, React, Next, Fable, Opus, Haiku, Sonnet, Electron, Word, Excel, Teams, Zoom, Edge, Safari, Meta, Apple, Shawn, Mike"]),
  "shouting": contextTerms(["you must NEVER do that and ALWAYS run TESTS before you SHIP, it is IMPORTANT to CHECK the FILES, STOP and READ"]),
}
const own = { none: [], yours: ["Riemann", "Riemann hypothesis", "Qwen", "Seedance", "CodeGoblin", "Shawn Isikli", "RAM", "Frutiger Aero"] }
let bad = 0, total = 0
for (const [chat, terms] of Object.entries(chats)) for (const [mine, list] of Object.entries(own)) {
  const hurt = sentences.filter((s) => words(tidyDictation(s, terms, list)) !== words(s))
  total += sentences.length; bad += hurt.length
  console.log(`${chat} (${terms.length} terms), vocabulary ${mine}: ${hurt.length} of ${sentences.length} correct sentences lost or changed a word`)
  for (const s of hurt.slice(0, show)) console.log("    ", s, "\n  => ", tidyDictation(s, terms, list))
}
// Re-cased ordinary words ("move the cursor" must not become "move the Cursor").
const recased = sentences.filter((s) => { const t = tidyDictation(s, chats["names that are also words"], []); return words(t) === words(s) && t.split(/\s+/).some((w, i) => i > 0 && /^[A-Z][a-z]+\W*$/.test(w) && s.split(/\s+/)[i] === w[0]!.toLowerCase() + w.slice(1)) })
console.log(`ordinary words given a capital by a conversation's name: ${recased.length}`)
for (const s of recased.slice(0, show)) console.log("    ", s, "\n  => ", tidyDictation(s, chats["names that are also words"], []))

// Twice is the same as once.
const unstable = sentences.filter((s) => { const once = tidyDictation(s, chats["this project's own words"], own.yours); return tidyDictation(once, chats["this project's own words"], own.yours) !== once })
console.log(`not the same when tidied twice: ${unstable.length}`)
for (const s of unstable.slice(0, show)) { const once = tidyDictation(s, chats["this project's own words"], own.yours); console.log("    ", once, "\n  => ", tidyDictation(once, chats["this project's own words"], own.yours)) }

// Garbage never throws, and never takes long.
const pieces = ["", " ", "\n", "...", "um", "the the the the", "\u0000", "🙂🙂", "你好,世界。", "日本語です", "C:\\Users\\x", "https://a.b/c?d=e", "a".repeat(5000), "$&$1$`", "I'm I'm", "(", "[", "\\", "))) (((", "ram", "RAM", "—", "é", "Ctrl+Z"]
let seed = 7
const rand = (n: number) => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) % n
let slowest = 0, threw = 0
for (let i = 0; i < 3000; i++) {
  const text = Array.from({ length: rand(30) }, () => rand(3) ? sentences[rand(sentences.length)]!.split(" ").slice(0, 4).join(" ") : pieces[rand(pieces.length)]!).join(rand(2) ? " " : "")
  const t = performance.now()
  try { tidyDictation(text, chats["this project's own words"], own.yours); joinStretches(text.split(" ")) } catch (e) { threw++; console.log("THREW", JSON.stringify(text.slice(0, 120)), e) }
  slowest = Math.max(slowest, performance.now() - t)
}
console.log(`3000 garbage inputs: ${threw} threw, slowest ${slowest.toFixed(0)} ms`)
// A long dictation with the largest vocabulary and conversation there can be.
const manyOwn = Array.from({ length: 300 }, (_, i) => "Zorb" + String.fromCharCode(97 + i % 26) + String.fromCharCode(97 + Math.floor(i / 26)) + " thing")
for (const n of [50, 300, 1500, 3500]) {
  const text = Array.from({ length: n }, (_, i) => sentences.join(" ").split(" ")[i % 8000]).join(" ")
  const cap = contextTerms(prose, [], 400)
  const t = performance.now(); for (let i = 0; i < 3; i++) tidyDictation(text, cap, manyOwn)
  console.log(`${n} words, ${cap.length} conversation words, 300 of your own: ${((performance.now() - t) / 3).toFixed(0)} ms`)
}
console.log(`\n${bad} of ${total} damaged`)
process.exit(bad || threw ? 1 : 0)
