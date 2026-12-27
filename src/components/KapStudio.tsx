import { CAMERA_MOUNTS, type CameraMount } from '@kitelab/kpe'
import { RoundedBox, Text, useFBO } from '@react-three/drei'
import { useFrame } from '@react-three/fiber'
import { LAYERS, useInstanceEvent, useInstanceState, useUsers, useXRift } from '@xrift/world-components'
import { type ReactNode, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  Euler, type Group, HalfFloatType, MathUtils, Matrix4, type Mesh, type MeshBasicMaterial, PerspectiveCamera, Quaternion, type Texture, Vector3, type WebGLRenderTarget,
} from 'three'
import { COLORS, FONT_PATH } from '../constants'
import { type Aim, AIM_MODES, type AimMode, type AimOrder, isAimOrder, type Kap } from '../kap'
import { MOUNT_LABELS } from '../kites'
import { type Contest, EACH, isContest, isScore, likeness, NOBODY, type Score, setLens, type Stage, stageOf, type Task, TASKS, tasksOf, totalOf } from '../contest'
import { detectFlatDevice } from '../platform/device'
import { forEyesOnly, renderView } from '../platform/view'
import type { Rig } from '../rig'
import { BoardSlider } from './BoardSlider'
import { BoardButton, BoardRow } from './SignBoard'
import { Surface } from './Surface'
import { Supply } from './Tool'

const GREY = '#59656d', DARK = '#22313a'
const STATION = new Vector3(2.75, 0, 0.35)
/** From here the monitor can be made out at all. */
const WATCHED = 9
const PRINTS = 3
/** On its back on the table, screen up. */
const HOME = { x: -1.94, y: 0.777, z: 0.93 }, REST = new Euler(-Math.PI / 2, 0, Math.PI / 2 - 0.25)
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
interface Game { stage: Stage['kind']; task: number; left: number }
const CLEAR = [0, 0, 0]
/** How near the eyes the transmitter fills the view, in VR. */
const NEAR_EYES = 0.3

/**
 * Kite aerial photography from the ground: a board with the live picture and a few buttons, and
 * a transmitter to take in the hand. What the camera does by itself is chosen on the board; only
 * while the transmitter's button is held down does it look where the holder does. Either works
 * the player's own camera or, when several are up, anybody's: flying and photographing can be
 * two people's work. The board and the transmitter always show the same camera, and whoever
 * steers one has it to themselves until they let go.
 */
export function KapStudio({ rig, camera: mount, onMount }: { rig: Rig; camera: CameraMount; onMount: (mount: CameraMount) => void }) {
  const { baseUrl } = useXRift()
  const { localUser, remoteUsers } = useUsers()
  const font = `${baseUrl}${FONT_PATH}`
  // Large enough for the whole screen, where the device can do it.
  const [wide, high] = useMemo(() => (detectFlatDevice() === 'desktop' ? [1280, 720] as const : [896, 504] as const), [])
  const live = useFBO(wide, high, { samples: 4, depthBuffer: true, type: HalfFloatType })
  const first = useFBO(wide, high, { samples: 4, depthBuffer: true, type: HalfFloatType })
  const second = useFBO(wide, high, { samples: 4, depthBuffer: true, type: HalfFloatType })
  const third = useFBO(wide, high, { samples: 4, depthBuffer: true, type: HalfFloatType })
  const model = useFBO(640, 360, { samples: 4, depthBuffer: true, type: HalfFloatType })
  const rolls = useMemo<WebGLRenderTarget[]>(() => [first, second, third], [first, second, third])
  const [shots, setShots] = useState(0)
  const [news, setNews] = useState('')
  const [shared, setShared] = useInstanceState<Contest>('kitelab-contest', NOBODY), contest = isContest(shared) ? shared : NOBODY
  const [game, setGame] = useState<Game>({ stage: 'idle', task: 0, left: 0 })
  /** Everybody's points in the contest that is on, or was last; one's own under ''. */
  const [table, setTable] = useState<{ seed: number; rows: Record<string, number[]> }>({ seed: 0, rows: {} })
  const plan = useRef<{ seed: number; tasks: readonly Task[]; drawn: number }>({ seed: 0, tasks: [], drawn: -1 })
  const [shown, setShown] = useState<Shown>({ on: false, count: 0, mode: 'follow', zoom: 1, whom: '', owner: '', nth: 1, of: 1, busy: false })
  const station = useRef<Group>(null), hud = useRef<Group>(null)
  const senders = useMemo(() => new Map<string, Group>(), [])
  const state = useMemo(() => ({
    lens: createLens(), m: new Matrix4(), p: new Vector3(), q: new Quaternion(), s: new Vector3(), euler: new Euler(0, 0, 0, 'YXZ'),
    slow: 0.016, sample: createLens(), still: createLens(), whole: false,
    choice: null as number | null, frame: 0, shoot: false, taken: 0, steering: '', sent: 0, told: 0, tapped: -1, idle: 9,
    /** What has last been asked of somebody else's camera. */
    wish: null as (Omit<AimOrder, 'to' | 'steer'> & { tag: number }) | null,
  }), [])

  const emit = useInstanceEvent<unknown>('kitelab-camera', ({ payload, senderId }) => {
    if (!isAimOrder(payload)) return
    const flight = rig.flights.find((f) => f.tag === payload.to)
    if (!payload.steer) flight?.kap.set(payload.mode, payload.fov, payload.whom)
    else flight?.kap.steer(payload.pan, payload.tilt, senderId ?? '?')
  })

  const tell = useInstanceEvent<Score>('kitelab-score', ({ payload, senderId }) => {
    if (senderId && isScore(payload)) setTable((t) => ({ seed: payload.seed, rows: { ...(t.seed === payload.seed ? t.rows : {}), [senderId]: payload.scores } }))
  })
  const mine = table.seed === contest.seed ? table.rows[''] ?? CLEAR : CLEAR

  /** Every camera on a line, always in the same order: the player's own first, then the others' by owner. */
  const subjects = useCallback((): Subject[] => {
    const peers = [...rig.peers.values()].filter((p) => p.design.camera !== 'none').sort((a, b) => (a.owner === b.owner ? a.tag - b.tag : a.owner < b.owner ? -1 : 1))
    return [
      ...rig.flights.flatMap((f, i, { length }) => (f.design.camera === 'none' ? []
        : [{ tag: f.tag, kap: f.kap, own: true, mode: f.kap.goal.mode, fov: f.kap.goal.fov, owner: '', nth: i + 1, of: length, steered: f.kap.steering }])),
      ...peers.map((p) => {
        const theirs = peers.filter((o) => o.owner === p.owner)
        return { tag: p.tag, kap: p.kap, own: false, mode: p.mode, fov: p.kap.fov, owner: p.owner, nth: theirs.indexOf(p) + 1, of: theirs.length, steered: p.steered }
      }),
    ]
  }, [rig])
  /** The camera being worked: the one chosen, for as long as it is there; else the player's own, else one that is in the air. */
  const subject = useCallback((): Subject | null => {
    const all = subjects()
    const chosen = all.find((s) => s.tag === state.choice)
    if (chosen) return chosen
    state.choice = null
    return all.find((s) => s.tag === rig.chosen.tag) ?? all.find((s) => s.own) ?? all.find((s) => s.kap.out) ?? all[0] ?? null
  }, [rig, state, subjects])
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

  const shoot = useCallback(() => { state.shoot = true }, [state])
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
    if (id === 'mount') {
      onMount(after(CAMERA_MOUNTS, rig.chosen.design.camera))
      // What has just been hung up is what one wants to see.
      if (rig.chosen.design.camera !== 'none') state.choice = rig.chosen.tag
      return
    }
    if (id === 'shoot') { shoot(); return }
    if (id === 'game') { if (stageOf(contest, Date.now()).kind === 'idle') setShared({ seed: 1 + Math.floor(Math.random() * 1e6), at: Date.now() }); return }
    const it = subject()
    if (!it) return
    const wish = !it.own && state.wish?.tag === it.tag ? state.wish : { mode: it.mode, fov: it.fov, whom: it.own ? it.kap.goal.whom : '' }
    if (id === 'whose') next()
    else if (id === 'mode') order(it, { mode: after(AIM_MODES, wish.mode) })
    else if (id === 'whom') order(it, { mode: 'follow', whom: after(people.current, wish.whom || it.owner || people.current[0]!) })
  }, [contest, next, onMount, order, rig, setShared, shoot, state, subject])
  const zoomTo = useCallback((zoom: number) => { const it = subject(); if (it) order(it, { fov: fovAt(zoom) }) }, [order, subject])

  useEffect(() => forEyesOnly(hud.current), [])
  useFrame(({ camera, gl, scene }, delta) => {
    if (!rig.root || !station.current) return
    const { lens, m, p, q, s, euler } = state
    const eye = camera as PerspectiveCamera, held = rig.inHand.some((t) => t.kind === 'camera'), it = subject()
    eye.updateWorldMatrix(true, false)
    const working = it !== null && it.kap.out
    const wish = it && !it.own && state.wish?.tag === it.tag ? state.wish : null
    state.idle = state.steering === '' ? state.idle + delta : 0
    const count = subjects().length
    rig.cameras = count
    const now: Shown = {
      on: working, count, mode: wish?.mode ?? it?.mode ?? 'follow', zoom: zoomOf(wish?.fov ?? it?.fov ?? 60),
      owner: it?.owner ?? '', nth: it?.nth ?? 1, of: it?.of ?? 1, busy: Boolean(it?.steered) && state.idle > 1.5,
      whom: (it?.own ? it.kap.goal.whom : wish?.whom) || (it?.owner ?? ''),
    }
    if ((Object.keys(now) as (keyof Shown)[]).some((k) => now[k] !== shown[k])) setShown(now)

    // The contest goes by the clock, for everybody alike.
    const stage = stageOf(contest, Date.now()), going: Game = stage.kind === 'idle' ? { stage: 'idle', task: 0, left: 0 } : { stage: stage.kind, task: stage.task, left: stage.left }
    if (going.stage !== game.stage || going.task !== game.task || going.left !== game.left) setGame(going)
    if (stage.kind !== 'idle' && rig.land) {
      const p = plan.current
      if (p.seed !== contest.seed) { p.seed = contest.seed; p.tasks = rig.tasks = tasksOf(contest.seed, rig.land); p.drawn = -1 }
      const task = p.tasks[stage.task]!
      if (stage.kind === 'task' && p.drawn !== stage.task) {
        p.drawn = stage.task
        const { sample } = state
        setLens(sample, task.position, task.pan, task.tilt, task.fov)
        sample.position.applyMatrix4(rig.root.matrixWorld)
        sample.quaternion.premultiply(rig.root.getWorldQuaternion(q))
        sample.updateMatrixWorld()
        renderView(gl, scene, sample, model)
      }
    }

    // A photograph waits to see whether a second tap makes it something else.
    if (state.tapped >= 0 && (state.tapped += Math.min(delta, 0.1)) > TWICE) { state.tapped = -1; shoot() }
    state.sent += delta
    if (news !== '' && (state.told += delta) > 4) setNews('')
    // Held up to the eyes, the transmitter's picture is all one sees, and the camera turns with the head.
    let worn = false
    if (rig.inVR && held) {
      eye.matrixWorld.decompose(p, q, s)
      for (const t of rig.inHand) if (t.kind === 'camera' && (senders.get(t.id)?.getWorldPosition(s).distanceTo(p) ?? 9) < NEAR_EYES) worn = true
      if (worn && working && (it.own || state.sent > 0.12)) { state.sent = 0; euler.setFromQuaternion(q); order(it, { pan: euler.y, tilt: euler.x }, true) }
    }
    const sender = worn ? undefined : senders.get(state.steering)
    if (sender && working && (it.own || state.sent > 0.12)) {
      // The camera looks where its operator does: along the view, or along the transmitter in VR.
      state.sent = 0
      if (rig.inVR) sender.getWorldQuaternion(q)
      else eye.matrixWorld.decompose(p, q, s)
      euler.setFromQuaternion(q)
      order(it, { pan: euler.y, tilt: euler.x }, true)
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
        // Words and the picture to match keep clear of the edges, however much of the picture is cut off.
        const words = screen.children[screen.children.length - 1]!
        words.position.y = state.whole && !rig.inVR ? -0.07 : 0
        words.scale.setScalar(state.whole && !rig.inVR ? Math.min(1, halfW * 0.96 / half, halfH * 0.96 / (half * 9 / 16)) : 1)
        screen.scale.setScalar(half * 2)
      }
    }

    state.frame += 1
    if (!working) { state.shoot = false; return }
    // A device short of breath gets the picture less often, not everything else.
    state.slow += (Math.min(delta, 0.3) - state.slow) * 0.05
    const rate = Math.min(held ? 5 : 16, Math.ceil((held ? 2 : 5) * Math.max(1, state.slow * 50)))
    const watched = held || eye.getWorldPosition(p).distanceTo(station.current.getWorldPosition(s)) < WATCHED
    if (!state.shoot && (!watched || state.frame % rate !== 0)) return
    lens.position.copy(it.kap.position)
    lens.quaternion.copy(it.kap.quaternion)
    lens.position.applyMatrix4(rig.root.matrixWorld)
    lens.quaternion.premultiply(rig.root.getWorldQuaternion(q))
    // Its angle is given across the picture, as for a real lens; three wants it upright.
    lens.fov = MathUtils.radToDeg(2 * Math.atan(Math.tan(MathUtils.degToRad(it.kap.fov) / 2) * 9 / 16))
    lens.updateProjectionMatrix()
    lens.updateMatrixWorld()
    if (state.shoot) {
      state.shoot = false
      renderView(gl, scene, lens, rolls[state.taken % PRINTS]!)
      state.taken += 1
      rig.shots += 1
      setShots(state.taken)
      if (stage.kind === 'task' && rig.land && plan.current.seed === contest.seed) {
        // Compared in the land's own space.
        const { still } = state
        still.position.copy(it.kap.position)
        still.quaternion.copy(it.kap.quaternion)
        still.fov = lens.fov
        still.updateProjectionMatrix()
        still.updateMatrixWorld()
        const points = likeness(rig.land, plan.current.tasks[stage.task]!, still), best = mine.map((v, i) => (i === stage.task ? Math.max(v, points) : v))
        setNews(points > mine[stage.task]! ? `${points}点！` : `${points}点（最高 ${mine[stage.task]}点）`)
        setTable((t) => ({ seed: contest.seed, rows: { ...(t.seed === contest.seed ? t.rows : {}), '': best } }))
        tell({ seed: contest.seed, scores: best })
      } else setNews('')
      state.told = 0
    }
    renderView(gl, scene, lens, live)
  })

  const { on, count, mode, zoom, whom, owner, nth, of, busy } = shown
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
  const nameOf = (id: string) => (id === '' ? 'じぶん' : remoteUsers.find((u) => u.id === id)?.displayName ?? 'ほかの人').slice(0, 10)
  const ranks = Object.entries(table.seed === contest.seed ? table.rows : {}).sort((a, b) => totalOf(b[1]) - totalOf(a[1])).slice(0, 5)
  const list = ranks.map(([id, scores], i) => `${i + 1}位　${nameOf(id)}　${totalOf(scores)}点`).join('\n')
  const busyGame = game.stage !== 'idle'
  const line = game.stage === 'ready' ? `あと${game.left}秒ではじまります` : game.stage === 'task' ? `${game.task + 1}問め／${TASKS}　のこり${game.left}秒` : game.stage === 'after' ? 'おわり！' : ''
  const whose = (owner === '' ? 'じぶん' : remoteUsers.find((u) => u.id === owner)?.displayName ?? 'ほかの人').slice(0, 9) + (of > 1 ? ` ${nth}つめ` : '')
  return (
    <>
      <group ref={station} position={STATION} rotation={[0, -1.32, 0]} scale={0.86}>
        {[-0.8, 0.8].map((x) => (
          <mesh key={x} position={[x, 0.95, -0.08]}><cylinderGeometry args={[0.03, 0.035, 1.9, 8]} /><Surface color="#7a5232" kind="wood" /></mesh>
        ))}
        <mesh position={[0, 1.3, -0.02]}><boxGeometry args={[1.7, 1.32, 0.04]} /><Surface color={COLORS.paper} kind="paper" glow={0.25} /></mesh>
        {text('凧から写真をとる', 0.08, 0, 1.892, COLORS.red)}
        <Screen texture={live.texture} on={on} at={[-0.22, 1.49]} width={1.16} />
        {!on && text(count === 0 ? '下の「カメラ」で、糸につける' : '凧が揚がり、糸がのびると映ります', 0.048, -0.22, 1.49, '#fdf8ec')}
        {Array.from({ length: PRINTS }, (_, i) => {
          const n = shots - 1 - i
          // While a contest is on, the picture to be matched hangs on top.
          if (i === 0 && game.stage === 'task') return <Screen key="model" texture={model.texture} on at={[0.605, 1.714]} width={0.35} />
          return <Screen key={i} texture={rolls[((n % PRINTS) + PRINTS) % PRINTS]!.texture} on={n >= 0} at={[0.605, 1.714 - i * 0.224]} width={0.35} />
        })}
        {row('mount', rig.flights.length > 1 ? `カメラ（${rig.flights.indexOf(rig.chosen) + 1}つめの凧）` : 'カメラ', MOUNT_LABELS[mount], [-0.47, 1.075], 0.72)}
        {row('mode', '向き', MODE_LABELS[mode], [-0.47, 0.98], 0.72)}
        {/* Somebody else's camera answers late: the slider goes by the hand meanwhile. */}
        <BoardSlider rig={rig} id="kitelab-kap-zoom" slide={ZOOM} value={zoom} at={[-0.47, 0.868]} width={0.72} onChange={zoomTo} />
        {button('shoot', '写真をとる', 'シャッターを切る', COLORS.red, [0.215, 1.03], [0.38, 0.155])}
        {button('game', busyGame ? '競技中' : 'お題あわせ', busyGame ? 'いまの競技がおわるまで待つ' : 'みんなで競技をはじめる', busyGame ? GREY : COLORS.navy, [0.61, 1.03], [0.38, 0.155])}
        {crowd && mode === 'follow' && row('whom', '追う人', name, [0.41, 0.885], 0.78, true)}
        {count > 1 && row('whose', `映すカメラ（${count}台）`, whose, [0.41, 0.785], 0.78, true)}
        {text(busy ? 'いま、ほかの人がこのカメラを動かしています' : `左の机の送信機：ちょん押しで写真、長押しで向けた方を写す${count > 1 ? '、2回押すとカメラを切りかえ' : ''}`, 0.03, 0, 0.67, busy ? COLORS.red : GREY)}
        {text(busyGame ? `${line}\nこの問 ${mine[game.task]}点　合計 ${totalOf(mine)}点` : `お題あわせ：お手本と同じ写真をとる\n${TASKS}問・1問${EACH}秒・合計300点`, 0.034, -0.47, 0.762, news ? COLORS.red : COLORS.navy)}
        {game.stage === 'after' && (
          <group position={[-0.22, 1.49, 0.012]}>
            <mesh><planeGeometry args={[1.16, 0.652]} /><meshBasicMaterial color={DARK} transparent opacity={0.82} fog={false} /></mesh>
            <Suspense fallback={null}><Text fontSize={0.062} color="#fdf8ec" position={[0, 0, 0.004]} anchorY="middle" textAlign="left" lineHeight={1.5}>{list || 'だれも写真をとりませんでした'}</Text></Suspense>
          </group>
        )}
      </group>
      <group ref={hud} matrixAutoUpdate={false} visible={false}>
        <group>
          <mesh renderOrder={994}><planeGeometry args={[1.03, 0.6]} /><meshBasicMaterial color={DARK} {...FLAT} /></mesh>
          <mesh renderOrder={995}><planeGeometry args={[1, 0.5625]} />{on ? <meshBasicMaterial key="on" map={live.texture} {...FLAT} /> : <meshBasicMaterial key="off" color="#39464f" {...FLAT} />}</mesh>
          <group>
            {game.stage === 'task' && (
              <group position={[0.355, 0.195, 0]}>
                <mesh renderOrder={996}><planeGeometry args={[0.258, 0.1486]} /><meshBasicMaterial color="#fdf8ec" {...FLAT} /></mesh>
                <mesh renderOrder={997}><planeGeometry args={[0.25, 0.1406]} /><meshBasicMaterial map={model.texture} {...FLAT} /></mesh>
              </group>
            )}
            {busyGame && <Text font={font} fontSize={0.026} anchorX="right" anchorY="top" color="#fdf8ec" outlineColor={DARK} outlineWidth="9%" position={[0.484, game.stage === 'task' ? 0.112 : 0.265, 0]} renderOrder={998} material-depthTest={false} material-fog={false}>{`${line}${game.stage === 'task' ? `　最高 ${mine[game.task]}点` : game.stage === 'after' ? `　合計 ${totalOf(mine)}点` : ''}`}</Text>}
            {news !== '' && <Text font={font} fontSize={0.06} color="#ffe49a" outlineColor={DARK} outlineWidth="9%" position={[0, -0.13, 0]} renderOrder={998} material-depthTest={false} material-fog={false}>{news}</Text>}
            {!on && <Text font={font} fontSize={0.05} color="#fdf8ec" renderOrder={998} material-depthTest={false} material-fog={false}>カメラはまだ揚がっていません</Text>}
            {count > 1 && <Suspense fallback={null}><Text fontSize={0.04} color="#fdf8ec" outlineColor={DARK} outlineWidth="8%" anchorX="left" anchorY="top" position={[-0.48, 0.265, 0]} renderOrder={998} material-depthTest={false} material-fog={false}>{whose}</Text></Suspense>}
          </group>
        </group>
      </group>
      <Supply name="camera" rig={rig} kind="camera" home={HOME} rest={REST} onTap={tap} onHold={hold}>{(id) => (
        <Transmitter rig={rig} id={id} senders={senders} texture={live.texture} on={on} name={count > 1 ? whose : ''} />
      )}</Supply>
      <Table />
    </>
  )
}

function Transmitter({ rig, id, senders, texture, on, name }: { rig: Rig; id: string; senders: Map<string, Group>; texture: Texture; on: boolean; name: string }) {
  const grip = useRef<Group>(null), panel = useRef<Group>(null)
  useEffect(() => forEyesOnly(panel.current), [])
  // The grip lies along the fingers of a fist, as the reel's does.
  useFrame(() => { if (grip.current) grip.current.rotation.x = rig.inVR && rig.inHand.some((t) => t.id === id) ? -Math.PI / 4 : 0 })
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
            {/* The lens on its back tells which way it is pointed. */}
            <mesh position={[0, 0, -0.012]} rotation={[Math.PI / 2, 0, 0]}><cylinderGeometry args={[0.02, 0.024, 0.012, 24]} /><Surface color={COLORS.red} glow={0.25} /></mesh>
            <mesh position={[0, 0, -0.0185]} rotation={[Math.PI / 2, 0, 0]}><cylinderGeometry args={[0.014, 0.014, 0.002, 24]} /><Surface color="#6fb7d8" glow={0.4} /></mesh>
          </group>
        </Counter></group>
      </group>
      <mesh position={[0, 0.06, 0]}><boxGeometry args={[0.32, 0.3, 0.2]} /><meshBasicMaterial transparent opacity={0} depthWrite={false} colorWrite={false} /></mesh>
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
  const lens = new PerspectiveCamera(60, 16 / 9, 0.12, 1500)
  lens.layers.disable(LAYERS.FIRST_PERSON_ONLY)
  lens.layers.enable(LAYERS.THIRD_PERSON_ONLY)
  return lens
}

const FLAT = { depthTest: false, depthWrite: false, transparent: true, fog: false, toneMapped: false }

/** A picture from a lens. No lens ever sees it itself, as it may be the one being drawn. */
function Screen({ texture, on, at, width, bare = false }: { texture: Texture; on: boolean; at: [number, number]; width: number; bare?: boolean }) {
  const mesh = useRef<Mesh>(null)
  useEffect(() => forEyesOnly(mesh.current), [])
  useEffect(() => { const m = mesh.current?.material as MeshBasicMaterial | undefined; if (m) m.needsUpdate = true }, [on])
  return (
    <group position={[at[0], at[1], bare ? 0 : 0.004]}>
      {!bare && <mesh><planeGeometry args={[width + 0.03, width * 9 / 16 + 0.03]} /><meshBasicMaterial color="#39464f" /></mesh>}
      <mesh ref={mesh} position={[0, 0, 0.003]}>
        <planeGeometry args={[width, width * 9 / 16]} />
        <meshBasicMaterial map={on ? texture : null} color={on ? '#ffffff' : '#59656d'} toneMapped={false} fog={false} />
      </mesh>
    </group>
  )
}

/** Where the transmitter and the binoculars lie. */
function Table() {
  return (
    <group position={[-1.98, 0, 0.64]} rotation={[0, Math.PI / 2 - 0.25, 0]}>
      <mesh position={[0, 0.74, 0]}><boxGeometry args={[0.95, 0.035, 0.42]} /><Surface color="#b98a55" kind="wood" glow={0.1} /></mesh>
      {[[-0.42, -0.16], [0.42, -0.16], [-0.42, 0.16], [0.42, 0.16]].map(([x, z]) => (
        <mesh key={`${x}${z}`} position={[x!, 0.37, z!]}><boxGeometry args={[0.04, 0.74, 0.04]} /><Surface color="#7a5232" kind="wood" /></mesh>
      ))}
    </group>
  )
}
