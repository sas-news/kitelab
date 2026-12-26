import { Text } from '@react-three/drei'
import { useFrame } from '@react-three/fiber'
import { Grabbable, Interactable, useXRift, type GrabbableProps } from '@xrift/world-components'
import { Suspense, useCallback, useMemo, useRef, useState } from 'react'
import type { Group } from 'three'
import { COLORS, FIELD_RADIUS, FONT_PATH, REEL_POLE_HEIGHT } from '../constants'
import { CONTROL_WORDS, detectFlatDevice } from '../platform/device'
import type { Rig } from '../rig'
import { Pole } from './Others'
import { ReelModel } from './ReelModel'
import { StatusPanel } from './StatusPanel'

type Transform = GrabbableProps['transform']

/**
 * The one thing the player picks up. Grab and use are XRift's own controls, so
 * the same object works with a mouse, a thumb or a VR controller. When it is
 * put down it stands on its pole right there, with the kite still flying.
 */
export function Reel({ rig }: { rig: Rig }) {
  const [transform, setTransform] = useState<Transform>(() => ({
    position: { x: 0, y: REEL_POLE_HEIGHT, z: 0 }, rotation: { x: 0, y: 0, z: 0 },
  }))
  const body = useRef<Group>(null)
  const pole = useRef<Group>(null)
  const panel = useRef<Group>(null)
  const { session } = rig
  const [waiting, setWaiting] = useState(session.assist)
  const [loose, setLoose] = useState(true)
  const [windable, setWindable] = useState(false)
  const [free, setFree] = useState(true)

  const onMove = useCallback((next: { position: { x: number; z: number } }) => {
    const { x, z } = next.position
    const scale = Math.min(1, FIELD_RADIUS / Math.max(1, Math.hypot(x, z)))
    setTransform({
      position: { x: x * scale, y: REEL_POLE_HEIGHT, z: z * scale }, rotation: { x: 0, y: 0, z: 0 },
    })
  }, [])
  // `enabled` only hides the prompt in the preview, so the rule is repeated here.
  const launch = useCallback(() => { if (session.assist && !rig.held) session.launch() }, [rig, session])
  const wind = useCallback(() => { if (!rig.held) session.windIn(session.reel !== 'in') }, [rig, session])
  const handlers = useMemo(() => ({
    onGrab: ({ isMine }: { isMine: boolean }) => {
      if (!isMine) return
      rig.held = true
      rig.spool = 0
      session.take()
    },
    onRelease: ({ isMine }: { isMine: boolean }) => {
      if (!isMine) return
      rig.held = false
      session.putDown()
    },
    onUseStart: ({ hand }: { hand: 'left' | 'right' }) => {
      if (rig.inVR) rig.hand = hand
      // XRift keeps clicks for the held object, so pass them on when a button is aimed at.
      const press = rig.aimed?.userData as { id?: string; onInteract?: (id: string) => void } | undefined
      if (press?.onInteract) press.onInteract(press.id ?? '')
      else session.press()
    },
    onUseEnd: () => session.release(),
  }), [rig, session])

  useFrame(() => {
    const idle = session.phase === 'ready' && !rig.held && session.assist
    if (idle !== waiting) setWaiting(idle)
    const turns = session.phase === 'flying' && !rig.held
    if (turns !== windable) setWindable(turns)
    if (free === rig.busy) setFree(!rig.busy)
    if (loose === rig.held) setLoose(!rig.held)
    if (body.current) body.current.visible = !rig.viewModel
    if (pole.current) pole.current.visible = !rig.held
    if (panel.current) panel.current.visible = rig.held && rig.inVR
  })

  return (
    <Grabbable id="kitelab-reel" transform={transform} onMove={onMove} sync={false} enabled={free} {...handlers}>
      <group ref={(node) => { rig.reel = node }}>
        <group ref={body}>
          <ReelModel view={rig} />
          <group ref={pole}><Pole /></group>
          <group ref={panel} position={[0, 0.27, -0.1]} rotation={[-0.6, 0, 0]} scale={0.17}>
            <Suspense fallback={null}><StatusPanel rig={rig} withHints /></Suspense>
          </group>
        </group>
        <Suspense fallback={null}>{loose && <Label rig={rig} waiting={waiting} />}</Suspense>
        {/* Generous invisible target, down to the ground: a VR controller held naturally
            points several degrees off to its side, and phones have no crosshair to aim. A plain
            click launches too, for anyone who has not found the grab control yet. */}
        <Interactable
          id="kitelab-reel-launch" onInteract={windable ? wind : launch} enabled={waiting || windable}
          interactionText={windable ? '糸を巻く／止める' : '凧を揚げる'}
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

/** Tag on the pole naming the one button to press; readable without finding the sign board. */
function Label({ rig, waiting }: { rig: Rig; waiting: boolean }) {
  const { baseUrl } = useXRift()
  const [vr, setVr] = useState(rig.inVR)
  useFrame(() => { if (rig.inVR !== vr) setVr(rig.inVR) })
  return (
    <group position={[0, -0.21, 0.05]}>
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
