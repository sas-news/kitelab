import type { KiteDesign, TailStyle } from '@kitelab/kpe'
import { BufferGeometry, Float32BufferAttribute } from 'three'
import { KITE_LOOKS, repaint } from './kites'

export interface TailPiece { at: [number, number, number]; length: number; width: number; colors: [string, string]; style: TailStyle }

/** Every ribbon of a design, in the kite's own axes. */
export function tailsOf({ shape, size, tail, tailStyle, color }: KiteDesign): TailPiece[] {
  // A dragon's is its body, and drawn in another way.
  if (tail <= 0 || shape === 'dragon') return []
  const paint = (c: string) => `#${repaint(parseInt(c.slice(1), 16), color).toString(16).padStart(6, '0')}`
  return KITE_LOOKS[shape].tails.flatMap(({ at: [x, y, z], width, colors }) => {
    const across = tailStyle === 'streamers' ? [-0.07, 0, 0.07] : [0]
    return across.map((dx, i) => ({
      at: [(x + dx) * size, y * size, z * size] as [number, number, number],
      // The middle one of three hangs a little longer.
      length: tail * size * (across.length > 1 && i !== 1 ? 0.88 : 1), width: width * size, style: tailStyle,
      colors: [paint(colors[0]), paint(colors[1])] as [string, string],
    }))
  })
}

export const TAIL_NODES = 16
/** A long one has more of them, or it would lie in the air like a folding rule. */
export const nodesOf = (length: number) => Math.min(31, Math.max(TAIL_NODES, Math.round(length / 0.95) + 1))

/** Width of the ribbon so far along it, 0 to 1; with bows it is only the string they are tied to. */
export const tailWidth = (style: TailStyle, u: number) => (style === 'bows' ? 0.14 : 1) * (1 - 0.5 * u)

/** Two triangles of cloth, knotted in the middle. */
export const BOW = new BufferGeometry()
  .setAttribute('position', new Float32BufferAttribute([0, 0, 0, 1, 0.55, 0.15, 1, -0.55, 0.15, 0, 0, 0, -1, -0.55, 0.15, -1, 0.55, 0.15], 3))
export const BOW_EVERY = 2
export const bowSize = (width: number, i: number) => width * Math.max(0.8, 1.5 - 0.06 * i)
