import { KITES, type KiteId } from '@kitelab/kpe'
import { useEffect, useMemo } from 'react'
import { BufferGeometry, DoubleSide, Float32BufferAttribute, Quaternion, Vector3 } from 'three'
import { createPainting, createSail, KITE_LOOKS } from '../kites'

const UP = new Vector3(0, 1, 0)

/** A kite in its own body axes; used in flight and, smaller, on the rack. */
export function KiteModel({ id, strings = true }: { id: KiteId; strings?: boolean }) {
  const look = KITE_LOOKS[id]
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
    return { sail: createSail(id), painting: createPainting(id), cords, sticks }
  }, [id])
  useEffect(() => () => { parts.sail.dispose(); parts.painting.dispose(); parts.cords.dispose() }, [parts])
  return (
    <group>
      <mesh geometry={parts.sail}>
        {/* Thin cloth glows with the sky behind it, so it is drawn unlit from both sides. */}
        <meshBasicMaterial key={id} map={parts.painting} vertexColors side={DoubleSide} toneMapped={false} />
      </mesh>
      {strings && look.ties.length > 0 && (
        <lineSegments geometry={parts.cords}><lineBasicMaterial color="#ffffff" /></lineSegments>
      )}
      {parts.sticks.map((s, i) => (
        <mesh key={i} position={s.position} quaternion={s.quaternion}>
          <cylinderGeometry args={[0.007, 0.007, s.length, 5]} />
          <meshLambertMaterial color="#6b4a2f" />
        </mesh>
      ))}
    </group>
  )
}
