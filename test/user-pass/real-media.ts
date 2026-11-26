// Real media generation, cheaply: one 2-second text-to-video and one 2-second image-to-video on xAI's
// Grok Imagine Video 1.5 Lite (about $0.04 each), one xAI picture and one GPT Image 1 Mini picture. Costs money.
//
//   bun test/user-pass/real-media.ts [--key-file <file.env>] [--stored openai]
//
// Keys: XAI_API_KEY / OPENAI_API_KEY from the environment, or read from --key-file (KEY=value lines), into this
// process only, never printed. A throwaway profile, so no stored key is read; OpenAI is skipped without a key.
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { execFileSync } from "node:child_process"

const temp = (prefix: string) => fs.mkdtempSync(path.join(os.tmpdir(), prefix))
// --stored openai: that provider's key from CodeGoblin's own auth.json, read (never written) before the profile
// is switched to a throwaway one.
const storedAt = process.argv.indexOf("--stored")
if (storedAt > 0) {
  const store = JSON.parse(fs.readFileSync(path.join(os.homedir(), ".local", "share", "codegoblin", "auth.json"), "utf8"))
  for (const id of process.argv[storedAt + 1]!.split(",")) {
    const key = store[id]?.type === "api" ? store[id].key : undefined
    if (key && !process.env[id.toUpperCase() + "_API_KEY"]) process.env[id.toUpperCase() + "_API_KEY"] = key
  }
}
process.env.CODEGOBLIN_DIR = temp("cg-real-media-profile-")
const fileAt = process.argv.indexOf("--key-file")
if (fileAt > 0) {
  for (const line of fs.readFileSync(process.argv[fileAt + 1]!, "utf8").split(/\r?\n/)) {
    const match = /^\s*(?:export\s+)?(XAI_API_KEY|OPENAI_API_KEY)\s*=\s*"?([^"\s]+)"?\s*$/.exec(line)
    if (match && !process.env[match[1]!]) process.env[match[1]!] = match[2]
  }
}

const { runMedia } = await import("../../src/core/media")
let failures = 0
const check = (name: string, ok: boolean, detail = "") => { if (!ok) failures++; console.log((ok ? "PASS " : "FAIL ") + name + (detail ? "\n     " + detail : "")) }
const probe = (file: string) => JSON.parse(execFileSync("ffprobe", ["-v", "error", "-show_entries", "format=duration:stream=codec_type,codec_name,width,height", "-of", "json", file], { encoding: "utf8" }))
let spent = 0

const project = temp("cg-real-media-")
if (!process.env.XAI_API_KEY) {
  check("an xAI key to test with", false, "set XAI_API_KEY or pass --key-file")
} else {
  // ---- text to video ----
  const t0 = Date.now()
  const video = await runMedia("video", "/video a paper boat floating on a rainy puddle, close up --seconds 2 --resolution 480p", project, { provider: "xai", model: "grok-imagine-video-1.5-lite" })
  spent += video.cost ?? 0
  check("xAI text to video: a file came back", video.ok && Boolean(video.output), video.message)
  if (video.ok && video.output) {
    const info = probe(path.join(project, video.output))
    const stream = info.streams.find((s: any) => s.codec_type === "video")
    check("it is a real video of about 2 s", Boolean(stream) && Math.abs(Number(info.format.duration) - 2) < 1.2, `${stream?.codec_name} ${stream?.width}x${stream?.height}, ${Number(info.format.duration).toFixed(2)} s, sound: ${info.streams.some((s: any) => s.codec_type === "audio")}`)
    check("the cost is the one xAI reported", typeof video.cost === "number" && video.cost > 0 && video.cost < 0.2, `$${video.cost} in ${((Date.now() - t0) / 1000).toFixed(0)} s`)
  }

  // ---- a picture, then that picture animated ----
  const picture = await runMedia("image", "/image a small red paper boat on a white table, studio light", project, { provider: "xai", model: "grok-imagine-image" })
  spent += picture.cost ?? 0
  check("xAI picture", picture.ok && Boolean(picture.output), picture.message)
  if (picture.ok) {
    const moved = await runMedia("video", "/video the boat drifts slowly to the right --last-image --seconds 2 --silent", project, { provider: "xai", model: "grok-imagine-video-1.5-lite" })
    spent += moved.cost ?? 0
    check("xAI image to video from the last picture, silent", moved.ok && Boolean(moved.output), moved.message)
    if (moved.ok && moved.output) {
      const info = probe(path.join(project, moved.output))
      check("silent means no sound track", !info.streams.some((s: any) => s.codec_type === "audio"), JSON.stringify(info.streams.map((s: any) => s.codec_type)))
    }
  }
}

if (process.env.OPENAI_API_KEY) {
  const mini = await runMedia("image", "/image a tiny green cube on grey", project, { provider: "openai", model: "gpt-image-1-mini" })
  spent += mini.cost ?? 0
  check("GPT Image 1 Mini picture", mini.ok && Boolean(mini.output), mini.message)
} else console.log("skip GPT Image 1 Mini: no OPENAI_API_KEY")

console.log(`\nfiles in ${project}\nspent about $${spent.toFixed(3)}`)
console.log(failures ? `${failures} failed` : "all passed")
process.exit(failures ? 1 : 0)
