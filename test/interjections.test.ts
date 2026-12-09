import { afterAll, describe, expect, test } from "bun:test"
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { runAgent, type Message } from "../src/core/agent"

/**
 * "Send now" while an answer runs (the web app's send button with words in the box or Ctrl+Enter, Ctrl+S in the terminal): the
 * model reads the message at its next step and carries on - it is not stopped for it, as Shawn asked, after
 * Antigravity, Claude and Codex.
 */
describe("messages sent while an answer runs", () => {
  const realFetch = globalThis.fetch
  afterAll(() => { globalThis.fetch = realFetch })
  const provider = { id: "test", label: "Test", baseUrl: "https://example.invalid/v1/chat/completions", models: [{ id: "m", label: "M", contextWindow: 128000 }] }
  const sse = (chunk: unknown) => new Response(`data: ${JSON.stringify(chunk)}\n\ndata: [DONE]\n\n`)
  const call = { choices: [{ delta: { tool_calls: [{ index: 0, id: "w", function: { name: "write_file", arguments: JSON.stringify({ path: "a.txt", content: "x" }) } }] } }] }
  const say = (text: string) => ({ choices: [{ delta: { content: text } }] })
  const user = (content: string): Message => ({ role: "user", content, at: Date.now() })

  test("one sent during a step is read with that step's results, and the work carries on", async () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "cg-steer-"))
    const sent: any[] = []
    const waiting: Message[] = []
    globalThis.fetch = (async (_url: string, init: RequestInit) => {
      sent.push(JSON.parse(String(init.body)))
      // Sent while the model's first step - the tool call - was under way.
      if (sent.length === 1) { waiting.push(user("use b.txt instead")); return sse(call) }
      return sse(say("done"))
    }) as typeof fetch
    const events: string[] = []
    const messages: Message[] = [{ role: "user", content: "write a file" }]
    for await (const event of runAgent({ provider, modelId: "m", apiKey: "k", messages, root, interjections: () => waiting.splice(0) })) events.push(event.type)
    expect(sent).toHaveLength(2)
    const second = sent[1].messages.map((each: any) => each.role + ":" + (typeof each.content === "string" ? each.content.slice(0, 20) : ""))
    // The tool's result, then what was sent - in the same turn, before the model's next step.
    expect(second.slice(-2)[0]).toStartWith("tool:")
    expect(second.at(-1)).toBe("user:use b.txt instead")
    expect(events).toContain("interjected")
    expect(events.at(-1)).toBe("turn_end")
    expect(fs.existsSync(path.join(root, "a.txt"))).toBe(true)
  })

  test("one sent while the answer is being written is answered in the same turn", async () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "cg-steer-"))
    const sent: any[] = []
    const waiting: Message[] = []
    globalThis.fetch = (async (_url: string, init: RequestInit) => {
      sent.push(JSON.parse(String(init.body)))
      if (sent.length === 1) { waiting.push(user("and in French?")); return sse(say("hello")) }
      return sse(say("bonjour"))
    }) as typeof fetch
    const messages: Message[] = [{ role: "user", content: "say hello" }]
    const events: string[] = []
    for await (const event of runAgent({ provider, modelId: "m", apiKey: "k", messages, root, interjections: () => waiting.splice(0) })) events.push(event.type)
    expect(sent).toHaveLength(2)
    expect(messages.map((each) => each.role + ":" + each.content)).toEqual(["user:say hello", "assistant:hello", "user:and in French?", "assistant:bonjour"])
    expect(events.filter((type) => type === "turn_end")).toHaveLength(1)
  })

  test("nothing waiting: one request, as before; stopped: nothing more is taken", async () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "cg-steer-"))
    let asked = 0
    globalThis.fetch = (async () => { asked++; return sse(say("ok")) }) as typeof fetch
    let checked = 0
    for await (const _ of runAgent({ provider, modelId: "m", apiKey: "k", messages: [{ role: "user", content: "hi" }], root, interjections: () => { checked++; return [] } })) {}
    expect(asked).toBe(1)
    expect(checked).toBe(1)
    const stop = new AbortController()
    const waiting: Message[] = []
    globalThis.fetch = (async () => { waiting.push(user("too late")); stop.abort(); return sse(say("cut")) }) as typeof fetch
    const messages: Message[] = [{ role: "user", content: "hi" }]
    for await (const _ of runAgent({ provider, modelId: "m", apiKey: "k", messages, root, signal: stop.signal, interjections: () => waiting.splice(0) })) {}
    // Left for the surface, which sends it as a message of its own.
    expect(waiting).toHaveLength(1)
    expect(messages.some((each) => each.content === "too late")).toBe(false)
  })
})
