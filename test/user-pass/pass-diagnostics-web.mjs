// Error checks, web app: the model writes a TypeScript file with a type error and the result it gets back already
// says so (the project's own TypeScript, checked in a helper process), as the fork's edit tools did. Settings shows
// the switch, and with it off the same write comes back plain.
import fs from "node:fs"
import path from "node:path"
import { check, delay, failed, fakeModel, tempDir, web } from "./harness.mjs"

const REAL_TYPESCRIPT = path.resolve(import.meta.dirname, "..", "..", "node_modules", "typescript", "lib", "typescript.js")
const project = tempDir("cg-diagnostics-web-")
// The project's own TypeScript: a one-line stand-in that loads this repo's copy.
fs.mkdirSync(path.join(project, "node_modules", "typescript", "lib"), { recursive: true })
fs.writeFileSync(path.join(project, "node_modules", "typescript", "lib", "typescript.js"), `module.exports = require(${JSON.stringify(REAL_TYPESCRIPT)})\n`)
fs.writeFileSync(path.join(project, "tsconfig.json"), JSON.stringify({ compilerOptions: { strict: true, noEmit: true, target: "ES2022", module: "ESNext", moduleResolution: "Bundler" } }))

const results = []
const model = await fakeModel((sent) => {
  const last = sent.messages.at(-1)
  if (last?.role === "tool") { results.push(String(last.content)); return { text: "checked" } }
  const asked = String(sent.messages.filter((m) => m.role === "user").at(-1)?.content ?? "")
  if (/write it/.test(asked)) return { tool: "write_file", args: { path: `src/n${results.length}.ts`, content: "export const n: number = 'not a number'\n" } }
  return { text: "ok" }
})
const w = await web({ model, cwd: project })
const waitFor = async (test, ms) => { for (let waited = 0; waited < ms; waited += 200) { if (await test()) return true; await delay(200) } return false }
try {
  await w.page.click("#mode-btn"); await w.page.waitForTimeout(300)
  await w.page.getByText("Full access", { exact: false }).first().click(); await w.page.waitForTimeout(300)

  await w.send("write it please", 1500)
  check("the write's result tells the model the type error in the file it wrote", await waitFor(async () => results.length >= 1, 60000) && /<diagnostics file="src\/n0\.ts">/.test(results[0]) && /not assignable to type 'number'/.test(results[0]), (results[0] ?? "(no result yet)").slice(0, 300))
  check("and the file was written all the same", fs.existsSync(path.join(project, "src", "n0.ts")))

  await w.send("/settings", 600)
  check("Settings has the Error checks switch, on", await w.page.getByText("Error checks", { exact: true }).first().isVisible().catch(() => false))
  await w.page.keyboard.press("Escape")
  const saved = await w.page.evaluate(() => fetch("/api/settings", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ diagnostics: false }) }).then((r) => r.ok))
  check("switching it off is saved", saved)

  await w.send("write it again please", 1500)
  check("off: the same kind of write comes back without errors", await waitFor(async () => results.length >= 2, 30000) && !/<diagnostics/.test(results[1]), (results[1] ?? "(no result yet)").slice(0, 300))
  check("no console errors", w.errors.length === 0, w.errors.join(" | "))
} catch (error) { check("diagnostics pass", false, error.message) } finally { await w.close() }
model.close()
console.log(failed() ? `\n${failed()} failed` : "\nall passed")
process.exit(failed() ? 1 : 0)
