import { describe, expect, test } from "bun:test"
import fs from "node:fs"
import path from "node:path"
import { COMMANDS, isCommand, startsWithPath } from "../src/core/commands"

// The preload puts the app's state in a sandbox, so the recents file here is a throwaway one.
const { commandScore, rankCommands, loadRecentCommands, noteCommandUse, midSentenceCommands, modelMatch } = await import("../src/core/command-rank")
const { Global } = await import("../src/platform/paths")
fs.mkdirSync(Global.Path.state, { recursive: true })
fs.writeFileSync(path.join(Global.Path.state, "recent-commands.json"), "[]")

const skills = [
  { value: "/built-in-browser", hint: "skill - Read this skill before the first step that uses the built-in browser" },
  { value: "/chrome-browser", hint: "skill - Read this skill before the first step that uses Claude in Chrome" },
  { value: "/cad-design", hint: "skill - Shawn's working notes on CAD with Claude" },
  { value: "/cg-next-project-brain", hint: "skill - Project brain for CG-Next" },
  { value: "/animating-1930s-cartoons", hint: "skill - Make 1930s rubber-hose cartoon animation" },
]
const items = [...COMMANDS.map((command) => ({ value: command.name, hint: command.description })), ...skills]
const values = (query: string, recent: string[] = []) => rankCommands(items, query, recent).map((item) => item.value)

describe("ranking the / list", () => {
  test("the command whose name you typed comes first, then words inside names", () => {
    const browser = values("/browser")
    expect(browser[0]).toBe("/browser")
    expect(browser.slice(1, 3).sort()).toEqual(["/built-in-browser", "/chrome-browser"])
    expect(values("/mod").slice(0, 2).sort()).toEqual(["/mode", "/model"])
  })

  test("a word inside a name finds it, which a prefix never did", () => {
    expect(values("/brain")).toContain("/cg-next-project-brain")
    expect(values("/cartoon")[0]).toBe("/animating-1930s-cartoons")
  })

  test("letters in order find a name; a description word finds a skill", () => {
    expect(values("/cbr")).toContain("/chrome-browser")
    expect(values("/rubber")).toContain("/animating-1930s-cartoons")
    expect(values("/zzzzqq")).toEqual([])
  })

  test("recently used come first when nothing is typed, and rise among equals - never above a closer match", () => {
    expect(values("/", ["/chrome-browser", "/built-in-browser"]).slice(0, 2)).toEqual(["/chrome-browser", "/built-in-browser"])
    const browser = values("/browser", ["/chrome-browser"])
    expect(browser[0]).toBe("/browser")
    expect(browser[1]).toBe("/chrome-browser")
  })

  test("scores, in order of closeness", () => {
    const score = (value: string, query: string, hint = "") => commandScore(value, hint, query)
    expect(score("/model", "/model")).toBeGreaterThan(score("/model", "/mod"))
    expect(score("/model", "/mod")).toBeGreaterThan(score("/built-in-browser", "/browser"))
    expect(score("/built-in-browser", "/browser")).toBeGreaterThan(score("/abrowserz", "/browser"))
    expect(score("/abrowserz", "/browser")).toBeGreaterThan(score("/x", "/browser", "opens the browser"))
    expect(score("/x", "/browser", "opens the browser")).toBeGreaterThan(score("/brxowxser", "/browser"))
    expect(score("/x", "/q")).toBe(-1)
  })
})

describe("the web page ranks the same way", () => {
  const source = fs.readFileSync(path.join(import.meta.dir, "../src/web/app.js"), "utf8")
  const start = source.indexOf("function commandScore(")
  const end = source.indexOf("/** Remembers the commands and skills in a sent message")
  const webRank = new Function(source.slice(start, end) + "; return rankCommands")() as typeof rankCommands

  test("for a spread of queries, with and without recents", () => {
    for (const query of ["/", "/b", "/browser", "/mod", "/brain", "/cbr", "/rubber", "/c", "/zz", "/co"]) {
      for (const recent of [[], ["/chrome-browser", "/compact"]]) {
        expect([query, webRank(items, query, recent).map((item) => item.value)]).toEqual([query, values(query, recent)])
      }
    }
  })
})

describe("a / in the middle of a sentence", () => {
  const commands = [{ value: "/search" }, { value: "/review" }, { value: "/chrome-browser" }, { value: "/docs" }]
  test("offers names it starts, not letters in order: 'look in /src' is a path, not /search", () => {
    expect(midSentenceCommands(commands, "/src", [])).toEqual([])
    expect(midSentenceCommands(commands, "/rev", []).map((c) => c.value)).toEqual(["/review"])
    expect(midSentenceCommands(commands, "/bro", []).map((c) => c.value)).toEqual(["/chrome-browser"])
  })
  test("offers nothing for a bare /, or once the word is a whole name", () => {
    expect(midSentenceCommands(commands, "/", [])).toEqual([])
    expect(midSentenceCommands(commands, "/docs", [])).toEqual([])
  })
  test("the web page's copy agrees", () => {
    const source = fs.readFileSync(path.join(import.meta.dir, "../src/web/app.js"), "utf8")
    const start = source.indexOf("function commandScore(")
    const end = source.indexOf("/** Remembers the commands and skills in a sent message")
    const webMid = new Function(source.slice(start, end) + "; return midSentenceCommands")() as typeof midSentenceCommands
    for (const token of ["/", "/s", "/src", "/rev", "/bro", "/docs", "/c", "/zz"]) {
      expect([token, webMid(commands, token, []).map((c) => c.value)]).toEqual([token, midSentenceCommands(commands, token, []).map((c) => c.value)])
    }
  })
})

describe("a message that starts with a path", () => {
  test("is not a command", () => {
    expect(isCommand("/src/app.ts is broken")).toBe(false)
    expect(isCommand("/Users/me/notes.txt")).toBe(false)
    expect(isCommand("// a comment")).toBe(false)
    expect(isCommand("C:\\code is mine")).toBe(false)
    expect(isCommand("/help")).toBe(true)
    expect(isCommand("  /model local/fixture")).toBe(true)
    expect(isCommand("/tmp is full")).toBe(true)
  })
  test("the web page draws the line in the same place", () => {
    // Line breaks as \n whatever the checkout made them: a Windows checkout with CRLF found no "\n}\n" here.
    const source = fs.readFileSync(path.join(import.meta.dir, "../src/web/app.js"), "utf8").replace(/\r\n/g, "\n")
    const start = source.indexOf("function startsWithPath(")
    const webPath = new Function(source.slice(start, source.indexOf("\n}\n", start) + 3) + "; return startsWithPath")() as typeof startsWithPath
    for (const line of ["/src/app.ts is broken", "/Users/me", "//", "/help", "/model local/fixture", "/a\\b", " /x/y"]) {
      expect([line, webPath(line)]).toEqual([line, startsWithPath(line)])
    }
  })
})

describe("recently used commands", () => {
  test("newest first, no repeats, only /words, kept between runs", () => {
    expect(loadRecentCommands()).toEqual([])
    noteCommandUse("/compact")
    noteCommandUse("/browser")
    noteCommandUse("/compact")
    expect(noteCommandUse("not a command")).toEqual(["/compact", "/browser"])
    expect(noteCommandUse("/two words")).toEqual(["/compact", "/browser"])
    expect(loadRecentCommands()).toEqual(["/compact", "/browser"])
  })
})

describe("finding a model by its words", () => {
  const source = fs.readFileSync(path.join(import.meta.dir, "..", "src", "web", "app.js"), "utf8").replaceAll("\r\n", "\n")
  const from = source.indexOf("function modelMatch(")
  const web = new Function(source.slice(from, source.indexOf("\n}\n", from) + 3) + "; return modelMatch")() as typeof modelMatch
  const opus = ["openrouter/anthropic/claude-opus-5.6", "/model openrouter/anthropic/claude-opus-5.6", "Text models · OpenRouter Claude Opus 5.6"] as const
  for (const [where, match] of [["terminal", modelMatch], ["web", web]] as const)
    test(where + ": every word counts, in any order; as typed comes before scattered, the id itself first", () => {
      expect(match("claude 5.6", ...opus)).toBe(2)
      expect(match("5.6 opus", ...opus)).toBe(2)
      expect(match("Opus 5.6 ", ...opus)).toBe(1)
      expect(match("openrouter/anthropic/claude-opus-5.6", ...opus)).toBe(0)
      expect(match("claude 5.5", ...opus)).toBe(-1)
      expect(match("", ...opus)).toBe(1)
    })
})
