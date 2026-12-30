import { useFrame } from '@react-three/fiber'
import { useInstanceEvent } from '@xrift/world-components'
import { memo, useRef } from 'react'
import type { Group } from 'three'
import { encode, type Peer, sendRate } from '../net'
import { addFlight, canAdd, Flight, markOf, MOST_FLIGHTS, removeFlight, type Rig } from '../rig'
import { placeAt } from '../places'
import { reportOf } from '../tangles'
import { Helpers, isPullWord, leave, oldest, type PullWord, putAway, receive, roll, Tidier, tidy } from '../together'
import { Kite } from './Kite'
import { KapRig } from './KapRig'
import { InPlace } from './InPlace'
import { KiteLine } from './KiteLine'

const seconds = () => performance.now() / 1000
/** Times a second a hand on somebody else's line is reported. */
const PULL_RATE = 12
/** Seconds between words about reels that only wait. */
const IDLE = 1

/**
 * The other players' kites. Everybody simulates their own and tells the rest where
 * they are, so one slow device or a bad connection never disturbs anybody's flying.
 * How a reel passes from one to another is in `together.ts`; the reels themselves are
 * drawn by `Reel`, whoever they belong to.
 */
export function Others({ rig }: { rig: Rig }) {
  const { peers } = rig
  const state = useRef({ since: 0, idle: 0, checked: 0, pulled: 0, tags: '', hands: new Map<string, number>(), helpers: new Helpers(), tidier: new Tidier() })

  // Always everything the sender has out: what is missing has been put away.
  const emit = useInstanceEvent<number[][]>('kitelab-flights', ({ payload, senderId, timestamp }) => {
    if (senderId && Array.isArray(payload) && receive(rig, payload, senderId, timestamp / 1000, seconds())) rig.refresh()
  })
  const pull = useInstanceEvent<PullWord>('kitelab-pull', ({ payload, senderId }) => {
    if (senderId && isPullWord(payload)) state.current.helpers.hear(rig, payload, senderId, seconds())
  })
  const askBack = useInstanceEvent<number>('kitelab-put-away', ({ payload, senderId }) => { if (senderId) putAway(rig, payload, markOf(senderId)) })
  useInstanceEvent('user-left', ({ userId }) => {
    let changed = false
    for (const peer of [...peers.values()]) if (peer.owner === userId) { leave(rig, peer); changed = true }
    if (changed) rig.refresh()
  })

  useFrame((_, delta) => {
    const s = state.current, now = seconds()
    rig.others = peers.size
    s.since += delta
    s.helpers.update(delta, now)
    s.idle += delta
    rig.fresh = Math.max(0, rig.fresh - Math.min(delta, 0.1))
    // A reel that waits is seen by all as well, or it would come out of nowhere when it is taken; it is told of now and then.
    // Whoever has only just come first finds a free place for theirs.
    const early = rig.fresh > 0 && s.tags === '' && !rig.flights.some((f) => f.used), out = rig.flights.filter((f) => f.used)
    // One that has just changed hands is not kept waiting.
    const tags = early ? '' : rig.flights.map((f) => `${f.tag}/${f.gen}/${f.used}`).join(), all = !early && (s.idle >= IDLE || tags !== s.tags)
    if (all || (out.length > 0 && s.since >= 1 / sendRate(peers.size + Math.max(0, out.length - MOST_FLIGHTS)))) {
      s.since = 0
      if (all) s.idle = 0
      s.tags = tags
      emit([...(all ? rig.flights : out).map((f) => encode(f, rig.tangling, reportOf(rig, f), rig.me)), roll(rig)])
    }

    for (const peer of peers.values()) peer.pull = null
    s.pulled += delta
    const speak = s.pulled >= 1 / PULL_RATE
    if (speak) s.pulled = 0
    for (const [hand, { tag, along, at }] of rig.pulls) {
      const peer = peers.get(tag)
      if (!peer || peer.cut || (peer.phase !== 'flying' && peer.phase !== 'fallen')) { rig.pulls.delete(hand); continue }
      if (!peer.pull || along > peer.pull.along) peer.pull = { tag, along, at }
      if (speak || s.hands.get(hand) !== tag) pull({ tag, hand, along, at: [at.x, at.y, at.z] })
    }
    for (const [hand, tag] of s.hands) if (rig.pulls.get(hand as 'flat')?.tag !== tag) pull({ tag, hand, along: 1, at: null })
    s.hands = new Map([...rig.pulls].map(([hand, { tag }]) => [hand, tag]))

    if (rig.want) {
      const { want } = rig
      if (!want.asked) { want.asked = true; askBack(want.tag) }
      const more = !peers.has(want.tag) && !canAdd(rig) ? oldest(rig) : null
      if (more) { want.tag = more.tag; want.asked = false; if (more instanceof Flight) removeFlight(rig, more) }
      if (canAdd(rig)) { rig.want = null; addFlight(rig, want.design) } else if (now > want.until) rig.want = null
    }
    if (now - s.checked > 0.25) { s.checked = now; s.tidier.update(rig, now); if (tidy(rig, now)) rig.refresh() }
  })

  return [...peers.values()].map((peer) => <InPlace key={`${peer.tag}${peer.owner}`} rig={rig} at={() => placeAt(peer.tip.x)}><Other peer={peer} design={peer.design} /></InPlace>)
}

const Other = memo(function Other({ peer, design }: { peer: Peer; design: Peer['design'] }) {
  const all = useRef<Group>(null)
  useFrame(() => { if (all.current) all.current.visible = peer.ready })
  return (
    <group ref={all} visible={false}>
      <Kite view={peer} design={design} />
      <KiteLine view={peer} line={design.line} />
      <KapRig view={peer} design={design} />
    </group>
  )
})
