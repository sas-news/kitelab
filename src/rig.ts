import { FlightSession, KITES, SKIES, Weather, type KiteId, type RenderState, type SkyId } from '@kitelab/kpe'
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
  /** Chosen mean wind; the actual one eases toward it. */
  windTarget: number
}

export function createRig(sky: SkyId, windTarget: number): Rig {
  const seed = 1 + Math.floor(Math.random() * 1e6)
  const wind = new Weather({ speed: windTarget, seed, ...SKIES[sky].weather })
  const tip = new Vector3(0, REEL_POLE_HEIGHT, 0).add(REEL_TIP)
  const session = new FlightSession(wind, tip)
  const rig: Rig = {
    wind, session, root: null, reel: null, held: false, viewModel: false, inVR: false,
    tip, render: session.sim.getRenderState(), sky, windTarget,
  }
  setSky(rig, sky)
  return rig
}

export function setSky(rig: Rig, sky: SkyId): void {
  rig.sky = sky
  // Event timing depends on the period, so it switches at once while events are faded out.
  Object.assign(rig.wind.config, { period: SKIES[sky].weather.period, calm: 0, squall: 0, shift: 0, whirl: 0 })
  rig.session.assist = SKIES[sky].assist
  rig.session.strength = SKIES[sky].strength
}

export function setKite(rig: Rig, kite: KiteId): void {
  rig.session.changeKite(KITES[kite])
  rig.render = rig.session.sim.getRenderState()
}

/** Ease the weather toward the chosen sky and strength, so nothing snaps in flight. */
export function easeWeather(rig: Rig, delta: number): void {
  const { config } = rig.wind
  const goal = { ...SKIES[rig.sky].weather, speed: rig.windTarget }
  const t = 1 - Math.exp(-delta / 1.5)
  for (const key of Object.keys(goal) as (keyof typeof goal)[]) config[key] += (goal[key] - config[key]) * t
  rig.wind.centre.x = rig.tip.x
  rig.wind.centre.z = rig.tip.z
}

export const DEFAULT_WIND = WIND_LEVELS[1].speed
