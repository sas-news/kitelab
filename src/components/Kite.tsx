import { useFrame } from '@react-three/fiber'
import { useEffect, useMemo, useRef } from 'react'
import {
  BufferAttribute, BufferGeometry, CircleGeometry, Color, DoubleSide, DynamicDrawUsage, Float32BufferAttribute,
  type Group, type Mesh, Vector3,
} from 'three'
import type { KiteId } from '@kitelab/kpe'
import { KITE_LOOKS, type KiteLook } from '../kites'
import type { FlightView } from '../rig'
import { KiteModel } from './KiteModel'

const TAIL_NODES = 16

export function Kite({ view, id }: { view: FlightView; id: KiteId }) {
  const group = useRef<Group>(null)
  const shadow = useRef<Mesh>(null)
  const disc = useMemo(() => new CircleGeometry(0.7, 20).rotateX(-Math.PI / 2), [])
  useEffect(() => () => disc.dispose(), [disc])

  useFrame(() => {
    const { position: p, quaternion: q } = view.render
    group.current?.position.set(p.x, p.y, p.z)
    group.current?.quaternion.set(q.x, q.y, q.z, q.w)
    if (shadow.current) {
      shadow.current.position.set(p.x, 0.03, p.z)
      shadow.current.scale.setScalar(1 + p.y * 0.02)
    }
  })

  return (
    <>
      <group ref={group}><KiteModel id={id} /></group>
      {KITE_LOOKS[id].tails.map((tail, i) => <Tail key={`${id}${i}`} view={view} {...tail} />)}
      <mesh ref={shadow} geometry={disc}>
        <meshBasicMaterial color="#16301a" transparent opacity={0.35} depthWrite={false} />
      </mesh>
    </>
  )
}

/** Ribbon tail. Its load is part of the physics; its shape is only for looks. */
function Tail({ view, at, length, width, colors: [first, second] }: { view: FlightView } & KiteLook['tails'][number]) {
  const segment = length / (TAIL_NODES - 1)
  const state = useMemo(() => {
    const geometry = new BufferGeometry()
    const attribute = new BufferAttribute(new Float32Array(TAIL_NODES * 6), 3).setUsage(DynamicDrawUsage)
    geometry.setAttribute('position', attribute)
    const colors: number[] = []
    const index: number[] = []
    for (let i = 0; i < TAIL_NODES; i += 1) {
      const c = new Color(i % 4 < 2 ? first : second)
      colors.push(c.r, c.g, c.b, c.r, c.g, c.b)
      if (i > 0) index.push(i * 2 - 2, i * 2 - 1, i * 2, i * 2, i * 2 - 1, i * 2 + 1)
    }
    geometry.setAttribute('color', new Float32BufferAttribute(colors, 3))
    geometry.setIndex(index)
    return {
      geometry, attribute,
      points: Array.from({ length: TAIL_NODES }, () => new Vector3()),
      previous: Array.from({ length: TAIL_NODES }, () => new Vector3()),
      root: new Vector3(), side: new Vector3(), delta: new Vector3(), air: { x: 0, y: 0, z: 0 }, started: false,
    }
  }, [first, second])
  useEffect(() => () => state.geometry.dispose(), [state])

  useFrame((_, frameDelta) => {
    const { points, previous, root, side, delta, air, attribute } = state
    const dt = Math.min(frameDelta, 1 / 30)
    const { position: p, quaternion: q } = view.render
    root.set(...at).applyQuaternion(q as never)
    root.x += p.x; root.y += p.y; root.z += p.z
    side.set(width / 2, 0, 0).applyQuaternion(q as never)
    if (!state.started || points[0]!.distanceTo(root) > 5) {
      points.forEach((point, i) => { point.copy(root); point.y -= i * 0.05; previous[i]!.copy(point) })
      state.started = true
    }
    const time = view.time
    const drag = 1 - Math.exp(-5 * dt)
    for (let i = 1; i < TAIL_NODES; i += 1) {
      const point = points[i]!, old = previous[i]!
      view.wind.sample(point.x, point.y, point.z, time, air)
      const flutter = Math.sin(time * 9 - i * 0.9) * 1.6
      delta.subVectors(point, old)
      old.copy(point)
      point.x += delta.x + (((air.x + flutter) * dt) - delta.x) * drag
      point.y += delta.y + ((air.y * dt) - delta.y) * drag - 9.81 * dt * dt
      point.z += delta.z + ((air.z * dt) - delta.z) * drag
    }
    points[0]!.copy(root)
    for (let pass = 0; pass < 6; pass += 1) {
      for (let i = 1; i < TAIL_NODES; i += 1) {
        const a = points[i - 1]!, b = points[i]!
        delta.subVectors(b, a)
        const error = 1 - segment / Math.max(1e-6, delta.length())
        delta.multiplyScalar(error * (i === 1 ? 1 : 0.5))
        b.sub(delta)
        if (i > 1) a.add(delta)
        if (b.y < 0.04) b.y = 0.04
      }
    }
    for (let i = 0; i < TAIL_NODES; i += 1) {
      const point = points[i]!
      const taper = 1 - 0.5 * i / TAIL_NODES
      attribute.setXYZ(i * 2, point.x - side.x * taper, point.y - side.y * taper, point.z - side.z * taper)
      attribute.setXYZ(i * 2 + 1, point.x + side.x * taper, point.y + side.y * taper, point.z + side.z * taper)
    }
    attribute.needsUpdate = true
  })

  return (
    <mesh geometry={state.geometry} frustumCulled={false}>
      <meshBasicMaterial vertexColors side={DoubleSide} />
    </mesh>
  )
}
