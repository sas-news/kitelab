import { useFrame } from '@react-three/fiber'
import { CuboidCollider, RigidBody } from '@react-three/rapier'
import { Suspense, useEffect, useMemo, useRef } from 'react'
import {
  BackSide, BufferGeometry, Color, CylinderGeometry, DoubleSide, DynamicDrawUsage,
  Float32BufferAttribute, type Group, IcosahedronGeometry, InstancedMesh, type Material, Matrix4, MeshBasicMaterial,
  MeshLambertMaterial, type PerspectiveCamera, Quaternion, Vector3,
} from 'three'
import { COLORS } from '../constants'
import { lensOnly, unseen } from '../platform/view'
import type { Rig } from '../rig'
import { PLAIN, useDim, useLook } from '../graphics'
import { EDGE } from '../land'
import { PLACE_LIST, PLACES } from '../places'
import { town } from '../town/build'
import { MIDDLE } from '../town/plan'
import { barriers } from '../town/shapes'
import { InPlace } from './InPlace'
import { Landscape } from './Landscape'
import { RealScenery } from './RealScenery'
import { Surface } from './Surface'

function random(seed: number): () => number {
  let state = seed
  return () => {
    state = (state + 0x6d2b79f5) | 0
    let t = Math.imul(state ^ (state >>> 15), 1 | state)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

const UP = new Vector3(0, 1, 0)

/** Blades and petals finer than a pixel only sparkle: from this far on they shrink away into the green. */
const FADE = [15, 27] as const
function meadow(): MeshBasicMaterial {
  const material = new MeshBasicMaterial({ vertexColors: true, side: DoubleSide })
  material.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
      transformed *= 1.0 - smoothstep(${FADE[0].toFixed(1)}, ${FADE[1].toFixed(1)}, distance(cameraPosition, (modelMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xyz));`)
  }
  return material
}

/** Static instanced props share one helper: `place` fills position, scale and turn. */
function scatter(
  geometry: BufferGeometry, material: Material, count: number,
  place: (i: number, position: Vector3, scale: Vector3) => number,
): InstancedMesh {
  const mesh = new InstancedMesh(geometry, material, count)
  const m = new Matrix4(), p = new Vector3(), s = new Vector3(), q = new Quaternion()
  for (let i = 0; i < count; i += 1) {
    s.set(1, 1, 1)
    q.setFromAxisAngle(UP, place(i, p, s))
    mesh.setMatrixAt(i, m.compose(p, q, s))
  }
  mesh.frustumCulled = false
  return mesh
}

/** Five leaning blades, dark at the root and lit at the tip. */
function createTuft(): BufferGeometry {
  const positions: number[] = [], colors: number[] = []
  const root = new Color('#6d9c46'), tip = new Color('#a9cf6b')
  for (let i = 0; i < 5; i += 1) {
    const angle = i * 1.257, x = Math.cos(angle), z = Math.sin(angle), h = 0.13 + (i % 3) * 0.045
    positions.push(x * 0.03 - z * 0.012, 0, z * 0.03 + x * 0.012, x * 0.03 + z * 0.012, 0, z * 0.03 - x * 0.012, x * 0.1, h, z * 0.1)
    colors.push(root.r, root.g, root.b, root.r, root.g, root.b, tip.r, tip.g, tip.b)
  }
  const geometry = new BufferGeometry()
  geometry.setAttribute('position', new Float32BufferAttribute(positions, 3))
  geometry.setAttribute('color', new Float32BufferAttribute(colors, 3))
  return geometry
}

/** A daisy: a stem from the ground, and five petals round a yellow middle, open to the sky. */
function createFlower(): BufferGeometry {
  const positions: number[] = [], colors: number[] = []
  const green = new Color('#5f9140'), petal = new Color('#fffbe8'), base = new Color('#f3e6b0'), middle = new Color('#f2b632')
  const face = (points: number[][], tones: Color[]) => { positions.push(...points.flat()); for (const c of tones) colors.push(c.r, c.g, c.b) }
  const tall = 0.17
  for (const [x, z] of [[0.006, 0], [0, 0.006]] as const) {
    face([[-x, 0, -z], [x, 0, z], [x, tall, z]], [green, green, green])
    face([[-x, 0, -z], [x, tall, z], [-x, tall, -z]], [green, green, green])
  }
  for (let i = 0; i < 5; i += 1) {
    const at = (turn: number, r: number, y: number) => [Math.cos((i + turn) * 1.2566) * r, tall + y, Math.sin((i + turn) * 1.2566) * r]
    face([at(0.5, 0.004, 0.002), at(0.1, 0.034, 0.012), at(0.9, 0.034, 0.012)], [base, petal, petal])
    face([at(0.1, 0.034, 0.012), at(0.5, 0.05, 0.014), at(0.9, 0.034, 0.012)], [petal, petal, petal])
    face([[0, tall + 0.017, 0], at(0, 0.014, 0.012), at(1, 0.014, 0.012)], [middle, middle, middle])
  }
  const geometry = new BufferGeometry()
  geometry.setAttribute('position', new Float32BufferAttribute(positions, 3))
  geometry.setAttribute('color', new Float32BufferAttribute(colors, 3))
  return geometry
}

/** The ground goes down this far: while the world is loading, a frame can be long enough to fall right through a thin one. */
const DEEP = 16

const LOTS = 6
function createProps(): InstancedMesh[] {
  const next = random(11)
  // In lots all round, so that three need not draw what lies behind the player.
  const ring = (min: number, max: number, p: Vector3, lot: number) => {
    const angle = (lot + next()) / LOTS * Math.PI * 2
    const r = Math.sqrt(min * min + next() * (max * max - min * min))
    p.set(Math.cos(angle) * r, 0, Math.sin(angle) * r)
  }
  const material = meadow(), tuft = createTuft(), flower = createFlower()
  const lots = (geometry: BufferGeometry, count: number, min: number, max: number, least: number, more: number) => Array.from({ length: LOTS }, (_, lot) => {
    const mesh = scatter(geometry, material, Math.round(count / LOTS), (_, p, s) => { ring(min, max, p, lot); s.setScalar(least + next() * more); return next() * 6.28 })
    mesh.frustumCulled = true
    return mesh
  })
  return [...lots(tuft, 2000, 1.2, 38, 0.6, 0.9), ...lots(flower, 160, 3, 34, 0.8, 0.5)]
}

/** The field: one collider and one wind for both looks; only the drawing differs. */
export function Scenery({ rig }: { rig: Rig }) {
  const { graphics, hour } = useLook(), real = graphics === 'real', shown = useRef(false), light = PLAIN[hour]
  if (!real) shown.current = true
  return (
    <>
      {/* Neither is seen: without `includeInvisible` there would be nothing to stand on. */}
      <RigidBody type="fixed" colliders="cuboid" friction={0.8} includeInvisible>
        <mesh position={[0, -DEEP / 2 - 0.05, 0]} visible={false}><boxGeometry args={[600, DEEP, 600]} /></mesh>
      </RigidBody>
      {/* A quiet end to the field, so that nobody walks off it. */}
      <RigidBody type="fixed" colliders="cuboid" includeInvisible>
        {Array.from({ length: 16 }, (_, i) => i / 16 * Math.PI * 2).map((a) => (
          <mesh key={a} position={[Math.sin(a) * (EDGE + 1), 10, Math.cos(a) * (EDGE + 1)]} rotation={[0, a, 0]} visible={false}><boxGeometry args={[EDGE * 0.42, 24, 2]} /></mesh>
        ))}
      </RigidBody>
      <TownGround />
      {/* The plain field stays until the other is ready; but to begin with, making both would take a phone twice as long. */}
      {real ? <Suspense fallback={shown.current ? <SimpleScenery rig={rig} /> : <><hemisphereLight args={[...light.dome]} /><Bare sky={light.haze} /></>}><RealScenery rig={rig} /></Suspense> : <SimpleScenery rig={rig} />}
      {PLACE_LIST.map((place) => <InPlace key={place.id} rig={rig} at={() => place}><Windsock rig={rig} x={place.x} /></InPlace>)}
      <WindStreaks rig={rig} />
      <DustDevil rig={rig} />
    </>
  )
}

function SimpleScenery({ rig }: { rig: Rig }) {
  const props = useMemo(createProps, []), { hour } = useLook(), light = PLAIN[hour], dim = useDim(), [x, y, z] = light.sunAt
  useEffect(() => { for (const mesh of props) (mesh.material as MeshBasicMaterial).color.setScalar(dim) }, [props, dim])
  // From up on the line none of it is to be seen.
  useEffect(() => {
    const at = new Vector3(), show = (lens: PerspectiveCamera | null) => { const seen = lens === null || at.setFromMatrixPosition(lens.matrixWorld).y < FADE[1]; for (const mesh of props) mesh.visible = seen }
    lensOnly.add(show)
    return () => { lensOnly.delete(show) }
  }, [props])
  useEffect(() => () => {
    for (const mesh of props) {
      mesh.geometry.dispose()
      ;(mesh.material as Material).dispose()
      mesh.dispose()
    }
  }, [props])
  return (
    <>
      <fog attach="fog" args={[light.haze, 500, 5000]} />
      <hemisphereLight args={[...light.dome]} />
      <directionalLight position={[x * 120, y * 120, z * 120]} intensity={light.lamp[1]} color={light.lamp[0]} />
      {/* A bare meadow until the land has arrived. */}
      <Suspense fallback={<Bare sky={light.haze} />}><Landscape rig={rig} /></Suspense>
      {props.map((mesh, i) => <primitive key={i} object={mesh} />)}
    </>
  )
}
const Bare = ({ sky }: { sky: string }) => (
  <>
    <mesh renderOrder={-10}><sphereGeometry args={[950, 24, 16]} /><meshBasicMaterial color={sky} side={BackSide} fog={false} depthWrite={false} /></mesh>
    <mesh rotation={[-Math.PI / 2, 0, 0]}><circleGeometry args={[400, 48]} /><meshLambertMaterial color="#7fae52" /></mesh>
  </>
)

const STREAKS = 48

/** Bits of fluff carried by the simulated wind: gusts and lulls can be seen arriving. */
function WindStreaks({ rig }: { rig: Rig }) {
  const dim = useDim()
  const state = useMemo(() => {
    const next = random(5), material = new MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.45, depthWrite: false })
    // Never finer than a pixel, but fainter with distance: see createThread.
    material.onBeforeCompile = (shader) => {
      shader.vertexShader = `varying float vFaint;\n${shader.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
        float away = distance(cameraPosition, (modelMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xyz), least = max(0.008, away * 0.0009 / projectionMatrix[1][1]);
        transformed.xz *= least / 0.008; vFaint = 0.008 / least * (1.0 - smoothstep(25.0, 45.0, away));`)}`
      shader.fragmentShader = `varying float vFaint;\n${shader.fragmentShader.replace('#include <color_fragment>', '#include <color_fragment>\ndiffuseColor.a *= vFaint;')}`
    }
    const mesh = new InstancedMesh(new CylinderGeometry(0.008, 0.008, 1, 4, 1, true), material, STREAKS)
    mesh.instanceMatrix.setUsage(DynamicDrawUsage)
    mesh.frustumCulled = false
    return {
      mesh, next,
      points: Array.from({ length: STREAKS }, () => new Vector3((next() - 0.5) * 36, 0.4 + next() * 14, 10 - next() * 46)),
      air: { x: 0, y: 0, z: 0 }, dir: new Vector3(), q: new Quaternion(), s: new Vector3(), m: new Matrix4(),
    }
  }, [])
  useEffect(() => () => { state.mesh.geometry.dispose(); (state.mesh.material as Material).dispose(); state.mesh.dispose() }, [state])
  useEffect(() => { (state.mesh.material as MeshBasicMaterial).color.setScalar(dim) }, [state, dim])
  useFrame((_, delta) => {
    const { mesh, next, points, air, dir, q, s, m } = state
    const { tip } = rig
    points.forEach((p, i) => {
      rig.wind.sample(p.x, p.y, p.z, rig.session.sim.time, air)
      dir.set(air.x, air.y, air.z)
      const speed = dir.length()
      p.addScaledVector(dir, Math.min(delta, 0.1))
      if (Math.hypot(p.x - tip.x, p.z - tip.z + 10) > 27 || p.y < 0.1 || p.y > 22) {
        p.set(tip.x + (next() - 0.5) * 38, 0.4 + next() * 14, tip.z - 10 + (next() - 0.5) * 38)
      }
      q.setFromUnitVectors(UP, dir.multiplyScalar(1 / Math.max(speed, 1e-6)))
      // One right in front of the eyes would look like a post.
      const near = Math.min(1, Math.max(0, (p.distanceTo(tip) - 3) / 3))
      mesh.setMatrixAt(i, m.compose(p, q, s.set(near, near * speed * speed / 75, near)))
    })
    mesh.instanceMatrix.needsUpdate = true
  })
  return <primitive object={state.mesh} />
}

const SOCK_PARTS = 5

/** What stands under and round those in the town. */
function TownGround() {
  // Solid boxes: a wall without thickness lets through whoever is quick, or whose picture stutters.
  const walls = useMemo(() => barriers(town().bulks, town().plan), [])
  return (
    <group position={[PLACES.town.x, 0, 0]}>
      <RigidBody type="fixed" colliders="cuboid" friction={0.8} includeInvisible>
        <mesh position={[0, -DEEP / 2 - 0.05, MIDDLE]} visible={false}><boxGeometry args={[560, DEEP, 560]} /></mesh>
      </RigidBody>
      <group ref={unseen}><RigidBody type="fixed" colliders={false}>
        {walls.map(({ at, half, turn }, i) => <CuboidCollider key={i} position={[...at]} args={[...half]} rotation={[0, turn, 0]} />)}
      </RigidBody></group>
    </group>
  )
}

function Windsock({ rig, x }: { rig: Rig; x: number }) {
  const joints = useRef<(Group | null)[]>([])
  const yaw = useRef<Group>(null)
  const air = useMemo(() => ({ x: 0, y: 0, z: 0 }), [])
  useFrame((_, delta) => {
    const time = rig.session.sim.time
    rig.wind.sample(x + 4, 4, -4, time, air)
    const speed = Math.hypot(air.x, air.z)
    const ease = 1 - Math.exp(-delta * 4)
    if (yaw.current && speed > 0.3) {
      const off = Math.atan2(-air.x, -air.z) - yaw.current.rotation.y
      yaw.current.rotation.y += Math.atan2(Math.sin(off), Math.cos(off)) * ease
    }
    // Hangs in still air, straight out by about 8 m/s.
    const droop = Math.max(0, 1 - speed / 8)
    joints.current.forEach((joint, i) => {
      if (!joint) return
      const bend = -droop * 0.42 + Math.sin(time * 7 - i) * 0.05
      joint.rotation.x += (bend - joint.rotation.x) * ease
    })
  })
  const part = (i: number): React.ReactNode => i >= SOCK_PARTS ? null : (
    <group ref={(node) => { joints.current[i] = node }} position={[0, 0, i === 0 ? 0 : -0.32]}>
      <mesh position={[0, 0, -0.16]} rotation={[-Math.PI / 2, 0, 0]}>
        <cylinderGeometry args={[0.2 - (i + 1) * 0.022, 0.2 - i * 0.022, 0.32, 12, 1, true]} />
        <Surface color={i % 2 ? '#ffffff' : COLORS.red} kind="cloth" side={DoubleSide} />
      </mesh>
      {part(i + 1)}
    </group>
  )
  return (
    <group position={[x + 4, 0, -4]}>
      <mesh position={[0, 2, 0]}>
        <cylinderGeometry args={[0.03, 0.04, 4, 8]} />
        <Surface color="#e8edf0" />
      </mesh>
      <group ref={yaw} position={[0, 3.95, 0]}>{part(0)}</group>
    </group>
  )
}

const LEAVES = 70

/** Leaves and dust picked up by a passing whirl, so that it can be seen coming. */
function DustDevil({ rig }: { rig: Rig }) {
  const state = useMemo(() => {
    const mesh = new InstancedMesh(
      new IcosahedronGeometry(0.06, 0), new MeshLambertMaterial({ color: '#a9793f', flatShading: true }), LEAVES)
    mesh.instanceMatrix.setUsage(DynamicDrawUsage)
    mesh.frustumCulled = false
    mesh.visible = false
    return { mesh, at: new Vector3(), p: new Vector3(), s: new Vector3(), q: new Quaternion(), m: new Matrix4() }
  }, [])
  useEffect(() => () => { state.mesh.geometry.dispose(); (state.mesh.material as Material).dispose(); state.mesh.dispose() }, [state])
  useFrame(() => {
    const { mesh, at, p, s, q, m } = state
    const { time } = rig.session.sim
    mesh.visible = rig.wind.config.whirl > 1 && rig.wind.whirlAt(time, at)
    if (!mesh.visible) return
    for (let i = 0; i < LEAVES; i += 1) {
      const rise = (i / LEAVES + time * 0.13) % 1
      const radius = 0.5 + rise * 2.6 + (i % 5) * 0.18
      const angle = i * 2.4 - time * 5 / (0.6 + radius * 0.4)
      p.set(at.x + Math.cos(angle) * radius, rise * 11, at.z + Math.sin(angle) * radius)
      q.setFromAxisAngle(UP, angle * 3)
      const size = at.y * Math.min(1, rise * 6, (1 - rise) * 3) * (1 + (i % 3) * 0.5)
      mesh.setMatrixAt(i, m.compose(p, q, s.set(size, size * 0.3, size)))
    }
    mesh.instanceMatrix.needsUpdate = true
  })
  return <primitive object={state.mesh} />
}
