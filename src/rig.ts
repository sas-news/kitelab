import { Kap } from './kap'
import type { Peer } from './net'
import { OffHand } from './offhand'
import { Hands, type Side } from './platform/hands'
import { type Snag, type Tangle, buildKite, lineFor, type CameraMount, usualDesign, type KiteDesign, FlightSession, SKIES, Weather, type KiteId, type Sky, type RenderState, type SkyId, type WindField } from '@kitelab/kpe'
import { EDGE, heightAt, type Land } from './land'
import { type Place, placeAt, PLACES, rampart, buildings } from './places'
import type { Knot } from './tangles'
import { riseAt } from './town/country'
import { Euler, type Object3D, Vector3, Quaternion, type WebGLRenderTarget } from 'three'
import { REEL_HEIGHT, WIND_LEVELS } from './constants'

/**
 * The reel's origin is the middle of its grip, because that is the point XRift puts in
 * the palm. Fork, spool and eye make up the head, GRIP above it.
 */
const GRIP = 0.075
/** Eye of the reel, from the head: where the line leaves it. */
export const REEL_TIP = new Vector3(0, 0.105, -0.095)
export const AXLE = 0.075
export const CRANK_ARM = 0.055
export const CRANK_OUT = 0.098
/** Geared down: at its true speed the drawn spool would strobe. */
export const LINE_PER_RADIAN = 0.25
/**
 * XRift points a held object where the controller points, 45° below the way a fist
 * holds a stick. Leaning the grip back by as much lays it along the fingers.
 */
export const VR_LEAN = Math.PI / 4
export const headOffset = (lean: number, out: Vector3): Vector3 => out.set(0, Math.cos(lean) * GRIP, -Math.sin(lean) * GRIP)
export const eyeOf = (lean: number, out: Vector3): Vector3 => headOffset(lean, out).add(REEL_TIP)

/** What it takes to draw somebody's flight: one's own, or another player's. */
export interface FlightView {
  readonly wind: WindField
  readonly carrying: boolean
  readonly root: Object3D | null
  /** The reel's eye, and where the flying part of the line starts (the other hand may have hold of it). */
  readonly tip: Vector3
  readonly start: Vector3
  readonly render: RenderState
  readonly time: number
  /** Line beyond `start`, line off the spool, and line there is, metres. */
  readonly flying: number
  readonly out: number
  readonly max: number
  readonly tension: number
  readonly strain: number
  readonly cut: boolean
  /** Slack lengths behind the hands, reel first; null when only their ends are known. */
  readonly slackLines: readonly Float32Array[] | null
  /** Hand holding the reel; the crank is on the other side. */
  readonly hand: Side
  readonly lean: number
  /** Spool angle at zero line out. */
  readonly spool: number
  /** The camera on the line, if the design has one. */
  readonly kap: Kap
  readonly design: KiteDesign
  /** Where the line is wound together with others, for drawing. */
  readonly knots: readonly Knot[]
}

export interface Pull { tag: number; along: number; readonly at: Vector3 }

/** The part of the weather all players share. */
export interface SharedSky { sky: SkyId; custom: boolean; goal: Rig['goal'] }

/**
 * How many sets of reel, line and kite one player can have out in the world, whoever has them
 * at the moment: a kite stays that of the player who put it out, however often it is passed on.
 */
export const MOST_FLIGHTS = 3
/**
 * And how many one can look after, with those taken over from others. Nobody should ever come to this, and even then the next one can be taken.
 */
export const MOST_OWNED = 24
/** Where each of them waits: the first in front of the player, the others beside the boards. */
export const HOMES: readonly Vector3[] = [new Vector3(0, REEL_HEIGHT, 0), new Vector3(-4.4, REEL_HEIGHT, -1.6), new Vector3(4.4, REEL_HEIGHT, -1.6),
  // Those taken over, when they are put back: on both sides, with the way to the photographs free.
  ...Array.from({ length: MOST_OWNED - MOST_FLIGHTS }, (_, i) => {
    const row = Math.floor(i / 2)
    return new Vector3((i % 2 ? 1 : -1) * (7.2 + 1.6 * Math.floor(row / 5)), REEL_HEIGHT, 0.6 + (row % 5) * 1.6)
  })]

/** Where a reel is put: the middle of its grip, and its turn about each axis. */
export interface ReelPlace { position: { x: number; y: number; z: number }; rotation: { x: number; y: number; z: number } }

/** What stays with a flight when it changes hands: its name, how often it has done so, who put it out and when (seconds). */
export interface Origin { tag: number; gen: number; maker: number; born: number }

/** One reel with its line and kite, simulated here. */
export class Flight implements FlightView {
  readonly session: FlightSession
  readonly tip = new Vector3()
  readonly start: Vector3
  /** Where the tip was in the last frame. */
  readonly last = new Vector3()
  /** Names this flight to the other players. */
  readonly tag: number
  /** How often it has changed hands, so that all agree on who has it last. */
  gen: number
  /** Taken up since it was last at its place. Until then it waits there, and makes room for others. */
  used = false
  /** Of the reel, in root space. */
  readonly turn = new Quaternion()
  readonly kap = new Kap()
  /** Where its line is caught in others, how far round (0 when free), and how many reports of it have gone out. */
  readonly snags: Snag[] = []
  readonly knots: Knot[] = []
  knot = 0
  /** How far its line has been sawn through in a fight, 1 is all the way. */
  wear = 0
  told = 0
  render: RenderState
  /** Reel as the platform poses it (pole, VR hand, or a third-person avatar's hand). */
  reel: Object3D | null = null
  held = false
  hand: Side = 'right'
  lean = 0
  spool = 0
  /** Its lights have come on by themselves, and go out by themselves; or the player has taken them off, and they stay off. */
  lights: 'auto' | 'off' | null = null
  /** The kite itself is in the player's hand. */
  carrying = false
  /** Where the reel was last drawn on a flat screen, so that it stays there when let go. */
  hudPose: { position: Vector3; quaternion: Quaternion } | null = null
  readonly home: ReelPlace
  /** Who put it out, and when. */
  maker: number
  readonly born: number
  /** Where its reel turns up first. */
  readonly place: ReelPlace

  constructor(readonly wind: Weather, private readonly parent: { readonly root: Object3D | null; readonly place: Place; readonly maker: number }, public slot: number, public design: KiteDesign, place?: ReelPlace, from?: Origin) {
    this.tag = from?.tag ?? Math.floor(Math.random() * 1e6)
    this.gen = from?.gen ?? 0
    this.maker = from?.maker ?? parent.maker
    this.born = from?.born ?? Math.round(Date.now() / 1000)
    const { x, y, z } = HOMES[slot]!
    this.home = { position: { x: x + parent.place.x, y, z }, rotation: { x: 0, y: 0, z: 0 } }
    this.place = place ?? this.home
    const { position: p, rotation: r } = this.place
    this.turn.setFromEuler(new Euler(r.x, r.y, r.z))
    eyeOf(0, this.tip).applyQuaternion(this.turn).add(p as Vector3)
    this.start = this.tip.clone()
    this.last.copy(this.tip)
    this.session = new FlightSession(wind, this.tip)
    this.session.changeKite(buildKite(design))
    this.render = this.session.sim.getRenderState()
  }

  /** To where the reel is now, from where it was in the last frame. */
  bring(): void {
    const { session, tip, last } = this, { sim, phase } = session, x = tip.x - last.x, y = tip.y - last.y, z = tip.z - last.z
    if (phase !== 'flying' && phase !== 'fallen') { session.moveHand(tip); if (phase !== 'carried') session.reset(); return }
    const { position: p, quaternion, nodes } = sim.getRenderState()
    session.adopt({
      position: { x: p.x + x, y: p.y + y, z: p.z + z }, quaternion: { ...quaternion }, velocity: { ...sim.velocity },
      nodes: Array.from(nodes, (v, i) => v + [x, y, z][i % 3]!), length: session.lineOut,
    })
  }

  get root(): Object3D | null { return this.parent.root }
  get slackLines() { return this.session.slackLines }
  get time() { return this.session.sim.time }
  get flying() { return this.session.sim.lineLength }
  get out() { return this.session.lineOut }
  get max() { return this.session.sim.line.maxLength }
  get tension() { return this.session.sim.tension }
  get strain() { return this.session.strain }
  get cut() { return this.session.sim.cut }
}

/** What the rig passes on from the flight at hand. */
const OF_FLIGHT = [
  'session', 'tip', 'start', 'tag', 'kap', 'render', 'reel', 'held', 'hand', 'lean', 'spool', 'carrying', 'hudPose', 'design', 'knots',
  'slackLines', 'time', 'flying', 'out', 'max', 'tension', 'strain', 'cut',
] as const
type OfFlight = Pick<Flight, typeof OF_FLIGHT[number]>

export type ToolKind = 'camera' | 'glasses' | 'wheel'
/** `hand` matters in VR only. */
export interface HeldTool { id: string; kind: ToolKind; hand: Side }

/** Mutable per-frame state shared by the world's components. Never React state. */
export interface Rig extends OfFlight {
  readonly wind: Weather
  /** Every flight of this player. Everything named after a flight's part, like `rig.session`, is that of the active one. */
  readonly flights: Flight[]
  /** The one the player's hands and view are concerned with. */
  readonly active: Flight
  /** The one the boards change: whichever reel was last taken or put out. */
  readonly chosen: Flight
  /** Tells the world that flights have come, gone or changed. */
  refresh: () => void
  /** Group all kite coordinates are relative to. */
  root: Object3D | null
  /** Flat screen, first person: the reel is drawn as a view model instead. */
  viewModel: boolean
  inVR: boolean
  /** Where the player's eyes are, in root space. */
  readonly eye: Vector3
  readonly hands: Hands
  readonly offHands: Readonly<Record<Side, OffHand>>
  /** A hand is at the crank or the line of the standing reel. */
  busy: boolean
  /** On a flat screen: where the hand is that has hold of the line. */
  lineHold: Vector3 | null
  /** Where the player is. */
  place: Place
  /** The land beyond the rim, once it has been loaded. */
  land: Land | null
  /** Somebody else's line in the player's hands: which, how far from its reel, and where the hand is. */
  readonly pulls: Map<Side | 'flat', Pull>
  readonly kite: KiteId
  sky: SkyId
  /** What is in the player's hands besides a reel, the last taken at the end. */
  readonly inHand: HeldTool[]
  /** The kind of the last of them. */
  readonly tool: ToolKind | null
  /** Ids of tools in anybody's hand. */
  readonly toolsHeld: Set<string>
  /** Cameras up or waiting that the player can look through. */
  cameras: number
  /** It is night, and whether the player's kites then get lights. */
  night: boolean
  nightLights: boolean
  /** Which lines are round which, by the tags of both. */
  readonly tangles: Map<string, Tangle>
  /** Whether the player's lines catch in others at all. */
  tangling: boolean
  /** Asks for things to be put back: all of them to where they were, or just the active reel to a place. After a walk through the gate only the reels not in `keep`. */
  recall: { count: number; reel: Vector3 | null; keep: readonly Flight[] | null }
  /** Seconds for which the player has only just come, and does not yet know who else has a reel waiting. */
  fresh: number
  /** Far from the boards, and the way back has never been used. */
  lost: boolean
  /** The others are pointed out for this many seconds more. */
  pointing: number
  /** Or all the time, for whoever has chosen so. */
  pointAlways: boolean
  /** Photographs taken, for the sound of it. */
  shots: number
  /** How high the camera was for the last one. */
  shotFrom: number
  /** What the player has done by now, see deeds.ts. */
  deeds: ReadonlySet<string>
  /** Something to be told, until then (seconds, by `performance.now`). */
  news: { text: string; until: number } | null
  /** What has been done that is not to be seen from the flights. */
  readonly feats: Set<string>
  /** Marks of the pictures the player has painted. */
  readonly painted: Set<number>
  /** Everything can be used without having been earned, see TRIAL. */
  trial: boolean
  /** On a flat screen the pull is to be seen in the picture, and felt where the phone can shake. */
  heft: boolean
  /** Deeds done, for the sound of it. */
  cheers: number
  /** A kite to set out as soon as whoever has one of the player's too many has put it away: that one's tag, and until when to wait. */
  want: { design: KiteDesign; tag: number; until: number; asked: boolean } | null
  /** Others' lines cut by the player's. */
  cuts: number
  /** The last few of them, on rolls that are used again in turn; `mapped` tells those in the better graphics. */
  film: { readonly rolls: readonly WebGLRenderTarget[]; readonly mapped: readonly boolean[]; readonly taken: number } | null
  /** Names this player to the others. */
  readonly me: number
  /** Names them as the one who put a kite out: the same again after they have left and come back. */
  maker: number
  /** The other players' flights, by tag. */
  readonly peers: Map<number, Peer>
  /** Other players' kites, up or waiting. */
  others: number
  /** Tells the other players about a change of sky. */
  publish: ((sky: SharedSky) => void) | null
  /** Counts changes made by others, so that the sign can redraw. */
  revision: number
  /** What the weather eases toward: a sky as it comes, or as adjusted by hand. */
  goal: Sky['weather'] & { speed: number }
  /** The goal has been adjusted by hand. */
  custom: boolean
  /** The player's choice about the line. The sky has no say in it. */
  unbreakable: boolean
  lineScale: number
  /** Button under the crosshair while something is in hand. */
  aimed: Object3D | null
}

/** Beyond where one can walk the hollow rises, and so does the plain some way from the town: a kite that comes down out there lies on its slope. */
export function groundOf(land: Land | null, x: number, z: number): number {
  const place = placeAt(x)
  if (place === PLACES.town) return riseAt(x - place.x, z)
  return land === null || Math.hypot(x, z) < EDGE ? 0 : Math.max(0, heightAt(land, x, z))
}

/** The same everywhere, so that a shared clock is all it takes to share the weather. */
const SEED = 20261

export function createRig(sky: SkyId, speed: number): Rig {
  const wind = new Weather({ speed, seed: SEED, ...SKIES[sky].weather })
  wind.rampart = rampart
  wind.buildings = buildings
  const state = {
    wind, flights: [] as Flight[], active: null as unknown as Flight, chosen: null as unknown as Flight, refresh: () => {}, root: null as Object3D | null,
    viewModel: false, inVR: false, sky, aimed: null, eye: new Vector3(0, 1.6, 1.6), hands: new Hands(), offHands: { left: new OffHand('left'), right: new OffHand('right') }, busy: false, lineHold: null, place: PLACES.field, land: null, pulls: new Map<Side | 'flat', Pull>(),
    get kite() { return this.active.design.shape },
    inHand: [] as HeldTool[], get tool() { return this.inHand[this.inHand.length - 1]?.kind ?? null }, toolsHeld: new Set<string>(), cameras: 0, night: false, nightLights: true, tangles: new Map<string, Tangle>(), tangling: true, recall: { count: 0, reel: null, keep: null }, fresh: ARRIVING, lost: false, pointing: 0, pointAlways: false, shots: 0, shotFrom: 0, deeds: new Set<string>(), news: null as Rig['news'], feats: new Set<string>(), painted: new Set<number>(), trial: false, heft: true, cheers: 0, cuts: 0, want: null, film: null, me: Math.floor(Math.random() * 1e6), maker: Math.floor(Math.random() * 1e6), peers: new Map(),
    others: 0, publish: null, revision: 0,
    goal: { ...SKIES[sky].weather, speed }, custom: false, unbreakable: false, lineScale: 1,
  }
  for (const key of OF_FLIGHT) {
    Object.defineProperty(state, key, {
      enumerable: true,
      get: () => state.active[key],
      set: (value: unknown) => { (state.active as unknown as Record<string, unknown>)[key] = value },
    })
  }
  const rig = state as unknown as Rig
  wind.ground = (x, z) => groundOf(rig.land, x, z)
  addFlight(rig, usualDesign('diamond'))!.session.assist = ASSIST
  setSky(rig, sky)
  return rig
}

/** The flight at hand changes, and with it everything `rig` passes on. */
export function activate(rig: Rig, flight: Flight, chosen = true): void {
  if (rig.active === flight && (!chosen || rig.chosen === flight)) return
  Object.assign(rig, chosen ? { active: flight, chosen: flight } : { active: flight })
  rig.refresh()
}

/** A number to know a player by, from what XRift calls them. */
export const markOf = (id: string): number => [...id].reduce((h, c) => Math.imul(h ^ c.charCodeAt(0), 16777619) >>> 0, 2166136261)
/** Who the player is, once that is known. */
export function introduce(rig: Rig, maker: number): void {
  for (const f of rig.flights) if (f.maker === rig.maker) f.maker = maker
  rig.maker = maker
}

/** Whether the player can put out one more: whoever has their kites now, there are never more than so many. */
export const canAdd = (rig: Rig): boolean =>
  rig.flights.length < MOST_OWNED && [...rig.flights, ...rig.peers.values()].filter((f) => f.maker === rig.maker).length < MOST_FLIGHTS

/** Another reel with a kite, at its own place or where somebody has left it. Null when there are enough. */
export function addFlight(rig: Rig, design: KiteDesign, place?: ReelPlace, from?: Origin): Flight | null {
  const slot = HOMES.findIndex((_, i) => !rig.flights.some((f) => f.slot === i))
  if (slot < 0 || (!from && rig.flights.length > 0 && !canAdd(rig))) return null
  const first = rig.flights[0], flight = new Flight(rig.wind, rig, slot, design, place, from)
  if (first) {
    // One weather for all: they have to agree on the time.
    flight.session.sim.time = first.session.sim.time
    flight.session.sim.line.maxLength = first.session.sim.line.maxLength
    flight.session.assist = first.session.assist
    flight.session.recover = first.session.recover
  }
  makeLong(flight)
  // Taken over from somebody at night: as it was with them.
  if (from && rig.night) flight.lights = design.lights ? 'auto' : 'off'
  rig.flights.push(flight)
  activate(rig, flight)
  return flight
}

/** In somebody's hand in one way or another, so not to be taken away. */
export const inUse = (rig: Rig, flight: Flight): boolean =>
  flight.held || flight.carrying || (rig.active === flight && (rig.busy || rig.lineHold !== null))

/** Take a flight away; there is always one left to fly. */
export function removeFlight(rig: Rig, flight: Flight): boolean {
  const i = rig.flights.indexOf(flight)
  if (i < 0 || inUse(rig, flight)) return false
  rig.flights.splice(i, 1)
  const left = rig.flights[0]
  if (!left) {
    const next = addFlight(rig, usualDesign('diamond'))!
    next.session.sim.time = flight.session.sim.time
    next.session.sim.line.maxLength = flight.session.sim.line.maxLength
    next.session.assist = flight.session.assist
    next.session.recover = flight.session.recover
  } else {
    if (rig.active === flight) activate(rig, left, false)
    if (rig.chosen === flight) activate(rig, left)
  }
  rig.refresh()
  return true
}

/** The first to go when there are far too many: one never flown, then one on its reel, then one that lies about, and only then one in the air. */
const worth = (f: Flight): number => (f.session.phase === 'ready' ? (f.used ? 1 : 0) : f.session.phase === 'flying' ? 3 : 2)

/** Room for one more from somebody else. A hand that reaches for a reel is never refused. */
export function makeRoom(rig: Rig): boolean {
  if (rig.flights.length < MOST_OWNED) return true
  // Of equals the one that has been here longest.
  const [least] = rig.flights.filter((f) => !inUse(rig, f)).sort((a, b) => worth(a) - worth(b))
  return least !== undefined && removeFlight(rig, least)
}

/** Whether kites go up by themselves, until the player says otherwise. */
export const ASSIST = false

/** Changes the wind and nothing else; the line and the helper are each player's own. */
export function setSky(rig: Rig, sky: SkyId): void {
  rig.sky = sky
  rig.goal = { ...SKIES[sky].weather, speed: rig.goal.speed }
  rig.custom = false
  restartEvents(rig)
  share(rig)
}

export const neverSnaps = (rig: Rig): boolean => rig.unbreakable

/** The line is as strong as it comes: only then does anything count as a deed. */
export const isPlain = (rig: Rig): boolean => !neverSnaps(rig) && Math.abs(rig.lineScale - 1) < 0.01
/** And neither is the sky changed. */
export const isFair = (rig: Rig): boolean => !rig.custom && isPlain(rig)

/** Whether the settings offer to try out everything. To be taken out when the world goes public. */
export const TRIAL = true

export const announce = (rig: Rig, text: string, seconds = 7): void => { rig.news = { text, until: performance.now() / 1000 + seconds } }
export const newsOf = (rig: Rig): string => (rig.news && performance.now() / 1000 < rig.news.until ? rig.news.text : '')

export function setGoal(rig: Rig, key: keyof Rig['goal'], value: number): void {
  rig.goal[key] = value
  if (key === 'period') restartEvents(rig)
  if (key !== 'speed') rig.custom = true
  share(rig)
}

function share(rig: Rig): void {
  rig.publish?.({ sky: rig.sky, custom: rig.custom, goal: { ...rig.goal } })
}

export function isSharedSky(value: unknown): value is SharedSky {
  const v = value as SharedSky | null
  return typeof v === 'object' && v !== null && Object.keys(SKIES).includes(v.sky) && typeof v.goal === 'object' && v.goal !== null
    && [...Object.keys(SKIES.calm.weather), 'speed'].every((k) => {
      const n = v.goal[k as keyof Rig['goal']]
      return Number.isFinite(n) && n >= 0 && n <= 120
    }) && v.goal.period >= 20
}

/** Take over the sky somebody else has chosen. */
export function adoptSky(rig: Rig, { sky, custom, goal }: SharedSky): void {
  const same = sky === rig.sky && (Object.keys(rig.goal) as (keyof typeof goal)[]).every((k) => rig.goal[k] === goal[k])
  if (same) return
  const { publish } = rig
  rig.publish = null
  if (sky !== rig.sky) setSky(rig, sky)
  const restart = goal.period !== rig.goal.period
  for (const k of Object.keys(rig.goal) as (keyof typeof goal)[]) rig.goal[k] = goal[k]
  rig.custom = Boolean(custom)
  if (restart) restartEvents(rig)
  rig.publish = publish
  rig.revision += 1
}

/** Upright on a flat screen, lying along the fingers in VR; let go, it stays as it was. */
export const leanFor = (flight: Flight, inVR: boolean) => (flight.held ? (inVR ? VR_LEAN : 0) : flight.lean)

/** Event timing depends on the period, so it switches at once while events are faded out. */
function restartEvents(rig: Rig): void {
  Object.assign(rig.wind.config, { period: rig.goal.period, calm: 0, squall: 0, shift: 0, whirl: 0 })
}

/** Said to a player far out who may not know the way back. */
export const wayBack = (rig: Rig): string => (rig.lost ? '足もとを見ると、もどるボタンが出ます' : '')

/** A long train needs more line than others. */
const makeLong = ({ session: { sim: { line } }, design }: Flight): void => { line.maxLength = Math.max(line.maxLength, lineFor(design)) }

export function setKite(flight: Flight, design: KiteDesign): void {
  // Whoever takes the lights off, or puts them on, has said what they want.
  if (design.lights !== flight.design.lights) flight.lights = design.lights ? null : 'off'
  flight.design = design
  makeLong(flight)
  flight.session.changeKite(buildKite(design))
  flight.render = flight.session.sim.getRenderState()
}

/** Only its looks change, so it stays up. */
export function dress(flight: Flight, looks: Pick<KiteDesign, 'paint'>): void {
  flight.design = { ...flight.design, ...looks }
}

/** Hang the camera on the line or take it off, with the kite staying up. */
export function setCamera(flight: Flight, camera: CameraMount): void {
  flight.design = { ...flight.design, camera }
  makeLong(flight)
  flight.session.refit(buildKite(flight.design))
}

/** At night a kite without lights is not to be seen: they come on by themselves, and go out in the morning. */
export function lightUp(rig: Rig): void {
  const on = rig.night && rig.nightLights
  for (const f of rig.flights) {
    if (on ? f.design.lights || f.lights === 'off' : f.lights !== 'auto') continue
    f.lights = on ? 'auto' : null
    f.design = { ...f.design, lights: on }
    f.session.refit(buildKite(f.design))
    rig.refresh()
  }
}

/** Put the reel and the tools back where they were, or bring the reel to `to`. */
export function recall(rig: Rig, to: Vector3 | null = null): void {
  rig.recall = { count: rig.recall.count + 1, reel: to, keep: null }
}

/** Time enough to hear of every reel that waits. */
export const ARRIVING = 2.5
/** Out and about, so that others may be looking at it or have a hand on it. */
const isOut = (rig: Rig, f: Flight) => inUse(rig, f) || (f.used && f.session.phase !== 'fallen' && f.session.phase !== 'lost' && f.session.phase !== 'returning')

/**
 * The player is somewhere else. What they have up or have left standing stays as it is, for
 * whoever is there and for when they come back; the rest comes along, and there is always
 * a reel waiting, unless they have brought one in their hands.
 */
export function arrive(rig: Rig, place: Place): void {
  rig.place = place
  rig.fresh = ARRIVING
  const keep = rig.flights.filter((f) => isOut(rig, f)), waiting = rig.flights.find((f) => !keep.includes(f))
  // The place right before the player is for the one that waits.
  const first = rig.flights.find((f) => f.slot === 0)
  if (first && first !== waiting && keep.includes(first) && !inUse(rig, first)) {
    const spare = waiting?.slot ?? HOMES.findIndex((_, i) => !rig.flights.some((f) => f.slot === i))
    if (spare > 0) { first.slot = spare; if (waiting) waiting.slot = 0 }
  }
  for (const f of rig.flights) {
    Object.assign(f.home.position, { ...HOMES[f.slot]!, x: HOMES[f.slot]!.x + place.x })
    f.session.sim.line.maxLength = Math.max(f.session.sim.line.maxLength, place.line)
  }
  recall(rig)
  rig.recall.keep = keep
  if (!inUse(rig, rig.active)) {
    if (waiting) activate(rig, waiting)
    else addFlight(rig, rig.chosen.design)
  }
  rig.refresh()
}

/** Ease the weather toward the chosen sky and strength, so nothing snaps in flight. */
export function easeWeather(rig: Rig, delta: number): void {
  const { config } = rig.wind
  const { goal } = rig
  for (const { session } of rig.flights) session.strength = neverSnaps(rig) ? Infinity : rig.lineScale
  const t = 1 - Math.exp(-delta / 1.5)
  for (const key of Object.keys(goal) as (keyof typeof goal)[]) config[key] += (goal[key] - config[key]) * t
  // Dust devils come by the flyer; with company, by the middle of the field, the same for all.
  rig.wind.centre.x = rig.others > 0 ? rig.place.x : rig.tip.x
  rig.wind.centre.z = rig.others > 0 ? 0 : rig.tip.z
}

export const DEFAULT_WIND = WIND_LEVELS[2].speed
/** Which of them it is, or is nearest to. */
export const windLevel = (rig: Rig): number => WIND_LEVELS.reduce((best, l, i) => (Math.abs(l.speed - rig.goal.speed) < Math.abs(WIND_LEVELS[best]!.speed - rig.goal.speed) ? i : best), 0)
