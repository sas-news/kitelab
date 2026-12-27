import { Text } from '@react-three/drei'
import { useFrame, useThree } from '@react-three/fiber'
import { Interactable, useXRift } from '@xrift/world-components'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { type Group, MathUtils, type Mesh, Plane, type Ray, Raycaster, Vector2, Vector3 } from 'three'
import { COLORS, FONT_PATH } from '../constants'
import type { Side } from '../platform/hands'
import { pointers } from '../platform/pointer'
import type { Rig } from '../rig'
import { type Slide, valueAt } from '../settings'
import { Surface } from './Surface'

const CENTRE = new Vector2(0, 0), SIDES = ['left', 'right'] as const
/** The whole of a slider, and the part below the words that takes hold. */
export const SLIDER_TALL = 0.118
const PAD = 0.05
/** What can be taken hold of lies evenly about the track, as far as the next row allows. */
const GRIP_TALL = 0.084
/** Where the front of the knob is. Aim is taken at what one sees, so it is measured there and not on the board behind: from aside and above the two are not in the same place. */
const FRONT = 0.008
const KNOB = 0.024
/** The track, below the words. */
const LOW = -0.022
/** The platform's own reach. */
const REACH = 3.5
/** How long to go by the player's own hand before believing what comes back. */
const SETTLE = 0.6

interface Props {
  rig: Rig
  id: string
  slide: Pick<Slide, 'label' | 'range' | 'step' | 'show'>
  value: number
  at: [number, number]
  width: number
  /** Called along the way; `done` once it is let go. */
  onChange: (value: number, done: boolean) => void
}
/** What has hold of the knob: a controller, the crosshair with a button held, or a finger on the screen. */
type Hold = Side | 'crosshair' | 'finger'

/**
 * A number on a track. Pressed beside the knob, the knob comes there at once; pressed on it, it stays
 * under the hand as it was taken. Either way it goes along for as long as the button, finger or
 * trigger is down, however far one strays above or below. XRift says only that a button was
 * pressed, not where: that is worked out here.
 */
export function BoardSlider({ rig, id, slide, value, at, width, onChange }: Props) {
  const { baseUrl } = useXRift()
  const { gl, camera: eye } = useThree()
  const face = useRef<Group>(null), knob = useRef<Mesh>(null)
  /** Shown instead of the given value while it is being changed, and until the change has come through. */
  const [own, setOwn] = useState<number | null>(null)
  const length = width - PAD * 2
  const t = useMemo(() => ({
    caster: new Raycaster(), plane: new Plane(), hit: new Vector3(), normal: new Vector3(), hold: null as Hold | null, asked: false, pressed: null as { hold: Hold; where: number } | null, from: 0, begun: 0, where: 0, sent: NaN, rest: 0, down: { left: true, right: true }, finger: 0, hover: false,
  }), [])
  useEffect(() => pointers.watch(), [])

  /** How far along the track this ray meets the slider, 0 to 1 between its ends; null when it goes past. */
  const meet = useCallback((ray: Ray, held: boolean): number | null => {
    const node = face.current
    if (!node) return null
    node.updateWorldMatrix(true, false)
    t.normal.set(0, 0, 1).transformDirection(node.matrixWorld)
    t.plane.setFromNormalAndCoplanarPoint(t.normal, node.localToWorld(t.hit.set(0, LOW, FRONT)))
    if (ray.direction.dot(t.normal) > -0.05 || !ray.intersectPlane(t.plane, t.hit)) return null
    const far = ray.origin.distanceTo(t.hit)
    node.worldToLocal(t.hit)
    if (!held && (far > REACH + 0.3 || Math.abs(t.hit.x) > width / 2 || Math.abs(t.hit.y - LOW) > GRIP_TALL / 2)) return null
    return t.hit.x / length + 0.5
  }, [length, t, width])

  // On a flat screen it counts where one was pointing in the picture one saw when pressing: by
  // the next frame the view may have moved on. A headset's hands are looked at frame by frame.
  const press = useCallback(() => {
    t.asked = true
    t.pressed = null
    if (rig.inVR) return
    t.caster.setFromCamera(CENTRE, eye)
    const where = meet(t.caster.ray, false)
    if (where !== null) { t.pressed = { hold: 'crosshair', where }; return }
    if (pointers.id === null) return
    pointers.cast(t.caster, eye, gl.domElement)
    const touched = meet(t.caster.ray, false)
    if (touched !== null) t.pressed = { hold: 'finger', where: touched }
  }, [t, rig, eye, gl, meet])

  const [min, max] = slide.range, shown = own ?? value
  const partOf = (v: number) => MathUtils.clamp((v - min) / (max - min), 0, 1)

  useFrame(({ camera }, delta) => {
    const take = (hold: Hold, where: number) => { t.hold = hold; t.from = t.where = where; t.begun = Math.abs(where - partOf(shown)) * length < KNOB * 1.3 ? partOf(shown) : MathUtils.clamp(where, 0, 1); t.sent = shown }
    const crosshair = () => { t.caster.setFromCamera(CENTRE, camera); return t.caster.ray }
    const finger = () => { pointers.cast(t.caster, camera, gl.domElement); return t.caster.ray }
    let hover = false, once = false
    if (rig.inVR) {
      for (const side of SIDES) {
        const hand = rig.hands[side], was = t.down[side]
        t.down[side] = hand.trigger > (was ? 0.3 : 0.55)
        // A hand with something in it uses that.
        const free = hand.tracked && !rig.flights.some((f) => f.held && f.hand === side) && !rig.inHand.some((h) => h.hand === side)
        if (!free || t.hold !== null) continue
        const where = meet(hand.ray, false)
        hover ||= where !== null
        if (where === null || !((t.down[side] && !was) || t.asked)) continue
        take(side, where)
        // A pinch without a trigger to read: the press is all there is.
        once = !t.down[side]
      }
    } else if (t.hold === null) {
      hover = meet(crosshair(), false) !== null
      if (t.pressed) {
        take(t.pressed.hold, t.pressed.where)
        t.finger = pointers.id ?? -1
        once = pointers.id === null
      }
    }
    t.asked = false
    t.pressed = null

    if (t.hold !== null) {
      const { hold } = t, side = hold === 'left' || hold === 'right' ? hold : null
      const ends = once || (side ? !rig.inVR || !rig.hands[side].tracked || !t.down[side] : rig.inVR || pointers.id !== t.finger)
      if (!ends) {
        const where = meet(side ? rig.hands[side].ray : hold === 'finger' ? finger() : crosshair(), true)
        // A held-out arm trembles.
        if (where !== null) t.where += (where - t.where) * (side ? 1 - Math.exp(-delta * 18) : 1)
      }
      // Up to half a knob off it stays that much off; beyond the ends it waits there for the hand.
      const next = valueAt(slide, t.begun + t.where - t.from)
      if (next !== t.sent || ends) {
        t.sent = ends ? NaN : next
        setOwn(next)
        onChange(next, ends)
      }
      t.rest = SETTLE
      if (ends) t.hold = null
      hover = true
    } else if (own !== null && ((t.rest -= delta) < 0 || Math.abs(own - value) < 1e-6)) setOwn(null)
    if (hover !== t.hover) t.hover = hover
    knob.current?.scale.setScalar(MathUtils.lerp(knob.current.scale.x, t.hold ? 1.45 : t.hover ? 1.2 : 1, 1 - Math.exp(-delta * 16)))
  })

  const x = (partOf(shown) - 0.5) * length
  const style = { font: `${baseUrl}${FONT_PATH}`, anchorY: 'middle' as const }
  return (
    <group position={[at[0], at[1], 0]}>
      <mesh position={[0, 0, 0.004]}><boxGeometry args={[width, SLIDER_TALL, 0.016]} /><Surface color="#ebe3cd" kind="paper" glow={0.25} /></mesh>
      <Text {...style} fontSize={0.036} color="#59656d" position={[-width / 2 + 0.03, 0.034, 0.016]} anchorX="left">{slide.label}</Text>
      <Text {...style} fontSize={0.042} color={COLORS.navy} position={[width / 2 - 0.03, 0.034, 0.016]} anchorX="right">{slide.show(shown)}</Text>
      <group ref={face} position={[0, 0, 0.014]}>
        <group position={[0, LOW, 0]}><Interactable id={id} onInteract={press} interactionText={slide.label}>
          <mesh position={[0, 0, -0.002]}><boxGeometry args={[width, GRIP_TALL, 0.004]} /><Surface color="#ebe3cd" kind="paper" glow={0.25} /></mesh>
        </Interactable></group>
        <mesh position={[0, LOW, 0.002]}><planeGeometry args={[length, 0.014]} /><meshBasicMaterial color="#b9b29c" /></mesh>
        <mesh position={[(x - length / 2) / 2, LOW, 0.003]} scale={[Math.max(1e-4, x + length / 2), 1, 1]}><planeGeometry args={[1, 0.014]} /><meshBasicMaterial color={COLORS.navy} /></mesh>
        <mesh ref={knob} position={[x, LOW, FRONT / 2 + 0.001]} rotation={[Math.PI / 2, 0, 0]}><cylinderGeometry args={[KNOB, KNOB, FRONT - 0.002, 24]} /><Surface color={COLORS.red} glow={0.3} /></mesh>
      </group>
    </group>
  )
}
