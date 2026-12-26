import { buildKite } from '@kitelab/kpe'
import { useFrame } from '@react-three/fiber'
import { useInstanceEvent } from '@xrift/world-components'
import { memo, useMemo, useRef, useState } from 'react'
import { type Group, Vector3 } from 'three'
import { encode, isPacket, Peer, sendRate } from '../net'
import { eyeOf, type Rig } from '../rig'
import { Kite } from './Kite'
import { KapRig } from './KapRig'
import { KiteLine } from './KiteLine'
import { ReelModel } from './ReelModel'

const seconds = () => performance.now() / 1000

/**
 * The other players' kites. Everybody simulates their own and tells the rest where
 * it is, so one slow device or a bad connection never disturbs anybody's flying.
 */
export function Others({ rig }: { rig: Rig }) {
  const { peers } = rig
  const [shown, setShown] = useState<string[]>([])
  const refresh = () => setShown([...peers.keys()])
  const state = useRef({ since: 0, sending: false, checked: 0 })

  const emit = useInstanceEvent<number[]>('kitelab-flight', ({ payload, senderId, timestamp }) => {
    if (!senderId) return
    if (Array.isArray(payload) && payload.length === 0) {
      if (peers.delete(senderId)) refresh()
      return
    }
    if (!isPacket(payload)) return
    let peer = peers.get(senderId)
    const design = peer?.design
    if (!peer) { peer = new Peer(rig.wind, rig); peers.set(senderId, peer) }
    peer.push(payload, timestamp / 1000, seconds())
    if (peer.design !== design) refresh()
  })
  useInstanceEvent('user-left', ({ userId }) => { if (peers.delete(userId)) refresh() })

  useFrame((_, delta) => {
    const s = state.current, now = seconds()
    rig.others = peers.size
    s.since += delta
    // A reel standing unused with its kite waiting is nobody's business.
    const active = rig.held || rig.session.phase !== 'ready'
    if (active && s.since >= 1 / sendRate(peers.size)) {
      s.since = 0
      s.sending = true
      emit(encode(rig))
    } else if (!active && s.sending) {
      s.sending = false
      emit([])
    }
    if (now - s.checked > 1) {
      s.checked = now
      let changed = false
      for (const [id, peer] of peers) if (peer.gone(now)) { peers.delete(id); changed = true }
      if (changed) refresh()
    }
  })

  return shown.map((id) => {
    const peer = peers.get(id)
    return peer ? <Other key={id} rig={rig} peer={peer} design={peer.design} /> : null
  })
}

const Other = memo(function Other({ rig, peer, design }: { rig: Rig; peer: Peer; design: Peer['design'] }) {
  const all = useRef<Group>(null)
  const reel = useRef<Group>(null)
  const bridle = useMemo(() => buildKite(design).bridle, [design])
  const eye = useMemo(() => eyeOf(0, new Vector3()), [])
  useFrame(() => {
    const ready = peer.update(seconds(), bridle)
    if (all.current) all.current.visible = ready
    if (!reel.current) return
    // The eye is where they say; the rest of the reel hangs from it, facing down the line.
    const { tip, render: { position: p } } = peer
    reel.current.rotation.y = Math.atan2(tip.x - p.x, tip.z - p.z)
    reel.current.position.copy(eye).applyEuler(reel.current.rotation).negate().add(tip)
    // Everybody's reel starts out on the same spot: one is enough to look at.
    reel.current.visible = peer.held || tip.distanceTo(rig.tip) > 0.3
  })
  return (
    <group ref={all} visible={false}>
      <group ref={reel}>
        <ReelModel view={peer} />
      </group>
      <Kite view={peer} design={design} />
      <KiteLine view={peer} />
      <KapRig view={peer} design={design} />
    </group>
  )
})
