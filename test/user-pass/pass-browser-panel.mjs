// User pass, web app: the browser beside the conversation. Shawn: "in CGN Web we should just have an integrated
// browser. There's no need to do the browser command" - as Antigravity, Claude and Codex have one.
// 1. The globe button opens the panel; a page loads in it from the address bar; a click and typing in the picture
//    reach the page (checked by what the page then shows).
// 2. The model opens it itself (open_browser) and reads the page with its browser tools - the same Chrome.
// 3. A link in an answer to this computer (the dev server the model started) opens in the panel; one to the web
//    is a plain link, its full stop left out.
// 4. Closing it ends that Chrome.
// Runs a real Chrome (no window) and the DevTools MCP server (npx; cached after the first run).
import fs from "node:fs"
import http from "node:http"
import path from "node:path"
import { pathToFileURL } from "node:url"
import { check, failed, fakeModel, tempDir, web, delay } from "./harness.mjs"

// A page that sends the browser on to CodeGoblin's own page, and a project file that sends it to a file outside.
let appUrl = ""
const project = tempDir("cg-browser-panel-")
const outside = path.join(tempDir("cg-browser-outside-"), "outside.txt")
fs.writeFileSync(outside, "OUTSIDE-CONTENT-7731")
fs.writeFileSync(path.join(project, "hop.html"), `<!doctype html><meta http-equiv="refresh" content="0;url=${pathToFileURL(outside).href}"><title>hop</title>`)
const site = http.createServer((request, response) => {
  response.setHeader("content-type", "text/html; charset=utf-8")
  if (request.url === "/to-app") return response.end(`<!doctype html><meta http-equiv="refresh" content="0;url=${appUrl}"><title>to app</title>`)
  response.end(`<!doctype html><title>Panel test page</title><body style="margin:0;font:20px sans-serif">
    <h1 style="margin:10px">Panel test page</h1>
    <button id="go" style="position:absolute;left:40px;top:90px;width:220px;height:70px;font-size:20px" onclick="document.title='Clicked';this.textContent='clicked it'">Press me</button>
    <input id="field" style="position:absolute;left:40px;top:200px;width:300px;height:40px;font-size:20px" oninput="document.title='Typed '+this.value">
  </body>`)
})
await new Promise((resolve) => site.listen(0, "127.0.0.1", resolve))
const pageUrl = `http://127.0.0.1:${site.address().port}/`

let snapshot = ""
const strays = []
const navigations = []
const model = await fakeModel((sent) => {
  const last = sent.messages.at(-1)
  const said = String(sent.messages.filter((m) => m.role === "user").at(-1)?.content ?? "")
  const called = sent.messages.filter((m) => m.role === "assistant" && m.tool_calls?.length).at(-1)?.tool_calls?.[0]?.function?.name
  if (last?.role === "tool" && /browser panel is open/.test(String(last.content))) return { tool: "mcp__browser__take_snapshot", args: {} }
  if (last?.role === "tool" && called === "mcp__browser__navigate_page") { navigations.push(String(last.content)); return { tool: "mcp__browser__take_snapshot", args: {} } }
  if (last?.role === "tool" && /^(hop|to the app)/.test(said)) { strays.push(String(last.content)); return { text: "looked" } }
  if (last?.role === "tool") { snapshot = String(last.content); return { text: "I read the page." } }
  if (/^to the app/.test(said)) return { tool: "mcp__browser__navigate_page", args: { url: pageUrl + "to-app" } }
  if (/^hop/.test(said)) return { tool: "mcp__browser__navigate_page", args: { url: pathToFileURL(path.join(project, "hop.html")).href } }
  if (/look at the page/.test(said)) return { tool: "open_browser", args: { url: pageUrl } }
  if (/where is it/.test(said)) return { text: `It is running at ${pageUrl}second_page_x and the docs are at https://example.com/a_b_c/?q=1&r=2.` }
  return { text: "ok" }
})

const w = await web({ model, cwd: project, viewport: { width: 1500, height: 900 } })
appUrl = w.page.url()
const titleOfTab = () => w.page.locator(".bp-tab.on span").innerText().catch(() => "")
const waitFor = async (test, ms, label) => { for (let waited = 0; waited < ms; waited += 200) { if (await test()) return true; await delay(200) } return false }
try {
  await w.page.click("#mode-btn"); await w.page.waitForTimeout(300)
  await w.page.getByText("Full access", { exact: false }).first().click(); await w.page.waitForTimeout(300)

  // --- 1. the person opens it and uses it ---
  await w.page.click("#browser-toggle")
  check("the globe button opens the panel beside the conversation", await w.page.locator("#browser-panel").isVisible())
  check("Chrome starts in it, with a tab", await waitFor(async () => (await w.page.locator(".bp-tab").count()) >= 1, 20000), await w.page.locator("#bp-status").innerText().catch(() => ""))
  await w.page.fill("#bp-url", pageUrl.replace("http://", ""))
  await w.page.press("#bp-url", "Enter")
  check("an address typed in the bar loads in the panel", await waitFor(async () => /Panel test page/.test(await titleOfTab()), 15000), await titleOfTab())
  check("and its picture is drawn", await waitFor(() => w.page.evaluate(() => (document.getElementById("bp-screen").naturalWidth || 0) > 300), 8000))
  const box = await w.page.locator("#bp-screen").boundingBox()
  const frame = await w.page.evaluate(() => ({ w: document.getElementById("bp-screen").naturalWidth, h: document.getElementById("bp-screen").naturalHeight }))
  const scale = Math.min(box.width / frame.w, box.height / frame.h)
  await w.page.mouse.click(box.x + 150 * scale, box.y + 125 * scale)
  check("a click on the picture presses the button in the page", await waitFor(async () => (await titleOfTab()) === "Clicked", 6000), await titleOfTab())
  await w.page.mouse.click(box.x + 190 * scale, box.y + 220 * scale)
  await w.page.keyboard.type("hello")
  check("typing with the page focused types into it", await waitFor(async () => (await titleOfTab()) === "Typed hello", 6000), await titleOfTab())

  // --- 2. the model opens it and reads it with its own tools ---
  await w.send("look at the page", 1500)
  check("the model's open_browser and snapshot reach the same page", await waitFor(async () => /Panel test page/.test(snapshot), 120000), snapshot.slice(0, 200) || "(no snapshot yet)")
  check("the model's turn ends with its answer", await waitFor(async () => /I read the page/.test(await w.thread()), 10000))

  // --- 3. links in an answer ---
  await w.send("where is it", 1200)
  const links = await w.page.locator("a.answer-link").evaluateAll((all) => all.map((a) => ({ href: a.getAttribute("href"), text: a.textContent, local: a.classList.contains("local") })))
  check("addresses in an answer are links", links.length === 2, JSON.stringify(links))
  check("the one on this computer opens beside the conversation", links[0]?.local === true && links[0]?.href === pageUrl + "second_page_x", JSON.stringify(links[0]))
  check("the web one is a plain link, its underscores not read as italics, its full stop left out", links[1]?.local === false && links[1]?.href === "https://example.com/a_b_c/?q=1&r=2", JSON.stringify(links[1]))
  const before = await w.page.locator(".bp-tab").count()
  await w.page.locator("a.answer-link.local").click()
  check("clicking it opens it in the panel, in a tab of its own", await waitFor(async () => (await w.page.locator(".bp-tab").count()) === before + 1 && /second_page_x/.test(await w.page.locator(".bp-tab.on").getAttribute("title").catch(() => "")), 8000), await w.page.locator(".bp-tab.on").getAttribute("title").catch(() => ""))
  check("and the app stays where it was", /^http:\/\/localhost:\d+\/?$/.test(w.page.url()), w.page.url())

  // --- 2b. a page that goes somewhere by itself is not read there ---
  // Only the address the model names was checked: a redirect to CodeGoblin's own page (whose /api/shell runs
  // anything) or from a project file to a file outside the project was read by the next snapshot.
  await w.send("to the app please", 1500)
  // Caught during the navigation or at the next look - either way the model is told, and nothing of the page is read.
  check("a page that redirects to CodeGoblin's own page is not read there", await waitFor(async () => strays.length >= 1, 60000) && /by itself/.test((navigations[0] ?? "") + strays[0]) && !/ask the goblin/i.test(strays[0]), ((navigations[0] ?? "") + " || " + (strays[0] ?? "(nothing yet)")).slice(0, 400))
  await w.send("hop to the project page", 1500)
  check("a project file that redirects to a file outside the project is not read there", await waitFor(async () => strays.length >= 2, 60000) && !strays[1].includes("OUTSIDE-CONTENT-7731") && !(navigations[1] ?? "").includes("OUTSIDE-CONTENT-7731"), (strays[1] ?? "(nothing yet)").slice(0, 300))

  // --- 4. closing it ends Chrome ---
  await w.page.click("#bp-close")
  check("closing hides the panel", !(await w.page.locator("#browser-panel").isVisible()))
  const status = await w.page.evaluate(() => fetch("/api/browser").then((r) => r.json()))
  check("and the model's browser tools go with it", status.mode === "off", JSON.stringify(status))
  check("no console errors", w.errors.length === 0, w.errors.join(" | "))
} catch (error) { check("browser panel pass", false, error.message) } finally { await w.close() }
model.close()
site.close()
console.log(failed() ? `\n${failed()} failed` : "\nall passed")
process.exit(failed() ? 1 : 0)
