import { BufferAttribute, BufferGeometry, DataTexture, LinearFilter, LinearMipmapLinearFilter, type Mesh, type Object3D, RepeatWrapping, RGBAFormat, Vector3 } from 'three'

/**
 * The land beyond the hollow, as scripts/terrain.mjs makes it. The players stand in a shallow bowl
 * whose rim hides all of it; only a camera above the rim sees over it, and the higher it hangs,
 * the nearer under the edge it can look.
 */
export const REACH = 25000, ROUND = 512, RINGS = 160, SEA = -420
/** Rings up to here make the bowl itself, which the players see too. */
export const BOWL = 26
/** Nobody gets further than this on foot: the ground is flat to there, and no further. */
export const EDGE = 218
export const CASTLE = [1150, -2750] as const
export const LAKE = [-2350, 1150] as const

export interface Land { heights: Float32Array; trees: Float32Array; houses: Float32Array; rail: Float32Array; /** Houses by the country roads: x, z, and 100 × turn + 1000 × kind (farmhouse, barn, cabin), in quarters like the rest. */ cottages: Float32Array }

/** Three whole numbers to a point; positions and heights are in quarters of a metre. */
export function readLand(scene: Object3D): Land {
  const list = (name: string, scale: number) => {
    const p = (scene.getObjectByName(name) as Mesh).geometry.getAttribute('position'), out = new Float32Array(p.count * 3)
    for (let i = 0; i < p.count; i += 1) { out[i * 3] = p.getX(i) * scale; out[i * 3 + 1] = p.getY(i) * scale; out[i * 3 + 2] = p.getZ(i) * scale }
    return out
  }
  return { heights: list('heights', 0.25), trees: list('trees', 0.25), houses: list('houses', 0.25), rail: list('rail', 0.25), cottages: list('cottages', 0.25) }
}

export const radiusOf = (ring: number) => REACH * (ring / RINGS) ** 2
export function heightAt({ heights }: Land, x: number, z: number): number {
  const r = Math.hypot(x, z), f = Math.min(RINGS - 1e-3, Math.sqrt(r / REACH) * RINGS), i = Math.floor(f), t = (r - radiusOf(i)) / (radiusOf(i + 1) - radiusOf(i))
  const a = ((Math.atan2(x, -z) / (Math.PI * 2) + 1) % 1) * ROUND, j = Math.floor(a) % ROUND, s = a - Math.floor(a), k = (j + 1) % ROUND
  const inner = heights[i * ROUND + j]! * (1 - s) + heights[i * ROUND + k]! * s, outer = heights[(i + 1) * ROUND + j]! * (1 - s) + heights[(i + 1) * ROUND + k]! * s
  return inner * (1 - t) + outer * t
}

/** Where a line of sight ends, and whether on land; those over the horizon end far away. */
export function sightEnd(land: Land, from: Vector3, way: Vector3, out: Vector3): boolean {
  let before = 0
  for (let t = 5; t < 24000; t += Math.max(4, t * 0.012)) {
    out.copy(from).addScaledVector(way, t)
    if (Math.hypot(out.x, out.z) > REACH * 0.98) break
    if (out.y <= heightAt(land, out.x, out.z)) { out.copy(from).addScaledVector(way, (before + t) / 2); return true }
    before = t
  }
  out.copy(from).addScaledVector(way, 24000)
  return false
}

const SECTORS = 16
/** The flat middle is one piece; around it the bowl is cut in this many, the land beyond in twice as many. */
const HEART = 5, SIDES = 8, NEARER = 70
export interface Piece { geometry: BufferGeometry; /** A part of the bowl, which the players see too. */ bowl: boolean }
/** The bowl, then the land around it, cut like a cake and once across, so that only what is in the picture need be drawn. */
export function createLand({ heights }: Land): Piece[] {
  const piece = (from: number, to: number, first: number, count: number): BufferGeometry => {
    const rows = to - from + 1, cols = count + 1, position = new Float32Array(rows * cols * 3), index = new Uint16Array((rows - 1) * count * 6)
    let n = 0
    for (let i = 0; i < rows; i += 1) for (let j = 0; j < cols; j += 1) {
      const r = radiusOf(from + i), a = (first + j) / ROUND * Math.PI * 2, v = i * cols + j
      position.set([Math.sin(a) * r, heights[(from + i) * ROUND + (first + j) % ROUND]!, -Math.cos(a) * r], v * 3)
      if (i < rows - 1 && j < count) { index.set([v, v + cols + 1, v + cols, v, v + 1, v + cols + 1], n); n += 6 }
    }
    const geometry = new BufferGeometry()
    geometry.setAttribute('position', new BufferAttribute(position, 3))
    geometry.setIndex(new BufferAttribute(index, 1))
    geometry.computeBoundingSphere()
    return geometry
  }
  const cut = (from: number, to: number, parts: number, bowl: boolean): Piece[] => Array.from({ length: parts }, (_, i) => ({ geometry: piece(from, to, i * ROUND / parts, ROUND / parts), bowl }))
  return [...cut(0, HEART, 1, true), ...cut(HEART, BOWL, SIDES, true), ...cut(BOWL, NEARER, SECTORS, false), ...cut(NEARER, RINGS, SECTORS, false)]
}

/** A few points of a piece of land, by which `Outlook` knows it. */
export function spotsOf(geometry: BufferGeometry): Float32Array {
  const at = geometry.getAttribute('position'), spots: number[] = []
  for (let i = 0; i < at.count; i += 7) spots.push(at.getX(i), at.getY(i), at.getZ(i))
  return Float32Array.from(spots)
}

const ROUND_VIEW = 72
/**
 * What the rim leaves to be seen from where a lens hangs. Everything beyond the bowl is known here by
 * a few of its points; it is drawn only if one of them clears the rim and lies in the picture.
 */
export class Outlook {
  private readonly rim = new Float32Array(ROUND_VIEW)
  private readonly from = new Vector3(NaN)
  private readonly groups: { spots: Float32Array; bearing: number; half: number; clear: boolean }[] = []
  constructor(private readonly land: Land) {}

  /** `spots`: x, height of the top, z. Gives the number to ask by. */
  add(spots: Float32Array): number { return this.groups.push({ spots, bearing: 0, half: 0, clear: true }) - 1 }

  /** Looks round anew, once the lens has moved far enough to matter. */
  move(eye: Vector3): void {
    if (this.from.distanceToSquared(eye) < 2) return
    this.from.copy(eye)
    const { rim } = this, wide = radiusOf(BOWL) - 5
    for (let k = 0; k < ROUND_VIEW; k += 1) {
      const a = k / ROUND_VIEW * Math.PI * 2, x = Math.sin(a), z = -Math.cos(a)
      rim[k] = -9
      for (let r = 40; r < 1100; r *= 1.09) {
        const u = eye.x + x * r, v = eye.z + z * r
        if (Math.hypot(u, v) > wide) break
        rim[k] = Math.max(rim[k]!, (heightAt(this.land, u, v) - eye.y) / r)
      }
    }
    for (const g of this.groups) {
      const { spots } = g, n = spots.length / 3
      let x = 0, z = 0
      for (let i = 0; i < n; i += 1) { x += spots[i * 3]!; z += spots[i * 3 + 2]! }
      g.bearing = Math.atan2(x / n - eye.x, eye.z - z / n)
      g.half = 0; g.clear = false
      for (let i = 0; i < n; i += 1) {
        const dx = spots[i * 3]! - eye.x, dz = spots[i * 3 + 2]! - eye.z, b = Math.atan2(dx, -dz), k = ((b / (Math.PI * 2) + 1) % 1) * ROUND_VIEW, j = Math.floor(k) % ROUND_VIEW
        g.half = Math.max(g.half, Math.abs(turn(b - g.bearing)))
        // A little to spare: the points are but a few, and so are the ways looked.
        if ((spots[i * 3 + 1]! - eye.y) / Math.hypot(dx, dz) > Math.min(rim[j]!, rim[(j + 1) % ROUND_VIEW]!) - 0.02) g.clear = true
      }
    }
  }

  /** Whether it is worth drawing, for a lens that looks `bearing` and takes in `half` to either side. */
  shows(id: number, bearing: number, half: number): boolean {
    const g = this.groups[id]!
    return g.clear && Math.abs(turn(g.bearing - bearing)) < g.half + half + 0.06
  }
}
const turn = (a: number) => Math.atan2(Math.sin(a), Math.cos(a))

function random(seed: number): () => number {
  let state = seed
  return () => { state = (state + 0x6d2b79f5) | 0; let t = Math.imul(state ^ (state >>> 15), 1 | state); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296 }
}
export { random }

/** Clouds, waves and the grain of the ground: three kinds of noise that repeat without a seam. */
export function createNoise(size = 256): DataTexture {
  const data = new Uint8Array(size * size * 4)
  const layer = (seed: number, start: number, octaves: number) => {
    const next = random(seed), out = new Float32Array(size * size)
    for (let o = 0, cells = start, amount = 0.5; o < octaves; o += 1, cells *= 2, amount *= 0.52) {
      const grid = Float32Array.from({ length: cells * cells }, next)
      for (let y = 0; y < size; y += 1) for (let x = 0; x < size; x += 1) {
        const u = x / size * cells, v = y / size * cells, i = Math.floor(u), j = Math.floor(v), s = u - i, t = v - j, a = s * s * (3 - 2 * s), b = t * t * (3 - 2 * t)
        const g = (p: number, q: number) => grid[(q % cells) * cells + p % cells]!
        out[y * size + x]! += amount * ((g(i, j) * (1 - a) + g(i + 1, j) * a) * (1 - b) + (g(i, j + 1) * (1 - a) + g(i + 1, j + 1) * a) * b)
      }
    }
    let low = 1e9, high = -1e9
    for (const v of out) { low = Math.min(low, v); high = Math.max(high, v) }
    return out.map((v) => (v - low) / (high - low) * 255)
  }
  const kinds = [layer(1, 4, 6), layer(2, 8, 5), layer(3, 32, 3), layer(4, 4, 6)]
  for (let i = 0; i < size * size; i += 1) for (let k = 0; k < 4; k += 1) data[i * 4 + k] = kinds[k]![i]!
  const texture = new DataTexture(data, size, size, RGBAFormat)
  texture.wrapS = texture.wrapT = RepeatWrapping
  texture.magFilter = LinearFilter
  texture.minFilter = LinearMipmapLinearFilter
  texture.generateMipmaps = true
  texture.needsUpdate = true
  return texture
}
