import { afterEach, describe, expect, test } from "bun:test"
import fs from "node:fs"
import path from "node:path"
import { runAgent, type AgentEvent } from "../src/core/agent"
import { runCommand } from "../src/core/commands"
import type { Provider } from "../src/core/providers"
import { BOOST_NOTE, SubagentManager } from "../src/core/subagents"

/**
 * Subagents work as in Claude Code (Shawn, 2026-12-12): the task tool is always offered, and the model uses it
 * when the person asks - in words, by naming an agent, or with /boost, which asks without the words.
 */
describe("/boost", () => {
  test("with a request, boosts that request", () => {
    expect(runCommand("/boost untangle the race in the scheduler")).toEqual({ kind: "boost", text: "untangle the race in the scheduler" })
  })

  test("on its own, switches boost for the session", () => {
    expect(runCommand("/boost")).toEqual({ kind: "boost", text: undefined })
  })
})

describe("both surfaces always offer subagents, and /boost asks for them", () => {
  const root = path.join(import.meta.dir, "..", "src")

  test("the terminal passes them unless an agent profile limits the tools, and adds the ask under /boost", () => {
    const text = fs.readFileSync(path.join(root, "tui", "app.ts"), "utf8")
    expect(text).toContain("subagents: !profile?.tools || subagents.running().length ? subagents : undefined")
    expect(text).toContain("unfoldPastes(text) + (boost || boostOnce ? BOOST_NOTE : \"\")")
  })

  test("the web server does the same, the ask when the page sends boost", () => {
    const text = fs.readFileSync(path.join(root, "web", "serve.ts"), "utf8")
    expect(text).toContain("subagents: !profile?.tools || subagents.running().length ? subagents : undefined")
    expect(text).toContain("boosted ? whole + BOOST_NOTE : whole")
  })

  test("the ask names the task tool, and the tool says to wait for an ask", () => {
    expect(BOOST_NOTE).toContain("/boost")
    expect(BOOST_NOTE).toContain("task tool")
    const manager = new SubagentManager(() => ({ provider: { id: "t", label: "T", baseUrl: "https://example.invalid", models: [] }, modelId: "m", apiKey: "k", root: process.cwd(), where: "terminal" }))
    const description = manager.schema()[0]!.function.description
    expect(description).toContain("when the person")
    expect(description).toContain("otherwise do the work yourself")
  })
})

describe("a subagent tool called when subagents are off", () => {
  const provider: Provider = {
    id: "test",
    label: "Test",
    baseUrl: "https://example.invalid/v1/chat/completions",
    models: [{ id: "test-model", label: "Test", contextWindow: 128000 }],
  }
  const NEWLINE = String.fromCharCode(10)
  const sse = (delta: Record<string, unknown>) =>
    new Response("data: " + JSON.stringify({ choices: [{ delta }] }) + NEWLINE + NEWLINE + "data: [DONE]" + NEWLINE + NEWLINE)

  const realFetch = globalThis.fetch
  afterEach(() => {
    globalThis.fetch = realFetch
  })

  test("says why, and that earlier subagent results were real", async () => {
    // Seen with the real model: after a boosted request it called task again
    // from memory, got "unknown tool", and told the user its earlier - genuine -
    // subagent report should not be trusted.
    let turn = 0
    globalThis.fetch = (async () =>
      turn++ === 0
        ? sse({ tool_calls: [{ index: 0, id: "t1", function: { name: "task", arguments: JSON.stringify({ agent: "explore", description: "x", prompt: "x" }) } }] })
        : sse({ content: "done" })) as unknown as typeof fetch

    const events: AgentEvent[] = []
    for await (const event of runAgent({
      provider,
      modelId: "test-model",
      apiKey: "not-a-real-key",
      messages: [{ role: "user", content: "go" }],
      root: process.cwd(),
    })) {
      events.push(event)
    }
    const ended = events.find((event) => event.type === "tool_end") as { result: string }
    expect(ended.result).toContain("agent profile")
    expect(ended.result).toContain("were real")
    expect(ended.result).not.toContain("unknown tool")
  })
})
