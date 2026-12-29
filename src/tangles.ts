import { type Snag, Tangle } from '@kitelab/kpe'
import { Vector3 } from 'three'
import type { Peer } from './net'
import type { Flight, Rig } from './rig'

/** A stretch where a line is wound together with another, as it is to be drawn. */
export interface Knot {
  readonly ends: readonly [Snag, Snag]
  /** Times round each other, and on which side of the other this one begins. */
  coils: number
  side: 1 | -1
  /** Across the stretch, the same two directions for both lines. */
  readonly u: Vector3
  readonly v: Vector3
}

const TURN = Math.PI * 2
export const between = (a: number, b: number) => (a < b ? `${a}/${b}` : `${b}/${a}`)
const airborne = (f: Flight) => f.session.phase === 'flying' && !f.cut

/**
 * Lines caught in each other. Every player reckons this for their own lines, against all the
 * lines they see, and each side is pushed by half; so nobody has to wait for an answer. Which way
 * round two lines are is the one thing they might come to see differently: there the lower tag
 * has the say.
 */
export function updateTangles(rig: Rig, delta: number): void {
  const { tangles, flights, peers } = rig, dt = Math.min(delta, 0.05), alive = new Set<string>()
  for (const f of flights) { f.snags.length = 0; f.knot = 0 }
  caught.length = 0
  const meet = (f: Flight, other: Flight | Peer, mine: boolean) => {
    const key = between(f.tag, other.tag)
    let tangle = tangles.get(key)
    if (!tangle) { tangle = new Tangle(); tangles.set(key, tangle) }
    alive.add(key)
    if (!mine) {
      const { said } = other as Peer
      if (said?.tag === f.tag) {
        if (other.tag < f.tag && tangle.turn !== null) tangle.turn += TURN * Math.round((said.turn - tangle.turn) / TURN)
        ;(other as Peer).said = null
      }
    }
    const first = f.tag < other.tag
    if (!tangle.update((first ? f : other).render.nodes, (first ? other : f).render.nodes, dt)) return
    f.snags.push(...(first ? tangle.a : tangle.b))
    f.knot = tangle.turn!
    if (mine) { (other as Flight).snags.push(...(first ? tangle.b : tangle.a)); (other as Flight).knot = tangle.turn! }
    caught.push({ tangle, one: first ? f : other, two: first ? other : f })
  }
  if (rig.tangling) {
    flights.forEach((f, i) => {
      if (!airborne(f)) return
      for (const other of flights.slice(i + 1)) if (airborne(other)) meet(f, other, true)
      for (const peer of peers.values()) if (peer.catches) meet(f, peer, false)
    })
  }
  for (const key of tangles.keys()) if (!alive.has(key)) tangles.delete(key)
  for (const f of flights) f.session.sim.snags = f.snags
}

const caught: { tangle: Tangle; one: Flight | Peer; two: Flight | Peer }[] = []
const along = new Vector3()

/**
 * After everything has moved: where exactly to draw the lines wound together. Both are drawn
 * through the very same points, whatever the springs or the network have left between them.
 */
export function tieKnots(rig: Rig): void {
  for (const f of rig.flights) f.knots.length = 0
  for (const p of rig.peers.values()) p.knots.length = 0
  for (const { tangle, one, two } of caught) {
    if (!tangle.tangled) continue
    tangle.meet(one.render.nodes, two.render.nodes)
    const [low, high] = tangle.a, u = new Vector3(), v = new Vector3()
    along.set(high.x - low.x, high.y - low.y, high.z - low.z).normalize()
    u.set(along.z, 0, -along.x)
    if (u.lengthSq() < 1e-6) u.set(1, 0, 0)
    v.crossVectors(along, u.normalize())
    // Crossed once they only hook into each other; each further time round adds a coil.
    const coils = Math.sign(tangle.turn!) * Math.max(0.5, Math.abs(tangle.turn!) / TURN)
    one.knots.push({ ends: tangle.a, coils, side: 1, u, v })
    two.knots.push({ ends: tangle.b, coils, side: -1, u, v })
  }
}

/** What to tell the others about: one of the flight's lines at a time, in turn. */
export function reportOf(rig: Rig, flight: Flight): { tag: number; turn: number } | null {
  const all = [...rig.peers.keys()].filter((tag) => tag > flight.tag && rig.tangles.get(between(flight.tag, tag))?.turn != null)
  if (all.length === 0) return null
  const tag = all[flight.told++ % all.length]!
  return { tag, turn: rig.tangles.get(between(flight.tag, tag))!.turn! }
}

export const knotHint = (rig: Rig): string => {
  const { knot } = rig.active
  return knot === 0 ? '' : `糸がからんだ！ 相手のまわりを${knot > 0 ? '左' : '右'}回りに歩くとほどける`
}
