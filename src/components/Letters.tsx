import type { KiteDesign, KiteId } from '@kitelab/kpe'
import { Text } from '@react-three/drei'
import { Suspense } from 'react'
import { useDim, useNight } from '../graphics'

/** How large a letter goes on each sail, metres, and where its middle is; none on what has no flat front. */
const ROOM: Readonly<Record<KiteId, readonly [size: number, y: number, z: number] | null>> = {
  diamond: [0.62, 0.08, 0.03], delta: [0.42, -0.02, 0.03], rokkaku: [0.86, -0.06, 0.03], yakko: [0.46, -0.02, 0], box: [0.3, 0.39, 0.29], giant: [1.9, 0.1, 0.03], dragon: null,
}

/** One letter on the sail of one kite, to be read from the front, where its flyer stands, and in its place seen through from behind. */
export function Letter({ design, letter }: { design: KiteDesign; letter: string }) {
  const room = ROOM[design.shape], dim = useDim(), lit = useNight() && design.lights
  if (!room || letter.trim() === '') return null
  const [size, y, z] = room, ink = design.color === 5 ? '#e0432f' : '#1d2226'
  return (
    <Suspense fallback={null}>
      {/* It may be any character there is, so not from our own small font. */}
      {[z, -0.06 - (design.shape === 'giant' ? 0.1 : 0)].map((at, side) => (side === 1 && design.shape === 'box' ? null : (
        <Text
          key={side} position={[0, y, at]} fontSize={size} color={ink} outlineColor="#fdf8ec" outlineWidth="7%" anchorX="center" anchorY="middle"
          material-toneMapped={false} material-side={2} fillOpacity={side ? 0.4 : 1} outlineOpacity={(side ? 0.4 : 1) * (lit ? 1 : Math.max(0.35, dim))}
        >{letter}</Text>
      )))}
    </Suspense>
  )
}
