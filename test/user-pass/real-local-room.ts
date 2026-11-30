// A real local model on a free card and beside other work on it. Uses the graphics card: not while something renders.
// Run from the CG-Next root: bun --preload ./test/preload.ts test/user-pass/real-local-room.ts
// Qwen3-8B on an 8 GB card: free, 42 tokens/s; with 4 GB of it taken, refused in 0.2 s. (Loaded anyway it wrote
// 0.6 tokens/s and took the computer to 10 MB of free memory.)
import os from "node:os"
import path from "node:path"
if (Bun.spawnSync(["tasklist", "/FI", "IMAGENAME eq blender.exe", "/NH"]).stdout.toString().includes("blender.exe")) { console.log("Blender is running - not now"); process.exit(0) }
const home = os.homedir()
process.env.CODEGOBLIN_LOCAL_ENGINE = path.join(home, ".local/share/codegoblin/runtime/engine/llama-server.exe")
process.env.CODEGOBLIN_LOCAL_MODEL_DIRS = path.join(home, ".local/share/cg-next/models")
const { LocalRuntime, serverArgs } = await import("../../src/core/local-runtime")
const { spawn } = await import("../../src/platform/process")
const { Global } = await import("../../src/platform/paths")
console.log("state in", Global.Path.state)
const vram = () => Number(Bun.spawnSync(["nvidia-smi", "--query-gpu=memory.used", "--format=csv,noheader,nounits"]).stdout.toString().trim())
const prompt = "Explain this list in one sentence. " + Array.from({ length: 900 }, (_, i) => "item " + i).join(", ")
const runtime = new LocalRuntime()
const say = async (label: string, id: string) => {
  const t = Date.now(), before = vram()
  try {
    const lease = await runtime.acquire(id)
    const load = Date.now() - t
    const r: any = await fetch(lease.baseUrl.replace("/v1", "") + "/completion", { method: "POST", headers: { authorization: "Bearer " + lease.key }, body: JSON.stringify({ prompt, n_predict: 48, cache_prompt: false }), signal: AbortSignal.timeout(120000) }).then((r) => r.json())
    console.log(label, "| load", (load / 1000).toFixed(1), "s | card", before, "->", vram(), "| read", r.timings.prompt_per_second.toFixed(0) + "/s, written", r.timings.predicted_per_second.toFixed(1) + "/s | free RAM", Math.round(os.freemem() / 1048576), "MB")
    lease.release()
  } catch (e) { console.log(label, "| after", ((Date.now() - t) / 1000).toFixed(1), "s:", (e as Error).message.split("\n")[0], "| free RAM", Math.round(os.freemem() / 1048576), "MB") }
}
await say("8B, card free", "Qwen3-8B-Q4_K_M")
await runtime.stop()
await Bun.sleep(1500)
const hog = spawn([process.env.CODEGOBLIN_LOCAL_ENGINE!, ...serverArgs({ model: { id: "m", path: path.join(home, ".local/share/cg-next/models/Qwen3-4B-Q4_K_M.gguf"), sizeBytes: 1, source: "shared" }, port: 18999, context: 8192, gpu: true })], { cwd: path.dirname(process.env.CODEGOBLIN_LOCAL_ENGINE!), stdio: "ignore" })
await Bun.sleep(8000)
console.log("other work holds", vram(), "MB; free RAM", Math.round(os.freemem() / 1048576), "MB")
await say("8B, card busy", "Qwen3-8B-Q4_K_M")
await say("0.6B, card busy", "Qwen3-0.6B-Q8_0")
await runtime.stop(); hog.kill(); await Bun.sleep(500); process.exit(0)
