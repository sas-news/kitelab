import { useFrame } from '@react-three/fiber'
import { useEffect, useMemo, useRef } from 'react'
import { BufferGeometry, Color, DoubleSide, Float32BufferAttribute, type Group, Matrix4, Vector3 } from 'three'
import { WHEELS_AT } from '../lobby'
import { PLACE_LIST } from '../places'
import type { Rig } from '../rig'
import { useDim } from '../graphics'
import { Surface } from './Surface'
import { Supply } from './Tool'

/** In a row beside the first board, in sight from where one arrives. */
const WHEELS = [
  { at: [-1.86, -0.62], tall: 0.8, colors: ['#e0432f', '#fdf8ec'] },
  { at: [-2.1, -0.5], tall: 0.98, colors: ['#f7b733', '#24457a'] },
  { at: [-2.3, -0.3], tall: 0.8, colors: ['#1f9e95', '#fdf8ec'] },
  { at: [-2.5, -0.1], tall: 0.98, colors: ['#d9679a', '#f7b733'] },
] as const
/** Where the hand holds the stick, above its foot. */
const HOLD = 0.38

const HOMES = WHEELS.map(({ at: [x, z] }) => ({ x: x + WHEELS_AT[0] + 1.98, y: HOLD, z: z + WHEELS_AT[1] - 0.64 }))

/** Four folded sails, each with a corner bent to the hub. */
function createWheel([front, back]: readonly [string, string]): BufferGeometry {
  const position: number[] = [], color: number[] = []
  const a = new Color(front), b = new Color(back), r = 0.17
  for (let i = 0; i < 4; i += 1) {
    const angle = i * Math.PI / 2, at = (turn: number, radius: number, z: number) => [Math.cos(angle + turn) * radius, Math.sin(angle + turn) * radius, z]
    const hub = [0, 0, 0], corner = at(0, r, 0), side = at(Math.PI / 4, r * 0.72, 0.03), tip = at(Math.PI / 4, r * 0.25, 0.055)
    position.push(...hub, ...corner, ...side, ...hub, ...side, ...tip)
    for (const c of [a, a, a, b, b, b]) color.push(c.r, c.g, c.b)
  }
  const geometry = new BufferGeometry()
  geometry.setAttribute('position', new Float32BufferAttribute(position, 3))
  geometry.setAttribute('color', new Float32BufferAttribute(color, 3))
  geometry.computeVertexNormals()
  return geometry
}

/** Stuck in the ground they turn to the wind by themselves. Take one along, and it is the wind of running that turns it. */
export function Pinwheels({ rig }: { rig: Rig }) {
  return PLACE_LIST.flatMap(({ id: place, x }) => WHEELS.map(({ tall, colors }, i) => (
    <Supply key={`${place}${i}`} name={place === 'field' ? `wheel${i}` : `wheel${i}-${place}`} single rig={rig} kind="wheel" home={{ ...HOMES[i]!, x: HOMES[i]!.x + x }}>
      {(id) => <Pinwheel rig={rig} id={id} tall={tall} colors={colors} />}
    </Supply>
  )))
}

function Pinwheel({ rig, id, tall, colors }: { rig: Rig; id: string; tall: number; colors: readonly [string, string] }) {
  const body = useRef<Group>(null), head = useRef<Group>(null)
  const wheel = useMemo(() => createWheel(colors), [colors])
  const dim = useDim()
  const state = useMemo(() => ({ air: { x: 0, y: 0, z: 0 }, spin: 0, at: new Vector3(), was: new Vector3(NaN), moving: new Vector3(), face: new Vector3(), m: new Matrix4(), s: new Vector3(), vane: true }), [])
  useEffect(() => () => wheel.dispose(), [wheel])
  useFrame((_, delta) => {
    if (!head.current || !body.current || !rig.root || delta <= 0) return
    const { air, at, was, moving, face, m, s } = state, held = rig.toolsHeld.has(id)
    head.current.updateWorldMatrix(true, false)
    rig.root.worldToLocal(at.setFromMatrixPosition(head.current.matrixWorld))
    // How it is moved about, a little smoothed: hands and packets jerk. A leap is no wind.
    if (held && Number.isFinite(was.x) && at.distanceTo(was) < 3) moving.lerp(s.subVectors(at, was).multiplyScalar(1 / delta), 1 - Math.exp(-delta * 8))
    else moving.set(0, 0, 0)
    was.copy(at)
    rig.wind.sample(at.x, Math.max(0.2, at.y), at.z, rig.session.sim.time, air)
    const x = air.x - moving.x, y = air.y - moving.y, z = air.z - moving.z, ease = 1 - Math.exp(-delta * 1.5)
    if (!held && Math.hypot(x, z) > 0.4) {
      // Free on its stick it comes round when the wind has really changed, not for every puff.
      s.set(-x, -y, -z).transformDirection(m.copy(body.current.matrixWorld).invert().multiply(rig.root.matrixWorld))
      const off = Math.atan2(s.x, s.z) - head.current.rotation.y
      const turn = Math.atan2(Math.sin(off), Math.cos(off))
      state.vane = Math.abs(turn) > (state.vane ? 0.08 : 0.7)
      if (state.vane) head.current.rotation.y += turn * ease
    }
    // Only air along the axle turns it: from the front one way, from behind the other.
    face.set(0, 0, 1).transformDirection(m.copy(rig.root.matrixWorld).invert().multiply(head.current.matrixWorld))
    const through = -(x * face.x + y * face.y + z * face.z)
    const target = Math.sign(through) * Math.min(26, Math.max(0, Math.abs(through) - 0.5) * 4.5)
    // Heavy enough to run on through a lull, light enough to follow a run.
    state.spin += (target - state.spin) * (1 - Math.exp(-delta * (held ? 4 : 1.5)))
    head.current.children[0]!.rotation.z -= state.spin * delta
  })
  return (
    <group ref={body}>
      <mesh position={[0, tall / 2 - HOLD, 0]}><cylinderGeometry args={[0.008, 0.01, tall, 6]} /><Surface color="#c79a5b" kind="wood" /></mesh>
      <group ref={head} position={[0, tall - HOLD, 0]}>
        <mesh geometry={wheel} position={[0, 0, 0.035]}><meshBasicMaterial vertexColors color={new Color(dim, dim, dim)} side={DoubleSide} /></mesh>
      </group>
      <mesh position={[0, tall / 2 - HOLD + 0.05, 0]}><cylinderGeometry args={[0.11, 0.11, tall + 0.1, 8]} /><meshBasicMaterial visible={false} /></mesh>
    </group>
  )
}
