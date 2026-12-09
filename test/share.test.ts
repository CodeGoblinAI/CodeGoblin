import { afterAll, beforeAll, beforeEach, expect, test } from "bun:test"
import * as sessions from "../src/core/sessions"
import { githubLogin, githubToken, share, unshare } from "../src/core/share"

// A fake GitHub: /user, and gists made, updated and deleted. Never the real one (test/preload.ts points every
// test at a closed port; this file points at its own server).
type Gist = { id: string; description: string; public: boolean; files: Record<string, string> }
const gists = new Map<string, Gist>()
const seen: { method: string; path: string; auth: string | null; body?: any }[] = []
let login = "octo-fake"
let refuseGists = false
let made = 0
const server = Bun.serve({
  port: 0,
  async fetch(request) {
    const url = new URL(request.url)
    const body = request.method === "GET" || request.method === "DELETE" ? undefined : await request.json()
    seen.push({ method: request.method, path: url.pathname, auth: request.headers.get("authorization"), body })
    if (request.headers.get("authorization") !== "Bearer good-token") return Response.json({ message: "Bad credentials" }, { status: 401 })
    if (url.pathname === "/user") return Response.json({ login })
    if (url.pathname === "/gists" && request.method === "POST") {
      if (refuseGists) return Response.json({ message: "Not Found" }, { status: 404 })
      const id = "g" + ++made
      gists.set(id, { id, description: body.description, public: body.public, files: Object.fromEntries(Object.entries(body.files).map(([name, file]: [string, any]) => [name, file.content])) })
      return Response.json({ id, html_url: "https://gist.example/" + id }, { status: 201 })
    }
    const id = url.pathname.match(/^\/gists\/(.+)$/)?.[1]
    const gist = id ? gists.get(id) : undefined
    if (!gist) return Response.json({ message: "Not Found" }, { status: 404 })
    if (request.method === "DELETE") { gists.delete(gist.id); return new Response(null, { status: 204 }) }
    if (request.method === "PATCH") {
      gist.description = body.description
      for (const [name, file] of Object.entries(body.files) as [string, any][]) {
        delete gist.files[name]
        gist.files[file.filename ?? name] = file.content
      }
      return Response.json({ id: gist.id, html_url: "https://gist.example/" + gist.id })
    }
    return Response.json({ message: "no" }, { status: 405 })
  },
})
const before = process.env.CODEGOBLIN_GITHUB_API
beforeAll(() => { process.env.CODEGOBLIN_GITHUB_API = "http://127.0.0.1:" + server.port })
afterAll(() => { process.env.CODEGOBLIN_GITHUB_API = before; server.stop(true) })
beforeEach(() => { gists.clear(); seen.length = 0; login = "octo-fake"; refuseGists = false })

function conversation(title = "Fix the login redirect") {
  const session = sessions.create("local", "fixture", process.cwd())
  session.title = title
  session.messages = [
    { role: "system", content: "system prompt" },
    { role: "user", content: "the redirect loops; my token is good-token by the way" },
    { role: "assistant", content: "Fixed in auth.ts." },
  ] as never
  return session
}

test("the login comes from GitHub, and a bad token says what to do", async () => {
  expect(await githubLogin("good-token")).toBe("octo-fake")
  await expect(githubLogin("bad-token")).rejects.toThrow(/gh auth login/)
})

test("a token in the environment is used before the GitHub CLI is asked", () => {
  // preload sets GH_TOKEN, so the CLI (and the real login) is never reached in tests.
  expect(githubToken()).toBe("test-token-not-real")
})

test("sharing makes a secret gist of the conversation, with the GitHub token itself taken out", async () => {
  const shared = await share(conversation(), "good-token", "octo-fake")
  expect(shared).toMatchObject({ id: "g" + made, url: "https://gist.example/g" + made, file: "fix-the-login-redirect.md", login: "octo-fake" })
  const gist = gists.get(shared.id)!
  expect(gist.public).toBe(false)
  expect(gist.description).toBe("CodeGoblin conversation: Fix the login redirect")
  const text = gist.files["fix-the-login-redirect.md"]!
  expect(text).toContain("the redirect loops")
  expect(text).toContain("Fixed in auth.ts.")
  expect(text).not.toContain("good-token")
  expect(text).not.toContain("system prompt")
})

test("sharing again updates the same gist, so the link people have keeps working - renamed, still one file", async () => {
  const session = conversation()
  session.share = await share(session, "good-token", "octo-fake")
  const first = session.share
  session.title = "Login redirect, fixed"
  ;(session.messages as any[]).push({ role: "user", content: "and the logout?" })
  const second = await share(session, "good-token", "octo-fake")
  expect(second.url).toBe(first.url)
  expect(seen.at(-1)?.method).toBe("PATCH")
  expect(Object.keys(gists.get(first.id)!.files)).toEqual(["login-redirect-fixed.md"])
  expect(gists.get(first.id)!.files["login-redirect-fixed.md"]).toContain("and the logout?")
})

test("a gist deleted on GitHub meanwhile is made again, at a new link", async () => {
  const session = conversation()
  session.share = await share(session, "good-token")
  gists.clear()
  const again = await share(session, "good-token")
  expect(again.url).not.toBe(session.share.url)
  expect(gists.has(again.id)).toBe(true)
})

test("a login without the gist scope is told how to add it", async () => {
  refuseGists = true
  await expect(share(conversation(), "good-token")).rejects.toThrow(/gist scope.*gh auth refresh -s gist/)
})

test("unsharing deletes the gist; already gone counts as done", async () => {
  const shared = await share(conversation(), "good-token", "octo-fake")
  expect(await unshare(shared, "good-token")).toBe("deleted")
  expect(gists.has(shared.id)).toBe(false)
  expect(await unshare(shared, "good-token")).toBe("gone")
})

test("unsharing as another login than it was shared as keeps the record and says whose it is", async () => {
  const shared = await share(conversation(), "good-token", "octo-fake")
  gists.clear()
  login = "someone-else"
  await expect(unshare(shared, "good-token")).rejects.toThrow(/shared as octo-fake.*signed in as someone-else.*gist\.example/)
})

test("a share recorded from the other surface survives this one saving the same conversation", async () => {
  const session = conversation()
  await sessions.save(session)
  const shared = { id: "g9", url: "https://gist.example/g9", file: "x.md", at: 1, login: "octo-fake" }
  await sessions.setShare(session.id, shared)
  ;(session.messages as any[]).push({ role: "user", content: "one more" })
  await sessions.save(session)
  expect((await sessions.load(session.id))?.share).toEqual(shared)
  // And unshared there: forgotten here too.
  await sessions.setShare(session.id, undefined)
  ;(session.messages as any[]).push({ role: "user", content: "and another" })
  await sessions.save(session)
  expect((await sessions.load(session.id))?.share).toBeUndefined()
  expect(session.share).toBeUndefined()
})
