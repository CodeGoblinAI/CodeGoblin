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
const finalAnswer = (w) => w.page.waitForResponse((r) => r.url().includes("/api/voice/transcribe?final=1"), { timeout: 30000 }).then((r) => r.json()).catch(() => ({}))

// 1-3: a stammer to tidy.
let w = await web({ model, cwd: tempDir("cg-voicelive-project-"), extraEnv: { CG_VOICE_MODEL_DIR: modelDir }, ...mic(speak("Please list the the files in this folder.")) })
try {
  await w.send("/clear", 500)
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
