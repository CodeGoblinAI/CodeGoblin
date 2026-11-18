import { spawn as nodeSpawn, type SpawnOptions } from "node:child_process"

/**
 * Replaces @/util/process.
 *
 * windowsHide defaults ON. A Bun/Node spawn without it opens a console window
 * on Windows only, so it passes CI and Unix review and surfaces as a terminal
 * flashing on the user's desktop. That bug cost real debugging time in the
 * previous codebase; make it impossible here by construction.
 */
export function spawn(command: string[], opts: SpawnOptions = {}) {
  const [exe, ...args] = command
  return nodeSpawn(exe!, args, { windowsHide: true, ...opts })
}

/**
 * A command line for the platform's shell, with the options it has to be started with.
 *
 * On Windows the command goes to cmd.exe exactly as written. It used to be passed as an ordinary argument,
 * and an argument is quoted the way C programs expect: every double quote in it gets a backslash in front.
 * cmd.exe does not read that. `mkdir "My Files"` reached it with backslashes before both quotes and made a
 * folder with a quote in its name, `echo "hi"` printed the backslashes, and a path with a space in it could
 * not be named at all. A real "move this folder" took a model five minutes and thirty-three steps, nine of
 * them failures, working round it with short 8.3 names. `/s /c "<command>"` with verbatim arguments is the
 * form cmd.exe documents: it drops the outer pair of quotes and runs the rest untouched.
 *
 * It runs in UTF-8 first. Most Windows machines write a command's output in an older code page (437 in the
 * US, 932 in Japan), which turns "café.txt" into "caf‚.txt" and a Japanese name into question marks, and a
 * model cannot then name the file it was asked to move. `chcp` changes only the hidden console this command
 * was given (spawn hides windows, so it never shares the person's), and costs about ten milliseconds. `&` is
 * cmd's loosest join, so `a && b || c` after it is grouped as it was.
 */
export function shellCommand(command: string, platform: string = process.platform): { argv: string[]; options: SpawnOptions } {
  if (platform !== "win32") return { argv: ["/bin/sh", "-c", command], options: {} }
  return { argv: ["cmd.exe", "/d", "/s", "/c", '"chcp 65001>nul 2>&1 & ' + flattenCmdLines(command) + '"'], options: { windowsVerbatimArguments: true } }
}

/** Whether a command contains a newline inside single or double quotes, which cmd.exe /c silently cuts off. */
export function hasQuotedNewline(command: string): boolean {
  let quote: string | undefined
  for (let i = 0; i < command.length; i++) {
    const ch = command[i]!
    if (quote) {
      if (ch === "\n" || ch === "\r") return true
      if (ch === quote) quote = undefined
    } else if (ch === '"' || ch === "'") {
      quote = ch
    }
  }
  return false
}

/**
 * A multi-line command as one cmd.exe line. cmd.exe /c stops reading at the first newline and silently drops
 * the rest with exit code 0, so each line is joined to the next with `&`, which runs them in order as
 * /bin/sh -c does - except where the lines are one statement split up: inside an `if (` or `for ... (` block
 * (`( & echo` is a syntax error), and after or before `&&`, `||` or `|`. No space goes before the `&` or the
 * closing `)`, or `set NAME=value` keeps it as the last character of the value.
 */
export function flattenCmdLines(command: string): string {
  if (!command.includes("\n") && !command.includes("\r")) return command
  if (hasQuotedNewline(command)) return command
  const lines = command
    .replace(/\^\r?\n/g, "")
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0 && !line.startsWith("::") && !/^rem(?:\s|$)/i.test(line))
  let joined = lines[0] ?? ""
  for (const line of lines.slice(1)) {
    const continues = /(?:\(|&&|\|\||\||&)$/.test(joined) || /^(?:&&|\|\||\||&)/.test(line)
    joined += continues ? " " + line : line.startsWith(")") ? line : "&" + line
  }
  return joined || "rem"
}

/** Namespace form, matching how the domain code imports it. */
export const Process = { spawn }
