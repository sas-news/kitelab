import {
  BoxGeometry, type BufferGeometry, Color, ConeGeometry, CylinderGeometry, Euler, Float32BufferAttribute, BufferGeometry as Geometry, IcosahedronGeometry, InstancedMesh, LatheGeometry, Matrix4, Mesh, type Material, Quaternion, SphereGeometry, Vector2, Vector3,
} from 'three'
import { BOWL, CASTLE, heightAt, LAKE, type Land, radiusOf, random, SEA } from './land'

/** Walls with this much `glow` have rows of windows, painted on where they are drawn. */
const WINDOWS = 2
/**
 * Several shapes in one, coloured by corner; `glow` is how much shines by itself after dark.
 * Kilometres away a hand's breadth between two faces is nothing, and they would flicker: what lies
 * on a wall must be part of it, never a second face just in front.
 */
class Shape {
  private readonly position: number[] = []
  private readonly normal: number[] = []
  private readonly color: number[] = []
  add(part: BufferGeometry, color: string, at: [number, number, number] = [0, 0, 0], turn: [number, number, number] = [0, 0, 0], scale: [number, number, number] = [1, 1, 1], glow = 0): this {
    const g = part.index ? part.toNonIndexed() : part
    g.applyMatrix4(new Matrix4().compose(new Vector3(...at), new Quaternion().setFromEuler(new Euler(...turn)), new Vector3(...scale)))
    const p = g.getAttribute('position'), n = g.getAttribute('normal'), c = new Color(color)
    for (let i = 0; i < p.count; i += 1) { this.position.push(p.getX(i), p.getY(i), p.getZ(i)); this.normal.push(n.getX(i), n.getY(i), n.getZ(i)); this.color.push(c.r, c.g, c.b, glow) }
    part.dispose(); g.dispose()
    return this
  }
  build(): BufferGeometry {
    const g = new Geometry()
    g.setAttribute('position', new Float32BufferAttribute(this.position, 3))
    g.setAttribute('normal', new Float32BufferAttribute(this.normal, 3))
    g.setAttribute('aTone', new Float32BufferAttribute(this.color, 4))
    return g
  }
}
export const box = (x: number, y: number, z: number) => new BoxGeometry(x, y, z)
/** Boxes of one width on top of each other, from `y` up: height, colour, glow. */
const stack = (s: Shape, w: number, d: number, x: number, y: number, z: number, parts: [number, string, number?][]) => {
  for (const [h, color, glow] of parts) { s.add(box(w, h, d), color, [x, y + h / 2, z], [0, 0, 0], [1, 1, 1], glow ?? 0); y += h }
  return s
}

/** Leaves to a tree, as far as one can tell them apart. */
const MANY = 420
/** Nearer than this to the closest tree of a lot it has its leaves, metres; and a little to spare, so that it does not go to and fro. */
const LEAFY = 95, SPARE = 12
/** Single leaves, or rather sprays of them, about a point, turned toward the light as the crown is. */
function leaves(count: number, put: (i: number, at: Vector3, out: Vector3, tone: Color) => number, seed: number): BufferGeometry {
  const next = random(seed), position: number[] = [], normal: number[] = [], color: number[] = []
  const at = new Vector3(), out = new Vector3(), u = new Vector3(), v = new Vector3(), p = new Vector3(), tone = new Color()
  for (let i = 0; i < count; i += 1) {
    const size = put(i, at, out, tone)
    // Any way round, but rather flat against the crown than on edge to it.
    u.set(next() - 0.5, next() - 0.5, next() - 0.5).cross(out).normalize()
    v.crossVectors(out, u).addScaledVector(out, (next() - 0.5) * 1.1).normalize()
    const turn = next() * 6.28
    for (let k = 0; k < 3; k += 1) {
      const a = turn + k * 2.094, r = size * (0.7 + 0.6 * next())
      p.copy(at).addScaledVector(u, Math.cos(a) * r).addScaledVector(v, Math.sin(a) * r)
      position.push(p.x, p.y, p.z); normal.push(out.x, out.y, out.z); color.push(tone.r, tone.g, tone.b, 0)
    }
  }
  const g = new Geometry()
  g.setAttribute('position', new Float32BufferAttribute(position, 3)); g.setAttribute('normal', new Float32BufferAttribute(normal, 3)); g.setAttribute('aTone', new Float32BufferAttribute(color, 4))
  return g
}
const join = (...parts: BufferGeometry[]): BufferGeometry => {
  const g = new Geometry()
  for (const [name, size] of [['position', 3], ['normal', 3], ['aTone', 4]] as const) g.setAttribute(name, new Float32BufferAttribute(parts.flatMap((p) => [...p.getAttribute(name).array]), size))
  for (const p of parts) p.dispose()
  return g
}

const BOUGHS = [[0, 0.56, 0, 0.27], [0.19, 0.5, 0.07, 0.19], [-0.17, 0.52, 0.11, 0.2], [-0.03, 0.49, -0.2, 0.19], [0.06, 0.78, 0.02, 0.18], [0.12, 0.66, -0.14, 0.17], [-0.12, 0.7, -0.05, 0.18]] as const
/**
 * A lump of a crown, uneven and closed, lighter where the light falls. Single leaves are finer than
 * the picture from a hundred metres on, and sparkle; this has nothing that could.
 */
function lump(r: number, fine: number, at: [number, number, number], low: Color, high: Color): BufferGeometry {
  const g = new IcosahedronGeometry(r, fine), p = g.getAttribute('position'), n = g.getAttribute('normal'), tone: number[] = [], v = new Vector3(), c = new Color()
  for (let i = 0; i < p.count; i += 1) {
    v.fromBufferAttribute(p, i)
    // The same for corners that lie together, so that it stays closed.
    const hash = Math.sin(Math.round(v.x / r * 50) * 12.9 + Math.round(v.y / r * 50) * 78.2 + Math.round(v.z / r * 50) * 37.7 + at[0] * 91) * 43758.5, own = hash - Math.floor(hash)
    v.multiplyScalar(0.88 + 0.24 * own)
    const out = v.clone().normalize()
    p.setXYZ(i, v.x + at[0], v.y + at[1], v.z + at[2]); n.setXYZ(i, out.x, out.y, out.z)
    c.lerpColors(low, high, Math.min(1, Math.max(0, (v.y + at[1] - 0.36) * 1.2 + (own - 0.5) * 0.3)))
    tone.push(c.r, c.g, c.b, 0)
  }
  g.deleteAttribute('uv')
  g.setAttribute('aTone', new Float32BufferAttribute(tone, 4))
  return g
}
/** How a tree is made: with leaves, from some way off, or as one of a wood a kilometre away. */
type Make = 'leaves' | 'crown' | 'lumps'
/** A crown of several uneven masses, lighter toward the top. One metre tall. */
export function broadleaf(make: Make): BufferGeometry {
  const s = new Shape(), next = random(9), low = new Color('#35592f'), high = new Color('#7ba052')
  if (make !== 'leaves') {
    const dark = new Color('#456b38'), light = new Color('#84ab58'), fine = make === 'crown' ? 1 : 0
    if (fine) s.add(new CylinderGeometry(0.02, 0.045, 0.5, 5, 1, true), '#5d4733', [0, 0.25, 0])
    return join(s.build(), lump(0.33, fine, [0, 0.58, 0], dark, light), lump(0.23, 0, [-0.17, 0.51, 0.1], dark, light), lump(0.23, 0, [0.17, 0.5, -0.06], dark, light), lump(0.22, 0, [0.05, 0.78, 0.02], dark, light))
  }
  s.add(new CylinderGeometry(0.018, 0.045, 0.5, 5, 1, true), '#5d4733', [0, 0.25, 0])
  for (const [x, y, z, r] of BOUGHS.slice(0, 5)) s.add(new IcosahedronGeometry(r * 0.86, 0), '#2c4a27', [x, y, z], [0, next() * 6, 0])
  const centre = new Vector3(0, 0.5, 0)
  return join(s.build(), leaves(MANY, (i, at, out, tone) => {
    const [x, y, z, r] = BOUGHS[i % BOUGHS.length]!, a = next() * 6.283, h = next() * 1.7 - 0.7, w = Math.sqrt(Math.max(0, 1 - h * h))
    out.set(Math.cos(a) * w, h, Math.sin(a) * w)
    at.set(x, y, z).addScaledVector(out, r * (0.86 + 0.24 * next()))
    out.add(centre.clone().subVectors(at, centre).normalize()).normalize()
    tone.lerpColors(low, high, Math.min(1, Math.max(0, (at.y - 0.36) * 1.35 + (next() - 0.5) * 0.45)))
    return 0.062 + 0.02 * next()
  }, 21))
}
export function fir(make: Make): BufferGeometry {
  if (make !== 'leaves') {
    const near = make === 'crown', s = new Shape().add(new CylinderGeometry(0.02, 0.028, 0.24, 5, 1, true), '#54402f', [0, 0.1, 0]), tiers = near ? 5 : 3
    for (let i = 0; i < tiers; i += 1) {
      const t = i / tiers, tall = near ? 0.34 : 0.46
      s.add(new ConeGeometry(0.235 * (1 - t * 0.86), tall, near ? 8 : 5, 1, true), ['#35593f', '#3a6044', '#406948', '#48744f', '#528057'][near ? i : i * 2]!, [0, 0.16 + tall / 2 + t * 0.8 * (near ? 0.76 : 0.72), 0], [0, i * 0.5, 0])
    }
    return s.build()
  }
  const s = new Shape().add(new CylinderGeometry(0.008, 0.028, 0.96, 5, 1, true), '#54402f', [0, 0.48, 0])
  s.add(new ConeGeometry(0.13, 0.8, 7, 1, true), '#1f3a2a', [0, 0.54, 0])
  const next = random(5), low = new Color('#234031'), high = new Color('#4b7650')
  // Tier on tier of drooping branches, shorter toward the top.
  return join(s.build(), leaves(MANY, (i, at, out, tone) => {
    const tier = Math.floor(i / MANY * 13), y = 0.15 + tier * 0.064, long = 0.24 * (1 - tier / 13.5) ** 0.85, a = next() * 6.283, t = 0.3 + 0.7 * Math.sqrt(next())
    at.set(Math.cos(a) * long * t, y + 0.075 * (1 - t) - 0.02 * next(), Math.sin(a) * long * t)
    out.set(Math.cos(a) * 0.8, 0.75, Math.sin(a) * 0.8).normalize()
    tone.lerpColors(low, high, Math.min(1, t * 0.55 + 0.45 * next()))
    return (0.026 + 0.03 * (1 - tier / 13)) * (0.8 + 0.5 * next())
  }, 31))
}

/** One metre each way; the roof keeps its pitch by being part of the height. */
function house(): BufferGeometry {
  const roof = new Geometry(), e = 0.56
  roof.setAttribute('position', new Float32BufferAttribute([-e, 0.66, e, e, 0.66, e, e, 1, 0, -e, 0.66, e, e, 1, 0, -e, 1, 0, e, 0.66, -e, -e, 0.66, -e, -e, 1, 0, e, 0.66, -e, -e, 1, 0, e, 1, 0, e, 0.66, e, e, 0.66, -e, e, 1, 0, -e, 0.66, -e, -e, 0.66, e, -e, 1, 0], 3))
  roof.computeVertexNormals()
  return new Shape().add(box(1, 0.86, 1), '#ffffff', [0, 0.27, 0], [0, 0, 0], [1, 1, 1], WINDOWS).add(roof, '#59606b').build()
}
const tower = () => new Shape().add(box(1, 1.1, 1), '#c9ced2', [0, 0.45, 0], [0, 0, 0], [1, 1, 1], WINDOWS).add(box(0.4, 0.06, 0.4), '#8f979d', [0.1, 1.03, 0.1]).build()

/** A gabled roof over a floor of `w` by `d` metres, its ridge along x. */
function gable(w: number, d: number, tall: number, eaves = 0.8): BufferGeometry {
  const g = new Geometry(), x = w / 2 + eaves, z = d / 2 + eaves, y = -eaves * tall / (d / 2)
  g.setAttribute('position', new Float32BufferAttribute([-x, y, z, x, y, z, x, tall, 0, -x, y, z, x, tall, 0, -x, tall, 0, x, y, -z, -x, y, -z, -x, tall, 0, x, y, -z, -x, tall, 0, x, tall, 0, x, y, z, x, y, -z, x, tall, 0, -x, y, -z, -x, y, z, -x, tall, 0], 3))
  g.computeVertexNormals()
  return g
}
/** In metres, the front toward z: a house with a wing and a chimney; a barn with its silo; a cabin of logs. */
export const farmhouse = (roof: string) => new Shape().add(box(12, 6, 8), '#ffffff', [0, 2, 0], [0, 0, 0], [1, 1, 1], WINDOWS).add(gable(12, 8, 4), roof, [0, 5, 0])
  .add(box(6, 4.4, 6), '#f4efe4', [-6.5, 1.2, 4.5], [0, 0, 0], [1, 1, 1], WINDOWS).add(gable(6, 6, 2.6), roof, [-6.5, 3.4, 4.5], [0, Math.PI / 2, 0]).add(box(1.1, 3.4, 1.1), '#94604c', [3.4, 8.2, -1.2]).build()
export const barn = () => new Shape().add(box(18, 7, 11), '#a5402f', [0, 2.5, 0]).add(gable(18, 11, 5.5), '#6c6f73', [0, 6, 0]).add(box(0.8, 4.6, 5), '#efe7d8', [9.1, 1.8, 0]).add(new CylinderGeometry(2.6, 2.6, 13, 12), '#c9cdd0', [-12.5, 6, -2]).add(new SphereGeometry(2.6, 12, 6, 0, 6.3, 0, 1.6), '#aab0b5', [-12.5, 12.5, -2]).build()
const cabin = () => new Shape().add(box(8, 4.4, 7), '#8a6242', [0, 1.6, 0], [0, 0, 0], [1, 1, 1], WINDOWS).add(gable(8, 7, 4.6, 1.2), '#3f4a45', [0, 3.8, 0]).add(box(9.5, 0.4, 3), '#a98560', [0, 0.2, 5]).build()

/** White walls in five storeys under curved grey roofs, on a stone base. */
function castle(): BufferGeometry {
  const s = new Shape()
  const frustum = (bottom: number, top: number, tall: number) => new CylinderGeometry(top / Math.SQRT2, bottom / Math.SQRT2, tall, 4, 1).rotateY(Math.PI / 4)
  s.add(frustum(64, 50, 16), '#86827a', [0, 0, 0]).add(frustum(34, 28, 8), '#7b776f', [-34, -4, 8])
  let y = 8
  for (let i = 0; i < 5; i += 1) {
    const w = 38 - i * 6.6, d = w * 0.82
    stack(s, w, d, 0, y, 0, [[3, '#f4f1e8'], [1.6, '#4a525b', 0.9], [2.4, '#f4f1e8']])
    s.add(frustum(w + 8, w - 3, 3.4), '#4a545e', [0, y + 8, 0], [0, 0, 0], [1, 1, 0.84])
    if (i % 2 === 0) for (const side of [-1, 1]) s.add(new CylinderGeometry(0.01, w * 0.2, 5, 3).rotateX(-Math.PI / 2 * 0), '#56616c', [0, y + 9.5, side * d * 0.42], [0, side > 0 ? Math.PI : 0, 0], [1, 1, 0.5])
    y += 8.6
  }
  s.add(new CylinderGeometry(0.4, 9.5, 5.5, 4).rotateY(Math.PI / 4), '#4a545e', [0, y + 1.6, 0], [0, 0, 0], [1, 1, 0.8])
  for (const x of [-3, 3]) s.add(new ConeGeometry(0.7, 3, 6), '#d8b14a', [x, y + 5, 0])
  s.add(box(22, 9, 14), '#f4f1e8', [-34, 4, 8]).add(frustum(28, 14, 5), '#4a545e', [-34, 10.5, 8], [0, 0, 0], [1, 1, 0.75])
  return s.build()
}
export const lighthouse = () => new Shape().add(new CylinderGeometry(3.2, 5, 30, 14), '#fbfaf5', [0, 13, 0]).add(new CylinderGeometry(4, 4, 1.2, 14), '#d8dde0', [0, 28.5, 0]).add(new CylinderGeometry(2.4, 2.4, 4.5, 10), '#fff2b8', [0, 31, 0], [0, 0, 0], [1, 1, 1], 1).add(new ConeGeometry(3.2, 3, 12), '#c8442f', [0, 34.6, 0]).add(box(14, 5, 8), '#f5f1e6', [10, 1.5, 0]).build()
const mast = () => new Shape().add(new CylinderGeometry(1.3, 2.4, 84, 10), '#eef1f3', [0, 40, 0]).add(box(4, 4, 10), '#e6eaec', [0, 83, -1.5]).build()
const blades = () => [0, 1, 2].reduce((s, i) => s.add(new CylinderGeometry(0.35, 1.7, 36, 5).translate(0, 19, 0), '#f7f9fa', [0, 0, 0], [0, 0, i * Math.PI * 2 / 3], [1, 1, 0.35]), new Shape().add(new SphereGeometry(2, 10, 8), '#e6eaec')).build()
export const ship = () => new Shape().add(new CylinderGeometry(7, 5, 58, 6).rotateX(Math.PI / 2), '#f4f6f7', [0, 0.5, 0], [0, 0, 0], [1, 0.75, 1]).add(box(9, 3, 32), '#ffffff', [0, 5, 4]).add(box(9, 1.3, 32), '#3b5468', [0, 7.15, 4], [0, 0, 0], [1, 1, 1], 1).add(box(9, 1.7, 32), '#ffffff', [0, 8.65, 4]).add(box(7, 4, 14), '#ffffff', [0, 11, 8]).add(new CylinderGeometry(1.6, 1.8, 6, 8), '#d2502f', [0, 15, 11])
  // Its wake, opening behind it.
  .add(new CylinderGeometry(1, 13, 170, 3, 1).rotateX(-Math.PI / 2), '#e8f3f5', [0, 0.35, 112], [0, 0, 0], [1, 0.01, 1]).build()
export const sail = () => new Shape().add(new CylinderGeometry(2.6, 1.6, 15, 6).rotateX(Math.PI / 2), '#ffffff', [0, 0.6, 0], [0, 0, 0], [1, 0.8, 1]).add(new ConeGeometry(6, 24, 3), '#fbfbf7', [0, 14, 1], [0, 0.5, 0], [0.16, 1, 1]).build()
export function balloon(a: string, b: string): BufferGeometry {
  const s = new Shape(), profile = [[0.9, -11], [3.6, -8.2], [7.4, -3.4], [9.2, 1], [8.8, 5], [6.2, 8.4], [2.8, 10], [0, 10.4]].map(([x, y]) => new Vector2(x, y))
  for (let i = 0; i < 12; i += 1) s.add(new LatheGeometry(profile, 2, i * Math.PI / 6, Math.PI / 6), i % 2 ? a : b, [0, 0, 0], [0, 0, 0], [1, 1, 1], 0.35)
  return s.add(box(2.2, 1.8, 2.2), '#7a5434', [0, -15.5, 0]).build()
}
const observatory = () => new Shape().add(new CylinderGeometry(15, 16, 14, 24), '#eceff1', [0, 5, 0]).add(new SphereGeometry(14.6, 24, 12, 0.35, 5.6, 0, 1.58), '#ffffff', [0, 12, 0]).add(new SphereGeometry(13.6, 12, 10, 0, 6.3, 0, 1.58), '#3a434c', [0, 12, 0], [0, 0, 0], [1, 1, 1], 0.5).add(box(34, 7, 12), '#dfe3e6', [26, 2.5, 0], [0, 0, 0], [1, 1, 1], WINDOWS).build()
function pagoda(): BufferGeometry {
  const s = new Shape().add(box(20, 3, 20), '#8a857b', [0, 0, 0])
  for (let i = 0; i < 5; i += 1) { const w = 11 - i * 1.3, y = 1.5 + i * 6.4; stack(s, w, w, 0, y, 0, [[1.2, '#a33a2a'], [2.6, '#f1e7d2', 0.7], [0.9, '#a33a2a']]).add(new CylinderGeometry((w - 1) / Math.SQRT2, (w + 7) / Math.SQRT2, 2, 4).rotateY(Math.PI / 4), '#4b5355', [0, y + 5.6, 0]) }
  return s.add(new CylinderGeometry(0.25, 0.5, 11, 6), '#c8a04a', [0, 38, 0]).build()
}
const torii = () => new Shape().add(new CylinderGeometry(1, 1.25, 20, 10), '#d5402b', [-8, 9, 0], [0, 0, -0.04]).add(new CylinderGeometry(1, 1.25, 20, 10), '#d5402b', [8, 9, 0], [0, 0, 0.04]).add(box(21, 1.3, 1.4), '#d5402b', [0, 14.4, 0]).add(box(27, 1.7, 2.4), '#d5402b', [0, 19, 0]).add(box(29, 0.8, 3.2), '#33383b', [0, 20.3, 0]).add(box(1.3, 3.4, 1.2), '#d5402b', [0, 16.7, 0]).build()
export const mill = () => new Shape().add(new CylinderGeometry(3.4, 5.4, 15, 8), '#f1ead9', [0, 6.5, 0], [0, 0, 0], [1, 1, 1], WINDOWS).add(new CylinderGeometry(0.4, 4.2, 4.2, 8), '#7c4a34', [0, 16, 0]).add(new CylinderGeometry(6.4, 6.4, 0.6, 8), '#7a5c40', [0, 5, 0]).build()
export const vanes = () => [0, 1, 2, 3].reduce((s, i) => s.add(box(0.5, 12, 0.4).translate(0, 6, 0), '#6d4c34', [0, 0, 0], [0, 0, i * Math.PI / 2]).add(box(2.4, 9, 0.2).translate(1.5, 7, 0), '#fbf6ea', [0, 0, 0], [0, 0, i * Math.PI / 2]), new Shape()).build()
/** Its red band is a part of the hull, not laid over it. */
function airship(): BufferGeometry {
  const s = new Shape()
  for (const [from, to, tone] of [[-38, -8, '#f3f5f7'], [-8, 4, '#d5402b'], [4, 38, '#f3f5f7']] as const) {
    const a = Math.asin(from / 38), b = Math.asin(to / 38)
    s.add(new LatheGeometry(Array.from({ length: 9 }, (_, i) => { const t = a + (b - a) * i / 8; return new Vector2(Math.max(0.01, Math.cos(t) * 11), Math.sin(t) * 38) }), 20).rotateX(Math.PI / 2), tone)
  }
  return s.add(box(4, 3.4, 13), '#39424c', [0, -12, -6], [0, 0, 0], [1, 1, 1], 0.8).add(box(0.7, 17, 9), '#d5402b', [0, 0, 32]).add(box(17, 0.7, 9), '#d5402b', [0, 0, 32]).build()
}
const gondola = () => stack(new Shape(), 4, 5.4, 0, -6, 0, [[1.4, '#d5402b'], [1.7, '#33434f', 0.9], [0.5, '#f4f4f0']]).add(box(0.3, 2.6, 0.3), '#4a5055', [0, -1.1, 0]).build()
const pylon = () => new Shape().add(new CylinderGeometry(0.9, 1.9, 26, 6), '#aab2b8', [0, 11, 0]).add(box(9, 1, 1.4), '#8d959b', [0, 24, 0]).build()

/** Trees within this distance of the middle have a trunk and a rounder crown. */
const DETAILED = 1000
/** What has been put up in the land, and how it moves. */
export interface Landmarks {
  /** The trees on the inside of the bowl, which the players see too. */
  near: InstancedMesh[]
  /** Those higher up in it, for lenses only. */
  inner: InstancedMesh[]
  /** Beyond the bowl, each lot with a few points of it to tell whether it is in sight. */
  lots: { mesh: Mesh; spots: Float32Array }[]
  /** Small moving things. */
  loose: Mesh[]
  move: (time: number) => void
  /** Gives leaves to the trees near this eye or lens, and takes them from the others. */
  approach: (eye: Vector3) => void
  dispose: () => void
}

/** `foliage` is for trees in the bowl; what stands beyond it has materials of its own. */
export function createLandmarks(land: Land, foliage: Material, material: Material, woodland: Material): Landmarks {
  const m = new Matrix4(), q = new Quaternion(), p = new Vector3(), s = new Vector3(), up = new Vector3(0, 1, 0), next = random(17), tint = new Color()
  const many = (g: BufferGeometry, count: number, put: (i: number, tint: Color) => void, of = material) => {
    const mesh = new InstancedMesh(g, of, count)
    for (let i = 0; i < count; i += 1) { put(i, tint.set('#ffffff')); mesh.setMatrixAt(i, m.compose(p, q, s)); mesh.setColorAt(i, tint) }
    mesh.frustumCulled = false
    return mesh
  }
  const lots: Landmarks['lots'] = []
  /** Put up in lots by where they lie round the middle. `tall` is how far they stand up from the ground. */
  const spread = <T,>(list: T[], where: (it: T) => readonly [number, number], slices: number, tall: number, build: (some: T[]) => InstancedMesh) => {
    const parts = Array.from({ length: slices }, () => [] as T[])
    for (const it of list) { const [x, z] = where(it); parts[Math.floor(((Math.atan2(x, -z) / (Math.PI * 2) + 1) % 1) * slices)]!.push(it) }
    return parts.filter((some) => some.length > 0).map((some) => {
      const every = Math.max(1, Math.floor(some.length / 60)), spots = some.filter((_, i) => i % every === 0).flatMap((it) => { const [x, z] = where(it); return [x, heightAt(land, x, z) + tall, z] })
      return { mesh: build(some), spots: Float32Array.from(spots) }
    })
  }
  const tree = (x: number, z: number, size: number) => { p.set(x, heightAt(land, x, z) - 0.3, z); q.setFromAxisAngle(up, next() * 6.28); s.set(size * (0.85 + next() * 0.4), size, size * (0.85 + next() * 0.4)) }
  const shade = (c: Color) => { const v = 0.75 + next() * 0.5; c.setRGB(v * (0.92 + next() * 0.2), v, v * 0.9) }
  const kinds: [number, number, number][][] = [[], []]
  for (let i = 0; i < land.trees.length; i += 3) { const v = land.trees[i + 2]! * 4, k = v >= 1000 ? 1 : 0; kinds[k]!.push([land.trees[i]!, land.trees[i + 1]!, (v % 1000) / 10 * (k ? 1.25 : 1)]) }
  const inner = Array.from({ length: 120 }, () => { const a = next() * 6.283, r = 130 + 290 * Math.sqrt(next()); return [Math.sin(a) * r, -Math.cos(a) * r, 5 + next() * 6] as [number, number, number] })
    // To the north the rim is low, and a clear view of the sky belongs to the flyers.
    .filter(([x, z]) => Math.atan2(Math.abs(x), -z) > 0.8)
  const forest = (list: [number, number, number][], g: BufferGeometry, of: Material) => many(g, list.length, (i, c) => { tree(...list[i]!); shade(c) }, of)
  // Culled by three itself, so in lots that are not all round one.
  const around = (list: [number, number, number][], g: BufferGeometry) => spread(list, ([x, z]) => [x, z], 6, 0, (some) => { const mesh = forest(some, g, foliage); mesh.frustumCulled = true; return mesh }).map((l) => l.mesh)
  const leafy = inner.filter((_, i) => i % 3), dark = inner.filter((_, i) => i % 3 === 0)
  const shapes = { broad: { leaves: broadleaf('leaves'), crown: broadleaf('crown'), lumps: broadleaf('lumps') }, fir: { leaves: fir('leaves'), crown: fir('crown'), lumps: fir('lumps') } }
  /** The same trees twice over, of which one set is ever shown. */
  const pairs = ([[leafy, shapes.broad], [dark, shapes.fir]] as const).flatMap(([list, shape]) => around(list, shape.crown).map((crown) => {
    const full = new InstancedMesh(shape.leaves, foliage, crown.count), at = new Vector3()
    full.instanceMatrix = crown.instanceMatrix; full.instanceColor = crown.instanceColor
    full.visible = false
    return { crown, full, spots: Array.from({ length: crown.count }, (_, i) => { crown.getMatrixAt(i, m); return at.setFromMatrixPosition(m).clone() }) }
  }))
  const near = pairs.flatMap(({ crown, full }) => [crown, full])
  const approach = (eye: Vector3) => {
    for (const { crown, full, spots } of pairs) {
      const reach = LEAFY + (full.visible ? SPARE : 0)
      full.visible = spots.some((at) => at.distanceToSquared(eye) < reach * reach)
      crown.visible = !full.visible
    }
  }
  const bowl = radiusOf(BOWL), high: InstancedMesh[] = []
  kinds.forEach((list, k) => {
    const { crown, lumps } = k ? shapes.fir : shapes.broad, far = ([x, z]: [number, number, number]) => Math.hypot(x, z)
    high.push(...around(list.filter((t) => far(t) < bowl), crown))
    lots.push(...spread(list.filter((t) => far(t) >= bowl && far(t) < DETAILED), ([x, z]) => [x, z], 12, 14, (l) => forest(l, crown, woodland)), ...spread(list.filter((t) => far(t) >= DETAILED), ([x, z]) => [x, z], 12, 14, (l) => forest(l, lumps, woodland)))
  })

  const small: number[] = [], tall: number[] = []
  for (let i = 0; i < land.houses.length; i += 3) (land.houses[i + 2]! * 4 >= 1200 ? tall : small).push(i)
  const walls = ['#f2ead9', '#e9e4da', '#ffffff', '#dfd3bd', '#e8d9c4', '#d8dcdd']
  const homes = (list: number[], g: BufferGeometry, wide: number) => many(g, list.length, (i, c) => {
    const o = list[i]!, x = land.houses[o]!, z = land.houses[o + 1]!, v = Math.round(land.houses[o + 2]! * 4), k = v % 100, high = Math.floor(v / 100)
    p.set(x, heightAt(land, x, z) - 0.2, z)
    q.setFromAxisAngle(up, -0.35 + (k % 2) * Math.PI / 2)
    s.set(wide * (0.8 + (k % 7) * 0.05), high * 1.35, wide * (0.7 + (k % 5) * 0.06))
    c.set(walls[k % walls.length]!)
  })

  const block = (o: number) => [land.houses[o]!, land.houses[o + 1]!] as const, plain = house(), high1 = tower()
  lots.push(...spread(small, block, 12, 9, (l) => homes(l, plain, 10.5)), ...spread(tall, block, 12, 60, (l) => homes(l, high1, 17)))

  // The viaduct: a deck that runs level into the hillsides, on piers.
  const n = land.rail.length / 3, on = (t: number, out: Vector3) => { const f = Math.min(n - 1.001, Math.max(0, t * (n - 1))), i = Math.floor(f), u = f - i; return out.set(land.rail[i * 3]! + (land.rail[i * 3 + 3]! - land.rail[i * 3]!) * u, land.rail[i * 3 + 2]!, land.rail[i * 3 + 1]! + (land.rail[i * 3 + 4]! - land.rail[i * 3 + 1]!) * u) }
  const a = new Vector3(), b = new Vector3(), d = new Vector3(), stage = (from: number, to: number) => { on(from, a); on(to, b); d.subVectors(b, a); p.addVectors(a, b).multiplyScalar(0.5); q.setFromUnitVectors(new Vector3(1, 0, 0), d.clone().normalize()); return d.length() }
  const deck = many(new Shape().add(box(1, 2.2, 11), '#cfcac0', [0, 0, 0]).add(box(1, 1.3, 0.5), '#dad6cd', [0, 1.7, 5.3]).add(box(1, 1.3, 0.5), '#dad6cd', [0, 1.7, -5.3]).build(), n - 1, (i) => { s.set(stage(i / (n - 1), (i + 1) / (n - 1)) + 0.5, 1, 1) })
  const piers = many(new Shape().add(box(3.4, 60, 7), '#bdb8ae', [0, -31, 0]).build(), n, (i) => { on(i / (n - 1), p); stage(Math.max(0, i - 1) / (n - 1), Math.min(n - 1, i + 1) / (n - 1)); on(i / (n - 1), p); s.setScalar(1) })
  const CARS = 10, train = many(stack(new Shape(), 24.4, 3.6, 0, 1.2, 0, [[0.9, '#f7fafc'], [0.7, '#2b5f9e'], [0.5, '#f7fafc'], [0.9, '#22303c', 1], [0.9, '#f7fafc']]).build(), CARS, () => { p.set(0, SEA - 90, 0); s.setScalar(1) })

  const lone = (g: BufferGeometry, x: number, z: number, y = heightAt(land, x, z), turn = 0, scale = 1) => { const mesh = new Mesh(g, material); mesh.position.set(x, y, z); mesh.rotation.y = turn; mesh.scale.setScalar(scale); mesh.frustumCulled = false; return mesh }
  let top = -1e9; const crest = new Vector3()
  for (let i = -8; i <= 8; i += 1) for (let j = -8; j <= 8; j += 1) { const x = CASTLE[0] + i * 25, z = CASTLE[1] + j * 25, y = heightAt(land, x, z); if (y > top) { top = y; crest.set(x, y, z) } }
  // The point of the shore that reaches furthest out.
  const cape = new Vector3(0, 0, 0)
  for (let x = -2600; x <= 2600; x += 40) for (let z = -6500; z > -10500; z -= 40) if (z < cape.z && heightAt(land, x, z) > SEA + 5) cape.set(x, heightAt(land, x, z), z)
  const sites = Array.from({ length: 8 }, (_, i) => { const t = 1.45 + i * 0.075, r = 2900 + (i % 2) * 420 + i * 60; return [Math.sin(t) * r, -Math.cos(t) * r] as const })
  const masts = many(mast(), sites.length, (i) => { const [x, z] = sites[i]!; p.set(x, heightAt(land, x, z) - 2, z); q.identity(); s.setScalar(0.8) })
  const rotors = many(blades(), sites.length, () => { p.set(0, SEA - 200, 0); q.identity(); s.setScalar(1) })
  const courses = Array.from({ length: 14 }, (_, i) => ({ x: (next() - 0.5) * 11000, z: -8900 - next() * 5200, way: next() * 6.283, pace: i < 4 ? 7 : 2.2, start: next() * 3000 }))
    .filter(({ x, z }) => heightAt(land, x, z) <= SEA + 0.5)
  const ferries = many(ship(), 4, () => { p.set(0, SEA - 200, 0); s.setScalar(1) }), sails = many(sail(), 10, () => { p.set(0, SEA - 200, 0); s.setScalar(1) })
  const balloons = ([['#e2503a', '#fbe7b0'], ['#2f6fb5', '#f4f7f9'], ['#f0b03a', '#c8442f'], ['#3b9a6d', '#f7edc6']] as const).map(([c, e]) => lone(balloon(c, e), 0, 0, 0, 0, 1.25))

  // The highland: farms by the roads, cabins at the lake, and a few things worth climbing for.
  const farms: number[][] = [[], [], [], [], []]
  for (let i = 0; i < land.cottages.length; i += 3) { const v = Math.round(land.cottages[i + 2]! * 4), kind = Math.floor(v / 1000); farms[kind === 0 ? (i / 3) % 3 : kind + 2]!.push(i) }
  const tints = ['#ffffff', '#f3e6cf', '#e9dcc3', '#dfe6e8', '#f0d9c0', '#f7f2e6']
  farms.forEach((all, kind) => { const g = kind < 3 ? farmhouse(['#a5503a', '#5b6470', '#7b5b3c'][kind]!) : kind === 3 ? barn() : cabin(); lots.push(...spread(all, (o) => [land.cottages[o]!, land.cottages[o + 1]!] as const, 8, 14, (list) => many(g, list.length, (i, c) => {
    const o = list[i]!, x = land.cottages[o]!, z = land.cottages[o + 1]!
    p.set(x, heightAt(land, x, z) - 0.3, z); q.setFromAxisAngle(up, (Math.round(land.cottages[o + 2]! * 4) % 1000) / 100); s.setScalar(1.05 + 0.25 * next())
    if (kind < 3) c.set(tints[i % tints.length]!)
  }))) })
  const highest = (x: number, z: number, from: number, to: number) => {
    const best = new Vector3(x, -1e9, z)
    for (let a = 0; a < 6.28; a += 0.1) for (let r = from; r <= to; r += 50) { const u = x + Math.sin(a) * r, v = z + Math.cos(a) * r, y = heightAt(land, u, v); if (y > best.y && v > 1400) best.set(u, y, v) }
    return best
  }
  const valley = new Vector3(-120, heightAt(land, -120, 2400), 2400), summit = highest(valley.x, valley.z, 1100, 2200)
  const temple = highest(-1900, 2300, 0, 500), star = highest(3000, 2000, 0, 900)
  const SPANS = Math.ceil(valley.distanceTo(summit) / 230), carry = (i: number, out: Vector3) => { out.lerpVectors(valley, summit, i / SPANS); out.y = heightAt(land, out.x, out.z) + 24; return out }
  const pylons = many(pylon(), SPANS + 1, (i) => { carry(i, p); p.y -= 24; q.setFromAxisAngle(up, Math.atan2(summit.x - valley.x, summit.z - valley.z)); s.setScalar(1) })
  const cables = many(new Shape().add(box(0.35, 0.35, 1), '#5c646a').build(), SPANS * 2, (i) => {
    carry(i >> 1, a); carry((i >> 1) + 1, b); d.subVectors(b, a); p.addVectors(a, b).multiplyScalar(0.5); q.setFromUnitVectors(new Vector3(0, 0, 1), d.clone().normalize())
    const side = i % 2 ? 4 : -4, flat = Math.hypot(d.x, d.z); p.x += d.z / flat * side; p.z -= d.x / flat * side; s.set(1, 1, d.length())
  })
  const CABINS = 14, cabins = many(gondola(), CABINS, () => { p.copy(valley); q.identity(); s.setScalar(1.5) })
  const mills = [[1750, 380], [2120, 480], [2300, 900], [3350, 700], [-3500, 560]] as const
  const stands = many(mill(), mills.length, (i) => { const [x, z] = mills[i]!; p.set(x, heightAt(land, x, z), z); q.setFromAxisAngle(up, Math.atan2(-x, -z)); s.setScalar(1.7) })
  const wheels = many(vanes(), mills.length, (i) => { p.set(mills[i]![0], 0, mills[i]![1]); q.identity(); s.setScalar(1.7) })
  const water = heightAt(land, LAKE[0], LAKE[1])
  const dinghies = many(sail(), 7, () => { p.set(LAKE[0], water, LAKE[1]); s.setScalar(0.55) })
  const drifters = ([['#e2503a', '#ffffff'], ['#7a4fa3', '#f6d860'], ['#2f8f9d', '#fbe7b0'], ['#f08a2c', '#2f4a7a']] as const).map(([c, e]) => lone(balloon(c, e), 0, 0, 0, 0, 1.4)), blimp = lone(airship(), 0, 0, 0, 0, 1.2)
  // Toward the town end of the lake, standing in the shallows and looking to the field.
  const gate = lone(torii(), LAKE[0] + 330, LAKE[1] - 170, water - 1, Math.atan2(-LAKE[0], -LAKE[1]) + 0.3, 1.5)

  const place = (mesh: InstancedMesh, i: number) => { mesh.setMatrixAt(i, m.compose(p, q, s)); mesh.instanceMatrix.needsUpdate = true }
  const spin = new Quaternion(), axis = new Vector3(0, 0, 1)
  const move = (time: number) => {
    // Out of one mountain, across the plain and into the other, every two and a half minutes.
    const run = (time % 150) / 105, there = Math.floor(time / 150) % 2 === 0
    for (let i = 0; i < CARS; i += 1) {
      const t = (there ? run : 1 - run) - (there ? 1 : -1) * i * 25.4 / 13900
      s.setScalar(1)
      if (t <= 0.002 || t >= 0.998) { p.set(0, SEA - 200, 0); q.identity() } else { stage(t - 0.0009, t + 0.0009); p.y += 0.3 }
      place(train, i)
    }
    sites.forEach(([x, z], i) => { p.set(x, heightAt(land, x, z) - 2 + 83 * 0.8, z + 4.5); q.identity().multiply(spin.setFromAxisAngle(axis, -time * 1.15 - i * 0.7)); s.setScalar(0.8); place(rotors, i) })
    courses.forEach(({ x, z, way, pace, start }, i) => {
      // Up and down their own stretch of sea.
      const leg = 900 / pace, t = (time + start) % (leg * 2), back = t > leg, far = (back ? leg * 2 - t : t) * pace - 450
      const px = x + Math.sin(way) * far, pz = z + Math.cos(way) * far
      p.set(px, heightAt(land, px, pz) > SEA + 0.3 ? SEA - 200 : SEA + 0.6, pz)
      q.setFromAxisAngle(up, way + (back ? 0 : Math.PI))
      s.setScalar(1)
      if (i < 4) place(ferries, i); else if (i < 14) place(sails, i - 4)
    })
    for (let i = 0; i < CABINS; i += 1) {
      const t = (i / CABINS + time / 420) % 1, back = t > 0.5, f = Math.min(SPANS - 1e-3, (back ? 2 - t * 2 : t * 2) * SPANS), k = Math.floor(f)
      carry(k, a); carry(k + 1, b); d.subVectors(b, a); const flat = Math.hypot(d.x, d.z), side = back ? 4 : -4
      p.lerpVectors(a, b, f - k); p.x += d.z / flat * side; p.z -= d.x / flat * side
      q.setFromAxisAngle(up, Math.atan2(d.x, d.z)); s.setScalar(1.5); place(cabins, i)
    }
    mills.forEach(([x, z], i) => { const turn = Math.atan2(-x, -z); p.set(x + Math.sin(turn) * 7.4, heightAt(land, x, z) + 24.5, z + Math.cos(turn) * 7.4); q.setFromAxisAngle(up, turn).multiply(spin.setFromAxisAngle(axis, -time * 0.55 - i)); s.setScalar(1.7); place(wheels, i) })
    for (let i = 0; i < 7; i += 1) { const t = time * 0.012 * (1 + i * 0.07) + i * 2.1, r = 130 + (i % 3) * 75; p.set(LAKE[0] + Math.sin(t) * r * 1.2, water + 0.3, LAKE[1] + Math.cos(t) * r * 0.8); q.setFromAxisAngle(up, t - Math.PI / 2); s.setScalar(0.55); place(dinghies, i) }
    drifters.forEach((b, i) => { const t = time / 240 + i * 1.9, x = [-1500, 350, 1500, 2700][i]! + 240 * Math.sin(t), z = [1500, 2100, 1650, 900][i]! + 200 * Math.cos(t * 0.8); b.position.set(x, heightAt(land, x, z) + 95 + i * 9 + 14 * Math.sin(t * 2.3), z) })
    // The airship goes to and fro in a wide arc beyond the southern rim.
    const turn = time / 190, arc = Math.PI + 1.25 * Math.sin(turn), ahead = Math.PI + 1.25 * Math.sin(turn + 0.01)
    blimp.position.set(Math.sin(arc) * 2300, 205, -Math.cos(arc) * 2300); blimp.rotation.y = Math.atan2(Math.sin(arc) - Math.sin(ahead), Math.cos(ahead) - Math.cos(arc))
    balloons.forEach((b, i) => { const t = time / 260 + i * 1.7; b.position.set(-900 + i * 640 + 260 * Math.sin(t), -95 - i * 38 + 22 * Math.sin(t * 2.3), -1450 - i * 330 + 200 * Math.cos(t * 0.8)) })
  }
  const fixed = (mesh: Mesh, at: [number, number, number][]) => { lots.push({ mesh, spots: Float32Array.from(at.flat()) }) }
  const single = (mesh: Mesh, tall: number) => fixed(mesh, [[mesh.position.x, mesh.position.y + tall, mesh.position.z]])
  const along = (count: number, put: (i: number) => void, tall: number) => Array.from({ length: count }, (_, i) => { put(i); return [p.x, p.y + tall, p.z] as [number, number, number] })
  const line = along(n, (i) => { on(i / (n - 1), p) }, 5), ropes = along(SPANS + 1, (i) => { carry(i, p) }, 6)
  fixed(deck, line); fixed(piers, line); fixed(train, line); fixed(pylons, ropes); fixed(cables, ropes); fixed(cabins, ropes)
  for (const mesh of [masts, rotors]) fixed(mesh, sites.map(([x, z]) => [x, heightAt(land, x, z) + 110, z]))
  for (const mesh of [stands, wheels]) fixed(mesh, mills.map(([x, z]) => [x, heightAt(land, x, z) + 48, z]))
  single(gate, 32)
  single(lone(observatory(), star.x, star.z, star.y - 1, 2.4, 1.5), 45); single(lone(pagoda(), temple.x, temple.z, temple.y, 0.4, 1.4), 62)
  single(lone(castle(), crest.x, crest.z, crest.y - 5, 0.5, 1.15), 75); single(lone(lighthouse(), cape.x, cape.z, cape.y - 1, 0, 1.4), 52)
  const loose = [ferries, sails, ...balloons, dinghies, ...drifters, blimp]
  move(0)
  return { near, inner: high, lots, loose, move, approach, dispose: () => {
    for (const o of [...near, ...high, ...lots.map((l) => l.mesh), ...loose]) { o.geometry.dispose(); if (o instanceof InstancedMesh) o.dispose() }
    for (const g of [...Object.values(shapes.broad), ...Object.values(shapes.fir)]) g.dispose()
  } }
}
