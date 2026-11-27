import { expect, test } from "bun:test"
import fs from "node:fs"
import path from "node:path"

// The web app's answer renderer, taken from app.js as it ships.
const source = fs.readFileSync(path.join(import.meta.dir, "../src/web/app.js"), "utf8")
const markdown = new Function(source.slice(source.indexOf("const escapeHtml ="), source.indexOf("const atBottom =")) + "; return markdown")() as (text: string) => string

/** The attributes the browser would see on each <a>, parsed the way an HTML parser splits them. */
function anchors(html: string) {
  return [...html.matchAll(/<a\b([^>]*)>/g)].map((match) => [...match[1]!.matchAll(/([\w-]+)="([^"]*)"/g)].map((attribute) => attribute[1]))
}

test("a quote in a link cannot add attributes of its own to the page", () => {
  const evil = 'https://x.com/"style="position:fixed;inset:0;z-index:9999;opacity:0'
  for (const text of [evil, `[click](${evil})`, `see ${evil} now`]) {
    for (const names of anchors(markdown(text))) expect(names.sort()).toEqual(["class", "href", "rel", "target", "title"])
  }
})

test("a single quote cannot break out of an attribute either", () => {
  for (const names of anchors(markdown("https://x.com/'onmouseover='alert(1)"))) expect(names).not.toContain("onmouseover")
  expect(markdown("https://x.com/'onmouseover='alert(1)")).not.toMatch(/'\s*onmouseover=/)
})

test("an address in quotes stops at the quote", () => {
  const html = markdown("Open 'http://localhost:5173' or \"https://example.com/a\" now")
  expect(html).toContain('href="http://localhost:5173"')
  expect(html).toContain('href="https://example.com/a"')
  expect(html).toContain("answer-link local")
})

test("a balanced closing bracket stays in the address; a sentence's does not", () => {
  expect(markdown("See https://en.wikipedia.org/wiki/Foo_(bar) for more")).toContain('href="https://en.wikipedia.org/wiki/Foo_(bar)"')
  expect(markdown("(see https://example.com/a)")).toContain('href="https://example.com/a"')
  expect(markdown("(see https://en.wikipedia.org/wiki/Foo_(bar)).")).toContain('href="https://en.wikipedia.org/wiki/Foo_(bar)"')
})

test("quotes in ordinary text still read as quotes", () => {
  const html = markdown(`He said "hi" and it's fine`)
  expect(html.replace(/&quot;/g, '"').replace(/&#39;/g, "'")).toContain(`He said "hi" and it's fine`)
})

// An address written against a code fence took the fence's placeholder into href, and the block's HTML with it.
test("an address right before a code block stops where the block starts", () => {
  const html = markdown("see https://x.dev```js\ncode\n```")
  expect(html).toContain('href="https://x.dev"')
  expect(html).not.toMatch(/href="[^"]*(?:<|&lt;)pre/)
  expect(html).toContain('<pre class="code"><code>code</code></pre>')
})
