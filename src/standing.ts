import type { FlightSession } from '@kitelab/kpe'

/** Held this long, seconds, a press on a standing reel is no tap. */
export const HOLD_SECONDS = 0.4
/** The platform's word of a click may come this much after the button is up, seconds. */
const LATE = 0.3

/**
 * The button on a reel that stands by itself: tapped, it gives line and stops by turns; held, it
 * begins to wind in and goes on by itself, until the next press stops it.
 *
 * XRift says only that it was pressed: a finger or trigger when it goes down, a mouse not before it
 * is up again. How long it is down has to be watched here, and each press may count only once.
 */
export class StandingReel {
  private asked = false
  private down = false
  private time = 0
  private spent = false
  private late = 0

  /** Pressed, and nothing made of it yet. */
  get waiting(): boolean { return this.asked }

  /** The platform says that it has been pressed. */
  press(): void { this.asked = true }

  /** Every frame. `down`: a button is held that went down on this reel. `fresh`: it is another than the frame before. */
  update(session: FlightSession, delta: number, down: boolean, fresh = false): void {
    this.late -= delta
    if (this.down && (!down || fresh)) {
      // What has been done by holding is not to be undone by the word of the click that comes after it.
      if (this.spent) { this.late = this.asked ? 0 : LATE; this.asked = false }
      this.down = false
    }
    if (down) {
      if (!this.down) { this.down = true; this.time = 0; this.spent = false; this.late = 0 } else this.time += delta
      if (!this.spent && this.time >= HOLD_SECONDS) {
        this.spent = true
        this.asked = false
        session.windIn(session.reel !== 'in')
      }
      return
    }
    if (!this.asked) return
    this.asked = false
    if (this.late > 0) { this.late = 0; return }
    session.letOut(session.reel === 'hold')
  }
}
