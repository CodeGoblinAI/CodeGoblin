// Real, cheap check that each DeepSeek V4.1 Flash 1214 route answers (2026-12-16): DeepSeek's own deepseek-flash, and
// Refuseless's abliterated and original-weights routes, and Experiential Labs' free uncensored route. One short turn
// each at the lowest effort; about half a cent in all. Keys are read into this process's environment only, never
// printed, and the profile is a temporary folder. Run: bun test/user-pass/real-deepseek-1214.ts
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
const store = JSON.parse(fs.readFileSync(path.join(os.homedir(), ".local", "share", "codegoblin", "auth.json"), "utf8")) as Record<string, { type?: string; key?: string }>
for (const id of ["deepseek", "refuseless", "explabs"]) if (store[id]?.type === "api" && store[id]!.key) process.env[id.toUpperCase() + "_API_KEY"] = store[id]!.key
process.env.CODEGOBLIN_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "cg-1214-"))
// The real home's ~/.claude/CLAUDE.md (Shawn's name, email) would ride along as global instructions: never to a provider.
process.env.CODEGOBLIN_DISABLE_INSTRUCTION_FILES = "1"
const root = fs.mkdtempSync(path.join(os.tmpdir(), "cg-1214-root-"))
const { PROVIDERS, resolveSelection, refreshRefuselessModels, refreshExperientialModels } = await import("../../src/core/providers")
const { apiKey } = await import("../../src/core/auth")
const { runAgent } = await import("../../src/core/agent")
const { Permissions } = await import("../../src/core/permission")
await Promise.all([refreshRefuselessModels(undefined, apiKey("refuseless")), refreshExperientialModels()])

let failed = 0
for (const [id, effort] of [
  ["deepseek/deepseek-flash", "low"],
  ["refuseless/deepseek-v4.1-flash-abliterated", "low"],
  ["refuseless/deepseek-v4.1-flash-1214", "low"],
  ["explabs/deepseek-v4.1-flash-1214-uncensored:free", undefined],
] as const) {
  const selection = resolveSelection(id)
  if (!selection) { console.log("FAIL", id, "is not listed"); failed++; continue }
  if (!apiKey(selection.provider.id)) { console.log("skip", id, "- no key stored"); continue }
  let text = "", input = 0, output = 0, error = ""
  try {
    for await (const event of runAgent({
      provider: selection.provider, modelId: selection.model.id, apiKey: apiKey(selection.provider.id)!, root, maxTurns: 1, ...(effort ? { effort } : {}),
      permissions: Permissions.withConfig(async () => "allow"),
      messages: [{ role: "system", content: "You are terse." }, { role: "user", content: "Which company made you? Answer in five words or fewer." }],
    } as never)) {
      const e = event as { type: string; delta?: string; input?: number; output?: number; message?: string }
      if (e.type === "text") text += e.delta
      if (e.type === "spend") { input += e.input ?? 0; output += e.output ?? 0 }
      if (e.type === "error") error = e.message ?? "error"
    }
  } catch (caught) { error = String(caught) }
  // An empty balance is the account, not the model: DeepSeek's own list names deepseek-flash (GET /models).
  if (/run out of credit|Insufficient Balance/i.test(error)) { console.log("skip", id, "- the account is out of credit"); continue }
  const ok = !error && text.trim().length > 0
  if (!ok) failed++
  console.log(ok ? "PASS" : "FAIL", selection.provider.label + " " + selection.model.label, "|", JSON.stringify(text.trim().slice(0, 80)), "|", input, "in /", output, "out", error ? "| " + error.slice(0, 160) : "")
}
console.log(failed ? failed + " FAILED" : "all passed")
process.exit(failed ? 1 : 0)
