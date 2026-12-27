import { useFrame } from '@react-three/fiber'
import { Grabbable, type GrabbableProps, useInstanceState, useUsers, useViewpoint } from '@xrift/world-components'
import { type ReactNode, useCallback, useEffect, useMemo, useRef } from 'react'
import { type Group, Vector3 } from 'three'
import { TAP_SECONDS } from '@kitelab/kpe'
import { other } from '../platform/hands'
import type { HeldTool, Rig, ToolKind } from '../rig'

type Transform = GrabbableProps['transform']
interface Common {
  rig: Rig
  kind: ToolKind
  /** Where a new one waits. */
  home: Transform
  /** Pressed briefly; not called while a button of the world is aimed at. */
  onTap?: () => void
  /** Held down, once it is longer than a tap. */
  onHold?: (on: boolean, id: string) => void
}

/** Out of the box at one time, so that a field full of players cannot litter it without end. */
const MOST = 8
interface Taken { n: number; owner: string }
interface Stock { next: number; out: Taken[] }
const isStock = (v: unknown): v is Stock => {
  const s = v as Stock | null
  return typeof s === 'object' && s !== null && Number.isInteger(s.next) && Array.isArray(s.out) && s.out.length <= MOST * 2
    && s.out.every((o) => typeof o === 'object' && o !== null && Number.isInteger(o.n) && typeof o.owner === 'string')
}
const FRESH: Stock = { next: 0, out: [] }

/**
 * A supply of one thing: whoever takes one finds the next already lying there, so nobody has to
 * wait for their turn. All players see the same ones, in hands and wherever they were left.
 * Of a `single` thing there is only the one, and the next number is for when it is put back.
 * `recall` clears away those the player has taken and let go of.
 */
export function Supply({ name, single = false, children, ...tool }: Common & { name: string; /** There is just this one, for whoever takes it. */ single?: boolean; children: (id: string) => ReactNode }) {
  const { rig } = tool
  const [shared, setShared] = useInstanceState<Stock>(`kitelab-supply-${name}`, FRESH)
  const { localUser, remoteUsers } = useUsers()
  const stock = isStock(shared) ? shared : FRESH
  const me = localUser?.id ?? ''
  const idOf = useCallback((n: number) => `kitelab-${name}-${n}`, [name])
  const change = useCallback((next: (s: Stock) => Stock) => setShared((old) => next(isStock(old) ? old : FRESH)), [setShared])
  const take = useCallback((n: number) => change((s) => {
    if (s.out.some((o) => o.n === n)) return s
    const out = [...s.out, { n, owner: me }]
    // One too many: the one left lying longest goes.
    const spare = out.length > MOST ? out.findIndex((o) => o.n !== n && !rig.toolsHeld.has(idOf(o.n))) : -1
    return { next: Math.max(s.next, n + 1), out: out.filter((_, i) => i !== spare) }
  }), [change, idOf, me, rig])
  const here = useRef<string[]>([])
  here.current = remoteUsers.map((u) => u.id)
  const seen = useRef(rig.recall.count)
  useFrame(() => {
    if (rig.recall.count === seen.current) return
    seen.current = rig.recall.count
    if (rig.recall.reel) return
    const stays = (o: Taken) => rig.toolsHeld.has(idOf(o.n)) || here.current.includes(o.owner)
    if (!stock.out.every(stays)) change((s) => ({ ...s, out: s.out.filter(stays) }))
  })
  // Numbers are never used twice: the platform remembers where each one was left.
  const shown = stock.out.map((o) => o.n)
  if (!single || shown.length === 0) shown.push(stock.next)
  return shown.map((n) => (
    <Tool key={n} {...tool} id={idOf(n)} onTaken={() => take(n)}>{children(idOf(n))}</Tool>
  ))
}

/** Something to pick up besides the reel. Let go, it stays there. */
function Tool({ rig, kind, id, home, onTap, onHold, onTaken, children }: Common & { id: string; onTaken: () => void; children: ReactNode }) {
  const { getViewpoint } = useViewpoint()
  const body = useRef<Group>(null)
  const state = useMemo(() => ({ held: null as HeldTool | null, pressed: 0, holding: false, at: new Vector3() }), [])
  const calls = useRef({ onTap, onHold, onTaken })
  calls.current = { onTap, onHold, onTaken }
  const handlers = useMemo(() => {
    const stop = () => { if (state.holding) calls.current.onHold?.(false, id); state.holding = false; state.pressed = 0 }
    const letGo = () => {
      stop()
      const i = state.held ? rig.inHand.indexOf(state.held) : -1
      if (i >= 0) rig.inHand.splice(i, 1)
      state.held = null
    }
    return {
      onGrab: ({ isMine }: { isMine: boolean }) => {
        rig.toolsHeld.add(id)
        if (!isMine) return
        letGo()
        state.held = { id, kind, hand: rig.inHand[0] ? other(rig.inHand[0].hand) : 'right' }
        rig.inHand.push(state.held)
        calls.current.onTaken()
      },
      onRelease: ({ isMine }: { isMine: boolean }) => { rig.toolsHeld.delete(id); if (isMine) letGo() },
      onUseStart: ({ hand }: { hand: 'left' | 'right' }) => {
        if (rig.inVR && state.held) state.held.hand = hand
        const press = rig.aimed?.userData as { id?: string; onInteract?: (id: string) => void } | undefined
        if (press?.onInteract) press.onInteract(press.id ?? '')
        else state.pressed = 1e-6
      },
      onUseEnd: () => {
        const tap = state.pressed > 0 && !state.holding
        stop()
        if (tap) calls.current.onTap?.()
      },
    }
  }, [id, kind, rig, state])
  useEffect(() => () => {
    rig.toolsHeld.delete(id)
    const i = state.held ? rig.inHand.indexOf(state.held) : -1
    if (i >= 0) rig.inHand.splice(i, 1)
  }, [id, rig, state])
  useFrame((_, delta) => {
    const { held } = state
    if (state.pressed > 0) {
      // One long frame must not turn a tap into a hold.
      state.pressed += Math.min(delta, 0.1)
      if (!state.holding && state.pressed > TAP_SECONDS && calls.current.onHold) { state.holding = true; calls.current.onHold(true, id) }
    }
    if (!body.current) return
    // On a flat screen these are drawn in the view instead.
    body.current.visible = !(held && kind !== 'wheel' && !rig.inVR && getViewpoint() === 'first-person')
    if (held && rig.inVR) {
      body.current.getWorldPosition(state.at)
      const away = (side: 'left' | 'right') => (rig.hands[side].tracked ? rig.hands[side].position.distanceTo(state.at) : Infinity)
      if (away(other(held.hand)) + 0.05 < away(held.hand)) held.hand = other(held.hand)
    }
  })
  return (
    <Grabbable id={id} transform={home} {...handlers}>
      <group ref={body}>{children}</group>
    </Grabbable>
  )
}
