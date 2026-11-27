import path from "node:path"

/**
 * A Windows program by its full path in System32, not by name. A name is looked up on PATH, and Git for Windows
 * puts its own whoami there: started from Git Bash, `whoami /groups` was Git's, which does not know /groups, so
 * "running as administrator" always read as no. The full path also cannot be matched by a file in the project.
 * Elsewhere the name is returned as it is.
 */
export function systemTool(name: "whoami.exe" | "taskkill.exe" | "icacls.exe" | "tar.exe" | "powershell.exe"): string {
  if (process.platform !== "win32") return name.replace(/\.exe$/, "")
  const system32 = path.join(process.env.SystemRoot ?? process.env.windir ?? "C:\\Windows", "System32")
  return name === "powershell.exe" ? path.join(system32, "WindowsPowerShell", "v1.0", "powershell.exe") : path.join(system32, name)
}
