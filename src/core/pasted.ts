import fs from "node:fs/promises"
import path from "node:path"
import { Global } from "../platform/paths"
import type { Attachment } from "./agent"

/**
 * A pasted picture, also kept as a file.
 *
 * A screenshot pasted into the prompt box reached the model only as the picture itself, under a name like
 * "clipboard-mwpy2sf7.png" that was no file anywhere. A model asked to crop it, zoom into it or read small text
 * with a tool searched the whole home folder for that name, twice, and gave up. So it is saved, and the model is
 * told where.
 *
 * Kept a fortnight, in the app's own state folder, one folder per day.
 */
const KEEP_DAYS = 14
const root = () => path.join(Global.Path.state, "pasted")

const EXTENSIONS: Record<string, string> = { "image/png": ".png", "image/jpeg": ".jpg", "image/gif": ".gif", "image/webp": ".webp", "image/bmp": ".bmp" }

export async function keepPasted(image: Attachment): Promise<Attachment> {
  if (image.path) return image
  const match = /^data:(image\/[a-z0-9.+-]+);base64,(.*)$/is.exec(image.dataUrl)
  if (!match) return image
  try {
    const day = new Date().toISOString().slice(0, 10)
    const folder = path.join(root(), day)
    await fs.mkdir(folder, { recursive: true })
    const extension = EXTENSIONS[match[1]!.toLowerCase()] ?? ".png"
    const stem = path.basename(image.name, path.extname(image.name)).replace(/[^\w.-]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 80) || "pasted"
    let file = path.join(folder, stem + extension)
    for (let n = 2; await exists(file); n++) file = path.join(folder, `${stem}-${n}${extension}`)
    await fs.writeFile(file, Buffer.from(match[2]!, "base64"))
    void prune()
    return { ...image, path: file }
  } catch {
    // Not saved, the picture still goes: the file was a convenience.
    return image
  }
}

const exists = (file: string) => fs.access(file).then(() => true, () => false)

/** Day folders past the fortnight go. Only this folder's own dated folders are touched. */
async function prune() {
  try {
    const cutoff = Date.now() - KEEP_DAYS * 86_400_000
    for (const name of await fs.readdir(root())) {
      const when = /^\d{4}-\d{2}-\d{2}$/.test(name) ? Date.parse(name + "T00:00:00Z") : NaN
      if (Number.isFinite(when) && when < cutoff) await fs.rm(path.join(root(), name), { recursive: true, force: true })
    }
  } catch {}
}
