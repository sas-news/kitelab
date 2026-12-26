import { useFrame } from '@react-three/fiber'
import { useEffect, useMemo, useRef } from 'react'
import {
  BufferAttribute, BufferGeometry, CircleGeometry, Color, DoubleSide, DynamicDrawUsage, Float32BufferAttribute,
  type Group, type Mesh, Vector3,
} from 'three'
import { COLORS } from '../constants'
import type { Rig } from '../rig'

const TAIL_NODES = 16
const TAIL_SEGMENT = 0.26

/** The sail exactly as the physics sees it: a diamond folded back along its spine. */
function createSail(rig: Rig): BufferGeometry {
  const k = rig.session.sim.kite
  const tipX = Math.cos(k.dihedral) * k.halfSpan
  const tipZ = -Math.sin(k.dihedral) * k.halfSpan
  const nose = [0, k.noseY, 0], tail = [0, k.tailY, 0], centre = [0, k.sparY, 0]
  const right = [tipX, k.sparY, tipZ], left = [-tipX, k.sparY, tipZ]
  const mix = (a: number[], b: number[], t: number) => a.map((v, i) => v + (b[i]! - v) * t)
  const positions: number[] = []
  const colors: number[] = []
  const tri = (color: string, ...points: number[][]) => {
    const c = new Color(color)
    for (const p of points) { positions.push(...p); colors.push(c.r, c.g, c.b) }
  }
  for (const [side, top, bottom] of [[right, COLORS.red, COLORS.paper], [left, COLORS.yellow, COLORS.navy]] as const) {
    tri(top, centre, side, nose)
    // A contrasting band makes the kite's attitude readable from far away.
    const a = mix(centre, tail, 0.45), b = mix(side, tail, 0.45)
    tri(bottom, centre, a, side)
    tri(bottom, a, b, side)
    tri(COLORS.red, a, tail, b)
  }
  const geometry = new BufferGeometry()
  geometry.setAttribute('position', new Float32BufferAttribute(positions, 3))
  geometry.setAttribute('color', new Float32BufferAttribute(colors, 3))
  geometry.computeVertexNormals()
  return geometry
}

function createStrings(rig: Rig): BufferGeometry {
  const { bridle: b, noseY, tailY } = rig.session.sim.kite
  const geometry = new BufferGeometry()
  geometry.setAttribute('position', new Float32BufferAttribute([
    0, noseY * 0.75, 0, b.x, b.y, b.z, 0, tailY * 0.5, 0, b.x, b.y, b.z,
  ], 3))
  return geometry
}

export function Kite({ rig }: { rig: Rig }) {
  const group = useRef<Group>(null)
  const shadow = useRef<Mesh>(null)
  const sail = useMemo(() => createSail(rig), [rig])
  const strings = useMemo(() => createStrings(rig), [rig])
  const disc = useMemo(() => new CircleGeometry(0.7, 20).rotateX(-Math.PI / 2), [])
  const { noseY, tailY, sparY, halfSpan, dihedral } = rig.session.sim.kite

  useEffect(() => () => { sail.dispose(); strings.dispose(); disc.dispose() }, [sail, strings, disc])

  useFrame(() => {
    const { position: p, quaternion: q } = rig.render
    group.current?.position.set(p.x, p.y, p.z)
    group.current?.quaternion.set(q.x, q.y, q.z, q.w)
    if (shadow.current) {
      shadow.current.position.set(p.x, 0.03, p.z)
      shadow.current.scale.setScalar(1 + p.y * 0.02)
    }
  })

  return (
    <>
      <group ref={group}>
        <mesh geometry={sail}>
          {/* Thin cloth glows with the sky behind it, so it is drawn unlit from both sides. */}
          <meshBasicMaterial vertexColors side={DoubleSide} toneMapped={false} />
        </mesh>
        <lineSegments geometry={strings}><lineBasicMaterial color="#ffffff" /></lineSegments>
        <mesh position={[0, (noseY + tailY) / 2, -0.012]}>
          <cylinderGeometry args={[0.008, 0.008, noseY - tailY, 5]} />
          <meshLambertMaterial color="#6b4a2f" />
        </mesh>
        {[1, -1].map((side) => (
          <mesh
            key={side}
            position={[side * Math.cos(dihedral) * halfSpan / 2, sparY, -Math.sin(dihedral) * halfSpan / 2 - 0.012]}
            rotation={[0, side * dihedral, Math.PI / 2]}
          >
            <cylinderGeometry args={[0.007, 0.007, halfSpan, 5]} />
            <meshLambertMaterial color="#6b4a2f" />
          </mesh>
        ))}
      </group>
      <Tail rig={rig} />
      <mesh ref={shadow} geometry={disc}>
        <meshBasicMaterial color="#16301a" transparent opacity={0.35} depthWrite={false} />
      </mesh>
    </>
  )
}

/** Ribbon tail. Its load is part of the physics; its shape is only for looks. */
function Tail({ rig }: { rig: Rig }) {
  const state = useMemo(() => {
    const geometry = new BufferGeometry()
    const attribute = new BufferAttribute(new Float32Array(TAIL_NODES * 6), 3).setUsage(DynamicDrawUsage)
    geometry.setAttribute('position', attribute)
    const colors: number[] = []
    const index: number[] = []
    for (let i = 0; i < TAIL_NODES; i += 1) {
      const c = new Color(i % 4 < 2 ? COLORS.red : COLORS.yellow)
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
  }, [])
  useEffect(() => () => state.geometry.dispose(), [state])

  useFrame((_, frameDelta) => {
    const { points, previous, root, side, delta, air, attribute } = state
    const dt = Math.min(frameDelta, 1 / 30)
    const { position: p, quaternion: q } = rig.render
    root.set(0, rig.session.sim.kite.tailY, 0).applyQuaternion(q as never)
    root.x += p.x; root.y += p.y; root.z += p.z
    side.set(0.045, 0, 0).applyQuaternion(q as never)
    if (!state.started || points[0]!.distanceTo(root) > 5) {
      points.forEach((point, i) => { point.copy(root); point.y -= i * 0.05; previous[i]!.copy(point) })
      state.started = true
    }
    const time = rig.session.sim.time
    const drag = 1 - Math.exp(-5 * dt)
    for (let i = 1; i < TAIL_NODES; i += 1) {
      const point = points[i]!, old = previous[i]!
      rig.wind.sample(point.x, point.y, point.z, time, air)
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
        const error = 1 - TAIL_SEGMENT / Math.max(1e-6, delta.length())
        delta.multiplyScalar(error * (i === 1 ? 1 : 0.5))
        b.sub(delta)
        if (i > 1) a.add(delta)
        if (b.y < 0.04) b.y = 0.04
      }
    }
    for (let i = 0; i < TAIL_NODES; i += 1) {
      const point = points[i]!
      const width = 1 - 0.5 * i / TAIL_NODES
      attribute.setXYZ(i * 2, point.x - side.x * width, point.y - side.y * width, point.z - side.z * width)
      attribute.setXYZ(i * 2 + 1, point.x + side.x * width, point.y + side.y * width, point.z + side.z * width)
    }
    attribute.needsUpdate = true
  })

  return (
    <mesh geometry={state.geometry} frustumCulled={false}>
      <meshBasicMaterial vertexColors side={DoubleSide} />
    </mesh>
  )
}
