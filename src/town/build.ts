import {
  BufferAttribute, BufferGeometry, Color, type DataTexture, Frustum, Group, InstancedMesh, type Material, Matrix4, Mesh, type PerspectiveCamera, Quaternion, type ShaderMaterial, Vector3,
} from 'three'
import type { WindField } from '@kitelab/kpe'
import { balloon, barn, broadleaf, farmhouse, fir, lighthouse, mill, sail, ship, vanes } from '../landmarks'
import { random } from '../land'
import type { Uniforms } from '../shading'
import { coast, groundAt, growth, HARBOUR, KNOLL, OUTER, ringAt, SEA_LEVEL, type Stand } from './country'
import { shadeTexture, townMaterial } from './paint'
import { createPlan, crowding, type Heights, heightIn, lamplight, MIDDLE, type Plan, RADIUS, roofHeights, shadeHeights, THICK, WALL } from './plan'
import { barrel, church, house, hut, lamp, longWall, pennant, pole, stall, streets, townWall } from './shapes'

let known: { plan: Plan; roofs: Heights } | null = null
/** Reckoned out once; the wind, the collisions and the picture all go by it. */
export function town(): { plan: Plan; roofs: Heights } {
  if (!known) { const plan = createPlan(); known = { plan, roofs: roofHeights(plan) } }
  return known
}
export const roofAt = (x: number, z: number): number => heightIn(town().roofs, x, z)

export interface TownParts {
  /** Everything, laid out round the market square. */
  group: Group
  /** Lit from here on. */
  light: (sun: readonly [number, number, number]) => void
  /** What only a lens sees comes up for it, as far as it is in the picture, and goes again with null. */
  show: (lens: PerspectiveCamera | null) => void
  move: (time: number, wind: WindField, at: number, delta: number) => void
  dispose: () => void
}
export interface CountryMaterials { land: ShaderMaterial; near: ShaderMaterial; things: Material; woodland: Material; foliage: Material }

/** Rings of ground from the wall outward, in slices; positions are reckoned from the middle of the town. */
function rings(from: number, to: number, first: number, count: number): BufferGeometry {
  const { round } = OUTER, cols = count + 1, rows = to - from + 1, position = new Float32Array(rows * cols * 3), index = new Uint16Array((rows - 1) * count * 6)
  let n = 0
  for (let i = 0; i < rows; i += 1) for (let j = 0; j < cols; j += 1) {
    const a = (first + j) / round * Math.PI * 2, s = Math.sin(a), c = -Math.cos(a), v = i * cols + j
    // The innermost ring lies under the wall itself.
    const r = from + i < 0 ? Math.min(RADIUS + 5, c > 0 ? 185 / c : 1e9) : ringAt(from + i), x = s * r, z = c * r
    position.set([x, from + i < 1 ? 0 : Math.max(SEA_LEVEL, groundAt(x, z)), z], v * 3)
    if (i < rows - 1 && j < count) { index.set([v, v + cols + 1, v + cols, v, v + 1, v + cols + 1], n); n += 6 }
  }
  const g = new BufferGeometry()
  g.setAttribute('position', new BufferAttribute(position, 3)); g.setIndex(new BufferAttribute(index, 1)); g.computeBoundingSphere()
  return g
}

/** `real` as elsewhere; `uniforms` are those of the other land, so that both have one sun and one sky. */
export function createTown(uniforms: Uniforms, real: boolean, country: CountryMaterials): TownParts {
  const { plan, roofs } = town(), crowd = crowding(roofs), lamps = lamplight(plan.lamps), group = new Group(), next = random(77), uDark = { value: null as DataTexture | null }
  const material = townMaterial({ ...uniforms, uDark }, real), m = new Matrix4(), p = new Vector3(), q = new Quaternion(), s = new Vector3(1, 1, 1), up = new Vector3(0, 1, 0), tint = new Color()
  const outer: { mesh: Mesh; middle: Vector3; reach: number }[] = []
  const many = (g: BufferGeometry, count: number, put: (i: number) => void, of: Material = material) => {
    const mesh = new InstancedMesh(g, of, count)
    for (let i = 0; i < count; i += 1) { s.set(1, 1, 1); tint.set('#ffffff'); put(i); mesh.setMatrixAt(i, m.compose(p, q, s)); mesh.setColorAt(i, tint) }
    mesh.computeBoundingSphere()
    return mesh
  }
  const posts = (g: BufferGeometry, list: Plan['lamps'], of?: Material, sink = 0) => many(g, list.length, (i) => { const { x, z, turn, size } = list[i]!; p.set(x, -sink, z); q.setFromAxisAngle(up, turn); s.setScalar(size); if (of) tint.setScalar(0.8 + 0.4 * next()) }, of)

  const plaster = ['#cdbf9f', '#d8cdb2', '#c4b290', '#c9b7a0', '#bfb39b', '#d3c4a4', '#c8a886', '#b9b6a6', '#d9d0bd'], SLICES = 8
  // Whoever is here stands about the square: what is near it is drawn first, so that little is painted over.
  const off = (h: { x: number; z: number }) => Math.hypot(h.x, h.z), NEAR = 75, rows = [...plan.houses].sort((a, b) => off(a) - off(b)), shapes = ([0, 1, 2, 3] as const).map(house)
  const slice = (h: { x: number; z: number }) => (off(h) < NEAR ? 0 : 1) * SLICES + Math.floor((Math.atan2(h.x, -h.z) / (Math.PI * 2) + 0.5) * SLICES) % SLICES
  for (let k = 0; k < SLICES * 2; k += 1) for (const kind of [0, 1, 2, 3] as const) {
    const list = rows.filter((h) => h.kind === kind && slice(h) === k)
    if (list.length > 0) group.add(many(shapes[kind]!, list.length, (i) => { const h = list[i]!; p.set(h.x, 0, h.z); q.setFromAxisAngle(up, h.turn); s.set(h.stretch * 1.008, h.tall, 1); tint.set(plaster[Math.floor(h.tint * plaster.length)]!) }))
  }
  for (const g of [church(), townWall(), streets()]) group.add(new Mesh(g, material))
  group.add(posts(lamp(), plan.lamps), posts(barrel(), plan.barrels), many(stall(), plan.stalls.length, (i) => { const { x, z, turn } = plan.stalls[i]!; p.set(x, 0, z); q.setFromAxisAngle(up, turn) }))
  // Round the square one stands right under them: there they have leaves, but not for a lens far above.
  const by = (t: { x: number; z: number }) => Math.hypot(t.x, t.z) < 45, green = posts(broadleaf('crown'), plan.trees.filter(by), country.foliage), leafy = new InstancedMesh(broadleaf('leaves'), country.foliage, green.count)
  leafy.instanceMatrix = green.instanceMatrix; leafy.instanceColor = green.instanceColor
  group.add(posts(broadleaf('crown'), plan.trees.filter((t) => !by(t)), country.foliage), green, leafy)
  const watch = [-0.75, -0.42, 0.42, 0.75]
  group.add(many(hut(), watch.length, (i) => { const a = watch[i]!, r = RADIUS + THICK / 2; p.set(Math.sin(a) * r, WALL, MIDDLE - Math.cos(a) * r); q.setFromAxisAngle(up, -a) }))
  // Pennants on the wall, by the gate, on the quay and on the tower: they tell what the wind does there.
  const MASTS = [...[-0.62, -0.3, -0.1, 0.1, 0.3, 0.62].map((a) => ({ x: Math.sin(a) * (RADIUS + 6), y: WALL, z: MIDDLE - Math.cos(a) * (RADIUS + 6), high: 9, size: 1.25 })), { x: -11.5, y: 0, z: -89, high: 8, size: 0.6 }, { x: 11.5, y: 0, z: -89, high: 8, size: 0.6 }, { x: -8.5, y: 0, z: -40, high: 7, size: 0.6 }, { x: 8.5, y: 0, z: -40, high: 7, size: 0.6 }]
  group.add(many(pole(1), MASTS.length, (i) => { const t = MASTS[i]!; p.set(t.x, t.y, t.z); q.identity(); s.set(t.size, t.high, t.size) }))
  const flags = many(pennant(6.5, 2), MASTS.length, (i) => { const t = MASTS[i]!; p.set(t.x, t.y + t.high - 1.1 * t.size, t.z); s.setScalar(t.size); tint.set(i % 2 ? '#8f2f24' : '#2f4a6d') })
  flags.frustumCulled = false
  group.add(flags)
  const ways = MASTS.map(() => new Vector3(0, 0, -5)), air = { x: 0, y: 0, z: 0 }, d = new Vector3(), side = new Vector3(), over = new Vector3()

  // Beyond the wall: laid out from the middle of the town, and only there for lenses.
  const land = new Group()
  land.position.z = MIDDLE
  const keep = (mesh: Mesh) => {
    mesh.frustumCulled = false; mesh.visible = false
    mesh instanceof InstancedMesh ? mesh.computeBoundingSphere() : mesh.geometry.computeBoundingSphere()
    const ball = (mesh instanceof InstancedMesh ? mesh.boundingSphere : mesh.geometry.boundingSphere)!
    outer.push({ mesh, middle: ball.center.clone(), reach: ball.radius })
    land.add(mesh)
    return mesh
  }
  const SECTORS = 8, part = OUTER.round / SECTORS
  for (let k = 0; k < SECTORS; k += 1) {
    keep(new Mesh(rings(-1, OUTER.near, k * part, part), country.near))
    keep(new Mesh(rings(OUTER.near, OUTER.rings, k * part, part), country.land)).renderOrder = -8
  }
  const long = new Mesh(longWall(), material)
  long.position.z = -MIDDLE
  keep(long)
  const grown = growth(), stand = (g: BufferGeometry, list: Stand[], of: Material, turn: (t: Stand) => number = () => next() * 6.28, own = true, order = 0) => {
    for (let k = 0; k < SECTORS; k += 1) {
      const some = list.filter((t) => Math.floor((Math.atan2(t.x, -t.z) / (Math.PI * 2) + 1) % 1 * SECTORS) === k)
      if (some.length > 0) keep(many(g, some.length, (i) => { const t = some[i]!; p.set(t.x, t.y - 0.4, t.z); q.setFromAxisAngle(up, turn(t)); s.setScalar(t.size); if (own) { const v = 0.8 + next() * 0.4; tint.setRGB(v * (0.94 + next() * 0.14), v, v * 0.92) } }, of)).renderOrder = order
    }
  }
  // Those near enough share the depth of the town, the rest have the far one.
  const close = ringAt(OUTER.near) * 0.98, away = (t: Stand) => Math.hypot(t.x, t.z)
  for (const kind of [0, 1]) {
    const all = grown.trees.filter((t) => t.kind === kind), make = kind ? fir : broadleaf
    stand(make('crown'), all.filter((t) => away(t) < close), country.foliage); stand(make('lumps'), all.filter((t) => away(t) >= close), country.woodland, undefined, true, -8)
  }
  stand(fir('crown'), grown.giants.filter((t) => away(t) >= close), country.woodland, undefined, true, -8); stand(fir('crown'), grown.giants.filter((t) => away(t) < close), country.foliage)
  const homes = grown.houses
  ;['#9a4a35', '#8c5a41', '#74503c'].forEach((roof, k) => stand(farmhouse(roof), homes.filter((h) => h.kind < 0.9 && Math.floor(h.kind * 30) % 3 === k), country.things, (h) => h.kind * 63, false, -8))
  stand(barn(), homes.filter((h) => h.kind >= 0.9), country.things, (h) => h.kind * 63, false, -8)
  const single = (g: BufferGeometry, x: number, z: number, size: number, turn = 0, y = groundAt(x, z)) => { const mesh = new Mesh(g, country.things); mesh.position.set(x, y, z); mesh.rotation.y = turn; mesh.scale.setScalar(size); mesh.updateMatrix(); keep(mesh).renderOrder = -8; const o = outer[outer.length - 1]!; o.middle.applyMatrix4(mesh.matrix); o.reach *= size; return mesh }
  // The tree on the knoll, older than the wall.
  keep(many(broadleaf('crown'), 1, () => { p.set(KNOLL.x, groundAt(KNOLL.x, KNOLL.z) - 0.6, KNOLL.z); q.identity(); s.set(27, 21, 27); tint.set('#ffffff') }, country.foliage))
  let cape = [0, 0]
  for (let x = -1500; x < 1900; x += 30) for (let z = -coast(x) + 260; z > -coast(x) - 260; z -= 20) if (z < cape[1]! && groundAt(x, z) > SEA_LEVEL + 6) cape = [x, z]
  single(lighthouse(), cape[0]!, cape[1]!, 1.5)
  const mills = [[-620, -1450], [480, -1620], [1750, -1250], [-1700, -620]] as const
  mills.forEach(([x, z]) => single(mill(), x, z, 1.5, Math.atan2(-x, -z)))
  const wheels = mills.map(([x, z]) => { const turn = Math.atan2(-x, -z), mesh = single(vanes(), x + Math.sin(turn) * 6.6, z + Math.cos(turn) * 6.6, 1.5, turn, groundAt(x, z) + 21.6); mesh.rotation.order = 'YXZ'; return mesh })
  const boats = Array.from({ length: 13 }, (_, i) => {
    const big = i < 3, x = HARBOUR.x + (next() - 0.5) * (big ? 7000 : 2600), z = -coast(x) - 500 - next() * (big ? 4200 : 1500)
    return { mesh: single(big ? ship() : sail(), x, z, big ? 1.3 : 1.6, 0, SEA_LEVEL + 0.5), x, z, way: next() * 6.283, pace: big ? 5 : 2, start: next() * 900 }
  })
  const balloons = ([['#a63a2c', '#e8dcb8'], ['#3b5a7d', '#e6e0cf']] as const).map(([a, b], i) => ({ mesh: single(balloon(a, b), 0, 0, 1.2, 0, 0), i }))
  group.add(land)

  const frustum = new Frustum(), view = new Matrix4(), ball = { center: new Vector3() }
  const show = (lens: PerspectiveCamera | null) => {
    leafy.visible = !lens; green.visible = !!lens
    if (lens) frustum.setFromProjectionMatrix(view.multiplyMatrices(lens.projectionMatrix, m.copy(lens.matrixWorld).invert()))
    for (const { mesh, middle, reach } of outer) {
      if (!lens) { mesh.visible = false; continue }
      ball.center.copy(middle).applyMatrix4(land.matrixWorld)
      // Only the sides count: how far off it is does not matter to these.
      mesh.visible = frustum.planes.every((plane, i) => i >= 4 || plane.distanceToPoint(ball.center) > -reach - 30)
    }
  }
  const move = (time: number, wind: WindField, at: number, delta: number) => {
    const ease = 1 - Math.exp(-delta * 2.5)
    MASTS.forEach((t, i) => {
      const way = ways[i]!, { x, y, z } = wind.sample(t.x + group.position.x, t.y + t.high - 1, t.z, at, air)
      way.lerp(d.set(x, y, z), ease)
      // Limp in still air, straight out from a fresh breeze on.
      const speed = way.length(), stiff = Math.min(1, speed / 6)
      d.copy(way).divideScalar(Math.max(speed, 0.01)).multiplyScalar(stiff); d.y -= (1 - stiff) * 1.1; d.normalize()
      side.crossVectors(d, up); if (side.lengthSq() < 1e-3) side.set(1, 0, 0); side.normalize(); over.crossVectors(side, d)
      m.makeBasis(d, over, side); q.setFromRotationMatrix(m); s.set(t.size * (0.8 + 0.2 * stiff), t.size, t.size * stiff)
      flags.setMatrixAt(i, m.compose(p.set(t.x, t.y + t.high - 1.1 * t.size, t.z), q, s))
    })
    flags.instanceMatrix.needsUpdate = true
    wheels.forEach((w, i) => { w.rotation.z = -time * 0.5 - i })
    for (const { mesh, x, z, way, pace, start } of boats) {
      const leg = 700 / pace, t = (time + start) % (leg * 2), back = t > leg, far = (back ? leg * 2 - t : t) * pace - 350
      mesh.position.x = x + Math.sin(way) * far; mesh.position.z = Math.min(z + Math.cos(way) * far, -coast(x) - 260); mesh.rotation.y = way + (back ? 0 : Math.PI)
    }
    for (const { mesh, i } of balloons) { const t = time / 230 + i * 2.6; mesh.position.set((i ? 620 : -420) + 170 * Math.sin(t), 165 + i * 45 + 10 * Math.sin(t * 2.7), -(i ? 1250 : 850) + 150 * Math.cos(t * 0.8)); outer.find((o) => o.mesh === mesh)!.middle.copy(mesh.position) }
  }
  const light = (sun: readonly [number, number, number]) => { uDark.value?.dispose(); uDark.value = shadeTexture(shadeHeights(roofs, sun), crowd, lamps) }
  return {
    group, light, show, move, dispose: () => {
      group.traverse((o) => { const mesh = o as Mesh; if (mesh.isMesh) mesh.geometry.dispose(); if (o instanceof InstancedMesh) o.dispose() })
      uDark.value?.dispose(); material.dispose()
    },
  }
}
