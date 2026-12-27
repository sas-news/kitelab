import { KITES, loadForce, loadOut, TRAIN_TAIL, trainSpacing, trimPose, type KiteDesign } from '@kitelab/kpe'
import { useFrame } from '@react-three/fiber'
import { useEffect, useMemo } from 'react'
import {
  BufferAttribute, BufferGeometry, Color, CylinderGeometry, DoubleSide, DynamicDrawUsage, Float32BufferAttribute, InstancedMesh, Matrix4, MeshBasicMaterial, MeshLambertMaterial,
  Quaternion, Vector3,
} from 'three'
import { createSail, KITE_LOOKS, paintingOf } from '../kites'
import { pointBelow } from '../line'
import type { FlightView } from '../rig'
import { useDim } from '../graphics'
import { createThread } from './KiteLine'
import { tailsOf } from '../tails'

const MOST = 5
/** Length of a lead, for a kite of the usual size. */
const LEAD = 0.9
const UP = new Vector3(0, 1, 0)

/** All the sticks of a frame in one piece. */
function createFrame(id: KiteDesign['shape']): BufferGeometry {
  const position: number[] = [], normal: number[] = []
  const a = new Vector3(), d = new Vector3(), m = new Matrix4(), q = new Quaternion(), one = new Vector3(1, 1, 1)
  for (const [from, to] of KITE_LOOKS[id].sticks) {
    a.set(...from); d.set(...to).sub(a)
    const stick = new CylinderGeometry(0.008, 0.008, d.length(), 4, 1, true).toNonIndexed()
    a.addScaledVector(d, 0.5)
    if (id !== 'box') a.z -= 0.012
    stick.applyMatrix4(m.compose(a, q.setFromUnitVectors(UP, d.normalize()), one))
    position.push(...stick.getAttribute('position').array)
    normal.push(...stick.getAttribute('normal').array)
    stick.dispose()
  }
  const frame = new BufferGeometry()
  frame.setAttribute('position', new Float32BufferAttribute(position, 3))
  frame.setAttribute('normal', new Float32BufferAttribute(normal, 3))
  return frame
}

const TAIL = 9
/** Every string of every lower kite: its own lead from the main line, and the legs of its bridle. */
const strings = (shape: KiteDesign['shape']) => 1 + KITE_LOOKS[shape].ties.length

/**
 * 連凧: the further kites, each on a lead of its own tied into the main line. The simulation
 * has their pull; here each is set into its own wind at the end of its lead.
 */
export function Train({ view, design }: { view: FlightView; design: KiteDesign }) {
  const { shape, color, line } = design
  const state = useMemo(() => {
    const sails = new InstancedMesh(createSail(shape), new MeshBasicMaterial({ map: paintingOf(shape, color), vertexColors: true, side: DoubleSide, toneMapped: false }), MOST)
    const frames = new InstancedMesh(createFrame(shape), new MeshLambertMaterial({ color: '#6b4a2f' }), MOST)
    const cords = new InstancedMesh(new CylinderGeometry(1, 1, 1, 4, 1, true), createThread(line), MOST * strings(shape))
    for (const mesh of [sails, frames, cords]) { mesh.instanceMatrix.setUsage(DynamicDrawUsage); mesh.frustumCulled = false }
    return {
      sails, frames, cords, m: new Matrix4(), p: new Vector3(), s: new Vector3(), off: new Vector3(), q: new Quaternion(), roll: new Quaternion(), knot: new Vector3(), tow: new Vector3(), end: new Vector3(),
      turns: Array.from({ length: MOST }, () => new Quaternion()), leads: Array.from({ length: MOST }, () => new Vector3(0, 1, 0)),
      pose: { x: 0, y: 0, z: 0, w: 1 }, air: { x: 0, y: 0, z: 0 }, pull: { x: 0, y: 0, z: 0 }, ready: false,
    }
  }, [shape, color, line])
  useEffect(() => () => {
    for (const mesh of [state.sails, state.frames, state.cords]) { mesh.geometry.dispose(); (mesh.material as MeshBasicMaterial).dispose(); mesh.dispose() }
  }, [state])
  const dim = useDim()
  useEffect(() => { (state.sails.material as MeshBasicMaterial).color.setScalar(dim) }, [state, dim])
  const tail = useMemo(() => {
    const [piece] = tailsOf({ ...design, tailStyle: 'ribbon' })
    if (!piece || design.train === 0) return null
    const geometry = new BufferGeometry(), points = new BufferAttribute(new Float32Array(MOST * TAIL * 6), 3).setUsage(DynamicDrawUsage)
    const colors: number[] = [], index: number[] = []
    for (let i = 0; i < MOST; i += 1) {
      for (let k = 0; k < TAIL; k += 1) {
        const c = new Color(piece.colors[k % 2]), at = (i * TAIL + k) * 2
        colors.push(c.r, c.g, c.b, c.r, c.g, c.b)
        if (k > 0) index.push(at - 2, at - 1, at, at, at - 1, at + 1)
      }
    }
    geometry.setAttribute('position', points)
    geometry.setAttribute('color', new Float32BufferAttribute(colors, 3))
    geometry.setIndex(index)
    geometry.setDrawRange(0, design.train * (TAIL - 1) * 6)
    return { geometry, points, piece }
  }, [design])
  useEffect(() => () => { tail?.geometry.dispose() }, [tail])
  useFrame((_, delta) => {
    const { sails, frames, cords, m, p, s, off, q, roll, turns, leads, pose, air, pull, knot, tow, end } = state
    const { bridle, mass } = KITES[shape], { ties } = KITE_LOOKS[shape], ease = state.ready ? 1 - Math.exp(-4 * delta) : 1
    state.ready = true
    let used = 0
    const cord = (from: Vector3, to: Vector3) => {
      off.subVectors(to, from)
      const length = Math.max(1e-6, off.length())
      cords.setMatrixAt(used, m.compose(s.addVectors(from, to).multiplyScalar(0.5), roll.setFromUnitVectors(UP, off.multiplyScalar(1 / length)), end.set(1, length, 1)))
      used += 1
    }
    for (let i = 0; i < design.train; i += 1) {
      const at = (i + 1) * trainSpacing(design.size), out = loadOut({ at }, view.flying), size = design.size * out
      pointBelow(view, at, knot)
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
      cord(knot, tow)
      for (const tie of ties) {
        state.off.set(...tie).multiplyScalar(size).applyQuaternion(q).add(p)
        cord(tow, knot.copy(state.off))
      }
      if (tail) {
        // Streaming downwind and sagging, in a wave that runs along it.
        const { piece, points } = tail, speed = Math.hypot(air.x, air.y, air.z), sag = 9 / (speed * speed + 6)
        const length = piece.length * TRAIN_TAIL * out, w = piece.width * out / 2
        off.set(piece.at[0], piece.at[1], piece.at[2]).multiplyScalar(out).applyQuaternion(q).add(p)
        end.set(air.x, air.y - sag * Math.max(1, speed), air.z).normalize()
        s.set(w, 0, 0).applyQuaternion(q)
        for (let k = 0; k < TAIL; k += 1) {
          const u = k / (TAIL - 1), wave = Math.sin(view.time * 8 - k * 1.1 + i) * 0.09 * u * length, thin = 1 - 0.5 * u, n = (i * TAIL + k) * 2
          const x = off.x + end.x * length * u + s.x / Math.max(w, 1e-6) * wave, y = Math.max(0.04, off.y + end.y * length * u + Math.abs(wave) * 0.3), z = off.z + end.z * length * u + s.z / Math.max(w, 1e-6) * wave
          points.setXYZ(n, x - s.x * thin, y - s.y * thin, z - s.z * thin)
          points.setXYZ(n + 1, x + s.x * thin, y + s.y * thin, z + s.z * thin)
        }
        points.needsUpdate = true
      }
    }
    sails.count = frames.count = design.train
    cords.count = used
    sails.instanceMatrix.needsUpdate = frames.instanceMatrix.needsUpdate = cords.instanceMatrix.needsUpdate = true
  })
  return (
    <>
      <primitive object={state.sails} /><primitive object={state.frames} /><primitive object={state.cords} />
      {tail && <mesh geometry={tail.geometry} frustumCulled={false}><meshBasicMaterial vertexColors color={new Color(dim, dim, dim)} side={DoubleSide} /></mesh>}
    </>
  )
}
