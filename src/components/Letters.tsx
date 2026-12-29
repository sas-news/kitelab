import { KITES, type KiteDesign, type KiteId } from '@kitelab/kpe'
import { Text } from '@react-three/drei'
import { useXRift } from '@xrift/world-components'
import { Suspense, useEffect, useMemo } from 'react'
import { DoubleSide, MeshBasicMaterial, Vector4 } from 'three'
import { BRUSH_PATH } from '../constants'
import { useDim, useNight } from '../graphics'

/** How large a letter goes on each sail, metres, and where its middle is; none on what has no flat front. */
const ROOM: Readonly<Record<KiteId, readonly [size: number, y: number] | null>> = {
  diamond: [0.68, 0.08], delta: [0.46, -0.02], rokkaku: [0.92, -0.06], yakko: [0.5, -0.02], box: [0.32, 0.39], giant: [4.1, 0.1], dragon: null,
}
/** Off the cloth, metres: in front of it, and behind it and its sticks; so many times that for a great kite. */
const FRONT = 0.008, BEHIND = -0.024, GREAT = 5

/** Paint that lies on the cloth wherever that is: folded along the spine, and bellied out between the sticks if `belly`. */
function createInk(shape: KiteId, y: number, off: number, belly: boolean): MeshBasicMaterial {
  const { wings } = KITES[shape], first = wings[0]!, second = shape === 'yakko' ? wings[1]! : first
  const uniforms = {
    uAcross: { value: [first, second].map((w) => new Vector4(w.x[0], w.x[1], w.z[0], w.z[1])) },
    uUpright: { value: [first, second].map((w) => new Vector4(w.top[0], w.top[1], w.bottom[0], w.bottom[1])) },
  }
  const ink = new MeshBasicMaterial({ side: DoubleSide, transparent: true, toneMapped: false })
  ink.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms)
    // As createSail does it.
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nuniform vec4 uAcross[2]; uniform vec4 uUpright[2];')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        { float ax = abs(transformed.x), h = transformed.y + ${y.toFixed(3)};
          bool outer = ax > uAcross[0].y; vec4 a = outer ? uAcross[1] : uAcross[0], b = outer ? uUpright[1] : uUpright[0];
          float u = clamp((ax - a.x) / max(1e-5, a.y - a.x), 0.0, 1.0), top = mix(b.x, b.y, u), v = clamp((top - h) / max(1e-5, top - mix(b.z, b.w, u)), 0.0, 1.0);
          transformed.z += mix(a.z, a.w, u) + ${off.toFixed(4)} - ${belly ? '0.11' : '0.0'} * (a.y - a.x) * 4.0 * u * (1.0 - u) * min(1.0, 5.0 * v * (1.0 - v) + 0.15); }`)
  }
  ink.customProgramCacheKey = () => `kitelab-ink ${y} ${off} ${belly}`
  return ink
}

/** One letter on the sail of one kite, to be read from the front, where its flyer stands, and in its place seen through from behind. `belly` for cloth that is drawn so. */
export function Letter({ design, letter, belly }: { design: KiteDesign; letter: string; belly: boolean }) {
  const room = ROOM[design.shape]
  return room && letter.trim() !== '' ? <Painted design={design} letter={letter} belly={belly} size={room[0]} y={room[1]} /> : null
}

function Painted({ design, letter, belly, size, y }: { design: KiteDesign; letter: string; belly: boolean; size: number; y: number }) {
  const { baseUrl } = useXRift(), dim = useDim(), lit = useNight() && design.lights, { shape } = design
  const inks = useMemo(() => (shape === 'box' ? [FRONT] : [FRONT, BEHIND]).map((off) => createInk(shape, y, off * (shape === 'giant' ? GREAT : 1), belly)), [shape, y, belly])
  useEffect(() => () => { for (const ink of inks) ink.dispose() }, [inks])
  return (
    <Suspense fallback={null}>
      {inks.map((ink, side) => (
        <Text
          key={ink.uuid} font={`${baseUrl}${BRUSH_PATH}`} material={ink} glyphGeometryDetail={10} depthOffset={-2} position={[0, y, 0]} fontSize={size} color={design.color === 5 ? '#e0432f' : '#1d2226'}
          outlineColor="#fdf8ec" outlineWidth="5%" anchorX="center" anchorY="middle"
          fillOpacity={side ? 0.4 : 1} outlineOpacity={(side ? 0.4 : 1) * (lit ? 1 : Math.max(0.35, dim))}
        >{letter}</Text>
      ))}
    </Suspense>
  )
}
