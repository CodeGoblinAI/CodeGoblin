/**
 * Loaded with `bun --preload` by pass-lists-arrive, never by the app: Experiential Labs' public catalog answers
 * from here, CG_SLOW_CATALOG_MS late (default 3000), with one model on a free promotion. The page always loads
 * before the list does, as it does on a person's first run, whatever their network is like.
 */
const real = globalThis.fetch
const late = Number(process.env.CG_SLOW_CATALOG_MS) || 3000

const row = {
  model: {
    slug: "pass-promo", display_name: "Pass Promo", status: "active", context_window: 200000, max_output_tokens: 8000,
    input_modalities: ["text"], output_modalities: ["text"], supported_params: { tools: true },
  },
  default_provider_ids: ["r1"],
  providers: [{ id: "r1", status: "active", routable: true, input_nano_usd_per_million: 8_000_000_000, output_nano_usd_per_million: 40_000_000_000, capabilities: { supports_streaming: true } }],
  promotional_listed: true,
}

globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
  const url = new URL(input instanceof Request ? input.url : String(input))
  if (url.hostname !== "api.experientiallabs.ai" || url.pathname !== "/api/models") return real(input, init)
  await Bun.sleep(late)
  const offset = Number(url.searchParams.get("offset")) || 0
  return Response.json({ models: offset ? [] : [row], total: 1, limit: 100, offset })
}) as typeof fetch
