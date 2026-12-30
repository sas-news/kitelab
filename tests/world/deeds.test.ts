import { usualDesign } from '@kitelab/kpe'
import { describe, expect, it } from 'vitest'
import { artOf, BLANK, CELLS, copyOf, flood, INKS, isArt, keepArt, markOfArt, onSail, stroke, TINTS } from '../../src/art'
import { DEEDS, HIDDEN, OPEN, canUse, fresh, isOpen, Keeper, merge, readSave, REWARDS, visit, Witness } from '../../src/deeds'
import { fight, readScores, wearing } from '../../src/duel'
import { changeDesign, KITE_ORDER } from '../../src/kites'
import { encode, isPacket, Peer } from '../../src/net'
import { enter, readRecords } from '../../src/records'
import { addFlight, createRig, isFair, isPlain, setGoal, setSky } from '../../src/rig'

type Up = { phase: string; airTime: number }
const flying = () => { const rig = createRig('normal', 6), s = rig.session as unknown as Up; s.phase = 'flying'; return { rig, s } }
const lift = (rig: ReturnType<typeof createRig>, y: number) => { rig.session.sim.position.y = y; rig.active.render = rig.session.sim.getRenderState() }

describe('deeds', () => {
  it('are done by flying, once the height is there', () => {
    const { rig } = flying(), w = new Witness()
    lift(rig, 10); expect(w.watch(rig, 0.5, () => false)).not.toContain('up')
    lift(rig, 25); expect(w.watch(rig, 0.5, () => false)).toContain('up')
  })
  it('those of the hard skies take the sky as it comes, the rest does not', () => {
    const { rig, s } = flying(), w = new Witness(), seen = new Set<string>()
    setSky(rig, 'wild'); lift(rig, 30); expect(isFair(rig)).toBe(true)
    setGoal(rig, 'gust', 0); expect(isFair(rig)).toBe(false)
    s.airTime = 200
    for (let i = 0; i < 200; i += 1) w.watch(rig, 0.5, () => false).forEach((d) => seen.add(d))
    expect([...seen]).toEqual(expect.arrayContaining(['up', 'long'])); expect(seen.has('wild')).toBe(false); expect(rig.runs.wild).toBe(0)
    setSky(rig, 'wild'); rig.active.held = true
    for (let i = 0; i < 125; i += 1) w.watch(rig, 0.5, () => false).forEach((d) => seen.add(d))
    expect(seen.has('wild')).toBe(true); expect(rig.runs.wild).toBeGreaterThan(60)
  })
  it('nothing counts on a line of another strength, nor for the rest of that flight', () => {
    for (const change of [(r: ReturnType<typeof createRig>) => { r.lineScale = 1.5 }, (r: ReturnType<typeof createRig>) => { r.lineScale = 0.5 }, (r: ReturnType<typeof createRig>) => { r.unbreakable = true }]) {
      const { rig, s } = flying(), w = new Witness(); lift(rig, 90); s.airTime = 700
      change(rig); rig.feats.add('duel'); expect(isPlain(rig)).toBe(false); expect(w.watch(rig, 0.5, () => false)).toEqual([])
      rig.lineScale = 1; rig.unbreakable = false; expect(w.watch(rig, 0.5, () => false)).toEqual([])
      s.phase = 'returning'; w.watch(rig, 0.5, () => false); s.phase = 'flying'; expect(w.watch(rig, 0.5, () => false)).toEqual(expect.arrayContaining(['up', 'high', 'long']))
    }
  })
  it('every reward can be had, and nothing is closed that has no key', () => {
    const all = new Set(DEEDS.map((d) => d.id))
    for (const r of REWARDS) { expect(isOpen(new Set(), r.id)).toBe(false); expect(isOpen(all, r.id)).toBe(true) }
    expect(isOpen(new Set(), 'diamond')).toBe(true)
    // Alone, too: without any that take company.
    const alone = new Set([...all].filter((d) => !['gift', 'knot', 'duel', ...HIDDEN.map((h) => h.id)].includes(d)))
    for (const r of REWARDS) expect(isOpen(alone, r.id)).toBe(true)
  })
  it('some are not told of, and the board has room for the rest', () => {
    expect(OPEN).toHaveLength(18); expect(HIDDEN.length + OPEN.length).toBe(DEEDS.length)
    const rig = createRig('normal', 6); expect(canUse(rig, 'giant')).toBe(false); rig.trial = true; expect(canUse(rig, 'giant')).toBe(true); expect(rig.deeds.size).toBe(0)
  })
  it('the hidden ones can be done', () => {
    const { rig, s } = flying(), w = new Witness(), seen = new Set<string>(), look = (n = 1) => { for (let i = 0; i < n; i += 1) w.watch(rig, 0.5, () => false).forEach((d) => seen.add(d)) }
    const f = rig.active; rig.night = true
    f.design = { ...f.design, train: 5, gap: 1.6, lights: true, camera: 'picavet' }; lift(rig, 210); s.airTime = 1801; look(125)
    expect([...seen]).toEqual(expect.arrayContaining(['river', 'top', 'half', 'endure'])); expect(seen.has('far')).toBe(false); expect(seen.has('two')).toBe(false)
    f.design = { ...f.design, train: 2, gap: 45 }; look(); expect(seen.has('far')).toBe(false); f.session.sim.line.maxLength = 300; f.session.sim.lineLength = 120; look(); expect(seen.has('far')).toBe(true)
    const more = addFlight(rig, usualDesign('diamond'))!; (more.session as unknown as Up).phase = 'flying'; more.session.sim.position.y = 9; look(125); expect(seen.has('two')).toBe(true)
    ;(f.session as unknown as Up).phase = 'lost'; look(); expect(seen.has('last')).toBe(true)
  })
  it('what is not open yet is passed over in the workshop', () => {
    let d = usualDesign('box'); const shapes = new Set<string>()
    for (let i = 0; i < 12; i += 1) { d = changeDesign(d, 'shape', (id) => isOpen(new Set(), id)); shapes.add(d.shape) }
    expect(shapes.size).toBe(KITE_ORDER.length - 2)
    for (let i = 0; i < 12; i += 1) { d = changeDesign(d, 'shape'); shapes.add(d.shape) }
    expect(shapes.size).toBe(KITE_ORDER.length)
  })
})

describe('what is kept', () => {
  it('comes through whatever is read, and a day counts once', () => {
    expect(readSave(undefined)).toEqual(fresh()); expect(readSave({ done: ['up', 'up', 'nonsense', 4], days: -1, arts: ['x', BLANK] })).toEqual({ ...fresh(), done: ['up'], arts: [null, BLANK, null] })
    let s = visit(fresh(), '2026-12-31'); s = visit(s, '2026-12-31'); s = visit(s, '2027-01-01'); expect(s.days).toBe(2)
    expect(merge({ ...fresh(), done: ['up'], height: 50 }, { ...fresh(), done: ['high'], time: 9 })).toMatchObject({ done: ['up', 'high'], height: 50, time: 9 })
  })
  it('is not written over when it could not be read, nor for guests', async () => {
    const written: unknown[] = [], shelf = (get: () => Promise<unknown>) => new Keeper({ player: { get, set: async (_: string, v: unknown) => { written.push(v) } } } as never)
    const broken = shelf(async () => { throw new Error('off') }); await broken.load('a', false); broken.change({ height: 3 }); await broken.update(99, false); expect(written).toHaveLength(0)
    const guest = shelf(async () => null); await guest.load('a', true); guest.change({ height: 3 }); await guest.update(99, true); expect(written).toHaveLength(0)
    const known = shelf(async () => ({ v: 1, done: ['up'], height: 40 })); known.change({ done: ['long'] }); await known.load('a', false); await known.update(99, false)
    expect(written).toHaveLength(1); expect(written[0]).toMatchObject({ done: ['up', 'long'], height: 40, days: 1 })
  })
})

describe('paintings', () => {
  it('strokes, mirrors and fills', () => {
    const line = stroke(BLANK, [2, 5], [6, 5], 3, 1, true)
    expect([...line].filter((c) => c === '3')).toHaveLength(10); expect(line[5 * CELLS + CELLS - 3]).toBe('3')
    expect(new Set(flood(BLANK, [4, 4], 7, false))).toEqual(new Set(['7'])); expect(flood(line, [2, 5], 3, false)).toBe(line)
    expect(stroke(BLANK, [-4, 0], [CELLS + 3, 0], 1, 3, true)).toHaveLength(BLANK.length)
  })
  it('go by a mark that tells them apart', () => {
    const a = copyOf('diamond', 0); expect(isArt(a)).toBe(true); expect(isArt(a.slice(1))).toBe(false); expect(isArt(a.replace(/.$/, '"'))).toBe(false)
    const mark = keepArt(a); expect(mark).toBe(markOfArt(a)); expect(artOf(mark)).toBe(a); expect(markOfArt(BLANK)).not.toBe(mark); expect(INKS).toHaveLength(16)
    for (const shape of KITE_ORDER) { let n = 0; for (let i = 0; i < CELLS * CELLS; i += 1) n += Number(onSail(shape, i % CELLS, Math.floor(i / CELLS))); expect(n).toBeGreaterThan(CELLS * CELLS * 0.3) }
  })
  it('have five shades of every ink, one sign to a cell, and those from before still hold', () => {
    expect(new Set(TINTS).size).toBeGreaterThan(75); expect(TINTS.slice(0, 16)).toEqual([...INKS]); expect(isArt('0123456789abcdef'.repeat(36))).toBe(true)
    const all = TINTS.map((_, n) => stroke(BLANK, [0, 0], [0, 0], n, 1, false)); expect(all.every((a) => isArt(a) && JSON.stringify(a).length === CELLS * CELLS + 2)).toBe(true); expect(new Set(all).size).toBe(80)
    expect(readSave({ arts: [all[79]] }).arts[0]).toBe(all[79])
  })
  it('letters and the mark travel along', () => {
    const rig = createRig('normal', 6), design = { ...rig.design, train: 3, word: '謹賀新年', paint: markOfArt(BLANK) }; rig.active.design = design
    const packet = encode(rig.active); expect(isPacket(packet)).toBe(true)
    const peer = new Peer(rig.wind, 1, 'x', rig); peer.push(packet, 1, 1); expect(peer.design).toEqual(design)
    packet[55] = 0x202e; expect(isPacket(packet)).toBe(false)
  })
})

describe('kite fighting', () => {
  it('the line that runs cuts the one that stands', () => {
    expect(wearing(3, 0)).toBeGreaterThan(wearing(3, 3)); expect(1 / wearing(3, 0)).toBeLessThan(8); expect(1 / wearing(0, 3)).toBeGreaterThan(30)
  })
  it('nobody is cut who does not take part', () => {
    const { rig } = flying(), f = rig.active, peer = new Peer(rig.wind, 5, 'x', rig)
    Object.assign(peer, { ready: true, catches: true, fights: true }); rig.peers.set(5, peer)
    rig.tangles.set([f.tag, 5].sort((a, b) => a - b).join('/'), { tangled: true } as never)
    const run = (n: number) => { for (let i = 0; i < n; i += 1) { peer.out += 3 / 60; if (fight(rig, 1 / 60)) return true } return false }
    expect(run(1200)).toBe(false); rig.duel = true; expect(run(60)).toBe(false); expect(f.wear).toBeGreaterThan(0); peer.fights = false; expect(run(1200)).toBe(false)
    peer.fights = true; expect(run(900)).toBe(true); expect(f.cut).toBe(true)
  })
  it('scores and records take nothing that is not one', () => {
    expect(readScores({ a: { name: 'A', wins: 2 }, b: { wins: 'x' }, c: null })).toEqual({ a: { name: 'A', wins: 2 } }); expect(readRecords('x')).toEqual([])
    const list = enter([], { id: 'a', name: 'A', time: 30 })!; expect(enter(list, { id: 'a', name: 'A', time: 20 })).toBeNull(); expect(enter(list, { id: 'b', name: 'B', time: 5 })).toBeNull()
    expect(enter(list, { id: 'b', name: 'B', time: 45 })!.map((r) => r.id)).toEqual(['b', 'a'])
    const full = Array.from({ length: 5 }, (_, i) => ({ id: `${i}`, name: 'x', time: 100 + i })); expect(enter(full, { id: 'z', name: 'z', time: 50 })).toBeNull()
  })
})
