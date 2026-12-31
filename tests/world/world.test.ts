import { Euler, Vector3 } from 'three'
import { isAimOrder, Kap, wrap } from '../../src/kap'
import { Euler, PerspectiveCamera, Quaternion, Vector3 } from 'three'
import { readFileSync, readdirSync } from 'node:fs'
import { FlightSession, GustyWind, KITES, LINE_WEIGHTS, SIZE_RANGE, TAIL_RANGE, TRAIN_RANGE, usualDesign } from '@kitelab/kpe'
import { describe, expect, it } from 'vitest'
import { hintFor, reelLabel } from '../../src/hints'
import { changeDesign, DESIGN_ROWS, DESIGN_SLIDES, LINE_LOOKS, createPainting, createSail, KITE_ORDER, PAINTS, sameDesign, warning } from '../../src/kites'
import { CONTROL_WORDS } from '../../src/platform/device'
import { beats, encode, isPacket, KEEP, Peer, sendRate } from '../../src/net'
import { buildings, PLACES } from '../../src/places'
import { adoptSky, addFlight, canAdd, createRig, easeWeather, HOMES, isSharedSky, makeRoom, MOST_FLIGHTS, MOST_OWNED, neverSnaps, removeFlight, setGoal, setKite, setSky, type SharedSky } from '../../src/rig'
import { resetOwn, resetShared, SLIDES, SWITCHES, valueAt } from '../../src/settings'
import { BOWL, createLand, heightAt, type Land, Outlook, radiusOf, sightEnd, spotsOf } from '../../src/land'
import { canTake, Helpers, isPullWord, nearestLine, receive, stepAside, takeOver, tidy, touch, leave, Tidier, oldest, setOut, putAway } from '../../src/together'
import { reportOf, updateTangles } from '../../src/tangles'
import { LineHaptics } from '../../src/platform/haptics'

const run = (s: FlightSession, seconds: number) => { for (let i = 0; i < seconds * 60; i += 1) s.update(1 / 60) }

/** Kites go up by themselves and their lines hold, for what is about something else. */
const easyRig = (...of: Parameters<typeof createRig>) => { const rig = createRig(...of); rig.unbreakable = true; rig.session.assist = true; return rig }

describe('hints', () => {
  it('shows one thing at a time and retires each once it has been done', () => {
    const s = new FlightSession(new GustyWind(), { x: 0, y: 1.2, z: 0 })
    const words = CONTROL_WORDS.mobile
    expect(hintFor(s, words)).toBe('')
    s.take()
    expect(hintFor(s, words)).toContain('風を待って')
    run(s, 25)
    // Up, the reel still gives line: stopped, one is told how to have more.
    s.letOut(false)
    expect(hintFor(s, words)).toContain('糸を出す')
    s.press(); s.release()
    expect(reelLabel(s)).toContain('出しています')
    expect(hintFor(s, words)).toContain('長押し')
    s.press(); run(s, 1)
    expect(reelLabel(s)).toContain('巻いています')
    s.release()
    expect(hintFor(s, words)).toBe('')
  })

  it('tells a player without assist to launch, and warns about a hard pull', () => {
    const s = new FlightSession(new GustyWind(), { x: 0, y: 1.2, z: 0 })
    s.assist = false
    s.take()
    expect(hintFor(s, CONTROL_WORDS.vr)).toContain('放す')
    s.press(); s.release()
    run(s, 5)
    // Giving line is what helps against it, so while it does nothing is said.
    s.letOut(false)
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

describe('the kite workshop', () => {
  it('goes round all there is to choose, and comes back to where it began', () => {
    for (const { id, show } of DESIGN_ROWS) {
      const start = changeDesign(usualDesign('diamond'), id), seen = new Set<string>()
      let d = start
      do {
        seen.add(show(d))
        d = changeDesign(d, id)
        expect(KITE_ORDER).toContain(d.shape)
        expect(d.size).toBeGreaterThanOrEqual(SIZE_RANGE[0]); expect(d.size).toBeLessThanOrEqual(SIZE_RANGE[1])
        expect(d.tail).toBeGreaterThanOrEqual(TAIL_RANGE[0]); expect(d.tail).toBeLessThanOrEqual(TAIL_RANGE[1])
        expect(d.train).toBeLessThanOrEqual(TRAIN_RANGE[1])
        expect(PAINTS[d.color]).toBeDefined()
        expect(LINE_WEIGHTS[d.line]).toBeDefined()
      } while (!sameDesign(d, start) && seen.size < 20)
      expect(sameDesign(d, start), id).toBe(true)
      expect(seen.size, id).toBeGreaterThan(2)
    }
    expect(LINE_LOOKS.length).toBe(LINE_WEIGHTS.length)
  })

  it('slides its numbers from one end to the other, and the usual kite is among them', () => {
    for (const slide of [...DESIGN_SLIDES, ...SLIDES]) {
      expect(valueAt(slide, -1)).toBe(slide.range[0]); expect(valueAt(slide, 2)).toBeCloseTo(slide.range[1], 6)
      expect(slide.show(valueAt(slide, 0.5))).not.toContain('NaN')
    }
    const [size] = DESIGN_SLIDES
    expect(Array.from({ length: 200 }, (_, i) => valueAt(size!, i / 199))).toContain(1)
  })

  it('warns of kites that would fall, not of the usual ones', () => {
    for (const shape of ['diamond', 'delta', 'rokkaku', 'yakko'] as const) {
      expect(warning(usualDesign(shape))).toBeNull()
      expect(warning({ ...usualDesign(shape), tail: 0 })).not.toBeNull()
    }
    expect(warning({ ...usualDesign('rokkaku'), size: 1.4 })).not.toBeNull()
    expect(warning({ ...usualDesign('rokkaku'), size: 1.4, tail: 5 })).toBeNull()
    expect(warning({ ...usualDesign('diamond'), size: 1.8 })).toContain('5m以上')
    expect(warning({ ...usualDesign('diamond'), size: 1.8, tail: 14 })).toContain('強い')
    expect(warning({ ...usualDesign('diamond'), train: 2 })).toContain('太い糸')
    expect(warning({ ...usualDesign('diamond'), train: 2, line: 2 })).toBeNull()
  })

  it('another shape brings its own tail, but not over the player’s choice', () => {
    const d = usualDesign('diamond')
    expect(changeDesign(d, 'shape').tail).toBe(usualDesign('delta').tail)
    const none = { ...d, tail: 0 }
    expect(changeDesign(none, 'shape').tail).toBe(0)
  })
})

describe('the camera on the line', () => {
  it('turns the short way round and keeps the flyer in the middle', () => {
    const kap = new Kap()
    kap.position.set(10, 30, -10)
    for (let i = 0; i < 300; i += 1) kap.update(1 / 60, new Vector3(0, 1, 0))
    const ahead = new Vector3(0, 0, -1).applyEuler(new Euler(kap.tilt, kap.pan, 0, 'YXZ'))
    expect(ahead.angleTo(new Vector3(-10, -29, 10))).toBeLessThan(0.02)
    kap.pan = 3; kap.set('free', 1); kap.steer(-3, -9)
    let turned = 0
    for (let i = 0; i < 120; i += 1) { const was = kap.pan; kap.update(1 / 60, new Vector3()); turned += Math.abs(wrap(kap.pan - was)) }
    expect(turned).toBeLessThan(0.4)
    expect(kap.goal.tilt).toBeCloseTo(-Math.PI / 2)
    expect(kap.fov).toBeGreaterThan(14)
  })
  it('stays as it was turned by hand, until told to follow again', () => {
    const kap = new Kap(), player = new Vector3(0, 1, 0)
    kap.position.set(0, 30, -20)
    for (let i = 0; i < 120; i += 1) { kap.steer(0.5, 0); kap.update(1 / 60, player) }
    for (let i = 0; i < 300; i += 1) kap.update(1 / 60, player)
    expect(kap.goal.mode).toBe('free')
    expect(kap.pan).toBeCloseTo(0.5, 1)
    kap.set('follow', 60)
    for (let i = 0; i < 300; i += 1) kap.update(1 / 60, player)
    expect(Math.abs(wrap(kap.pan - Math.PI))).toBeLessThan(0.05)
  })
  it('takes orders only when they make sense', () => {
    const good = { to: 5, pan: 1, tilt: 0, fov: 40, mode: 'free', steer: false }
    expect(isAimOrder(good)).toBe(true)
    expect(isAimOrder({ ...good, whom: 'somebody' })).toBe(true)
    for (const bad of [null, 3, [], { ...good, pan: NaN }, { ...good, to: 'x' }, { ...good, steer: 1 }, { ...good, mode: 'up' }, { ...good, whom: 5 }]) expect(isAimOrder(bad)).toBe(false)
  })
})

describe('settings', () => {
  it('the sky changes the wind and nothing else', () => {
    const rig = createRig('calm', 5.5), other = createRig('normal', 5.5), own = () => { easeWeather(rig, 1 / 60); return [rig.session.strength, rig.session.assist] }
    expect(own()).toEqual([1, false])
    for (const sky of ['normal', 'hard', 'wild', 'calm'] as const) { setSky(rig, sky); expect(own()).toEqual([1, false]) }
    rig.unbreakable = true; rig.session.assist = true
    for (const sky of ['normal', 'hard', 'wild', 'calm'] as const) { setSky(rig, sky); expect(own()).toEqual([Infinity, true]) }
    // Nor when somebody else changes it.
    adoptSky(rig, { sky: 'wild', custom: false, goal: { ...other.goal } }); expect(own()).toEqual([Infinity, true])
  })

  it('takes every number to either end, and resets', () => {
    const rig = createRig('normal', 5.5)
    const all = () => [...SLIDES.map((s) => s.show(s.get(rig))), ...SWITCHES.map((s) => s.show(rig))], before = all()
    for (const s of SWITCHES) { const was = s.show(rig); s.flip(rig); expect(s.show(rig)).not.toBe(was) }
    for (const end of [1, 0]) {
      for (const s of SLIDES) { s.set(rig, valueAt(s, end)); expect(s.get(rig)).toBeCloseTo(s.range[end]!, 6) }
      expect(neverSnaps(rig)).toBe(end === 1)
      for (const value of Object.values(rig.goal)) expect(Number.isFinite(value)).toBe(true)
      expect(rig.goal.period).toBeGreaterThanOrEqual(20)
      expect(rig.goal.speed).toBeGreaterThan(0)
      expect(rig.lineScale).toBeGreaterThan(0)
      expect(rig.session.sim.line.maxLength).toBeGreaterThanOrEqual(60)
    }
    // The two halves of the page go back one at a time, and neither touches the other.
    const half = (shared: boolean) => SLIDES.filter((s) => s.shared === shared).map((s) => s.show(s.get(rig))), own = half(false), switches = SWITCHES.map((s) => s.show(rig))
    resetShared(rig)
    expect(half(false)).toEqual(own)
    expect(SWITCHES.map((s) => s.show(rig))).toEqual(switches)
    const sky = half(true)
    resetOwn(rig)
    expect(half(true)).toEqual(sky)
    expect(all()).toEqual(before)
  })

  it('weather follows an adjusted goal', () => {
    const rig = createRig('normal', 5.5)
    SLIDES.find((s) => s.id === 'whirl')!.set(rig, 3)
    for (let i = 0; i < 60 * 15; i += 1) easeWeather(rig, 1 / 60)
    expect(rig.custom).toBe(true)
    expect(rig.wind.config.whirl).toBeCloseTo(rig.goal.whirl, 1)
  })
})

describe('the kite in the hand', () => {
  it('takes the attitude of the hand, given in three’s own types', () => {
    const { session } = easyRig('calm', 5.5), turn = new Quaternion().setFromEuler(new Euler(0.4, 1, -2))
    session.carryKite(new Vector3(0, 1.6, -9), turn)
    session.update(1 / 60)
    const q = session.sim.getRenderState().quaternion
    expect(Math.abs(turn.dot(new Quaternion(q.x, q.y, q.z, q.w)))).toBeCloseTo(1, 4)
  })
})

describe('playing together', () => {
  it('draws another player’s flight close to where it is, between packets', () => {
    const rig = easyRig('calm', 5.5), peer = new Peer(rig.wind, rig.tag, 'them', rig)
    rig.session.take()
    run(rig.session, 20)
    const seen: number[] = []
    for (let i = 0; i < 600; i += 1) {
      rig.session.update(1 / 60)
      rig.render = rig.session.sim.getRenderState()
      const now = i / 60
      // Their clock is 1000 s ahead, and packets take 50–90 ms.
      if (i % 6 === 0) peer.push(JSON.parse(JSON.stringify(encode(rig.active))), 1000 + now, now + 0.05 + 0.04 * ((i / 6) % 2))
      if (peer.update(now) && i > 60) {
        const a = rig.render.position, b = peer.render.position
        seen.push(Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z))
        expect(Math.hypot(b.x - peer.render.nodes[72]!, b.y - peer.render.nodes[73]!, b.z - peer.render.nodes[74]!)).toBeLessThan(0.6)
      }
    }
    expect(Math.max(...seen)).toBeLessThan(3)
    expect(peer.gone(100)).toBe(true)
  })

  it('shows the kite the other player has made', () => {
    const rig = easyRig('calm', 5.5), peer = new Peer(rig.wind, rig.tag, 'them', rig)
    setKite(rig.active, { shape: 'rokkaku', size: 1.4, tail: 6.5, tailStyle: 'bows', color: 3, hummer: true, lights: true, train: 2, gap: 4.8, paint: 77, word: '凧あげ', camera: 'picavet', line: 3 })
    const data = encode(rig.active)
    expect(isPacket(data)).toBe(true)
    peer.push(data, 1, 1)
    expect(peer.design).toEqual(rig.design)
    const { design } = peer
    peer.push(encode(rig.active), 2, 2)
    expect(peer.design).toBe(design)
    for (const [i, bad] of [[21, 9], [22, -1], [23, 1.5], [24, 77], [28, 40], [29, 7], [32, 0], [34, 9], [35, 5]] as const) expect(isPacket(data.map((v, k) => (k === i ? bad : v)))).toBe(false)
  })

  it('keeps several flights apart, and always one to fly', () => {
    const rig = easyRig('calm', 5.5), first = rig.active
    first.session.take()
    run(first.session, 5)
    const second = addFlight(rig, { ...usualDesign('delta'), camera: 'rod' })!
    expect([rig.active, rig.session, rig.design.shape]).toEqual([second, second.session, 'delta'])
    expect(second.time).toBe(first.time)
    expect(second.tip.distanceTo(first.tip)).toBeGreaterThan(2)
    expect(first.session.phase).toBe('flying')
    addFlight(rig, usualDesign('box'))
    expect(rig.flights.length).toBe(MOST_FLIGHTS)
    expect(addFlight(rig, usualDesign('box'))).toBeNull()
    // Room for others' there is besides, and nothing has to go for it.
    expect(makeRoom(rig)).toBe(true)
    expect(rig.flights.length).toBe(MOST_FLIGHTS)
    expect(removeFlight(rig, rig.flights[2]!)).toBe(true)
    second.held = true
    expect(removeFlight(rig, second)).toBe(false)
    second.held = false
    expect(removeFlight(rig, second) && removeFlight(rig, first)).toBe(true)
    expect(rig.flights.length).toBe(1)
    expect(rig.session.phase).toBe('ready')
  })

  it('two players find their lines crossed alike, and part them alike', () => {
    const one = easyRig('calm', 5.5), two = easyRig('calm', 5.5), rigs = [one, two]
    const [a, b] = [new Peer(two.wind, one.tag, 'one', two), new Peer(one.wind, two.tag, 'two', one)]
    two.peers.set(one.tag, a); one.peers.set(two.tag, b)
    setKite(one.active, usualDesign('delta'))
    for (const r of rigs) r.session.take()
    // They hear of each other a quarter of a second late, and may differ for about as long.
    let either = 0, differ = 0, longest = 0
    for (let i = 0; i < 70 * 60; i += 1) {
      const now = i / 60, turn = Math.min(1, Math.max(0, now - 30) / 8) * Math.PI * 2
      one.active.tip.set(-1.5, 1.2, 0); two.active.tip.set(-1.5 + 3 * Math.cos(turn), 1.2, 3 * Math.sin(turn))
      a.update(now); b.update(now)
      for (const r of rigs) {
        r.active.start.copy(r.active.tip)
        updateTangles(r, 1 / 60)
        r.session.moveHand(r.active.tip); r.session.update(1 / 60)
        r.render = r.session.sim.getRenderState()
      }
      if (i % 6 === 0) { a.push(encode(one.active, true, reportOf(one, one.active)), now, now + 0.05); b.push(encode(two.active, true, reportOf(two, two.active)), now, now + 0.05) }
      if (one.active.knot !== 0 || two.active.knot !== 0) either += 1
      differ = Math.sign(one.active.knot) === Math.sign(two.active.knot) ? 0 : differ + 1
      longest = Math.max(longest, differ)
    }
    expect(either).toBeGreaterThan(300)
    expect(longest / 60).toBeLessThan(0.6)
    two.tangling = false
    updateTangles(two, 1 / 60)
    expect(two.session.sim.snags).toEqual([])
    expect(a.catches).toBe(true)
  })

  it('ignores anything that is not a flight', () => {
    const good = encode(easyRig('calm', 5.5).active)
    expect(isPacket(good)).toBe(true)
    expect(JSON.stringify(good).length).toBeLessThan(480)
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
      expect(text, file).not.toMatch(/addEventListener\(\s*['"]key|document\.(createElement\((?!'a'\))|body)|new AudioContext/)
    }
  })
})

/** Two players' worlds, and a wire between them that carries only JSON. */
function pair() {
  const one = easyRig('calm', 5.5), two = easyRig('calm', 5.5)
  let now = 0
  const pack = (rig: typeof one) => JSON.parse(JSON.stringify(rig.flights.filter((f) => f.used).map((f) => encode(f, true, null, rig.me)))) as unknown[]
  const say = (from: typeof one, to: typeof one) => receive(to, pack(from), from === one ? 'one' : 'two', now, now)
  const run = (seconds: number) => {
    for (let i = 0; i < seconds * 60; i += 1) {
      now += 1 / 60
      for (const rig of [one, two]) for (const f of rig.flights) { f.session.moveHand(f.tip); f.session.update(1 / 60); f.render = f.session.sim.getRenderState() }
      if (i % 6 === 0) { say(one, two); say(two, one) }
      for (const rig of [one, two]) { for (const p of rig.peers.values()) p.update(now); tidy(rig, now) }
    }
  }
  const put = (f: (typeof one)['active']) => { f.held = false; f.session.putDown() }
  const lift = (f: (typeof one)['active']) => { f.used = true; f.tip.set(0, 1.4, 0); f.held = true; f.session.moveHand(f.tip); f.session.take() }
  return { one, two, run, say, pack, put, lift, now: () => now }
}

describe('a reel that several reach for', () => {
  it('passes to whoever takes it, at once and only once', () => {
    const { one, two, run, put, lift } = pair(), kite = one.active, { tag } = kite
    expect(one.peers.size + two.peers.size).toBe(0)
    lift(kite); run(12)
    expect(two.peers.size).toBe(1)
    expect(canTake(two.peers.get(tag)!)).toBe(false)
    expect(takeOver(two, tag)).toBeNull()
    put(kite); run(0.5)
    const high = kite.session.height, mine = takeOver(two, tag)!
    expect(mine.session.phase).toBe('flying')
    expect(Math.abs(mine.session.height - high)).toBeLessThan(2)
    expect(two.peers.has(tag)).toBe(false)
    lift(mine); run(0.5)
    expect(one.flights.some((f) => f.tag === tag)).toBe(false)
    expect(one.peers.get(tag)!.held).toBe(true)
    // Back again the moment it is let go.
    put(mine); run(0.2)
    const back = takeOver(one, tag)!
    lift(back); run(0.5)
    expect(two.flights.some((f) => f.tag === tag)).toBe(false)
    expect([...one.flights, ...one.peers.values()].filter((f) => f.tag === tag)).toHaveLength(1)
    expect([...two.flights, ...two.peers.values()].filter((f) => f.tag === tag)).toHaveLength(1)
  })

  it('waits where all can see it, each at a place of its own', () => {
    const { one, two } = pair(), tell = (from: typeof one, to: typeof one) => {
      receive(to, [...from.flights.map((f) => encode(f, true, null, from.me)), from.flights.map((f) => f.tag)], from === one ? 'one' : 'two', 1, 1)
      for (const p of to.peers.values()) p.update(1.5)
    }
    const at = (rig: typeof one) => rig.active.home.position
    tell(one, two); tell(two, one)
    // Whoever has just come steps aside; of two who came together, one does.
    one.fresh = 0
    const to = stepAside(two, two.active, at(two))!
    expect(Math.hypot(to.x - at(one).x, to.z - at(one).z)).toBeGreaterThan(0.6)
    two.fresh = 0
    expect([stepAside(one, one.active, at(one)), stepAside(two, two.active, at(two))].filter((p) => p === null)).toHaveLength(1)
    expect(stepAside(two, two.active, to)).toBeNull()
    // Not mentioned every time, but still on the roll.
    receive(two, [[one.active.tag]], 'one', 2, 2)
    expect(tidy(two, 3)).toBe(false)
  })

  it('goes through the gate at one stroke, and a hand on its line is heard there', () => {
    const { one, two } = pair(), f = one.active, tell = (t: number) => { receive(two, [encode(f, true, null, one.me)], 'one', t, t) }
    tell(1); f.tip.x += 700; tell(2)
    const peer = two.peers.get(f.tag)!
    peer.update(1.8); expect(Math.abs(peer.tip.x)).toBeLessThan(5)
    peer.update(2.3); expect(peer.tip.x).toBeGreaterThan(690)
    expect(isPullWord({ tag: 1, hand: 'flat', along: 3, at: [900, 5, -20] })).toBe(true)
  })

  it('is never refused, however many one has', () => {
    const rig = easyRig('calm', 5.5), first = rig.active, take = (tag: number) => makeRoom(rig) && addFlight(rig, usualDesign('delta'), undefined, { tag, gen: 1, maker: tag, born: 1 })
    first.used = true; first.session.phase = 'flying'
    for (let i = 1; i < MOST_OWNED; i += 1) { const f = take(1e6 + i); expect(f).toBeTruthy(); Object.assign(f!, { used: true }); f!.session.phase = 'flying' }
    expect(rig.flights).toHaveLength(MOST_OWNED)
    expect(new Set(rig.flights.map((f) => f.slot)).size).toBe(MOST_OWNED)
    // Beyond that one goes that lies about, rather than one in the air or in the hand.
    const lying = rig.flights[7]!, held = rig.flights[0]!
    lying.session.phase = 'fallen'; held.held = true
    expect(take(2e6)).toBeTruthy()
    expect(rig.flights).not.toContain(lying)
    expect(take(2e6 + 1)).toBeTruthy()
    expect(rig.flights).toContain(held)
    expect(rig.flights).toHaveLength(MOST_OWNED)
    // All of that is told to the others, and believed.
    const other = easyRig('calm', 5.5)
    for (const f of rig.flights) f.render = f.session.sim.getRenderState()
    receive(other, JSON.parse(JSON.stringify([...rig.flights.map((f) => encode(f, true, null, rig.me)), rig.flights.map((f) => f.tag)])), 'one', 1, 1)
    expect(other.peers.size).toBe(MOST_OWNED)
  })

  it('leaves room to put out three of one\'s own', () => {
    const rig = easyRig('calm', 5.5)
    for (let i = 0; i < 4; i += 1) addFlight(rig, usualDesign('delta'), undefined, { tag: 1e6 + i, gen: 1, maker: 5, born: 1 })
    expect(addFlight(rig, usualDesign('box'))).toBeTruthy()
    expect(addFlight(rig, usualDesign('box'))).toBeTruthy()
    expect(addFlight(rig, usualDesign('box'))).toBeNull()
  })

  it('has a place to go back to that is clear of the houses', () => {
    for (const { x, y, z } of HOMES) expect(buildings(x + PLACES.town.x, y, z, { depth: 0, x: 0, y: 0, z: 0 } as never), `${x} ${z}`).toBe(false)
  })

  it('makes no more kites by passing them on', () => {
    const { one, two, run, put, lift, now } = pair(), watch = [new Tidier(), new Tidier()] as const, made: number[] = []
    const go = (seconds: number) => { for (let i = 0; i < seconds * 4; i += 1) { run(0.25); watch[0].update(one, now()); watch[1].update(two, now()) } }
    const out = () => [...one.flights, ...one.peers.values()].filter((f) => f.maker === one.maker && (f as { used?: boolean }).used !== false)
    for (let i = 0; i < 6; i += 1) {
      const f = one.active
      expect(f.maker).toBe(one.maker)
      made.push(f.tag)
      ;(f as { born: number }).born = 100 + i
      lift(f); go(5); put(f); go(0.5)
      const got = takeOver(two, f.tag)!
      expect(got.maker).toBe(one.maker)
      lift(got); go(0.5)
      expect(one.flights.some((v) => v.tag === f.tag)).toBe(false)
      put(got); go(3)
      expect(out().length).toBeLessThanOrEqual(MOST_FLIGHTS)
    }
    // The last three are left, and there is still one to fly, but no more to be put out besides.
    expect(two.flights.filter((f) => f.maker === one.maker).map((f) => f.tag).sort()).toEqual(made.slice(-3).sort())
    expect(one.flights).toHaveLength(1)
    expect(canAdd(one)).toBe(false)
    expect(canAdd(two)).toBe(true)
  })

  it('leaves nobody without a way to a new kite, however many others have of theirs', () => {
    const { one, two, run, put, lift } = pair()
    for (let i = 0; i < 3; i += 1) { const f = one.active; lift(f); run(6); put(f); run(0.5); const got = takeOver(two, f.tag)!; lift(got); run(0.3); if (i > 0) put(got); run(0.3) }
    expect(canAdd(one)).toBe(false); expect(one.flights).toHaveLength(1)
    // The one that merely waits is made into the new one.
    expect(oldest(one)).toBe(one.flights[0]); expect(setOut(one, usualDesign('box'), 0)).toBe(true); expect(one.flights).toHaveLength(1); expect(one.active.design.shape).toBe('box')
    // With that in hand somebody else has to put one away, and not the one they hold.
    one.active.held = true
    const old = oldest(one)!; expect(old).toBeInstanceOf(Peer); expect((old as Peer).held).toBe(false)
    expect(setOut(one, usualDesign('delta'), 0)).toBe(true); expect(one.want?.tag).toBe(old.tag)
    expect(putAway(two, old.tag, two.maker)).toBe(false); expect(putAway(two, old.tag, one.maker)).toBe(true)
    const held = two.flights.find((f) => f.held)!; expect(putAway(two, held.tag, one.maker)).toBe(false)
    for (const p of one.peers.values()) p.held = true
    expect(oldest(one)).toBeNull(); expect(setOut(one, usualDesign('delta'), 0)).toBe(false)
  })

  it('goes back to whoever put it out when the one who has it leaves', () => {
    const { one, two, run, put, lift } = pair(), f = one.active, { tag } = f
    lift(f); run(8); put(f); run(0.5)
    lift(takeOver(two, tag)!); run(0.5)
    const { active } = one, high = one.peers.get(tag)!.render.position.y
    expect(active.tag).not.toBe(tag)
    for (const p of [...one.peers.values()]) leave(one, p)
    const back = one.flights.find((v) => v.tag === tag)!
    expect([back.maker, back.session.phase, back.held, one.active]).toEqual([one.maker, 'flying', false, active])
    expect(Math.abs(back.session.height - high)).toBeLessThan(1)
    expect(one.peers.size).toBe(0)
    // Not so what somebody else had put out.
    leave(two, [...two.peers.values()][0] ?? Object.assign(new Peer(two.wind, 9, 'x', two), { maker: 4 }))
    expect(two.flights.every((v) => v.tag === tag || v.maker === two.maker)).toBe(true)
  })

  it('can be taken by one who has three of their own out already', () => {
    const { one, two, run, put, lift } = pair(), { tag } = one.active
    lift(one.active); run(8); put(one.active)
    addFlight(two, usualDesign('delta')); addFlight(two, usualDesign('box'))
    const mine = [...two.flights]
    for (const f of mine) { lift(f); put(f) }
    run(1)
    for (const f of mine) f.session.phase = 'flying'
    expect(two.flights).toHaveLength(MOST_FLIGHTS)
    expect(addFlight(two, usualDesign('box'))).toBeNull()
    lift(takeOver(two, tag)!)
    expect(two.flights).toHaveLength(MOST_FLIGHTS + 1)
    for (const f of mine) expect(two.flights).toContain(f)
    run(1)
    // All four are heard of, and there is still one of each.
    expect([...one.peers.keys()].sort()).toEqual(two.flights.map((f) => f.tag).sort())
    expect(one.flights.some((f) => f.tag === tag)).toBe(false)
  })

  it('stays with the one who has picked it up again meanwhile', () => {
    const { one, two, run, put, lift } = pair(), { tag } = one.active
    lift(one.active); run(8); put(one.active); run(0.5)
    lift(takeOver(two, tag)!)
    lift(one.active)
    run(1)
    expect(one.flights.some((f) => f.tag === tag && f.held)).toBe(true)
    expect(two.flights.some((f) => f.tag === tag)).toBe(false)
    expect(two.peers.get(tag)!.owner).toBe('one')
  })

  it('has one owner in the end, whatever comes in whatever order', () => {
    expect(beats({ gen: 2, by: 1 }, { gen: 1, by: 9 })).toBe(true)
    expect(beats({ gen: 2, by: 1 }, { gen: 2, by: 9 })).toBe(false)
    expect(beats({ gen: 2, by: 9 }, { gen: 2, by: 9 })).toBe(false)
    expect(KEEP).toBeGreaterThan(10)
  })

  it('is not lost by one bad packet or one it is missing from', () => {
    const { one, two, run, pack, lift } = pair(), { tag } = one.active
    lift(one.active); run(5)
    const [good] = pack(one) as number[][], t = 100
    receive(two, [good], 'one', t, t)
    receive(two, [good, [5, tag, 7]], 'one', t + 0.05, t + 0.05)
    expect([two.peers.get(tag)!.nth, two.peers.get(tag)!.of]).toEqual([2, 3])
    receive(two, [good!.map((v, i) => (i === 21 ? 99 : v))], 'one', t + 0.1, t + 0.1)
    expect(tidy(two, t + 1)).toBe(false)
    receive(two, [], 'one', t + 1, t + 1)
    expect(tidy(two, t + 1.3)).toBe(false)
    expect(tidy(two, t + 2)).toBe(true)
    expect(two.peers.has(tag)).toBe(false)
  })
})

describe('what others see and do of a line', () => {
  it('shows it snapping: the lower end drifts off with the kite', () => {
    const { one, two, run, lift } = pair(), kite = one.active
    lift(kite); run(12)
    kite.session.sim.cut = true
    let snapped = false
    for (let i = 0; i < 40; i += 1) { run(0.05); const p = two.peers.get(kite.tag); expect(p).toBeDefined(); if (p!.snapped) snapped = true }
    const peer = two.peers.get(kite.tag)!
    expect(snapped).toBe(true)
    expect(peer.cut).toBe(true)
    expect(peer.start.distanceTo(kite.tip)).toBeGreaterThan(1)
    const end = new Vector3().fromArray(kite.render.nodes, 0)
    expect(peer.start.distanceTo(end)).toBeLessThan(4)
  })

  it('lets a hand pull on it until it goes silent', () => {
    const { one, two, run, lift } = pair(), kite = one.active, helpers = new Helpers(), found = touch()
    lift(kite); run(12)
    const eye = new Vector3(0, 1.6, -1)
    expect(nearestLine(two, (at) => at.distanceTo(eye), found, eye, 3)).toBe(true)
    expect(found.peer.tag).toBe(kite.tag)
    const at = found.at.clone(), real = new Vector3()
    kite.session.pointAt(found.along, real)
    expect(real.distanceTo(at)).toBeLessThan(0.6)
    const word = (x: number) => ({ tag: kite.tag, hand: 'left', along: found.along, at: [at.x + x, at.y, at.z] as [number, number, number] })
    expect(isPullWord(word(0))).toBe(true)
    for (const bad of [null, {}, { ...word(0), hand: 'foot' }, { ...word(0), along: NaN }, { ...word(0), at: [1, 2] }, { ...word(0), at: [1, 2, 1e9] }]) expect(isPullWord(bad)).toBe(false)
    let t = 0
    for (let i = 0; i < 60; i += 1) { t += 1 / 60; if (i % 5 === 0) helpers.hear(one, word(i / 60), 'two', t); helpers.update(1 / 60, t); run(1 / 60) }
    expect(kite.session.isPinching('two/left')).toBe(true)
    kite.session.pointAt(found.along, real)
    expect(real.x - at.x).toBeGreaterThan(0.6)
    for (let i = 0; i < 70; i += 1) { t += 1 / 60; helpers.update(1 / 60, t) }
    expect(kite.session.isPinching('two/left')).toBe(false)
    // From across the field nobody gets hold of it.
    helpers.hear(one, { ...word(0), at: [80, 1, 80] }, 'two', t)
    expect(kite.session.isPinching('two/left')).toBe(false)
  })
})

/** As the client gets it, without a client. */
function loadLand(): Land {
  const file = readFileSync('public/land.glb'), size = file.readUInt32LE(12), json = JSON.parse(file.subarray(20, 20 + size).toString()), from = 28 + size
  const list = (name: string) => {
    const a = json.accessors[json.meshes.find((m: { name: string }) => m.name === name).primitives[0].attributes.POSITION], v = json.bufferViews[a.bufferView], out = new Float32Array(a.count * 3)
    for (let i = 0; i < a.count; i += 1) for (let k = 0; k < 3; k += 1) out[i * 3 + k] = file.readInt16LE(from + v.byteOffset + i * 8 + k * 2) / 4
    return out
  }
  return { heights: list('heights'), trees: list('trees'), houses: list('houses'), rail: list('rail'), cottages: list('cottages') }
}

describe('the land beyond the hollow', () => {
  const land = loadLand(), way = new Vector3(), end = new Vector3(), eye = new Vector3()
  it('is level where players walk, and out of their sight', () => {
    for (let a = 0; a < 6.28; a += 0.1) for (const r of [0, 60, 120, 218]) expect(heightAt(land, Math.sin(a) * r, Math.cos(a) * r)).toBeLessThan(0.3)
    // From wherever kites are flown, along every line of sight: the rim or the sky, and nothing beyond.
    for (let p = 0; p < 9; p += 1) {
      eye.set(p ? Math.sin(p) * 55 : 0, 1.8, p ? Math.cos(p) * 55 : 0)
      for (let a = 0; a < 6.28; a += 0.12) for (const up of [0.004, 0.012, 0.025, 0.05, 0.08, 0.12]) {
        way.set(Math.sin(a), up, Math.cos(a)).normalize()
        if (sightEnd(land, eye, way, end)) expect(Math.hypot(end.x, end.z), `${p} ${a.toFixed(1)} ${up}`).toBeLessThan(620)
      }
    }
  })
  it('opens up the more, the higher one gets', () => {
    // How near under the edge the plain comes into view, looking north.
    const nearest = (high: number) => { let best = 1e9; for (let x = -0.4; x <= 0.4; x += 0.1) for (let d = 0.01; d < 0.6; d += 0.004) if (sightEnd(land, eye.set(0, high, -high * 0.8), way.set(x, -d, -1).normalize(), end) && end.y < -300) best = Math.min(best, Math.hypot(end.x, end.z)); return best }
    const [low, middle, high] = [25, 50, 90].map(nearest)
    expect(low!).toBeLessThan(9000)
    expect(middle!).toBeLessThan(low! * 0.8)
    expect(high!).toBeLessThan(middle! * 0.8)
  })
  it('has no needles where people stand, nor holes', () => {
    const edges = new Map<string, number>(), key = (g: { getX: (i: number) => number; getZ: (i: number) => number }, i: number) => `${Math.round(g.getX(i) * 100) + 0},${Math.round(g.getZ(i) * 100) + 0}`
    for (const { geometry, bowl } of createLand(land)) {
      if (!bowl) continue
      const p = geometry.getAttribute('position'), index = geometry.index!
      for (let i = 0; i < index.count; i += 3) {
        const c = [0, 1, 2].map((k) => index.getX(i + k)), at = c.map((k) => new Vector3(p.getX(k), 0, p.getZ(k))), side = [0, 1, 2].map((k) => at[k]!.distanceTo(at[(k + 1) % 3]!))
        const up = at[1]!.clone().sub(at[0]!).cross(at[2]!.clone().sub(at[0]!)).y, high = up / Math.max(...side)
        expect(up).toBeGreaterThan(0)
        if (Math.max(...at.map((v) => v.length())) < 100) expect(Math.max(...side) / high).toBeLessThan(18)
        for (let k = 0; k < 3; k += 1) { const e = [key(p, c[k]!), key(p, c[(k + 1) % 3]!)].sort().join(' '); edges.set(e, (edges.get(e) ?? 0) + 1) }
      }
    }
    // Every edge has a triangle on either side, but for the outermost ring.
    expect([...edges.values()].filter((n) => n !== 2).length).toBe(512)
  })
  it('stays light', () => {
    const triangles = createLand(land).reduce((n, { geometry }) => n + geometry.index!.count / 3, 0)
    expect(triangles).toBeLessThan(180_000)
    expect(land.trees.length / 3).toBeLessThan(5000)
    expect(land.houses.length / 3).toBeLessThan(4000)
  })

  it('leaves out only what cannot be seen', () => {
    const outlook = new Outlook(land), pieces = createLand(land).filter((p) => !p.bowl), ids = pieces.map((p) => outlook.add(spotsOf(p.geometry))), bowl = radiusOf(BOWL)
    // Which piece a place belongs to: they come in two rounds of sixteen.
    const pieceAt = (x: number, z: number) => (Math.hypot(x, z) > radiusOf(70) ? 16 : 0) + Math.floor(((Math.atan2(x, -z) / (Math.PI * 2) + 1) % 1) * 16)
    let seen = 0, drawn = 0, views = 0
    for (const [x, high, z] of [[0, 12, -30], [40, 30, -20], [-60, 60, 50], [0, 90, -80], [120, 140, 60]] as const) {
      outlook.move(eye.set(x, high, z))
      for (let a = 0; a < 6.28; a += 0.11) for (let up = -0.5; up < 0.2; up += 0.013) {
        if (!sightEnd(land, eye, way.set(Math.sin(a), up, -Math.cos(a)).normalize(), end) || Math.hypot(end.x, end.z) < bowl + 40) continue
        seen += 1
        expect(outlook.shows(ids[pieceAt(end.x, end.z)]!, a, 0.02), `${x} ${high} ${z}: ${a.toFixed(2)} ${up.toFixed(2)}`).toBe(true)
      }
      for (let a = 0; a < 6.28; a += 0.5) { views += 1; drawn += ids.filter((id) => outlook.shows(id, a, 0.6)).length }
    }
    expect(seen).toBeGreaterThan(1000)
    expect(drawn / views).toBeLessThan(ids.length * 0.5)
  })
  it('has high mountains, that only a camera on the line sees', () => {
    // How far up the land reaches, looking south.
    const top = (high: number) => { let best = 0; for (let a = 2.2; a < 4.1; a += 0.03) for (let r = 700; r < 20000; r += 100) best = Math.max(best, (heightAt(land, Math.sin(a) * r, -Math.cos(a) * r) - high) / r); return best }
    expect(top(90)).toBeGreaterThan(0.1)
    expect(sightEnd(land, eye.set(0, 60, -40), way.set(0.25, 0.03, 1).normalize(), end) && Math.hypot(end.x, end.z) > 5000).toBe(true)
  })
  it('has houses on every side, not only where the towns are', () => {
    const sides = [0, 0, 0, 0, 0, 0, 0, 0], own = land.cottages
    for (let i = 0; i < own.length; i += 3) sides[Math.floor((Math.atan2(own[i]!, -own[i + 1]!) / (Math.PI * 2) + 1) % 1 * 8)]! += 1
    // East by south, round by the south, to west by south.
    for (const side of [2, 3, 4, 5]) expect(sides[side], `${sides}`).toBeGreaterThan(60)
    expect(own.length / 3).toBeLessThan(1500)
  })
})
