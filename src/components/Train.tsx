import { KITES, loadForce, loadOut, trainSpacing, trimPose, type KiteDesign } from '@kitelab/kpe'
import { useFrame } from '@react-three/fiber'
import { useEffect, useMemo, useRef } from 'react'
import {
  BoxGeometry, BufferAttribute, BufferGeometry, Color, CylinderGeometry, DoubleSide, DynamicDrawUsage, Float32BufferAttribute, type Group, InstancedMesh, type Material, Matrix4,
  MeshBasicMaterial, MeshLambertMaterial, Quaternion, SphereGeometry, TorusGeometry, Vector3,
} from 'three'
import { faceOf } from '../art'
import { goldCloth } from '../gold'
import { createSail, isGold, KITE_LOOKS } from '../kites'
import { pointBelow } from '../line'
import type { FlightView } from '../rig'
import { useDim, useNight } from '../graphics'
import { createThread } from './KiteLine'
import { Letter } from './Letters'
import { GLOW, GOLD_LIT, LANTERN, lightSpots, twinkle } from './KiteModel'
import { BOW, BOW_EVERY, bowSize, tailsOf, tailWidth } from '../tails'

/** Length of a lead, for a kite of the usual size. */
const LEAD = 0.9
const UP = new Vector3(0, 1, 0), ONE = new Vector3(1, 1, 1)

/** Several things in one piece, each in its colour. */
export function inOne(parts: readonly { shape: BufferGeometry; color: string }[]): BufferGeometry {
  const position: number[] = [], normal: number[] = [], color: number[] = []
  for (const part of parts) {
    const shape = part.shape.toNonIndexed(), c = new Color(part.color)
    position.push(...shape.getAttribute('position').array)
    normal.push(...shape.getAttribute('normal').array)
    for (let i = 0; i < shape.getAttribute('position').count; i += 1) color.push(c.r, c.g, c.b)
    shape.dispose(); part.shape.dispose()
  }
  const all = new BufferGeometry()
  all.setAttribute('position', new Float32BufferAttribute(position, 3))
  all.setAttribute('normal', new Float32BufferAttribute(normal, 3))
  all.setAttribute('color', new Float32BufferAttribute(color, 3))
  return all
}

/** The sticks of a frame, and the humming bow at its nose if it has one. */
function createFrame(id: KiteDesign['shape'], hummer: boolean): BufferGeometry {
  const a = new Vector3(), d = new Vector3(), m = new Matrix4(), q = new Quaternion()
  const parts: { shape: BufferGeometry; color: string }[] = KITE_LOOKS[id].sticks.map(([from, to]) => {
    a.set(...from); d.set(...to).sub(a)
    const stick = new CylinderGeometry(0.008, 0.008, d.length(), 4, 1, true)
    a.addScaledVector(d, 0.5)
    if (id !== 'box') a.z -= 0.012
    return { shape: stick.applyMatrix4(m.compose(a, q.setFromUnitVectors(UP, d.normalize()), ONE)), color: '#6b4a2f' }
  })
  if (hummer) {
    const y = KITES[id].noseY - 0.29
    parts.push({ shape: new TorusGeometry(0.36, 0.009, 4, 10, 1.8).rotateZ(Math.PI / 2 - 0.9).translate(0, y, -0.05), color: '#c79a5b' })
    parts.push({ shape: new BoxGeometry(0.56, 0.022, 0.002).translate(0, y + 0.224, -0.05), color: '#f4ead2' })
  }
  return inOne(parts)
}

/** Places along each tail. */
const TAIL = 17, BOWS = Math.floor((TAIL - 1) / BOW_EVERY)
/** Every string of every lower kite: its own lead from the main line, and the legs of its bridle. */
const strings = (shape: KiteDesign['shape']) => 1 + KITE_LOOKS[shape].ties.length

function createTails(design: KiteDesign) {
  const pieces = tailsOf(design), count = design.train * pieces.length
  if (count === 0) return null
  const geometry = new BufferGeometry(), points = new BufferAttribute(new Float32Array(count * TAIL * 6), 3).setUsage(DynamicDrawUsage)
  const colors: number[] = [], index: number[] = []
  const bows = design.tailStyle === 'bows' ? new InstancedMesh(BOW, new MeshBasicMaterial({ side: DoubleSide }), count * BOWS) : null
  for (let i = 0; i < count; i += 1) {
    const inks = pieces[i % pieces.length]!.colors.map((c) => new Color(c))
    for (let k = 0; k < TAIL; k += 1) {
      const c = inks[k % 4 < 2 ? 0 : 1]!, at = (i * TAIL + k) * 2
      colors.push(c.r, c.g, c.b, c.r, c.g, c.b)
      if (k > 0) index.push(at - 2, at - 1, at, at, at - 1, at + 1)
    }
    for (let k = 0; k < BOWS; k += 1) bows?.setColorAt(i * BOWS + k, inks[k % 2]!)
  }
  geometry.setAttribute('position', points)
  geometry.setAttribute('color', new Float32BufferAttribute(colors, 3))
  geometry.setIndex(index)
  return { pieces, geometry, points, bows }
}

function createLights({ shape, train }: KiteDesign) {
  const spots = lightSpots(shape), count = train * spots.length, plain = { toneMapped: false, fog: false }
  const cores = new InstancedMesh(new SphereGeometry(0.022, 8, 6), new MeshBasicMaterial(plain), count)
  const halos = new InstancedMesh(new SphereGeometry(1, 10, 8), new MeshBasicMaterial({ ...plain, transparent: true, opacity: 0.3, depthWrite: false }), count)
  for (let i = 0; i < count; i += 1) for (const mesh of [cores, halos]) mesh.setColorAt(i, new Color(GLOW[(i % spots.length) % 4]))
  return { spots: spots.map((at) => new Vector3(...at)), cores, halos }
}

/**
 * 連凧: the further kites, the same in everything as the first, each on a lead of its own tied
 * into the main line. The simulation has their pull; here each is set into its own wind at the end of its lead.
 */
export function Train({ view, design }: { view: FlightView; design: KiteDesign }) {
  // Whoever puts this up gives it the design as its key, so it is the same one all along.
  const state = useMemo(() => {
    const { shape, line, train, hummer, lights } = design
    const sails = isGold(design)
      ? new InstancedMesh(createSail(shape, 10), goldCloth(faceOf(design)), train)
      : new InstancedMesh(createSail(shape), new MeshBasicMaterial({ map: faceOf(design), vertexColors: true, side: DoubleSide, toneMapped: false }), train)
    const frames = new InstancedMesh(createFrame(shape, hummer), new MeshLambertMaterial({ vertexColors: true }), train)
    const cords = new InstancedMesh(new CylinderGeometry(1, 1, 1, 4, 1, true), createThread(line), train * strings(shape))
    const tails = createTails(design), lamps = lights ? createLights(design) : null
    const meshes = [sails, frames, cords, ...(tails?.bows ? [tails.bows] : []), ...(lamps ? [lamps.cores, lamps.halos] : [])]
    for (const mesh of meshes) { mesh.instanceMatrix.setUsage(DynamicDrawUsage); mesh.frustumCulled = false }
    return {
      meshes, sails, frames, cords, tails, lamps, m: new Matrix4(), axes: new Matrix4(), p: new Vector3(), s: new Vector3(), off: new Vector3(), q: new Quaternion(), roll: new Quaternion(),
      knot: new Vector3(), tow: new Vector3(), end: new Vector3(), across: new Vector3(), along: new Vector3(), at: new Vector3(), last: new Vector3(), flat: new Vector3(),
      turns: Array.from({ length: train }, () => new Quaternion()), leads: Array.from({ length: train }, () => new Vector3(0, 1, 0)),
      pose: { x: 0, y: 0, z: 0, w: 1 }, air: { x: 0, y: 0, z: 0 }, pull: { x: 0, y: 0, z: 0 }, ready: false,
    }
  }, [design])
  useEffect(() => () => {
    // The shape of a bow is shared by all there are.
    for (const mesh of state.meshes) { if (mesh.geometry !== BOW) mesh.geometry.dispose(); (mesh.material as Material).dispose(); mesh.dispose() }
    state.tails?.geometry.dispose()
  }, [state])
  const dim = useDim(), night = useNight(), letters = useRef<(Group | null)[]>([])
  useEffect(() => {
    const cloth = (state.sails.material as MeshBasicMaterial).color
    if (night && design.lights) cloth.copy(isGold(design) ? GOLD_LIT : LANTERN)
    else cloth.setScalar(dim)
    if (state.tails?.bows) (state.tails.bows.material as MeshBasicMaterial).color.setScalar(dim)
  }, [state, design, dim, night])

  useFrame(({ clock }, delta) => {
    const { sails, frames, cords, tails, lamps, m, axes, p, s, off, q, roll, turns, leads, pose, air, pull, knot, tow, end, across, along, at, last, flat } = state
    const { shape, train } = design, { bridle, mass } = KITES[shape], { ties } = KITE_LOOKS[shape], ease = state.ready ? 1 - Math.exp(-4 * delta) : 1
    state.ready = true
    let used = 0
    const cord = (from: Vector3, to: Vector3) => {
      off.subVectors(to, from)
      const length = Math.max(1e-6, off.length())
      cords.setMatrixAt(used, m.compose(s.addVectors(from, to).multiplyScalar(0.5), roll.setFromUnitVectors(UP, off.multiplyScalar(1 / length)), end.set(1, length, 1)))
      used += 1
    }
    for (let i = 0; i < train; i += 1) {
      const below = (i + 1) * trainSpacing(design), out = loadOut({ at: below }, view.flying), size = design.size * out
      pointBelow(view, below, knot)
      view.wind.sample(knot.x, knot.y, knot.z, view.time, air)
      trimPose(air, view.wind.heading, pose)
      const turn = turns[i]!.slerp(q.set(pose.x, pose.y, pose.z, pose.w), ease)
      // Each nods about its bridle a little, in its own time.
      roll.setFromAxisAngle(off.set(0, 0, 1), 0.09 * Math.sin(view.time * 1.7 + i * 2.1) * Math.min(1, Math.hypot(air.x, air.z) / 5))
      q.copy(turn).multiply(roll)
      // The lead points wherever the kite pulls; without wind that is down.
      loadForce(design.size ** 2 * 0.7, 0.05, air.x, air.y, air.z, pull)
      off.set(pull.x, pull.y - 9.81 * mass * design.size ** 2.2, pull.z).normalize()
      const lead = leads[i]!.lerp(off, ease).normalize()
      tow.copy(knot).addScaledVector(lead, LEAD * size)
      tow.y = Math.max(0.1 + 0.4 * design.size, tow.y)
      p.copy(tow).sub(off.set(bridle.x, bridle.y, bridle.z).multiplyScalar(size).applyQuaternion(q))
      m.compose(p, q, s.setScalar(size))
      sails.setMatrixAt(i, m)
      frames.setMatrixAt(i, m)
      const letter = letters.current[i]
      if (letter) { letter.position.copy(p); letter.quaternion.copy(q); letter.scale.setScalar(Math.max(1e-4, size)) }
      lamps?.spots.forEach((spot, k, { length }) => {
        const big = twinkle(clock.elapsedTime, k) * size
        at.copy(spot).multiplyScalar(size).applyQuaternion(q).add(p)
        lamps.cores.setMatrixAt(i * length + k, m.compose(at, q, s.setScalar(big)))
        lamps.halos.setMatrixAt(i * length + k, m.compose(at, q, s.setScalar(big * (night ? 0.12 : 0.07))))
      })
      cord(knot, tow)
      for (const tie of ties) cord(tow, at.set(...tie).multiplyScalar(size).applyQuaternion(q).add(p))
      if (!tails) continue
      // Streaming downwind and sagging, in a wave that runs along it.
      const speed = Math.hypot(air.x, air.y, air.z), sag = 9 / (speed * speed + 6)
      end.set(air.x, air.y - sag * Math.max(1, speed), air.z).normalize()
      across.set(1, 0, 0).applyQuaternion(q)
      flat.set(end.x, 0, end.z - 1e-3).normalize()
      tails.pieces.forEach((piece, j, { length: pieces }) => {
        const nth = i * pieces + j, length = piece.length * out
        off.set(...piece.at).multiplyScalar(out).applyQuaternion(q).add(p)
        for (let k = 0; k < TAIL; k += 1) {
          const u = k / (TAIL - 1), wave = Math.sin(view.time * 8 - u * 8.8 + i + j * 0.7) * Math.min(0.5, 0.09 * length) * u, n = (nth * TAIL + k) * 2
          const half = piece.width * out / 2 * tailWidth(piece.style, u)
          at.copy(off).addScaledVector(end, length * u).addScaledVector(across, wave)
          at.y += Math.abs(wave) * 0.3
          // What is too long to hang lies on the grass, away from the wind.
          if (at.y < 0.04) { at.addScaledVector(flat, 0.04 - at.y); at.y = 0.04 }
          tails.points.setXYZ(n, at.x - across.x * half, at.y - across.y * half, at.z - across.z * half)
          tails.points.setXYZ(n + 1, at.x + across.x * half, at.y + across.y * half, at.z + across.z * half)
          if (tails.bows && k > 0 && k % BOW_EVERY === 0) {
            const b = k / BOW_EVERY - 1
            along.subVectors(last, at)
            along.addScaledVector(across, -along.dot(across)).normalize()
            roll.setFromRotationMatrix(axes.makeBasis(across, along, s.crossVectors(across, along)))
            tails.bows.setMatrixAt(nth * BOWS + b, m.compose(at, roll, s.setScalar(bowSize(piece.width, b) * out)))
          }
          last.copy(at)
        }
      })
    }
    cords.count = used
    for (const mesh of state.meshes) mesh.instanceMatrix.needsUpdate = true
    if (tails) tails.points.needsUpdate = true
  })
  return (
    <>
      {[...design.word].slice(1, 1 + design.train).map((letter, i) => <group key={i} ref={(node) => { letters.current[i] = node }}><Letter design={design} letter={letter} belly={isGold(design)} /></group>)}
      {state.meshes.map((mesh) => <primitive key={mesh.uuid} object={mesh} />)}
      {state.tails && <mesh geometry={state.tails.geometry} frustumCulled={false}><meshBasicMaterial vertexColors color={new Color(dim, dim, dim)} side={DoubleSide} /></mesh>}
    </>
  )
}
