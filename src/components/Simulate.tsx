import { useFrame } from '@react-three/fiber'
import { useViewpoint, useWorldAudio } from '@xrift/world-components'
import { useEffect, useMemo, useRef } from 'react'
import { type PerspectiveCamera, Vector3 } from 'three'
import { KiteAudio } from '../platform/audio'
import { LineHaptics, pulse } from '../platform/haptics'
import { other } from '../platform/hands'
import { easeWeather, eyeOf, leanFor, type Rig } from '../rig'

const SIDES = ['left', 'right'] as const

/**
 * Runs the flight once per frame. Mounted before everything that draws, so the
 * drawing components read this frame's state.
 */
export function Simulate({ rig }: { rig: Rig }) {
  const { getViewpoint } = useViewpoint()
  const { getContext, getDestination } = useWorldAudio()
  const audio = useRef<KiteAudio | null>(null)
  const temp = useMemo(() => ({
    reelHand: new LineHaptics(), lineHand: new LineHaptics(), heldFor: 0, shots: 0, tip: new Vector3(), air: { x: 0, y: 0, z: 0 },
  }), [])

  useEffect(() => () => { audio.current?.dispose(); audio.current = null }, [])

  useFrame(({ gl, camera }, delta) => {
    const { session, wind } = rig
    rig.inVR = gl.xr.isPresenting
    rig.viewModel = rig.held && !rig.inVR && getViewpoint() === 'first-person'
    rig.lean = leanFor(rig)
    const { hands } = rig
    hands.update(gl, camera as PerspectiveCamera)
    temp.heldFor = rig.held ? temp.heldFor + 1 : 0
    if (!rig.inVR) rig.hand = 'right'
    else if (rig.reel && temp.heldFor > 2) {
      // XRift does not say which hand has the reel, but it is the one the reel is in.
      const away = (side: 'left' | 'right') => (hands[side].tracked && hands[side].grip
        ? hands[side].position.distanceTo(rig.reel!.getWorldPosition(temp.tip)) : Infinity)
      if (away(rig.hand) > 0.2 && away(other(rig.hand)) < 0.12) rig.hand = other(rig.hand)
    }
    // In first person on a flat screen the HUD owns the reel and has already set rig.tip.
    if (!rig.viewModel && rig.reel && rig.root) {
      rig.reel.updateWorldMatrix(true, false)
      rig.tip.copy(rig.root.worldToLocal(rig.reel.localToWorld(eyeOf(rig.lean, temp.tip))))
    }
    const holding = hands[rig.hand]
    for (const side of SIDES) {
      const free = rig.inVR && !rig.carrying && (!rig.held || (temp.heldFor > 3 && side !== rig.hand)) && !(rig.tool && side === rig.toolHand)
      rig.offHands[side].update(rig, free ? hands[side] : null, rig.offHands[other(side)])
    }
    // A hand on the grip wins: the reel can be picked up while the other one works it.
    const taking = SIDES.some((side) => hands[side].tracked && !rig.offHands[side].claims
      && rig.reel && hands[side].position.distanceTo(rig.reel.getWorldPosition(temp.tip)) < 0.12)
    rig.busy = !rig.held && !taking && SIDES.some((side) => rig.offHands[side].claims)
    if (rig.lineHold) session.moveGrip('flat', rig.lineHold)
    // A trigger can be squeezed gently; a mouse button cannot.
    session.pace = rig.inVR && rig.held && holding.tracked ? holding.trigger : 1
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
    if (rig.shots !== temp.shots) { temp.shots = rig.shots; audio.current?.shutter() }
    if (session.phase === 'lost' && !wasLost) audio.current?.snap()
    for (const side of SIDES) rig.offHands[side].settle(rig)
    rig.render = session.sim.getRenderState()
    const { pullAt } = session
    if (pullAt) rig.start.set(pullAt.x, pullAt.y, pullAt.z)
    else rig.start.copy(rig.tip)

    rig.kap.update(delta, rig.tip)

    const { sim } = session
    if ((rig.held || rig.tool || session.pinching) && !audio.current) {
      // First grab is a user gesture, so the shared AudioContext may start here.
      try {
        audio.current = new KiteAudio(getContext(), getDestination())
      } catch (error) {
        console.warn('[KiteLab] sound is unavailable', error)
      }
    }
    wind.sample(rig.tip.x, rig.tip.y, rig.tip.z, sim.time, temp.air)
    const pull = session.phase === 'flying' ? sim.tension : 0
    audio.current?.update(Math.hypot(temp.air.x, temp.air.z), pull, session.lineOut,
      // The bow at the nose, louder the closer the kite.
      rig.design.hummer && session.phase === 'flying' ? sim.airSpeed / (1 + rig.tip.distanceTo(rig.render.position as Vector3) * 0.05) : 0)
    if (!rig.inVR) return
    const now = performance.now()
    // Whoever has the line feels the kite; the reel hand then only feels a little.
    if (rig.held) temp.reelHand.update(holding.gamepad, session.pinching ? pull * 0.25 : pull, session.lineOut, now)
    for (const side of SIDES) {
      const work = rig.offHands[side], { gamepad } = hands[side]
      if (work.mode === 'line' && session.puller === side) temp.lineHand.update(gamepad, pull * 1.3, 0, now)
      if (work.mode === 'crank' && work.turned > Math.PI / 6) {
        work.turned = 0
        pulse(gamepad, 0.18 + Math.min(0.5, pull * 0.012), 18)
      }
    }
  })
  return null
}
