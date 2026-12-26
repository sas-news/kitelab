import { useFrame } from '@react-three/fiber'
import { Grabbable, type GrabbableProps, useViewpoint } from '@xrift/world-components'
import { type ReactNode, useCallback, useMemo, useRef, useState } from 'react'
import { type Group, MathUtils, Vector3 } from 'three'
import { TAP_SECONDS } from '@kitelab/kpe'
import { other } from '../platform/hands'
import type { Rig } from '../rig'

type Transform = GrabbableProps['transform']
interface Props {
  rig: Rig
  tool: NonNullable<Rig['tool']>
  home: Transform
  /** Pressed briefly; `null` while a button of the world is aimed at. */
  onTap: () => void
  /** Held down, once it is longer than a tap. */
  onHold?: (on: boolean) => void
  children: ReactNode
}

/** Something to pick up besides the reel. Let go, it stays there; `recall` brings it home. */
export function Tool({ rig, tool, home, onTap, onHold, children }: Props) {
  const [transform, setTransform] = useState<Transform>(home)
  const { getViewpoint } = useViewpoint()
  const body = useRef<Group>(null)
  const state = useMemo(() => ({ seen: rig.recall.count, pressed: 0, holding: false, at: new Vector3() }), [rig])
  const onMove = useCallback((next: Transform) => {
    const { x, y, z } = next.position
    setTransform({ position: { x, y: MathUtils.clamp(y, 0.15, 5), z }, rotation: { ...next.rotation } })
  }, [])
  const handlers = useMemo(() => {
    const stop = () => { if (state.holding) onHold?.(false); state.holding = false; state.pressed = 0 }
    return {
      onGrab: ({ isMine }: { isMine: boolean }) => { if (isMine) rig.tool = tool },
      onRelease: ({ isMine }: { isMine: boolean }) => { if (isMine) { stop(); if (rig.tool === tool) rig.tool = null } },
      onUseStart: ({ hand }: { hand: 'left' | 'right' }) => {
        if (rig.inVR) rig.toolHand = hand
        const press = rig.aimed?.userData as { id?: string; onInteract?: (id: string) => void } | undefined
        if (press?.onInteract) press.onInteract(press.id ?? '')
        else state.pressed = 1e-6
      },
      onUseEnd: () => {
        const tap = state.pressed > 0 && !state.holding
        stop()
        if (tap) onTap()
      },
    }
  }, [onHold, onTap, rig, state, tool])
  useFrame((_, delta) => {
    const mine = rig.tool === tool
    if (rig.recall.count !== state.seen) {
      state.seen = rig.recall.count
      if (!rig.recall.reel && !mine) setTransform({ position: { ...home.position }, rotation: { ...home.rotation } })
    }
    if (state.pressed > 0) {
      // One long frame must not turn a tap into a hold.
      state.pressed += Math.min(delta, 0.1)
      if (!state.holding && state.pressed > TAP_SECONDS && onHold) { state.holding = true; onHold(true) }
    }
    if (body.current) {
      // On a flat screen it is drawn in the view instead.
      body.current.visible = !(mine && !rig.inVR && getViewpoint() === 'first-person')
      if (mine && rig.inVR) {
        body.current.getWorldPosition(state.at)
        const away = (side: 'left' | 'right') => (rig.hands[side].tracked ? rig.hands[side].position.distanceTo(state.at) : Infinity)
        if (away(other(rig.toolHand)) + 0.05 < away(rig.toolHand)) rig.toolHand = other(rig.toolHand)
      }
    }
  })
  return (
    <Grabbable id={`kitelab-${tool}`} sync={false} transform={transform} onMove={onMove} {...handlers}>
      <group ref={body}>{children}</group>
    </Grabbable>
  )
}
