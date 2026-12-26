import { readFileSync, readdirSync } from 'node:fs'
import { FlightSession, GustyWind, KITES } from '@kitelab/kpe'
import { describe, expect, it } from 'vitest'
import { hintFor, reelLabel } from '../../src/hints'
import { createPainting, createSail, KITE_ORDER } from '../../src/kites'
import { CONTROL_WORDS } from '../../src/platform/device'
import { createRig, easeWeather, neverSnaps, setSky } from '../../src/rig'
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

describe('XRift rules', () => {
  const files = readdirSync('src', { recursive: true, encoding: 'utf8' }).filter((f) => /\.tsx?$/.test(f) && f !== 'dev.tsx')
  it('uses no keyboard shortcuts, DOM UI or AudioContext of its own', () => {
    for (const file of files) {
      const text = readFileSync(`src/${file}`, 'utf8')
      expect(text, file).not.toMatch(/addEventListener\(\s*['"]key|document\.(createElement|body)|new AudioContext/)
    }
  })
})
