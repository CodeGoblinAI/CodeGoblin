/**
 * Grammar for dictation, in well under a millisecond and with no model: only mistakes with one right answer.
 *
 * Each rule here is wrong English whatever the sentence around it means ("didn't worked", "a hour", "should of").
 * Anything that depends on meaning is left as it was said - a wrong change is worse than a missed one, and
 * test/voice-eval/tidy-fuzz.ts holds these to thousands of correct sentences. Commas, which do need the sentence
 * understood, are `addCommas`: a small model proposes them (voice.ts `punctuate`) and only the ones a rule can
 * explain are taken.
 */
import { ordinary } from "./ordinary-words"

/** The same capital as the word it replaces. */
const like = (was: string, now: string) => (/^[A-Z]/.test(was) ? now[0]!.toUpperCase() + now.slice(1) : now)
/** Start of a sentence, or of a clause after a word that can only join clauses. */
const CLAUSE = "(^|[.?!]\\s+|[,;]\\s+(?:and|but|so|because)\\s+)"

/** Sounds like a vowel (an hour, an SSD) or not (a user, a European), where the spelling would mislead; else by the letter. */
const VOWEL = /^(?:hour|honest|honou?r|heir)/i
const CONSONANT = /^(?:uni(?!n|m)|us(?:e|u|ab|ag)|util|uk\b|uri|ur[ae]|ubi|eu|ewe|u(?:rl|uid|tf|sb)|one\b|once|one-|ou?ija|u\b|ufo|utop)/i
function article(a: string, gap: string, word: string): string | undefined {
  // Letters said one by one, and digits, go by how they are said; names and code are left alone.
  // And "a" before a small word is not the article: it is a name ("if a is negative"), or the sentence broke off.
  if (word.length < 3 || /^(?:and|are|its?|any|all|if|is|as|of|or|on|in|am|an|at)$/i.test(word) || word.split("-")[0]!.length < 3) return undefined
  if (!/^[a-z][a-z'-]*$/i.test(word) || /[a-z][A-Z]/.test(word) || /^[A-Z]{2,}/.test(word) || !ordinary(word)) return undefined
  const vowel = VOWEL.test(word) || (/^[aeiou]/i.test(word) && !CONSONANT.test(word))
  // "an npm package": letters said one by one, whatever their case, have no vowel to go by.
  if (!vowel && !/[aeiou]/i.test(word.slice(0, 4))) return undefined
  const now = vowel ? "an" : "a"
  return a.toLowerCase() === now ? undefined : like(a, now) + gap + word
}

/** Verbs whose past is not their participle, for "has went", "I have took". */
const PARTICIPLE: Record<string, string> = { went: "gone", broke: "broken", wrote: "written", took: "taken", gave: "given", saw: "seen", ate: "eaten", drove: "driven", spoke: "spoken", chose: "chosen", forgot: "forgotten", began: "begun", knew: "known" }
/** Past forms after "did", back to the plain verb. */
const PLAIN: Record<string, string> = { went: "go", broke: "break", wrote: "write", took: "take", gave: "give", saw: "see", ate: "eat", drove: "drive", spoke: "speak", chose: "choose", forgot: "forget", began: "begin", knew: "know", came: "come", ran: "run", made: "make", did: "do", had: "have", got: "get", said: "say", told: "tell", kept: "keep", sent: "send", built: "build", lost: "lose", thought: "think" }
/** Words ending in -ed that are the plain verb themselves. */
const ED_BASE = /^(?:need|feed|seed|speed|bleed|breed|heed|weed|embed|shed|wed|shred|proceed|exceed|succeed|bed|red|led|fed|sped|bred|fled|sled|indeed|hundred|kindred|naked|sacred|wicked|rugged|ragged|beloved|aged|learned|blessed)$/i
/** Only verbs on these lists are turned back: guessing whether an e was dropped is how "hoped" becomes "hop". */
/** work, worked */
const ADDS_ED = new Set((
  "access add address allow answer appear ask assign attend back bless block borrow boss bow box brush burn call check chew clean clear click commit " +
  "consider contain count cover crash cross delay deliver depend design destroy discover discuss display down download dress earn edit employ end enjoy " +
  "enter exit explain export express extend fail fetch fill filter finish fix float focus follow gain guess hand happen hear heat help import impress " +
  "install intend join kick kill kiss land launch learn limit link listen load lock look mark mask match matter mean mention miss mix obey offer open " +
  "order own pack paint part pass pick play point possess press pretend print process publish pull push reach record refresh relax reload remain remember " +
  "render repeat report respond restart return review risk roll rush search seat seem show sign slow smash smell sort sound spell stack start stay " +
  "swallow switch talk task tax test toss touch track train treat trigger turn unload upload vanish view visit wait walk want warn wash watch wax wish " +
  "wonder work"
).split(" "))
/** use, used */
const ENDS_IN_E = new Set((
  "achieve activate admire advise agree analyze animate apologize approve arrange arrive assemble assure bake believe browse calculate capture care cause " +
  "change charge chase close collapse combine compare compete compile complete compose configure confuse cope create cycle damage dare decide decline " +
  "decode decrease define delete describe deserve determine disable dispose divide double downgrade duplicate enable encode engage ensure erase escape " +
  "examine exclude excuse exercise expire explode explore expose fade feature figure fire force generate handle hike hire hope ignore imagine improve " +
  "include increase inquire inspire introduce invite involve joke judge like live love manage maximize measure memorize merge minimize move name note " +
  "notice observe operate oppose optimize organize outline parse paste pause place prepare produce profile promise propose prove provide provoke purchase " +
  "quote raise realise realize receive recognize recycle reduce refine refuse release remove rename replace require resemble resize restore retire rotate " +
  "rule save scale scare schedule scrape secure separate serve settle share simulate size smoke solve stare store style subscribe suppose swipe toggle " +
  "trace trade transcribe translate trouble type update upgrade use validate vote wipe"
).split(" "))
/** stop, stopped */
const DOUBLES = new Set((
  "admit ban beg bug chat chop clip club commit control crop debug dot drag drop fit flag flip grab grip hop hug knit knot log map nap occur pat permit " +
  "pin plan plot plug pop prefer refer rip rub scan scrap scrub ship skip slap snap spin spot stop strip stub submit swap tag tap tip trim trot win wrap " +
  "zip"
).split(" "))

function afterDid(word: string): string | undefined {
  const w = word.toLowerCase()
  if (PLAIN[w]) return PLAIN[w]
  if (!w.endsWith("ed") || ED_BASE.test(w)) return undefined
  const stem = w.slice(0, -2)
  if (ADDS_ED.has(stem)) return stem
  if (ENDS_IN_E.has(stem + "e")) return stem + "e"
  if (/(.)\1$/.test(stem) && DOUBLES.has(stem.slice(0, -1))) return stem.slice(0, -1)
  if (stem.endsWith("i") && /^(?:try|copy|apply|reply|carry|worry|hurry|marry|study|deny|rely|verify|modify|notify|specify|identify|clarify)$/.test(stem.slice(0, -1) + "y")) return stem.slice(0, -1) + "y"
  return undefined
}

// ---------------------------------------------------------------- agreement
// "The buttons is". LanguageTool, the open checker with the most of these rules, holds them to where a clause starts
// and ships the wider ones switched off; that is what is done here: after the start, every noun could be something else's.
/** Third person back to the plain verb: works, fixes, tries. */
const S_PLAIN: Record<string, string> = { has: "have", does: "do", goes: "go", gets: "get", makes: "make", takes: "take", runs: "run", comes: "come", says: "say", thinks: "think", knows: "know", sees: "see", needs: "need", keeps: "keep", feels: "feel", finds: "find", gives: "give", leaves: "leave", sends: "send", shuts: "shut", starts: "start", writes: "write", reads: "read", breaks: "break", builds: "build", loses: "lose", holds: "hold", becomes: "become", speaks: "speak", understands: "understand", wins: "win", sits: "sit" }
function plainVerb(word: string): string | undefined {
  const w = word.toLowerCase()
  if (S_PLAIN[w]) return S_PLAIN[w]
  if (!w.endsWith("s") || w.endsWith("ss")) return undefined
  const known = (stem: string) => ADDS_ED.has(stem) || ENDS_IN_E.has(stem) || DOUBLES.has(stem)
  if (known(w.slice(0, -1))) return w.slice(0, -1)
  if (w.endsWith("es") && /(?:s|x|z|ch|sh|o)$/.test(w.slice(0, -2)) && known(w.slice(0, -2))) return w.slice(0, -2)
  if (w.endsWith("ies") && /^(?:try|copy|apply|reply|carry|worry|hurry|marry|study|deny|rely|verify|modify|notify|specify|identify|clarify)$/.test(w.slice(0, -3) + "y")) return w.slice(0, -3) + "y"
  return undefined
}
/** Nouns in -s that are one thing, or that are counted as one ("the two weeks is free"). */
const ONE_THING = /^(?:news|series|means|lens|gas|bus|yes|maths?|works|species|headquarters|crossroads|chaos|corps|always|perhaps|sometimes|besides|towards|this|us|as|is|was|has|its|his|hers|ours|yours|theirs|days?|weeks?|months?|years?|hours?|minutes?|seconds?|moments?|dollars|cents|bucks|miles|inches|feet|meters|pounds|times|percents?|gigs?|gigabytes|megabytes|lots|pros|cons|odds|sales|less|plus|thus|alias|canvas|bias|atlas|texas|kansas|dallas|paris)$/
/** A plural and nothing else: lower case, its singular an ordinary word. */
function plural(word: string): boolean {
  if (!/^[a-z]{4,}$/.test(word) || ONE_THING.test(word) || !/s$/.test(word) || /(?:ss|us|is|ics|ous)$/.test(word) || !ordinary(word)) return false
  return ordinary(word.slice(0, -1)) || (word.endsWith("es") && ordinary(word.slice(0, -2))) || (word.endsWith("ies") && ordinary(word.slice(0, -3) + "y"))
}
const MANY: Record<string, string> = { is: "are", was: "were", has: "have", "isn't": "aren't", "wasn't": "weren't", "hasn't": "haven't", "doesn't": "don't" }
const VERB_ONE = "(is|was|has|isn't|wasn't|hasn't|doesn't)"
/** Words that can only describe the noun after them, so that noun is still the subject ("the model Rust uses is" is not). */
const ADJECTIVE = "(?:new|old|same|other|only|main|two|three|four|five|first|last|small|big|large|little|local|current|missing|extra|wrong|right|left|top|bottom|red|green|blue|gray|grey|black|white|different|recent|previous|next|long|short|empty|broken|hidden|existing|failing|unread|free|smaller|bigger|older|newer)"
const SUBJECT_START = "((?:^|[.?!]\\s+|[,;]\\s+)(?:(?:and|but|so|because|then)\\s+)?|\\b(?:if|when|because|since|while|although|unless|until|whether|but)\\s+|\\bI (?:think|thought|guess|believe|hope|mean)(?: that)?\\s+)"
const PLURAL_SUBJECT = new RegExp(SUBJECT_START + "((?:the|these|those|my|our|your|their|his|all the|all of the|some of the|both) (?:" + ADJECTIVE + " )?)([a-z]+) " + VERB_ONE + "(?=\\s+[a-z])", "gi")
const PRONOUN = "I|you|he|she|it|we|they"

function agreement(text: string): string {
  return text
    // The buttons is, if the files was
    .replace(PLURAL_SUBJECT, (all, lead: string, before: string, noun: string, verb: string) => (plural(noun) && MANY[verb.toLowerCase()] && verb === verb.toLowerCase() ? lead + before + noun + " " + MANY[verb] : all))
    // They has, we isn't
    .replace(new RegExp(CLAUSE + "(we|they|you) (is|has|isn't|hasn't|doesn't|wasn't)(?=\\s+[a-z])", "gi"), (all, lead: string, who: string, verb: string) => (MANY[verb] ? lead + who + " " + MANY[verb] : all))
    // People is, people doesn't
    .replace(new RegExp("((?:^|[.?!]\\s+)|\\b(?:if|when|because|but|and) )(people) " + VERB_ONE + "(?=\\s+[a-z])", "gi"), (all, lead: string, who: string, verb: string) => (MANY[verb] ? lead + who + " " + MANY[verb] : all))
    // Is there any issues, there is two files
    .replace(/(^|[.?!]\s+)(Is|Was|Isn't) there ((?:any|many|some) )([a-z]+)(?=[\s,.?!])/g, (all, lead: string, verb: string, some: string, noun: string) => (plural(noun) ? lead + ({ Is: "Are", Was: "Were", "Isn't": "Aren't" } as Record<string, string>)[verb] + " there " + some + noun : all))
    .replace(/(^|[.?!]\s+)(There) (is|was) ((?:two|three|four|five|six|seven|eight|nine|ten|a few|some|too many|so many) )([a-z]+)(?=[\s,.?!])/g, (all, lead: string, there: string, verb: string, some: string, noun: string) => (plural(noun) ? lead + there + " " + MANY[verb] + " " + some + noun : all))
    // does it works, it doesn't works, it should works
    .replace(new RegExp("\\b((?:do|does|did)(?:n't| not)?(?: (?:" + PRONOUN + "))|(?:do|does|did)(?:n't| not)|(?:" + PRONOUN + ") (?:should|would|could|must|can|will|might)(?:n't| not)?|(?:" + PRONOUN + ") (?:can't|won't))( )([a-z]+)\\b(?!['-])(?=\\s|[.,?!]|$)", "gi"), (all, aux: string, gap: string, verb: string) => {
      const now = verb === verb.toLowerCase() ? plainVerb(verb) : undefined
      return now ? aux + gap + now : all
    })
}

const DAY = /\b(monday|tuesday|wednesday|thursday|friday|saturday|sunday|january|february|september|october|november|december)(?=s?\b)/g
/** Names everyone writes one way, that are no other word. */
const NAMES = new Map("GitHub GitLab JavaScript TypeScript YouTube Linux Ubuntu macOS iPhone PowerShell PostgreSQL MySQL SQLite OpenAI ChatGPT DeepSeek Kubernetes".split(" ").map((n) => [n.toLowerCase(), n]))

export function fixGrammar(text: string): string {
  if (!/[a-z]/i.test(text)) return text
  return agreement(text)
    // a hour, an button
    .replace(/(?<![\w'./\\-])(an?)(\s+)([A-Za-z][\w'-]*)(?![\w/\\]|\.\w)/gi, (all, a: string, gap: string, word: string, at: number, whole: string) =>
      // A capital A in the middle of a sentence is a letter, not the article.
      /^A/.test(a) && !/(?:^|[.?!:]\s+|["'(\u201c])$/.test(whole.slice(0, at)) ? all : article(a, gap, word) ?? all)
    // should of, would of (never "of course")
    .replace(/\b(should|would|could|must|might)(n't)? of(?=\s+(?!course\b)[a-z])/gi, (_, m: string, not: string | undefined) => m + (not ?? "") + " have")
    .replace(/\balot\b(?= of\b|[.,?!]|$)/gi, (w) => like(w, "a lot"))
    // didn't worked, did you fixed
    .replace(/\b(did(?:n't| not)?|(?:do|does)(?:n't| not))((?:\s+(?:I|you|he|she|it|we|they))?)(\s+)([a-z]+)\b(?!['-])/gi, (all, aux: string, who: string, gap: string, verb: string) => {
      if (/^did$/i.test(aux) && !who) return all
      const now = afterDid(verb)
      return now ? aux + who + gap + now : all
    })
    // he don't, it don't
    .replace(/\b(he|she|it) don't\b(?! (?:you|i|we|they)\b)/gi, (_, who: string) => who + " doesn't")
    .replace(new RegExp(CLAUSE + "(he|she|it) (have|do|are|were)(?= (?!n't)[a-z])", "gi"), (all, lead: string, who: string, verb: string) => (/^were$/i.test(verb) ? all : lead + who + " " + ({ have: "has", do: "does", are: "is" } as Record<string, string>)[verb.toLowerCase()]))
    .replace(new RegExp(CLAUSE + "(we|they|you) was\\b", "gi"), (_, lead: string, who: string) => lead + who + " were")
    .replace(/(^|[.?!]\s+)I (has|is|seen)(?=\s)/g, (_, lead: string, verb: string) => lead + "I " + ({ has: "have", is: "am", seen: "saw" } as Record<string, string>)[verb])
    // has went, I have took
    .replace(new RegExp(CLAUSE + "((?:I|we|you|they) have|I've|(?:he|she|it) has) (" + Object.keys(PARTICIPLE).join("|") + ")\\b", "gi"), (_, lead: string, who: string, verb: string) => lead + who + " " + PARTICIPLE[verb.toLowerCase()])
    .replace(/(^|[.?!]\s+)I am agree\b/g, "$1I agree")
    .replace(/\bmore (better|worse|easier|faster|slower|bigger|smaller|cheaper|stronger|simpler)\b/gi, (_, adj: string) => adj)
    .replace(/\brather then\b/gi, "rather than")
    .replace(/\b(faster|slower|better|worse|bigger|smaller|larger|higher|lower|easier|harder|cheaper|longer|shorter) then (?=(?:before|expected|usual|ever)\b)/gi, "$1 than ")
    // their is, your going to, its not
    .replace(/(^|[.?!]\s+)Their (is|are|was|were)\b/g, "$1There $2")
    .replace(/(^|[.?!]\s+)There is (many|several|multiple)(?= [a-z]+s\b)/g, "$1There are $2")
    .replace(/(^|[.?!]\s+)Your (going to|gonna|welcome to|supposed to)\b/g, "$1You're $2")
    .replace(/(^|[.?!]\s+)Its (not|been|a|an|the|too)\b(?![-'])/g, "$1It's $2")
    .replace(/\b((?:does|do|did|will|would|should|could|can)(?:n't| not)) effect(?= (?:the|my|your|our|this|that|it|anything|how)\b)/gi, "$1 affect")
    .replace(/\bto loose (?=(?:the|my|your|our|some|any|it)\b)/gi, "to lose ")
    .replace(/\blet me no (?=(?:when|if|how|what|where|why|who)\b)/gi, (all) => all.slice(0, -3) + "know ")
    // i, monday, github
    .replace(/(?<=^|\s)i(?=$|[\s,?!]|'(?:m|ve|ll|d)\b)/g, "I")
    .replace(DAY, (day) => day[0]!.toUpperCase() + day.slice(1))
    .replace(/(?<![\w./\\@:-])[A-Za-z]{5,10}(?![\w/\\@:-]|\.\w)/g, (word) => NAMES.get(word.toLowerCase()) ?? word)
}

// ---------------------------------------------------------------- commas
/** Words that open a sentence and are set off whole: "Hopefully, this…". */
const ONE = /^(?:hopefully|basically|honestly|actually|personally|unfortunately|fortunately|luckily|sadly|obviously|apparently|eventually|finally|meanwhile|otherwise|therefore|anyways?|also|yes|yeah|yep|no|nope|okay|ok|well|first|second|third|lastly|initially|originally|overall|usually|sometimes|lately|recently|currently|yesterday|today|tomorrow|now|then|before|after|later)$/i
/** Phrases that open one: "To be honest, …". */
const PHRASE = /^(?:to be|in (?:general|fact|short|theory|practice|my|other|this|that|the|addition|case)|for (?:example|instance|now|me|this|that|some)|as (?:a|of|for|far|soon|long|usual|you|we|i)|at (?:this|that|the|first|least)|by the|on the|of course|because of|after (?:that|the|this|a|we|you|i|it)|before (?:that|the|this|we|you|i|it)|with (?:that|this)|without (?:that|this))\b/i
/** Words that open a clause the rest hangs on: "If it fails, …". */
const SUBORDINATE = /^(?:if|when|whenever|once|while|since|although|though|unless|until|because|after|before|as|wherever|even|given|assuming)$/i

type Word = { raw: string; mark: string; key: string }
const split = (s: string): Word[] => s.split(/\s+/).filter(Boolean).map((t) => {
  const mark = t.match(/[,.?!;:]+$/)?.[0] ?? ""
  return { raw: t.slice(0, t.length - mark.length), mark, key: t.toLowerCase().replace(/[^\p{L}\p{N}]/gu, "") }
})
const SUBJECT = /^(?:i|we|you|he|she|it|they|the|this|that|there|these|those|my|our|your|i'm|it's|we're|that's|there's|let's)$/i

/** Whether a sentence could be missing a comma a rule can explain; only those are worth asking the model about. */
export function mayNeedComma(sentence: string): boolean {
  const words = split(sentence)
  if (words.length < 4 || words.length > 80) return false
  const first = words[0]!.raw
  const opens = ONE.test(first) || SUBORDINATE.test(first) || PHRASE.test(sentence)
  if (opens && !words.slice(0, 10).some((w, i) => i < words.length - 1 && w.mark)) return true
  return words.some((w, i) => i >= 3 && i < words.length - 2 && /^but$/i.test(w.raw) && !words[i - 1]!.mark && SUBJECT.test(words[i + 1]!.raw))
}

/**
 * `sentence` with the commas of `tagged` (the punctuation model's version of the same words) that a rule explains: one
 * after an opening word, phrase or clause, and one before "but" and a new subject. Nothing else of the model's is
 * taken, and no word can change.
 */
export function addCommas(sentence: string, tagged: string): string {
  const words = split(sentence), model = split(tagged)
  if (words.length !== model.length || words.some((w, i) => w.key !== model[i]!.key)) return sentence
  const put = new Set<number>()
  const first = words[0]!.raw
  const at = model.findIndex((w) => w.mark === ",")
  const left = words.length - 1 - at
  if (at >= 0 && at <= 9 && left >= 2 && !words.slice(0, Math.min(10, words.length - 1)).some((w) => w.mark)) {
    const ok = at === 0 ? ONE.test(first)
      // Not inside "1 PM" or a list ("if it fails, restart, the server" takes the first only).
      : (SUBORDINATE.test(first) || PHRASE.test(sentence)) && !/^(?:and|or|am|pm)$/i.test(words[at + 1]!.raw) && !/^\d+$/.test(words[at]!.raw)
    if (ok) put.add(at)
  }
  words.forEach((w, i) => { if (i >= 3 && i < words.length - 2 && /^but$/i.test(w.raw) && !words[i - 1]!.mark && model[i - 1]!.mark === "," && SUBJECT.test(words[i + 1]!.raw)) put.add(i - 1) })
  if (!put.size) return sentence
  let n = -1
  return sentence.replace(/\S+/g, (token) => { n++; return put.has(n) ? token + "," : token })
}

/** The bare words of a sentence, as the punctuation model takes them. */
export const bareWords = (sentence: string) => sentence.replace(/[,.?!;:]+(?=\s|$)/g, "").toLowerCase()

/** A text's missing commas put in, sentence by sentence; `tag` is the punctuation model. A failure leaves the text as it was. */
export async function withCommas(text: string, tag: (words: string) => Promise<string>): Promise<string> {
  const pieces = text.split(/((?<=[.?!])\s+(?=[A-Z0-9"']))/)
  for (let i = 0; i < pieces.length; i += 2) {
    if (!mayNeedComma(pieces[i]!)) continue
    try { pieces[i] = addCommas(pieces[i]!, await tag(bareWords(pieces[i]!))) } catch { return text }
  }
  return pieces.join("")
}
