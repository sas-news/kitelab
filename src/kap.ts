import { Quaternion, Vector3 } from 'three'

/** Where the camera on the line looks: `pan` as a compass, 0 toward −z; `tilt` up positive; `fov` in degrees. */
export interface Aim { pan: number; tilt: number; fov: number; /** Keeps the flyer in the middle. */ follow: boolean }
/** An aim on its way to the player whose kite has the camera. */
export interface AimOrder extends Aim { to: number }

export const FOV_RANGE = [15, 80] as const
export const TILT_RANGE = [-Math.PI / 2, 0.5] as const
const TURN = 1.6

const clamp = (v: number, [low, high]: readonly [number, number]) => Math.min(high, Math.max(low, v))
export const wrap = (angle: number) => Math.atan2(Math.sin(angle), Math.cos(angle))

export function isAimOrder(v: unknown): v is AimOrder {
  const o = v as AimOrder | null
  return typeof o === 'object' && o !== null && Number.isInteger(o.to) && typeof o.follow === 'boolean'
    && [o.pan, o.tilt, o.fov].every((n) => typeof n === 'number' && Number.isFinite(n) && Math.abs(n) < 1000)
}

/** The camera hung from somebody's line, and the lens it is seen through. */
export class Kap {
  /** What the servos have been told, and where they have got to. */
  readonly goal: Aim = { pan: 0, tilt: -0.5, fov: 60, follow: true }
  pan = 0
  tilt = -0.5
  fov = 60
  /** Off the reel and in the air (set where the rig is drawn). */
  out = false
  readonly position = new Vector3()
  readonly quaternion = new Quaternion()

  order(aim: Aim): void {
    this.goal.pan = wrap(aim.pan)
    this.goal.tilt = clamp(aim.tilt, TILT_RANGE)
    this.goal.fov = clamp(aim.fov, FOV_RANGE)
    this.goal.follow = aim.follow
  }

  /** Turn toward the goal at the speed of small servos. `flyer` in the same space as `position`. */
  update(delta: number, flyer: Vector3): void {
    const { goal } = this
    if (goal.follow) {
      const dx = flyer.x - this.position.x, dy = flyer.y - this.position.y, dz = flyer.z - this.position.z, level = Math.hypot(dx, dz)
      // Straight below there is no direction to turn to.
      if (level > 0.5) goal.pan = Math.atan2(-dx, -dz)
      goal.tilt = clamp(Math.atan2(dy, level), TILT_RANGE)
    }
    const ease = 1 - Math.exp(-5 * delta), most = TURN * delta
    this.pan = wrap(this.pan + clamp(wrap(goal.pan - this.pan) * ease, [-most, most]))
    this.tilt += clamp((goal.tilt - this.tilt) * ease, [-most, most])
    this.fov += (goal.fov - this.fov) * ease
  }
}
