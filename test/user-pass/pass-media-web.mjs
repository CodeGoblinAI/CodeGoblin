// The web app's generated media, end to end: a 3D model you can turn, a video that plays, a picture, each made
// by the real generators against a fake provider (fake-media.mjs, behind a --preload), and each still there
// after a reload and known to the next model. Nothing reaches a real provider; the keys are made up.
import fs from "node:fs"
import path from "node:path"
import { execFileSync } from "node:child_process"
import { check, delay, failed, fakeModel, tempDir, web } from "./harness.mjs"
import { MEDIA_PRELOAD, fakeMedia, makeDracoGlb, makeGlb } from "./fake-media.mjs"

const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==", "base64")
const clips = tempDir("cg-media-clip-")
// VP9 in MP4: Playwright's Chromium has no H.264. A real provider's H.264 plays in a real Chrome.
execFileSync("ffmpeg", ["-hide_banner", "-loglevel", "error", "-f", "lavfi", "-i", "testsrc=size=320x180:rate=10", "-t", "1", "-c:v", "libvpx-vp9", "-pix_fmt", "yuv420p", path.join(clips, "clip.mp4")])
const files = { glb: makeGlb(), mp4: fs.readFileSync(path.join(clips, "clip.mp4")), png: PNG }
// Pending twice: the video takes over 10 s, longer than the 1 s idle limit below plus Bun's few-second timer.
const media = await fakeMedia(files, { videoPolls: 2 })
const model = await fakeModel(() => ({ text: "noted" }))
const project = tempDir("cg-media-project-")

const h = await web({
  model, cwd: project, bunArgs: MEDIA_PRELOAD,
  // A 1-second idle limit: the video takes longer than that, as a real one outlasts the 255 s limit.
  extraEnv: { CG_FAKE_MEDIA_URL: media.url, TRIPO_API_KEY: "fake-tripo", XAI_API_KEY: "fake-xai", OPENAI_API_KEY: "fake-openai", CODEGOBLIN_WEB_IDLE_SECONDS: "1" },
})
const { page, box } = h
const pick = async (id) => { await box.fill("/model " + id); await page.keyboard.press("Escape"); await page.keyboard.press("Enter"); await page.waitForTimeout(400) }
const type = async (text) => { await box.fill(text); await page.keyboard.press("Escape"); await page.keyboard.press("Enter") }
const count = (selector) => page.locator("#thread " + selector).count()
let errorsBeforeBroken = Infinity

try {
  // ---- 3D ----
  await pick("tripo/text-to-model")
  await type("a small stone bridge")
  await page.waitForSelector("#thread model-viewer", { timeout: 20000 })
  check("3D: a generated model appears as a viewer in the thread", (await count("model-viewer")) === 1)
  const loaded = await page.waitForFunction(() => document.querySelector("#thread model-viewer")?.loaded === true, null, { timeout: 30000 }).then(() => true).catch(() => false)
  check("3D: the viewer loaded the model", loaded, await page.evaluate(() => String(customElements.get("model-viewer")) && document.querySelector("#thread .media")?.innerText))
  const tripo = media.seen.find((call) => call.path === "/api.tripo3d.ai/v2/openapi/task" && call.method === "POST")
  check("3D: Tripo was asked for that prompt, as text to model", tripo?.body?.type === "text_to_model" && tripo?.body?.prompt === "a small stone bridge", JSON.stringify(tripo?.body))
  // What it drew: the green cube, not an empty canvas.
  await page.waitForTimeout(800)
  const green = await page.evaluate(async () => {
    const viewer = document.querySelector("#thread model-viewer")
    const image = new Image()
    image.src = viewer.toDataURL("image/png")
    await image.decode()
    const canvas = document.createElement("canvas")
    canvas.width = image.width; canvas.height = image.height
    const context = canvas.getContext("2d")
    context.drawImage(image, 0, 0)
    const { data } = context.getImageData(0, 0, canvas.width, canvas.height)
    let hits = 0
    for (let i = 0; i < data.length; i += 4) if (data[i + 1] > data[i] + 40 && data[i + 1] > data[i + 2] + 40) hits++
    return hits / (data.length / 4)
  })
  check("3D: the model is drawn (green cube pixels on the canvas)", green > 0.02, "share of green pixels " + green.toFixed(3))
  const caption = await page.locator("#thread .media .media-caption").first().innerText()
  check("3D: the file is named and linked under it", /codegoblin-output[\\/]models[\\/].+\.glb/.test(caption), caption)
  check("3D: how to move it is said", (await page.locator("#thread .model-help").first().innerText()).includes("Drag to turn it"))
  // Turning it: a drag changes the camera, much more than auto-rotate would in the same time.
  const viewer = page.locator("#thread model-viewer")
  const before = await viewer.evaluate((el) => el.getCameraOrbit().theta)
  const bounds = await viewer.boundingBox()
  await page.mouse.move(bounds.x + bounds.width / 2, bounds.y + bounds.height / 2)
  await page.mouse.down()
  for (let step = 1; step <= 12; step++) await page.mouse.move(bounds.x + bounds.width / 2 + step * 22, bounds.y + bounds.height / 2, { steps: 2 })
  await page.mouse.up()
  const after = await viewer.evaluate((el) => el.getCameraOrbit().theta)
  check("3D: dragging turns the model", Math.abs(after - before) > 0.6, `theta ${before.toFixed(2)} -> ${after.toFixed(2)}`)
  // Mash: a letter typed with the viewer focused goes to the message box.
  await viewer.click()
  await page.keyboard.type("h")
  check("3D: a letter typed on the viewer goes to the message box", (await box.inputValue()) === "h", JSON.stringify(await box.inputValue()))
  await box.fill("")

  // ---- video ----
  await pick("xai/grok-imagine-video-1.5-lite")
  const before3 = media.seen.length
  await type("/video")
  await page.waitForTimeout(300)
  check("video: /video alone says how to use it", /usage: \/video a paper boat/.test(await h.note()), await h.note())
  await type("/video a boat --seconds 30")
  await page.waitForTimeout(800)
  check("video: a length it cannot make is refused before anything is sent", /makes 1 to 15 whole seconds; 30/.test(await h.thread()) && media.seen.length === before3, await h.note())
  await type("a paper boat on a rainy street")
  await page.waitForSelector("#thread video", { timeout: 30000 })
  const playable = await page.waitForFunction(() => { const v = document.querySelector("#thread video"); return v && v.readyState >= 1 && v.videoWidth === 320 }, null, { timeout: 15000 }).then(() => true).catch(() => false)
  check("video: the video appears and its picture loads", playable, await page.evaluate(() => { const v = document.querySelector("#thread video"); return v && JSON.stringify({ ready: v.readyState, width: v.videoWidth, error: v.error && v.error.code, src: v.src }) }))
  check("video: it has controls", await page.locator("#thread video").evaluate((v) => v.controls))
  const xai = media.seen.find((call) => call.path === "/api.x.ai/v1/videos/generations")
  check("video: xAI was asked for that prompt on the lite model, with the key", xai?.body?.model === "grok-imagine-video-1.5-lite" && xai?.body?.prompt === "a paper boat on a rainy street" && xai?.headers?.authorization === "Bearer fake-xai", JSON.stringify(xai?.body))
  check("video: the download carried no key", media.seen.filter((call) => call.path.startsWith("/vidgen.x.ai/")).every((call) => !call.headers.authorization))
  check("video: the caption names the file and the model", /codegoblin-output[\\/]videos[\\/].+\.mp4\s+via grok-imagine-video-1\.5-lite/.test(await page.locator("#thread .media .media-caption").last().innerText()))

  // ---- a picture ----
  await pick("openai/gpt-image-1-mini")
  await type("a red cube")
  await page.waitForSelector("#thread .media img", { timeout: 20000 })
  const drawn = await page.waitForFunction(() => document.querySelector("#thread .media img")?.naturalWidth === 1, null, { timeout: 10000 }).then(() => true).catch(() => false)
  check("image: GPT Image 1 Mini's picture shows", drawn)
  const openai = media.seen.find((call) => call.path === "/api.openai.com/v1/images/generations")
  check("image: OpenAI was asked as gpt-image-1-mini", openai?.body?.model === "gpt-image-1-mini", JSON.stringify(openai?.body))

  // ---- still there after a reload ----
  const id = await page.evaluate("sessionId")
  check("kept: the generations made a conversation", typeof id === "string" && id.length > 0, String(id))
  await page.reload()
  await page.waitForTimeout(1200)
  await box.fill("/resume " + id); await page.keyboard.press("Escape"); await page.keyboard.press("Enter")
  await page.waitForTimeout(1500)
  const thread = await h.thread()
  check("kept: after a reload the 3D model, the video and the picture are all back", (await count("model-viewer")) === 1 && (await count("video")) === 1 && (await count(".media img")) === 1,
    `viewers ${await count("model-viewer")}, videos ${await count("video")}, images ${await count(".media img")}`)
  check("kept: and so are the prompts that made them", ["a small stone bridge", "a paper boat on a rainy street", "a red cube"].every((prompt) => thread.includes(prompt)))
  const label = await page.locator("#provider-btn .picker-label").innerText()
  check("kept: the conversation's model comes back with it, not 'unavailable'", !/unavailable/i.test(label), label)
  check("kept: the 3D model loads again", await page.waitForFunction(() => document.querySelector("#thread model-viewer")?.loaded === true, null, { timeout: 20000 }).then(() => true).catch(() => false))

  // ---- the next model knows ----
  await h.fixture()
  await h.send("what did I make?", 2500)
  const told = JSON.stringify(model.seen.at(-1)?.messages ?? [])
  check("the next model is told what was made and where",
    told.includes("I generated a 3D model myself with tripo/text-to-model") && told.includes("I generated a video myself with xai/grok-imagine-video-1.5-lite") && told.includes("I generated an image myself with openai/gpt-image-1-mini") && /codegoblin-output.+videos.+\.mp4/.test(told))
  check("the generation metadata itself is not sent", !told.includes('"media"'))

  // ---- Settings ----
  await page.locator("#settings-open").click()
  await page.waitForTimeout(600)
  await page.locator("dialog[open]").getByText("Video", { exact: true }).first().click()
  await page.waitForTimeout(400)
  const settings = await page.locator("dialog[open]").first().innerText().catch(() => "")
  check("Settings: a Video section with the video models and their length setting", /Video/.test(settings) && /Grok Imagine Video 1\.5 Lite/.test(settings) && /Length/.test(settings), settings.slice(0, 600))
  await page.keyboard.press("Escape")

  // ---- a Draco-compressed model ----
  // Its decoder is served by the app (/vendor/draco/); model-viewer would fetch it from www.gstatic.com, which the
  // page's policy refuses, and the model "could not be shown". The magenta cube can only be drawn once decoded.
  files.glb = await makeDracoGlb()
  await pick("tripo/text-to-model")
  await type("a compressed bridge")
  const decoded = await page.waitForFunction(() => { const all = document.querySelectorAll("#thread model-viewer"); return all.length === 2 && all[1].loaded === true }, null, { timeout: 30000 }).then(() => true).catch(() => false)
  check("3D: a Draco-compressed model loads", decoded, await page.evaluate(() => document.querySelector("#thread .media:last-of-type")?.innerText))
  await page.waitForTimeout(800)
  const magenta = await page.evaluate(async () => {
    const viewer = [...document.querySelectorAll("#thread model-viewer")].at(-1)
    viewer.scrollIntoView()
    const image = new Image()
    image.src = viewer.toDataURL("image/png")
    await image.decode()
    const canvas = document.createElement("canvas")
    canvas.width = image.width; canvas.height = image.height
    const context = canvas.getContext("2d")
    context.drawImage(image, 0, 0)
    const { data } = context.getImageData(0, 0, canvas.width, canvas.height)
    let hits = 0
    for (let i = 0; i < data.length; i += 4) if (data[i] > data[i + 1] + 40 && data[i + 2] > data[i + 1] + 40) hits++
    return hits / (data.length / 4)
  })
  check("3D: the decoded model is drawn (magenta cube pixels)", magenta > 0.02, "share of magenta pixels " + magenta.toFixed(3))
  const decoders = await page.evaluate(() => performance.getEntriesByType("resource").map((entry) => entry.name).filter((name) => /draco|basis|gstatic/.test(name)))
  check("3D: its decoder came from the app, nothing from gstatic", decoders.some((name) => name.includes("/vendor/draco/")) && !decoders.some((name) => name.includes("gstatic")), decoders.join(", "))

  // ---- a model that cannot be shown ----
  // model-viewer logs the broken file itself; that error is the point of this step, so the count stops here.
  errorsBeforeBroken = h.errors.length
  files.glb = Buffer.from("this is not a glb")
  await pick("tripo/text-to-model")
  await type("a broken thing")
  const said = await page.waitForFunction(() => [...document.querySelectorAll("#thread .model-help")].some((el) => /could not be shown here/.test(el.textContent)), null, { timeout: 30000 }).then(() => true).catch(() => false)
  check("3D: a model that cannot be shown says so, and its file is still linked", said && /models[\\/].+\.glb/.test(await page.locator("#thread .media .media-caption").last().innerText()))

  // ---- a narrow window ----
  await page.setViewportSize({ width: 390, height: 800 })
  await page.waitForTimeout(400)
  const fits = await page.evaluate(() => [...document.querySelectorAll("#thread model-viewer, #thread video")].every((el) => el.getBoundingClientRect().right <= window.innerWidth) && document.documentElement.scrollWidth <= window.innerWidth)
  check("narrow window: the viewer and the video fit, nothing scrolls sideways", fits)

  const refused = h.errors.slice(0, errorsBeforeBroken).filter((text) => /Content Security Policy|Refused to/i.test(text))
  check("the page's security policy refused nothing", refused.length === 0, refused.join("\n"))
  const other = h.errors.slice(0, errorsBeforeBroken).filter((text) => !/Content Security Policy|Refused to/i.test(text) && !/Failed to load resource/i.test(text))
  check("no other errors in the page", other.length === 0, other.join("\n"))
} catch (error) {
  check("pass ran to the end", false, error?.stack ?? String(error))
} finally {
  await h.close()
  media.close()
  model.close()
}
console.log(failed() ? `\n${failed()} failed` : "\nall passed")
process.exit(failed() ? 1 : 0)
