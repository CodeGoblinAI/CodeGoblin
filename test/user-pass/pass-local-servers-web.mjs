// Ollama (or LM Studio) running on this computer shows up under Local models with nothing to set up, and a
// prompt to one of its models reaches it as a plain chat. A fake model server stands in for Ollama on a free port.
import { check, failed, fakeModel, tempDir, web } from "./harness.mjs"

const fixture = await fakeModel(() => ({ text: "from the fixture" }))
const ollama = await fakeModel(() => ({ text: "hello from ollama" }), "qwen3:8b")
const h = await web({ model: fixture, cwd: tempDir("cg-ollama-"), extraEnv: { CODEGOBLIN_OLLAMA_URL: ollama.url.replace(/\/v1$/, "") } })
const { page, box } = h
try {
  await box.fill("/model ollama")
  await page.waitForTimeout(500)
  const palette = await page.locator(".composer .palette").innerText().catch(() => "")
  check("Ollama's model is offered under Local models", /qwen3:8b/.test(palette) && /Local models/.test(palette), palette.slice(0, 400))
  await page.keyboard.press("Escape")
  await box.fill("/model ollama/qwen3:8b"); await page.keyboard.press("Escape"); await page.keyboard.press("Enter")
  await page.waitForTimeout(600)
  check("it can be picked", /qwen3:8b/.test(await page.locator("#provider-btn .picker-label").innerText()), await page.locator("#provider-btn .picker-label").innerText())
  await box.fill("hello there"); await page.keyboard.press("Escape"); await page.keyboard.press("Enter")
  await page.waitForFunction(() => document.querySelector("#thread")?.innerText.includes("hello from ollama"), null, { timeout: 15000 }).catch(() => {})
  const sent = ollama.seen.at(-1)
  check("the prompt reaches Ollama and its answer is shown", (await h.thread()).includes("hello from ollama") && sent?.model === "qwen3:8b", JSON.stringify(sent?.messages?.at(-1)))
  check("as a plain chat: no tools offered to a 4096-token context", sent && !sent.tools, sent ? Object.keys(sent).join(",") : "nothing sent")
  check("the fixture model was not used for it", !fixture.seen.some((body) => JSON.stringify(body).includes("hello there")))
  check("no errors in the page", h.errors.length === 0, h.errors.join("\n"))
} catch (error) {
  check("pass ran to the end", false, error?.stack ?? String(error))
} finally {
  await h.close(); fixture.close(); ollama.close()
}
console.log(failed() ? `\n${failed()} failed` : "\nall passed")
process.exit(failed() ? 1 : 0)
