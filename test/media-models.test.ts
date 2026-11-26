import { describe, expect, test } from "bun:test"
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { runMedia } from "../src/core/media"
import { PROVIDERS, kindOf } from "../src/core/providers"

const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==", "base64")
const temp = (prefix: string) => fs.mkdtempSync(path.join(os.tmpdir(), prefix))
const model = (provider: string, id: string) => PROVIDERS[provider]?.models.find((each) => each.id === id)

describe("the fork's media models", () => {
  test("each one is in the list, as what it makes", () => {
    for (const [provider, id, kind] of [
      ["openai", "gpt-image-1-mini", "image"],
      ["qwen", "wan2.7-image-edit", "image"],
      ["google", "chirp3-hd", "audio"],
      ["google", "neural2", "audio"],
      ["google", "studio", "audio"],
      ["google", "wavenet", "audio"],
      ["google", "standard", "audio"],
    ] as const) {
      const found = model(provider, id)
      expect([provider, id, found ? kindOf(found) : "missing"]).toEqual([provider, id, kind])
    }
  })

  test("GPT Image 1 Mini goes to OpenAI as itself", async () => {
    const result = await runMedia("image", "/image a red cube --dry-run", temp("cg-media-mini-"), { provider: "openai", model: "gpt-image-1-mini" })
    expect(result.ok).toBe(true)
    expect(result.message).toContain("openai/gpt-image-1-mini")
  })

  test("Qwen Image Edit with nothing to change says so and sends nothing", async () => {
    const result = await runMedia("image", "/image make it blue --dry-run", temp("cg-media-edit-"), { provider: "qwen", model: "wan2.7-image-edit" })
    expect(result.ok).toBe(false)
    expect(result.message).toMatch(/No previous CodeGoblin image was found to edit/)
  })

  test("Qwen Image Edit changes the picture it is given", async () => {
    const root = temp("cg-media-edit-")
    fs.writeFileSync(path.join(root, "cat.png"), PNG)
    const result = await runMedia("image", "/image make it blue --image cat.png --dry-run", root, { provider: "qwen", model: "wan2.7-image-edit" })
    expect(result.ok).toBe(true)
    expect(result.message).toContain("qwen/wan2.7-image-edit and edit/reference 1 input image")
  })

  test("a Google voice is spoken by Google, not by the default provider", async () => {
    const result = await runMedia("audio", "/audio hello there", temp("cg-media-voice-"), { provider: "google", model: "chirp3-hd" })
    // No key in a test, so it stops before any request - and names Google's key, which is the routing being checked.
    expect(result.ok).toBe(false)
    expect(result.message).toMatch(/google/i)
    expect(result.message).not.toMatch(/elevenlabs/i)
  })
})
