/**
 * The walled town, as numbers only: where everything stands, how high it is, and what throws a
 * shadow where. x is east, z is south, metres, from the middle of the market square; the wall in
 * front of the player is to the north, downwind.
 */
import { random } from '../land'

export const WALL = 50, THICK = 12
/** The town lies in a round bay of the wall: its middle, how far to the inner face, and how far beyond the middle the long wall runs across. */
export const MIDDLE = 160, RADIUS = 260, BACK = 180
/** The inner face of the long wall. */
export const REAR = MIDDLE + BACK
/** The canal, in the unwarped plan: its middle, and half its width. */
export const CANAL = -50, CANAL_HALF = 4, WATER = -1.7
export const BRIDGES = [0, 96, -96, 180, -180] as const
export const SQUARE = { x: 27, from: -30, to: 28 } as const
export const CHURCH = { x: 50, z: 8, wide: 14, long: 30, tower: 46 } as const

const smooth = (a: number, b: number, v: number) => { const t = Math.min(1, Math.max(0, (v - a) / (b - a))); return t * t * (3 - 2 * t) }
/** Nobody has ever laid out an old town with a ruler; but the square and the street to the gate are straight. */
export function warp(u: number, v: number): [number, number] {
  const a = smooth(28, 110, Math.abs(u))
  return [u + a * 8 * Math.sin(v / 58 + u / 150), v + a * (13 * Math.sin(u / 74 + 0.6) + 5 * Math.sin(u / 31 + v / 90))]
}
/** Metres from the inner face of the wall, positive inside. */
export const inside = (x: number, z: number): number => Math.min(RADIUS - Math.hypot(x, z - MIDDLE), REAR - z)

export type HouseKind = 0 | 1 | 2 | 3
/** Width, depth, height of the eaves and of the ridge, and whether the gable looks to the street. */
export const HOUSES: readonly { wide: number; deep: number; eaves: number; ridge: number; gable: boolean }[] = [
  { wide: 9, deep: 9.4, eaves: 6.1, ridge: 11.4, gable: false },
  { wide: 7, deep: 9.8, eaves: 8.7, ridge: 14.6, gable: true },
  { wide: 10.5, deep: 10, eaves: 8.9, ridge: 15.4, gable: false },
  { wide: 8, deep: 8.6, eaves: 3.7, ridge: 9.2, gable: false },
]
export interface House { x: number; z: number; /** The front looks this way: radians about +y from +z. */ turn: number; kind: HouseKind; /** Along the street, against the usual width. */ stretch: number; tall: number; tint: number }
export interface Post { x: number; z: number; turn: number; size: number }
/** Straight stretches of house fronts, for walking into. */
export interface Block { x: number; z: number; turn: number; wide: number; deep: number; high: number }
export interface Plan { houses: House[]; trees: Post[]; lamps: Post[]; stalls: Post[]; barrels: Post[]; blocks: Block[] }

export function createPlan(): Plan {
  const next = random(845), houses: House[] = [], trees: Post[] = [], lamps: Post[] = [], stalls: Post[] = [], barrels: Post[] = [], blocks: Block[] = []
  const at = (u: number, v: number): { x: number; z: number; slope: number } => {
    const [x, z] = warp(u, v), [x2, z2] = warp(u + 0.5, v)
    return { x, z, slope: Math.atan2(z2 - z, x2 - x) }
  }
  const rows: [number, number][] = []
  for (const v of [-76, -30, 0, 30, 60, 90, 120, 150, 180, 210, 240, 270, 300]) rows.push([v - 6.4, -1], [v + 6.4, 1])
  for (const [v, face] of rows) for (const side of [-1, 1]) {
    let u = 8 + (v > SQUARE.from - 8 && v < SQUARE.to + 8 ? SQUARE.x - 6 : 0), street = u + 34 + next() * 30
    while (u < RADIUS) {
      if (u > street) { u += 6.5; street = u + 44 + next() * 34; continue }
      const r = next(), kind: HouseKind = r < 0.36 ? 0 : r < 0.68 ? 1 : r < 0.85 ? 2 : 3
      const { wide, deep } = HOUSES[kind]!, stretch = 0.9 + next() * 0.24, w = wide * stretch, tall = 0.94 + next() * 0.14, tint = next(), lot = u + w / 2
      u += w + (next() < 0.16 ? 1.6 : 0)
      const { x, z, slope } = at(side * lot, v)
      if (inside(x, z) < 15 || (side * lot > CHURCH.x - 18 && side * lot < CHURCH.x + 18 && v > CHURCH.z - 28 && v < CHURCH.z + 26)) continue
      if (next() < 0.035) { trees.push({ x, z, turn: next() * 6.28, size: 6.5 + next() * 3 }); continue }
      houses.push({ x, z, turn: (face > 0 ? 0 : Math.PI) - slope, kind, stretch, tall, tint })
      blocks.push({ x, z, turn: -slope, wide: w, deep, high: HOUSES[kind]!.eaves * tall })
      if (next() < 0.1) { const p = at(side * lot + w * 0.3, v + face * (deep / 2 + 0.7)); barrels.push({ x: p.x, z: p.z, turn: next() * 6.28, size: 0.9 + next() * 0.25 }) }
    }
  }
  // Lamps along the street to the gate, round the square and on the quays.
  for (const v of [-88, -66, 40, 62, 84, 106]) for (const u of [-5.6, 5.6]) lamps.push({ x: u, z: v, turn: u < 0 ? 0 : Math.PI, size: 1 })
  for (const [x, z] of [[-24, -27], [24, -27], [-24, 25], [24, 25], [-24, -1], [24, -1]] as const) lamps.push({ x, z, turn: x < 0 ? 0 : Math.PI, size: 1 })
  for (let u = 22; u < 240; u += 27) for (const side of [-1, 1]) for (const v of [CANAL - 6.2, CANAL + 6.2]) {
    const { x, z } = at(side * u, v)
    if (inside(x, z) < 8) continue
    if (next() < 0.5) lamps.push({ x, z, turn: 0, size: 1 }); else trees.push({ x, z, turn: next() * 6.28, size: 6 + next() * 2.5 })
  }
  for (const [x, z] of [[-22, -20], [22.5, -19], [-22.5, 18]] as const) trees.push({ x, z, turn: x, size: 8 })
  for (const [x, z, turn] of [[-19.5, -9, 1.45], [-20, -4.2, 1.6], [-19.6, 8.5, 1.5], [19.6, -11, -1.6], [19.8, 9.6, -1.5], [-10, 23.5, 3.2], [-4.6, 24, 3.1]] as const) stalls.push({ x, z, turn, size: 1 })
  for (const [x, z] of [[-17.3, -6.4], [-17.1, -5.5], [17.6, -8.6], [-7.3, 22.4], [18, 12.2], [18.7, 12.6]] as const) barrels.push({ x, z, turn: x, size: 1 })
  return { houses, trees, lamps, stalls, barrels, blocks }
}

/** The heights are kept by the metre, over this much ground. */
export const GRID = { x: -280, z: -120, wide: 560, long: 480 } as const
export type Heights = Float32Array
const cell = (x: number, z: number) => Math.floor(z - GRID.z) * GRID.wide + Math.floor(x - GRID.x)
/** How high the roofs are. The wall is not in it. */
export function roofHeights({ houses }: Plan): Heights {
  const out = new Float32Array(GRID.wide * GRID.long)
  const over = (x: number, z: number, turn: number, wide: number, deep: number, high: (a: number, b: number) => number) => {
    const c = Math.cos(turn), s = Math.sin(turn), reach = Math.ceil(Math.hypot(wide, deep) / 2) + 1
    for (let j = -reach; j <= reach; j += 1) for (let i = -reach; i <= reach; i += 1) {
      const px = Math.floor(x + i) + 0.5, pz = Math.floor(z + j) + 0.5, dx = px - x, dz = pz - z, a = dx * c - dz * s, b = dx * s + dz * c
      if (Math.abs(a) > wide / 2 || Math.abs(b) > deep / 2 || px < GRID.x || pz < GRID.z || px >= GRID.x + GRID.wide || pz >= GRID.z + GRID.long) continue
      const k = cell(px, pz)
      out[k] = Math.max(out[k]!, high(a, b))
    }
  }
  for (const { x, z, turn, kind, stretch, tall } of houses) {
    const h = HOUSES[kind]!, wide = h.wide * stretch
    over(x, z, turn, wide, h.deep, (a, b) => tall * (h.ridge - (h.ridge - h.eaves) * (h.gable ? Math.abs(a) / (wide / 2) : Math.abs(b) / (h.deep / 2))))
  }
  const { x, z, wide, long, tower } = CHURCH
  over(x, z, 0, wide, long, (a) => 21 - 11 * Math.abs(a) / (wide / 2))
  over(x, z - long / 2 - 3.5, 0, 9, 9, (a, b) => 30 + (tower - 30) * Math.max(0, 1 - Math.max(Math.abs(a), Math.abs(b)) / 4.5))
  return out
}
export const heightIn = (heights: Heights, x: number, z: number): number =>
  (x < GRID.x || z < GRID.z || x >= GRID.x + GRID.wide || z >= GRID.z + GRID.long ? 0 : heights[cell(x, z)]!)

/** Lamplight on the ground and the walls by it, from 0 to 1. */
export function lamplight(lamps: readonly { x: number; z: number }[]): Float32Array {
  const { wide, long } = GRID, out = new Float32Array(wide * long), reach = 15
  for (const lamp of lamps) {
    const u = Math.round(lamp.x - GRID.x), v = Math.round(lamp.z - GRID.z)
    for (let j = Math.max(0, v - reach); j <= Math.min(long - 1, v + reach); j += 1) for (let i = Math.max(0, u - reach); i <= Math.min(wide - 1, u + reach); i += 1) {
      const near = Math.max(0, 1 - Math.hypot(i - u, j - v) / reach)
      out[j * wide + i] = Math.min(1, out[j * wide + i]! + near * near)
    }
  }
  return out
}

/** How closely a spot is built round, 0 to 1: lanes get less of the sky than the square does. */
export function crowding(roofs: Heights): Float32Array {
  const { wide, long } = GRID, reach = 4, pass = (from: Float32Array, step: number, line: number, count: number, size: number) => {
    const out = new Float32Array(from.length)
    for (let l = 0; l < count; l += 1) {
      let sum = 0
      const at = (i: number) => from[l * line + Math.min(size - 1, Math.max(0, i)) * step]!
      for (let i = -reach; i <= reach; i += 1) sum += at(i)
      for (let i = 0; i < size; i += 1) { out[l * line + i * step] = sum / (2 * reach + 1); sum += at(i + reach + 1) - at(i - reach) }
    }
    return out
  }
  const solid = Float32Array.from(roofs, (h) => Math.min(1, h / 5))
  return pass(pass(solid, 1, wide, long, wide), wide, 1, wide, long)
}

/**
 * Up to what height every spot lies in the shade, for a sun in this direction. One sweep over the
 * town, away from the sun: the shade of what stands nearer to it sinks by as much as the sun is high.
 */
export function shadeHeights(roofs: Heights, [sx, sy, sz]: readonly [number, number, number]): Float32Array {
  const { wide, long } = GRID, out = new Float32Array(wide * long), flat = Math.hypot(sx, sz) || 1e-6
  const alongX = Math.abs(sx) > Math.abs(sz), big = Math.max(Math.abs(sx), Math.abs(sz)), side = (alongX ? sz : sx) / big, fall = sy / flat * Math.hypot(1, side)
  const [main, cross] = alongX ? [wide, long] : [long, wide], step = (alongX ? sx : sz) > 0 ? 1 : -1
  const at = (m: number, c: number) => (alongX ? c * wide + m : m * wide + c)
  const own = new Float32Array(roofs)
  for (let k = 0; k < own.length; k += 1) { const x = GRID.x + k % wide + 0.5, z = GRID.z + Math.floor(k / wide) + 0.5, s = inside(x, z); if (s < 0 && s > -THICK) own[k] = WALL }
  for (let n = 0; n < main; n += 1) {
    const m = step > 0 ? main - 1 - n : n, before = m + step
    for (let c = 0; c < cross; c += 1) {
      if (n === 0) continue
      const f = c + side, i = Math.floor(f), t = f - i
      const reach = (j: number) => { if (j < 0 || j >= cross) return 0; const k = at(before, j); return Math.max(out[k]!, own[k]!) }
      out[at(m, c)] = Math.max(0, reach(i) * (1 - t) + reach(i + 1) * t - fall)
    }
  }
  return out
}
