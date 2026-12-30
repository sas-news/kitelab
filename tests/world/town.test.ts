import { readdirSync, readFileSync } from 'node:fs'
import { inView } from '../../src/components/Whereabouts'
import { describe, expect, it } from 'vitest'
import { Doorway } from '../../src/components/Portals'
import { PLACES, placeAt, rampart, buildings } from '../../src/places'
import { arrive, createRig } from '../../src/rig'
import { behind, groundAt, growth, longWallAt, safeAt } from '../../src/town/country'
import { banked, barriers, pennant } from '../../src/town/shapes'
import { town } from '../../src/town/build'
import { BRIDGES, createPlan, inside, lamplight, RADIUS, roofHeights, shadeHeights, WALL } from '../../src/town/plan'

describe('the walled town', () => {
  const plan = createPlan(), heights = roofHeights(plan), out = { depth: 0, nx: 0, ny: 0, nz: 0 }
  it('is the same for everybody', () => expect(createPlan()).toEqual(plan))
  it('is full of houses, all of them within the wall, and none on the square', () => {
    expect(plan.houses.length).toBeGreaterThan(700)
    for (const { x, z } of plan.houses) expect(inside(x, z)).toBeGreaterThan(0)
    for (let x = -12; x <= 12; x += 3) for (let z = -18; z <= 18; z += 3) expect(buildings(PLACES.town.x + x, 1, z, out)).toBe(false)
  })
  it('has the wall before the square, as high as the wind takes it to be', () => {
    expect(rampart.shape.height).toBe(WALL)
    expect(rampart.solid(PLACES.town.x, 20, -106, { depth: 0, nx: 0, ny: 0, nz: 0 })).toBe(true)
  })
  it('has houses that push out by a wall or the roof, never into a neighbour', () => {
    let sides = 0, tops = 0
    for (const h of plan.houses) for (const y of [2, 8]) for (const [a, b] of [[0, 4.2], [0, -4.2], [2, 3], [0, 0]] as const) {
      const c = Math.cos(h.turn), s = Math.sin(h.turn), x = PLACES.town.x + h.x + a * c + b * s, z = h.z - a * s + b * c
      if (!buildings(x, y, z, out)) { expect(y).toBe(8); continue }
      expect(Math.hypot(out.nx, out.ny, out.nz)).toBeCloseTo(1)
      if (out.ny === 0) sides += 1; else tops += 1
      const d = out.depth + 0.02, past = { ...out }
      // Once out, it is out, or at most in the slope of the roof next door.
      if (buildings(x + past.nx * d, y + past.ny * d, z + past.nz * d, out)) expect(out.ny === 0 ? out.depth : 0).toBeLessThan(1.5)
    }
    expect(sides).toBeGreaterThan(500); expect(tops).toBeGreaterThan(100)
  })
  it('lets nobody walk through a house, the church, a stall or the wall', () => {
    const boxes = barriers(town().bulks, plan), hit = (x: number, z: number) => boxes.some(({ at, half, turn }) => {
      const dx = x - at[0], dz = z - at[2], c = Math.cos(turn), s = Math.sin(turn)
      return Math.abs(dx * c - dz * s) <= half[0] && Math.abs(dx * s + dz * c) <= half[2]
    })
    for (const h of plan.houses) expect(hit(h.x, h.z)).toBe(true)
    for (const [x, z] of [[50, 8], [50, -10.5], [-19.5, -9], [-11.5, 13.5]] as const) expect(hit(x, z)).toBe(true)
    for (let i = 0; i < 720; i += 1) { const a = i / 360 * Math.PI, z = 160 - Math.cos(a) * 260.5; if (z < 339) expect(hit(Math.sin(a) * 260.5, z)).toBe(true) }
    for (let x = -5; x <= 5; x += 1) for (let z = -90; z < 330; z += 5) if (Math.hypot(x + 11.5, z - 13.5) > 9 && !(z > 18 && z < 28)) expect(hit(x, z), `${x} ${z}`).toBe(false)
  })
  it('leaves the land outside to itself: people live only behind the long wall', () => {
    const { houses } = growth()
    expect(houses.length).toBeGreaterThan(50)
    for (const { x, z } of houses) { expect(safeAt(x, z)).toBe(true); expect(behind(x, z)).toBeGreaterThan(12) }
    // The ring closes behind the mountains, and is where it is said to be.
    for (let a = 0; a <= Math.PI; a += 0.1) { const { x, z } = longWallAt(a, 1); expect(behind(x, z)).toBeCloseTo(0, 5) }
    expect(longWallAt(Math.PI, 1).x - longWallAt(Math.PI, -1).x).toBeLessThan(400)
    expect(groundAt(0, 1900)).toBeGreaterThan(0)
  })
  it('has flags with two sides', () => {
    const n = pennant(6.5, 2).getAttribute('normal'), sides = Array.from({ length: n.count }, (_, i) => Math.sign(n.getZ(i)))
    expect(sides.filter((v) => v > 0).length).toBe(n.count / 2); expect(sides.filter((v) => v < 0).length).toBe(n.count / 2)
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
  it('keeps within what XRift passes on to the others, and clear of the field', () => {
    expect(PLACES.town.x + RADIUS).toBeLessThan(1000)
    expect(PLACES.town.x - 280).toBeGreaterThan(300)
  })
  it('leaves alone what is up or left standing, and has a reel waiting all the same', () => {
    const rig = createRig('normal', 5.5), up = rig.active, tag = up.tag
    up.used = true; up.session.take(); up.session.launch()
    for (let i = 0; i < 600 && up.session.phase !== 'flying'; i += 1) up.session.update(1 / 60)
    up.session.putDown()
    expect(up.session.phase).toBe('flying')
    arrive(rig, PLACES.town)
    expect(rig.recall.keep).toEqual([up])
    expect(rig.flights.map((f) => f.tag)).toContain(tag)
    expect(rig.flights).toHaveLength(2)
    expect(rig.active).not.toBe(up)
    expect(rig.active.tip.x).toBeCloseTo(PLACES.town.x)
    // Back again: the one that waited comes along, and no third is put out.
    arrive(rig, PLACES.field)
    expect(rig.flights).toHaveLength(2)
    expect(rig.active.home.position.x).toBeLessThan(10)
  })
  it('leaves a reel in the hand there', () => {
    const rig = createRig('normal', 5.5), mine = rig.active
    mine.used = true; mine.held = true
    arrive(rig, PLACES.town)
    expect(rig.active).toBe(mine)
    expect(rig.flights).toHaveLength(1)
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

describe('pointing out the others', () => {
  it('names them where they are, or at the edge of the view on their side', () => {
    expect(inView(0, 0, -30, 0.6, 0.4)).toMatchObject({ side: 0, right: 0 })
    expect(inView(5, 0, -30, 0.6, 0.4).side).toBe(0)
    expect(inView(30, 0, -5, 0.6, 0.4)).toMatchObject({ right: 0.6, side: 1 })
    expect(inView(-1, 0, 30, 0.6, 0.4)).toMatchObject({ right: -0.6, side: -1 })
    expect(inView(0, -30, -5, 0.6, 0.4).up).toBe(-0.4)
  })
})

describe('the gate', () => {
  const walk = (steps: readonly number[], ahead: number, side = 0) => { const way = new Doorway(); return steps.some((out) => way.enters(side, out, ahead)) }
  it('is gone through from the front, looking ahead', () => { expect(walk([3, 1, 0.4], 1)).toBe(true); expect(walk([3, 1, 0.4], 1, 2)).toBe(false) })
  it('but not from behind, nor backwards', () => {
    expect(walk([-3, -1, -0.4, 0, 0.4, 1], 1)).toBe(false); expect(walk([-3, -1, -0.4, 0, 0.4, 1], -1)).toBe(false); expect(walk([3, 1, 0.4, 0, -0.4, -1], -1)).toBe(false)
  })
})

describe('the canal', () => {
  it('has its low walls right up to the bridges, and none across them', () => {
    expect(banked(20, 30)).toEqual([[20, 30]])
    for (const b of BRIDGES) {
      const h = b === 0 ? 6 : 3.5, ends = banked(b - 12, b + 12); expect(ends).toHaveLength(2)
      expect(ends[0]![1]).toBeCloseTo(b - h, 0); expect(ends[1]![0]).toBeCloseTo(b + h, 0); expect(ends[1]![0] - ends[0]![1]).toBeGreaterThan(h * 2 - 1)
    }
  })
})
