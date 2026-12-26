import { KITES, type KiteId } from '@kitelab/kpe'
import { useEffect, useMemo } from 'react'
import { BufferGeometry, DoubleSide, Float32BufferAttribute, Quaternion, Vector3 } from 'three'
import { createPainting, createSail, KITE_LOOKS } from '../kites'
import { useLook } from '../graphics'
import { Surface } from './Surface'

const UP = new Vector3(0, 1, 0)

/** A kite in its own body axes; used in flight and, smaller, on the rack. */
export function KiteModel({ id, strings = true }: { id: KiteId; strings?: boolean }) {
  const look = KITE_LOOKS[id]
  const real = useLook().graphics === 'real'
  const parts = useMemo(() => {
    const { bridle: b } = KITES[id]
    const cords = new BufferGeometry()
    cords.setAttribute('position', new Float32BufferAttribute(KITE_LOOKS[id].ties.flatMap((t) => [...t, b.x, b.y, b.z]), 3))
    const sticks = KITE_LOOKS[id].sticks.map(([from, to]) => {
      const a = new Vector3(...from), d = new Vector3(...to).sub(a), length = d.length()
      return {
        length,
        position: a.addScaledVector(d, 0.5).add(new Vector3(0, 0, id === 'box' ? 0 : -0.012)),
        quaternion: new Quaternion().setFromUnitVectors(UP, d.normalize()),
      }
    })
    return { sail: createSail(id, real ? 10 : 1), painting: createPainting(id), cords, sticks }
  }, [id, real])
  useEffect(() => () => { parts.sail.dispose(); parts.painting.dispose(); parts.cords.dispose() }, [parts])
  return (
    <group>
      <mesh geometry={parts.sail}>
        {/* Thin cloth glows with the sky behind it: unlit from both sides, or a little self-lit. */}
        {real
          ? <meshStandardMaterial
              key={`${id}real`} map={parts.painting} emissiveMap={parts.painting} emissive="#ffffff"
              emissiveIntensity={0.16} roughness={0.75} side={DoubleSide}
            />
          : <meshBasicMaterial key={id} map={parts.painting} vertexColors side={DoubleSide} toneMapped={false} />}
      </mesh>
      {strings && look.ties.length > 0 && (
        <lineSegments geometry={parts.cords}><lineBasicMaterial color="#ffffff" /></lineSegments>
      )}
      {parts.sticks.map((s, i) => (
        <mesh key={i} position={s.position} quaternion={s.quaternion}>
          <cylinderGeometry args={[0.007, 0.007, s.length, 5]} />
          <Surface color="#6b4a2f" kind="wood" />
        </mesh>
      ))}
    </group>
  )
}
