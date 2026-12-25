import type { Message } from "./agent"

/**
 * Keeping a conversation inside the model's context window.
 *
 * Messages accumulate: a tool that reads a large file can add thousands of
 * tokens in one turn. Without this a long session eventually fails with a
 * provider error, which is a bad way to learn about a limit.
 *
 * Token counts here are estimates. Real tokenisation differs per model and is
 * not worth a dependency for a threshold decision - but the estimate is
 * deliberately conservative, so compaction happens slightly early rather than
 * slightly late.
 */

/** Roughly four characters per token for English and code. */
export function estimateTokens(text: string): number {
  return Math.ceil(text.length / 4)
}

export function messageTokens(message: Message): number {
  let total = estimateTokens(message.content ?? "")
  for (const call of message.tool_calls ?? []) {
    total += estimateTokens(call.function.name + call.function.arguments)
  }
  // Per-message overhead for role and framing.
  return total + 4
}

export function conversationTokens(messages: Message[]): number {
  return messages.reduce((sum, message) => sum + messageTokens(message), 0)
}

export type Usage = { used: number; limit: number; percent: number }

export function usage(messages: Message[], contextWindow: number): Usage {
  const used = conversationTokens(messages)
  // A generation model has no window to fill. Dividing by zero read as 100%,
  // which said the conversation was full when there was no conversation.
  const percent = contextWindow > 0 ? Math.min(100, Math.round((used / contextWindow) * 100)) : 0
  return { used, limit: contextWindow, percent }
}

export function formatContext(context: Usage): string {
  return context.limit > 0 ? "~" + context.used.toLocaleString() + " / " + context.limit.toLocaleString() + " (" + context.percent + "%)" : "~" + context.used.toLocaleString() + " tokens; window unavailable"
}

/**
 * US dollars per million tokens.
 *
 * `cacheRead` is what input costs when the provider served it from its prompt
 * cache - a tenth to a fiftieth of the full price, and in a long conversation
 * most of the input. Without it every cached token is counted at full price.
 * `peak` is for a provider that charges more at set hours (DeepSeek doubles
 * its prices for part of each weekday): the price is multiplied by `times`
 * inside any of the UTC hour ranges, Monday to Friday.
 * `long` is for a provider that charges more once a prompt passes a size (OpenAI over 272K tokens, xAI over
 * 200K: double the input, and more for the output). The whole request is then at the long prices.
 */
export type Price = { input: number; output: number; cacheRead?: number; long?: { over: number; input: number; output: number; cacheRead?: number }; peak?: { times: number; hoursUtc: [number, number][] } }

/** What a turn used, as the provider reported it. `cached` is the part of `input` read from the provider's cache. */
export type Spend = { input: number; output: number; cached?: number; dollars?: number; unpriced?: boolean }

/**
 * The usage block of an OpenAI-style response, with the cached part of the
 * prompt wherever this provider puts it: OpenAI, Z.ai and most others under
 * prompt_tokens_details.cached_tokens, DeepSeek as prompt_cache_hit_tokens,
 * Moonshot as a bare cached_tokens. All of them count it inside prompt_tokens.
 */
export function readUsage(raw: unknown, reportsCost = false): { input: number; output: number; cached?: number; dollars?: number } | undefined {
  if (!raw || typeof raw !== "object") return undefined
  const used = raw as Record<string, unknown>
  const count = (value: unknown) => (typeof value === "number" && Number.isFinite(value) && value > 0 ? value : 0)
  const input = count(used.prompt_tokens), output = count(used.completion_tokens)
  if (!input && !output) return undefined
  const details = used.prompt_tokens_details as Record<string, unknown> | undefined
  const cached = Math.min(input, count(details?.cached_tokens) || count(used.prompt_cache_hit_tokens) || count(used.cached_tokens))
  // A provider that bills through its own router says what the request cost.
  // That is the bill; a price table is a guess at it. Only read from providers
  // known to report dollars here (Provider.reportsCost) - the field's unit is
  // not a standard.
  const cost = reportsCost && typeof used.cost === "number" && Number.isFinite(used.cost) && used.cost >= 0 ? used.cost : undefined
  return { input, output, ...(cached ? { cached } : {}), ...(cost !== undefined ? { dollars: cost } : {}) }
}

export type StreamUsage = { input: number; output: number; cached?: number; dollars?: number }

/**
 * What one usage report adds to what has already been counted of the same streamed answer.
 *
 * Most providers report usage once, on the last chunk. Some send it on every chunk as a running total - the
 * prompt's tokens each time, the output's so far. Adding those up counted one answer's prompt once per chunk:
 * a real turn on such a route showed $0.64 spent when the bill was a few cents, and stopped at the spending
 * checkpoint for money that had not been spent. So within one answer a report replaces the one before it,
 * and only the difference is counted. Returns nothing when a report adds nothing.
 *
 * These are token counts. What the difference costs is not the price of these tokens alone - a later report
 * can move part of the prompt from "sent" to "served from cache", which makes the answer cheaper - so the
 * caller prices the whole answer so far and takes the difference of that (see runAgent).
 */
export function usageSince(now: StreamUsage, before: StreamUsage | undefined): StreamUsage | undefined {
  if (!before) return now
  const more = (a: number | undefined, b: number | undefined) => Math.max(0, (a ?? 0) - (b ?? 0))
  const input = more(now.input, before.input), output = more(now.output, before.output), cached = more(now.cached, before.cached)
  const dollars = now.dollars === undefined ? undefined : more(now.dollars, before.dollars)
  if (!input && !output && !cached && !dollars) return undefined
  return { input, output, ...(cached ? { cached } : {}), ...(dollars !== undefined ? { dollars } : {}) }
}

/** What a reported turn cost: the provider's own figure when it gave one, else the price table's. */
export function costOf(event: { input: number; output: number; cached?: number; dollars?: number }, price?: Price, now: Date = new Date()): number | undefined {
  return event.dollars ?? priceOf(event, price, now)
}

/** Whether a price with peak hours is in one of them now. */
export function atPeak(price: Price | undefined, now: Date = new Date()): boolean {
  if (!price?.peak) return false
  const day = now.getUTCDay()
  if (day === 0 || day === 6) return false
  const hour = now.getUTCHours() + now.getUTCMinutes() / 60
  return price.peak.hoursUtc.some(([from, to]) => hour >= from && hour < to)
}

/**
 * Add up a turn.
 *
 * Providers report usage on the last chunk of the stream and we were
 * throwing it away, so the app could not say what a session had cost -
 * which is the one number people actually want from a tool that spends
 * money on their behalf.
 */
export function addSpend(total: Spend, next: Spend): Spend {
  return {
    input: total.input + next.input,
    output: total.output + next.output,
    ...((total.cached ?? 0) + (next.cached ?? 0) > 0 ? { cached: (total.cached ?? 0) + (next.cached ?? 0) } : {}),
    ...((total.unpriced || next.unpriced || (next.dollars === undefined && next.input + next.output > 0) || (total.dollars === undefined && total.input + total.output > 0)) ? { unpriced: true } : {}),
    dollars:
      total.dollars === undefined && next.dollars === undefined
        ? undefined
        : (total.dollars ?? 0) + (next.dollars ?? 0),
  }
}

export function priceOf(
  usage: { input: number; output: number; cached?: number },
  price?: Price,
  now: Date = new Date(),
): number | undefined {
  if (!price) return undefined
  const cached = Math.min(usage.input, Math.max(0, usage.cached ?? 0))
  const rates = price.long && usage.input > price.long.over ? price.long : price
  // A cache price nobody has published is the full price: over, never under.
  const dollars = ((usage.input - cached) * rates.input + cached * (rates.cacheRead ?? rates.input) + usage.output * rates.output) / 1_000_000
  return atPeak(price, now) ? dollars * price.peak!.times : dollars
}

/** "12,345 in (9,000 cached)" - how much of the prompt the provider already had. */
export function formatInput(spend: { input: number; cached?: number }): string {
  return spend.input.toLocaleString() + (spend.cached ? " (" + spend.cached.toLocaleString() + " cached)" : "")
}

/** Cents to four places while it is pennies, then two. Never bare zero. */
export function formatSpend(spend: Spend): string {
  if (spend.dollars === undefined) return `${(spend.input + spend.output).toLocaleString()} tok`
  if (spend.dollars === 0) return spend.unpriced ? "$0 + unpriced usage" : "$0"
  // Built from a char code: a dollar sign next to a template placeholder has
  // been eaten by tooling here more than once, and it fails silently.
  const DOLLAR = String.fromCharCode(36)
  return DOLLAR + (spend.dollars < 0.01 ? spend.dollars.toFixed(4) : spend.dollars.toFixed(2)) + (spend.unpriced ? " + unpriced usage" : "")
}

/** Compact once the conversation passes this share of the window. */
export const COMPACT_AT = 0.75

/** Keep roughly this share of the window as verbatim recent history. */
const PRESERVE_RECENT = 0.25

export function shouldCompact(messages: Message[], contextWindow: number): boolean {
  return Number.isFinite(contextWindow) && contextWindow > 0 && conversationTokens(messages) > contextWindow * COMPACT_AT
}

/**
 * Split a conversation into the part to summarise and the part to keep.
 *
 * The system prompt always survives, and the split never lands between an
 * assistant message carrying tool_calls and the tool results answering them -
 * providers reject a tool result whose call is missing.
 */
export function planCompaction(messages: Message[], contextWindow: number) {
  const system = messages.filter((message) => message.role === "system")
  const rest = messages.filter((message) => message.role !== "system")
  // An unknown window is not a zero-token retention budget. Leave history intact.
  if (!Number.isFinite(contextWindow) || contextWindow <= 0) return { system, summarise: [], keep: rest }

  const budget = contextWindow * PRESERVE_RECENT
  let kept = 0
  let index = rest.length

  while (index > 0) {
    const next = messageTokens(rest[index - 1]!)
    if (kept + next > budget && rest.length - index >= 2) break
    kept += next
    index--
  }

  // Walk forward off any orphaned tool results.
  while (index < rest.length && rest[index]!.role === "tool") index++

  return { system, summarise: rest.slice(0, index), keep: rest.slice(index) }
}

/** Share of the window the summary request itself may use; the rest is prompt and answer. */
const SUMMARY_INPUT = 0.5

/**
 * What a summary request can actually carry.
 *
 * A long or imported conversation can be many times the window, and sending
 * all of it to be summarised fails the same way the turn would have. The most
 * recent messages that fit are kept, plus an earlier summary when there is
 * one, since that already stands for everything before it. Whatever does not
 * fit is still in the session archive and the export - it is only left out
 * of what the model is asked to condense.
 */
export function boundSummaryInput(messages: Message[], contextWindow: number): { messages: Message[]; omitted: number } {
  if (!Number.isFinite(contextWindow) || contextWindow <= 0) return { messages, omitted: 0 }
  const budget = contextWindow * SUMMARY_INPUT
  const earlier = messages[0]?.role === "user" && messages[0].content.startsWith("Summary of earlier conversation:") ? messages[0] : undefined
  let used = earlier ? messageTokens(earlier) : 0
  let start = messages.length
  while (start > (earlier ? 1 : 0)) {
    const next = messageTokens(messages[start - 1]!)
    if (used + next > budget) break
    used += next
    start--
  }
  // A tool result whose call was cut off is rejected by providers.
  while (start < messages.length && messages[start]!.role === "tool") start++
  const tail = messages.slice(start)
  const omitted = start - (earlier ? 1 : 0)
  if (!omitted) return { messages, omitted: 0 }
  const note: Message = {
    role: "user",
    content: "(" + omitted + " earlier messages are kept in the saved transcript but were too long to include here.)",
  }
  return { messages: [...(earlier ? [earlier] : []), note, ...tail], omitted }
}

export const SUMMARY_PROMPT =
  "Summarise the conversation so far for your own future reference. Keep decisions made, " +
  "files touched, what worked and what did not, and anything still outstanding. " +
  "Be specific about names and paths. Do not mention that this is a summary."

/** Builds the replacement history once a summary has been generated. */
export function applyCompaction(
  system: Message[],
  summary: string,
  keep: Message[],
): Message[] {
  return [
    ...system,
    { role: "user", content: "Summary of earlier conversation:" + String.fromCharCode(10) + summary },
    ...keep,
  ]
}
