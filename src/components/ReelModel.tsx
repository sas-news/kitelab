import { useFrame } from '@react-three/fiber'
import { useRef } from 'react'
import type { Group } from 'three'
import type { Rig } from '../rig'

/** Hand reel. The origin is the grip, −z points down the line, REEL_TIP is the line guide. */
export function ReelModel({ rig }: { rig: Rig }) {
  const drum = useRef<Group>(null)
  useFrame(() => {
    if (drum.current) drum.current.rotation.x = rig.session.sim.lineLength / 0.065
  })
  return (
    <group>
      <mesh position={[0, -0.03, 0]}>
        <cylinderGeometry args={[0.016, 0.02, 0.15, 10]} />
        <meshLambertMaterial color="#8a5a34" />
      </mesh>
      <mesh position={[0, 0.045, -0.11]} rotation={[Math.PI / 2, 0, 0]}>
        <cylinderGeometry args={[0.011, 0.008, 0.26, 8]} />
        <meshLambertMaterial color="#8a5a34" />
      </mesh>
      <mesh position={[0, 0.06, -0.24]}>
        <torusGeometry args={[0.014, 0.004, 6, 14]} />
        <meshLambertMaterial color="#d9dee2" />
      </mesh>
      <group ref={drum} position={[0, 0.09, -0.07]}>
        <mesh rotation={[0, 0, Math.PI / 2]}>
          <cylinderGeometry args={[0.045, 0.045, 0.07, 16]} />
          <meshLambertMaterial color="#fff4d8" />
        </mesh>
        {[-0.04, 0.04].map((x) => (
          <mesh key={x} position={[x, 0, 0]} rotation={[0, 0, Math.PI / 2]}>
            <cylinderGeometry args={[0.065, 0.065, 0.01, 20]} />
            <meshLambertMaterial color="#e0432f" />
          </mesh>
        ))}
        <mesh position={[0.065, 0.042, 0]} rotation={[0, 0, Math.PI / 2]}>
          <cylinderGeometry args={[0.01, 0.01, 0.045, 8]} />
          <meshLambertMaterial color="#f7b733" />
        </mesh>
      </group>
    </group>
  )
}
