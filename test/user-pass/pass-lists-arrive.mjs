// User pass, web: on a first run the live model lists come in after the page has loaded, and the page shows them
// without a reload. Nothing is cached on a new profile, and Experiential Labs' catalog is 10 pages (~5 s), so the
// page asked for its lists before they were in and showed no Experiential model at all until reloaded - the
// free GPT-6.3 Astra a new person came for was not there. Here the catalog answers from a fake, 3 s late.
import { fileURLToPath } from "node:url"
import { check, failed, fakeModel, tempDir, web } from "./harness.mjs"

const preload = fileURLToPath(new URL("./slow-catalog-preload.ts", import.meta.url))
const model = await fakeModel(async () => ({ text: "ok" }))
const w = await web({ model, cwd: tempDir("cg-lists-arrive-"), extraEnv: { EXPLABS_API_KEY: "test-not-real", CG_SLOW_CATALOG_MS: "3000" }, bunArgs: ["--preload", preload] })
const { page } = w
const rows = () => page.evaluate(() => [...document.querySelectorAll("#provider-menu [role=option]")].map((o) => o.textContent.replace(/\s+/g, " ").trim()).filter((t) => /Experiential/.test(t)))
try {
  check("the page loads before the catalog has answered", (await rows()).length === 0, (await rows()).join(" | "))
  for (let i = 0; i < 30 && !(await rows()).length; i++) await page.waitForTimeout(250)
  const listed = await rows()
  check("the catalog's models reach the model menu without a reload", listed.length === 2, listed.join(" | "))
  check("the free twin is there beside the billed one", listed.some((t) => /Pass Promo \(free\)/.test(t)) && listed.some((t) => /Pass Promo(?! \(free\))/.test(t)), listed.join(" | "))
  await w.box.fill("/model pass-promo"); await page.waitForTimeout(500)
  const palette = (await page.locator(".palette .prow").allInnerTexts()).map((t) => t.replace(/\s+/g, " "))
  check("/model lists it too", palette.some((t) => t.includes("/model explabs/pass-promo:free")), palette.slice(0, 4).join(" | "))
  check("no page errors", w.errors.length === 0, w.errors.join("\n"))
} finally {
  await w.close()
  model.close()
}
console.log(failed() ? failed() + " FAILED" : "all passed")
process.exit(failed() ? 1 : 0)
