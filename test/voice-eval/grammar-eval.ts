// A grammar checker, measured for dictation: how many real mistakes it fixes, and how often it damages a correct
// sentence (grammar.json, written before any checker was run; even lines are for choosing rules, odd lines are held
// back). Harper is in output/stt-eval/harper (npm harper.js 3.2.0, Apache-2.0). From the CG-Next root:
//   bun test/voice-eval/grammar-eval.ts [harper|list]
import fs from "node:fs"
import path from "node:path"
import { pathToFileURL } from "node:url"
import { tidyDictation } from "../../src/core/voice-cleanup"

const ROOT = path.join(import.meta.dirname, "..", "..")
const PKG = path.join(ROOT, "output", "stt-eval", "harper", "package", "dist")
const data = JSON.parse(fs.readFileSync(path.join(import.meta.dirname, "grammar.json"), "utf8")) as { wrong: [string, string, string][]; clean: string[] }
const mb = () => Math.round(process.memoryUsage().rss / 2 ** 20)

const rss0 = mb()
const t0 = performance.now()
const { LocalLinter, Dialect, createBinaryModuleFromUrl } = await import(pathToFileURL(path.join(PKG, "index.js")).href)
// As a blob: harper.js opens a file:// URL by its bare pathname, which on Windows is "/C:/..." and does not exist.
const wasm = URL.createObjectURL(new Blob([fs.readFileSync(path.join(PKG, "harper_wasm_slim_bg.wasm"))], { type: "application/wasm" }))
const binary = createBinaryModuleFromUrl(wasm, "slim")
const linter = new LocalLinter({ binary, dialect: Dialect.American })
await linter.setup()
const tLoad = performance.now() - t0
const t1 = performance.now()
await linter.lint("This is a warm up sentence.", { language: "plaintext" })
console.log(`load ${Math.round(tLoad)} ms, first check ${Math.round(performance.now() - t1)} ms, memory ${rss0} -> ${mb()} MB`)

type Found = { rule: string; kind: string; problem: string; message: string; start: number; end: number; suggest: string[] }
async function lints(text: string): Promise<Found[]> {
  const grouped = await linter.organizedLints(text, { language: "plaintext" })
  return Object.entries(grouped).flatMap(([rule, list]: any) => list.map((l: any) => {
    const span = l.span()
    return { rule, kind: l.lint_kind(), problem: l.get_problem_text(), message: l.message(), start: span.start, end: span.end,
      suggest: l.suggestions().map((s: any) => s.kind() === 1 ? "" : s.kind() === 2 ? l.get_problem_text() + s.get_replacement_text() : s.get_replacement_text()) }
  }))
}
/** Every lint's first suggestion, right to left; one that overlaps an edit already made is skipped. */
function apply(text: string, found: Found[], allow: (f: Found) => boolean) {
  const chars = [...text]
  let before = Infinity
  for (const f of found.filter((f) => f.suggest.length && allow(f)).sort((a, b) => b.start - a.start || b.end - a.end)) {
    if (f.end > before) continue
    chars.splice(f.start, f.end - f.start, ...f.suggest[0]!)
    before = f.start
  }
  return chars.join("")
}

const docs = ["README.md", ...fs.readdirSync(path.join(ROOT, "docs")).filter((f) => f.endsWith(".md")).map((f) => "docs/" + f)]
  .flatMap((f) => fs.readFileSync(path.join(ROOT, f), "utf8").replace(/```[\s\S]*?```/g, "").split(/\n\s*\n/))
  .map((p) => p.replace(/\s+/g, " ").trim()).filter((p) => /^[A-Z][^|#>*`\[\]<]+[.]$/.test(p) && p.length < 220).slice(0, 400)

const wrong = await Promise.all(data.wrong.map(async ([cat, text, want], i) => ({ cat, text, want, half: i % 2, found: await lints(text) })))
const clean = await Promise.all(data.clean.map(async (text, i) => ({ text, half: i % 2, found: await lints(text) })))
const prose = await Promise.all(docs.map(async (text) => ({ text, found: await lints(text) })))

if (process.argv[2] === "list") {
  for (const w of wrong) console.log(apply(w.text, w.found, () => true) === w.want ? "FIXED " : "      ", w.cat, "|", w.text, "|", w.found.map((f) => `${f.rule}/${f.kind}: "${f.problem}" -> ${JSON.stringify(f.suggest.slice(0, 3))}`).join("; ") || "-")
  console.log("\nCLEAN, flagged:")
  for (const c of clean) if (c.found.length) console.log(c.text, "|", c.found.map((f) => `${f.rule}/${f.kind}: "${f.problem}" -> ${JSON.stringify(f.suggest.slice(0, 2))}`).join("; "))
}
const same = (a: string, b: string) => a === b
const policies: Record<string, (f: Found) => boolean> = {
  "everything": () => true,
  "no spelling": (f) => f.kind !== "Spelling" && f.rule !== "SpellCheck",
  "one suggestion, no spelling or style": (f) => f.suggest.length === 1 && !["Spelling", "Style", "Readability", "Enhancement", "Redundancy", "Regionalism", "WordChoice", "Formatting", "Typo"].includes(f.kind),
  "grammar kinds only": (f) => f.suggest.length === 1 && ["Agreement", "Grammar", "Punctuation", "Capitalization", "Usage", "Eggcorn", "Malapropism"].includes(f.kind),
}
for (const half of [0, 1]) {
  console.log(`\n${half ? "HELD OUT" : "FOR CHOOSING"}  (${wrong.filter((w) => w.half === half).length} wrong, ${clean.filter((c) => c.half === half).length} correct; docs: ${prose.length} correct paragraphs)`)
  for (const [name, allow] of Object.entries(policies)) {
    const w = wrong.filter((x) => x.half === half)
    const fixed = w.filter((x) => same(apply(x.text, x.found, allow), x.want))
    const other = w.filter((x) => { const r = apply(x.text, x.found, allow); return r !== x.want && r !== x.text })
    const harmed = clean.filter((x) => x.half === half && apply(x.text, x.found, allow) !== x.text)
    const docsHit = prose.filter((x) => apply(x.text, x.found, allow) !== x.text)
    const byCat = [...new Set(wrong.map((x) => x.cat))].map((c) => `${c} ${fixed.filter((x) => x.cat === c).length}/${w.filter((x) => x.cat === c).length}`).join(", ")
    console.log(`${name.padEnd(38)} fixed ${fixed.length}/${w.length}  changed but not right ${other.length}  correct sentences changed ${harmed.length}  docs changed ${docsHit.length}   [${byCat}]`)
  }
}
const tidyFixed = wrong.filter((x) => tidyDictation(x.text) === x.want).length, tidyHarm = clean.filter((c) => tidyDictation(c.text) !== c.text)
console.log(`\nshipped rules alone (no checker): fixed ${tidyFixed}/${wrong.length}, correct sentences changed ${tidyHarm.length}`, tidyHarm.map((c) => `${c.text} => ${tidyDictation(c.text)}`))

for (const words of [10, 60, 250, 1500]) {
  const all = data.clean.join(" ").split(" ")
  const text = Array.from({ length: words }, (_, i) => all[i % all.length]).join(" ")
  const times: number[] = []
  for (let i = 0; i < 12; i++) { const t = performance.now(); await linter.lint(text + " ".repeat(i), { language: "plaintext" }); times.push(performance.now() - t) }
  times.sort((a, b) => a - b)
  console.log(`${words} words: median ${times[6]!.toFixed(1)} ms, worst ${times[11]!.toFixed(1)} ms`)
}
const cpu = process.cpuUsage()
console.log(`memory at the end ${mb()} MB, CPU so far ${((cpu.user + cpu.system) / 1e6).toFixed(1)} s`)
process.exit(0)
