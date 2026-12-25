import { expect, test } from "bun:test"
import { PROVIDERS, defaultSelection, resolveSelection } from "../src/core/providers"
import { currentModelId } from "../src/core/retired-models"
import { normalise } from "../src/core/settings"

// DeepSeek retired deepseek-v4-flash and -vision-exp; deepseek-flash (V4.1 Flash 1214) serves both (2026-12-14).
test("DeepSeek lists V4.1 Flash 1214 first and the retired names not at all", () => {
  expect(PROVIDERS.deepseek!.models.map((model) => model.id)).toEqual(["deepseek-flash", "deepseek-v4-pro"])
  expect(defaultSelection().model.id).toBe("deepseek-flash")
  expect(resolveSelection("deepseek")?.model.label).toBe("V4.1 Flash 1214")
  expect(resolveSelection("deepseek/deepseek-flash")?.model.contextWindow).toBe(1_048_576)
})

test("a saved pick of a retired model opens the model that replaced it", () => {
  for (const old of ["deepseek/deepseek-v4-flash", "deepseek/deepseek-v4-flash-vision-exp", "deepseek-v4-flash"]) {
    const selection = resolveSelection(old)!
    expect(selection.provider.id + "/" + selection.model.id).toBe("deepseek/deepseek-flash")
  }
  // Xiaomi's dead V2.5 and V2 ids go to the V2.6 model at the same price; the Ultraspeed one has no equal and is not guessed at.
  expect(resolveSelection("xiaomi/mimo-v2.5")?.model.id).toBe("mimo-v2.6-flash")
  expect(resolveSelection("xiaomi/mimo-v2-pro")?.model.id).toBe("mimo-v2.6-pro")
  expect(resolveSelection("xiaomi/mimo-v2.5-pro-ultraspeed")).toBeUndefined()
  expect(currentModelId("zai/glm-5.3-flash")).toBe("zai/glm-5.3-flash")
  expect(currentModelId("refuseless/deepseek-v4.1-flash-abliterated")).toBe("refuseless/deepseek-v4.1-flash-abliterated")
})

test("favourites, recents and effort choices move to the current id, without doubles", () => {
  const settings = normalise({
    favourites: ["deepseek/deepseek-v4-flash", "deepseek/deepseek-flash", "zai/glm-5.4"],
    recents: ["deepseek/deepseek-v4-flash-vision-exp"],
    effortByModel: { "deepseek/deepseek-v4-flash": "max" },
  })
  expect(settings.favourites).toEqual(["deepseek/deepseek-flash", "zai/glm-5.4"])
  expect(settings.recents).toEqual(["deepseek/deepseek-flash"])
  expect(settings.effortByModel).toEqual({ "deepseek/deepseek-flash": "max" })
})
