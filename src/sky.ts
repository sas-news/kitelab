import {
  BufferGeometry, Data3DTexture, Float32BufferAttribute, HalfFloatType, LinearFilter, LinearMipmapLinearFilter, Mesh, OrthographicCamera, PlaneGeometry, Points, RedFormat, RepeatWrapping,
  Scene, ShaderMaterial, SphereGeometry, BackSide, AdditiveBlending, type Texture, Vector2, Vector3, type WebGLRenderer, WebGLRenderTarget,
} from 'three'
import { type Daylight, sunOf } from './graphics'
import { random } from './land'

/** Heights the clouds lie between, metres. */
const BASE = 1300, TOP = 2700
/** The picture of the sky is finer toward the horizon, where clouds are small: up = (π/2)·v². */
const WHERE = /* glsl */`
  const float PI = 3.14159265;
  vec2 onDome(vec3 d) { return vec2(atan(d.x, -d.z) / (2.0 * PI) + 0.5, sqrt(asin(clamp(d.y, 0.0, 1.0)) / (0.5 * PI))); }
  vec3 fromDome(vec2 v) { float up = 0.5 * PI * v.y * v.y, a = (v.x - 0.5) * 2.0 * PI; return vec3(sin(a) * cos(up), sin(up), -cos(a) * cos(up)); }`
/** As far off as depth goes: nothing drawn before it, however roughly its depth was reckoned, lies behind the sky. */
export const LAST = 'gl_Position.z = gl_Position.w;'
const QUAD = 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }'

/** Sunlight scattered once on its way through the air, and a guess at all the further times. */
const AIR = /* glsl */`
  varying vec2 vUv; uniform vec3 uSun; uniform float uExposure, uDust, uNight; uniform vec3 uTint;
  ${WHERE}
  const float R = 6371e3, H = 80e3;
  const vec3 RAY = vec3(5.8, 13.5, 33.1) * 1e-6, OZONE = vec3(0.65, 1.88, 0.085) * 1e-6;
  float leave(vec3 p, vec3 d) { float b = dot(p, d); return -b + sqrt(max(0.0, b * b - dot(p, p) + (R + H) * (R + H))); }
  vec3 dens(vec3 p) { float h = max(0.0, length(p) - R); return vec3(exp(-h / 8000.0), exp(-h / 1200.0), max(0.0, 1.0 - abs(h - 25000.0) / 15000.0)); }
  vec3 loss(vec3 depth) { return exp(-(RAY * depth.x + 4.4e-6 * uDust * depth.y + OZONE * depth.z)); }
  void main() {
    vec3 d = fromDome(vec2(vUv.x, max(vUv.y, 0.1))), at = vec3(0.0, R + 300.0, 0.0);
    float far = leave(at, d), c = dot(d, uSun), before = 0.0;
    vec3 sum = vec3(0.0), depth = vec3(0.0);
    for (int i = 0; i < 32; i++) {
      float t = far * pow((float(i) + 1.0) / 32.0, 2.0), dt = t - before; vec3 p = at + d * (before + dt * 0.5), here = dens(p); before = t;
      depth += here * dt;
      vec3 sunward = vec3(0.0); float out1 = leave(p, uSun), was = 0.0;
      for (int k = 0; k < 8; k++) { float s = out1 * pow((float(k) + 1.0) / 8.0, 2.0); sunward += dens(p + uSun * (was + s) * 0.5) * (s - was); was = s; }
      float ray = 0.0597 * (1.0 + c * c), g = 0.76, mie = 0.1194 * (1.0 - g * g) * (1.0 + c * c) / ((2.0 + g * g) * pow(1.0 + g * g - 2.0 * g * c, 1.5));
      vec3 light = loss(sunward + depth), again = loss(sunward * 0.62 + depth * 0.75);
      sum += dt * (light * (RAY * here.x * ray + 4.0e-6 * uDust * here.y * mie) + again * (RAY * here.x + 4.0e-6 * uDust * here.y) * 0.055);
    }
    vec3 sky = sum * 400.0 * uExposure * mix(vec3(1.0), uTint, exp(-3.5 * d.y));
    // Airglow, and the band of the Milky Way.
    if (uNight > 0.5) { float band = dot(d, normalize(vec3(0.62, 0.35, 0.7))); sky += vec3(0.0022, 0.0028, 0.0042) + vec3(0.010, 0.0095, 0.0115) * exp(-band * band * 26.0) * smoothstep(0.02, 0.5, d.y); }
    gl_FragColor = vec4(sky, 1.0);
  }`

const CLOUDS = /* glsl */`
  precision highp sampler3D;
  varying vec2 vUv; uniform sampler2D uAir, uNoise; uniform sampler3D uPuff; uniform vec3 uSun, uSunlight, uSkylight; uniform vec2 uDrift; uniform float uCover, uNight, uPhase;
  ${WHERE}
  // Where clouds stand is what their shadows on the land are drawn from, too; see cloudAt in Landscape.
  float dens(vec3 p, float lod) {
    float h = (p.y - ${BASE.toFixed(1)}) / ${(TOP - BASE).toFixed(1)};
    if (h < 0.0 || h > 1.0) return 0.0;
    float where = textureLod(uNoise, (p.xz - uDrift) / 7600.0, 0.0).r + (uCover - 0.5) * 0.3;
    // Flat below, heaped above: only the middle of a cloud reaches high.
    float body = (where - mix(0.5, 0.86, pow(h, 0.8))) * 5.5 * smoothstep(0.0, 0.07, h);
    if (body <= 0.0) return 0.0;
    vec3 q = p; q.xz -= uDrift * 1.0; q.y *= 1.25;
    float lumps = textureLod(uPuff, q / 1500.0, lod).r, fine = textureLod(uPuff, q / 390.0 + 0.3, lod).r;
    return clamp(min(body, 1.0) - (1.0 - lumps) * 0.95 - (1.0 - fine) * 0.32 * (1.0 - 0.6 * body) + 0.16, 0.0, 1.0);
  }
  float hg(float c, float g) { return (1.0 - g * g) / pow(1.0 + g * g - 2.0 * g * c, 1.5); }
  float reach(float up, float tall) { float b = 6371e3 * up; return sqrt(b * b + 2.0 * 6371e3 * tall) - b; }
  void main() {
    vec3 d = fromDome(vUv), air = textureLod(uAir, vec2(vUv.x, max(vUv.y, 0.1)), 0.0).rgb;
    vec3 sum = vec3(0.0); float left = 1.0, near = reach(d.y, ${BASE.toFixed(1)}), far = min(reach(d.y, ${TOP.toFixed(1)}), near + 9000.0), seen = 0.0, weight = 0.0;
    float c = dot(d, uSun), phase = mix(hg(c, 0.62), hg(c, -0.25), 0.45);
    if (near < 70000.0) {
      float dt = (far - near) / float(STEPS), t = near + dt * (0.25 + 0.5 * fract(uPhase + 52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))))), lod = clamp(near / 14000.0, 0.0, 3.0);
      for (int i = 0; i < STEPS; i++, t += dt) {
        // The earth falls away: height is kept above the ground, not above the eye.
        vec3 p = vec3(d.x * t, d.y * t + t * t / 12742e3, d.z * t);
        float much = dens(p, lod);
        if (much <= 0.002) continue;
        float shade = 0.0, step1 = 45.0;
        for (int k = 0; k < 5; k++) { shade += dens(p + uSun * step1, lod + 0.5) * step1; step1 *= 1.9; }
        float depth = much * dt * 0.02, h = (p.y - ${BASE.toFixed(1)}) / ${(TOP - BASE).toFixed(1)};
        // Light that went straight through, and light that found its way round.
        float sun = exp(-shade * 0.02) * phase * 0.62 + exp(-shade * 0.0032) * 0.42;
        vec3 light = uSunlight * sun * (1.0 - 0.45 * exp(-much * 9.0)) + uSkylight * (0.75 + 0.7 * h);
        float held = exp(-depth);
        sum += left * (1.0 - held) * light; seen += left * (1.0 - held) * t; weight += left * (1.0 - held);
        left *= held;
        if (left < 0.015) break;
      }
      if (weight > 0.0) { float clear = exp(-(seen / weight) / 30000.0) * smoothstep(0.0, 0.05, d.y); sum = mix(air * weight, sum, clear); }
    }
    // Ice, very high up, combed by the wind.
    vec2 high = d.xz / (d.y + 0.09) * 7.0 - uDrift / 9000.0;
    float ice = textureLod(uNoise, high * vec2(0.035, 0.11), 0.0).a * 0.65 + textureLod(uNoise, high * vec2(0.11, 0.42) + 0.4, 0.0).a * 0.35;
    ice = smoothstep(0.52, 0.86, ice) * 0.5 * smoothstep(0.03, 0.3, d.y);
    vec3 back = mix(air, uSunlight * (0.42 + 0.12 * hg(c, 0.7)) + uSkylight * 0.4, ice * (uNight > 0.5 ? 0.3 : 1.0));
    gl_FragColor = vec4(sum + back * left, left * (1.0 - ice * 0.7));
  }`

/** The moon in the sky of either look. */
export const MOON = /* glsl */`
  // One dark plain: where on the face, how wide, and how far across for its height.
  float mare(vec2 m, vec2 at, vec2 size) { vec2 v = (m - at) / size; return 1.0 - smoothstep(0.3, 1.3, length(v)); }
  /** The face the moon always turns to us: the seas in their places, and Tycho with its rays. */
  vec3 moon(vec2 m, float r) {
    vec2 w = m + 0.035 * vec2(sin(m.y * 13.0 + 1.0) + 0.6 * sin(m.x * 27.0), sin(m.x * 14.0) + 0.6 * sin(m.y * 25.0 + 2.0));
    // Neighbouring plains run into each other.
    float bright = 1.0;
    bright *= 1.0 - mare(w, vec2(-0.27, 0.52), vec2(0.36, 0.32));
    bright *= 1.0 - mare(w, vec2(0.27, 0.45), vec2(0.21, 0.2));
    bright *= 1.0 - mare(w, vec2(0.47, 0.14), vec2(0.27, 0.2));
    bright *= 1.0 - mare(w, vec2(0.82, 0.29), vec2(0.09, 0.13));
    bright *= 1.0 - mare(w, vec2(0.74, -0.09), vec2(0.13, 0.2));
    bright *= 1.0 - mare(w, vec2(0.53, -0.26), vec2(0.11, 0.11));
    bright *= 1.0 - mare(w, vec2(-0.68, 0.22), vec2(0.27, 0.45));
    bright *= 1.0 - mare(w, vec2(-0.59, -0.4), vec2(0.13, 0.14));
    bright *= 1.0 - mare(w, vec2(-0.26, -0.32), vec2(0.27, 0.22));
    bright *= 1.0 - 0.8 * mare(w, vec2(0.0, 0.84), vec2(0.45, 0.07));
    float seas = 1.0 - bright;
    vec2 t = m - vec2(-0.13, -0.68); float away = length(t), a = atan(t.y, t.x);
    float rays = exp(-away * 3.2) * pow(0.5 + 0.5 * sin(a * 9.0 + sin(a * 4.0) * 2.0), 3.0) + exp(-away * 22.0);
    float grain = 0.05 * sin(m.x * 41.0 + 3.0 * sin(m.y * 23.0)) * sin(m.y * 37.0 + 2.0 * sin(m.x * 31.0));
    float light = (0.74 + grain + 0.3 * rays) * mix(1.0, 0.27, smoothstep(0.05, 0.85, seas)) * sqrt(max(0.0, 1.0 - 0.45 * r * r));
    return vec3(1.0, 0.97, 0.9) * light;
  }
  /** What it adds to the sky toward d, itself standing toward "at", off radians away. */
  vec3 moonlit(vec3 d, vec3 at, float off) {
    vec3 x = normalize(cross(at, vec3(0.0, 1.0, 0.0))), y = cross(x, at); vec2 m = vec2(dot(d, x), dot(d, y)) / 0.017;
    float r = length(m);
    vec3 c = vec3(0.10, 0.12, 0.17) * (exp(-off * 24.0) * 0.5 + exp(-off * 7.0) * 0.1);
    return off < 0.1 && r < 1.1 ? c + moon(mat2(0.94, -0.34, 0.34, 0.94) * m, r) * (1.0 - smoothstep(0.97, 1.03, r)) : c;
  }`

const DOME = /* glsl */`
  varying vec3 vDir; uniform sampler2D uAir, uOne, uTwo; uniform vec3 uSun, uSunlight; uniform float uBlend, uReady, uNight;
  ${WHERE}
  ${MOON}
  void main() {
    vec3 d = normalize(vDir); vec2 at = onDome(d);
    // Across the seam the place in the picture jumps: its size must not be worked out from that.
    vec4 c = vec4(textureLod(uAir, vec2(at.x, max(at.y, 0.1)), 0.0).rgb, 1.0);
    if (uReady > 0.0) c = mix(c, mix(textureLod(uOne, at, 0.0), textureLod(uTwo, at, 0.0), uBlend), uReady);
    float off = acos(clamp(dot(d, uSun), -1.0, 1.0));
    if (uNight > 0.5) {
      // The moon, larger than life so that its face can be made out.
      c.rgb += c.a * moonlit(d, uSun, off);
    } else c.rgb += c.a * uSunlight * (14.0 * (1.0 - smoothstep(0.0055, 0.0085, off)) + 0.7 * exp(-off * 34.0) + 0.16 * exp(-off * 8.0));
    gl_FragColor = vec4(c.rgb, 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }`

/** Heaps of round lumps, repeating without a seam: what clouds are carved with. */
function createPuffs(size = 48): Data3DTexture {
  const data = new Uint8Array(size ** 3), next = random(77)
  const layer = (cells: number) => {
    const at = Float32Array.from({ length: cells ** 3 * 3 }, next)
    return (x: number, y: number, z: number) => {
      const u = x * cells, v = y * cells, w = z * cells, i = Math.floor(u), j = Math.floor(v), k = Math.floor(w)
      let best = 9
      for (let c = -1; c <= 1; c += 1) for (let b = -1; b <= 1; b += 1) for (let a = -1; a <= 1; a += 1) {
        const n = (((k + c + cells) % cells) * cells + ((j + b + cells) % cells)) * cells + ((i + a + cells) % cells)
        const dx = i + a + at[n * 3]! - u, dy = j + b + at[n * 3 + 1]! - v, dz = k + c + at[n * 3 + 2]! - w
        best = Math.min(best, dx * dx + dy * dy + dz * dz)
      }
      return 1 - Math.min(1, Math.sqrt(best))
    }
  }
  const one = layer(4), two = layer(8), three = layer(16)
  for (let z = 0, n = 0; z < size; z += 1) for (let y = 0; y < size; y += 1) for (let x = 0; x < size; x += 1, n += 1) {
    const u = (x + 0.5) / size, v = (y + 0.5) / size, w = (z + 0.5) / size
    data[n] = Math.min(255, 255 * (one(u, v, w) * 0.6 + two(u, v, w) * 0.27 + three(u, v, w) * 0.13) * 1.35)
  }
  const texture = new Data3DTexture(data, size, size, size)
  texture.format = RedFormat
  texture.unpackAlignment = 1
  texture.wrapS = texture.wrapT = texture.wrapR = RepeatWrapping
  texture.magFilter = LinearFilter
  texture.minFilter = LinearMipmapLinearFilter
  texture.generateMipmaps = true
  texture.needsUpdate = true
  return texture
}

export function createStars(count = 1500): BufferGeometry {
  const next = random(4), position: number[] = [], tone: number[] = []
  for (let i = 0; i < count; i += 1) {
    const y = next(), a = next() * 6.283, r = Math.sqrt(1 - y * y), bright = 0.12 + 0.95 * next() ** 7, warm = next()
    position.push(Math.sin(a) * r, y, Math.cos(a) * r)
    tone.push(bright * (0.8 + 0.3 * warm), bright * 0.92, bright * (1.15 - 0.4 * warm))
  }
  const g = new BufferGeometry()
  g.setAttribute('position', new Float32BufferAttribute(position, 3))
  g.setAttribute('color', new Float32BufferAttribute(tone, 3))
  return g
}

/**
 * A computed sky. Air and clouds are painted into a picture of the whole dome, a few rows with
 * each frame, and only that picture is looked up while drawing: however good the clouds are, they
 * cost the headset next to nothing. Two finished pictures are blended, while a third is painted.
 */
export class Sky {
  readonly mesh: Mesh<SphereGeometry, ShaderMaterial>
  readonly stars: Points<BufferGeometry, ShaderMaterial>
  /** Air without clouds, by the same reckoning: the haze before distant land takes its colour from this. */
  readonly air = new WebGLRenderTarget(256, 128, { type: HalfFloatType, depthBuffer: false })
  private readonly domes: WebGLRenderTarget[]
  private readonly painter = new Mesh(new PlaneGeometry(2, 2))
  private readonly scene = new Scene()
  private readonly lens = new OrthographicCamera()
  private readonly airing: ShaderMaterial
  private readonly clouding: ShaderMaterial
  private readonly puffs = createPuffs()
  private readonly wide: number
  private readonly high: number
  private readonly frames: number
  /** The next row to be painted, and how many pictures have been finished for this hour. */
  private row = 0
  private done = 0

  constructor(noise: Texture, strong: boolean) {
    [this.wide, this.high, this.frames] = strong ? [3072, 768, 110] : [1536, 448, 80]
    const target = () => { const t = new WebGLRenderTarget(this.wide, this.high, { type: HalfFloatType, depthBuffer: false }); t.texture.wrapS = RepeatWrapping; return t }
    this.domes = [target(), target(), target()]
    this.air.texture.wrapS = RepeatWrapping
    const flat = { vertexShader: QUAD, depthTest: false, depthWrite: false, toneMapped: false }
    const sun = { value: new Vector3() }, sunlight = { value: new Vector3() }, night = { value: 0 }
    this.airing = new ShaderMaterial({ ...flat, fragmentShader: AIR, uniforms: { uSun: sun, uNight: night, uExposure: { value: 1 }, uDust: { value: 1 }, uTint: { value: new Vector3(1, 1, 1) } } })
    this.clouding = new ShaderMaterial({
      ...flat, fragmentShader: CLOUDS, defines: { STEPS: strong ? 72 : 40 },
      uniforms: { uSun: sun, uSunlight: sunlight, uNight: night, uSkylight: { value: new Vector3() }, uAir: { value: this.air.texture }, uNoise: { value: noise }, uPuff: { value: this.puffs }, uDrift: { value: new Vector2() }, uCover: { value: 0.5 }, uPhase: { value: 0 } },
    })
    this.mesh = new Mesh(new SphereGeometry(950, 48, 32), new ShaderMaterial({
      side: BackSide, depthWrite: false, fog: false, fragmentShader: DOME,
      vertexShader: `varying vec3 vDir; void main() { vDir = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); ${LAST} }`,
      uniforms: { uSun: sun, uSunlight: sunlight, uNight: night, uAir: { value: this.air.texture }, uOne: { value: null }, uTwo: { value: null }, uBlend: { value: 0 }, uReady: { value: 0 } },
    }))
    this.mesh.renderOrder = -10
    const u = this.mesh.material.uniforms
    this.stars = new Points(createStars(), new ShaderMaterial({
      depthWrite: false, blending: AdditiveBlending, fog: false, toneMapped: false, uniforms: { uOne: u.uOne!, uReady: u.uReady!, uSize: { value: 2.4 } },
      vertexShader: `attribute vec3 color; varying vec3 vTone; uniform sampler2D uOne; uniform float uReady, uSize; ${WHERE}
        void main() {
          // Clouds go before the stars, and so does the thick air near the horizon.
          float left = mix(1.0, textureLod(uOne, onDome(position), 0.0).a, uReady);
          vTone = color * left * left * smoothstep(0.02, 0.3, position.y);
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position * 940.0, 1.0); ${LAST}
          gl_PointSize = uSize * (0.7 + 0.9 * max(color.r, color.b));
        }`,
      fragmentShader: 'varying vec3 vTone; void main() { float r = length(gl_PointCoord - 0.5) * 2.0; gl_FragColor = vec4(vTone * smoothstep(1.0, 0.1, r), 1.0); }',
    }))
    this.stars.renderOrder = -9
    this.stars.visible = false
    for (const o of [this.mesh, this.stars]) o.frustumCulled = false
    this.painter.frustumCulled = false
    this.scene.add(this.painter)
  }

  /** Another hour: new air at once; the clouds follow with the next pictures. */
  set(gl: WebGLRenderer, hour: Daylight): void {
    const a = this.airing.uniforms, c = this.clouding.uniforms
    ;(a.uSun!.value as Vector3).set(...sunOf(hour))
    a.uExposure!.value = hour.exposure; a.uDust!.value = hour.dust; (a.uTint!.value as Vector3).fromArray(hour.tint); a.uNight!.value = hour.night ? 1 : 0
    ;(c.uSunlight!.value as Vector3).fromArray(hour.sun); (c.uSkylight!.value as Vector3).fromArray(hour.sky)
    c.uCover!.value = hour.cover
    this.stars.visible = hour.night
    this.row = 0; this.done = 0
    this.mesh.material.uniforms.uReady!.value = 0
    this.draw(gl, this.airing, this.air, 0, this.air.height)
  }

  /** With each frame: paint on, and blend toward the newer picture. */
  update(gl: WebGLRenderer, drift: Vector2, delta: number): void {
    const u = this.mesh.material.uniforms, c = this.clouding.uniforms, [one, two, next] = this.domes as [WebGLRenderTarget, WebGLRenderTarget, WebGLRenderTarget]
    if (this.row === 0) { (c.uDrift!.value as Vector2).copy(drift); c.uPhase!.value = this.done % 2 * 0.5 }
    // A device that is behind already gets less to do; the first pictures are wanted sooner.
    const share = delta > 0.05 ? 0.4 : this.done < 2 ? 2 : 1, rows = Math.max(1, Math.round(this.high / this.frames * share))
    this.draw(gl, this.clouding, next, this.row, rows)
    this.row += rows
    u.uBlend!.value = this.done < 2 ? 0 : Math.min(1, this.row / this.high)
    if (this.done > 0) u.uReady!.value = Math.min(1, u.uReady!.value + delta * 1.5)
    if (this.row < this.high) return
    this.row = 0
    this.done += 1
    // The newest picture is only ever blended to, never jumped to.
    this.domes.splice(0, 3, two, next, one)
    u.uOne!.value = (this.done < 2 ? next : two).texture; u.uTwo!.value = next.texture; u.uBlend!.value = 0
  }

  private draw(gl: WebGLRenderer, material: ShaderMaterial, target: WebGLRenderTarget, from: number, rows: number): void {
    const before = gl.getRenderTarget(), xr = gl.xr.enabled, clear = gl.autoClear, shadows = gl.shadowMap.autoUpdate
    this.painter.material = material
    target.scissorTest = true
    target.scissor.set(0, from, target.width, Math.min(rows, target.height - from))
    gl.xr.enabled = false; gl.autoClear = false; gl.shadowMap.autoUpdate = false
    gl.setRenderTarget(target)
    gl.render(this.scene, this.lens)
    gl.setRenderTarget(before)
    gl.xr.enabled = xr; gl.autoClear = clear; gl.shadowMap.autoUpdate = shadows
  }

  dispose(): void {
    for (const t of [this.air, ...this.domes]) t.dispose()
    for (const m of [this.airing, this.clouding, this.mesh.material, this.stars.material]) m.dispose()
    this.painter.geometry.dispose(); this.mesh.geometry.dispose(); this.stars.geometry.dispose(); this.puffs.dispose()
  }
}
