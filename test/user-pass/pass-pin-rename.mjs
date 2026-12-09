// User pass, web: pin a conversation to the top, and rename one where it is in the list.
// Pinning was only in the terminal (ctrl+p in its list); the web list had no way to it. Renaming used the
// browser's own prompt box, which stops the whole page. Now: a pin button beside rename and delete, a "Pinned"
// group at the top, and the name edited in place - Enter or clicking away keeps it, Esc leaves it.
import { check, failed, fakeModel, tempDir, web, delay } from "./harness.mjs"

const model = await fakeModel(async () => ({ text: "ok" }))
const w = await web({ model, cwd: tempDir("cg-pin-rename-"), viewport: { width: 1280, height: 820 } })
const { page } = w
const popups = []
page.on("dialog", async (dialog) => { popups.push(dialog.type() + ": " + dialog.message()); await dialog.dismiss() })
const rows = () => page.locator("#session-list .row.session")
const row = (name) => rows().filter({ has: page.locator(".label", { hasText: name }) }).first()
const list = () => page.evaluate(() => [...document.querySelectorAll("#session-list > *")].map((el) => el.classList.contains("group") ? "[" + el.textContent + "]" : el.querySelector(".label")?.textContent ?? ""))
const api = () => page.evaluate(() => fetch("/api/sessions").then((r) => r.json()).then((d) => d.sessions.map((s) => ({ title: s.title, pinned: Boolean(s.pinned) }))))
try {
  for (const said of ["alpha conversation", "beta conversation", "gamma conversation"]) { await w.send("/new", 300); await w.send(said, 900) }
  await delay(600)
  check("three conversations listed, newest first", JSON.stringify(await list()) === JSON.stringify(["[Today]", "gamma conversation", "beta conversation", "alpha conversation"]), JSON.stringify(await list()))

  // --- pin ---
  await row("alpha").hover()
  const pin = row("alpha").locator("button.pin")
  check("hovering a conversation shows a pin button beside rename and delete", await pin.isVisible() && (await pin.getAttribute("aria-pressed")) === "false")
  await pin.click(); await delay(800)
  check("pinned, it heads the list in a Pinned group", JSON.stringify(await list()) === JSON.stringify(["[Pinned]", "alpha conversation", "[Today]", "gamma conversation", "beta conversation"]), JSON.stringify(await list()))
  check("and the server keeps it pinned (the terminal's list reads the same file)", (await api())[0]?.title === "alpha conversation" && (await api())[0]?.pinned === true, JSON.stringify(await api()))
  await page.reload(); await delay(1500)
  check("still pinned after a reload", (await list())[0] === "[Pinned]" && (await list())[1] === "alpha conversation", JSON.stringify(await list()))
  await row("alpha").hover()
  check("its button says it is pinned", (await row("alpha").locator("button.pin").getAttribute("aria-pressed")) === "true" && /Unpin/.test(await row("alpha").locator("button.pin").getAttribute("aria-label")))

  // --- rename in place ---
  await row("beta").hover(); await row("beta").locator('button[title="Rename"]').click(); await delay(200)
  const field = page.locator("#session-list input.rename")
  const selected = await page.evaluate(() => { const f = document.querySelector("#session-list input.rename"); return f && document.activeElement === f && f.selectionStart === 0 && f.selectionEnd === f.value.length })
  check("rename opens a field in the row, focused, with the name selected", await field.isVisible() && selected)
  // A look at the list while typing - another answer finishing, the minute ticking over - does not take the field away.
  await page.keyboard.type("Parser rewrite")
  await page.evaluate(async () => { listDrawn = ""; await refreshSessions() })
  check("the list refreshing meanwhile leaves the field and what is typed", (await field.count()) === 1 && (await field.inputValue()) === "Parser rewrite")
  await page.keyboard.press("Enter"); await delay(800)
  check("Enter keeps the new name", (await list()).includes("Parser rewrite") && !(await list()).includes("beta conversation"), JSON.stringify(await list()))
  await page.reload(); await delay(1500)
  check("and it is saved", (await list()).includes("Parser rewrite"), JSON.stringify(await list()))

  await row("gamma").hover(); await row("gamma").locator('button[title="Rename"]').click(); await delay(200)
  await page.keyboard.type("thrown away"); await page.keyboard.press("Escape"); await delay(500)
  check("Esc leaves the name as it was", (await list()).includes("gamma conversation") && !(await list()).includes("thrown away"), JSON.stringify(await list()))
  check("and the list is still there (Esc did not close anything else)", await rows().first().isVisible())

  await row("gamma").hover(); await row("gamma").locator('button[title="Rename"]').click(); await delay(200)
  await page.keyboard.type("Kept by clicking away"); await page.mouse.click(700, 400); await delay(800)
  check("clicking away keeps it too", (await list()).includes("Kept by clicking away"), JSON.stringify(await list()))

  await row("Kept by").hover(); await row("Kept by").locator('button[title="Rename"]').click(); await delay(200)
  await page.keyboard.press("Control+A"); await page.keyboard.press("Backspace"); await page.keyboard.press("Enter"); await delay(600)
  check("an empty name changes nothing", (await list()).includes("Kept by clicking away"), JSON.stringify(await list()))

  // Clicking in the field edits it; it does not open the conversation.
  await row("Parser").locator(".label").click(); await delay(1000)
  await row("Kept by").hover(); await row("Kept by").locator('button[title="Rename"]').click(); await delay(200)
  await field.click(); await delay(500)
  check("clicking inside the field does not open that conversation", (await page.locator("#session-title").innerText()) === "Parser rewrite", await page.locator("#session-title").innerText())
  await page.keyboard.press("Escape"); await delay(300)

  // The open conversation's heading follows a new name.
  await row("Parser").hover(); await row("Parser").locator('button[title="Rename"]').click(); await delay(200)
  await page.keyboard.press("Control+A"); await page.keyboard.type("Parser rewrite, part two"); await page.keyboard.press("Enter"); await delay(900)
  check("renaming the open conversation renames its heading", (await page.locator("#session-title").innerText()) === "Parser rewrite, part two", await page.locator("#session-title").innerText())

  // --- unpin ---
  await row("alpha").hover(); await row("alpha").locator("button.pin").click(); await delay(800)
  check("unpinned, it goes back among the rest and the Pinned group goes", !(await list()).includes("[Pinned]") && (await list()).includes("alpha conversation"), JSON.stringify(await list()))
  const pinOnly = await page.evaluate(async () => {
    const id = (await fetch("/api/sessions").then((r) => r.json())).sessions.find((s) => s.title === "alpha conversation").id
    await fetch("/api/session", { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ id, pinned: true }) })
    return (await fetch("/api/sessions").then((r) => r.json())).sessions.find((s) => s.id === id)
  })
  check("a pin on its own never renames (it used to fall back to Untitled)", pinOnly?.title === "alpha conversation" && pinOnly?.pinned === true, JSON.stringify(pinOnly))

  check("no browser pop-up boxes at any point", popups.length === 0, popups.join("\n"))
  check("no page errors", w.errors.length === 0, w.errors.join("\n"))
} finally { await w.close() }
console.log(failed() ? failed() + " FAILED" : "all passed")
process.exit(failed() ? 1 : 0)
