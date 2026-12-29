import type { WorldStorageContextValue } from '@xrift/world-components'

/** Who has kept a kite up longest under each of the hard skies, for as long as the world lasts. */
export type Board = 'hard' | 'wild'
export interface Record5 { id: string; name: string; time: number }
export const PLACES_ON_LIST = 5
/** Nothing worth writing down is shorter. */
export const LEAST = 10
const LONGEST = 6 * 3600

export function readRecords(value: unknown): Record5[] {
  if (!Array.isArray(value)) return []
  return value.flatMap((v) => {
    const { id, name, time } = (v ?? {}) as Record<string, unknown>
    return typeof id === 'string' && typeof name === 'string' && typeof time === 'number' && time >= LEAST && time <= LONGEST ? [{ id, name: name.slice(0, 40), time }] : []
  }).sort((a, b) => b.time - a.time).slice(0, PLACES_ON_LIST)
}
/** With one more flight; null when that changes nothing. Everybody is on it once. */
export function enter(list: readonly Record5[], mine: Record5): Record5[] | null {
  if (!(mine.time >= LEAST) || (list.find((r) => r.id === mine.id)?.time ?? 0) >= mine.time) return null
  const next = [...list.filter((r) => r.id !== mine.id), { ...mine, time: Math.min(LONGEST, Math.round(mine.time)) }].sort((a, b) => b.time - a.time).slice(0, PLACES_ON_LIST)
  return next.some((r) => r.id === mine.id) ? next : null
}
const key = (board: Board) => `record.${board}`
export const fetchRecords = async (storage: WorldStorageContextValue, board: Board): Promise<Record5[]> => readRecords(await storage.shared.get(key(board)))
/** Reads it anew first, as somebody else may have written meanwhile. */
export async function submit(storage: WorldStorageContextValue, board: Board, mine: Record5): Promise<Record5[]> {
  const list = await fetchRecords(storage, board), next = enter(list, mine)
  if (next) await storage.shared.set(key(board), next)
  return next ?? list
}
