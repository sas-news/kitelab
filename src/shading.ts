import { type Texture, Vector2, Vector3 } from 'three'

/** What all the painted land has in common, wherever it lies: how it is lit, and how the air lies before it. */
export const f = (v: number) => v.toFixed(1)
/** Nearest thing beyond the bowl, as seen by a kite's camera. */
export const CLOSEST = 40
/** What everything out there has in common: how it is lit, and how the air lies before it. */
export const AIR = /* glsl */`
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
export const PLACE = /* glsl */`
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
export function createUniforms() {
  return {
    uNoise: { value: null as Texture | null }, uAir: { value: null as Texture | null }, uTurf: { value: null as Texture | null }, uColour: { value: null as Texture | null }, uRelief: { value: null as Texture | null },
    uSun: { value: new Vector3(0, 1, 0) }, uSunlight: { value: new Vector3() }, uSkylight: { value: new Vector3() }, uHaze: { value: new Vector3() }, uGlow: { value: new Vector3() },
    uTop: { value: new Vector3() }, uCloud: { value: new Vector3() }, uShade: { value: new Vector3() }, uShine: { value: new Vector3() },
    uWind: { value: new Vector2() }, uTime: { value: 0 }, uNight: { value: 0 }, uThick: { value: 1 }, uDrift: { value: new Vector2() },
  }
}
export type Uniforms = ReturnType<typeof createUniforms>

