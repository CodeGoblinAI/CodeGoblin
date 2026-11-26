import { spawn } from "node:child_process"
import fs from "node:fs/promises"
import os from "node:os"
import path from "node:path"

export function ctrlCAction(input: { selected: boolean; busy: boolean; draft: boolean; secret: boolean }) {
  if (input.selected && !input.secret) return "copy"
  if (input.busy) return "stop"
  if (input.draft) return "clear"
  return "quit"
}

/**
 * Windows' clipboard is held open for a moment by whatever else watches it (clipboard history, a phone or
 * emulator syncing it); Set-Clipboard then fails at once with "Requested Clipboard operation did not succeed".
 * So it is tried again for up to three seconds, inside the one PowerShell, before saying it could not.
 * It says "copied" the moment Set-Clipboard returns: with such a program running, PowerShell has been seen to sit
 * for seconds after that before exiting, and waiting for the exit reported a copy that had worked as failed.
 */
export const WINDOWS_COPY = "[Console]::InputEncoding = [System.Text.UTF8Encoding]::new($false); $text = [Console]::In.ReadToEnd(); " +
  "for ($n = 0; $n -lt 15; $n++) { try { Set-Clipboard -Value $text -ErrorAction Stop; [Console]::Out.Write('copied'); [Console]::Out.Flush(); exit 0 } catch { Start-Sleep -Milliseconds 200 } }; exit 1"

export async function copyText(text: string) {
  const windows = process.platform === "win32"
  const command = windows
    ? ["powershell.exe", "-NoProfile", "-NonInteractive", "-Command", WINDOWS_COPY]
    : process.platform === "darwin" ? ["pbcopy"] : ["xclip", "-selection", "clipboard"]
  await new Promise<void>((resolve, reject) => {
    const child = spawn(command[0]!, command.slice(1), { windowsHide: true, stdio: ["pipe", windows ? "pipe" : "ignore", "ignore"] })
    let settled = false
    const done = (error?: Error) => { if (settled) return; settled = true; clearTimeout(timer); error ? reject(error) : resolve() }
    // PowerShell alone can take seconds to start on a busy machine, and the retries above need their three.
    const timer = setTimeout(() => { child.kill(); done(new Error("Clipboard timed out")) }, 10_000)
    child.stdout?.on("data", (chunk) => { if (String(chunk).includes("copied")) { done(); setTimeout(() => child.kill(), 5000).unref?.() } })
    child.on("error", (error) => done(error))
    child.on("close", (code) => done(code === 0 ? undefined : new Error("Clipboard unavailable; use your terminal's copy shortcut")))
    child.stdin!.on("error", (error) => done(error))
    child.stdin!.end(text, "utf8")
  })
}

export function dialogRowAt(input: {
  col: number
  row: number
  cols: number
  rows: number
  width: number
  height: number
  boxHeight: number
  first: number
  filterable?: boolean
  rowCount?: number
}) {
  const left = Math.max(0, Math.floor((input.cols - input.width) / 2))
  const top = Math.max(0, Math.min(Math.floor(input.rows / 4), Math.max(0, input.rows - input.boxHeight - 6)))
  const headerRows = input.filterable ? 4 : 3
  const offset = input.row - 1 - top - headerRows
  const visible = input.rowCount !== undefined ? Math.max(0, Math.min(input.height, input.rowCount - input.first)) : input.height
  if (input.col <= left || input.col > left + input.width || offset < 0 || offset >= visible) return undefined
  return input.first + offset
}

/** Whether a click landed on the " esc " badge in the top-right corner of the dialog's title bar. */
export function dialogEscAt(input: { col: number; row: number; cols: number; rows: number; width: number; boxHeight: number }) {
  const left = Math.max(0, Math.floor((input.cols - input.width) / 2))
  const top = Math.max(0, Math.min(Math.floor(input.rows / 4), Math.max(0, input.rows - input.boxHeight - 6)))
  return input.row === top + 2 && input.col >= left + input.width - 5 && input.col <= left + input.width - 1
}

/**
 * Whether a click landed anywhere on the dialog box - title, border, a
 * heading - rather than outside it. Same geometry as dialogRowAt; only a
 * click outside the box should close it.
 */
export function insideDialog(input: { col: number; row: number; cols: number; rows: number; width: number; boxHeight: number }) {
  const left = Math.max(0, Math.floor((input.cols - input.width) / 2))
  const top = Math.max(0, Math.min(Math.floor(input.rows / 4), Math.max(0, input.rows - input.boxHeight - 6)))
  return input.col > left && input.col <= left + input.width && input.row > top && input.row <= top + input.boxHeight
}

/** Clipboard bitmaps are capped like attached images: providers reject walls of JSON, not kindly. */
const MAX_CLIPBOARD_BYTES = 5_000_000

/**
 * A picture from the OS clipboard, for models that can be shown one.
 *
 * Terminals cannot deliver a copied picture as keystrokes, so pasting one
 * does nothing unless the app goes and reads it. Windows reads it with
 * PowerShell; other platforms try their usual tools and say which is
 * missing. Anything that is not a picture is "copy an image first".
 */
export async function readClipboardImage(): Promise<{ name: string; dataUrl: string }> {
  const stamp = Date.now().toString(36)
  if (process.platform === "win32") {
    const file = path.join(os.tmpdir(), `cg-next-clip-${stamp}-${Math.random().toString(36).slice(2, 6)}.png`)
    const code = await new Promise<number>((resolve) => {
      // Asked of the clipboard directly, and again while another program holds it open: Get-Clipboard answered
      // "no image" then, and a pasted picture was simply not taken.
      const child = spawn(
        "powershell.exe",
        ["-NoProfile", "-NonInteractive", "-STA", "-Command",
          "Add-Type -AssemblyName System.Windows.Forms, System.Drawing; " +
          "for ($n = 0; $n -lt 15; $n++) { try { if (-not [Windows.Forms.Clipboard]::ContainsImage()) { exit 2 }; " +
          "$img = [Windows.Forms.Clipboard]::GetImage(); if ($null -eq $img) { exit 2 }; " +
          `$img.Save('${file}', [Drawing.Imaging.ImageFormat]::Png); exit 0 } catch { Start-Sleep -Milliseconds 200 } }; exit 1`],
        { windowsHide: true, stdio: "ignore" },
      )
      const timer = setTimeout(() => child.kill(), 10_000)
      child.on("error", () => resolve(1))
      child.on("close", (exited) => { clearTimeout(timer); resolve(exited ?? 1) })
    })
    if (code === 2) throw new Error("no image on the clipboard - copy one first")
    if (code !== 0) throw new Error("could not read the clipboard")
    try {
      const bytes = await fs.readFile(file)
      if (bytes.length > MAX_CLIPBOARD_BYTES) throw new Error("that picture is too large to send")
      return { name: `clipboard-${stamp}.png`, dataUrl: "data:image/png;base64," + bytes.toString("base64") }
    } finally {
      await fs.unlink(file).catch(() => {})
    }
  }
  const helper = process.platform === "darwin" ? "pngpaste -" : "xclip -selection clipboard -t image/png -o"
  try {
    const child = spawn(helper.split(" ")[0]!, helper.split(" ").slice(1), { stdio: ["ignore", "pipe", "ignore"] })
    const chunks: Buffer[] = []
    const bytes: Buffer = await new Promise((resolve, reject) => {
      child.stdout.on("data", (part: Buffer) => chunks.push(part))
      child.on("error", reject)
      child.on("close", (code) => (code === 0 ? resolve(Buffer.concat(chunks)) : reject(new Error(String(code)))))
    })
    if (!bytes.length || bytes.length > MAX_CLIPBOARD_BYTES) throw new Error("no usable image")
    return { name: `clipboard-${stamp}.png`, dataUrl: "data:image/png;base64," + bytes.toString("base64") }
  } catch {
    throw new Error(`no image on the clipboard - install ${process.platform === "darwin" ? "pngpaste" : "xclip"} for clipboard pictures`)
  }
}
