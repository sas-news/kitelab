import { useFrame } from '@react-three/fiber'
import { RigidBody } from '@react-three/rapier'
import { Suspense, useEffect, useMemo, useRef } from 'react'
import {
  BackSide, BufferGeometry, Color, CylinderGeometry, DoubleSide, DynamicDrawUsage,
  Float32BufferAttribute, type Group, IcosahedronGeometry, InstancedMesh, type Material, Matrix4, MeshBasicMaterial,
  MeshLambertMaterial, Quaternion, SphereGeometry, Vector2, Vector3,
} from 'three'
import { COLORS } from '../constants'
import type { Rig } from '../rig'
import { useLook } from '../graphics'
import { EDGE, HILLS, SUNK } from '../sights'
import { RealScenery } from './RealScenery'
import { Sights } from './Sights'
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

function createSky(): BufferGeometry {
  const geometry = new SphereGeometry(950, 24, 16)
  const top = new Color(COLORS.skyTop), low = new Color(COLORS.horizon), c = new Color()
  const position = geometry.getAttribute('position')
  const colors: number[] = []
  for (let i = 0; i < position.count; i += 1) {
    const h = Math.max(0, position.getY(i) / 950)
    c.lerpColors(low, top, Math.pow(h, 0.55))
    colors.push(c.r, c.g, c.b)
  }
  geometry.setAttribute('color', new Float32BufferAttribute(colors, 3))
  return geometry
}

function createMeadow(): BufferGeometry {
  const next = random(3)
  // A grid that widens outward: soft patches near the player, few triangles far away.
  const cells = 56
  const positions: number[] = [], colors: number[] = [], index: number[] = []
  const a = new Color('#6fa24a'), b = new Color('#8fbb5a'), c = new Color()
  const at = (i: number) => { const u = i / cells * 2 - 1; return Math.sign(u) * (30 * Math.abs(u) + 905 * Math.abs(u) ** 5) }
  const row = cells + 1
  for (let i = 0; i < row; i += 1) {
    for (let k = 0; k < row; k += 1) {
      positions.push(at(k), 0, at(i))
      // Only where the cells are about as long as wide: drawn out, a patch would be a streak across the field.
      const wide = at(Math.min(cells, k + 1)) - at(Math.max(0, k - 1)), deep = at(Math.min(cells, i + 1)) - at(Math.max(0, i - 1))
      c.lerpColors(a, b, 0.5 + (next() - 0.5) * (Math.min(wide, deep) / Math.max(wide, deep)) ** 0.7)
      colors.push(c.r, c.g, c.b)
      if (i < cells && k < cells) {
        const p = i * row + k
        index.push(p, p + row, p + 1, p + 1, p + row, p + row + 1)
      }
    }
  }
  const meadow = new BufferGeometry()
  meadow.setAttribute('position', new Float32BufferAttribute(positions, 3))
  meadow.setAttribute('color', new Float32BufferAttribute(colors, 3))
  meadow.setIndex(index)
  meadow.computeVertexNormals()
  return meadow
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

function createProps(sway: Sway): InstancedMesh[] {
  const next = random(11)
  const ring = (min: number, max: number, p: Vector3) => {
    const angle = next() * Math.PI * 2
    const r = Math.sqrt(min * min + next() * (max * max - min * min))
    p.set(Math.cos(angle) * r, 0, Math.sin(angle) * r)
  }
  const grass = scatter(createTuft(), new MeshBasicMaterial({ vertexColors: true, side: DoubleSide }), 2000, (_, p, s) => {
    ring(1.2, 38, p)
    s.setScalar(0.6 + next() * 0.9)
    return next() * 6.28
  })
  const flowers = scatter(createFlower(), new MeshBasicMaterial({ vertexColors: true, side: DoubleSide }), 160, (_, p, s) => {
    ring(3, 34, p)
    s.setScalar(0.8 + next() * 0.5)
    return next() * 6.28
  })
  const spots = Array.from({ length: 80 }, () => {
    const p = new Vector3()
    ring(135, 260, p)
    return { p, size: 5 + next() * 6 }
  })
  const trunks = scatter(new CylinderGeometry(0.05, 0.07, 0.5, 5).translate(0, 0.25, 0), swaying(new MeshLambertMaterial({ color: '#6b4d33' }), sway), 80, (i, p, s) => {
    p.copy(spots[i]!.p); s.setScalar(spots[i]!.size); return 0
  })
  const crowns = scatter(new IcosahedronGeometry(0.42, 1).translate(0, 0.72, 0), swaying(new MeshLambertMaterial({ color: '#3f7440', flatShading: true }), sway), 80, (i, p, s) => {
    p.copy(spots[i]!.p); s.setScalar(spots[i]!.size); return i
  })
  const hills = scatter(new SphereGeometry(1, 28, 12), new MeshLambertMaterial({ color: '#7fa88a' }), HILLS.length, (i, p, s) => {
    const h = HILLS[i]!
    p.set(h.x, -SUNK, h.z)
    s.set(h.deep, h.tall, h.wide)
    return -h.turn
  })
  return [grass, flowers, trunks, crowns, hills]
}

function createClouds(): InstancedMesh {
  const next = random(29)
  const centre = new Vector3()
  return scatter(new IcosahedronGeometry(1, 2), new MeshBasicMaterial({ color: '#ffffff', fog: false, transparent: true, opacity: 0.88 }), 75, (i, p, s) => {
    if (i % 5 === 0) centre.set((next() - 0.5) * 1100, 120 + next() * 90, (next() - 0.5) * 1100)
    p.copy(centre)
    p.x += (i % 5 - 2) * 15
    p.y += next() * 6
    p.z += (next() - 0.5) * 16
    const size = 16 - Math.abs(i % 5 - 2) * 4
    s.set(size, size * 0.5, size * 0.8)
    return 0
  })
}

interface Sway { uTime: { value: number }; uWind: { value: Vector2 } }

/** The whole tree leans a little and swings slowly back, each in its own time; nothing about its shape changes. */
function swaying(material: MeshLambertMaterial, sway: Sway): MeshLambertMaterial {
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, sway)
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nuniform float uTime; uniform vec2 uWind;')
      .replace('#include <begin_vertex>', /* glsl */`#include <begin_vertex>
        float own = instanceMatrix[3].x * 0.7 + instanceMatrix[3].z * 1.3;
        float high = transformed.y * transformed.y, force = min(1.6, length(uWind) / 6.0);
        vec2 way = uWind / max(0.01, length(uWind));
        // The crowns are turned about the trunk; lean along the wind all the same.
        mat2 turnBack = mat2(normalize(instanceMatrix[0].xz), normalize(instanceMatrix[2].xz));
        transformed.xz += (way * force * (0.02 + 0.014 * sin(uTime * 0.8 + own)) * high) * turnBack;`)
  }
  return material
}

/** The field: one collider and one wind for both looks; only the drawing differs. */
export function Scenery({ rig }: { rig: Rig }) {
  const real = useLook().graphics === 'real'
  return (
    <>
      <RigidBody type="fixed" colliders="cuboid" friction={0.8}>
        <mesh position={[0, -0.55, 0]} visible={!real}>
          <boxGeometry args={[600, 1, 600]} />
          <meshLambertMaterial color="#6fa24a" />
        </mesh>
      </RigidBody>
      {/* A quiet end to the field, so that nobody walks off it. */}
      <RigidBody type="fixed" colliders="cuboid">
        {[[EDGE, 0], [-EDGE, 0], [0, EDGE], [0, -EDGE]].map(([x, z]) => (
          <mesh key={`${x}${z}`} position={[x!, 10, z!]} visible={false}><boxGeometry args={x ? [2, 24, EDGE * 2] : [EDGE * 2, 24, 2]} /></mesh>
        ))}
      </RigidBody>
      <Sights />
      {/* The simple field stays until the photographs have arrived. */}
      {real ? <Suspense fallback={<SimpleScenery rig={rig} />}><RealScenery rig={rig} /></Suspense> : <SimpleScenery rig={rig} />}
      <WindStreaks rig={rig} />
      <Windsock rig={rig} />
      <DustDevil rig={rig} />
    </>
  )
}

function SimpleScenery({ rig }: { rig: Rig }) {
  const clouds = useRef<Group>(null)
  const objects = useMemo(() => {
    const sway: Sway = { uTime: { value: 0 }, uWind: { value: new Vector2() } }
    return { sway, sky: createSky(), meadow: createMeadow(), props: createProps(sway), clouds: createClouds() }
  }, [])
  const air = useMemo(() => ({ x: 0, y: 0, z: 0 }), [])
  useEffect(() => () => {
    objects.sky.dispose()
    objects.meadow.dispose()
    for (const mesh of [...objects.props, objects.clouds]) {
      mesh.geometry.dispose()
      ;(mesh.material as Material).dispose()
      mesh.dispose()
    }
  }, [objects])

  useFrame((_, delta) => {
    const { uTime, uWind } = objects.sway, { time } = rig.session.sim, ease = 1 - Math.exp(-delta * 1.5)
    rig.wind.sample(rig.tip.x, 6, rig.tip.z, time, air)
    uTime.value = time
    uWind.value.x += (air.x - uWind.value.x) * ease
    uWind.value.y += (air.z - uWind.value.y) * ease
    // Clouds ride the same wind; wrap long before they run out.
    if (clouds.current) clouds.current.position.z = 200 - (rig.session.sim.time * 2.5) % 400
  })

  return (
    <>
      <fog attach="fog" args={[COLORS.horizon, 120, 1050]} />
      <hemisphereLight args={['#dcefff', '#87a35f', 1.7]} />
      <directionalLight position={[60, 90, 50]} intensity={1.9} color="#fff3dc" />
      <mesh geometry={objects.sky} renderOrder={-10}>
        <meshBasicMaterial vertexColors side={BackSide} fog={false} depthWrite={false} toneMapped={false} />
      </mesh>
      <mesh geometry={objects.meadow}><meshLambertMaterial vertexColors /></mesh>
      {objects.props.map((mesh, i) => <primitive key={i} object={mesh} />)}
      <group ref={clouds}><primitive object={objects.clouds} /></group>
    </>
  )
}

const STREAKS = 48

/** Bits of fluff carried by the simulated wind: gusts and lulls can be seen arriving. */
function WindStreaks({ rig }: { rig: Rig }) {
  const state = useMemo(() => {
    const next = random(5)
    const mesh = new InstancedMesh(
      new CylinderGeometry(0.008, 0.008, 1, 4, 1, true),
      new MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.45, depthWrite: false }), STREAKS)
    mesh.instanceMatrix.setUsage(DynamicDrawUsage)
    mesh.frustumCulled = false
    return {
      mesh, next,
      points: Array.from({ length: STREAKS }, () => new Vector3((next() - 0.5) * 36, 0.4 + next() * 14, 10 - next() * 46)),
      air: { x: 0, y: 0, z: 0 }, dir: new Vector3(), q: new Quaternion(), s: new Vector3(), m: new Matrix4(),
    }
  }, [])
  useEffect(() => () => { state.mesh.geometry.dispose(); (state.mesh.material as Material).dispose(); state.mesh.dispose() }, [state])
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

function Windsock({ rig }: { rig: Rig }) {
  const joints = useRef<(Group | null)[]>([])
  const yaw = useRef<Group>(null)
  const air = useMemo(() => ({ x: 0, y: 0, z: 0 }), [])
  useFrame((_, delta) => {
    const time = rig.session.sim.time
    rig.wind.sample(4, 4, -4, time, air)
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
    <group position={[4, 0, -4]}>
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
