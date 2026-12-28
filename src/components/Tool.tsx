import { useFrame } from '@react-three/fiber'
import { Grabbable, type GrabbableProps, useInstanceState, useUsers, useViewpoint } from '@xrift/world-components'
import { type ReactNode, useCallback, useEffect, useMemo, useRef } from 'react'
import { Euler, type Group, Matrix4, type PerspectiveCamera, Quaternion, Vector3 } from 'three'
import { TAP_SECONDS } from '@kitelab/kpe'
import { other } from '../platform/hands'
import type { HeldTool, Rig, ToolKind } from '../rig'

type Transform = GrabbableProps['transform']
interface Common {
  rig: Rig
  kind: ToolKind
  /** Where a new one waits; how it lies there is said by `rest`, so that the platform gets it unturned. */
  home: Transform['position']
  rest?: Euler
  /** Pressed briefly; not called while a button of the world is aimed at. */
  onTap?: () => void
  /** Held down, once it is longer than a tap. */
  onHold?: (on: boolean, id: string) => void
}

const UP = new Vector3(0, 1, 0), ONE = new Vector3(1, 1, 1), HOLD = new Quaternion()
const isLie = (v: unknown): v is number[] => Array.isArray(v) && v.length === 7 && v.every((n) => Number.isFinite(n) && Math.abs(n) < 3) && Math.hypot(v[0], v[1], v[2], v[3]) > 0.5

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
    if (rig.recall.reel || rig.recall.keep) return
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
function Tool({ rig, kind, id, home, rest, onTap, onHold, onTaken, children }: Common & { id: string; onTaken: () => void; children: ReactNode }) {
  const { getViewpoint } = useViewpoint()
  const body = useRef<Group>(null)
  const state = useMemo(() => ({
    held: null as HeldTool | null, pressed: 0, holding: false, s: new Vector3(), m: new Matrix4(), here: new Matrix4(), q: new Quaternion(),
    /** Where it is seen, where the platform has it, and how it lies in the hand. */
    at: new Vector3(), turn: new Quaternion(), outAt: new Vector3(), outTurn: new Quaternion(), hold: new Quaternion(), keepAt: new Vector3(), keepTurn: new Quaternion(),
    mine: false, ours: false, frames: 0,
  }), [])
  const first = useMemo(() => { const q = new Quaternion().setFromEuler(rest ?? new Euler()); return [q.x, q.y, q.z, q.w, 0, 0, 0] }, [rest])
  const place = useMemo(() => ({ position: home, rotation: { x: 0, y: 0, z: 0 } }), [home])
  /** Turn and offset from where the platform has it, as whoever had it last holds it or has left it. */
  const [lie, setLie] = useInstanceState<number[]>(`${id}-lie`, first)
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
  /**
   * The platform puts our origin in the palm. What that means for how the thing lies in the hand is
   * settled here: a pinwheel stays turned as it was, everything else points where the hand does.
   * Let go, it stays exactly as it was last seen.
   */
  const pose = (eye: PerspectiveCamera, node: Group) => {
    const { s, m, here, q, at, turn, outAt, outTurn, hold, keepAt, keepTurn } = state, mine = state.held !== null, outer = node.parent!
    outer.updateWorldMatrix(true, false)
    outer.matrixWorld.decompose(outAt, outTurn, s)
    if (mine !== state.mine) { state.mine = mine; state.ours = true; state.frames = 0; keepAt.copy(at); keepTurn.copy(turn) }
    state.frames += 1
    const settled = state.frames >= 4
    const tell = () => {
      q.copy(outTurn).invert()
      hold.copy(q).multiply(turn)
      s.copy(at).sub(outAt).applyQuaternion(q)
      if (s.length() > 1.5) s.set(0, 0, 0)
      setLie([hold.x, hold.y, hold.z, hold.w, s.x, s.y, s.z])
      state.keepAt.copy(s)
      state.keepTurn.copy(hold)
    }
    if (mine) {
      at.copy(outAt); turn.copy(outTurn)
      if (rig.inVR && kind !== 'wheel') {
        const hand = rig.hands[state.held!.hand]
        if (hand.tracked) { at.copy(hand.position); turn.copy(hand.aim) }
      } else if (!rig.inVR && getViewpoint() === 'first-person') {
        // On a flat screen it turns with the player only. A pinwheel is carried low at the side, clear of the crosshair.
        eye.updateWorldMatrix(true, false)
        eye.getWorldQuaternion(q)
        if (kind === 'wheel') {
          const half = Math.tan(eye.fov * Math.PI / 360)
          at.set(half * Math.min(0.5, eye.aspect * 0.5), -half * 0.55 - 0.28, -0.95).applyQuaternion(q).add(s.setFromMatrixPosition(eye.matrixWorld))
        }
        s.set(0, 0, -1).applyQuaternion(q)
        turn.setFromAxisAngle(UP, Math.atan2(-s.x, -s.z))
      }
      if (kind === 'wheel') {
        if (state.frames === 4) hold.copy(turn).invert().multiply(keepTurn)
        if (settled) turn.multiply(hold)
        else turn.copy(keepTurn)
      }
      if (state.frames === 4) { HOLD.copy(hold); tell(); hold.copy(HOLD) }
    } else if (state.ours) {
      // The platform needs a moment to settle where it now is.
      if (!settled) { at.copy(keepAt); turn.copy(keepTurn) }
      else {
        if (state.frames === 4) tell()
        turn.copy(outTurn).multiply(keepTurn)
        at.copy(keepAt).applyQuaternion(outTurn).add(outAt)
      }
      if (state.frames > 60) state.ours = false
    } else {
      const l = isLie(lie) ? lie : first
      turn.copy(outTurn).multiply(q.set(l[0]!, l[1]!, l[2]!, l[3]!).normalize())
      at.set(l[4]!, l[5]!, l[6]!).applyQuaternion(outTurn).add(outAt)
    }
    m.copy(outer.matrixWorld).invert().multiply(here.compose(at, turn, ONE)).decompose(node.position, node.quaternion, s)
  }
  useFrame(({ camera }, delta) => {
    const { held } = state
    if (state.pressed > 0) {
      // One long frame must not turn a tap into a hold.
      state.pressed += Math.min(delta, 0.1)
      if (!state.holding && state.pressed > TAP_SECONDS && calls.current.onHold) { state.holding = true; calls.current.onHold(true, id) }
    }
    if (!body.current?.parent) return
    pose(camera as PerspectiveCamera, body.current)
    // On a flat screen these are drawn in the view instead.
    body.current.visible = !(held && kind !== 'wheel' && !rig.inVR && getViewpoint() === 'first-person')
    if (held && rig.inVR) {
      const away = (side: 'left' | 'right') => (rig.hands[side].tracked ? rig.hands[side].position.distanceTo(state.outAt) : Infinity)
      if (away(other(held.hand)) + 0.05 < away(held.hand)) held.hand = other(held.hand)
    }
  })
  return (
    <Grabbable id={id} transform={place} {...handlers}>
      <group ref={body}>{children}</group>
    </Grabbable>
  )
}
