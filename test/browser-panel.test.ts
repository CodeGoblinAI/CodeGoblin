import { describe, expect, test } from "bun:test"
import path from "node:path"
import { addressFor, findChrome } from "../src/web/browser-panel"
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

  test("the model's browser tools connect to the panel's Chrome rather than starting their own", () => {
    const server = panelBrowserServer("http://127.0.0.1:41234")
    const command = server.type === "local" ? server.command : []
    expect(command.slice(-2)).toEqual(["--browserUrl", "http://127.0.0.1:41234"])
    expect(command).not.toContain("--userDataDir")
    expect(command).toContain("--no-usage-statistics")
  })
})
