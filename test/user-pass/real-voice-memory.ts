// The real speech engine short of memory, without making the computer short of it: the speech process alone is put in a
// Windows job with a commit limit. Run from the CG-Next root, with the speech model installed:
//   CG_VOICE_MODEL_DIR=... bun test/user-pass/real-voice-memory.ts <a 16 kHz wav> <MB>
// 150 and 300 MB: it says what is wrong at once (it was "Please check your config!", and at 150 a hang for good).
// 450: the second start works, so the words arrive. 600: as normal.
import fs from "node:fs"
import { dlopen, FFIType, ptr } from "bun:ffi"
const k = dlopen("kernel32.dll", {
  CreateJobObjectW: { args: [FFIType.ptr, FFIType.ptr], returns: FFIType.u64 },
  SetInformationJobObject: { args: [FFIType.u64, FFIType.i32, FFIType.ptr, FFIType.u32], returns: FFIType.i32 },
  AssignProcessToJobObject: { args: [FFIType.u64, FFIType.u64], returns: FFIType.i32 },
  OpenProcess: { args: [FFIType.u32, FFIType.i32, FFIType.u32], returns: FFIType.u64 },
  GetLastError: { args: [], returns: FFIType.u32 },
})
function capMemory(pid: number, mb: number) {
  const job = k.symbols.CreateJobObjectW(null, null)
  // JOBOBJECT_EXTENDED_LIMIT_INFORMATION, 144 bytes on x64: LimitFlags at 16, ProcessMemoryLimit at 112.
  const info = new DataView(new ArrayBuffer(144))
  info.setUint32(16, 0x100, true)
  info.setBigUint64(112, BigInt(mb) * 1048576n, true)
  const set = k.symbols.SetInformationJobObject(job, 9, ptr(new Uint8Array(info.buffer)), 144)
  const proc = k.symbols.OpenProcess(0x1F0FFF, 0, pid)
  const put = k.symbols.AssignProcessToJobObject(job, proc)
  return { set, put, err: k.symbols.GetLastError() }
}
const real = Bun.spawn
const CAP = Number(process.argv[3])
;(Bun as any).spawn = (cmd: any, opts: any) => { const p = real(cmd, opts); if (Array.isArray(cmd) && cmd.join(" ").includes("voice-worker")) console.log("worker", p.pid, JSON.stringify(capMemory(p.pid, CAP))), p.exited.then((c: number) => console.log("worker", p.pid, "exit", c, p.signalCode)); return p }
const v = await import("../../src/core/voice")
const wav = new Uint8Array(fs.readFileSync(process.argv[2]!))
for (let i = 0; i < 2; i++) { const t = performance.now(); try { const r = await Promise.race([v.transcribe(wav, "en"), new Promise<string>((_, no) => setTimeout(() => no(new Error("HUNG 25 s")), 25000))]); console.log(i, Math.round(performance.now()-t), "ms", r.slice(0, 60)) } catch (e) { console.log(i, Math.round(performance.now()-t), "ms ERROR", (e as Error).message) } }
v.stopVoice(); process.exit(0)
