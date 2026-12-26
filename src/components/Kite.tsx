import { useFrame } from '@react-three/fiber'
import { useEffect, useMemo, useRef } from 'react'
import {
  BufferAttribute, BufferGeometry, CircleGeometry, Color, DoubleSide, DynamicDrawUsage, Float32BufferAttribute,
  type Group, Matrix4, type Mesh, Vector3,
} from 'three'
import type { KiteDesign, TailStyle } from '@kitelab/kpe'
import { KITE_LOOKS, repaint } from '../kites'
import type { FlightView } from '../rig'
import { KiteModel } from './KiteModel'
import { Train } from './Train'

export const TAIL_NODES = 16

export interface TailPiece { at: [number, number, number]; length: number; width: number; colors: [string, string]; style: TailStyle }

/** Every ribbon of a design, in the kite's own axes. */
export function tailsOf({ shape, size, tail, tailStyle, color }: KiteDesign): TailPiece[] {
  if (tail <= 0) return []
  const paint = (c: string) => `#${repaint(parseInt(c.slice(1), 16), color).toString(16).padStart(6, '0')}`
  return KITE_LOOKS[shape].tails.flatMap(({ at: [x, y, z], width, colors }) => {
    const across = tailStyle === 'streamers' ? [-0.07, 0, 0.07] : [0]
    return across.map((dx, i) => ({
      at: [(x + dx) * size, y * size, z * size] as [number, number, number],
      // The middle one of three hangs a little longer.
      length: tail * size * (across.length > 1 && i !== 1 ? 0.88 : 1), width: width * size, style: tailStyle,
      colors: [paint(colors[0]), paint(colors[1])] as [string, string],
    }))
  })
}

/** Width of the ribbon at node `i`; with bows it is only the string they are tied to. */
export const tailWidth = (style: TailStyle, i: number) => (style === 'bows' ? 0.14 : 1) * (1 - 0.5 * i / TAIL_NODES)

/** Two triangles of cloth, knotted in the middle. */
const BOW = new BufferGeometry()
  .setAttribute('position', new Float32BufferAttribute([0, 0, 0, 1, 0.55, 0.15, 1, -0.55, 0.15, 0, 0, 0, -1, -0.55, 0.15, -1, 0.55, 0.15], 3))
const BOW_EVERY = 2

/** The bows of one tail; `tieBows` puts them where the string is. */
export function Bows({ tail, ref }: { tail: TailPiece; ref: React.Ref<Group> }) {
  return (
    <group ref={ref}>
      {Array.from({ length: Math.floor((TAIL_NODES - 1) / BOW_EVERY) }, (_, i) => (
        <mesh key={i} geometry={BOW} scale={tail.width * (1.5 - 0.06 * i)} frustumCulled={false}>
          <meshBasicMaterial color={tail.colors[i % 2]} side={DoubleSide} />
        </mesh>
      ))}
    </group>
  )
}

const along = new Vector3(), across = new Vector3(), out = new Vector3(), one = new Vector3(), two = new Vector3(), axes = new Matrix4()
export function tieBows(bows: Group, strip: BufferAttribute): void {
  bows.children.forEach((bow, i) => {
    const n = (i + 1) * BOW_EVERY
    one.fromBufferAttribute(strip, n * 2)
    two.fromBufferAttribute(strip, n * 2 + 1)
    bow.position.addVectors(one, two).multiplyScalar(0.5)
    across.subVectors(two, one).normalize()
    along.fromBufferAttribute(strip, n * 2 - 2).add(two.fromBufferAttribute(strip, n * 2 - 1)).multiplyScalar(0.5).sub(bow.position)
    along.addScaledVector(across, -along.dot(across)).normalize()
    bow.quaternion.setFromRotationMatrix(axes.makeBasis(across, along, out.crossVectors(across, along)))
  })
}

export function tailGeometry([first, second]: [string, string]): { geometry: BufferGeometry; attribute: BufferAttribute } {
  const geometry = new BufferGeometry()
  const attribute = new BufferAttribute(new Float32Array(TAIL_NODES * 6), 3).setUsage(DynamicDrawUsage)
  geometry.setAttribute('position', attribute)
  const colors: number[] = [], index: number[] = []
  for (let i = 0; i < TAIL_NODES; i += 1) {
    const c = new Color(i % 4 < 2 ? first : second)
    colors.push(c.r, c.g, c.b, c.r, c.g, c.b)
    if (i > 0) index.push(i * 2 - 2, i * 2 - 1, i * 2, i * 2, i * 2 - 1, i * 2 + 1)
  }
  geometry.setAttribute('color', new Float32BufferAttribute(colors, 3))
  geometry.setIndex(index)
  return { geometry, attribute }
}

export function Kite({ view, design }: { view: FlightView; design: KiteDesign }) {
  const group = useRef<Group>(null)
  const shadow = useRef<Mesh>(null)
  const tails = useMemo(() => tailsOf(design), [design])
  const disc = useMemo(() => new CircleGeometry(0.7, 20).rotateX(-Math.PI / 2), [])
  useEffect(() => () => disc.dispose(), [disc])

  useFrame(() => {
    const { position: p, quaternion: q } = view.render
    group.current?.position.set(p.x, p.y, p.z)
    group.current?.quaternion.set(q.x, q.y, q.z, q.w)
    if (shadow.current) {
      shadow.current.position.set(p.x, 0.03, p.z)
      shadow.current.scale.setScalar(design.size * (1 + p.y * 0.02))
    }
  })

  return (
    <>
      <group ref={group}><KiteModel design={design} /></group>
      {design.train > 0 && <Train key={`${design.shape}${design.color}`} view={view} design={design} />}
      {tails.map((tail, i) => <Tail key={`${JSON.stringify(tail)}${i}`} view={view} {...tail} />)}
      <mesh ref={shadow} geometry={disc}>
        <meshBasicMaterial color="#16301a" transparent opacity={0.35} depthWrite={false} />
      </mesh>
    </>
  )
}

/** Ribbon tail. Its load is part of the physics; its shape is only for looks. */
function Tail({ view, ...tail }: { view: FlightView } & TailPiece) {
  const { at, length, width, colors: [first, second], style } = tail
  const bows = useRef<Group>(null)
  const segment = length / (TAIL_NODES - 1)
  const state = useMemo(() => {
    const { geometry, attribute } = tailGeometry([first, second])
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
      const taper = tailWidth(style, i)
      attribute.setXYZ(i * 2, point.x - side.x * taper, point.y - side.y * taper, point.z - side.z * taper)
      attribute.setXYZ(i * 2 + 1, point.x + side.x * taper, point.y + side.y * taper, point.z + side.z * taper)
    }
    attribute.needsUpdate = true
    if (bows.current) tieBows(bows.current, attribute)
  })

  return (
    <>
      <mesh geometry={state.geometry} frustumCulled={false}>
        <meshBasicMaterial vertexColors side={DoubleSide} />
      </mesh>
      {style === 'bows' && <Bows ref={bows} tail={tail} />}
    </>
  )
}
