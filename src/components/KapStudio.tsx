import type { CameraMount, Contact } from '@kitelab/kpe'
import { RoundedBox, Text, useFBO } from '@react-three/drei'
import { useFrame, useThree } from '@react-three/fiber'
import { Interactable, LAYERS, useInstanceEvent, useInstanceState, useUsers, useXRift } from '@xrift/world-components'
import { type ReactNode, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  Euler, type Group, HalfFloatType, MathUtils, Matrix4, type Mesh, type MeshBasicMaterial, PerspectiveCamera, Quaternion, type Texture, Vector3, type WebGLRenderTarget,
} from 'three'
import { COLORS, FONT_PATH } from '../constants'
import { type Aim, AIM_MODES, type AimMode, type AimOrder, isAimOrder, type Kap } from '../kap'
import { useLook } from '../graphics'
import { detectFlatDevice } from '../platform/device'
import { developPhoto, keepPhoto } from '../platform/photo'
import { forEyesOnly, renderView } from '../platform/view'
import { ZoomInput } from '../platform/zoom'
import { onTable, STUDIO, TABLE } from '../lobby'
import { PLACE_LIST } from '../places'
import type { Rig } from '../rig'
import { BoardSlider } from './BoardSlider'
import { glassesUp } from './Glasses'
import { InPlace } from './InPlace'
import { BoardButton, BoardRow } from './SignBoard'
import { Steady } from './Steady'
import { Surface } from './Surface'
import { Supply } from './Tool'

const GREY = '#59656d', DARK = '#22313a'
/** Ground for what is done to the camera in the picture. */
const ITS = '#e4d5ea'
/** From here the monitor can be made out at all. */
const WATCHED = 9
const PRINTS = 3
/** Metres; no less than the nearest that the lens can see. */
const LOWEST = 0.3
const touch: Contact = { depth: 0, nx: 0, ny: 0, nz: 0 }
/** Upright in its stand on the table, with its picture to whoever comes up. */
const HOME = { ...onTable(0.16, 0.02), y: 0.842 }, REST = new Euler(-0.2, TABLE.turn, 0, 'YXZ')
const MODE_LABELS: Readonly<Record<AimMode, string>> = { follow: '人を追う', free: 'そのまま' }
/** Times nearer than the widest angle across the picture, 60°. */
const ZOOM = { label: 'ズーム', range: [1, 4] as const, step: 0.1, show: (v: number) => `${v.toFixed(1)}倍` }
const WIDEST = Math.tan(MathUtils.degToRad(30))
const fovAt = (zoom: number) => MathUtils.radToDeg(2 * Math.atan(WIDEST / zoom))
const zoomOf = (fov: number) => Math.round(WIDEST / Math.tan(MathUtils.degToRad(fov / 2)) * 10) / 10
/** Two taps within this many seconds go on to the next camera, where there is more than one. */
const TWICE = 0.35
const after = <T,>(list: readonly T[], now: T): T => list[(list.indexOf(now) + 1) % list.length]!

interface Subject { tag: number; kap: Kap; own: boolean; mode: AimMode; fov: number; owner: string; /** Which of its owner's kites it hangs from, and of how many. */ nth: number; of: number; steered: boolean }
interface Shown { on: boolean; count: number; mode: AimMode; zoom: number; whom: string; owner: string; nth: number; of: number; busy: boolean }
const NOTHING: Shown = { on: false, count: 0, mode: 'follow', zoom: 1, whom: '', owner: '', nth: 1, of: 1, busy: false }
/** How near the eyes the transmitter fills the view, in VR. */
const NEAR_EYES = 0.3
/** From here one can look at the transmitter in somebody else's hand. */
const BESIDE = 3.5

/**
 * Kite aerial photography from the ground: a board with the live picture and a few buttons, and
 * a transmitter to take in the hand. What the camera does by itself is chosen on the board; only
 * while the transmitter's button is held down does it look where the holder does. Either works
 * the player's own camera or, when several are up, anybody's: flying and photographing can be
 * two people's work. The board shows everybody the same camera, so that they can talk about it;
 * a transmitter in the hand can be turned to another. Whoever steers one has it to themselves
 * until they let go.
 */
export function KapStudio({ rig, camera: mount }: { rig: Rig; camera: CameraMount }) {
  const { baseUrl } = useXRift()
  const { localUser, remoteUsers } = useUsers()
  const font = `${baseUrl}${FONT_PATH}`
  // Large enough for the whole screen, where the device can do it.
  const [wide, high] = useMemo(() => (detectFlatDevice() === 'desktop' ? [1280, 720] as const : [896, 504] as const), [])
  const live = useFBO(wide, high, { samples: 4, depthBuffer: true, type: HalfFloatType })
  /** For a transmitter that shows another camera than the board does. */
  const apart = useFBO(wide, high, { samples: 4, depthBuffer: true, type: HalfFloatType })
  const first = useFBO(wide, high, { samples: 4, depthBuffer: true, type: HalfFloatType })
  const second = useFBO(wide, high, { samples: 4, depthBuffer: true, type: HalfFloatType })
  const third = useFBO(wide, high, { samples: 4, depthBuffer: true, type: HalfFloatType })
  const rolls = useMemo<WebGLRenderTarget[]>(() => [first, second, third], [first, second, third])
  const [shots, setShots] = useState(0)
  const [shown, setShown] = useState(NOTHING), [inHand, setInHand] = useState<Shown & { apart: boolean; held: boolean }>({ ...NOTHING, apart: false, held: false })
  /** The camera on the board, by its tag: one for all who are here. */
  const [screen, setScreen] = useInstanceState<number | null>('kitelab-screen', null)
  const { graphics, guides } = useLook(), real = graphics === 'real'
  const { gl: painter } = useThree()
  /** How the last picture that was to be kept has fared. */
  const [kept, setKept] = useState<'' | 'done' | 'failed'>('')
  const station = useRef<Group>(null), hud = useRef<Group>(null)
  const nearer = useMemo(() => new ZoomInput(), [])
  useEffect(() => () => nearer.listen(false), [nearer])
  const senders = useMemo(() => new Map<string, Group>(), [])
  const state = useMemo(() => ({
    lens: createLens(), m: new Matrix4(), p: new Vector3(), q: new Quaternion(), s: new Vector3(), euler: new Euler(0, 0, 0, 'YXZ'), m2: new Vector3(), told: '',
    slow: 0.016, whole: false,
    choice: null as number | null, frame: 0, turn: 0, shoot: null as 'board' | 'hand' | null, taken: 0, /** Whether each picture was taken in the better graphics. */ mapped: [false, false, false], rolls, steering: '', sent: 0, /** Times nearer that is still to be told, and how long ago it was told last. */ near: 1, told2: 0, tapped: -1, idle: 9,
    /** What has last been asked of somebody else's camera. */
    wish: null as (Omit<AimOrder, 'to' | 'steer'> & { tag: number }) | null,
  }), [rolls])
  useEffect(() => { rig.film = state; return () => { rig.film = null } }, [rig, state])

  const emit = useInstanceEvent<unknown>('kitelab-camera', ({ payload, senderId }) => {
    if (!isAimOrder(payload)) return
    const flight = rig.flights.find((f) => f.tag === payload.to)
    if (!payload.steer) flight?.kap.set(payload.mode, payload.fov, payload.whom)
    else flight?.kap.steer(payload.pan, payload.tilt, senderId ?? '?')
  })

  /** Every camera on a line, always in the same order: the player's own first, then the others' by owner. */
  const subjects = useCallback((): Subject[] => {
    const peers = [...rig.peers.values()].filter((p) => p.design.camera !== 'none').sort((a, b) => (a.owner === b.owner ? a.tag - b.tag : a.owner < b.owner ? -1 : 1))
    return [
      ...rig.flights.flatMap((f, i, { length }) => (f.design.camera === 'none' ? []
        : [{ tag: f.tag, kap: f.kap, own: true, mode: f.kap.goal.mode, fov: f.kap.goal.fov, owner: '', nth: i + 1, of: length, steered: f.kap.steering }])),
      // By the numbers their owners give them, so that all speak of the same one.
      ...peers.map((p) => ({ tag: p.tag, kap: p.kap, own: false, mode: p.mode, fov: p.kap.fov, owner: p.owner, nth: p.nth, of: p.of, steered: p.steered })),
    ]
  }, [rig])
  /** Which camera each transmitter shows its holder, so that others who look at it see the same. */
  const [casts, setCasts] = useInstanceState<Record<string, number>>('kitelab-senders', {})
  /** The camera on the board: the same for everybody, also while nobody has chosen one. */
  const onBoard = useCallback((): Subject | null => {
    const all = subjects().sort((a, b) => a.tag - b.tag)
    return all.find((s) => s.tag === screen) ?? all.find((s) => s.kap.out) ?? all[0] ?? null
  }, [screen, subjects])
  /** The camera of the transmitter in the hand: the one chosen, for as long as it is there; else the player's own, else one that is in the air. */
  const subject = useCallback((): Subject | null => {
    const all = subjects()
    const chosen = all.find((s) => s.tag === state.choice)
    if (chosen) return chosen
    state.choice = null
    return all.find((s) => s.tag === rig.chosen.tag) ?? all.find((s) => s.own) ?? onBoard()
  }, [onBoard, rig, state, subjects])
  const next = useCallback(() => {
    const tags = subjects().map((s) => s.tag), it = subject()
    if (it) state.choice = after(tags, it.tag)
  }, [state, subject, subjects])

  const order = useCallback((it: Subject, change: Partial<Aim>, steer = false) => {
    if (it.own) {
      const { mode, fov, whom } = { ...it.kap.goal, ...change }
      if (steer) it.kap.steer(change.pan!, change.tilt!, '', true)
      else it.kap.set(mode, fov, whom)
      return
    }
    const wish = state.wish?.tag === it.tag ? state.wish : { tag: it.tag, pan: it.kap.pan, tilt: it.kap.tilt, fov: it.fov, mode: it.mode }
    state.wish = { ...wish, ...change }
    const { pan, tilt, fov, mode, whom } = state.wish
    emit({ to: it.tag, pan, tilt, fov, mode, steer, ...(whom === undefined ? {} : { whom }) } satisfies AimOrder)
  }, [emit, state])

  const shoot = useCallback(() => { state.shoot = 'hand' }, [state])
  const tap = useCallback(() => {
    if (subjects().length < 2) shoot()
    else if (state.tapped >= 0) { state.tapped = -1; next() }
    else state.tapped = 0
  }, [next, shoot, state, subjects])
  const hold = useCallback((down: boolean, id: string) => { state.steering = down ? id : ''; state.sent = 1 }, [state])
  const people = useRef<string[]>([])
  people.current = [localUser?.id ?? '', ...remoteUsers.map((u) => u.id)]
  const press = useCallback((name: string) => {
    const id = name.replace('kitelab-kap-', '')
    if (id === 'shoot') { state.shoot = 'board'; return }
    if (id === 'cast') { const mine = subject(); if (mine) setScreen(mine.tag); return }
    const it = onBoard()
    if (!it) return
    const wish = !it.own && state.wish?.tag === it.tag ? state.wish : { mode: it.mode, fov: it.fov, whom: it.own ? it.kap.goal.whom : '' }
    if (id === 'whose') setScreen(after(subjects().map((s) => s.tag).sort((a, b) => a - b), it.tag))
    else if (id === 'mode') order(it, { mode: after(AIM_MODES, wish.mode) })
    else if (id === 'whom') order(it, { mode: 'follow', whom: after(people.current, wish.whom || it.owner || people.current[0]!) })
  }, [onBoard, order, rig, setScreen, state, subject, subjects])
  // What has just been hung up, at the workshop, is what one wants to see.
  const had = useRef(new Map([[rig.chosen.tag, mount]]))
  useEffect(() => {
    const { tag, maker } = rig.chosen, was = had.current.get(tag), fresh = mount !== 'none' && (was === 'none' || (was === undefined && maker === rig.maker))
    had.current.set(tag, mount)
    if (!fresh) return
    state.choice = tag
    // But not at the cost of a picture of somebody else's that all are looking at.
    if (onBoard()?.own !== false) setScreen(tag)
  })
  const zoomTo = useCallback((zoom: number) => { const it = onBoard(); if (it) order(it, { fov: fovAt(zoom) }) }, [onBoard, order])

  /** One of the prints, `back` before the last, goes to the player's device. */
  const keep = useCallback((id: string) => {
    const n = state.taken - 1 - Number(id.slice(-1))
    if (n < 0) return
    const now = new Date(), two = (v: number) => String(v).padStart(2, '0')
    const name = `kitelab-${now.getFullYear()}${two(now.getMonth() + 1)}${two(now.getDate())}-${two(now.getHours())}${two(now.getMinutes())}${two(now.getSeconds())}.jpg`
    developPhoto(painter, rolls[n % PRINTS]!, state.mapped[n % PRINTS]!).then((picture) => keepPhoto(picture, name, !rig.inVR && detectFlatDevice() === 'mobile'))
      .then(() => setKept('done'), (error: unknown) => { console.error('KiteLab: photograph not saved', error); setKept('failed') })
  }, [painter, rig, rolls, state])
  useEffect(() => {
    if (kept === '') return undefined
    const timer = setTimeout(() => setKept(''), 4000)
    return () => clearTimeout(timer)
  }, [kept])

  useEffect(() => forEyesOnly(hud.current), [])
  useFrame(({ camera, gl, scene }, delta) => {
    if (!rig.root || !station.current) return
    const { lens, m, m2, p, q, s, euler } = state
    const eye = camera as PerspectiveCamera, held = rig.inHand.some((t) => t.kind === 'camera'), board = onBoard()
    eye.updateWorldMatrix(true, false)
    let it = board, beside = false
    if (held) {
      it = subject()
      const mine = rig.inHand.find((t) => t.kind === 'camera')!.id
      if (it && casts?.[mine] !== it.tag && state.told !== `${mine} ${it.tag}`) { state.told = `${mine} ${it.tag}`; const { tag } = it; setCasts((old) => ({ ...old, [mine]: tag })) }
    } else {
      state.told = ''
      // "Have a look at this": what the holder sees is on their transmitter for whoever stands by and looks.
      let least = BESIDE
      eye.getWorldPosition(p)
      for (const [id, node] of senders) {
        if (!rig.toolsHeld.has(id)) continue
        const far = node.getWorldPosition(s).sub(p).length(), theirs = far < least && s.dot(eye.getWorldDirection(m2)) > far * 0.7 ? subjects().find((o) => o.tag === casts?.[id]) : undefined
        if (theirs) { least = far; it = theirs; beside = true }
      }
    }
    // What is on the transmitter from here on, settled for this frame.
    const at = it, working = at !== null && at.kap.out
    state.idle = state.steering === '' ? state.idle + delta : 0
    const count = subjects().length, other = at?.tag !== board?.tag
    rig.cameras = count
    const about = (of: Subject | null): Shown => {
      const wish = of && !of.own && state.wish?.tag === of.tag ? state.wish : null
      return {
        on: of !== null && of.kap.out, count, mode: wish?.mode ?? of?.mode ?? 'follow', zoom: zoomOf(wish?.fov ?? of?.fov ?? 60),
        owner: of?.owner ?? '', nth: of?.nth ?? 1, of: of?.of ?? 1, busy: Boolean(of?.steered) && (state.idle > 1.5 || of?.tag !== at?.tag),
        whom: (of?.own ? of.kap.goal.whom : wish?.whom) || (of?.owner ?? ''),
      }
    }
    const differs = <T extends object>(a: T, b: T) => (Object.keys(a) as (keyof T)[]).some((k) => a[k] !== b[k])
    for (const { kap, tag } of [...rig.flights, ...rig.peers.values()]) kap.live = tag === board?.tag && count > 1
    const now = about(board), hand = { ...about(at), apart: other, held }
    if (differs(now, shown)) setShown(now)
    if (differs(hand, inHand)) setInHand(hand)

    // A photograph waits to see whether a second tap makes it something else.
    if (state.tapped >= 0 && (state.tapped += Math.min(delta, 0.1)) > TWICE) { state.tapped = -1; shoot() }
    state.sent += delta
    // From the hand: wheel, two fingers or the right stick, whatever else is being done with it.
    nearer.listen(held && !rig.inVR)
    state.near *= held && !glassesUp.on ? nearer.take(delta, rig.inVR ? rig.hands.right.stick : undefined) : 1
    if (Math.abs(Math.log(state.near)) > 0.004 && at && (at.own || state.told2 > 0.12)) {
      const fov = at.own ? at.kap.goal.fov : state.wish?.tag === at.tag ? state.wish.fov : at.fov, now = WIDEST / Math.tan(MathUtils.degToRad(fov / 2))
      order(at, { fov: fovAt(MathUtils.clamp(now * state.near, ZOOM.range[0], ZOOM.range[1])) })
      state.near = 1; state.told2 = 0
    }
    state.told2 += delta
    // Held up to the eyes, the transmitter's picture is all one sees, and the camera turns with the head.
    let worn = false
    if (rig.inVR && held) {
      eye.matrixWorld.decompose(p, q, s)
      for (const t of rig.inHand) if (t.kind === 'camera' && (senders.get(t.id)?.getWorldPosition(s).distanceTo(p) ?? 9) < NEAR_EYES) worn = true
      if (worn && working && (at.own || state.sent > 0.12)) { state.sent = 0; euler.setFromQuaternion(q); order(at, { pan: euler.y, tilt: euler.x, mode: 'free' }, true) }
    }
    const sender = worn ? undefined : senders.get(state.steering)
    if (sender && working && (at.own || state.sent > 0.12)) {
      // The camera looks where its operator does: along the view, or along the transmitter in VR.
      state.sent = 0
      if (rig.inVR) sender.getWorldQuaternion(q)
      else eye.matrixWorld.decompose(p, q, s)
      euler.setFromQuaternion(q)
      order(at, { pan: euler.y, tilt: euler.x, mode: 'free' }, true)
    }

    const show = held && (!rig.inVR || worn)
    state.whole = show && (worn || state.steering !== '')
    if (hud.current) {
      hud.current.visible = show
      if (show) {
        hud.current.matrix.copy(m.copy(rig.root.matrixWorld).invert()).multiply(eye.matrixWorld)
        hud.current.matrixWorldNeedsUpdate = true
        const halfH = Math.tan(MathUtils.degToRad(eye.fov / 2)), halfW = halfH * eye.aspect, wide = eye.aspect > 1
        const half = rig.inVR ? 0.95 : state.whole ? Math.max(halfW, halfH * 16 / 9) : wide ? Math.min(halfW * 0.38, halfH * 0.66) : halfW * 0.92
        const screen = hud.current.children[0]!
        screen.position.set(0, state.whole ? 0 : wide ? -halfH * 0.24 : -halfH * 0.12, -1)
        // Words keep clear of the edges, however much of the picture is cut off.
        const words = screen.children[screen.children.length - 1]!
        words.scale.setScalar(state.whole && !rig.inVR ? Math.min(1, halfW * 0.96 / half, halfH * 0.96 / (half * 9 / 16)) : 1)
        screen.scale.setScalar(half * 2)
      }
    }

    state.frame += 1
    // A device short of breath gets the picture less often, not everything else.
    state.slow += (Math.min(delta, 0.3) - state.slow) * 0.05
    const rate = Math.min(held ? 5 : 16, Math.ceil((held ? 2 : 5) * Math.max(1, state.slow * 50)))
    // Nobody needs a picture on a board that is far off or behind them.
    station.current.getWorldPosition(s).sub(eye.getWorldPosition(p))
    const watched = s.length() < WATCHED && s.normalize().dot(eye.getWorldDirection(p)) > 0.1
    const draw = (of: Subject, target: WebGLRenderTarget) => {
      lens.position.copy(of.kap.position)
      // Lying on the ground it would look right through it.
      const { x, z } = lens.position
      lens.position.y = Math.max(LOWEST + Math.max(...[[0, 0], [2, 0], [-2, 0], [0, 2], [0, -2]].map(([a, b]) => rig.wind.ground?.(x + a!, z + b!) ?? 0)), lens.position.y)
      // Close to something it has to see closer; from high up, what is far stays the steadier for it.
      lens.near = of.kap.position.y - (rig.wind.ground?.(x, z) ?? 0) < 2 || rig.wind.solid?.(of.kap.position.x, of.kap.position.y - 1, of.kap.position.z, touch) ? 0.08 : 0.25
      lens.quaternion.copy(of.kap.quaternion)
      lens.position.applyMatrix4(rig.root!.matrixWorld)
      lens.quaternion.premultiply(rig.root!.getWorldQuaternion(q))
      // Its angle is given across the picture, as for a real lens; three wants it upright.
      lens.fov = MathUtils.radToDeg(2 * Math.atan(Math.tan(MathUtils.degToRad(of.kap.fov) / 2) * 9 / 16))
      lens.updateProjectionMatrix()
      lens.updateMatrixWorld()
      renderView(gl, scene, lens, target)
    }
    if (state.shoot) {
      const of = state.shoot === 'hand' ? at : board
      state.shoot = null
      if (of?.kap.out) {
        draw(of, rolls[state.taken % PRINTS]!)
        state.mapped[state.taken % PRINTS] = real
        state.taken += 1
        rig.shotFrom = of.kap.position.y
        rig.shots += 1
        setShots(state.taken)
      }
    }
    if (state.frame % rate !== 0) return
    // Two different pictures take turns: they cost no more than one, and each comes half as often.
    const due: [Subject, WebGLRenderTarget][] = []
    const close = held || beside
    if (close && working) due.push([at, other ? apart : live])
    if (watched && board?.kap.out && (other || !close)) due.push([board, live])
    if (due.length > 0) draw(...due[(state.turn += 1) % due.length]!)
  })

  const { on, count, mode, zoom, whom, busy } = shown
  const button = (id: string, label: string, hint: string, color: string, at: [number, number], size: [number, number]) => (
    <BoardButton key={id} id={`kitelab-kap-${id}`} label={label} hint={hint} color={color} at={at} size={size} onPress={press} />
  )
  const row = (id: string, label: string, value: string, at: [number, number], width: number, plain = false) => (
    <BoardRow key={id} id={`kitelab-kap-${id}`} label={label} value={value} at={at} width={width} onPress={press} plainFont={plain} />
  )
  const text = (value: string, size: number, x: number, y: number, color: string = COLORS.ink) => (
    <Text font={font} fontSize={size} color={color} position={[x, y, 0.012]} anchorY="middle" textAlign="center" lineHeight={1.4}>{value}</Text>
  )
  const name = whom === '' || whom === localUser?.id ? 'じぶん' : remoteUsers.find((u) => u.id === whom)?.displayName ?? '揚げている人'
  const crowd = remoteUsers.length > 0
  // A long name must not push the number off the board.
  const title = (it: Shown) => (it.owner === '' ? 'じぶん' : remoteUsers.find((u) => u.id === it.owner)?.displayName ?? 'ほかの人').slice(0, it.of > 1 ? 5 : 9) + (it.of > 1 ? ` ${it.nth}つめ` : '')
  const holding = inHand.held && inHand.apart && inHand.on
  const whose = title(shown), film = inHand.apart ? apart : live
  return (
    <>
      <group ref={station} position={[STUDIO.at[0] + rig.place.x, 0, STUDIO.at[2]]} rotation={[0, STUDIO.turn, 0]} scale={STUDIO.size}>
        {[-0.9, 0.9].map((x) => (
          <mesh key={x} position={[x, 1.05, -0.08]}><cylinderGeometry args={[0.03, 0.035, 2.1, 8]} /><Surface color="#7a5232" kind="wood" /></mesh>
        ))}
        <mesh position={[0, 1.42, -0.02]}><boxGeometry args={[1.92, 1.52, 0.04]} /><Surface color={COLORS.paper} kind="paper" glow={0.25} /></mesh>
        <Steady>
        {text('凧から写真をとる', 0.08, 0, 2.105, COLORS.red)}
        {count > 0
          ? row('whose', count > 1 ? '映っているカメラ（押すと次へ）' : '映っているカメラ', whose, [0, 1.995], 1.8, true)
          : text('「凧をつくる」の「カメラ」で、糸につける', 0.044, 0, 1.995, GREY)}
        <Screen texture={live.texture} on={on} at={[-0.2, 1.585]} width={1.24} />
        {!on && text(count === 0 ? 'まだカメラがありません' : '凧が揚がると映ります', 0.048, -0.2, 1.585, '#fdf8ec')}
        {Array.from({ length: PRINTS }, (_, i) => {
          const n = shots - 1 - i
          return (
            <Interactable key={i} id={`kitelab-print-${i}`} onInteract={keep} interactionText="この写真を保存" enabled={n >= 0}>
              <Screen texture={rolls[((n % PRINTS) + PRINTS) % PRINTS]!.texture} on={n >= 0} at={[0.685, 1.832 - i * 0.215]} width={0.33} />
            </Interactable>
          )
        })}
        {(kept !== '' || (guides && shots > 0)) && text(kept === 'done' ? '保存しました' : kept === 'failed' ? '保存できませんでした' : '写真を押すと保存\nうしろの掲示板に張れます', 0.026, 0.685, 1.262, kept === 'failed' ? COLORS.red : GREY)}
        {/* All in this field is done to the camera in the picture, whoever it belongs to. */}
        <mesh position={[0, 1.005, 0.002]}><planeGeometry args={[1.84, 0.4]} /><Surface color={ITS} kind="paper" glow={0.3} /></mesh>
        {text('上に映っているカメラを動かす（だれのカメラでも）', 0.04, 0, 1.17, '#6d2f60')}
        {/* Somebody else's camera answers late: the slider goes by the hand meanwhile. */}
        <BoardSlider rig={rig} id="kitelab-kap-zoom" slide={ZOOM} value={zoom} at={[-0.46, 1.075]} width={0.86} onChange={zoomTo} />
        {row('mode', '向き', MODE_LABELS[mode], [-0.46, 0.96], 0.86)}
        {crowd && mode === 'follow' && row('whom', '追う人', name, [-0.46, 0.863], 0.86, true)}
        {button('shoot', '写真をとる', 'シャッターを切る', COLORS.red, [0.46, 1.045], [0.84, 0.16])}
        {busy && text('ほかの人が操作中', 0.044, 0.46, 0.9, COLORS.red)}
        {!busy && holding && button('cast', '送信機の映像をここに映す', '全員に見せる', '#8a3b7a', [0.46, 0.895], [0.84, 0.1])}
        {guides && text('手前の送信機でも動かせます', 0.038, -0.5, 0.735, GREY)}
        </Steady>
      </group>
      <group ref={hud} matrixAutoUpdate={false} visible={false}>
        <group>
          <mesh renderOrder={994}><planeGeometry args={[1.03, 0.6]} /><meshBasicMaterial color={DARK} {...FLAT} /></mesh>
          <mesh renderOrder={995}><planeGeometry args={[1, 0.5625]} />{inHand.on ? <meshBasicMaterial key={`on${real}`} map={film.texture} {...FLAT} toneMapped={real} /> : <meshBasicMaterial key="off" color="#39464f" {...FLAT} />}</mesh>
          <group>
            {!inHand.on && <Text font={font} fontSize={0.05} color="#fdf8ec" renderOrder={998} material-depthTest={false} material-fog={false}>カメラはまだ揚がっていません</Text>}
            {count > 1 && <Suspense fallback={null}><Text fontSize={0.04} color="#fdf8ec" outlineColor={DARK} outlineWidth="8%" anchorX="left" anchorY="top" position={[-0.48, 0.265, 0]} renderOrder={998} material-depthTest={false} material-fog={false}>{title(inHand)}</Text></Suspense>}
            {inHand.on && <Text font={font} fontSize={0.04} color="#fdf8ec" outlineColor={DARK} outlineWidth="8%" anchorX="right" anchorY="top" position={[0.48, 0.265, 0]} renderOrder={998} material-depthTest={false} material-fog={false}>{ZOOM.show(inHand.zoom)}</Text>}
          </group>
        </group>
      </group>
      {PLACE_LIST.map(({ id: place, x }) => <Supply key={place} name={place === 'field' ? 'camera' : `camera-${place}`} rig={rig} kind="camera" home={{ ...HOME, x: HOME.x + x }} rest={REST} onTap={tap} onHold={hold}>{(id) => (
        <Transmitter rig={rig} id={id} senders={senders} texture={film.texture} on={inHand.on} name={count > 1 ? title(inHand) : ''} zoom={inHand.on ? ZOOM.show(inHand.zoom) : ''} many={count > 1} />
      )}</Supply>)}
      {PLACE_LIST.map((place) => <InPlace key={place.id} rig={rig} at={() => place}><group position={[place.x, 0, 0]}><Table /></group></InPlace>)}
    </>
  )
}

function Transmitter({ rig, id, senders, texture, on, name, zoom, many }: { rig: Rig; id: string; senders: Map<string, Group>; texture: Texture; on: boolean; name: string; zoom: string; many: boolean }) {
  const { baseUrl } = useXRift(), { guides } = useLook(), help = useRef<Group>(null)
  const grip = useRef<Group>(null), panel = useRef<Group>(null)
  useEffect(() => forEyesOnly(panel.current), [])
  // The grip lies along the fingers of a fist, as the reel's does.
  useFrame(() => {
    const worn = rig.inVR && rig.inHand.some((t) => t.id === id)
    if (grip.current) grip.current.rotation.x = worn ? -Math.PI / 4 : 0
    if (help.current) help.current.visible = worn && guides
  })
  return (
    <group ref={(node) => { if (node) senders.set(id, node); else senders.delete(id) }}>
      <group ref={grip}>
        <mesh position={[0, -0.012, 0]}><capsuleGeometry args={[0.0165, 0.085, 6, 14]} /><Surface color="#8a5a34" kind="wood" glow={0.15} /></mesh>
        <mesh position={[0, 0.052, 0]}><cylinderGeometry args={[0.012, 0.0145, 0.022, 14]} /><Surface color="#c9ced2" kind="metal" glow={0.1} /></mesh>
        {/* The top of the grip carries the picture, turned back to face the holder. */}
        <group position={[0, 0.06, 0]}><Counter of={grip}>
          <group position={[0, 0.082, 0]} rotation={[-0.12, 0, 0]}>
            <RoundedBox args={[0.27, 0.172, 0.014]} radius={0.0065} smoothness={3}><Surface color={DARK} glow={0.15} /></RoundedBox>
            <group ref={panel} position={[0, 0, 0.0075]}><Screen texture={texture} on={on} at={[0, 0]} width={0.25} bare /></group>
            {name !== '' && <Suspense fallback={null}><Text fontSize={0.012} color="#fdf8ec" outlineColor={DARK} outlineWidth="8%" anchorX="left" anchorY="top" position={[-0.12, 0.066, 0.013]}>{name}</Text></Suspense>}
            {zoom !== '' && <Suspense fallback={null}><Text font={`${baseUrl}${FONT_PATH}`} fontSize={0.012} color="#fdf8ec" outlineColor={DARK} outlineWidth="8%" anchorX="right" anchorY="top" position={[0.12, 0.066, 0.013]}>{zoom}</Text></Suspense>}
            <group ref={help} visible={false}><Suspense fallback={null}><Text font={`${baseUrl}${FONT_PATH}`} fontSize={0.0105} lineHeight={1.45} color="#fdf8ec" outlineColor={DARK} outlineWidth="12%" textAlign="center" anchorY="bottom" position={[0, 0.093, 0]}>{`トリガー：写真　引いたまま：向けた方を写す\n右スティック上下：ズーム${many ? '　2回引く：切りかえ' : ''}`}</Text></Suspense></group>
            {/* The lens on its back tells which way it is pointed. */}
            <mesh position={[0, 0, -0.012]} rotation={[Math.PI / 2, 0, 0]}><cylinderGeometry args={[0.02, 0.024, 0.012, 24]} /><Surface color={COLORS.red} glow={0.25} /></mesh>
            <mesh position={[0, 0, -0.0185]} rotation={[Math.PI / 2, 0, 0]}><cylinderGeometry args={[0.014, 0.014, 0.002, 24]} /><Surface color="#6fb7d8" glow={0.4} /></mesh>
          </group>
        </Counter></group>
      </group>
      <mesh position={[0, 0.06, 0]}><boxGeometry args={[0.32, 0.3, 0.2]} /><meshBasicMaterial visible={false} /></mesh>
    </group>
  )
}

/** Undoes the lean of what it sits on. */
function Counter({ of, children }: { of: React.RefObject<Group | null>; children: ReactNode }) {
  const node = useRef<Group>(null)
  useFrame(() => { if (node.current && of.current) node.current.rotation.x = -of.current.rotation.x })
  return <group ref={node}>{children}</group>
}

/** As a mirror does, it sees players whole: for their own eyes XRift draws them without a head. */
function createLens(): PerspectiveCamera {
  const lens = new PerspectiveCamera(60, 16 / 9, 0.25, 1500)
  lens.layers.disable(LAYERS.FIRST_PERSON_ONLY)
  lens.layers.enable(LAYERS.THIRD_PERSON_ONLY)
  return lens
}

const FLAT = { depthTest: false, depthWrite: false, transparent: true, fog: false, toneMapped: false }

/** A picture from a lens. No lens ever sees it itself, as it may be the one being drawn. */
export function Screen({ texture, on, at, width, bare = false }: { texture: Texture; on: boolean; at: [number, number]; width: number; bare?: boolean }) {
  const mesh = useRef<Mesh>(null), real = useLook().graphics === 'real'
  useEffect(() => forEyesOnly(mesh.current), [])
  useEffect(() => { const m = mesh.current?.material as MeshBasicMaterial | undefined; if (m) m.needsUpdate = true }, [on, real])
  return (
    <group position={[at[0], at[1], bare ? 0 : 0.004]}>
      {!bare && <mesh><planeGeometry args={[width + 0.03, width * 9 / 16 + 0.03]} /><meshBasicMaterial color="#39464f" /></mesh>}
      <mesh ref={mesh} position={[0, 0, 0.003]}>
        <planeGeometry args={[width, width * 9 / 16]} />
        <meshBasicMaterial map={on ? texture : null} color={on ? '#ffffff' : '#59656d'} toneMapped={real} fog={false} />
      </mesh>
    </group>
  )
}

/** Where the transmitter and the binoculars lie. */
function Table() {
  const { baseUrl } = useXRift()
  return (
    <group position={TABLE.at} rotation={[0, TABLE.turn, 0]}>
      {/* The stand of the transmitter, and what each thing is for. */}
      <mesh position={[0.16, 0.775, 0.02]}><boxGeometry args={[0.13, 0.036, 0.09]} /><Surface color="#7a5232" kind="wood" glow={0.1} /></mesh>
      {([[0.16, '送信機', 'カメラを手元で動かす'], [-0.3, '双眼鏡', '遠くを見る']] as const).map(([x, what, use]) => (
        <group key={what} position={[x, 0.735, 0.222]}>
          <Steady>
          <mesh><boxGeometry args={[0.36, 0.1, 0.01]} /><Surface color={COLORS.paper} kind="paper" glow={0.3} /></mesh>
          <Text font={`${baseUrl}${FONT_PATH}`} fontSize={0.036} color={COLORS.red} position={[0, 0.021, 0.008]} anchorY="middle">{what}</Text>
          <Text font={`${baseUrl}${FONT_PATH}`} fontSize={0.027} color={COLORS.ink} position={[0, -0.024, 0.008]} anchorY="middle">{use}</Text>
          </Steady>
        </group>
      ))}
      <mesh position={[0, 0.74, 0]}><boxGeometry args={[0.95, 0.035, 0.42]} /><Surface color="#b98a55" kind="wood" glow={0.1} /></mesh>
      {[[-0.42, -0.16], [0.42, -0.16], [-0.42, 0.16], [0.42, 0.16]].map(([x, z]) => (
        <mesh key={`${x}${z}`} position={[x!, 0.37, z!]}><boxGeometry args={[0.04, 0.74, 0.04]} /><Surface color="#7a5232" kind="wood" /></mesh>
      ))}
    </group>
  )
}
