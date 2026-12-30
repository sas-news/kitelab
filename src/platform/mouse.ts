import type { Camera, Raycaster } from 'three'
import { Vector2 } from 'three'

/** No hand moves a mouse this far between two events, pixels; browsers sometimes say so. */
const LEAP = 200
/** As far out in the picture as it goes. */
const RIM = 0.99

/**
 * A pointer of one's own for the mouse, while the platform has it locked to look around with: the
 * view stands still for as long as it is out, and the platform hears of neither moves nor clicks.
 * On a touch screen the fingers are kept from it instead: from looking round, and from the stick and buttons that lie over the picture.
 */
class FreeMouse {
  on = false
  /** With fingers, and not a mouse. */
  touch = false
  /** Where it is in the picture, -1 to 1 either way. */
  readonly at = new Vector2()
  /** A press of which the platform has heard nothing: nor may it of its end. */
  private kept = false
  private readonly move = (e: MouseEvent) => {
    e.stopImmediatePropagation()
    const step = (by: number) => Math.max(-LEAP, Math.min(LEAP, by)), { at } = this
    const x = at.x + step(e.movementX) * 2 / innerWidth, y = at.y - step(e.movementY) * 2 / innerHeight
    at.set(Math.max(-RIM, Math.min(RIM, x)), Math.max(-RIM, Math.min(RIM, y)))
  }
  private readonly down = (e: MouseEvent) => { this.kept = e.button === 0; e.stopImmediatePropagation() }
  private readonly up = (e: MouseEvent) => {
    if (this.kept) e.stopImmediatePropagation()
    if (e.type !== 'click') return
    this.kept = false
    if (!this.on) this.deaf()
  }
  private readonly finger = (e: TouchEvent) => {
    const { target } = e
    if (!(target instanceof HTMLCanvasElement) && !(target instanceof Element && target.closest('[data-ui="virtual-joystick"]'))) return
    e.stopImmediatePropagation()
    if (e.cancelable) e.preventDefault()
  }
  private deaf(): void {
    removeEventListener('mouseup', this.up, true)
    removeEventListener('click', this.up, true)
  }

  /** Out of the middle, where the crosshair is. */
  start(touch = false): void {
    if (this.on) return
    this.on = true
    this.touch = touch
    if (touch) {
      addEventListener('touchstart', this.finger, { capture: true, passive: false })
      addEventListener('touchmove', this.finger, { capture: true, passive: false })
      return
    }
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
    if (this.touch) {
      removeEventListener('touchstart', this.finger, true)
      removeEventListener('touchmove', this.finger, true)
      return
    }
    removeEventListener('mousemove', this.move, true)
    removeEventListener('mousedown', this.down, true)
    // The press that ended it is still to be let go, and is not the platform's.
    if (!this.kept) this.deaf()
  }

  cast(caster: Raycaster, camera: Camera): void { caster.setFromCamera(this.at, camera) }
}
export const freeMouse = new FreeMouse()
