// CodeGoblin's anonymous usage counter: a Cloudflare Worker with a D1 database (schema.sql).
//
// POST /v1/start  - the app, at most once a day per surface: { install, version, os, arch, surface }. Nothing else
//                   is read from the request; no IP address, header or location is stored.
// GET  /          - says what this is and what it keeps.
// Daily (cron)    - npm downloads of the packages, and GitHub traffic, stars and forks (traffic only with a
//                   GITHUB_TOKEN secret), so they are kept past the 30 / 14 days npm and GitHub show.

// The package people install, and the five it pulls one of (as the published package lists them).
const PACKAGES = [
  "@codegoblin-io/codegoblin",
  "codegoblin-windows-x64",
  "codegoblin-windows-arm64",
  "codegoblin-darwin-arm64",
  "codegoblin-linux-x64",
  "codegoblin-linux-arm64",
]
const REPOS = ["CodeGoblinAI/CodeGoblin", "CodeGoblinAI/CodeGoblin-0.3"]

const ABOUT = [
  "CodeGoblin's anonymous usage counter.",
  "",
  "Once a day, the app sends: its version, the OS (windows, macos or linux), the processor type, whether it",
  "is the terminal app or the web app, and a random install id made on its first start.",
  "It never sends prompts, answers, code, file names, paths, keys, or anything about the person or machine.",
  "This server does not store IP addresses.",
  "",
  "Turn it off: Settings > Anonymous usage stats, or DO_NOT_TRACK=1.",
  "Source: https://github.com/CodeGoblinAI/CodeGoblin/tree/main/telemetry",
].join("\n")

const today = () => new Date().toISOString().slice(0, 10)
const pick = (value, allowed) => (allowed.includes(value) ? value : "other")

/** The one thing the app sends, checked field by field; anything else in the body is ignored. */
export function readStart(body) {
  if (!body || typeof body !== "object") return undefined
  const { install, version, os, arch, surface } = body
  if (typeof install !== "string" || !/^[A-Za-z0-9-]{8,64}$/.test(install)) return undefined
  if (typeof version !== "string" || !/^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]{1,24})?$/.test(version)) return undefined
  if (surface !== "terminal" && surface !== "web") return undefined
  return { install, version, os: pick(os, ["windows", "macos", "linux"]), arch: pick(arch, ["x64", "arm64"]), surface }
}

async function recordStart(request, env) {
  const text = await request.text()
  if (text.length > 1024) return new Response("too large", { status: 413 })
  let body
  try { body = JSON.parse(text) } catch { return new Response("not JSON", { status: 400 }) }
  const start = readStart(body)
  if (!start) return new Response("not a start", { status: 400 })
  await env.DB.prepare("INSERT OR IGNORE INTO starts (day, install, surface, version, os, arch) VALUES (?, ?, ?, ?, ?, ?)")
    .bind(today(), start.install, start.surface, start.version, start.os, start.arch)
    .run()
  return new Response(null, { status: 204 })
}

async function collectNpm(env) {
  const rows = []
  for (const name of PACKAGES) {
    const response = await fetch("https://api.npmjs.org/downloads/range/last-month/" + name)
    if (!response.ok) continue
    const data = await response.json()
    for (const each of data.downloads ?? []) rows.push(env.DB.prepare("INSERT OR REPLACE INTO npm_downloads (day, package, downloads) VALUES (?, ?, ?)").bind(each.day, name, each.downloads))
  }
  if (rows.length) await env.DB.batch(rows)
}

async function collectGitHub(env) {
  const headers = { "user-agent": "codegoblin-usage-worker", accept: "application/vnd.github+json", ...(env.GITHUB_TOKEN ? { authorization: "Bearer " + env.GITHUB_TOKEN } : {}) }
  const get = async (path) => { const response = await fetch("https://api.github.com" + path, { headers }); return response.ok ? response.json() : undefined }
  const rows = []
  const day = today()
  for (const repo of REPOS) {
    const info = await get("/repos/" + repo)
    if (info) rows.push(env.DB.prepare("INSERT OR REPLACE INTO github_repo (day, repo, stars, forks) VALUES (?, ?, ?, ?)").bind(day, repo, info.stargazers_count ?? 0, info.forks_count ?? 0))
    // Traffic needs a token with access to the repository's traffic; without one only stars and forks are kept.
    if (!env.GITHUB_TOKEN) continue
    const [views, clones, referrers] = await Promise.all([get("/repos/" + repo + "/traffic/views"), get("/repos/" + repo + "/traffic/clones"), get("/repos/" + repo + "/traffic/popular/referrers")])
    const byDay = new Map()
    for (const each of views?.views ?? []) byDay.set(each.timestamp.slice(0, 10), { views: each.count, view_uniques: each.uniques, clones: 0, clone_uniques: 0 })
    for (const each of clones?.clones ?? []) {
      const at = each.timestamp.slice(0, 10)
      byDay.set(at, { ...(byDay.get(at) ?? { views: 0, view_uniques: 0 }), clones: each.count, clone_uniques: each.uniques })
    }
    for (const [at, each] of byDay) rows.push(env.DB.prepare("INSERT OR REPLACE INTO github_traffic (day, repo, views, view_uniques, clones, clone_uniques) VALUES (?, ?, ?, ?, ?, ?)").bind(at, repo, each.views, each.view_uniques, each.clones, each.clone_uniques))
    for (const each of Array.isArray(referrers) ? referrers : []) rows.push(env.DB.prepare("INSERT OR REPLACE INTO github_referrers (day, repo, referrer, count, uniques) VALUES (?, ?, ?, ?, ?)").bind(day, repo, String(each.referrer).slice(0, 200), each.count, each.uniques))
  }
  if (rows.length) await env.DB.batch(rows)
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url)
    if (url.pathname === "/v1/start" && request.method === "POST") return recordStart(request, env)
    if (url.pathname === "/" && request.method === "GET") return new Response(ABOUT, { headers: { "content-type": "text/plain; charset=utf-8" } })
    return new Response("not found", { status: 404 })
  },
  async scheduled(_event, env, context) {
    context.waitUntil(Promise.allSettled([collectNpm(env), collectGitHub(env)]))
  },
}
