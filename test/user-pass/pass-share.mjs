// User pass: /share and /unshare, in the terminal and the web, against a fake GitHub - never the real one.
// A share is a secret gist under the user's own GitHub login. Before anything is uploaded both surfaces show
// which login it goes to and what "secret" means; cancelling uploads nothing; sharing again updates the same
// link; /unshare deletes it. The web refuses to post if GitHub was switched to another account after it asked.
// The terminal copies the link, so the clipboard is kept and put back.
import http from "node:http"
import { check, failed, fakeModel, tempDir, tui, web, delay, keepClipboard } from "./harness.mjs"

const gists = new Map()
let made = 0
let login = "octo-fake"
const github = http.createServer(async (req, res) => {
  let raw = ""
  for await (const chunk of req) raw += chunk
  const body = raw ? JSON.parse(raw) : undefined
  const send = (status, value) => { res.writeHead(status, { "content-type": "application/json" }); res.end(value === undefined ? "" : JSON.stringify(value)) }
  if (req.headers.authorization !== "Bearer good-token") return send(401, { message: "Bad credentials" })
  const route = new URL(req.url, "http://x").pathname
  if (route === "/user") return send(200, { login })
  if (route === "/gists" && req.method === "POST") {
    const id = "g" + ++made
    gists.set(id, { public: body.public, owner: login, files: Object.fromEntries(Object.entries(body.files).map(([name, file]) => [name, file.content])) })
    return send(201, { id, html_url: "https://gist.example/" + id })
  }
  const id = route.match(/^\/gists\/(.+)$/)?.[1]
  const gist = id && gists.get(id)
  if (!gist) return send(404, { message: "Not Found" })
  if (req.method === "DELETE") { gists.delete(id); res.writeHead(204); return res.end() }
  if (req.method === "PATCH") {
    for (const [name, file] of Object.entries(body.files)) { delete gist.files[name]; gist.files[file.filename ?? name] = file.content }
    return send(200, { id, html_url: "https://gist.example/" + id })
  }
  send(405, {})
})
await new Promise((resolve) => github.listen(0, "127.0.0.1", resolve))
const GITHUB = { GH_TOKEN: "good-token", CODEGOBLIN_GITHUB_API: "http://127.0.0.1:" + github.address().port }
const model = await fakeModel(async () => ({ text: "Fixed in auth.ts." }))
const only = (id) => [...gists.values()][0] && gists.get(id)

// --- terminal ---
const restore = keepClipboard()
const t = await tui({ model, cwd: tempDir("cg-share-tui-"), extraEnv: GITHUB, cols: 120, rows: 36 })
try {
  t.write("/share\r")
  await t.until((s) => /nothing to share yet/.test(s), 5000, "empty").catch(() => {})
  check("TUI: an empty conversation has nothing to share", /nothing to share yet/.test(t.screen()) && gists.size === 0)

  t.write("the login redirect loops\r")
  await t.until((s) => /Fixed in auth\.ts/.test(s), 15000, "answer")
  await delay(600)
  t.clear(); t.write("/share\r")
  await t.until((s) => /Share this conversation\?/.test(s), 10000, "confirm").catch(() => {})
  let screen = t.screen()
  check("TUI: /share asks first, naming the GitHub login and what a secret gist is", /On GitHub as octo-fake/.test(screen) && /Anyone with the link can read it/.test(screen) && /\/unshare deletes it/.test(screen), screen.slice(-1500))
  check("TUI: and nothing is uploaded while it asks", gists.size === 0)
  await delay(800)
  t.write("\x1b"); await delay(800)
  check("TUI: Esc uploads nothing", gists.size === 0 && !/Share this conversation\?/.test(t.screen().slice(-600)))

  t.clear(); t.write("/share\r")
  await t.until((s) => /Share this conversation\?/.test(s), 10000, "confirm again")
  await delay(800)
  t.write("\r")
  await t.until((s) => /shared: https:\/\/gist\.example\/g1/.test(s), 10000, "shared").catch(() => {})
  screen = t.screen()
  check("TUI: Enter shares it, and shows the link", /shared: https:\/\/gist\.example\/g1/.test(screen) && gists.size === 1, screen.slice(-800))
  check("TUI: as a secret gist holding the conversation, the token taken out", only("g1")?.public === false && /the login redirect loops/.test(Object.values(only("g1")?.files ?? {})[0] ?? "") && !/good-token/.test(JSON.stringify(only("g1"))))
  check("TUI: and the link is copied", /link copied/.test(screen), screen.split("\n").filter((l) => /copied|shared/.test(l)).join("\n"))

  t.write("and the logout?\r")
  await t.until((s) => (s.match(/Fixed in auth\.ts/g) ?? []).length >= 2, 15000, "second answer").catch(() => {})
  await delay(600)
  t.clear(); t.write("/share\r")
  await t.until((s) => /Update the shared copy\?/.test(s), 10000, "update confirm").catch(() => {})
  screen = t.screen()
  check("TUI: shared already, /share offers to update it and says where it is", /Update the shared copy\?/.test(screen) && /Now at https:\/\/gist\.example\/g1/.test(screen), screen.slice(-1200))
  await delay(800)
  t.write("\r")
  await t.until((s) => /updated the shared copy: https:\/\/gist\.example\/g1/.test(s), 10000, "updated").catch(() => {})
  check("TUI: updating keeps the same link and one gist, with the new message", /updated the shared copy: https:\/\/gist\.example\/g1/.test(t.screen()) && gists.size === 1 && /and the logout\?/.test(Object.values(only("g1")?.files ?? {})[0] ?? ""))

  t.clear(); t.write("/unshare\r")
  await t.until((s) => /deleted the shared gist/.test(s), 10000, "unshare").catch(() => {})
  check("TUI: /unshare deletes the gist", /deleted the shared gist; https:\/\/gist\.example\/g1 no longer opens/.test(t.screen()) && gists.size === 0, t.screen().slice(-600))
  t.clear(); t.write("/unshare\r"); await delay(1200)
  check("TUI: and a second /unshare says it is not shared", /this conversation is not shared/.test(t.screen()))
} finally { t.kill() }

// --- web ---
const w = await web({ model, cwd: tempDir("cg-share-web-"), extraEnv: GITHUB, viewport: { width: 1200, height: 800 } })
const { page } = w
const dialog = page.locator("dialog.share")
try {
  await w.send("the login redirect loops", 1500)
  await w.send("/share", 300)
  await dialog.getByText("On GitHub as octo-fake").waitFor({ timeout: 8000 }).catch(() => {})
  let text = await dialog.innerText().catch(() => "")
  check("web: /share asks first, naming the login and what a secret gist is", /On GitHub as octo-fake/.test(text) && /Anyone with the link can read it/.test(text) && /\/unshare deletes it/.test(text), text)
  await dialog.getByRole("button", { name: "Cancel" }).click(); await delay(500)
  check("web: Cancel uploads nothing", gists.size === 0 && !(await dialog.isVisible().catch(() => false)))

  await w.send("/share", 300)
  await dialog.getByRole("button", { name: "Share", exact: true }).click()
  const link = dialog.locator("a.share-link")
  await link.waitFor({ timeout: 8000 }).catch(() => {})
  const first = await link.getAttribute("href").catch(() => null)
  check("web: Share uploads a secret gist and shows its link", /^https:\/\/gist\.example\/g\d+$/.test(first ?? "") && gists.size === 1 && [...gists.values()][0].public === false, first + " " + (await dialog.innerText().catch(() => "")))
  check("web: the link opens in a new tab, not over the app", (await link.getAttribute("target")) === "_blank" && /noopener/.test(await link.getAttribute("rel")))
  await dialog.getByRole("button", { name: "Done" }).click(); await delay(400)

  await w.send("/share", 300)
  await dialog.getByText("Now at").waitFor({ timeout: 8000 }).catch(() => {})
  text = await dialog.innerText().catch(() => "")
  check("web: shared already, it offers to update it at the same link", /shared already/.test(text) && text.includes("Now at " + first), text)
  await dialog.getByRole("button", { name: "Update the shared copy" }).click()
  await link.waitFor({ timeout: 8000 }).catch(() => {})
  check("web: updating keeps the link and makes no second gist", (await link.getAttribute("href").catch(() => null)) === first && gists.size === 1 && /Updated/.test(await dialog.innerText()))
  await dialog.getByRole("button", { name: "Done" }).click(); await delay(400)

  await w.send("/unshare", 1200)
  check("web: /unshare deletes the gist", gists.size === 0 && /Deleted the shared gist/.test(await page.locator("body").innerText()))

  // Asked as one login, then GitHub switched to another before the click: nothing is posted as the unseen one.
  await w.send("/share", 300)
  await dialog.getByText("On GitHub as octo-fake").waitFor({ timeout: 8000 })
  login = "someone-else"
  await dialog.getByRole("button", { name: "Share", exact: true }).click(); await delay(1200)
  text = await dialog.innerText().catch(() => "")
  check("web: an account switched after the question is refused, with nothing uploaded", gists.size === 0 && /now signed in as someone-else, not octo-fake/.test(text) && /Nothing was uploaded/.test(text), text)
  login = "octo-fake"
  check("web: no page errors", w.errors.length === 0, w.errors.join("\n"))
} finally { await w.close() }
github.close()
console.log("clipboard:", restore())
console.log(failed() ? failed() + " FAILED" : "all passed")
process.exit(failed() ? 1 : 0)
