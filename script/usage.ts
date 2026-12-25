// The usage numbers, from the counter's database (telemetry/): app starts, npm downloads, GitHub traffic.
//   bun script/usage.ts            last 30 days
//   bun script/usage.ts 90         last 90 days
// Needs Wrangler logged in to the Cloudflare account that holds codegoblin-usage (npx wrangler login), and
// CLOUDFLARE_ACCOUNT_ID when that login has more than one account.
import { spawnSync } from "node:child_process"
import fs from "node:fs"
import os from "node:os"
import path from "node:path"

const days = Math.max(1, Number(process.argv[2]) || 30)
const since = new Date(Date.now() - days * 86_400_000).toISOString().slice(0, 10)

/** The newest Wrangler npx has already fetched, or one in node_modules. npx itself refuses to run a cached copy once a newer version is out. */
function wrangler(): string {
  const cache = process.platform === "win32" ? path.join(process.env.LOCALAPPDATA ?? "", "npm-cache", "_npx") : path.join(os.homedir(), ".npm", "_npx")
  const places = [path.join(import.meta.dir, "..")].concat(fs.existsSync(cache) ? fs.readdirSync(cache).map((name) => path.join(cache, name)) : [])
  const found = places.map((place) => path.join(place, "node_modules", "wrangler", "bin", "wrangler.js")).filter((file) => fs.existsSync(file))
  if (!found.length) throw new Error("Wrangler is not on this computer yet. Run: npx wrangler login")
  return found.sort((x, y) => fs.statSync(y).mtimeMs - fs.statSync(x).mtimeMs)[0]!
}

function query(sql: string): Record<string, unknown>[] {
  const run = spawnSync("node", [wrangler(), "d1", "execute", "codegoblin-usage", "--remote", "--json", "--command", sql], {
    cwd: path.join(import.meta.dir, "..", "telemetry"),
    encoding: "utf8",
    env: { ...process.env, WRANGLER_HIDE_BANNER: "true" },
  })
  if (run.status !== 0) throw new Error((run.stderr || run.stdout).trim().split("\n").slice(-3).join("\n"))
  return JSON.parse(run.stdout)[0]?.results ?? []
}

function table(title: string, rows: Record<string, unknown>[]) {
  console.log("\n" + title)
  if (!rows.length) return console.log("  (nothing yet)")
  const keys = Object.keys(rows[0]!)
  const widths = keys.map((key) => Math.max(key.length, ...rows.map((row) => String(row[key] ?? "").length)))
  console.log("  " + keys.map((key, index) => key.padEnd(widths[index]!)).join("  "))
  for (const row of rows) console.log("  " + keys.map((key, index) => String(row[key] ?? "").padEnd(widths[index]!)).join("  "))
}

console.log("CodeGoblin usage since " + since)
table("People: installs that started the app (each counted once a day per app)", query(
  `SELECT COUNT(DISTINCT install) AS installs, COUNT(DISTINCT CASE WHEN surface = 'terminal' THEN install END) AS terminal, COUNT(DISTINCT CASE WHEN surface = 'web' THEN install END) AS web, COUNT(*) AS install_days FROM starts WHERE day >= '${since}'`,
))
table("By version and OS", query(`SELECT version, os, COUNT(DISTINCT install) AS installs FROM starts WHERE day >= '${since}' GROUP BY version, os ORDER BY installs DESC`))
table("Daily", query(`SELECT day, COUNT(DISTINCT install) AS installs FROM starts WHERE day >= '${since}' GROUP BY day ORDER BY day DESC LIMIT 14`))
table("npm downloads (mostly mirrors and scanners: compare the main package with the platform ones)", query(`SELECT package, SUM(downloads) AS downloads FROM npm_downloads WHERE day >= '${since}' GROUP BY package ORDER BY downloads DESC`))
table("GitHub traffic", query(`SELECT repo, SUM(views) AS views, SUM(clones) AS clones FROM github_traffic WHERE day >= '${since}' GROUP BY repo`))
table("GitHub referrers (latest snapshot)", query(`SELECT repo, referrer, count, uniques FROM github_referrers WHERE day = (SELECT MAX(day) FROM github_referrers) ORDER BY count DESC LIMIT 10`))
table("Stars and forks (latest)", query(`SELECT repo, stars, forks FROM github_repo WHERE day = (SELECT MAX(day) FROM github_repo)`))
