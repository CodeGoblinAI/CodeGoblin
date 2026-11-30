// User pass: your own words for voice input. Shawn: "I would just have to add it to my vocab or something (which should
// be wired up as well)". Typed, never pronounced.
//   web: Settings > Voice adds and removes a word; /voice add does too, keeping its capitals; a spoken name is spelled
//        that way when dictated (the real speech model, if it is on this machine)
//   terminal, same profile: /voice words lists them; a setting changed there does not wipe a word added in the
//        browser; Enter on a word takes it out, and the browser's dictation stops using it
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { execFileSync } from "node:child_process"
import { check, failed, fakeModel, tempDir, web, tui, delay } from "./harness.mjs"

const modelDir = [process.env.CG_VOICE_MODEL_DIR, path.join(os.homedir(), ".local", "share", "codegoblin", "voice", "sensevoice")]
  .find((dir) => dir && fs.existsSync(path.join(dir, "model.int8.onnx")))
const spoken = Boolean(modelDir) && process.platform === "win32"
const speech = path.join(tempDir("cg-voicewords-wav-"), "say.wav")
if (spoken) execFileSync("powershell.exe", ["-NoProfile", "-Command", `Add-Type -AssemblyName System.Speech; $f = New-Object System.Speech.AudioFormat.SpeechAudioFormatInfo(48000, [System.Speech.AudioFormat.AudioBitsPerSample]::Sixteen, [System.Speech.AudioFormat.AudioChannel]::Mono); $s = New-Object System.Speech.Synthesis.SpeechSynthesizer; $s.SetOutputToWaveFile('${speech}', $f); $s.Speak('We should look at the reemon hypothesis now.'); $s.Dispose()`])
const model = await fakeModel(() => ({ text: "ok" }))
const profile = tempDir("cg-voicewords-profile-"), project = tempDir("cg-voicewords-project-")
const w = await web({ model, cwd: project, profile, ...(spoken ? { extraEnv: { CG_VOICE_MODEL_DIR: modelDir, CG_VOICE_COMMA_DIR: path.join(profile, "comma-model") }, permissions: ["microphone"],
  browserArgs: ["--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream", "--use-file-for-fake-audio-capture=" + speech] } : {}) })
const { page } = w
const commaDir = path.join(profile, "comma-model")
const commaCopy = path.join(import.meta.dirname, "..", "..", "output", "stt-eval", "commas-real")
const words = () => page.evaluate(() => fetch("/api/voice/words").then((r) => r.json()).then((r) => r.words))
const tidy = (parts) => page.evaluate((parts) => fetch("/api/voice/tidy", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ parts }) }).then((r) => r.json()).then((r) => r.text), parts)
const SHOWN = ["Testing that it's working as intended now. Before it was hogging a bunch of ram, presumably now, it will not be doing so.", "Anyways, Reiman hypothesis.", "Now that it's written, presumably, the ran hypothesis can be.", "Easily used."]
let t
try {
  await w.send("/clear", 500)
  const before = await tidy(SHOWN)
  check("from the screenshot: RAM in capitals, and a pause is not the end of a sentence", /bunch of RAM,/.test(before) && /can be easily used\.$/.test(before), before)
  await w.send("/settings", 600)
  await page.locator(".set-tab", { hasText: /^Voice$/ }).click(); await delay(300)
  const field = page.locator('[aria-label="A word for voice input"]')
  await field.fill("Riemann hypothesis"); await field.press("Enter"); await delay(600)
  check("Settings > Voice adds a word, shows it, and is ready for the next", (await page.locator("dialog .set-row", { hasText: "Riemann hypothesis" }).locator("button", { hasText: "Remove" }).count()) === 1 && await field.evaluate((n) => n === document.activeElement && n.value === ""))
  await field.fill("Kubernetees"); await field.press("Enter"); await delay(600)
  await page.locator('[aria-label="Remove Kubernetees"]').click(); await delay(600)
  check("Remove takes one out", JSON.stringify(await words()) === JSON.stringify(["Riemann hypothesis"]), JSON.stringify(await words()))
  await field.fill("ab"); await field.press("Enter"); await delay(500)
  check("a word too short to match safely is refused", (await words()).length === 1)
  await page.locator("dialog .set-close").click(); await delay(300)
  await w.send("/voice add Riemann", 800)
  check("/voice add in the browser keeps its capitals", (await words()).includes("Riemann"), JSON.stringify(await words()))
  const after = await tidy(SHOWN)
  check("both mishearings from the screenshot come out as Riemann hypothesis", (after.match(/Riemann hypothesis/g) ?? []).length === 2, after)
  check("an ordinary word that sounds like it stays", (await tidy(["Please remain here."])) === "Please remain here.")
  if (spoken) {
    await page.locator("#mic").click(); await delay(4500); await page.locator("#mic").click()
    for (let i = 0; i < 60 && await w.box.evaluate((n) => n.readOnly); i++) await delay(250)
    await delay(600)
    const said = await w.box.inputValue()
    check("spoken into the microphone, the name is spelled your way", /Riemann hypothesis/.test(said), said)
    await w.box.fill("")
  } else console.log("(no speech model here: the spoken check is skipped)")

  // Missing commas: offered with its size when the comma model is not here; nothing is fetched until asked.
  if (spoken) {
    await w.send("/settings", 600)
    await page.locator(".set-tab", { hasText: /^Voice$/ }).click(); await delay(600)
    const offer = page.locator("dialog .set-row", { hasText: "Missing commas" })
    check("Settings > Voice offers the comma model with what it costs, and has not fetched it", /31 MB download/.test(await offer.innerText()) && /Add \(31 MB\)/.test(await offer.innerText()) && !fs.existsSync(path.join(commaDir, "model.int8.onnx")), await offer.innerText())
    check("without it, dictation is as it was", (await tidy(["If it fails restart the server."])) === "If it fails restart the server.")
    if (fs.existsSync(path.join(commaCopy, "model.int8.onnx"))) {
      fs.mkdirSync(commaDir, { recursive: true })
      for (const f of ["model.int8.onnx", "bpe.vocab"]) fs.copyFileSync(path.join(commaCopy, f), path.join(commaDir, f))
      await page.locator("dialog .set-close").click(); await w.send("/settings", 600)
      await page.locator(".set-tab", { hasText: /^Voice$/ }).click(); await delay(600)
      const on = page.locator("dialog .set-row", { hasText: "Missing commas" }).locator("input")
      check("once it is here the row is a switch, on", await on.isChecked())
      // A running speech process predates it: it answers as it was, and quickly, not with an error.
      const early = await tidy(["If it fails restart the server."])
      check("a speech process from before it still answers", /^If it fails,? restart the server\.$/.test(early), early)
      await on.click(); await delay(400)
      check("switched off, no commas", (await tidy(["If it fails restart the server."])) === "If it fails restart the server.")
      await on.click(); await delay(400)
    }
    await page.locator("dialog .set-close").click(); await delay(200)
  }

  t = await tui({ model, cwd: project, profile })
  await t.type("/voice add SpeakoFlow", 300); await t.type("\r", 900)
  await page.evaluate(() => fetch("/api/voice/words", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ add: "Seedance" }) }))
  await t.type("/voice hold", 300); await t.type("\r", 900)
  check("the terminal adds too, and changing another setting there keeps a word added in the browser meanwhile", JSON.stringify((await words()).slice().sort()) === JSON.stringify(["Riemann", "Riemann hypothesis", "Seedance", "SpeakoFlow"]), JSON.stringify(await words()))
  t.clear(); await t.type("/voice words", 300); await t.type("\r", 900)
  check("/voice words lists them in the terminal", /Voice words/.test(t.screen()) && /Seedance/.test(t.screen()) && /Riemann hypothesis/.test(t.screen()), t.screen().slice(-800))
  await t.type("\x1b[B", 300); await t.type("\r", 900)
  check("Enter on the first word takes out only that one", (await words()).length === 3 && !(await words()).includes("Seedance"), JSON.stringify(await words()))
  { const real = w.errors.filter((e) => !/status of 400/.test(e)); check("no page errors (the refusal above is the only one the browser logs)", real.length === 0 && w.errors.length <= 1, w.errors.join(" / ")) }
} catch (error) { check("voice words pass", false, error.stack ?? String(error)) } finally { t?.kill(); await w.close() }
model.close()
console.log(failed() ? `\n${failed()} failed` : "\nall passed")
process.exit(failed() ? 1 : 0)
