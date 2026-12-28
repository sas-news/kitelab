import { useFrame } from '@react-three/fiber'
import { useMemo } from 'react'
import type { Rig } from '../rig'

/** While everything is still arriving, pictures stutter on any device. */
const SETTLED = 10
/** Fewer pictures a second than this, for so many seconds on end, and it is no fun. Phones saving their battery show 30 and are fine; in a headset it must not come to that. */
const LEAST = 25, LEAST_VR = 45, LONG = 6

/** Tells when the fine graphics are too much for this device. */
export function Pace({ rig, onSlow }: { rig: Rig; onSlow: () => void }) {
  const t = useMemo(() => ({ here: 0, pace: 1 / 60, slow: 0, vr: false }), [])
  useFrame((_, delta) => {
    // Putting the headset on is a new beginning.
    if (t.vr !== rig.inVR) { t.vr = rig.inVR; t.here = 0; t.slow = 0; t.pace = 1 / 60 }
    // Whoever has looked at another tab meanwhile is not on a slow device.
    if (delta > 1 || (t.here += delta) < SETTLED) return
    t.pace += (delta - t.pace) * 0.05
    t.slow = t.pace > 1 / (rig.inVR ? LEAST_VR : LEAST) ? t.slow + delta : 0
    if (t.slow > LONG) onSlow()
  })
  return null
}
