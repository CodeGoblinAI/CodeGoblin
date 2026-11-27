import { afterEach, expect, test } from "bun:test"
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { MEMORY_TOOL } from "../src/core/memory-tool"
import * as memory from "../src/core/memory"
import { runAgent } from "../src/core/agent"
import type { Provider } from "../src/core/providers"
import { defaults, normalise } from "../src/core/settings"

const project = () => fs.mkdtempSync(path.join(os.tmpdir(), "cg-memtool-"))

test("add, list, search and forget, in the same store /memory and Settings show", async () => {
  const root = project()
  const added = await MEMORY_TOOL.run({ action: "add", content: "tests run with bun run test" }, root)
  expect(added).toMatch(/^Remembered for this project: tests run with bun run test \(.+\)\. The user can see and forget it in Settings > Memory\.$/)
  await MEMORY_TOOL.run({ action: "add", content: "answers in British English", scope: "user" }, root)
  const listed = await MEMORY_TOOL.run({ action: "list" }, root)
  expect(listed).toContain("(this project): tests run with bun run test")
  expect(listed).toContain("(every project): answers in British English")
  // The same entries a person sees.
  expect((await memory.list({ project: root })).map((entry) => entry.content)).toEqual(expect.arrayContaining(["tests run with bun run test", "answers in British English"]))
  expect(await MEMORY_TOOL.run({ action: "search", query: "BUN test" }, root)).toContain("tests run with bun run test")
  expect(await MEMORY_TOOL.run({ action: "search", query: "python" }, root)).toBe("No memory matches that.")
  const id = (await memory.list({ project: root })).find((entry) => entry.content === "tests run with bun run test")!.id
  expect(await MEMORY_TOOL.run({ action: "forget", id }, root)).toBe(`Forgot ${id}.`)
  expect(await MEMORY_TOOL.run({ action: "list", scope: "project" }, root)).not.toContain("bun run test")
})

test("what the store refuses is refused to the model too, as an error it can read", async () => {
  expect(await MEMORY_TOOL.run({ action: "add", content: "" }, project())).toBe("error: add needs content")
  expect(await MEMORY_TOOL.run({ action: "add", content: "x".repeat(1200) }, project())).toMatch(/^error: too long/)
  expect(await MEMORY_TOOL.run({ action: "fly" }, project())).toBe("error: action is add, list, search or forget")
})

test("on by default, and a stored off is kept", () => {
  expect(defaults().modelMemory).toBe(true)
  expect(normalise({ modelMemory: false }).modelMemory).toBe(false)
  expect(normalise({}).modelMemory).toBe(true)
})

const provider: Provider = { id: "test", label: "Test", baseUrl: "https://example.invalid/v1/chat/completions", models: [{ id: "m", label: "M", contextWindow: 128000 }] }
const realFetch = globalThis.fetch
afterEach(() => { globalThis.fetch = realFetch })
const sse = (chunk: unknown) => new Response(`data: ${JSON.stringify(chunk)}\n\ndata: [DONE]\n\n`)

async function turn(memoryTool: boolean | undefined, root: string, permissions?: unknown) {
  const sent: any[] = []
  globalThis.fetch = (async (_url: string, init: RequestInit) => {
    sent.push(JSON.parse(String(init.body)))
    return sent.length === 1
      ? sse({ choices: [{ delta: { tool_calls: [{ index: 0, id: "c1", function: { name: "memory", arguments: JSON.stringify({ action: "add", content: "deploys go through staging" }) } }] } }] })
      : sse({ choices: [{ delta: { content: "ok" } }] })
  }) as typeof fetch
  for await (const _ of runAgent({ provider, modelId: "m", apiKey: "k", messages: [{ role: "user", content: "remember that deploys go through staging" }], root, maxTurns: 3, ...(memoryTool === undefined ? {} : { memoryTool }), ...(permissions ? { permissions: permissions as any } : {}) })) {}
  return sent
}

test("the model is offered the tool only while it is switched on, and a call while off saves nothing", async () => {
  const on = project()
  const sentOn = await turn(true, on)
  expect(sentOn[0].tools.some((tool: any) => tool.function.name === "memory")).toBe(true)
  expect((await memory.list({ project: on })).map((entry) => entry.content)).toContain("deploys go through staging")

  for (const setting of [false, undefined]) {
    const off = project()
    const sentOff = await turn(setting, off)
    expect(sentOff[0].tools.some((tool: any) => tool.function.name === "memory")).toBe(false)
    const result = sentOff[1].messages.find((message: any) => message.role === "tool")
    expect(result.content).toMatch(/memory tool is turned off in Settings > Memory/)
    expect((await memory.list({ project: off })).map((entry) => entry.content)).not.toContain("deploys go through staging")
  }
})

// "Allow memory?" for a call that can only answer "turned off" asked the person about nothing.
test("a memory call while switched off is not asked about", async () => {
  let asked = 0
  const permissions = { decide: async () => { asked++; return { allowed: true } } }
  const sent = await turn(false, project(), permissions)
  expect(asked).toBe(0)
  expect(sent[1].messages.find((message: any) => message.role === "tool").content).toMatch(/turned off in Settings > Memory/)
})
