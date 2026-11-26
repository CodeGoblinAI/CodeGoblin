import * as memory from "./memory"
import type { Tool } from "./tools"

/**
 * The model's own way into memory: what the person tells it that is worth keeping, saved so the next
 * conversation starts knowing it. The same store /memory and Settings > Memory show, so whatever the model
 * saves can be read and forgotten there; and only offered while Settings > Memory says the model may.
 *
 * What is saved is given back to the model on every later turn (core/memory.ts folds it into the prompt), so
 * the store's own check refuses text that would read as instructions, and secrets are kept out by the
 * description and by that check.
 */
export const MEMORY_TOOL: Tool = {
  name: "memory",
  description:
    "Save, look up or forget durable notes that carry over to later conversations. Use add when the user states " +
    "a lasting preference, fact, decision or project convention, or asks you to remember something; keep each " +
    "note one short sentence. scope project (default) applies to this project, user to every project. Do not " +
    "save secrets, passwords, keys or anything the user did not mean to keep. Saved notes are already given to " +
    "you at the start of each turn, so list and search are only for checking.",
  parameters: {
    type: "object",
    properties: {
      action: { type: "string", enum: ["add", "list", "search", "forget"] },
      content: { type: "string", description: "The note, for add." },
      scope: { type: "string", enum: ["project", "user"], description: "For add and list. add defaults to project." },
      query: { type: "string", description: "Words to look for, for search." },
      id: { type: "string", description: "The note to forget, as list or search shows it." },
    },
    required: ["action"],
  },
  run: async (args: { action?: string; content?: string; scope?: string; query?: string; id?: string }, root: string) => {
    const scope = args.scope === "user" ? "user" : args.scope === "project" ? "project" : undefined
    const line = (entry: memory.MemoryEntry) => `${entry.id} (${entry.scope === "user" ? "every project" : "this project"}): ${entry.content}`
    const visible = () => memory.list({ project: root, ...(scope ? { scope } : {}) })
    try {
      switch (args.action) {
        case "add": {
          if (!args.content?.trim()) return "error: add needs content"
          const entry = await memory.add({ scope: scope ?? "project", content: args.content, project: root })
          return `Remembered ${entry.scope === "user" ? "for every project" : "for this project"}: ${entry.content} (${entry.id}). The user can see and forget it in Settings > Memory.`
        }
        case "list": {
          const entries = (await visible()).filter((entry) => entry.scope !== "session")
          return entries.length ? entries.map(line).join("\n") : "No memories saved yet."
        }
        case "search": {
          const words = (args.query ?? "").toLowerCase().split(/\s+/).filter(Boolean)
          if (!words.length) return "error: search needs a query"
          const found = (await visible()).filter((entry) => words.every((word) => entry.content.toLowerCase().includes(word)))
          return found.length ? found.map(line).join("\n") : "No memory matches that."
        }
        case "forget": {
          if (!args.id?.trim()) return "error: forget needs the id that list or search shows"
          return (await memory.remove(args.id.trim())) ? `Forgot ${args.id.trim()}.` : `No memory with id ${args.id.trim()}.`
        }
        default:
          return "error: action is add, list, search or forget"
      }
    } catch (error) {
      return "error: " + (error instanceof Error ? error.message : String(error))
    }
  },
}
