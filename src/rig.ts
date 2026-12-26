import { Kap } from './kap'
import type { Peer } from './net'
import { OffHand } from './offhand'
import { Hands, type Side } from './platform/hands'
import { buildKite, type CameraMount, usualDesign, type KiteDesign, FlightSession, SKIES, Weather, type KiteId, type Sky, type RenderState, type SkyId, type WindField } from '@kitelab/kpe'
import { Object3D, Vector3, type Quaternion } from 'three'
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
const VR_LEAN = Math.PI / 4
export const headOffset = (lean: number, out: Vector3): Vector3 => out.set(0, Math.cos(lean) * GRIP, -Math.sin(lean) * GRIP)
export const eyeOf = (lean: number, out: Vector3): Vector3 => headOffset(lean, out).add(REEL_TIP)

/** What it takes to draw somebody's flight: one's own, or another player's. */
export interface FlightView {
  readonly wind: WindField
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
}

/** The part of the weather all players share. */
export interface SharedSky { sky: SkyId; custom: boolean; goal: Rig['goal'] }

/** Mutable per-frame state shared by the world's components. Never React state. */
export interface Rig extends FlightView {
  readonly wind: Weather
  readonly session: FlightSession
  /** Group all kite coordinates are relative to. */
  root: Object3D | null
  /** Reel as the platform poses it (pole, VR hand, or a third-person avatar's hand). */
  reel: Object3D | null
  held: boolean
  /** Flat screen, first person: the reel is drawn as a view model instead. */
  viewModel: boolean
  inVR: boolean
  /** Line exit point in root space. */
  readonly tip: Vector3
  readonly start: Vector3
  render: RenderState
  hand: Side
  lean: number
  spool: number
  readonly hands: Hands
  readonly offHands: Readonly<Record<Side, OffHand>>
  /** A hand is at the crank or the line of the standing reel. */
  busy: boolean
  /** On a flat screen: where the hand is that has hold of the line. */
  lineHold: Vector3 | null
  /** The kite itself is in the player's hand. */
  carrying: boolean
  design: KiteDesign
  readonly kite: KiteId
  /** Where the reel was last drawn on a flat screen, so that it stays there when let go. */
  hudPose: { position: Vector3; quaternion: Quaternion } | null
  sky: SkyId
  /** What is in the hand instead of the reel. */
  tool: 'camera' | 'glasses' | null
  /** In VR, the hand that has the tool. */
  toolHand: Side
  /** Asks for things to be put back: all of them to where they were, or just the reel to a place. */
  recall: { count: number; reel: Vector3 | null }
  /** Photographs taken, for the sound of it. */
  shots: number
  /** Names this player's camera to the others. */
  readonly tag: number
  /** The other players' flights. */
  readonly peers: Map<string, Peer>
  /** Other players flying right now. */
  others: number
  /** Tells the other players about a change of sky. */
  publish: ((sky: SharedSky) => void) | null
  /** Counts changes made by others, so that the sign can redraw. */
  revision: number
  /** What the weather eases toward: a sky as it comes, or as adjusted by hand. */
  goal: Sky['weather'] & { speed: number }
  /** The goal has been adjusted by hand. */
  custom: boolean
  /** The player's choice about the line, kept across skies; null leaves it to the sky. */
  unbreakable: boolean | null
  lineScale: number
  /** Button under the crosshair while the reel is in hand. */
  aimed: Object3D | null
}

/** The same everywhere, so that a shared clock is all it takes to share the weather. */
const SEED = 20261

export function createRig(sky: SkyId, speed: number): Rig {
  const wind = new Weather({ speed, seed: SEED, ...SKIES[sky].weather })
  const tip = new Vector3(0, REEL_HEIGHT, 0).add(eyeOf(0, new Vector3()))
  const session = new FlightSession(wind, tip)
  const rig: Rig = {
    wind, session, root: null, reel: null, held: false, viewModel: false, inVR: false,
    tip, start: tip.clone(), render: session.sim.getRenderState(), sky, aimed: null,
    hand: 'right', lean: 0, spool: 0, hands: new Hands(), offHands: { left: new OffHand('left'), right: new OffHand('right') }, busy: false, lineHold: null, carrying: false, design: usualDesign('diamond'), hudPose: null,
    tool: null, toolHand: 'right', recall: { count: 0, reel: null }, shots: 0, tag: Math.floor(Math.random() * 1e6), peers: new Map(), kap: new Kap(),
    get kite() { return this.design.shape },
    get slackLines() { return session.slackLines },
    others: 0, publish: null, revision: 0,
    get time() { return session.sim.time },
    get flying() { return session.sim.lineLength },
    get out() { return session.lineOut },
    get max() { return session.sim.line.maxLength },
    get tension() { return session.sim.tension },
    get strain() { return session.strain },
    get cut() { return session.sim.cut },
    goal: { ...SKIES[sky].weather, speed }, custom: false, unbreakable: null, lineScale: 1,
  }
  setSky(rig, sky)
  return rig
}

export function setSky(rig: Rig, sky: SkyId): void {
  rig.sky = sky
  rig.goal = { ...SKIES[sky].weather, speed: rig.goal.speed }
  rig.custom = false
  restartEvents(rig)
  rig.session.assist = SKIES[sky].assist
  // Stays a usable number even where the line does not break by default.
  rig.lineScale = Math.min(1, SKIES[sky].strength)
  share(rig)
}

export const neverSnaps = (rig: Rig): boolean => rig.unbreakable ?? SKIES[rig.sky].strength === Infinity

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
export const leanFor = (rig: Rig) => (rig.held ? (rig.inVR ? VR_LEAN : 0) : rig.lean)

/** Event timing depends on the period, so it switches at once while events are faded out. */
function restartEvents(rig: Rig): void {
  Object.assign(rig.wind.config, { period: rig.goal.period, calm: 0, squall: 0, shift: 0, whirl: 0 })
}

/** Whether to tell the player what to do about trouble. */
export const coaches = (rig: Rig) => rig.custom || rig.sky === 'calm' || rig.sky === 'normal'

export function setKite(rig: Rig, design: KiteDesign): void {
  rig.design = design
  rig.session.changeKite(buildKite(design))
  rig.render = rig.session.sim.getRenderState()
}

/** Hang the camera on the line or take it off, with the kite staying up. */
export function setCamera(rig: Rig, camera: CameraMount): void {
  rig.design = { ...rig.design, camera }
  rig.session.refit(buildKite(rig.design))
}

/** Put the reel and the tools back where they were, or bring the reel to `to`. */
export function recall(rig: Rig, to: Vector3 | null = null): void {
  rig.recall = { count: rig.recall.count + 1, reel: to }
}

/** Ease the weather toward the chosen sky and strength, so nothing snaps in flight. */
export function easeWeather(rig: Rig, delta: number): void {
  const { config } = rig.wind
  const { goal } = rig
  rig.session.strength = neverSnaps(rig) ? Infinity : rig.lineScale
  const t = 1 - Math.exp(-delta / 1.5)
  for (const key of Object.keys(goal) as (keyof typeof goal)[]) config[key] += (goal[key] - config[key]) * t
  // Dust devils come by the flyer; with company, by the middle of the field, the same for all.
  rig.wind.centre.x = rig.others > 0 ? 0 : rig.tip.x
  rig.wind.centre.z = rig.others > 0 ? 0 : rig.tip.z
}

export const DEFAULT_WIND = WIND_LEVELS[1].speed
