import { Text, useFBO } from '@react-three/drei'
import { useFrame, useThree } from '@react-three/fiber'
import { Interactable, LAYERS, useTeleport, useXRift } from '@xrift/world-components'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  BoxGeometry, BufferGeometry, Color, ExtrudeGeometry, Float32BufferAttribute, type Group, HalfFloatType, type MeshBasicMaterial, PerspectiveCamera, Shape, ShapeGeometry, Vector3,
} from 'three'
import { COLORS, FONT_PATH, SPAWN } from '../constants'
import { useLook } from '../graphics'
import { PLACE_LIST, type Place, PLACES } from '../places'
import { forEyesOnly, renderView } from '../platform/view'
import type { Rig } from '../rig'
import { InPlace } from './InPlace'
import { Steady } from './Steady'
import { Surface } from './Surface'

/** At the same spot in either place, so that one knows where to find the way back: ahead and to the left, over the board. */
const AT = new Vector3(-3.7, 0, -13.5), TURN = Math.atan2(-AT.x, SPAWN[2] - AT.z)
const HALF = 1.15, TALL = 3.1
/** Clear above its sign. */
export const OVER_GATE = new Vector3(AT.x, TALL + 1.75, AT.z)
/** The arch rests at this height on its piers, as broad as they are, and is made of so many stones. */
const SPRING = TALL - HALF, RIM = 0.48, STONES = 11, STONE = '#a79d8a'
/** All that is of stone, in one piece: the arch, cut round inside and out, with the stone in the middle standing out a little; its piers; and the step. */
function masonry(): BufferGeometry {
  const position: number[] = [], normal: number[] = [], color: number[] = [], tint = new Color()
  const add = (g: BufferGeometry, tone: string, x = 0, y = 0) => {
    const flat = g.index ? g.toNonIndexed() : g, p = flat.getAttribute('position'), n = flat.getAttribute('normal')
    tint.set(tone)
    for (let i = 0; i < p.count; i += 1) { position.push(p.getX(i) + x, p.getY(i) + y, p.getZ(i)); normal.push(n.getX(i), n.getY(i), n.getZ(i)); color.push(tint.r, tint.g, tint.b) }
  }
  for (let i = 0; i < STONES; i += 1) {
    const from = i / STONES * Math.PI, to = (i + 1) / STONES * Math.PI, key = i === (STONES - 1) / 2, deep = key ? 0.72 : 0.6, s = new Shape()
    s.absarc(0, 0, HALF + RIM + (key ? 0.1 : 0), from, to, false); s.absarc(0, 0, HALF - (key ? 0.04 : 0), to, from, true); s.closePath()
    add(new ExtrudeGeometry(s, { depth: deep, bevelEnabled: false, curveSegments: 6 }).translate(0, 0, -deep / 2), key ? '#c2b8a3' : i % 2 ? '#b0a693' : STONE, 0, SPRING)
  }
  for (const x of [-HALF - RIM / 2, HALF + RIM / 2]) {
    add(new BoxGeometry(RIM, SPRING, 0.6), STONE, x, SPRING / 2)
    add(new BoxGeometry(RIM + 0.14, 0.4, 0.74), '#978d7b', x, 0.2)
    add(new BoxGeometry(RIM + 0.12, 0.16, 0.72), '#b8ae9a', x, SPRING - 0.02)
  }
  add(new BoxGeometry(HALF * 2 + 1.3, 0.08, 1.2), '#8d8475', 0, 0.04)
  const whole = new BufferGeometry()
  for (const [name, list] of [['position', position], ['normal', normal], ['color', color]] as const) whole.setAttribute(name, new Float32BufferAttribute(list, 3))
  return whole
}
/** The picture in the gate is renewed this often, but only for somebody near enough to care. */
const RENEW = 5, CARE = 32, NEAR = 12
const NAMES = { field: 'もとの凧あげ場へ', town: '壁の街へ（上級）' } as const
const NOTES = { field: '', town: '高さ50mの壁のむこうを見にいこう' } as const

/** Deep enough into the arch to be going through. */
const DEEP = 0.45
/**
 * Whether somebody walks in on purpose: from the front, where the sign is and the picture, and
 * looking where they go. Flying a kite one often walks backwards with the eyes on the sky.
 */
export class Doorway {
  /** Last seen before it, and not behind. */
  before = false
  /** `side`, `out`: where the eyes are, to the side of the middle and out before the gate; `ahead`: how much of the look goes in. */
  enters(side: number, out: number, ahead: number): boolean {
    const within = Math.abs(side) < HALF * 0.85 && Math.abs(out) < DEEP
    if (!within) this.before = out > 0
    return within && this.before && ahead > 0.3
  }
}

/** A gate in each place that leads to the other. Walk in, or press it; only whoever does so goes. */
export function Portals({ rig }: { rig: Rig }) {
  return PLACE_LIST.map((from) => <InPlace key={from.id} rig={rig} at={() => from}><Portal rig={rig} from={from} to={from.id === 'field' ? PLACES.town : PLACES.field} /></InPlace>)
}

function Portal({ rig, from, to }: { rig: Rig; from: Place; to: Place }) {
  const { baseUrl } = useXRift(), { teleport } = useTeleport(), { gl, scene } = useThree(), { graphics, hour, guides } = useLook(), real = graphics === 'real'
  const film = useFBO(384, 512, { samples: 4, depthBuffer: true, type: HalfFloatType })
  const pane = useRef<Group>(null), [front, setFront] = useState(true)
  const state = useMemo(() => {
    const lens = new PerspectiveCamera(62, HALF * 2 / TALL, 0.25, 1500), arch = new Shape()
    lens.layers.disable(LAYERS.FIRST_PERSON_ONLY); lens.layers.enable(LAYERS.THIRD_PERSON_ONLY)
    // A round-headed doorway.
    arch.moveTo(-HALF, 0); arch.lineTo(HALF, 0); arch.lineTo(HALF, TALL - HALF); arch.absarc(0, TALL - HALF, HALF, 0, Math.PI); arch.lineTo(-HALF, 0)
    const door = new ShapeGeometry(arch, 20), p = door.getAttribute('position'), uv = door.getAttribute('uv')
    for (let i = 0; i < p.count; i += 1) uv.setXY(i, p.getX(i) / HALF / 2 + 0.5, p.getY(i) / TALL)
    return { lens, door, stones: masonry(), since: RENEW - 1.5, gone: 0, at: new Vector3(), look: new Vector3(), way: new Doorway(), drawn: false }
  }, [])
  useEffect(() => () => { state.door.dispose(); state.stones.dispose() }, [state])
  useEffect(() => forEyesOnly(pane.current), [])
  // Another light on the other side as well.
  useEffect(() => { state.since = RENEW - 0.5 }, [state, real, hour])
  const go = useCallback(() => {
    if (!rig.root || state.gone > 0) return
    state.gone = 2
    const p = state.at.set(to.x + SPAWN[0], SPAWN[1], SPAWN[2])
    rig.root.localToWorld(p)
    teleport({ position: [p.x, p.y, p.z], yaw: 0 })
  }, [rig, state, teleport, to])
  useFrame(({ camera }, delta) => {
    state.gone = Math.max(0, state.gone - delta)
    if (!rig.root || rig.place.id !== from.id) return
    const { eye } = rig, x = eye.x - from.x - AT.x, z = eye.z - AT.z, far = Math.hypot(x, z)
    const out = x * Math.sin(TURN) + z * Math.cos(TURN), look = camera.getWorldDirection(state.look), level = Math.max(1e-3, Math.hypot(look.x, look.z))
    if ((out > 0) !== front) setFront(out > 0)
    if (state.way.enters(x * Math.cos(TURN) - z * Math.sin(TURN), out, -(look.x * Math.sin(TURN) + look.z * Math.cos(TURN)) / level)) { state.way.before = false; go(); return }
    // Before the land has arrived there is nothing to show, and what is black now would stay so for a while.
    if (!rig.land) { state.since = RENEW - 0.5; return }
    state.since += delta
    if (far > CARE || state.since < RENEW || (state.drawn && far > NEAR && state.since < RENEW * 6)) return
    state.since = 0; state.drawn = true
    const { lens } = state
    // A little above the heads there, looking the way one will.
    lens.position.set(to.x - 1.5, 3.4, 7); lens.lookAt(to.x, to.id === 'town' ? 17 : 5, -40)
    rig.root.localToWorld(lens.position)
    lens.updateMatrixWorld()
    renderView(gl, scene, lens, film)
    const m = (pane.current?.children[0] as { material?: MeshBasicMaterial } | undefined)?.material
    if (m && m.map === null) { m.map = film.texture; m.color.set('#ffffff'); m.needsUpdate = true }
  })
  const font = `${baseUrl}${FONT_PATH}`
  return (
    <group position={[from.x + AT.x, 0, AT.z]} rotation={[0, TURN, 0]}>
      <mesh geometry={state.stones}><Surface color="#ffffff" kind="paper" painted /></mesh>
      <Interactable id={`kitelab-portal-${to.id}`} enabled={front} onInteract={go} interactionText={NAMES[to.id]}>
        <mesh position={[0, TALL / 2, 0]}><boxGeometry args={[HALF * 2 + 0.9, TALL + 0.8, 0.5]} /><meshBasicMaterial visible={false} /></mesh>
      </Interactable>
      <group ref={pane} position={[0, 0.08, 0.02]}><mesh geometry={state.door}><meshBasicMaterial key={String(real)} color="#5f7f96" toneMapped={real} fog={false} /></mesh></group>
      <mesh position={[0, 0.08, -0.02]} rotation={[0, Math.PI, 0]} geometry={state.door}><Surface color="#6d6557" /></mesh>
      <mesh position={[0, TALL + 0.98, 0.1]}><boxGeometry args={[3.3, NOTES[to.id] && guides ? 0.78 : 0.52, 0.06]} /><Surface color={COLORS.paper} kind="paper" glow={0.3} /></mesh>
      <Steady z={0.13}>
      <Text font={font} fontSize={0.27} color={COLORS.red} position={[0, TALL + (NOTES[to.id] && guides ? 1.1 : 0.98), 0.01]} anchorY="middle">{NAMES[to.id]}</Text>
      {NOTES[to.id] !== '' && guides && <Text font={font} fontSize={0.135} color={COLORS.ink} position={[0, TALL + 0.79, 0.01]} anchorY="middle">{NOTES[to.id]}</Text>}
      </Steady>
    </group>
  )
}
