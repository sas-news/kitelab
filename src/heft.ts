/**
 * What the pull of the line does to somebody who has only a screen to feel it by: the arm is drawn
 * out toward the kite, a tug jolts the picture, a line about to part makes the hand shake, and a
 * kite that pulls harder than one weighs takes the feet off the ground for a moment.
 */
export class Heft {
  /** 0–1: how far the arm is drawn out. */
  reach = 0
  /** −1…1: the tug of this moment, down positive. */
  jolt = 0
  /** 0–1: how much the hand shakes. */
  shake = 0
  /** Of the picture, as a share of half its height. */
  readonly sway = { x: 0, y: 0 }
  private usual = 0
  private lift = 0
  private time = 0

  /** `tension` in newtons; `strain` is that against what the line holds; `on` while the reel is in the hand and the kite up. */
  update(delta: number, tension: number, strain: number, on: boolean): void {
    const dt = Math.min(delta, 0.1), pull = on ? Math.max(0, tension) : 0, ease = (rate: number) => 1 - Math.exp(-rate * dt)
    this.time += dt
    this.usual += (pull - this.usual) * ease(on ? 1.1 : 6)
    const tug = Math.max(-1, Math.min(1, (pull - this.usual) / (14 + this.usual * 0.7)))
    this.jolt += ((on ? tug : 0) - this.jolt) * ease(14)
    this.reach += (1 - Math.exp(-pull / 80) - this.reach) * ease(7)
    this.shake += ((on ? Math.min(1, Math.max(0, strain - 0.45) * 2) : 0) - this.shake) * ease(5)
    // Some 350 N is half of what a grown-up weighs: from there on one stands on tiptoe.
    const light = Math.min(1, Math.max(0, (pull - 350) / 900))
    this.lift += (light - this.lift) * ease(2.5)
    const { time: t, sway } = this
    sway.x = this.shake * 0.0025 * Math.sin(t * 61) + this.lift * 0.012 * Math.sin(t * 2.3)
    sway.y = this.jolt * 0.022 * (0.4 + this.reach) + this.shake * 0.0035 * Math.sin(t * 73 + 1) - this.lift * (0.03 + 0.014 * Math.sin(t * 3.1))
  }

  rest(): void { this.sway.x = 0; this.sway.y = 0 }
}
