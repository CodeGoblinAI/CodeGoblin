// User pass, web app: the browser panel's tabs, popups and sign-ins, as Shawn met them on X (2026-11-29):
// 1. Back on an older tab, its page is drawn, and an address typed then shows - "I can't get out of the X screen":
//    a tab chosen again stayed behind in Chrome, sent no frames, and the X picture stayed up.
// 2. A popup (a "Sign in with Google" window) closing goes back to the page that opened it.
// 3. Closing every tab leaves an empty one to type in, not the picture of a page that is gone.
// 4. A page is told the person's screen, in a window bigger than itself, as a real browser's is.
// 5. "Open in a window": the page goes to a plain Chrome window on the same profile (for Google, which refuses the
//    panel), the panel says so, and "Bring it back now" brings the same tab back - with a sign-in made just before
//    still there (the panel's Chrome is closed properly, not ended).
// Runs a real Chrome without a window, and for 5 a real Chrome window for a few seconds.
import fs from "node:fs"
import http from "node:http"
import path from "node:path"
import { check, delay, failed, fakeModel, tempDir, web } from "./harness.mjs"

const COLOURS = { "/a": "rgb(255,0,0)", "/b": "rgb(0,0,255)", "/c": "rgb(0,128,0)", "/d": "rgb(255,165,0)", "/e": "rgb(128,0,128)" }
const site = http.createServer((request, response) => {
  response.setHeader("content-type", "text/html; charset=utf-8")
  const url = request.url ?? "/"
  if (url === "/login") response.setHeader("set-cookie", "signedin=yes; Max-Age=86400; Path=/")
  if (url === "/popup") return response.end(`<!doctype html><title>Popup</title><body style="margin:0;background:#ccc"><button id="x" style="position:absolute;left:20px;top:20px;width:200px;height:80px" onclick="window.close()">Close me</button>`)
  const colour = COLOURS[url] ?? "rgb(255,255,255)"
  response.end(`<!doctype html><title>Page ${url}</title><body style="margin:0;background:${colour}">
    <button id="open" style="position:absolute;left:20px;top:20px;width:200px;height:80px" onclick="window.open('/popup','signin','width=420,height=520')">Open popup</button>`)
})
await new Promise((resolve) => site.listen(0, "127.0.0.1", resolve))
const base = `http://127.0.0.1:${site.address().port}`

const model = await fakeModel(() => ({ text: "ok" }))
const project = tempDir("cg-browser-tabs-")
const w = await web({ model, cwd: project, viewport: { width: 1500, height: 900 } })
const waitFor = async (test, ms) => { for (let waited = 0; waited < ms; waited += 150) { if (await test().catch(() => false)) return true; await delay(150) } return false }
const shownTitle = () => w.page.locator(".bp-tab.on span").innerText().catch(() => "")
/** The colour at the middle of the panel's picture, as drawn in the app. */
const pictureColour = () => w.page.evaluate(() => {
  const img = document.getElementById("bp-screen")
  if (!img.naturalWidth) return "none"
  const canvas = document.createElement("canvas")
  canvas.width = img.naturalWidth; canvas.height = img.naturalHeight
  const context = canvas.getContext("2d")
  context.drawImage(img, 0, 0)
  const [r, g, b] = context.getImageData(Math.floor(img.naturalWidth / 2), Math.floor(img.naturalHeight * 0.7), 1, 1).data
  return `rgb(${r},${g},${b})`
})
const near = (got, want) => {
  const a = /rgb\((\d+),(\d+),(\d+)\)/.exec(got), b = /rgb\((\d+),(\d+),(\d+)\)/.exec(want)
  return Boolean(a && b) && [1, 2, 3].every((i) => Math.abs(Number(a[i]) - Number(b[i])) < 24)
}
const go = async (address) => { await w.page.fill("#bp-url", address); await w.page.press("#bp-url", "Enter") }
/** A look into a page of the panel's Chrome, through its DevTools port, as the model's tools would. */
async function inPage(urlEnd, expression) {
  const port = Number(fs.readFileSync(path.join(w.profile, "state", "browser-profile", "DevToolsActivePort"), "utf8").split("\n")[0])
  const target = (await (await fetch(`http://127.0.0.1:${port}/json/list`)).json()).find((each) => each.type === "page" && each.url.endsWith(urlEnd))
  if (!target) return "(no such page)"
  const socket = new WebSocket(target.webSocketDebuggerUrl)
  await new Promise((resolve, reject) => { socket.onopen = resolve; socket.onerror = reject })
  const answer = await new Promise((resolve) => {
    socket.onmessage = (message) => { const data = JSON.parse(String(message.data)); if (data.id === 1) resolve(data.result?.result?.value) }
    socket.send(JSON.stringify({ id: 1, method: "Runtime.evaluate", params: { expression, returnByValue: true } }))
  })
  socket.close()
  return answer
}
async function clickInPicture(x, y) {
  const box = await w.page.locator("#bp-screen").boundingBox()
  const natural = await w.page.evaluate(() => document.getElementById("bp-screen").naturalWidth)
  const css = await w.page.evaluate(() => parseFloat(document.getElementById("bp-screen").style.width))
  const scale = box.width / (css || natural)
  await w.page.mouse.click(box.x + x * scale, box.y + y * scale)
}
const section = async (name, body) => { try { await body() } catch (error) { check(name, false, error.message) } }

try {
  await w.page.click("#browser-toggle")
  check("the panel opens with a tab", await waitFor(async () => (await w.page.locator(".bp-tab").count()) >= 1, 20000))

  await section("tabs", async () => {
    await go(base + "/a")
    check("page a loads and is drawn red", await waitFor(async () => near(await pictureColour(), COLOURS["/a"]), 15000), await pictureColour())
    await w.page.click(".bp-new")
    await waitFor(async () => (await w.page.locator(".bp-tab").count()) === 2, 5000)
    await go(base + "/b")
    check("a new tab with page b is drawn blue", await waitFor(async () => near(await pictureColour(), COLOURS["/b"]), 15000), await pictureColour())
    await w.page.locator(".bp-tab", { hasText: "Page /a" }).click()
    check("going back to the older tab draws it again", await waitFor(async () => near(await pictureColour(), COLOURS["/a"]), 6000), await pictureColour())
    check("and Chrome has it in front, not hidden", (await inPage("/a", "document.visibilityState")) === "visible")
    await go(base + "/c")
    check("an address typed there shows its page, not the last tab's picture", await waitFor(async () => near(await pictureColour(), COLOURS["/c"]), 15000), await pictureColour())
    check("and the tab says so", /Page \/c/.test(await shownTitle()), await shownTitle())
  })

  await section("screen", async () => {
    const app = await w.page.evaluate(() => ({ width: screen.width, height: screen.height }))
    const seen = await inPage("/c", "JSON.stringify({ sw: screen.width, sh: screen.height, ow: outerWidth, oh: outerHeight, iw: innerWidth, ih: innerHeight })")
    const page = JSON.parse(seen || "{}")
    check("a page is told the person's screen, not 800 x 600", page.sw === app.width && page.sh === app.height, `${seen} app ${JSON.stringify(app)}`)
    check("in a window bigger than the page, as a browser's is", page.ow > page.iw && page.oh > page.ih, seen)
  })

  await section("popup", async () => {
    await w.page.click(".bp-new")
    await go(base + "/d")
    await waitFor(async () => /Page \/d/.test(await shownTitle()), 10000)
    await w.page.click(".bp-new")
    await go(base + "/e")
    await waitFor(async () => /Page \/e/.test(await shownTitle()), 10000)
    await w.page.locator(".bp-tab", { hasText: "Page /d" }).click()
    await waitFor(async () => near(await pictureColour(), COLOURS["/d"]), 6000)
    await clickInPicture(120, 60)
    check("a popup the page opens is shown", await waitFor(async () => /Popup/.test(await shownTitle()), 8000), await shownTitle())
    await waitFor(async () => near(await pictureColour(), "rgb(204,204,204)"), 5000)
    await clickInPicture(120, 60)
    check("closed, the page that opened it is shown again - not the last tab", await waitFor(async () => /Page \/d/.test(await shownTitle()), 8000), await shownTitle())
    check("and drawn", await waitFor(async () => near(await pictureColour(), COLOURS["/d"]), 6000), await pictureColour())
  })

  await section("all closed", async () => {
    for (let tries = 0; tries < 10 && (await w.page.locator(".bp-tab").count()) > 0; tries++) {
      const before = await w.page.locator(".bp-tab").count()
      await w.page.locator(".bp-tab b").first().click()
      await waitFor(async () => (await w.page.locator(".bp-tab").count()) !== before || before === 1, 3000)
      if (before === 1) break
    }
    check("closing every tab leaves an empty one", await waitFor(async () => (await w.page.locator(".bp-tab").count()) === 1 && !/Page/.test(await shownTitle()), 6000), String(await w.page.locator(".bp-tab").count()) + " " + await shownTitle())
    check("with no picture of a page that is gone", await waitFor(async () => { const now = await pictureColour(); return now === "none" || !Object.values(COLOURS).some((colour) => near(now, colour)) }, 6000), await pictureColour())
    await go(base + "/b")
    check("and an address typed in it loads", await waitFor(async () => near(await pictureColour(), COLOURS["/b"]), 15000), await pictureColour())
  })

  await section("window", async () => {
    await go(base + "/login")
    await waitFor(async () => /Page \/login/.test(await shownTitle()), 10000)
    check("the sign-in's cookie is set in the panel", /signedin=yes/.test(String(await inPage("/login", "document.cookie"))))
    await w.page.click("#bp-window")
    check("Open in a window: the panel says the page is out in a window", await waitFor(async () => /open in a Chrome window of its own/.test(await w.page.locator("#bp-status").innerText()), 10000), await w.page.locator("#bp-status").innerText().catch(() => ""))
    await delay(2500)
    await w.page.getByText("Bring it back now").click()
    check("Bring it back now: the same page comes back to the panel", await waitFor(async () => /Page \/login/.test(await shownTitle()), 25000), await shownTitle())
    check("still signed in", /signedin=yes/.test(String(await inPage("/login", "document.cookie"))), String(await inPage("/login", "document.cookie")))
  })

  check("no console errors", w.errors.length === 0, w.errors.join(" | "))
} catch (error) { check("browser tabs pass", false, error.message) } finally {
  await w.close()
  model.close()
  site.close()
}
console.log(failed() ? `\n${failed()} failed` : "\nall passed")
process.exit(failed() ? 1 : 0)
