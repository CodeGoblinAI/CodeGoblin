import { describe, expect, test } from "bun:test"
import path from "node:path"
import { BrowserPanel, addressFor, agentMetadata, findChrome, merge, mergeable, refusesPanel, uploadName, virtualKeyCode } from "../src/web/browser-panel"
import { panelBrowserServer } from "../src/core/browser"

describe("the browser panel", () => {
  test("finds Chrome, then Edge or Chromium, where each system keeps it", () => {
    const winChrome = path.join("C:\\Program Files", "Google", "Chrome", "Application", "chrome.exe")
    const winEdge = path.join("C:\\Program Files (x86)", "Microsoft", "Edge", "Application", "msedge.exe")
    const env = { PROGRAMFILES: "C:\\Program Files", "PROGRAMFILES(X86)": "C:\\Program Files (x86)", LOCALAPPDATA: "C:\\Users\\x\\AppData\\Local" }
    expect(findChrome(env, "win32", (file) => file === winChrome || file === winEdge)).toBe(winChrome)
    expect(findChrome(env, "win32", (file) => file === winEdge)).toBe(winEdge)
    expect(findChrome(env, "win32", () => false)).toBeUndefined()
    expect(findChrome({}, "darwin", (file) => file.includes("Google Chrome.app"))).toBe("/Applications/Google Chrome.app/Contents/MacOS/Google Chrome")
    expect(findChrome({ PATH: "/usr/bin:/snap/bin" }, "linux", (file) => file === path.join("/snap/bin", "chromium"))).toBe(path.join("/snap/bin", "chromium"))
  })

  test("the address bar takes an address, a bare host, or words to search for", () => {
    expect(addressFor("https://example.com/a")).toBe("https://example.com/a")
    expect(addressFor("example.com")).toBe("https://example.com")
    expect(addressFor("docs.python.org/3/library")).toBe("https://docs.python.org/3/library")
    expect(addressFor("localhost:3000")).toBe("http://localhost:3000")
    expect(addressFor("127.0.0.1:8080/x")).toBe("http://127.0.0.1:8080/x")
    expect(addressFor("about:blank")).toBe("about:blank")
    expect(addressFor("how to cook rice")).toBe("https://www.google.com/search?q=how%20to%20cook%20rice")
    expect(addressFor("  ")).toBe("about:blank")
  })

  // Overriding only the user agent emptied navigator.userAgentData.brands, and Google showed "Choose Chrome".
  test("pages are told the browser's name and version in client hints too", () => {
    const chrome = agentMetadata("Chrome/157.0.8103.79", "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe", "win32", "x64", "10.0.26200")
    expect(chrome.brands.map((brand) => brand.brand + " " + brand.version)).toEqual(["Google Chrome 157", "Chromium 157", "Not_A Brand 24"])
    expect(chrome.fullVersionList[0]).toEqual({ brand: "Google Chrome", version: "157.0.8103.79" })
    expect([chrome.platform, chrome.platformVersion, chrome.architecture, chrome.bitness, chrome.mobile]).toEqual(["Windows", "15.0.0", "x86", "64", false])
    expect(agentMetadata("HeadlessChrome/150.0.1.2", "C:\\x\\msedge.exe", "win32", "x64", "10.0.19045").brands[0]).toEqual({ brand: "Microsoft Edge", version: "150" })
    expect(agentMetadata("Chrome/150.0.1.2", "/usr/bin/chromium", "linux", "arm64", "6.1").brands.map((brand) => brand.brand)).toEqual(["Chromium", "Not_A Brand"])
    expect(agentMetadata("Chrome/150.0.1.2", "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", "darwin", "arm64", "24.0").platform).toBe("macOS")
  })

  // "." went as 46, Windows' number for Delete, and deleted instead of typing; ' ( % & $ # " ! were arrows and the like.
  test("a key goes to Chrome with its Windows key number, never a character's own code", () => {
    expect(virtualKeyCode(".", "Period", 190)).toBe(190)
    expect(virtualKeyCode(".", "Period")).toBe(190)
    expect(virtualKeyCode(".", "NumpadDecimal")).toBe(110)
    expect(virtualKeyCode("'", "Quote")).toBe(222)
    expect(virtualKeyCode("(", "Digit9")).toBe(57)
    expect(virtualKeyCode("!", "Digit1", 49)).toBe(49)
    expect(virtualKeyCode("%", "")).toBe(0)
    expect(virtualKeyCode("a", "KeyA")).toBe(65)
    expect(virtualKeyCode("q", "KeyA", 81)).toBe(81)
    expect(virtualKeyCode("Enter", "Enter")).toBe(13)
    expect(virtualKeyCode("Delete", "Delete")).toBe(46)
    expect(virtualKeyCode("1", "Numpad1")).toBe(97)
    expect(virtualKeyCode("F5", "F5")).toBe(116)
    // 229 is "an input method has it", not a key.
    expect(virtualKeyCode("Process", "KeyA", 229)).toBe(65)
    for (const char of "!\"#$%&'(") expect([33, 34, 35, 36, 37, 38, 39, 40, 46]).not.toContain(virtualKeyCode(char, ""))
  })

  test("an uploaded file keeps its own name, made safe for a folder", () => {
    expect(uploadName("photo 1.png")).toBe("photo 1.png")
    expect(uploadName("..\\..\\evil.txt")).toBe("evil.txt")
    expect(uploadName("../../etc/passwd")).toBe("passwd")
    expect(uploadName('a:b*c?.txt')).toBe("a_b_c_.txt")
    expect(uploadName("..")).toBe("_")
    expect(uploadName("")).toBe("file")
  })

  test("the model's browser tools connect to the panel's Chrome rather than starting their own", () => {
    const server = panelBrowserServer("http://127.0.0.1:41234")
    const command = server.type === "local" ? server.command : []
    expect(command.slice(-2)).toEqual(["--browserUrl", "http://127.0.0.1:41234"])
    expect(command).not.toContain("--userDataDir")
    expect(command).toContain("--no-usage-statistics")
  })

  test("a touchpad's stream of wheel turns is one turn per answer from Chrome, not a queue of them", () => {
    const wheel = { t: "wheel", x: 1, y: 2, dx: 0, dy: 20, modifiers: 0 }
    expect(mergeable(wheel, { t: "wheel", dy: 30 })).toBe(true)
    // Ctrl+wheel zooms: never added to a plain scroll.
    expect(mergeable(wheel, { t: "wheel", dy: 30, modifiers: 2 })).toBe(false)
    expect(mergeable({ t: "mouse", type: "mouseMoved", buttons: 1 }, { t: "mouse", type: "mouseMoved", buttons: 1 })).toBe(true)
    expect(mergeable({ t: "mouse", type: "mouseMoved", buttons: 0 }, { t: "mouse", type: "mouseMoved", buttons: 1 })).toBe(false)
    expect(mergeable({ t: "mouse", type: "mouseMoved" }, { t: "mouse", type: "mousePressed" })).toBe(false)
    expect(mergeable(wheel, { t: "key", key: "a" })).toBe(false)
    const first = { ...wheel }
    merge(first, { t: "wheel", x: 5, y: 6, dx: 3, dy: 30 })
    expect(first).toMatchObject({ x: 5, y: 6, dx: 3, dy: 50 })
  })

  test("a viewer that says when it has drawn gets the newest frame then, not every frame as it comes", () => {
    const panel = new BrowserPanel("/nowhere/browser-profile", "/nowhere/chrome")
    const p = panel as any
    p.tabs.set("t1", { id: "t1", title: "", url: "", session: "S" })
    p.shown = "t1"
    const frame = (n: number) => p.received({ method: "Page.screencastFrame", sessionId: "S", params: { sessionId: n, data: "/9j/" + n, metadata: { deviceWidth: 10, deviceHeight: 10 } } })
    const paced: string[] = [], plain: string[] = []
    const pacedViewer = { send: (text: string) => { if (text.includes('"frame"')) paced.push(JSON.parse(text).data) } }
    const plainViewer = { send: (text: string) => { if (text.includes('"frame"')) plain.push(JSON.parse(text).data) } }
    panel.addViewer(pacedViewer)
    panel.addViewer(plainViewer)
    void panel.message(JSON.stringify({ t: "paced" }), pacedViewer)
    for (const n of [1, 2, 3, 4]) frame(n)
    expect(plain).toEqual(["/9j/1", "/9j/2", "/9j/3", "/9j/4"])
    expect(paced).toEqual(["/9j/1"])
    void panel.message(JSON.stringify({ t: "drawn" }), pacedViewer)
    expect(paced).toEqual(["/9j/1", "/9j/4"])
    void panel.message(JSON.stringify({ t: "drawn" }), pacedViewer)
    frame(5)
    expect(paced).toEqual(["/9j/1", "/9j/4", "/9j/5"])
    clearInterval(p.watching)
  })

  test("Google's sign-in is where the panel offers a window of its own", () => {
    expect(refusesPanel("https://accounts.google.com/v3/signin/identifier?flowName=GlifWebSignIn")).toBe(true)
    expect(refusesPanel("https://accounts.google.com/o/oauth2/v2/auth?client_id=x")).toBe(true)
    expect(refusesPanel("https://x.com/i/flow/login")).toBe(false)
    expect(refusesPanel("https://accounts.google.com.evil.example/")).toBe(false)
    expect(refusesPanel("not a url")).toBe(false)
  })
})
