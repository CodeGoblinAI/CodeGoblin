/**
 * Stands in for llama-server: the flags CG-Next passes, the key it sets in
 * LLAMA_API_KEY, /health while "loading", and a streamed chat reply.
 *
 *   FAKE_LLAMA_LOAD_MS  how long /health answers 503 first (default 150)
 *   FAKE_LLAMA_EXIT     exit with this code during load instead of serving
 *   FAKE_LLAMA_SAYS     what it logs before it exits
 *   FAKE_LLAMA_GPU_ONLY the exit happens only when layers are to go on the GPU
 *   FAKE_LLAMA_DIE_MID  exits in the middle of an answer, having logged FAKE_LLAMA_SAYS
 */
const args = process.argv.slice(2)
const flag = (name: string) => { const at = args.indexOf(name); return at >= 0 ? args[at + 1] : undefined }
const port = Number(flag("--port"))
const alias = flag("--alias") ?? "unknown"
const key = process.env.LLAMA_API_KEY
const loadMs = Number(process.env.FAKE_LLAMA_LOAD_MS ?? 150)
const started = Date.now()

console.log("fake llama-server " + JSON.stringify(args))
const onGpu = flag("--n-gpu-layers") !== "0"
if (process.env.FAKE_LLAMA_EXIT && (onGpu || !process.env.FAKE_LLAMA_GPU_ONLY)) setTimeout(() => { console.error(process.env.FAKE_LLAMA_SAYS ?? "error: failed to load model"); process.exit(Number(process.env.FAKE_LLAMA_EXIT)) }, 50)

Bun.serve({
  hostname: "127.0.0.1",
  port,
  async fetch(request) {
    const url = new URL(request.url)
    if (url.pathname === "/health") return Date.now() - started < loadMs ? new Response("loading", { status: 503 }) : Response.json({ status: "ok" })
    if (key && request.headers.get("authorization") !== "Bearer " + key) return new Response("unauthorized", { status: 401 })
    if (url.pathname === "/v1/models") return Response.json({ data: [{ id: alias }] })
    if (url.pathname === "/v1/chat/completions") {
      const body = await request.json() as { messages: unknown[]; tools?: unknown[] }
      if (process.env.FAKE_LLAMA_DIE_MID) {
        return new Response(new ReadableStream({
          start(stream) {
            stream.enqueue(new TextEncoder().encode(`data: ${JSON.stringify({ choices: [{ delta: { content: "half an ans" } }] })}\n\n`))
            setTimeout(() => { console.error(process.env.FAKE_LLAMA_SAYS ?? "crashed"); process.exit(1) }, 150)
          },
        }), { headers: { "content-type": "text/event-stream" } })
      }
      const reply = `hello from ${alias} (${body.tools ? "tools" : "chat"})`
      return new Response(
        `data: ${JSON.stringify({ choices: [{ delta: { content: reply } }] })}\n\n` +
        `data: ${JSON.stringify({ choices: [], usage: { prompt_tokens: 5, completion_tokens: 4 } })}\n\ndata: [DONE]\n\n`,
        { headers: { "content-type": "text/event-stream" } },
      )
    }
    return new Response("not found", { status: 404 })
  },
})
