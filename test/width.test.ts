import { describe, expect, test } from "bun:test"
import { displayWidth, graphemesOf, truncateToWidth, padToWidth, wrapToWidth } from "../src/tui/width"
import { cellsOf } from "../src/tui/screen-select"
import { layoutComposer } from "../src/tui/composer"

describe("display width", () => {
  test("ascii is one column per character", () => {
    expect(displayWidth("hello")).toBe(5)
  })

  // The bug this exists for: 14 CJK triples measured 47 by .length but
  // occupied 89 columns, overflowing a 60-column terminal.
  test("CJK is two columns", () => {
    expect(displayWidth("日本語")).toBe(6)
    expect("日本語".length).toBe(3)
  })

  test("emoji is two columns", () => {
    expect(displayWidth("🙂")).toBe(2)
  })

  test("escape sequences take no width", () => {
    const coloured = String.fromCharCode(27) + "[32mhi" + String.fromCharCode(27) + "[0m"
    expect(displayWidth(coloured)).toBe(2)
  })

  test("truncation respects width, not length", () => {
    expect(displayWidth(truncateToWidth("日本語日本語", 6))).toBeLessThanOrEqual(6)
  })

  test("padding reaches the target width", () => {
    expect(displayWidth(padToWidth("日本", 10))).toBe(10)
  })

  test("transport emoji is two columns and wrapping at width 1 terminates on wide glyphs", () => {
    expect(displayWidth("🚀")).toBe(2)
    expect(wrapToWidth("漢🚀a", 1)).toEqual(["漢", "🚀", "a"])
  })

  // Shawn, 2026-12-12: GPT-6.3 Astra's table of 🟢 / 🟡 rows. The old range list counted them as one column, the
  // terminal draws two, and every row beside the sidebar wrapped - the caret ended up on the rule above the prompt.
  test("the newer emoji are two columns: coloured circles and squares, check and cross marks", () => {
    for (const emoji of ["🟢", "🟡", "🟥", "✅", "❌", "⭐", "⏳", "🤖"]) expect(displayWidth(emoji)).toBe(2)
  })

  test("a symbol made an emoji by U+FE0F is two columns and stays one character", () => {
    expect(displayWidth("⚠")).toBe(1)
    expect(displayWidth("⚠️")).toBe(2)
    expect(displayWidth("✔️ fine")).toBe(7)
    expect(graphemesOf("a⚠️b")).toEqual(["a", "⚠️", "b"])
    // Cut before it, not between the symbol and its selector.
    expect(truncateToWidth("ab⚠️", 3)).toBe("ab")
    expect(truncateToWidth("ab⚠️", 4)).toBe("ab⚠️")
  })

  test("joined emoji and flags are one two-column character", () => {
    expect(displayWidth("👨‍👩‍👧")).toBe(2)
    expect(displayWidth("🇺🇸")).toBe(2)
    expect(graphemesOf("👨‍👩‍👧x")).toEqual(["👨‍👩‍👧", "x"])
  })

  test("box-drawing and arrows stay one column", () => {
    expect(displayWidth("│─█░↑↓")).toBe(6)
  })

  test("a selection's cells and the prompt box's rows measure the same way", () => {
    expect(cellsOf("⚠️🟢a")).toEqual(["⚠️", "", "🟢", "", "a"])
    const rows = layoutComposer("🟢 ".repeat(10).trim(), 9)
    for (const row of rows) expect(displayWidth(row.text)).toBeLessThanOrEqual(9)
  })
})
