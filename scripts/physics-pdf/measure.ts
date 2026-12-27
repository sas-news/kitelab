/** Flies the real engine and writes down what the figures of the physics booklet show. */
import { buildKite, FlightSession, GustyWind, type KiteId, KITES, SKIES, USUAL_TAIL, usualDesign, Weather } from '@kitelab/kpe'

const FRAME = 1 / 60, HAND = { x: 0, y: 1.2, z: 0 }
const steady = (speed: number) => new GustyWind({ speed, gust: 0, turbulence: 0, swing: 0 })
const round = (v: number, n = 2) => Number(v.toFixed(n))
const mean = (v: number[]) => v.reduce((a, b) => a + b, 0) / v.length

function fly(wind: GustyWind | Weather, change: (s: FlightSession) => void, line: number, seconds: number, each: (s: FlightSession, t: number) => void): FlightSession {
  const s = new FlightSession(wind, HAND)
  s.assist = true
  change(s)
  s.moveHand(HAND)
  s.take()
  const steps = Math.round(seconds / FRAME)
  for (let i = 0; i < steps; i += 1) {
    // The helper lets out the first length; from there on the reel is asked for more.
    if (s.phase === 'flying' && s.reel === 'hold' && s.sim.lineLength > 31 && s.sim.lineLength < line - 1) s.letOut(true)
    if (s.reel === 'out' && s.sim.lineLength >= line) s.letOut(false)
    s.moveHand(HAND)
    s.update(FRAME)
    each(s, i * FRAME)
  }
  return s
}
const side = (s: FlightSession) => { const n = s.sim.getRenderState().nodes; return Array.from({ length: n.length / 3 }, (_, i) => [round(Math.hypot(n[i * 3]!, n[i * 3 + 2]!)), round(n[i * 3 + 1]!)]) }
/** How it settles in steady wind: averages over the last seconds. */
function settle(wind: GustyWind, change: (s: FlightSession) => void, line = 60, seconds = 70) {
  const rows: number[][] = []
  let falls = 0, was = ''
  const s = fly(wind, change, line, seconds, (f, t) => {
    if (f.phase !== was) { if (f.phase === 'fallen') falls += 1; was = f.phase }
    if (t > seconds - 15) rows.push([f.height, f.sim.tension, f.sim.angleOfAttack * 180 / Math.PI, f.sim.airSpeed, Math.atan2(f.height - HAND.y, Math.hypot(f.sim.position.x, f.sim.position.z)) * 180 / Math.PI])
  })
  const [height, pull, alpha, air, up] = [0, 1, 2, 3, 4].map((k) => round(mean(rows.map((r) => r[k]!)), 1))
  return { height, pull, alpha, air, up, length: round(s.sim.lineLength, 1), falls, area: round(s.sim.sailArea), shape: side(s) }
}

const out: Record<string, unknown> = {}
const air = { x: 0, y: 0, z: 0 }
out.profile = Array.from({ length: 61 }, (_, i) => { const y = i < 20 ? i * 0.1 : 2 + (i - 20) * 2.45; steady(5.5).sample(0, y, 0, 0, air); return [round(y), round(Math.hypot(air.x, air.z), 3)] })
const sky = new Weather({ speed: 5.5, ...SKIES.normal.weather })
const at = (y: number, z: number, t: number) => { sky.sample(0, y, z, t, air); return round(Math.hypot(air.x, air.z)) }
out.gusts = Array.from({ length: 481 }, (_, i) => [i * 0.25, at(1.2, 0, i * 0.25), at(30, -45, i * 0.25)])
out.kites = Object.fromEntries((Object.keys(KITES) as KiteId[]).map((id) => [id, { ...settle(steady(5.5), (s) => s.changeKite(buildKite(usualDesign(id)))), wind: 5.5, mass: KITES[id].mass, tail: USUAL_TAIL[id], strength: KITES[id].lineStrength }]))
out.speeds = [3, 4, 5.5, 7, 8.5, 10].map((v) => { const { shape, ...r } = settle(steady(v), () => undefined); return { v, ...r } })
out.box = [5.5, 6.5, 7, 8.5].map((v) => { const { shape, ...r } = settle(steady(v), (s) => s.changeKite(buildKite(usualDesign('box')))); return { v, ...r } })
out.bridle = [-0.12, -0.08, -0.04, 0, 0.04, 0.08, 0.12].map((d) => {
  const { shape, ...r } = settle(steady(5.5), (s) => s.changeKite({ ...KITES.diamond, bridle: { x: 0, y: KITES.diamond.bridle.y + d, z: KITES.diamond.bridle.z } }))
  return { d, ...r }
})
out.lines = [1, 3].map((line) => { const { shape, height, pull } = settle(steady(3.8), (s) => s.changeKite(buildKite({ ...usualDesign('diamond'), line })), 60, 200) ; return { line, shape, height, pull } })
const trace: (number | string)[][] = []
fly(new Weather({ speed: 5.5, ...SKIES.normal.weather }), (s) => { s.strength = 1 }, 32, 120, (s, t) => { if (Math.round(t / FRAME) % 15 === 0) trace.push([round(t), round(s.height), round(s.sim.tension), round(s.sim.airSpeed), s.phase]) })
out.trace = trace
let steps = 0
const bench = new FlightSession(steady(5.5), HAND)
bench.assist = true; bench.take()
for (let i = 0; i < 600; i += 1) { bench.moveHand(HAND); bench.update(FRAME) }
const from = performance.now()
for (; steps < 3600; steps += 1) { bench.moveHand(HAND); bench.update(FRAME) }
out.cost = round((performance.now() - from) / 60, 2)
console.log(JSON.stringify(out))
