import { useFrame, useLoader, useThree } from '@react-three/fiber'
import { useXRift } from '@xrift/world-components'
import { Suspense, useEffect, useMemo, useRef } from 'react'
import {
  BackSide, CircleGeometry, Color, DataTexture, type DirectionalLight, DoubleSide, Float32BufferAttribute, InstancedBufferAttribute, InstancedBufferGeometry,
  LinearFilter, LinearMipmapLinearFilter, MathUtils, Mesh, MeshLambertMaterial, type MeshStandardMaterial, PMREMGenerator, RGFormat, RepeatWrapping, Scene, ShaderMaterial, SphereGeometry,
  SRGBColorSpace, type Texture, TextureLoader, Vector2, Vector3,
} from 'three'
import { clearOf, HOURS, sunOf, useLook } from '../graphics'
import { detectFlatDevice } from '../platform/device'
import type { Rig } from '../rig'
import { Landscape } from './Landscape'

const GRASS_PATCH = 34
/** Our own ground gives way to the photographed field between these distances. */
const FADE: [number, number] = [28, 72]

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
}`

/** Shadows of the clouds, crossing the field with the wind. 1 is full sun. The same in both languages. */
const CLOUD_SHADOW = /* glsl */`
uniform vec2 uDrift; uniform float uClear;
float sunAt(vec2 at) {
  if (uClear > 0.5) return 1.0;
  vec2 p = at - uDrift;
  return 1.0 - smoothstep(0.47, 0.62, noise2(p * 0.011) * 0.75 + noise2(p * 0.037) * 0.25);
}`
const fract = (v: number) => v - Math.floor(v)
function hash21(i: number, j: number): number {
  let x = fract(i * 123.34), y = fract(j * 345.45)
  const d = x * (x + 34.345) + y * (y + 34.345)
  x += d; y += d
  return fract(x * y)
}
function noise2(x: number, y: number): number {
  const i = Math.floor(x), j = Math.floor(y)
  let u = x - i, v = y - j
  u = u * u * (3 - 2 * u); v = v * v * (3 - 2 * v)
  const a = MathUtils.lerp(hash21(i, j), hash21(i + 1, j), u), b = MathUtils.lerp(hash21(i, j + 1), hash21(i + 1, j + 1), u)
  return MathUtils.lerp(a, b, v)
}
function sunAt(x: number, y: number): number {
  return 1 - MathUtils.smoothstep(noise2(x * 0.011, y * 0.011) * 0.75 + noise2(x * 0.037, y * 0.037) * 0.25, 0.47, 0.62)
}

/**
 * The photographs already contain their light. So what continues them is not lit
 * again: three's light sums are used only to find out what lies in shadow.
 */
const lit = (color: string, alpha: string, sun: string) => /* glsl */`
  float open = clamp(reflectedLight.directDiffuse.g / uFull, 0.0, 1.0) * ${sun};
  gl_FragColor = vec4(${color} * mix(uShade, 1.0, open), ${alpha});`

function hash(i: number, j: number): number {
  let h = Math.imul(i, 0x1f123bb5) ^ Math.imul(j, 0x5f356495)
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b)
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35)
  return ((h ^ (h >>> 16)) >>> 0) / 0xffffffff
}
function createSky(): ShaderMaterial {
  return new ShaderMaterial({
    side: BackSide, depthWrite: false, fog: false, toneMapped: false,
    uniforms: { uPhoto: { value: null }, uTurn: { value: 0 }, uGround: { value: new Vector3() },
      uSkyline: { value: null }, uSun: { value: new Vector3(0, 1, 0) }, uPhase: { value: 0 }, uWay: { value: new Vector2(0, -1) },
      uDrift: { value: new Vector2() }, uShade: { value: 1 }, uClear: { value: 0 },
      uTime: { value: 0 }, uForce: { value: 0 }, uFar: { value: 100 }, uLow: { value: 0 },
    },
    vertexShader: /* glsl */`
      varying vec3 vDir;
      void main() {
        // Seen from whichever lens is looking: an eye, or the camera on the line.
        vDir = (modelMatrix * vec4(position, 1.0)).xyz - cameraPosition;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }`,
    fragmentShader: /* glsl */`
      varying vec3 vDir;
      uniform sampler2D uPhoto, uSkyline; uniform float uTurn, uPhase, uShade, uTime, uForce, uFar, uLow; uniform vec3 uGround, uSun; uniform vec2 uWay;
      ${NOISE}
      ${CLOUD_SHADOW}
      float across(vec3 d) { return (atan(d.x, -d.z) - uTurn) / 6.2831853 + 0.5; }
      float up(vec3 d) { return asin(clamp(d.y, -1.0, 1.0)); }
      // Trees and hills reach this high, radians.
      float land(float u) { return texture2D(uSkyline, vec2(u, 0.5)).r * 255.0 * 0.5 * 0.01745329; }
      // The picture covers the top 9/16 of the sphere.
      float below(float e) { return (0.5 - e / 3.14159265) / 0.5625; }
      // Wind in the trees: gusts pass from one to the next, tops go farthest, leaves shiver.
      vec2 sway(float u, float e) {
        float top = land(u), high = clamp(e / max(top, 0.02), 0.0, 1.0);
        float tree = texture2D(uSkyline, vec2(u, 0.5)).g * high * high * (1.0 - smoothstep(top - 0.02, top, e));
        float gust = 0.35 + 0.9 * noise2(vec2(u * 26.0 - uTime * 0.35, uTime * 0.22));
        float bend = 0.6 + 0.6 * sin(uTime * 1.25 + u * 170.0) + 0.3 * sin(uTime * 2.3 + u * 410.0);
        vec2 leaves = vec2(noise2(vec2(u * 900.0 + uTime * 2.2, e * 170.0)), noise2(vec2(u * 900.0, e * 170.0 - uTime * 2.6))) - 0.5;
        return tree * uForce * gust * (vec2(bend * 0.0024 * smoothstep(0.0, 0.3, top) + 0.0002, 0.0) + leaves * vec2(0.0016, 0.006));
      }
      vec3 photo(float u, float e) { return textureLod(uPhoto, vec2(u, 1.0 - min(below(e), 0.995)), 0.0).rgb; }
      // The clouds are a flat ceiling: moving along it, they hurry overhead and creep near the horizon.
      vec3 cloud(vec2 at) {
        vec3 s = normalize(vec3(at.x, 1.0, at.y));
        float u = across(s), low = land(u) + 0.02;
        // What the trees hide in the photograph is made up from the sky above them, mirrored.
        return photo(u, low + abs(up(s) - low));
      }
      void main() {
        vec3 d = normalize(vDir);
        // The land is not infinitely far: a round wall of trees and the ground up to it,
        // looked at from where the player really stands.
        vec3 eye = cameraPosition;
        eye.xz *= min(1.0, 0.75 * uFar / max(length(eye.xz), 0.001));
        float a = max(dot(d.xz, d.xz), 1e-6), b = dot(eye.xz, d.xz);
        float far = (-b + sqrt(max(0.0, b * b - a * (dot(eye.xz, eye.xz) - uFar * uFar)))) / a;
        float wall = far;
        if (d.y < 0.0) far = min(far, eye.y / -d.y);
        vec3 s = normalize(eye + d * far - vec3(0.0, 1.6, 0.0));
        float u = across(s), e = up(s), down = below(e);
        vec2 shift = sway(u, e);
        vec3 c = photo(u + shift.x, e + shift.y);
        // From high up, ground shows that the photograph has squeezed into a line: make that up.
        float field = smoothstep(2.5, 7.0, eye.y) * (1.0 - smoothstep(0.86, 1.0, far / wall));
        if (field > 0.0) {
          vec2 spot = eye.xz + d.xz * far;
          float patches = 0.6 * noise2(spot * 0.06) + 0.4 * noise2(spot * 0.4);
          c = mix(c, uGround * (0.82 + 0.36 * patches), field);
        }
        // Neither the land nor the sun itself may drift away.
        float free = smoothstep(0.0, 0.12, up(d) - land(across(d))) * smoothstep(0.1, 0.45, acos(clamp(dot(d, uSun), -1.0, 1.0)));
        // Above the rim the real land takes the place of the photographed one: only its sky is left.
        float rise = smoothstep(7.0, 16.0, cameraPosition.y);
        float sky = max(smoothstep(0.0, 0.05, e - land(u)), rise);
        if (uClear > 0.5) {
          // Stars and moon keep their places; thin clouds pass before them, lit by the moon.
          vec2 at = d.xz / max(d.y, 0.05) - uDrift * 0.004;
          float veil = noise2(at * 0.9) * 0.55 + noise2(at * 2.3 + 7.0) * 0.3 + noise2(at * 6.1) * 0.15;
          veil = smoothstep(0.52, 0.85, veil) * smoothstep(0.05, 0.3, d.y) * sky * 0.7;
          float glow = pow(max(0.0, dot(d, uSun)), 24.0);
          c = mix(c, vec3(0.075, 0.09, 0.125) + vec3(0.3, 0.34, 0.4) * glow, veil * (1.0 - 0.6 * glow));
        } else if (sky > 0.0) {
          // Two copies take turns: each travels a stretch and jumps back while the other is shown.
          vec2 at = d.xz / max(d.y, 0.03);
          float t = uPhase + 0.35 * noise2(at * 0.5 + 40.0);
          float one = fract(t), two = fract(t + 0.5);
          vec3 clouds = mix(cloud(at - uWay * (one - 0.5) * free), cloud(at - uWay * (two - 0.5) * free), abs(2.0 * one - 1.0));
          c = mix(c, clouds, sky);
        }
        if (d.y < 0.0 && rise < 1.0) {
          float away = max(0.1, cameraPosition.y) / max(-d.y, 0.002);
          c *= mix(mix(uShade, 1.0, sunAt(cameraPosition.xz + d.xz * away)), 1.0, smoothstep(50.0, 130.0, away));
        }
        // The photograph from above its trees up, spread over the whole of the sky.
        if (rise > 0.0) {
          float v = across(d), q = max(0.0, up(d));
          vec3 haze = textureLod(uPhoto, vec2(v, 1.0 - below(uLow + 0.07)), 5.0).rgb;
          c = mix(c, mix(haze, photo(v, uLow + q * (1.0 - uLow / 1.5708)), smoothstep(0.005, 0.12, q)), rise);
        }
        gl_FragColor = vec4(mix(c, uGround, smoothstep(0.96, 1.0, down) * (1.0 - rise)), 1.0);
        #include <colorspace_fragment>
      }`,
  })
}

interface GroundUniforms {
  uTurf: { value: Texture | null }; uNear: { value: Vector3 }; uFar: { value: Vector3 }; uEye: { value: Vector3 }; uShade: { value: number }; uFull: { value: number }
  uDrift: { value: Vector2 }; uClear: { value: number }
}

/** Turf round the player: detail from a photographed lawn, colour from the panorama. */
function createGround(): { mesh: Mesh<CircleGeometry, MeshLambertMaterial>; uniforms: GroundUniforms } {
  const uniforms: GroundUniforms = {
    uTurf: { value: null }, uNear: { value: new Vector3() }, uFar: { value: new Vector3() }, uEye: { value: new Vector3() }, uShade: { value: 1 }, uFull: { value: 1 },
    uDrift: { value: new Vector2() }, uClear: { value: 0 },
  }
  const material = new MeshLambertMaterial({ transparent: true, depthWrite: false, toneMapped: false, fog: false })
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms)
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec2 vField;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvField = (modelMatrix * vec4(position, 1.0)).xz;')
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\nvarying vec2 vField;\nuniform sampler2D uTurf; uniform vec3 uNear, uFar, uEye; uniform float uShade, uFull;\n${NOISE}${CLOUD_SHADOW}`)
      .replace('#include <opaque_fragment>', /* glsl */`
        float away = distance(vField, uEye.xz);
        // Two sizes, one turned, so that the tiles do not show.
        vec3 one = texture2D(uTurf, vField * 0.43).rgb;
        vec3 two = texture2D(uTurf, mat2(0.8, 0.6, -0.6, 0.8) * vField * 0.17).rgb;
        vec3 turf = mix(one, two, 0.45) / vec3(0.32, 0.236, 0.106);
        turf = mix(vec3(dot(turf, vec3(0.333))), turf, 0.3);
        float patches = noise2(vField * 0.07) * 0.6 + noise2(vField * 0.31) * 0.4;
        vec3 field = mix(uNear, uFar, smoothstep(4.0, 45.0, away) * 0.9 + 0.1) * mix(turf * turf, turf, 0.5);
        field *= mix(0.78 + 0.44 * patches, 1.0, smoothstep(20.0, 60.0, away));
        // Trodden bare where people stand.
        field = mix(field, vec3(0.13, 0.1, 0.062) * turf, 0.55 * smoothstep(1.1, 0.2, length(vField) + 0.5 * noise2(vField * 5.0)));
        ${lit('field', `1.0 - smoothstep(${FADE[0].toFixed(1)}, ${FADE[1].toFixed(1)}, away)`, 'sunAt(vField)')}`)
  }
  const mesh = new Mesh(new CircleGeometry(FADE[1] + 4, 48).rotateX(-Math.PI / 2), material)
  mesh.receiveShadow = true
  mesh.frustumCulled = false
  mesh.renderOrder = -5
  return { mesh, uniforms }
}

interface GrassUniforms {
  uTime: { value: number }; uDrift: { value: Vector2 }; uClear: { value: number }; uCentre: { value: Vector3 }; uWind: { value: Vector2 }; uNear: { value: Vector3 }; uFar: { value: Vector3 }; uShade: { value: number }; uFull: { value: number }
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
    uTime: { value: 0 }, uCentre: { value: new Vector3() }, uWind: { value: new Vector2() }, 
    uNear: { value: new Vector3() }, uFar: { value: new Vector3() }, uShade: { value: 0.5 }, uFull: { value: 1 },
    uDrift: { value: new Vector2() }, uClear: { value: 0 },
  }
  const material = new MeshLambertMaterial({ side: DoubleSide, toneMapped: false })
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms)
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', /* glsl */`#include <common>
        attribute vec4 aSeed;
        uniform float uTime; uniform vec3 uCentre, uNear, uFar; uniform vec2 uWind;
        varying vec3 vBlade; varying float vSun;
        ${NOISE}${CLOUD_SHADOW}`)
      .replace('#include <beginnormal_vertex>', /* glsl */`
        float turnA = aSeed.z * 6.2832;
        mat2 turn = mat2(cos(turnA), sin(turnA), -sin(turnA), cos(turnA));
        vec3 objectNormal = normal; objectNormal.xz = turn * objectNormal.xz;`)
      .replace('#include <begin_vertex>', /* glsl */`
        vec2 corner = uCentre.xz - ${(GRASS_PATCH / 2).toFixed(1)};
        vec2 root = corner + mod(aSeed.xy - corner, ${GRASS_PATCH.toFixed(1)});
        float gone = distance(root, uCentre.xz) / ${(GRASS_PATCH / 2).toFixed(1)};
        float tuft = noise2(root * 0.8);
        float tall = (0.05 + 0.15 * aSeed.w * aSeed.w + 0.12 * tuft * tuft) * (1.0 - smoothstep(0.7, 1.0, gone));
        float t = position.y;
        // Wider with distance, so that far blades do not flicker away.
        vec2 side = turn * vec2(position.x, 0.0) * (0.0045 + 0.0035 * aSeed.w) * (1.0 + gone * 2.6);
        float speed = length(uWind);
        vec2 dir = speed > 0.01 ? uWind / speed : vec2(0.0);
        float wave = noise2((root - dir * uTime * max(speed, 1.0)) * 0.28);
        float push = min(1.25, speed * (0.045 + 0.13 * wave * wave)) + 0.1 * sin(uTime * (3.0 + 4.0 * aSeed.z) + aSeed.w * 30.0) * min(1.0, speed * 0.2);
        vec2 lean = dir * push + (turn * vec2(0.0, 1.0)) * (0.15 + 0.35 * aSeed.w);
        float bend = t * t;
        vec3 transformed = vec3(root.x + side.x + lean.x * bend * tall, t * tall * (1.0 - 0.28 * min(1.0, dot(lean, lean)) * t), root.y + side.y + lean.y * bend * tall);
        // The photograph's own green, varied from tuft to tuft, with a dry blade here and there.
        vec3 tint = mix(uNear, uFar, 0.25 + 0.5 * noise2(root * 0.23)) * (0.65 + 0.7 * aSeed.z);
        tint = mix(tint, vec3(dot(tint, vec3(0.5))) * vec3(1.7, 1.45, 0.75), step(0.86, fract(aSeed.w * 7.3 + aSeed.z)) * 0.8);
        vSun = sunAt(root);
        vBlade = mix(tint * 0.5, tint * 1.9, t);`)
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vBlade; varying float vSun; uniform float uShade, uFull;')
      .replace('#include <color_fragment>', '#include <color_fragment>\ndiffuseColor.rgb = vec3(1.0);')
      // Both faces are lit alike: a blade is thin enough for light to pass through.
      .replace('#include <normal_fragment_begin>', 'float faceDirection = 1.0;\nvec3 normal = normalize(vNormal);\nvec3 nonPerturbedNormal = normal;')
      .replace('#include <opaque_fragment>', lit('vBlade', '1.0', 'vSun'))
  }
  const mesh = new Mesh(geometry, material)
  mesh.frustumCulled = false
  mesh.receiveShadow = true
  return { mesh, uniforms }
}

/** Beta graphics. Nothing here affects the flight; the grass only shows the wind. */
export function RealScenery({ rig }: { rig: Rig }) {
  const { gl, scene } = useThree()
  const { baseUrl } = useXRift()
  const hour = HOURS[useLook().hour]
  const [photo, turf] = useLoader(TextureLoader, [`${baseUrl}${hour.photo}`, `${baseUrl}grass.jpg`]) as [Texture, Texture]
  const light = useRef<DirectionalLight>(null)
  const objects = useMemo(() => {
    const strong = detectFlatDevice() === 'desktop' && !gl.xr.isPresenting
    const blades = strong ? 60_000 : detectFlatDevice() === 'mobile' && !gl.xr.isPresenting ? 9_000 : 16_000
    return {
      blades, strong,
      sky: new Mesh(new SphereGeometry(950, 32, 24), createSky()),
      ground: createGround(),
      grass: createGrass(blades),
      sun: new Vector3(), drift: new Vector2(),
    }
  }, [gl])
  const temp = useMemo(() => ({ air: { x: 0, y: 0, z: 0 }, eye: new Vector3(), frame: 0, slow: 1 / 60, sinceMark: 0, sunny: 1, full: 1 }), [])

  useEffect(() => {
    objects.sky.renderOrder = -10
    objects.sky.frustumCulled = false
    return () => {
      for (const mesh of [objects.sky, objects.ground.mesh, objects.grass.mesh]) {
        mesh.geometry.dispose()
        mesh.material.dispose()
      }
    }
  }, [objects])

  // Light everything by the very photograph that is shown, and hand the scene back unchanged.
  useEffect(() => {
    photo.colorSpace = SRGBColorSpace
    // Wraps round. Only ever read at a size that is asked for, as one worked out would draw a seam there; the small ones colour the haze.
    photo.wrapS = RepeatWrapping
    photo.minFilter = LinearMipmapLinearFilter
    photo.generateMipmaps = true
    photo.needsUpdate = true
    turf.colorSpace = SRGBColorSpace
    turf.wrapS = RepeatWrapping
    turf.wrapT = RepeatWrapping
    turf.anisotropy = objects.strong ? 8 : 2
    turf.needsUpdate = true
    const u = objects.sky.material.uniforms
    u.uPhoto!.value = photo
    u.uTurn!.value = hour.turn
    ;(u.uGround!.value as Vector3).set(...hour.near)
    objects.sun.set(...sunOf(hour))
    const skyline = new DataTexture(Uint8Array.from([...hour.skyline].flatMap((c, i) => {
      const at = (i + 0.5) / hour.skyline.length
      return [c.charCodeAt(0) - 48, hour.trees.some(([from, to]) => at > from && at < to) ? 255 : 0]
    })), hour.skyline.length, 1, RGFormat)
    skyline.wrapS = RepeatWrapping
    skyline.magFilter = LinearFilter
    skyline.needsUpdate = true
    u.uSkyline!.value = skyline
    ;(u.uSun!.value as Vector3).copy(objects.sun)
    u.uShade!.value = hour.shade
    u.uFar!.value = hour.distance
    u.uClear!.value = hour.night ? 1 : 0
    u.uLow!.value = clearOf(hour)
    u.uDrift!.value = objects.drift
    const g = objects.ground.uniforms
    g.uTurf.value = turf
    for (const part of [g, objects.grass.uniforms]) {
      part.uNear.value.set(...hour.near)
      part.uFar.value.set(...hour.far)
      part.uShade.value = hour.shade
      part.uClear.value = hour.night ? 1 : 0
      part.uDrift.value = objects.drift
    }
    // What flat ground gets from an unshaded sun (white, so /π).
    temp.full = new Color(hour.sunColor).g * hour.sunPower * objects.sun.y / Math.PI
    const before = { environment: scene.environment, intensity: scene.environmentIntensity }
    const generator = new PMREMGenerator(gl)
    const box = new Scene()
    box.add(new Mesh(objects.sky.geometry, objects.sky.material))
    const map = generator.fromScene(box, 0, 1, 2000)
    generator.dispose()
    scene.environment = map.texture
    scene.environmentIntensity = hour.ambient
    return () => {
      scene.environment = before.environment
      scene.environmentIntensity = before.intensity
      map.dispose()
      skyline.dispose()
    }
  }, [gl, scene, hour, objects, photo, turf, temp])

  useFrame(({ camera }, delta) => {
    const { sim } = rig.session
    const { eye, air } = temp
    camera.getWorldPosition(eye)
    rig.root?.worldToLocal(eye)
    objects.sky.position.copy(eye)
    objects.ground.mesh.position.set(eye.x, 0, eye.z)
    camera.getWorldPosition(objects.ground.uniforms.uEye.value)
    rig.wind.sample(eye.x, 1.5, eye.z, sim.time, air)
    // Clouds go where the wind blows, faster up there than down here.
    const { heading } = rig.wind, speed = 3 + 1.4 * rig.goal.speed
    const wx = -Math.sin(heading), wz = -Math.cos(heading)
    const sky = objects.sky.material.uniforms
    sky.uPhase!.value = (sky.uPhase!.value + delta * speed * 0.0028) % 1
    ;(sky.uWay!.value as Vector2).set(wx, wz)
    objects.drift.x += wx * speed * delta
    objects.drift.y += wz * speed * delta
    const world = objects.ground.uniforms.uEye.value
    temp.sunny = hour.night ? 1 : 0.25 + 0.75 * sunAt(world.x - objects.drift.x, world.z - objects.drift.y)
    objects.ground.uniforms.uFull.value = objects.grass.uniforms.uFull.value = temp.full * temp.sunny

    const g = objects.grass.uniforms
    g.uTime.value = sim.time
    g.uCentre.value.copy(eye)
    sky.uTime!.value = sim.time
    sky.uForce!.value += (Math.min(1.7, Math.hypot(air.x, air.z) / 5) - sky.uForce!.value) * (1 - Math.exp(-delta * 1.2))
    // Ease the direction and force so that blades swing rather than snap.
    g.uWind.value.lerp({ x: air.x, y: air.z } as Vector2, 1 - Math.exp(-delta * 3))

    if (light.current) {
      light.current.intensity = hour.sunPower * temp.sunny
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
        if (mesh.isMesh && (mesh.material as MeshStandardMaterial).isMeshStandardMaterial) {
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
      if (temp.slow > 1 / 40) geometry.instanceCount = Math.max(1500, Math.floor(geometry.instanceCount * 0.75))
      else if (temp.slow < 1 / 55) geometry.instanceCount = Math.min(objects.blades, Math.floor(geometry.instanceCount * 1.1))
    }
  })

  const size = objects.strong ? 2048 : 1024
  return (
    <>
      <directionalLight
        ref={light} intensity={hour.sunPower} color={hour.sunColor} castShadow
        shadow-mapSize={[size, size]} shadow-bias={-0.0004} shadow-normalBias={0.03}
        shadow-camera-left={-14} shadow-camera-right={14} shadow-camera-top={14} shadow-camera-bottom={-14}
        shadow-camera-near={1} shadow-camera-far={140}
      />
      <primitive object={objects.sky} />
      <Suspense fallback={null}><Landscape rig={rig} photo={photo} /></Suspense>
      <primitive object={objects.ground.mesh} />
      <primitive object={objects.grass.mesh} />
    </>
  )
}
