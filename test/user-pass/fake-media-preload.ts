/**
 * Loaded with `bun --preload` by a user pass, never by the app: sends every media provider's requests to the
 * fake in CG_FAKE_MEDIA_URL, path and all, so a pass drives the real generators without a real provider, a
 * real key or a real bill. With no fake set it refuses those hosts outright rather than letting one through.
 */
const MEDIA_HOSTS = new Set([
  "api.tripo3d.ai",
  "api.openai.com",
  "api.x.ai",
  "vidgen.x.ai",
  "dashscope-intl.aliyuncs.com",
  "generativelanguage.googleapis.com",
  "texttospeech.googleapis.com",
  "api.elevenlabs.io",
])
const target = process.env.CG_FAKE_MEDIA_URL
const real = globalThis.fetch

globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
  const url = new URL(input instanceof Request ? input.url : String(input))
  if (!MEDIA_HOSTS.has(url.hostname)) return real(input, init)
  if (!target) throw new Error("fake-media-preload: CG_FAKE_MEDIA_URL is not set, so " + url.hostname + " is refused")
  const fake = new URL(target)
  // The real host travels as a prefix, so one fake answers for all of them.
  const redirected = new URL(fake.origin + "/" + url.hostname + url.pathname + url.search)
  return real(input instanceof Request ? new Request(redirected, input) : redirected, init)
}) as typeof fetch
