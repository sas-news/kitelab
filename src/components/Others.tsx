import { useFrame } from '@react-three/fiber'
import { useInstanceEvent } from '@xrift/world-components'
import { memo, useRef } from 'react'
import type { Group } from 'three'
import { encode, type Peer, sendRate } from '../net'
import type { Rig } from '../rig'
import { reportOf } from '../tangles'
import { Helpers, isPullWord, type PullWord, receive, roll, tidy } from '../together'
import { Kite } from './Kite'
import { KapRig } from './KapRig'
import { KiteLine } from './KiteLine'

const seconds = () => performance.now() / 1000
/** Times a second a hand on somebody else's line is reported. */
const PULL_RATE = 12

/**
 * The other players' kites. Everybody simulates their own and tells the rest where
 * they are, so one slow device or a bad connection never disturbs anybody's flying.
 * How a reel passes from one to another is in `together.ts`; the reels themselves are
 * drawn by `Reel`, whoever they belong to.
 */
export function Others({ rig }: { rig: Rig }) {
  const { peers } = rig
  const state = useRef({ since: 0, sending: false, checked: 0, pulled: 0, tags: '', hands: new Map<string, number>(), helpers: new Helpers() })

  // Always everything the sender has out: what is missing has been put away.
  const emit = useInstanceEvent<number[][]>('kitelab-flights', ({ payload, senderId, timestamp }) => {
    if (senderId && Array.isArray(payload) && receive(rig, payload, senderId, timestamp / 1000, seconds())) rig.refresh()
  })
  const pull = useInstanceEvent<PullWord>('kitelab-pull', ({ payload, senderId }) => {
    if (senderId && isPullWord(payload)) state.current.helpers.hear(rig, payload, senderId, seconds())
  })
  useInstanceEvent('user-left', ({ userId }) => {
    let changed = false
    for (const [tag, peer] of peers) if (peer.owner === userId) { peers.delete(tag); changed = true }
    if (changed) rig.refresh()
  })

  useFrame((_, delta) => {
    const s = state.current, now = seconds()
    rig.others = peers.size
    s.since += delta
    s.helpers.update(delta, now)
    // A reel still at its place is nobody else's business: they have their own there.
    const out = rig.flights.filter((f) => f.used), tags = out.map((f) => `${f.tag}/${f.gen}`).join()
    // One that has just changed hands is not kept waiting.
    if (s.since >= 1 / sendRate(peers.size) || tags !== s.tags) {
      s.since = 0
      s.tags = tags
      if (out.length > 0 || s.sending) emit([...out.map((f) => encode(f, rig.tangling, reportOf(rig, f), rig.me)), roll(rig)])
      s.sending = out.length > 0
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

    if (now - s.checked > 0.25) { s.checked = now; if (tidy(rig, now)) rig.refresh() }
  })

  return [...peers.values()].map((peer) => <Other key={`${peer.tag}${peer.owner}`} peer={peer} design={peer.design} />)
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
