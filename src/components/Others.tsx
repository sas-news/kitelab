import { buildKite } from '@kitelab/kpe'
import { useFrame } from '@react-three/fiber'
import { Interactable, useInstanceEvent } from '@xrift/world-components'
import { memo, useCallback, useMemo, useRef, useState } from 'react'
import { type Group, Vector3 } from 'three'
import { encode, isPacket, Peer, sendRate, tagOf } from '../net'
import { addFlight, eyeOf, hasRoom, inUse, makeRoom, MOST_FLIGHTS, removeFlight, type Rig } from '../rig'
import { reportOf } from '../tangles'
import { Kite } from './Kite'
import { KapRig } from './KapRig'
import { KiteLine } from './KiteLine'
import { ReelModel } from './ReelModel'

const seconds = () => performance.now() / 1000
/** One player asks for a flight that stands unattended, and its owner lets go of it. */
interface HandOver { kind: 'ask' | 'give'; tag: number; to: number }
const isHandOver = (v: unknown): v is HandOver => {
  const o = v as HandOver | null
  return typeof o === 'object' && o !== null && (o.kind === 'ask' || o.kind === 'give') && Number.isInteger(o.tag) && Number.isInteger(o.to)
}

/**
 * The other players' kites. Everybody simulates their own and tells the rest where
 * they are, so one slow device or a bad connection never disturbs anybody's flying.
 * A reel left standing can be taken over: from then on the new holder simulates it.
 */
export function Others({ rig }: { rig: Rig }) {
  const { peers } = rig
  const [shown, setShown] = useState<number[]>([])
  const refresh = useCallback(() => setShown([...peers.keys()]), [peers])
  const state = useRef({ since: 0, sending: false, checked: 0 })
  const drop = (gone: (peer: Peer) => boolean) => {
    let changed = false
    for (const [tag, peer] of peers) if (gone(peer)) { peers.delete(tag); changed = true }
    if (changed) refresh()
  }

  // Always everything the sender has out: what is missing has been put away.
  const emit = useInstanceEvent<number[][]>('kitelab-flights', ({ payload, senderId, timestamp }) => {
    if (!senderId || !Array.isArray(payload)) return
    const packets = payload.slice(0, MOST_FLIGHTS).filter(isPacket), tags = new Set(packets.map(tagOf))
    drop((peer) => peer.owner === senderId && !tags.has(peer.tag))
    for (const packet of packets) {
      const tag = tagOf(packet)
      let peer = peers.get(tag)
      const design = peer?.design
      if (peer && peer.owner !== senderId) peer = undefined
      if (!peer) { peer = new Peer(rig.wind, tag, senderId, rig); peers.set(tag, peer) }
      peer.push(packet, timestamp / 1000, seconds())
      if (peer.design !== design) refresh()
    }
  })
  const pass = useInstanceEvent<HandOver>('kitelab-hand-over', ({ payload }) => {
    if (!isHandOver(payload)) return
    const { kind, tag, to } = payload
    if (kind === 'ask') {
      const flight = rig.flights.find((f) => f.tag === tag)
      if (!flight || flight.cut || inUse(rig, flight)) return
      pass({ kind: 'give', tag, to })
      removeFlight(rig, flight)
    } else if (to === rig.me) {
      const peer = peers.get(tag)
      if (!peer || !makeRoom(rig)) return
      const { tip, render, speed } = peer, turn = reelTurn(peer), at = reelAt(peer, turn, new Vector3())
      const flight = addFlight(rig, peer.design, { position: { x: at.x, y: at.y, z: at.z }, rotation: { x: 0, y: turn, z: 0 } })
      if (!flight) return
      flight.tip.copy(tip)
      flight.session.adopt({
        position: { ...render.position }, quaternion: { ...render.quaternion }, velocity: { x: speed.x, y: speed.y, z: speed.z },
        nodes: render.nodes, length: Math.max(peer.out, flight.session.sim.line.minLength),
      })
      flight.render = flight.session.sim.getRenderState()
      flight.kap.set(peer.mode, peer.kap.fov)
      Object.assign(flight.kap, { pan: peer.kap.pan, tilt: peer.kap.tilt })
      peers.delete(tag)
      refresh()
    }
  })
  useInstanceEvent('user-left', ({ userId }) => drop((peer) => peer.owner === userId))
  const ask = useCallback((tag: number) => {
    const peer = peers.get(tag)
    if (peer && !peer.held && !peer.cut && hasRoom(rig)) pass({ kind: 'ask', tag, to: rig.me })
  }, [pass, peers, rig])

  useFrame((_, delta) => {
    const s = state.current, now = seconds()
    rig.others = peers.size
    s.since += delta
    if (s.since >= 1 / sendRate(peers.size)) {
      s.since = 0
      // A reel standing unused with its kite waiting is nobody's business.
      const out = rig.flights.filter((f) => f.held || f.session.phase !== 'ready')
      if (out.length > 0 || s.sending) emit(out.map((f) => encode(f, rig.tangling, reportOf(rig, f))))
      s.sending = out.length > 0
    }
    if (now - s.checked > 1) { s.checked = now; drop((peer) => peer.gone(now)) }
  })

  return shown.map((tag) => {
    const peer = peers.get(tag)
    return peer ? <Other key={`${tag}${peer.owner}`} rig={rig} peer={peer} design={peer.design} onAsk={ask} /> : null
  })
}

const EYE = eyeOf(0, new Vector3())
const UP = new Vector3(0, 1, 0)
/** Of their reel only the eye is known; the rest hangs from it, facing down the line. */
const reelTurn = ({ tip, render: { position: p } }: Peer) => Math.atan2(tip.x - p.x, tip.z - p.z)
const reelAt = (peer: Peer, turn: number, out: Vector3) => out.copy(EYE).applyAxisAngle(UP, turn).negate().add(peer.tip)

const Other = memo(function Other({ rig, peer, design, onAsk }: { rig: Rig; peer: Peer; design: Peer['design']; onAsk: (tag: number) => void }) {
  const all = useRef<Group>(null)
  const reel = useRef<Group>(null)
  const [idle, setIdle] = useState(false)
  const bridle = useMemo(() => buildKite(design).bridle, [design])
  useFrame(() => {
    const ready = peer.update(seconds(), bridle)
    if (all.current) all.current.visible = ready
    if (!reel.current) return
    const turn = reelTurn(peer)
    reel.current.rotation.y = turn
    reelAt(peer, turn, reel.current.position)
    const standing = ready && !peer.held && !peer.carrying && !peer.cut
    if (standing !== idle) setIdle(standing)
    // Everybody's reel starts out on the same spot: one is enough to look at.
    reel.current.visible = peer.held || rig.flights.every((f) => peer.tip.distanceTo(f.tip) > 0.3)
  })
  return (
    <group ref={all} visible={false}>
      <group ref={reel}>
        <ReelModel view={peer} />
        <Interactable id={`kitelab-take-${peer.tag}`} onInteract={() => onAsk(peer.tag)} enabled={idle} interactionText="この凧を受け取る">
          <mesh position={[0, 0.05, 0]}>
            <sphereGeometry args={[0.28, 12, 8]} />
            <meshBasicMaterial transparent opacity={0} depthWrite={false} colorWrite={false} />
          </mesh>
        </Interactable>
      </group>
      <Kite view={peer} design={design} />
      <KiteLine view={peer} line={design.line} />
      <KapRig view={peer} design={design} />
    </group>
  )
})
