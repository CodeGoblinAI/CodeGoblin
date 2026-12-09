// Every user pass, one after another, with a summary at the end.
//
//   node test/user-pass/run-all.mjs                 all of them but pass-real
//   node test/user-pass/run-all.mjs --real          pass-real too (a real model: costs about a cent)
//   node test/user-pass/run-all.mjs share voice     only the passes whose names contain these words
//   CG_ROOT=<a worktree> node .../run-all.mjs        test another checkout (a pinned worktree, say)
//
// One at a time: they drive terminals and browsers, and the timing checks fail under load (two did when another
// pass ran beside them). A pass is judged by what it printed - "all passed", "skipped", or FAIL lines - not by
// its exit code: twelve end by killing their own process on Windows, to get past a node-pty hang at exit, and
// exit 1 after passing. "AttachConsole failed" traces are node-pty's helper process; they mean nothing.
// pass-binary, pass-install and pass-update-notice need `bun script/build.ts` first.
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { spawn } from "node:child_process"
import { ROOT } from "./harness.mjs"

const args = process.argv.slice(2)
const real = args.includes("--real")
const only = args.filter((a) => !a.startsWith("--"))
const dir = path.join(ROOT, "test", "user-pass")
let names = fs.readdirSync(dir).filter((n) => /^pass-.*\.mjs$/.test(n)).sort()
if (only.length) names = names.filter((n) => only.some((o) => n.includes(o)))
if (!real) names = names.filter((n) => n !== "pass-real.mjs")
const logs = fs.mkdtempSync(path.join(os.tmpdir(), "cg-passes-"))
console.log(`${names.length} passes, one at a time; logs in ${logs}\n`)

const results = []
for (const name of names) {
  const started = Date.now()
  const out = await new Promise((resolve) => {
    const child = spawn(process.execPath, [path.join(dir, name)], { cwd: ROOT, env: process.env, windowsHide: true })
    let text = ""
    child.stdout.on("data", (d) => text += d)
    child.stderr.on("data", (d) => text += d)
    const timer = setTimeout(() => { text += "\nTIMED OUT after 20 minutes"; child.kill() }, 20 * 60_000)
    child.on("close", () => { clearTimeout(timer); resolve(text.replace(/\r/g, "")) })
  })
  fs.writeFileSync(path.join(logs, name + ".log"), out)
  const fails = out.match(/^FAIL .*$/gm) ?? []
  const last = out.trim().split("\n").filter((l) => !/AttachConsole/.test(l)).at(-1) ?? ""
  const state = fails.length || /TIMED OUT/.test(out) ? "FAIL"
    : /all passed/i.test(out) ? "ok"
    : /skipped/i.test(last) ? "skip"
    : /bun script\/build\.ts/.test(out) ? "build"
    : "FAIL"
  const seconds = Math.round((Date.now() - started) / 1000)
  results.push({ name, state, fails, last, seconds })
  console.log(`${state.padEnd(5)} ${name.padEnd(34)} ${seconds}s` + (state === "FAIL" ? "\n        " + (fails.slice(0, 3).join("\n        ") || last) : state === "ok" ? "" : "  " + last.slice(0, 100)))
}
const count = (s) => results.filter((r) => r.state === s).length
console.log(`\n${count("ok")} passed, ${count("FAIL")} failed, ${count("skip")} skipped, ${count("build")} need \`bun script/build.ts\` - ${Math.round(results.reduce((s, r) => s + r.seconds, 0) / 60)} min`)
console.log("A failure that passes when run alone (node test/user-pass/<name>) is timing under load; say which in the report.")
process.exit(count("FAIL") ? 1 : 0)
