// User pass, web: the page itself never scrolls.
// Each message's hidden "you"/"goblin" label was placed against the window, not the conversation, so a long
// conversation made the window thousands of pixels tall. Anything that then scrolled it - a jump to a message,
// the find bar - slid the whole app off the top: a blank page with only the corner buttons, and the conversations
// button seemed dead (it worked, off screen). Shawn met it clicking a conversation.
import { check, failed, fakeModel, tempDir, web, delay } from "./harness.mjs"

const model = await fakeModel(async (sent) => {
  const said = String(sent.messages.filter((m) => m.role === "user").at(-1)?.content ?? "")
  if (/^short/.test(said)) return { text: "ok" }
  return { text: "answer to " + said + "\n\n```js\nconst x = 1\n```\n\n" + Array.from({ length: 12 }, (_, n) => "line " + n + " of a longer answer").join("\n\n") }
})
const w = await web({ model, cwd: tempDir("cg-page-still-"), viewport: { width: 1600, height: 900 } })
const { page } = w
const root = () => page.evaluate(() => ({ top: document.scrollingElement.scrollTop, height: document.scrollingElement.scrollHeight, window: innerHeight }))
// What a person sees: the header at the top, the box above the bottom, the conversations list there when open.
const seen = () => page.evaluate(() => {
  const header = document.querySelector(".layout-controls").getBoundingClientRect()
  const box = document.querySelector(".composer .box").getBoundingClientRect()
  const list = document.querySelector("aside").getBoundingClientRect()
  return { header: Math.round(header.top), box: Math.round(box.bottom), list: Math.round(list.top), window: innerHeight }
})
const inPlace = (s) => s.header === 0 && s.box > 0 && s.box <= s.window
try {
  for (let i = 0; i < 10; i++) await w.send("message number " + i, 600)
  for (let s = 0; s < 20; s++) { await w.send("/new", 300); await w.send("short chat " + s, 450) }
  const rows = page.locator("#session-list .row.session")
  await rows.last().locator(".label").click(); await delay(1500)
  let r = await root()
  check("a long conversation, opened from the list, leaves the page exactly the window's height", r.height === r.window && r.top === 0, JSON.stringify(r))
  const labels = await page.evaluate(() => {
    const thread = document.querySelector("#thread").getBoundingClientRect()
    const last = document.querySelector("#thread .turn:last-child .sr").getBoundingClientRect()
    return { inside: last.top >= thread.top - 1 && last.bottom <= thread.bottom + 1, top: Math.round(last.top), thread: [Math.round(thread.top), Math.round(thread.bottom)] }
  })
  check("a message's hidden label stays with its message", labels.inside, JSON.stringify(labels))

  await w.send("/timeline", 600)
  await page.locator("dialog[open] .dialog-action").last().click(); await delay(500)
  r = await root(); let s = await seen()
  check("/timeline's jump to the first message moves the conversation, not the page", r.top === 0 && inPlace(s), JSON.stringify({ ...r, ...s }))
  await w.send("/search line 2", 600)
  await page.locator("dialog[open] .command-list > *").last().click(); await delay(500)
  r = await root(); s = await seen()
  check("/search's jump does too", r.top === 0 && inPlace(s), JSON.stringify({ ...r, ...s }))
  await page.evaluate(() => window.find("line 3 of a longer answer")); await delay(300)
  r = await root()
  check("finding words in the page does not scroll the page", r.top === 0, JSON.stringify(r))

  // Whatever scrolls it anyway goes straight back. Made scrollable on purpose here, from outside the app.
  await page.evaluate(() => { const tall = document.createElement("div"); tall.id = "tall"; tall.style.cssText = "position:absolute;top:0;width:1px;height:5000px"; document.documentElement.append(tall); document.scrollingElement.scrollTop = 1500 })
  await delay(300)
  r = await root(); s = await seen()
  check("scrolled anyway, the page goes straight back", r.top === 0 && inPlace(s), JSON.stringify({ ...r, ...s }))
  await page.evaluate(() => document.getElementById("tall").remove())

  const toggle = page.locator("#sessions-toggle")
  await toggle.click(); await delay(450)
  const hidden = await page.evaluate(() => document.body.classList.contains("hide-sessions"))
  await toggle.click(); await delay(450)
  s = await seen()
  check("the conversations button hides the list and brings it back, in view", hidden && s.list === 0 && !(await page.evaluate(() => document.body.classList.contains("hide-sessions"))), JSON.stringify({ hidden, ...s }))
  await rows.first().locator(".label").click(); await delay(1000)
  check("another conversation still opens with the page in place", inPlace(await seen()) && (await root()).top === 0, JSON.stringify(await seen()))
  check("no page errors", w.errors.length === 0, w.errors.join("\n"))
} finally { await w.close() }
console.log(failed() ? failed() + " FAILED" : "all passed")
process.exit(failed() ? 1 : 0)
