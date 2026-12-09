// User pass, web app: the model's cursor in the browser panel. Shawn: "Codex and Anti-Gravity have this thing where
// it's basically just an overlay ... a cursor on the browser screen that kind of shows where the model is clicking."
// A fake model drives a real page through the DevTools MCP server: while it does, the panel has a green edge and a
// word at the top, and a cursor goes to what it pressed and to the field it filled, with a ring at the press. The
// person's own click meanwhile does not move it. When the answer ends, all of it goes.
// Runs a real Chrome (no window) and the DevTools MCP server (npx; cached after the first run).
import http from "node:http"
import { check, failed, fakeModel, tempDir, web, delay } from "./harness.mjs"

const site = http.createServer((request, response) => {
  response.setHeader("content-type", "text/html; charset=utf-8")
  response.end(`<!doctype html><title>Cursor test page</title><body style="margin:0;font:20px sans-serif">
    <h1 style="margin:10px">Cursor test page</h1>
    <button id="go" style="position:absolute;left:40px;top:90px;width:220px;height:70px;font-size:20px" onclick="document.title='Clicked'">Press me</button>
    <input id="field" aria-label="Name" style="position:absolute;left:40px;top:300px;width:300px;height:40px;font-size:20px" oninput="document.title='Typed '+this.value">
  </body>`)
})
await new Promise((resolve) => site.listen(0, "127.0.0.1", resolve))
const pageUrl = `http://127.0.0.1:${site.address().port}/`

let snapshot = ""
let pausedAfterClick = false
const model = await fakeModel(async (sent) => {
  const last = sent.messages.at(-1)
  const called = sent.messages.filter((m) => m.role === "assistant" && m.tool_calls?.length).at(-1)?.tool_calls?.[0]?.function?.name
  if (last?.role === "user") return { tool: "open_browser", args: { url: pageUrl } }
  if (called === "open_browser") return { tool: "mcp__browser__take_snapshot", args: {} }
  if (called === "mcp__browser__take_snapshot") {
    snapshot = String(last.content)
    const button = /uid=(\S+) button "Press me"/.exec(snapshot)?.[1]
    await delay(600)
    return { tool: "mcp__browser__click", args: { uid: button } }
  }
  if (called === "mcp__browser__click") {
    // Long enough for the person to click somewhere too (the pass does, below).
    pausedAfterClick = true
    await delay(3500)
    const field = /uid=(\S+) textbox "Name"/.exec(snapshot)?.[1]
    return { tool: "mcp__browser__fill", args: { uid: field, value: "hi" } }
  }
  if (called === "mcp__browser__fill") { await delay(1500); return { text: "done" } }
  return { text: "ok" }
})

const w = await web({ model, cwd: tempDir("cg-agent-cursor-"), viewport: { width: 1500, height: 900 } })
const titleOfTab = () => w.page.locator(".bp-tab.on span").innerText().catch(() => "")
const waitFor = async (test, ms) => { for (let waited = 0; waited < ms; waited += 150) { if (await test()) return true; await delay(150) } return false }
/** Where on the screen a point of the page is drawn, and where the cursor is. */
const onScreen = (x, y) => w.page.evaluate(([x, y]) => {
  const box = document.getElementById("bp-screen").getBoundingClientRect()
  const scale = box.width / document.getElementById("bp-screen").naturalWidth
  return { x: box.left + x * scale, y: box.top + y * scale }
}, [x, y])
const cursor = () => w.page.evaluate(() => {
  const el = document.querySelector(".bp-cursor")
  if (!el) return null
  const box = el.getBoundingClientRect()
  return { x: box.left, y: box.top, gone: el.classList.contains("gone") }
})
const near = (a, b, by = 8) => a && b && Math.abs(a.x - b.x) <= by && Math.abs(a.y - b.y) <= by
try {
  await w.page.click("#mode-btn"); await w.page.waitForTimeout(300)
  await w.page.getByText("Full access", { exact: false }).first().click(); await w.page.waitForTimeout(300)
  await w.page.click("#browser-toggle")
  check("the panel opens", await waitFor(async () => (await w.page.locator(".bp-tab").count()) >= 1, 20000))
  // Count the rings drawn at presses as they come and go.
  await w.page.evaluate(() => {
    window.__rings = 0
    new MutationObserver((changes) => { for (const change of changes) for (const node of change.addedNodes) if (node.classList?.contains("bp-press")) window.__rings++ }).observe(document.getElementById("bp-view"), { childList: true })
  })
  check("no edge before the model drives", !(await w.page.locator("#bp-view.agent-driving").count()))

  await w.send("drive the page", 600)
  check("while the model uses the browser, the page has the green edge", await waitFor(async () => (await w.page.locator("#bp-view.agent-driving").count()) === 1, 60000))
  const label = await w.page.evaluate(() => getComputedStyle(document.getElementById("bp-view"), "::before").content)
  check("and says the goblin is using it", /goblin is using this page/.test(label), label)

  check("the model's click reaches the page", await waitFor(async () => (await titleOfTab()) === "Clicked", 90000), await titleOfTab())
  const button = await onScreen(150, 125)
  check("the cursor goes to the button it pressed", await waitFor(async () => near(await cursor(), button) && !(await cursor()).gone, 3000), JSON.stringify({ cursor: await cursor(), button }))
  check("a ring shows the press", (await w.page.evaluate(() => window.__rings)) >= 1, String(await w.page.evaluate(() => window.__rings)))
  await w.page.screenshot({ path: process.env.CURSOR_SHOT || tempDir("cg-cursor-shot-") + "/cursor.png" }).catch(() => {})

  // The person clicks somewhere else meanwhile: that is theirs, not the model's.
  await waitFor(async () => pausedAfterClick, 5000)
  const elsewhere = await onScreen(700, 500)
  await w.page.mouse.click(elsewhere.x, elsewhere.y)
  await delay(700)
  check("the person's own click does not move the model's cursor", near(await cursor(), button), JSON.stringify({ cursor: await cursor(), button }))

  check("the model's typing reaches the field", await waitFor(async () => (await titleOfTab()) === "Typed hi", 30000), await titleOfTab())
  const field = await onScreen(64, 320)
  check("and the cursor goes to the field it filled", await waitFor(async () => near(await cursor(), field, 10), 3000), JSON.stringify({ cursor: await cursor(), field }))

  check("the answer ends", await waitFor(async () => /\bdone\b/.test(await w.thread()), 15000))
  check("then the edge goes", await waitFor(async () => (await w.page.locator("#bp-view.agent-driving").count()) === 0, 4000))
  check("and so does the cursor", await waitFor(async () => (await cursor())?.gone === true, 4000), JSON.stringify(await cursor()))
  check("no console errors", w.errors.length === 0, w.errors.join(" | "))
} catch (error) { check("agent cursor pass", false, error.stack || error.message) } finally { await w.close() }
model.close()
site.close()
console.log(failed() ? `\n${failed()} failed` : "\nall passed")
process.exit(failed() ? 1 : 0)
