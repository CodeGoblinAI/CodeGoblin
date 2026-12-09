import { spawnSync } from "node:child_process"
import { sessionMarkdown, slug } from "./export"
import type { Session } from "./sessions"
import { redactSecrets } from "./tools"

/**
 * /share: a conversation as a secret GitHub gist, under the user's own GitHub login.
 *
 * The old CodeGoblin sent shares to OpenCode's share server. CG-Next runs no server of its own, so a share is a
 * gist the user owns and can delete: anyone with the link can read it (GitHub calls these "secret"; they are
 * unlisted, not private), it is not listed or searchable, and /unshare deletes it. The text is what /export
 * writes, stored keys and the GitHub token itself removed. The login is asked for and shown before anything is
 * uploaded, because a machine can be signed in to more than one GitHub account.
 *
 * CODEGOBLIN_GITHUB_API points it at another server; the tests use a fake one and never reach GitHub.
 */

export type Shared = NonNullable<Session["share"]>

const api = () => (process.env.CODEGOBLIN_GITHUB_API?.trim() || "https://api.github.com").replace(/\/+$/, "")

/** GH_TOKEN or GITHUB_TOKEN, else the GitHub CLI's own login. Undefined when there is neither. */
export function githubToken(): string | undefined {
  const fromEnv = process.env.GH_TOKEN?.trim() || process.env.GITHUB_TOKEN?.trim()
  if (fromEnv) return fromEnv
  try {
    const result = spawnSync("gh", ["auth", "token"], { encoding: "utf8", timeout: 8000, windowsHide: true })
    return (result.status === 0 && result.stdout.trim()) || undefined
  } catch {
    return undefined
  }
}

export const NO_GITHUB = "sharing needs a GitHub login: run gh auth login (the GitHub CLI), or set GH_TOKEN to a token with the gist scope"

function call(token: string, method: string, route: string, body?: unknown): Promise<Response> {
  return fetch(api() + route, {
    method,
    headers: {
      authorization: "Bearer " + token,
      accept: "application/vnd.github+json",
      "x-github-api-version": "2022-11-28",
      "user-agent": "CodeGoblin",
      ...(body === undefined ? {} : { "content-type": "application/json" }),
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    signal: AbortSignal.timeout(30_000),
  })
}

function failure(status: number, doing: string): string {
  if (status === 401) return "GitHub did not accept the login; run gh auth login again, or set GH_TOKEN"
  // GitHub answers 404, not 403, to a token without the gist scope.
  if (status === 403 || status === 404) return "this GitHub login cannot " + doing + " - it needs the gist scope (gh auth refresh -s gist)"
  if (status === 422) return "GitHub refused the conversation (it may be too large); /export saves it to a file instead"
  return "GitHub answered " + status + " when asked to " + doing
}

/** The login a share would be posted as. Asked before anything is uploaded, and shown. */
export async function githubLogin(token: string): Promise<string> {
  const response = await call(token, "GET", "/user")
  if (!response.ok) throw new Error(response.status === 401 ? failure(401, "") : "GitHub answered " + response.status + " when asked who is signed in")
  const login = ((await response.json().catch(() => ({}))) as { login?: unknown }).login
  if (typeof login !== "string" || !login) throw new Error("GitHub did not say who is signed in")
  return login
}

/**
 * Uploads the conversation as it is now. Shared before, the same gist is brought up to date, so the link people
 * have keeps working; one deleted on GitHub meanwhile is made again, at a new link.
 */
export async function share(session: Session, token: string, login?: string): Promise<Shared> {
  const content = redactSecrets(await sessionMarkdown(session, Date.now()), [token])
  const file = slug(session.title) + ".md"
  const description = "CodeGoblin conversation: " + session.title
  const at = Date.now()
  if (session.share) {
    // A conversation renamed since keeps one file in the gist: the old one is renamed, not added to.
    const files = { [session.share.file || file]: { filename: file, content } }
    const response = await call(token, "PATCH", "/gists/" + encodeURIComponent(session.share.id), { description, files })
    if (response.ok) return { ...session.share, file, at, ...(login ? { login } : {}) }
    if (response.status !== 404) throw new Error(failure(response.status, "update the gist"))
  }
  const response = await call(token, "POST", "/gists", { description, public: false, files: { [file]: { content } } })
  if (!response.ok) throw new Error(failure(response.status, "make gists"))
  const gist = (await response.json().catch(() => ({}))) as { id?: unknown; html_url?: unknown }
  if (typeof gist.id !== "string" || typeof gist.html_url !== "string") throw new Error("GitHub made the gist but did not say where; look on gist.github.com")
  return { id: gist.id, url: gist.html_url, file, at, ...(login ? { login } : {}) }
}

/**
 * Deletes the gist. Already gone counts as done - unless it was shared as another login than the one signed in
 * now, when GitHub cannot tell us and the record is kept so the link is not lost.
 */
export async function unshare(shared: Shared, token: string): Promise<"deleted" | "gone"> {
  const response = await call(token, "DELETE", "/gists/" + encodeURIComponent(shared.id))
  if (response.ok) return "deleted"
  if (response.status !== 404) throw new Error(failure(response.status, "delete the gist"))
  const login = await githubLogin(token)
  if (shared.login && shared.login.toLowerCase() !== login.toLowerCase()) {
    throw new Error("it was shared as " + shared.login + " but GitHub is signed in as " + login + "; sign in as " + shared.login + " to delete it, or delete it at " + shared.url)
  }
  return "gone"
}
