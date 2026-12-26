import { Euler, Quaternion, Vector3 } from 'three'
import { readFileSync, readdirSync } from 'node:fs'
import { FlightSession, GustyWind, KITES } from '@kitelab/kpe'
import { describe, expect, it } from 'vitest'
import { hintFor, reelLabel } from '../../src/hints'
import { createPainting, createSail, KITE_ORDER } from '../../src/kites'
import { CONTROL_WORDS } from '../../src/platform/device'
import { encode, isPacket, Peer, sendRate } from '../../src/net'
import { adoptSky, createRig, easeWeather, isSharedSky, neverSnaps, setGoal, setSky, type SharedSky } from '../../src/rig'
import { resetSettings, SETTINGS } from '../../src/settings'
import { LineHaptics } from '../../src/platform/haptics'

const run = (s: FlightSession, seconds: number) => { for (let i = 0; i < seconds * 60; i += 1) s.update(1 / 60) }

describe('hints', () => {
  it('shows one thing at a time and retires each once it has been done', () => {
    const s = new FlightSession(new GustyWind(), { x: 0, y: 1.2, z: 0 })
    const words = CONTROL_WORDS.mobile
    expect(hintFor(s, words, false)).toBe('')
    s.take()
    expect(hintFor(s, words, false)).toContain('風を待って')
    run(s, 25)
    expect(hintFor(s, words, false)).toContain('ちょん押し')
    s.press(); s.release()
    expect(reelLabel(s)).toContain('出しています')
    expect(hintFor(s, words, false)).toContain('長押し')
    s.press(); run(s, 1)
    expect(reelLabel(s)).toContain('巻いています')
    s.release()
    expect(hintFor(s, words, false)).toBe('')
  })

  it('tells a player without assist to launch, and warns about a hard pull', () => {
    const s = new FlightSession(new GustyWind(), { x: 0, y: 1.2, z: 0 })
    s.assist = false
    s.take()
    expect(hintFor(s, CONTROL_WORDS.vr)).toContain('放す')
    s.press(); s.release()
    run(s, 5)
    s.strength = 0.01
    expect(hintFor(s, CONTROL_WORDS.vr)).toContain('引きが強い')
  })
})

describe('LineHaptics', () => {
  it('is silent on a slack line, faint on a steady pull, strong on a tug', () => {
    const h = new LineHaptics()
    h.intensity(0, 20.1)
    expect(h.intensity(0, 20.1)).toBe(0)
    for (let i = 0; i < 100; i += 1) h.intensity(12, 20.1)
    const steady = h.intensity(12, 20.1)
    expect(steady).toBeGreaterThan(0.03)
    expect(steady).toBeLessThan(0.2)
    expect(h.intensity(30, 20.1)).toBeGreaterThan(steady * 3)
    expect(h.intensity(500, 20.1)).toBeLessThanOrEqual(1)
  })
})

describe('kite paintings', () => {
  it.each(KITE_ORDER)('%s has a sail and a painting with more than one colour', (id) => {
    expect(createSail(id).getAttribute('position').count).toBe(KITES[id].wings.length * 12)
    const data = createPainting(id, 32).image.data as Uint8Array
    const colours = new Set(Array.from({ length: 1024 }, (_, i) => data.slice(i * 4, i * 4 + 3).join()))
    expect(colours.size).toBeGreaterThan(2)
  })
})

describe('settings', () => {
  it('keeps the promise of each sky about the line until the player chooses', () => {
    const rig = createRig('calm', 5.5)
    expect(neverSnaps(rig)).toBe(true)
    setSky(rig, 'hard')
    easeWeather(rig, 1 / 60)
    expect(rig.session.strength).toBeCloseTo(0.9)
    rig.unbreakable = true
    setSky(rig, 'wild')
    easeWeather(rig, 1 / 60)
    expect(rig.session.strength).toBe(Infinity)
  })

  it('stays within bounds however often a button is pressed, and resets', () => {
    const rig = createRig('normal', 5.5)
    const before = SETTINGS.map((s) => s.show(rig))
    for (const direction of [1, -1] as const) {
      for (const s of SETTINGS) for (let i = 0; i < 60; i += 1) s.step(rig, direction)
      for (const value of Object.values(rig.goal)) expect(Number.isFinite(value)).toBe(true)
      expect(rig.goal.period).toBeGreaterThanOrEqual(20)
      expect(rig.goal.speed).toBeGreaterThan(0)
      expect(rig.lineScale).toBeGreaterThan(0)
      expect(rig.session.sim.line.maxLength).toBeGreaterThanOrEqual(60)
    }
    resetSettings(rig)
    expect(SETTINGS.map((s) => s.show(rig))).toEqual(before)
  })

  it('weather follows an adjusted goal', () => {
    const rig = createRig('normal', 5.5)
    SETTINGS.find((s) => s.id === 'whirl')!.step(rig, 1)
    for (let i = 0; i < 60 * 15; i += 1) easeWeather(rig, 1 / 60)
    expect(rig.custom).toBe(true)
    expect(rig.wind.config.whirl).toBeCloseTo(rig.goal.whirl, 1)
  })
})

describe('the kite in the hand', () => {
  it('takes the attitude of the hand, given in three’s own types', () => {
    const { session } = createRig('calm', 5.5), turn = new Quaternion().setFromEuler(new Euler(0.4, 1, -2))
    session.carryKite(new Vector3(0, 1.6, -9), turn)
    session.update(1 / 60)
    const q = session.sim.getRenderState().quaternion
    expect(Math.abs(turn.dot(new Quaternion(q.x, q.y, q.z, q.w)))).toBeCloseTo(1, 4)
  })
})

describe('playing together', () => {
  it('draws another player’s flight close to where it is, between packets', () => {
    const rig = createRig('calm', 5.5), peer = new Peer(rig.wind, rig)
    rig.session.take()
    run(rig.session, 20)
    const seen: number[] = []
    for (let i = 0; i < 600; i += 1) {
      rig.session.update(1 / 60)
      rig.render = rig.session.sim.getRenderState()
      const now = i / 60
      // Their clock is 1000 s ahead, and packets take 50–90 ms.
      if (i % 6 === 0) peer.push(JSON.parse(JSON.stringify(encode(rig))), 1000 + now, now + 0.05 + 0.04 * ((i / 6) % 2))
      if (peer.update(now, KITES.diamond.bridle) && i > 60) {
        const a = rig.render.position, b = peer.render.position
        seen.push(Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z))
        expect(Math.hypot(b.x - peer.render.nodes[72]!, b.y - peer.render.nodes[73]!, b.z - peer.render.nodes[74]!)).toBeLessThan(0.6)
      }
    }
    expect(Math.max(...seen)).toBeLessThan(3)
    expect(peer.gone(100)).toBe(true)
  })

  it('ignores anything that is not a flight', () => {
    const good = encode(createRig('calm', 5.5))
    expect(isPacket(good)).toBe(true)
    expect(JSON.stringify(good).length).toBeLessThan(220)
    for (const bad of [null, {}, [], good.slice(1), good.map((v, i) => (i === 9 ? 1e9 : v)), good.map((v, i) => (i === 1 ? 9 : v)), good.map(String)]) {
      expect(isPacket(bad)).toBe(false)
    }
    expect(sendRate(50) * 50).toBeLessThanOrEqual(150)
  })

  it('shares the sky but not the line, and does not echo', () => {
    const one = createRig('normal', 5.5), two = createRig('normal', 5.5)
    let sent: SharedSky | null = null, echoes = 0
    one.publish = (sky) => { sent = JSON.parse(JSON.stringify(sky)) }
    two.publish = () => { echoes += 1 }
    two.unbreakable = true
    setSky(one, 'wild')
    setGoal(one, 'speed', 8.5)
    expect(isSharedSky(sent)).toBe(true)
    adoptSky(two, sent!)
    expect([two.sky, two.goal]).toEqual([one.sky, one.goal])
    expect(two.unbreakable).toBe(true)
    expect(echoes).toBe(0)
    expect(isSharedSky({ sky: 'wild', goal: { speed: NaN } })).toBe(false)
    expect(isSharedSky({ sky: 'toString', goal: {} })).toBe(false)
  })
})

describe('XRift rules', () => {
  const files = readdirSync('src', { recursive: true, encoding: 'utf8' }).filter((f) => /\.tsx?$/.test(f) && f !== 'dev.tsx')
  it('uses no keyboard shortcuts, DOM UI or AudioContext of its own', () => {
    for (const file of files) {
      const text = readFileSync(`src/${file}`, 'utf8')
      expect(text, file).not.toMatch(/addEventListener\(\s*['"]key|document\.(createElement|body)|new AudioContext/)
    }
  })
})
