import { buildKite, CAMERA_MOUNTS, LINE_WEIGHTS, SIZE_RANGE, TAIL_RANGE, TAIL_STYLES, TRAIN_RANGE, usualDesign, type KiteDesign, type RenderState, type WindField } from '@kitelab/kpe'
import { Object3D, Quaternion, Vector3 } from 'three'
import { AIM_MODES, type AimMode, Kap, wrap } from './kap'
import { KITE_ORDER, PAINTS } from './kites'
import type { Flight, FlightView } from './rig'
import type { Knot } from './tangles'

/** One player's flight, as sent to the others: plain numbers, small enough to send often. */
export type Packet = readonly number[]

const VERSION = 5
const FIELDS = 44
const TAG = 33
/** Three points of the line between hand and kite; whose line it is reckoned against, and the turn. */
const QUARTERS = [25, 36, 39] as const, OTHER = 42, ROUND = 43
const HELD = 1, CUT = 2, LEFT = 4, CARRIED = 8, HUMMER = 16, LIGHTS = 32, CATCHES = 64, STEERED = 128
const NODES = 25
const MAX_AWAY = 600

export function encode(rig: Flight, tangling = true, report: { tag: number; turn: number } | null = null): number[] {
  const { position: p, quaternion: q } = rig.render
  const { tip, start, kap, design } = rig, { nodes } = rig.render, last = nodes.length / 3 - 1
  const at = (part: number) => { const j = Math.round(last * part) * 3; return [nodes[j]!, nodes[j + 1]!, nodes[j + 2]!] }
  const kite = KITE_ORDER.indexOf(rig.design.shape)
  const flags = (rig.held ? HELD : 0) | (rig.cut ? CUT : 0) | (rig.hand === 'left' ? LEFT : 0) | (rig.carrying ? CARRIED : 0)
    | (rig.design.hummer ? HUMMER : 0) | (rig.design.lights ? LIGHTS : 0)
    | (tangling && rig.session.phase === 'flying' && !rig.cut ? CATCHES : 0) | (kap.steering ? STEERED : 0)
  return [
    VERSION, kite, flags, tip.x, tip.y, tip.z, start.x, start.y, start.z, p.x, p.y, p.z, q.x, q.y, q.z, q.w,
    rig.flying, rig.out, rig.tension, rig.strain, rig.max,
    rig.design.size, rig.design.tail, TAIL_STYLES.indexOf(rig.design.tailStyle), rig.design.color,
    ...at(0.5), design.train, CAMERA_MOUNTS.indexOf(design.camera), kap.pan, kap.tilt, kap.fov, rig.tag, design.line, AIM_MODES.indexOf(kap.goal.mode),
    ...at(0.25), ...at(0.75), report?.tag ?? -1, report?.turn ?? 0,
  ].map((v) => Math.round(v * 1000) / 1000)
}

const between = (v: number, [low, high]: readonly [number, number]) => v >= low && v <= high

/** Anything can arrive over a network; draw only what could be a flight. */
export function isPacket(data: unknown): data is Packet {
  return Array.isArray(data) && data.length === FIELDS && data[0] === VERSION
    && data.every((v) => typeof v === 'number' && Number.isFinite(v))
    && data.every((v, i) => i === TAG || i === OTHER ? Number.isInteger(v) : Math.abs(v) < MAX_AWAY)
    && Number.isInteger(data[1]) && data[1] >= 0 && data[1] < KITE_ORDER.length
    && between(data[21], SIZE_RANGE) && between(data[22], TAIL_RANGE)
    && Number.isInteger(data[23]) && between(data[23], [0, TAIL_STYLES.length - 1])
    && Number.isInteger(data[24]) && between(data[24], [0, PAINTS.length - 1])
    && Number.isInteger(data[28]) && between(data[28], TRAIN_RANGE)
    && Number.isInteger(data[29]) && between(data[29], [0, CAMERA_MOUNTS.length - 1])
    && between(data[32], [1, 120])
    && Number.isInteger(data[34]) && between(data[34], [0, LINE_WEIGHTS.length - 1])
    && Number.isInteger(data[35]) && between(data[35], [0, AIM_MODES.length - 1])
    && Math.hypot(data[12], data[13], data[14], data[15]) > 0.5
}

export const tagOf = (packet: Packet): number => packet[TAG]!

/** Sends per second: fewer when the sky is crowded, so that the total stays bounded. */
export const sendRate = (others: number): number => Math.min(10, Math.max(3, 40 / Math.max(1, others)))

/** Drawn this far behind the newest packet, so there is always one on either side. */
const DELAY = 0.22
const FORGET = 4

/** Somebody else's kite, smoothed from packets. */
export class Peer implements FlightView {
  readonly tip = new Vector3()
  readonly start = new Vector3()
  readonly render: RenderState = {
    position: { x: 0, y: 0, z: 0 }, quaternion: { x: 0, y: 0, z: 0, w: 1 }, nodes: new Float32Array(NODES * 3),
  }
  time = 0
  flying = 12
  out = 12
  max = 120
  tension = 0
  strain = 0
  cut = false
  held = false
  carrying = false
  hand: 'left' | 'right' = 'right'
  readonly lean = 0
  readonly spool = 0
  readonly slackLines = null
  readonly kap = new Kap()
  /** What this camera does by itself. */
  mode: AimMode = 'follow'
  /** Its line is up and can be caught in ours. */
  catches = false
  /** Somebody is steering its camera. */
  steered = false
  /** The last word on how far its line is round one of ours. */
  said: { tag: number; turn: number } | null = null
  private readonly bends = QUARTERS.map(() => new Vector3())
  /** Of the kite, metres per second. */
  readonly speed = new Vector3()
  /** A new object only when the kite is a different one. */
  design: KiteDesign = usualDesign('diamond')
  private bridle = buildKite(this.design).bridle
  /** There is something to draw. */
  ready = false
  readonly knots: Knot[] = []
  private readonly packets: { at: number; data: Packet }[] = []
  private readonly a = new Quaternion()
  private readonly b = new Quaternion()
  private heard = -Infinity
  /** Smallest seen difference between our clock and the sender's stamps. */
  private skew = Infinity

  /** `tag` names the flight, `owner` is whoever simulates it. */
  constructor(readonly wind: WindField, readonly tag: number, readonly owner: string, private readonly parent: { readonly root: Object3D | null }) {}

  get root(): Object3D | null { return this.parent.root }

  /** `stamp` is the sender's time and `now` ours, both in seconds. */
  push(data: Packet, stamp: number, now: number): void {
    this.heard = now
    const skew = now - stamp
    // Forget an old best slowly, in case one of the clocks is corrected.
    this.skew = skew < this.skew || skew - this.skew > 2 ? skew : this.skew + 0.002
    const last = this.packets[this.packets.length - 1]
    if (last && stamp <= last.at) return
    this.packets.push({ at: stamp, data })
    if (data[OTHER]! >= 0) this.said = { tag: data[OTHER]!, turn: data[ROUND]! }
    if (this.packets.length > 20) this.packets.shift()
    const next: KiteDesign = {
      shape: KITE_ORDER[data[1]!]!, size: data[21]!, tail: data[22]!, tailStyle: TAIL_STYLES[data[23]!]!, color: data[24]!,
      hummer: (data[2]! & HUMMER) !== 0, lights: (data[2]! & LIGHTS) !== 0,
      train: data[28]!, camera: CAMERA_MOUNTS[data[29]!]!, line: data[34]!,
    }
    if (JSON.stringify(next) !== JSON.stringify(this.design)) { this.design = next; this.bridle = buildKite(next).bridle }
  }

  gone(now: number): boolean {
    return now - this.heard > FORGET
  }

  update(now: number): boolean {
    const { packets } = this
    if (packets.length === 0) return false
    const at = now - this.skew - DELAY
    while (packets.length > 2 && packets[1]!.at <= at) packets.shift()
    const from = packets[0]!, to = packets[1] ?? from
    const t = to === from ? 0 : Math.min(1.5, Math.max(0, (at - from.at) / (to.at - from.at)))
    const mix = (i: number) => from.data[i]! + (to.data[i]! - from.data[i]!) * t
    const flags = to.data[2]!
    this.time = now
    this.held = (flags & HELD) !== 0
    this.cut = (flags & CUT) !== 0
    this.carrying = (flags & CARRIED) !== 0
    this.catches = (flags & CATCHES) !== 0
    this.steered = (flags & STEERED) !== 0
    this.hand = flags & LEFT ? 'left' : 'right'
    this.tip.set(mix(3), mix(4), mix(5))
    this.start.set(mix(6), mix(7), mix(8))
    const { position: p, quaternion: q } = this.render
    p.x = mix(9); p.y = Math.max(0, mix(10)); p.z = mix(11)
    this.a.fromArray(from.data as number[], 12).normalize()
    this.b.fromArray(to.data as number[], 12).normalize()
    this.a.slerp(this.b, Math.min(1, t))
    q.x = this.a.x; q.y = this.a.y; q.z = this.a.z; q.w = this.a.w
    this.flying = mix(16); this.out = mix(17); this.tension = mix(18); this.strain = mix(19); this.max = mix(20)
    QUARTERS.forEach((i, k) => this.bends[k]!.set(mix(i), mix(i + 1), mix(i + 2)))
    this.kap.pan = from.data[30]! + wrap(to.data[30]! - from.data[30]!) * Math.min(1, t)
    this.kap.tilt = mix(31)
    this.kap.fov = Math.max(1, mix(32))
    this.mode = AIM_MODES[to.data[35]!]!
    const over = Math.max(0.05, to.at - from.at)
    this.speed.set(to.data[9]! - from.data[9]!, to.data[10]! - from.data[10]!, to.data[11]! - from.data[11]!).multiplyScalar(to === from ? 0 : 1 / over)
    this.layLine(this.bridle)
    return (this.ready = true)
  }

  /** Of the line itself three points are sent: bend it through them, sharply enough to show where it is caught. */
  private layLine(bridle: { x: number; y: number; z: number }): void {
    const [half, low, high] = this.bends as [Vector3, Vector3, Vector3], { nodes, position: p } = this.render
    const s = this.start
    const end = s.clone().set(bridle.x, bridle.y, bridle.z).applyQuaternion(this.a)
    end.x += p.x; end.y += p.y; end.z += p.z
    const points = [s, low, half, high, end]
    for (let i = 0; i < NODES; i += 1) {
      const u = i / (NODES - 1) * 4, j = Math.min(3, Math.floor(u)), t = u - j
      for (let k = 0; k < 3; k += 1) {
        const p1 = points[j]!.getComponent(k), p2 = points[j + 1]!.getComponent(k)
        const p0 = j > 0 ? points[j - 1]!.getComponent(k) : 2 * p1 - p2, p3 = j < 3 ? points[j + 2]!.getComponent(k) : 2 * p2 - p1
        const v = p1 + 0.5 * t * (p2 - p0 + t * (2 * p0 - 5 * p1 + 4 * p2 - p3 + t * (3 * (p1 - p2) + p3 - p0)))
        nodes[i * 3 + k] = k === 1 ? Math.max(0.02, v) : v
      }
    }
  }
}
