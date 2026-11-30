// The 7.5 MB punctuation and casing model (sherpa-onnx online-punct-en, Apache-2.0: a CNN-BiLSTM that tags each word
// with the mark after it and its case), measured for dictation on the speech engine the app already has.
//   bun test/voice-eval/punct-eval.ts [list]
// It is asked about the words alone, then merged into what the speech model wrote by policies that only ever add or
// drop a comma, full stop or capital: the words themselves cannot change.
import fs from "node:fs"
import path from "node:path"
import { createRequire } from "node:module"
import { withCommas } from "../../src/core/grammar"

const ROOT = path.join(import.meta.dirname, "..", "..")
const DIR = path.join(ROOT, "output", "stt-eval", "punct", "sherpa-onnx-online-punct-en-2024-08-06")
const data = JSON.parse(fs.readFileSync(path.join(import.meta.dirname, "grammar.json"), "utf8")) as { wrong: [string, string, string][]; clean: string[] }
const mb = () => Math.round(process.memoryUsage().rss / 2 ** 20)
const sherpa = createRequire(import.meta.url)("sherpa-onnx-node")
const before = mb(), t0 = performance.now()
const threads = Number(process.env.THREADS ?? 1)
const punct = new sherpa.OnlinePunctuation({ model: { cnnBilstm: path.join(DIR, "model.int8.onnx"), bpeVocab: path.join(DIR, "bpe.vocab"), numThreads: threads, provider: "cpu", debug: 0 } })
console.log(`load ${Math.round(performance.now() - t0)} ms, memory ${before} -> ${mb()} MB, ${threads} thread(s)`)
const bare = (s: string) => s.replace(/[,.?!;:]+(?=\s|$)/g, "").toLowerCase()
const run = (s: string): string => punct.addPunct(bare(s))

if (process.argv[2] === "list") for (const [cat, text, want] of data.wrong.filter((w) => w[0] === "comma" || w[0] === "caps")) console.log(cat, "|", text, "|", run(text), "|", run(text) === want)
if (process.argv[2] === "list") for (const s of ["Testing that it's working as intended now. Before it was hogging a bunch of ram, presumably now, it will not be doing so. Anyways, Riman hypothesis. It's this mathematical thing. It's pretty neat. Now that it's written, presumably, the ran hypothesis can be. Easily used.", ...data.clean.slice(0, 12)]) console.log(s, "\n =>", run(s))

type Tok = { word: string; mark: string }
const split = (s: string): Tok[] => s.split(/\s+/).filter(Boolean).map((t) => { const mark = t.match(/[,.?!;:]+$/)?.[0] ?? ""; return { word: t.slice(0, t.length - mark.length), mark } })
/** Marks taken from the model where `allow` says so; words as they were. */
function merge(text: string, allow: (a: Tok, b: Tok, i: number, all: Tok[]) => boolean) {
  const a = split(text), b = split(run(text))
  if (a.length !== b.length) return text
  return a.map((t, i) => t.word + (allow(t, b[i]!, i, a) ? b[i]!.mark : t.mark)).join(" ")
}
const gated = async (s: string) => withCommas(s, async (w) => punct.addPunct(w))
const policies: Record<string, (s: string) => string | Promise<string>> = {
  "its commas, added only": (s) => merge(s, (a, b, i, all) => i < all.length - 1 && !a.mark && b.mark === ","),
  "only commas a rule explains (shipped)": gated,
}
const comma = data.wrong.map((w, i) => ({ text: w[1], want: w[2], cat: w[0], half: i % 2 }))
const proseFiles = ["README.md", ...fs.readdirSync(path.join(ROOT, "docs")).filter((f) => f.endsWith(".md")).map((f) => "docs/" + f)]
const prose = [...new Set(proseFiles.flatMap((f) => fs.readFileSync(path.join(ROOT, f), "utf8").replace(/```[\s\S]*?```/g, "").replace(/[`*_>#]/g, "").split(/\r?\n\s*\r?\n|\n\s*[-\d]+[.)]?\s/))
  .flatMap((p) => p.replace(/\s+/g, " ").split(/(?<=[.?!])\s+(?=[A-Z])/)).map((s) => s.trim()).filter((s) => /^[A-Z][^|<\[\]{}=\u2192]{15,220}[.?!]$/.test(s)))]
for (const [name, fix] of Object.entries(policies)) {
  for (const half of [0, 1]) {
    const c = comma.filter((x) => x.cat === "comma" && x.half === half), other = comma.filter((x) => x.cat !== "comma" && x.half === half)
    const clean = [...data.clean.filter((_, i) => i % 2 === half), ...other.map((x) => x.want)]
    let fixed = 0; const harmed: string[] = []
    for (const x of c) if (await fix(x.text) === x.want) fixed++
    for (const s of clean) { const r = await fix(s); if (r !== s) harmed.push(s + " => " + r) }
    console.log(`${half ? "held out " : "choosing "} ${name.padEnd(40)} missing commas fixed ${fixed}/${c.length}; correct sentences changed ${harmed.length}/${clean.length}`)
    if (process.argv[2] === "list") for (const s of harmed) console.log("      ", s)
  }
  const hit: string[] = []
  for (const s of prose) { const r = await fix(s); if (r !== s) hit.push(s + "\n         => " + r) }
  console.log(`docs      ${name.padEnd(40)} sentences given a comma ${hit.length}/${prose.length}`)
  if (process.argv[2] === "list" && name.includes("shipped")) for (const s of hit) console.log("      ", s)
}
for (const n of [10, 60, 250, 1500]) {
  const all = data.clean.join(" ").split(" ")
  const text = Array.from({ length: n }, (_, i) => all[i % all.length]).join(" ")
  const times: number[] = []
  const c0 = process.cpuUsage()
  for (let i = 0; i < 10; i++) { const t = performance.now(); run(text); times.push(performance.now() - t) }
  const c = process.cpuUsage(c0)
  times.sort((a, b) => a - b)
  console.log(`${n} words: median ${times[5]!.toFixed(1)} ms, worst ${times[9]!.toFixed(1)} ms, CPU ${((c.user + c.system) / 1e4).toFixed(1)} ms each`)
}
console.log(`memory at the end ${mb()} MB`)
process.exit(0)
