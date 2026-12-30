/** How much nearer for one notch of a wheel (some 100 pixels), and for a stick held over for a second: as a power of e. */
const NOTCH = 0.0016, STICK = 1.1, DEAD = 0.25
/** A wheel may count in lines or pages instead. */
const pixels = (e: WheelEvent) => e.deltaY * (e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? 100 : 1)

/**
 * Nearer and wider with what every device has for it: the wheel of a mouse, two fingers drawn apart
 * on a phone, the right stick pushed up in VR. XRift goes to the third-person view with the first
 * two; for as long as something with a zoom of its own is in the hand, they are for that.
 */
export class ZoomInput {
  private on = false
  private sum = 0
  /** Between the two fingers, pixels; null while there are not two. */
  private apart: number | null = null
  /** Once two fingers have been down, one that stays on is not to swing the view about. */
  private pinching = false
  private readonly wheel = (e: WheelEvent) => {
    if (document.pointerLockElement === null) return
    this.sum -= pixels(e) * NOTCH
    e.stopImmediatePropagation()
    if (e.cancelable) e.preventDefault()
  }
  private readonly touch = (e: TouchEvent) => {
    if (!(e.target instanceof HTMLCanvasElement)) return
    const [a, b] = e.targetTouches
    if (a && b) {
      const now = Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY)
      if (this.apart !== null && this.apart > 1 && now > 1) this.sum += Math.log(now / this.apart)
      this.apart = now
      this.pinching = true
    } else this.apart = null
    if (!this.pinching) return
    // The end of it the platform may hear: it then forgets the finger it had followed.
    if (e.targetTouches.length === 0) { this.pinching = false; return }
    if (e.type === 'touchend' || e.type === 'touchcancel') return
    e.stopImmediatePropagation()
    if (e.cancelable) e.preventDefault()
  }

  /** While it is wanted. */
  listen(on: boolean): void {
    if (on === this.on) return
    this.on = on
    this.sum = 0; this.apart = null; this.pinching = false
    const how = { capture: true, passive: false } as const, turn = on ? addEventListener : removeEventListener
    turn('wheel', this.wheel as EventListener, how)
    for (const type of ['touchstart', 'touchmove', 'touchend', 'touchcancel']) turn(type, this.touch as EventListener, how)
  }

  /** So many times nearer since it was last asked. `stick` is that of the right hand, up positive. */
  take(delta: number, stick = { x: 0, y: 0 }): number {
    // Sideways it turns the player, and that does not zoom as well.
    const over = Math.abs(stick.y) > DEAD && Math.abs(stick.y) > Math.abs(stick.x) * 1.2 ? (Math.abs(stick.y) - DEAD) / (1 - DEAD) * Math.sign(stick.y) : 0
    const by = Math.exp(this.sum + over * STICK * Math.min(delta, 0.1))
    this.sum = 0
    return by
  }
}
