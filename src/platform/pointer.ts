import { type Camera, Raycaster, Vector2 } from 'three'

/** A finger that is off again this soon, milliseconds, and has moved no further, pixels, was a tap. */
const TAP = 350, STILL = 14

/**
 * Mouse buttons and fingers that are down. XRift tells a button only that it was pressed, and with
 * a mouse not before it has been let go again; to
 * drag something on a flat screen one also has to know until when, and where a finger is.
 * It listens only: nothing is taken from the platform.
 */
class Pointers {
  /** The one that went down last, and is still down. */
  id: number | null = null
  readonly at = new Vector2()
  /** Presses so far, and whether the last was of a mouse that is locked to look around with. */
  count = 0
  locked = false
  /** Whether it went down on the picture itself, and not on a button of the platform's that lies over it. */
  bare = false
  /** Taps on the picture itself so far. By the browser's own times: a slow device may draw nothing between the beginning and the end of one. */
  taps = 0
  private readonly from = { x: 0, y: 0, time: 0 }
  private users = 0
  private readonly down = (e: PointerEvent) => { this.id = e.pointerId; this.count += 1; this.bare = e.target instanceof HTMLCanvasElement; this.from.x = e.clientX; this.from.y = e.clientY; this.from.time = e.timeStamp; this.locked = e.pointerType === 'mouse' && e.button === 0 && document.pointerLockElement !== null; this.at.set(e.clientX, e.clientY) }
  private readonly move = (e: PointerEvent) => { if (e.pointerId === this.id) this.at.set(e.clientX, e.clientY) }
  private readonly up = (e: PointerEvent) => {
    if (e.pointerId !== this.id) return
    this.id = null
    const { from } = this
    if (this.bare && e.type === 'pointerup' && e.timeStamp - from.time < TAP && Math.hypot(e.clientX - from.x, e.clientY - from.y) < STILL) this.taps += 1
  }

  watch(): () => void {
    this.users += 1
    if (this.users === 1) {
      addEventListener('pointerdown', this.down, true)
      addEventListener('pointermove', this.move, true)
      addEventListener('pointerup', this.up, true)
      addEventListener('pointercancel', this.up, true)
    }
    return () => {
      this.users -= 1
      if (this.users > 0) return
      removeEventListener('pointerdown', this.down, true)
      removeEventListener('pointermove', this.move, true)
      removeEventListener('pointerup', this.up, true)
      removeEventListener('pointercancel', this.up, true)
      this.id = null
    }
  }

  /** A ray through where the finger or a free cursor is. */
  cast(caster: Raycaster, camera: Camera, canvas: { getBoundingClientRect: () => DOMRect }): void {
    const { left, top, width, height } = canvas.getBoundingClientRect()
    caster.setFromCamera(spot.set((this.at.x - left) / width * 2 - 1, 1 - (this.at.y - top) / height * 2), camera)
  }
}
const spot = new Vector2()
export const pointers = new Pointers()
