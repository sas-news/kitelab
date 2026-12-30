import { Text } from '@react-three/drei'
import { useXRift } from '@xrift/world-components'
import { type ReactNode, Suspense } from 'react'
import { COLORS, FONT_PATH } from '../constants'
import type { Stand } from '../lobby'
import { Steady } from './Steady'
import { Surface } from './Surface'

/** A board on two posts, like all the others in the lobby. */
export function Frame({ stand, width, from, to, children }: { stand: Stand; width: number; from: number; to: number; children: ReactNode }) {
  return (
    <group position={stand.at} rotation={[0, stand.turn, 0]} scale={stand.size}>
      {[-1, 1].map((side) => (
        <mesh key={side} position={[side * (width / 2 - 0.05), to / 2, -0.08]}><cylinderGeometry args={[0.03, 0.035, to, 8]} /><Surface color="#7a5232" kind="wood" /></mesh>
      ))}
      <mesh position={[0, (from + to) / 2, -0.02]}><boxGeometry args={[width, to - from, 0.04]} /><Surface color={COLORS.paper} kind="paper" glow={0.25} /></mesh>
      <Steady>{children}</Steady>
    </group>
  )
}

/** Words on a board. `plain` for names of people, which our own font has not all the characters for. */
export function Words({ children, size, at, color = COLORS.ink, left = false, right = false, plain = false }: { children: string; size: number; at: readonly [number, number]; color?: string; left?: boolean; right?: boolean; plain?: boolean }) {
  const { baseUrl } = useXRift()
  return (
    <Suspense fallback={null}>
      <Text font={plain ? undefined : `${baseUrl}${FONT_PATH}`} fontSize={size} color={color} position={[at[0], at[1], 0.012]} anchorX={left ? 'left' : right ? 'right' : 'center'} anchorY="middle" textAlign="center" lineHeight={1.4}>{children}</Text>
    </Suspense>
  )
}
export const clock = (seconds: number): string => `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, '0')}`
