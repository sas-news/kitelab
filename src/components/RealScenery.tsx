import { useFrame, useThree } from '@react-three/fiber'
import { useEffect, useMemo, useRef } from 'react'
import {
  BackSide, BufferAttribute, BufferGeometry, Color, CylinderGeometry, DataTexture, type DirectionalLight, DoubleSide,
  Float32BufferAttribute, InstancedBufferAttribute, InstancedBufferGeometry, InstancedMesh, LinearFilter,
  LinearMipmapLinearFilter, Matrix4, Mesh, MeshLambertMaterial, MeshStandardMaterial, PMREMGenerator, Quaternion,
  Scene, ShaderMaterial, SphereGeometry, SRGBColorSpace, Vector2, Vector3,
} from 'three'
import { HOURS, useLook } from '../graphics'
import { detectFlatDevice } from '../platform/device'
import type { Rig } from '../rig'

/** The player's field stays flat, as the physics assumes; land rises beyond it. */
const FLAT = 128
const GRASS_PATCH = 34
const UP = new Vector3(0, 1, 0)

const NOISE = /* glsl */`
float hash21(vec2 p) { p = fract(p * vec2(123.34, 345.45)); p += dot(p, p + 34.345); return fract(p.x * p.y); }
float noise2(vec2 p) {
  vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash21(i), hash21(i + vec2(1, 0)), f.x), mix(hash21(i + vec2(0, 1)), hash21(i + vec2(1, 1)), f.x), f.y);
}
float fbm2(vec2 p) {
  float s = 0.0, a = 0.5;
  for (int i = 0; i < 5; i++) { s += a * noise2(p); p = mat2(1.6, 1.2, -1.2, 1.6) * p; a *= 0.5; }
  return s;
}
vec3 meadow(vec2 p) {
  float patchy = noise2(p * 0.045) * 0.65 + noise2(p * 0.19) * 0.35;
  float fine = noise2(p * 1.7);
  vec3 c = mix(vec3(0.055, 0.115, 0.022), vec3(0.135, 0.215, 0.045), fine * 0.6 + patchy * 0.4);
  return mix(c, vec3(0.27, 0.25, 0.09), smoothstep(0.52, 0.8, patchy) * 0.6);
}`

function hash(i: number, j: number): number {
  let h = Math.imul(i, 0x1f123bb5) ^ Math.imul(j, 0x5f356495)
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b)
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35)
  return ((h ^ (h >>> 16)) >>> 0) / 0xffffffff
}
function noise(x: number, y: number): number {
  const i = Math.floor(x), j = Math.floor(y)
  let u = x - i, v = y - j
  u = u * u * (3 - 2 * u); v = v * v * (3 - 2 * v)
  return (hash(i, j) * (1 - u) + hash(i + 1, j) * u) * (1 - v) + (hash(i, j + 1) * (1 - u) + hash(i + 1, j + 1) * u) * v
}
function height(x: number, z: number): number {
  const r = Math.hypot(x, z)
  const far = Math.min(1, Math.max(0, (r - FLAT) / 520))
  if (far === 0) return 0
  let h = 0, a = 0.5, f = 1 / 210
  for (let i = 0; i < 6; i += 1) {
    const n = noise(x * f + 31, z * f + 17)
    h += a * (1 - Math.abs(2 * n - 1))
    a *= 0.42; f *= 2.07
  }
  return Math.max(0, far * far * (3 - 2 * far) * (h * 175 - 38) + far * 10)
}

/** Rings that widen outward; the outer ones carry the hills. */
function createLand(): BufferGeometry {
  const rings = 230, spokes = 320
  const position: number[] = [], index: number[] = []
  for (let i = 0; i <= rings; i += 1) {
    const t = i / rings, r = 90 * t + 860 * t ** 3.2
    for (let k = 0; k < spokes; k += 1) {
      const angle = k / spokes * Math.PI * 2
      const x = Math.cos(angle) * r, z = Math.sin(angle) * r
      position.push(x, height(x, z), z)
      if (i > 0) {
        const a = (i - 1) * spokes + k, b = (i - 1) * spokes + (k + 1) % spokes
        const c = i * spokes + k, d = i * spokes + (k + 1) % spokes
        index.push(a, b, c, b, d, c)
      }
    }
  }
  const geometry = new BufferGeometry()
  geometry.setAttribute('position', new Float32BufferAttribute(position, 3))
  geometry.setIndex(index)
  geometry.computeVertexNormals()
  return geometry
}

function createLandMaterial(): MeshStandardMaterial {
  const material = new MeshStandardMaterial({ roughness: 0.95, metalness: 0 })
  material.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vLand;\nvarying float vUp;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvLand = position;\nvUp = normal.y;')
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\nvarying vec3 vLand;\nvarying float vUp;\n${NOISE}`)
      .replace('#include <color_fragment>', /* glsl */`#include <color_fragment>
        float away = length(vViewPosition);
        vec3 land = meadow(vLand.xz) * mix(0.62, 1.0, smoothstep(6.0, 30.0, away));
        float woods = smoothstep(0.36, 0.5, fbm2(vLand.xz * 0.011)) * smoothstep(2.0, 12.0, vLand.y);
        float crowns = noise2(vLand.xz * 0.21) * 0.6 + noise2(vLand.xz * 0.47) * 0.4;
        land = mix(land, vec3(0.034, 0.066, 0.024) * (0.35 + 1.3 * crowns), woods);
        land = mix(land, vec3(0.2, 0.18, 0.15) * (0.7 + 0.6 * noise2(vLand.xz * 0.2)), smoothstep(0.7, 0.5, vUp + 0.25 * (crowns - 0.5)) * 0.8);
        diffuseColor.rgb = land;`)
      .replace('#include <normal_fragment_maps>', /* glsl */`#include <normal_fragment_maps>
        float soft = 0.22 * exp(-away / 14.0);
        float e = 0.06;
        float n0 = noise2(vLand.xz * 6.0);
        vec3 bump = vec3(n0 - noise2((vLand.xz + vec2(e, 0.0)) * 6.0), 0.0, n0 - noise2((vLand.xz + vec2(0.0, e)) * 6.0));
        normal = normalize(normal + (viewMatrix * vec4(bump * soft * 2.0, 0.0)).xyz);`)
  }
  return material
}

interface SkyUniforms {
  [name: string]: { value: unknown }
  uSun: { value: Vector3 }; uSunColor: { value: Color }; uZenith: { value: Color }; uHorizon: { value: Color }
  uGlow: { value: number }; uDrift: { value: Vector2 }
}

/** Sky, sun and two decks of clouds in one dome. */
function createSkyMaterial(): ShaderMaterial & { uniforms: SkyUniforms } {
  return new ShaderMaterial({
    side: BackSide, depthWrite: false, fog: false,
    uniforms: {
      uSun: { value: new Vector3() }, uSunColor: { value: new Color() }, uZenith: { value: new Color() },
      uHorizon: { value: new Color() }, uGlow: { value: 0 }, uDrift: { value: new Vector2() },
    },
    vertexShader: /* glsl */`
      varying vec3 vDir;
      void main() { vDir = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: /* glsl */`
      varying vec3 vDir;
      uniform vec3 uSun, uSunColor, uZenith, uHorizon; uniform float uGlow; uniform vec2 uDrift;
      ${NOISE}
      float cloud(vec2 p) {
        float base = fbm2(p);
        return base + 0.22 * (fbm2(p * 3.1 + 7.0) - 0.5);
      }
      void main() {
        vec3 d = normalize(vDir);
        float h = max(d.y, 0.0), s = max(dot(d, uSun), 0.0);
        vec3 c = mix(uHorizon, uZenith, 1.0 - exp(-h * 3.4));
        c += uSunColor * (pow(s, 6.0) * 0.28 * uGlow + pow(s, 60.0) * 0.35 + pow(s, 900.0) * 1.2);
        c += uSunColor * smoothstep(0.99985, 0.99993, s) * 12.0;
        if (d.y > 0.015) {
          vec2 p = d.xz / (d.y + 0.09) * 0.95 + uDrift;
          float n = cloud(p);
          float body = smoothstep(0.5, 0.66, n);
          if (body > 0.001) {
            // Thickness toward the sun decides how much light is left.
            float thick = max(0.0, cloud(p + uSun.xz / (uSun.y + 0.35) * 0.09) - 0.45) + max(0.0, n - 0.5) * 0.7;
            float lit = exp(-thick * 5.2);
            vec3 shade = mix(uZenith, uHorizon, 0.72) * 0.62;
            vec3 cloudColor = mix(shade, uSunColor * 1.12 + uHorizon * 0.12, lit);
            cloudColor += uSunColor * pow(s, 14.0) * (1.0 - body) * 1.6;
            float fade = smoothstep(0.015, 0.16, d.y);
            c = mix(c, mix(uHorizon, cloudColor, 0.35 + 0.65 * fade), body * (0.25 + 0.75 * fade) * 0.96);
          }
          // Thin high cirrus.
          float wisps = fbm2(vec2(p.x * 0.5 + p.y * 0.2, p.y * 1.9) + 40.0);
          c = mix(c, uSunColor * 0.95 + 0.05, smoothstep(0.55, 0.85, wisps) * 0.22 * smoothstep(0.1, 0.5, d.y));
        }
        c = mix(c, vec3(0.09, 0.11, 0.05), smoothstep(0.0, -0.12, d.y));
        gl_FragColor = vec4(c, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  }) as ShaderMaterial & { uniforms: SkyUniforms }
}

interface GrassUniforms {
  uTime: { value: number }; uCentre: { value: Vector3 }; uWind: { value: Vector2 }; uSun: { value: Vector3 }
}

/**
 * Blades that always surround the viewer: every blade wraps round a square patch
 * centred on the eye. They bend with the simulated wind, whose gusts roll across.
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
  for (let i = 0; i < count; i += 1) {
    seeds.set([hash(i, 1) * GRASS_PATCH, hash(i, 2) * GRASS_PATCH, hash(i, 3), hash(i, 4)], i * 4)
  }
  geometry.setAttribute('aSeed', new InstancedBufferAttribute(seeds, 4))
  geometry.instanceCount = count
  const uniforms: GrassUniforms = {
    uTime: { value: 0 }, uCentre: { value: new Vector3() }, uWind: { value: new Vector2() }, uSun: { value: new Vector3(0, 1, 0) },
  }
  const material = new MeshLambertMaterial({ side: DoubleSide })
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms)
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', /* glsl */`#include <common>
        attribute vec4 aSeed;
        uniform float uTime; uniform vec3 uCentre, uSun; uniform vec2 uWind;
        varying vec3 vBlade;
        ${NOISE}`)
      .replace('#include <beginnormal_vertex>', /* glsl */`
        float turnA = aSeed.z * 6.2832;
        mat2 turn = mat2(cos(turnA), sin(turnA), -sin(turnA), cos(turnA));
        vec3 objectNormal = normal; objectNormal.xz = turn * objectNormal.xz;`)
      .replace('#include <begin_vertex>', /* glsl */`
        vec2 corner = uCentre.xz - ${(GRASS_PATCH / 2).toFixed(1)};
        vec2 root = corner + mod(aSeed.xy - corner, ${GRASS_PATCH.toFixed(1)});
        float gone = distance(root, uCentre.xz) / ${(GRASS_PATCH / 2).toFixed(1)};
        float tuft = noise2(root * 0.8);
        float tall = (0.07 + 0.2 * aSeed.w * aSeed.w + 0.12 * tuft) * (1.0 - smoothstep(0.7, 1.0, gone));
        float t = position.y;
        // Wider with distance, so that far blades do not flicker away.
        vec2 side = turn * vec2(position.x, 0.0) * (0.006 + 0.004 * aSeed.w) * (1.0 + gone * 2.6);
        float speed = length(uWind);
        vec2 dir = speed > 0.01 ? uWind / speed : vec2(0.0);
        float wave = noise2((root - dir * uTime * max(speed, 1.0)) * 0.28);
        float push = min(1.25, speed * (0.045 + 0.13 * wave * wave)) + 0.1 * sin(uTime * (3.0 + 4.0 * aSeed.z) + aSeed.w * 30.0) * min(1.0, speed * 0.2);
        vec2 lean = dir * push + (turn * vec2(0.0, 1.0)) * (0.15 + 0.35 * aSeed.w);
        float bend = t * t;
        vec3 transformed = vec3(root.x + side.x + lean.x * bend * tall, t * tall * (1.0 - 0.28 * min(1.0, dot(lean, lean)) * t), root.y + side.y + lean.y * bend * tall);
        vec3 tint = meadow(root) * (0.7 + 0.6 * aSeed.z);
        vBlade = mix(tint * 0.45, tint * 1.75 + vec3(0.02, 0.025, 0.0), t);
        // Low sun shines through the tips.
        vBlade *= 1.0 + 1.6 * t * (1.0 - smoothstep(0.1, 0.5, uSun.y));`)
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vBlade;')
      .replace('#include <color_fragment>', '#include <color_fragment>\ndiffuseColor.rgb = vBlade;')
      // Both faces are lit alike: a blade is thin enough for light to pass through.
      .replace('#include <normal_fragment_begin>', 'float faceDirection = 1.0;\nvec3 normal = normalize(vNormal);\nvec3 nonPerturbedNormal = normal;')
  }
  const mesh = new Mesh(geometry, material)
  mesh.frustumCulled = false
  mesh.receiveShadow = true
  return { mesh, uniforms }
}

/** A spray of leaves with soft holes between them. */
function createLeafTexture(): DataTexture {
  const size = 64, data = new Uint8Array(size * size * 4)
  for (let j = 0; j < size; j += 1) {
    for (let i = 0; i < size; i += 1) {
      const x = i / size * 2 - 1, y = j / size * 2 - 1
      let alpha = 0, light = 0
      for (let k = 0; k < 26; k += 1) {
        const a = hash(k, 5) * 6.283, r = 0.72 * Math.sqrt(hash(k, 6)), turn = hash(k, 7) * 6.283
        const dx = x - Math.cos(a) * r, dy = y - Math.sin(a) * r
        const u = dx * Math.cos(turn) + dy * Math.sin(turn), v = -dx * Math.sin(turn) + dy * Math.cos(turn)
        if ((u / 0.23) ** 2 + (v / 0.1) ** 2 < 1) { alpha = 255; light = 165 + 90 * hash(k, 8) - Math.abs(v) * 260 }
      }
      const c = alpha ? light : 170
      data.set([c, c, c, alpha], (j * size + i) * 4)
    }
  }
  const t = new DataTexture(data, size, size)
  t.colorSpace = SRGBColorSpace
  t.magFilter = LinearFilter
  t.minFilter = LinearMipmapLinearFilter
  t.generateMipmaps = true
  t.needsUpdate = true
  return t
}

/** Trees of leaf cards whose normals point out of the crown, so it is lit as one soft body. */
function createTrees(count: number): { meshes: InstancedMesh[]; texture: DataTexture } {
  const cards = 170
  const position: number[] = [], normal: number[] = [], uv: number[] = [], index: number[] = []
  const n = new Vector3(), a = new Vector3(), b = new Vector3(), p = new Vector3()
  for (let i = 0; i < cards; i += 1) {
    const lobe = i % 6, la = lobe * 1.05 + 0.4
    const centre = lobe === 0 ? new Vector3(0, 0.84, 0) : new Vector3(Math.cos(la) * 0.2, 0.6 + 0.12 * hash(lobe, 11), Math.sin(la) * 0.2)
    const y = hash(i, 21) * 2 - 1, turn = hash(i, 22) * 6.283, ring = Math.sqrt(1 - y * y)
    n.set(Math.cos(turn) * ring, y, Math.sin(turn) * ring)
    p.copy(centre).addScaledVector(n, 0.19 * (0.65 + 0.35 * hash(i, 23)))
    a.set(hash(i, 24) - 0.5, hash(i, 25) - 0.5, hash(i, 26) - 0.5).cross(n).normalize()
    b.crossVectors(n, a)
    const size = 0.095 + 0.05 * hash(i, 27)
    const out = p.clone().sub(new Vector3(0, 0.6, 0)).normalize()
    for (const [u, v] of [[-1, -1], [1, -1], [1, 1], [-1, 1]] as const) {
      position.push(p.x + (a.x * u + b.x * v) * size, p.y + (a.y * u + b.y * v) * size, p.z + (a.z * u + b.z * v) * size)
      normal.push(out.x, out.y, out.z)
      uv.push((u + 1) / 2, (v + 1) / 2)
    }
    const k = i * 4
    index.push(k, k + 1, k + 2, k, k + 2, k + 3)
  }
  const crown = new BufferGeometry()
  crown.setAttribute('position', new Float32BufferAttribute(position, 3))
  crown.setAttribute('normal', new Float32BufferAttribute(normal, 3))
  crown.setAttribute('uv', new BufferAttribute(new Float32Array(uv), 2))
  crown.setIndex(index)
  const texture = createLeafTexture()
  const leaves = new InstancedMesh(crown, new MeshLambertMaterial({ map: texture, alphaTest: 0.45, side: DoubleSide }), count)
  const trunks = new InstancedMesh(
    new CylinderGeometry(0.014, 0.034, 0.62, 7).translate(0, 0.3, 0), new MeshStandardMaterial({ color: '#4d3a2a', roughness: 0.95 }), count)
  const m = new Matrix4(), q = new Quaternion(), s = new Vector3(), c = new Color()
  for (let i = 0; i < count; i += 1) {
    // Groves, denser toward the edge of the field.
    const grove = Math.floor(i / 7), angle = hash(grove, 31) * 6.283, r = FLAT + 8 + 230 * hash(grove, 32) ** 1.7
    p.set(Math.cos(angle) * r + (hash(i, 33) - 0.5) * 34, 0, Math.sin(angle) * r + (hash(i, 34) - 0.5) * 34)
    const reach = Math.hypot(p.x, p.z)
    if (reach < FLAT) p.multiplyScalar(FLAT / reach)
    p.y = height(p.x, p.z) - 0.2
    const size = 8 + 8 * hash(i, 35)
    m.compose(p, q.setFromAxisAngle(UP, hash(i, 36) * 6.283), s.set(size * (0.85 + 0.35 * hash(i, 37)), size, size * (0.85 + 0.35 * hash(i, 38))))
    leaves.setMatrixAt(i, m)
    trunks.setMatrixAt(i, m)
    leaves.setColorAt(i, c.setHSL(0.24 + 0.06 * hash(i, 39), 0.42, 0.2 + 0.08 * hash(i, 40)))
  }
  for (const mesh of [leaves, trunks]) mesh.frustumCulled = false
  return { meshes: [leaves, trunks], texture }
}

/** Beta graphics. Nothing here affects the flight; the grass and clouds only show it. */
export function RealScenery({ rig }: { rig: Rig }) {
  const { gl, scene } = useThree()
  const hour = HOURS[useLook().hour]
  const light = useRef<DirectionalLight>(null)
  const objects = useMemo(() => {
    const strong = detectFlatDevice() === 'desktop' && !gl.xr.isPresenting
    const blades = strong ? 60_000 : 16_000
    return {
      blades,
      sky: new Mesh(new SphereGeometry(950, 32, 24), createSkyMaterial()),
      land: new Mesh(createLand(), createLandMaterial()),
      grass: createGrass(blades),
      trees: createTrees(strong ? 210 : 90),
      sun: new Vector3(),
    }
  }, [gl])
  const temp = useMemo(() => ({ air: { x: 0, y: 0, z: 0 }, eye: new Vector3(), frame: 0, slow: 0, sinceMark: 0 }), [])

  useEffect(() => {
    objects.sky.renderOrder = -10
    objects.sky.frustumCulled = false
    objects.land.receiveShadow = true
    return () => {
      for (const mesh of [objects.sky, objects.land, objects.grass.mesh, ...objects.trees.meshes]) {
        mesh.geometry.dispose()
        ;(mesh.material as MeshStandardMaterial).dispose()
      }
      objects.trees.texture.dispose()
    }
  }, [objects])

  // Light everything by the very sky that is drawn, and hand the scene back unchanged.
  useEffect(() => {
    const u = objects.sky.material.uniforms
    objects.sun.set(...hour.sun).normalize()
    u.uSun.value.copy(objects.sun)
    u.uSunColor.value.set(hour.sunColor)
    u.uZenith.value.set(hour.zenith)
    u.uHorizon.value.set(hour.horizon)
    u.uGlow.value = hour.glow
    objects.grass.uniforms.uSun.value.copy(objects.sun)
    const before = { environment: scene.environment, intensity: scene.environmentIntensity }
    const generator = new PMREMGenerator(gl)
    const box = new Scene()
    box.add(new Mesh(objects.sky.geometry, objects.sky.material))
    const map = generator.fromScene(box, 0, 1, 2000)
    generator.dispose()
    scene.environment = map.texture
    scene.environmentIntensity = 0.55
    return () => {
      scene.environment = before.environment
      scene.environmentIntensity = before.intensity
      map.dispose()
    }
  }, [gl, scene, hour, objects])

  useFrame(({ camera }, delta) => {
    const { sim } = rig.session
    const { eye, air } = temp
    camera.getWorldPosition(eye)
    rig.root?.worldToLocal(eye)
    objects.sky.position.set(eye.x, 0, eye.z)
    rig.wind.sample(eye.x, 1.5, eye.z, sim.time, air)
    const g = objects.grass.uniforms
    g.uTime.value = sim.time
    g.uCentre.value.copy(eye)
    // Ease the direction and force so that blades swing rather than snap.
    g.uWind.value.lerp({ x: air.x, y: air.z } as Vector2, 1 - Math.exp(-delta * 3))
    const drift = objects.sky.material.uniforms.uDrift.value
    drift.x -= Math.sin(-rig.wind.heading) * 0.004 * delta
    drift.y += Math.cos(rig.wind.heading) * 0.004 * delta

    if (light.current) {
      // Whole-metre steps keep shadow edges from crawling as the player walks.
      const x = Math.round(eye.x), z = Math.round(eye.z)
      light.current.position.set(x, 0, z).addScaledVector(objects.sun, 60)
      light.current.target.position.set(x, 0, z)
      light.current.target.updateMatrixWorld()
    }
    // Things mount and swap at any time; tag solid ones for shadows now and then.
    temp.frame += 1
    if (temp.frame % 45 === 1) {
      rig.root?.traverse((o) => {
        const mesh = o as Mesh
        if (mesh.isMesh && (mesh.material as MeshStandardMaterial).isMeshStandardMaterial && mesh !== objects.land) {
          mesh.castShadow = true
          mesh.receiveShadow = true
        }
      })
    }
    // Thin the grass when the device cannot keep up, and grow it back when it can.
    temp.slow += (delta - temp.slow) * 0.05
    temp.sinceMark += delta
    if (temp.sinceMark > 1) {
      temp.sinceMark = 0
      const geometry = objects.grass.mesh.geometry
      if (temp.slow > 1 / 40) geometry.instanceCount = Math.max(3000, Math.floor(geometry.instanceCount * 0.8))
      else if (temp.slow < 1 / 55) geometry.instanceCount = Math.min(objects.blades, Math.floor(geometry.instanceCount * 1.1))
    }
  })

  return (
    <>
      <fog key={hour.label} attach="fog" args={[hour.horizon, 90, 1100]} />
      <directionalLight
        ref={light} intensity={hour.sunPower} color={hour.sunColor} castShadow
        shadow-mapSize={[2048, 2048]} shadow-bias={-0.0004} shadow-normalBias={0.03}
        shadow-camera-left={-14} shadow-camera-right={14} shadow-camera-top={14} shadow-camera-bottom={-14}
        shadow-camera-near={1} shadow-camera-far={140}
      />
      {/* Lambert materials (grass, leaves) do not see the environment map. */}
      <hemisphereLight args={[hour.horizon, '#5d6b3a', hour.fill]} />
      <primitive object={objects.sky} />
      <primitive object={objects.land} />
      <primitive object={objects.grass.mesh} />
      {objects.trees.meshes.map((mesh, i) => <primitive key={i} object={mesh} />)}
    </>
  )
}
