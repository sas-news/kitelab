import { KITES, type KiteDesign } from '@kitelab/kpe'
import { useFrame } from '@react-three/fiber'
import { useEffect, useMemo, useRef } from 'react'
import { BufferGeometry, Color, DoubleSide, Float32BufferAttribute, type Group, Quaternion, Vector3 } from 'three'
import { faceOf, useArts } from '../art'
import { goldCloth, goldMetal } from '../gold'
import { createSail, GOLDEN, isGold, KITE_LOOKS } from '../kites'
import { useDim, useLook, useNight } from '../graphics'
import { createHead } from './Dragon'
import { Letter } from './Letters'
import { Surface } from './Surface'

const UP = new Vector3(0, 1, 0)
/** Paper with a light behind it. */
export const LANTERN = new Color(0.85, 0.62, 0.38)
/** And gold among its own lamps. */
export const GOLD_LIT = new Color(0.8, 0.72, 0.6)
const DIMMED = new Color()

/** A kite in its own body axes, without its tail; used in flight and in the workshop. */
export function KiteModel({ design, strings = true, nth = 0 }: { design: KiteDesign; strings?: boolean; /** Which kite of a train, for its letter. */ nth?: number }) {
  const { shape: id, color, paint } = design, arts = useArts(), painting = useMemo(() => faceOf({ shape: id, color, paint }), [id, color, paint, arts])
  const look = KITE_LOOKS[id]
  const real = useLook().graphics === 'real', dim = useDim(), lit = useNight() && design.lights
  const gold = isGold(design), leaf = useMemo(() => (gold ? goldCloth(painting) : null), [gold, painting])
  useEffect(() => () => leaf?.dispose(), [leaf])
  useEffect(() => { leaf?.color.copy(lit ? GOLD_LIT : DIMMED.setScalar(dim)) }, [leaf, lit, dim])
  const parts = useMemo(() => {
    const { bridle: b } = KITES[id]
    const cords = new BufferGeometry()
    cords.setAttribute('position', new Float32BufferAttribute(KITE_LOOKS[id].ties.flatMap((t) => [...t, b.x, b.y, b.z]), 3))
    const sticks = KITE_LOOKS[id].sticks.map(([from, to]) => {
      const a = new Vector3(...from), d = new Vector3(...to).sub(a), length = d.length()
      return {
        length,
        position: a.addScaledVector(d, 0.5).add(new Vector3(0, 0, id === 'box' ? 0 : id === 'giant' ? -0.04 : -0.012)),
        quaternion: new Quaternion().setFromUnitVectors(UP, d.normalize()),
      }
    })
    return { sail: createSail(id, real || gold ? 10 : 1), cords, sticks }
  }, [id, real, gold])
  useEffect(() => () => { parts.sail.dispose(); parts.cords.dispose() }, [parts])
  return (
    <group scale={design.size}>
      <mesh geometry={parts.sail}>
        {/* Thin cloth glows with the sky behind it, or at night with its own lights, like a paper lantern. */}
        {leaf ? <primitive key={leaf.uuid} object={leaf} attach="material" /> : real
          ? <meshStandardMaterial
              key={`${painting.uuid}real`} map={painting} emissiveMap={painting} emissive={lit ? '#ffc98a' : '#ffffff'}
              emissiveIntensity={lit ? 0.4 : 0.16 * dim} roughness={0.75} side={DoubleSide}
            />
          : <meshBasicMaterial key={painting.uuid} map={painting} vertexColors color={lit ? LANTERN : new Color(dim, dim, dim)} side={DoubleSide} toneMapped={false} />}
      </mesh>
      {strings && look.ties.length > 0 && (
        <lineSegments geometry={parts.cords}><lineBasicMaterial color={new Color(dim, dim, dim)} /></lineSegments>
      )}
      {parts.sticks.map((s, i) => (
        <mesh key={i} position={s.position} quaternion={s.quaternion}>
          <cylinderGeometry args={id === 'giant' ? [0.022, 0.022, s.length, 6] : [0.007, 0.007, s.length, 5]} />
          <Surface color="#6b4a2f" kind="wood" />
        </mesh>
      ))}
      {id === 'dragon' && <Head color={color} lit={lit} />}
      <Letter design={design} letter={[...design.word][nth] ?? ''} belly={real || gold} />
      {design.hummer && <Hummer y={KITES[id].noseY} />}
      {design.lights && <Lights design={design} />}
    </group>
  )
}

function Head({ color, lit }: { color: number; lit: boolean }) {
  const shape = useMemo(() => createHead(color), [color])
  useEffect(() => () => shape.dispose(), [shape])
  const dim = useDim(), metal = useMemo(() => (color === GOLDEN ? goldMetal() : null), [color])
  useEffect(() => () => metal?.dispose(), [metal])
  useEffect(() => { metal?.color.setScalar(lit ? 0.75 : dim) }, [metal, lit, dim])
  if (metal) return <mesh geometry={shape} material={metal} />
  return <mesh geometry={shape}><meshLambertMaterial vertexColors side={DoubleSide} emissive={lit ? '#6b4520' : '#000000'} /></mesh>
}

/** うなり: a strung bow across the nose, whose band buzzes in the wind. */
function Hummer({ y }: { y: number }) {
  const dim = useDim()
  return (
    <group position={[0, y - 0.29, -0.05]}>
      <mesh rotation={[0, 0, Math.PI / 2 - 0.9]}>
        <torusGeometry args={[0.36, 0.009, 5, 14, 1.8]} />
        <Surface color="#c79a5b" kind="wood" />
      </mesh>
      <mesh position={[0, 0.224, 0]}>
        <boxGeometry args={[0.56, 0.022, 0.002]} />
        <meshBasicMaterial color={new Color('#f4ead2').multiplyScalar(dim)} side={DoubleSide} />
      </mesh>
    </group>
  )
}

export const GLOW = ['#ffd257', '#7fe3ff', '#ff8a7a', '#b6ff8a']

/** Where the lights sit: nose, tail and the tips of the wings, for a kite of the usual size. */
export function lightSpots(shape: KiteDesign['shape']): [number, number, number][] {
  const { wings, noseY, tailY } = KITES[shape], z = shape === 'box' ? 0 : 0.02
  return [[0, noseY, z], [0, tailY, z], ...wings.flatMap((w) => [1, -1].flatMap((side) =>
    [...new Set([w.top[1], w.bottom[1]])].map((y) => [side * w.x[1], y, w.z[1] + z] as [number, number, number])))]
}
export const twinkle = (time: number, i: number) => 0.75 + 0.35 * Math.sin(time * 3 + i * 1.9)

function Lights({ design }: { design: KiteDesign }) {
  const group = useRef<Group>(null), night = useNight()
  const spots = useMemo(() => lightSpots(design.shape), [design.shape])
  useFrame(({ clock }) => {
    group.current?.children.forEach((child, i) => child.scale.setScalar(twinkle(clock.elapsedTime, i)))
  })
  return (
    <group ref={group}>
      {spots.map((at, i) => (
        <group key={i} position={at}>
          <mesh><sphereGeometry args={[0.022, 8, 6]} /><meshBasicMaterial color={GLOW[i % 4]} toneMapped={false} fog={false} /></mesh>
          <mesh>
            <sphereGeometry args={[night ? 0.12 : 0.07, 10, 8]} />
            <meshBasicMaterial color={GLOW[i % 4]} transparent opacity={0.3} depthWrite={false} toneMapped={false} fog={false} />
          </mesh>
        </group>
      ))}
    </group>
  )
}
