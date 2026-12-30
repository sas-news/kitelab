/**
 * Where everything stands that one finds on arriving, metres from the middle of either place; the
 * wind blows toward -z. In a wide ring round where one arrives, open in the middle so that several
 * people can stand and talk there; the two boards everybody needs can be pressed from the spot.
 */
export interface Stand { at: readonly [number, number, number]; /** About +y. */ turn: number; size: number }
export const SIGN: Stand = { at: [-2.15, 0, -0.5], turn: 0.7, size: 1 }
export const WORKSHOP: Stand = { at: [2.15, 0, -0.5], turn: -0.7, size: 1 }
export const STUDIO: Stand = { at: [-4.4, 0, 2.3], turn: 1.55, size: 1.12 }
/** The table with the transmitter and the binoculars, right before the board for photographs from the kite: they belong together. */
export const TABLE: Stand = { at: [-3.86, 0, 2.3], turn: STUDIO.turn, size: 1 }
/** Where something on it is that lies so far to the right of its middle, and so far to the front. */
export const onTable = (right: number, front: number): { x: number; z: number } => ({
  x: TABLE.at[0] + right * Math.cos(TABLE.turn) + front * Math.sin(TABLE.turn), z: TABLE.at[2] - right * Math.sin(TABLE.turn) + front * Math.cos(TABLE.turn),
})
/** Where the pinwheels stand. */
export const WHEELS_AT = [-3.1, 1.7] as const
/** What one has done here. */
export const DEED_BOARD: Stand = { at: [-4.6, 0, 5.2], turn: 1.95, size: 1.1 }
/** Where kites are painted, next to where they are made. */
export const EASEL: Stand = { at: [4.4, 0, 2.3], turn: -1.55, size: 1.1 }
/** The photographs, behind whoever arrives. */
export const PHOTOS = [0, 0, 11] as const
