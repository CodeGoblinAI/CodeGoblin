/**
 * Model ids a provider has retired, and the id that serves them now.
 *
 * A favourite, a recent pick, an effort choice or an old conversation can name a retired id. It keeps working as
 * the model that replaced it, and the picker lists only the current one, so the same model is never listed twice.
 */
const RETIRED: Record<string, string> = {
  // DeepSeek: the two legacy names are "still accepted, but the corresponding models have been retired"; both are
  // served by deepseek-flash, V4.1 Flash (api-docs.deepseek.com/quick_start/pricing, read 2026-12-16).
  "deepseek/deepseek-v4-flash": "deepseek/deepseek-flash",
  "deepseek/deepseek-v4-flash-vision-exp": "deepseek/deepseek-flash",
}

/** The current id for a "provider/model" or a bare model id; anything not retired comes back as it was. */
export function currentModelId(id: string): string {
  if (Object.hasOwn(RETIRED, id)) return RETIRED[id]!
  if (!id.includes("/")) for (const [old, now] of Object.entries(RETIRED)) if (old.endsWith("/" + id)) return now
  return id
}
