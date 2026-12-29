import { useFrame } from '@react-three/fiber'
import { useEffect, useMemo, useRef } from 'react'
import {
  BufferAttribute, BufferGeometry, CircleGeometry, Color, DoubleSide, DynamicDrawUsage, Float32BufferAttribute,
  type Group, Matrix4, type Mesh, Vector3,
} from 'three'
import type { KiteDesign } from '@kitelab/kpe'
import { useArts } from '../art'
import { useDim, useLook } from '../graphics'
import type { FlightView } from '../rig'
import { BOW, BOW_EVERY, bowSize, nodesOf, TAIL_NODES, tailsOf, tailWidth, type TailPiece } from '../tails'
import { createStrand, stepStrand } from '../strand'
import { KiteModel } from './KiteModel'
import { DragonBody } from './Dragon'
import { Train } from './Train'

/** The bows of one tail; `tieBows` puts them where the string is. */
const grey = (dim: number) => new Color(dim, dim, dim)
export function Bows({ tail, nodes = TAIL_NODES, ref }: { tail: TailPiece; nodes?: number; ref: React.Ref<Group> }) {
  const dim = useDim()
  return (
    <group ref={ref}>
      {Array.from({ length: Math.floor((nodes - 1) / BOW_EVERY) }, (_, i) => (
        <mesh key={i} geometry={BOW} scale={bowSize(tail.width, i)} frustumCulled={false}>
          <meshBasicMaterial color={new Color(tail.colors[i % 2]).multiplyScalar(dim)} side={DoubleSide} />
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

export function tailGeometry([first, second]: [string, string], nodes = TAIL_NODES): { geometry: BufferGeometry; attribute: BufferAttribute } {
  const geometry = new BufferGeometry()
  const attribute = new BufferAttribute(new Float32Array(nodes * 6), 3).setUsage(DynamicDrawUsage)
  geometry.setAttribute('position', attribute)
  const colors: number[] = [], index: number[] = []
  for (let i = 0; i < nodes; i += 1) {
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
  const arts = useArts()
  const real = useLook().graphics === 'real'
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
      {design.train > 0 && <Train key={`${JSON.stringify(design)}${design.paint ? arts : ''}`} view={view} design={design} />}
      {design.shape === 'dragon' && design.tail > 0 && <DragonBody key={`${design.tail}${design.size}${design.color}`} view={view} design={design} />}
      {tails.map((tail, i) => <Tail key={`${JSON.stringify(tail)}${i}`} view={view} {...tail} />)}
      {/* A mere spot to tell how far out it is; the better graphics have true shadows. */}
      {!real && (
        <mesh ref={shadow} geometry={disc}>
          <meshBasicMaterial color="#16301a" transparent opacity={0.35} depthWrite={false} />
        </mesh>
      )}
    </>
  )
}

/** Ribbon tail. Its load is part of the physics; its shape is only for looks. */
function Tail({ view, ...tail }: { view: FlightView } & TailPiece) {
  const { at, length, width, colors: [first, second], style } = tail
  const bows = useRef<Group>(null)
  const nodes = nodesOf(length), segment = length / (nodes - 1), passes = Math.ceil(6 * nodes / TAIL_NODES)
  const state = useMemo(() => ({ ...tailGeometry([first, second], nodes), strand: createStrand(nodes), side: new Vector3() }), [first, second, nodes])
  useEffect(() => () => state.geometry.dispose(), [state])

  useFrame((_, delta) => {
    const { strand, side, attribute } = state, { points } = strand
    side.set(width / 2, 0, 0).applyQuaternion(view.render.quaternion as never)
    stepStrand(strand, view, at, segment, delta, passes)
    for (let i = 0; i < nodes; i += 1) {
      const point = points[i]!
      const taper = tailWidth(style, i / (nodes - 1))
      attribute.setXYZ(i * 2, point.x - side.x * taper, point.y - side.y * taper, point.z - side.z * taper)
      attribute.setXYZ(i * 2 + 1, point.x + side.x * taper, point.y + side.y * taper, point.z + side.z * taper)
    }
    attribute.needsUpdate = true
    if (bows.current) tieBows(bows.current, attribute)
  })

  return (
    <>
      <mesh geometry={state.geometry} frustumCulled={false}>
        <meshBasicMaterial vertexColors color={grey(useDim())} side={DoubleSide} />
      </mesh>
      {style === 'bows' && <Bows ref={bows} tail={tail} nodes={nodes} />}
    </>
  )
}
