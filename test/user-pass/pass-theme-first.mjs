// User pass, web: the page opens in the chosen theme, not in the default one changed a second later.
// The theme came with /api/commands - the commands, the models, the project's files - so on a slow answer the
// page drew charcoal first and only then turned, say, Dracula. Shawn: "the theme sometimes loads a second after
// the webpage". Here that answer is held back for 2.5 s, and the page is read before it arrives.
import { check, failed, fakeModel, tempDir, web, delay } from "./harness.mjs"

const model = await fakeModel(async () => ({ text: "ok" }))
const w = await web({ model, cwd: tempDir("cg-theme-first-"), viewport: { width: 1280, height: 800 } })
const { page } = w
const rgb = (hex) => "rgb(" + [1, 3, 5].map((at) => parseInt(hex.slice(at, at + 2), 16)).join(", ") + ")"
const DRACULA = rgb("#282a36"), PAPER = rgb("#fbfaf7")
const look = () => page.evaluate(() => ({ background: getComputedStyle(document.body).backgroundColor, light: document.body.classList.contains("light") }))
const settle = (change) => page.evaluate((body) => fetch("/api/settings", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }).then((r) => r.ok), change)
let held = 0
await page.route("**/api/commands", async (route) => { held++; await delay(2500); await route.continue().catch(() => {}) })
try {
  for (const [name, change, scheme, want, light] of [
    ["Dracula, dark", { theme: "dracula", appearance: "dark" }, "dark", DRACULA, false],
    ["Dracula with Appearance light", { theme: "dracula", appearance: "light" }, "dark", PAPER, true],
    ["Appearance system, on a light computer", { theme: "dracula", appearance: "system" }, "light", PAPER, null],
    ["Appearance system, on a dark computer", { theme: "dracula", appearance: "system" }, "dark", DRACULA, false],
  ]) {
    check(name + ": the setting is saved", await settle(change))
    await page.emulateMedia({ colorScheme: scheme })
    const before = held
    await page.reload({ waitUntil: "domcontentloaded" })
    const first = await look()
    const waited = held > before
    await delay(3200)
    const after = await look()
    check(name + ": the page opens in it, before the settings arrive", waited && first.background === want && (light === null || first.light === light), JSON.stringify({ first, want, waited }))
    check(name + ": and stays in it once they have", after.background === want && (light === null || after.light === light), JSON.stringify({ after }))
  }
  check("no page errors", w.errors.length === 0, w.errors.join("\n"))
} finally {
  await settle({ theme: "goblin", appearance: "dark" }).catch(() => {})
  await w.close()
}
console.log(failed() ? failed() + " FAILED" : "all passed")
process.exit(failed() ? 1 : 0)
