import { describe, expect, it } from 'vitest'
import { buildKite, type Contact, FlightSession, KiteSimulation, Rampart, SKIES, usualDesign, Weather } from '../src/index'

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
    let over = 0, inside = 0, line = 0
    for (let i = 0; i < 60 * 120; i += 1) {
      if (i > 600 && s.phase === 'flying' && s.lineOut < 200) s.letOut(true)
      s.update(1 / 60)
      const { x, y, z } = s.sim.position
      expect(Number.isFinite(x + y + z)).toBe(true)
      if (z < -112 && y > 50) over += 1
      if (wall.solid(x, y, z, out) && out.depth > 1.5) inside += 1
      const { nodes } = s.sim.getRenderState()
      for (let j = 0; j + 3 < nodes.length; j += 3) for (const t of [0, 0.25, 0.5, 0.75]) {
        const at = (k: number) => nodes[j + k]! + (nodes[j + 3 + k]! - nodes[j + k]!) * t
        if (wall.solid(at(0), at(1), at(2), out)) line = Math.max(line, out.depth)
      }
    }
    expect(over).toBeGreaterThan(60 * 5)
    expect(inside).toBe(0)
    // Nor does the line between its nodes.
    expect(line).toBeLessThan(0.8)
  }, 30_000)
  it('has a line that got into it come out over the top, and rest on it', () => {
    for (const [length, speed] of [[130, 6], [200, 6], [280, 6]] as const) {
      const w = weather('calm', speed), s = new FlightSession(w, { x: 0, y: 1.4, z: -60 }), m = s.sim
      s.changeKite(buildKite(usualDesign('diamond'))); s.strength = Infinity; m.line.maxLength = 300; m.lineLength = length
      m.teleportAnchor(0, 1.4, -60); s.phase = 'flying'; m.place({ x: 0, y: 70, z: -60 - Math.sqrt(length ** 2 - 70 ** 2) * 0.97 }, 0, 0); m.letGo()
      for (let i = 0; i < 60 * 12; i += 1) s.update(1 / 60)
      const { nodes } = m.getRenderState(); let deep = 0
      for (let j = 0; j + 3 < nodes.length; j += 3) for (let t = 0; t < 1; t += 0.05) {
        const at = (k: number) => nodes[j + k]! + (nodes[j + 3 + k]! - nodes[j + k]!) * t
        if (wall.solid(at(0), at(1), at(2), out)) deep = Math.max(deep, out.depth)
      }
      expect(deep).toBeLessThan(1)
    }
  })
  it('keeps out of its dressings, and of a house, a kite that is blown against them', () => {
    const w = weather('calm', 9), box = { x: 0, z: -40, half: 6, high: 14 }
    w.rampart = null
    w.buildings = (x, y, z, c) => {
      const sides = [[box.half - (x - box.x), 1, 0, 0], [box.half + (x - box.x), -1, 0, 0], [box.half - (z - box.z), 0, 0, 1], [box.half + (z - box.z), 0, 0, -1], [box.high - y, 0, 1, 0]] as const
      if (sides.some(([d]) => d <= 0)) return false
      const [d, nx, ny, nz] = sides.reduce((a, b) => (b[0] < a[0] ? b : a))
      c.depth = d; c.nx = nx; c.ny = ny; c.nz = nz
      return true
    }
    const sim = new KiteSimulation({ wind: w })
    sim.place({ x: 0, y: 6, z: -28 }); sim.lineLength = 60; sim.teleportAnchor(0, 1.4, 0); sim.letGo({ x: 0, y: 0, z: -14 })
    let deep = 0, near = 0
    for (let i = 0; i < 60 * 6; i += 1) {
      sim.advance(1 / 60)
      const { x, y, z } = sim.position
      if (w.solid(x, y, z, out)) deep = Math.max(deep, out.depth)
      if (z < -32 && y < box.high) near += 1
    }
    expect(near).toBeGreaterThan(5)
    expect(deep).toBeLessThan(0.3)
    const dressed = new Rampart({ ...shape, rail: 2.3, skirt: 1.1 })
    expect(dressed.solid(0, 20, -99, out)).toBe(true); expect(out.nz).toBeCloseTo(1); expect(out.depth).toBeCloseTo(0.1)
    expect(dressed.solid(0, 52, -106, out)).toBe(true); expect(out.ny).toBe(1)
    expect(dressed.solid(0, 20, 100, out)).toBe(false); expect(dressed.solid(400, 20, 300, out)).toBe(false)
    expect(dressed.solid(400, 20, 345, out)).toBe(true)
  })
})
