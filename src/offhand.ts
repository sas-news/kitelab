import { Vector3 } from 'three'
import type { Hand, Side } from './platform/hands'
import { AXLE, CRANK_ARM, CRANK_OUT, LINE_PER_RADIAN, headOffset, type Rig } from './rig'

/** How close the fist has to be to take hold. */
const CRANK_REACH = 0.13
const LINE_REACH = 0.13
/** Closer to the reel's eye than this there is no room for a hand. */
const LINE_NEAR = 0.08
/** A fist this far from the axle has let go, whatever the button says. */
const SLIP = 0.45

export type Grip = 'crank' | 'line' | null

/**
 * What a hand without the reel is doing: turning the crank, or pulling the line. While the
 * reel hangs in the air both hands are free, and each has one of these.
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

  constructor(private readonly side: Side) {}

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
    if (this.mode === 'line' && !session.isPinching(this.side)) this.mode = null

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
      session.moveGrip(this.side, rig.root!.worldToLocal(this.spot.copy(hand.position)))
      return
    }

    const side = rig.hand === 'right' ? -1 : 1
    const turn = rig.spool - rig.out / LINE_PER_RADIAN
    this.a.set(side * CRANK_OUT, Math.cos(turn) * CRANK_ARM, Math.sin(turn) * CRANK_ARM)
    const crank = fellow.mode === 'crank' ? Infinity : this.a.distanceTo(this.local)
    const line = this.nearestOnLine(rig, hand)
    const usable = session.phase === 'flying' || session.phase === 'fallen'
    this.near = !usable ? null : crank < CRANK_REACH * 2 && crank <= line ? 'crank' : line < LINE_REACH * 2 ? 'line' : null
    // With the reel left in the air, a fist closer to the grip than to crank and line wants the reel itself.
    const mine = rig.held || Math.min(crank, line) < hand.position.distanceTo(rig.reel!.getWorldPosition(this.b))
    this.claims = usable && mine && Math.min(crank / CRANK_REACH, line / LINE_REACH) < 1.25
    if (!pressed || !usable || !mine) return
    if (crank < CRANK_REACH && crank <= line) {
      this.mode = 'crank'
      this.angle = angle
      this.turned = 0
      session.holdCrank(true)
    } else if (line < LINE_REACH && session.pinch(this.along, this.side)) {
      this.mode = 'line'
      session.moveGrip(this.side, rig.root!.worldToLocal(this.spot.copy(hand.position)))
    }
    if (this.mode) this.near = null
  }

  /** After the session update: the crank stays in the hand that turns it. */
  settle(rig: Rig): void {
    if (this.mode === 'crank') rig.spool = this.angle + rig.out / LINE_PER_RADIAN
  }

  private end(rig: Rig): void {
    if (this.mode === 'crank') rig.session.holdCrank(false)
    if (this.mode === 'line') rig.session.unpinch(this.side)
    this.mode = null
  }

  private nearestOnLine(rig: Rig, hand: Hand): number {
    const at = rig.root!.worldToLocal(this.b.copy(hand.position))
    let best = Infinity
    eachPiece(rig, (nodes, i, from, length) => {
      const px = nodes[i]!, py = nodes[i + 1]!, pz = nodes[i + 2]!
      const dx = nodes[i + 3]! - px, dy = nodes[i + 4]! - py, dz = nodes[i + 5]! - pz
      const t = Math.min(1, Math.max(0, ((at.x - px) * dx + (at.y - py) * dy + (at.z - pz) * dz) / (dx * dx + dy * dy + dz * dz + 1e-9)))
      const x = px + dx * t, y = py + dy * t, z = pz + dz * t, s = from + length * t
      const distance = Math.hypot(at.x - x, at.y - y, at.z - z)
      if (distance < best && s >= LINE_NEAR) {
        best = distance
        this.along = s
        this.spot.set(x, y, z)
      }
    })
    return best
  }
}

/** Every straight piece of line from the reel to the kite, with its distance along the line. */
export function eachPiece(rig: Rig, visit: (nodes: Float32Array, offset: number, from: number, length: number) => void): void {
  const slack = rig.session.slackLines, ends = rig.session.gripMarks
  slack.forEach((nodes, k) => {
    const from = ends[k - 1] ?? 0, count = nodes.length / 3 - 1, length = (ends[k]! - from) / count
    for (let i = 0; i < count; i += 1) visit(nodes, i * 3, from + i * length, length)
  })
  const { nodes } = rig.render, count = nodes.length / 3 - 1, from = ends[ends.length - 1] ?? 0, length = rig.flying / count
  for (let i = 0; i < count; i += 1) visit(nodes, i * 3, from + i * length, length)
}
