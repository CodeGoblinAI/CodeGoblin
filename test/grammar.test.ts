import { afterAll, describe, expect, test } from "bun:test"
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { addCommas, bareWords, fixGrammar, mayNeedComma, withCommas } from "../src/core/grammar"
import { ordinary } from "../src/core/ordinary-words"
import { contextTerms, dropFiller, tidyDictation } from "../src/core/voice-cleanup"
import { normalise, vocabularyWord } from "../src/core/settings"

const data = JSON.parse(fs.readFileSync(path.join(import.meta.dir, "voice-eval", "grammar.json"), "utf8")) as { wrong: [string, string, string][]; clean: string[] }

describe("grammar with one right answer", () => {
  test("the mistakes it knows are put right", () => {
    for (const [said, want] of [
      ["It takes a hour.", "It takes an hour."], ["This is an unique problem.", "This is a unique problem."], ["I should of checked.", "I should have checked."],
      ["Did you fixed it?", "Did you fix it?"], ["It didn't worked.", "It didn't work."], ["It didn't stopped.", "It didn't stop."], ["He don't know.", "He doesn't know."],
      ["We was waiting.", "We were waiting."], ["I have went through it.", "I have gone through it."], ["Their is a bug.", "There is a bug."], ["Its not working.", "It's not working."],
      ["Alot of people.", "A lot of people."], ["We ship on monday, then i rest.", "We ship on Monday, then I rest."], ["Push it to github.", "Push it to GitHub."], ["Did you used it?", "Did you use it?"],
    ] as const) expect(fixGrammar(said)).toBe(want)
  })
  test("what is right, or could be, is left exactly as it was", () => {
    for (const said of ["An npm package and a URL.", "Print a usage message.", "If a is negative then b is too.", "Then A unexpectedly replaces it.", "Did you need it?", "You should of course test it.",
      "Make it have a border.", "The one of you was right.", "Its width is fixed.", "See it on a one-off basis.", "He didn't proceed.", "a.k.a. the old one", "It's in src/a/index.ts.", "They did need help.", "The URL is an https one."]) expect(fixGrammar(said)).toBe(said)
    for (const said of data.clean) expect(fixGrammar(said)).toBe(said)
    for (const [, , want] of data.wrong) expect(fixGrammar(want)).toBe(want)
  })
  test("no rule makes anything worse: each wrong sentence is put right or left alone", () => {
    const changed = data.wrong.map(([, said, want]) => [said, fixGrammar(said), want]).filter(([said, now, want]) => now !== said && now !== want)
    // One half-fix, and a true one: "linux" is Linux; "windows" may be the glass kind.
    expect(changed.map(([, now]) => now)).toEqual(["It runs on windows and Linux."])
  })
})

describe("tidying never loses a word", () => {
  const words = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}\s]/gu, "").split(/\s+/).filter(Boolean).join(" ")
  test("the words the old matching swallowed", () => {
    for (const said of ["The JSON has a trailing comma.", "CodeGoblin has no account.", "I like the Frutiger Aero look.", "Press Ctrl+Z, then Enter.", "I had had enough.", "I know that that is it.",
      "So we should fix it.", "Add a tooltip to the mic button.", "There's a lot of stuff.", "Move the cursor to the window.", "The regex in serve.ts is wrong.", "The .gitignore is empty.", "Uh-oh, it broke.", "It is very very slow."]) {
      expect(tidyDictation(said)).toBe(said)
      expect(tidyDictation(said, contextTerms(["we use Cursor, Windows, Teams, Mike, Opus, search.ts and OpenAI; you must NEVER stop"], ["src/search.ts", "src/settings.ts"]))).toBe(said)
      expect(words(tidyDictation(said, [], ["Riemann", "RAM", "Seedance", "Frutiger Aero"]))).toBe(words(said))
    }
  })
  test("real words that sound like a name from the conversation stay; your own names reach further", () => {
    expect(tidyDictation("Remove our own code.", ["OpenCode"])).toBe("Remove our own code.")
    expect(tidyDictation("Render it with seed ants.", [], ["Seedance"])).toBe("Render it with Seedance.")
  })
  test("real stammer and filler still go", () => {
    expect(dropFiller("The the cache is, um, stale.")).toBe("The cache is stale.")
    expect(dropFiller("Um, can you, uh, check?")).toBe("Can you check?")
    expect(dropFiller("I think I think it works.")).toBe("I think it works.")
  })
  test("ordinary words are known in their usual forms; made-up ones are not", () => {
    for (const word of ["remain", "remains", "there's", "stopped", "running", "tried", "profiles", "don't", "re-read", "unsaved"]) expect([word, ordinary(word)]).toEqual([word, true])
    for (const word of ["riman", "kwen", "qwen", "reman", "seedance", "zustand", "h264"]) expect([word, ordinary(word)]).toEqual([word, false])
  })
  test("a word list in settings is cleaned", () => {
    expect(normalise({ vocabulary: ["Riemann", "riemann", 3, "ab", " Frutiger   Aero ", "a b c d e", "x".repeat(99)] }).vocabulary).toEqual(["Riemann", "Frutiger Aero"])
    expect(vocabularyWord("Riemann\nhypothesis")).toBe("Riemann hypothesis")
    expect(normalise({ voiceCommas: "yes" }).voiceCommas).toBe(true)
    expect(normalise({ voiceCommas: false }).voiceCommas).toBe(false)
  })
})

describe("commas a rule can explain", () => {
  test("taken after an opening word, phrase or clause, and before but; nothing else of the model's is", () => {
    expect(addCommas("If it fails restart the server.", "If it fails, restart, the server")).toBe("If it fails, restart the server.")
    expect(addCommas("Hopefully this works for us.", "Hopefully, this works for us")).toBe("Hopefully, this works for us.")
    expect(addCommas("I like it but I think we can do better.", "I like it, but I think we can do better")).toBe("I like it, but I think we can do better.")
    for (const [said, tagged] of [["Yep ship it.", "Yep ship, it"], ["Go to the Go docs.", "Go to the Go, docs"], ["It's 1 PM here now.", "It's 1, PM here now"], ["However you do it test it.", "However, you do it test it"]] as const) expect(addCommas(said, tagged)).toBe(said)
  })
  test("a model that changed, lost or added a word is not listened to", () => {
    for (const tagged of ["If it fails, start the server", "If it fails, restart server", "If it fails, restart the the server", ""]) expect(addCommas("If it fails restart the server.", tagged)).toBe("If it fails restart the server.")
  })
  test("the model is asked only about sentences that could need one, and a failure changes nothing", async () => {
    const asked: string[] = []
    const tag = async (words: string) => { asked.push(words); return words.replace("it fails", "it fails,") }
    expect(await withCommas("The page is blue. If it fails restart it now. If it works, ship it.", tag)).toBe("The page is blue. If it fails, restart it now. If it works, ship it.")
    expect(asked).toEqual(["if it fails restart it now"])
    expect(await withCommas("If it fails restart it now.", async () => { throw new Error("gone") })).toBe("If it fails restart it now.")
    expect(mayNeedComma("Fix it.")).toBe(false)
    expect(bareWords("If it's 1.5, use U.S. rules.")).toBe("if it's 1.5 use u.s rules")
  })
})

// The comma model's download, from a local copy of the archive if there is one: checked, unpacked, checked again.
const archive = path.join(import.meta.dir, "..", "output", "stt-eval", "punct", "punct.tar.bz2")
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "cg-commas-"))
describe("the comma model's download", () => {
  const before = process.env.CG_VOICE_COMMA_DIR
  afterAll(() => { if (before === undefined) delete process.env.CG_VOICE_COMMA_DIR; else process.env.CG_VOICE_COMMA_DIR = before })
  test.skipIf(!fs.existsSync(archive))("bad bytes are refused and thrown away; a stopped one carries on; the right one is unpacked and the archive not kept", async () => {
    process.env.CG_VOICE_COMMA_DIR = dir
    const { prepareCommas, commasReady, commaState, COMMA_FILES, COMMA_ARCHIVE } = await import("../src/core/voice")
    const bytes = fs.readFileSync(archive)
    const bad = Buffer.from(bytes); bad[1000] = bad[1000]! ^ 1
    await expect(prepareCommas({ fetch: async () => new Response(bad) })).rejects.toThrow(/SHA-256/)
    expect(commasReady()).toBe(false)
    expect(fs.readdirSync(dir)).toEqual([])
    expect(commaState().problem).toMatch(/SHA-256/)
    await expect(prepareCommas({ fetch: async () => new Response("", { status: 404 }) })).rejects.toThrow(/404/)
    await expect(prepareCommas({ fetch: async () => new Response(null, { status: 302, headers: { location: "https://evil.example/x" } }) })).rejects.toThrow(/Refusing to download/)
    // Half of it, then the connection ends: kept, and the next try asks only for the rest.
    await expect(prepareCommas({ fetch: async () => new Response(bytes.subarray(0, 1_000_000)) })).rejects.toThrow(/ended early/)
    let range = ""
    await prepareCommas({ fetch: async (_url, init) => { range = String((init.headers as Record<string, string>).range ?? ""); return new Response(bytes.subarray(1_000_000), { status: 206 }) } })
    expect(range).toBe("bytes=1000000-")
    expect(commasReady()).toBe(true)
    expect(fs.readdirSync(dir).sort()).toEqual(COMMA_FILES.map((f) => f.file).sort())
    expect(COMMA_ARCHIVE.bytes).toBe(bytes.length)
    expect(commaState()).toMatchObject({ ready: true })
  }, 60_000)
})
