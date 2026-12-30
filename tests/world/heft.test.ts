import { buildKite, cameraAt, GAP_RANGE, lineFor, LONGEST_LINE, usualDesign } from '@kitelab/kpe'
import { describe, expect, it } from 'vitest'
import { KiteAudio, windHeard } from '../../src/platform/audio'
import { ROUND, RINGS, radiusOf } from '../../src/land'
import { Heft } from '../../src/heft'
import { DESIGN_SLIDES, warning } from '../../src/kites'
import { addFlight, createRig, groundOf } from '../../src/rig'
import { groundAt } from '../../src/town/country'
import { MIDDLE } from '../../src/town/plan'
import { partOf, valueAt } from '../../src/settings'

describe('the pull on a flat screen', () => {
  const pulled = (n: number, strain = 0.2) => { const h = new Heft(); for (let i = 0; i < 600; i += 1) h.update(1 / 60, n, strain, true); return h }
  it('a steady pull only draws the arm out, more the harder it is', () => {
    const small = pulled(25), strong = pulled(150)
    expect(strong.reach).toBeGreaterThan(small.reach * 2); expect(Math.hypot(small.sway.x, small.sway.y)).toBeLessThan(0.001)
  })
  it('a tug jolts, and everything stays within bounds and dies away', () => {
    const h = pulled(25); h.update(1 / 60, 120, 0.4, true); h.update(1 / 60, 120, 0.4, true); expect(h.jolt).toBeGreaterThan(0.2)
    for (let i = 0; i < 2000; i += 1) { h.update(1 / 60, i % 60 < 30 ? 0 : 9000, 3, true); expect(Math.abs(h.sway.x)).toBeLessThan(0.05); expect(Math.abs(h.sway.y)).toBeLessThan(0.08) }
    for (let i = 0; i < 600; i += 1) h.update(1 / 60, 9000, 3, false)
    expect(Math.hypot(h.sway.x, h.sway.y)).toBeLessThan(1e-3)
  })
})

describe('kites far apart on one line', () => {
  it('get line enough, as far as there is any', () => {
    const rig = createRig('normal', 6), design = { ...usualDesign('diamond'), train: 2, gap: 50, line: 2 }
    expect(lineFor(design)).toBeGreaterThan(cameraAt(design)); expect(lineFor({ ...design, train: 5, size: 1.8 })).toBe(LONGEST_LINE)
    expect(addFlight(rig, design)!.session.sim.line.maxLength).toBe(lineFor(design)); expect(lineFor(usualDesign('diamond'))).toBe(0)
    expect(warning({ ...design, train: 5, size: 1.8 })).toMatch('糸が足りません'); expect(warning(design)).toBeNull()
  })
  it('the slider reaches both ends, finely at the near one', () => {
    const gap = DESIGN_SLIDES.find((s) => s.id === 'gap')!
    expect(valueAt(gap, 0)).toBe(GAP_RANGE[0]); expect(valueAt(gap, 1)).toBe(GAP_RANGE[1]); expect(valueAt(gap, 0.3)).toBeLessThan(6)
    for (const v of [1.6, 3.2, 10, 30, 50]) expect(valueAt(gap, partOf(gap, v))).toBeCloseTo(v, 0)
  })
  it('a camera hangs clear of a great kite', () => {
    expect(cameraAt(usualDesign('diamond'))).toBe(6); expect(cameraAt(usualDesign('giant'))).toBeGreaterThan(8); expect(buildKite(usualDesign('giant')).noseY).toBeGreaterThan(3)
  })
})

describe('land that rises', () => {
  const land = { heights: Float32Array.from({ length: (RINGS + 1) * ROUND }, (_, i) => Math.max(0, radiusOf(Math.floor(i / ROUND)) - 220) * 0.3) } as never
  it('is flat where one can walk, and in the other place', () => {
    expect(groundOf(land, 0, -200)).toBe(0); expect(groundOf(land, 0, -320)).toBeGreaterThan(20); expect(groundOf(land, 700, -100)).toBe(0); expect(groundOf(land, 450, -500)).toBeCloseTo(Math.max(0, groundAt(-250, -500 - MIDDLE)), 0); expect(groundOf(land, 450, -500)).toBeGreaterThan(10); expect(groundOf(null, 0, -320)).toBe(0)
  })
  it('carries a kite that comes down on it', () => {
    const rig = createRig('normal', 6), { sim } = rig.session; rig.land = land
    sim.teleportAnchor(0, 40, -300); sim.lineLength = 20; sim.place({ x: 0, y: 34, z: -318 }, 0, 0); sim.letGo(); sim.cut = true
    for (let i = 0; i < 60 * 15; i += 1) sim.advance(1 / 60)
    const { x, y, z } = sim.position, { nodes } = sim.getRenderState()
    expect(y).toBeGreaterThan(groundOf(land, x, z) - 0.3); expect(y).toBeLessThan(groundOf(land, x, z) + 3)
    for (let i = 0; i < nodes.length; i += 3) expect(nodes[i + 1]!).toBeGreaterThan(groundOf(land, nodes[i]!, nodes[i + 2]!) - 1.2)
  })
})

describe('sound', () => {
  it('of the kite stays in the lee of a wall', () => {
    expect(windHeard(0.2, 8, 150)).toBeGreaterThan(3); expect(windHeard(6, 8, 150)).toBe(6)
  })
  it('comes from every reel that turns', () => {
    const param = () => ({ value: 0, setTargetAtTime() {}, setValueAtTime() {}, exponentialRampToValueAtTime() {} })
    let made = 0
    const node = () => ({ gain: param(), frequency: param(), Q: param(), connect: (to: unknown) => to, disconnect() {}, start() {}, stop() {} })
    const context = { currentTime: 1, sampleRate: 100, createBuffer: () => ({ getChannelData: () => new Float32Array(300) }), createBufferSource: () => { made += 1; return node() }, createBiquadFilter: node, createGain: node, createOscillator: node }
    const audio = new KiteAudio(context as never, node() as never), still = { tension: 5, strain: 0.1, jolt: 0, bow: 0 }
    const turns = (a: number, b: number) => { const before = made; for (let i = 1; i <= 10; i += 1) { context.currentTime += 0.1; audio.update(3, [{ ...still, tag: 1, out: 20 + a * i, left: false }, { ...still, tag: 2, out: 30 + b * i, left: true }]) } return made - before }
    turns(0, 0)
    expect(turns(0, 0)).toBe(0); expect(turns(0.5, 0)).toBeGreaterThan(8); turns(0, 0); expect(turns(0, 0.5)).toBeGreaterThan(8); turns(0, 0); expect(turns(0.5, 0.5)).toBeGreaterThan(17)
  })
})
