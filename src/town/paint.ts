import { DataTexture, DataUtils, HalfFloatType, LinearFilter, RGBAFormat, ShaderMaterial } from 'three'
import { AIR, PLACE, type Uniforms } from '../shading'
import { GRID } from './plan'

/** What a face is made of; see the shader. */
export const STUFF = { plain: 0, lamp: 1, timber: 2, roof: 3, stone: 4, plaster: 5, cloth: 6, planks: 7, ground: 8, water: 9 } as const

/** Three numbers for every metre of ground: up to what height it is shaded, how closely it is built round, and the lamplight on it. */
export function shadeTexture(shade: Float32Array, crowd: Float32Array, lamps: Float32Array): DataTexture {
  const data = new Uint16Array(shade.length * 4)
  for (let i = 0; i < shade.length; i += 1) { [shade, crowd, lamps].forEach((of, k) => { data[i * 4 + k] = DataUtils.toHalfFloat(of[i]!) }) }
  const t = new DataTexture(data, GRID.wide, GRID.long, RGBAFormat, HalfFloatType)
  t.minFilter = t.magFilter = LinearFilter
  t.needsUpdate = true
  return t
}

/**
 * Everything built in the town. Beams, windows, tiles and joints are painted on, each as the share
 * of the pixel it covers; what gets finer than the picture passes into its mean. Nothing lies a
 * hair's breadth in front of anything else, so there is nothing that could flicker.
 */
export function townMaterial(uniforms: Uniforms & { uDark: { value: DataTexture | null } }, real: boolean, far = false): ShaderMaterial {
  return new ShaderMaterial({
    uniforms, defines: { ...(real && { REAL: '' }), ...(far && { FAR: '' }) },
    vertexShader: /* glsl */`
      attribute vec4 aTone, aSpot; attribute float aLayer; varying vec4 vTone, vSpot; varying vec3 vNormal, vWorld, vHere; flat varying float vOwn; flat varying vec2 vFace; uniform float uTime;
      ${PLACE}
      // Eyes that see from a finger's breadth on cannot tell, 300 m away, which of two things half a metre
      // apart is in front. What lies on something else is counted nearer, by as much as is lost there.
      vec4 onTop(vec4 p, float layer) {
        #ifndef FAR
          float near = p.w - min(layer * 1.6e-5 * p.w * p.w, p.w * 0.1);
          if (layer > 0.5 && p.w > 1.0) p.z = p.w * (projectionMatrix[3][2] / near - projectionMatrix[2][2]);
        #endif
        return p;
      }
      void main() {
        vec3 at = position;
        // A flag runs in waves that grow toward its end.
        if (aTone.a > 5.5 && aTone.a < 6.5) at.z += sin(uTime * 7.0 - aSpot.x * 1.1) * aSpot.x * 0.07;
        vec4 here = vec4(at, 1.0); vec3 n = normal;
        // What decides by chance must be the same all over a face, to the last digit.
        vTone = aTone; vSpot = aSpot; vFace = aSpot.zw; vOwn = 0.5;
        #ifdef USE_INSTANCING
          here = instanceMatrix * here;
          vec3 s = vec3(dot(instanceMatrix[0].xyz, instanceMatrix[0].xyz), dot(instanceMatrix[1].xyz, instanceMatrix[1].xyz), dot(instanceMatrix[2].xyz, instanceMatrix[2].xyz));
          n = normalize(mat3(instanceMatrix) * (n / s));
          vOwn = fract(dot(instanceMatrix[3].xz, vec2(0.137, 0.291)));
          vOwn = floor(vOwn * 256.0) / 256.0;
        #endif
        #ifdef USE_INSTANCING_COLOR
          if (aTone.a > 1.5 && aTone.a < 2.5 || aTone.a > 4.5 && aTone.a < 6.5) vTone.rgb *= instanceColor;
        #endif
        vHere = here.xyz; vNormal = mat3(modelMatrix) * n;
        vWorld = (modelMatrix * here).xyz;
        gl_Position = onTop(onScreen(vWorld), aLayer);
      }`,
    fragmentShader: /* glsl */`
      varying vec4 vTone, vSpot; varying vec3 vNormal, vWorld, vHere; flat varying float vOwn; flat varying vec2 vFace; uniform sampler2D uDark;
      ${AIR}
      float hash(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
      /** How much of a pixel w wide lies within h of the middle of something. */
      float band(float x, float h, float w) { return clamp((min(x + w * 0.5, h) - max(x - w * 0.5, -h)) / w, 0.0, 1.0); }
      /** The same for lines that come again every p. */
      float lines(float x, float p, float h, float w) { return mix(band((fract(x / p + 0.5) - 0.5) * p, h, w), 2.0 * h / p, smoothstep(0.35, 0.8, w / p)); }
      const float STOREY = 2.85;
      vec3 front(vec2 p, vec2 w, vec3 plaster, bool timber, out float glow) {
        float bays = max(2.0, floor(vFace.x / 2.3 + 0.5)), bay = vFace.x / bays, i = floor(p.x / bay), storey = floor(p.y / STOREY);
        float cx = p.x - (i + 0.5) * bay, cy = p.y - (storey + 0.5) * STOREY, blur = smoothstep(0.22, 0.6, max(w.x / bay, w.y / STOREY));
        float pick = hash(vec2(i + 17.0 * storey, vOwn * 91.7 + vFace.y * 3.0));
        bool door = vFace.y > 0.5 && vFace.y < 1.5 && storey < 0.5 && abs(i - floor(bays * 0.5)) < 0.5, blind = pick < 0.16 && !door;
        vec3 wood = mix(vec3(0.085, 0.048, 0.028), vec3(0.16, 0.085, 0.045), vOwn), c = plaster;
        if (timber && storey < 0.5) c = mix(plaster, vec3(0.33, 0.30, 0.26), 0.55);
        float beams = 0.0;
        if (timber && storey > 0.5) {
          beams = max(lines(p.x, bay, 0.09, w.x), max(lines(p.y, STOREY, 0.12, w.y), band(cy + 0.72, 0.065, w.y)));
          // A brace where there is no window, and beside some that are there.
          float lean = (pick < 0.5 ? 1.0 : -1.0) * cx * 1.9 + cy;
          if (blind) beams = max(beams, max(band(lean, 0.17, w.x * 1.9 + w.y), band(-lean + 2.0 * cy, 0.17, w.x * 1.9 + w.y)));
        }
        c = mix(c, wood, beams);
        glow = 0.0;
        vec3 trim = vOwn < 0.5 ? vec3(0.62, 0.57, 0.48) : wood * 1.4;
        if (door) {
          float d = band(cx, 0.55, w.x) * band(p.y - 1.05, 1.05, w.y), f = band(cx, 0.7, w.x) * band(p.y - 1.12, 1.14, w.y);
          c = mix(mix(c, trim, f), mix(vec3(0.12, 0.07, 0.04), vec3(0.09, 0.14, 0.12), step(0.6, vOwn)) * (1.0 - 0.35 * lines(p.x, 0.22, 0.012, w.x)), d);
        } else if (!blind) {
          float pane = band(cx, 0.44, w.x) * band(cy - 0.12, 0.6, w.y), frame = band(cx, 0.55, w.x) * band(cy - 0.12, 0.72, w.y);
          float cross = max(band(cx, 0.03, w.x), max(band(cy - 0.3, 0.025, w.y), band(cy + 0.08, 0.02, w.y)));
          float shut = vOwn > 0.35 ? band(abs(cx) - 0.77, 0.21, w.x) * band(cy - 0.12, 0.66, w.y) : 0.0;
          vec3 leaf = vOwn > 0.78 ? vec3(0.11, 0.19, 0.16) : vOwn > 0.56 ? vec3(0.2, 0.075, 0.045) : vec3(0.13, 0.17, 0.22);
          c = mix(c, leaf * (1.0 - 0.3 * lines(p.y, 0.16, 0.02, w.y)), shut);
          c = mix(c, trim, frame);
          c = mix(c, vec3(0.055, 0.07, 0.085), pane * (1.0 - cross));
          glow = pane * (1.0 - cross) * step(0.52, hash(vec2(pick, vOwn)));
        }
        // From afar: so much wood, so much glass, and the rest wall.
        vec3 mean = mix(mix(plaster, wood, timber ? 0.24 : 0.02), vec3(0.09, 0.09, 0.09), 0.2);
        glow = mix(glow, 0.1, blur);
        c = mix(c, mean, blur);
        // Stones at the foot, damp and splashed.
        return c * mix(0.72, 1.0, smoothstep(0.0, 1.3, p.y));
      }
      vec3 tiles(vec2 p, vec2 w) {
        vec3 c = mix(vec3(0.33, 0.105, 0.055), vec3(0.27, 0.13, 0.085), fract(vOwn * 7.3));
        c = mix(c, vec3(0.17, 0.105, 0.085), 0.55 * step(0.8, fract(vOwn * 3.1)));
        float row = floor(p.y / 0.36), fine = 1.0 - smoothstep(0.1, 0.3, max(w.x, w.y)), x = p.x / 0.3 + 0.5 * mod(row, 2.0);
        c *= 1.0 + fine * 0.42 * (hash(vec2(floor(x), row) + vOwn) - 0.5);
        c *= 1.0 - 0.5 * lines(p.y, 0.36, 0.035, w.y) - 0.22 * lines(x * 0.3, 0.3, 0.018, w.x);
        vec4 moss = texture2D(uNoise, vHere.xz / 41.0);
        return mix(c, vec3(0.13, 0.13, 0.075), 0.4 * smoothstep(0.55, 0.85, moss.g)) * (0.85 + 0.35 * moss.b);
      }
      vec3 stones(vec2 p, vec2 w, vec3 c) {
        // On top of the wall: flags, and the two rails of the guns.
        if (vFace.y > 2.5) {
          c *= 1.0 - 0.3 * max(lines(p.y, 1.9, 0.03, w.y), lines(p.x + 1.1 * mod(floor(p.y / 1.9), 2.0), 2.2, 0.03, w.x));
          c *= 0.85 + 0.3 * texture2D(uNoise, p / 23.0).b;
          return mix(c, vec3(0.075, 0.07, 0.07), max(band(p.y - 7.7, 0.1, w.y), band(p.y - 9.4, 0.1, w.y)));
        }
        // Blocks as high as a man, laid in courses.
        bool wall = vFace.y > 1.5;
        float big = wall ? 1.0 : 0.33, high = 1.7 * big, wide = 3.6 * big, row = floor(p.y / high), x = p.x + wide * (0.5 * mod(row, 2.0) + (wall ? 0.22 * hash(vec2(row, 3.0)) : 0.0));
        float fine = 1.0 - smoothstep(0.3, 0.9, max(w.x / wide, w.y / high)), own = hash(vec2(floor(x / wide), row));
        c *= 1.0 + fine * (wall ? 0.24 : 0.16) * (own - 0.5);
        if (wall) {
          // Here and there a stone of another quarry, and pairs of small ones where a big one has been replaced.
          c = mix(c, c * vec3(1.06, 0.95, 0.82), fine * step(0.86, own));
          if (own < 0.13) c *= 1.0 - 0.38 * fine * max(band(fract(x / wide) * wide - wide * 0.5, 0.035, w.x), band(fract(p.y / high) * high - high * 0.5, 0.035, w.y));
          // Every block is dressed: its edges are cut back, so that the upper one is lit and the lower one lies in shade.
          float inner = (fract(p.y / high) - 0.5) * high;
          c *= 1.0 + fine * (0.2 * band(inner - high * 0.5 + 0.13, 0.09, w.y) - 0.2 * band(inner + high * 0.5 - 0.13, 0.09, w.y));
        }
        c *= 1.0 - 0.38 * max(lines(p.y, high, 0.035 * big, w.y), lines(x, wide, 0.03 * big, w.x) );
        if (wall) {
          // Spouts that drain the walk, and slits for a look out; under each the wall is dark with what ran down.
          float bay = (fract(p.x / 13.7) - 0.5) * 13.7, spout = band(bay, 0.3, w.x) * band(p.y - 41.6, 0.45, w.y), slit = band(abs(bay) - 4.4, 0.16, w.x) * band(p.y - 25.4, 1.1, w.y);
          float wet = smoothstep(0.9, 0.1, abs(bay + 0.5 * (texture2D(uNoise, vec2(p.y / 31.0, 0.3)).b - 0.5))) * smoothstep(14.0, 41.0, p.y) * step(p.y, 41.6);
          c *= 1.0 - 0.3 * wet;
          c = mix(c, vec3(0.03, 0.03, 0.035), max(spout, slit));
          // A hundred years of rain.
          float run = texture2D(uNoise, vec2(p.x / 47.0, p.y / 610.0)).g, broad = texture2D(uNoise, p / 173.0).r;
          c *= 0.8 + 0.4 * broad; c *= 1.0 - 0.34 * smoothstep(0.5, 0.8, run) * smoothstep(0.0, 34.0, p.y);
          c = mix(c, vec3(0.13, 0.15, 0.1), 0.45 * smoothstep(7.0, 0.0, p.y + 9.0 * (run - 0.5)));
        }
        return c;
      }
      vec3 cobbles(vec2 at, vec2 w) {
        vec4 broad = texture2D(uNoise, at / 61.0), spots = texture2D(uNoise, at.yx / 13.0);
        vec3 c = mix(vec3(0.29, 0.265, 0.23), vec3(0.235, 0.225, 0.21), broad.g) * (0.82 + 0.36 * spots.b);
        float big = max(w.x, w.y), fine = 1.0 - smoothstep(0.05, 0.16, big);
        if (fine > 0.0) {
          vec2 p = at / vec2(0.21, 0.17); p.x += 0.5 * mod(floor(p.y), 2.0);
          vec2 id = floor(p), q = fract(p) - 0.5; q += 0.12 * (vec2(hash(id), hash(id + 7.0)) - 0.5);
          float stone = 1.0 - smoothstep(0.3, 0.52, pow(pow(abs(q.x), 3.0) + pow(abs(q.y), 3.0), 0.3333));
          c *= mix(1.0, (0.55 + 0.55 * stone) * (0.82 + 0.36 * hash(id + 3.0)), fine);
        }
        return c;
      }
      void main() {
        vec3 n = normalize(vNormal), way = vWorld - cameraPosition; float far = length(way); way /= far;
        vec2 p = vSpot.xy, w = max(vec2(length(vec2(dFdx(p.x), dFdy(p.x))), length(vec2(dFdx(p.y), dFdy(p.y)))), 1e-4);
        vec2 g = vHere.xz, wg = max(vec2(length(vec2(dFdx(g.x), dFdy(g.x))), length(vec2(dFdx(g.y), dFdy(g.y)))), 1e-4);
        if (!gl_FrontFacing) n = -n;
        vec2 spot = (vHere.xz + n.xz * 0.9 - vec2(${GRID.x.toFixed(1)}, ${GRID.z.toFixed(1)})) / vec2(${GRID.wide.toFixed(1)}, ${GRID.long.toFixed(1)});
        vec3 shade = texture2D(uDark, clamp(spot, 0.0, 1.0)).rgb;
        // Beyond the plan there is only the long wall, with nothing before it.
        if (abs(spot.x - 0.5) > 0.5 || abs(spot.y - 0.5) > 0.5) shade = vec3(0.0);
        float sun = (1.0 - 0.5 * cloudAt(vWorld.xz)) * smoothstep(shade.r - 0.5, shade.r + 0.5, vHere.y + 0.25 + 0.6 * n.y);
        float open = 1.0 - 0.55 * shade.g * (1.0 - smoothstep(0.0, 11.0, vHere.y));
        vec3 tone = vTone.rgb; float glow = 0.0; int stuff = int(vTone.a + 0.5);
        if (stuff == 1) glow = 1.0;
        else if (stuff == 2) tone = front(p, w, tone, true, glow);
        else if (stuff == 5) tone = front(p, w, tone, false, glow);
        else if (stuff == 3) tone = tiles(p, w);
        else if (stuff == 4) tone = stones(p, w, tone);
        else if (stuff == 6) tone = mix(tone, vec3(0.75, 0.7, 0.6), vFace.y * lines(p.y, 0.9, 0.225, w.y));
        else if (stuff == 7) tone *= (0.8 + 0.4 * mix(hash(vec2(floor(p.x / 0.3), 1.0)), 0.5, smoothstep(0.1, 0.3, w.x))) * (1.0 - 0.45 * lines(p.x, 0.3, 0.02, w.x));
        else if (stuff == 8) tone = cobbles(g, wg);
        vec3 lit = tone * (uSunlight * (max(0.0, dot(n, uSun)) * 0.9 + 0.1) * sun + uSkylight * (0.62 + 0.38 * n.y) * open);
        if (stuff == 9) {
          vec2 wave = (texture2D(uNoise, g / 9.0 + uTime * 0.013).gb - 0.5) * 0.10 * (1.0 - smoothstep(20.0, 160.0, far));
          vec3 back = reflect(way, normalize(vec3(wave.x, 1.0, wave.y)));
          lit = mix(vec3(0.05, 0.085, 0.075) * (uSunlight * uSun.y * sun + uSkylight), mix(hazeAt(back), uSkylight, 0.5), 0.12 + 0.6 * pow(1.0 - max(0.0, back.y), 4.0));
        }
        lit = mix(lit, vec3(1.0, 0.66, 0.3) * 0.9, min(1.0, glow) * uNight);
        // Lamplight on the stones under the lamps, on the square, and a little out of the windows of narrow streets.
        float square = 1.0 - smoothstep(12.0, 46.0, length(vHere - vec3(0.0, 2.0, 0.0))), low = 1.0 - smoothstep(2.5, 9.0, vHere.y);
        lit += tone * vec3(1.0, 0.6, 0.28) * uNight * (0.1 * square + 0.42 * shade.b * low + 0.05 * (1.0 - smoothstep(0.0, 14.0, vHere.y)));
        gl_FragColor = vec4(through(lit, way, far, vHere.y, 0.0), 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  })
}
