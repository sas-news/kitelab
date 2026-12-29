import type { Flight, Rig } from './rig'
import type { Peer } from './net'
import { between } from './tangles'

/**
 * けんか凧: where two lines are caught in each other, the one that runs saws at the other. Only
 * among those who take part. Everybody reckons the harm to their own lines, so nobody's kite is
 * ever cut down by what somebody else's device says.
 */
/** A share of the line each second: just by touching, and for each metre a second by which the other's line runs faster. */
const TOUCHING = 0.015, SAWING = 0.09
/** How much of one's own running guards against it, and how fast the harm is forgotten once free. */
const GUARD = 0.6, MENDS = 0.06

export const wearing = (theirs: number, own: number): number => TOUCHING + SAWING * Math.max(0, theirs - own * GUARD)

const speeds = new WeakMap<object, { out: number; speed: number }>()
/** How fast a line runs, in or out, metres a second; smoothed, as others' come in steps. */
function running(of: Flight | Peer, delta: number): number {
  let s = speeds.get(of)
  if (!s) { s = { out: of.out, speed: 0 }; speeds.set(of, s) }
  const now = Math.min(12, Math.abs(of.out - s.out) / Math.max(1e-3, delta))
  s.out = of.out
  return (s.speed += (now - s.speed) * (1 - Math.exp(-delta * 4)))
}

/** One frame of it. Whose line has cut one of ours, if any has. */
export function fight(rig: Rig, delta: number): { flight: Flight; by: Peer } | null {
  let lost: { flight: Flight; by: Peer } | null = null
  if (!rig.duel) { for (const f of rig.flights) f.wear = 0; return null }
  const rivals = [...rig.peers.values()].filter((p) => p.fights && p.catches && !p.cut).map((peer) => ({ peer, speed: running(peer, delta) }))
  for (const flight of rig.flights) {
    const own = running(flight, delta)
    if (flight.session.phase !== 'flying' || flight.cut) { flight.wear = 0; continue }
    const caught = rivals.filter(({ peer }) => rig.tangles.get(between(flight.tag, peer.tag))?.tangled)
    if (caught.length === 0) { flight.wear = Math.max(0, flight.wear - MENDS * delta); continue }
    const worst = caught.reduce((a, b) => (b.speed > a.speed ? b : a))
    flight.wear += wearing(worst.speed, own) * Math.min(delta, 0.1)
    if (flight.wear >= 1) { flight.wear = 0; flight.session.sim.cut = true; lost = { flight, by: worst.peer } }
  }
  return lost
}

export function fightHint(rig: Rig): string {
  const { active } = rig
  if (!rig.duel || active.wear <= 0) return ''
  const left = Math.ceil((1 - active.wear) * 100)
  return active.knot !== 0 ? `糸の残り ${left}%　糸を出し入れして相手を切れ！` : `糸の残り ${left}%`
}

/** Who has cut how many. */
export interface Score { name: string; wins: number }
export function readScores(value: unknown): Record<string, Score> {
  if (typeof value !== 'object' || value === null) return {}
  return Object.fromEntries(Object.entries(value as Record<string, unknown>).slice(0, 50).flatMap(([id, v]) => {
    const { name, wins } = (v ?? {}) as Record<string, unknown>
    return typeof name === 'string' && Number.isInteger(wins) && (wins as number) > 0 ? [[id, { name: name.slice(0, 40), wins: wins as number }]] : []
  }))
}
