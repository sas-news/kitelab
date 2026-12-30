import { Text, useFBO } from '@react-three/drei'
import { useXRift } from '@xrift/world-components'
import { useFrame } from '@react-three/fiber'
import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  Euler, type Group, HalfFloatType, MathUtils, Matrix4, type Mesh, type PerspectiveCamera as Eye, PerspectiveCamera, Quaternion, ShaderMaterial, Vector3,
} from 'three'
import { FONT_PATH } from '../constants'
import { useLook } from '../graphics'
import { forEyesOnly, renderView } from '../platform/view'
import { ZoomInput } from '../platform/zoom'
import { TABLE } from '../lobby'
import { PLACE_LIST } from '../places'
import type { Rig } from '../rig'
import { Surface } from './Surface'
import { Supply } from './Tool'

/** What a press goes through, and how far one can turn by wheel, fingers or stick. */
const POWERS = [4, 8, 16], RANGE = [2, 20] as const
/** Seconds that the power is shown once it has been changed. */
const TELLS = 1.6
/** Held to the eyes in VR: the stick is for these then, and not for a transmitter in the other hand. */
export const glassesUp = { on: false }
/** How near the eyes they work, in VR. */
const NEAR_EYES = 0.3
/** The picture is this wide for its height, enough for two circles side by side. */
const WIDE = 1.6
const HOME = { x: TABLE.at[0] - 0.02, y: 0.785, z: TABLE.at[2] - 0.3 }, REST = new Euler(0, -Math.PI / 2 - 0.3, 0)
/** Held from below, so they turn about the hand and not about their own middle. */
const ABOVE = [0, 0.025, -0.02] as const

/** Binoculars: held to the eyes they fill the view, 4 to 16 times nearer. The use button changes the power, and so does whatever the device has to zoom with. */
export function Glasses({ rig }: { rig: Rig }) {
  const hud = useRef<Group>(null), quad = useRef<Mesh>(null)
  const bodies = useMemo(() => new Map<string, Group>(), [])
  const target = useFBO(1024, 640, { samples: 4, depthBuffer: true, type: HalfFloatType })
  const state = useMemo(() => ({
    power: POWERS[1]!, told: 0, zoom: POWERS[1]!, on: false, lens: new PerspectiveCamera(5, WIDE, 0.3, 1500), m: new Matrix4(), p: new Vector3(), q: new Quaternion(), s: new Vector3(), at: new Vector3(),
    material: new ShaderMaterial({
      transparent: true, depthTest: false, depthWrite: false,
      uniforms: { uView: { value: null }, uHalf: { value: 1 }, uSize: { value: new Vector3() }, uDark: { value: 1 } },
      vertexShader: 'varying vec2 vAt; void main() { vAt = position.xy * 2.0; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: /* glsl */`
        varying vec2 vAt; uniform sampler2D uView; uniform vec3 uSize; uniform float uDark;
        void main() {
          // uSize: half width, half height, and how far each eye's circle stands off the middle, in radii.
          vec2 p = vAt * uSize.xy;
          float r = min(distance(p, vec2(uSize.z, 0.0)), distance(p, vec2(-uSize.z, 0.0)));
          float inside = 1.0 - smoothstep(0.985, 1.0, r);
          vec3 view = texture2D(uView, vec2(p.x / ${WIDE.toFixed(2)}, p.y) * 0.5 + 0.5).rgb * (1.0 - 0.55 * smoothstep(0.75, 1.0, r));
          gl_FragColor = vec4(mix(vec3(0.004), view, inside), max(inside, uDark));
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    }),
  }), [])
  // The computed light of the better graphics is brighter than a screen; three's own curve brings it down, as for the rest of the view.
  const real = useLook().graphics === 'real'
  useEffect(() => { state.material.toneMapped = real; state.material.needsUpdate = true }, [real, state])
  useEffect(() => () => state.material.dispose(), [state])
  useEffect(() => forEyesOnly(hud.current), [])
  const next = useCallback(() => { state.power = POWERS.find((p) => p > state.power + 0.5) ?? POWERS[0]!; state.told = TELLS }, [state])
  const nearer = useMemo(() => new ZoomInput(), []), { baseUrl } = useXRift(), [says, setSays] = useState('')
  useEffect(() => () => { nearer.listen(false); glassesUp.on = false }, [nearer])

  useFrame(({ camera, gl, scene }, delta) => {
    const group = hud.current, screen = quad.current
    if (!group || !screen || !rig.root) return
    const eye = camera as Eye, { lens, m, p, q, s, at, material } = state
    eye.updateWorldMatrix(true, false)
    eye.matrixWorld.decompose(p, q, s)
    // In VR a pair in either hand will do, once it is held to the eyes.
    let on = rig.tool === 'glasses', used = ''
    if (rig.inVR) {
      on = false
      for (const { id, kind } of rig.inHand) if (kind === 'glasses' && (bodies.get(id)?.getWorldPosition(at).distanceTo(p) ?? Infinity) < NEAR_EYES) { on = true; used = id }
    }
    group.visible = on
    glassesUp.on = on && rig.inVR
    nearer.listen(on && !rig.inVR)
    const by = on ? nearer.take(delta, rig.inVR ? rig.hands.right.stick : undefined) : 1
    if (Math.abs(by - 1) > 1e-4) { state.power = MathUtils.clamp(state.power * by, ...RANGE); state.told = TELLS }
    state.told = on ? Math.max(0, state.told - delta) : 0
    const word = state.told > 0 ? `${state.power.toFixed(state.power < 10 ? 1 : 0)}倍` : ''
    if (word !== says) setSays(word)
    // Right before the eyes the barrels would only be in the way.
    for (const [id, body] of bodies) body.children[0]!.visible = id !== used
    if (!on) { state.on = false; return }
    group.matrix.copy(m.copy(rig.root.matrixWorld).invert()).multiply(eye.matrixWorld)
    group.matrixWorldNeedsUpdate = true

    const halfH = rig.inVR ? 0.62 : Math.tan(MathUtils.degToRad(eye.fov / 2)), halfW = rig.inVR ? 0.62 * WIDE : halfH * eye.aspect
    // Two overlapping circles where there is room, one on a phone held upright.
    const apart = rig.inVR || eye.aspect > 1.2 ? 0.5 : 0
    const radius = rig.inVR ? 0.4 : Math.min(halfH * 0.88, halfW * 0.96 / (1 + apart))
    screen.scale.set(halfW * 2, halfH * 2, 1)
    const words = group.children[1]!
    words.position.y = -radius * 0.78
    words.scale.setScalar(radius * 0.11)
    ;(material.uniforms.uSize!.value as Vector3).set(halfW / radius, halfH / radius, apart)
    material.uniforms.uView!.value = target.texture
    // Darkness all round is only for a flat screen: in a headset it would feel like a blindfold.
    material.uniforms.uDark!.value = rig.inVR ? 0 : 1

    state.zoom += (state.power - state.zoom) * (1 - Math.exp(-8 * delta))
    lens.position.copy(p)
    // Steadies the hands a little, the more the higher the power.
    if (state.on) lens.quaternion.slerp(q, 1 - Math.exp(-delta * 110 / state.zoom))
    else lens.quaternion.copy(q)
    state.on = true
    lens.fov = MathUtils.radToDeg(2 * Math.atan(radius / state.zoom))
    lens.updateProjectionMatrix()
    lens.updateMatrixWorld()
    renderView(gl, scene, lens, target)
  })

  return (
    <>
      <group ref={hud} matrixAutoUpdate={false} visible={false}>
        <mesh ref={quad} position={[0, 0, -1]} material={state.material} renderOrder={990} frustumCulled={false}><planeGeometry args={[1, 1]} /></mesh>
        <group position={[0, 0, -1]}><Suspense fallback={null}><Text font={`${baseUrl}${FONT_PATH}`} fontSize={1} color="#ffe49a" outlineColor="#22313a" outlineWidth="9%" anchorY="middle" renderOrder={1002} material-depthTest={false} material-fog={false} material-toneMapped={false}>{says}</Text></Suspense></group>
      </group>
      {PLACE_LIST.map(({ id: place, x }) => <Supply key={place} name={place === 'field' ? 'glasses' : `glasses-${place}`} rig={rig} kind="glasses" home={{ ...HOME, x: HOME.x + x }} rest={REST} onTap={next}>{(id) => (
        <group ref={(node) => { if (node) bodies.set(id, node); else bodies.delete(id) }}>
          <group position={ABOVE}>
          {[-0.036, 0.036].map((x) => (
            <group key={x} position={[x, 0, 0]} rotation={[Math.PI / 2, 0, 0]}>
              <mesh position={[0, -0.035, 0]}><cylinderGeometry args={[0.024, 0.032, 0.09, 18]} /><Surface color="#22313a" glow={0.15} /></mesh>
              <mesh position={[0, 0.035, 0]}><cylinderGeometry args={[0.018, 0.022, 0.05, 18]} /><Surface color="#39464f" glow={0.15} /></mesh>
              <mesh position={[0, -0.081, 0]}><cylinderGeometry args={[0.027, 0.027, 0.002, 18]} /><Surface color="#6fb7d8" glow={0.4} /></mesh>
            </group>
          ))}
          <mesh position={[0, 0.004, -0.005]}><boxGeometry args={[0.04, 0.018, 0.05]} /><Surface color="#c8642a" glow={0.2} /></mesh>
          </group>
          <mesh><boxGeometry args={[0.26, 0.2, 0.26]} /><meshBasicMaterial visible={false} /></mesh>
        </group>
      )}</Supply>)}
    </>
  )
}
