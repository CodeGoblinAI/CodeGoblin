import fs from "node:fs"
import path from "node:path"
import { Global } from "../platform/paths"
import type { Model } from "./providers"

/**
 * The models Refuseless serves, from its public catalog (api.refuseless.com/v1/models).
 *
 * Ported from the fork (#139). The built-in list below is that catalog as of
 * 2026-12-16 and is what shows when the catalog cannot be read - it needs a
 * key - so the provider works either way; a successful read replaces it and is
 * kept on disk.
 *
 * The effort levels are each route's own: some take low/high/max only, some
 * medium and xhigh as well, and the DeepSeek routes add "off". The catalog has
 * no names, so they are kept here; an id kept by Refuseless can move to a new
 * snapshot (deepseek-v4.1-flash-abliterated went from 1017 to 1214 on
 * 2026-12-14, per its model page), and the name moves with it.
 */
const CATALOG = "https://api.refuseless.com/v1/models"
const cacheFile = () => path.join(Global.Path.state, "refuseless-models.json")

const NAMES: Record<string, string> = {
  "deepseek-v4.1-flash-abliterated": "DeepSeek V4.1 Flash 1214 Abliterated",
  "deepseek-v4.1-flash-abliterated-fast": "DeepSeek V4.1 Flash 1214 Abliterated Fast",
  "deepseek-v4.1-flash-1214": "DeepSeek V4.1 Flash 1214",
  "deepseek-v4.1-flash-fast": "DeepSeek V4.1 Flash 1017",
  "glm-5.4-abliterated": "GLM 5.4 Abliterated",
  "glm-5.3-abliterated": "GLM 5.3 Abliterated",
  "glm-5.3-flash-abliterated": "GLM 5.3 Flash Abliterated",
  "kimi-k3.1-pro-abliterated": "Kimi K3.1 Pro Abliterated",
  "kimi-k3.1-pro": "Kimi K3.1 Pro",
  "kimi-3.1-pro-fast": "Kimi K3.1 Pro Fast",
  "qwen4-35b-abliterated": "Qwen4 35B Abliterated",
  "qwen4-35b": "Qwen4 35B",
  "minimax-m3.1-flash": "MiniMax M3.1 Flash",
  "ergo-1.0": "Ergo 1.0",
}

type Row = {
  id?: unknown; context_length?: unknown; vision?: unknown; reasoning_efforts?: unknown; reasoning_default?: unknown
  pricing?: { currency?: unknown; input_per_m?: unknown; output_per_m?: unknown; cached_input_per_m?: unknown }
}
const rate = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value) && value >= 0

/** Catalog rows as models. A row without an id, a context size or a USD price is left out rather than guessed at. */
export function refuselessModels(rows: readonly unknown[]): Model[] {
  return rows.flatMap((raw): Model[] => {
    const row = (raw ?? {}) as Row
    if (typeof row.id !== "string" || !/^[A-Za-z0-9._:/-]{1,160}$/.test(row.id)) return []
    if (typeof row.context_length !== "number" || !(row.context_length > 0)) return []
    const pricing = row.pricing
    if (!pricing || pricing.currency !== "USD" || !rate(pricing.input_per_m) || !rate(pricing.output_per_m)) return []
    // "off" is the catalog's word and is sent as it is; a model whose only level is "off" does not reason.
    const efforts = Array.isArray(row.reasoning_efforts) ? row.reasoning_efforts.filter((level): level is string => typeof level === "string" && /^[a-z]{1,12}$/.test(level)) : []
    const reasoning = efforts.some((level) => level !== "off")
    return [{
      id: row.id,
      label: NAMES[row.id] ?? row.id,
      contextWindow: row.context_length,
      price: { input: pricing.input_per_m, output: pricing.output_per_m, ...(rate(pricing.cached_input_per_m) ? { cacheRead: pricing.cached_input_per_m } : {}) },
      ...(reasoning ? { reasoning: true, efforts, ...(typeof row.reasoning_default === "string" && efforts.includes(row.reasoning_default) ? { defaultEffort: row.reasoning_default } : {}) } : {}),
      ...(row.vision === true ? { capabilities: { input: { text: true, image: true } } } : {}),
    }]
  }).sort((a, b) => a.id.localeCompare(b.id))
}

const THREE = ["low", "high", "max"]
const FOUR = ["off", "low", "high", "max"]
const FIVE = ["low", "medium", "high", "xhigh", "max"]
const SIX = ["off", ...FIVE]
const row = (id: string, vision: boolean, reasoning_efforts: string[], input_per_m: number, cached_input_per_m: number, output_per_m: number) =>
  ({ id, vision, context_length: 1_048_576, reasoning_efforts, reasoning_default: "low", pricing: { currency: "USD", input_per_m, cached_input_per_m, output_per_m } })
/**
 * The catalog on 2026-12-25: id, vision, effort levels, then input, cached input and output per million tokens.
 * These are the regular prices. The two 1214 models were discounted that day with no end date given; the live
 * catalog, read with a key, has the price of the moment.
 */
export const REFUSELESS_BUILT_IN: Model[] = refuselessModels([
  row("deepseek-v4.1-flash-abliterated", true, SIX, 0.11, 0.019, 0.38),
  row("deepseek-v4.1-flash-abliterated-fast", true, SIX, 0.12, 0.025, 0.45),
  row("deepseek-v4.1-flash-1214", true, SIX, 0.04, 0.003, 0.12),
  row("deepseek-v4.1-flash-fast", true, FOUR, 0.014, 0.002, 0.09),
  row("glm-5.4-abliterated", true, THREE, 1.2, 0.16, 2.2),
  row("glm-5.3-abliterated", false, FIVE, 1, 0.15, 2),
  row("glm-5.3-flash-abliterated", true, FIVE, 0.12, 0.025, 0.5),
  row("kimi-k3.1-pro-abliterated", true, THREE, 1.4, 0.14, 2.8),
  row("kimi-k3.1-pro", true, FIVE, 0.25, 0.15, 2.5),
  row("kimi-3.1-pro-fast", true, THREE, 1, 0.15, 4.5),
  row("qwen4-35b-abliterated", true, SIX, 0.05, 0.0075, 0.16),
  row("minimax-m3.1-flash", true, THREE, 0.02, 0.002, 0.08),
  row("ergo-1.0", true, SIX, 1, 0.04, 3),
])

/** The last catalog read, or the built-in list. */
export function cachedRefuselessModels(): Model[] {
  try {
    const saved = JSON.parse(fs.readFileSync(cacheFile(), "utf8")) as { rows?: unknown[] }
    const models = Array.isArray(saved.rows) ? refuselessModels(saved.rows) : []
    if (models.length) return models
  } catch {}
  return REFUSELESS_BUILT_IN
}

/**
 * The catalog, with its prices. It was public; on 2026-11-16 it answered 403 without a key, so every refresh
 * failed quietly and the prices shown were the ones built in two days earlier. The key is sent when there is
 * one - to this one address, and never along a redirect - and without one the built-in list stands.
 */
export async function fetchRefuselessModels(fetcher: typeof fetch = fetch, key?: string): Promise<Model[]> {
  const response = await fetcher(CATALOG, { signal: AbortSignal.timeout(15_000), redirect: "error", ...(key ? { headers: { authorization: "Bearer " + key } } : {}) })
  if (!response.ok) throw new Error("Refuseless catalog returned HTTP " + response.status)
  const page = await response.json() as { object?: string; data?: unknown[] }
  if (page.object !== "list" || !Array.isArray(page.data)) throw new Error("Refuseless catalog returned an unexpected page")
  const models = refuselessModels(page.data)
  if (!models.length) throw new Error("Refuseless catalog listed no priced models")
  try {
    fs.mkdirSync(path.dirname(cacheFile()), { recursive: true })
    // The rows are kept, not the models, so a later version reads them with its own rules.
    fs.writeFileSync(cacheFile(), JSON.stringify({ checkedAt: Date.now(), rows: page.data }))
  } catch {}
  return models
}
