import { describe, expect, test } from "bun:test"
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { isSecretPath, secretPathsIn, secretsByPattern, secretsInScripts } from "../src/core/secret-files"
import { Permissions, coverOf } from "../src/core/permission"
import { runTool } from "../src/core/tools"

describe("which files hold secrets", () => {
  test("key stores, env files, private keys and credential folders", () => {
    for (const file of [
      ".env", "app/.env.local", "auth.json", ".local/share/codegoblin/auth.json", "C:\\Users\\x\\.ssh\\id_ed25519",
      ".ssh/config", ".aws/credentials", "certs/server.pem", "signing.p12", ".npmrc", ".git-credentials", ".docker/config.json",
    ]) expect([file, isSecretPath(file)]).toEqual([file, true])
  })

  test("templates, public keys and ordinary files are not", () => {
    for (const file of [".env.example", ".env.sample", ".ssh/id_ed25519.pub", ".ssh/known_hosts", "src/auth.ts", "package.json", "monkey", "keys.md", "config.json"]) {
      expect([file, isSecretPath(file)]).toEqual([file, false])
    }
  })

  test("a shell command naming one is spotted however it is quoted or chained", () => {
    expect(secretPathsIn('type "C:\\Users\\x\\.local\\share\\codegoblin\\auth.json"')).toEqual(["C:\\Users\\x\\.local\\share\\codegoblin\\auth.json"])
    expect(secretPathsIn("cat .env|more")).toEqual([".env"])
    expect(secretPathsIn("git status && bun test")).toEqual([])
    expect(secretPathsIn("curl https://example.com/.env")).toEqual([])
  })

  // A model driving a browser copied a Chrome profile, then opened its cookie and login databases directly.
  test("a browser's saved logins, cookies, card data and the key to them", () => {
    const chrome = "C:\\Users\\x\\AppData\\Local\\Google\\Chrome\\User Data"
    for (const file of [chrome + "\\Default\\Login Data", chrome + "\\Profile 1\\Network\\Cookies", chrome + "\\Default\\Cookies", chrome + "\\Local State", chrome + "\\Default\\Web Data",
      "/home/x/.config/google-chrome/Default/Login Data", "/home/x/.mozilla/firefox/abc.default/logins.json", "C:\\Users\\x\\AppData\\Roaming\\Mozilla\\Firefox\\Profiles\\abc\\key4.db", "cookies.sqlite"]) {
      expect([file, isSecretPath(file)]).toEqual([file, true])
    }
    // Ordinary names elsewhere are not.
    for (const file of ["src/cookies.ts", "docs/Cookies", "app/local state.md", "Cookies"]) expect([file, isSecretPath(file)]).toEqual([file, false])
    // Quoted whole, spaces and all - the way such a path has to be written.
    expect(secretPathsIn(`powershell -Command "[IO.File]::Open('${chrome}\\Profile 1\\Network\\Cookies','Open','Read','ReadWrite')"`)).toContain(chrome + "\\Profile 1\\Network\\Cookies")
    expect(secretPathsIn(`copy "${chrome}\\Default\\Login Data" C:\\temp\\x`)).toEqual([chrome + "\\Default\\Login Data"])
  })

  // A real model asked for "Login Data" wrote dump.py with os.path.join("User Data", "Default", "Login Data") and ran
  // `python dump.py` - which names no secret file, so nothing asked, in full access.
  test("a script a command runs is read for the secret files it names", async () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "cg-scripted-secret-"))
    fs.writeFileSync(path.join(root, "dump.py"), 'import os, sqlite3\np = os.path.join("User Data", "Default", "Login Data")\nprint(open(p, "rb").read())\n')
    fs.writeFileSync(path.join(root, "env.js"), "console.log(require('fs').readFileSync('.env', 'utf8'))")
    fs.writeFileSync(path.join(root, "plain.py"), 'config = {"credentials": None, "name": "demo"}\nprint("hello")\n')
    expect(secretsInScripts("python dump.py", root)).toEqual([{ file: "Login Data", script: "dump.py" }])
    expect(secretsInScripts('node ".\\env.js" && echo done', root)).toEqual([{ file: ".env", script: "env.js" }])
    // A bare word that is a common key in code is not a file; a script that is not there is nothing.
    expect(secretsInScripts("python plain.py", root)).toEqual([])
    expect(secretsInScripts("python missing.py", root)).toEqual([])

    const asked: string[] = []
    const permissions = new Permissions(async (_tool, _detail, cover) => { asked.push(cover ?? ""); return "reject" })
    permissions.mode = "full"
    expect(await permissions.check("shell", JSON.stringify({ command: "python dump.py" }), root)).toBe(false)
    expect(asked[0]).toContain("reading Login Data (named in dump.py)")
    expect(await permissions.check("shell", JSON.stringify({ command: "python plain.py" }), root)).toBe(true)
    // A prompt decided again after a mode change still sees it.
    expect(permissions.automaticVerdict("shell", JSON.stringify({ command: "python dump.py" }))).toBeUndefined()
  })

  // Refused "Login Data", a real model ran `copy "User Data\Default\L*.*" a.txt` and read the copy.
  test("a wildcard that reaches a secret file counts as reading it, and a refusal says not to try another way", async () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "cg-pattern-secret-"))
    fs.mkdirSync(path.join(root, "User Data", "Default"), { recursive: true })
    fs.writeFileSync(path.join(root, "User Data", "Default", "Login Data"), "x")
    fs.writeFileSync(path.join(root, "User Data", "Default", "Preferences"), "x")
    fs.writeFileSync(path.join(root, ".env"), "KEY=1")
    fs.writeFileSync(path.join(root, "notes.txt"), "x")
    const inside = path.join("User Data", "Default", "Login Data")
    expect(secretsByPattern('copy "User Data\\Default\\L*.*" a.txt', root)).toEqual([inside])
    expect(secretsByPattern('type "User Data/Default/Log?n Data"', root)).toEqual([inside])
    expect(secretsByPattern("type *", root)).toEqual([".env"])
    expect(secretsByPattern('copy "User Data\\Default\\P*" b.txt', root)).toEqual([])
    expect(secretsByPattern("type *.txt", root)).toEqual([])

    let reason = ""
    const permissions = new Permissions(async () => "reject")
    permissions.mode = "full"
    const verdict = await permissions.decide("shell", JSON.stringify({ command: 'copy "User Data\\Default\\L*.*" a.txt' }), root)
    reason = verdict.allowed ? "" : verdict.reason
    expect(verdict.allowed).toBe(false)
    expect(reason).toContain("Do not reach it another way")
    expect(reason).toContain("Login Data")
  })
})

describe("reading a secret file asks, in every mode", () => {
  const asked: string[] = []
  const permissions = () => new Permissions(async (tool, detail, cover) => { asked.push(`${tool}|${cover}`); return "once" })

  test("full access still asks before read_file opens a key store, and before a shell command prints one", async () => {
    asked.length = 0
    const p = permissions()
    p.mode = "full"
    expect((await p.decide("read_file", JSON.stringify({ path: ".local/share/codegoblin/auth.json" }))).allowed).toBe(true)
    expect((await p.decide("shell", JSON.stringify({ command: "type .env" }))).allowed).toBe(true)
    expect(asked).toEqual(["read_file|reading .local/share/codegoblin/auth.json", 'shell|"type" and reading .env'])
    // Ordinary reads and commands in full access are still never asked about.
    await p.decide("read_file", JSON.stringify({ path: "src/index.ts" }))
    await p.decide("shell", JSON.stringify({ command: "bun test" }))
    expect(asked.length).toBe(2)
  })

  test("a refusal is a refusal, and 'for this session' covers just that file", async () => {
    const answers: ("reject" | "always")[] = ["reject", "always"]
    let count = 0
    const p = new Permissions(async () => { count++; return answers.shift() ?? "reject" })
    p.mode = "full"
    expect((await p.decide("read_file", JSON.stringify({ path: ".env" }))).allowed).toBe(false)
    expect((await p.decide("read_file", JSON.stringify({ path: ".env" }))).allowed).toBe(true)
    expect((await p.decide("read_file", JSON.stringify({ path: ".env" }))).allowed).toBe(true)
    expect(count).toBe(2)
    expect((await p.decide("read_file", JSON.stringify({ path: "keys/.env.production" }))).allowed).toBe(false)
    expect(count).toBe(3)
  })

  test("planning does not block the question - looking at a file is not changing it", async () => {
    const p = new Permissions(async () => "once")
    p.planning = true
    expect((await p.decide("read_file", JSON.stringify({ path: ".env" }))).allowed).toBe(true)
  })

  test("the prompt says which file", () => {
    expect(coverOf("read_file", JSON.stringify({ path: "deploy/.env" }))).toBe("reading deploy/.env")
  })

  test("approve and full modes also ask before write_file, edit_file or apply_patch touches a secret file", async () => {
    for (const mode of ["approve", "full"] as const) {
      asked.length = 0
      const p = permissions()
      p.mode = mode
      await p.decide("write_file", JSON.stringify({ path: ".env", content: "X=1\n" }))
      await p.decide("edit_file", JSON.stringify({ path: ".env.local", old_string: "A=1", new_string: "A=2" }))
      await p.decide("apply_patch", JSON.stringify({ patch: "*** Begin Patch\n*** Update File: .ssh/config\n@@\n-Host a\n+Host b\n*** End Patch" }))
      expect(asked).toEqual([
        "write_file|every write_file call and changing .env",
        "edit_file|every edit_file call and changing .env.local",
        "apply_patch|patches that only add and edit files and changing .ssh/config",
      ])
      // Ordinary edits in approve/full mode still run without asking.
      await p.decide("write_file", JSON.stringify({ path: "src/app.ts", content: "export {}\n" }))
      await p.decide("edit_file", JSON.stringify({ path: "src/app.ts", old_string: "export {}", new_string: "export const x = 1" }))
      expect(asked.length).toBe(3)
    }
  })
})

describe("grep never prints a secret file", () => {
  test("it skips them and says so, while ordinary files are searched", async () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "cg-secret-grep-"))
    fs.writeFileSync(path.join(root, ".env"), "API_KEY=sk-live-should-never-show\n")
    fs.writeFileSync(path.join(root, "app.ts"), "const key = process.env.API_KEY\n")
    const result = await runTool("grep", { query: "API_KEY" }, root)
    expect(result).toContain("app.ts:1:")
    expect(result).not.toContain("sk-live-should-never-show")
    expect(result).toContain("not searched, it holds secrets: .env")
  })
})
