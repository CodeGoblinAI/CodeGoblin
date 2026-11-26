import { expect, test } from "bun:test"
import { PROVIDERS, discoverModels, localServers } from "../src/core/providers"
import { isLocalChat } from "../src/core/local-provider"
import { apiKey } from "../src/core/auth"

test("Ollama and LM Studio are looked for on their usual ports, and can be moved, on this computer only", () => {
  expect(localServers({}).map((server) => [server.id, server.label, server.baseUrl])).toEqual([
    ["ollama", "Ollama", "http://127.0.0.1:11434/v1/chat/completions"],
    ["lmstudio", "LM Studio", "http://127.0.0.1:1234/v1/chat/completions"],
  ])
  expect(localServers({ CODEGOBLIN_OLLAMA_URL: "http://localhost:9000/v1/" })[0]!.baseUrl).toBe("http://localhost:9000/v1/chat/completions")
  expect(() => localServers({ CODEGOBLIN_LMSTUDIO_URL: "http://192.168.1.5:1234" })).toThrow(/CODEGOBLIN_LMSTUDIO_URL must be an unauthenticated HTTP loopback URL/)
  expect(() => localServers({ CODEGOBLIN_OLLAMA_URL: "https://127.0.0.1:11434" })).toThrow(/loopback/)
})

test("they are in the list, need no key, and send none", () => {
  for (const id of ["ollama", "lmstudio"]) {
    expect(PROVIDERS[id]?.local).toBe(true)
    expect(apiKey(id)).toBe("")
    expect(PROVIDERS[id]!.auth!("")).toEqual({})
  }
})

test("a running server's chat models are listed; nothing running lists nothing", async () => {
  const [ollama] = localServers({})
  const asked: { url: string; headers: Record<string, string> }[] = []
  const answering = (async (url: string, init: RequestInit) => {
    asked.push({ url: String(url), headers: init.headers as Record<string, string> })
    return new Response(JSON.stringify({ data: [{ id: "qwen3:8b" }, { id: "nomic-embed-text:latest" }, { id: "llama3.2:3b" }] }))
  }) as unknown as typeof fetch
  expect(await discoverModels(ollama!, "local", answering)).toBe(true)
  expect(ollama!.models.map((model) => [model.id, model.contextWindow])).toEqual([["llama3.2:3b", 4096], ["qwen3:8b", 4096]])
  expect(asked).toEqual([{ url: "http://127.0.0.1:11434/v1/models", headers: {} }])

  const [, lmstudio] = localServers({})
  const refused = (async () => { throw new TypeError("connect ECONNREFUSED 127.0.0.1:1234") }) as unknown as typeof fetch
  expect(await discoverModels(lmstudio!, "local", refused)).toBe(false)
  expect(lmstudio!.models).toEqual([])
})

test("they chat without tools, as a local server does unless told otherwise", () => {
  const [ollama] = localServers({})
  expect(isLocalChat(ollama!, "qwen3:8b")).toBe(true)
})
