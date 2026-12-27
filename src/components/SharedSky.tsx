import { useFrame } from '@react-three/fiber'
import { useInstanceState, useServerClock } from '@xrift/world-components'
import { useEffect, useRef } from 'react'
import { adoptSky, isSharedSky, type Rig, type SharedSky as Sky } from '../rig'

const WEEK = 7 * 24 * 3600
/** Seconds without a change before it is sent, and what a message may take there and back. */
const REST = 0.25, ECHO = 0.8

/**
 * One sky for everybody. The weather is a pure function of place and time, so it
 * is enough to agree on the clock and on the settings; no wind is ever sent.
 */
export function SharedSky({ rig }: { rig: Rig }) {
  const { now } = useServerClock()
  const [shared, setShared] = useInstanceState<Sky | null>('kitelab-sky', null)
  const mail = useRef({ next: null as Sky | null, since: 0, quiet: 0, seen: null as unknown })
  useEffect(() => {
    rig.publish = (sky) => { mail.current.next = sky; mail.current.since = 0 }
    return () => { rig.publish = null }
  }, [rig])

  useFrame((_, delta) => {
    // A slider changes many times a second: send it once it rests. Until our own word has come
    // back, whatever arrives is older than what the player has just done.
    const m = mail.current
    m.since += delta
    if (m.next) {
      if (m.since < REST) return
      setShared(m.next)
      m.next = null
      m.quiet = ECHO
    } else if (m.quiet > 0) m.quiet -= delta
    else if (shared !== m.seen) { m.seen = shared; if (isSharedSky(shared)) adoptSky(rig, shared) }
  })
  useFrame((_, delta) => {
    const off = (now() / 1000) % WEEK - rig.session.sim.time - rig.wind.clock
    // The simulation falls behind on a slow frame: catch up without a jolt in the wind.
    rig.wind.clock += Math.abs(off) > 1.5 ? off : off * (1 - Math.exp(-delta))
  })
  return null
}
