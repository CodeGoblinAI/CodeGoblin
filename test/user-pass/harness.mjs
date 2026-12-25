// Shared user-pass harness: a fake OpenAI-compatible model, the TUI in a PTY, the web app in headless Chromium.
// Every run uses a throwaway profile (CODEGOBLIN_DIR) and, by default, a throwaway project folder.
import http from "node:http"
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { execFileSync, spawn } from "node:child_process"
import { createRequire } from "node:module"
import { fileURLToPath } from "node:url"
const require = createRequire(import.meta.url)
// This checkout, wherever it is: the passes run on any machine, and in CI on Linux and macOS.
export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..")
// Both are this repository's own dev dependencies (they were borrowed from the old CodeGoblin checkout).
const pty = require("@lydell/node-pty")
const { chromium } = require("playwright-core")
/** Playwright's own Chromium, or CG_CHROMIUM, or a newer one another Playwright already put on this machine. */
function chromiumPath() {
  if (process.env.CG_CHROMIUM) return process.env.CG_CHROMIUM
  const own = chromium.executablePath()
  if (fs.existsSync(own)) return own
  const folder = path.dirname(own).split(path.sep).findLast((part) => /^chromium-\d+$/.test(part))
  if (!folder) return own
  const store = own.slice(0, own.indexOf(folder) - 1)
  const inside = path.relative(path.join(store, folder), own)
  const found = fs.existsSync(store) ? fs.readdirSync(store).filter((name) => /^chromium-\d+$/.test(name)).sort((a, b) => Number(b.slice(9)) - Number(a.slice(9))) : []
  return found.map((name) => path.join(store, name, inside)).find((file) => fs.existsSync(file)) ?? own
}

export const delay = (ms) => new Promise((r) => setTimeout(r, ms))
// The Windows pseudo-console sends a run of blanks as "move the cursor right n", not as spaces.
// Those become spaces again here; dropped, columns ran together and boxes looked ragged.
export const plain = (text) => text
  .replace(/\x1b\[(\d*)C/g, (_, n) => " ".repeat(Number(n || 1)))
  .replace(/\x1b\[[0-9;?]*[A-Za-z]/g, "").replace(/\x1b\][^\x07]*\x07/g, "")
let failures = 0
export const check = (name, ok, detail = "") => {
  if (!ok) failures++
  console.log((ok ? "PASS " : "FAIL ") + name + (detail ? "\n     " + String(detail).replace(/\n/g, "\n     ") : ""))
}
export const failed = () => failures

export function tempDir(prefix) { return fs.mkdtempSync(path.join(os.tmpdir(), prefix)) }

/**
 * Keeps what is on the Windows clipboard, for a pass that copies, and gives back the function that puts it
 * back. Call that in a finally, after the browser has closed: a Chrome still shutting down holds the clipboard,
 * which is why it is tried for up to twenty seconds. Its answer says whether it worked; a pass prints it.
 */
export function keepClipboard() {
  const scratch = tempDir("cg-clip-")
  // Its own hidden console (windowsHide): a pass that drove the terminal app through a pseudo-console left its
  // console in a state where a PowerShell started from it could not reach the clipboard for minutes.
  const run = (script) => execFileSync("powershell.exe", ["-NoProfile", "-STA", "-Command", script], { encoding: "utf8", windowsHide: true }).trim()
  const kept = run(`Add-Type -AssemblyName System.Windows.Forms; $i=[Windows.Forms.Clipboard]::GetImage(); if ($i) { $i.Save('${scratch}\\clip.png'); 'image' } elseif ([Windows.Forms.Clipboard]::ContainsText()) { [IO.File]::WriteAllText('${scratch}\\clip.txt',[Windows.Forms.Clipboard]::GetText()); 'text' } else { 'empty' }`)
  console.log("clipboard kept:", kept)
  // Text gets a second way back: Set-Clipboard, from a fresh process, for up to 45 s once the first has given up.
  // Right after a terminal pass closes, something can hold the clipboard for half a minute; it lets go after.
  const second = () => fs.existsSync(path.join(scratch, "clip.txt"))
    ? run(`for ($n = 0; $n -lt 45; $n++) { try { Set-Clipboard -Value ([IO.File]::ReadAllText('${scratch}\\clip.txt')) -ErrorAction Stop; 'text back (second try)'; return } catch { Start-Sleep -Seconds 1 } }; 'could not put it back - it is in ${scratch}'`)
    : undefined
  return () => {
    const said = first()
    return /could not/.test(said) ? second() ?? said : said
  }
  function first() { return run(`Add-Type -AssemblyName System.Windows.Forms; Add-Type -AssemblyName System.Drawing; $done = 'could not put it back - it is in ${scratch}'; for ($n = 0; $n -lt 40; $n++) { try { if (Test-Path '${scratch}\\clip.png') { [Windows.Forms.Clipboard]::SetImage([Drawing.Image]::FromFile('${scratch}\\clip.png')); $done = 'image back' } elseif (Test-Path '${scratch}\\clip.txt') { [Windows.Forms.Clipboard]::SetText([IO.File]::ReadAllText('${scratch}\\clip.txt')); $done = 'text back' } else { [Windows.Forms.Clipboard]::Clear(); $done = 'was empty' }; break } catch { Start-Sleep -Milliseconds 500 } }; $done`) }
}

/** A model that answers by `reply(sentBody, n)`: returns { text } or { tool: name, args } or { tools: [{name,args}] }. */
export async function fakeModel(reply, id = "fixture") {
  const seen = []
  const server = http.createServer((request, response) => {
    if (request.method === "GET") { response.setHeader("content-type", "application/json"); response.end(JSON.stringify({ data: [{ id }] })); return }
    // Decoded once, whole: chunk by chunk, a character split between two network reads became replacement marks.
    const parts = []
    request.on("data", (d) => parts.push(d))
    request.on("end", async () => {
      const body = Buffer.concat(parts).toString("utf8")
      const sent = JSON.parse(body)
      seen.push(sent)
      const answer = await reply(sent, seen.length)
      // A request that did not ask to stream (the summary call) gets one JSON body, as a real server gives.
      if (sent.stream === false) {
        response.writeHead(200, { "content-type": "application/json" })
        response.end(JSON.stringify({ choices: [{ message: { role: "assistant", content: answer.text ?? "ok" } }], ...(answer.usage ? { usage: answer.usage } : {}) }))
        return
      }
      response.writeHead(200, { "content-type": "text/event-stream" })
      // { stream: [{ reasoning }, { text }, ...] } sends those deltas in that order, the way some providers
      // interleave a sliver of reasoning inside an answer.
      if (answer.stream) {
        const parts = answer.stream.map((part) => `data: ${JSON.stringify({ choices: [{ delta: part.reasoning !== undefined ? { reasoning_content: part.reasoning } : { content: part.text } }] })}\n\n`).join("")
        response.end(parts + "data: [DONE]\n\n")
        return
      }
      const tools = answer.tools ?? (answer.tool ? [{ name: answer.tool, args: answer.args }] : [])
      // { usage } is sent as the provider's usage block, on its own last chunk.
      const usage = answer.usage ? `data: ${JSON.stringify({ choices: [], usage: answer.usage })}\n\n` : ""
      if (tools.length) {
        const chunks = tools.map((t, index) => `data: ${JSON.stringify({ choices: [{ delta: { tool_calls: [{ index, id: "c" + seen.length + "_" + index, function: { name: t.name, arguments: JSON.stringify(t.args ?? {}) } }] } }] })}\n\n`).join("")
        response.end(chunks + usage + "data: [DONE]\n\n")
      } else {
        response.end(`data: ${JSON.stringify({ choices: [{ delta: { content: answer.text ?? "ok" } }] })}\n\n${usage}data: [DONE]\n\n`)
      }
    })
  })
  await new Promise((r) => server.listen(0, "127.0.0.1", r))
  return { url: `http://127.0.0.1:${server.address().port}/v1`, seen, close: () => server.close() }
}

export function env(model, profile, extra = {}) {
  // GitHub is a closed port and the token a fake, so /share can never post as the real login; pass-share brings a fake GitHub.
  return { ...process.env, CODEGOBLIN_DIR: profile, CODEGOBLIN_LOCAL_URL: model.url, CODEGOBLIN_LOCAL_MODEL: "fixture", CODEGOBLIN_LOCAL_TOOLS: "1", GH_TOKEN: "test-token-not-real", GITHUB_TOKEN: "", CODEGOBLIN_GITHUB_API: "http://127.0.0.1:9", DO_NOT_TRACK: "1", CODEGOBLIN_USAGE_URL: "http://127.0.0.1:9/v1/start", CODEGOBLIN_DISABLE_INSTRUCTION_FILES: "1", ...extra }
}

/**
 * The environment of someone who has just installed CodeGoblin: no keys, no Claude or Codex program, no local
 * server, an empty home folder. Nothing in it can reach a real model. Give it as `extraEnv`, with `bare: true`.
 */
export function newPersonEnv() {
  const home = tempDir("cg-new-person-")
  const none = Object.fromEntries(Object.keys(process.env).filter((name) => /(_API_KEY|_TOKEN)$/.test(name)).map((name) => [name, ""]))
  const pathName = Object.keys(process.env).find((name) => name.toLowerCase() === "path") ?? "PATH"
  const programs = ["claude", "codex", "cursor-agent", "agy"].flatMap((name) => ["", ".exe", ".cmd", ".ps1"].map((end) => name + end))
  const folders = (process.env[pathName] ?? "").split(path.delimiter).filter((folder) => folder && !programs.some((name) => fs.existsSync(path.join(folder, name))))
  return { ...none, [pathName]: folders.join(path.delimiter), HOME: home, USERPROFILE: home, CODEGOBLIN_LOCAL_URL: "", CODEGOBLIN_LOCAL_MODEL: "", CODEGOBLIN_OLLAMA_URL: "http://127.0.0.1:9", CODEGOBLIN_LMSTUDIO_URL: "http://127.0.0.1:9" }
}

// What is started: the one entry point from source, or - with CG_BIN set to a built program - that program,
// so every pass can be run against what is shipped.
// `bunArgs` (a --preload, say) go to Bun before the entry point; a built program has no Bun to give them to.
const started = (word, args, bunArgs = []) => process.env.CG_BIN
  ? [process.env.CG_BIN, [...word, ...args]]
  : [process.platform === "win32" ? "bun.exe" : "bun", [...bunArgs, (process.env.CG_ROOT ?? ROOT) + "/src/cli/main.ts", ...word, ...args]]

export async function tui({ model, cwd, profile = tempDir("cg-pass-profile-"), cols = 140, rows = 42, extraEnv = {}, args = ["--model", "local"], bunArgs = [] }) {
  let out = ""
  const term = pty.spawn(...started([], args, bunArgs), { cwd, cols, rows, name: "xterm-256color", env: env(model, profile, extraEnv) })
  term.onData((d) => out += d)
  const api = {
    term, profile,
    get out() { return out },
    screen() { return plain(out) },
    clear() { out = "" },
    write(text) { term.write(text) },
    async until(pred, ms = 10000, label = "condition") {
      const end = Date.now() + ms
      while (!pred(plain(out))) { if (Date.now() > end) throw new Error("timed out: " + label + "\n--- screen tail ---\n" + plain(out).slice(-1500)); await delay(50) }
    },
    async type(text, wait = 600) { term.write(text); await delay(wait) },
    kill() { try { term.kill() } catch {} },
  }
  await api.until((s) => /ask the goblin/i.test(s), 25000, "startup")
  return api
}

export async function web({ model, cwd, profile = tempDir("cg-pass-web-"), extraEnv = {}, viewport = { width: 1280, height: 860 }, browserArgs = [], permissions = [], scale = 1, bunArgs = [], video = null, bare = false }) {
  const server = spawn(...started(["web"], [], bunArgs), { cwd, env: env(model, profile, extraEnv), windowsHide: true })
  let log = ""
  server.stderr.on("data", (d) => log += d)
  const url = await new Promise((resolve, reject) => { let t = ""; server.stdout.on("data", (d) => { t += d; const m = /http:\/\/localhost:(\d+)/.exec(t); if (m) resolve(m[0]) }); setTimeout(() => reject(new Error("web did not start: " + t + log)), 25000) })
  const browser = await chromium.launch({ executablePath: chromiumPath(), headless: true, args: browserArgs })
  // video: a folder to record the session into (a .webm per page, written when it closes), to watch motion.
  const context = await browser.newContext({ viewport, deviceScaleFactor: scale, ...(video ? { recordVideo: { dir: video, size: viewport } } : {}) })
  await context.grantPermissions(["clipboard-read", "clipboard-write", ...permissions], { origin: url })
  const page = await context.newPage()
  const errors = []
  page.on("console", (m) => { if (m.type() === "error") errors.push(m.text()) })
  page.on("pageerror", (e) => errors.push(String(e)))
  await page.goto(url); await page.waitForTimeout(600)
  // The model list loads after the page; commands that name a model need it.
  await page.waitForFunction(() => {
    const label = document.querySelector("#provider-btn .picker-label")?.textContent ?? ""
    return label.trim() && !/loading/i.test(label)
  }, null, { timeout: 30000 }).catch(() => {})
  await page.waitForTimeout(300)
  const box = page.getByRole("textbox", { name: "Message or slash command" })
  const press = async (text, wait) => { await box.fill(text); await page.keyboard.press("Escape"); await page.keyboard.press("Enter"); await page.waitForTimeout(wait) }
  const current = () => page.evaluate(() => document.querySelector("#provider-btn .picker-label")?.textContent ?? "")
  // Switch to the fake model, retrying while the catalogue loads. Nothing is
  // ever sent to a real model by accident: send() refuses until this worked.
  const fixture = async () => {
    let onFixture = false
    for (let attempt = 0; attempt < 40 && !onFixture; attempt++) {
      await press("/model local/" + (extraEnv.CODEGOBLIN_LOCAL_MODEL ?? "fixture"), 300)
      onFixture = /fixture/i.test(await current())
      if (!onFixture) await page.waitForTimeout(500)
    }
    if (!onFixture) throw new Error("web: could not select local/fixture; label is " + (await current()))
  }
  // bare: as someone new finds it, on no fake model (newPersonEnv).
  if (!bare) await fixture()
  return {
    page, url, errors, profile, box, fixture,
    async send(text, wait = 900) {
      if (!text.startsWith("/") && !/fixture/i.test(await current())) throw new Error("refusing to send a prompt: the selected model is not the fixture (" + (await current()) + ")")
      await press(text, wait)
    },
    async note() { return ((await page.locator(".tool.note").allInnerTexts()).at(-1) ?? "").replace(/\s+/g, " ").trim() },
    async thread() { return (await page.locator("#thread").first().innerText().catch(async () => await page.locator("main").first().innerText())).replace(/\s+/g, " ") },
    /** The `codegoblin web` process itself, for a pass that ends it outright. */
    server,
    async close() { await browser.close().catch(() => {}); server.kill() },
  }
}
