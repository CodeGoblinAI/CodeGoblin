/**
 * Finding and replacing a piece of a file the way a model describes it, not only the way the file spells it.
 *
 * A model writes line breaks as a plain newline. A file on Windows very often ends its lines with a carriage
 * return and a newline, and then no piece of it longer than one line matches exactly: every multi-line edit
 * of such a file failed with "old_string not found", and the model fell back to rewriting the whole file or
 * gave up. Trailing spaces fail the same way and are just as invisible.
 *
 * So: exactly first. Then with the file's own line endings. Then line by line, ignoring what is at the end
 * of each line. Never more loosely than that - indentation is meaning in some languages - but when the text
 * is there with different indentation, the error says so instead of "not found".
 *
 * Whatever is written back keeps the file's line endings, so one edit never turns a file into a mixture.
 */
const LF = String.fromCharCode(10), CR = String.fromCharCode(13)
const CRLF = CR + LF

/** The line ending a file uses: the one most of its lines have. A file with no line breaks takes LF. */
export function lineEndingOf(text: string): string {
  const crlf = text.split(CRLF).length - 1
  const lf = text.split(LF).length - 1 - crlf
  return crlf > lf ? CRLF : LF
}

/** Text with every line ending made `ending`, whatever it had. */
export function withLineEnding(text: string, ending: string): string {
  return text.split(CRLF).join(LF).split(LF).join(ending)
}

/**
 * How a text file is stored. Windows PowerShell 5's `>` writes UTF-16 with a byte order mark, and so do .reg
 * exports and some logs; those were refused as binary (every other byte is zero), found by no search and
 * changed by no edit. A UTF-8 byte order mark is kept off the text, where it was an invisible first character,
 * and put back on writing. Whatever a file was, it is written back the same way.
 *
 * A file that is not valid UTF-8 but reads as text - no NULs, almost no control bytes - is an older Windows
 * file: Notepad before 2019, Visual Studio, Delphi and VB6 projects and Excel's CSV export save "café" and "©"
 * as one byte each in Windows-1252. Refusing those as binary made read_file refuse them, edit_file refuse them,
 * and grep answer "no matches" while the text was right there. Windows-1252 gives every one of the 256 byte
 * values a character, so a file in another 8-bit code page still comes back byte for byte (its accents shown
 * wrongly, its ASCII intact). An edit that adds a character the file cannot hold is refused, not mangled.
 */
export type TextEncoding = "utf8" | "utf8-bom" | "utf16le" | "utf16be" | "windows-1252"

const utf8Fatal = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true })
const utf16leFatal = new TextDecoder("utf-16le", { fatal: true, ignoreBOM: true })
const utf16beFatal = new TextDecoder("utf-16be", { fatal: true, ignoreBOM: true })

/** Windows-1252's bytes 0x80-0x9F. Every other byte is the Unicode character with the same number (Latin-1). */
const CP1252_HIGH = [
  0x20ac, 0x81, 0x201a, 0x192, 0x201e, 0x2026, 0x2020, 0x2021, 0x2c6, 0x2030, 0x160, 0x2039, 0x152, 0x8d, 0x17d, 0x8f,
  0x90, 0x2018, 0x2019, 0x201c, 0x201d, 0x2022, 0x2013, 0x2014, 0x2dc, 0x2122, 0x161, 0x203a, 0x153, 0x9d, 0x17e, 0x178,
]
const CP1252_BACK = new Map(CP1252_HIGH.map((code, index) => [code, 0x80 + index]))

function fromWindows1252(bytes: Buffer): string {
  return bytes.toString("latin1").replace(/[\x80-\x9f]/g, (char) => String.fromCharCode(CP1252_HIGH[char.charCodeAt(0) - 0x80]!))
}

function toWindows1252(text: string): Buffer {
  const out = Buffer.alloc(text.length)
  for (let at = 0; at < text.length; at++) {
    const code = text.charCodeAt(at)
    const byte = code < 0x80 || (code >= 0xa0 && code <= 0xff) ? code : CP1252_BACK.get(code)
    if (byte === undefined) {
      const char = String.fromCodePoint(text.codePointAt(at)!)
      throw new Error(`the file is stored in Windows-1252, which has no "${char}" (U+${text.codePointAt(at)!.toString(16).toUpperCase().padStart(4, "0")}). Use characters it has, or convert the file to UTF-8 first`)
    }
    out[at] = byte
  }
  return out
}

/** Whether bytes that are not UTF-8 still read as text: control bytes other than tab, line breaks, form feed and escape are rare in text and common in binary. */
function readsAsText(bytes: Buffer): boolean {
  const sample = bytes.subarray(0, 8192)
  if (sample.subarray(0, 5).toString("latin1") === "%PDF-") return false
  let controls = 0
  for (const byte of sample) {
    if ((byte < 0x20 && byte !== 9 && byte !== 10 && byte !== 12 && byte !== 13 && byte !== 27) || byte === 0x7f) controls++
  }
  return controls * 100 <= sample.length
}

/** A file's text and how it was stored; undefined when it is not valid text (NULs, odd UTF-16, or invalid byte sequences). */
export function decodeText(bytes: Buffer): { text: string; encoding: TextEncoding } | undefined {
  // 0xff 0xfe 0x00 0x00 is UTF-32LE (or a UTF-16 file starting with a NUL), not UTF-16 text.
  if (bytes.length >= 2 && bytes[0] === 0xff && bytes[1] === 0xfe) {
    if (bytes.length % 2 !== 0 || (bytes.length >= 4 && bytes[2] === 0 && bytes[3] === 0)) return undefined
    try {
      const text = utf16leFatal.decode(bytes.subarray(2))
      return text.includes("\0") ? undefined : { text, encoding: "utf16le" }
    } catch {
      return undefined
    }
  }
  if (bytes.length >= 2 && bytes[0] === 0xfe && bytes[1] === 0xff) {
    if (bytes.length % 2 !== 0) return undefined
    try {
      const text = utf16beFatal.decode(bytes.subarray(2))
      return text.includes("\0") ? undefined : { text, encoding: "utf16be" }
    } catch {
      return undefined
    }
  }
  const hasBom = bytes.length >= 3 && bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf
  const body = hasBom ? bytes.subarray(3) : bytes
  if (body.subarray(0, 8192).includes(0)) return undefined
  try {
    const text = utf8Fatal.decode(body)
    return text.includes("\0") ? undefined : { text, encoding: hasBom ? "utf8-bom" : "utf8" }
  } catch {
    // Not UTF-8. With a UTF-8 byte order mark it is damaged rather than old; without one, an older Windows file.
    if (hasBom || bytes.includes(0) || !readsAsText(bytes)) return undefined
    return { text: fromWindows1252(bytes), encoding: "windows-1252" }
  }
}

/** Text as bytes, stored the way `encoding` says. Throws when a Windows-1252 file is given a character it cannot hold. */
export function encodeText(text: string, encoding: TextEncoding = "utf8"): Buffer {
  if (encoding === "windows-1252") return toWindows1252(text)
  if (encoding === "utf16le") return Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from(text, "utf16le")])
  if (encoding === "utf16be") return Buffer.concat([Buffer.from([0xfe, 0xff]), Buffer.from(text, "utf16le").swap16()])
  if (encoding === "utf8-bom") return Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), Buffer.from(text, "utf8")])
  return Buffer.from(text, "utf8")
}

export const isTextEncoding = (value: unknown): value is TextEncoding =>
  value === "utf8" || value === "utf8-bom" || value === "utf16le" || value === "utf16be" || value === "windows-1252"

const count = (text: string, piece: string) => (piece ? text.split(piece).length - 1 : 0)
const squeezed = (text: string) => text.split(/\s+/).filter(Boolean).join(" ")

export type Replaced = { text: string; note?: string } | { error: string }

export function replaceOnce(before: string, oldText: string, newText: string, file: string): Replaced {
  if (!oldText) return { error: "error: old_string is empty" }
  const ending = lineEndingOf(before)

  const exact = count(before, oldText)
  // In a file with Windows line endings the new lines get them too, however the model wrote them.
  if (exact === 1) return { text: before.replace(oldText, () => (ending === CRLF ? withLineEnding(newText, CRLF) : newText)) }
  if (exact > 1) return { error: `error: old_string appears ${exact} times in ${file}; include more context to make it unique` }

  // The same text with the file's line endings.
  const spelled = withLineEnding(oldText, ending)
  const asFile = count(before, spelled)
  if (asFile === 1) return { text: before.replace(spelled, () => withLineEnding(newText, ending)) }
  if (asFile > 1) return { error: `error: old_string appears ${asFile} times in ${file}; include more context to make it unique` }

  // Line by line, ignoring what ends each line.
  const lines = before.split(LF)
  const wanted = withLineEnding(oldText, LF).split(LF).map((line) => line.trimEnd())
  if (wanted.length && wanted.at(-1) === "" && wanted.length > 1) wanted.pop()
  const found: number[] = []
  for (let at = 0; at + wanted.length <= lines.length; at++) {
    if (wanted.every((line, offset) => lines[at + offset]!.trimEnd() === line)) found.push(at)
  }
  if (found.length === 1) {
    const at = found[0]!
    const keepsCr = ending === CRLF
    const fresh = withLineEnding(newText, LF).split(LF)
    if (withLineEnding(oldText, LF).endsWith(LF) && fresh.at(-1) === "") fresh.pop()
    const last = at + wanted.length === lines.length
    const put = fresh.map((line, index) => (keepsCr && !(last && index === fresh.length - 1) ? line + CR : line))
    return { text: [...lines.slice(0, at), ...put, ...lines.slice(at + wanted.length)].join(LF), note: "(matched ignoring spaces at the ends of lines)" }
  }
  if (found.length > 1) return { error: `error: old_string appears ${found.length} times in ${file}; include more context to make it unique` }

  // There, but spaced differently: say so, because "not found" sends a model looking in the wrong place.
  if (squeezed(oldText) && squeezed(before).includes(squeezed(oldText))) {
    const tabs = /^\t+/m.test(before)
    return { error: `error: old_string is in ${file} but not with this spacing${tabs ? " - the file indents with tabs" : ""}. Copy the lines exactly as read_file shows them.` }
  }
  return { error: "error: old_string not found in " + file }
}
