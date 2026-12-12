/**
 * Display width, not string length.
 *
 * A terminal cell is not a JavaScript character. CJK and emoji occupy two
 * columns, combining marks occupy none, and emoji are often two UTF-16 code
 * units besides. Measuring with .length lets a line that looks short overflow
 * the terminal and wrap, which shifts everything below it.
 */

// Measured by Bun's own string width, which follows the current Unicode tables. A list of ranges kept here by hand
// missed the coloured circles and squares (🟢 🟡 🟥, Unicode 12), ✅ and ❌, and every symbol a U+FE0F selector turns
// into an emoji (⚠️ ✔️): a model's table of 🟢/🟡 rows came out a column wider than measured, the row beside the
// sidebar's right-aligned text wrapped, the frame scrolled up a line and the caret sat on the rule above the prompt.

const segmenter = new Intl.Segmenter(undefined, { granularity: "grapheme" })
const PLAIN = /^[\x20-\x7e]*$/

/**
 * The characters of a string as the terminal draws them: an emoji with its selector, skin tone or joined family is
 * one, as is a letter with its accents. Escape sequences come apart into single characters, as they did before.
 */
export function graphemesOf(text: string): string[] {
  if (PLAIN.test(text)) return text.split("")
  return Array.from(segmenter.segment(text), (part) => part.segment)
}

/** Columns one character takes: 2 for CJK and emoji, 0 for a lone combining mark or selector. */
export function charWidth(char: string): number {
  if (char.length === 1) {
    const code = char.charCodeAt(0)
    if (code === 0) return 0
    if (code < 0x7f) return 1
  }
  return Bun.stringWidth(char)
}

/** Width of a string, ignoring any ANSI escape sequences inside it. */
export function displayWidth(text: string): number {
  return PLAIN.test(text) ? text.length : Bun.stringWidth(text)
}

/** Truncate to a display width, preserving escape sequences. */
export function truncateToWidth(text: string, max: number): string {
  let width = 0
  let result = ""
  const chars = graphemesOf(text)
  let index = 0

  while (index < chars.length) {
    if (chars[index]!.charCodeAt(0) === 27) {
      let escape = ""
      while (index < chars.length && !/[a-zA-Z]/.test(chars[index]!)) escape += chars[index++]
      if (index < chars.length) escape += chars[index++]
      result += escape
      continue
    }
    const next = charWidth(chars[index]!)
    if (width + next > max) break
    result += chars[index]
    width += next
    index++
  }
  return result
}

/** Pad to a display width; padEnd counts characters, which is not the same. */
export function padToWidth(text: string, target: number): string {
  const gap = target - displayWidth(text)
  return gap > 0 ? text + " ".repeat(gap) : text
}

/** Pad on the left to a display width, for text that sits against the right edge. */
export function padStartToWidth(text: string, target: number): string {
  const gap = target - displayWidth(text)
  return gap > 0 ? " ".repeat(gap) + text : text
}

/** Plain text broken into lines of at most max columns, at spaces where it can be. */
export function wrapToWidth(text: string, max: number): string[] {
  if (max < 1 || displayWidth(text) <= max) return [text]
  const lines: string[] = []
  let line = ""
  for (const word of text.split(" ")) {
    const candidate = line ? line + " " + word : word
    if (displayWidth(candidate) <= max) {
      line = candidate
      continue
    }
    if (line) lines.push(line)
    // A word longer than the line is cut, since there is no space to break it at.
    let rest = word
    while (displayWidth(rest) > max) {
      const piece = truncateToWidth(rest, max)
      if (!piece) {
        const first = graphemesOf(rest)[0]!
        lines.push(first)
        rest = rest.slice(first.length)
        continue
      }
      lines.push(piece)
      rest = rest.slice(piece.length)
    }
    line = rest
  }
  if (line) lines.push(line)
  return lines
}

/**
 * Shorten plain text to a display width by cutting out of the middle, so both ends stay readable.
 * Model names differ at the end ("... Abliterated Fast", "... (free route)"), which a cut from the right loses.
 */
export function truncateMiddle(text: string, max: number): string {
  if (displayWidth(text) <= max) return text
  if (max <= 1) return max === 1 ? "…" : ""
  const chars = graphemesOf(text)
  const tailRoom = Math.floor((max - 1) / 2)
  let tail = ""
  for (let index = chars.length - 1; index >= 0 && displayWidth(chars[index]! + tail) <= tailRoom; index--) tail = chars[index]! + tail
  return truncateToWidth(text, max - 1 - displayWidth(tail)) + "…" + tail
}

/**
 * Plain text from display column `startCol` onward. If a two-column character straddles `startCol`,
 * its right-hand cell becomes a space so the remainder still begins on `startCol`.
 */
export function sliceFromWidth(text: string, startCol: number): string {
  if (startCol <= 0) return text
  let col = 0
  const chars = graphemesOf(text)
  let index = 0
  let lead = ""
  while (index < chars.length) {
    const w = charWidth(chars[index]!)
    if (w === 0) {
      if (col > startCol) break
      index++
      continue
    }
    if (col >= startCol) break
    if (col + w > startCol) {
      lead = " ".repeat(col + w - startCol)
      col += w
      index++
      break
    }
    col += w
    index++
  }
  return lead + chars.slice(index).join("")
}
