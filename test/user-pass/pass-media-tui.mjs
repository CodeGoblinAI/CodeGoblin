// The terminal app's generated media: a video made with /video and by plain typing on a video model, kept in
// the conversation, back after /resume, and known to the next model. The real generator runs against the fake
// provider (fake-media.mjs, behind a --preload); the key is made up.
import fs from "node:fs"
import path from "node:path"
import { check, delay, failed, fakeModel, tempDir, tui } from "./harness.mjs"
import { MEDIA_PRELOAD, fakeMedia, makeGlb } from "./fake-media.mjs"

const media = await fakeMedia({ glb: makeGlb(), mp4: Buffer.from("not really a video, the terminal only names it"), png: Buffer.alloc(0) })
const model = await fakeModel(() => ({ text: "noted" }))
const project = tempDir("cg-media-tui-")
const t = await tui({
  model, cwd: project, bunArgs: MEDIA_PRELOAD, args: ["--model", "xai/grok-imagine-video-1.5-lite"],
  extraEnv: { CG_FAKE_MEDIA_URL: media.url, XAI_API_KEY: "fake-xai" },
})
const sessionFiles = () => {
  const found = []
  const walk = (dir) => { for (const entry of fs.readdirSync(dir, { withFileTypes: true })) { const full = path.join(dir, entry.name); if (entry.isDirectory()) walk(full); else if (/sessions/.test(full) && full.endsWith(".json")) found.push(full) } }
  walk(t.profile)
  return found
}

try {
  await t.type("/video a boat --seconds 30\r", 1200)
  check("a length the model cannot make is refused, nothing sent", /makes 1 to 15 whole seconds; 30/.test(t.screen()) && !media.seen.length, t.screen().slice(-600))

  await t.type("a paper boat on a rainy street\r", 300)
  await t.until((s) => /codegoblin-output[\\/]videos[\\/][^\s]+\.mp4/.test(s), 30000, "the video's path")
  check("typing on a video model makes a video and names its file and model", /videos[\\/][^\s]+\.mp4\s+via grok-imagine-video-1\.5-lite/.test(t.screen()))
  const made = fs.readdirSync(path.join(project, "codegoblin-output", "videos"))
  check("the file is written in the project", made.length === 1 && made[0].endsWith("-a-paper-boat-on-a-rainy-street.mp4"), made.join(", "))

  await delay(500)
  const saved = sessionFiles().map((file) => JSON.parse(fs.readFileSync(file, "utf8"))).find((session) => (session.messages ?? []).some((message) => message.media))
  check("the video is kept in the conversation", saved?.messages.some((message) => message.media?.kind === "video" && message.display === "a paper boat on a rainy street"))

  await t.type("/new\r", 800)
  t.clear()
  await t.type("/resume " + saved?.id + "\r", 1500)
  check("after /resume the prompt and the video are back", /a paper boat on a rainy street/.test(t.screen()) && /videos[\\/][^\s]+\.mp4/.test(t.screen()), t.screen().slice(-800))

  check("and the video model is still the one selected", !/Saved model unavailable/.test(t.screen()) && /resumed:/.test(t.screen()), t.screen().slice(-300))

  await t.type("/model local/fixture\r", 800)
  await t.type("what did I make?\r", 300)
  await t.until(() => model.seen.length > 0, 15000, "a request to the model")
  const told = JSON.stringify(model.seen.at(-1).messages)
  check("the next model is told what was made and where", told.includes("I generated a video myself with xai/grok-imagine-video-1.5-lite") && /videos.+\.mp4/.test(told))
} catch (error) {
  check("pass ran to the end", false, error?.stack ?? String(error))
} finally {
  t.kill()
  media.close()
  model.close()
}
console.log(failed() ? `\n${failed()} failed` : "\nall passed")
process.exit(failed() ? 1 : 0)
