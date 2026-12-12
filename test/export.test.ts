import { expect, test } from "bun:test"
import fs from "node:fs/promises"
import path from "node:path"
import { exportSession, toMarkdown } from "../src/core/export"
import { create } from "../src/core/sessions"
import { wakeDisplay, wakeMessage } from "../src/core/jobs"
import { Global } from "../src/platform/paths"
import { requireSandbox } from "./sandbox"

test("exports use the requested filename and keep the default when it is omitted", async () => {
  const root = path.join(Global.Path.home, "export-workspace")
  requireSandbox(path.join(root, "named.md"), "export tests")
  const session = create("local")
  session.title = "A useful conversation"
  session.messages = [
    { role: "system", content: "private internal prompt" },
    { role: "user", content: "expanded file", display: "@note.txt" },
    { role: "assistant", content: "Hello" },
  ]
  const when = Date.UTC(2026, 9, 4)
  expect(await exportSession(session, root, when, "reports/named.md")).toBe(path.join("reports", "named.md"))
  expect(await Bun.file(path.join(root, "reports/named.md")).text()).toBe(toMarkdown(session, when))
  expect(toMarkdown(session, when)).toContain("@note.txt")
  expect(toMarkdown(session, when)).not.toContain("private internal prompt")
  expect(await exportSession(session, root, when)).toBe("codegoblin-a-useful-conversation.md")
  const outside = path.join(Global.Path.home, "export-explicit-outside.md")
  expect(await exportSession(session, root, when, outside)).toBe(outside)
  expect(await fs.stat(outside).then((stat) => stat.isFile())).toBe(true)
})

test("a background job's notice exports as a quote from the app, not under 'You'", () => {
  const session = create("local")
  const content = wakeMessage("(background job1 - npm run build - finished, exit code 0 after 31s. job_output with id \"job1\" shows its last output.)")
  session.messages = [
    { role: "user", content: "build it" },
    { role: "user", content, display: wakeDisplay(content), automatic: true },
  ]
  const markdown = toMarkdown(session, Date.UTC(2026, 11, 12))
  expect(markdown.match(/## You/g)?.length).toBe(1)
  expect(markdown).toContain("> a background job ended - the model was told, so it can carry on")
  expect(markdown).toContain("> job1 finished, exit code 0 after 31s: npm run build")
})
