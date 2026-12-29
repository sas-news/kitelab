/**
 * Where everything stands that one finds on arriving, metres from the middle of either place; the
 * wind blows toward -z. In a wide ring round where one arrives, open in the middle so that several
 * people can stand and talk there; the two boards everybody needs can be pressed from the spot.
 */
export interface Stand { at: readonly [number, number, number]; /** About +y. */ turn: number; size: number }
export const SIGN: Stand = { at: [-2.15, 0, -0.5], turn: 0.7, size: 1 }
export const WORKSHOP: Stand = { at: [2.15, 0, -0.5], turn: -0.7, size: 1 }
export const STUDIO: Stand = { at: [4.4, 0, 2.3], turn: -1.55, size: 1.12 }
/** The table with the transmitter and the binoculars. */
export const TABLE: Stand = { at: [-3.1, 0, 1.7], turn: Math.PI / 2 - 0.1, size: 1 }
/** What one has done here. */
export const DEED_BOARD: Stand = { at: [-4.6, 0, 5.2], turn: 1.95, size: 1.1 }
/** Kite fighting, and who has flown longest. */
export const ARENA: Stand = { at: [4.6, 0, 5.8], turn: -1.95, size: 1.1 }
/** Where kites are painted. */
export const EASEL: Stand = { at: [-3.4, 0, 9.2], turn: 2.5, size: 1.1 }
/** The photographs, behind whoever arrives. */
export const PHOTOS = [0, 0, 14.5] as const
