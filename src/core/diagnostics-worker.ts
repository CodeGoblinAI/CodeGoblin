/**
 * The type checker for TypeScript and JavaScript, in a helper process of its own: a first check on a big project
 * takes seconds, and the app has to keep answering meanwhile. It loads the project's own TypeScript (the nearest
 * node_modules/typescript above the file) - nothing is downloaded - and keeps one language service per project, so
 * after the first check the next ones take a fraction of that.
 *
 * One JSON request per line on stdin: { id, files } with absolute paths. One answer per line on stdout:
 * { id, results: [{ file, errors: [{ line, col, message }] }] } or { id, error }. A file with no TypeScript above
 * it is left out of the results.
 */
import fs from "node:fs"
import path from "node:path"
import { createRequire } from "node:module"
import type * as TS from "typescript"

export type FileErrors = { file: string; errors: { line: number; col: number; message: string }[] }

/** The project's own TypeScript for a file: the nearest node_modules/typescript above it. */
export function typescriptFor(file: string): string | undefined {
  let dir = path.dirname(file)
  for (;;) {
    const candidate = path.join(dir, "node_modules", "typescript", "lib", "typescript.js")
    if (fs.existsSync(candidate)) return candidate
    const up = path.dirname(dir)
    if (up === dir) return undefined
    dir = up
  }
}

const load = createRequire(import.meta.url)
const compilers = new Map<string, typeof TS>()
function compiler(location: string): typeof TS {
  let ts = compilers.get(location)
  if (!ts) {
    ts = load(location) as typeof TS
    compilers.set(location, ts)
  }
  return ts
}

/** Forward slashes throughout: TypeScript names files that way, and a file must be one name to it. */
const slashed = (file: string) => file.split(path.sep).join("/")

type Project = { ts: typeof TS; service: TS.LanguageService; files: Set<string>; options: TS.CompilerOptions }
const projects = new Map<string, Project>()

/** The project a file belongs to: its tsconfig.json (or jsconfig.json), or the file's folder with plain options. */
function projectFor(ts: typeof TS, location: string, file: string, loose = false): Project {
  const folder = path.dirname(file)
  const config = loose ? undefined : ts.findConfigFile(folder, ts.sys.fileExists, "tsconfig.json") ?? ts.findConfigFile(folder, ts.sys.fileExists, "jsconfig.json")
  const key = location + "|" + (config ?? folder)
  const known = projects.get(key)
  if (known) return known

  let options: TS.CompilerOptions
  let names: string[] = []
  if (config) {
    const read = ts.readConfigFile(config, ts.sys.readFile)
    const parsed = ts.parseJsonConfigFileContent(read.config ?? {}, ts.sys, path.dirname(config))
    options = parsed.options
    names = parsed.fileNames
  } else {
    // No config: what an editor assumes for a loose file - modern modules, JavaScript allowed but not checked.
    options = {
      allowJs: true, checkJs: false, target: ts.ScriptTarget.ESNext, module: ts.ModuleKind.ESNext,
      moduleResolution: ts.ModuleResolutionKind.Bundler, jsx: ts.JsxEmit.Preserve, skipLibCheck: true,
    }
  }
  options = { ...options, noEmit: true }
  const files = new Set(names.map(slashed))
  const host: TS.LanguageServiceHost = {
    getScriptFileNames: () => [...files],
    // A file's version is when it last changed, so the service re-reads only what did.
    getScriptVersion: (name) => {
      try { const stat = fs.statSync(name); return stat.mtimeMs + ":" + stat.size } catch { return "missing" }
    },
    getScriptSnapshot: (name) => {
      const text = ts.sys.readFile(name)
      return text === undefined ? undefined : ts.ScriptSnapshot.fromString(text)
    },
    getCurrentDirectory: () => slashed(config ? path.dirname(config) : folder),
    getCompilationSettings: () => options,
    getDefaultLibFileName: (settings) => ts.getDefaultLibFilePath(settings),
    fileExists: ts.sys.fileExists,
    readFile: ts.sys.readFile,
    readDirectory: ts.sys.readDirectory,
    directoryExists: ts.sys.directoryExists,
    getDirectories: ts.sys.getDirectories,
  }
  const project = { ts, service: ts.createLanguageService(host, ts.createDocumentRegistry()), files, options }
  projects.set(key, project)
  return project
}

/** The errors (not warnings or suggestions) in one file, as the project's TypeScript sees them now. */
export function check(file: string): FileErrors | undefined {
  const location = typescriptFor(file)
  if (!location) return undefined
  const ts = compiler(location)
  let project = projectFor(ts, location, file)
  // A JavaScript file in a project whose config does not take JavaScript is read on its own, as an editor does:
  // its syntax is still checked.
  if (/\.[cm]?jsx?$/i.test(file) && !project.options.allowJs) project = projectFor(ts, location, file, true)
  const name = slashed(file)
  // A file the config does not include (a new one, a script beside it) is checked all the same.
  project.files.add(name)
  const syntactic = project.service.getSyntacticDiagnostics(name)
  // Broken syntax first: until it parses, what the types say about it is noise.
  const found = syntactic.length ? syntactic : project.service.getSemanticDiagnostics(name)
  const errors = found
    .filter((diagnostic) => diagnostic.category === ts.DiagnosticCategory.Error)
    .map((diagnostic) => {
      const at = diagnostic.file && diagnostic.start !== undefined ? diagnostic.file.getLineAndCharacterOfPosition(diagnostic.start) : { line: 0, character: 0 }
      return { line: at.line + 1, col: at.character + 1, message: ts.flattenDiagnosticMessageText(diagnostic.messageText, " ") }
    })
  return { file, errors }
}

export async function serve() {
  let buffer = ""
  const decoder = new TextDecoder()
  for await (const chunk of Bun.stdin.stream()) {
    buffer += decoder.decode(chunk, { stream: true })
    for (let end = buffer.indexOf("\n"); end >= 0; end = buffer.indexOf("\n")) {
      const line = buffer.slice(0, end)
      buffer = buffer.slice(end + 1)
      if (!line.trim()) continue
      let id: number | undefined
      try {
        const request = JSON.parse(line) as { id: number; files: string[] }
        id = request.id
        const results: FileErrors[] = []
        for (const file of request.files) {
          try {
            const checked = check(file)
            if (checked) results.push(checked)
          } catch {
            // One file the checker cannot take does not lose the others.
          }
        }
        process.stdout.write(JSON.stringify({ id, results }) + "\n")
      } catch (error) {
        process.stdout.write(JSON.stringify({ id, error: error instanceof Error ? error.message : String(error) }) + "\n")
      }
    }
  }
}

if (import.meta.main) await serve()
