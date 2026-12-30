/**
 * The country round the walled town, reckoned out from its middle. Nobody lives outside the wall:
 * a wild plain with woods falls gently to an empty sea in the north. Farms, mills and villages lie
 * only within the long wall, a ring so wide that there are mountains in it.
 * scripts/country.ts paints it, the world builds it, and both ask here how high it is.
 */
import { random, REACH } from '../land'
import { BACK, RADIUS, THICK, MIDDLE } from './plan'

export const SEA_LEVEL = -34
const clamp = (v: number, a = 0, b = 1) => Math.min(b, Math.max(a, v))
export const mix = (a: number, b: number, t: number) => a + (b - a) * t
export const smooth = (a: number, b: number, v: number) => { const t = clamp((v - a) / (b - a)); return t * t * (3 - 2 * t) }
export function hash(i: number, j: number): number { let h = Math.imul(i | 0, 0x1f123bb5) ^ Math.imul(j | 0, 0x5f356495); h = Math.imul(h ^ (h >>> 15), 0x85ebca6b); h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35); return ((h ^ (h >>> 16)) >>> 0) / 4294967296 }
export function noise(x: number, y: number): number {
  const i = Math.floor(x), j = Math.floor(y), u = x - i, v = y - j, a = u * u * u * (u * (u * 6 - 15) + 10), b = v * v * v * (v * (v * 6 - 15) + 10)
  return mix(mix(hash(i, j), hash(i + 1, j), a), mix(hash(i, j + 1), hash(i + 1, j + 1), a), b) * 2 - 1
}
export function fbm(x: number, y: number, n: number): number { let s = 0, a = 0.5; for (let i = 0; i < n; i += 1) { s += a * noise(x, y); [x, y] = [1.6 * x + 1.2 * y + 17, -1.2 * x + 1.6 * y - 9]; a *= 0.5 } return s }

/** How far north the land goes. */
export const coast = (x: number) => 3900 + 700 * Math.sin(x / 2700 + 0.9) + 1900 * fbm(x / 2600, 7.7, 5) + 0.00004 * x * x
const ISLES = [[-900, -6900, 700, 120], [1500, -8300, 1100, 190], [-3900, -8800, 900, 150], [4300, -7400, 800, 130], [300, -12500, 1900, 330]] as const
/** An old track from the gate that loses itself in the grass, and the river from the canal: x for a given z, north of the wall. */
export const roadAt = (z: number) => 230 * Math.sin((z + 300) / 780) * smooth(-300, -1100, z) + 60 * noise(z / 400, 3) * smooth(-300, -900, z)
export const riverAt = (z: number) => -158 - 210 * smooth(-205, -520, z) - 850 * smooth(-400, -2600, z) + 260 * Math.sin(z / 520) * smooth(-300, -1200, z) + 90 * noise(z / 260, 9)
/** The long wall that the town juts out from is one great ring round all the land where people live: where it leaves the town, and its radius. */
export const LONG_FROM = Math.sqrt(RADIUS ** 2 - BACK ** 2) + THICK * 0.4, LONG = 7500
/** A spot on its outer face, `a` radians round from where it leaves the town, on the east side (1) or the west (-1). */
export const longWallAt = (a: number, side: number) => ({ x: side * (LONG_FROM + LONG * Math.sin(a)), z: BACK + LONG * (1 - Math.cos(a)) })
/** How far inside that face, in metres; negative outside. */
export const behind = (x: number, z: number): number => LONG - Math.hypot(Math.max(0, Math.abs(x) - LONG_FROM), z - BACK - LONG)
/** Whether people can live there: behind the wall. */
export const safeAt = (x: number, z: number): boolean => behind(x, z) > THICK
/** A round tower stands where it meets the wall of the town. */
export const TOWER = { x: 193, z: BACK + 5, r: 19 } as const
export const VILLAGES = [{ x: 900, z: 1900, r: 260 }, { x: -1500, z: 2300, r: 240 }] as const
/** Trees taller than any house, all in one place. */
export const GIANTS = { x: 820, z: -760, r: 230 } as const
/** The knoll with the lone tree. */
export const KNOLL = { x: -250, z: -620, r: 170, h: 24 } as const

export function groundAt(x: number, z: number): number {
  const r = Math.hypot(x, z), shore = z + coast(x), open = smooth(330, 1300, r), rear = smooth(400, 2600, z)
  // Low swells on the plain, hills behind, and mountains a day's walk away.
  let y = open * (13 * fbm(x / 900, z / 900, 4) + 9 * fbm(x / 330 + 7, z / 330, 3) + 4)
  y += rear * (60 * (0.5 + fbm(x / 2300 + 3, z / 2300, 4))) + smooth(3800, 9500, z) * smooth(500, 3000, Math.abs(behind(x, z))) * (1500 * clamp(0.42 + fbm(x / 4600, z / 4600, 6) * 1.25) + 260)
  y += KNOLL.h * Math.exp(-(((x - KNOLL.x) ** 2 + (z - KNOLL.z) ** 2) / KNOLL.r ** 2))
  if (z < 0) {
    y -= 20 * smooth(2600, 300, shore)
    const d = Math.abs(x - riverAt(z))
    if (z < -205) y -= smooth(90, 8, d) * 4 * smooth(-205, -400, z)
    y = mix(SEA_LEVEL - 24, y, smooth(-420, 130, shore))
    for (const [ix, iz, ir, ih] of ISLES) { const k = 1.2 - Math.hypot(x - ix, z - iz) / ir + 0.5 * fbm(x / 400, z / 400, 4); if (k > 0) y = Math.max(y, mix(SEA_LEVEL - 20, SEA_LEVEL + ih, smooth(0, 1.4, k))) }
  }
  return y
}
export const wet = (x: number, z: number) => groundAt(x, z) < SEA_LEVEL || (z < -205 && Math.abs(x - riverAt(z)) < 9 && Math.hypot(x, z) > RADIUS + 12)
/** Where woods stand, from 0 to 1. */
export function woodAt(x: number, z: number): number {
  const r = Math.hypot(x, z), g = GIANTS
  // A clear view from the wall was worth more than timber.
  const away = smooth(380, 620, r)
  // Outside, nobody has cleared anything for a hundred years.
  const wild = safeAt(x, z) ? 0 : 0.07
  const wood = smooth(0.06 - wild, 0.2 - wild, fbm(x / 760 + 21, z / 760, 4)) * smooth(-4, 6, groundAt(x, z) - SEA_LEVEL - 6) * (1 - smooth(500, 800, groundAt(x, z)))
  return away * Math.max(wood, smooth(1.1, 0.8, Math.hypot(x - g.x, z - g.z) / g.r)) * smooth(1.05, 1.6, Math.hypot(x - KNOLL.x, z - KNOLL.z) / KNOLL.r + 0.7 * fbm(x / 130, z / 130, 3))
}
export const villageAt = (x: number, z: number) => { let best = 0; for (const v of VILLAGES) best = Math.max(best, 1.2 - Math.hypot(x - v.x, z - v.z) / v.r + 0.3 * noise(x / 90, z / 90)); return best }

export interface Stand { x: number; y: number; z: number; size: number; kind: number }
/** Trees that can be told apart, farmhouses of the villages, and the giants. */
export function growth(): { trees: Stand[]; giants: Stand[]; houses: Stand[] } {
  const trees: Stand[] = [], giants: Stand[] = [], houses: Stand[] = [], next = random(104)
  for (let i = 0; trees.length < 3400 && i < 60000; i += 1) {
    const a = next() * Math.PI * 2, r = 420 + 2500 * next() ** 1.7, x = Math.sin(a) * r, z = -Math.cos(a) * r, size = 7 + 7 * next(), k = next(), wood = woodAt(x, z)
    if (k > (wood > 0.5 ? 0.8 : 0.03) || wet(x, z) || Math.abs(behind(x, z) - THICK / 2) < 22 || (z > -1100 && Math.abs(x - roadAt(z)) < 9) || villageAt(x, z) > 0.35 || Math.hypot(x - GIANTS.x, z - GIANTS.z) < GIANTS.r) continue
    trees.push({ x, y: groundAt(x, z), z, size, kind: next() < 0.35 ? 1 : 0 })
  }
  for (let i = 0; i < 2000 && giants.length < 95; i += 1) {
    const a = next() * 6.283, r = GIANTS.r * Math.sqrt(next()), x = GIANTS.x + Math.sin(a) * r, z = GIANTS.z + Math.cos(a) * r
    if (giants.some((g) => Math.hypot(g.x - x, g.z - z) < 24)) continue
    giants.push({ x, y: groundAt(x, z), z, size: 62 + 24 * next(), kind: 1 })
  }
  for (const v of VILLAGES) for (let i = 0; i < 700; i += 1) {
    const a = next() * 6.283, r = v.r * Math.sqrt(next()), x = v.x + Math.sin(a) * r, z = v.z + Math.cos(a) * r
    if (wet(x, z) || groundAt(x, z) < SEA_LEVEL + 3 || houses.some((h) => Math.hypot(h.x - x, h.z - z) < 21)) continue
    if (!safeAt(x, z - 30)) continue
    houses.push({ x, y: groundAt(x, z), z, size: 0.85 + 0.35 * next(), kind: next() })
  }
  return { trees, giants, houses }
}

export const OUTER = { first: 300, round: 256, rings: 92, near: 24 } as const
/** Rings that widen outward, from just beyond the wall to where nothing can be seen any more. */
export const ringAt = (i: number) => OUTER.first * (REACH / OUTER.first) ** (i / OUTER.rings)
const corners = new Map<number, number>()
function cornerAt(ring: number, j: number): number {
  if (ring < 1) return 0
  const key = ring * OUTER.round + j
  let y = corners.get(key)
  if (y === undefined) { const a = j / OUTER.round * Math.PI * 2, r = ringAt(ring); y = groundAt(Math.sin(a) * r, -Math.cos(a) * r); corners.set(key, y) }
  return y
}
/**
 * How far the plain rises above the town, where a kite that has torn itself loose may come down: as
 * it is drawn, in triangles between the rings, for that is what is seen, and what a camera must not get below.
 */
export function riseAt(x: number, south: number): number {
  // All of it is laid out round the middle of the town, not round the square.
  const z = south - MIDDLE
  // Between two slices the rings go straight, and so nearer to the middle.
  const turn = OUTER.round / (Math.PI * 2), f = ((Math.atan2(x, -z) * turn) + OUTER.round) % OUTER.round, j = Math.floor(f) % OUTER.round, half = Math.PI / OUTER.round
  const off = (f - Math.floor(f) - 0.5) * half * 2, r = Math.hypot(x, z) * Math.cos(off) / Math.cos(half)
  if (r <= OUTER.first) return 0
  const i = Math.floor(Math.log(r / OUTER.first) / Math.log(REACH / OUTER.first) * OUTER.rings)
  if (i >= OUTER.rings) return 0
  const u = 0.5 + Math.tan(off) / Math.tan(half) / 2, v = (r - ringAt(i)) / (ringAt(i + 1) - ringAt(i)), k = (j + 1) % OUTER.round
  // `u` across, `v` outward; cut from (0, 0) to (1, 1) as the faces are.
  const a = cornerAt(i, j), c = cornerAt(i + 1, k), w = v
  return Math.max(0, w >= u ? a + (cornerAt(i + 1, j) - a) * (w - u) + (c - a) * u : a + (cornerAt(i, k) - a) * (u - w) + (c - a) * w)
}
