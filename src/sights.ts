import {
  BoxGeometry, BufferGeometry, Color, ConeGeometry, CylinderGeometry, Euler, ExtrudeGeometry, Float32BufferAttribute, MathUtils, Matrix4, Path, type PerspectiveCamera, Quaternion, Shape, ShapeGeometry, SphereGeometry, Vector3,
} from 'three'

/** Nobody gets further than this on foot. */
export const EDGE = 298

/** The hills all round: what lies beyond them shows only to a camera high on the line. */
export const HILLS = Array.from({ length: 18 }, (_, i) => {
  const part = (k: number) => { const v = Math.sin(i * 12.9898 + k * 78.233) * 43758.5453; return v - Math.floor(v) }
  const angle = i / 18 * Math.PI * 2 + part(1) * 0.12
  // Along the ring they run into each other; a kite well up on a long line looks over them.
  return { x: Math.cos(angle) * 500, z: Math.sin(angle) * 500, turn: angle, wide: 130 + part(2) * 40, deep: 58 + part(3) * 14, tall: 35 + part(4) * 7 }
})
/** How far they stand in the ground. */
export const SUNK = 12
export function hillAt(x: number, z: number): number {
  let top = 0
  for (const h of HILLS) {
    const dx = x - h.x, dz = z - h.z, c = Math.cos(h.turn), s = Math.sin(h.turn)
    const r = ((dx * c + dz * s) / h.deep) ** 2 + ((dz * c - dx * s) / h.wide) ** 2
    if (r < 1) top = Math.max(top, h.tall * Math.sqrt(1 - r) - SUNK)
  }
  return top
}

export interface Sight {
  id: string
  name: string
  /** Said while it has not been found, seen from where the player arrives. */
  hint: string
  /** Bearing from straight ahead (−z), clockwise, and distance. */
  bearing: number
  far: number
  /** Half its width, metres. */
  size: number
  beyond: boolean
}
const DEG = Math.PI / 180
export const SIGHTS: readonly Sight[] = [
  { id: 'whale', name: 'くじらの地上絵', hint: '正面、すこし右', bearing: 18 * DEG, far: 365, size: 52, beyond: false },
  { id: 'circle', name: 'ミステリーサークル', hint: '左ななめ前', bearing: -38 * DEG, far: 365, size: 48, beyond: false },
  { id: 'fuji', name: '花畑の富士山', hint: '右がわ', bearing: 78 * DEG, far: 365, size: 50, beyond: false },
  { id: 'maze', name: '巨大迷路', hint: '左がわ', bearing: -98 * DEG, far: 365, size: 46, beyond: false },
  { id: 'heart', name: 'ハートの島', hint: '正面の丘のむこう', bearing: -4 * DEG, far: 800, size: 80, beyond: true },
  { id: 'giant', name: 'ねむる巨人', hint: '右ななめ前、丘のむこう', bearing: 46 * DEG, far: 800, size: 75, beyond: true },
  { id: 'village', name: 'かくれ里', hint: '左の丘のむこう', bearing: -68 * DEG, far: 800, size: 75, beyond: true },
  { id: 'saucer', name: '落ちたUFO', hint: 'うしろの丘のむこう', bearing: 164 * DEG, far: 800, size: 60, beyond: true },
]
export const placeOf = ({ bearing, far }: Sight, out: Vector3): Vector3 => out.set(Math.sin(bearing) * far, 4, -Math.cos(bearing) * far)

/** Lower than this a picture on the ground is only a streak. */
const HIGH = 25, STEEP = 0.07, LARGE = 0.12
const at = new Vector3(), eye = new Vector3(), seen = new Vector3()
/** Which of them can be made out in a photograph taken through this lens. `hidden`: there are hills in the way. */
export function sightsIn(lens: PerspectiveCamera, hidden = true): Sight[] {
  lens.updateMatrixWorld()
  eye.setFromMatrixPosition(lens.matrixWorld)
  const halfW = Math.tan(MathUtils.degToRad(lens.fov / 2)) * lens.aspect
  return SIGHTS.filter((sight) => {
    placeOf(sight, at)
    const away = at.distanceTo(eye)
    if (eye.y < HIGH || (eye.y - at.y) / away < STEEP) return false
    if (seen.copy(at).applyMatrix4(lens.matrixWorldInverse).z > -1) return false
    seen.copy(at).project(lens)
    if (Math.abs(seen.x) > 0.92 || Math.abs(seen.y) > 0.92 || sight.size / away / halfW < LARGE) return false
    if (hidden) for (let t = 0.02; t < 1; t += 0.02) {
      seen.lerpVectors(eye, at, t)
      if (hillAt(seen.x, seen.z) > seen.y) return false
    }
    return true
  })
}

/** Everything goes into one mesh, coloured by corner; what shines by itself into another. */
class Builder {
  readonly position: number[] = []
  readonly color: number[] = []
  private readonly m = new Matrix4()
  private readonly c = new Color()
  private readonly v = new Vector3()
  constructor(private readonly base: Matrix4) {}

  add(geometry: BufferGeometry, color: string, local?: Matrix4): this {
    const flat = geometry.index ? geometry.toNonIndexed() : geometry, p = flat.getAttribute('position')
    this.m.copy(this.base)
    if (local) this.m.multiply(local)
    this.c.set(color)
    for (let i = 0; i < p.count; i += 1) {
      this.v.fromBufferAttribute(p, i).applyMatrix4(this.m)
      this.position.push(this.v.x, this.v.y, this.v.z)
      this.color.push(this.c.r, this.c.g, this.c.b)
    }
    geometry.dispose()
    if (flat !== geometry) flat.dispose()
    return this
  }
  /** Painted on the ground: x to the right and y away from the field, `layer` over layer. */
  paint(shape: Shape, color: string, layer: number): this {
    return this.add(new ShapeGeometry(shape, 14), color, new Matrix4().makeRotationX(-Math.PI / 2).setPosition(0, layer, 0))
  }
  solid(geometry: BufferGeometry, color: string, x: number, y: number, z: number, turn: [number, number, number] = [0, 0, 0], scale: [number, number, number] = [1, 1, 1]): this {
    return this.add(geometry, color, new Matrix4().compose(new Vector3(x, y, z), new Quaternion().setFromEuler(new Euler(...turn)), new Vector3(...scale)))
  }
}

const poly = (...points: [number, number][]) => { const s = new Shape(); points.forEach(([x, y], i) => (i ? s.lineTo(x, y) : s.moveTo(x, y))); s.closePath(); return s }
const oval = (x: number, y: number, a: number, b = a, turn = 0) => new Shape().absellipse(x, y, a, b, 0, Math.PI * 2, false, turn) as Shape
const ring = (x: number, y: number, r: number, w: number, tall = 1) => { const s = oval(x, y, r, r * tall); s.holes.push(new Path().absellipse(x, y, r - w, (r - w) * tall, 0, Math.PI * 2, true, 0) as Path); return s }
const heart = (k: number) => {
  const s = new Shape()
  s.moveTo(0, -1.05 * k)
  s.bezierCurveTo(-0.5 * k, -0.45 * k, -1.1 * k, -0.05 * k, -1.1 * k, 0.5 * k)
  s.bezierCurveTo(-1.1 * k, 1.15 * k, -0.2 * k, 1.2 * k, 0, 0.55 * k)
  s.bezierCurveTo(0.2 * k, 1.2 * k, 1.1 * k, 1.15 * k, 1.1 * k, 0.5 * k)
  s.bezierCurveTo(1.1 * k, -0.05 * k, 0.5 * k, -0.45 * k, 0, -1.05 * k)
  return s
}

type Draw = (ground: Builder, lamps: Builder) => void
const DRAW: Readonly<Record<string, Draw>> = {
  whale(g) {
    g.paint(oval(0, 0, 60, 52), '#55853a', 0.35)
    const body = new Shape()
    body.moveTo(-46, 2)
    body.bezierCurveTo(-46, 34, 6, 34, 24, 8)
    body.bezierCurveTo(30, 0, 34, 2, 36, 12)
    body.bezierCurveTo(26, 16, 24, 28, 30, 34)
    body.bezierCurveTo(38, 32, 41, 28, 42, 23)
    body.bezierCurveTo(46, 28, 52, 28, 56, 24)
    body.bezierCurveTo(56, 14, 50, 10, 44, 11)
    body.bezierCurveTo(44, -16, 14, -28, -14, -26)
    body.bezierCurveTo(-36, -24, -46, -14, -46, 2)
    g.paint(body, '#f6f4e8', 0.75)
    const belly = new Shape()
    belly.moveTo(-45, -4)
    belly.bezierCurveTo(-26, -12, 6, -14, 30, -9)
    belly.bezierCurveTo(16, -22, -4, -25, -14, -24)
    belly.bezierCurveTo(-34, -22, -43, -14, -45, -4)
    g.paint(belly, '#9cc3d9', 1.1).paint(oval(-29, 6, 3.4, 4.2), '#22313a', 1.1)
    for (const side of [-1, 1]) {
      const jet = new Shape()
      jet.moveTo(-14 + side * 1.5, 30)
      jet.quadraticCurveTo(-14 + side * 3, 46, -14 + side * 15, 44)
      jet.quadraticCurveTo(-14 + side * 9, 41, -14 + side * 5, 30)
      g.paint(jet, '#dff1f8', 0.75)
    }
  },
  circle(g) {
    const pressed = '#a67d2c'
    g.paint(poly([-60, -54], [58, -58], [62, 52], [-56, 56]), '#dcbb5c', 0.35)
    g.paint(ring(0, 0, 25, 3.5), pressed, 0.75).paint(ring(0, 0, 18, 3), pressed, 0.75).paint(oval(0, 0, 9), pressed, 0.75)
    for (let i = 0; i < 6; i += 1) {
      const a = i * Math.PI / 3, x = Math.cos(a), y = Math.sin(a)
      g.paint(oval(x * 37, y * 37, 7), pressed, 0.75).paint(ring(x * 37, y * 37, 10, 1.6), pressed, 0.75)
      g.paint(oval(Math.cos(a + 0.52) * 33, Math.sin(a + 0.52) * 33, 3.4), pressed, 0.75).paint(oval(Math.cos(a + 0.78) * 43, Math.sin(a + 0.78) * 43, 2.2), pressed, 0.75)
      g.paint(poly([x * 9 - y * 1.2, y * 9 + x * 1.2], [x * 9 + y * 1.2, y * 9 - x * 1.2], [x * 16 + y * 1.2, y * 16 - x * 1.2], [x * 16 - y * 1.2, y * 16 + x * 1.2]), pressed, 0.8)
    }
  },
  fuji(g) {
    g.paint(poly([-58, -50], [58, -50], [58, 50], [-58, 50]), '#8ccbe8', 0.35)
    g.paint(oval(33, 28, 13), '#e8432f', 0.75)
    g.paint(poly([-54, -22], [-9, 31], [9, 31], [54, -22]), '#4a63b5', 1.1)
    g.paint(poly([-9, 31], [9, 31], [25, 12], [17, 15], [11, 8], [3, 14], [-4, 7], [-12, 14], [-18, 9], [-25, 12]), '#ffffff', 1.5)
    for (let i = 0; i < 5; i += 1) g.paint(poly([-58, -50 + i * 5.7], [58, -50 + i * 5.7], [58, -45.2 + i * 5.7], [-58, -45.2 + i * 5.7]), ['#e85d95', '#f7c331', '#f58ab0', '#fbf6ea', '#c65bb5'][i]!, 0.75)
    for (const [x, y] of [[-40, 34], [-30, 38], [-24, 33]] as const) g.paint(oval(x, y, 9, 4), '#ffffff', 0.75)
  },
  maze(g) {
    g.paint(oval(0, 0, 52), '#d8c596', 0.35)
    for (let r = 1; r <= 5; r += 1) {
      const radius = 9 + r * 7.6, count = Math.round(radius * 0.95), gap = Math.floor(count * ((r * 0.37) % 1))
      for (let i = 0; i < count; i += 1) {
        if (i === gap || i === (gap + Math.floor(count / 2)) % count) continue
        const a = i / count * Math.PI * 2
        g.solid(new BoxGeometry(radius * Math.PI * 2 / count + 1.4, 5, 2), i % 2 ? '#2f6a35' : '#377a3d', Math.sin(a) * radius, 2.5, Math.cos(a) * radius, [0, a, 0])
      }
      if (r < 5) for (let k = 0; k < 3; k += 1) { const a = r * 1.9 + k * 2.1; g.solid(new BoxGeometry(2, 5, 7.6), '#2f6a35', Math.sin(a) * (radius + 3.8), 2.5, Math.cos(a) * (radius + 3.8), [0, a, 0]) }
    }
    g.solid(new CylinderGeometry(3, 3.6, 11, 8), '#f3ead2', 0, 5.5, 0).solid(new ConeGeometry(5.4, 6, 8), '#d8402d', 0, 14, 0)
  },
  heart(g) {
    g.paint(oval(0, 0, 92, 84), '#c9d58e', 1.2).paint(oval(0, 0, 86, 78), '#2f8fc4', 2.4).paint(oval(4, 3, 66, 60), '#45a9d6', 3.6)
    // The island leans towards the field, or from there one would see no more than a streak.
    const lean = (y: number) => new Matrix4().makeRotationX(-Math.PI / 2 + 0.32).setPosition(0, y, 0)
    g.add(new ExtrudeGeometry(heart(43), { depth: 12, bevelEnabled: false, curveSegments: 14 }), '#f4e3b2', lean(-1)).add(new ShapeGeometry(heart(37), 14), '#e96a8b', lean(12.6))
    for (let i = 0; i < 26; i += 1) {
      const a = i * 2.4, r = 5 + Math.sqrt(i) * 4.2
      g.solid(new ConeGeometry(2.6, 7, 6), '#c43c65', Math.cos(a) * r, 16 + Math.sin(a) * r * 0.26, -6 - Math.sin(a) * r * 0.8)
    }
    g.solid(new BoxGeometry(11, 2.4, 4), '#fdf8ec', 60, 5, 30, [0, 0.5, 0]).solid(new ConeGeometry(4.2, 12, 3), '#ffffff', 60, 12, 30, [0, 0.5, 0], [1, 1, 0.25])
  },
  giant(g) {
    const ball = () => new SphereGeometry(1, 18, 12), skin = '#86ad62', dark = '#5b8a48'
    g.paint(oval(0, 0, 96, 50), '#7fa556', 1.2)
    // Lying on the back, head to the left.
    g.solid(ball(), skin, -62, 6, 0, [0, 0, 0], [19, 15, 18]).solid(ball(), '#6c9a52', -62, 20, 0, [0, 0, 0.1], [4, 5, 3.6])
    g.solid(ball(), dark, -73, 9, 0, [0, 0, 0.3], [12, 13, 19]).solid(ball(), dark, -46, 10, 0, [0, 0, -0.2], [7, 10, 11])
    for (const side of [-1, 1]) {
      g.solid(new BoxGeometry(1.8, 1.4, 6.5), '#2d4a2a', -66, 20, side * 7.5, [side * 0.42, 0, 0])
      g.solid(ball(), skin, -13, 4, side * 32, [0, side * 0.2, 0], [27, 8, 7]).solid(ball(), skin, 14, 5, side * 27, [0, 0, 0], [8, 7, 7])
      g.solid(ball(), '#4e7fa8', 49, 5, side * 12, [0, side * -0.07, 0], [33, 10, 10]).solid(ball(), skin, 82, 9, side * 14, [0, 0, 0], [6, 15, 7])
    }
    g.solid(ball(), '#c98a4a', -16, 4, 0, [0, 0, 0], [32, 21, 25]).solid(ball(), '#4e7fa8', 17, 3, 0, [0, 0, 0], [18, 14, 22])
    for (const x of [-32, -20, -8]) g.solid(ball(), '#f7e3a8', x, 23 - Math.abs(x + 18) * 0.13, 0, [0, 0, 0], [2, 2, 2])
  },
  village(g, lamps) {
    g.paint(oval(0, 0, 92, 74), '#a9c274', 1.2).paint(ring(0, 0, 40, 6, 0.8), '#e6d6ad', 2.4).paint(poly([-90, -5], [-36, -3], [-36, 3], [-90, 1]), '#e6d6ad', 2.4)
    g.paint(poly([36, -3], [90, 5], [90, 11], [36, 3]), '#e6d6ad', 2.4).paint(oval(0, 0, 17, 13), '#48a5cf', 2.4)
    const roofs = ['#c8452f', '#3e6fae', '#c8452f', '#d98a2c', '#5a8a4a']
    for (let i = 0; i < 20; i += 1) {
      const a = i / 20 * Math.PI * 2 + 0.1, r = i % 2 ? 52 : 27, x = Math.cos(a) * r * 1.1, z = Math.sin(a) * r * 0.85, tall = 6 + (i % 3) * 1.6
      if (Math.abs(z) < 7 && Math.abs(x) > 40) continue
      g.solid(new BoxGeometry(9, tall, 8), '#fbf3df', x, 1 + tall / 2, z, [0, -a, 0]).solid(new ConeGeometry(8, 6, 4), roofs[i % 5]!, x, 4 + tall, z, [0, Math.PI / 4 - a, 0])
      lamps.solid(new BoxGeometry(9.4, 1.8, 2), '#ffd36b', x, 1 + tall * 0.55, z, [0, -a, 0])
    }
    g.solid(new CylinderGeometry(4, 6.5, 24, 10), '#fdf8ec', 62, 12, 34).solid(new ConeGeometry(6, 7, 10), '#7a4f2c', 62, 27, 34)
    for (let i = 0; i < 4; i += 1) { const a = i * Math.PI / 2 + 0.5; g.solid(new BoxGeometry(3.4, 19, 0.5), '#e8dfc8', 62 + Math.sin(a) * 10, 24 + Math.cos(a) * 10, 41, [0, 0, -a]) }
    for (let i = 0; i < 6; i += 1) g.paint(poly([-84 + i * 9, 30], [-77 + i * 9, 30], [-74 + i * 9, 56], [-81 + i * 9, 56]), i % 2 ? '#e4c454' : '#7fae49', 2.4)
  },
  saucer(g, lamps) {
    g.paint(oval(-4, 0, 74, 46), '#8fae58', 1.2).paint(poly([-88, 26], [-84, 40], [-10, 13], [-8, -12]), '#7b5533', 2.4).paint(oval(2, 0, 36, 32), '#6b4728', 3.4)
    const turn: [number, number, number] = [0.12, 0, -0.3]
    g.solid(new SphereGeometry(1, 28, 10), '#c3ccd3', 4, 9, 0, turn, [32, 6, 32]).solid(new CylinderGeometry(33, 33, 1.6, 32), '#8e9aa5', 4, 9, 0, turn)
    lamps.solid(new SphereGeometry(1, 18, 10), '#8dffe0', 5.4, 14, 0.4, turn, [12, 10, 12])
    for (let i = 0; i < 12; i += 1) {
      const p = new Vector3(Math.cos(i * Math.PI / 6) * 27, 4, Math.sin(i * Math.PI / 6) * 27).applyEuler(new Euler(...turn))
      lamps.solid(new SphereGeometry(2, 8, 6), ['#ff5f7e', '#ffe14d', '#6fe3ff'][i % 3]!, 4 + p.x, 9 + p.y, p.z)
    }
    for (const [x, z] of [[46, 14], [52, 5], [44, 26]] as const) {
      g.solid(new ConeGeometry(2.4, 7, 8), '#5fbf55', x, 5, z).solid(new SphereGeometry(3, 10, 8), '#7fe070', x, 10.5, z)
    }
  },
}

const finish = ({ position, color }: { position: number[]; color: number[] }) => {
  const geometry = new BufferGeometry()
  geometry.setAttribute('position', new Float32BufferAttribute(position, 3))
  geometry.setAttribute('color', new Float32BufferAttribute(color, 3))
  geometry.computeVertexNormals()
  return geometry
}
export function createSights(): { ground: BufferGeometry; lamps: BufferGeometry } {
  const all = { ground: { position: [] as number[], color: [] as number[] }, lamps: { position: [] as number[], color: [] as number[] } }
  const join = (to: { position: number[]; color: number[] }, from: Builder) => { for (const v of from.position) to.position.push(v); for (const v of from.color) to.color.push(v) }
  for (const sight of SIGHTS) {
    // Its far side is up in the picture.
    const base = new Matrix4().makeRotationY(-sight.bearing).setPosition(placeOf(sight, new Vector3()).setY(0)), ground = new Builder(base), lamps = new Builder(base)
    DRAW[sight.id]!(ground, lamps)
    join(all.ground, ground)
    join(all.lamps, lamps)
  }
  return { ground: finish(all.ground), lamps: finish(all.lamps) }
}
