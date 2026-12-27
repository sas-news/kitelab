import { describe, expect, it } from 'vitest'
import { buildKite, type Contact, FlightSession, Rampart, SKIES, usualDesign, Weather } from '../src/index'

const shape = { x: 0, z: 160, radius: 260, back: 180, height: 50, thickness: 12 }
const weather = (sky: 'calm' | 'normal' | 'hard', speed = 5.5) => {
  const w = new Weather({ speed, seed: 20261, ...SKIES[sky].weather })
  w.rampart = new Rampart(shape)
  return w
}
/** Mean wind downwind and upward. */
const mean = (w: Weather, y: number, z: number) => {
  const o = { x: 0, y: 0, z: 0 }, n = 200
  let along = 0, up = 0
  for (let i = 0; i < n; i += 1) { w.sample(0, y, z, i * 1.7, o); along -= o.z / n; up += o.y / n }
  return { along, up }
}

describe('the wind at a high wall', () => {
  const w = weather('calm')
  it('blows fair on the square, turns back at the foot, and rises over the top', () => {
    expect(mean(w, 15, 0).along).toBeGreaterThan(1)
    expect(mean(w, 5, -92).along).toBeLessThan(0)
    expect(mean(w, 55, -95).up).toBeGreaterThan(2)
  })
  it('runs back behind the wall, and is itself again far out', () => {
    expect(mean(w, 15, -200).along).toBeLessThan(0)
    expect(mean(w, 30, -700).along).toBeGreaterThan(3)
  })
  it('is the same for all at the same place and time', () => {
    const a = { x: 0, y: 0, z: 0 }, b = { x: 0, y: 0, z: 0 }
    weather('hard').sample(3, 40, -130, 77, a); weather('hard').sample(3, 40, -130, 77, b)
    expect(a).toEqual(b)
  })
})

describe('the wall itself', () => {
  const wall = new Rampart(shape), out: Contact = { depth: 0, nx: 0, ny: 0, nz: 0 }
  it('pushes out by the nearest side, and is not there above or beside', () => {
    expect(wall.solid(0, 20, -99, out)).toBe(false)
    expect(wall.solid(0, 51, -106, out)).toBe(false)
    expect(wall.solid(0, 20, -101, out)).toBe(true)
    expect(out.nz).toBeCloseTo(1); expect(out.depth).toBeCloseTo(1)
    expect(wall.solid(0, 20, -111, out)).toBe(true)
    expect(out.nz).toBeCloseTo(-1)
    expect(wall.solid(0, 49.5, -106, out)).toBe(true)
    expect(out.ny).toBe(1)
  })
  it('can be flown over with line enough, and never through', () => {
    const w = weather('normal'), s = new FlightSession(w, { x: 0, y: 1.4, z: 0 })
    s.changeKite(buildKite(usualDesign('diamond'))); s.sim.line.maxLength = 220; s.strength = Infinity
    s.take()
    let over = 0, inside = 0
    for (let i = 0; i < 60 * 120; i += 1) {
      if (i > 600 && s.phase === 'flying' && s.lineOut < 200) s.letOut(true)
      s.update(1 / 60)
      const { x, y, z } = s.sim.position
      expect(Number.isFinite(x + y + z)).toBe(true)
      if (z < -112 && y > 50) over += 1
      if (wall.solid(x, y, z, out) && out.depth > 1.5) inside += 1
    }
    expect(over).toBeGreaterThan(60 * 5)
    expect(inside).toBe(0)
  }, 30_000)
})
