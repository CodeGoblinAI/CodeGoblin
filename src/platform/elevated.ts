import { spawnSync } from "node:child_process"
import { systemTool } from "./system-tool"

/**
 * Whether commands run with administrator rights. "Full access" is about what asks first, not about rights, and a
 * model that took it for both spent three dead ends on things that need elevation, the last one a UAC prompt it
 * could not see, which looked like a hang. Read once: it cannot change while the app runs.
 */
let known: boolean | undefined
export function isElevated(): boolean {
  if (known !== undefined) return known
  try {
    if (process.platform === "win32") {
      // The High Mandatory Level group is in an elevated token and only there.
      const groups = spawnSync(systemTool("whoami.exe"), ["/groups"], { encoding: "utf8", windowsHide: true, timeout: 5000 })
      known = /S-1-16-12288|S-1-16-16384/.test(String(groups.stdout ?? ""))
    } else known = process.getuid?.() === 0
  } catch {
    known = false
  }
  return known
}
