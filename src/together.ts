import { beats, claimOf, isPacket, KEEP, MAX_AWAY, type Packet, Peer, tagOf, tagsIn } from './net'
import { activate, addFlight, eyeOf, Flight, inUse, makeRoom, MOST_FLIGHTS, MOST_OWNED, removeFlight, type Rig, setKite } from './rig'
import type { KiteDesign } from '@kitelab/kpe'
import { Euler, Vector3 } from 'three'

/**
 * Whose is it? Every flight has a tag that it keeps for good, and is simulated by whoever has
 * the reel. Taking a reel somebody has left standing needs no asking: one simply goes on with
 * the flight, under the next higher claim, and its former owner gives way on hearing of it.
 * Should they have picked it up again meanwhile, they raise the claim, and it is the taker who gives way.
 *
 * Having a flight is one thing, having put it out another. That stays with it for good: it is
 * what the number of kites is limited by, so that passing them on makes no more of them, and
 * it is where a flight goes back to when whoever has it leaves.
 */
const PATIENCE = 0.7
const SWAP = new Euler(), eye = new Vector3()

/** Where the grip of their reel is. */
export const gripOf = (peer: Peer, out: Vector3): Vector3 => out.copy(peer.tip).sub(eyeOf(peer.lean, eye).applyQuaternion(peer.turn))
export const canTake = (peer: Peer): boolean => peer.ready && !peer.held && !peer.carrying && !peer.cut

/** Goes along with the flights, last in the list: all of the sender's kites in their own order, also those not told of this time. */
export const roll = (rig: Rig): number[] => rig.flights.map((f) => f.tag)

/** What a player has out. Returns whether anything has come, gone or changed hands. */
export function receive(rig: Rig, list: readonly unknown[], sender: string, stamp: number, now: number): boolean {
  const { peers } = rig, named = tagsIn(list), all = list[list.length - 1]
  let changed = false
  // Those merely waiting are told of less often, but they are on the roll.
  if (Array.isArray(all) && all.length <= MOST_OWNED) for (const tag of all) named.add(tag)
  for (const peer of peers.values()) if (peer.owner === sender && !named.has(peer.tag)) peer.missing ??= now
  for (const packet of list.slice(0, MOST_OWNED + 1).filter(isPacket)) changed = hear(rig, packet, sender, stamp, now) || changed
  if (Array.isArray(all) && all.length <= MOST_OWNED) for (const peer of peers.values()) {
    const at = peer.owner === sender ? all.indexOf(peer.tag) : -1
    if (at >= 0) { peer.nth = at + 1; peer.of = all.length }
  }
  return changed
}

function hear(rig: Rig, packet: Packet, sender: string, stamp: number, now: number): boolean {
  const { peers } = rig, tag = tagOf(packet), claim = claimOf(packet), own = rig.flights.find((f) => f.tag === tag)
  if (own) {
    if (!beats(claim, { gen: own.gen, by: rig.me })) return false
    if (claim.gen < own.gen + KEEP && inUse(rig, own)) { own.gen = claim.gen + KEEP; return false }
    own.held = false
    own.carrying = false
    if (!removeFlight(rig, own)) return false
  }
  let peer = peers.get(tag)
  if (peer && peer.owner !== sender) {
    if (!beats(claim, peer.claim)) return false
    peer = undefined
  }
  const design = peer?.design
  if (!peer) { peer = new Peer(rig.wind, tag, sender, rig); peers.set(tag, peer) }
  peer.push(packet, stamp, now)
  return peer.design !== design
}

/** Still waiting for whoever comes first, as far as can be told from here. */
const waits = (peer: Peer): boolean => peer.phase === 'ready' && peer.claim.gen === 0
/** Reels closer together than this cannot be told apart. */
const CROWDED = 0.6
/** Beside and behind the first, all to be seen between the boards by whoever arrives. */
const SPOTS = [[0, 0], [-1.05, -1.7], [1.05, -1.9], [0, -3.4], [-2, -3.9], [2, -4.1], [-1, -5.6], [1, -5.8], [0, -7.4]] as const

/**
 * Everybody's reel waits at the same place, and all can see them all: so one steps aside for
 * those that were there before. `at` is where ours is now; null while it may stay.
 */
export function stepAside(rig: Rig, flight: Flight, at: { x: number; y: number; z: number }): { x: number; y: number; z: number } | null {
  const reels = [...rig.peers.values()].filter((p) => p.ready && !p.held).map((p) => ({ at: gripOf(p, new Vector3()), first: rig.fresh > 0 || !waits(p) || p.tag < flight.tag }))
  for (const f of rig.flights) if (f !== flight && f.used && !f.held) reels.push({ at: f.tip, first: true })
  const near = (x: number, z: number, all: boolean) => reels.some((r) => (all || r.first) && Math.hypot(r.at.x - x, r.at.z - z) < CROWDED)
  if (!near(at.x, at.z, false)) return null
  const { x, y, z } = flight.home.position, spot = SPOTS.find(([dx, dz]) => !near(x + dx, z + dz, true))
  return spot ? { x: x + spot[0], y, z: z + spot[1] } : null
}

/** Seconds for which all must agree that there is one too many: word of a change takes a moment. */
const SURE = 2
/** Never been up, or back on its reel with the one who put it out: that is no kite too many. */
const counts = (f: Flight | Peer): boolean => (f instanceof Flight ? f.session.phase !== 'ready' || f.gen > 0 : f.ready && !waits(f))
const inHand = (rig: Rig, f: Flight | Peer): boolean => (f instanceof Flight ? inUse(rig, f) : f.held || f.carrying)

/** Of ours to look after, those that whoever put them out has too many of by now: the oldest that nobody has in hand, and rather one on the ground. */
export function surplus(rig: Rig): Flight[] {
  const all = [...rig.flights, ...rig.peers.values()].filter(counts)
  const rank = (f: Flight | Peer) => (inHand(rig, f) ? 2 : (f instanceof Flight ? f.session.phase : f.phase) === 'flying' ? 1 : 0)
  return rig.flights.filter((f) => {
    if (!counts(f) || inHand(rig, f)) return false
    const before = all.filter((o) => o !== f && o.maker === f.maker && (rank(o) - rank(f) || o.born - f.born || o.tag - f.tag) > 0)
    return before.length >= MOST_FLIGHTS
  })
}

/** Which of the kites the player has put out is to make room for another: one nobody has in hand, rather one that is not up, and the oldest of those. Null while all are in use. */
export function oldest(rig: Rig): Flight | Peer | null {
  const up = (f: Flight | Peer) => ((f instanceof Flight ? f.session.phase : f.phase) === 'flying' ? 1 : 0)
  return [...rig.flights, ...rig.peers.values()].filter((f) => f.maker === rig.maker && !inHand(rig, f)).sort((a, b) => up(a) - up(b) || a.born - b.born || a.tag - b.tag)[0] ?? null
}
/** One more kite, in place of the oldest if there are as many as there may be. Whoever has that one is asked to put it away. */
export function setOut(rig: Rig, design: KiteDesign, now: number): boolean {
  if (addFlight(rig, design)) return true
  const old = oldest(rig)
  if (!old) return false
  if (old instanceof Flight) {
    const only = rig.flights.length === 1
    removeFlight(rig, old)
    // There is always one left, and that is to be the new one then.
    if (only) { setKite(rig.flights[0]!, design); rig.refresh(); return true }
    return addFlight(rig, design) !== null
  }
  rig.want = { design, tag: old.tag, until: now + WAITS, asked: false }
  return true
}
const WAITS = 4
/** Whoever put a kite out wants it put away; not out of anybody's hand. */
export function putAway(rig: Rig, tag: unknown, maker: number): boolean {
  const flight = rig.flights.find((f) => f.tag === tag)
  return flight !== undefined && flight.maker === maker && removeFlight(rig, flight)
}

/** Puts them away, once it is certain. */
export class Tidier {
  private readonly since = new Map<Flight, number>()
  update(rig: Rig, now: number): void {
    const over = surplus(rig)
    for (const f of this.since.keys()) if (!over.includes(f)) this.since.delete(f)
    for (const f of over) {
      const from = this.since.get(f)
      if (from === undefined) this.since.set(f, now)
      else if (now - from > SURE && removeFlight(rig, f)) this.since.delete(f)
    }
  }
}

/** Somebody has gone, or is not heard of any more: what we had put out comes back to us, and stays up. */
export function leave(rig: Rig, peer: Peer): void {
  const { active, chosen } = rig
  if (peer.maker === rig.maker && peer.ready && !peer.cut && goOn(rig, peer)) {
    if (chosen !== active) activate(rig, chosen)
    activate(rig, active, chosen === active)
  } else rig.peers.delete(peer.tag)
}

/** Forget what has not been heard of. A flight that changes hands is unmentioned for a moment. */
export function tidy(rig: Rig, now: number): boolean {
  let changed = false
  for (const [tag, peer] of rig.peers) {
    if (peer.missing !== null && now - peer.missing > PATIENCE) { rig.peers.delete(tag); changed = true }
    else if (peer.gone(now)) { leave(rig, peer); changed = true }
  }
  return changed
}

/** Go on with a flight whose reel has been left standing, from exactly where it is. */
export function takeOver(rig: Rig, tag: number): Flight | null {
  const peer = rig.peers.get(tag)
  return peer && canTake(peer) ? goOn(rig, peer) : null
}

function goOn(rig: Rig, peer: Peer): Flight | null {
  if (!makeRoom(rig)) return null
  const { tag, maker, born } = peer
  const { tip, render, speed, kap } = peer, at = gripOf(peer, new Vector3()), r = SWAP.setFromQuaternion(peer.turn)
  const flight = addFlight(rig, peer.design, { position: { x: at.x, y: at.y, z: at.z }, rotation: { x: r.x, y: r.y, z: r.z } }, { tag, gen: peer.claim.gen + 1, maker, born })
  if (!flight) return null
  flight.used = true
  flight.tip.copy(tip)
  flight.lean = peer.lean
  if (peer.phase === 'flying' || peer.phase === 'fallen') {
    flight.session.adopt({
      position: { ...render.position }, quaternion: { ...render.quaternion }, velocity: { x: speed.x, y: speed.y, z: speed.z },
      nodes: render.nodes, length: Math.max(peer.out, flight.session.sim.line.minLength),
    })
  } else { flight.session.moveHand(tip); flight.session.reset() }
  flight.render = flight.session.sim.getRenderState()
  flight.kap.set(peer.mode, kap.fov)
  Object.assign(flight.kap, { pan: kap.pan, tilt: kap.tilt })
  rig.peers.delete(tag)
  rig.refresh()
  return flight
}

/** A hand on somebody else's line, told to whoever simulates it; without a place it has let go. */
export interface PullWord { tag: number; hand: string; along: number; at: [number, number, number] | null }
export function isPullWord(v: unknown): v is PullWord {
  const o = v as PullWord | null
  return typeof o === 'object' && o !== null && Number.isInteger(o.tag) && ['left', 'right', 'flat'].includes(o.hand)
    && Number.isFinite(o.along) && o.along > 0 && o.along < 600
    && (o.at === null || (Array.isArray(o.at) && o.at.length === 3 && o.at.every((n) => Number.isFinite(n) && Math.abs(n) < MAX_AWAY)))
}

/** Words come some ten times a second, and may stop without a farewell. */
const SILENCE = 0.9, HANDS = 4, SNATCH = 6
interface Helper { flight: Flight; heard: number; readonly to: Vector3; readonly at: Vector3 }

/** The other players' hands on our lines. */
export class Helpers {
  private readonly all = new Map<string, Helper>()
  private readonly spot = new Vector3()

  hear(rig: Rig, word: PullWord, sender: string, now: number): void {
    const id = `${sender}/${word.hand}`, flight = rig.flights.find((f) => f.tag === word.tag), known = this.all.get(id)
    if (!flight || !word.at || (known && known.flight !== flight)) { this.drop(id); if (!flight || !word.at) return }
    let helper = this.all.get(id)
    if (!helper) {
      if (this.all.size >= HANDS) return
      this.spot.set(...word.at)
      const at = new Vector3()
      flight.session.pointAt(Math.min(word.along, flight.out), at)
      if (at.distanceTo(this.spot) > SNATCH || !flight.session.pinch(word.along, id)) return
      helper = { flight, heard: now, to: this.spot.clone(), at }
      this.all.set(id, helper)
    }
    helper.heard = now
    helper.to.set(...word.at)
  }

  /** Every frame: glide between the words. */
  update(delta: number, now: number): void {
    for (const [id, h] of this.all) {
      if (now - h.heard > SILENCE || !h.flight.session.isPinching(id)) { this.drop(id); continue }
      h.flight.session.moveGrip(id, h.at.lerp(h.to, 1 - Math.exp(-delta * 14)))
    }
  }

  private drop(id: string): void {
    this.all.get(id)?.flight.session.unpinch(id)
    this.all.delete(id)
  }
}

export interface Touch { peer: Peer; along: number; away: number; readonly at: Vector3; readonly way: Vector3 }
const a = new Vector3(), b = new Vector3(), p = new Vector3(), d = new Vector3()
export const touch = (): Touch => ({ peer: null as unknown as Peer, along: 0, away: Infinity, at: new Vector3(), way: new Vector3() })
/** Goes along the others' lines in small steps; `score` says how good a place is, the smaller the better. */
export function nearestLine(rig: Rig, score: (at: Vector3) => number, out: Touch, reach: Vector3, arm: number): boolean {
  let best = Infinity
  for (const peer of rig.peers.values()) {
    if (!peer.ready || peer.cut || (peer.phase !== 'flying' && peer.phase !== 'fallen')) continue
    const { nodes } = peer.render, count = nodes.length / 3 - 1, from = peer.out - peer.flying, length = peer.flying / count
    for (let i = 0; i < count; i += 1) {
      a.fromArray(nodes, i * 3); b.fromArray(nodes, i * 3 + 3)
      // Far pieces need no closer look.
      if (Math.min(a.distanceTo(reach), b.distanceTo(reach)) > arm + a.distanceTo(b)) continue
      const steps = Math.min(40, Math.max(1, Math.ceil(a.distanceTo(b) / 0.06)))
      for (let k = 0; k <= steps; k += 1) {
        p.lerpVectors(a, b, k / steps)
        const along = from + length * (i + k / steps)
        if (along < 0.4 || p.distanceTo(reach) > arm) continue
        const s = score(p)
        if (s < best) { best = s; out.peer = peer; out.along = along; out.at.copy(p); out.way.copy(d.subVectors(b, a)).normalize() }
      }
    }
  }
  out.away = best
  return best < Infinity
}
