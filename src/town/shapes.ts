import { BufferGeometry, Color, Float32BufferAttribute, Vector3 } from 'three'
import { STUFF } from './paint'
import { groundAt, LONG, longWallAt, OUTER, ringAt, TOWER } from './country'
import { type Bulks, BRIDGES, CANAL, CANAL_HALF, CHURCH, HOUSES, type HouseKind, inside, LIFT, MERLON, MIDDLE, type Plan, RADIUS, RAIL, REAR, SKIRT, THICK, WALL, WATER, warp } from './plan'

type V = readonly [number, number, number]
const add = (a: V, b: V, t = 1): V => [a[0] + b[0] * t, a[1] + b[1] * t, a[2] + b[2] * t]
const less = (a: V, b: V): V => add(a, b, -1), size = (a: V) => Math.hypot(...a)
/** Puts faces together that know how many metres of what they are. */
export class Mason {
  private readonly position: number[] = []
  private readonly normal: number[] = []
  private readonly tone: number[] = []
  private readonly spot: number[] = []
  private readonly up: number[] = []
  private readonly c = new Color()
  private layer = 0
  /** What comes next lies on something else by a hand or two, this many deep; see `onTop` in the shader. */
  on(layer: number): this { this.layer = layer; return this }
  /** Four corners, against the clock as seen from outside; `at` is where the first one lies on the face, `wide` how wide the whole face is. */
  face(a: V, b: V, c: V, d: V, color: string, stuff: number, { at = [0, 0] as readonly [number, number], wide = size(less(b, a)), flag = 0 } = {}): this {
    const u = less(b, a), v = less(d, a), n = new Vector3(...u).cross(new Vector3(...v)).normalize(), ul = size(u) || 1, along = (p: V): [number, number] => {
      // In metres along the lower edge and across it.
      const q = less(p, a), x = (q[0] * u[0] + q[1] * u[1] + q[2] * u[2]) / ul
      return [at[0] + x, at[1] + Math.sqrt(Math.max(0, q[0] ** 2 + q[1] ** 2 + q[2] ** 2 - x * x))]
    }
    this.c.set(color)
    for (const p of [a, b, c, a, c, d]) { this.position.push(...p); this.normal.push(n.x, n.y, n.z); this.tone.push(this.c.r, this.c.g, this.c.b, stuff); this.spot.push(...along(p), wide, flag); this.up.push(this.layer) }
    return this
  }
  /** Three corners, the first two level. */
  peak(a: V, b: V, top: V, color: string, stuff: number, at: readonly [number, number], flag = 0): this {
    const wide = size(less(b, a)), u = less(b, a), n = new Vector3(...u).cross(new Vector3(...less(top, a))).normalize(), q = less(top, a), x = (q[0] * u[0] + q[1] * u[1] + q[2] * u[2]) / wide
    this.c.set(color)
    for (const [p, s, t] of [[a, 0, 0], [b, wide, 0], [top, x, Math.sqrt(Math.max(0, size(q) ** 2 - x * x))]] as const) { this.position.push(...p); this.normal.push(n.x, n.y, n.z); this.tone.push(this.c.r, this.c.g, this.c.b, stuff); this.spot.push(at[0] + s, at[1] + t, wide, flag); this.up.push(this.layer) }
    return this
  }
  /** Upright, without its underside. `x`, `z` are the middle of its foot. */
  box(x: number, y: number, z: number, w: number, h: number, d: number, color: string, stuff: number = STUFF.plain, flag = 0, lid = true): this {
    const a = x - w / 2, b = x + w / 2, c = z - d / 2, e = z + d / 2, t = y + h, how = { at: [0, y] as const, flag }
    this.face([a, y, e], [b, y, e], [b, t, e], [a, t, e], color, stuff, how).face([b, y, c], [a, y, c], [a, t, c], [b, t, c], color, stuff, how)
      .face([b, y, e], [b, y, c], [b, t, c], [b, t, e], color, stuff, how).face([a, y, c], [a, y, e], [a, t, e], [a, t, c], color, stuff, how)
    if (lid) this.face([a, t, e], [b, t, e], [b, t, c], [a, t, c], color, stuff, { flag })
    return this
  }
  /** A roof over a ridge along x, or along z. `side` is how far it stands out at the gables. */
  roof(x: number, z: number, w: number, d: number, eaves: number, ridge: number, out: number, side: number, alongZ = false, thick = 0.2): this {
    const half = (alongZ ? w : d) / 2, long = (alongZ ? d : w) / 2 + side, drop = (ridge - eaves) / half * out
    const at = (l: number, across: number, y: number): V => (alongZ ? [x + across, y, z - l] : [x + l, y, z + across])
    for (const s of [1, -1]) {
      const low = (l: number, y = 0) => at(l * s, s * (half + out), eaves - drop + y), high = (l: number, y = 0) => at(l * s, 0, ridge + y)
      this.face(low(-long, thick), low(long, thick), high(long, thick), high(-long, thick), '#ffffff', STUFF.roof)
        .face(low(-long), low(long), low(long, thick), low(-long, thick), '#3a2418', STUFF.plain)
        .face(low(long), low(-long), high(-long), high(long), '#3a2418', STUFF.plain)
        .face(low(long), high(long), high(long, thick), low(long, thick), '#3a2418', STUFF.plain)
        .face(high(-long), low(-long), low(-long, thick), high(-long, thick), '#3a2418', STUFF.plain)
    }
    return this
  }
  build(): BufferGeometry {
    const g = new BufferGeometry()
    g.setAttribute('position', new Float32BufferAttribute(this.position, 3)); g.setAttribute('normal', new Float32BufferAttribute(this.normal, 3))
    g.setAttribute('aTone', new Float32BufferAttribute(this.tone, 4)); g.setAttribute('aSpot', new Float32BufferAttribute(this.spot, 4)); g.setAttribute('aLayer', new Float32BufferAttribute(this.up, 1))
    return g
  }
}

/** One of the four kinds of house, front toward +z, foot at 0. Its walls take the colour given to each. */
export function house(kind: HouseKind): BufferGeometry {
  const { wide: w, deep: d, eaves: e, ridge: r, gable } = HOUSES[kind]!, m = new Mason(), stuff = kind === 3 ? STUFF.plaster : STUFF.timber, white = '#ffffff'
  const a = w / 2, f = d / 2, jut = kind === 1 || kind === 2 ? 0.45 : 0, sill = 2.85
  // The upper floors stand out over the street.
  if (jut) {
    m.face([-a, 0, f - jut], [a, 0, f - jut], [a, sill, f - jut], [-a, sill, f - jut], white, stuff, { flag: 1 }).face([-a, sill, f - jut], [a, sill, f - jut], [a, sill, f], [-a, sill, f], '#3a2418', STUFF.plain)
      .face([-a, sill, f], [a, sill, f], [a, e, f], [-a, e, f], white, stuff, { at: [0, sill], flag: 1 })
  } else m.face([-a, 0, f], [a, 0, f], [a, e, f], [-a, e, f], white, stuff, { flag: 1 })
  m.face([a, 0, -f], [-a, 0, -f], [-a, e, -f], [a, e, -f], white, stuff, { flag: 2 })
    .face([a, 0, f - jut], [a, 0, -f], [a, e, -f], [a, e, f - jut], white, stuff, { flag: 3 }).face([-a, 0, -f], [-a, 0, f - jut], [-a, e, f - jut], [-a, e, -f], white, stuff, { flag: 4 })
  if (jut) for (const s of [1, -1]) { const p: V[] = [[s * a, sill, f], [s * a, sill, f - jut], [s * a, e, f - jut], [s * a, e, f]]; const [p0, p1, p2, p3] = (s > 0 ? p : [p[1]!, p[0]!, p[3]!, p[2]!]) as [V, V, V, V]; m.face(p0, p1, p2, p3, '#4a2f20', STUFF.plain) }
  if (gable) {
    m.peak([-a, e, f], [a, e, f], [0, r, f], white, stuff, [0, e], 1).peak([a, e, -f], [-a, e, -f], [0, r, -f], white, stuff, [0, e], 2).roof(0, 0, w, d, e, r, 0.35, 0.4, true)
    m.box(a * 0.45, e + 1.5, -d * 0.22, 0.9, r - e + 0.3, 0.9, '#7a4a38', STUFF.stone)
  } else {
    m.peak([a, e, f], [a, e, -f], [a, r, 0], white, stuff, [0, e], 3).peak([-a, e, -f], [-a, e, f], [-a, r, 0], white, stuff, [0, e], 4).roof(0, 0, w, d, e, r, 0.55, 0)
    m.box(-a * 0.55, r - 2.2, -d * 0.16, 1.1, 3.3, 0.9, '#7a4a38', STUFF.stone)
    // Windows in the roof, each under a little gable of its own.
    const dormers = kind === 2 ? [-0.29, 0.02, 0.31] : kind === 0 ? [-0.2, 0.24] : []
    for (const x of dormers) {
      const y = e + (r - e) * 0.2, z = f * 0.78, c = x * w, k = 0.85
      m.face([c - k, y, z], [c + k, y, z], [c + k, y + 1.5, z], [c - k, y + 1.5, z], '#8f7c62', STUFF.plain).peak([c - k, y + 1.5, z], [c + k, y + 1.5, z], [c, y + 2.4, z], '#8f7c62', STUFF.plain, [0, 0])
        .face([c + k, y, z], [c + k, y, z - 2.6], [c + k, y + 1.5, z - 2.6], [c + k, y + 1.5, z], '#6d4a35', STUFF.plain).face([c - k, y, z - 2.6], [c - k, y, z], [c - k, y + 1.5, z], [c - k, y + 1.5, z - 2.6], '#6d4a35', STUFF.plain)
        .roof(c, z - 1.6, k * 2, 3.2, y + 1.5, y + 2.4, 0.2, 0.25, true, 0.12)
      // The pane is sunk in, a hand deep.
      m.box(c, y + 0.3, z + 0.02, 0.9, 1.05, 0.2, '#26323a')
    }
  }
  return m.build()
}

const PALE = '#b9b1a1', DARK = '#8d8678', IRON = '#33363a', OAK = '#6a4a30'
/** What the wall looks like cut through: how far each course stands out from its face, and at what height. */
const PROFILE = [[SKIRT, 0], [SKIRT, 2.4], [0.1, 4.4], [0.1, 16.3], [0.5, 16.8], [0.5, 17.7], [0.1, 18.3], [0.1, 32.3], [0.5, 32.8], [0.5, 33.7], [0.1, 34.3], [0.1, 47], [SKIRT, 48.7], [SKIRT, WALL + RAIL]] as const
/** The long wall is only seen from afar, where the finer courses would come and go. */
const PLAIN_PROFILE = [[0.1, 0], [0.1, 47], [SKIRT, 48.7], [SKIRT, WALL + RAIL]] as const
/** The parapet is this thick beyond the face of the wall. */
const LIP = 0.3
/** A stretch of wall: `at` gives the inner face, `out` the way outward, for each corner along it. */
function stretch(m: Mason, corners: { x: number; z: number; ox: number; oz: number; s: number; /** The ground there. */ foot?: number }[], profile: readonly (readonly [number, number])[]): void {
  const p = ({ x, z, ox, oz, foot = 0 }: typeof corners[number], deep: number, y: number): V => [x + ox * deep, y + foot, z + oz * deep]
  for (let i = 0; i + 1 < corners.length; i += 1) {
    const a = corners[i]!, b = corners[i + 1]!, wide = b.s - a.s
    for (let k = 0; k + 1 < profile.length; k += 1) {
      const [o, y] = profile[k]!, [o2, y2] = profile[k + 1]!, low = k === 0 ? (a.foot === undefined ? -6 : -40) : y, first = a.foot === undefined ? y : low, look = (s: number) => ({ at: [s, first] as const, wide, flag: 2 })
      // Seen from inside, `b` lies to the right of `a`.
      m.face(p(a, -o, first), p(b, -o, first), p(b, -o2, y2), p(a, -o2, y2), PALE, STUFF.stone, look(a.s))
        .face(p(b, THICK + o, low), p(a, THICK + o, low), p(a, THICK + o2, y2), p(b, THICK + o2, y2), PALE, STUFF.stone, { ...look(-b.s), at: [-b.s, low] })
    }
    // The walk along the top, with rails for the guns, between two parapets.
    m.face(p(a, LIP, WALL), p(b, LIP, WALL), p(b, THICK - LIP, WALL), p(a, THICK - LIP, WALL), DARK, STUFF.stone, { flag: 3, at: [a.s, LIP] })
    const top = WALL + RAIL
    m.face(p(a, -SKIRT, top), p(b, -SKIRT, top), p(b, LIP, top), p(a, LIP, top), PALE, STUFF.stone, { at: [a.s, 0] }).face(p(a, THICK - LIP, top), p(b, THICK - LIP, top), p(b, THICK + SKIRT, top), p(a, THICK + SKIRT, top), PALE, STUFF.stone, { at: [a.s, 0] })
      .face(p(b, LIP, WALL), p(a, LIP, WALL), p(a, LIP, top), p(b, LIP, top), DARK, STUFF.stone, { at: [-b.s, 0] }).face(p(a, THICK - LIP, WALL), p(b, THICK - LIP, WALL), p(b, THICK - LIP, top), p(a, THICK - LIP, top), DARK, STUFF.stone, { at: [a.s, 0] })
  }
}
/** A spot on a face of the wall, and which way that face looks. */
interface Spot { x: number; z: number; nx: number; nz: number }
/** A block on such a face, from l to r along it; `out` and `out2` are how far it stands out below and above. */
function slab(m: Mason, { x, z, nx, nz }: Spot, l: number, r: number, y: number, y2: number, out: number, out2 = out, back = -0.3, color = PALE, stuff: number = STUFF.stone, flag = 0): void {
  const p = (a: number, h: number, o: number): V => [x + nz * a + nx * o, h, z - nx * a + nz * o], look = { flag, at: [l, y] as const }
  m.on(1)
  m.face(p(l, y, out), p(r, y, out), p(r, y2, out2), p(l, y2, out2), color, stuff, look).face(p(l, y2, out2), p(r, y2, out2), p(r, y2, back), p(l, y2, back), color, stuff).face(p(l, y, back), p(r, y, back), p(r, y, out), p(l, y, out), color, stuff)
    .face(p(r, y, out), p(r, y, back), p(r, y2, back), p(r, y2, out2), color, stuff, look).face(p(l, y, back), p(l, y, out), p(l, y2, out2), p(l, y2, back), color, stuff, look)
  m.on(0)
}
/** A square timber from one point of a frame to another: along the wall, height, and out from it. */
function timber(m: Mason, { x, z, nx, nz }: Spot, from: V, to: V, thick: number, color = OAK): void {
  const w = ([a, h, o]: V): Vector3 => new Vector3(x + nz * a + nx * o, h, z - nx * a + nz * o), a = w(from), b = w(to), d = b.clone().sub(a).normalize()
  const u = new Vector3(nx, 0, nz); if (Math.abs(u.dot(d)) > 0.9) u.set(0, 1, 0)
  u.cross(d).normalize().multiplyScalar(thick / 2); const v = d.clone().cross(u), c = [[1, 1], [-1, 1], [-1, -1], [1, -1]] as const
  const at = (p: Vector3, k: number): V => { const [i, j] = c[k % 4]!; return [p.x + u.x * i + v.x * j, p.y + u.y * i + v.y * j, p.z + u.z * i + v.z * j] }
  for (let k = 0; k < 4; k += 1) m.face(at(a, k), at(a, k + 1), at(b, k + 1), at(b, k), color, STUFF.plain)
}
/** The wooden hoist by which people and stores get up on the wall. */
function hoist(m: Mason, at: Spot): void {
  const top = WALL + 2.6, near = 1.5, far = LIFT.deep, half = LIFT.wide / 2 - 0.3, floors = 8
  for (const a of [-half, half]) for (const o of [near, far - 0.3]) timber(m, at, [a, 0, o], [a, top, o], 0.5)
  for (let i = 1; i <= floors; i += 1) {
    const y = i / floors * WALL, y0 = (i - 1) / floors * WALL, side = i % 2 ? 1 : -1
    timber(m, at, [-half, y, far - 0.3], [half, y, far - 0.3], 0.38)
    timber(m, at, [-half * side, y0 + 0.3, far - 0.32], [half * side, y - 0.3, far - 0.32], 0.26, '#7d5a3c')
    for (const a of [-half, half]) { timber(m, at, [a, y, near], [a, y, far - 0.3], 0.38); timber(m, at, [a, side > 0 ? y0 + 0.3 : y - 0.3, near], [a, side > 0 ? y - 0.3 : y0 + 0.3, far - 0.3], 0.26, '#7d5a3c') }
  }
  // The cage waits halfway, under a head beam with its drum.
  slab(m, at, -half + 0.4, half - 0.4, 21, 21.3, far - 0.8, far - 0.8, near + 0.4, OAK, STUFF.planks)
  slab(m, at, -half + 0.4, half - 0.4, 21.3, 22.4, far - 0.8, far - 0.8, far - 1, '#7d5a3c', STUFF.planks)
  for (const a of [-0.9, 0.9]) timber(m, at, [a, 21.3, (near + far) / 2], [a, top, (near + far) / 2], 0.16, IRON)
  for (const a of [-half, half]) timber(m, at, [a, top, -1], [a, top, far + 0.2], 0.55)
  slab(m, at, -half, half, top - 0.45, top + 0.45, (near + far) / 2 + 0.45, (near + far) / 2 + 0.45, (near + far) / 2 - 0.45, '#5b4634', STUFF.planks)
  slab(m, at, -half, half, WALL - 0.1, WALL + 0.2, near + 0.9, near + 0.9, -0.2, OAK, STUFF.planks)
}
/** The wall round the bay, with the gate in it. */
export function townWall(): BufferGeometry {
  const m = new Mason(), end = Math.acos((REAR - MIDDLE) / -RADIUS), steps = 150
  // From the west round by the north to the east, so that the next corner is to the right for those inside.
  stretch(m, Array.from({ length: steps + 1 }, (_, i) => { const a = -end + 2 * end * i / steps, ox = Math.sin(a), oz = -Math.cos(a); return { x: ox * RADIUS, z: MIDDLE + oz * RADIUS, ox, oz, s: a * RADIUS } }), PROFILE)
  const half = RADIUS * Math.sin(end)
  stretch(m, Array.from({ length: 13 }, (_, i) => ({ x: half - i / 12 * half * 2, z: REAR, ox: 0, oz: 1, s: i / 12 * half * 2 })), PROFILE)
  // Piers, corbels and battlements all the way round, on both faces: reckoned by the flat pieces the wall is made of.
  const bay = (i: number, across: number, outside: boolean): Spot => {
    const a = (k: number) => -end + 2 * end * k / steps, r = RADIUS + (outside ? THICK : 0), l = a(i), h = a(i + 1), mid = (l + h) / 2, t = across + 0.5, s = outside ? 1 : -1
    return { x: (Math.sin(l) * (1 - t) + Math.sin(h) * t) * r, z: MIDDLE - (Math.cos(l) * (1 - t) + Math.cos(h) * t) * r, nx: Math.sin(mid) * s, nz: -Math.cos(mid) * s }
  }
  const teeth = (at: Spot) => { slab(m, at, -0.45, 0.45, 46, 48.4, 0.3, 0.98); }, merlon = (at: Spot) => slab(m, at, -1, 1, WALL + RAIL - 0.05, WALL + RAIL + MERLON, SKIRT - 0.06, SKIRT - 0.06, -LIP + 0.06)
  const pier = (at: Spot) => { slab(m, at, -1.9, 1.9, 1, 43.6, 0.95, 0.95, -0.3, '#c0b8a7', STUFF.stone); slab(m, at, -2.3, 2.3, 43.6, 44.7, 1.05, 1.05, -0.3, '#c9c1b0'); slab(m, at, -1.9, 1.9, 44.7, 46.6, 0.95, 0.12) }
  for (let i = 0; i < steps; i += 1) for (const outside of [false, true]) {
    for (let k = 0; k < 4; k += 1) { teeth(bay(i, (k - 1.5) / 4, outside)); if (k % 4 !== 3) merlon(bay(i, (k - 1) / 3, outside)) }
    // Not before the gate, nor behind a hoist.
    const at = bay(i, 0, outside)
    if (i % 3 === 1 && Math.abs(at.x) > 14 && (outside || LIFT.at.every((a) => Math.hypot(at.x - Math.sin(a) * RADIUS, at.z - MIDDLE + Math.cos(a) * RADIUS) > 6))) pier(at)
  }
  for (const z of [REAR, REAR + THICK]) { const n = z === REAR ? -1 : 1; for (let x = -half + 6; x < half - 5; x += 3.6) { teeth({ x, z, nx: 0, nz: n }); merlon({ x, z, nx: 0, nz: n }) } for (let x = 32; x < half - 8; x += 32) for (const s of [-1, 1]) pier({ x: x * s, z, nx: 0, nz: n }) }
  for (const s of [-1, 1]) tower(m, s * TOWER.x, MIDDLE + TOWER.z)
  for (const a of LIFT.at) hoist(m, { x: Math.sin(a) * RADIUS, z: MIDDLE - Math.cos(a) * RADIUS, nx: -Math.sin(a), nz: Math.cos(a) })
  // The gates: strong piers, a lintel, oak doors with iron, and over them what the town lives for.
  for (const [z, s, high] of [[MIDDLE - RADIUS, 1, 0], [MIDDLE - RADIUS - THICK, -1, -0.5], [REAR, -1, 0]] as const) {
    for (const x of [-9.5, 9.5]) m.box(x, high, z + s * 1.4, 5, 25, 5.2, '#a89f8e', STUFF.stone)
    m.box(0, 19, z + s * 1.4, 14, 6, 4.4, '#a89f8e', STUFF.stone).face([7, 19, z + s * 3.6], [-7, 19, z + s * 3.6], [-7, 19, z], [7, 19, z], '#6f685b', STUFF.plain)
    m.box(0, 25, z + s * 1.4, 26, 1.6, 6, '#c4bba8', STUFF.stone)
    const face: Spot = { x: 0, z: z + s * 4, nx: 0, nz: s }
    for (const x of [-9.5, 9.5]) {
      slab(m, face, x - 2.8, x + 2.8, high, 2.6, 0.32, 0.32, -2.5, '#b8af9e'); slab(m, face, x - 2.65, x + 2.65, 2.6, 3.1, 0.32, 0.05, -2.5, '#b8af9e'); slab(m, face, x - 2.8, x + 2.8, 17.6, 18.8, 0.28, 0.28, -2.5, '#c4bba8')
      for (let i = 0; i < 6; i += 1) for (const e of [-1, 1]) { const w = i % 2 ? 1.5 : 1; slab(m, face, x + (e > 0 ? 2.62 - w : -2.62), x + (e > 0 ? 2.62 : -2.62 + w), 4 + i * 2.2, 5.9 + i * 2.2, 0.16, 0.16, -0.5, '#c0b7a5') }
    }
    for (let i = 0; i < 9; i += 1) slab(m, face, i * 2.7 - 11.3, i * 2.7 - 10.3, 23.6, 24.95, 0.2, 0.62, -0.9, '#b8af9e')
    slab(m, face, -1.3, 1.3, 18.7, 22.4, 0.1, 0.45, -1, '#c9c1b0')
    const d = z + s * 1.35, l = -7 * s
    m.on(1).face([l, high, d], [-l, high, d], [-l, 19, d], [l, 19, d], '#5a3a22', STUFF.planks)
    m.on(2)
    for (const y of [2.5, 7.5, 12.5, 17]) m.box(0, y, d + s * 0.1, 14, 0.7, 0.5, IRON)
    m.on(3).box(0, 0, d + s * 0.15, 0.7, 18.6, 0.6, IRON)
    m.on(4)
    for (const y of [2.85, 7.85, 12.85, 17.35]) for (let x = -6; x <= 6; x += 1.5) m.box(x, y - 0.17, d + s * 0.38, 0.34, 0.34, 0.2, '#4a4e53')
    // A kite, cut from one stone.
    const y = 35.5, front = z + s * 1.2, corner = ([x, h]: readonly [number, number], q = front): V => [x * s, y + h, q], [t, r, b, w] = [[0, 6], [4.2, 1.2], [0, -7], [-4.2, 1.2]] as const
    m.on(2).face(corner(b), corner(r), corner(t), corner(w), '#b0573d', STUFF.plain)
    // Set in a plate of its own, with a rim.
    const plate = ([x, h]: readonly [number, number], k: number, q: number): V => [x * s * k, y + h * k, q], back = z + s * 0.75
    m.on(1).face(plate(b, 1.24, back), plate(r, 1.24, back), plate(t, 1.24, back), plate(w, 1.24, back), '#d2c9b4', STUFF.plain)
    for (const [p, q] of [[b, r], [r, t], [t, w], [w, b]] as const) m.face(plate(q, 1.24, back), plate(p, 1.24, back), plate(p, 1.24, z - s * 0.2), plate(q, 1.24, z - s * 0.2), '#8d8678', STUFF.plain)
    m.on(2)
    for (const [p, q] of [[b, r], [r, t], [t, w], [w, b]] as const) m.face(corner(q), corner(p), corner(p, z), corner(q, z), '#8d8678', STUFF.plain)
    m.on(0)
  }
  return m.build()
}
/** The long wall that the town juts out from, all the way round. For lenses only: nobody inside can see it. The part `far` off is drawn with the land there. */
export function longWall(far: boolean): BufferGeometry {
  const m = new Mason(), close = 56, steps = 148, edge = ringAt(OUTER.near)
  for (const side of [1, -1]) {
    const all = Array.from({ length: steps + 1 }, (_, i) => {
      const a = i < close ? 70 * i / LONG : 70 * close / LONG + (Math.PI - 70 * close / LONG) * (i - close) / (steps - close), { x, z } = longWallAt(a, side)
      return { x, z: z + MIDDLE, ox: -side * Math.sin(a), oz: Math.cos(a), s: a * LONG, foot: groundAt(x, z), out: Math.hypot(x, z) }
    })
    // Behind the mountains the two sides meet.
    const last = all[steps]!; all.push({ ...last, x: 0, s: last.s + Math.abs(last.x), foot: groundAt(0, last.z - MIDDLE) })
    const split = all.findIndex((c) => c.out > edge), l = far ? all.slice(split) : all.slice(0, split + 1)
    // Its inner side, where the towns are, looks toward the middle; toward the sea it is as smooth as the rest.
    stretch(m, side > 0 ? l.reverse().map((c) => ({ ...c, s: -c.s })) : l, PLAIN_PROFILE)
  }
  return m.build()
}
/** The towers where the long wall meets that of the town: neither runs into the other, both end in stone. */
function tower(m: Mason, x: number, z: number): void {
  const n = 40, { r } = TOWER, p = (k: number, out: number, y: number): V => { const g = k / n * Math.PI * 2; return [x + Math.sin(g) * out, y, z + Math.cos(g) * out] }
  const rows = [[r + 1.4, -6], [r + 1.4, 3], [r, 5.2], [r, 16.3], [r + 0.45, 16.8], [r + 0.45, 17.7], [r, 18.3], [r, 32.3], [r + 0.45, 32.8], [r + 0.45, 33.7], [r, 34.3], [r, 53], [r + 1.5, 55], [r + 1.5, 58.3]] as const, wide = 2 * Math.PI * r
  for (let i = 0; i < n; i += 1) {
    const at = i / n * wide
    for (let k = 0; k + 1 < rows.length; k += 1) { const [a, y] = rows[k]!, [b, y2] = rows[k + 1]!; m.face(p(i, a, y), p(i + 1, a, y), p(i + 1, b, y2), p(i, b, y2), PALE, STUFF.stone, { at: [at, y], wide, flag: 2 }) }
    m.face(p(i, r + 1.5, 58.3), p(i + 1, r + 1.5, 58.3), p(i + 1, r, 58.3), p(i, r, 58.3), PALE, STUFF.stone).face(p(i + 1, r, 57), p(i, r, 57), p(i, r, 58.3), p(i + 1, r, 58.3), DARK, STUFF.stone)
      .face(p(i, r, 57), p(i + 1, r, 57), p(i + 1, 0.01, 57), p(i, 0.01, 57), DARK, STUFF.stone)
    const g = (i + 0.5) / n * Math.PI * 2, face: Spot = { x: x + Math.sin(g) * r, z: z + Math.cos(g) * r, nx: Math.sin(g), nz: Math.cos(g) }
    slab(m, face, -0.5, 0.5, 51.8, 54.4, 0.3, 1.3)
    if (i % 2 === 0) slab(m, face, -1.05, 1.05, 58.25, 59.5, 1.42, 1.42, 0.12)
  }
}
/** A gun of the watch on its carriage, pointing toward +z over the parapet. */
export function cannon(): BufferGeometry {
  const m = new Mason(), n = 10, tube = [[-1.7, 0.02], [-1.6, 0.42], [-0.4, 0.4], [2.9, 0.27], [3, 0.34], [3.35, 0.34], [3.35, 0.16], [2.6, 0.02]] as const
  for (let i = 0; i < n; i += 1) for (let k = 0; k + 1 < tube.length; k += 1) {
    const p = (j: number, [z, r]: readonly [number, number]): V => { const g = j / n * Math.PI * 2; return [Math.cos(g) * r, 1.95 + Math.sin(g) * r + z * 0.06, z] }
    m.face(p(i, tube[k]!), p(i + 1, tube[k]!), p(i + 1, tube[k + 1]!), p(i, tube[k + 1]!), k > 5 ? '#141516' : '#3d4145', STUFF.plain)
  }
  for (const x of [-0.62, 0.62]) m.box(x, 0.45, -0.1, 0.26, 1.45, 2.3, OAK, STUFF.planks).box(x * 1.3, 0, 0.8, 0.22, 0.75, 0.75, IRON).box(x * 1.3, 0, -1, 0.22, 0.75, 0.75, IRON)
  return m.box(0, 0.35, -0.1, 1.4, 0.3, 3, OAK, STUFF.planks).build()
}

const EDGE_V = CANAL_HALF
const bridgeHalf = (b: number) => (b === 0 ? 6 : 3.5)
/** What of this stretch along the canal has a low wall: all of it up to the parapets of the bridges, which reach out to its far side. */
export function banked(from: number, to: number): [number, number][] {
  let left: [number, number][] = [[from, to]]
  for (const b of BRIDGES) { const h = bridgeHalf(b); left = left.flatMap(([a, c]) => ([[a, Math.min(c, b - h)], [Math.max(a, b + h), c]] as [number, number][]).filter(([p, q]) => q - p > 0.01)) }
  return left
}
/** The paved ground, open where the canal runs; quays, water and bridges. */
export function streets(): BufferGeometry {
  const m = new Mason(), us: number[] = [], vs = [-124, -112, -100, -88, -76, -64, CANAL - EDGE_V]
  for (let u = -290; u <= 290; u += 10) us.push(u)
  const south = [CANAL + EDGE_V, -30, -16, 0]
  for (let v = 20; v <= 360; v += 20) south.push(v)
  // Under the wall it ends, wherever the plan would have it.
  const put = (u: number, v: number, y = 0): V => {
    let [x, z] = warp(u, v)
    const r = Math.hypot(x, z - MIDDLE), most = RADIUS + 5
    if (r > most) { x *= most / r; z = MIDDLE + (z - MIDDLE) * most / r }
    return [x, y, Math.min(z, REAR + 5)]
  }
  for (const rows of [vs, south]) for (let j = 0; j + 1 < rows.length; j += 1) for (let i = 0; i + 1 < us.length; i += 1) {
    const a = put(us[i]!, rows[j + 1]!), b = put(us[i + 1]!, rows[j + 1]!), c = put(us[i + 1]!, rows[j]!), d = put(us[i]!, rows[j]!)
    if (size(less(a, c)) < 0.5 && size(less(b, d)) < 0.5) continue
    m.face(a, b, c, d, '#8a8275', STUFF.ground)
  }
  const n = CANAL - EDGE_V, s = CANAL + EDGE_V, HIGH = 0.85, OUT = 0.45
  // The street, the quay and all that stands along them bend in pieces of ten metres, at the same places.
  const quay = (u: number, v: number, y: number): V => {
    const from = Math.floor((u + 290) / 10) * 10 - 290, k = (u - from) / 10, p = put(from, v, y), q = put(from + 10, v, y)
    return [p[0] + (q[0] - p[0]) * k, y, p[2] + (q[2] - p[2]) * k]
  }
  for (let i = 0; i + 1 < us.length; i += 1) {
    const [u, w] = [us[i]!, us[i + 1]!]
    m.face(put(u, n, WATER - 1), put(w, n, WATER - 1), put(w, n), put(u, n), '#8f8878', STUFF.stone, { at: [u, 0] }).face(put(w, s, WATER - 1), put(u, s, WATER - 1), put(u, s), put(w, s), '#8f8878', STUFF.stone, { at: [-w, 0] })
      .face(put(u, s, WATER), put(w, s, WATER), put(w, n, WATER), put(u, n, WATER), '#33524e', STUFF.water)
    // A low wall on either side, but not where a bridge comes down.
    const mid = (u + w) / 2
    if (inside(...warp(mid, CANAL)) < 0) continue
    for (const v of [n - 0.25, s + 0.25]) for (const [f, t] of banked(u, w)) {
      const l = (x: number, y: number, off: number) => quay(x, v + off, y)
      m.face(l(f, 0, 0.2), l(t, 0, 0.2), l(t, HIGH, 0.2), l(f, HIGH, 0.2), '#a39b8a', STUFF.stone, { at: [f, 0] }).face(l(t, 0, -0.2), l(f, 0, -0.2), l(f, HIGH, -0.2), l(t, HIGH, -0.2), '#a39b8a', STUFF.stone, { at: [-t, 0] })
        .face(l(f, HIGH, 0.2), l(t, HIGH, 0.2), l(t, HIGH, -0.2), l(f, HIGH, -0.2), '#b5ad9b', STUFF.plain)
    }
  }
  for (const b of BRIDGES) {
    const half = bridgeHalf(b), l = (du: number, v: number, y: number) => quay(b + du, v, y)
    // In pieces like the street, or there would be a crack to see the water through.
    const cuts = [-half, ...us.map((u) => u - b).filter((d) => Math.abs(d) < half - 0.01), half]
    for (let i = 0; i + 1 < cuts.length; i += 1) m.face(l(cuts[i]!, s, 0), l(cuts[i + 1]!, s, 0), l(cuts[i + 1]!, n, 0), l(cuts[i]!, n, 0), '#8a8275', STUFF.ground)
    for (const v of [s, n]) m.face(l(-half, v + 0.4, -0.03), l(half, v + 0.4, -0.03), l(half, v - 0.4, -0.03), l(-half, v - 0.4, -0.03), '#8a8275', STUFF.ground)
    // The parapets, out to the far side of the low walls and as high as they are.
    const near = s + OUT, far = n - OUT, wall = '#a39b8a', top = '#b5ad9b'
    for (const side of [-1, 1]) {
      const o = side * half, i = side * (half - 0.4), [p, q] = side > 0 ? [near, far] : [far, near], [e, g] = side > 0 ? [i, o] : [o, i]
      m.face(l(o, p, -1.1), l(o, q, -1.1), l(o, q, HIGH), l(o, p, HIGH), wall, STUFF.stone).face(l(i, q, 0), l(i, p, 0), l(i, p, HIGH), l(i, q, HIGH), wall, STUFF.stone)
        .face(l(e, near, 0), l(g, near, 0), l(g, near, HIGH), l(e, near, HIGH), wall, STUFF.stone).face(l(g, far, 0), l(e, far, 0), l(e, far, HIGH), l(g, far, HIGH), wall, STUFF.stone)
        .face(l(e, near, HIGH), l(g, near, HIGH), l(g, far, HIGH), l(e, far, HIGH), top, STUFF.plain)
    }
  }
  return m.build()
}

const WELL = [-11.5, 13.5] as const
/** The church with its tower, and the well in the square. */
export function church(): BufferGeometry {
  const { x, z, wide, long, tower } = CHURCH, m = new Mason(), a = wide / 2, f = long / 2, stone = '#b3a994', at = (dx: number, y: number, dz: number): V => [x + dx, y, z + dz]
  m.box(x, 0, z, wide, 10, long, stone, STUFF.stone, 0, false)
  m.peak(at(-a, 10, f), at(a, 10, f), at(0, 21, f), stone, STUFF.stone, [0, 10]).peak(at(a, 10, -f), at(-a, 10, -f), at(0, 21, -f), stone, STUFF.stone, [0, 10]).roof(x, z, wide, long, 10, 21, 0.6, 0.3, true, 0.3)
  // Buttresses, and tall windows between them that shine after dark.
  for (let i = 0; i < 5; i += 1) for (const s of [-1, 1]) {
    m.box(x + s * (a + 0.5), 0, z - f + 1 + i * 7, 1.6, 8, 1.1, stone, STUFF.stone)
    if (i < 4) m.box(x + s * a, 2.6, z - f + 4.5 + i * 7, 0.5, 5.4, 1.7, '#3d5566', STUFF.lamp)
  }
  const t = z - f - 3.5
  m.box(x, 0, t, 9, 30, 9, stone, STUFF.stone).box(x, 20, t, 9.8, 0.8, 9.8, '#cbc1ab').box(x, 29.4, t, 10, 1, 10, '#cbc1ab')
  for (const [dx, dz, w, d] of [[4.6, 0, 0.3, 2.2], [-4.6, 0, 0.3, 2.2], [0, -4.6, 2.2, 0.3], [0, 4.6, 2.2, 0.3]] as const) m.box(x + dx, 22.4, t + dz, w, 5, d, '#2d2a28').box(x + dx * 0.99, 14.6, t + dz * 0.99, w * 1.5, 3.3, d * 1.5, '#efe2bd', STUFF.lamp)
  const top = (dx: number, dz: number): V => [x + dx * 4.7, 30.4, t + dz * 4.7], tip: V = [x, tower, t]
  for (const [p, q] of [[top(-1, 1), top(1, 1)], [top(1, 1), top(1, -1)], [top(1, -1), top(-1, -1)], [top(-1, -1), top(-1, 1)]] as const) m.peak(p, q, tip, '#ffffff', STUFF.roof, [0, 0])
  m.box(x, 0, z + f + 0.1, 3.4, 5, 0.8, '#4d321f', STUFF.planks)
  // The well.
  const [wx, wz] = WELL
  for (let i = 0; i < 12; i += 1) {
    const p = (k: number, r: number, y: number): V => { const g = k / 12 * Math.PI * 2; return [wx + Math.sin(g) * r, y, wz + Math.cos(g) * r] }
    m.face(p(i, 1.5, 0), p(i + 1, 1.5, 0), p(i + 1, 1.5, 0.95), p(i, 1.5, 0.95), '#a39b8a', STUFF.stone, { at: [i * 0.785, 0] }).face(p(i + 1, 1.1, 0.3), p(i, 1.1, 0.3), p(i, 1.1, 0.95), p(i + 1, 1.1, 0.95), '#6f685b', STUFF.plain)
      .face(p(i, 1.5, 0.95), p(i + 1, 1.5, 0.95), p(i + 1, 1.1, 0.95), p(i, 1.1, 0.95), '#b5ad9b', STUFF.plain).face(p(i, 1.12, 0.45), p(i + 1, 1.12, 0.45), p(i + 1, 0.02, 0.45), p(i, 0.02, 0.45), '#33524e', STUFF.water)
  }
  for (const s of [-1.25, 1.25]) m.box(wx + s, 0.9, wz, 0.18, 2, 0.18, '#5a3a22')
  return m.roof(wx, wz, 3.2, 2, 2.8, 3.7, 0.3, 0.2, false, 0.12).build()
}

/** Along the top of the wall in front: huts for the watch. */
export const hut = () => new Mason().box(0, 0, 0, 5, 3, 4, '#b7a88c', STUFF.planks).box(0, 0.2, 2.02, 1, 2, 0.12, '#33261b').roof(0, 0, 5, 4, 3, 4.8, 0.5, 0.4).build()
export const lamp = () => new Mason().box(0, 0, 0, 0.42, 0.35, 0.42, '#6f685b').box(0, 0.35, 0, 0.17, 2.9, 0.17, '#2e3134').box(0.45, 3.05, 0, 0.9, 0.13, 0.13, '#2e3134').box(0.78, 2.35, 0, 0.36, 0.55, 0.36, '#ffd890', STUFF.lamp).box(0.78, 2.9, 0, 0.5, 0.13, 0.5, '#2e3134').build()
export function stall(): BufferGeometry {
  const m = new Mason()
  for (const x of [-1.5, 1.5]) for (const z of [-0.95, 0.95]) m.box(x, 0, z, 0.12, z > 0 ? 2.1 : 2.6, 0.12, '#6d4a30')
  m.box(0, 0.55, 0.3, 2.9, 0.35, 1.2, '#8a6242', STUFF.planks)
  for (const [x, c] of [[-1, '#b2452e'], [-0.2, '#c99a3a'], [0.6, '#6f8f45'], [1.2, '#b9713a']] as const) m.box(x, 0.9, 0.3, 0.6, 0.2, 0.8, c)
  // The awning hangs over the counter.
  const a: V = [-1.7, 2.05, 1.35], b: V = [1.7, 2.05, 1.35], c: V = [1.7, 2.68, -1.05], d: V = [-1.7, 2.68, -1.05]
  return m.face(b, c, d, a, '#ffffff', STUFF.plain, { flag: 1 }).face(a, d, c, b, '#7a5a44', STUFF.plain).build()
}
export function barrel(): BufferGeometry {
  const m = new Mason(), rows = [[0, 0.3], [0.45, 0.38], [0.9, 0.3]] as const
  for (let i = 0; i < 10; i += 1) {
    const p = (k: number, r: number, y: number): V => { const g = k / 10 * Math.PI * 2; return [Math.sin(g) * r, y, Math.cos(g) * r] }
    for (let j = 0; j < 2; j += 1) { const [y, r] = rows[j]!, [y2, r2] = rows[j + 1]!; m.face(p(i, r, y), p(i + 1, r, y), p(i + 1, r2, y2), p(i, r2, y2), '#7a5232', STUFF.planks) }
    m.face(p(i, 0.3, 0.9), p(i + 1, 0.3, 0.9), p(i + 1, 0.01, 0.9), p(i, 0.01, 0.9), '#8a6242', STUFF.plain)
  }
  return m.build()
}
/** A pennant that flies from the origin toward +x, in as many pieces as it takes to wave. */
export function pennant(long: number, high: number): BufferGeometry {
  const m = new Mason(), n = 9
  for (let i = 0; i < n; i += 1) {
    const x = i / n * long, y = (i + 1) / n * long, h = (t: number) => high * (1 - 0.72 * t / long)
    m.face([x, -h(x) / 2, 0], [y, -h(y) / 2, 0], [y, h(y) / 2, 0], [x, h(x) / 2, 0], '#ffffff', STUFF.cloth, { at: [x, 0] })
      // And its other side.
      .face([y, -h(y) / 2, 0], [x, -h(x) / 2, 0], [x, h(x) / 2, 0], [y, h(y) / 2, 0], '#ffffff', STUFF.cloth)
  }
  const g = m.build(), spot = g.getAttribute('aSpot'), p = g.getAttribute('position')
  for (let i = 0; i < spot.count; i += 1) spot.setXYZW(i, p.getX(i), p.getY(i) + high, long, 0)
  return g
}
export const pole = (high: number) => new Mason().box(0, 0, 0, 0.3, high, 0.3, '#5b4634').build()

/** Something nobody can walk through: the middle of a box, half its sides, and how it is turned. */
export interface Block { at: V; half: V; turn: number }
/** All of it as solid boxes: buildings, the wall, the quays, and what stands in the streets. */
export function barriers({ list }: Bulks, { trees, lamps, stalls, barrels }: Plan): Block[] {
  const out: Block[] = [], put = (x: number, z: number, wide: number, deep: number, high: number, turn = 0) => out.push({ at: [x, high / 2 - 1, z], half: [wide / 2, high / 2 + 1, deep / 2], turn })
  for (const b of list) if (b.eaves < WALL + 3) put(b.x, b.z, b.wide, b.deep, b.eaves, b.turn)
  const round = 96, deep = 5, r = RADIUS + deep / 2 - SKIRT - 0.2, wide = 2 * Math.PI * (RADIUS + deep) / round + 0.4
  for (let i = 0; i < round; i += 1) { const a = i / round * Math.PI * 2, z = MIDDLE - Math.cos(a) * r; if (z < REAR + 12) put(Math.sin(a) * r, z, wide, deep, WALL, -a) }
  for (const s of [-1, 1]) for (const a of [0, 0.7854]) put(s * TOWER.x, MIDDLE + TOWER.z, TOWER.r * 1.85, TOWER.r * 1.85, WALL, a)
  put(0, REAR + deep / 2 - SKIRT - 0.2, RADIUS * 2, deep, WALL)
  const rail = (a: readonly [number, number], b: readonly [number, number]) => put((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, Math.hypot(b[0] - a[0], b[1] - a[1]) + 0.2, 0.6, 3, -Math.atan2(b[1] - a[1], b[0] - a[0]))
  // Along the canal, open at the bridges.
  for (const v of [CANAL - CANAL_HALF - 0.35, CANAL + CANAL_HALF + 0.35]) for (let u = -290; u < 290; u += 5) {
    if (inside(...warp(u + 2.5, v)) > -4) for (const [f, t] of banked(u, u + 5)) rail(warp(f, v), warp(t, v))
  }
  for (const b of BRIDGES) for (const s of [-1, 1]) { const u = b + s * (b === 0 ? 6.1 : 3.6); rail(warp(u, CANAL - CANAL_HALF - 0.4), warp(u, CANAL + CANAL_HALF + 0.4)) }
  put(WELL[0], WELL[1], 2.9, 2.9, 3)
  for (const t of trees) put(t.x, t.z, 0.09 * t.size, 0.09 * t.size, 4, t.turn)
  for (const t of lamps) put(t.x, t.z, 0.4, 0.4, 3)
  for (const t of stalls) put(t.x, t.z, 3.1, 2, 2.6, t.turn)
  for (const t of barrels) put(t.x, t.z, 0.66, 0.66, 0.9)
  return out
}
