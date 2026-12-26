import { FlightSession, KITES, SKIES, Weather, type KiteId, type Sky, type RenderState, type SkyId } from '@kitelab/kpe'
import { Object3D, Vector3 } from 'three'
import { REEL_POLE_HEIGHT, WIND_LEVELS } from './constants'

/** Eye of the reel in the reel's own space: where the line leaves it. */
export const REEL_TIP = new Vector3(0, 0.105, -0.095)

/** Mutable per-frame state shared by the world's components. Never React state. */
export interface Rig {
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
  render: RenderState
  sky: SkyId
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

export function createRig(sky: SkyId, speed: number): Rig {
  const seed = 1 + Math.floor(Math.random() * 1e6)
  const wind = new Weather({ speed, seed, ...SKIES[sky].weather })
  const tip = new Vector3(0, REEL_POLE_HEIGHT, 0).add(REEL_TIP)
  const session = new FlightSession(wind, tip)
  const rig: Rig = {
    wind, session, root: null, reel: null, held: false, viewModel: false, inVR: false,
    tip, render: session.sim.getRenderState(), sky, aimed: null,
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
}

export const neverSnaps = (rig: Rig): boolean => rig.unbreakable ?? SKIES[rig.sky].strength === Infinity

export function setGoal(rig: Rig, key: keyof Rig['goal'], value: number): void {
  rig.goal[key] = value
  if (key === 'period') restartEvents(rig)
  if (key !== 'speed') rig.custom = true
}

/** Event timing depends on the period, so it switches at once while events are faded out. */
function restartEvents(rig: Rig): void {
  Object.assign(rig.wind.config, { period: rig.goal.period, calm: 0, squall: 0, shift: 0, whirl: 0 })
}

/** Whether to tell the player what to do about trouble. */
export const coaches = (rig: Rig) => rig.custom || rig.sky === 'calm' || rig.sky === 'normal'

export function setKite(rig: Rig, kite: KiteId): void {
  rig.session.changeKite(KITES[kite])
  rig.render = rig.session.sim.getRenderState()
}

/** Ease the weather toward the chosen sky and strength, so nothing snaps in flight. */
export function easeWeather(rig: Rig, delta: number): void {
  const { config } = rig.wind
  const { goal } = rig
  rig.session.strength = neverSnaps(rig) ? Infinity : rig.lineScale
  const t = 1 - Math.exp(-delta / 1.5)
  for (const key of Object.keys(goal) as (keyof typeof goal)[]) config[key] += (goal[key] - config[key]) * t
  rig.wind.centre.x = rig.tip.x
  rig.wind.centre.z = rig.tip.z
}

export const DEFAULT_WIND = WIND_LEVELS[1].speed
