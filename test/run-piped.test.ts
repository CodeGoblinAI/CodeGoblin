import { afterAll, expect, test } from "bun:test"
import path from "node:path"

// `codegoblin run` with input piped in: the pull-request review workflow hands it a diff this way.
// A fake local model records what it was sent; nothing leaves the machine.
const sent: any[] = []
const model = Bun.serve({
  port: 0,
  async fetch(request) {
    if (request.method === "GET") return Response.json({ data: [{ id: "fixture" }] })
    sent.push(await request.json())
    return new Response(`data: ${JSON.stringify({ choices: [{ delta: { content: "looks fine" } }] })}\n\ndata: [DONE]\n\n`, { headers: { "content-type": "text/event-stream" } })
  },
})
afterAll(() => model.stop(true))

const MAIN = path.join(import.meta.dir, "..", "src", "cli", "main.ts")
async function run(args: string[], stdin: "pipe-then-close" | "left-open" | string) {
  const child = Bun.spawn(["bun", MAIN, "run", "--model", "local/fixture", ...args], {
    cwd: process.env.CODEGOBLIN_TEST_SANDBOX,
    env: { ...process.env, CODEGOBLIN_LOCAL_URL: `http://127.0.0.1:${model.port}/v1`, CODEGOBLIN_LOCAL_MODEL: "fixture" },
    stdin: "pipe", stdout: "pipe", stderr: "pipe",
  })
  if (stdin !== "left-open") {
    if (stdin !== "pipe-then-close") child.stdin.write(stdin)
    child.stdin.end()
  }
  const [out, err, code] = await Promise.all([new Response(child.stdout).text(), new Response(child.stderr).text(), child.exited])
  return { out, err, code }
}
const asked = () => sent.at(-1)?.messages.at(-1)?.content as string

test("input piped in goes after the prompt", async () => {
  const diff = "diff --git a/x.ts b/x.ts\n+const a = 1\n"
  const result = await run(["review this change"], diff)
  expect(result.code).toBe(0)
  expect(result.out).toContain("looks fine")
  expect(asked()).toBe("review this change\n\n" + diff.trim())
}, 30_000)

test("piped input alone is a prompt", async () => {
  const result = await run([], "why is the sky blue")
  expect(result.code).toBe(0)
  expect(asked()).toBe("why is the sky blue")
}, 30_000)

test("nothing piped and no prompt is the usage line, and nothing is sent", async () => {
  const before = sent.length
  const result = await run([], "pipe-then-close")
  expect(result.code).toBe(1)
  expect(result.err).toContain("usage: codegoblin run")
  expect(sent.length).toBe(before)
}, 30_000)

test("started with its input left open and nothing sent, it says so and answers the prompt rather than hanging", async () => {
  const started = Date.now()
  const result = await run(["say hi"], "left-open")
  expect(result.code).toBe(0)
  expect(result.err).toContain("nothing arrived on standard input in 3 s")
  expect(asked()).toBe("say hi")
  expect(Date.now() - started).toBeLessThan(15_000)
}, 30_000)

test("over 1 MB piped in is refused before anything is sent", async () => {
  const before = sent.length
  const result = await run(["review"], "x".repeat(1024 * 1024 + 10))
  expect(result.code).toBe(1)
  expect(result.err).toContain("over 1 MB")
  expect(sent.length).toBe(before)
}, 30_000)
