import { describe, expect, test } from "bun:test"
import { builtInContexts, builtInPrices, usableCatalog } from "../src/core/catalog"
import { priceOf } from "../src/core/context"
import { PROVIDERS, applyCatalogContexts, applyCatalogPrices, discoverModels, kindOf, resolveSelection } from "../src/core/providers"

const model = (provider: string, id: string) => PROVIDERS[provider]!.models.find((each) => each.id === id)

describe("the hand-written lists, December 2026", () => {
  test("GLM and Kimi read as much as their makers say", () => {
    for (const id of ["glm-5.4", "glm-5.3", "glm-5.3-flash", "glm-5.3-flashx", "glm-5.2"]) expect([id, model("zai", id)?.contextWindow]).toEqual([id, 1_000_000])
    for (const id of ["glm-5.1", "glm-4.7"]) expect([id, model("zai", id)?.contextWindow]).toEqual([id, 200_000])
    expect(model("moonshotai", "kimi-k3")?.contextWindow).toBe(1_048_576)
  })

  test("the new models are there and the retired ones are not", () => {
    expect(model("openai", "gpt-6.3-astra")?.price).toEqual({ input: 8, output: 40, cacheRead: 0.4 })
    expect(kindOf(model("google", "gemini-nano-banana-3")!)).toBe("image")
    // A bare "google" is the newest worker model, not the dearest one.
    expect(resolveSelection("google")?.model.id).toBe("gemini-helium")
    expect(PROVIDERS.moonshotai!.models.filter((each) => /k2/.test(each.id))).toEqual([])
    expect(PROVIDERS.xiaomi!.models.map((each) => each.id)).toEqual(["mimo-v2.6-pro", "mimo-v2.6-flash", "mimo-v2.6-pro-ultraspeed"])
  })
})

describe("context sizes from the catalog", () => {
  const raw = {
    zai: { models: { a: { id: "glm-4.7", limit: { context: 202_752 } }, b: { id: "glm-odd", limit: { context: 12 } }, c: { id: "glm-none" } } },
    google: { models: { a: { id: "gemini-nano-banana-3", limit: { context: 131_072 }, cost: { input: 1.5, output: 7.5 } } } },
  }
  test("are applied to chat models only, and nonsense is left out", () => {
    expect(builtInContexts(raw)).toEqual({ zai: { "glm-4.7": 202_752 }, google: { "gemini-nano-banana-3": 131_072 } })
    expect(builtInContexts(null)).toEqual({})
    const glm = model("zai", "glm-4.7")!
    const before = glm.contextWindow
    try {
      expect(applyCatalogContexts(builtInContexts(raw))).toBe(1)
      expect(glm.contextWindow).toBe(202_752)
      expect(model("google", "gemini-nano-banana-3")!.contextWindow).toBe(0)
    } finally { glm.contextWindow = before }
  })
  test("a picture model never takes a price by the token", () => {
    expect(applyCatalogPrices(builtInPrices(raw))).toBe(0)
    expect(model("google", "gemini-nano-banana-3")!.price).toBeUndefined()
  })
})

describe("a dearer price for a long prompt", () => {
  const cost = { input: 8, output: 40, cache_read: 0.4, tiers: [{ input: 16, output: 60, cache_read: 0.8, tier: { type: "context", size: 272_000 } }] }
  const raw = { acme: { id: "acme", npm: "@ai-sdk/openai-compatible", api: "https://api.acme.test/v1", models: { m: { id: "m", tool_call: true, cost } } } }
  const price = usableCatalog(raw)[0]!.models[0]!.price!

  test("is read from the catalog, unless the step makes no sense", () => {
    expect(price.long).toEqual({ over: 272_000, input: 16, output: 60, cacheRead: 0.8 })
    for (const tiers of [undefined, "x", [{ input: 1, output: 60, tier: { type: "context", size: 1000 } }], [{ input: 16, output: 60, tier: { type: "speed", size: 1 } }], [{ input: 16, output: 60 }]]) {
      expect(usableCatalog({ acme: { ...raw.acme, models: { m: { id: "m", tool_call: true, cost: { ...cost, tiers } } } } })[0]!.models[0]!.price!.long).toBeUndefined()
    }
  })
  test("covers the whole request once the prompt is over the size", () => {
    expect(priceOf({ input: 272_000, output: 1000 }, price)).toBeCloseTo(272_000 * 8e-6 + 0.04, 9)
    expect(priceOf({ input: 300_000, output: 1000, cached: 200_000 }, price)).toBeCloseTo(100_000 * 16e-6 + 200_000 * 0.8e-6 + 0.06, 9)
  })
})

test("a live list never offers a picture, video or voice model as something to chat with", async () => {
  const provider = { ...PROVIDERS.meta!, models: [...PROVIDERS.meta!.models] }
  const ids = ["muse-spark-1.3", "muse-image-2.0", "muse-video-2.0", "muse-realtime-voice-1.0", "sam-3.1", "muse-voice-transcribe-1.0", "muse-ember-1.1"]
  await discoverModels(provider, "k", (async () => Response.json({ data: ids.map((id) => ({ id })) })) as unknown as typeof fetch)
  expect(provider.models.map((each) => each.id).sort()).toEqual(["muse-ember-1.1", "muse-spark-1.3"])
})
