import fs from "node:fs"

/**
 * What a model's context costs in memory, from the model file's own header.
 *
 * The weights are only part of it: an 8B model is a 4.7 GB file, and its 16,384 tokens of context are another 2.3 GB.
 * Counting the file alone let one load beside other work that had room for the file: it wrote 0.6 tokens a second and
 * took the whole computer down to 10 MB of free memory.
 */
const SIZES: Record<number, number> = { 0: 1, 1: 1, 2: 2, 3: 2, 4: 4, 5: 4, 6: 4, 7: 1, 10: 8, 11: 8, 12: 8 }
const STRING = 8, ARRAY = 9
/** Enough for a model's own settings, which come before its vocabulary. */
const HEAD = 1024 * 1024

type Value = number | string | number[]

/** The settings at the start of a GGUF file, as far as the first megabyte goes; undefined if it is not one. */
export function ggufSettings(file: string): Map<string, Value> | undefined {
  let bytes: Buffer
  try {
    const fd = fs.openSync(file, "r")
    try {
      const head = Buffer.alloc(Math.min(HEAD, fs.fstatSync(fd).size))
      bytes = head.subarray(0, fs.readSync(fd, head, 0, head.length, 0))
    } finally { fs.closeSync(fd) }
  } catch { return undefined }
  if (bytes.length < 24 || bytes.toString("latin1", 0, 4) !== "GGUF") return undefined
  const found = new Map<string, Value>()
  let at = 24
  const u64 = () => { const value = Number(bytes.readBigUInt64LE(at)); at += 8; return value }
  const text = () => { const length = u64(); if (length > bytes.length - at) throw new RangeError("past the end"); const value = bytes.toString("utf8", at, at + length); at += length; return value }
  const number = (type: number): number => {
    const from = at
    at += SIZES[type]!
    switch (type) {
      case 0: case 7: return bytes.readUInt8(from)
      case 1: return bytes.readInt8(from)
      case 2: return bytes.readUInt16LE(from)
      case 3: return bytes.readInt16LE(from)
      case 4: return bytes.readUInt32LE(from)
      case 5: return bytes.readInt32LE(from)
      case 6: return bytes.readFloatLE(from)
      case 10: return Number(bytes.readBigUInt64LE(from))
      case 11: return Number(bytes.readBigInt64LE(from))
      default: return bytes.readDoubleLE(from)
    }
  }
  try {
    for (let left = Number(bytes.readBigUInt64LE(16)); left > 0; left--) {
      const key = text()
      const type = bytes.readUInt32LE(at); at += 4
      if (type === STRING) found.set(key, text())
      else if (type === ARRAY) {
        const of = bytes.readUInt32LE(at); at += 4
        const length = u64()
        // Only per-layer numbers are wanted; a vocabulary is stepped over, or ends the reading.
        if (of === STRING) for (let i = 0; i < length; i++) text()
        else if (!SIZES[of]) return found
        else if (length <= 1024) found.set(key, Array.from({ length }, () => number(of)))
        else at += length * SIZES[of]!
      } else if (SIZES[type]) found.set(key, number(type))
      else return found
    }
  } catch { /* the end of what was read: what came before it stands */ }
  return found
}

/**
 * Bytes a model's context takes at this length (`each` bytes a number: 2, or less where it is kept compressed).
 * Undefined where it cannot be worked out this simply - a sliding window, a recurrent model, compressed attention -
 * and only the weights can then be counted.
 */
export function contextBytes(settings: Map<string, Value> | undefined, context: number, each = 2): number | undefined {
  const arch = settings?.get("general.architecture")
  if (!settings || typeof arch !== "string") return undefined
  const of = (name: string) => { const value = settings.get(arch + "." + name); return typeof value === "number" ? value : undefined }
  const keys = [...settings.keys()]
  if (keys.some((key) => /\.ssm\.|sliding_window|kv_lora_rank|key_length_mla|recurrent|\.wkv\.|shared_kv_layers/.test(key))) return undefined
  const layers = of("block_count"), heads = of("attention.head_count"), width = of("embedding_length")
  if (!layers || !width) return undefined
  const perHead = heads ? width / heads : undefined
  const key = of("attention.key_length") ?? perHead, value = of("attention.value_length") ?? perHead
  const given = settings.get(arch + ".attention.head_count_kv")
  const kvHeads = Array.isArray(given) ? given.reduce((sum, each) => sum + each, 0) : (typeof given === "number" ? given : heads ?? 0) * layers
  if (!key || !value || !kvHeads) return undefined
  return Math.round(kvHeads * (key + value) * context * each)
}
