import { CAMERA_MOUNTS, type CameraMount } from '@kitelab/kpe'
import { RoundedBox, Text, useFBO } from '@react-three/drei'
import { useFrame } from '@react-three/fiber'
import { LAYERS, useInstanceEvent, useUsers, useXRift } from '@xrift/world-components'
import { type ReactNode, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  Euler, type Group, HalfFloatType, MathUtils, Matrix4, type Mesh, type MeshBasicMaterial, PerspectiveCamera, Quaternion, type Texture, Vector3, type WebGLRenderTarget,
} from 'three'
import { COLORS, FONT_PATH } from '../constants'
import { type Aim, AIM_MODES, type AimMode, type AimOrder, isAimOrder, type Kap } from '../kap'
import { MOUNT_LABELS } from '../kites'
import { forEyesOnly, renderView } from '../platform/view'
import type { Rig } from '../rig'
import { BoardButton, BoardRow } from './SignBoard'
import { Surface } from './Surface'
import { Tool } from './Tool'

const GREY = '#59656d', DARK = '#22313a'
const STATION = new Vector3(2.75, 0, 0.35)
/** From here the monitor can be made out at all. */
const WATCHED = 9
const PRINTS = 3
/** On its back on the table, screen up. */
const HOME = { position: { x: -1.94, y: 0.777, z: 0.93 }, rotation: { x: -Math.PI / 2, y: 0, z: Math.PI / 2 - 0.25 } }
const MODE_LABELS: Readonly<Record<AimMode, string>> = { follow: '人を追う', below: '真下を写す', free: 'そのまま' }
/** Angles across the picture, each half as wide a view as the one before. */
const ZOOMS = [{ label: '1倍', fov: 60 }, { label: '2倍', fov: 32 }, { label: '4倍', fov: 16.5 }]
const zoomOf = (fov: number) => ZOOMS.reduce((best, z, i) => (Math.abs(z.fov - fov) < Math.abs(ZOOMS[best]!.fov - fov) ? i : best), 0)
const after = <T,>(list: readonly T[], now: T): T => list[(list.indexOf(now) + 1) % list.length]!

interface Subject { tag: number; kap: Kap; own: boolean; mode: AimMode; fov: number; owner: string }
interface Shown { on: boolean; count: number; mode: AimMode; zoom: number; whom: string }

/**
 * Kite aerial photography from the ground: a board with the live picture and a few buttons, and
 * a transmitter to take in the hand. What the camera does by itself is chosen on the board; only
 * while the transmitter's button is held down does it look where the holder does. Either works
 * the player's own camera or, when several are up, anybody's: flying and photographing can be
 * two people's work.
 */
export function KapStudio({ rig, camera: mount, onMount }: { rig: Rig; camera: CameraMount; onMount: (mount: CameraMount) => void }) {
  const { baseUrl } = useXRift()
  const { localUser, remoteUsers } = useUsers()
  const font = `${baseUrl}${FONT_PATH}`
  const live = useFBO(640, 360, { samples: 4, depthBuffer: true, type: HalfFloatType })
  const first = useFBO(640, 360, { samples: 4, depthBuffer: true, type: HalfFloatType })
  const second = useFBO(640, 360, { samples: 4, depthBuffer: true, type: HalfFloatType })
  const third = useFBO(640, 360, { samples: 4, depthBuffer: true, type: HalfFloatType })
  const rolls = useMemo<WebGLRenderTarget[]>(() => [first, second, third], [first, second, third])
  const [shots, setShots] = useState(0)
  const [shown, setShown] = useState<Shown>({ on: false, count: 0, mode: 'follow', zoom: 0, whom: '' })
  const station = useRef<Group>(null), panel = useRef<Group>(null), hud = useRef<Group>(null), sender = useRef<Group>(null), grip = useRef<Group>(null)
  const state = useMemo(() => ({
    lens: createLens(), m: new Matrix4(), p: new Vector3(), q: new Quaternion(), s: new Vector3(), euler: new Euler(0, 0, 0, 'YXZ'),
    choice: null as number | null, frame: 0, shoot: false, taken: 0, steering: false, sent: 0,
    /** What has last been asked of somebody else's camera. */
    wish: null as (Omit<AimOrder, 'to' | 'steer'> & { tag: number }) | null,
  }), [])

  const emit = useInstanceEvent<unknown>('kitelab-camera', ({ payload }) => {
    if (!isAimOrder(payload)) return
    const flight = rig.flights.find((f) => f.tag === payload.to)
    flight?.kap.set(payload.mode, payload.fov, payload.whom)
    if (payload.steer) flight?.kap.steer(payload.pan, payload.tilt)
  })

  /** Every camera on a line: the player's own first, beginning with the kite last flown. */
  const subjects = useCallback((): Subject[] => {
    const own = [...rig.flights].sort((a, b) => Number(b === rig.chosen) - Number(a === rig.chosen))
    return [
      ...own.filter((f) => f.design.camera !== 'none').map((f) => ({ tag: f.tag, kap: f.kap, own: true, mode: f.kap.goal.mode, fov: f.kap.goal.fov, owner: '' })),
      ...[...rig.peers.values()].filter((p) => p.design.camera !== 'none').map((p) => ({ tag: p.tag, kap: p.kap, own: false, mode: p.mode, fov: p.kap.fov, owner: p.owner })),
    ]
  }, [rig])
  /** The camera being worked. */
  const subject = useCallback((): Subject | null => {
    const all = subjects()
    return all.find((s) => s.tag === state.choice) ?? all[0] ?? null
  }, [state, subjects])

  const order = useCallback((it: Subject, change: Partial<Aim>, steer = false) => {
    if (it.own) {
      const { mode, fov, whom } = { ...it.kap.goal, ...change }
      it.kap.set(mode, fov, whom)
      if (steer) it.kap.steer(change.pan!, change.tilt!)
      return
    }
    const wish = state.wish?.tag === it.tag ? state.wish : { tag: it.tag, pan: it.kap.pan, tilt: it.kap.tilt, fov: it.fov, mode: it.mode }
    state.wish = { ...wish, ...change }
    const { pan, tilt, fov, mode, whom } = state.wish
    emit({ to: it.tag, pan, tilt, fov, mode, steer, ...(whom === undefined ? {} : { whom }) } satisfies AimOrder)
  }, [emit, state])

  const shoot = useCallback(() => { state.shoot = true }, [state])
  const hold = useCallback((down: boolean) => { state.steering = down; state.sent = 1 }, [state])
  const people = useRef<string[]>([])
  people.current = [localUser?.id ?? '', ...remoteUsers.map((u) => u.id)]
  const press = useCallback((name: string) => {
    const id = name.replace('kitelab-kap-', '')
    if (id === 'mount') { onMount(after(CAMERA_MOUNTS, rig.chosen.design.camera)); return }
    if (id === 'shoot') { shoot(); return }
    const it = subject()
    if (!it) return
    const wish = !it.own && state.wish?.tag === it.tag ? state.wish : { mode: it.mode, fov: it.fov, whom: it.own ? it.kap.goal.whom : '' }
    if (id === 'whose') {
      const tags = subjects().map((s) => s.tag)
      state.choice = after(tags, it.tag)
    } else if (id === 'mode') order(it, { mode: after(AIM_MODES, wish.mode) })
    else if (id === 'zoom') order(it, { fov: ZOOMS[(zoomOf(wish.fov) + 1) % ZOOMS.length]!.fov })
    else if (id === 'whom') order(it, { mode: 'follow', whom: after(people.current, wish.whom || it.owner || people.current[0]!) })
  }, [onMount, order, rig, shoot, state, subject, subjects])

  useEffect(() => forEyesOnly(hud.current), [])
  useEffect(() => forEyesOnly(panel.current), [])
  useFrame(({ camera, gl, scene }, delta) => {
    if (!rig.root || !station.current) return
    const { lens, m, p, q, s, euler } = state
    const eye = camera as PerspectiveCamera, held = rig.tool === 'camera', it = subject()
    eye.updateWorldMatrix(true, false)
    const working = it !== null && it.kap.out
    const wish = it && !it.own && state.wish?.tag === it.tag ? state.wish : null
    const next: Shown = {
      on: working, count: subjects().length, mode: wish?.mode ?? it?.mode ?? 'follow', zoom: zoomOf(wish?.fov ?? it?.fov ?? 60),
      whom: (it?.own ? it.kap.goal.whom : wish?.whom) || (it?.owner ?? ''),
    }
    if ((Object.keys(next) as (keyof Shown)[]).some((k) => next[k] !== shown[k])) setShown(next)

    // The grip lies along the fingers of a fist, as the reel's does.
    if (grip.current) grip.current.rotation.x = held && rig.inVR ? -Math.PI / 4 : 0
    state.sent += delta
    if (held && working && state.steering && (it.own || state.sent > 0.12)) {
      // The camera looks where its operator does: along the view, or along the transmitter in VR.
      state.sent = 0
      if (rig.inVR && sender.current) sender.current.getWorldQuaternion(q)
      else eye.matrixWorld.decompose(p, q, s)
      euler.setFromQuaternion(q)
      order(it, { pan: euler.y, tilt: euler.x }, true)
    }

    const show = held && !rig.inVR
    if (hud.current) {
      hud.current.visible = show
      if (show) {
        hud.current.matrix.copy(m.copy(rig.root.matrixWorld).invert()).multiply(eye.matrixWorld)
        hud.current.matrixWorldNeedsUpdate = true
        const halfH = Math.tan(MathUtils.degToRad(eye.fov / 2)), halfW = halfH * eye.aspect, wide = eye.aspect > 1
        const half = wide ? Math.min(halfW * 0.38, halfH * 0.66) : halfW * 0.92
        const screen = hud.current.children[0]!
        screen.position.set(0, wide ? -halfH * 0.24 : -halfH * 0.12, -1)
        screen.scale.setScalar(half * 2)
      }
    }

    state.frame += 1
    if (!working) { state.shoot = false; return }
    const watched = held || eye.getWorldPosition(p).distanceTo(station.current.getWorldPosition(s)) < WATCHED
    if (!state.shoot && (!watched || state.frame % (held ? 2 : 4) !== 0)) return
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
    }
    renderView(gl, scene, lens, live)
  })

  const { on, count, mode, zoom, whom } = shown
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
          return <Screen key={i} texture={rolls[((n % PRINTS) + PRINTS) % PRINTS]!.texture} on={n >= 0} at={[0.605, 1.714 - i * 0.224]} width={0.35} />
        })}
        {row('mount', 'カメラ', MOUNT_LABELS[mount], [-0.47, 1.065], 0.72)}
        {row('mode', '向き', MODE_LABELS[mode], [-0.47, 0.965], 0.72)}
        {row('zoom', 'ズーム', ZOOMS[zoom]!.label, [-0.47, 0.865], 0.72)}
        {button('shoot', '写真をとる', 'シャッターを切る', COLORS.red, [0.41, 1.03], [0.78, 0.155])}
        {crowd && mode === 'follow' && row('whom', '追う人', name, [0.41, 0.885], 0.78, true)}
        {count > 1 && row('whose', '映すカメラ', '次へ', [0.41, 0.785], 0.78)}
        {text('左の机の送信機でも、写真をとれます。押している間は、向けた方を写します', 0.034, 0, 0.7, GREY)}
      </group>
      <group ref={hud} matrixAutoUpdate={false} visible={false}>
        <group>
          <mesh renderOrder={994}><planeGeometry args={[1.03, 0.6]} /><meshBasicMaterial color={DARK} {...FLAT} /></mesh>
          <mesh renderOrder={995}><planeGeometry args={[1, 0.5625]} />{on ? <meshBasicMaterial key="on" map={live.texture} {...FLAT} /> : <meshBasicMaterial key="off" color="#39464f" {...FLAT} />}</mesh>
          {!on && <Text font={font} fontSize={0.05} color="#fdf8ec" renderOrder={996} material-depthTest={false} material-fog={false}>カメラはまだ揚がっていません</Text>}
        </group>
      </group>
      <Tool rig={rig} tool="camera" home={HOME} onTap={shoot} onHold={hold}>
        <group ref={sender}>
          <group ref={grip}>
            <mesh position={[0, -0.012, 0]}><capsuleGeometry args={[0.0165, 0.085, 6, 14]} /><Surface color="#8a5a34" kind="wood" glow={0.15} /></mesh>
            <mesh position={[0, 0.052, 0]}><cylinderGeometry args={[0.012, 0.0145, 0.022, 14]} /><Surface color="#c9ced2" kind="metal" glow={0.1} /></mesh>
            {/* The top of the grip carries the picture, turned back to face the holder. */}
            <group position={[0, 0.06, 0]}><Counter of={grip}>
              <group position={[0, 0.082, 0]} rotation={[-0.12, 0, 0]}>
                <RoundedBox args={[0.27, 0.172, 0.014]} radius={0.0065} smoothness={3}><Surface color={DARK} glow={0.15} /></RoundedBox>
                <group ref={panel} position={[0, 0, 0.0075]}><Screen texture={live.texture} on={on} at={[0, 0]} width={0.25} bare /></group>
                {/* The lens on its back tells which way it is pointed. */}
                <mesh position={[0, 0, -0.012]} rotation={[Math.PI / 2, 0, 0]}><cylinderGeometry args={[0.02, 0.024, 0.012, 24]} /><Surface color={COLORS.red} glow={0.25} /></mesh>
                <mesh position={[0, 0, -0.0185]} rotation={[Math.PI / 2, 0, 0]}><cylinderGeometry args={[0.014, 0.014, 0.002, 24]} /><Surface color="#6fb7d8" glow={0.4} /></mesh>
              </group>
            </Counter></group>
          </group>
          <mesh position={[0, 0.06, 0]}><boxGeometry args={[0.32, 0.3, 0.2]} /><meshBasicMaterial transparent opacity={0} depthWrite={false} colorWrite={false} /></mesh>
        </group>
      </Tool>
      <Table />
    </>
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
