import { expect, test } from "bun:test"
import fs from "node:fs"
import { systemTool } from "../src/platform/system-tool"
import { isElevated } from "../src/platform/elevated"

// Started from Git Bash, `whoami` was Git's, which does not know /groups: "running as administrator" read as no.
test("Windows tools are named by their full System32 path, and exist there", () => {
  if (process.platform !== "win32") {
    expect(systemTool("taskkill.exe")).toBe("taskkill")
    return
  }
  for (const name of ["whoami.exe", "taskkill.exe", "icacls.exe", "tar.exe", "powershell.exe"] as const) {
    const full = systemTool(name)
    expect([name, /[\\/]System32[\\/]/i.test(full), fs.existsSync(full)]).toEqual([name, true, true])
  }
  // Whatever the answer, it comes from Windows' whoami: a boolean, without throwing.
  expect(typeof isElevated()).toBe("boolean")
})
