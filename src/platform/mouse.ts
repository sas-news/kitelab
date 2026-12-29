import type { Camera, Raycaster } from 'three'
import { Vector2 } from 'three'

/** No hand moves a mouse this far between two events, pixels; browsers sometimes say so. */
const LEAP = 200
/** As far out in the picture as it goes. */
const RIM = 0.94

/**
 * A pointer of one's own for the mouse, while the platform has it locked to look around with: the
 * view stands still for as long as it is out, and the platform hears of neither moves nor clicks, but for those against the edge of the picture.
 */
class FreeMouse {
  on = false
  /** Where it is in the picture, -1 to 1 either way. */
  readonly at = new Vector2()
  /** A press of which the platform has heard nothing: nor may it of its end. */
  private kept = false
  private readonly move = (e: MouseEvent) => {
    const step = (by: number) => Math.max(-LEAP, Math.min(LEAP, by)), { at } = this
    const x = at.x + step(e.movementX) * 2 / innerWidth, y = at.y - step(e.movementY) * 2 / innerHeight
    at.set(Math.max(-RIM, Math.min(RIM, x)), Math.max(-RIM, Math.min(RIM, y)))
    // Pushed against the edge of the picture it takes the view along.
    if (x === at.x && y === at.y) e.stopImmediatePropagation()
  }
  private readonly down = (e: MouseEvent) => { this.kept = true; e.stopImmediatePropagation() }
  private readonly up = (e: MouseEvent) => { if (this.kept) e.stopImmediatePropagation() }

  /** Out of the middle, where the crosshair is. */
  start(): void {
    if (this.on) return
    this.on = true
    this.kept = false
    this.at.set(0, 0)
    addEventListener('mousemove', this.move, true)
    addEventListener('mousedown', this.down, true)
    addEventListener('mouseup', this.up, true)
    addEventListener('click', this.up, true)
  }

  stop(): void {
    if (!this.on) return
    this.on = false
    removeEventListener('mousemove', this.move, true)
    removeEventListener('mousedown', this.down, true)
    removeEventListener('mouseup', this.up, true)
    removeEventListener('click', this.up, true)
  }

  cast(caster: Raycaster, camera: Camera): void { caster.setFromCamera(this.at, camera) }
}
export const freeMouse = new FreeMouse()
