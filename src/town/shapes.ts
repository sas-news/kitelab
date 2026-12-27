import { BufferGeometry, Color, Float32BufferAttribute, Vector3 } from 'three'
import { STUFF } from './paint'
import { BRIDGES, CANAL, CANAL_HALF, CHURCH, HOUSES, type HouseKind, inside, MIDDLE, RADIUS, REAR, THICK, WALL, WATER, warp } from './plan'

type V = readonly [number, number, number]
const add = (a: V, b: V, t = 1): V => [a[0] + b[0] * t, a[1] + b[1] * t, a[2] + b[2] * t]
const less = (a: V, b: V): V => add(a, b, -1), size = (a: V) => Math.hypot(...a)
/** Puts faces together that know how many metres of what they are. */
export class Mason {
  private readonly position: number[] = []
  private readonly normal: number[] = []
  private readonly tone: number[] = []
  private readonly spot: number[] = []
  private readonly c = new Color()
  /** Four corners, against the clock as seen from outside; `at` is where the first one lies on the face, `wide` how wide the whole face is. */
  face(a: V, b: V, c: V, d: V, color: string, stuff: number, { at = [0, 0] as readonly [number, number], wide = size(less(b, a)), flag = 0 } = {}): this {
    const u = less(b, a), v = less(d, a), n = new Vector3(...u).cross(new Vector3(...v)).normalize(), ul = size(u) || 1, along = (p: V): [number, number] => {
      // In metres along the lower edge and across it.
      const q = less(p, a), x = (q[0] * u[0] + q[1] * u[1] + q[2] * u[2]) / ul
      return [at[0] + x, at[1] + Math.sqrt(Math.max(0, q[0] ** 2 + q[1] ** 2 + q[2] ** 2 - x * x))]
    }
    this.c.set(color)
    for (const p of [a, b, c, a, c, d]) { this.position.push(...p); this.normal.push(n.x, n.y, n.z); this.tone.push(this.c.r, this.c.g, this.c.b, stuff); this.spot.push(...along(p), wide, flag) }
    return this
  }
  /** Three corners, the first two level. */
  peak(a: V, b: V, top: V, color: string, stuff: number, at: readonly [number, number], flag = 0): this {
    const wide = size(less(b, a)), u = less(b, a), n = new Vector3(...u).cross(new Vector3(...less(top, a))).normalize(), q = less(top, a), x = (q[0] * u[0] + q[1] * u[1] + q[2] * u[2]) / wide
    this.c.set(color)
    for (const [p, s, t] of [[a, 0, 0], [b, wide, 0], [top, x, Math.sqrt(Math.max(0, size(q) ** 2 - x * x))]] as const) { this.position.push(...p); this.normal.push(n.x, n.y, n.z); this.tone.push(this.c.r, this.c.g, this.c.b, stuff); this.spot.push(at[0] + s, at[1] + t, wide, flag) }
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
    g.setAttribute('aTone', new Float32BufferAttribute(this.tone, 4)); g.setAttribute('aSpot', new Float32BufferAttribute(this.spot, 4))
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

const PALE = '#b9b1a1', DARK = '#8d8678'
/** A stretch of wall: `at` gives the inner face, `out` the way outward, for each corner along it. */
function stretch(m: Mason, corners: { x: number; z: number; ox: number; oz: number; s: number }[]): void {
  const p = ({ x, z, ox, oz }: typeof corners[number], deep: number, y: number): V => [x + ox * deep, y, z + oz * deep]
  const LIP = 1, RAIL = 1.3
  for (let i = 0; i + 1 < corners.length; i += 1) {
    const a = corners[i]!, b = corners[i + 1]!, long = b.s - a.s, put = (l: V, r: V, r2: V, l2: V, s: number, y: number, color = PALE) => m.face(l, r, r2, l2, color, STUFF.stone, { at: [s, y], wide: long, flag: 2 })
    // Seen from inside, `b` lies to the right of `a`.
    put(p(a, 0, 0), p(b, 0, 0), p(b, 0, WALL + RAIL), p(a, 0, WALL + RAIL), a.s, 0)
    put(p(b, THICK, -6), p(a, THICK, -6), p(a, THICK, WALL + RAIL), p(b, THICK, WALL + RAIL), -b.s, -6)
    m.face(p(a, LIP, WALL), p(b, LIP, WALL), p(b, THICK - LIP, WALL), p(a, THICK - LIP, WALL), DARK, STUFF.stone, { flag: 0, at: [a.s, 0] })
    for (const [from, to] of [[0, LIP], [THICK - LIP, THICK]] as const) {
      m.face(p(a, from, WALL + RAIL), p(b, from, WALL + RAIL), p(b, to, WALL + RAIL), p(a, to, WALL + RAIL), PALE, STUFF.stone, { at: [a.s, 0] })
      const inner = from === 0
      if (inner) m.face(p(b, to, WALL), p(a, to, WALL), p(a, to, WALL + RAIL), p(b, to, WALL + RAIL), DARK, STUFF.stone, { at: [a.s, 0] })
      else m.face(p(a, from, WALL), p(b, from, WALL), p(b, from, WALL + RAIL), p(a, from, WALL + RAIL), DARK, STUFF.stone, { at: [a.s, 0] })
    }
  }
}
/** The wall round the bay, with the gate in it. */
export function townWall(): BufferGeometry {
  const m = new Mason(), end = Math.acos((REAR - MIDDLE) / -RADIUS), steps = 150
  // From the west round by the north to the east, so that the next corner is to the right for those inside.
  stretch(m, Array.from({ length: steps + 1 }, (_, i) => { const a = -end + 2 * end * i / steps, ox = Math.sin(a), oz = -Math.cos(a); return { x: ox * RADIUS, z: MIDDLE + oz * RADIUS, ox, oz, s: a * RADIUS } }))
  const half = RADIUS * Math.sin(end)
  stretch(m, Array.from({ length: 13 }, (_, i) => ({ x: half - i / 12 * half * 2, z: REAR, ox: 0, oz: 1, s: i / 12 * half * 2 })))
  // The gates: strong piers, a lintel, oak doors with iron, and over them what the town lives for.
  for (const [z, s, high] of [[MIDDLE - RADIUS, 1, 0], [MIDDLE - RADIUS - THICK, -1, -0.5], [REAR, -1, 0]] as const) {
    for (const x of [-9.5, 9.5]) m.box(x, high, z + s * 1.4, 5, 25, 5.2, '#a89f8e', STUFF.stone)
    m.box(0, 19, z + s * 1.4, 14, 6, 4.4, '#a89f8e', STUFF.stone).face([7, 19, z + s * 3.6], [-7, 19, z + s * 3.6], [-7, 19, z], [7, 19, z], '#6f685b', STUFF.plain)
    m.box(0, 25, z + s * 1.4, 26, 1.6, 6, '#c4bba8', STUFF.stone)
    const d = z + s * 0.9, l = -7 * s
    m.face([l, high, d], [-l, high, d], [-l, 19, d], [l, 19, d], '#5a3a22', STUFF.planks)
    for (const y of [2.5, 7.5, 12.5, 17]) m.box(0, y, d + s * 0.1, 14, 0.7, 0.5, '#33363a')
    m.box(0, 0, d + s * 0.15, 0.7, 19, 0.6, '#33363a')
    // A kite, cut from one stone.
    const y = 34, front = z + s * 1.2, corner = ([x, h]: readonly [number, number], q = front): V => [x * s, y + h, q], [t, r, b, w] = [[0, 6], [4.2, 1.2], [0, -7], [-4.2, 1.2]] as const
    m.face(corner(b), corner(r), corner(t), corner(w), '#b0573d', STUFF.plain)
    for (const [p, q] of [[b, r], [r, t], [t, w], [w, b]] as const) m.face(corner(q), corner(p), corner(p, z), corner(q, z), '#8d8678', STUFF.plain)
    for (let i = 0; i < 3; i += 1) m.box((i % 2 ? 1 : -1) * 0.9 * s, y - 8.6 - i * 1.9, z + s * 0.5, 1.5, 0.9, 1, '#d2c9b4')
  }
  return m.build()
}
/** The long wall that the town juts out from, bending away on both sides. For lenses only: nobody inside can see it. */
export function longWall(): BufferGeometry {
  const m = new Mason(), start = Math.sqrt(RADIUS ** 2 - (REAR - MIDDLE) ** 2) + THICK * 0.4
  const line = (side: number) => Array.from({ length: 56 }, (_, i) => { const far = 70 * i, x = side * (start + far); return { x, z: REAR + far * far / 15000, ox: 0, oz: 1, s: far } })
  // Its inner side, where the towns are, looks south; toward the sea it is as smooth as the rest.
  for (const side of [1, -1]) { const l = line(side); stretch(m, side > 0 ? l.reverse().map((c, i) => ({ ...c, s: i * 70 })) : l) }
  return m.build()
}

const EDGE_V = CANAL_HALF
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
  const n = CANAL - EDGE_V, s = CANAL + EDGE_V
  for (let i = 0; i + 1 < us.length; i += 1) {
    const [u, w] = [us[i]!, us[i + 1]!]
    m.face(put(u, n, WATER - 1), put(w, n, WATER - 1), put(w, n), put(u, n), '#8f8878', STUFF.stone, { at: [u, 0] }).face(put(w, s, WATER - 1), put(u, s, WATER - 1), put(u, s), put(w, s), '#8f8878', STUFF.stone, { at: [-w, 0] })
      .face(put(u, s, WATER), put(w, s, WATER), put(w, n, WATER), put(u, n, WATER), '#33524e', STUFF.water)
    // A low wall on either side, but not where a bridge comes down.
    const mid = (u + w) / 2
    if (BRIDGES.some((b) => Math.abs(b - mid) < 7) || inside(...warp(mid, CANAL)) < 0) continue
    for (const v of [n - 0.25, s + 0.25]) {
      const l = (x: number, y: number, off: number) => put(x, v + off, y)
      m.face(l(u, 0, 0.2), l(w, 0, 0.2), l(w, 0.8, 0.2), l(u, 0.8, 0.2), '#a39b8a', STUFF.stone, { at: [u, 0] }).face(l(w, 0, -0.2), l(u, 0, -0.2), l(u, 0.8, -0.2), l(w, 0.8, -0.2), '#a39b8a', STUFF.stone, { at: [-w, 0] })
        .face(l(u, 0.8, 0.2), l(w, 0.8, 0.2), l(w, 0.8, -0.2), l(u, 0.8, -0.2), '#b5ad9b', STUFF.plain)
    }
  }
  for (const b of BRIDGES) {
    const half = b === 0 ? 6 : 3.5, l = (du: number, v: number, y: number) => put(b + du, v, y)
    m.face(l(-half, s, 0), l(half, s, 0), l(half, n, 0), l(-half, n, 0), '#8a8275', STUFF.ground)
    for (const side of [-1, 1]) {
      const o = side * half, i = side * (half - 0.4), [p, q] = side > 0 ? [s, n] : [n, s]
      m.face(l(o, p, -1.1), l(o, q, -1.1), l(o, q, 0.95), l(o, p, 0.95), '#9d9585', STUFF.stone).face(l(i, q, 0), l(i, p, 0), l(i, p, 0.95), l(i, q, 0.95), '#9d9585', STUFF.stone)
      const [e, g] = side > 0 ? [i, o] : [o, i]
      m.face(l(e, s, 0.95), l(g, s, 0.95), l(g, n, 0.95), l(e, n, 0.95), '#b5ad9b', STUFF.plain)
    }
  }
  return m.build()
}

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
  const [wx, wz] = [-11.5, 13.5]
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
  }
  const g = m.build(), spot = g.getAttribute('aSpot'), p = g.getAttribute('position')
  for (let i = 0; i < spot.count; i += 1) spot.setXYZW(i, p.getX(i), p.getY(i) + high, long, 0)
  return g
}
export const pole = (high: number) => new Mason().box(0, 0, 0, 0.3, high, 0.3, '#5b4634').build()

/** What nobody can walk through: house fronts, the wall, the church, the quays. Upright faces only, as plain triangles. */
export function barriers(blocks: readonly { x: number; z: number; turn: number; wide: number; deep: number }[]): BufferGeometry {
  const position: number[] = [], wall = (ax: number, az: number, bx: number, bz: number, high: number) => position.push(ax, -1, az, bx, -1, bz, bx, high, bz, ax, -1, az, bx, high, bz, ax, high, az)
  for (const { x, z, turn, wide, deep } of blocks) {
    const c = Math.cos(turn), s = Math.sin(turn), at = (a: number, b: number) => [x + a * c + b * s, z - a * s + b * c] as const, w = wide / 2, d = deep / 2
    const four = [at(-w, d), at(w, d), at(w, -d), at(-w, -d)]
    four.forEach((p, i) => { const q = four[(i + 1) % 4]!; wall(...p, ...q, 4) })
  }
  const round = 96, r = RADIUS - 0.6
  for (let i = 0; i < round; i += 1) { const p = (k: number) => { const a = k / round * Math.PI * 2; return [Math.sin(a) * r, Math.min(REAR - 0.6, MIDDLE - Math.cos(a) * r)] as const }; wall(...p(i), ...p(i + 1), 30) }
  // Along the canal, open at the bridges.
  for (const v of [CANAL - CANAL_HALF - 0.25, CANAL + CANAL_HALF + 0.25]) for (let u = -290; u < 290; u += 5) {
    if (!BRIDGES.some((b) => Math.abs(b - u - 2.5) < (b === 0 ? 6 : 4))) wall(...warp(u, v), ...warp(u + 5, v), 3)
  }
  for (const b of BRIDGES) for (const s of [-1, 1]) { const u = b + s * (b === 0 ? 5.8 : 3.4); wall(...warp(u, CANAL - CANAL_HALF - 0.4), ...warp(u, CANAL + CANAL_HALF + 0.4), 3) }
  const g = new BufferGeometry()
  g.setAttribute('position', new Float32BufferAttribute(position, 3))
  return g
}
