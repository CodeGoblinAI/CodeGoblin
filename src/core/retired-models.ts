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
  // Xiaomi answers "Unsupported model" to every V2.5 and V2 id (tried 2026-12-24). Each goes to the V2.6 model at the
  // same price; V2.5 Pro Ultraspeed is left out, because the V2.6 one costs three times as much.
  "xiaomi/mimo-v2.5-pro": "xiaomi/mimo-v2.6-pro",
  "xiaomi/mimo-v2.5": "xiaomi/mimo-v2.6-flash",
  "xiaomi/mimo-v2-pro": "xiaomi/mimo-v2.6-pro",
  "xiaomi/mimo-v2-flash": "xiaomi/mimo-v2.6-flash",
  "xiaomi/mimo-v2-omni": "xiaomi/mimo-v2.6-flash",
}

/** The current id for a "provider/model" or a bare model id; anything not retired comes back as it was. */
export function currentModelId(id: string): string {
  if (Object.hasOwn(RETIRED, id)) return RETIRED[id]!
  if (!id.includes("/")) for (const [old, now] of Object.entries(RETIRED)) if (old.endsWith("/" + id)) return now
  return id
}
