/**
 * Stands in for the speech process. FAKE_VOICE is a file whose text says what each new process does, one word a
 * process, the last one repeated: ok, die (at the first request), die-once (whichever process is first asked), error (the engine's own words for no memory),
 * hang (never answers), slow (answers after 800 ms). Each start is appended to FAKE_VOICE + ".starts".
 */
import fs from "node:fs"
const plan = process.env.FAKE_VOICE!
const starts = plan + ".starts"
const before = fs.existsSync(starts) ? fs.readFileSync(starts, "utf8").trim().split("\n").length : 0
fs.appendFileSync(starts, process.pid + " commas=" + (process.env.CG_VOICE_COMMAS ? "yes" : "no") + "\n")
let buffer = ""
for await (const chunk of Bun.stdin.stream()) {
  buffer += new TextDecoder().decode(chunk)
  for (let end = buffer.indexOf("\n"); end >= 0; end = buffer.indexOf("\n")) {
    const request = JSON.parse(buffer.slice(0, end)) as { id: number; wav?: string; words?: string; warm?: boolean }
    buffer = buffer.slice(end + 1)
    const words = fs.readFileSync(plan, "utf8").trim().split(/\s+/)
    const todo = words[Math.min(before, words.length - 1)]
    if (todo === "hang") continue
    if (todo === "die") process.exit(3)
    if (todo === "die-once" && !fs.existsSync(plan + ".died")) { fs.writeFileSync(plan + ".died", ""); process.exit(3) }
    if (todo === "nomemory") process.exit(137)
    const answer = todo === "error" ? { id: request.id, error: "Please check your config!" } : { id: request.id, text: request.words ?? (request.warm ? "" : "heard " + Math.round(Buffer.from(request.wav!, "base64").length / 32000) + " s") }
    if (todo === "slow") await Bun.sleep(800)
    process.stdout.write(JSON.stringify(answer) + "\n")
  }
}
