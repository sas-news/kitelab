import { useFrame } from '@react-three/fiber'
import { useRef } from 'react'
import type { Group, Mesh } from 'three'
import { REEL_TIP, type Rig } from '../rig'

const WOOD = '#b98350', DARK = '#7a4f2c', RED = '#d8402d', STEEL = '#c9d1d6'
const AXLE = 0.075

/**
 * Hand reel: a turned grip carrying a fork, and between its arms a spool with a
 * crank. The origin is the grip, −z points down the line, REEL_TIP is the eye.
 */
export function ReelModel({ rig }: { rig: Rig }) {
  const spool = useRef<Group>(null)
  const wound = useRef<Mesh>(null)
  useFrame(() => {
    const { sim } = rig.session
    if (spool.current) spool.current.rotation.x = sim.lineLength / 0.04
    if (wound.current) {
      // The bobbin gets visibly thinner as line goes out.
      const fat = 0.024 + 0.022 * (1 - sim.lineLength / sim.line.maxLength)
      wound.current.scale.set(fat, 1, fat)
    }
  })
  return (
    <group>
      {/* Grip */}
      <mesh position={[0, -0.075, 0]}>
        <cylinderGeometry args={[0.0135, 0.017, 0.12, 14]} />
        <meshLambertMaterial color={WOOD} />
      </mesh>
      <mesh position={[0, -0.137, 0]}>
        <sphereGeometry args={[0.0195, 14, 10]} />
        <meshLambertMaterial color={DARK} />
      </mesh>
      <mesh position={[0, -0.014, 0]}>
        <cylinderGeometry args={[0.018, 0.0145, 0.012, 14]} />
        <meshLambertMaterial color={DARK} />
      </mesh>
      {/* Fork */}
      <mesh position={[0, -0.002, 0]}>
        <boxGeometry args={[0.122, 0.013, 0.022]} />
        <meshLambertMaterial color={WOOD} />
      </mesh>
      {[-0.056, 0.056].map((x) => (
        <mesh key={x} position={[x, 0.043, 0]}>
          <boxGeometry args={[0.01, 0.088, 0.02]} />
          <meshLambertMaterial color={WOOD} />
        </mesh>
      ))}
      {/* Wire and eye the line runs through */}
      <mesh position={[0, REEL_TIP.y / 2 - 0.004, REEL_TIP.z / 2 - 0.004]} rotation={[-Math.atan2(-REEL_TIP.z, REEL_TIP.y), 0, 0]}>
        <cylinderGeometry args={[0.0022, 0.0022, Math.hypot(REEL_TIP.y, REEL_TIP.z) - 0.012, 6]} />
        <meshLambertMaterial color={STEEL} />
      </mesh>
      <mesh position={REEL_TIP}>
        <torusGeometry args={[0.009, 0.0022, 6, 16]} />
        <meshLambertMaterial color={STEEL} />
      </mesh>
      {/* Spool, turning about x */}
      <group ref={spool} position={[0, AXLE, 0]}>
        <mesh rotation={[0, 0, Math.PI / 2]}>
          <cylinderGeometry args={[0.004, 0.004, 0.152, 8]} />
          <meshLambertMaterial color={STEEL} />
        </mesh>
        <mesh ref={wound} rotation={[0, 0, Math.PI / 2]}>
          <cylinderGeometry args={[1, 1, 0.08, 20]} />
          <meshLambertMaterial color="#fffaf0" />
        </mesh>
        {[-0.043, 0.043].map((x) => (
          <group key={x} position={[x, 0, 0]} rotation={[0, Math.PI / 2, 0]}>
            <mesh>
              <torusGeometry args={[0.055, 0.0045, 8, 28]} />
              <meshLambertMaterial color={RED} />
            </mesh>
            <mesh rotation={[Math.PI / 2, 0, 0]}>
              <cylinderGeometry args={[0.026, 0.026, 0.006, 18]} />
              <meshLambertMaterial color={RED} />
            </mesh>
            {[0, 1, 2].map((i) => (
              <mesh key={i} rotation={[0, 0, i * Math.PI / 3]}>
                <boxGeometry args={[0.108, 0.008, 0.005]} />
                <meshLambertMaterial color={RED} />
              </mesh>
            ))}
          </group>
        ))}
        {/* Crank */}
        <mesh position={[0.077, 0.018, 0]}>
          <boxGeometry args={[0.006, 0.05, 0.011]} />
          <meshLambertMaterial color={STEEL} />
        </mesh>
        <mesh position={[0.095, 0.037, 0]} rotation={[0, 0, Math.PI / 2]}>
          <cylinderGeometry args={[0.0075, 0.009, 0.032, 12]} />
          <meshLambertMaterial color={DARK} />
        </mesh>
      </group>
    </group>
  )
}
