import type { KiteDesign, TailStyle } from '@kitelab/kpe'
import { KITE_LOOKS, repaint } from './kites'

export interface TailPiece { at: [number, number, number]; length: number; width: number; colors: [string, string]; style: TailStyle }

/** Every ribbon of a design, in the kite's own axes. */
export function tailsOf({ shape, size, tail, tailStyle, color }: KiteDesign): TailPiece[] {
  if (tail <= 0) return []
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
