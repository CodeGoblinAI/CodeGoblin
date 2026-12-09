import { expect, test } from "bun:test"
import { looksLight, withLook } from "../src/web/look"
import { paletteOf } from "../src/core/theme"

const page = "<style>:root { --step1: #141414; }</style>\n<svg></svg><aside></aside><style>.later {}</style>"

test("the chosen theme goes in right after the page's own style, so it wins over the default colours", () => {
  const sent = withLook(page, { theme: "dracula", appearance: "dark" })
  expect(sent.indexOf('<style id="look">')).toBe(page.indexOf("</style>") + "</style>".length + 1)
  expect(sent).toContain("--step1:#282a36")
  expect(sent).not.toContain("@media")
  expect(sent).not.toContain("<body")
  expect(sent.endsWith("<aside></aside><style>.later {}</style>")).toBe(true)
})

test("Appearance light sends the light theme, and the body's light class with it", () => {
  const sent = withLook(page, { theme: "dracula", appearance: "light" })
  expect(sent).toContain("--step1:" + paletteOf("paper").step1)
  expect(sent).toContain('<body class="light">')
})

test("Appearance system sends both, for the browser to choose", () => {
  const sent = withLook(page, { theme: "dracula", appearance: "system" })
  expect(sent).toContain(":root{--step1:#282a36")
  expect(sent).toContain("@media (prefers-color-scheme: light){:root{--step1:" + paletteOf("paper").step1)
  expect(sent).not.toContain("<body")
})

test("light or dark by the page colour, as the page itself decides", () => {
  expect(looksLight(paletteOf("paper"))).toBe(true)
  expect(looksLight(paletteOf("dracula"))).toBe(false)
  expect(looksLight(paletteOf("goblin"))).toBe(false)
})

test("a page without a style is sent as it is", () => {
  expect(withLook("<p>hi</p>", { theme: "dracula", appearance: "dark" })).toBe("<p>hi</p>")
})
