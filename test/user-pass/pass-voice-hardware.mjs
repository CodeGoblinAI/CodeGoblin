// User pass, both apps: dictation on a computer that is short of memory, or too busy. Nothing said may be lost or
// garbled without a word. The speech process is a stand-in that does what a plan file says (test/fixtures/
// fake-voice-worker.ts): answers, dies, says it has no memory, hangs. Its failures are the real ones, seen by capping
// the real engine's memory with a Windows job.
import fs from "node:fs"
import path from "node:path"
import { execFileSync } from "node:child_process"
import { check, failed, fakeModel, tempDir, tui, web, delay, plain } from "./harness.mjs"

if (process.platform !== "win32") { console.log("Windows only (its voice makes the test recording) - skipped"); process.exit(0) }
const modelDir = tempDir("cg-hw-model-")
for (const [name, bytes] of [["tokens.txt", 315894], ["model.int8.onnx", 239233841]]) { const fd = fs.openSync(path.join(modelDir, name), "w"); fs.ftruncateSync(fd, bytes); fs.closeSync(fd) }
const plan = path.join(tempDir("cg-hw-plan-"), "plan")
const does = (words) => { fs.writeFileSync(plan, words); fs.rmSync(plan + ".starts", { force: true }); fs.rmSync(plan + ".died", { force: true }) }
const wav = path.join(tempDir("cg-hw-wav-"), "say.wav")
const speak = (file, rate) => execFileSync("powershell.exe", ["-NoProfile", "-Command", `Add-Type -AssemblyName System.Speech; $f = New-Object System.Speech.AudioFormat.SpeechAudioFormatInfo(${rate}, [System.Speech.AudioFormat.AudioBitsPerSample]::Sixteen, [System.Speech.AudioFormat.AudioChannel]::Mono); $s = New-Object System.Speech.Synthesis.SpeechSynthesizer; $s.SetOutputToWaveFile('${file}', $f); $s.SpeakSsml('<speak version="1.0" xmlns="http://www.w3.org/2001/10/synthesis" xml:lang="en-US">Please list the files in this folder.<break time="1200ms"/>Then tell me which one is the largest.<break time="1200ms"/></speak>'); $s.Dispose()`])
speak(wav, 48000)
const extraEnv = { CG_VOICE_MODEL_DIR: modelDir, FAKE_VOICE: plan, CG_VOICE_WORKER: path.join(import.meta.dirname, "..", "fixtures", "fake-voice-worker.ts"), CG_FAKE_FREE_MB: "300" }
const model = await fakeModel(() => ({ text: "ok" }))

does("ok")
let w = await web({ model, cwd: tempDir("cg-hw-project-"), extraEnv, browserArgs: ["--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream", "--use-file-for-fake-audio-capture=" + wav], permissions: ["microphone"] })
const box = () => w.page.evaluate(() => ({ value: document.getElementById("input").value, locked: document.getElementById("input").readOnly, hint: document.getElementById("hint").textContent }))
const until = (f, arg, ms = 20000) => w.page.waitForFunction(f, arg, { timeout: ms }).then(() => true, () => false)
const start = async () => { await w.page.locator("#mic").click(); return until(() => typeof voiceRec !== "undefined" && voiceRec && voiceRec.length > 8000) }
const settled = () => until(() => !voiceRec && !voiceBusy)
const heardSeconds = (text) => [...text.matchAll(/heard (\d+) s/g)].reduce((sum, m) => sum + Number(m[1]), 0)
try {
  await w.send("/clear", 500)

  // 1. The process dies at its first request: replaced, and nobody is told.
  does("die ok")
  await start(); await delay(4500)
  await w.page.locator("#mic").click(); await settled()
  let now = await box()
  check("a speech process that dies is replaced: the words arrive as if nothing had happened", /heard \d+ s/.test(now.value) && !now.locked && /from your voice/.test(now.hint), JSON.stringify(now))
  await w.box.fill("")

  // 2. Fine at first, then no memory: what was heard is kept, the rest waits, nothing is passed over.
  does("ok")
  await start()
  check("a stretch that ended in a pause is kept while you talk", await until(() => voiceRec && voiceRec.live.parts.length >= 1))
  const first = await w.page.evaluate(() => voiceRec.live.parts.join(" "))
  does("error")
  check("no memory while you talk: it says the text is held up, that it is still listening, and why", await until(() => /still listening, and nothing is lost.*not enough memory.*300 MB is free/.test(document.getElementById("hint").textContent)), (await box()).hint)
  await delay(1500)
  const total = await w.page.evaluate(() => voiceRec.length / 16000)
  await w.page.locator("#mic").click(); await settled()
  now = await box()
  check("stopping puts in what was heard and says the recording is kept", now.value.startsWith(first.slice(0, 5)) && /as far as it got/.test(now.hint) && /Your recording is kept\./.test(now.hint) && !now.locked, JSON.stringify(now))
  const before = heardSeconds(now.value)
  await w.page.locator(".hint-action").click()
  await delay(300); await settled()
  check("trying again with still no memory keeps it still", /Your recording is kept/.test((await box()).hint) && heardSeconds((await box()).value) === before, JSON.stringify(await box()))
  does("ok")
  await w.page.locator(".hint-action").click()
  await delay(300); await settled()
  now = await box()
  check("with memory again, Try again puts in the rest, after what was there: all of it, once", Math.abs(heardSeconds(now.value) - total) <= 3 && heardSeconds(now.value) > before && /from your voice/.test(now.hint), JSON.stringify({ now, total, before }))
  await w.page.locator("#input").press("Control+a"); await w.page.keyboard.press("Delete")

  // 3. Nothing at all worked: the box is as it was, the recording is kept, and /voice retry does the same as the button.
  does("error")
  await w.box.fill("Note:")
  await start(); await delay(2500)
  await w.page.locator("#mic").click(); await settled()
  now = await box()
  check("nothing heard at all: what you had typed is as it was, and it says why", now.value === "Note:" && /not enough memory/.test(now.hint) && /kept/.test(now.hint), JSON.stringify(now))
  does("ok")
  await w.send("/voice retry", 400); await settled()
  check("/voice retry tries the kept recording", heardSeconds((await box()).value) >= 2, JSON.stringify(await box()))
  await w.box.fill("")
  await w.send("/voice retry", 600)
  check("with none kept it says so", /no recording to try again/.test((await box()).hint), JSON.stringify(await box()))
  await w.box.fill("")

  // 4. The microphone goes away in the middle.
  await start(); await until(() => voiceRec && voiceRec.length > 40000)
  await w.page.evaluate(() => voiceRec.stream.getAudioTracks()[0].dispatchEvent(new Event("ended")))
  await settled()
  now = await box()
  check("a microphone unplugged ends the recording and keeps what was said", heardSeconds(now.value) >= 2 && /disconnected - this is what was heard/.test(now.hint) && !now.locked, JSON.stringify(now))
  await w.box.fill("")

  // 5. The page stalls, as it does on a computer that is rendering. Every piece of sound once, in order.
  for (const block of [600, 1500]) {
    await start()
    const r = await w.page.evaluate(async (block) => {
      const from = voiceRec.length, t = performance.now()
      while (performance.now() - t < 6000) { await new Promise((f) => setTimeout(f, 300)); const s = performance.now(); while (performance.now() - s < block) {} }
      await new Promise((f) => setTimeout(f, 400))
      const p = voiceRec.pcm, end = voiceRec.length; let repeats = 0, pieces = 0
      for (let i = from; i + 24000 < end; i += 400) {
        let loud = 0; for (let k = 0; k < 400; k++) loud += Math.abs(p[i + k]); if (loud / 400 < 0.005) continue
        pieces++
        for (let j = i + 400; j < i + 23000; j++) { let k = 0; while (k < 400 && Math.abs(p[i + k] - p[j + k]) < 1e-7) k++; if (k === 400) { repeats++; break } }
      }
      return { wall: (performance.now() - t) / 1000, got: (end - from) / 16000, repeats, pieces }
    }, block)
    check(`the page stalling ${block} ms at a time loses and repeats none of the sound`, r.repeats === 0 && r.pieces > 20 && r.got > r.wall * 0.9, JSON.stringify(r))
    await w.page.keyboard.press("Escape"); await delay(400)
  }

  // A microphone that is slow to open (the computer is busy), and somebody who changes their mind meanwhile.
  await w.page.evaluate(() => { const real = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices); window.__real = real; navigator.mediaDevices.getUserMedia = async (c) => { await new Promise((f) => setTimeout(f, 1500)); return real(c) } })
  const off = () => w.page.evaluate(() => !voiceRec && !voiceStarting && document.getElementById("mic").getAttribute("aria-pressed") !== "true" && !document.getElementById("input").readOnly)
  await w.page.locator("#mic").click(); await delay(300); await w.page.locator("#mic").click(); await delay(2500)
  check("clicked again while the microphone is still opening: it does not come on", await off(), JSON.stringify(await box()))
  await w.page.locator("#mic").click(); await delay(300); await w.page.keyboard.press("Escape"); await delay(2500)
  check("Esc while it is still opening: it does not come on", await off(), JSON.stringify(await box()))
  await w.box.focus()
  for (let i = 0; i < 6; i++) { await w.page.keyboard.down(" "); await delay(40) }
  await delay(200); await w.page.keyboard.up(" "); await delay(2500)
  check("Space let go while it is still opening: it does not come on, and no spaces are left", await off() && /too short/.test((await box()).hint) && (await box()).value.trim() === "", JSON.stringify(await box()))
  await w.page.evaluate(() => { navigator.mediaDevices.getUserMedia = window.__real })
  await w.box.fill("")
  // Clicked while the last one is still being turned into text: records again straight after.
  does("slow")
  await start(); await delay(2500)
  await w.page.locator("#mic").click(); await delay(150)
  const busy = await w.page.evaluate(() => voiceBusy)
  await w.page.locator("#mic").click()
  check("clicked while the last words are being worked out: it records again when they are in", busy && await until(() => Boolean(voiceRec)) && /heard/.test((await box()).value), JSON.stringify({ busy, now: await box() }))
  await w.page.keyboard.press("Escape"); await settled(); await w.box.fill("")

  // 6. Mashed, with the process failing at random: no microphone left open, the box never left locked, no page errors.
  await w.page.evaluate(() => { window.__streams = []; const real = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices); navigator.mediaDevices.getUserMedia = async (c) => { const s = await real(c); window.__streams.push(s); return s } })
  for (let i = 0; i < 14; i++) {
    does(["ok", "error", "die ok", "die", "error ok", "nomemory ok"][i % 6])
    await w.page.locator("#mic").click({ force: true }); await delay([0, 120, 700, 1600][i % 4])
    const how = i % 5
    if (how === 0) await w.page.keyboard.press("Escape")
    else if (how === 1) { if (await until(() => voiceRec, null, 1500)) await w.page.keyboard.press("Enter") }
    else { await w.page.locator("#mic").click({ force: true }); if (how === 3) await w.page.locator("#mic").click({ force: true }) }
    if (i % 3 === 0 && await w.page.locator(".hint-action").count()) await w.page.locator(".hint-action").click({ force: true }).catch(() => {})
    await delay(250)
  }
  if (await w.page.evaluate(() => Boolean(voiceRec))) await w.page.keyboard.press("Escape")
  does("ok")
  check("after mashing it through failures, it comes to rest", await settled())
  const open = await w.page.evaluate(() => window.__streams.filter((s) => s.getTracks().some((t) => t.readyState === "live")).length)
  now = await box()
  check("no microphone left open, and the box is yours", open === 0 && !now.locked, JSON.stringify({ open, now }))
  check("nothing was sent on its own", model.seen.length === 0)
  // The failures forced above are answered 400; anything else is ours.
  const errors = w.errors.filter((e) => !/status of 400/.test(e))
  check("no page errors", errors.length === 0, errors.join(" | "))
} catch (error) { check("hardware pass, web", false, error.stack ?? String(error)) } finally { await w.close() }

// The terminal.
const short = path.join(tempDir("cg-hw-wav16-"), "say.wav")
speak(short, 16000)
const screenOf = (t) => plain(t.out.split("\x1b[2J").at(-1)).replace(/\r/g, "")
const boxOf = (t) => screenOf(t).split("\n").filter((line) => /^\s*\| /.test(line)).at(-1) ?? ""
const waitFor = async (t, pattern, ms = 15000) => { for (let waited = 0; waited < ms; waited += 200) { if (pattern.test(screenOf(t))) return true; await delay(200) } return false }
does("error")
const t = await tui({ model, cwd: tempDir("cg-hw-tui-"), cols: 150, rows: 36, extraEnv: { ...extraEnv, CG_VOICE_FAKE_WAV: short } })
try {
  await waitFor(t, /ask · /)
  t.write("/voice\r"); await waitFor(t, /● listening/, 5000); await delay(600); t.write("\r")
  check("terminal: no memory - it says so, and that the recording is kept", await waitFor(t, /recording kept, \/voice retry tries it again - There is not enough memory/), screenOf(t).split("\n").filter((l) => /voice|memory/.test(l)).join(" | "))
  t.write("/voice retry\r")
  await delay(3000)
  check("terminal: trying again with still none keeps it", /recording kept/.test(screenOf(t)), boxOf(t))
  does("ok")
  t.write("/voice retry\r")
  check("terminal: /voice retry puts it in the prompt", await waitFor(t, /\| heard \d+ s/i), boxOf(t))
  t.write("\x15"); await delay(200)
  t.write("/voice retry\r")
  check("terminal: with none kept it says so", await waitFor(t, /no recording to try again/), screenOf(t).slice(-300))
  does("die-once")
  t.write("/voice\r"); await waitFor(t, /● listening/, 5000); await delay(600); t.write("\r")
  check("terminal: a speech process that dies is replaced, and the text arrives", await waitFor(t, /\| heard \d+ s/i), boxOf(t))
  check("terminal: nothing was sent", model.seen.length === 0, String(model.seen.length))
} catch (error) { check("hardware pass, terminal", false, error.stack ?? String(error)) } finally { t.kill() }
model.close()
console.log(failed() ? `\n${failed()} failed` : "\nall passed")
process.exit(failed() ? 1 : 0)
