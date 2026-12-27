import { Quaternion, Vector3 } from 'three'

/** Where the camera on the line looks: `pan` as a compass, 0 toward −z; `tilt` up positive; `fov` in degrees. */
export interface Aim { pan: number; tilt: number; fov: number; mode: AimMode; /** Player to follow; empty for the flyer. */ whom: string }
/** What the camera does by itself: keeps a player in the picture, looks straight down, or stays as it was left. */
export const AIM_MODES = ['follow', 'below', 'free'] as const
export type AimMode = typeof AIM_MODES[number]
/** An aim on its way to the player whose kite has the camera. */
export interface AimOrder extends Omit<Aim, 'whom'> { to: number; /** Left out while the owner's choice is to stand. */ whom?: string; /** Somebody is steering right now. */ steer: boolean }

export const FOV_RANGE = [15, 80] as const
export const TILT_RANGE = [-Math.PI / 2, 0.5] as const
const TURN = 1.6
/** Without word from whoever is steering, the camera goes back to its own ways. */
const STEER_FOR = 0.7

const clamp = (v: number, [low, high]: readonly [number, number]) => Math.min(high, Math.max(low, v))
export const wrap = (angle: number) => Math.atan2(Math.sin(angle), Math.cos(angle))

export function isAimOrder(v: unknown): v is AimOrder {
  const o = v as AimOrder | null
  return typeof o === 'object' && o !== null && Number.isInteger(o.to) && typeof o.steer === 'boolean' && AIM_MODES.includes(o.mode)
    && (o.whom === undefined || (typeof o.whom === 'string' && o.whom.length <= 128))
    && [o.pan, o.tilt, o.fov].every((n) => typeof n === 'number' && Number.isFinite(n) && Math.abs(n) < 1000)
}

/** The camera hung from somebody's line, and the lens it is seen through. */
export class Kap {
  /** What the servos have been told, and where they have got to. */
  readonly goal: Aim = { pan: 0, tilt: -0.5, fov: 60, mode: 'follow', whom: '' }
  private steered = 0
  /** Whoever is steering has it to themselves until they let go. */
  private operator = ''
  pan = 0
  tilt = -0.5
  fov = 60
  /** Off the reel and in the air (set where the rig is drawn). */
  out = false
  readonly position = new Vector3()
  readonly quaternion = new Quaternion()

  get steering(): boolean { return this.steered > 0 }

  /** What it does by itself, and how wide it sees. */
  set(mode: AimMode, fov: number, whom = this.goal.whom): void {
    this.goal.mode = mode
    this.goal.whom = whom
    this.goal.fov = clamp(fov, FOV_RANGE)
  }

  /** Look there, for as long as this is called; what it does by itself is not changed by it. */
  steer(pan: number, tilt: number, by = '', first = false): boolean {
    if (this.steering && this.operator !== by && !first) return false
    this.operator = by
    this.goal.pan = wrap(pan)
    this.goal.tilt = clamp(tilt, TILT_RANGE)
    this.steered = STEER_FOR
    return true
  }

  /** Turn toward the goal at the speed of small servos. `player` is where the one to follow is, in the same space as `position`. */
  update(delta: number, player: Vector3): void {
    const { goal } = this
    if (this.steered > 0) this.steered -= delta
    else if (goal.mode === 'follow') {
      const dx = player.x - this.position.x, dy = player.y - this.position.y, dz = player.z - this.position.z, level = Math.hypot(dx, dz)
      // Straight below there is no direction to turn to.
      if (level > 0.5) goal.pan = Math.atan2(-dx, -dz)
      goal.tilt = clamp(Math.atan2(dy, level), TILT_RANGE)
    } else if (goal.mode === 'below') goal.tilt = -Math.PI / 2
    const ease = 1 - Math.exp(-5 * delta), most = TURN * delta
    this.pan = wrap(this.pan + clamp(wrap(goal.pan - this.pan) * ease, [-most, most]))
    this.tilt += clamp((goal.tilt - this.tilt) * ease, [-most, most])
    this.fov += (goal.fov - this.fov) * ease
  }
}
