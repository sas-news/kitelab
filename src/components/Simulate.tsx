import { useFrame } from '@react-three/fiber'
import { useUsers, useViewpoint, useWorldAudio } from '@xrift/world-components'
import { useEffect, useMemo, useRef } from 'react'
import { type PerspectiveCamera, Vector3 } from 'three'
import { KiteAudio } from '../platform/audio'
import { LineHaptics, pulse } from '../platform/haptics'
import { other, type Side } from '../platform/hands'
import { tieKnots, updateTangles } from '../tangles'
import { activate, easeWeather, eyeOf, leanFor, type Rig } from '../rig'

const SIDES = ['left', 'right'] as const
/** A standing reel or a kite this near has the player's attention, if it is nearer by a step than the one before. */
const NEAR = 3, STEP = 0.5

/** With empty hands, turn to whichever flight the player has walked up to. */
function attend(rig: Rig, eye: Vector3): void {
  const { active, flights } = rig
  if (flights.length < 2 || rig.held || rig.carrying || rig.lineHold || SIDES.some((side) => rig.offHands[side].mode)) return
  const away = (f: typeof active) => Math.min(eye.distanceTo(f.tip), f.session.phase === 'flying' ? Infinity : eye.distanceTo(f.render.position as Vector3))
  let best = active, least = away(active) - STEP
  for (const f of flights) if (f !== active && away(f) < Math.min(NEAR, least)) { best = f; least = away(f) }
  // The boards go on with the one last flown.
  if (best !== active) activate(rig, best, false)
}

/**
 * Runs the flight once per frame. Mounted before everything that draws, so the
 * drawing components read this frame's state.
 */
export function Simulate({ rig }: { rig: Rig }) {
  const { getViewpoint } = useViewpoint()
  const { getContext, getDestination } = useWorldAudio()
  const { getMovement } = useUsers()
  const audio = useRef<KiteAudio | null>(null)
  const temp = useMemo(() => ({
    reelHand: new LineHaptics(), lineHand: new LineHaptics(), heldFor: 0, shots: 0, tip: new Vector3(), whom: new Vector3(), air: { x: 0, y: 0, z: 0 },
  }), [])

  useEffect(() => () => { audio.current?.dispose(); audio.current = null }, [])

  useFrame(({ gl, camera }, delta) => {
    const { wind, hands, flights } = rig
    rig.inVR = gl.xr.isPresenting
    hands.update(gl, camera as PerspectiveCamera)
    if (rig.root) rig.root.worldToLocal(camera.getWorldPosition(rig.eye))
    attend(rig, rig.eye)
    rig.viewModel = rig.held && !rig.inVR && getViewpoint() === 'first-person'
    temp.heldFor = rig.held ? temp.heldFor + 1 : 0
    for (const flight of flights) {
      flight.lean = leanFor(flight, rig.inVR)
      const { reel } = flight
      if (!rig.inVR) flight.hand = 'right'
      else if (reel && flight.held && (flight !== rig.active || temp.heldFor > 2)) {
        // XRift does not say which hand has the reel, but it is the one the reel is in.
        const away = (side: Side) => (hands[side].tracked && hands[side].grip ? hands[side].position.distanceTo(reel.getWorldPosition(temp.tip)) : Infinity)
        if (away(flight.hand) > 0.2 && away(other(flight.hand)) < 0.12) flight.hand = other(flight.hand)
      }
      // In first person on a flat screen the HUD owns the reel in hand and has already set its tip.
      if (reel && rig.root && !(rig.viewModel && flight === rig.active)) {
        reel.updateWorldMatrix(true, false)
        flight.tip.copy(rig.root.worldToLocal(reel.localToWorld(eyeOf(flight.lean, temp.tip))))
      }
    }
    const { session } = rig, holding = hands[rig.hand]
    for (const side of SIDES) {
      const full = flights.some((f) => f.held && f.hand === side) || (rig.held && temp.heldFor <= 3)
      const free = rig.inVR && !rig.carrying && !full && !rig.inHand.some((t) => t.hand === side)
      rig.offHands[side].update(rig, free ? hands[side] : null, rig.offHands[other(side)])
    }
    // A hand on the grip wins: the reel can be picked up while the other one works it.
    const taking = SIDES.some((side) => hands[side].tracked && !rig.offHands[side].claims
      && rig.reel && hands[side].position.distanceTo(rig.reel.getWorldPosition(temp.tip)) < 0.12)
    rig.busy = !rig.held && !taking && SIDES.some((side) => rig.offHands[side].claims)
    if (rig.lineHold) session.moveGrip('flat', rig.lineHold)
    easeWeather(rig, delta)
    const now = performance.now() / 1000
    for (const peer of rig.peers.values()) peer.update(now)
    updateTangles(rig, delta)
    for (const flight of flights) {
      const { session } = flight, wasLost = session.phase === 'lost'
      // A trigger can be squeezed gently; a mouse button cannot.
      session.pace = rig.inVR && flight.held && hands[flight.hand].tracked ? hands[flight.hand].trigger : 1
      session.moveHand(flight.tip)
      try {
        session.update(delta)
      } catch (error) {
        // Extreme hand-made weather must never stop the world: take a fresh kite.
        console.warn('[KiteLab] flight restarted', error)
        session.changeKite(session.sim.kite)
      }
      if (session.phase === 'lost' && !wasLost) audio.current?.snap()
      if (flight === rig.active) for (const side of SIDES) rig.offHands[side].settle(rig)
      flight.render = session.sim.getRenderState()
      const { pullAt } = session
      if (pullAt) flight.start.set(pullAt.x, pullAt.y, pullAt.z)
      else flight.start.copy(flight.tip)
      if (flight.design.camera !== 'none') {
        const { whom } = flight.kap.goal, there = whom === '' ? undefined : getMovement(whom)?.position
        // Of the others the feet are known; of oneself the eyes. The chest is the middle of either.
        if (there && rig.root) rig.root.worldToLocal(temp.whom.set(there.x, there.y + 1.1, there.z))
        else temp.whom.copy(rig.eye).y -= 0.35
        flight.kap.update(delta, temp.whom)
      }
    }
    tieKnots(rig)
    if (rig.shots !== temp.shots) { temp.shots = rig.shots; audio.current?.shutter() }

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
    const ms = performance.now()
    // Whoever has the line feels the kite; the reel hand then only feels a little.
    if (rig.held) temp.reelHand.update(holding.gamepad, session.pinching ? pull * 0.25 : pull, session.lineOut, ms)
    for (const side of SIDES) {
      const work = rig.offHands[side], { gamepad } = hands[side]
      if (work.mode === 'line' && session.puller === side) temp.lineHand.update(gamepad, pull * 1.3, 0, ms)
      if (work.mode === 'crank' && work.turned > Math.PI / 6) {
        work.turned = 0
        pulse(gamepad, 0.18 + Math.min(0.5, pull * 0.012), 18)
      }
    }
  })
  return null
}
