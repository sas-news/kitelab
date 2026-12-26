import { KiteSimulation } from './simulation.js';
import type { KiteConfig, Vec3, WindField } from './types.js';

/** ready: a helper holds the kite. flying. fallen: on the ground. lost: the line snapped. returning: being carried back. */
export type FlightPhase = 'ready' | 'flying' | 'fallen' | 'lost' | 'returning';
/** What the reel is doing right now. */
export type ReelState = 'hold' | 'out' | 'in';

export const LAUNCH_LENGTH = 12;
/** Line the reel lets out by itself after a launch, so just grabbing it is enough to fly. */
export const FIRST_LENGTH = 32;
/** A press shorter than this is a tap. */
export const TAP_SECONDS = 0.3;
const LAUNCH_HEIGHT = 2.2;
const LAUNCH_LEAN = 1;
const RETURN_SECONDS = 1.6;
const FALLEN_SECONDS = 1.2;
const LOST_SECONDS = 7;
const MAX_HAND_SPEED = 14;

/**
 * Everything the player can do, with one hand and one button:
 *
 * - hold the button → wind line in;
 * - tap the button → let line out / stop it;
 * - while the helper holds the kite, press → the helper lets go;
 * - after a crash, tap → the helper fetches the kite.
 *
 * With `assist` the helper picks the moment, pays out the first line and
 * relaunches by itself, so taking the reel is enough to fly.
 *
 * Nothing here steers the kite. It only moves the hand end of the line and the
 * spool; the simulation decides what the kite makes of that.
 */
export class FlightSession {
  readonly sim: KiteSimulation;
  phase: FlightPhase = 'ready';
  inHand = false;
  assist = true;
  /** Line strength as a multiple of what suits the kite. */
  strength = Infinity;
  /** Seconds this flight has lasted, and the longest one so far. */
  airTime = 0;
  bestTime = 0;
  bestHeight = 0;
  /** How often the player has wound in / tapped; lets the UI retire its hints. */
  windCount = 0;
  tapCount = 0;

  private letting = false;
  private outLimit: number;
  private pressed = false;
  private pressTime = 0;
  private winding = false;
  private launchPress = false;
  private phaseTime = 0;
  private groundTime = 0;
  private launchQueued = false;
  private quietTime = 0;
  /** Which way the helper reckons the wind blows. */
  private yaw: number;
  private readonly air: Vec3 = { x: 0, y: 0, z: 0 };
  private readonly hand: Vec3;
  private readonly from: Vec3 = { x: 0, y: 0, z: 0 };
  private readonly spot: Vec3 = { x: 0, y: 0, z: 0 };

  constructor(wind: WindField, hand: Vec3) {
    this.sim = new KiteSimulation({ wind });
    this.outLimit = this.sim.line.maxLength;
    this.hand = { ...hand };
    this.yaw = wind.heading;
    this.reset();
  }

  get reel(): ReelState {
    if (this.isWinding) return 'in';
    return this.letting ? 'out' : 'hold';
  }

  /** Pull as a fraction of what snaps the line (of a sensible line, if it cannot snap). */
  get strain(): number {
    return this.sim.tension / (Math.min(1, this.strength) * this.sim.kite.lineStrength);
  }

  get height(): number {
    return Math.max(0, this.sim.position.y);
  }

  /** Back to the start: helper holding the kite downwind of the current hand. */
  reset(): void {
    this.sim.lineLength = LAUNCH_LENGTH;
    this.sim.teleportAnchor(this.hand.x, this.hand.y, this.hand.z);
    this.sim.held = true;
    this.sim.place(this.launchSpot(), this.launchYaw(), LAUNCH_LEAN);
    this.setPhase('ready');
    this.stopReel();
    this.bestHeight = 0;
    this.launchQueued = this.inHand && this.assist;
  }

  /** Start over with another kite. */
  changeKite(kite: KiteConfig): void {
    this.sim.setKite(kite);
    this.airTime = 0;
    this.reset();
  }

  /** Where the hand end of the line should be. Call every frame. */
  moveHand(position: Vec3): void {
    this.hand.x = position.x;
    this.hand.y = position.y;
    this.hand.z = position.z;
  }

  take(): void {
    this.inHand = true;
    if (this.phase === 'ready' && this.assist) this.launch();
  }

  /** Putting the reel down locks the line; the kite stays up, tied to it. */
  putDown(): void {
    this.inHand = false;
    this.stopReel();
  }

  launch(): void {
    if (this.phase === 'flying') return;
    this.launchQueued = true;
  }

  /** Bring the kite back and start over, whatever it is doing. */
  relaunch(): void {
    this.launchQueued = this.assist;
    if (this.phase !== 'ready') this.beginReturn();
    else if (!this.assist) this.letGo();
  }

  press(): void {
    this.pressed = true;
    this.pressTime = 0;
    if (this.phase === 'ready' && !this.assist) {
      // Letting go is all this press does, unless it is held: then it winds in at once.
      this.letGo();
      this.pressed = true;
      this.launchPress = true;
    }
  }

  release(): void {
    if (!this.pressed) return;
    this.pressed = false;
    const launched = this.launchPress;
    this.launchPress = false;
    if (this.pressTime < TAP_SECONDS && launched) return;
    if (this.pressTime < TAP_SECONDS && this.phase === 'fallen') {
      this.beginReturn();
    } else if (this.pressTime < TAP_SECONDS) {
      this.tapCount += 1;
      this.letOut(!this.letting);
    } else {
      this.windCount += 1;
      this.letting = false;
    }
  }

  /** Continuous controls for the buttons on the sign, which cannot be held down. */
  letOut(on: boolean): void {
    this.winding = false;
    this.letting = on;
    this.outLimit = this.sim.line.maxLength;
  }

  windIn(on: boolean): void {
    this.letting = false;
    this.winding = on;
  }

  update(delta: number): void {
    if (!(delta > 0)) return;
    const dt = Math.min(delta, 0.1);
    this.phaseTime += dt;
    if (this.pressed) this.pressTime += dt;
    this.followHand(dt);
    this.watchWind(dt);

    const sim = this.sim;
    sim.line.strength = this.strength * sim.kite.lineStrength;
    // A line that never snaps may be pulled far harder; give it the stiffness to match.
    sim.line.stiffness = this.strength === Infinity ? 8000 : 1800;
    sim.reelSpeed = 0;
    if (this.phase === 'ready') {
      this.moveToward(sim.position, this.launchSpot(), 1 - Math.exp(-6 * dt));
      sim.carry(sim.position, this.launchYaw(), LAUNCH_LEAN);
      if (this.launchQueued && this.phaseTime > 0.5 && this.windIsGood()) {
        this.letGo();
        this.letting = true;
        this.outLimit = FIRST_LENGTH;
      }
    } else if (this.phase === 'returning') {
      this.carryBack();
    } else {
      this.runReel();
    }

    sim.advance(dt);

    if (sim.cut && this.phase !== 'lost') {
      this.setPhase('lost');
      this.stopReel();
    }
    if (this.phase === 'flying') {
      this.bestHeight = Math.max(this.bestHeight, this.height);
      if (!sim.grounded) this.airTime += dt;
      this.bestTime = Math.max(this.bestTime, this.airTime);
      this.groundTime = sim.grounded ? this.groundTime + dt : Math.max(0, this.groundTime - 2 * dt);
      if (this.groundTime > FALLEN_SECONDS) {
        this.setPhase('fallen');
        this.stopReel();
      }
    } else if (this.phase === 'fallen') {
      if (this.assist && this.phaseTime > FALLEN_SECONDS) {
        this.launchQueued = this.inHand;
        this.beginReturn();
      }
      // A gust or a good pull can lift it off the grass again.
      this.quietTime = this.height > 2.5 && !sim.grounded ? this.quietTime + dt : 0;
      if (this.quietTime > 1) this.setPhase('flying');
    } else if (this.phase === 'lost' && this.phaseTime > LOST_SECONDS) {
      this.launchQueued = this.inHand && this.assist;
      this.beginReturn();
    }
  }

  private letGo(): void {
    this.launchQueued = false;
    this.airTime = 0;
    this.setPhase('flying');
    this.sim.letGo();
  }

  /** The helper walks round as the wind settles in a new direction, but ignores puffs. */
  private watchWind(dt: number): void {
    const h = this.hand;
    this.sim.wind.sample(h.x, h.y + 3, h.z, this.sim.time, this.air);
    if (Math.hypot(this.air.x, this.air.z) < 1) return;
    const off = Math.atan2(-this.air.x, -this.air.z) - this.yaw;
    this.yaw += Math.atan2(Math.sin(off), Math.cos(off)) * (1 - Math.exp(-dt / 4));
  }

  private get isWinding(): boolean {
    return this.winding || (this.pressed && this.pressTime >= TAP_SECONDS);
  }

  private runReel(): void {
    const sim = this.sim;
    if (this.isWinding) {
      // Winding against a hard pull is slow, as on a real hand reel.
      sim.reelSpeed = -3.2 * (1 - 0.7 * Math.min(1, sim.tension / 60));
      if (sim.lineLength <= sim.line.minLength + 0.01) {
        // Fully wound in: the kite is back in reach.
        this.launchQueued = false;
        this.beginReturn();
      }
    } else if (this.letting) {
      // A free spool gives line only when the kite pulls for it, so it never tangles.
      sim.reelSpeed = Math.min(6, Math.max(0, (sim.tension - 1 - 13 * (sim.kite.mass + sim.kite.tailMass)) * 0.4));
      if (sim.lineLength >= this.outLimit) this.stopReel();
    }
  }

  private beginReturn(): void {
    Object.assign(this.from, this.sim.position);
    this.stopReel();
    this.setPhase('returning');
  }

  private carryBack(): void {
    const sim = this.sim;
    const t = Math.min(1, this.phaseTime / RETURN_SECONDS);
    const s = t * t * (3 - 2 * t);
    const to = this.launchSpot();
    const p = this.spot;
    p.x = this.from.x + (to.x - this.from.x) * s;
    p.y = this.from.y + (to.y - this.from.y) * s;
    p.z = this.from.z + (to.z - this.from.z) * s;
    sim.carry(p, this.launchYaw(), LAUNCH_LEAN);
    const a = sim.getAnchor();
    const reach = Math.hypot(p.x - a.x, p.y - a.y, p.z - a.z);
    sim.lineLength = Math.min(sim.line.maxLength, Math.max(LAUNCH_LENGTH, reach + 0.6));
    if (t >= 1) this.setPhase('ready');
  }

  private followHand(dt: number): void {
    // Spinning round on a desktop whips the hand; a real arm has a speed limit.
    const a = this.sim.getAnchor();
    const dx = this.hand.x - a.x, dy = this.hand.y - a.y, dz = this.hand.z - a.z;
    const distance = Math.hypot(dx, dy, dz);
    const reach = Math.min(1, MAX_HAND_SPEED * dt / Math.max(distance, 1e-9));
    this.sim.setAnchor(a.x + dx * reach, a.y + dy * reach, a.z + dz * reach);
  }

  private stopReel(): void {
    this.letting = false;
    this.winding = false;
    this.pressed = false;
    this.outLimit = this.sim.line.maxLength;
  }

  private setPhase(phase: FlightPhase): void {
    this.phase = phase;
    this.phaseTime = 0;
    this.groundTime = 0;
  }

  private windIsGood(): boolean {
    const p = this.sim.position;
    const w = this.sim.wind.sample(p.x, p.y, p.z, this.sim.time, { x: 0, y: 0, z: 0 });
    // Do not keep the player waiting for a gust for more than a few seconds.
    return Math.hypot(w.x, w.z) > 3.4 || this.phaseTime > 4;
  }

  private launchYaw(): number {
    return this.yaw;
  }

  private launchSpot(): Vec3 {
    const yaw = this.launchYaw();
    const reach = LAUNCH_LENGTH - 0.8;
    return {
      x: this.hand.x - Math.sin(yaw) * reach,
      y: LAUNCH_HEIGHT,
      z: this.hand.z - Math.cos(yaw) * reach,
    };
  }

  private moveToward(p: Vec3, to: Vec3, t: number): void {
    p.x += (to.x - p.x) * t;
    p.y += (to.y - p.y) * t;
    p.z += (to.z - p.z) * t;
  }
}
