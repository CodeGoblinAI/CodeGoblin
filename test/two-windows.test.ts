import { expect, test } from "bun:test"
import * as sessions from "../src/core/sessions"

/**
 * The same conversation open in two windows - the terminal and the web, or two terminals. Each used to save
 * its own whole copy, so whichever saved last wiped out the other's turns.
 */
const contents = (session: sessions.Session | undefined) => session?.messages.map((message) => message.content) ?? []
const started = async () => {
  const first = sessions.create("local", "fixture")
  first.title = "The parser"
  first.messages.push({ role: "user", content: "start" }, { role: "assistant", content: "ok" })
  await sessions.save(first)
  return first.id
}
// Two saves a moment apart can share a file time on Windows; the size still tells them apart, so no real
// pause is needed between the windows.
const tick = () => Bun.sleep(0)

test("both carried it on: neither window's turns are lost, and the one saving second becomes a copy", async () => {
  const id = await started()
  const terminal = (await sessions.load(id))!
  const web = (await sessions.load(id))!
  web.messages.push({ role: "user", content: "said on the web" }, { role: "assistant", content: "web answer" })
  await sessions.save(web)
  await tick()
  terminal.messages.push({ role: "user", content: "said in the terminal" }, { role: "assistant", content: "terminal answer" })
  const saved = await sessions.save(terminal)
  expect(saved.copiedFrom).toBe(id)
  expect(terminal.id).not.toBe(id)
  expect(terminal.title).toBe("The parser (this window)")
  expect(contents(await sessions.load(id))).toEqual(["start", "ok", "said on the web", "web answer"])
  expect(contents(await sessions.load(terminal.id))).toEqual(["start", "ok", "said in the terminal", "terminal answer"])
  // The copy carries on as itself from then on.
  terminal.messages.push({ role: "user", content: "more" })
  expect((await sessions.save(terminal)).copiedFrom).toBeUndefined()
})

test("renamed or pinned in the other window only: saved as itself, keeping that name and pin", async () => {
  const id = await started()
  const terminal = (await sessions.load(id))!
  await tick()
  await sessions.rename(id, "Parser rewrite")
  await sessions.pin(id, true)
  terminal.messages.push({ role: "user", content: "carry on" })
  expect((await sessions.save(terminal)).copiedFrom).toBeUndefined()
  const now = await sessions.load(id)
  expect(now?.title).toBe("Parser rewrite")
  expect(now?.pinned).toBe(true)
  expect(contents(now)).toEqual(["start", "ok", "carry on"])
})

test("one window saving again and again never makes a copy", async () => {
  const id = await started()
  const only = (await sessions.load(id))!
  for (let n = 0; n < 5; n++) {
    only.messages.push({ role: "user", content: "message " + n })
    expect((await sessions.save(only)).copiedFrom).toBeUndefined()
  }
  expect(only.id).toBe(id)
})

test("one window's own saves that overlap - a slow disk, a computer out of memory - never make a copy", async () => {
  for (let round = 0; round < 25; round++) {
    const id = await started()
    const only = (await sessions.load(id))!
    const last = { role: "assistant" as const, content: "part" }
    only.messages.push({ role: "user", content: "go on" }, last)
    const saves: Promise<{ copiedFrom?: string }>[] = []
    for (let i = 0; i < 6; i++) {
      saves.push(sessions.save(only))
      last.content += " and more"
      await Bun.sleep(i % 3)
    }
    saves.push(sessions.save(only))
    expect((await Promise.all(saves)).every((each) => each.copiedFrom === undefined)).toBe(true)
    expect(only.id).toBe(id)
    // Every save asked for has what had been said when it was asked for.
    expect(contents(await sessions.load(id)).at(-1)).toBe("part" + " and more".repeat(6))
  }
})

test("renamed while an answer is being written: still itself, with the new name and the whole answer", async () => {
  const id = await started()
  const only = (await sessions.load(id))!
  const last = { role: "assistant" as const, content: "half an" }
  only.messages.push({ role: "user", content: "go on" }, last)
  await sessions.save(only)
  await sessions.rename(id, "Parser rewrite")
  last.content += " answer, and the rest of it"
  expect((await sessions.save(only)).copiedFrom).toBeUndefined()
  const now = await sessions.load(id)
  expect(now?.title).toBe("Parser rewrite")
  expect(contents(now).at(-1)).toBe("half an answer, and the rest of it")
})

test("two windows that answered the same thing differently are still both kept", async () => {
  const id = await started()
  const a = (await sessions.load(id))!, b = (await sessions.load(id))!
  a.messages.push({ role: "user", content: "x" }, { role: "assistant", content: "one answer" })
  await sessions.save(a)
  b.messages.push({ role: "user", content: "x" }, { role: "assistant", content: "another answer" })
  expect((await sessions.save(b)).copiedFrom).toBe(id)
})

test("a save that fails does not stop the ones after it", async () => {
  const id = await started()
  const only = (await sessions.load(id))!
  // A message that cannot be written: a BigInt fails JSON.stringify at once. (A circular one did too, but Bun
  // takes half a second to find the cycle, and on a busy macOS runner the test ran past its 5 s.)
  only.messages.push({ role: "user", content: "x", n: 1n } as never)
  const failing = sessions.save(only).then(() => "saved", () => "failed")
  const waiting = sessions.save(only).then(() => "saved", () => "failed")
  expect(await failing).toBe("failed")
  only.messages.pop()
  await waiting
  only.messages.push({ role: "user", content: "after" })
  expect((await sessions.save(only)).copiedFrom).toBeUndefined()
  expect(contents(await sessions.load(id)).at(-1)).toBe("after")
})
