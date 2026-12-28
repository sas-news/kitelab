import { type Contact, Rampart } from '@kitelab/kpe'
import { townSolid } from './town/build'
import { BACK, MIDDLE, MERLON, RADIUS, RAIL, SKIRT, THICK, WALL } from './town/plan'

/** Where one can fly: the hollow, and a walled town that is reached through a gate. */
export type PlaceId = 'field' | 'town'
export interface Place {
  id: PlaceId
  /** All of it is laid out round this point, in the space of the kites. */
  x: number
  /** Line on the spool that one is given at the least. */
  line: number
}

/**
 * Side by side in one space: whoever is in the one goes on flying while others are in the other,
 * and the same wind blows over both. Clear of each other, but no further: XRift does not pass on
 * where a player is when that is too far from the middle, and to the others they stay standing at
 * the gate (seen with 2600 m). So nobody may get beyond 1000 m; see `InPlace` for what is drawn.
 */
export const PLACES: Readonly<Record<PlaceId, Place>> = {
  field: { id: 'field', x: 0, line: 0 },
  town: { id: 'town', x: 700, line: 220 },
}
export const PLACE_LIST: readonly Place[] = [PLACES.field, PLACES.town]
export const placeAt = (x: number): Place => (x > PLACES.town.x / 2 ? PLACES.town : PLACES.field)

/** Whether a point sticks in one of the buildings, and the way out. */
export const buildings = (x: number, y: number, z: number, out: Contact): boolean => placeAt(x) === PLACES.town && townSolid(x - PLACES.town.x, y, z, out)
export const rampart = new Rampart({ x: PLACES.town.x, z: MIDDLE, radius: RADIUS, back: BACK, height: WALL, rail: RAIL + MERLON, skirt: SKIRT, thickness: THICK })
