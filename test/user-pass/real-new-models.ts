// Real, cheap check that newly listed models answer and can use a tool (2026-12-24): each is asked to read one small
// file and say the word in it, at the lowest effort. Under a cent each. Only `read` is allowed, and only inside a
// temporary folder. Keys go into this process's environment only and are never printed.
//   bun test/user-pass/real-new-models.ts [provider/model ...]
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
const wanted = process.argv.slice(2).length ? process.argv.slice(2) : ["refuseless/glm-5.4-abliterated", "google/gemini-helium"]
const store = JSON.parse(fs.readFileSync(path.join(os.homedir(), ".local", "share", "codegoblin", "auth.json"), "utf8")) as Record<string, { type?: string; key?: string }>
for (const id of new Set(wanted.map((each) => each.split("/")[0]!))) if (store[id]?.type === "api" && store[id]!.key) process.env[id.toUpperCase() + "_API_KEY"] ??= store[id]!.key
// Google's key for tests is in its own file (Shawn's OK, 2026-11-26).
if (wanted.some((id) => id.startsWith("google/")) && !process.env.GOOGLE_API_KEY) {
  const line = fs.readFileSync(path.join(os.homedir(), "Keys", "AI_Models.env"), "utf8").split(/\r?\n/).find((each) => /^\s*GOOGLE\s*=/.test(each))
  const key = line?.replace(/^[^=]*=\s*/, "").replace(/^"|"\s*$/g, "").trim()
  if (key) process.env.GOOGLE_API_KEY = key
}
process.env.CODEGOBLIN_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "cg-new-models-"))
// The real home's ~/.claude/CLAUDE.md (Shawn's name, email) would ride along as global instructions: never to a provider.
process.env.CODEGOBLIN_DISABLE_INSTRUCTION_FILES = "1"
const root = fs.mkdtempSync(path.join(os.tmpdir(), "cg-new-models-root-"))
fs.writeFileSync(path.join(root, "note.txt"), "The word is marzipan.\n")
const { resolveSelection, refreshRefuselessModels, refreshExperientialModels } = await import("../../src/core/providers")
const { apiKey } = await import("../../src/core/auth")
const { runAgent } = await import("../../src/core/agent")
const { priceOf } = await import("../../src/core/context")
const { Permissions } = await import("../../src/core/permission")
await Promise.all([refreshRefuselessModels(undefined, apiKey("refuseless")), wanted.some((id) => id.startsWith("explabs/")) ? refreshExperientialModels() : undefined])

const results = await Promise.all(wanted.map(async (id) => {
  const selection = resolveSelection(id)
  if (!selection) return { ok: false, line: `FAIL ${id} is not listed` }
  const key = apiKey(selection.provider.id)
  if (!key) return { ok: true, line: `skip ${id} - no key stored` }
  let text = "", input = 0, output = 0, cost = 0, error = "", tools = 0
  const started = Date.now()
  try {
    for await (const event of runAgent({
      provider: selection.provider, modelId: selection.model.id, apiKey: key, root, maxTurns: 4, ...(selection.model.efforts?.includes("low") ? { effort: "low" } : {}),
      permissions: Permissions.withConfig(async (request: { tool?: string }) => (request.tool === "read" ? "once" : "reject")),
      messages: [{ role: "system", content: "You are terse. Use the read tool to look at files." }, { role: "user", content: "Read note.txt and answer with only the word it names." }],
    } as never)) {
      const e = event as { type: string; delta?: string; input?: number; output?: number; cached?: number; message?: string }
      if (e.type === "text") text += e.delta
      if (e.type === "tool_start") tools++
      if (e.type === "spend") { input += e.input ?? 0; output += e.output ?? 0; cost += priceOf({ input: e.input ?? 0, output: e.output ?? 0, cached: e.cached } as never, selection.model.price) ?? 0 }
      if (e.type === "error") error = e.message ?? "error"
    }
  } catch (caught) { error = String(caught) }
  if (/run out of credit|Insufficient Balance/i.test(error)) return { ok: true, line: `skip ${id} - the account is out of credit` }
  const ok = !error && /marzipan/i.test(text) && tools > 0
  return { ok, line: `${ok ? "PASS" : "FAIL"} ${selection.provider.label} ${selection.model.label} | ${JSON.stringify(text.trim().slice(0, 80))} | ${tools} tool call(s), ${input} in / ${output} out, $${cost.toFixed(5)}, ${((Date.now() - started) / 1000).toFixed(1)} s${error ? " | " + error.slice(0, 200) : ""}` }
}))
for (const each of results) console.log(each.line)
const failed = results.filter((each) => !each.ok).length
console.log(failed ? failed + " FAILED" : "all passed")
process.exit(failed ? 1 : 0)
