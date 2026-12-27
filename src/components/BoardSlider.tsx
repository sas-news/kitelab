import { Text } from '@react-three/drei'
import { useFrame } from '@react-three/fiber'
import { Interactable, useXRift } from '@xrift/world-components'
import { useCallback, useMemo, useRef, useState } from 'react'
import { type Camera, type Group, type Mesh, Plane, Ray, Raycaster, Vector2, Vector3 } from 'three'
import { COLORS, FONT_PATH } from '../constants'
import type { Side } from '../platform/hands'
import type { Rig } from '../rig'
import { type Slide, valueAt } from '../settings'
import { Surface } from './Surface'

const CENTRE = new Vector2(0, 0), SIDES = ['left', 'right'] as const
const PAD = 0.045, TALL = 0.088
/** The trigger as it is read here may lag a moment behind the platform's own press. */
const GRACE = 0.25

interface Props {
  rig: Rig
  id: string
  slide: Pick<Slide, 'label' | 'range' | 'step' | 'show'>
  value: number
  at: [number, number]
  width: number
  onChange: (value: number) => void
}

/**
 * A number to point at. XRift tells a button only that it was pressed, not where; so the slider
 * works that out itself, along the crosshair or the controller. A press puts it where one points,
 * and in VR it goes along for as long as the trigger is held. Where it would go shows beforehand.
 */
export function BoardSlider({ rig, id, slide, value, at, width, onChange }: Props) {
  const { baseUrl } = useXRift()
  const face = useRef<Group>(null), ghost = useRef<Mesh>(null)
  const [aimed, setAimed] = useState<number | null>(null)
  const length = width - PAD * 2
  const t = useMemo(() => ({ caster: new Raycaster(), ray: new Ray(), plane: new Plane(), hit: new Vector3(), normal: new Vector3(), drag: null as Side | null, since: 0, sent: NaN, camera: null as Camera | null }), [])

  /** How far along the track this ray meets the slider; null when it goes past. */
  const meet = useCallback((ray: Ray, loose = false): number | null => {
    const node = face.current
    if (!node) return null
    node.updateWorldMatrix(true, false)
    t.normal.set(0, 0, 1).transformDirection(node.matrixWorld)
    t.plane.setFromNormalAndCoplanarPoint(t.normal, t.hit.setFromMatrixPosition(node.matrixWorld))
    if (ray.direction.dot(t.normal) > 0 || !ray.intersectPlane(t.plane, t.hit)) return null
    const reach = ray.origin.distanceTo(t.hit)
    node.worldToLocal(t.hit)
    if (!loose && (reach > 6 || Math.abs(t.hit.x) > width / 2 || Math.abs(t.hit.y) > TALL / 2 + 0.008)) return null
    return t.hit.x / length + 0.5
  }, [length, t, width])
  const put = useCallback((where: number) => {
    const next = valueAt(slide, where)
    if (next !== t.sent) { t.sent = next; onChange(next) }
  }, [onChange, slide, t])
  const press = useCallback(() => {
    t.sent = NaN
    if (rig.inVR) {
      // The hand whose trigger it was, if both happen to point here.
      const [side] = SIDES.filter((s) => rig.hands[s].tracked && meet(rig.hands[s].ray) !== null).sort((a, b) => rig.hands[b].trigger - rig.hands[a].trigger)
      if (!side) return
      t.drag = side
      t.since = 0
      put(meet(rig.hands[side].ray)!)
    } else if (t.camera) {
      t.caster.setFromCamera(CENTRE, t.camera)
      const where = meet(t.caster.ray)
      if (where !== null) put(where)
    }
  }, [meet, put, rig, t])

  useFrame(({ camera }, delta) => {
    t.camera = camera
    let where: number | null = null
    if (rig.inVR) {
      if (t.drag) {
        const hand = rig.hands[t.drag]
        t.since += delta
        if (!hand.tracked || (hand.trigger < 0.3 && t.since > GRACE)) t.drag = null
        else { where = meet(hand.ray, true); if (where !== null) put(where) }
      } else for (const side of SIDES) where ??= rig.hands[side].tracked ? meet(rig.hands[side].ray) : null
    } else {
      t.caster.setFromCamera(CENTRE, camera)
      where = meet(t.caster.ray)
    }
    const next = where === null ? null : valueAt(slide, where)
    if (next !== aimed) setAimed(next)
  })

  const [min, max] = slide.range, place = (v: number) => (Math.min(1, Math.max(0, (v - min) / (max - min))) - 0.5) * length
  const x = place(value), style = { font: `${baseUrl}${FONT_PATH}`, anchorY: 'middle' as const, fontSize: 0.036 }
  const moving = aimed !== null && Math.abs(aimed - value) > 1e-6
  return (
    <group ref={face} position={[at[0], at[1], 0.012]}>
      <Interactable id={id} onInteract={press} interactionText={`${slide.label}をここに合わせる`}>
        <mesh position={[0, 0, -0.008]}><boxGeometry args={[width, TALL, 0.016]} /><Surface color="#ebe3cd" kind="paper" glow={0.25} /></mesh>
      </Interactable>
      <Text {...style} color="#59656d" position={[-width / 2 + 0.03, 0.02, 0.004]} anchorX="left">{slide.label}</Text>
      <Text {...style} color={moving ? COLORS.red : COLORS.navy} position={[width / 2 - 0.03, 0.02, 0.004]} anchorX="right">{slide.show(moving ? aimed : value)}</Text>
      <mesh position={[0, -0.02, 0.002]}><planeGeometry args={[length, 0.01]} /><meshBasicMaterial color="#b9b29c" /></mesh>
      <mesh position={[(x - length / 2) / 2, -0.02, 0.003]} scale={[Math.max(1e-4, x + length / 2), 1, 1]}><planeGeometry args={[1, 0.01]} /><meshBasicMaterial color={COLORS.navy} /></mesh>
      <mesh position={[x, -0.02, 0.006]} rotation={[Math.PI / 2, 0, 0]}><cylinderGeometry args={[0.017, 0.017, 0.014, 20]} /><Surface color={COLORS.navy} glow={0.3} /></mesh>
      <mesh ref={ghost} visible={moving} position={[place(aimed ?? value), -0.02, 0.014]}><ringGeometry args={[0.013, 0.019, 24]} /><meshBasicMaterial color={COLORS.red} /></mesh>
    </group>
  )
}
