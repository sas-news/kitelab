import { Text } from '@react-three/drei'
import { useFrame } from '@react-three/fiber'
import { Grabbable, Interactable, useXRift, type GrabbableProps } from '@xrift/world-components'
import { Suspense, useCallback, useMemo, useRef, useState } from 'react'
import { Euler, type Group, MathUtils, Quaternion, Vector3 } from 'three'
import { COLORS, FIELD_RADIUS, FONT_PATH } from '../constants'
import { CONTROL_WORDS, detectFlatDevice } from '../platform/device'
import { activate, type Flight, type Rig } from '../rig'
import { ReelModel } from './ReelModel'
import { StatusPanel } from './StatusPanel'

const UP = new Vector3(0, 1, 0)
type Transform = GrabbableProps['transform']

/**
 * The one thing the player picks up. Grab and use are XRift's own controls, so
 * the same object works with a mouse, a thumb or a VR controller. Let go, it stays
 * in the air exactly there, with the kite still flying.
 */
export function Reel({ rig, flight }: { rig: Rig; flight: Flight }) {
  const [transform, setTransform] = useState<Transform>(flight.place)
  const body = useRef<Group>(null)
  const panel = useRef<Group>(null)
  const { session } = flight
  const [waiting, setWaiting] = useState(session.assist)
  const [loose, setLoose] = useState(true)
  const [windable, setWindable] = useState(false)
  const [free, setFree] = useState(true)

  const back = useRef({ seen: rig.recall.count, settle: 0 })
  const onMove = useCallback((next: Transform) => {
    // On a flat screen the platform has it somewhere ahead; it was seen in the corner of the view.
    const seen = rig.inVR ? null : flight.hudPose
    const { x, y, z } = seen?.position ?? next.position
    const turn = seen ? new Euler().setFromQuaternion(seen.quaternion) : next.rotation
    const scale = Math.min(1, FIELD_RADIUS / Math.max(1, Math.hypot(x, z)))
    setTransform({
      position: { x: x * scale, y: MathUtils.clamp(y, 0.2, 6), z: z * scale }, rotation: { x: turn.x, y: turn.y, z: turn.z },
    })
  }, [flight, rig])
  // `enabled` only hides the prompt in the preview, so the rule is repeated here.
  const launch = useCallback(() => { if (session.assist && !flight.held) session.launch() }, [flight, session])
  // Each click: wind in, give line, stop. For anyone who cannot take the reel (tracked hands).
  const wind = useCallback(() => {
    if (flight.held) return
    if (session.reel === 'in') session.letOut(true)
    else session.windIn(session.reel === 'hold')
  }, [flight, session])
  const handlers = useMemo(() => ({
    onGrab: ({ isMine }: { isMine: boolean }) => {
      if (!isMine) return
      flight.held = true
      flight.spool = 0
      flight.hudPose = null
      activate(rig, flight)
      session.take()
    },
    onRelease: ({ isMine }: { isMine: boolean }) => {
      if (!isMine) return
      flight.held = false
      session.putDown()
    },
    onUseStart: ({ hand }: { hand: 'left' | 'right' }) => {
      if (rig.inVR) flight.hand = hand
      // XRift keeps clicks for the held object, so pass them on when a button is aimed at.
      const press = rig.aimed?.userData as { id?: string; onInteract?: (id: string) => void } | undefined
      if (press?.onInteract) press.onInteract(press.id ?? '')
      else session.press()
    },
    onUseEnd: () => session.release(),
  }), [flight, rig, session])

  useFrame(() => {
    const b = back.current
    if (rig.recall.count !== b.seen) {
      b.seen = rig.recall.count
      const to = rig.recall.reel ? (flight === rig.active ? { ...rig.recall.reel } : null) : flight.home.position
      if (!flight.held && to) {
        // Too far to drag the kite along: it starts afresh from there. So it does after a crash.
        const far = Math.hypot(flight.tip.x - to.x, flight.tip.z - to.z) > 5 || session.phase === 'fallen' || session.phase === 'lost'
        if (far && session.phase !== 'carried') b.settle = 4
        setTransform({ position: { x: to.x, y: to.y, z: to.z }, rotation: { x: 0, y: 0, z: 0 } })
      }
    }
    // The reel has to have got there before the kite is set out from it.
    if (b.settle > 0 && (b.settle -= 1) === 0) session.reset()
    const idle = session.phase === 'ready' && !flight.held && session.assist
    if (idle !== waiting) setWaiting(idle)
    const turns = session.phase === 'flying' && !flight.held
    if (turns !== windable) setWindable(turns)
    const busy = rig.busy && flight === rig.active
    if (free === busy) setFree(!busy)
    if (loose === flight.held) setLoose(!flight.held)
    if (body.current) body.current.visible = !(rig.viewModel && flight === rig.active)
    if (panel.current) panel.current.visible = flight.held && rig.inVR
  })

  const end = flight.slot > 0 ? `-${flight.slot + 1}` : ''
  return (
    <Grabbable id={`kitelab-reel${end}`} transform={transform} onMove={onMove} sync={false} enabled={free} {...handlers}>
      <group ref={(node) => { flight.reel = node }}>
        <group ref={body}>
          <ReelModel view={flight} />
          <group ref={panel} position={[0, 0.27, -0.1]} rotation={[-0.6, 0, 0]} scale={0.17}>
            <Suspense fallback={null}><StatusPanel rig={rig} withHints /></Suspense>
          </group>
        </group>
        <Suspense fallback={null}>{loose && !windable && <Label rig={rig} waiting={waiting} />}</Suspense>
        {/* Generous invisible target, down to the ground: a VR controller held naturally
            points several degrees off to its side, and phones have no crosshair to aim. A plain
            click launches too, for anyone who has not found the grab control yet. */}
        <Interactable
          id={`kitelab-reel-launch${end}`} onInteract={windable ? wind : launch} enabled={waiting || windable}
          interactionText={windable ? '糸を巻く→出す→止める' : '凧を揚げる'}
        >
          {/* Slimmer once the kite is up, so that the line beside it can be aimed at. */}
          <mesh position={[0, -0.4, 0]} scale={[windable ? 0.5 : 1, 1, windable ? 0.5 : 1]}>
            <capsuleGeometry args={[0.5, 0.9, 4, 12]} />
            <meshBasicMaterial transparent opacity={0} depthWrite={false} colorWrite={false} />
          </mesh>
        </Interactable>
      </group>
    </Grabbable>
  )
}

/** Tag below the reel naming the one button to press, upright and facing the player however the reel lies. */
function Label({ rig, waiting }: { rig: Rig; waiting: boolean }) {
  const { baseUrl } = useXRift()
  const [vr, setVr] = useState(rig.inVR)
  const tag = useRef<Group>(null)
  const temp = useMemo(() => ({ q: new Quaternion(), turn: new Quaternion(), at: new Vector3(), eye: new Vector3() }), [])
  useFrame(({ camera }) => {
    if (rig.inVR !== vr) setVr(rig.inVR)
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
      <mesh>
        <boxGeometry args={[0.4, 0.17, 0.015]} />
        <meshBasicMaterial color={COLORS.paper} />
      </mesh>
      <Text
        font={`${baseUrl}${FONT_PATH}`} fontSize={0.044} lineHeight={1.35} color={COLORS.ink}
        textAlign="center" anchorY="middle" position={[0, 0, 0.012]}
      >{`${CONTROL_WORDS[vr ? 'vr' : detectFlatDevice()].grab}で\n${waiting ? '持つと凧が揚がる' : 'リールを持つ'}`}</Text>
    </group>
  )
}
