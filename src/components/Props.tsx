import { useFrame } from '@react-three/fiber'
import { Interactable, useViewpoint } from '@xrift/world-components'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  BufferGeometry, Color, DoubleSide, DynamicDrawUsage, Float32BufferAttribute, type Group, InstancedMesh, Matrix4, type MeshBasicMaterial, type PerspectiveCamera, Quaternion,
  ShaderMaterial, SphereGeometry, Vector3,
} from 'three'
import type { Rig } from '../rig'
import { useDim } from '../graphics'
import { Surface } from './Surface'
import { Supply } from './Tool'

const AXIS_X = new Vector3(1, 0, 0)

/** Small things that show the wind where the player stands: pinwheels and soap bubbles. */
export function Props({ rig }: { rig: Rig }) {
  return <><Pinwheels rig={rig} /><Bubbles rig={rig} /></>
}

/** In a row between the table and the first board, in sight from where one arrives. */
const WHEELS = [
  { at: [-1.86, -0.62], tall: 0.8, colors: ['#e0432f', '#fdf8ec'] },
  { at: [-2.1, -0.5], tall: 0.98, colors: ['#f7b733', '#24457a'] },
  { at: [-2.3, -0.3], tall: 0.8, colors: ['#1f9e95', '#fdf8ec'] },
  { at: [-2.5, -0.1], tall: 0.98, colors: ['#d9679a', '#f7b733'] },
] as const
/** Where the hand holds the stick, above its foot. */
const HOLD = 0.38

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
function Pinwheels({ rig }: { rig: Rig }) {
  return WHEELS.map(({ at, tall, colors }, i) => (
    <Supply key={i} name={`wheel${i}`} single rig={rig} kind="wheel" home={{ position: { x: at[0], y: HOLD, z: at[1] }, rotation: { x: 0, y: 0, z: 0 } }}>
      {(id) => <Pinwheel rig={rig} id={id} tall={tall} colors={colors} />}
    </Supply>
  ))
}

function Pinwheel({ rig, id, tall, colors }: { rig: Rig; id: string; tall: number; colors: readonly [string, string] }) {
  const body = useRef<Group>(null), head = useRef<Group>(null)
  const wheel = useMemo(() => createWheel(colors), [colors])
  const { getViewpoint } = useViewpoint(), dim = useDim()
  const state = useMemo(() => ({ air: { x: 0, y: 0, z: 0 }, spin: 0, at: new Vector3(), was: new Vector3(NaN), moving: new Vector3(), face: new Vector3(), q: new Quaternion(), m: new Matrix4(), s: new Vector3() }), [])
  useEffect(() => () => wheel.dispose(), [wheel])
  useFrame(({ camera }, delta) => {
    if (!head.current || !body.current || !rig.root || delta <= 0) return
    const { air, at, was, moving, face, q, m, s } = state, held = rig.toolsHeld.has(id), mine = rig.inHand.some((t) => t.id === id)
    if (mine && !rig.inVR && getViewpoint() === 'first-person') {
      // On a flat screen it is carried low at the side, clear of the crosshair.
      const eye = camera as PerspectiveCamera, half = Math.tan(eye.fov * Math.PI / 360)
      eye.updateWorldMatrix(true, false)
      body.current.parent!.updateWorldMatrix(true, false)
      m.copy(body.current.parent!.matrixWorld).invert().multiply(eye.matrixWorld).decompose(at, q, s)
      body.current.position.set(half * Math.min(0.5, eye.aspect * 0.5), -half * 0.55 - 0.28, -0.95).applyQuaternion(q).add(at)
      body.current.quaternion.copy(q)
    } else {
      body.current.position.set(0, 0, 0)
      // In a fist a stick leans back from where the controller points.
      body.current.quaternion.setFromAxisAngle(AXIS_X, mine && rig.inVR ? -Math.PI / 4 : 0)
    }
    head.current.updateWorldMatrix(true, false)
    rig.root.worldToLocal(at.setFromMatrixPosition(head.current.matrixWorld))
    // How it is moved about, a little smoothed: hands and packets jerk. A leap is no wind.
    if (held && Number.isFinite(was.x) && at.distanceTo(was) < 3) moving.lerp(s.subVectors(at, was).multiplyScalar(1 / delta), 1 - Math.exp(-delta * 8))
    else moving.set(0, 0, 0)
    was.copy(at)
    rig.wind.sample(at.x, Math.max(0.2, at.y), at.z, rig.session.sim.time, air)
    const x = air.x - moving.x, y = air.y - moving.y, z = air.z - moving.z, ease = 1 - Math.exp(-delta * 1.5)
    if (held) head.current.rotation.y = Math.PI
    else if (Math.hypot(x, z) > 0.4) {
      // Free on its stick it faces the wind like a vane.
      s.set(-x, -y, -z).transformDirection(m.copy(body.current.matrixWorld).invert().multiply(rig.root.matrixWorld))
      const off = Math.atan2(s.x, s.z) - head.current.rotation.y
      head.current.rotation.y += Math.atan2(Math.sin(off), Math.cos(off)) * ease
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
      <mesh position={[0, tall / 2 - HOLD + 0.05, 0]}><cylinderGeometry args={[0.11, 0.11, tall + 0.1, 8]} /><meshBasicMaterial transparent opacity={0} depthWrite={false} colorWrite={false} /></mesh>
    </group>
  )
}

const COUNT = 60, LIFE = 11
const MACHINE = new Vector3(0.72, 0, -2.7)

/** A bubble machine to switch on, downwind of the boards in the gap between them: the bubbles go exactly where the air does, up and away over the open field. */
function Bubbles({ rig }: { rig: Rig }) {
  const [on, setOn] = useState(false)
  const state = useMemo(() => {
    const material = new ShaderMaterial({
      transparent: true, depthWrite: false,
      vertexShader: /* glsl */`
        varying vec3 vN; varying vec3 vV; varying float vI;
        void main() {
          vec4 p = modelViewMatrix * instanceMatrix * vec4(position, 1.0);
          vN = normalize(mat3(modelViewMatrix) * mat3(instanceMatrix) * normal); vV = normalize(-p.xyz); vI = float(gl_InstanceID);
          gl_Position = projectionMatrix * p;
        }`,
      fragmentShader: /* glsl */`
        varying vec3 vN; varying vec3 vV; varying float vI;
        void main() {
          vec3 n = normalize(vN);
          float edge = 1.0 - abs(dot(n, normalize(vV)));
          // Colours of a thin film, wandering over the skin.
          vec3 film = 0.6 + 0.4 * cos(6.2832 * (edge * 1.6 + n.y * 0.5 + vI * 0.17 + vec3(0.0, 0.33, 0.67)));
          float shine = smoothstep(0.93, 0.98, dot(n, normalize(vec3(-0.4, 0.7, 0.6))));
          gl_FragColor = vec4(mix(film, vec3(1.0), shine), 0.06 + 0.5 * edge * edge + shine * 0.8);
        }`,
    })
    const mesh = new InstancedMesh(new SphereGeometry(1, 16, 12), material as never, COUNT)
    mesh.instanceMatrix.setUsage(DynamicDrawUsage)
    mesh.frustumCulled = false
    return {
      mesh, next: 0, since: 0,
      list: Array.from({ length: COUNT }, () => ({ p: new Vector3(), v: new Vector3(), age: Infinity, size: 0 })),
      air: { x: 0, y: 0, z: 0 }, m: new Matrix4(), q: new Quaternion(), s: new Vector3(),
    }
  }, [])
  useEffect(() => () => { state.mesh.geometry.dispose(); (state.mesh.material as MeshBasicMaterial).dispose(); state.mesh.dispose() }, [state])
  useFrame((_, frame) => {
    const { mesh, list, air, m, q, s } = state, delta = Math.min(frame, 0.05)
    state.since += delta
    if (on && state.since > 0.16) {
      state.since = 0
      const bubble = list[state.next]!
      state.next = (state.next + 1) % COUNT
      bubble.p.copy(MACHINE).add(s.set((Math.random() - 0.5) * 0.1, 0.62, 0))
      bubble.v.set((Math.random() - 0.5) * 0.6, 0.9, (Math.random() - 0.5) * 0.6)
      bubble.age = 0
      bubble.size = 0.035 + Math.random() * 0.075
    }
    let any = false
    list.forEach((bubble, i) => {
      bubble.age += delta
      const alive = bubble.age < LIFE && bubble.p.y > 0.03
      if (alive) {
        any = true
        rig.wind.sample(bubble.p.x, bubble.p.y, bubble.p.z, rig.session.sim.time, air)
        // Next to no mass: it takes up the speed of the air at once, and hardly sinks.
        const take = 1 - Math.exp(-delta * 4)
        bubble.v.x += (air.x - bubble.v.x) * take
        bubble.v.y += (air.y + 0.3 - bubble.v.y) * take
        bubble.v.z += (air.z - bubble.v.z) * take
        bubble.p.addScaledVector(bubble.v, delta)
      } else bubble.age = Infinity
      const size = alive ? bubble.size * Math.min(1, bubble.age * 5) : 0
      mesh.setMatrixAt(i, m.compose(bubble.p, q, s.setScalar(size)))
    })
    mesh.visible = any
    mesh.instanceMatrix.needsUpdate = true
  })
  const toggle = useCallback(() => setOn((v) => !v), [])
  return (
    <>
      <primitive object={state.mesh} />
      <group position={MACHINE}>
        <Interactable id="kitelab-bubbles" onInteract={toggle} interactionText={on ? 'シャボン玉を止める' : 'シャボン玉をとばす'}>
          <mesh position={[0, 0.22, 0]}>
            <cylinderGeometry args={[0.15, 0.18, 0.44, 16]} />
            <Surface color="#3f9fd0" glow={0.2} />
          </mesh>
          <mesh position={[0, 0.5, 0]}>
            <cylinderGeometry args={[0.1, 0.05, 0.14, 16, 1, true]} />
            <Surface color="#f7b733" glow={0.2} side={DoubleSide} />
          </mesh>
          <mesh position={[0, 0.27, 0.155]}>
            <sphereGeometry args={[0.035, 12, 8]} />
            <meshBasicMaterial color={on ? '#8dff9a' : '#24457a'} />
          </mesh>
        </Interactable>
      </group>
    </>
  )
}
