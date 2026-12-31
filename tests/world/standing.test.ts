import { describe, expect, it } from 'vitest'
import { FlightSession, GustyWind } from '@kitelab/kpe'
import { StandingReel } from '../../src/standing'

const FRAME = 1 / 60
/** A kite that is up, tied to a reel nobody holds. */
function flying(): FlightSession {
  const s = new FlightSession(new GustyWind({ speed: 5.5, seed: 7 }), { x: 0, y: 1.2, z: 0 })
  s.take()
  for (let i = 0; i < 40 * 60; i += 1) s.update(FRAME)
  s.putDown()
  return s
}
/** What presses it: `early` tells when it goes down (a finger, a trigger), `late` when it is up again (a mouse), a frame or so after. */
const press = (kind: 'early' | 'late', reel: StandingReel, s: FlightSession, seconds: number) => {
  if (kind === 'early') reel.press()
  for (let t = 0; t < seconds; t += FRAME) reel.update(s, FRAME, true)
  reel.update(s, FRAME, false)
  if (kind === 'late') reel.press()
  for (let i = 0; i < 30; i += 1) reel.update(s, FRAME, false)
}

describe.each(['early', 'late'] as const)('a reel that stands by itself, the click told of %s', (kind) => {
  it('gives line and stops by turns', () => {
    const s = flying(), reel = new StandingReel(), seen: string[] = []
    for (let i = 0; i < 4; i += 1) { press(kind, reel, s, 0.1); seen.push(s.reel) }
    expect(seen).toEqual(['out', 'hold', 'out', 'hold'])
  })

  it('held, winds in by itself until it is clicked, and then gives line again', () => {
    const s = flying(), reel = new StandingReel(), line = s.lineOut
    press(kind, reel, s, 1)
    expect(s.reel).toBe('in')
    for (let i = 0; i < 120; i += 1) s.update(FRAME)
    expect(s.reel).toBe('in')
    expect(s.lineOut).toBeLessThan(line - 3)
    press(kind, reel, s, 0.1)
    expect(s.reel).toBe('hold')
    press(kind, reel, s, 0.1)
    expect(s.reel).toBe('out')
  })

  it('winds in from giving line, and a long press stops it as well', () => {
    const s = flying(), reel = new StandingReel()
    press(kind, reel, s, 0.1)
    press(kind, reel, s, 1)
    expect(s.reel).toBe('in')
    press(kind, reel, s, 1)
    expect(s.reel).toBe('hold')
  })

  it('a click right after a long press counts', () => {
    const s = flying(), reel = new StandingReel()
    if (kind === 'early') reel.press()
    for (let i = 0; i < 40; i += 1) reel.update(s, FRAME, true)
    reel.update(s, FRAME, false)
    if (kind === 'late') reel.press()
    for (let i = 0; i < 3; i += 1) reel.update(s, FRAME, false)
    press(kind, reel, s, 0.1)
    expect(s.reel).toBe('hold')
  })
})

it('a click over within a frame, or with nothing to be seen going down, is a tap', () => {
  const s = flying(), reel = new StandingReel()
  reel.press()
  reel.update(s, FRAME, false)
  expect(s.reel).toBe('out')
})
it('a press that the platform never tells of does nothing', () => {
  const s = flying(), reel = new StandingReel()
  for (let i = 0; i < 6; i += 1) reel.update(s, FRAME, true)
  for (let i = 0; i < 60; i += 1) reel.update(s, FRAME, false)
  expect(s.reel).toBe('hold')
})
