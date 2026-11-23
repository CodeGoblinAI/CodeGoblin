// User pass, web app: mash buttons in the browser panel. Shawn could not type a period in it ("with enough mashed
// buttons, you may have found that the period button doesn't work"), and it looked blurry. Every key a person
// presses in a page is pressed here, and checked by what the page itself then holds - read over the panel Chrome's
// own DevTools port, not from the picture.
//   1. every printable character, Enter, Tab, editing keys, the numpad, shortcuts (select all, undo, word delete)
//   2. the mouse: double and triple click, drag to select, hover, right click, the wheel
//   3. copy out of the page and paste into it
//   4. a dropdown (<select>), which a Chrome without a window draws nowhere
//   5. the picture is sharp: one image pixel per screen pixel, at 100% and at 125% display scaling
//   6. keys typed in the page stay in the page (Escape, Ctrl+O, Ctrl+` are the app's shortcuts elsewhere)
//   7. an upload button asks for a file and the page gets it; a download is saved and said so
//   8. the browser's own keys: Ctrl+L, F5, Alt+Left, the mouse's back button; AltGr types its character
//   9. a page that keeps moving is sent as JPEG, and as PNG again once still
// Uses the Windows clipboard (the panel's Chrome shares it): what was on it is put back at the end.
import http from "node:http"
import fs from "node:fs"
import path from "node:path"
import { execFileSync } from "node:child_process"
import { check, failed, fakeModel, tempDir, web, delay } from "./harness.mjs"

const PRINTABLE = Array.from({ length: 95 }, (_, i) => String.fromCharCode(32 + i)).join("")

const site = http.createServer((request, response) => {
  if (request.url === "/file.txt") { response.setHeader("content-type", "text/plain"); response.end("downloaded words"); return }
  if (request.url === "/moving") { response.setHeader("content-type", "text/html"); response.end(`<title>Moving</title><style>@keyframes spin { to { transform: rotate(360deg) } }</style><div id="m" style="width:200px;height:200px;margin:40px;background:linear-gradient(90deg,red,blue);animation:spin .8s linear infinite"></div><p style="font:14px Arial">still words</p>`); return }
  if (request.url === "/second") { response.setHeader("content-type", "text/html"); response.end("<title>Second</title><p>second page"); return }
  response.setHeader("content-type", "text/html; charset=utf-8")
  response.end(`<!doctype html><title>Keys</title><body style="margin:0;font:16px Arial,sans-serif;color:#000;background:#fff">
    <textarea id="t" style="position:absolute;left:20px;top:20px;width:520px;height:110px;font:15px Consolas,monospace"></textarea>
    <input id="a" style="position:absolute;left:20px;top:150px;width:240px;height:28px;font:15px Arial">
    <input id="b" style="position:absolute;left:280px;top:150px;width:240px;height:28px;font:15px Arial">
    <select id="s" style="position:absolute;left:20px;top:200px;width:200px;height:30px;font:15px Arial"><option>one</option><option>two</option><option>three</option><option>four</option></select>
    <p id="p" style="position:absolute;left:20px;top:250px;margin:0;font:18px Arial">copy these words please</p>
    <div id="menu" style="position:absolute;left:20px;top:290px;width:200px;height:40px;background:#ddd">hover me</div>
    <p id="small" style="position:absolute;left:20px;top:345px;margin:0;font:11px Arial">Small grey text that should read sharply at any size: 0123456789 abcdefghijklmnopqrstuvwxyz</p>
    <input type="file" id="f" multiple style="position:absolute;left:20px;top:380px">
    <a id="dl" href="/file.txt" download="notes.txt" style="position:absolute;left:20px;top:420px;font:16px Arial">download notes</a>
    <a id="next" href="/second" style="position:absolute;left:220px;top:420px;font:16px Arial">second page</a>
    <div style="height:3000px"></div>
    <script>
      window.keys = []; window.hovered = false; window.ctx = false
      addEventListener("keydown", (e) => keys.push([e.key, e.code, e.keyCode]))
      addEventListener("contextmenu", () => { window.ctx = true })
      document.getElementById("menu").onmouseenter = () => { window.hovered = true }
    </script>`)
})
await new Promise((resolve) => site.listen(0, "127.0.0.1", resolve))
const pageUrl = `http://127.0.0.1:${site.address().port}/`

// --- the Windows clipboard, kept and put back ---
const scratch = tempDir("cg-keys-clip-")
const clip = (verb) => {
  const script = verb === "save"
    ? `Add-Type -AssemblyName System.Windows.Forms; $i=[Windows.Forms.Clipboard]::GetImage(); if ($i) { $i.Save('${scratch}\\clip.png'); 'image' } elseif ([Windows.Forms.Clipboard]::ContainsText()) { [IO.File]::WriteAllText('${scratch}\\clip.txt',[Windows.Forms.Clipboard]::GetText()); 'text' } else { 'empty' }`
    // Another program can hold the clipboard for a moment: tried again rather than left with the test's text on it.
    : `Add-Type -AssemblyName System.Windows.Forms; Add-Type -AssemblyName System.Drawing; $done = 'could not put it back'; for ($n = 0; $n -lt 20; $n++) { try { if (Test-Path '${scratch}\\clip.png') { [Windows.Forms.Clipboard]::SetImage([Drawing.Image]::FromFile('${scratch}\\clip.png')); $done = 'image back' } elseif (Test-Path '${scratch}\\clip.txt') { [Windows.Forms.Clipboard]::SetText([IO.File]::ReadAllText('${scratch}\\clip.txt')); $done = 'text back' } else { $done = 'was empty' }; break } catch { Start-Sleep -Milliseconds 250 } }; $done`
  return execFileSync("powershell.exe", ["-NoProfile", "-STA", "-Command", script], { encoding: "utf8" }).trim()
}
const kept = clip("save")
console.log("clipboard kept:", kept)

const model = await fakeModel(() => ({ text: "ok" }))
const scale = Number(process.argv[2] || 1)
const downloads = tempDir("cg-keys-downloads-")
const w = await web({ model, cwd: tempDir("cg-browser-keys-"), viewport: { width: 1500, height: 900 }, scale, extraEnv: { CODEGOBLIN_DOWNLOADS: downloads } })

/** The page in the panel's Chrome, read over its own DevTools port. */
let remoteSocket, remoteId = 0
const remoteCalls = new Map()
async function remote(expression) {
  if (!remoteSocket) {
    const port = Number(fs.readFileSync(path.join(w.profile, "state", "browser-profile", "DevToolsActivePort"), "utf8").split("\n")[0])
    const pages = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json()
    const target = pages.find((each) => each.type === "page" && each.url.startsWith(pageUrl))
    if (!target) throw new Error("the test page is not open in the panel's Chrome")
    remoteSocket = new WebSocket(target.webSocketDebuggerUrl)
    await new Promise((resolve, reject) => { remoteSocket.onopen = resolve; remoteSocket.onerror = reject })
    remoteSocket.onmessage = (message) => { const data = JSON.parse(message.data); remoteCalls.get(data.id)?.(data); remoteCalls.delete(data.id) }
  }
  const id = ++remoteId
  remoteSocket.send(JSON.stringify({ id, method: "Runtime.evaluate", params: { expression, returnByValue: true } }))
  const answer = await new Promise((resolve) => remoteCalls.set(id, resolve))
  return answer.result?.result?.value
}
const waitFor = async (test, ms = 4000) => { for (let waited = 0; waited < ms; waited += 100) { if (await test()) return true; await delay(100) } return false }
/** What read() gives once test() holds of it - the panel's input reaches the page a moment after it is made - or the last it gave. */
async function until(read, test, ms = 4000) {
  let last
  for (let waited = 0; waited < ms; waited += 100) { last = await read().catch((error) => "(" + error.message + ")"); if (test(last)) return last; await delay(100) }
  return last
}
async function expect(name, read, test, ms) {
  const last = await until(read, (got) => { try { return test(got) } catch { return false } }, ms)
  let ok = false
  try { ok = test(last) } catch {}
  check(name, ok, JSON.stringify(typeof last === "string" && last.length > 60 ? "…" + last.slice(-60) : last))
}
/** Where a point of the page is on the app's screen. */
async function at(x, y) {
  const box = await w.page.locator("#bp-screen").boundingBox()
  const width = await remote("innerWidth")
  const ratio = box.width / width
  return { x: box.x + x * ratio, y: box.y + y * ratio }
}
async function click(x, y, options = {}) { const point = await at(x, y); await w.page.mouse.click(point.x, point.y, options) }
const value = (id) => remote(`document.getElementById(${JSON.stringify(id)}).value`)
const section = async (name, body) => { try { await body() } catch (error) { check(name, false, error.message) } }

try {
  await w.page.click("#browser-toggle")
  check("the panel opens with a tab", await waitFor(async () => (await w.page.locator(".bp-tab").count()) >= 1, 20000))
  await w.page.fill("#bp-url", pageUrl)
  await w.page.press("#bp-url", "Enter")
  check("the test page loads", await waitFor(async () => /Keys/.test(await w.page.locator(".bp-tab.on span").innerText().catch(() => "")), 15000))
  await waitFor(() => w.page.evaluate(() => (document.getElementById("bp-screen").naturalWidth || 0) > 300), 8000)
  await delay(500)

  // --- 1. keys ---
  await section("typing", async () => {
    await click(200, 60)
    await w.page.keyboard.type(PRINTABLE)
    const typed = await until(() => value("t"), (text) => text === PRINTABLE)
    const missing = [...PRINTABLE].filter((char) => !String(typed).includes(char))
    check("every printable character types as itself", typed === PRINTABLE, missing.length ? "missing: " + JSON.stringify(missing.join("")) + " got " + JSON.stringify(typed) : JSON.stringify(typed))
    check("the period in particular", String(typed).includes("."), JSON.stringify(typed))
    await w.page.keyboard.press("Enter")
    await w.page.keyboard.type("line two.")
    await expect("Enter makes a new line", () => value("t"), (text) => text.endsWith("\nline two."))
    await w.page.keyboard.press("Backspace"); await w.page.keyboard.press("Backspace")
    await expect("Backspace deletes back", () => value("t"), (text) => text.endsWith("\nline tw"))
    await w.page.keyboard.press("Home"); await w.page.keyboard.type(">")
    await expect("Home goes to the line's start", () => value("t"), (text) => text.endsWith("\n>line tw"))
    await w.page.keyboard.press("ArrowRight"); await w.page.keyboard.press("Delete")
    await expect("an arrow moves and Delete deletes forward", () => value("t"), (text) => text.endsWith("\n>lne tw"))
    await w.page.keyboard.press("End"); await w.page.keyboard.press("Shift+Home"); await w.page.keyboard.type("swapped")
    await expect("Shift+Home selects, typing replaces it", () => value("t"), (text) => text.endsWith("\nswapped"))
    await w.page.keyboard.press("Control+Backspace")
    await expect("Ctrl+Backspace deletes a word", () => value("t"), (text) => text.endsWith("\n"))
    await w.page.keyboard.press("Control+a"); await w.page.keyboard.type("all gone")
    await expect("Ctrl+A selects all", () => value("t"), (text) => text === "all gone")
    await w.page.keyboard.press("Control+z")
    await expect("Ctrl+Z undoes", () => value("t"), (text) => text !== "all gone")
  })
  await section("tab and numpad", async () => {
    await click(100, 164)
    await expect("a click puts the caret in a field", () => remote("document.activeElement.id"), (id) => id === "a")
    await w.page.keyboard.type("x")
    await w.page.keyboard.press("Tab")
    await expect("Tab moves to the next field in the page", () => remote("document.activeElement.id"), (id) => id === "b")
    check("and the panel keeps the keyboard", await w.page.evaluate(() => document.activeElement?.id === "bp-view"), await w.page.evaluate(() => document.activeElement?.id))
    await w.page.keyboard.press("Shift+Tab")
    await expect("Shift+Tab moves back", () => remote("document.activeElement.id"), (id) => id === "a")
    await w.page.keyboard.press("End")
    // As a keyboard with Num Lock on sends them (Playwright's own keypad is Num Lock off: Numpad1 is End).
    await w.page.evaluate(() => {
      const view = document.getElementById("bp-view")
      for (const [key, code, keyCode] of [["1", "Numpad1", 97], [".", "NumpadDecimal", 110], ["5", "Numpad5", 101], ["+", "NumpadAdd", 107], ["*", "NumpadMultiply", 106], ["-", "NumpadSubtract", 109], ["/", "NumpadDivide", 111]]) {
        for (const type of ["keydown", "keyup"]) view.dispatchEvent(new KeyboardEvent(type, { key, code, keyCode, location: 3, bubbles: true, cancelable: true }))
      }
    })
    await expect("the numpad types", () => value("a"), (text) => text === "x1.5+*-/")
  })
  await section("keys stay in the page", async () => {
    await click(100, 164)
    await remote("keys.length = 0")
    await w.page.keyboard.press("Escape")
    await w.page.keyboard.press("Control+o")
    await w.page.keyboard.press("Control+Backquote")
    await delay(300)
    const seen = (await remote("keys")).map((key) => key[0])
    check("Escape, Ctrl+O and Ctrl+` reach the page", ["Escape", "o", "`"].every((key) => seen.includes(key)), JSON.stringify(seen))
    check("the app's terminal did not open", await w.page.evaluate(() => document.getElementById("terminal-panel")?.hidden !== false))
    check("the browser panel is still open", await w.page.locator("#browser-panel").isVisible())
  })

  // --- 2. the mouse ---
  await section("mouse", async () => {
    await click(40, 260, { clickCount: 2 })
    await expect("a double click selects a word", () => remote("getSelection().toString().trim()"), (text) => text === "copy")
    await click(60, 260, { clickCount: 3 })
    await expect("a triple click selects the line", () => remote("getSelection().toString()"), (text) => /copy these words please/.test(text))
    const from = await at(22, 260), to = await at(120, 260)
    await w.page.mouse.move(from.x, from.y); await w.page.mouse.down(); await w.page.mouse.move(to.x, to.y, { steps: 8 }); await w.page.mouse.up()
    check("a drag selects", String(await remote("getSelection().toString()")).length >= 5, JSON.stringify(await remote("getSelection().toString()")))
    const over = await at(100, 310)
    await w.page.mouse.move(over.x, over.y, { steps: 4 })
    check("hovering reaches the page", await waitFor(() => remote("hovered"), 2000))
    await click(100, 310, { button: "right" })
    check("a right click reaches the page", await waitFor(() => remote("ctx"), 2000))
    const wheel = await at(300, 500)
    await w.page.mouse.move(wheel.x, wheel.y); await w.page.mouse.wheel(0, 600)
    check("the wheel scrolls the page", await waitFor(async () => (await remote("scrollY")) > 100, 3000), String(await remote("scrollY")))
    await remote("scrollTo(0, 0)"); await delay(300)
  })

  // --- 3. copy and paste ---
  await section("clipboard", async () => {
    await click(60, 260, { clickCount: 3 })
    await w.page.keyboard.press("Control+c")
    await delay(500)
    const copied = await w.page.evaluate(() => navigator.clipboard.readText()).catch((error) => "(" + error.message + ")")
    check("Ctrl+C copies the page's selection", /copy these words please/.test(copied), JSON.stringify(copied))
    await w.page.evaluate(() => navigator.clipboard.writeText("pasted in."))
    await click(380, 164)
    await w.page.keyboard.press("Control+a"); await w.page.keyboard.press("Delete")
    await w.page.keyboard.press("Control+v")
    check("Ctrl+V pastes into the page", await waitFor(async () => (await value("b")) === "pasted in."), JSON.stringify(await value("b")))
  })

  // --- 4. a dropdown ---
  await section("dropdown", async () => {
    await click(110, 215)
    await delay(600)
    const offered = await w.page.locator(".bp-choices button, .bp-choices [role=option]").allInnerTexts().catch(() => [])
    check("clicking a dropdown shows its choices", offered.join(",").includes("three"), JSON.stringify(offered))
    if (offered.length) await w.page.locator(".bp-choices").getByText("three", { exact: true }).click()
    check("choosing one sets it in the page", await waitFor(async () => (await value("s")) === "three", 2000), String(await value("s")))
    check("and the page hears the change", await remote("document.getElementById('s').selectedIndex") === 2)
  })

  // --- 4b. the dropdown by keyboard, and closed without a choice ---
  await section("dropdown keys", async () => {
    await click(110, 215)
    await waitFor(async () => (await w.page.locator(".bp-choices").count()) === 1, 2000)
    await w.page.keyboard.press("ArrowUp")
    await w.page.keyboard.press("Enter")
    check("arrows and Enter choose in the list", await waitFor(async () => (await value("s")) === "two", 2000), String(await value("s")))
    await click(110, 215)
    await waitFor(async () => (await w.page.locator(".bp-choices").count()) === 1, 2000)
    await w.page.keyboard.press("Escape")
    check("Escape closes it", (await w.page.locator(".bp-choices").count()) === 0)
    check("and leaves the choice", (await value("s")) === "two", String(await value("s")))
  })

  // --- 7. files in and out ---
  await section("upload", async () => {
    const file = path.join(scratch, "upload me.txt")
    fs.writeFileSync(file, "hello from the panel")
    const chooser = w.page.waitForEvent("filechooser", { timeout: 6000 })
    await click(60, 390)
    const picked = await chooser.catch(() => null)
    check("an upload button in the page asks for a file", !!picked)
    if (picked) {
      check("as many as the page takes", picked.isMultiple())
      await picked.setFiles(file)
      check("the page gets the file, with its name", await waitFor(async () => (await remote("document.getElementById('f').files[0]?.name")) === "upload me.txt", 5000), String(await remote("document.getElementById('f').files[0]?.name")))
      const read = await (async () => { await remote("document.getElementById('f').files[0].text().then((t) => window.readBack = t)"); await delay(300); return remote("window.readBack") })()
      check("and its words arrive whole", read === "hello from the panel", JSON.stringify(read))
    }
  })
  await section("download", async () => {
    await click(60, 428)
    check("a download says where it went", await waitFor(async () => /Downloaded notes\.txt/.test(await w.page.locator("#bp-note").innerText().catch(() => "")), 8000), await w.page.locator("#bp-note").innerText().catch(() => ""))
    const saved = path.join(downloads, "notes.txt")
    check("and it is there", fs.existsSync(saved) && fs.readFileSync(saved, "utf8") === "downloaded words", fs.readdirSync(downloads).join(", "))
  })

  // --- 8. the browser's own keys, AltGr, the back button ---
  await section("browser keys", async () => {
    await click(100, 164)
    await w.page.keyboard.press("Control+a"); await w.page.keyboard.press("Delete")
    // AltGr+Q is @ on a German keyboard: Ctrl and Alt are down, and the character is text.
    await w.page.evaluate(() => {
      for (const type of ["keydown", "keyup"]) document.getElementById("bp-view").dispatchEvent(new KeyboardEvent(type, { key: "@", code: "KeyQ", keyCode: 81, ctrlKey: true, altKey: true, modifierAltGraph: true, bubbles: true, cancelable: true }))
    })
    check("AltGr types its character", await waitFor(async () => (await value("a")) === "@", 2000), JSON.stringify(await value("a")))
    await w.page.keyboard.press("Control+l")
    check("Ctrl+L goes to the address bar", await w.page.evaluate(() => document.activeElement?.id === "bp-url"))
    await w.page.locator("#bp-view").focus()
    await remote("window.marker = 1")
    await w.page.keyboard.press("F5")
    check("F5 reloads the page in the panel", await waitFor(async () => (await remote("window.marker")) === undefined, 5000))
    remoteSocket?.close(); remoteSocket = undefined
    await delay(600)
    await click(260, 428)
    check("a link goes to the next page", await waitFor(async () => /Second/.test(await w.page.locator(".bp-tab.on span").innerText().catch(() => "")), 5000))
    await w.page.locator("#bp-view").focus()
    await w.page.keyboard.press("Alt+ArrowLeft")
    check("Alt+Left goes back", await waitFor(async () => /Keys/.test(await w.page.locator(".bp-tab.on span").innerText().catch(() => "")), 5000), await w.page.locator(".bp-tab.on span").innerText().catch(() => ""))
    await delay(600)
    await click(260, 428)
    await waitFor(async () => /Second/.test(await w.page.locator(".bp-tab.on span").innerText().catch(() => "")), 5000)
    const point = await w.page.locator("#bp-screen").boundingBox()
    await w.page.evaluate(({ x, y }) => {
      const screen = document.getElementById("bp-screen")
      for (const type of ["mousedown", "mouseup"]) screen.dispatchEvent(new MouseEvent(type, { button: 3, clientX: x, clientY: y, bubbles: true, cancelable: true }))
    }, { x: point.x + 50, y: point.y + 50 })
    check("the mouse's back button goes back in the panel", await waitFor(async () => /Keys/.test(await w.page.locator(".bp-tab.on span").innerText().catch(() => "")), 5000))
    check("and not in the app", /localhost/.test(w.page.url()) && await w.page.locator("#browser-panel").isVisible())
  })

  // --- 5. sharp ---
  await section("sharp", async () => {
    await delay(800)
    const look = await w.page.evaluate(() => {
      const img = document.getElementById("bp-screen"), box = img.getBoundingClientRect(), ratio = devicePixelRatio
      return { natural: img.naturalWidth, naturalH: img.naturalHeight, shown: box.width * ratio, shownH: box.height * ratio, left: box.left * ratio, top: box.top * ratio, ratio }
    })
    check("the picture has a pixel for every screen pixel it covers", Math.abs(look.natural - look.shown) < 0.01 && Math.abs(look.naturalH - look.shownH) < 0.01, JSON.stringify(look))
    check("and sits on whole screen pixels", Math.abs(look.left - Math.round(look.left)) < 0.02 && Math.abs(look.top - Math.round(look.top)) < 0.02, JSON.stringify(look))
    await w.page.locator("#bp-screen").screenshot({ path: path.join(scratch, `panel-${scale}.png`) })
    console.log("panel picture:", path.join(scratch, `panel-${scale}.png`))
  })

  await section("moving", async () => {
    await w.page.fill("#bp-url", pageUrl + "moving"); await w.page.press("#bp-url", "Enter")
    const kind = () => w.page.evaluate(() => document.getElementById("bp-screen").src.slice(0, 15))
    await expect("a page that keeps moving comes as JPEG, to keep up", kind, (src) => src === "data:image/jpeg", 5000)
    remoteSocket?.close(); remoteSocket = undefined
    await delay(300)
    const port = Number(fs.readFileSync(path.join(w.profile, "state", "browser-profile", "DevToolsActivePort"), "utf8").split("\n")[0])
    const target = (await (await fetch(`http://127.0.0.1:${port}/json/list`)).json()).find((each) => each.type === "page" && each.url.endsWith("/moving"))
    const socket = new WebSocket(target.webSocketDebuggerUrl)
    await new Promise((resolve) => { socket.onopen = resolve })
    socket.send(JSON.stringify({ id: 1, method: "Runtime.evaluate", params: { expression: "document.getElementById('m').style.animation = 'none'" } }))
    await expect("and as PNG once it is still", kind, (src) => src === "data:image/png;", 4000)
    socket.close()
  })

  check("no console errors", w.errors.length === 0, w.errors.join(" | "))
} catch (error) { check("browser keys pass", false, error.message) } finally {
  try { remoteSocket?.close() } catch {}
  await w.close()
  model.close()
  site.close()
  console.log("clipboard:", clip("restore"))
}
console.log(failed() ? `\n${failed()} failed` : "\nall passed")
process.exit(failed() ? 1 : 0)
