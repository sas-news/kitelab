import { useFrame } from '@react-three/fiber'
import { useRef } from 'react'
import type { Group, Mesh } from 'three'
import { REEL_TIP, type Rig } from '../rig'
import { Surface } from './Surface'

const WOOD = '#b98350', DARK = '#7a4f2c', RED = '#d8402d', STEEL = '#c9d1d6'
const AXLE = 0.075

/**
 * Hand reel: a turned grip carrying a fork, and between its arms a spool with a
 * crank. The origin is the grip, −z points down the line, REEL_TIP is the eye.
 */
export function ReelModel({ rig }: { rig: Rig }) {
  const spool = useRef<Group>(null)
  const wound = useRef<Mesh>(null)
  const lead = useRef<Mesh>(null)
  useFrame(() => {
    const { sim } = rig.session
    // The line runs onto the top of the bobbin, so winding in brings the top toward the
    // hand (+x turn). Geared down: at true speed the spokes would strobe backwards.
    if (spool.current) spool.current.rotation.x = -sim.lineLength / 0.25
    if (wound.current) {
      // The bobbin gets visibly thinner as line goes out.
      const fat = 0.024 + 0.022 * (1 - sim.lineLength / sim.line.maxLength)
      wound.current.scale.set(fat, 1, fat)
      if (lead.current) {
        const y = AXLE + fat - REEL_TIP.y, z = -REEL_TIP.z
        lead.current.position.set(0, REEL_TIP.y + y / 2, REEL_TIP.z + z / 2)
        lead.current.rotation.x = Math.atan2(z, y)
        lead.current.scale.y = Math.hypot(y, z)
      }
    }
  })
  return (
    <group>
      {/* Grip */}
      <mesh position={[0, -0.075, 0]}>
        <cylinderGeometry args={[0.0135, 0.017, 0.12, 14]} />
        <Surface color={WOOD} kind="wood" />
      </mesh>
      <mesh position={[0, -0.137, 0]}>
        <sphereGeometry args={[0.0195, 14, 10]} />
        <Surface color={DARK} kind="wood" />
      </mesh>
      <mesh position={[0, -0.014, 0]}>
        <cylinderGeometry args={[0.018, 0.0145, 0.012, 14]} />
        <Surface color={DARK} kind="wood" />
      </mesh>
      {/* Fork */}
      <mesh position={[0, -0.002, 0]}>
        <boxGeometry args={[0.122, 0.013, 0.022]} />
        <Surface color={WOOD} kind="wood" />
      </mesh>
      {[-0.056, 0.056].map((x) => (
        <mesh key={x} position={[x, 0.043, 0]}>
          <boxGeometry args={[0.01, 0.088, 0.02]} />
          <Surface color={WOOD} kind="wood" />
        </mesh>
      ))}
      {/* Wire and eye the line runs through */}
      <mesh position={[0, REEL_TIP.y / 2 - 0.004, REEL_TIP.z / 2 - 0.004]} rotation={[-Math.atan2(-REEL_TIP.z, REEL_TIP.y), 0, 0]}>
        <cylinderGeometry args={[0.0022, 0.0022, Math.hypot(REEL_TIP.y, REEL_TIP.z) - 0.012, 6]} />
        <Surface color={STEEL} kind="metal" />
      </mesh>
      <mesh position={REEL_TIP}>
        <torusGeometry args={[0.009, 0.0022, 6, 16]} />
        <Surface color={STEEL} kind="metal" />
      </mesh>
      {/* Line from the eye onto the bobbin */}
      <mesh ref={lead}>
        <cylinderGeometry args={[0.0009, 0.0009, 1, 5]} />
        <meshBasicMaterial color="#ffffff" />
      </mesh>
      {/* Spool, turning about x */}
      <group ref={spool} position={[0, AXLE, 0]}>
        <mesh rotation={[0, 0, Math.PI / 2]}>
          <cylinderGeometry args={[0.004, 0.004, 0.152, 8]} />
          <Surface color={STEEL} kind="metal" />
        </mesh>
        <mesh ref={wound} rotation={[0, 0, Math.PI / 2]}>
          <cylinderGeometry args={[1, 1, 0.08, 20]} />
          <Surface color="#fffaf0" kind="cloth" />
        </mesh>
        {[-0.043, 0.043].map((x) => (
          <group key={x} position={[x, 0, 0]} rotation={[0, Math.PI / 2, 0]}>
            <mesh>
              <torusGeometry args={[0.055, 0.0045, 8, 28]} />
              <Surface color={RED} />
            </mesh>
            <mesh rotation={[Math.PI / 2, 0, 0]}>
              <cylinderGeometry args={[0.026, 0.026, 0.006, 18]} />
              <Surface color={RED} />
            </mesh>
            {[0, 1, 2].map((i) => (
              <mesh key={i} rotation={[0, 0, i * Math.PI / 3]}>
                <boxGeometry args={[0.108, 0.008, 0.005]} />
                <Surface color={RED} />
              </mesh>
            ))}
          </group>
        ))}
        {/* Crank */}
        <mesh position={[0.077, 0.018, 0]}>
          <boxGeometry args={[0.006, 0.05, 0.011]} />
          <Surface color={STEEL} kind="metal" />
        </mesh>
        <mesh position={[0.095, 0.037, 0]} rotation={[0, 0, Math.PI / 2]}>
          <cylinderGeometry args={[0.0075, 0.009, 0.032, 12]} />
          <Surface color={DARK} kind="wood" />
        </mesh>
      </group>
    </group>
  )
}
