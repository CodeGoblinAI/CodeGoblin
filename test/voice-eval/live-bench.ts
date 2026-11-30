// What live voice text costs: CPU, memory and waiting, for short and long speech, done three ways.
//   once      one pass when you stop (no live text)
//   regrow    live text as first built: every ~1.1 s the whole recording so far is turned into text again
//   segments  live text by pauses: a stretch that ends in a pause is turned into text once and kept; only the open
//             tail is redone each pass, and stopping waits for the tail alone
// The speech model is the real one (SenseVoice, CPU, its own process); its CPU time and memory are read from that
// process. Run from the CG-Next root:
//   CG_VOICE_MODEL_DIR=<dir with model.int8.onnx> bun test/voice-eval/live-bench.ts
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { execFileSync } from "node:child_process"
import { transcribe, stopVoice, wavFromPcm16 } from "../../src/core/voice"
import { pauseSplits } from "../../src/core/voice-cleanup"

const OUT = path.join(import.meta.dir, "..", "..", "output", "stt-eval")
fs.mkdirSync(OUT, { recursive: true })
const RATE = 16000
const LONG = path.join(OUT, "long-speech.wav")
if (!fs.existsSync(LONG)) {
  const text = [
    "Hey there, we are testing the new voice input to see if it works a bit better than before.",
    "I want the words to show up while I am still talking, and I want the final text to be clean.",
    "The sidebar button should stay in the same place when the list opens and closes.",
    "Next, run the tests on the web app, then check the memory and the CPU while it records.",
    "If something looks wrong, write it down and fix it before we merge anything into main.",
    "We also want the grammar and the structure to come out right, like a careful writer would type it.",
    "Short prompts matter most, but a long prompt should not make the computer slow or hot.",
  ].join(" ")
  const ps = `Add-Type -AssemblyName System.Speech; $f = New-Object System.Speech.AudioFormat.SpeechAudioFormatInfo(${RATE}, [System.Speech.AudioFormat.AudioBitsPerSample]::Sixteen, [System.Speech.AudioFormat.AudioChannel]::Mono); $s = New-Object System.Speech.Synthesis.SpeechSynthesizer; $s.SetOutputToWaveFile('${LONG}', $f); $s.Speak('${(text + " " + text + " " + text).replace(/'/g, "''")}'); $s.Dispose()`
  execFileSync("powershell.exe", ["-NoProfile", "-Command", ps])
}
const wav = fs.readFileSync(LONG)
const pcm = new Int16Array(wav.buffer, wav.byteOffset + 44, (wav.byteLength - 44) / 2)
const seconds = pcm.length / RATE
const slice = (from: number, to: number) => wavFromPcm16(pcm.subarray(Math.floor(from * RATE), Math.floor(to * RATE)))

// The speech engine's own process: CPU seconds and memory, read by Windows.
await transcribe(slice(0, 3), "en")
const worker = Number(execFileSync("powershell.exe", ["-NoProfile", "-Command", `(Get-CimInstance Win32_Process -Filter "ParentProcessId=${process.pid}" | Where-Object Name -like '*bun*' | Select-Object -First 1).ProcessId`]).toString().trim())
const sample = () => {
  const [cpu, ws, peak] = execFileSync("powershell.exe", ["-NoProfile", "-Command", `$p = Get-Process -Id ${worker}; "{0} {1} {2}" -f $p.TotalProcessorTime.TotalSeconds, $p.WorkingSet64, $p.PeakWorkingSet64`]).toString().trim().split(" ").map(Number)
  return { cpu: cpu!, ws: ws! / 2 ** 20, peak: peak! / 2 ** 20 }
}
const timed = async (from: number, to: number) => { const t = performance.now(); const text = await transcribe(slice(from, to), "en"); return { ms: performance.now() - t, text } }

type Row = { way: string; speech: number; passes: number; cpu: number; busiest: number; longestPass: number; afterStop: number; ram: number }
const rows: Row[] = []
for (const length of [5, 15, 30, 60, 120].filter((l) => l <= seconds)) {
  for (const way of ["once", "regrow", "segments"] as const) {
    const before = sample()
    let passes = 0, longest = 0, clock = 0, afterStop = 0
    if (way === "once") {
      const r = await timed(0, length); passes = 1; longest = afterStop = r.ms
    } else if (way === "regrow") {
      // As the page did: a pass ~1.1 s after the last ended, or twice as long as the last took, over everything so far.
      let next = 1.1
      while (next < length) { const r = await timed(0, next); passes++; longest = Math.max(longest, r.ms); clock = next + Math.max(1.1, (2 * r.ms) / 1000); next = Math.max(clock, next + r.ms / 1000) }
      const r = await timed(0, length); passes++; longest = Math.max(longest, r.ms); afterStop = r.ms
    } else {
      // Closed stretches once each; the open tail every ~1.1 s; at the stop, the tail only.
      const cuts = pauseSplits(pcm.subarray(0, Math.floor(length * RATE)), RATE).map((c) => c / RATE)
      let closed = 0
      for (let t = 1.1; t < length; t += 1.1) {
        while (cuts.length && cuts[0]! <= t) { const cut = cuts.shift()!; const r = await timed(closed, cut); passes++; longest = Math.max(longest, r.ms); closed = cut }
        if (t - closed > 0.3) { const r = await timed(closed, t); passes++; longest = Math.max(longest, r.ms) }
      }
      const r = await timed(closed, length); passes++; longest = Math.max(longest, r.ms); afterStop = r.ms
    }
    const after = sample()
    rows.push({ way, speech: length, passes, cpu: after.cpu - before.cpu, busiest: (after.cpu - before.cpu) / length, longestPass: longest, afterStop, ram: after.peak })
    console.log(JSON.stringify(rows.at(-1)))
  }
}
stopVoice()
const cores = os.cpus().length
const table = ["| speech | way | passes | CPU seconds | share of the CPU while talking | longest pass | wait after stop | peak RAM of the speech process |", "|---|---|---|---|---|---|---|---|",
  ...rows.map((r) => `| ${r.speech} s | ${r.way} | ${r.passes} | ${r.cpu.toFixed(1)} | ${(100 * r.busiest / cores).toFixed(1)}% of ${cores} threads (${(100 * r.busiest).toFixed(0)}% of one) | ${Math.round(r.longestPass)} ms | ${Math.round(r.afterStop)} ms | ${Math.round(r.ram)} MB |`)]
fs.writeFileSync(path.join(OUT, "live-bench.md"), `# Live voice text, measured\n\n${seconds.toFixed(0)} s of Windows-voice speech, SenseVoice on the CPU (4 threads), ${os.cpus()[0]!.model}.\n\n` + table.join("\n") + "\n")
console.log(table.join("\n"))
