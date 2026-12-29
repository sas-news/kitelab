import { buildKite, CAMERA_MOUNTS, GAP_RANGE, LINE_WEIGHTS, LONGEST_WORD, SIZE_RANGE, TAIL_RANGE, TAIL_STYLES, TRAIN_RANGE, usualDesign, type FlightPhase, type KiteDesign, type RenderState, type WindField } from '@kitelab/kpe'
import { Object3D, Quaternion, Vector3 } from 'three'
import { AIM_MODES, type AimMode, Kap, wrap } from './kap'
import { KITE_ORDER, PAINTS } from './kites'
import { type Flight, type FlightView, type Pull, VR_LEAN } from './rig'
import type { Knot } from './tangles'

/** One player's flight, as sent to the others: plain numbers, small enough to send often. */
export type Packet = readonly number[]

const VERSION = 10
const FIELDS = 61
const TAG = 33
/** How often it has changed hands and who has it now; what it is doing; and how the reel is turned. */
const GEN = 44, BY = 45, PHASE = 46, TURN = 47
/** Who put it out, and when. */
const MAKER = 51, BORN = 52, GAP = 53, PAINT = 54, WORD = 55
const PHASES: readonly FlightPhase[] = ['ready', 'carried', 'flying', 'fallen', 'lost', 'returning']
/** Three points of the line between hand and kite; whose line it is reckoned against, and the turn. */
const QUARTERS = [25, 36, 39] as const, OTHER = 42, ROUND = 43
const HELD = 1, CUT = 2, LEFT = 4, CARRIED = 8, HUMMER = 16, LIGHTS = 32, CATCHES = 64, STEERED = 128, LEANS = 256, FIGHTS = 512
const NODES = 25
/** Far enough for either place, see places.ts. */
export const MAX_AWAY = 4000
const MOST = 3999
const WHOLE: readonly number[] = [TAG, OTHER, GEN, BY, MAKER, BORN, PAINT, ...Array.from({ length: LONGEST_WORD }, (_, i) => WORD + i)]

/** Letters as numbers, 0 where there is none. */
const spell = (word: string): number[] => { const all = [...word]; return Array.from({ length: LONGEST_WORD }, (_, i) => all[i]?.codePointAt(0) ?? 0) }
const isLetter = (n: number) => n === 0 || (n >= 0x20 && n < 0x20000 && (n < 0x7f || n > 0xa0) && (n < 0xd800 || n > 0xf8ff) && (n < 0x2000 || n > 0x206f))
const readWord = (data: Packet): string => String.fromCodePoint(...data.slice(WORD, WORD + LONGEST_WORD).filter((n) => n > 0))

export function encode(rig: Flight, tangling = true, report: { tag: number; turn: number } | null = null, by = 0, fights = false): number[] {
  const { position: p, quaternion: q } = rig.render
  const { tip, kap, design } = rig, { nodes } = rig.render, last = nodes.length / 3 - 1
  const at = (part: number) => { const j = Math.round(last * part) * 3; return [nodes[j]!, nodes[j + 1]!, nodes[j + 2]!] }
  // Off a snapped line nobody holds the lower end: it is wherever the wind has it.
  const [sx, sy, sz] = rig.cut ? at(0) : rig.start.toArray()
  const kite = KITE_ORDER.indexOf(rig.design.shape)
  const flags = (rig.held ? HELD : 0) | (rig.cut ? CUT : 0) | (rig.hand === 'left' ? LEFT : 0) | (rig.carrying ? CARRIED : 0)
    | (rig.design.hummer ? HUMMER : 0) | (rig.design.lights ? LIGHTS : 0)
    | (tangling && rig.session.phase === 'flying' && !rig.cut ? CATCHES : 0) | (kap.steering ? STEERED : 0) | (rig.lean > 0 ? LEANS : 0) | (fights ? FIGHTS : 0)
  return [
    VERSION, kite, flags, tip.x, tip.y, tip.z, sx!, sy!, sz!, p.x, p.y, p.z, q.x, q.y, q.z, q.w,
    rig.flying, rig.out, rig.tension, rig.strain, rig.max,
    rig.design.size, rig.design.tail, TAIL_STYLES.indexOf(rig.design.tailStyle), rig.design.color,
    ...at(0.5), design.train, CAMERA_MOUNTS.indexOf(design.camera), kap.pan, kap.tilt, kap.fov, rig.tag, design.line, AIM_MODES.indexOf(kap.goal.mode),
    ...at(0.25), ...at(0.75), report?.tag ?? -1, report?.turn ?? 0,
    rig.gen, by, PHASES.indexOf(rig.session.phase), ...rig.turn.toArray(), rig.maker, rig.born, design.gap, design.paint, ...spell(design.word),
    // A line about to snap pulls beyond all bounds, and must not make the whole flight unbelievable.
  ].map((v, i) => Math.round((WHOLE.includes(i) ? v : Math.max(-MOST, Math.min(MOST, v))) * 1000) / 1000)
}

const between = (v: number, [low, high]: readonly [number, number]) => v >= low && v <= high

/** Anything can arrive over a network; draw only what could be a flight. */
export function isPacket(data: unknown): data is Packet {
  return Array.isArray(data) && data.length === FIELDS && data[0] === VERSION
    && data.every((v) => typeof v === 'number' && Number.isFinite(v))
    && data.every((v, i) => WHOLE.includes(i) ? Number.isInteger(v) : Math.abs(v) < MAX_AWAY)
    && Number.isInteger(data[1]) && data[1] >= 0 && data[1] < KITE_ORDER.length
    && between(data[21], SIZE_RANGE) && between(data[22], TAIL_RANGE)
    && Number.isInteger(data[23]) && between(data[23], [0, TAIL_STYLES.length - 1])
    && Number.isInteger(data[24]) && between(data[24], [0, PAINTS.length - 1])
    && Number.isInteger(data[28]) && between(data[28], TRAIN_RANGE) && between(data[GAP], GAP_RANGE)
    && data[PAINT] >= 0 && data.slice(WORD, WORD + LONGEST_WORD).every(isLetter)
    && Number.isInteger(data[29]) && between(data[29], [0, CAMERA_MOUNTS.length - 1])
    && between(data[32], [1, 120])
    && Number.isInteger(data[34]) && between(data[34], [0, LINE_WEIGHTS.length - 1])
    && Number.isInteger(data[35]) && between(data[35], [0, AIM_MODES.length - 1])
    && PHASES[data[PHASE]] !== undefined && Math.hypot(data[47], data[48], data[49], data[50]) > 0.5
    && Math.hypot(data[12], data[13], data[14], data[15]) > 0.5
}

export const tagOf = (packet: Packet): number => packet[TAG]!
/** Of a list as received, whatever it says besides: the flights its sender still has. */
export const tagsIn = (list: readonly unknown[]): Set<unknown> => new Set(list.map((p) => (Array.isArray(p) ? p[TAG] : undefined)))
export interface Claim { gen: number; by: number }
export const claimOf = (packet: Packet): Claim => ({ gen: packet[GEN]!, by: packet[BY]! })
/** Two may reach for a reel at the same moment: everybody settles for the same one of them. */
export const beats = (a: Claim, b: Claim): boolean => a.gen > b.gen || (a.gen === b.gen && a.by > b.by)
/** Whoever is asked for a reel still in use keeps it, by a claim that nobody comes near by reaching for it. */
export const KEEP = 100

/** Sends per second: fewer when the sky is crowded, so that the total stays bounded. */
export const sendRate = (others: number): number => Math.min(10, Math.max(3, 40 / Math.max(1, others)))

/** Drawn this far behind the newest packet, so there is always one on either side. */
const DELAY = 0.22
/** Nobody flies that far between two packets: they have gone through the gate, or put their things back. */
const LEAP = 40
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
  /** The line has just gone, for the sound of it. */
  snapped = false
  held = false
  phase: FlightPhase = 'ready'
  claim: Claim = { gen: 0, by: 0 }
  maker = 0
  born = 0
  readonly turn = new Quaternion()
  /** Since when its owner has not mentioned it. */
  missing: number | null = null
  /** Its number among its owner's kites, as they count them themselves, and how many they have. */
  nth = 1
  of = 1
  /** Our own hand on its line, as far as it is the one the kite pulls on: drawn at once, not when the answer comes. */
  pull: Pull | null = null
  carrying = false
  hand: 'left' | 'right' = 'right'
  lean = 0
  readonly spool = 0
  readonly slackLines = null
  readonly kap = new Kap()
  /** What this camera does by itself. */
  mode: AimMode = 'follow'
  /** Its line is up and can be caught in ours. */
  catches = false
  /** Whoever has it takes part in kite fighting. */
  fights = false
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
    this.missing = null
    this.claim = claimOf(data)
    this.maker = data[MAKER]!
    this.born = data[BORN]!
    const skew = now - stamp
    // Forget an old best slowly, in case one of the clocks is corrected.
    this.skew = skew < this.skew || skew - this.skew > 2 ? skew : this.skew + 0.002
    const last = this.packets[this.packets.length - 1]
    if (last && stamp <= last.at) return
    this.packets.push({ at: stamp, data })
    if (data[OTHER]! >= 0) this.said = { tag: data[OTHER]!, turn: data[ROUND]! }
    if (this.packets.length > 20) this.packets.shift()
    const next: KiteDesign = {
      shape: KITE_ORDER[data[1]!]!, size: data[21]!, tail: data[22]!, tailStyle: TAIL_STYLES[data[23]!]!, color: data[24]!, paint: data[PAINT]!, word: readWord(data),
      hummer: (data[2]! & HUMMER) !== 0, lights: (data[2]! & LIGHTS) !== 0,
      train: data[28]!, gap: data[GAP]!, camera: CAMERA_MOUNTS[data[29]!]!, line: data[34]!,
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
    const leaps = Math.hypot(to.data[3]! - from.data[3]!, to.data[5]! - from.data[5]!) > LEAP
    const t = to === from ? 0 : leaps ? Number(at >= to.at) : Math.min(1.5, Math.max(0, (at - from.at) / (to.at - from.at)))
    const mix = (i: number) => from.data[i]! + (to.data[i]! - from.data[i]!) * t
    const flags = to.data[2]!
    this.time = now
    this.held = (flags & HELD) !== 0
    const cut = (flags & CUT) !== 0
    if (cut && !this.cut && this.ready) this.snapped = true
    this.cut = cut
    this.phase = PHASES[to.data[PHASE]!]!
    this.lean = flags & LEANS ? VR_LEAN : 0
    this.turn.fromArray(from.data as number[], TURN).normalize().slerp(this.b.fromArray(to.data as number[], TURN).normalize(), Math.min(1, t))
    this.carrying = (flags & CARRIED) !== 0
    this.catches = (flags & CATCHES) !== 0
    this.steered = (flags & STEERED) !== 0
    this.fights = (flags & FIGHTS) !== 0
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
    this.speed.set(to.data[9]! - from.data[9]!, to.data[10]! - from.data[10]!, to.data[11]! - from.data[11]!).multiplyScalar(to === from || leaps ? 0 : 1 / over)
    if (this.pull && !this.cut) {
      this.start.copy(this.pull.at)
      this.flying = Math.min(this.flying, Math.max(1, this.out - this.pull.along))
    }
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
