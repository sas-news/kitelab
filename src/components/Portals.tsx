import { Text, useFBO } from '@react-three/drei'
import { useFrame, useThree } from '@react-three/fiber'
import { Interactable, LAYERS, useTeleport, useXRift } from '@xrift/world-components'
import { useCallback, useEffect, useMemo, useRef } from 'react'
import { type Group, HalfFloatType, type MeshBasicMaterial, PerspectiveCamera, Shape, ShapeGeometry, Vector3 } from 'three'
import { COLORS, FONT_PATH, SPAWN } from '../constants'
import { useLook } from '../graphics'
import { PLACE_LIST, type Place, PLACES } from '../places'
import { forEyesOnly, renderView } from '../platform/view'
import type { Rig } from '../rig'
import { Surface } from './Surface'

/** At the same spot in either place, so that one knows where to find the way back: ahead and to the left, over the board. */
const AT = new Vector3(-8, 0, -9.5), TURN = Math.atan2(-AT.x, SPAWN[2] - AT.z)
const HALF = 1.15, TALL = 3.1
/** The picture in the gate is renewed this often, but only for somebody near enough to care. */
const RENEW = 5, CARE = 32, NEAR = 12
const NAMES = { field: 'もとの凧あげ場へ', town: '壁の街へ（上級）' } as const
const NOTES = { field: '', town: '高さ50mの壁をこえて、外の海をとる' } as const

/** A gate in each place that leads to the other. Walk in, or press it; only whoever does so goes. */
export function Portals({ rig }: { rig: Rig }) {
  return PLACE_LIST.map((from) => <Portal key={from.id} rig={rig} from={from} to={from.id === 'field' ? PLACES.town : PLACES.field} />)
}

function Portal({ rig, from, to }: { rig: Rig; from: Place; to: Place }) {
  const { baseUrl } = useXRift(), { teleport } = useTeleport(), { gl, scene } = useThree(), { graphics, hour, guides } = useLook(), real = graphics === 'real'
  const film = useFBO(384, 512, { samples: 4, depthBuffer: true, type: HalfFloatType })
  const pane = useRef<Group>(null)
  const state = useMemo(() => {
    const lens = new PerspectiveCamera(62, HALF * 2 / TALL, 0.25, 1500), arch = new Shape()
    lens.layers.disable(LAYERS.FIRST_PERSON_ONLY); lens.layers.enable(LAYERS.THIRD_PERSON_ONLY)
    // A round-headed doorway.
    arch.moveTo(-HALF, 0); arch.lineTo(HALF, 0); arch.lineTo(HALF, TALL - HALF); arch.absarc(0, TALL - HALF, HALF, 0, Math.PI); arch.lineTo(-HALF, 0)
    const door = new ShapeGeometry(arch, 20), p = door.getAttribute('position'), uv = door.getAttribute('uv')
    for (let i = 0; i < p.count; i += 1) uv.setXY(i, p.getX(i) / HALF / 2 + 0.5, p.getY(i) / TALL)
    return { lens, door, since: RENEW - 1.5, gone: 0, at: new Vector3(), drawn: false }
  }, [])
  useEffect(() => () => state.door.dispose(), [state])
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
  useFrame((_, delta) => {
    state.gone = Math.max(0, state.gone - delta)
    if (!rig.root || rig.place.id !== from.id) return
    const { eye } = rig, x = eye.x - from.x - AT.x, z = eye.z - AT.z, far = Math.hypot(x, z)
    if (Math.abs(x * Math.cos(TURN) - z * Math.sin(TURN)) < HALF * 0.85 && Math.abs(x * Math.sin(TURN) + z * Math.cos(TURN)) < 0.45) { go(); return }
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
  const stone = '#a79d8a', font = `${baseUrl}${FONT_PATH}`
  return (
    <group position={[from.x + AT.x, 0, AT.z]} rotation={[0, TURN, 0]}>
      {[-1, 1].map((s) => <mesh key={s} position={[s * (HALF + 0.24), (TALL - HALF) / 2, 0]}><boxGeometry args={[0.46, TALL - HALF, 0.6]} /><Surface color={stone} kind="paper" /></mesh>)}
      {Array.from({ length: 9 }, (_, i) => (i + 0.5) / 9 * Math.PI).map((a) => (
        <mesh key={a} position={[Math.cos(a) * (HALF + 0.24), TALL - HALF + Math.sin(a) * (HALF + 0.24), 0]} rotation={[0, 0, a]}><boxGeometry args={[0.46, 0.52, 0.62]} /><Surface color={stone} kind="paper" /></mesh>
      ))}
      <mesh position={[0, 0.04, 0]}><boxGeometry args={[HALF * 2 + 1.3, 0.08, 1.2]} /><Surface color="#8d8475" kind="paper" /></mesh>
      <Interactable id={`kitelab-portal-${to.id}`} onInteract={go} interactionText={NAMES[to.id]}>
        <mesh position={[0, TALL / 2, 0]}><boxGeometry args={[HALF * 2 + 0.9, TALL + 0.8, 0.5]} /><meshBasicMaterial transparent opacity={0} depthWrite={false} colorWrite={false} /></mesh>
      </Interactable>
      <group ref={pane} position={[0, 0.08, 0.02]}><mesh geometry={state.door}><meshBasicMaterial key={String(real)} color="#5f7f96" toneMapped={real} fog={false} /></mesh></group>
      <mesh position={[0, 0.08, -0.02]} rotation={[0, Math.PI, 0]} geometry={state.door}><Surface color="#6d6557" /></mesh>
      <mesh position={[0, TALL + 0.98, 0.1]}><boxGeometry args={[3.3, NOTES[to.id] && guides ? 0.78 : 0.52, 0.06]} /><Surface color={COLORS.paper} kind="paper" glow={0.3} /></mesh>
      <Text font={font} fontSize={0.27} color={COLORS.red} position={[0, TALL + (NOTES[to.id] && guides ? 1.1 : 0.98), 0.14]} anchorY="middle">{NAMES[to.id]}</Text>
      {NOTES[to.id] !== '' && guides && <Text font={font} fontSize={0.135} color={COLORS.ink} position={[0, TALL + 0.79, 0.14]} anchorY="middle">{NOTES[to.id]}</Text>}
    </group>
  )
}
