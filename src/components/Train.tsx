import { KITES, loadOut, trainSpacing, trimPose, type KiteDesign } from '@kitelab/kpe'
import { useFrame } from '@react-three/fiber'
import { useEffect, useMemo } from 'react'
import {
  BufferGeometry, CylinderGeometry, DoubleSide, DynamicDrawUsage, Float32BufferAttribute, InstancedMesh, Matrix4, MeshBasicMaterial, MeshLambertMaterial,
  Quaternion, Vector3,
} from 'three'
import { createSail, KITE_LOOKS, paintingOf } from '../kites'
import { pointBelow } from '../line'
import type { FlightView } from '../rig'

const MOST = 5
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

/** 連凧: the further kites on the line. The simulation has their pull; here each is set into its own wind. */
export function Train({ view, design }: { view: FlightView; design: KiteDesign }) {
  const { shape, color } = design
  const state = useMemo(() => {
    const sails = new InstancedMesh(createSail(shape), new MeshBasicMaterial({ map: paintingOf(shape, color), vertexColors: true, side: DoubleSide, toneMapped: false }), MOST)
    const frames = new InstancedMesh(createFrame(shape), new MeshLambertMaterial({ color: '#6b4a2f' }), MOST)
    for (const mesh of [sails, frames]) { mesh.instanceMatrix.setUsage(DynamicDrawUsage); mesh.frustumCulled = false }
    return {
      sails, frames, m: new Matrix4(), p: new Vector3(), s: new Vector3(), off: new Vector3(), q: new Quaternion(), roll: new Quaternion(),
      turns: Array.from({ length: MOST }, () => new Quaternion()), pose: { x: 0, y: 0, z: 0, w: 1 }, air: { x: 0, y: 0, z: 0 }, ready: false,
    }
  }, [shape, color])
  useEffect(() => () => {
    for (const mesh of [state.sails, state.frames]) { mesh.geometry.dispose(); (mesh.material as MeshBasicMaterial).dispose(); mesh.dispose() }
  }, [state])
  useFrame((_, delta) => {
    const { sails, frames, m, p, s, off, q, roll, turns, pose, air } = state
    const { bridle } = KITES[shape], ease = state.ready ? 1 - Math.exp(-4 * delta) : 1
    state.ready = true
    for (let i = 0; i < design.train; i += 1) {
      const at = (i + 1) * trainSpacing(design.size)
      pointBelow(view, at, p)
      view.wind.sample(p.x, p.y, p.z, view.time, air)
      trimPose(air, view.wind.heading, pose)
      const turn = turns[i]!.slerp(q.set(pose.x, pose.y, pose.z, pose.w), ease)
      // Each nods about its bridle a little, in its own time.
      roll.setFromAxisAngle(off.set(0, 0, 1), 0.09 * Math.sin(view.time * 1.7 + i * 2.1) * Math.min(1, Math.hypot(air.x, air.z) / 5))
      q.copy(turn).multiply(roll)
      p.sub(off.set(bridle.x, bridle.y, bridle.z).multiplyScalar(design.size).applyQuaternion(q))
      p.y = Math.max(0.1 + 0.25 * design.size, p.y)
      m.compose(p, q, s.setScalar(design.size * loadOut({ at }, view.flying)))
      sails.setMatrixAt(i, m)
      frames.setMatrixAt(i, m)
    }
    sails.count = frames.count = design.train
    sails.instanceMatrix.needsUpdate = frames.instanceMatrix.needsUpdate = true
  })
  return <><primitive object={state.sails} /><primitive object={state.frames} /></>
}
