import { Vector3 } from 'three'
import type { Hand } from './platform/hands'
import { AXLE, CRANK_ARM, CRANK_OUT, LINE_PER_RADIAN, headOffset, type Rig } from './rig'

/** How close the fist has to be to take hold. */
const CRANK_REACH = 0.13
const LINE_REACH = 0.13
/** Where along the line a hand can take it, from the eye. */
const LINE_NEAR = 0.08
const LINE_FAR = 1.3
/** A fist this far from the axle has let go, whatever the button says. */
const SLIP = 0.45

export type Grip = 'crank' | 'line' | null

/**
 * What a hand without the reel is doing: turning the crank, or pulling the line. While the
 * reel stands on its pole both hands are free, and each has one of these.
 */
export class OffHand {
  mode: Grip = null
  /** Within reach but not taken: shown to the player. */
  near: Grip = null
  /** World-space spot on the line nearest to the hand. */
  readonly spot = new Vector3()
  /** Turned since the last click, radians; for the ticking felt in the hand. */
  turned = 0
  /** This hand is about to work the reel, so gripping must not pick the reel up. */
  claims = false
  private wasGrip = false
  private angle = 0
  private along = 0
  private readonly local = new Vector3()
  private readonly head = new Vector3()
  private readonly a = new Vector3()
  private readonly b = new Vector3()

  /** Before the session update. `hand` is null when there is no free hand. */
  update(rig: Rig, hand: Hand | null, fellow: OffHand): void {
    const { session } = rig
    const active = hand?.tracked && rig.reel && rig.root
    // A fist closed on something else must open before it can take hold here.
    const pressed = Boolean(hand?.grip) && !this.wasGrip
    this.wasGrip = !hand || hand.grip
    if (!active) { this.end(rig); this.near = null; this.claims = false; return }
    if (this.mode && !hand.grip) this.end(rig)
    if (this.mode === 'line' && !session.pinching) this.mode = null

    // In the reel's own space, from the axle.
    rig.reel!.worldToLocal(this.local.copy(hand.position)).sub(headOffset(rig.lean, this.head))
    this.local.y -= AXLE
    const angle = Math.atan2(this.local.z, this.local.y)

    if (this.mode === 'crank') {
      if (this.local.length() > SLIP) { this.end(rig); return }
      let step = angle - this.angle
      step = Math.atan2(Math.sin(step), Math.cos(step))
      // Right on the axle the angle means nothing.
      if (Math.hypot(this.local.y, this.local.z) > 0.012) {
        session.crank(step * LINE_PER_RADIAN)
        this.turned += Math.abs(step)
        this.angle = angle
      }
      return
    }
    if (this.mode === 'line') {
      rig.root!.worldToLocal(rig.start.copy(hand.position))
      if (!rig.held) session.drawOff(rig.start.distanceTo(rig.tip))
      return
    }

    const side = rig.hand === 'right' ? -1 : 1
    const turn = rig.spool - rig.out / LINE_PER_RADIAN
    this.a.set(side * CRANK_OUT, Math.cos(turn) * CRANK_ARM, Math.sin(turn) * CRANK_ARM)
    const crank = fellow.mode === 'crank' ? Infinity : this.a.distanceTo(this.local)
    const line = fellow.mode === 'line' ? Infinity : this.nearestOnLine(rig, hand)
    const usable = session.phase === 'flying' || session.phase === 'fallen'
    this.near = !usable ? null : crank < CRANK_REACH * 2 && crank <= line ? 'crank' : line < LINE_REACH * 2 ? 'line' : null
    // On the pole, a fist closer to the grip than to crank and line wants the reel itself.
    const mine = rig.held || Math.min(crank, line) < hand.position.distanceTo(rig.reel!.getWorldPosition(this.b))
    this.claims = usable && mine && Math.min(crank / CRANK_REACH, line / LINE_REACH) < 1.25
    if (!pressed || !usable || !mine) return
    if (crank < CRANK_REACH && crank <= line) {
      this.mode = 'crank'
      this.angle = angle
      this.turned = 0
      session.holdCrank(true)
    } else if (line < LINE_REACH && session.pinch(this.along)) {
      this.mode = 'line'
      rig.root!.worldToLocal(rig.start.copy(hand.position))
    }
    if (this.mode) this.near = null
  }

  /** After the session update: the crank stays in the hand that turns it. */
  settle(rig: Rig): void {
    if (this.mode === 'crank') rig.spool = this.angle + rig.out / LINE_PER_RADIAN
  }

  private end(rig: Rig): void {
    if (this.mode === 'crank') rig.session.holdCrank(false)
    if (this.mode === 'line') rig.session.unpinch()
    this.mode = null
  }

  private nearestOnLine(rig: Rig, hand: Hand): number {
    const { nodes } = rig.render
    const at = rig.root!.worldToLocal(this.b.copy(hand.position))
    let best = Infinity, walked = 0
    const { x: tx, y: ty, z: tz } = rig.tip
    let px = tx, py = ty, pz = tz
    for (let i = 3; i < nodes.length && walked < LINE_FAR; i += 3) {
      const dx = nodes[i]! - px, dy = nodes[i + 1]! - py, dz = nodes[i + 2]! - pz
      const length = Math.hypot(dx, dy, dz) || 1e-6
      const s = Math.min(length, LINE_FAR - walked, Math.max(0, ((at.x - px) * dx + (at.y - py) * dy + (at.z - pz) * dz) / length))
      const x = px + dx * s / length, y = py + dy * s / length, z = pz + dz * s / length
      const distance = Math.hypot(at.x - x, at.y - y, at.z - z)
      if (distance < best && walked + s >= LINE_NEAR) {
        best = distance
        this.along = walked + s
        this.spot.set(x, y, z)
      }
      walked += length
      px += dx; py += dy; pz += dz
    }
    return best
  }
}
