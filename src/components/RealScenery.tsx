import { useFrame, useLoader, useThree } from '@react-three/fiber'
import { useXRift } from '@xrift/world-components'
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import {
  CircleGeometry, Color, type DirectionalLight, DoubleSide, Float32BufferAttribute, InstancedBufferAttribute, InstancedBufferGeometry, Mesh, MeshBasicMaterial, MeshLambertMaterial, type MeshStandardMaterial,
  PMREMGenerator, Scene, ShadowMaterial, SRGBColorSpace, RepeatWrapping, type Texture, TextureLoader, Vector2, Vector3,
} from 'three'
import { type Daylight, HOURS, sunOf, useLook } from '../graphics'
import { REACH } from '../land'
import { detectFlatDevice } from '../platform/device'
import type { Rig } from '../rig'
import { type Backdrop, Landscape } from './Landscape'

const PATCH = 40

function hash(i: number, j: number): number {
  let h = Math.imul(i, 0x1f123bb5) ^ Math.imul(j, 0x5f356495)
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b)
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35)
  return ((h ^ (h >>> 16)) >>> 0) / 0xffffffff
}

interface GrassUniforms {
  uTime: { value: number }; uCentre: { value: Vector3 }; uWind: { value: Vector2 }; uFull: { value: number }
  uColour: { value: Texture | null }; uNoise: { value: Texture | null }; uSunlight: { value: Vector3 }; uSkylight: { value: Vector3 }; uDrift: { value: Vector2 }; uClear: { value: number }; uSun: { value: Vector3 }
}

/**
 * Blades that always surround the viewer: every blade wraps round a square patch centred on the
 * eye. They bend with the simulated wind, whose gusts roll across; colour and light are the land's.
 */
function createGrass(count: number): { mesh: Mesh<InstancedBufferGeometry, MeshLambertMaterial>; uniforms: GrassUniforms } {
  const geometry = new InstancedBufferGeometry()
  const levels = 4
  const position: number[] = [], normal: number[] = [], index: number[] = []
  for (let i = 0; i < levels; i += 1) {
    const t = i / levels, w = 0.5 * (1 - t ** 1.6)
    position.push(-w, t, 0, w, t, 0)
    normal.push(-0.35, 0.94, 0.1, 0.35, 0.94, 0.1)
    if (i > 0) { const a = i * 2; index.push(a - 2, a - 1, a, a, a - 1, a + 1) }
  }
  position.push(0, 1, 0)
  normal.push(0, 1, 0)
  index.push(levels * 2 - 2, levels * 2 - 1, levels * 2)
  geometry.setAttribute('position', new Float32BufferAttribute(position, 3))
  geometry.setAttribute('normal', new Float32BufferAttribute(normal, 3))
  geometry.setIndex(index)
  const seeds = new Float32Array(count * 4)
  for (let i = 0; i < count; i += 1) seeds.set([hash(i, 1) * PATCH, hash(i, 2) * PATCH, hash(i, 3), hash(i, 4)], i * 4)
  geometry.setAttribute('aSeed', new InstancedBufferAttribute(seeds, 4))
  geometry.instanceCount = count
  const uniforms: GrassUniforms = {
    uTime: { value: 0 }, uCentre: { value: new Vector3() }, uWind: { value: new Vector2() }, uFull: { value: 1 },
    uColour: { value: null }, uNoise: { value: null }, uSunlight: { value: new Vector3() }, uSkylight: { value: new Vector3() }, uDrift: { value: new Vector2() }, uClear: { value: 0 }, uSun: { value: new Vector3() },
  }
  const material = new MeshLambertMaterial({ side: DoubleSide })
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms)
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', /* glsl */`#include <common>
        attribute vec4 aSeed;
        uniform float uTime, uClear; uniform vec3 uCentre, uSun; uniform vec2 uWind, uDrift; uniform sampler2D uColour, uNoise;
        varying vec3 vBlade; varying float vCloud, vThrough;`)
      .replace('#include <beginnormal_vertex>', /* glsl */`
        float turnA = aSeed.z * 6.2832;
        mat2 turn = mat2(cos(turnA), sin(turnA), -sin(turnA), cos(turnA));
        vec3 objectNormal = normal; objectNormal.xz = turn * objectNormal.xz;`)
      .replace('#include <begin_vertex>', /* glsl */`
        vec2 corner = uCentre.xz - ${(PATCH / 2).toFixed(1)};
        vec2 root = corner + mod(aSeed.xy - corner, ${PATCH.toFixed(1)});
        float gone = distance(root, uCentre.xz) / ${(PATCH / 2).toFixed(1)}, r = length(root);
        vec4 lie = textureLod(uNoise, root / 9.0, 0.0), broad = textureLod(uNoise, root.yx / 37.0, 0.0);
        // Trodden short where people stand.
        float tall = (0.05 + 0.13 * aSeed.w * aSeed.w + 0.2 * lie.b * lie.b) * (1.0 - smoothstep(0.55, 1.0, gone)) * mix(0.3, 1.0, smoothstep(0.5, 2.2, r));
        float t = position.y;
        // Wider with distance, so that far blades do not flicker away.
        vec2 side = turn * vec2(position.x, 0.0) * (0.0045 + 0.0035 * aSeed.w) * (1.0 + gone * 3.0);
        float speed = length(uWind);
        vec2 dir = speed > 0.01 ? uWind / speed : vec2(0.0);
        float wave = textureLod(uNoise, (root - dir * uTime * max(speed, 1.0)) / 31.0, 0.0).g;
        float push = min(1.25, speed * (0.03 + 0.17 * wave * wave)) + 0.1 * sin(uTime * (3.0 + 4.0 * aSeed.z) + aSeed.w * 30.0) * min(1.0, speed * 0.2);
        vec2 lean = dir * push + (turn * vec2(0.0, 1.0)) * (0.15 + 0.35 * aSeed.w);
        vec3 transformed = vec3(root.x + side.x + lean.x * t * t * tall, t * tall * (1.0 - 0.28 * min(1.0, dot(lean, lean)) * t), root.y + side.y + lean.y * t * t * tall);
        // The land's own green just there, so that blades and ground are one; now and then a dry one.
        vec3 tint = textureLod(uColour, 0.5 + 0.5 * vec2(root.x, -root.y) / max(r, 0.01) * sqrt(r / ${REACH.toFixed(1)}), 2.0).rgb * (0.72 + 0.56 * aSeed.z) * (0.75 + 0.5 * broad.b);
        tint = mix(tint, vec3(dot(tint, vec3(0.5))) * vec3(1.5, 1.3, 0.7), step(0.88, fract(aSeed.w * 7.3 + aSeed.z)) * 0.7);
        vBlade = tint * mix(mix(0.42, 1.0, gone), 1.35, t);
        vCloud = uClear > 0.5 ? 1.0 : 1.0 - 0.8 * smoothstep(0.5, 0.66, textureLod(uNoise, (root - uDrift) / 7600.0, 0.0).r);
        // Against the light the thin tips shine.
        vThrough = t * pow(max(0.0, dot(normalize(vec3(root.x, 0.0, root.y) - uCentre), uSun)), 3.0) * 0.9;`)
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vBlade; varying float vCloud, vThrough; uniform float uFull; uniform vec3 uSunlight, uSkylight, uSun;')
      .replace('#include <color_fragment>', '#include <color_fragment>\ndiffuseColor.rgb = vec3(1.0);')
      // Both faces are lit alike: a blade is thin enough for light to pass through.
      .replace('#include <normal_fragment_begin>', 'float faceDirection = 1.0;\nvec3 normal = normalize(vNormal);\nvec3 nonPerturbedNormal = normal;')
      // three only tells what lies in shadow; the light is that of the land.
      .replace('#include <opaque_fragment>', /* glsl */`
        float open = clamp(reflectedLight.directDiffuse.g / uFull, 0.0, 1.15) * vCloud;
        gl_FragColor = vec4(vBlade * (uSunlight * open * (max(0.25, uSun.y) + vThrough) + uSkylight), 1.0);`)
  }
  const mesh = new Mesh(geometry, material)
  mesh.frustumCulled = false
  mesh.receiveShadow = true
  return { mesh, uniforms }
}

/** Shadows on the ground round the player: what is dark takes away the sun's part and leaves the sky's. */
function createShade(): Mesh<CircleGeometry, ShadowMaterial> {
  const mesh = new Mesh(new CircleGeometry(15, 40).rotateX(-Math.PI / 2), new ShadowMaterial({ transparent: true, depthWrite: false, fog: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }))
  mesh.receiveShadow = true
  mesh.position.y = 0.008
  return mesh
}

/** The sky as light on everything that is not part of the land, with the land's green coming up from below. */
function useSkyLight(backdrop: Backdrop | null, hour: Daylight): void {
  const { gl, scene } = useThree()
  useLayoutEffect(() => {
    if (!backdrop) return undefined
    const before = { environment: scene.environment, intensity: scene.environmentIntensity }
    const generator = new PMREMGenerator(gl), box = new Scene(), { mesh } = backdrop.sky
    const under = new Mesh(new CircleGeometry(900, 24).rotateX(-Math.PI / 2), new MeshBasicMaterial({ color: new Color(0.17 * (hour.sun[0] * 0.6 + hour.sky[0]), 0.27 * (hour.sun[1] * 0.6 + hour.sky[1]), 0.09 * (hour.sun[2] * 0.6 + hour.sky[2])), toneMapped: false }))
    under.position.y = -6
    box.add(new Mesh(mesh.geometry, mesh.material), under)
    const map = generator.fromScene(box, 0, 1, 2000)
    generator.dispose(); under.geometry.dispose(); under.material.dispose()
    scene.environment = map.texture
    scene.environmentIntensity = 1
    return () => { scene.environment = before.environment; scene.environmentIntensity = before.intensity; map.dispose() }
    // The hour comes with the backdrop, which is another one for each.
  }, [backdrop, gl, scene])
}

/** The better graphics. Nothing here affects the flight; the grass only shows the wind. */
export function RealScenery({ rig }: { rig: Rig }) {
  const { gl } = useThree(), { baseUrl } = useXRift(), hour = HOURS[useLook().hour]
  const turf = useLoader(TextureLoader, `${baseUrl}grass.jpg`) as Texture
  const light = useRef<DirectionalLight>(null)
  const objects = useMemo(() => {
    const flat = detectFlatDevice(), strong = flat === 'desktop' && !gl.xr.isPresenting, blades = strong ? 80_000 : flat === 'mobile' && !gl.xr.isPresenting ? 9_000 : 16_000
    return { blades, strong, grass: createGrass(blades), shade: createShade(), sun: new Vector3() }
  }, [gl])
  const temp = useMemo(() => ({ air: { x: 0, y: 0, z: 0 }, eye: new Vector3(), frame: 0, slow: 1 / 60, sinceMark: 0 }), [])
  const [back, setBack] = useState<Backdrop | null>(null)
  useSkyLight(back, hour)
  useEffect(() => () => { for (const mesh of [objects.grass.mesh, objects.shade]) { mesh.geometry.dispose(); mesh.material.dispose() } }, [objects])
  useMemo(() => {
    turf.colorSpace = SRGBColorSpace
    turf.wrapS = turf.wrapT = RepeatWrapping
    turf.anisotropy = objects.strong ? 8 : 2
    turf.needsUpdate = true
  }, [objects, turf])
  useLayoutEffect(() => {
    objects.sun.set(...sunOf(hour))
    const u = objects.grass.uniforms
    u.uSun.value.copy(objects.sun); u.uSunlight.value.fromArray(hour.sun); u.uSkylight.value.fromArray(hour.sky); u.uClear.value = hour.night ? 1 : 0
    // What the blades get from an unshaded sun (three's light, so /π).
    u.uFull.value = hour.sun[1] * Math.max(0.12, objects.sun.y)
    const lit = hour.sun[1] * objects.sun.y
    objects.shade.material.opacity = 0.92 * lit / (lit + hour.sky[1])
  }, [hour, objects])

  useFrame(({ camera }, delta) => {
    const { sim } = rig.session, { eye, air } = temp
    camera.getWorldPosition(eye)
    rig.root?.worldToLocal(eye)
    rig.wind.sample(eye.x, 1.5, eye.z, sim.time, air)
    const g = objects.grass.uniforms
    g.uTime.value = sim.time
    // No grass between the cobbles.
    objects.grass.mesh.visible = rig.place.id === 'field'
    g.uCentre.value.copy(eye)
    // Ease the direction and force so that blades swing rather than snap.
    g.uWind.value.lerp({ x: air.x, y: air.z } as Vector2, 1 - Math.exp(-delta * 3))
    if (back) { g.uDrift.value.copy(back.drift); g.uColour.value = back.colour; g.uNoise.value = back.noise }
    if (light.current) {
      const sunny = hour.night || !back ? 1 : back.sunny(eye.x, eye.z)
      light.current.intensity = Math.PI * sunny
      // Whole-metre steps keep shadow edges from crawling as the player walks.
      const x = Math.round(eye.x), z = Math.round(eye.z)
      light.current.position.set(x, 0, z).addScaledVector(objects.sun, 60)
      light.current.target.position.set(x, 0, z)
      light.current.target.updateMatrixWorld()
      objects.shade.position.x = x; objects.shade.position.z = z
      // The blades reckon with an unclouded sun, and dim by themselves.
      g.uFull.value = hour.sun[1] * Math.max(0.12, objects.sun.y) * sunny
    }
    // Things mount and swap at any time; tag solid ones for shadows now and then.
    temp.frame += 1
    if (temp.frame % 45 === 1) rig.root?.traverse((o) => {
      const mesh = o as Mesh
      if (mesh.isMesh && (mesh.material as MeshStandardMaterial).isMeshStandardMaterial) mesh.castShadow = mesh.receiveShadow = true
    })
    // Thin the grass when the device cannot keep up, and grow it back when it can.
    temp.slow += (delta - temp.slow) * 0.05
    temp.sinceMark += delta
    if (temp.sinceMark > 1) {
      temp.sinceMark = 0
      const { geometry } = objects.grass.mesh
      if (temp.slow > 1 / 40) geometry.instanceCount = Math.max(1500, Math.floor(geometry.instanceCount * 0.75))
      else if (temp.slow < 1 / 55) geometry.instanceCount = Math.min(objects.blades, Math.floor(geometry.instanceCount * 1.1))
    }
  })

  const size = objects.strong ? 2048 : 1024
  return (
    <>
      <directionalLight
        ref={light} intensity={Math.PI} color={new Color(...hour.sun)} castShadow
        shadow-mapSize={[size, size]} shadow-bias={-0.0004} shadow-normalBias={0.03}
        shadow-camera-left={-14} shadow-camera-right={14} shadow-camera-top={14} shadow-camera-bottom={-14}
        shadow-camera-near={1} shadow-camera-far={140}
      />
      <Landscape rig={rig} turf={turf} onReady={setBack} />
      <primitive object={objects.shade} />
      {back && <primitive object={objects.grass.mesh} />}
    </>
  )
}
