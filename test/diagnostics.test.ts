import { afterAll, describe, expect, test } from "bun:test"
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { diagnosticsAfterEdit, report, stopDiagnostics } from "../src/core/diagnostics"
import { lspErrors, serverFor } from "../src/core/lsp-client"

afterAll(() => stopDiagnostics())

const REAL_TYPESCRIPT = path.join(import.meta.dir, "..", "node_modules", "typescript", "lib", "typescript.js")

/** A project of its own with TypeScript in its node_modules - a one-line stand-in that loads this repo's. */
function typescriptProject(config: object | null = { compilerOptions: { strict: true, noEmit: true, target: "ES2022", module: "ESNext", moduleResolution: "Bundler" } }) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "cg-diag-"))
  fs.mkdirSync(path.join(root, "node_modules", "typescript", "lib"), { recursive: true })
  fs.writeFileSync(path.join(root, "node_modules", "typescript", "lib", "typescript.js"), `module.exports = require(${JSON.stringify(REAL_TYPESCRIPT)})\n`)
  if (config) fs.writeFileSync(path.join(root, "tsconfig.json"), JSON.stringify(config))
  fs.mkdirSync(path.join(root, "src"))
  return root
}

describe("what the model is told after an edit", () => {
  test("errors only, up to twenty a file, each with its place", () => {
    const errors = Array.from({ length: 23 }, (_, index) => ({ line: index + 1, col: 3, message: "bad " + index }))
    const text = report("/p", [{ file: path.join("/p", "src", "a.ts"), errors }, { file: path.join("/p", "b.ts"), errors: [] }])
    expect(text).toStartWith("Errors the language server reports in this file now - fix them:\n<diagnostics file=\"src/a.ts\">")
    expect(text).toContain("ERROR [1:3] bad 0")
    expect(text).toContain("ERROR [20:3] bad 19")
    expect(text).not.toContain("bad 20")
    expect(text).toContain("... and 3 more")
    expect(report("/p", [{ file: "/p/b.ts", errors: [] }])).toBe("")
  })
})

describe("TypeScript, with the project's own compiler", () => {
  test("a type error in the file just written is reported, and goes once it is fixed", async () => {
    const root = typescriptProject()
    fs.writeFileSync(path.join(root, "src", "a.ts"), "export const n: number = 'not a number'\n")
    const found = await diagnosticsAfterEdit(root, ["src/a.ts"])
    expect(found).toContain('<diagnostics file="src/a.ts">')
    expect(found).toMatch(/ERROR \[1:14\] Type 'string' is not assignable to type 'number'/)
    fs.writeFileSync(path.join(root, "src", "a.ts"), "export const n: number = 42\n")
    expect(await diagnosticsAfterEdit(root, ["src/a.ts"])).toBe("")
  }, 60_000)

  test("an error a change causes in another file it names is reported when that file is checked", async () => {
    const root = typescriptProject()
    fs.writeFileSync(path.join(root, "src", "lib.ts"), "export function twice(n: number) { return n * 2 }\n")
    fs.writeFileSync(path.join(root, "src", "use.ts"), "import { twice } from './lib'\nexport const x: number = twice(2)\n")
    expect(await diagnosticsAfterEdit(root, ["src/lib.ts", "src/use.ts"])).toBe("")
    fs.writeFileSync(path.join(root, "src", "lib.ts"), "export function twice(n: string) { return n + n }\n")
    const found = await diagnosticsAfterEdit(root, ["src/lib.ts", "src/use.ts"])
    expect(found).toContain('<diagnostics file="src/use.ts">')
    expect(found).not.toContain('<diagnostics file="src/lib.ts">')
  }, 60_000)

  test("broken syntax is reported first, without the type errors it would cause", async () => {
    const root = typescriptProject()
    fs.writeFileSync(path.join(root, "src", "b.ts"), "export const = 1\nconst y: number = 'x'\n")
    const found = await diagnosticsAfterEdit(root, ["src/b.ts"])
    expect(found).toContain("ERROR [1:14]")
    expect(found).not.toContain("not assignable")
  }, 60_000)

  test("a project with no TypeScript, a deleted file, a file in node_modules: nothing, quickly", async () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "cg-diag-none-"))
    fs.writeFileSync(path.join(root, "a.ts"), "const n: number = 'x'\n")
    const began = Date.now()
    expect(await diagnosticsAfterEdit(root, ["a.ts", "gone.ts", "notes.md"])).toBe("")
    expect(Date.now() - began).toBeLessThan(1000)
    const typed = typescriptProject()
    fs.mkdirSync(path.join(typed, "node_modules", "dep"), { recursive: true })
    fs.writeFileSync(path.join(typed, "node_modules", "dep", "x.ts"), "const n: number = 'x'\n")
    expect(await diagnosticsAfterEdit(typed, ["node_modules/dep/x.ts"])).toBe("")
  }, 60_000)

  test("JavaScript without a config is read for syntax, not held to types it never declared", async () => {
    const root = typescriptProject(null)
    fs.writeFileSync(path.join(root, "src", "c.js"), "let n = 1\nn = 'now a string'\n")
    expect(await diagnosticsAfterEdit(root, ["src/c.js"])).toBe("")
    fs.writeFileSync(path.join(root, "src", "d.js"), "function (\n")
    expect(await diagnosticsAfterEdit(root, ["src/d.js"])).toContain('<diagnostics file="src/d.js">')
  }, 60_000)
})

test("a JavaScript file in a TypeScript project whose config leaves JavaScript out still has its syntax checked", async () => {
  const root = typescriptProject()
  fs.writeFileSync(path.join(root, "src", "e.js"), "const = 1\n")
  expect(await diagnosticsAfterEdit(root, ["src/e.js"])).toContain('<diagnostics file="src/e.js">')
}, 60_000)

describe("other languages, through an installed language server", () => {
  const fake = { name: "fake", command: [process.execPath, path.join(import.meta.dir, "fixtures", "fake-lsp.ts")], extensions: [".py"], languageId: () => "python" }

  test("errors (not warnings) for the file as it is now, after an open and after a change", async () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "cg-lsp-"))
    const file = path.join(root, "app.py")
    fs.writeFileSync(file, "x = 1\ny = BROKEN\n")
    const first = await lspErrors(root, file, { spec: fake, timeoutMs: 10_000 })
    expect(first?.errors).toEqual([{ line: 2, col: 5, message: "this is broken" }])
    fs.writeFileSync(file, "x = 1\ny = 2\n")
    const second = await lspErrors(root, file, { spec: fake, timeoutMs: 10_000 })
    expect(second?.errors).toEqual([])
  }, 30_000)

  test("no server installed: no answer, and nothing started", () => {
    expect(serverFor("a.py", () => null)).toBeUndefined()
    expect(serverFor("a.txt", () => "C:/x/anything.exe")).toBeUndefined()
    // An npm shim is a batch file, which only cmd can start.
    expect(serverFor("a.py", (bin) => (bin === "pyright-langserver" ? "C:/npm/pyright-langserver.cmd" : null))?.command).toEqual(["cmd.exe", "/d", "/s", "/c", "C:/npm/pyright-langserver.cmd", "--stdio"])
    expect(serverFor("main.go", (bin) => (bin === "gopls" ? "/usr/bin/gopls" : null))?.command).toEqual(["/usr/bin/gopls"])
  })
})

describe("in a turn", () => {
  const realFetch = globalThis.fetch
  afterAll(() => { globalThis.fetch = realFetch })

  test("a file the model writes with a type error comes back with the error in the same result; off, it does not", async () => {
    const { runAgent } = await import("../src/core/agent")
    const provider = { id: "test", label: "Test", baseUrl: "https://example.invalid/v1/chat/completions", models: [{ id: "m", label: "M", contextWindow: 128000 }] }
    const sse = (chunk: unknown) => new Response(`data: ${JSON.stringify(chunk)}\n\ndata: [DONE]\n\n`)
    const turn = async (diagnostics: boolean) => {
      const root = typescriptProject()
      const sent: any[] = []
      globalThis.fetch = (async (_url: string, init: RequestInit) => {
        sent.push(JSON.parse(String(init.body)))
        return sent.length === 1
          ? sse({ choices: [{ delta: { tool_calls: [{ index: 0, id: "w", function: { name: "write_file", arguments: JSON.stringify({ path: "src/n.ts", content: "export const n: number = 'x'\n" }) } }] } }] })
          : sse({ choices: [{ delta: { content: "ok" } }] })
      }) as typeof fetch
      for await (const _ of runAgent({ provider, modelId: "m", apiKey: "k", messages: [{ role: "user", content: "write it" }], root, maxTurns: 3, diagnostics })) {}
      return String(sent[1].messages.find((message: any) => message.role === "tool").content)
    }
    const on = await turn(true)
    expect(on).toContain('<diagnostics file="src/n.ts">')
    expect(on).toContain("not assignable to type 'number'")
    expect(await turn(false)).not.toContain("<diagnostics")
  }, 90_000)
})
