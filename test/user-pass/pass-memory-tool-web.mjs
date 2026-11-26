// The model's memory tool in the web app: what it saves shows in Settings > Memory and can be forgotten there,
// and the switch in the same place turns the tool off for the next answer.
import fs from "node:fs"
import path from "node:path"
import { check, delay, failed, fakeModel, tempDir, web } from "./harness.mjs"

const requests = []
const model = await fakeModel((sent) => {
  requests.push(sent)
  const last = sent.messages.at(-1)
  const said = String(sent.messages.filter((m) => m.role === "user").at(-1)?.content ?? "")
  if (last?.role === "tool") return { text: "Noted." }
  if (/remember/.test(said)) return { tool: "memory", args: { action: "add", content: "deploys go through staging first" } }
  return { text: "ok" }
})
const h = await web({ model, cwd: tempDir("cg-memtool-web-") })
const { page } = h
const offered = (sent) => (sent?.tools ?? []).some((tool) => tool.function?.name === "memory")
const openMemory = async () => {
  await page.locator("#settings-open").click(); await page.waitForTimeout(500)
  await page.locator("dialog[open]").getByText("Memory", { exact: true }).first().click(); await page.waitForTimeout(500)
  return page.locator("dialog[open]").first().innerText()
}
try {
  await h.send("please remember that deploys go through staging first", 1200)
  check("the model is offered its memory tool (on by default)", offered(requests[0]))
  // Saving changes every later prompt, so in Ask mode it is asked about, showing what is to be kept.
  const asked = page.locator(".permission").last()
  await asked.waitFor({ timeout: 10000 })
  check("saving a memory asks first, and says what it would keep", /deploys go through staging first/.test(await asked.innerText()), (await asked.innerText()).replace(/\n+/g, " | "))
  await asked.getByRole("button", { name: "Allow once" }).click()
  await page.waitForTimeout(1500)
  check("it saved the note, and the conversation says so", /memory/.test(await h.thread()) && requests.some((sent) => sent.messages.some((m) => m.role === "tool" && /Remembered for this project: deploys go through staging first/.test(String(m.content)))))
  let shown = await openMemory()
  check("Settings > Memory lists what the model saved, beside the switch", /deploys go through staging first/.test(shown) && /The model can remember things/.test(shown), shown.slice(0, 500))

  // Forget it from Settings, then switch the tool off.
  await page.locator("dialog[open] .set-row", { hasText: "deploys go through staging first" }).getByRole("button", { name: "Forget" }).click().catch(async () => {
    await page.locator("dialog[open]").getByRole("button", { name: "Forget" }).first().click()
  })
  await page.waitForTimeout(800)
  shown = await page.locator("dialog[open]").first().innerText()
  check("and it can be forgotten there", !/deploys go through staging first/.test(shown), shown.slice(0, 400))
  // The switch is the first one in the Memory section.
  await page.locator("dialog[open] input[role=switch]").first().click()
  await page.waitForTimeout(700)
  const stored = JSON.parse(fs.readFileSync(path.join(h.profile, "state", "settings.json"), "utf8"))
  check("the switch turns it off, and that is saved", stored.modelMemory === false, JSON.stringify({ modelMemory: stored.modelMemory }))
  await page.keyboard.press("Escape")
  const before = requests.length
  await h.send("anything else?", 1500)
  check("the next answer is not offered the memory tool", requests.length > before && !offered(requests.at(-1)))
  check("no errors in the page", h.errors.length === 0, h.errors.join("\n"))
} catch (error) {
  check("pass ran to the end", false, error?.stack ?? String(error))
} finally {
  await h.close(); model.close()
}
console.log(failed() ? `\n${failed()} failed` : "\nall passed")
process.exit(failed() ? 1 : 0)
