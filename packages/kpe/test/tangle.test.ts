import { describe, expect, it } from 'vitest'
import { buildKite, FlightSession, GustyWind, Tangle, usualDesign } from '../src/index'

/** A straight line of 25 nodes. */
const straight = (from: number[], to: number[]) => Float32Array.from({ length: 75 }, (_, i) => from[i % 3]! + (to[i % 3]! - from[i % 3]!) * Math.floor(i / 3) / 24)

describe('Tangle', () => {
  it('holds from the moment two lines cross until they are turned back', () => {
    const tangle = new Tangle(), one = straight([0, 1, 0], [0, 30, -40])
    // The second kite stays to the right; its hand walks round the first one, and back again.
    const at = (turn: number) => straight([2 * Math.cos(turn), 1 - 1.5 * Math.sin(turn), 1.2 * Math.sin(turn)], [2, 30, -40])
    const go = (from: number, to: number) => { let on = false; for (let i = 0; i <= 200; i += 1) on = tangle.update(one, at(from + (to - from) * i / 200), 1 / 60); return on }
    expect(go(0, 2.6)).toBe(false)
    expect(go(2.6, 4)).toBe(true)
    expect(tangle.a[0].along).toBeGreaterThan(0.1); expect(tangle.a[1].along).toBeLessThan(0.8)
    // Both are drawn to the same spot.
    for (const i of [0, 1] as const) expect([tangle.a[i].x, tangle.a[i].y, tangle.a[i].z]).toEqual([tangle.b[i].x, tangle.b[i].y, tangle.b[i].z])
    expect(tangle.a[1].along).toBeGreaterThan(tangle.a[0].along)
    expect(go(4, 6.28)).toBe(true)
    expect(go(6.28, 2.6)).toBe(false)
    expect(go(2.6, 0)).toBe(false)
    expect(Math.abs(tangle.turn!)).toBeLessThan(0.01)
  })

  it('takes no notice of lines side by side, or of one hanging near the ground', () => {
    const tangle = new Tangle(), one = straight([0, 1, 0], [0, 30, -40])
    for (let i = 0; i < 600; i += 1) expect(tangle.update(one, straight([2, 1, 0], [2 + Math.sin(i / 20), 30, -40]), 1 / 60)).toBe(false)
    expect(tangle.update(one, straight([5, 1, 0], [5, 3, 40]), 1 / 60)).toBe(false)
    expect(tangle.turn).toBeNull()
  })

  it('keeps real lines together, both kites flying, and lets go when they are parted', () => {
    const wind = new GustyWind({ speed: 6.5, seed: 5 }), tangle = new Tangle()
    const a = new FlightSession(wind, { x: -1.5, y: 1.2, z: 0 }), b = new FlightSession(wind, { x: 1.5, y: 1.2, z: 0 })
    a.changeKite(buildKite(usualDesign('delta')))
    a.take(); b.take()
    let caught = 0, apart = 0, total = 0
    for (let i = 0; i < 80 * 60; i += 1) {
      const turn = Math.min(1, Math.max(0, i / 60 - 30) / 8) * Math.PI * 2
      b.moveHand({ x: -1.5 + 3 * Math.cos(turn), y: 1.2, z: 3 * Math.sin(turn) })
      const up = a.phase === 'flying' && b.phase === 'flying'
      const na = a.sim.getRenderState().nodes, nb = b.sim.getRenderState().nodes
      const on = up && tangle.update(na, nb, 1 / 60)
      a.sim.snags = on ? tangle.a : []; b.sim.snags = on ? tangle.b : []
      for (const f of [a, b]) { if (f.reel === 'out' && f.lineOut >= 32) f.letOut(false); f.update(1 / 60) }
      if (!on || tangle.a[0].grip < 1) continue
      caught += 1
      const spot = (n: Float32Array, along: number) => { const j = Math.min(23, Math.floor(along * 24)), t = along * 24 - j; return [0, 1, 2].map((k) => n[j * 3 + k]! * (1 - t) + n[j * 3 + 3 + k]! * t) }
      for (const i of [0, 1] as const) {
        const p = spot(na, tangle.a[i].along), q = spot(nb, tangle.b[i].along), gap = Math.hypot(...p.map((v, k) => v - q[k]!))
        apart = Math.max(apart, gap); total += gap / 2
      }
      expect(Math.abs(tangle.turn!)).toBeLessThanOrEqual(3 * Math.PI)
    }
    expect(caught).toBeGreaterThan(300)
    expect(total / caught).toBeLessThan(0.25)
    expect(apart).toBeLessThan(1.5)
    for (const f of [a, b]) for (const v of f.sim.getRenderState().nodes) expect(Number.isFinite(v)).toBe(true)
  })
})
