/**
 * Dictation, tidied before it lands in the prompt box - on this computer, in a few milliseconds, with no model.
 *
 * Measured in test/voice-eval (46 dictations through SenseVoice): what the speech model hears is word-for-word right
 * about one time in five, mostly for three reasons this file fixes without guessing:
 *  - filler and stammer ("um", "we should we should");
 *  - names it has never heard of, already written in the conversation or the project ("Quen 3" when the chat says
 *    "Qwen3", "sherpa onnx" for "sherpa-onnx"): a word is replaced only by one that is there AND sounds like it;
 *  - a name said twice and heard two ways, made one.
 * Self-corrections ("2 PM, actually no, 3 PM") need a language model; `guard` is what makes one safe to use: its
 * edits are kept only where they can be explained, so it cannot put words in your mouth.
 */

import { fixGrammar } from "./grammar"
import { ordinary } from "./ordinary-words"

export const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "")

export function lev(a: string, b: string): number {
  if (a === b) return 0
  if (!a.length) return b.length
  if (!b.length) return a.length
  let row = Array.from({ length: b.length + 1 }, (_, j) => j)
  for (let i = 1; i <= a.length; i++) {
    const next = [i]
    for (let j = 1; j <= b.length; j++) next[j] = Math.min(row[j]! + 1, next[j - 1]! + 1, row[j - 1]! + (a[i - 1] === b[j - 1] ? 0 : 1))
    row = next
  }
  return row[b.length]!
}

/** How a word sounds rather than how it is spelled: a crude key, consonants after the first sound. */
export function sound(s: string): string {
  const k = norm(s).replace(/ph/g, "f").replace(/qu|kw|q/g, "k").replace(/ck/g, "k").replace(/c(?=[eiy])/g, "s").replace(/c/g, "k")
    .replace(/x/g, "ks").replace(/z/g, "s").replace(/v/g, "f").replace(/w|h|y/g, "").replace(/dg/g, "j")
  if (!k) return ""
  return (k[0] + k.slice(1).replace(/[aeiou]/g, "")).replace(/(.)\1+/g, "$1")
}

/** The same sound key, or one sound apart when long enough to tell - and the same first sound either way ("long" is not "Kling"). */
export function alike(x: string, y: string): boolean {
  const a = sound(x), b = sound(y)
  return a === b || (a[0] === b[0] && Math.min(a.length, b.length) >= 3 && lev(a, b) <= 1)
}

/** Everyday words: never part of a name match ("Quinn No" must not swallow the "No"), never a name of their own. */
export const COMMON = new Set(("a an the to it in on of for with and or but is are was be as at by from this that these those you your we our " +
  "they them he she his her i me my not no yes do does did can could should would will just so like then than there here what when why how " +
  "who which use make set run add fix try open ship call keep check send start stop test tests new old one two all any get got go see say " +
  "said want need let up out now way also too very much more most some only over into about after before again again back down off well " +
  "first last next same good great thing things work file files time see look ok okay right left top bottom").split(" "))

/** Spoken forms of a written term: "sherpa-onnx" is said "sherpa onnx", "CodeGoblin" "code goblin", "serve.ts" "serve ts". */
const forms = (term: string) => [...new Set([term, term.replace(/[.\-_/]/g, " "), term.replace(/([a-z])([A-Z])/g, "$1 $2")])]
const digits = (s: string) => s.replace(/\D/g, "")
/** A path, a file, a key combination, code: not something the speech model misheard as a name. */
const CODE = /[/\\+=_@#$<>{}|~`^&*%]|\w\.\w|^-|:\w/

type Known = { term: string; form: string; key: string; sound: string; digits: string; caps: boolean; ending: string }
function index(terms: string[]): Map<string, Known[]> {
  const byFirst = new Map<string, Known[]>()
  for (const term of terms) for (const form of forms(term)) {
    const known = { term, form, key: norm(form), sound: sound(form), digits: digits(form), caps: /^[A-Z0-9]{2,}s?$/.test(term), ending: norm(term.match(/\.\w{1,5}$/)?.[0] ?? "") }
    if (known.key.length < 3) continue
    for (const first of new Set([known.sound[0] ?? "", known.key[0]!])) {
      const list = byFirst.get(first)
      if (list) list.push(known); else byFirst.set(first, [known])
    }
  }
  return byFirst
}

/**
 * Names in `text` that were misheard, put back as `terms` write them. Careful first: a wrong change is worse than a
 * missed one (tidy-fuzz.ts: thousands of correct sentences, none of which may lose a word).
 *  - what is already written as a term, or as one of `keep`, is left alone, and so is a real English word, code,
 *    a path, and anything whose digits differ;
 *  - several words become one name only within one clause; with a real word among them, only if very close;
 *  - where two matches overlap, the closer one wins ("the JSON has" never loses its "has" to JSON).
 * `own`: the terms are the person's own, so a real word IS re-spelled when it is exactly one of them ("ram" for "RAM").
 */
export function respell(text: string, terms: string[], options: { own?: boolean; keep?: string[] } = {}): string {
  if (!terms.length) return text
  const known = index(terms)
  const exact = new Set([...terms, ...(options.keep ?? [])])
  const tokens = text.split(/(\s+)/)
  const words = tokens.map((t, i) => ({ t, i })).filter((w) => w.t.trim()).map((w) => {
    const lead = w.t.match(/^["'(\[“‘]+/)?.[0] ?? ""
    const rest = w.t.slice(lead.length)
    const trail = rest.match(/(?:['’]s)?[,.?!;:"')\]”’…]*$/)?.[0] ?? ""
    const said = rest.slice(0, rest.length - trail.length)
    return { i: w.i, lead, trail, said, code: CODE.test(said), real: ordinary(said), common: COMMON.has(norm(said)) }
  })
  const used = new Set<number>()
  const span = (s: number, n: number) => {
    const part = words.slice(s, s + n)
    // Inside one clause: nothing between the words but a space.
    if (part.length < n || part.some((w, k) => used.has(w.i) || !w.said || (k < n - 1 && w.trail) || (k > 0 && w.lead))) return undefined
    return { part, said: part.map((w) => w.said).join(" ") }
  }
  for (let n = 3; n >= 1; n--) for (let s = 0; s + n <= words.length; s++) {
    const at = span(s, n)
    if (at && exact.has(at.said)) for (const w of at.part) used.add(w.i)
  }
  type Match = { s: number; n: number; term: string; score: number }
  const found: Match[] = []
  for (let n = 1; n <= 3; n++) for (let s = 0; s + n <= words.length; s++) {
    const at = span(s, n)
    if (!at || (at.part.some((w) => w.common) && !options.own)) continue
    const c = norm(at.said)
    if (c.length < 3 || c.length > 48) continue
    const heard = sound(at.said), d = digits(at.said)
    const real = at.part.filter((w) => w.real || w.common).length
    const code = at.part.some((w) => w.code)
    // The speech model spells letters it heard as letters: "CPU" is not a misheard word.
    const letters = n === 1 && /^[A-Z0-9]{2,}$/.test(at.said)
    // Nor is a word it wrote with a capital inside: a name it knows, unless very like a long one.
    const camel = n === 1 && /[a-z][A-Z]/.test(at.said)
    let best: Match | undefined
    const tried = new Set<Known>()
    for (const first of new Set([heard[0] ?? "", c[0]!])) for (const t of known.get(first) ?? []) {
      if (tried.has(t) || t.digits !== d) continue
      tried.add(t)
      if (Math.abs(t.key.length - c.length) > Math.max(t.key.length, c.length) / 2) continue
      const same = c === t.key
      if (same) {
        // Real words that together spell a term: "sense voice" is SenseVoice, but "open file" is not openFile.
        if (!options.own && real === n && (n === 1 || !/^[A-Z].*[A-Z]/.test(t.term))) continue
      } else if (code || letters || (n === 1 && real) || real === n && n > 1 && t.key.length < 6) continue
      const score = same ? 1 : 1 - lev(c, t.key) / Math.max(c.length, t.key.length)
      if (!same) {
        if (at.part.some((w) => w.common)) continue
        // A file name is meant only when its ending was said too ("serve ts"), not whenever its words come up.
        if (t.ending && (n === 1 ? score < 0.75 || c + t.ending === t.key : norm(at.part.at(-1)!.said) !== t.ending)) continue
        const equal = heard === t.sound
        const near = equal || (heard[0] === t.sound[0] && Math.min(heard.length, t.sound.length) >= 3 && lev(heard, t.sound) <= 1)
        // "our own code" is not OpenCode: real words need a closer match, unless the name is one you added.
        const ok = real ? score >= (options.own ? 0.75 : 0.8) && near
          : camel && !equal && (t.key.length < 9 || t.ending) ? false
          : t.caps ? score >= 0.8
          : score >= 0.8 || (near && score >= (equal ? (heard.length >= 3 ? 0.5 : 0.7) : t.key.length >= 9 ? 0.5 : 0.6))
        if (!ok) continue
      }
      if (!best || score > best.score) best = { s, n, term: t.term, score }
    }
    if (best && best.term !== at.said) found.push(best)
  }
  const replace: Match[] = []
  for (const m of found.sort((a, b) => b.score - a.score || b.n - a.n)) {
    const part = words.slice(m.s, m.s + m.n)
    if (part.some((w) => used.has(w.i))) continue
    for (const w of part) used.add(w.i)
    replace.push(m)
  }
  for (const m of replace.sort((a, b) => b.s - a.s)) {
    const from = words[m.s]!, to = words[m.s + m.n - 1]!
    tokens.splice(from.i, to.i - from.i + 1, from.lead + m.term + to.trail)
  }
  return tokens.join("")
}

/** Rare words of a text - a name, a term, an identifier, a file - as candidates for `respell`. */
export function rareWords(text: string): string[] {
  const found = [...text.matchAll(/(?<=[a-z0-9,;:]\s)[A-Z][\w'-]+|\b[A-Z]{2,}\d*\b|\b\w*(?:[a-z][A-Z]|\d[A-Za-z]|[A-Za-z]\d|[A-Za-z][.\-_][A-Za-z])[\w.\-]*/g)]
    .map((m) => m[0].replace(/[.,;:!?'"]+$|['’]s$/, ""))
  // A name that is also a word ("Cursor", a shouted "NEVER") is no use here: it cannot be told from the word.
  return found.filter((w) => w.length >= 3 && w.length <= 40 && !COMMON.has(norm(w)) && !/^\d+$/.test(w) && !/^https?:/i.test(w) && !(/^[A-Z]?[a-z'-]+$|^[A-Z-]+$/.test(w) && ordinary(w)))
}

/** A name said twice and heard two ways is made one: written the way it was heard most, word for word. */
function sameName(text: string, terms: string[]): string {
  const groups = new Map<string, string[]>()
  for (const word of rareWords(text)) if (/^[A-Z][a-z]{3,}$/.test(word) && sound(word).length >= 3) groups.set(sound(word), [...(groups.get(sound(word)) ?? []), word])
  let out = text
  for (const group of groups.values()) {
    const count = new Map<string, number>()
    for (const w of group) count.set(w, (count.get(w) ?? 0) + 1)
    const [first, ...rest] = [...count.entries()].sort((a, b) => b[1] - a[1]).map(([w]) => w)
    if (!first || terms.some((t) => alike(first, t))) continue
    // The same name heard without its capital ("ztan" beside "Zustan") counts too, if it is no word of its own.
    rest.push(...new Set([...out.matchAll(/(?<![\w./\\-])[a-z]{4,}(?![\w/\\-]|\.\w)/g)].map((m) => m[0]).filter((w) => sound(w) === sound(first) && !ordinary(w))))
    for (const w of rest) if (1 - lev(norm(w), norm(first)) / Math.max(w.length, first.length) >= 0.6) out = out.replace(new RegExp("(?<![\\w./\\\\-])" + w + "(?![\\w/\\\\-]|\\.\\w|:/)", "g"), first)
  }
  return out
}

/**
 * Words the conversation and the project make likely: rare words of the recent messages (newest first) and the
 * project's file names. Capped, so a long conversation cannot make tidying slow.
 */
export function contextTerms(texts: string[], files: string[] = [], cap = 400): string[] {
  const seen = new Set<string>()
  const out: string[] = []
  const add = (w: string) => { const k = norm(w); if (k.length >= 3 && !seen.has(k) && out.length < cap) { seen.add(k); out.push(w) } }
  for (const text of texts) for (const w of rareWords(text)) add(w)
  for (const file of files) { const name = file.split(/[\\/]/).pop() ?? ""; if (/[A-Za-z]{3}/.test(name) && name.includes(".")) add(name) }
  return out
}

/** What people stammer on: the small words a sentence starts and turns on. Never "had had", "that that", "very very", "no no". */
const STAMMER = new Set(("a an the i i'm i'll we we're you he she they it it's to in on of for with and or but if can could should would will " +
  "my your our this these is are was let's when how what where there's do does").split(" "))
/** Filler and stammered repeats - the speech model keeps some of both. Everything else is left exactly as it was. */
export function dropFiller(text: string): string {
  // The filler takes a comma with it on one side only: "can you, uh, check" is "can you check". Not "uh-oh".
  let t = text.replace(/,?(?:^|(?<=\s)|\s)(?:um+|uh+|erm|hmm+)(?![\w'-])[,.]?/gi, "").replace(/^(?:so|well),? like,?\s+(?=\w)/i, "").replace(/(?<=\w), like, (?=\w)/gi, " ")
  // "we should we should", "the the" - but not "to to do" ("to todo"), where the repeat is meant.
  t = t.replace(/(?<![\w'-])([A-Za-z']+)((?:\s+[A-Za-z']+)?)\s+\1\2(?![\w'-])(?!\s+do\b)/gi, (all, a: string, b: string) => STAMMER.has(a.toLowerCase()) && (b || !/^(?:is|do|does|was|that)$/i.test(a)) ? a + b : all)
  t = t.replace(/\s+([,.?!]+)(?=\s|$)/g, "$1").replace(/^\s*[,.]+\s+/, "").replace(/[ \t]{2,}/g, " ").trim()
  // A capital where the filler that had it is gone.
  return t && t !== text.trim() && /^[a-z]/.test(t) && /^[A-Z]/.test(text.trim()) ? t.charAt(0).toUpperCase() + t.slice(1) : t
}

/** Acronyms of this trade, and nothing that is also a word. The speech model writes them as it pleases. */
const ACRONYMS = new Map(("CPU GPU API JSON HTML CSS HTTP HTTPS URL USB SSD SQL PDF LLM VRAM CUDA DNS SSH TTS STT MCP YAML XML CSV PNG UX UI PR " +
  "CPUs GPUs APIs URLs LLMs PDFs PRs").split(" ").map((a) => [a.toLowerCase(), a]))
export const acronyms = (text: string) => text
  // Not inside a path, a file name, an address or a longer identifier ("api.ts", "/api", "my-api").
  .replace(/(?<![\w./\\@#-])[A-Za-z]{2,5}(?![\w/\\@-]|\.\w|:\/)/g, (word) => ACRONYMS.get(word.toLowerCase()) ?? word)
  // "ram" is also a verb and a sheep: memory only after or before a word that says so.
  .replace(/\b((?:of|more|less|much|enough|free) )ram\b/gi, "$1RAM")
  .replace(/\bram(?= (?:usage|use|sticks?)\b)/gi, "RAM")

/** The comma after an opening word, where the next word leaves no other reading ("However the", never "However you"). */
export const openingCommas = (text: string) => text
  .replace(/(^|[.?!]\s+)(However|Therefore|Meanwhile|Otherwise|Unfortunately|Fortunately|Anyways?|By the way|For example|In other words|As a result) (?=(?:the|it|it's|this|there|there's)\b)/g, "$1$2, ")

/** Words a sentence ends on rarely enough that a pause after one was only a pause. */
const DANGLING = /(?:^|\s)(?:a|an|the|and|or|but|my|your|our|their|his|if|because|than|of|to|from|with|for|into|can|could|should|would|will|be|is|are|was|were|very|really)[.]$/i
/**
 * Stretches heard between pauses, put together. The speech model ends each with a full stop, so a pause for thought
 * read as an end ("can be. Easily used"); where the words say the sentence goes on, the stop goes and so does the
 * capital it caused - on an ordinary word, never on a name.
 */
export function joinStretches(parts: string[]): string {
  let out = ""
  for (const part of parts.map((p) => p.trim()).filter(Boolean)) {
    if (out && DANGLING.test(out)) {
      const first = part.match(/^[A-Z][a-z']*/)?.[0] ?? ""
      const plain = first && first !== "I" && !first.startsWith("I'") && (ordinary(first) || COMMON.has(first.toLowerCase()) || /ly$/.test(first))
      out = out.slice(0, -1) + " " + (plain ? part[0]!.toLowerCase() + part.slice(1) : part)
    } else out += (out ? " " : "") + part
  }
  return out
}

/**
 * What the speech model heard, tidied: filler out, names spelled as your own words (`own`) write them and then as the
 * conversation does, one spelling per name, acronyms in capitals, mistakes
 * with one right answer put right (grammar.ts), and the commas there is no doubt about.
 */
export function tidyDictation(heard: string, terms: string[] = [], own: string[] = []): string {
  // Your words win over the conversation's: one of those that sounds like yours is not let near it.
  const sounds = own.map(sound)
  const others = own.length ? terms.filter((t) => { const s = sound(t); return !sounds.some((o) => s === o || (s[0] === o[0] && Math.min(s.length, o.length) >= 3 && lev(s, o) <= 1)) }) : terms
  const named = respell(respell(heard, own, { own: true }), others, { keep: own })
  const tidied = openingCommas(acronyms(fixGrammar(dropFiller(sameName(named, [...own, ...others])))))
  // An acronym you wrote another way stays your way.
  const yours = own.filter((o) => ACRONYMS.has(o.toLowerCase()))
  return yours.length ? respell(tidied, yours, { own: true }) : tidied
}

// ---------------------------------------------------------------- the guard
// Grammarly's published method (GECToR, "tag, not rewrite") has a model propose small edits rather than write the
// text anew. Here any model's output is compared word by word with what was said, and an edit is kept only if it
// can be explained; anything else goes back to what was said - so "LamaCP" never becomes "TensorFlow".
const CUE = /^(no|nope|actually|sorry|wait|mean|scratch|correct|instead|rather|change|paragraph|line)$/
const FILLERS = new Set(["um", "umm", "uh", "uhh", "u", "er", "erm", "hmm", "like", "so", "well"])
/** Small words grammar swaps among ("to see that you" -> "to see if you"); never a word that carries the meaning. */
const GRAMMAR = new Set(("a an the this that these those if whether which who whom whose what to of in on at by for with from about as into " +
  "than then and or but so is are was were be been being am do does did has have had will would can could should may might must it its " +
  "i me my we us our you your he him his she her they them their there here not").split(" "))
const DIGITS: Record<string, string> = { zero: "0", one: "1", two: "2", three: "3", four: "4", five: "5", six: "6", seven: "7", eight: "8", nine: "9", ten: "10",
  eleven: "11", twelve: "12", fifteen: "15", twenty: "20", thirty: "30", forty: "40", fifty: "50", sixty: "60", hundred: "100" }
type Tok = { raw: string; key: string }
const toks = (s: string): Tok[] => s.replace(/\n{2,}/g, " ¶ ").split(/\s+/).filter(Boolean)
  .map((raw) => ({ raw, key: raw === "¶" ? "¶" : raw.toLowerCase().replace(/[^\p{L}\p{N}]/gu, "") })).filter((t) => t.key)

function align(a: Tok[], b: Tok[]) {
  const d = Array.from({ length: a.length + 1 }, (_, i) => Array.from({ length: b.length + 1 }, (_, j) => (i === 0 ? j : j === 0 ? i : 0)))
  for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++)
    d[i]![j] = Math.min(d[i - 1]![j]! + 1, d[i]![j - 1]! + 1, d[i - 1]![j - 1]! + (a[i - 1]!.key === b[j - 1]!.key ? 0 : 1))
  const ops: { t: "eq" | "del" | "ins" | "sub"; i: number; j: number }[] = []
  let i = a.length, j = b.length
  while (i > 0 || j > 0) {
    if (i > 0 && j > 0 && a[i - 1]!.key === b[j - 1]!.key && d[i]![j] === d[i - 1]![j - 1]) ops.push({ t: "eq", i: --i, j: --j })
    else if (i > 0 && j > 0 && d[i]![j] === d[i - 1]![j - 1]! + 1) ops.push({ t: "sub", i: --i, j: --j })
    else if (i > 0 && d[i]![j] === d[i - 1]![j]! + 1) ops.push({ t: "del", i: --i, j })
    else ops.push({ t: "ins", i, j: --j })
  }
  return ops.reverse()
}

/**
 * `proposed` (a model's cleanup of `said`), keeping only edits that can be explained:
 *  - words removed near a take-back or command ("no", "actually", "I mean", "scratch that"), or filler and stammer;
 *  - a word that was said somewhere, sounds like the one it replaces, is a number written out, or is one of `terms`
 *    (the conversation's own spelling) on a looser match;
 *  - a small grammar word swapped for another ("that" -> "if"), never one that carries meaning.
 * Every other edit is undone, back to what was said.
 */
export function guard(said: string, proposed: string, terms: string[] = []): string {
  const a = toks(said), b = toks(proposed)
  const saidKeys = new Set(a.map((t) => t.key))
  const termKeys = new Set(terms.flatMap((t) => forms(t).map(norm)))
  const soundsLike = (word: string, span: Tok[], least = 0.75) => {
    for (let s = 0; s < span.length; s++) for (let e = s + 1; e <= Math.min(span.length, s + 3); e++) {
      const joined = span.slice(s, e).map((t) => t.raw).join(" ")
      const c = norm(joined), w = norm(word)
      if (!c || !w) continue
      const score = 1 - lev(c, w) / Math.max(c.length, w.length)
      if (score >= least || (alike(joined, word) && score >= 0.4)) return true
    }
    return false
  }
  const out: string[] = []
  // The last word both agree on, as written in the proposal: if the edit after it is undone, it is written as said
  // instead, or a full stop the model put before what it cut would stay ("720p. and keep the audio").
  let agreed: { at: number; said: string } | undefined
  let hunk: ReturnType<typeof align> = []
  const flush = () => {
    if (!hunk.length) return
    const added = hunk.filter((o) => o.t !== "del").map((o) => b[o.j]!)
    const gone = hunk.filter((o) => o.t !== "ins").map((o) => o.i)
    const goneWords = gone.map((i) => a[i]!)
    const start = gone.length ? gone[0]! : hunk[0]!.i
    const cued = a.slice(Math.max(0, start - 2), start + gone.length + 3).some((t) => CUE.test(t.key))
    const filler = gone.every((i) => FILLERS.has(a[i]!.key) || a[i - 1]?.key === a[i]!.key || a[i + 1]?.key === a[i]!.key)
    const grammar = added.length <= 2 && gone.length <= 2 && [...added, ...goneWords].every((t) => GRAMMAR.has(t.key))
    const explained = (t: Tok) => t.key === "¶" || saidKeys.has(t.key) || goneWords.some((g) => DIGITS[g.key] === t.key) ||
      soundsLike(t.raw, goneWords) || (termKeys.has(t.key) && soundsLike(t.raw, goneWords, 0.5))
    // Several words heard as one name ("seed ants" -> "Seedance"): what went, taken together, sounds like what came.
    const whole = (ts: Tok[]) => ts.map((t) => t.raw).join(" ")
    const merged = added.length > 0 && goneWords.length > 0 && (alike(whole(goneWords), whole(added)) ||
      1 - lev(norm(whole(goneWords)), norm(whole(added))) / Math.max(norm(whole(goneWords)).length, norm(whole(added)).length) >= 0.7)
    const keep = grammar || (added.every(explained) && (gone.length <= added.length || cued || filler || merged))
    if (!keep && agreed && agreed.at === out.length - 1) out[agreed.at] = agreed.said
    out.push(...(keep ? added : goneWords).map((t) => t.raw))
    hunk = []
  }
  for (const op of align(a, b)) {
    if (op.t === "eq") { flush(); out.push(b[op.j]!.raw); agreed = { at: out.length - 1, said: a[op.i]!.raw } } else hunk.push(op)
  }
  flush()
  return out.join(" ").replace(/ ?¶ ?/g, "\n\n").replace(/\s+([,.?!;:])/g, "$1")
}

/** The recent conversation as text, newest first, for `contextTerms`: what was said lately is what is likely now. */
export function recentText(messages: { role: string; content: unknown }[], limit = 40, chars = 30_000): string[] {
  const out: string[] = []
  let total = 0
  for (const message of [...messages].reverse()) {
    if (message.role === "system" || typeof message.content !== "string" || !message.content.trim()) continue
    out.push(message.content.slice(0, 8000))
    total += Math.min(8000, message.content.length)
    if (out.length >= limit || total >= chars) break
  }
  return out
}

/**
 * Where speech pauses, as sample offsets: live text turns each stretch that ends in a pause into text once and keeps
 * it, and redoes only the stretch still open - so a long dictation costs about what a short one does per second,
 * instead of more and more. A pause is at least `pause` seconds quieter than the speech around it (judged against the
 * room's own noise, the quietest fifth of the audio); a stretch with no pause is cut anyway at `longest` seconds, at
 * its quietest moment. app.js does the same in the page (liveCuts), and the two are kept alike.
 */
export function pauseSplits(pcm: Int16Array | Float32Array, rate: number, options: { pause?: number; longest?: number; least?: number } = {}): number[] {
  const frame = Math.round(rate * 0.02)
  const scale = pcm instanceof Int16Array ? 1 / 32768 : 1
  const levels: number[] = []
  for (let at = 0; at + frame <= pcm.length; at += frame) {
    let sum = 0
    for (let i = at; i < at + frame; i++) { const x = pcm[i]! * scale; sum += x * x }
    levels.push(Math.sqrt(sum / frame))
  }
  if (!levels.length) return []
  const floor = [...levels].sort((a, b) => a - b)[Math.floor(levels.length * 0.2)]!
  const quiet = Math.max(0.004, floor * 2.5)
  const pauseFrames = Math.round((options.pause ?? 0.4) / 0.02)
  const longestFrames = Math.round((options.longest ?? 20) / 0.02)
  const leastFrames = Math.round((options.least ?? 1) / 0.02)
  const cuts: number[] = []
  let start = 0, run = 0, voiced = 0
  for (let f = 0; f < levels.length; f++) {
    if (levels[f]! < quiet) run++
    else { run = 0; voiced++ }
    if (run >= pauseFrames && voiced > 10 && f - start >= leastFrames) {
      const cut = f - Math.floor(run / 2)
      cuts.push(cut * frame); start = cut; run = 0; voiced = 0
    } else if (f - start >= longestFrames) {
      let best = start + leastFrames
      for (let g = best; g <= f; g++) if (levels[g]! < levels[best]!) best = g
      cuts.push(best * frame); start = best; run = 0; voiced = 0
    }
  }
  return cuts
}
