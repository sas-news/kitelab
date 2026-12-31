import { Text } from '@react-three/drei'
import { useFrame } from '@react-three/fiber'
import { Grabbable, Interactable, useUsers, useXRift, type GrabbableProps } from '@xrift/world-components'
import { memo, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Euler, type Group, MathUtils, Matrix4, type PerspectiveCamera, Quaternion, Raycaster, Vector3 } from 'three'
import { COLORS, FIELD_RADIUS, FONT_PATH } from '../constants'
import { aimAt } from '../platform/crosshair'
import { CONTROL_WORDS, detectFlatDevice } from '../platform/device'
import type { Side } from '../platform/hands'
import { pointers } from '../platform/pointer'
import type { Peer } from '../net'
import { placeAt } from '../places'
import { activate, Flight, markOf, type Rig } from '../rig'
import { canTake, gripOf, stepAside, takeOver } from '../together'
import { useLook } from '../graphics'
import { StandingReel } from '../standing'
import { InPlace } from './InPlace'
import { ReelModel } from './ReelModel'
import { Steady } from './Steady'
import { Surface } from './Surface'
import { StatusPanel } from './StatusPanel'

const SIDES = ['left', 'right'] as const
/** A trigger pulled at all: the headset tells of a press before it is all the way in. */
const PULLED = 0.1
const UP = new Vector3(0, 1, 0), MOVE = new Matrix4()
type Transform = GrabbableProps['transform']

const placeOf = (peer: Peer): Transform => {
  const p = gripOf(peer, new Vector3()), r = new Euler().setFromQuaternion(peer.turn)
  return { position: { x: p.x, y: p.y, z: p.z }, rotation: { x: r.x, y: r.y, z: r.z } }
}

/**
 * The one thing the player picks up, be it their own or one that somebody else has left
 * standing: taking that is taking over the flight. The same object stays in the hand while the
 * flight behind it changes owners, so it is named after the flight and not after the player.
 * Grab and use are XRift's own controls, so it works with a mouse, a thumb or a VR controller.
 * Let go, it stays in the air exactly there, with the kite still flying.
 */
export const Reel = memo(function Reel({ rig, view }: { rig: Rig; view: Flight | Peer }) {
  const { tag } = view
  return view instanceof Flight
    ? <ReelBody rig={rig} tag={tag} flight={view} peer={null} />
    : <ReelBody rig={rig} tag={tag} flight={null} peer={view} />
})

function ReelBody({ rig, tag, flight, peer }: { rig: Rig; tag: number; flight: Flight | null; peer: Peer | null }) {
  const [transform, setTransform] = useState<Transform>(() => (flight ? flight.place : placeOf(peer!)))
  const body = useRef<Group>(null), shift = useRef<Group>(null), node = useRef<Group | null>(null)
  const panel = useRef<Group>(null)
  const [waiting, setWaiting] = useState(flight?.session.assist ?? false)
  const [loose, setLoose] = useState(true)
  const [windable, setWindable] = useState(false)
  const [winding, setWinding] = useState(false)
  const [free, setFree] = useState(true)
  const t = useMemo(() => ({ seen: rig.recall.count, settle: 0, since: 0, inHand: false, m: new Matrix4(), at: new Vector3(), q: new Quaternion(), one: new Vector3(1, 1, 1), here: new Vector3() }), [rig])
  /** The button on it while it stands, and what holds that down: a controller, or this press of a mouse or finger. */
  const b = useMemo(() => ({ standing: new StandingReel(), by: null as Side | number | null, presses: pointers.count, ray: new Raycaster() }), [])
  const { interactableObjects } = useXRift()
  useEffect(() => pointers.watch(), [])
  const own = useCallback(() => rig.flights.find((f) => f.tag === tag) ?? null, [rig, tag])

  const onMove = useCallback((next: Transform) => {
    const flight = own()
    if (!flight) return
    // On a flat screen the platform has it somewhere ahead; it was seen in the corner of the view.
    const seen = rig.inVR ? null : flight.hudPose
    const { x, y, z } = seen?.position ?? next.position
    const turn = seen ? new Euler().setFromQuaternion(seen.quaternion) : next.rotation
    if (!Number.isFinite(x + y + z + turn.x + turn.y + turn.z)) { setTransform({ ...flight.home }); return }
    const middle = placeAt(x).x, scale = Math.min(1, FIELD_RADIUS / Math.max(1, Math.hypot(x - middle, z)))
    setTransform({
      position: { x: middle + (x - middle) * scale, y: MathUtils.clamp(y, 0.2, 6), z: z * scale }, rotation: { x: turn.x, y: turn.y, z: turn.z },
    })
  }, [own, rig])
  // `enabled` only hides the prompt in the preview, so the rule is repeated here.
  const launch = useCallback(() => { const f = own(); if (f?.session.assist && !f.held) f.session.launch() }, [own])
  const wind = useCallback(() => b.standing.press(), [b])
  /** The button of a reel that nobody holds, with the kite up. */
  const work = (flight: Flight, camera: PerspectiveCamera, delta: number) => {
    const { standing } = b, before = b.by, fresh = pointers.count !== b.presses
    b.presses = pointers.count
    const isDown = () => (typeof b.by === 'string' ? rig.inVR && rig.hands[b.by].trigger > PULLED : b.by !== null && !rig.inVR && pointers.id !== null && pointers.count === b.by)
    if (!isDown()) b.by = null
    if (b.by === null && rig.inVR) {
      if (standing.waiting) b.by = SIDES.filter((side) => rig.hands[side].tracked && rig.hands[side].trigger > PULLED).sort((x, y) => rig.hands[y].trigger - rig.hands[x].trigger)[0] ?? null
    } else if (b.by === null && pointers.id !== null) {
      // The platform tells of a mouse's click only once it is over: that it goes down here has to be seen.
      const aimed = () => fresh && pointers.locked && !rig.held && !rig.tool && !rig.carrying && aimAt(b.ray, camera, interactableObjects)?.userData.id === `kitelab-reel-launch-${tag}`
      if (standing.waiting || aimed()) b.by = pointers.count
    }
    standing.update(flight.session, delta, b.by !== null, before !== null && b.by !== before)
  }
  const handlers = useMemo(() => ({
    onGrab: ({ isMine }: { isMine: boolean }) => {
      if (!isMine) return
      t.inHand = true
      const flight = own() ?? takeOver(rig, tag)
      // Somebody else has been quicker.
      if (!flight) return
      flight.reel = node.current
      flight.held = true
      flight.spool = 0
      flight.hudPose = null
      activate(rig, flight)
      flight.session.take()
    },
    onRelease: ({ isMine }: { isMine: boolean }) => {
      if (!isMine) return
      t.inHand = false
      const flight = own()
      if (!flight) return
      flight.held = false
      flight.session.putDown()
    },
    onUseStart: ({ hand }: { hand: 'left' | 'right' }) => {
      const flight = own()
      if (!flight) return
      if (rig.inVR) flight.hand = hand
      // XRift keeps clicks for the held object, so pass them on when a button is aimed at.
      const press = rig.aimed?.userData as { id?: string; onInteract?: (id: string) => void } | undefined
      if (press?.onInteract) press.onInteract(press.id ?? '')
      else flight.session.press()
    },
    onUseEnd: () => own()?.session.release(),
  }), [own, rig, t, tag])

  /** Somebody else's: drawn where they have it, whatever the platform makes of our copy. */
  const follow = (peer: Peer, delta: number) => {
    const holder = shift.current?.parent
    if (!holder || !rig.root) return
    gripOf(peer, t.at)
    holder.updateWorldMatrix(true, false)
    t.m.copy(holder.matrixWorld).invert().multiply(rig.root.matrixWorld).multiply(MOVE.compose(t.at, peer.turn, t.one))
    t.m.decompose(shift.current!.position, shift.current!.quaternion, t.here)
    if (body.current) body.current.visible = peer.ready
    if (panel.current) panel.current.visible = false
    t.since += delta
    if (t.since < 0.2) return
    t.since = 0
    const open = canTake(peer) && !rig.busy
    if (open !== free) setFree(open)
    if (loose !== canTake(peer)) setLoose(!loose)
    // It may have been ours a moment ago, put down with the kite up.
    if (windable) setWindable(false)
    // The platform measures from our origin: keep it at the reel.
    if (!t.inHand && t.here.set(transform.position.x, transform.position.y, transform.position.z).distanceTo(t.at) > 0.05) setTransform(placeOf(peer))
  }

  useFrame(({ camera }, delta) => {
    if (peer) { follow(peer, delta); return }
    if (!flight || !shift.current) return
    shift.current.position.set(0, 0, 0)
    shift.current.quaternion.identity()
    const { session } = flight
    if (rig.recall.count !== t.seen) {
      t.seen = rig.recall.count
      const to = rig.recall.keep?.includes(flight) ? null : rig.recall.reel ? (flight === rig.active ? { ...rig.recall.reel } : null) : flight.home.position
      if (!flight.held && to) {
        // Too far to drag the kite along: it starts afresh from there. So it does after a crash.
        const far = Math.hypot(flight.tip.x - to.x, flight.tip.z - to.z) > 5 || session.phase === 'fallen' || session.phase === 'lost'
        if (far && session.phase !== 'carried') t.settle = 4
        setTransform({ position: { x: to.x, y: to.y, z: to.z }, rotation: { x: 0, y: 0, z: 0 } })
        if (!rig.recall.reel) flight.used = false
      }
    }
    // The reel has to have got there before the kite is set out from it.
    if (t.settle > 0 && (t.settle -= 1) === 0) { session.reset(); if (!rig.recall.reel) flight.used = false }
    const idle = session.phase === 'ready' && !flight.held && session.assist
    if (idle !== waiting) setWaiting(idle)
    const turns = session.phase === 'flying' && !flight.held
    if (turns !== windable) setWindable(turns)
    if (turns) work(flight, camera as PerspectiveCamera, delta)
    else { b.by = null; b.presses = pointers.count; if (windable) b.standing = new StandingReel() }
    const goes = turns && session.reel === 'in'
    if (goes !== winding) setWinding(goes)
    const busy = rig.busy && flight === rig.active
    if (free === busy) setFree(!busy)
    if (loose === flight.held) setLoose(!flight.held)
    if (body.current) body.current.visible = !(rig.viewModel && flight === rig.active)
    if (panel.current) panel.current.visible = flight.held && rig.inVR
    t.since += delta
    if (flight.used || t.since < 0.5) return
    t.since = 0
    const aside = stepAside(rig, flight, transform.position)
    if (aside) setTransform({ ...transform, position: aside })
  })

  return (
    <InPlace rig={rig} at={() => placeAt((flight ?? peer!).tip.x)}>
    <Grabbable id={`kitelab-reel-${tag}`} transform={transform} onMove={onMove} sync={false} enabled={free} {...handlers}>
      <group ref={shift}><group ref={(it) => { node.current = it; if (flight) flight.reel = it }}>
        <group ref={body}>
          <ReelModel view={flight ?? peer!} />
          <group ref={panel} position={[0, 0.27, -0.1]} rotation={[-0.6, 0, 0]} scale={0.17}>
            <Suspense fallback={null}><StatusPanel rig={rig} withHints /></Suspense>
          </group>
        </group>
        <Suspense fallback={null}>{loose && !windable && <Label rig={rig} waiting={waiting} of={flight ?? peer!} owner={peer?.owner ?? null} />}</Suspense>
        {/* Generous invisible target, down to the ground: a VR controller held naturally
            points several degrees off to its side, and phones have no crosshair to aim. A plain
            click launches too, for anyone who has not found the grab control yet. */}
        <Interactable
          id={`kitelab-reel-launch-${tag}`} onInteract={windable ? wind : launch} enabled={flight !== null && (waiting || windable)}
          interactionText={windable ? (winding ? '巻くのを止める' : '糸を出す／止める　長押し：巻く') : '凧を揚げる'}
        >
          {/* Slimmer once the kite is up, so that the line beside it can be aimed at. */}
          <mesh position={[0, -0.4, 0]} scale={[windable || peer ? 0.5 : 1, 1, windable || peer ? 0.5 : 1]}>
            <capsuleGeometry args={[0.5, 0.9, 4, 12]} />
            <meshBasicMaterial visible={false} />
          </mesh>
        </Interactable>
      </group></group>
    </Grabbable>
    </InPlace>
  )
}

/** Tag below the reel naming the one button to press, upright and facing the player however the reel lies. */
function Label({ rig, waiting, of, owner }: { rig: Rig; waiting: boolean; of: { readonly maker: number }; owner: string | null }) {
  // Who put it out may become known, or be put right, only after it is there.
  const [whose, setWhose] = useState({ maker: of.maker, own: rig.maker }), { maker, own } = whose
  const { remoteUsers } = useUsers()
  // Named after whoever put it out, even while somebody else has it.
  const theirs = remoteUsers.find((u) => markOf(u.id) === maker) ?? remoteUsers.find((u) => u.id === owner)
  const title = maker !== own ? `${(theirs?.displayName ?? 'ほかの人').slice(0, 10)} のリール` : remoteUsers.length > 0 || owner !== null ? 'あなたのリール' : ''
  const { baseUrl } = useXRift()
  const [vr, setVr] = useState(rig.inVR), { guides } = useLook()
  const tag = useRef<Group>(null)
  const temp = useMemo(() => ({ q: new Quaternion(), turn: new Quaternion(), at: new Vector3(), eye: new Vector3() }), [])
  useFrame(({ camera }) => {
    if (rig.inVR !== vr) setVr(rig.inVR)
    if (of.maker !== maker || rig.maker !== own) setWhose({ maker: of.maker, own: rig.maker })
    if (!tag.current?.parent) return
    const { q, turn, at, eye } = temp
    tag.current.parent.getWorldPosition(at)
    camera.getWorldPosition(eye)
    turn.setFromAxisAngle(UP, Math.atan2(eye.x - at.x, eye.z - at.z))
    tag.current.quaternion.copy(tag.current.parent.getWorldQuaternion(q).invert().multiply(turn))
    tag.current.position.set(0, -0.24, 0).applyQuaternion(q.copy(tag.current.quaternion))
  })
  return (
    <group ref={tag}>
      <Steady>
      {guides && <mesh>
        <boxGeometry args={[0.4, 0.17, 0.015]} />
        <Surface color={COLORS.paper} kind="paper" glow={0.4} />
      </mesh>}
      {guides && <Text
        font={`${baseUrl}${FONT_PATH}`} fontSize={0.044} lineHeight={1.35} color={COLORS.ink}
        textAlign="center" anchorY="middle" position={[0, 0, 0.012]}
      >{`${CONTROL_WORDS[vr ? 'vr' : detectFlatDevice()].grab}で\n${owner !== null ? '引きつぐ' : waiting ? '持つと凧が揚がる' : 'リールを持つ'}`}</Text>}
      {title !== '' && <Text fontSize={0.036} color={COLORS.ink} outlineColor={COLORS.paper} outlineWidth="12%" anchorY="bottom" position={[0, 0.095, 0.012]}>{title}</Text>}
      </Steady>
    </group>
  )
}
