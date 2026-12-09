// User pass, web app: voice input as it happens. Shawn: Gemini "does the render while I'm talking, and then at the end
// a final render" - and the end tidies what was heard (filler, stammer, the conversation's names) without changing it.
// Chromium's microphone is a spoken test recording (it loops); the speech model is the real one.
//   1. while you talk, the words heard so far are in the box (quieter, read-only), before you stop
//   2. stopping puts the final words there, tidied; Ctrl+Z gives back exactly what was heard
//   3. Esc while talking takes the live words away again
//   4. a name already in the conversation is spelled as written there
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { execFileSync } from "node:child_process"
import { check, failed, fakeModel, tempDir, web, delay } from "./harness.mjs"

const modelDir = [process.env.CG_VOICE_MODEL_DIR, path.join(os.homedir(), ".local", "share", "codegoblin", "voice", "sensevoice"), path.join(os.homedir(), ".dsh", "speech-to-text", "sensevoice", "models", "sensevoice-onnx")]
  .find((dir) => dir && fs.existsSync(path.join(dir, "model.int8.onnx")) && fs.existsSync(path.join(dir, "tokens.txt")))
if (!modelDir || process.platform !== "win32") { console.log("no speech model on this machine (or not Windows) - skipped"); process.exit(0) }

const speak = (text) => {
  const file = path.join(tempDir("cg-voicelive-wav-"), "say.wav")
  execFileSync("powershell.exe", ["-NoProfile", "-Command", `Add-Type -AssemblyName System.Speech; $f = New-Object System.Speech.AudioFormat.SpeechAudioFormatInfo(48000, [System.Speech.AudioFormat.AudioBitsPerSample]::Sixteen, [System.Speech.AudioFormat.AudioChannel]::Mono); $s = New-Object System.Speech.Synthesis.SpeechSynthesizer; $s.SetOutputToWaveFile('${file}', $f); $s.Speak('${text.replace(/'/g, "''")}'); $s.Dispose()`])
  return file
}
const mic = (file) => ({ browserArgs: ["--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream", "--use-file-for-fake-audio-capture=" + file], permissions: ["microphone"] })
const model = await fakeModel(() => ({ text: "Noted - SenseVoice it is." }))
const box = (w) => w.page.evaluate(() => { const t = document.getElementById("input"); return { value: t.value, readOnly: t.readOnly, dictating: t.classList.contains("dictating") } })
// The last step: the words heard (sent) and tidied (answered).
const finalAnswer = (w) => w.page.waitForResponse((r) => r.url().includes("/api/voice/tidy"), { timeout: 30000 })
  .then(async (r) => ({ heard: JSON.parse(r.request().postData() || "{}").heard, text: (await r.json()).text })).catch(() => ({}))

// 1-3: a stammer to tidy.
let w = await web({ model, cwd: tempDir("cg-voicelive-project-"), extraEnv: { CG_VOICE_MODEL_DIR: modelDir }, ...mic(speak("Please list the the files in this folder.")) })
try {
  await w.send("/clear", 500)
  // Every stretch the page sends while you talk: never the whole recording again, at most one 20 s stretch.
  const sent = []
  w.page.on("request", (r) => { if (r.url().endsWith("/api/voice/transcribe")) sent.push(r.postDataBuffer()?.length ?? 0) })
  await w.box.fill("Note:")
  await w.page.locator("#mic").click()
  const during = await w.page.waitForFunction(() => /files|folder/i.test(document.getElementById("input").value), null, { timeout: 12000 }).then(() => true, () => false)
  const live = await box(w)
  check("while you talk, the words heard so far are already in the box, after what was there", during && live.value.startsWith("Note: ") && live.readOnly && live.dictating, JSON.stringify(live))
  const answer = finalAnswer(w)
  await w.page.locator("#mic").click()
  const result = await answer
  await w.page.waitForFunction(() => !document.getElementById("input").readOnly, null, { timeout: 30000 }).catch(() => {})
  await delay(300)
  const done = await box(w)
  check("the page sent stretches between pauses, never the whole recording again (each at most 20 s of audio)", sent.length >= 2 && Math.max(...sent) <= 44 + 21 * 32000, JSON.stringify(sent))
  check("stopping puts the final words there, tidied, and the box is yours again", done.value === "Note: " + result.text && !done.readOnly && !done.dictating && !/\bthe the\b/i.test(done.value), JSON.stringify({ done, result }))
  if (result.heard && result.heard !== result.text) {
    await w.box.focus(); await w.page.keyboard.press("Control+z"); await delay(200)
    check("Ctrl+Z gives back exactly what was heard", (await box(w)).value === "Note: " + result.heard, JSON.stringify({ now: (await box(w)).value, heard: result.heard }))
  } else check("the speech model heard no stammer this time, so there was nothing to tidy (Ctrl+Z not checked)", true, JSON.stringify(result))
  await w.box.fill("Keep this")
  await w.page.locator("#mic").click()
  await w.page.waitForFunction(() => /files|folder/i.test(document.getElementById("input").value), null, { timeout: 12000 }).catch(() => {})
  await w.page.keyboard.press("Escape"); await delay(400)
  const gone = await box(w)
  check("Esc while talking takes the live words away again", gone.value === "Keep this" && !gone.readOnly, JSON.stringify(gone))
  check("no page errors", w.errors.length === 0, w.errors.join(" | "))
} catch (error) { check("live voice pass", false, error.stack ?? String(error)) } finally { await w.close() }

// 5: mashed. Every way a person hurries a recording: start and stop at once, over and over; Ctrl+S or Ctrl+Enter while the
// words are still arriving; a conversation opened in the middle. Checked by what holds after: no microphone left
// open, nothing sent half-heard, the box unlocked and holding only finished words, no page errors.
w = await web({ model, cwd: tempDir("cg-voicelive-mash-"), extraEnv: { CG_VOICE_MODEL_DIR: modelDir }, ...mic(speak("Please list the files in this folder.")) })
try {
  await w.send("/clear", 500)
  await w.send("first conversation", 1500)
  await w.page.evaluate(() => {
    window.__streams = []
    const real = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices)
    navigator.mediaDevices.getUserMedia = async (c) => { const s = await real(c); window.__streams.push(s); return s }
  })
  const open = () => w.page.evaluate(() => window.__streams.filter((s) => s.getTracks().some((t) => t.readyState === "live")).length)
  const asked = model.seen.length
  for (let i = 0; i < 6; i++) { await w.page.locator("#mic").click(); await delay(60 + i * 40); await w.page.locator("#mic").click(); await delay(120) }
  await w.page.waitForFunction(() => !document.getElementById("input").readOnly, null, { timeout: 15000 }).catch(() => {})
  await delay(800)
  // A start asked for while the last recording is being turned into text is done after it.
  await w.page.waitForFunction(() => !voiceRec && !voiceBusy && !voiceStarting, null, { timeout: 15000 }).catch(() => {})
  check("started and stopped six times at once: no microphone left open, the box unlocked", (await open()) === 0 && !(await box(w)).readOnly, JSON.stringify({ open: await open(), box: await box(w) }))
  await w.box.fill("")
  await w.page.locator("#mic").click()
  await w.page.waitForFunction(() => /files|folder/i.test(document.getElementById("input").value), null, { timeout: 12000 }).catch(() => {})
  await w.page.keyboard.press("Control+s"); await delay(300)
  const stillListening = await w.page.evaluate(() => document.getElementById("mic").getAttribute("aria-pressed") === "true")
  const tidy = finalAnswer(w)
  await w.page.keyboard.press("Control+Enter")
  const result = await tidy
  await w.page.waitForFunction(() => !document.getElementById("input").readOnly, null, { timeout: 15000 }).catch(() => {})
  await delay(500)
  check("Ctrl+S while the words are arriving does nothing; Ctrl+Enter finishes the recording, as Enter does, instead of sending half of it",
    stillListening && model.seen.length === asked && (await box(w)).value === result.text && (await open()) === 0, JSON.stringify({ stillListening, sent: model.seen.length - asked, box: await box(w), result }))
  await w.box.fill("")
  await w.page.locator("#mic").click(); await delay(1800)
  await w.page.locator("#session-list .row.session .label").first().click(); await delay(1200)
  const during = await box(w)
  await w.page.keyboard.press("Enter")
  await w.page.waitForFunction(() => !document.getElementById("input").readOnly, null, { timeout: 15000 }).catch(() => {})
  await delay(500)
  const after = await box(w)
  check("a conversation opened mid-recording: the words keep arriving in the box, and land whole when it stops", during.readOnly && /files|folder/i.test(after.value) && !after.readOnly && after.value.trim().split(/\s+/).length < 40, JSON.stringify({ during, after }))
  check("no page errors after the mashing", w.errors.length === 0, w.errors.join(" | "))
} catch (error) { check("mash pass", false, error.stack ?? String(error)) } finally { await w.close() }

// 4: a name from the conversation.
w = await web({ model, cwd: tempDir("cg-voicelive-project2-"), extraEnv: { CG_VOICE_MODEL_DIR: modelDir }, ...mic(speak("Speech goes through sense voice now.")) })
try {
  await w.send("/clear", 500)
  await w.send("We use SenseVoice for speech.", 2500)
  const answer = finalAnswer(w)
  await w.page.locator("#mic").click(); await delay(3500)
  await w.page.locator("#mic").click()
  const result = await answer
  await delay(400)
  check("a name already in the conversation is spelled as written there", /SenseVoice/.test(await w.box.inputValue()), JSON.stringify(result))
} catch (error) { check("conversation names pass", false, error.stack ?? String(error)) } finally { await w.close() }
model.close()
console.log(failed() ? `\n${failed()} failed` : "\nall passed")
process.exit(failed() ? 1 : 0)
