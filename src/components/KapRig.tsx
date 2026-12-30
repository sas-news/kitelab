import { cameraAt, type Contact, Hanger, type KiteDesign, uprightOf } from '@kitelab/kpe'
import { useFrame } from '@react-three/fiber'
import { useEffect, useMemo, useRef } from 'react'
import { BufferAttribute, BufferGeometry, Color, DynamicDrawUsage, Euler, type Group, Quaternion, Vector3 } from 'three'
import { pointBelow } from '../line'
import type { FlightView } from '../rig'
import { useDim } from '../graphics'
import { Surface } from './Surface'

const UP = new Vector3(0, 1, 0)
/** So far it is kept off whatever it leans on. */
const CLEAR = 0.12, touch: Contact = { depth: 0, nx: 0, ny: 0, nz: 0 }
/** Half the distance between the two pulley blocks on the line, and half the cross's arms. */
const SPREAD = 0.55, ARM = 0.16
/** The lens, below the middle of the cross. */
const DROP = 0.2
/**
 * Swing of the string that reaches the camera. A Picavet's one loop of string runs freely over
 * eight pulleys, so the cross stays level while the whole of it swings; a rod takes the camera along.
 */
const HANGS = 0.7
/** Metres from the reel to a camera that is still to go up. */
const WAITS = 1.1
const PASSED = { picavet: 0.05, rod: 1 } as const

/** The camera under somebody's line: hangs, turns its servos, and says where its lens is. */
export function KapRig({ view, design }: { view: FlightView; design: KiteDesign }) {
  const mount = design.camera, dim = useDim()
  const group = useRef<Group>(null), cross = useRef<Group>(null), head = useRef<Group>(null), body = useRef<Group>(null), lamp = useRef<Group>(null)
  const state = useMemo(() => {
    const geometry = new BufferGeometry(), points = new BufferAttribute(new Float32Array(16 * 3), 3).setUsage(DynamicDrawUsage)
    geometry.setAttribute('position', points)
    return {
      geometry, points, hanger: new Hanger(HANGS), at: new Vector3(), a: new Vector3(), b: new Vector3(), c: new Vector3(), along: new Vector3(),
      spot: new Vector3(), swing: new Quaternion(), level: new Quaternion(), yaw: new Quaternion(), aim: new Quaternion(), euler: new Euler(0, 0, 0, 'YXZ'), air: { x: 0, y: 0, z: 0 },
    }
  }, [])
  useEffect(() => () => state.geometry.dispose(), [state])
  useFrame((_, delta) => {
    const { kap } = view, node = group.current
    if (mount === 'none') { kap.out = false; return }
    // It is there from the start: until its place on the line is off the reel, it waits just before that.
    // And it goes on looking when the line has parted, all the way down.
    const out = view.flying > WAITS + 0.2
    kap.out = out
    if (lamp.current) lamp.current.visible = kap.live
    if (!node) return
    node.visible = out
    if (!out) return
    const { hanger, at, a, b, c, along, swing, level, yaw, aim, euler, air, points } = state
    const below = Math.min(cameraAt(design), view.flying - WAITS)
    pointBelow(view, below, at)
    pointBelow(view, below - SPREAD, a)
    pointBelow(view, Math.min(below + SPREAD, view.flying), b)
    view.wind.sample(at.x, at.y, at.z, view.time, air)
    // Eight pulleys rub, which is what a Picavet is for; a rod on a hook swings longer.
    hanger.friction = mount === 'picavet' ? 3 : 0.8
    // It swings, and lies, over the ground as that is out there.
    const ground = view.wind.ground?.(at.x, at.z) ?? 0
    at.y -= ground
    hanger.update(delta, at, air)
    const spot = state.spot.copy(hanger.position as Vector3)
    spot.y = Math.max(DROP + 0.08, spot.y)
    // Nor does it sink into a roof or a wall that the line lies on.
    for (let i = 0; i < 4 && view.wind.solid?.(spot.x, spot.y - DROP + ground, spot.z, touch); i += 1) { spot.x += touch.nx * (touch.depth + CLEAR); spot.y += touch.ny * (touch.depth + CLEAR); spot.z += touch.nz * (touch.depth + CLEAR) }
    const { x, y, z } = spot
    swing.setFromUnitVectors(UP, uprightOf(c.set(at.x - x, at.y - y, at.z - z), at.y, HANGS, c) as Vector3)
    at.y += ground
    level.identity().slerp(swing, PASSED[mount])
    along.subVectors(b, a)
    // The cross keeps its bearing by the line; a rod is free to twist to and fro.
    const twist = mount === 'rod' ? 0.35 * Math.sin(view.time * 0.9) * Math.min(1.5, Math.hypot(air.x, air.z) / 5) : 0
    yaw.setFromAxisAngle(UP, Math.atan2(along.x, along.z) + twist)
    node.position.set(x, y + ground, z)
    cross.current?.quaternion.copy(level).multiply(yaw)
    aim.setFromEuler(euler.set(kap.tilt, kap.pan + twist, 0))
    kap.quaternion.copy(level).multiply(aim)
    kap.position.set(0, -DROP, 0).applyQuaternion(level).add(node.position)
    head.current?.position.copy(kap.position).sub(node.position)
    head.current?.quaternion.copy(level).multiply(yaw.setFromAxisAngle(UP, kap.pan + twist))
    if (body.current) body.current.rotation.x = kap.tilt
    // Strings, in the rig's own place: from either block to all four arms, or one straight up.
    const count = mount === 'picavet' ? 8 : 1
    for (let i = 0; i < count; i += 1) {
      const top = mount === 'rod' ? at : i < 4 ? a : b, angle = Math.PI / 4 + (i % 4) * Math.PI / 2
      if (mount === 'rod') c.set(0, 0, 0)
      else c.set(Math.cos(angle) * ARM, 0, Math.sin(angle) * ARM).applyQuaternion(cross.current!.quaternion)
      points.setXYZ(i * 2, top.x - x, top.y - y - ground, top.z - z)
      points.setXYZ(i * 2 + 1, c.x, c.y, c.z)
    }
    state.geometry.setDrawRange(0, count * 2)
    points.needsUpdate = true
  })
  if (mount === 'none') return null
  return (
    <group ref={group} visible={false}>
      <lineSegments geometry={state.geometry} frustumCulled={false}><lineBasicMaterial color={new Color(dim, dim, dim)} /></lineSegments>
      <group ref={cross}>
        {(mount === 'picavet' ? [Math.PI / 4, -Math.PI / 4] : []).map((turn) => (
          <mesh key={turn} rotation={[0, turn, 0]}>
            <boxGeometry args={[ARM * 2, 0.014, 0.022]} />
            <Surface color="#c9ced2" kind="metal" />
          </mesh>
        ))}
        <mesh position={[0, -0.05, 0]}>
          <cylinderGeometry args={[0.012, 0.012, 0.1, 6]} />
          <Surface color="#59656d" kind="metal" />
        </mesh>
      </group>
      <group ref={head}>
        {[-0.095, 0.095].map((x) => (
          <mesh key={x} position={[x, 0.045, 0]}><boxGeometry args={[0.012, 0.13, 0.03]} /><Surface color="#c9ced2" kind="metal" /></mesh>
        ))}
        <mesh position={[0, 0.11, 0]}><boxGeometry args={[0.2, 0.012, 0.03]} /><Surface color="#c9ced2" kind="metal" /></mesh>
        {/* The lens is where the picture is taken from, so everything lies behind it. */}
        <group ref={body}>
          {/* Red while its picture is on the board: this is the one that is being worked. */}
          <group ref={lamp} position={[0, 0.07, 0.07]} visible={false}>
            <mesh><sphereGeometry args={[0.022, 10, 8]} /><meshBasicMaterial color="#ff3b2a" toneMapped={false} fog={false} /></mesh>
            <mesh><sphereGeometry args={[0.1, 12, 10]} /><meshBasicMaterial color="#ff3b2a" transparent opacity={0.3} depthWrite={false} toneMapped={false} fog={false} /></mesh>
          </group>
          <mesh position={[0, 0, 0.05]}><boxGeometry args={[0.16, 0.09, 0.05]} /><Surface color="#e0432f" glow={0.25} /></mesh>
          <mesh position={[0, 0, 0.015]} rotation={[Math.PI / 2, 0, 0]}><cylinderGeometry args={[0.032, 0.036, 0.03, 16]} /><Surface color="#22313a" /></mesh>
        </group>
      </group>
    </group>
  )
}
