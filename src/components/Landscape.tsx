import { useGLTF } from '@react-three/drei'
import { useFrame, useLoader, useThree } from '@react-three/fiber'
import { useXRift } from '@xrift/world-components'
import { useEffect, useLayoutEffect, useMemo } from 'react'
import { AdditiveBlending, BackSide, BufferGeometry, Color, DoubleSide, Float32BufferAttribute, MathUtils, Mesh, MeshBasicMaterial, NoColorSpace, type PerspectiveCamera, Points, ShaderMaterial, SphereGeometry, SRGBColorSpace, type Texture, TextureLoader, Vector2, Vector3 } from 'three'
import { HOURS, PLAIN, sunOf, useLook } from '../graphics'
import { createLand, createNoise, type Land, Outlook, REACH, readLand, spotsOf } from '../land'
import { createLandmarks } from '../landmarks'
import { detectFlatDevice } from '../platform/device'
import { lensOnly } from '../platform/view'
import type { Rig } from '../rig'
import { createStars, MOON, Sky } from '../sky'

const f = (v: number) => v.toFixed(1)
/** From this height on, a lens may see over the rim. */
const ABOVE = 7
/** Nearest thing beyond the bowl, as seen by a kite's camera. */
const CLOSEST = 40
/** What everything out there has in common: how it is lit, and how the air lies before it. */
const AIR = /* glsl */`
  uniform sampler2D uNoise, uAir; uniform vec3 uSun, uSunlight, uSkylight, uHaze, uGlow; uniform float uTime, uNight, uThick; uniform vec2 uDrift;
  vec3 hazeAt(vec3 d) {
    #ifdef REAL
      // The very air that stands behind it, low over the horizon; see Sky.
      return textureLod(uAir, vec2(atan(d.x, -d.z) / 6.2831853 + 0.5, 0.12), 0.0).rgb;
    #else
      return mix(uHaze, uGlow, 0.55 * pow(max(0.0, dot(d, uSun)), 5.0));
    #endif
  }
  float cloudAt(vec2 at) { return smoothstep(0.5, 0.66, texture2D(uNoise, (at - uDrift) / 7600.0).r); }
  vec3 through(vec3 c, vec3 way, float far, float high, float edge) {
    // Thin above, thick in the valleys; blue goes first.
    float thick = uThick * mix(1.0, 1.35, smoothstep(150.0, -420.0, high));
    vec3 left = exp(-far * thick / vec3(38000.0, 30000.0, 22000.0)) * (1.0 - edge);
    return mix(hazeAt(way), c, left);
  }`
const PLACE = /* glsl */`
  vec4 onScreen(vec3 world) {
    #ifdef FAR
      // Beyond the bowl there is nothing nearer than this, so depth has a range of its own, a hundred
      // times finer: a hand's breadth on a house two kilometres away stays in front of the wall behind it.
      vec4 p = projectionMatrix * viewMatrix * vec4(world, 1.0);
      p.z = p.w * ${((60000 + CLOSEST) / (60000 - CLOSEST)).toFixed(8)} - ${(2 * 60000 * CLOSEST / (60000 - CLOSEST)).toFixed(6)};
      return p;
    #else
      // Drawn within the reach of any lens: pulled in along the line of sight, so nothing looks different.
      vec3 d = world - cameraPosition; float far = length(d);
      if (far > 500.0) world = cameraPosition + d / far * (500.0 + 820.0 * (far - 500.0) / (far + 3500.0));
      return projectionMatrix * viewMatrix * vec4(world, 1.0);
    #endif
  }`
/** What is drawn first, before the near things and with a depth of its own; the sky goes before that. */
const FIRST = -8, SKY = { first: -10, last: 5 }
function createUniforms() {
  return {
    uNoise: { value: null as Texture | null }, uAir: { value: null as Texture | null }, uTurf: { value: null as Texture | null }, uColour: { value: null as Texture | null }, uRelief: { value: null as Texture | null },
    uSun: { value: new Vector3(0, 1, 0) }, uSunlight: { value: new Vector3() }, uSkylight: { value: new Vector3() }, uHaze: { value: new Vector3() }, uGlow: { value: new Vector3() },
    uTop: { value: new Vector3() }, uCloud: { value: new Vector3() }, uShade: { value: new Vector3() }, uShine: { value: new Vector3() },
    uWind: { value: new Vector2() }, uTime: { value: 0 }, uNight: { value: 0 }, uThick: { value: 1 }, uDrift: { value: new Vector2() },
  }
}
type Uniforms = ReturnType<typeof createUniforms>

function landMaterial(uniforms: Uniforms, real: boolean, far: boolean): ShaderMaterial {
  return new ShaderMaterial({
    uniforms, defines: { ...(real && { REAL: '' }), ...(far && { FAR: '' }) },
    vertexShader: /* glsl */`
      varying vec3 vAt, vWorld;
      ${PLACE}
      void main() { vAt = position; vWorld = (modelMatrix * vec4(position, 1.0)).xyz; gl_Position = onScreen(vWorld); }`,
    fragmentShader: /* glsl */`
      varying vec3 vAt, vWorld; uniform sampler2D uColour, uRelief;
      ${AIR}
      void main() {
        float r = length(vAt.xz);
        // The pictures are finest in the middle and coarser outward.
        vec2 uv = 0.5 + 0.5 * vec2(vAt.x, -vAt.z) / max(r, 0.01) * sqrt(r / ${f(REACH)});
        vec3 c = texture2D(uColour, uv).rgb, relief = texture2D(uRelief, uv).rgb;
        vec3 n = vec3(relief.r * 2.0 - 1.0, 0.0, relief.g * 2.0 - 1.0);
        n.y = sqrt(max(0.05, 1.0 - dot(n.xz, n.xz)));
        n = normalize(n);
        float water = smoothstep(0.45, 0.6, relief.b), far = distance(vWorld, cameraPosition), sun = 1.0 - 0.5 * cloudAt(vAt.xz);
        vec3 way = (vWorld - cameraPosition) / far;
        // Grain where the picture has none left.
        vec4 g1 = texture2D(uNoise, vAt.xz / 210.0), g2 = texture2D(uNoise, vAt.zx / 37.0), g3 = texture2D(uNoise, vAt.xz / 9.0);
        float near = 1.0 - smoothstep(120.0, 2600.0, far), close = 1.0 - smoothstep(30.0, 260.0, far);
        c *= 1.0 + (1.0 - water) * (near * ((g1.g - 0.5) * 0.35 + (g2.b - 0.5) * 0.4) + close * (g3.b - 0.5) * 0.35);
        vec3 lit = c * (uSunlight * max(0.0, dot(n, uSun)) * sun + uSkylight * (0.62 + 0.38 * n.y));
        if (water > 0.0) {
          // Waves, calmer to the eye the further they are, and glitter towards the sun.
          vec2 w = vAt.xz + uTime * vec2(1.6, 2.3);
          vec2 slope = (texture2D(uNoise, w / 260.0).gb - 0.5) * 0.10 + (texture2D(uNoise, (w.yx - uTime * 1.3) / 71.0).gb - 0.5) * 0.09;
          vec3 wave = normalize(vec3(slope.x, 1.0, slope.y));
          vec3 back = reflect(way, wave); back.y = abs(back.y);
          float shine = 0.02 + 0.98 * pow(1.0 - max(0.0, dot(-way, wave)), 5.0);
          vec3 sky = mix(hazeAt(normalize(vec3(back.x, 0.02, back.z))), uSkylight * vec3(0.5, 0.72, 1.0), clamp(back.y * 1.6, 0.0, 1.0) * 0.8);
          vec3 sea = c * (uSunlight * uSun.y * sun * 0.7 + uSkylight * 0.6) * (0.9 + 0.35 * (g1.g - 0.5));
          sea = mix(sea, sky, clamp(shine, 0.0, 0.75)) + uSunlight * sun * (pow(max(0.0, dot(back, uSun)), 220.0) * 2.5 + pow(max(0.0, dot(back, uSun)), 24.0) * 0.12);
          lit = mix(lit, sea, water);
        }
        gl_FragColor = vec4(through(lit, way, far, vAt.y, smoothstep(${f(REACH * 0.62)}, ${f(REACH * 0.985)}, r)), 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  })
}

/**
 * The bowl as the players see it, all the time and twice over in a headset: the same light and air,
 * but worked out at the corners only. What is left for each pixel is the grain of the grass.
 */
function turfMaterial(uniforms: Uniforms, real: boolean): ShaderMaterial {
  return new ShaderMaterial({
    uniforms, defines: real ? { REAL: '' } : {},
    vertexShader: /* glsl */`
      varying vec2 vAt; varying vec3 vLit, vAir; varying float vNear; uniform sampler2D uColour, uRelief;
      ${AIR}
      ${PLACE}
      void main() {
        vec3 world = (modelMatrix * vec4(position, 1.0)).xyz, way = world - cameraPosition;
        float r = length(position.xz), far = max(0.01, length(way));
        vec2 uv = 0.5 + 0.5 * vec2(position.x, -position.z) / max(r, 0.01) * sqrt(r / ${f(REACH)});
        vec2 lean = textureLod(uRelief, uv, 0.0).rg * 2.0 - 1.0;
        vec3 n = normalize(vec3(lean.x, sqrt(max(0.05, 1.0 - dot(lean, lean))), lean.y));
        float sun = 1.0 - 0.5 * cloudAt(position.xz);
        vec3 lit = textureLod(uColour, uv, 1.0).rgb * (uSunlight * max(0.0, dot(n, uSun)) * sun + uSkylight * (0.62 + 0.38 * n.y));
        // What the air adds, and what it leaves of the rest.
        vAir = through(vec3(0.0), way / far, far, position.y, 0.0);
        vLit = through(lit, way / far, far, position.y, 0.0) - vAir;
        vAt = position.xz; vNear = 1.0 - smoothstep(30.0, 260.0, far);
        gl_Position = onScreen(world);
      }`,
    fragmentShader: /* glsl */`
      varying vec2 vAt; varying vec3 vLit, vAir; varying float vNear; uniform sampler2D uNoise, uTurf;
      void main() {
        float grain = (texture2D(uNoise, vAt.yx / 37.0).b - 0.5) * 0.5 + vNear * (texture2D(uNoise, vAt / 9.0).b - 0.5) * 0.35;
        vec3 c = vLit * (1.0 + grain);
        #ifdef REAL
          if (vNear > 0.0) {
            // Close by a photographed lawn, in two sizes and turned, so that the tiles do not show.
            vec3 turf = mix(texture2D(uTurf, vAt * 0.43).rgb, texture2D(uTurf, mat2(0.8, 0.6, -0.6, 0.8) * vAt * 0.17).rgb, 0.45) / vec3(0.32, 0.236, 0.106);
            turf = mix(vec3(dot(turf, vec3(0.333))), turf, 0.3);
            c *= mix(vec3(1.0), turf * mix(vec3(1.0), vec3(1.5, 0.95, 0.75), smoothstep(1.2, 0.3, length(vAt))) * 0.8, vNear * vNear);
          }
        #endif
        gl_FragColor = vec4(c + vAir, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  })
}

/** Trees, houses and whatever else has been put up. */
function thingMaterial(uniforms: Uniforms, real: boolean, foliage: boolean, far: boolean): ShaderMaterial {
  return new ShaderMaterial({
    uniforms, defines: { ...(real && { REAL: '' }), ...(foliage && { FOLIAGE: '' }), ...(far && { FAR: '' }) }, side: DoubleSide,
    vertexShader: /* glsl */`
      attribute vec4 aTone; varying vec4 vTone; varying vec3 vNormal, vWorld, vSpot; varying float vOwn; uniform vec2 uWind; uniform float uTime;
      ${PLACE}
      void main() {
        mat4 own = modelMatrix;
        vTone = aTone;
        #ifdef USE_INSTANCING
          own = own * instanceMatrix;
        #endif
        #ifdef USE_INSTANCING_COLOR
          vTone.rgb *= instanceColor;
        #endif
        // Lengths differ along each axis, so the normal goes the other way about.
        vec3 s = vec3(dot(own[0].xyz, own[0].xyz), dot(own[1].xyz, own[1].xyz), dot(own[2].xyz, own[2].xyz));
        vNormal = normalize(mat3(own) * (normal / s));
        vWorld = (own * vec4(position, 1.0)).xyz;
        // Metres along the walls, for windows; those on a side wall run along z. And one number for each house.
        vSpot = vec3((abs(normal.x) > 0.5 ? position.z : position.x) * sqrt(abs(normal.x) > 0.5 ? s.z : s.x), position.y * sqrt(s.y), abs(normal.y) < 0.3 ? 1.0 : 0.0);
        vOwn = fract(dot(own[3].xz, vec2(0.137, 0.291)));
        #if defined(REAL) && defined(FOLIAGE)
          // A tree leans as a whole, and each its own way in time; nothing in it stretches.
          float phase = vOwn * 6.28;
          vWorld.xz += uWind * position.y * position.y * sqrt(s.y) * (0.006 + 0.005 * sin(uTime * 1.4 + phase) + 0.002 * sin(uTime * 3.7 + phase * 3.0 + position.x * 5.0));
        #endif
        gl_Position = onScreen(vWorld);
      }`,
    fragmentShader: /* glsl */`
      varying vec4 vTone; varying vec3 vNormal, vWorld, vSpot; varying float vOwn;
      ${AIR}
      void main() {
        vec3 n = normalize(vNormal), way = vWorld - cameraPosition; float far = length(way); way /= far;
        #ifndef FOLIAGE
          if (dot(n, way) > 0.0) n = -n;
        #endif
        float sun = 1.0 - 0.5 * cloudAt(vWorld.xz);
        // Light comes through leaves and cloth a little: no side is quite black.
        vec3 tone = vTone.rgb; float glow = vTone.a;
        #ifndef FOLIAGE
        if (glow > 1.5) {
          // Windows are part of the wall. Where they get too small to be told apart, only their mean is left: nothing to flicker.
          vec2 at = vSpot.xy / vec2(3.1, 2.9), w = max(fwidth(at), 1e-4), in2 = abs(fract(at) - 0.5);
          float blur = smoothstep(0.3, 0.8, max(w.x, w.y));
          vec2 pane = 1.0 - smoothstep(vec2(0.24, 0.27) - w * 0.5, vec2(0.24, 0.27) + w * 0.5, in2);
          float window = mix(pane.x * pane.y, 0.26, blur) * vSpot.z, lamp = mix(step(0.45, fract(sin(dot(floor(at), vec2(12.99, 78.23)) + vOwn * 91.0) * 4375.85)), 0.55 + 0.5 * (vOwn - 0.5), blur);
          tone = mix(tone, vec3(0.09, 0.12, 0.15), window * 0.85);
          glow = window * lamp * mix(1.0, 1.25, blur);
        }
        // Far off a town is one pattern, not a thousand hard edges.
        float mass = smoothstep(1500.0, 5000.0, far);
        tone = mix(tone, vec3(0.36, 0.35, 0.34), 0.6 * mass);
        n = normalize(mix(n, vec3(0.0, 1.0, 0.0), 0.45 * mass));
        #else
        // What has become finer than the picture would sparkle: it runs together into one crown.
        n = normalize(mix(n, vec3(0.0, 1.0, 0.0), 0.85 * smoothstep(60.0, 450.0, far)));
        // And a tree of a few dots only, into the green round it.
        tone = mix(tone, vec3(0.10, 0.18, 0.06), 0.75 * smoothstep(250.0, 1500.0, far));
        #endif
        vec3 lit = tone * (uSunlight * (max(0.0, dot(n, uSun)) * 0.86 + 0.14) * sun + uSkylight * (0.6 + 0.4 * n.y));
        lit = mix(lit, vec3(1.0, 0.72, 0.36) * 0.9, min(1.0, glow) * uNight);
        gl_FragColor = vec4(through(lit, way, far, vWorld.y, 0.0), 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  })
}

/** The sky of the plain graphics: the same air, and clouds on the wind whose shadows lie on the land. */
function skyMaterial(uniforms: Uniforms): ShaderMaterial {
  return new ShaderMaterial({
    uniforms, side: BackSide, depthWrite: false, fog: false, toneMapped: false,
    vertexShader: 'varying vec3 vDir; void main() { vDir = (modelMatrix * vec4(position, 1.0)).xyz - cameraPosition; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: /* glsl */`
      varying vec3 vDir; uniform vec3 uTop, uCloud, uShade, uShine;
      ${AIR}
      ${MOON}
      float puff(vec2 at) { return texture2D(uNoise, at / 7600.0).r * 0.72 + texture2D(uNoise, at / 1900.0 + 0.3).a * 0.28; }
      void main() {
        vec3 d = normalize(vDir);
        float up = max(0.0, d.y), s = max(0.0, dot(d, uSun));
        vec3 c = mix(hazeAt(d), uTop, pow(up, 0.5));
        c += uShine * (pow(s, 900.0) * 3.0 + pow(s, 60.0) * 0.16);
        if (uNight > 0.5) c += moonlit(d, uSun, acos(clamp(dot(d, uSun), -1.0, 1.0)));
        if (d.y > 0.015) {
          // A ceiling some way up: each cloud is brighter on its sunny side.
          vec2 at = cameraPosition.xz + d.xz / (d.y + 0.03) * 1150.0 - uDrift;
          float thick = smoothstep(0.52, 0.74, puff(at)), toSun = smoothstep(0.42, 0.78, texture2D(uNoise, (at + uSun.xz * 330.0) / 7600.0).r);
          vec3 cloud = mix(uCloud, uShade, clamp(toSun * 0.75 + thick * 0.18, 0.0, 1.0));
          c = mix(c, mix(hazeAt(d), cloud, smoothstep(0.0, 0.2, d.y)), thick * 0.93 * smoothstep(0.015, 0.13, d.y));
        }
        gl_FragColor = vec4(c, 1.0);
        #include <colorspace_fragment>
      }`,
  })
}

/** Stars for the plain sky, behind its clouds. */
function plainStars(uniforms: Uniforms): Points<BufferGeometry, ShaderMaterial> {
  const stars = new Points(createStars(700), new ShaderMaterial({
    uniforms, depthWrite: false, blending: AdditiveBlending, fog: false, toneMapped: false,
    vertexShader: `attribute vec3 color; varying vec3 vTone; uniform sampler2D uNoise; uniform vec2 uDrift;
      void main() {
        vec2 at = cameraPosition.xz + position.xz / (position.y + 0.03) * 1150.0 - uDrift;
        float thick = smoothstep(0.52, 0.74, textureLod(uNoise, at / 7600.0, 0.0).r * 0.72 + textureLod(uNoise, at / 1900.0 + 0.3, 0.0).a * 0.28);
        vTone = color * (1.0 - thick) * smoothstep(0.02, 0.3, position.y);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position * 940.0, 1.0);
        gl_PointSize = 2.4 * (0.7 + 0.9 * max(color.r, color.b));
      }`,
    fragmentShader: 'varying vec3 vTone; void main() { float r = length(gl_PointCoord - 0.5) * 2.0; gl_FragColor = vec4(vTone * smoothstep(1.0, 0.1, r), 1.0); }',
  }))
  stars.frustumCulled = false
  stars.visible = false
  return stars
}

/** What stands behind everything, for whatever else is to be lit like it. */
export interface Backdrop { sky: Sky; colour: Texture; noise: Texture; drift: Vector2; /** How much sun is left under the clouds just there, 0.25–1. */ sunny: (x: number, z: number) => number }

/** The land all round. The players see the bowl they stand in; all the rest is drawn only for a lens that hangs above the rim. */
export function Landscape({ rig, turf, onReady }: { rig: Rig; /** Given for the better graphics: a close look at a lawn. */ turf?: Texture; onReady?: (backdrop: Backdrop) => void }) {
  const { baseUrl } = useXRift(), { gl } = useThree(), at = useLook().hour, hour = HOURS[at], plain = PLAIN[at], real = turf !== undefined
  const { scene } = useGLTF(`${baseUrl}land.glb`, false, false)
  const strong = detectFlatDevice() === 'desktop' && !gl.xr.isPresenting
  // Chosen once: another one is not worth loading halfway through.
  const picture = useMemo(() => (strong ? 'land-colour.jpg' : 'land-colour-small.jpg'), [])
  const [colour, relief] = useLoader(TextureLoader, [`${baseUrl}${picture}`, `${baseUrl}land-relief.jpg`]) as [Texture, Texture]
  const land = useMemo<Land>(() => readLand(scene), [scene])
  const made = useMemo(() => {
    const uniforms = createUniforms(), lawn = turfMaterial(uniforms, real), ground = landMaterial(uniforms, real, false), foliage = thingMaterial(uniforms, real, true, false)
    const country = landMaterial(uniforms, real, true), things = thingMaterial(uniforms, real, false, true), woodland = thingMaterial(uniforms, real, true, true)
    const outlook = new Outlook(land), marks = createLandmarks(land, foliage, things, woodland)
    const bowl: Mesh[] = [], lots: { mesh: Mesh; id: number }[] = []
    for (const piece of createLand(land)) {
      if (piece.bowl) { bowl.push(new Mesh(piece.geometry, lawn)); continue }
      lots.push({ mesh: new Mesh(piece.geometry, country), id: outlook.add(spotsOf(piece.geometry)) })
    }
    for (const { mesh, spots } of marks.lots) lots.push({ mesh, id: outlook.add(spots) })
    // Between the far and the near: from here on depth is measured afresh.
    const divide = new Mesh(new BufferGeometry().setAttribute('position', new Float32BufferAttribute(new Float32Array(9), 3)), new MeshBasicMaterial({ colorWrite: false, depthWrite: false, depthTest: false }))
    divide.renderOrder = FIRST + 1
    divide.onBeforeRender = (gl) => { gl.state.buffers.depth.setMask(true); gl.clearDepth() }
    for (const mesh of [divide, ...lots.map((l) => l.mesh), ...marks.loose]) { mesh.frustumCulled = false; if (mesh !== divide) mesh.renderOrder = FIRST }
    const noise = createNoise(), deep = real ? new Sky(noise, strong) : null, sky = real ? null : new Mesh(new SphereGeometry(950, 32, 20), skyMaterial(uniforms))
    if (sky) sky.frustumCulled = false
    const stars = deep?.stars ?? plainStars(uniforms)
    return { uniforms, stars, back: (deep?.mesh ?? sky)!, eye: new Vector3(), ground, lawn, materials: [ground, lawn, foliage, country, things, woodland], bowl, lots, divide, outlook, sky, deep, marks, noise }
  }, [land, real])
  useEffect(() => () => {
    for (const m of made.materials) m.dispose()
    made.deep?.dispose(); made.noise.dispose(); made.marks.dispose()
    for (const { geometry } of [...made.bowl, ...made.lots.map((l) => l.mesh), made.divide]) geometry.dispose()
    made.divide.material.dispose()
    if (made.sky) { made.sky.geometry.dispose(); made.sky.material.dispose(); made.stars.geometry.dispose(); made.stars.material.dispose() }
  }, [made])
  useEffect(() => { rig.land = land; return () => { if (rig.land === land) rig.land = null } }, [land, rig])

  // Before the first picture, not after it: otherwise a slow device shows a black sky for a moment.
  useLayoutEffect(() => {
    const u = made.uniforms
    colour.colorSpace = SRGBColorSpace
    relief.colorSpace = NoColorSpace
    for (const t of [colour, relief]) { t.anisotropy = strong ? 8 : 4; t.needsUpdate = true }
    u.uColour.value = colour; u.uRelief.value = relief; u.uNoise.value = made.noise
    if (made.deep && turf) {
      u.uAir.value = made.deep.air.texture; u.uTurf.value = turf
      u.uSun.value.set(...sunOf(hour)); u.uSunlight.value.fromArray(hour.sun); u.uSkylight.value.fromArray(hour.sky)
      u.uThick.value = hour.thick; u.uNight.value = hour.night ? 1 : 0
      made.deep.set(gl, hour)
      const { data } = made.noise.image as { data: Uint8Array }, wide = 256, value = (i: number, j: number) => data[((j & 255) * wide + (i & 255)) * 4]! / 255
      const sunny = (x: number, z: number) => {
        const a = (x - u.uDrift.value.x) / 7600 * wide - 0.5, b = (z - u.uDrift.value.y) / 7600 * wide - 0.5, i = Math.floor(a), j = Math.floor(b), s = a - i, t = b - j
        return 1 - 0.75 * MathUtils.smoothstep((value(i, j) * (1 - s) + value(i + 1, j) * s) * (1 - t) + (value(i, j + 1) * (1 - s) + value(i + 1, j + 1) * s) * t, 0.5, 0.66)
      }
      onReady?.({ sky: made.deep, colour, noise: made.noise, drift: u.uDrift.value, sunny })
    } else {
      const tone = new Color()
      for (const [to, from] of [[u.uHaze, plain.haze], [u.uGlow, plain.glow], [u.uTop, plain.top]] as const) { tone.set(from); to.value.set(tone.r, tone.g, tone.b) }
      for (const [to, from] of [[u.uSun, plain.sunAt], [u.uSunlight, plain.sun], [u.uSkylight, plain.sky], [u.uCloud, plain.cloud], [u.uShade, plain.shade], [u.uShine, plain.shine]] as const) to.value.fromArray(from)
      u.uSun.value.normalize()
      u.uNight.value = hour.night ? 1 : 0
      made.stars.visible = hour.night
    }
  }, [colour, gl, hour, made, onReady, plain, relief, strong, turf])

  // Before each picture through a lens: put up what that lens can see. Afterwards nobody else is troubled with it.
  useEffect(() => {
    const eye = new Vector3(), way = new Vector3(), own = made.eye, { bowl, lots, divide, marks, outlook, uniforms } = made
    const show = (lens: PerspectiveCamera | null) => {
      if (lens) { eye.setFromMatrixPosition(lens.matrixWorld); way.set(0, 0, -1).transformDirection(lens.matrixWorld) }
      const over = lens !== null && eye.y > ABOVE
      // Looking steeply down or up, a picture takes in every direction.
      const level = Math.hypot(way.x, way.z), half = lens && level > 0.66 ? Math.atan(Math.tan(lens.fov * Math.PI / 360) * Math.hypot(1, lens.aspect)) / level : Math.PI, bearing = Math.atan2(way.x, -way.z)
      if (over) { outlook.move(eye); marks.move(uniforms.uTime.value) }
      for (const { mesh, id } of lots) mesh.visible = over && outlook.shows(id, bearing, half)
      for (const mesh of marks.loose) mesh.visible = over
      for (const mesh of marks.inner) mesh.visible = over
      for (const mesh of bowl) mesh.material = lens ? made.ground : made.lawn
      divide.visible = over
      marks.approach(lens ? eye : own)
      // With nothing far to go before it, the sky comes last, and only where nothing hides it.
      made.back.renderOrder = over ? SKY.first : SKY.last
      made.stars.renderOrder = made.back.renderOrder + 1
    }
    show(null)
    lensOnly.add(show)
    return () => { lensOnly.delete(show) }
  }, [made])

  const air = useMemo(() => ({ x: 0, y: 0, z: 0 }), [])
  useFrame(({ camera }, delta) => {
    const u = made.uniforms, pace = 6 + rig.goal.speed
    // Everybody's trains and balloons are in the same place: they go by the shared clock.
    u.uTime.value = (rig.session.sim.time + rig.wind.clock) % 7200
    u.uDrift.value.x -= Math.sin(rig.wind.heading) * pace * delta
    u.uDrift.value.y -= Math.cos(rig.wind.heading) * pace * delta
    camera.getWorldPosition(made.eye)
    made.marks.approach(made.eye)
    made.back.position.copy(made.eye)
    rig.root?.worldToLocal(made.back.position)
    made.stars.position.copy(made.back.position)
    if (made.deep) {
      made.deep.update(gl, u.uDrift.value, delta)
      const { x, z } = rig.wind.sample(0, 8, 0, rig.session.sim.time, air), ease = 1 - Math.exp(-delta * 1.2)
      u.uWind.value.x += (x - u.uWind.value.x) * ease; u.uWind.value.y += (z - u.uWind.value.y) * ease
    }
  })
  return (
    <group>
      <primitive object={made.back} /><primitive object={made.stars} />
      {[...made.bowl, ...made.marks.near, ...made.marks.inner, ...made.lots.map((l) => l.mesh), ...made.marks.loose, made.divide].map((o, i) => <primitive key={i} object={o} />)}
    </group>
  )
}
