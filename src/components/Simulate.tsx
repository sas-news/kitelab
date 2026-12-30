import { useFrame } from '@react-three/fiber'
import { useUsers, useViewpoint, useWorldAudio } from '@xrift/world-components'
import { useEffect, useMemo, useRef } from 'react'
import { type PerspectiveCamera, Quaternion, Vector3 } from 'three'
import { KiteAudio, type ReelVoice, windHeard } from '../platform/audio'
import { LineHaptics, pulse } from '../platform/haptics'
import { other, type Side } from '../platform/hands'
import { tieKnots, updateTangles } from '../tangles'
import { nearestLine, touch } from '../together'
import { placeAt } from '../places'
import { lightUp, activate, arrive, easeWeather, eyeOf, leanFor, type Rig } from '../rig'

const SIDES = ['left', 'right'] as const
/** A standing reel or a kite this near has the player's attention, if it is nearer by a step than the one before. */
const NEAR = 3, STEP = 0.5
/** Nobody runs this far in one frame, metres. */
const LEAP = 6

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

/** An empty fist closed on somebody else's line has hold of it until it opens. */
const wasShut = { left: false, right: false }, found = touch(), palm = new Vector3()
const TOUCH = 0.17
function pullTheirs(rig: Rig, side: Side, free: boolean): void {
  const hand = rig.hands[side], shut = free && hand.grip, closed = shut && !wasShut[side], pull = rig.pulls.get(side)
  wasShut[side] = hand.grip
  if (!shut || !rig.root) { rig.pulls.delete(side); return }
  rig.root.worldToLocal(palm.copy(hand.position))
  if (pull) pull.at.copy(palm)
  else if (closed && rig.offHands[side].mode === null && nearestLine(rig, (at) => at.distanceTo(palm), found, palm, TOUCH)) {
    rig.pulls.set(side, { tag: found.peer.tag, along: found.along, at: palm.clone() })
  }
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
    reelHand: { left: new LineHaptics(), right: new LineHaptics() }, lineHand: new LineHaptics(), heldFor: 0, free: { left: false, right: false }, shots: 0, cheers: 0, usual: new Map<number, number>(), tip: new Vector3(), q: new Quaternion(), whom: new Vector3(), air: { x: 0, y: 0, z: 0 },
  }), [])

  useEffect(() => () => { audio.current?.dispose(); audio.current = null }, [])

  useFrame(({ gl, camera }, delta) => {
    const { wind, hands, flights } = rig
    rig.inVR = gl.xr.isPresenting
    hands.update(gl, camera as PerspectiveCamera)
    if (rig.root) rig.root.worldToLocal(camera.getWorldPosition(rig.eye))
    if (rig.root && placeAt(rig.eye.x) !== rig.place) arrive(rig, placeAt(rig.eye.x))
    attend(rig, rig.eye)
    lightUp(rig)
    rig.viewModel = rig.held && !rig.inVR && getViewpoint() === 'first-person'
    temp.heldFor = rig.held ? temp.heldFor + 1 : 0
    for (const flight of flights) {
      flight.lean = leanFor(flight, rig.inVR)
      const { reel } = flight, there = placeAt(flight.tip.x)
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
        reel.getWorldQuaternion(flight.turn).premultiply(rig.root.getWorldQuaternion(temp.q).invert())
      } else if (flight.hudPose) flight.turn.copy(flight.hudPose.quaternion)
      if (!Number.isFinite(flight.tip.x + flight.tip.y + flight.tip.z)) flight.tip.copy(flight.last)
      // Taken along in one leap over the field, the kite and its line come as they are; no line would stand being pulled so far.
      if (placeAt(flight.tip.x) === there && flight.held && flight.last.distanceTo(flight.tip) > LEAP) flight.bring()
      flight.last.copy(flight.tip)
      // Through the gate, in hand or set out anew: no line is as long as that, so it starts afresh.
      if (placeAt(flight.tip.x) !== there) { flight.session.moveHand(flight.tip); flight.session.reset() }
      if (flight.held || flight.carrying || flight.session.phase !== 'ready') flight.used = true
    }
    const { session } = rig
    for (const side of SIDES) {
      const full = flights.some((f) => f.held && f.hand === side) || (rig.held && temp.heldFor <= 3)
      const free = rig.inVR && !rig.carrying && !full && !rig.inHand.some((t) => t.hand === side)
      temp.free[side] = free
      rig.offHands[side].update(rig, free ? hands[side] : null, rig.offHands[other(side)])
    }
    for (const side of SIDES) pullTheirs(rig, side, temp.free[side])
    // A hand on the grip wins: the reel can be picked up while the other one works it.
    const taking = SIDES.some((side) => hands[side].tracked && !rig.offHands[side].claims
      && rig.reel && hands[side].position.distanceTo(rig.reel.getWorldPosition(temp.tip)) < 0.12)
    rig.busy = !rig.held && !taking && SIDES.some((side) => rig.offHands[side].claims)
    if (rig.lineHold) session.moveGrip('flat', rig.lineHold)
    easeWeather(rig, delta)
    const now = performance.now() / 1000
    for (const peer of rig.peers.values()) {
      peer.update(now)
      if (peer.snapped) { peer.snapped = false; if (rig.eye.distanceTo(peer.tip) < 40) audio.current?.snap() }
    }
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
    if (rig.cheers !== temp.cheers) { temp.cheers = rig.cheers; audio.current?.cheer() }
    if (rig.shots !== temp.shots) { temp.shots = rig.shots; audio.current?.shutter() }

    if ((rig.held || rig.tool || session.pinching) && !audio.current) {
      // First grab is a user gesture, so the shared AudioContext may start here.
      try {
        audio.current = new KiteAudio(getContext(), getDestination())
      } catch (error) {
        console.warn('[KiteLab] sound is unavailable', error)
      }
    }
    wind.sample(rig.eye.x, rig.eye.y, rig.eye.z, session.sim.time, temp.air)
    // Every reel in hand is heard, one in either too, and the one last flown when the line of it is worked where it stands.
    let rush = 0
    const voices: ReelVoice[] = []
    for (const f of flights) {
      if (!f.held && f !== rig.active) continue
      const { session: s, design, tag } = f, flying = s.phase === 'flying', pull = flying ? s.sim.tension : 0, away = f.tip.distanceTo(f.render.position as Vector3)
      const usual = (temp.usual.get(tag) ?? 0) + (pull - (temp.usual.get(tag) ?? 0)) * (1 - Math.exp(-1.1 * delta))
      temp.usual.set(tag, usual)
      if (flying) rush = Math.max(rush, windHeard(0, s.sim.airSpeed, away))
      voices.push({
        tag, tension: pull, out: s.lineOut, left: rig.inVR && f.hand === 'left',
        // The bow at the nose, louder the closer the kite.
        bow: design.hummer && flying ? s.sim.airSpeed / (1 + away * 0.05) : 0,
        strain: pull > 0 && f.held ? s.strain : 0, jolt: pull > 0 && f.held ? (pull - usual) / (14 + usual * 0.7) : 0,
      })
    }
    for (const tag of temp.usual.keys()) if (!flights.some((f) => f.tag === tag)) temp.usual.delete(tag)
    audio.current?.update(Math.max(rush, windHeard(Math.hypot(temp.air.x, temp.air.z), 0, 0)), voices)
    const pull = session.phase === 'flying' ? session.sim.tension : 0
    if (!rig.inVR) return
    const ms = performance.now()
    // Every reel in the hand is felt there, also one in either. Whoever has the line feels the kite; the reel hand then only feels a little.
    for (const { held, hand, session: s } of flights) {
      if (held) temp.reelHand[hand].update(hands[hand].gamepad, (s.phase === 'flying' ? s.sim.tension : 0) * (s.pinching ? 0.25 : 1), s.lineOut, ms)
    }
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
