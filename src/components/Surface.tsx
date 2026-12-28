import { useEffect, useMemo } from 'react'
import { DataTexture, LinearFilter, LinearMipmapLinearFilter, RepeatWrapping, type Side, FrontSide, SRGBColorSpace } from 'three'
import { useDim, useLook } from '../graphics'

type Kind = 'wood' | 'metal' | 'paint' | 'paper' | 'cloth'
const FINISH: Record<Kind, { roughness: number; metalness: number }> = {
  wood: { roughness: 0.62, metalness: 0 },
  metal: { roughness: 0.28, metalness: 1 },
  paint: { roughness: 0.35, metalness: 0.05 },
  paper: { roughness: 0.9, metalness: 0 },
  cloth: { roughness: 0.85, metalness: 0 },
}

/** Wood grain: long wavering streaks, light enough to be tinted by the surface colour. */
function createGrain(): DataTexture {
  const w = 64, h = 256
  const data = new Uint8Array(w * h * 4)
  for (let y = 0; y < h; y += 1) {
    for (let x = 0; x < w; x += 1) {
      const v = y / h * Math.PI * 2, u = x / w * Math.PI * 2
      const ring = Math.sin(u * 5 + 1.2 * Math.sin(v) + 0.6 * Math.sin(v * 3 + u))
      const fine = Math.sin(u * 23 + Math.sin(v * 2) * 1.5) * 0.5 + Math.sin(u * 41 + v) * 0.3
      const c = 222 + 18 * ring + 12 * fine
      data.set([c, c * 0.95, c * 0.88, 255], (y * w + x) * 4)
    }
  }
  const t = new DataTexture(data, w, h)
  t.colorSpace = SRGBColorSpace
  t.wrapS = RepeatWrapping
  t.wrapT = RepeatWrapping
  t.magFilter = LinearFilter
  t.minFilter = LinearMipmapLinearFilter
  t.generateMipmaps = true
  t.needsUpdate = true
  return t
}

/** One material for solid things: cheap by default, physically based in the better graphics. */
export function Surface({ color, kind = 'paint', glow = 0, side = FrontSide, painted = false }: {
  color: string
  kind?: Kind
  /** Self-light, so signs stay readable from the shaded side, and what is written on paper also at night. */
  glow?: number
  side?: Side
  /** Its colours come with its shape. */
  painted?: boolean
}) {
  const real = useLook().graphics === 'real', dim = useDim()
  const grain = useMemo(() => (real && kind === 'wood' ? createGrain() : null), [real, kind])
  useEffect(() => () => grain?.dispose(), [grain])
  return real
    ? <meshStandardMaterial key="real" color={color} map={grain} {...FINISH[kind]} emissive={color} emissiveIntensity={glow * (kind === 'paper' ? 2.6 - 1.3 * dim : 0.5)} side={side} vertexColors={painted} />
    : <meshLambertMaterial key="normal" color={color} emissive={color} emissiveIntensity={glow * (0.35 + 0.65 * dim)} side={side} vertexColors={painted} />
}
