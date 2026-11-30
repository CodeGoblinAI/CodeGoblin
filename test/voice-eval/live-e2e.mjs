// Live voice text through the real page, measured: a fake microphone plays test/voice-eval's long speech while the
// page records for 30 s and 90 s. Reported: the page's own CPU (Chrome's main thread), the speech process's CPU and
// peak memory, the audio uploaded, and the wait from stop to the final words. Run from the CG-Next root after
// live-bench.ts (which makes output/stt-eval/long-speech.wav): node test/voice-eval/live-e2e.mjs
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { execFileSync } from "node:child_process"
import { fakeModel, tempDir, web, delay } from "../user-pass/harness.mjs"

const OUT = path.join(import.meta.dirname, "..", "..", "output", "stt-eval")
const speech = path.join(OUT, "long-speech.wav")
const modelDir = [process.env.CG_VOICE_MODEL_DIR, path.join(os.homedir(), ".local", "share", "codegoblin", "voice", "sensevoice")].find((d) => d && fs.existsSync(path.join(d, "model.int8.onnx")))
if (!fs.existsSync(speech) || !modelDir) { console.log("run live-bench.ts first (and have the speech model)"); process.exit(0) }
const ps = (command) => execFileSync("powershell.exe", ["-NoProfile", "-Command", command]).toString().trim()
const model = await fakeModel(() => ({ text: "ok" }))
const rows = []
for (const seconds of [30, 90]) {
  const w = await web({ model, cwd: tempDir("cg-live-e2e-"), extraEnv: { CG_VOICE_MODEL_DIR: modelDir },
    browserArgs: ["--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream", "--use-file-for-fake-audio-capture=" + speech], permissions: ["microphone"] })
  try {
    const cdp = await w.page.context().newCDPSession(w.page)
    await cdp.send("Performance.enable")
    const taskTime = async () => (await cdp.send("Performance.getMetrics")).metrics.find((m) => m.name === "TaskDuration").value
    let uploaded = 0, looks = 0
    w.page.on("request", (r) => { if (r.url().endsWith("/api/voice/transcribe")) { uploaded += r.postDataBuffer()?.length ?? 0; looks++ } })
    // Warm the speech engine first (its start is a one-off, not part of talking).
    await w.page.locator("#mic").click(); await delay(2500); await w.page.keyboard.press("Escape"); await delay(1500)
    uploaded = 0; looks = 0
    const worker = Number(ps(`(Get-CimInstance Win32_Process -Filter "ParentProcessId=${w.server.pid}" | Where-Object Name -like '*bun*' | Select-Object -First 1).ProcessId`))
    const cpu = () => Number(ps(`(Get-Process -Id ${worker}).TotalProcessorTime.TotalSeconds`))
    const [cpu0, page0] = [cpu(), await taskTime()]
    await w.page.locator("#mic").click()
    await delay(seconds * 1000)
    const stoppedAt = Date.now()
    await w.page.locator("#mic").click()
    await w.page.waitForFunction(() => !document.getElementById("input").readOnly, null, { timeout: 60000 })
    const wait = Date.now() - stoppedAt
    const [cpu1, page1] = [cpu(), await taskTime()]
    const peak = Number(ps(`(Get-Process -Id ${worker}).PeakWorkingSet64`)) / 2 ** 20
    const words = (await w.box.inputValue()).split(/\s+/).filter(Boolean).length
    rows.push({ seconds, looks, uploadedKB: Math.round(uploaded / 1024), speechCpu: +(cpu1 - cpu0).toFixed(1), pageCpu: +(page1 - page0).toFixed(1), waitMs: wait, peakMB: Math.round(peak), words, errors: w.errors.length })
    console.log(JSON.stringify(rows.at(-1)))
  } finally { await w.close() }
}
model.close()
const cores = os.cpus().length
const table = ["| talking | looks | audio uploaded | speech process CPU | share of one core | page CPU (main thread) | wait after stop | speech process peak RAM | words |", "|---|---|---|---|---|---|---|---|---|",
  ...rows.map((r) => `| ${r.seconds} s | ${r.looks} | ${r.uploadedKB} KB | ${r.speechCpu} s | ${Math.round(100 * r.speechCpu / r.seconds)}% | ${r.pageCpu} s (${Math.round(100 * r.pageCpu / r.seconds)}%) | ${r.waitMs} ms | ${r.peakMB} MB | ${r.words} |`)]
fs.writeFileSync(path.join(OUT, "live-e2e.md"), "# Live voice text through the page\n\n" + table.join("\n") + `\n\n${cores} threads; one core = 100%.\n`)
console.log(table.join("\n"))
process.exit(0)
