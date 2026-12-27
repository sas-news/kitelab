import {
  BoxGeometry, type BufferGeometry, Color, ConeGeometry, CylinderGeometry, Euler, Float32BufferAttribute, BufferGeometry as Geometry, IcosahedronGeometry, InstancedMesh, LatheGeometry, Matrix4, Mesh, type Material, Quaternion, SphereGeometry, Vector2, Vector3,
} from 'three'
import { CASTLE, heightAt, type Land, random, SEA } from './land'

/** Several shapes in one, coloured by corner; `glow` is how much shines by itself after dark. */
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
const box = (x: number, y: number, z: number) => new BoxGeometry(x, y, z)

/** A crown of several uneven masses, lighter toward the top. One metre tall. */
function broadleaf(fine: boolean): BufferGeometry {
  const s = new Shape()
  if (fine) s.add(new CylinderGeometry(0.025, 0.045, 0.4, 5, 1, true), '#5d4733', [0, 0.2, 0])
  const next = random(9)
  for (const [x, y, z, r, tone] of [[0, 0.56, 0, 0.3, '#46703a'], [0.17, 0.48, 0.06, 0.22, '#3c6433'], [-0.15, 0.5, 0.1, 0.22, '#416a36'], [-0.02, 0.48, -0.18, 0.22, '#3a6032'], [0.05, 0.78, 0.02, 0.21, '#5a8445']] as const) {
    // From a kilometre away three plain lumps look the same as five round ones.
    if (!fine && (x === 0.17 || z === -0.18)) continue
    const ball = new IcosahedronGeometry(fine ? r : r * 1.15, fine ? 1 : 0), p = ball.getAttribute('position')
    for (let i = 0; i < p.count; i += 1) { const k = 0.9 + 0.2 * Math.abs(Math.sin(p.getX(i) * 91 + p.getY(i) * 57 + p.getZ(i) * 73)); p.setXYZ(i, p.getX(i) * k, p.getY(i) * k * 0.92, p.getZ(i) * k) }
    ball.computeVertexNormals()
    s.add(ball, tone, [x, y, z], [0, next() * 6, 0])
  }
  return s.build()
}
const fir = (fine: boolean) => (fine ? [0, 1, 2, 3] : [0, 1.5, 3]).reduce((s, i) => s.add(new ConeGeometry(0.23 - i * 0.047, fine ? 0.36 : 0.46, fine ? 7 : 5, 1, true), i < 1 ? '#274634' : i < 2 ? '#2d4f39' : i < 3 ? '#33593f' : '#3b6546', [0, 0.3 + i * 0.19, 0], [0, i * 0.5, 0]), new Shape().add(new CylinderGeometry(0.02, 0.035, 0.2, 5, 1, true), '#54402f', [0, 0.1, 0])).build()

/** One metre each way; the roof keeps its pitch by being part of the height. */
function house(): BufferGeometry {
  const roof = new Geometry(), e = 0.56
  roof.setAttribute('position', new Float32BufferAttribute([-e, 0.66, e, e, 0.66, e, e, 1, 0, -e, 0.66, e, e, 1, 0, -e, 1, 0, e, 0.66, -e, -e, 0.66, -e, -e, 1, 0, e, 0.66, -e, -e, 1, 0, e, 1, 0, e, 0.66, e, e, 0.66, -e, e, 1, 0, -e, 0.66, -e, -e, 0.66, e, -e, 1, 0], 3))
  roof.computeVertexNormals()
  return new Shape().add(box(1, 0.86, 1), '#ffffff', [0, 0.27, 0]).add(roof, '#59606b').add(box(1.02, 0.14, 0.5), '#5a636b', [0, 0.36, 0], [0, 0, 0], [1, 1, 1], 1).build()
}
function tower(): BufferGeometry {
  const s = new Shape().add(box(1, 1.1, 1), '#c9ced2', [0, 0.45, 0])
  for (let i = 0; i < 5; i += 1) s.add(box(1.03, 0.07, 1.03), '#4f6474', [0, 0.14 + i * 0.18, 0], [0, 0, 0], [1, 1, 1], 0.8)
  return s.build()
}

/** White walls in five storeys under curved grey roofs, on a stone base. */
function castle(): BufferGeometry {
  const s = new Shape()
  const frustum = (bottom: number, top: number, tall: number) => new CylinderGeometry(top / Math.SQRT2, bottom / Math.SQRT2, tall, 4, 1).rotateY(Math.PI / 4)
  s.add(frustum(64, 50, 16), '#86827a', [0, 0, 0]).add(frustum(34, 28, 8), '#7b776f', [-34, -4, 8])
  let y = 8
  for (let i = 0; i < 5; i += 1) {
    const w = 38 - i * 6.6, d = w * 0.82
    s.add(box(w, 7, d), '#f4f1e8', [0, y + 3.5, 0]).add(box(w * 0.86, 1.5, d + 0.4), '#39424c', [0, y + 4, 0], [0, 0, 0], [1, 1, 1], 0.9).add(box(w + 0.4, 1.5, d * 0.82), '#39424c', [0, y + 4, 0], [0, 0, 0], [1, 1, 1], 0.9)
    s.add(frustum(w + 8, w - 3, 3.4), '#4a545e', [0, y + 8, 0], [0, 0, 0], [1, 1, 0.84])
    if (i % 2 === 0) for (const side of [-1, 1]) s.add(new CylinderGeometry(0.01, w * 0.2, 5, 3).rotateX(-Math.PI / 2 * 0), '#56616c', [0, y + 9.5, side * d * 0.42], [0, side > 0 ? Math.PI : 0, 0], [1, 1, 0.5])
    y += 8.6
  }
  s.add(new CylinderGeometry(0.4, 9.5, 5.5, 4).rotateY(Math.PI / 4), '#4a545e', [0, y + 1.6, 0], [0, 0, 0], [1, 1, 0.8])
  for (const x of [-3, 3]) s.add(new ConeGeometry(0.7, 3, 6), '#d8b14a', [x, y + 5, 0])
  s.add(box(22, 9, 14), '#f4f1e8', [-34, 4, 8]).add(frustum(28, 14, 5), '#4a545e', [-34, 10.5, 8], [0, 0, 0], [1, 1, 0.75])
  return s.build()
}
const lighthouse = () => new Shape().add(new CylinderGeometry(3.2, 5, 30, 14), '#fbfaf5', [0, 13, 0]).add(new CylinderGeometry(4, 4, 1.2, 14), '#d8dde0', [0, 28.5, 0]).add(new CylinderGeometry(2.4, 2.4, 4.5, 10), '#fff2b8', [0, 31, 0], [0, 0, 0], [1, 1, 1], 1).add(new ConeGeometry(3.2, 3, 12), '#c8442f', [0, 34.6, 0]).add(box(14, 5, 8), '#f5f1e6', [10, 1.5, 0]).build()
const mast = () => new Shape().add(new CylinderGeometry(1.3, 2.4, 84, 10), '#eef1f3', [0, 40, 0]).add(box(4, 4, 10), '#e6eaec', [0, 83, -1.5]).build()
const blades = () => [0, 1, 2].reduce((s, i) => s.add(new CylinderGeometry(0.35, 1.7, 36, 5).translate(0, 19, 0), '#f7f9fa', [0, 0, 0], [0, 0, i * Math.PI * 2 / 3], [1, 1, 0.35]), new Shape().add(new SphereGeometry(2, 10, 8), '#e6eaec')).build()
const ship = () => new Shape().add(new CylinderGeometry(7, 5, 58, 6).rotateX(Math.PI / 2), '#f4f6f7', [0, 0.5, 0], [0, 0, 0], [1, 0.75, 1]).add(box(9, 6, 32), '#ffffff', [0, 6.5, 4]).add(box(9.2, 1.3, 30), '#3b5468', [0, 7, 4], [0, 0, 0], [1, 1, 1], 1).add(box(7, 4, 14), '#ffffff', [0, 11, 8]).add(new CylinderGeometry(1.6, 1.8, 6, 8), '#d2502f', [0, 15, 11])
  // Its wake, opening behind it.
  .add(new CylinderGeometry(1, 13, 170, 3, 1).rotateX(-Math.PI / 2), '#e8f3f5', [0, 0.35, 112], [0, 0, 0], [1, 0.01, 1]).build()
const sail = () => new Shape().add(new CylinderGeometry(2.6, 1.6, 15, 6).rotateX(Math.PI / 2), '#ffffff', [0, 0.6, 0], [0, 0, 0], [1, 0.8, 1]).add(new ConeGeometry(6, 24, 3), '#fbfbf7', [0, 14, 1], [0, 0.5, 0], [0.16, 1, 1]).build()
function balloon(a: string, b: string): BufferGeometry {
  const s = new Shape(), profile = [[0.9, -11], [3.6, -8.2], [7.4, -3.4], [9.2, 1], [8.8, 5], [6.2, 8.4], [2.8, 10], [0, 10.4]].map(([x, y]) => new Vector2(x, y))
  for (let i = 0; i < 12; i += 1) s.add(new LatheGeometry(profile, 2, i * Math.PI / 6, Math.PI / 6), i % 2 ? a : b, [0, 0, 0], [0, 0, 0], [1, 1, 1], 0.35)
  return s.add(box(2.2, 1.8, 2.2), '#7a5434', [0, -15.5, 0]).build()
}

const SLICES = 12
/** Trees within this distance are seen well enough to be worth their leaves. */
const DETAILED = 900
/** What has been put up in the land, and how it moves. */
export interface Landmarks { /** The trees on the inside of the bowl, which the players see too. */ near: InstancedMesh[]; /** To be drawn only when their part of the land is in the picture. */ woods: { mesh: InstancedMesh; bearing: number; half: number }[]; far: (Mesh | InstancedMesh)[]; move: (time: number) => void; dispose: () => void }

export function createLandmarks(land: Land, material: Material): Landmarks {
  const m = new Matrix4(), q = new Quaternion(), p = new Vector3(), s = new Vector3(), up = new Vector3(0, 1, 0), next = random(17), tint = new Color()
  const many = (g: BufferGeometry, count: number, put: (i: number, tint: Color) => void) => {
    const mesh = new InstancedMesh(g, material, count)
    for (let i = 0; i < count; i += 1) { put(i, tint.set('#ffffff')); mesh.setMatrixAt(i, m.compose(p, q, s)); mesh.setColorAt(i, tint) }
    mesh.frustumCulled = false
    return mesh
  }
  const tree = (x: number, z: number, size: number) => { p.set(x, heightAt(land, x, z) - 0.3, z); q.setFromAxisAngle(up, next() * 6.28); s.set(size * (0.85 + next() * 0.4), size, size * (0.85 + next() * 0.4)) }
  const shade = (c: Color) => { const v = 0.75 + next() * 0.5; c.setRGB(v * (0.92 + next() * 0.2), v, v * 0.9) }
  const kinds: [number, number, number][][] = [[], []]
  for (let i = 0; i < land.trees.length; i += 3) { const v = land.trees[i + 2]! * 4, k = v >= 1000 ? 1 : 0; kinds[k]!.push([land.trees[i]!, land.trees[i + 1]!, (v % 1000) / 10 * (k ? 1.25 : 1)]) }
  const inner = Array.from({ length: 120 }, () => { const a = next() * 6.283, r = 130 + 290 * Math.sqrt(next()); return [Math.sin(a) * r, -Math.cos(a) * r, 5 + next() * 6] as [number, number, number] })
    // To the north the rim is low, and a clear view of the sky belongs to the flyers.
    .filter(([x, z]) => Math.atan2(Math.abs(x), -z) > 0.8)
  const forest = (list: [number, number, number][], g: BufferGeometry) => many(g, list.length, (i, c) => { tree(...list[i]!); shade(c) })
  const near = [forest(inner.filter((_, i) => i % 3), broadleaf(true)), forest(inner.filter((_, i) => i % 3 === 0), fir(true))]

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

  // The viaduct: a deck that runs level into the hillsides, on piers.
  const n = land.rail.length / 3, on = (t: number, out: Vector3) => { const f = Math.min(n - 1.001, Math.max(0, t * (n - 1))), i = Math.floor(f), u = f - i; return out.set(land.rail[i * 3]! + (land.rail[i * 3 + 3]! - land.rail[i * 3]!) * u, land.rail[i * 3 + 2]!, land.rail[i * 3 + 1]! + (land.rail[i * 3 + 4]! - land.rail[i * 3 + 1]!) * u) }
  const a = new Vector3(), b = new Vector3(), d = new Vector3(), stage = (from: number, to: number) => { on(from, a); on(to, b); d.subVectors(b, a); p.addVectors(a, b).multiplyScalar(0.5); q.setFromUnitVectors(new Vector3(1, 0, 0), d.clone().normalize()); return d.length() }
  const deck = many(new Shape().add(box(1, 2.2, 11), '#cfcac0', [0, 0, 0]).add(box(1, 1.3, 0.5), '#dad6cd', [0, 1.7, 5.3]).add(box(1, 1.3, 0.5), '#dad6cd', [0, 1.7, -5.3]).build(), n - 1, (i) => { s.set(stage(i / (n - 1), (i + 1) / (n - 1)) + 0.5, 1, 1) })
  const piers = many(new Shape().add(box(3.4, 60, 7), '#bdb8ae', [0, -31, 0]).build(), n, (i) => { on(i / (n - 1), p); stage(Math.max(0, i - 1) / (n - 1), Math.min(n - 1, i + 1) / (n - 1)); on(i / (n - 1), p); s.setScalar(1) })
  const CARS = 10, train = many(new Shape().add(new CylinderGeometry(1.9, 2.1, 24.4, 8).rotateZ(Math.PI / 2), '#f7fafc', [0, 3.2, 0], [0, 0, 0], [1, 1.05, 1]).add(box(24, 0.8, 4.1), '#2b5f9e', [0, 2.4, 0]).add(box(22, 0.9, 4.02), '#22303c', [0, 3.7, 0], [0, 0, 0], [1, 1, 1], 1).build(), CARS, () => { p.set(0, SEA - 90, 0); s.setScalar(1) })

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
    balloons.forEach((b, i) => { const t = time / 260 + i * 1.7; b.position.set(-900 + i * 640 + 260 * Math.sin(t), -95 - i * 38 + 22 * Math.sin(t * 2.3), -1450 - i * 330 + 200 * Math.cos(t * 0.8)) })
  }
  // The woods in slices, like the land under them.
  const woods = [true, false].flatMap((fine) => kinds.flatMap((list, k) => Array.from({ length: SLICES }, (_, i) => {
    const mesh = forest(list.filter(([x, z]) => Math.hypot(x, z) < DETAILED === fine && Math.floor(((Math.atan2(x, -z) / (Math.PI * 2) + 1) % 1) * SLICES) === i), k ? fir(fine) : broadleaf(fine))
    return { mesh, bearing: (i + 0.5) / SLICES * Math.PI * 2, half: Math.PI / SLICES }
  }))).filter(({ mesh }) => mesh.count > 0)
  const far = [homes(small, house(), 10.5), homes(tall, tower(), 17), deck, piers, train, masts, rotors, ferries, sails, ...balloons,
    lone(castle(), crest.x, crest.z, crest.y - 5, 0.5, 1.15), lone(lighthouse(), cape.x, cape.z, cape.y - 1, 0, 1.4)]
  move(0)
  return { near, woods, far, move, dispose: () => { for (const o of [...near, ...woods.map((w) => w.mesh), ...far]) { o.geometry.dispose(); if (o instanceof InstancedMesh) o.dispose() } } }
}
