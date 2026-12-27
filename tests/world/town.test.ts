import { readdirSync, readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { PLACES, placeAt, rampart, roofs } from '../../src/places'
import { arrive, createRig } from '../../src/rig'
import { createPlan, inside, lamplight, roofHeights, shadeHeights, WALL } from '../../src/town/plan'

describe('the walled town', () => {
  const plan = createPlan(), heights = roofHeights(plan)
  it('is the same for everybody', () => expect(createPlan()).toEqual(plan))
  it('is full of houses, all of them within the wall, and none on the square', () => {
    expect(plan.houses.length).toBeGreaterThan(700)
    for (const { x, z } of plan.houses) expect(inside(x, z)).toBeGreaterThan(0)
    for (let x = -12; x <= 12; x += 3) for (let z = -18; z <= 18; z += 3) expect(roofs(PLACES.town.x + x, z)).toBe(0)
  })
  it('has the wall before the square, as high as the wind takes it to be', () => {
    expect(rampart.shape.height).toBe(WALL)
    expect(rampart.solid(PLACES.town.x, 20, -106, { depth: 0, nx: 0, ny: 0, nz: 0 })).toBe(true)
  })
  it('casts shade and has lamps alight', () => {
    const shade = shadeHeights(heights, [0.4, 0.6, 0.3]), light = lamplight(plan.lamps)
    expect(Math.max(...shade.slice(0, 50_000))).toBeGreaterThan(5)
    expect(light.some((v) => v > 0.9)).toBe(true)
    expect(light.every((v) => v >= 0 && v <= 1)).toBe(true)
  })
})

describe('going from one place to the other', () => {
  it('is told from where one stands', () => {
    expect(placeAt(0).id).toBe('field'); expect(placeAt(300).id).toBe('field'); expect(placeAt(PLACES.town.x - 280).id).toBe('town')
  })
  it('sets out the reels there, with line enough to get over the wall', () => {
    const rig = createRig('normal', 5.5), before = rig.flights.map((f) => f.home.position.x)
    arrive(rig, PLACES.town)
    rig.flights.forEach((f, i) => {
      expect(f.home.position.x).toBeCloseTo(before[i]! + PLACES.town.x)
      expect(f.session.sim.line.maxLength).toBeGreaterThanOrEqual(PLACES.town.line)
    })
    arrive(rig, PLACES.field)
    rig.flights.forEach((f, i) => expect(f.home.position.x).toBeCloseTo(before[i]!))
  })
})

describe('the shaders of the town', () => {
  it('use no word that GLSL keeps for itself as a name', () => {
    for (const file of readdirSync('src/town').filter((f) => f.endsWith('.ts'))) {
      const text = readFileSync(`src/town/${file}`, 'utf8')
      for (const [, code] of text.matchAll(/Shader: [^`]*`([^`]*)`/g)) expect(code!.replace(/\/\/.*/g, '').replace(/\$\{[^}]*\}/g, '0')).not.toMatch(/\b(long|short|half|fixed|input|output|sample|active|filter|common|partition|union|unsigned|cast|using)\b/)
    }
  })
})
