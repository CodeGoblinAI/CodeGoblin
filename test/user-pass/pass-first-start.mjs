// Someone's very first start, with nothing connected: both apps say what to do, a first message asks for a key and
// is kept, and once a key is in the app is on a model that can answer. Also that every control uses the app's font.
// 2026-12-24: the web app asked "What should we work on?", then answered "No API key for DeepSeek." and stopped.
import fs from "node:fs"
import path from "node:path"
import { check, delay, failed, fakeModel, newPersonEnv, plain, tempDir, tui, web } from "./harness.mjs"

const model = await fakeModel(async () => ({ text: "ok" }))
const cwd = tempDir("cg-first-project-")
const storedKey = (profile, id) => { try { return JSON.parse(fs.readFileSync(path.join(profile, "data", "auth.json"), "utf8"))[id]?.key } catch { return undefined } }
const until = async (test, ms = 8000) => { for (let waited = 0; waited < ms; waited += 100) { if (await test()) return true; await delay(100) } return Boolean(await test()) }

const inBrowser = async () => {
  const w = await web({ model, cwd, extraEnv: newPersonEnv(), bare: true })
  const page = w.page
  const label = () => page.locator("#provider-btn .picker-label").innerText()
  // Text drawn in a font that is neither the app's nor its monospace one.
  const oddFonts = () => page.evaluate(() => {
    const app = getComputedStyle(document.body).fontFamily
    return [...new Set([...document.querySelectorAll("body *")].filter((el) => {
      const style = getComputedStyle(el)
      if (!el.getClientRects().length || style.fontFamily === app || /mono|consolas|cascadia/i.test(style.fontFamily)) return false
      return Boolean(el.placeholder) || [...el.childNodes].some((node) => node.nodeType === 3 && node.textContent.trim())
    }).map((el) => el.tagName + " " + (el.textContent || el.placeholder).trim().slice(0, 24) + ": " + style(el)))].slice(0, 5)
    function style(el) { return getComputedStyle(el).fontFamily.slice(0, 20) }
  })
  try {
    check("web, nothing connected: the page says to connect a model", await until(async () => /Connect a model to start/.test(await w.thread())), (await w.thread()).slice(0, 200))
    check("web: ...with providers, plans and a local model to press", (await page.locator(".starters button").allInnerTexts()).join(",").includes("DeepSeek") && await page.locator(".starters button", { hasText: "Claude plan" }).isVisible() && await page.locator(".starters button", { hasText: "On this computer" }).isVisible())

    await w.box.fill("fix the login bug"); await page.keyboard.press("Enter")
    check("web: a first message asks for the key instead of failing", await until(() => page.locator(".permission.connect .pkey").isVisible()))
    check("web: ...the message is still in the box and nothing was sent", await w.box.inputValue() === "fix the login bug" && await page.locator(".turn").count() === 0, await w.box.inputValue())
    const card = await page.locator(".permission.connect").innerText().catch(() => "")
    check("web: ...the card names the provider and links to where keys come from", /Connect DeepSeek/.test(card) && /DEEPSEEK_API_KEY/.test(card) && /^https:/.test(await page.locator(".permission.connect a").getAttribute("href").catch(() => "") ?? ""), card)
    await page.keyboard.press("Enter")
    await delay(300)
    check("web: Enter in the empty key field saves nothing", storedKey(w.profile, "deepseek") === undefined && await page.locator(".permission.connect .pkey").isVisible())
    await page.locator(".permission.connect .pdeny").click()
    check("web: Cancel goes back to the first page", await until(async () => /Connect a model to start/.test(await w.thread())))

    await page.locator(".starters button", { hasText: "GLM" }).click()
    await page.locator(".pkey").fill("test-key-for-glm"); await page.keyboard.press("Enter")
    check("web: a key for another provider moves to a model of that provider", await until(async () => /GLM/.test(await label())), await label())
    check("web: ...stored as typed", storedKey(w.profile, "zai") === "test-key-for-glm")
    check("web: ...and the page now asks what to work on, message kept", await until(async () => /What should we work on/.test(await w.thread())) && await w.box.inputValue() === "fix the login bug", await w.thread())

    await w.box.fill("")
    await page.locator("#provider-btn").click(); await page.keyboard.type("openai gpt"); await page.keyboard.press("Enter")
    check("web: a model with no key, picked in the list, asks for it", await until(async () => /Connect OpenAI/.test(await page.locator(".permission.connect").innerText().catch(() => ""))))
    await page.locator(".permission.connect .pdeny").click()

    const odd = []
    for (const [open, what] of [["/help", "help"], ["/settings", "settings"]]) {
      await w.box.fill(open); await page.keyboard.press("Escape"); await page.keyboard.press("Enter")
      await page.locator("dialog[open]").waitFor(); odd.push(...await oddFonts())
      if (what === "settings") for (const tab of await page.locator("dialog .set-tab").all()) { await tab.click(); odd.push(...await oddFonts()) }
      await page.keyboard.press("Escape"); await delay(250)
    }
    await page.locator("#attach").click(); await page.locator("dialog[open]").waitFor(); odd.push(...await oddFonts()); await page.keyboard.press("Escape")
    check("web: every dialog is in the app's own font", !odd.length, odd.join(" | "))

    await page.setViewportSize({ width: 390, height: 844 }); await delay(400)
    const widths = await page.evaluate(() => ({ model: document.querySelector("#provider-btn .picker-label").getBoundingClientRect().width, mode: document.querySelector("#mode-btn").getBoundingClientRect().width }))
    check("web, on a phone: the model's name gets more room than the mode", widths.model > 95 && widths.mode < 90, JSON.stringify(widths))
    check("web: no page errors", w.errors.filter((line) => !/favicon|Failed to load resource/.test(line)).length === 0, w.errors.join(" | "))
  } finally { await w.close() }
}

const inTerminal = async () => {
  const profile = tempDir("cg-first-tui-")
  const t = await tui({ model, cwd, profile, extraEnv: newPersonEnv(), args: [], cols: 120 })
  const screen = () => plain(t.out.split("\x1b[2J").at(-1)).replace(/\r/g, "")
  try {
    check("terminal, nothing connected: says how to connect one", await until(() => /no model connected yet - \/connect/.test(screen())), screen().slice(-600))
    await t.type("fix the login bug", 300); t.clear(); t.write("\r")
    check("terminal: a first message opens the list of providers", await until(() => /Connect a provider/.test(t.screen())), t.screen().slice(-600))
    await t.type("glm", 400); t.clear(); t.write("\r")
    check("terminal: ...picking one asks for its key, and the message is not in the key field", await until(() => /zai key:/.test(t.screen())) && !/zai key:\s*[\u2022*\u00b7]/.test(t.screen()), t.screen().slice(-300))
    await delay(300); t.clear()
    await t.type("test-key-for-glm", 300); t.write("\r")
    check("terminal: the key is stored exactly as typed", await until(() => storedKey(profile, "zai") !== undefined) && storedKey(profile, "zai") === "test-key-for-glm", JSON.stringify(storedKey(profile, "zai")))
    check("terminal: ...it is now on that provider, with the message back in the box", await until(() => /now on GLM/.test(t.screen())) && /fix the login bug/.test(t.screen()), t.screen().slice(-500))
  } finally { t.kill() }
}

try { await inBrowser(); await inTerminal() } finally { model.close() }
console.log(failed() ? failed() + " FAILED" : "all passed")
process.exit(failed() ? 1 : 0)
