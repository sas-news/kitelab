import type { WorldStorageContextValue } from '@xrift/world-components'

/**
 * The best pictures of whoever has been here, kept by the world itself: they are still there when
 * everybody has gone home. There are so many places on the board; the newest picture takes that of
 * the oldest, and nobody has more than a few, so that only the best are put up.
 */
export interface Photo { /** Counts up over all pictures ever put up. */ seq: number; by: string; name: string; /** When, in milliseconds. */ at: number; /** A small JPEG, in base64. */ thumb: string }

export const PLACES_ON_BOARD = 36, EACH = 3
/** Bytes of a JPEG in one entry of the storage, which takes 100 KB with everything round it; and entries to a picture. */
const PIECE = 72_000, PIECES = 2
export const LARGEST = PIECE * PIECES, SMALL = 14_000
const COUNT = 'photos', MINE = 'photos', meta = (slot: number) => `photo.${slot}`, part = (slot: number, i: number) => `photo.${slot}.${i}`
export const slotOf = (seq: number): number => seq % PLACES_ON_BOARD

const LETTERS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/'
const VALUES = new Uint8Array(128).fill(255)
for (let i = 0; i < 64; i += 1) VALUES[LETTERS.charCodeAt(i)] = i
export function toText(bytes: Uint8Array): string {
  const out: string[] = []
  for (let i = 0; i < bytes.length; i += 3) {
    const left = bytes.length - i, v = bytes[i]! << 16 | (bytes[i + 1] ?? 0) << 8 | (bytes[i + 2] ?? 0)
    out.push(LETTERS[v >> 18]! + LETTERS[v >> 12 & 63]! + (left > 1 ? LETTERS[v >> 6 & 63]! : '=') + (left > 2 ? LETTERS[v & 63]! : '='))
  }
  return out.join('')
}
/** Null for what is not base64, or no JPEG. */
export function toBytes(text: string): Uint8Array<ArrayBuffer> | null {
  const bare = text.replace(/=+$/, ''), bytes = new Uint8Array(Math.floor(bare.length * 3 / 4))
  let held = 0, bits = 0, n = 0
  for (let i = 0; i < bare.length; i += 1) {
    const v = VALUES[bare.charCodeAt(i)] ?? 255
    if (v === 255) return null
    held = (held << 6 | v) & 0xffffff; bits += 6
    if (bits >= 8) { bits -= 8; bytes[n] = held >> bits & 255; n += 1 }
  }
  return bytes
}
const isJpeg = (bytes: Uint8Array | null): bytes is Uint8Array<ArrayBuffer> => bytes !== null && bytes.length > 100 && bytes[0] === 0xff && bytes[1] === 0xd8

/** Anybody who is logged in can write there anything at all; show only what could be a picture. */
export function readPhoto(value: unknown, slot: number): Photo | null {
  if (typeof value !== 'object' || value === null) return null
  const { seq, by, name, at, thumb } = value as Record<string, unknown>
  if (typeof seq !== 'number' || !Number.isSafeInteger(seq) || seq < 0 || slotOf(seq) !== slot) return null
  if (typeof by !== 'string' || typeof name !== 'string' || typeof at !== 'number' || !Number.isFinite(at)) return null
  if (typeof thumb !== 'string' || thumb.length > SMALL * 1.4) return null
  return { seq, by, name: name.slice(0, 40), at, thumb }
}
export const thumbOf = (photo: Photo): Uint8Array<ArrayBuffer> | null => { const bytes = toBytes(photo.thumb); return isJpeg(bytes) ? bytes : null }

type Storage = WorldStorageContextValue

export async function fetchSlot(storage: Storage, slot: number): Promise<Photo | null> {
  return readPhoto(await storage.shared.get(meta(slot)), slot)
}
/** All there are, the newest first; a few at a time, as each is a request of its own. */
export async function fetchPhotos(storage: Storage): Promise<Photo[]> {
  const found: Photo[] = []
  let next = 0
  await Promise.all(Array.from({ length: 6 }, async () => {
    while (next < PLACES_ON_BOARD) { const photo = await fetchSlot(storage, next++); if (photo) found.push(photo) }
  }))
  return found.sort((a, b) => b.seq - a.seq)
}
/** How many have ever been put up: whether there is anything new. */
export const fetchCount = async (storage: Storage): Promise<number> => { const n = await storage.shared.get(COUNT); return typeof n === 'number' ? n : 0 }

/** The picture in full. Null when another has taken its place meanwhile. */
export async function fetchWhole(storage: Storage, { seq }: Photo): Promise<Uint8Array<ArrayBuffer> | null> {
  const pieces = await Promise.all(Array.from({ length: PIECES }, (_, i) => storage.shared.get(part(slotOf(seq), i)))), texts: Uint8Array[] = []
  for (const piece of pieces) {
    const { seq: of, data } = (piece ?? {}) as { seq?: unknown; data?: unknown }
    if (of !== seq || typeof data !== 'string') return null
    const bytes = toBytes(data)
    if (!bytes) return null
    texts.push(bytes)
  }
  const whole = new Uint8Array(texts.reduce((n, b) => n + b.length, 0))
  let n = 0
  for (const b of texts) { whole.set(b, n); n += b.length }
  return isJpeg(whole) ? whole : null
}

/** Down from the board, if it is still there and its owner's. */
export async function takeDown(storage: Storage, seq: number, by: string): Promise<void> {
  const slot = slotOf(seq), there = await fetchSlot(storage, slot)
  if (there?.seq !== seq || there.by !== by) return
  await storage.shared.delete(meta(slot))
  for (let i = 0; i < PIECES; i += 1) await storage.shared.delete(part(slot, i))
}

/** Up on the board, and what of one's own had to make room for it. What it is made of comes first: whoever sees it can also have it in full. */
export async function putUp(storage: Storage, who: { id: string; name: string }, whole: Uint8Array, thumb: Uint8Array, now: number): Promise<{ photo: Photo; gone: number[] }> {
  if (whole.length > LARGEST || thumb.length > SMALL) throw new Error('picture too large')
  const seq = await storage.shared.increment(COUNT, 1), slot = slotOf(seq)
  for (let i = 0; i < PIECES; i += 1) await storage.shared.set(part(slot, i), { seq, data: toText(whole.subarray(i * PIECE, (i + 1) * PIECE)) })
  const photo: Photo = { seq, by: who.id, name: who.name.slice(0, 40), at: now, thumb: toText(thumb) }
  await storage.shared.set(meta(slot), photo)
  const before = await storage.player.get(MINE), mine = [...(Array.isArray(before) ? before.filter((n): n is number => Number.isSafeInteger(n) && n !== seq) : []), seq]
  // Only this many of one's own: the oldest makes room.
  const gone = mine.slice(0, -EACH)
  for (const old of gone) await takeDown(storage, old, who.id)
  await storage.player.set(MINE, mine.slice(-EACH))
  return { photo, gone }
}
