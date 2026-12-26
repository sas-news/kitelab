import { FlightSession, GustyWind, type RenderState } from '@kitelab/kpe'
import { Object3D, Vector3 } from 'three'
import { REEL_POLE_HEIGHT, WIND_LEVELS } from './constants'

/** Tip of the reel in the reel's own space: where the line leaves it. */
export const REEL_TIP = new Vector3(0, 0.06, -0.24)

/** Mutable per-frame state shared by the world's components. Never React state. */
export interface Rig {
  readonly wind: GustyWind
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
  windTarget: number
}

export function createRig(): Rig {
  const wind = new GustyWind({ speed: WIND_LEVELS[1].speed })
  const tip = new Vector3(0, REEL_POLE_HEIGHT, 0).add(REEL_TIP)
  const session = new FlightSession(wind, tip)
  return {
    wind, session, root: null, reel: null, held: false, viewModel: false, inVR: false,
    tip, render: session.sim.getRenderState(), windTarget: wind.config.speed,
  }
}
