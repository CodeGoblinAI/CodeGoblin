/**
 * Smallest thing that works: send one prompt, stream the reply to stdout.
 *
 * This was the first thing built, back when it was the only thing - a hardcoded
 * Anthropic model reached through a third-party client, written to prove a
 * prompt could reach a provider at all. Everything it was scaffolding for has
 * since been built, and built on its own provider layer, so the scaffold was
 * the last place in the repo that depended on anything outside it.
 *
 * It now goes through the same catalogue, key store and stream the TUI and the
 * web UI use. That makes it the shortest path to the wire: when a provider
 * misbehaves, this is one file between a prompt and the response, with no
 * interface in the way.
 *
 *   bun src/cli/prompt.ts "why is the sky blue"
 *   bun src/cli/prompt.ts --model zai/glm-5.3 "why is the sky blue"
 *   git diff | codegoblin run "review this change"
 *
 * Anything piped in goes after the prompt, so a script can hand it a diff, a log or a file - the pull-request
 * review workflow does. It has no tools: it reads what it is given and answers, nothing more.
 */
import { apiKey, envVariable } from "../core/auth"
import { streamChat } from "../core/chat"
import { isChatModel } from "../core/providers"
import { resolveStartupModel } from "../core/model-selection"
import { configuredInstructions } from "../core/instructions"
import { visibleControls } from "../core/terminal-safe"

const argv = process.argv.slice(2)

// --model takes the same "provider/model" string the surfaces use, so what
// works in the picker works here without a second spelling.
let wanted: string | undefined
const words: string[] = []
for (let i = 0; i < argv.length; i++) {
  const arg = argv[i]!
  if (arg === "--model" || arg === "-m") {
    wanted = argv[++i]
    continue
  }
  if (arg.startsWith("--model=")) {
    wanted = arg.slice("--model=".length)
    continue
  }
  words.push(arg)
}

const prompt = words.join(" ").trim()
const USAGE = 'usage: codegoblin run [--model provider/model] "<your prompt>"   (input piped in goes after the prompt)'
if (!prompt && process.stdin.isTTY) {
  console.error(USAGE)
  process.exit(1)
}

// An unknown model is a typo, not a reason to answer with something else. The
// surfaces can show a list; here, saying which string failed is the whole help.
const selection = await resolveStartupModel(wanted)
if (!selection) {
  console.error(`no such model: ${wanted}`)
  process.exit(1)
}

if (!isChatModel(selection)) {
  console.error(`${selection.provider.label} generates media, not conversation - pick a text model.`)
  process.exit(1)
}

const key = apiKey(selection.provider.id)
if (key === undefined) {
  console.error(
    `No API key for ${selection.provider.label}. ` +
      `Set ${envVariable(selection.provider.id)}, or run /connect in the TUI.`,
  )
  process.exit(1)
}

/**
 * What was piped in, read once the model and key are known to be good, so a typo fails at once. A program that
 * starts this with its input left open and sends nothing gets a 3 s wait, a line saying so, and the prompt alone
 * (as Claude Code's -p does) rather than a hang; once input starts it is read to its end. Over 1 MB is refused:
 * every byte of it is paid for.
 */
const LIMIT = 1024 * 1024
function piped(): Promise<string> {
  if (process.stdin.isTTY) return Promise.resolve("")
  return new Promise((resolve) => {
    const chunks: Buffer[] = []
    let size = 0
    const finish = () => {
      clearTimeout(wait)
      process.stdin.removeAllListeners("data")
      process.stdin.pause()
      process.stdin.destroy()
      resolve(Buffer.concat(chunks).toString("utf8"))
    }
    const wait = setTimeout(() => {
      if (chunks.length) return
      console.error("(nothing arrived on standard input in 3 s; going on without it)")
      finish()
    }, 3000)
    process.stdin.on("data", (chunk: Buffer) => {
      size += chunk.length
      if (size > LIMIT) {
        console.error("the input piped in is over 1 MB; send less - the files that matter, or cut it with head -c")
        process.exit(1)
      }
      chunks.push(chunk)
    })
    process.stdin.once("end", finish)
    process.stdin.once("error", finish)
  })
}
const input = (await piped()).trim()
if (!prompt && !input) {
  console.error(USAGE)
  process.exit(1)
}
const asked = [prompt, input].filter(Boolean).join("\n\n")

// Ctrl-C should stop the stream rather than leave a request running behind a
// dead terminal.
const stopping = new AbortController()
process.on("SIGINT", () => stopping.abort())

try {
  let answered = false
  const instructions = configuredInstructions(process.cwd())
  for await (const delta of streamChat({
    provider: selection.provider,
    modelId: selection.model.id,
    apiKey: key,
    messages: [...(instructions ? [{ role: "system" as const, content: instructions }] : []), { role: "user", content: asked }],
    signal: stopping.signal,
  })) {
    answered = true
    // On a terminal, an answer's control codes are shown rather than obeyed: one that repeated a web page
    // could otherwise set the clipboard or the window title. Sent to a file or a pipe, it is left exact.
    process.stdout.write(process.stdout.isTTY ? visibleControls(delta) : delta)
  }
  process.stdout.write("\n")
  if (!answered) console.error("(no text returned)")
} catch (error) {
  if (stopping.signal.aborted) {
    process.stdout.write("\n")
    process.exit(130)
  }
  console.error("")
  console.error("error:", error instanceof Error ? error.message : String(error))
  process.exit(1)
}
