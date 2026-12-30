import { useSyncExternalStore } from 'react'
import { DataTexture, LinearMipmapLinearFilter, NearestFilter, SRGBColorSpace } from 'three'
import { KITES, type KiteDesign } from '@kitelab/kpe'
import { createPainting, KITE_LOOKS, paintingOf } from './kites'

/**
 * Pictures that players have painted for their kites: a square of coloured cells laid over the whole
 * sail. A design names its picture only by a mark, reckoned from the picture itself; whoever does
 * not have it yet asks for it (`Arts`).
 */
export const CELLS = 24
export const INKS = [
  '#fdf8ec', '#1d2226', '#8a8f94', '#e0432f', '#e8743a', '#f7b733', '#fff08a', '#6bbf59',
  '#2e7d4f', '#7fd6e8', '#2f7fd1', '#24457a', '#8a3b7a', '#f19ab5', '#f6d7b0', '#7a5232',
] as const
/** Each ink as it is, then darker and lighter: how far towards black (below nought) or white. */
const SHADES = [0, -0.3, -0.56, 0.36, 0.66] as const
/** The same from dark to light, as they lie on the board. */
export const FROM_DARK = [2, 1, 0, 3, 4] as const
// The first sixteen are the inks as they are, so that pictures kept before there were shades are still good.
const DIGITS = '0123456789abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ!#$%&()*+,-./:;<=>', LONG = CELLS * CELLS
/** One sign for each cell, colour and shade together, row by row from the lower left. */
export type Art = string
export const BLANK: Art = '0'.repeat(LONG)
export const isArt = (v: unknown): v is Art => typeof v === 'string' && v.length === LONG && [...v].every((c) => DIGITS.includes(c))
export const markOfArt = (art: Art): number => { let h = 2166136261; for (let i = 0; i < art.length; i += 1) h = Math.imul(h ^ art.charCodeAt(i), 16777619) >>> 0; return h || 1 }

const arts = new Map<number, Art>(), textures = new Map<number, DataTexture>(), listeners = new Set<() => void>()
let version = 0
export const artOf = (mark: number): Art | undefined => arts.get(mark)
export function keepArt(art: Art): number {
  const mark = markOfArt(art)
  if (!arts.has(mark)) { arts.set(mark, art); version += 1; for (const tell of listeners) tell() }
  return mark
}
const subscribe = (tell: () => void) => { listeners.add(tell); return () => { listeners.delete(tell) } }
/** Draws anew when a picture arrives. */
export const useArts = (): number => useSyncExternalStore(subscribe, () => version)

const rgb = SHADES.flatMap((s) => INKS.map((c) => { const n = parseInt(c.slice(1), 16); return [n >> 16, (n >> 8) & 255, n & 255].map((v) => Math.round(s < 0 ? v * (1 + s) : v + (255 - v) * s)) as [number, number, number] }))
/** Every colour there is: an ink's number, and sixteen more for each shade. */
export const TINTS: readonly string[] = rgb.map((c) => `#${c.map((v) => v.toString(16).padStart(2, '0')).join('')}`)
export function fill(data: Uint8Array, art: Art): void {
  for (let i = 0; i < LONG; i += 1) { const c = rgb[DIGITS.indexOf(art[i]!)]!; data[i * 4] = c[0]; data[i * 4 + 1] = c[1]; data[i * 4 + 2] = c[2]; data[i * 4 + 3] = 255 }
}
export function createArtTexture(art: Art): DataTexture {
  const data = new Uint8Array(LONG * 4)
  fill(data, art)
  const texture = new DataTexture(data, CELLS, CELLS)
  texture.colorSpace = SRGBColorSpace
  // Cells with sharp edges, as in a mosaic.
  texture.magFilter = NearestFilter; texture.minFilter = LinearMipmapLinearFilter; texture.generateMipmaps = true; texture.anisotropy = 4
  texture.needsUpdate = true
  return texture
}
/** What is on the sail of a design: the player's picture once it is here, until then the kite's own. */
export function faceOf({ shape, color, paint }: Pick<KiteDesign, 'shape' | 'color' | 'paint'>): DataTexture {
  const art = paint ? arts.get(paint) : undefined
  if (!art) return paintingOf(shape, color)
  let texture = textures.get(paint)
  if (!texture) {
    // Only so many at a time; one still in use would merely be made again.
    if (textures.size > 40) { const [old] = textures.keys(); textures.get(old!)!.dispose(); textures.delete(old!) }
    texture = createArtTexture(art)
    textures.set(paint, texture)
  }
  return texture
}

/** Whether a cell is on the sail of this shape at all, a little beyond its edge included. */
export function onSail(shape: KiteDesign['shape'], x: number, y: number): boolean {
  const { wings, noseY, tailY } = KITES[shape], half = Math.max(...wings.map((w) => w.x[1])), slack = 0.6 / CELLS
  const px = Math.abs((x + 0.5) / CELLS * 2 - 1) * half, py = tailY + (y + 0.5) / CELLS * (noseY - tailY), more = slack * (noseY - tailY)
  return wings.some((w) => {
    const t = (px - w.x[0]) / Math.max(1e-6, w.x[1] - w.x[0])
    if (t < -0.02 || t > 1 + slack * 2) return false
    return py < w.top[0] + (w.top[1] - w.top[0]) * t + more && py > w.bottom[0] + (w.bottom[1] - w.bottom[0]) * t - more
  })
}

/** The kite's own painting as near as the cells and colours come, to go on from. */
export function copyOf(shape: KiteDesign['shape'], scheme: number): Art {
  const source = createPainting(shape, CELLS, scheme), data = source.image.data as Uint8Array
  source.dispose()
  let art = ''
  for (let i = 0; i < LONG; i += 1) {
    let best = 0, least = Infinity
    rgb.forEach(([r, g, b], k) => { const d = (r - data[i * 4]!) ** 2 * 0.3 + (g - data[i * 4 + 1]!) ** 2 * 0.59 + (b - data[i * 4 + 2]!) ** 2 * 0.11; if (d < least) { least = d; best = k } })
    art += DIGITS[best]!
  }
  return art
}

/** A stroke from one cell to another, as wide as `brush`; `mirror` does the same on the other side. */
export function stroke(art: Art, from: readonly [number, number], to: readonly [number, number], ink: number, brush: number, mirror: boolean): Art {
  const cells = [...art], digit = DIGITS[ink]!, steps = Math.max(1, Math.abs(to[0] - from[0]), Math.abs(to[1] - from[1])), low = -Math.floor((brush - 1) / 2)
  for (let s = 0; s <= steps; s += 1) {
    const x = Math.round(from[0] + (to[0] - from[0]) * s / steps), y = Math.round(from[1] + (to[1] - from[1]) * s / steps)
    for (let j = 0; j < brush; j += 1) for (let i = 0; i < brush; i += 1) {
      const u = x + low + i, v = y + low + j
      if (u < 0 || v < 0 || u >= CELLS || v >= CELLS) continue
      cells[v * CELLS + u] = digit
      if (mirror) cells[v * CELLS + CELLS - 1 - u] = digit
    }
  }
  return cells.join('')
}
/** Everything of one colour that hangs together with a cell. */
export function flood(art: Art, [x, y]: readonly [number, number], ink: number, mirror: boolean): Art {
  const cells = [...art], digit = DIGITS[ink]!
  for (const start of mirror ? [x, CELLS - 1 - x] : [x]) {
    const was = cells[y * CELLS + start]!, open = [y * CELLS + start]
    if (was === digit) continue
    while (open.length > 0) {
      const i = open.pop()!, u = i % CELLS
      if (cells[i] !== was) continue
      cells[i] = digit
      if (u > 0) open.push(i - 1)
      if (u < CELLS - 1) open.push(i + 1)
      if (i >= CELLS) open.push(i - CELLS)
      if (i < LONG - CELLS) open.push(i + CELLS)
    }
  }
  return cells.join('')
}
export const nameOfShape = (shape: KiteDesign['shape']): string => KITE_LOOKS[shape].label
