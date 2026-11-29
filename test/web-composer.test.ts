import { expect, test } from "bun:test"
import fs from "node:fs"
import path from "node:path"

const source = fs.readFileSync(path.join(import.meta.dir, "../src/web/app.js"), "utf8")
// Session navigation is idle here; its own test covers the pending guard.
const sessionNavigation = { pending: () => false }
const update = new Function("input", "sendBtn", "busy", "attachments", "sessionNavigation", source.slice(source.indexOf("function updateSendButton()"), source.indexOf("function renderAttached()")) + "; updateSendButton()") as
  (input: { style: { height: string }; value: string; scrollHeight: number }, button: { disabled: boolean }, busy: boolean, attachments: unknown[], navigation: typeof sessionNavigation) => void
/** The button as updateSendButton sets it: whether it can be pressed, and how it looks and is read out. */
type Button = { disabled: boolean; dataset: Record<string, string>; stopping: boolean; textContent: string; title: string; label: string; classList: { toggle: (name: string, on: boolean) => void }; setAttribute: (name: string, value: string) => void }
const makeButton = (): Button => {
  const made = { disabled: true, dataset: {}, stopping: false, textContent: "", title: "", label: "" } as Button
  made.classList = { toggle: (name, on) => { if (name === "stopping") made.stopping = on } }
  made.setAttribute = (name, value) => { if (name === "aria-label") made.label = value }
  return made
}
const sized = (input: { style: { height: string }; value: string; scrollHeight: number }, made: Button, busy: boolean, attachments: unknown[]) =>
  update(input, made, busy, attachments, sessionNavigation)

test("the actual composer sizing caps a long draft and shrinks after clear", () => {
  const input = { style: { height: "" }, value: "long draft", scrollHeight: 400 }
  const button = makeButton()
  sized(input, button, false, [])
  expect(input.style.height).toBe("156px")
  expect(button.disabled).toBe(false)
  input.value = ""
  input.scrollHeight = 32
  sized(input, button, false, [])
  expect(input.style.height).toBe("32px")
  expect(button.disabled).toBe(true)
})

test("Stop remains available with an empty multiline draft", () => {
  const button = makeButton()
  sized({ style: { height: "" }, value: "", scrollHeight: 32 }, button, true, [])
  expect(button.disabled).toBe(false)
})

test("the composer is multiline, labelled and documents its newline shortcut", () => {
  const page = fs.readFileSync(path.join(import.meta.dir, "../src/web/index.html"), "utf8")
  expect(page).toContain('<textarea id="input"')
  expect(page).toContain('aria-describedby="composer-hint"')
  expect(page).toContain("Shift+Enter for a new line")
  expect(source).toContain('if (event.key === "Enter" && event.shiftKey) return')
})

test("while it works, the button stops it - and is Send again once words are typed, sending them in now", () => {
  const made = makeButton()
  sized({ style: { height: "" }, value: "", scrollHeight: 32 }, made, true, [])
  expect([made.textContent, made.label, made.stopping, made.dataset.busy]).toEqual(["■", "Stop", true, "1"])
  sized({ style: { height: "" }, value: "use the other file", scrollHeight: 32 }, made, true, [])
  expect([made.textContent, made.label, made.stopping, made.disabled, made.dataset.busy]).toEqual(["↑", "Send now", false, false, "1"])
  expect(made.title).toContain("next step")
  // A picture alone is something to send too.
  sized({ style: { height: "" }, value: "", scrollHeight: 32 }, made, true, [{ name: "shot.png" }])
  expect(made.label).toBe("Send now")
  sized({ style: { height: "" }, value: "hi", scrollHeight: 32 }, made, false, [])
  expect([made.textContent, made.label, made.stopping, made.dataset.busy]).toEqual(["↑", "Send", false, "0"])
})
