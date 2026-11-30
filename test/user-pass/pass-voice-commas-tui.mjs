// User pass, terminal: the comma model in /voice setup - offered with its size, a switch once it is here.
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { check, failed, fakeModel, tempDir, tui } from "./harness.mjs"

const modelDir = path.join(os.homedir(), ".local", "share", "codegoblin", "voice", "sensevoice")
const copy = path.join(import.meta.dirname, "..", "..", "output", "stt-eval", "commas-real")
if (!fs.existsSync(path.join(modelDir, "model.int8.onnx")) || !fs.existsSync(path.join(copy, "model.int8.onnx"))) { console.log("no speech or comma model on this machine - skipped"); process.exit(0) }
const model = await fakeModel(() => ({ text: "ok" }))
for (const [dir, want, label] of [[tempDir("cg-nocommas-"), /Missing commas[\s\S]{0,200}31 MB download, 8 MB kept/, "without it, the row says what adding it costs"], [copy, /Missing commas[\s\S]{0,200}put in/, "with it, the row says commas are put in"]]) {
  const profile = tempDir("cg-commas-tui-")
  const t = await tui({ model, cwd: tempDir("cg-commas-project-"), profile, extraEnv: { CG_VOICE_MODEL_DIR: modelDir, CG_VOICE_COMMA_DIR: dir } })
  try {
    await t.type("/voice setup", 300); t.clear(); await t.type("\r", 1200)
    const at = t.screen().indexOf("Missing commas")
    check(label, want.test(t.screen()), at < 0 ? "no such row" : JSON.stringify(t.screen().slice(at, at + 220)))
    if (dir === copy) {
      // Third choice: hold space, language, commas.
      await t.type("\x1b[B", 200); await t.type("\x1b[B", 200); t.clear(); await t.type("\r", 1200)
      const saved = fs.readdirSync(profile, { recursive: true }).map(String).filter((f) => f.endsWith("settings.json")).map((f) => JSON.parse(fs.readFileSync(path.join(profile, f), "utf8")))
      check("Enter on it turns it off, and that is saved", saved.some((s) => s.voiceCommas === false), JSON.stringify(saved.map((s) => s.voiceCommas)))
    } else check("and nothing was fetched", fs.readdirSync(dir).length === 0)
  } catch (error) { check(label, false, error.stack ?? String(error)) } finally { t.kill() }
}
model.close()
console.log(failed() ? `\n${failed()} failed` : "\nall passed")
process.exit(failed() ? 1 : 0)
