import { useFrame } from '@react-three/fiber'
import { useViewpoint, useWorldAudio } from '@xrift/world-components'
import { useEffect, useMemo, useRef } from 'react'
import { Vector3 } from 'three'
import { KiteAudio } from '../platform/audio'
import { LineHaptics, type HapticGamepad } from '../platform/haptics'
import { easeWeather, REEL_TIP, type Rig } from '../rig'

/**
 * Runs the flight once per frame. Mounted before everything that draws, so the
 * drawing components read this frame's state.
 */
export function Simulate({ rig }: { rig: Rig }) {
  const { getViewpoint } = useViewpoint()
  const { getContext, getDestination } = useWorldAudio()
  const audio = useRef<KiteAudio | null>(null)
  const haptics = useMemo(() => new LineHaptics(), [])
  const temp = useMemo(() => ({ tip: new Vector3(), air: { x: 0, y: 0, z: 0 } }), [])

  useEffect(() => () => { audio.current?.dispose(); audio.current = null }, [])

  useFrame(({ gl }, delta) => {
    const { session, wind } = rig
    rig.inVR = gl.xr.isPresenting
    rig.viewModel = rig.held && !rig.inVR && getViewpoint() === 'first-person'
    // In first person on a flat screen the HUD owns the reel and has already set rig.tip.
    if (!rig.viewModel && rig.reel && rig.root) {
      rig.reel.updateWorldMatrix(true, false)
      rig.tip.copy(rig.root.worldToLocal(rig.reel.localToWorld(temp.tip.copy(REEL_TIP))))
    }
    easeWeather(rig, delta)
    session.moveHand(rig.tip)
    const wasLost = session.phase === 'lost'
    try {
      session.update(delta)
    } catch (error) {
      // Extreme hand-made weather must never stop the world: take a fresh kite.
      console.warn('[KiteLab] flight restarted', error)
      session.changeKite(session.sim.kite)
    }
    if (session.phase === 'lost' && !wasLost) audio.current?.snap()
    rig.render = session.sim.getRenderState()

    const { sim } = session
    if (rig.held && !audio.current) {
      // First grab is a user gesture, so the shared AudioContext may start here.
      try {
        audio.current = new KiteAudio(getContext(), getDestination())
      } catch (error) {
        console.warn('[KiteLab] sound is unavailable', error)
      }
    }
    wind.sample(rig.tip.x, rig.tip.y, rig.tip.z, sim.time, temp.air)
    const pull = session.phase === 'flying' ? sim.tension : 0
    audio.current?.update(Math.hypot(temp.air.x, temp.air.z), pull, sim.lineLength)
    if (rig.inVR && rig.held) {
      const sources = Array.from(gl.xr.getSession()?.inputSources ?? [])
      const holding = sources.find((s) => (s.gamepad?.buttons[1]?.value ?? 0) > 0.3)
      haptics.update(holding?.gamepad as HapticGamepad | undefined, pull, sim.lineLength, performance.now())
    }
  })
  return null
}
