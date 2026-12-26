import { useFrame } from '@react-three/fiber'
import { Interactable } from '@xrift/world-components'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  BufferGeometry, Color, DoubleSide, DynamicDrawUsage, Float32BufferAttribute, type Group, InstancedMesh, Matrix4, MeshBasicMaterial, Quaternion,
  ShaderMaterial, SphereGeometry, Vector3,
} from 'three'
import type { Rig } from '../rig'
import { Surface } from './Surface'

/** Small things that show the wind where the player stands: pinwheels and soap bubbles. */
export function Props({ rig }: { rig: Rig }) {
  return <><Pinwheels rig={rig} /><Bubbles rig={rig} /></>
}

const WHEELS = [
  { at: [-2.9, 0, -2.6], tall: 0.75, colors: ['#e0432f', '#fdf8ec'] },
  { at: [-3.3, 0, -2.9], tall: 0.95, colors: ['#f7b733', '#24457a'] },
  { at: [-3.75, 0, -3.05], tall: 0.7, colors: ['#1f9e95', '#fdf8ec'] },
  { at: [-4.15, 0, -3.35], tall: 0.9, colors: ['#d9679a', '#f7b733'] },
] as const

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

function Pinwheels({ rig }: { rig: Rig }) {
  const heads = useRef<(Group | null)[]>([])
  const wheels = useMemo(() => WHEELS.map((w) => createWheel(w.colors)), [])
  const state = useMemo(() => ({ air: { x: 0, y: 0, z: 0 }, speed: WHEELS.map(() => 0) }), [])
  useEffect(() => () => wheels.forEach((w) => w.dispose()), [wheels])
  useFrame((_, delta) => {
    WHEELS.forEach(({ at, tall }, i) => {
      const head = heads.current[i], wheel = head?.children[0]
      if (!head || !wheel) return
      const { air, speed } = state
      rig.wind.sample(at[0], tall, at[2], rig.session.sim.time, air)
      const wind = Math.hypot(air.x, air.z), ease = 1 - Math.exp(-delta * 1.5)
      // Heavy enough to run on through a lull; faces the wind like a vane.
      speed[i]! += (Math.max(0, wind - 0.6) * 4.5 - speed[i]!) * ease
      wheel.rotation.z -= speed[i]! * delta
      if (wind > 0.4) {
        const off = Math.atan2(-air.x, -air.z) - head.rotation.y
        head.rotation.y += Math.atan2(Math.sin(off), Math.cos(off)) * ease
      }
    })
  })
  return WHEELS.map(({ at, tall }, i) => (
    <group key={i} position={[at[0], 0, at[2]]}>
      <mesh position={[0, tall / 2, 0]}>
        <cylinderGeometry args={[0.008, 0.01, tall, 6]} />
        <Surface color="#c79a5b" kind="wood" />
      </mesh>
      <group ref={(node) => { heads.current[i] = node }} position={[0, tall, 0]}>
        <mesh geometry={wheels[i]} position={[0, 0, 0.035]}>
          <meshBasicMaterial vertexColors side={DoubleSide} />
        </mesh>
      </group>
    </group>
  ))
}

const COUNT = 60, LIFE = 11
const MACHINE = new Vector3(3.1, 0, -1.6)

/** A bubble machine to switch on: the bubbles go exactly where the air does. */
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
      bubble.size = 0.025 + Math.random() * 0.055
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
        bubble.v.y += (air.y + 0.12 - bubble.v.y) * take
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
