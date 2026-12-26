import { useFrame } from '@react-three/fiber'
import { useInstanceState, useServerClock } from '@xrift/world-components'
import { useEffect } from 'react'
import { adoptSky, isSharedSky, type Rig, type SharedSky as Sky } from '../rig'

const WEEK = 7 * 24 * 3600

/**
 * One sky for everybody. The weather is a pure function of place and time, so it
 * is enough to agree on the clock and on the settings; no wind is ever sent.
 */
export function SharedSky({ rig }: { rig: Rig }) {
  const { now } = useServerClock()
  const [shared, setShared] = useInstanceState<Sky | null>('kitelab-sky', null)
  useEffect(() => {
    rig.publish = (sky) => setShared(sky)
    return () => { rig.publish = null }
  }, [rig, setShared])
  useEffect(() => { if (isSharedSky(shared)) adoptSky(rig, shared) }, [rig, shared])

  useFrame((_, delta) => {
    const off = (now() / 1000) % WEEK - rig.session.sim.time - rig.wind.clock
    // The simulation falls behind on a slow frame: catch up without a jolt in the wind.
    rig.wind.clock += Math.abs(off) > 1.5 ? off : off * (1 - Math.exp(-delta))
  })
  return null
}
