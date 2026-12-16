// Real media generation, at the cheapest settings each provider has. Costs money: cents.
//
//   bun test/user-pass/real-media.ts [--only xai,google,openai] [--key NAME=<file.env>:<VARIABLE>] [--stored openai]
//
// xai:    a 2-second text-to-video and a 2-second image-to-video on Grok Imagine Video 1.5 Lite at 480p, an
//         xAI picture.
// google: a Nano Banana picture (gemini-2.5-flash-image), a Nano Banana 2.1 picture, and a 3-second 360p Gemini
//         Omni 1.2 Flash video.
// openai: a GPT Image 1 Mini picture.
//
// Keys come from the environment (XAI_API_KEY, GEMINI_API_KEY, OPENAI_API_KEY), from `--key GEMINI_API_KEY=
// C:/Users/me/Keys/AI_Models.env:GOOGLE` (a KEY=value file and the variable in it), or with --stored from
// CodeGoblin's own auth.json (read, never written). Into this process only, never printed. A throwaway profile.
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { execFileSync } from "node:child_process"

const temp = (prefix: string) => fs.mkdtempSync(path.join(os.tmpdir(), prefix))
const argument = (name: string) => { const at = process.argv.indexOf(name); return at > 0 ? process.argv[at + 1] : undefined }
const all = (name: string) => process.argv.flatMap((value, at) => (process.argv[at - 1] === name ? [value] : []))

for (const spec of all("--key")) {
  const match = /^([A-Z0-9_]+)=(.+):([A-Za-z0-9_]+)$/.exec(spec)
  if (!match) throw new Error("--key NAME=<file>:<VARIABLE>")
  const [, name, file, variable] = match
  const line = fs.readFileSync(file!, "utf8").split(/\r?\n/).find((each) => new RegExp(`^\\s*(?:export\\s+)?${variable}\\s*=`).test(each))
  const value = line?.replace(/^[^=]*=\s*/, "").replace(/^"|"\s*$/g, "").trim()
  if (value && !process.env[name!]) process.env[name!] = value
}
const stored = argument("--stored")
if (stored) {
  const store = JSON.parse(fs.readFileSync(path.join(os.homedir(), ".local", "share", "codegoblin", "auth.json"), "utf8"))
  for (const id of stored.split(",")) {
    const key = store[id]?.type === "api" ? store[id].key : undefined
    if (key && !process.env[id.toUpperCase() + "_API_KEY"]) process.env[id.toUpperCase() + "_API_KEY"] = key
  }
}
process.env.CODEGOBLIN_DIR = temp("cg-real-media-profile-")
// The real home's ~/.claude/CLAUDE.md (Shawn's name, email) would ride along as global instructions: never to a provider.
process.env.CODEGOBLIN_DISABLE_INSTRUCTION_FILES = "1"
const only = new Set((argument("--only") ?? "xai,google,openai").split(","))

const { runMedia } = await import("../../src/core/media")
let failures = 0
const check = (name: string, ok: boolean, detail = "") => { if (!ok) failures++; console.log((ok ? "PASS " : "FAIL ") + name + (detail ? "\n     " + detail : "")) }
const probe = (file: string) => JSON.parse(execFileSync("ffprobe", ["-v", "error", "-show_entries", "format=duration:stream=codec_type,codec_name,width,height", "-of", "json", file], { encoding: "utf8" }))
const describe = (file: string) => { const info = probe(file); const video = info.streams.find((s: any) => s.codec_type === "video"); return { info, video, text: `${video?.codec_name} ${video?.width}x${video?.height}, ${Number(info.format.duration).toFixed(2)} s, sound: ${info.streams.some((s: any) => s.codec_type === "audio")}` } }
let spent = 0
const project = temp("cg-real-media-")
const picture = async (label: string, provider: string, model: string, prompt: string) => {
  const t0 = Date.now()
  const made = await runMedia("image", "/image " + prompt, project, { provider, model })
  spent += made.cost ?? 0
  const size = made.output ? describe(path.join(project, made.output)).video : undefined
  check(`${label}: a picture`, made.ok && Boolean(size?.width), `${made.message} | ${size?.width}x${size?.height} in ${((Date.now() - t0) / 1000).toFixed(0)} s`)
  return made
}

if (only.has("xai")) {
  if (!process.env.XAI_API_KEY) check("an xAI key to test with", false, "set XAI_API_KEY or pass --key")
  else {
    const video = await runMedia("video", "/video a paper boat floating on a rainy puddle, close up --seconds 2 --resolution 480p", project, { provider: "xai", model: "grok-imagine-video-1.5-lite" })
    spent += video.cost ?? 0
    check("xAI text to video", video.ok && Boolean(video.output), video.message + (video.output ? " | " + describe(path.join(project, video.output)).text : ""))
    const made = await picture("xAI", "xai", "grok-imagine-image", "a small red paper boat on a white table, studio light")
    if (made.ok) {
      const moved = await runMedia("video", "/video the boat drifts slowly to the right --last-image --seconds 2 --silent", project, { provider: "xai", model: "grok-imagine-video-1.5-lite" })
      spent += moved.cost ?? 0
      check("xAI image to video, silent", moved.ok && Boolean(moved.output) && !describe(path.join(project, moved.output!)).info.streams.some((s: any) => s.codec_type === "audio"), moved.message)
    }
  }
}

if (only.has("google")) {
  if (!process.env.GEMINI_API_KEY && !process.env.GOOGLE_API_KEY) check("a Google key to test with", false, "set GEMINI_API_KEY or pass --key")
  else {
    await picture("Nano Banana (gemini-2.5-flash-image)", "google", "gemini-2.5-flash-image", "a small green goblin reading a book, flat illustration")
    await picture("Nano Banana 2.1", "google", "gemini-nano-banana-2.1", "a small green goblin waving, flat illustration")
    const t0 = Date.now()
    const video = await runMedia("video", "/video a paper boat floating on a puddle, gentle rain --seconds 3 --resolution 360p", project, { provider: "google", model: "gemini-omni-1.2-flash" })
    spent += video.cost ?? 0
    check("Gemini Omni 1.2 Flash video, 3 s at 360p", video.ok && Boolean(video.output), `${video.message}${video.output ? " | " + describe(path.join(project, video.output)).text : ""} in ${((Date.now() - t0) / 1000).toFixed(0)} s`)
  }
}

if (only.has("openai")) {
  if (process.env.OPENAI_API_KEY) await picture("GPT Image 1 Mini", "openai", "gpt-image-1-mini", "a tiny green cube on grey")
  else console.log("skip GPT Image 1 Mini: no OPENAI_API_KEY")
}

console.log(`\nfiles in ${project}\nspent about $${spent.toFixed(3)} (by the providers' own figures where they give one)`)
console.log(failures ? `${failures} failed` : "all passed")
process.exit(failures ? 1 : 0)
