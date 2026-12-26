import { CAMERA_MOUNTS, type CameraMount } from '@kitelab/kpe'
import { Text, useFBO } from '@react-three/drei'
import { useFrame } from '@react-three/fiber'
import { useInstanceEvent, useXRift } from '@xrift/world-components'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  Euler, type Group, HalfFloatType, MathUtils, Matrix4, type Mesh, type MeshBasicMaterial, PerspectiveCamera, Quaternion, type Texture, Vector3, type WebGLRenderTarget,
} from 'three'
import { COLORS, FONT_PATH } from '../constants'
import { type Aim, FOV_RANGE, isAimOrder, type Kap, TILT_RANGE } from '../kap'
import { MOUNT_LABELS } from '../kites'
import { forEyesOnly, renderView } from '../platform/view'
import type { Rig } from '../rig'
import { BoardButton } from './SignBoard'
import { Surface } from './Surface'
import { Tool } from './Tool'

const GREEN = '#4d7f52', GREY = '#59656d', ORANGE = '#c8642a'
const STATION = new Vector3(2.75, 0, 0.35)
/** From here the monitor can be made out at all. */
const WATCHED = 9
const PRINTS = 3
const HOME = { position: { x: -1.92, y: 0.8, z: 0.86 }, rotation: { x: 0, y: Math.PI / 2 - 0.2, z: 0 } }

interface Subject { tag: number | null; kap: Kap; own: boolean }

/**
 * Kite aerial photography from the ground: a board with the live picture and buttons, and a
 * transmitter to take in the hand, whose camera looks wherever its holder looks. Either works
 * the player's own camera or, when several are up, anybody's: flying and photographing can be
 * two people's work.
 */
export function KapStudio({ rig, camera: mount, onMount }: { rig: Rig; camera: CameraMount; onMount: (mount: CameraMount) => void }) {
  const { baseUrl } = useXRift()
  const font = `${baseUrl}${FONT_PATH}`
  const live = useFBO(640, 360, { samples: 4, depthBuffer: true, type: HalfFloatType })
  const first = useFBO(640, 360, { samples: 4, depthBuffer: true, type: HalfFloatType })
  const second = useFBO(640, 360, { samples: 4, depthBuffer: true, type: HalfFloatType })
  const third = useFBO(640, 360, { samples: 4, depthBuffer: true, type: HalfFloatType })
  const rolls = useMemo<WebGLRenderTarget[]>(() => [first, second, third], [first, second, third])
  const [shots, setShots] = useState(0)
  const [others, setOthers] = useState(0)
  const [on, setOn] = useState(false)
  const [following, setFollowing] = useState(true)
  const station = useRef<Group>(null), panel = useRef<Group>(null), hud = useRef<Group>(null), sender = useRef<Group>(null)
  const state = useMemo(() => ({
    lens: new PerspectiveCamera(60, 16 / 9, 0.12, 1500), m: new Matrix4(), p: new Vector3(), q: new Quaternion(), s: new Vector3(), euler: new Euler(0, 0, 0, 'YXZ'),
    choice: null as number | null, frame: 0, shoot: false, taken: 0, wish: { pan: 0, tilt: -0.5, fov: 60, follow: true } as Aim, wished: false,
    zooming: false, inward: false, sent: 0, dirty: false,
  }), [])

  const emit = useInstanceEvent<unknown>('kitelab-camera', ({ payload }) => {
    if (isAimOrder(payload) && payload.to === rig.tag) rig.kap.order(payload)
  })

  /** The camera being worked: the one chosen, else the player's own, else the first there is. */
  const subject = useCallback((): Subject | null => {
    const up = [...rig.peers.values()].filter((p) => p.design.camera !== 'none')
    const chosen = state.choice === null ? undefined : up.find((p) => p.tag === state.choice)
    if (!chosen && rig.design.camera !== 'none') return { tag: null, kap: rig.kap, own: true }
    const peer = chosen ?? up[0]
    return peer ? { tag: peer.tag, kap: peer.kap, own: false } : null
  }, [rig, state])

  const order = useCallback((change: Partial<Aim>) => {
    const it = subject()
    if (!it) return
    const { wish } = state
    // Start from where it looks now, unless orders are still on their way.
    if (it.own) Object.assign(wish, it.kap.goal)
    else if (!state.wished) { wish.pan = it.kap.pan; wish.tilt = it.kap.tilt; wish.fov = it.kap.fov }
    Object.assign(wish, change)
    wish.fov = MathUtils.clamp(wish.fov, ...FOV_RANGE)
    wish.tilt = MathUtils.clamp(wish.tilt, ...TILT_RANGE)
    state.wished = true
    if (it.own) it.kap.order(wish)
    else state.dirty = true
  }, [state, subject])

  const shoot = useCallback(() => { state.shoot = true }, [state])
  const hold = useCallback((down: boolean) => {
    // Each hold zooms the other way, as on a camcorder.
    if (down) state.inward = !state.inward
    state.zooming = down
  }, [state])
  const press = useCallback((name: string) => {
    const id = name.replace('kitelab-kap-', ''), { wish } = state
    if (id === 'mount') { onMount(CAMERA_MOUNTS[(CAMERA_MOUNTS.indexOf(rig.design.camera) + 1) % CAMERA_MOUNTS.length]!); return }
    if (id === 'shoot') { shoot(); return }
    if (id === 'whose') {
      const tags = [...(rig.design.camera !== 'none' ? [null] : []), ...[...rig.peers.values()].filter((p) => p.design.camera !== 'none').map((p) => p.tag)]
      if (tags.length > 0) state.choice = tags[(tags.indexOf(subject()?.tag ?? null) + 1) % tags.length]!
      state.wished = false
      return
    }
    order({})
    const step = 0.35 * wish.fov / 60
    if (id === 'left') order({ pan: wish.pan + step, follow: false })
    else if (id === 'right') order({ pan: wish.pan - step, follow: false })
    else if (id === 'up') order({ tilt: wish.tilt + step * 0.7, follow: false })
    else if (id === 'down') order({ tilt: wish.tilt - step * 0.7, follow: false })
    else if (id === 'near') order({ fov: wish.fov * 0.75 })
    else if (id === 'far') order({ fov: wish.fov / 0.75 })
    else if (id === 'below') order({ tilt: -Math.PI / 2, follow: false })
    else if (id === 'follow') order({ follow: !wish.follow })
    setFollowing(state.wish.follow)
  }, [onMount, order, rig, shoot, state, subject])

  useEffect(() => forEyesOnly(hud.current), [])
  useEffect(() => forEyesOnly(panel.current), [])
  useFrame(({ camera, gl, scene }, delta) => {
    if (!rig.root || !station.current) return
    const { lens, m, p, q, s, euler } = state
    const eye = camera as PerspectiveCamera, held = rig.tool === 'camera', it = subject()
    eye.updateWorldMatrix(true, false)
    const peers = [...rig.peers.values()].filter((v) => v.design.camera !== 'none').length
    if (peers !== others) setOthers(peers)
    const working = it !== null && it.kap.out
    if (working !== on) setOn(working)
    if (it?.own && it.kap.goal.follow !== following) setFollowing(it.kap.goal.follow)

    if (held && working) {
      // The camera looks where its operator does: along the view, or along the transmitter in VR.
      if (rig.inVR && sender.current) sender.current.getWorldQuaternion(q)
      else eye.matrixWorld.decompose(p, q, s)
      euler.setFromQuaternion(q)
      const { wish } = state
      const fov = state.zooming ? wish.fov * Math.exp((state.inward ? -0.9 : 0.9) * delta) : wish.fov
      order({ pan: euler.y, tilt: euler.x, fov, follow: false })
    }
    if (it && !it.own && state.dirty) {
      state.sent += delta
      if (state.sent > 0.12) { state.sent = 0; state.dirty = false; emit({ to: it.tag, ...state.wish }) }
    }

    const show = held && !rig.inVR
    if (hud.current) {
      hud.current.visible = show
      if (show) {
        hud.current.matrix.copy(m.copy(rig.root.matrixWorld).invert()).multiply(eye.matrixWorld)
        hud.current.matrixWorldNeedsUpdate = true
        const halfH = Math.tan(MathUtils.degToRad(eye.fov / 2)), halfW = halfH * eye.aspect, wide = eye.aspect > 1
        const half = wide ? Math.min(halfW * 0.42, halfH * 0.75) : halfW * 0.92
        const screen = hud.current.children[0]!
        screen.position.set(0, wide ? -halfH * 0.34 : -halfH * 0.12, -1)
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

  const button = (id: string, label: string, hint: string, color: string, at: [number, number], size: [number, number]) => (
    <BoardButton key={id} id={`kitelab-kap-${id}`} label={label} hint={hint} color={color} at={at} size={size} onPress={press} />
  )
  const text = (value: string, size: number, x: number, y: number, color: string = COLORS.ink) => (
    <Text font={font} fontSize={size} color={color} position={[x, y, 0.012]} anchorY="middle" textAlign="center" lineHeight={1.4}>{value}</Text>
  )
  const idle = mount === 'none' && others === 0 ? '下の「吊り方」で、糸にカメラをつける' : '凧が揚がり、糸がのびると映ります'
  return (
    <>
      <group ref={station} position={STATION} rotation={[0, -1.32, 0]} scale={0.86}>
        {[-0.8, 0.8].map((x) => (
          <mesh key={x} position={[x, 0.95, -0.08]}><cylinderGeometry args={[0.03, 0.035, 1.9, 8]} /><Surface color="#7a5232" kind="wood" /></mesh>
        ))}
        <mesh position={[0, 1.3, -0.02]}><boxGeometry args={[1.7, 1.32, 0.04]} /><Surface color={COLORS.paper} kind="paper" glow={0.25} /></mesh>
        {text('凧から写真をとる', 0.085, 0, 1.888, COLORS.red)}
        <Screen texture={live.texture} on={on} at={[-0.26, 1.495]} width={1.08} />
        {!on && text(idle, 0.046, -0.26, 1.495, '#fdf8ec')}
        {Array.from({ length: PRINTS }, (_, i) => {
          const n = shots - 1 - i
          return <Screen key={i} texture={rolls[((n % PRINTS) + PRINTS) % PRINTS]!.texture} on={n >= 0} at={[0.56, 1.7 - i * 0.215]} width={0.36} />
        })}
        {button('left', '◀', '左を向く', COLORS.navy, [-0.72, 1.1], [0.15, 0.12])}
        {button('right', '▶', '右を向く', COLORS.navy, [-0.55, 1.1], [0.15, 0.12])}
        {button('up', '▲', '上を向く', COLORS.navy, [-0.36, 1.1], [0.15, 0.12])}
        {button('down', '▼', '下を向く', COLORS.navy, [-0.19, 1.1], [0.15, 0.12])}
        {button('near', '＋', '大きく写す', COLORS.navy, [0, 1.1], [0.15, 0.12])}
        {button('far', '－', '広く写す', COLORS.navy, [0.17, 1.1], [0.15, 0.12])}
        {button('shoot', '写真をとる', 'シャッターを切る', COLORS.red, [0.54, 1.1], [0.5, 0.12])}
        {button('follow', following ? '揚げ手を追う：する' : '揚げ手を追う：しない', '凧を揚げている人を写しつづける', following ? ORANGE : GREY, [-0.5, 0.945], [0.6, 0.12])}
        {button('below', '真下を写す', '真下を写す', GREEN, [0.02, 0.945], [0.4, 0.12])}
        {button('mount', `吊り方：${MOUNT_LABELS[mount]}`, '自分の凧の糸にカメラをつける／吊り方を変える', mount === 'none' ? COLORS.red : GREY, [0.52, 0.945], [0.54, 0.12])}
        {others > 0 && button('whose', '映すカメラを替える', '自分の、またはほかの人のカメラを映す', GREY, [0, 0.8], [0.7, 0.1])}
        {text(others > 0 ? '送信機を持つと、向いた方をカメラが写します' : 'ピカベットは揺れても水平、じか吊りは糸と一緒に揺れます\n左の台の送信機を持つと、向いた方をカメラが写します', 0.038, 0, others > 0 ? 0.71 : 0.775, GREY)}
      </group>
      <group ref={hud} matrixAutoUpdate={false} visible={false}>
        <group>
          <mesh renderOrder={994}><planeGeometry args={[1.03, 0.6]} /><meshBasicMaterial color="#22313a" {...FLAT} /></mesh>
          <mesh renderOrder={995}><planeGeometry args={[1, 0.5625]} />{on ? <meshBasicMaterial key="on" map={live.texture} {...FLAT} /> : <meshBasicMaterial key="off" color="#39464f" {...FLAT} />}</mesh>
          {!on && <Text font={font} fontSize={0.05} color="#fdf8ec" renderOrder={996} material-depthTest={false} material-fog={false}>カメラはまだ揚がっていません</Text>}
        </group>
      </group>
      <Tool rig={rig} tool="camera" home={HOME} onTap={shoot} onHold={hold}>
        <group ref={sender}>
          <mesh position={[0, 0, 0]}><boxGeometry args={[0.24, 0.05, 0.13]} /><Surface color="#39464f" glow={0.2} /></mesh>
          {[-0.09, 0.09].map((x) => (
            <mesh key={x} position={[x, 0.04, 0.03]}><cylinderGeometry args={[0.006, 0.009, 0.04, 8]} /><Surface color="#f7b733" /></mesh>
          ))}
          <mesh position={[0.1, 0.09, -0.06]}><cylinderGeometry args={[0.003, 0.004, 0.16, 6]} /><Surface color="#c9ced2" kind="metal" /></mesh>
          {/* The picture stands up toward the holder. */}
          <group ref={panel} position={[0, 0.115, -0.075]} rotation={[-0.35, 0, 0]}>
            <mesh position={[0, 0, -0.006]}><boxGeometry args={[0.31, 0.185, 0.01]} /><Surface color="#22313a" glow={0.2} /></mesh>
            <Screen texture={live.texture} on={on} at={[0, 0]} width={0.29} bare />
          </group>
          <mesh position={[0, 0.06, 0]}><boxGeometry args={[0.34, 0.26, 0.26]} /><meshBasicMaterial transparent opacity={0} depthWrite={false} colorWrite={false} /></mesh>
        </group>
      </Tool>
      <Table />
    </>
  )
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
