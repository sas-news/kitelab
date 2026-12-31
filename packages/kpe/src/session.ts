import { ROPE_PIECES, SlackRope } from './rope.js';
import { KiteSimulation } from './simulation.js';
import type { Contact, KiteConfig, Quat, Vec3, WindField } from './types.js';

/** ready: a helper holds the kite. flying. fallen: on the ground. lost: the line snapped. returning: being carried back. carried: in a player's own hand. */
export type FlightPhase = 'ready' | 'carried' | 'flying' | 'fallen' | 'lost' | 'returning';

/** How fast a helper lifts the kite over the roofs on the way back, m/s. */
const CLIMB = 30;
const touch: Contact = { depth: 0, nx: 0, ny: 0, nz: 0 };
/** What the reel is doing right now. */
export type ReelState = 'hold' | 'out' | 'in';

export const LAUNCH_LENGTH = 12;
/** Line the reel lets out by itself after a launch, so that the kite can climb. */
export const FIRST_LENGTH = 32;
/** A press shorter than this is a tap. */
export const TAP_SECONDS = 0.3;
/** Axial stiffness of a line for each newton it bears. */
const STIFF = 12;
const LAUNCH_HEIGHT = 2.2;
const LAUNCH_LEAN = 1;
const RETURN_SECONDS = 1.6;
const FALLEN_SECONDS = 1.2;
const LOST_SECONDS = 7;
/** A kite off its line is fetched in any case beyond this, metres. */
const ASTRAY = 600;
const MAX_HAND_SPEED = 14;
const MAX_THROW = 8;
const MAX_CRANK_SPEED = 9;
/** Winding speed, m/s. */
const WIND_SPEED = 3.2;

/**
 * Everything the player can do, with one hand and one button:
 *
 * - hold the button → wind line in;
 * - tap the button → let line out / stop it;
 * - while the helper holds the kite, press → the helper lets go, and the reel gives the first line;
 * - after a crash, tap → the helper fetches the kite.
 *
 * Hands can do more: `crank` turns the spool directly, `pinch` takes hold of the line
 * itself, anywhere and with as many hands as there are (hand over hand hauls it in), and `carryKite` / `throwKite` launch without the helper.
 *
 * With `assist` the helper picks the moment and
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
  /** Whether a kite whose line has snapped, or with `assist` one that has come down, is fetched without being asked for. */
  recover = true;
  /** Line strength as a multiple of what suits the kite. */
  strength = Infinity;
  /** Seconds this flight has lasted, and the longest one so far. */
  airTime = 0;
  bestTime = 0;
  bestHeight = 0;
  /** How often the player has wound in / tapped; lets the UI retire its hints. */
  windCount = 0;
  tapCount = 0;
  crankCount = 0;
  pinchCount = 0;
  throwCount = 0;
  /** How hard the button is pressed, 0–1: scales the winding speed. */
  pace = 1;

  /** Hands on the line, the one nearest to the reel first; `s` is metres of line from the reel. */
  private readonly grips: { id: string; s: number; at: Vec3 }[] = [];
  /** The slack line behind each of them: reel to first hand, first to second. */
  private readonly ropes: SlackRope[] = [];
  private cranking = false;
  private cranked = 0;
  private readonly carriedAt: Vec3 = { x: 0, y: 0, z: 0 };
  private readonly carriedTurn: Quat = { x: 0, y: 0, z: 0, w: 1 };
  private readonly lastCarried: Vec3 = { x: 0, y: 0, z: 0 };
  private readonly swing: Vec3 = { x: 0, y: 0, z: 0 };

  private letting = false;
  private outLimit: number;
  private pressed = false;
  private pressTime = 0;
  private winding = false;
  /** Winding was asked of the reel, not of the hands on the line. */
  private windsSlack = false;
  private frame = 1 / 60;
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
  private readonly scrap: Vec3 = { x: 0, y: 0, z: 0 };

  constructor(wind: WindField, hand: Vec3) {
    this.sim = new KiteSimulation({ wind });
    this.outLimit = this.sim.line.maxLength;
    this.hand = { ...hand };
    this.yaw = wind.heading;
    this.reset();
  }

  get reel(): ReelState {
    if (this.cranking) return this.sim.reelSpeed < -0.05 ? 'in' : this.sim.reelSpeed > 0.05 ? 'out' : 'hold';
    if (this.isWinding) return 'in';
    return this.letting ? 'out' : 'hold';
  }

  /** Ready to go, and only waiting for a good moment. */
  get launching(): boolean {
    return this.launchQueued;
  }

  /** Pull as a fraction of what snaps the line (of a sensible line, if it cannot snap). */
  get strain(): number {
    return this.sim.tension / (Math.min(1, this.strength) * this.sim.kite.lineStrength);
  }

  /** Everything off the spool, including what lies slack behind the hands. */
  get lineOut(): number {
    return this.sim.lineLength + this.slack;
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

  /** Tie something into the line of the kite in the air, or take it off, without landing it. */
  refit(kite: KiteConfig): void {
    this.sim.setKite(kite);
  }

  /** Take over a flight somebody else has been simulating. `nodes` runs from the reel to the kite. */
  adopt(from: { position: Vec3; quaternion: Quat; velocity: Vec3; nodes: ArrayLike<number>; length: number }): void {
    const { nodes, velocity: speed } = from, last = nodes.length / 3 - 1;
    this.sim.resume(from.position, from.quaternion, speed, from.length, (t, p, v) => {
      const i = Math.min(last - 1, Math.floor(t * last)), u = t * last - i, at = (k: number) => nodes[i * 3 + k]! + (nodes[i * 3 + 3 + k]! - nodes[i * 3 + k]!) * u;
      p.x = at(0); p.y = at(1); p.z = at(2);
      v.x = speed.x * t; v.y = speed.y * t; v.z = speed.z * t;
    });
    this.moveHand({ x: nodes[0]!, y: nodes[1]!, z: nodes[2]! });
    this.airTime = 0;
    this.launchQueued = false;
    this.stopReel();
    this.setPhase('flying');
  }

  /** Enough line for the kite and all that hangs below it to be well up. */
  private get firstLength(): number {
    return Math.min(this.sim.line.maxLength, FIRST_LENGTH + Math.max(0, ...(this.sim.kite.loads ?? []).map((l) => l.at)));
  }

  /** Line between the reel and the hand the kite pulls on. */
  private get slack(): number {
    return this.grips[this.grips.length - 1]?.s ?? 0;
  }

  /** Shapes of the slack lengths, from the reel on. */
  get slackLines(): readonly Float32Array[] {
    return this.ropes.map((rope) => rope.nodes);
  }

  /** Where along the line the hands are, metres from the reel. */
  get gripMarks(): readonly number[] {
    return this.grips.map((grip) => grip.s);
  }

  /** Where the reel gives out the line. Call every frame. */
  moveHand(position: Vec3): void {
    if (!Number.isFinite(position.x + position.y + position.z)) return;
    this.hand.x = position.x;
    this.hand.y = position.y;
    this.hand.z = position.z;
  }

  take(): void {
    this.inHand = true;
    // Winding by itself is for a reel that nobody holds.
    this.winding = false;
    if (this.phase === 'ready' && this.assist) this.launch();
  }

  /** Putting the reel down locks the line; the kite stays up, tied to it. */
  putDown(): void {
    this.inHand = false;
    this.stopReel();
  }

  launch(): void {
    if (this.phase === 'flying' || this.phase === 'carried') return;
    this.launchQueued = true;
  }

  /** Bring the kite back and start over, whatever it is doing. */
  relaunch(): void {
    if (this.phase === 'carried') return;
    this.launchQueued = this.assist;
    if (this.phase !== 'ready') this.beginReturn();
    else if (!this.assist) this.letGo();
  }

  press(): void {
    this.winding = false;
    this.windsSlack = false;
    this.pressed = true;
    this.pressTime = 0;
    if (this.assist && !this.launchQueued && (this.phase === 'ready' || this.phase === 'returning')) {
      // Wound all the way in, it waits: a press sends it up again.
      this.launchQueued = true;
      this.launchPress = true;
    } else if (this.phase === 'ready' && !this.assist) {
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
    if (this.pressTime < TAP_SECONDS && (this.phase === 'fallen' || (this.phase === 'lost' && !this.recover))) {
      this.launchQueued = this.inHand && this.assist;
      this.beginReturn();
    } else if (this.pressTime < TAP_SECONDS) {
      this.tapCount += 1;
      this.letOut(!this.letting);
    } else {
      this.windCount += 1;
      this.letting = false;
    }
  }

  /** Take or let go of the crank. While it is held, the spool does only what the hand does. */
  holdCrank(on: boolean): void {
    if (on && !this.cranking) { this.letting = false; this.winding = false; this.crankCount += 1; }
    this.cranking = on;
    this.cranked = 0;
  }

  /** Turn the crank by this much line; positive winds in. */
  crank(metres: number): void {
    if (this.cranking && Number.isFinite(metres)) this.cranked += metres;
  }

  /**
   * Take hold of the line, `along` metres of line from the reel. The hand is then placed with
   * `moveGrip`; behind it the line goes slack, until `unpinch`.
   */
  pinch(along: number, id = 'hand'): boolean {
    if (this.phase !== 'flying' && this.phase !== 'fallen') return false;
    const s = Math.min(Math.max(0.01, along), this.lineOut - this.sim.line.minLength);
    if (!(s > 0)) return false;
    const others = this.grips.filter((g) => g.id !== id);
    const at = { x: 0, y: 0, z: 0 };
    this.pointAt(s, at);
    this.regrip([...others, { id, s, at }].sort((a, b) => a.s - b.s));
    this.pinchCount += 1;
    return true;
  }

  moveGrip(id: string, position: Readonly<Vec3>): void {
    const grip = this.grips.find((g) => g.id === id);
    if (!grip || !Number.isFinite(position.x + position.y + position.z)) return;
    grip.at.x = position.x; grip.at.y = Math.max(0.03, position.y); grip.at.z = position.z;
  }

  unpinch(id?: string): void {
    const left = id === undefined ? [] : this.grips.filter((g) => g.id !== id);
    if (left.length !== this.grips.length) this.regrip(left);
  }

  get pinching(): boolean {
    return this.grips.length > 0;
  }

  /** Where that hand is, or null while the kite pulls on the reel itself. */
  get pullAt(): Readonly<Vec3> | null {
    return this.grips[this.grips.length - 1]?.at ?? null;
  }

  isPinching(id: string): boolean {
    return this.grips.some((g) => g.id === id);
  }

  /** The hand the kite pulls on, if it is not the reel. */
  get puller(): string | null {
    return this.grips[this.grips.length - 1]?.id ?? null;
  }

  /** The point of the line this many metres from the reel. */
  pointAt(s: number, out: Vec3, speed: Vec3 = this.scrap): void {
    let from = 0;
    speed.x = 0; speed.y = 0; speed.z = 0;
    for (let k = 0; k < this.grips.length; k += 1) {
      const to = this.grips[k]!.s;
      if (s <= to) {
        const { nodes } = this.ropes[k]!;
        const u = Math.min(1, Math.max(0, (s - from) / Math.max(1e-6, to - from))) * ROPE_PIECES;
        const a = Math.min(ROPE_PIECES - 1, Math.floor(u)), t = u - a, j = a * 3;
        out.x = nodes[j]! + (nodes[j + 3]! - nodes[j]!) * t;
        out.y = nodes[j + 1]! + (nodes[j + 4]! - nodes[j + 1]!) * t;
        out.z = nodes[j + 2]! + (nodes[j + 5]! - nodes[j + 2]!) * t;
        return;
      }
      from = to;
    }
    const { sim } = this;
    sim.lineAt((s - from) / sim.lineLength * sim.line.segments, out, speed);
  }

  /** Change who holds the line where, without moving a metre of it. */
  private regrip(next: { id: string; s: number; at: Vec3 }[]): void {
    const total = this.lineOut, before = this.slack, after = next[next.length - 1]?.s ?? 0;
    const at = { x: 0, y: 0, z: 0 };
    const ropes = next.map((grip, k) => {
      const from = next[k - 1]?.s ?? 0, rope = new SlackRope();
      rope.lay((t, out) => this.pointAt(from + (grip.s - from) * t, out));
      return rope;
    });
    if (after !== before) {
      const nodes = Array.from({ length: this.sim.line.segments + 1 }, (_, i) => {
        const p = { ...at }, v = { ...at };
        this.pointAt(after + (total - after) * i / this.sim.line.segments, p, v);
        return { p, v };
      });
      this.sim.rehang(total - after, (t, p, v) => {
        const node = nodes[Math.round(t * (nodes.length - 1))]!;
        Object.assign(p, node.p);
        Object.assign(v, node.v);
      });
    }
    this.grips.splice(0, this.grips.length, ...next);
    this.ropes.splice(0, this.ropes.length, ...ropes);
  }

  /** Keep the lengths between the hands possible, and let the slack hang. */
  private settleGrips(dt: number): void {
    const { grips, hand } = this;
    const apart = (a: Vec3, b: Vec3) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
    // Hands spread wider than the line between them: it slips through the one behind.
    for (let k = grips.length - 1; k > 0; k -= 1) {
      const a = grips[k - 1]!, b = grips[k]!;
      a.s = Math.max(0.01, Math.min(a.s, b.s - apart(a.at, b.at)));
    }
    const first = grips[0];
    // Pulled away from a reel that nobody holds back, the line runs off it.
    if (first && !this.inHand) this.feed(apart(first.at, hand) - first.s);
    grips.forEach((grip, k) => {
      const from = grips[k - 1];
      this.ropes[k]!.update(dt, from?.at ?? hand, grip.at, Math.max(0.01, grip.s - (from?.s ?? 0)));
    });
  }

  /** The reel gives this much line into the slack; it never takes any back here. */
  private feed(metres: number): void {
    const more = Math.min(metres, this.sim.line.maxLength - this.lineOut);
    if (more > 0) for (const grip of this.grips) grip.s += more;
  }

  /** The player has the kite itself in hand. Call every frame; end with `throwKite`. */
  carryKite(position: Readonly<Vec3>, turn: Readonly<Quat>): void {
    if (!Number.isFinite(position.x + position.y + position.z + turn.x + turn.y + turn.z + turn.w)) return;
    // Field by field: three's quaternions keep theirs behind getters, which Object.assign skips.
    const at = this.carriedAt, to = this.carriedTurn;
    at.x = position.x; at.y = position.y; at.z = position.z;
    to.x = turn.x; to.y = turn.y; to.z = turn.z; to.w = turn.w;
    if (this.phase !== 'carried') {
      Object.assign(this.lastCarried, position);
      this.swing.x = 0; this.swing.y = 0; this.swing.z = 0;
      this.stopReel();
      this.launchQueued = false;
      this.setPhase('carried');
    }
  }

  /** Far enough downwind of the reel for the line to hold the kite into the wind. */
  get carriedDownwind(): boolean {
    const a = this.sim.getAnchor(), p = this.carriedAt;
    return (a.x - p.x) * Math.sin(this.yaw) + (a.z - p.z) * Math.cos(this.yaw) > 4;
  }

  /** Let go of the carried kite: it flies off with the speed of the hand. */
  throwKite(): void {
    if (this.phase !== 'carried') return;
    const a = this.sim.getAnchor(), p = this.carriedAt;
    // Taken farther than the line goes: no line bears that, so it is brought back.
    if (Math.hypot(p.x - a.x, p.y - a.y, p.z - a.z) > this.sim.line.maxLength + 1) { this.beginReturn(); return; }
    this.airTime = 0;
    this.throwCount += 1;
    this.setPhase('flying');
    const { x, y, z } = this.swing, speed = Math.hypot(x, y, z), k = Math.min(1, MAX_THROW / Math.max(speed, 1e-6));
    this.sim.letGo({ x: x * k, y: y * k, z: z * k });
    this.payOut(Math.max(this.firstLength, Math.min(this.sim.line.maxLength, this.lineOut + LAUNCH_LENGTH)));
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
    this.windsSlack = on && this.grips.length > 0;
  }

  update(delta: number): void {
    if (!(delta > 0)) return;
    const dt = Math.min(delta, 0.1);
    this.frame = dt;
    this.phaseTime += dt;
    if (this.pressed) this.pressTime += dt;
    this.followHand(dt);
    this.watchWind(dt);

    const sim = this.sim;
    sim.line.strength = this.strength * sim.kite.lineStrength;
    // One that bears more gives less: at the very most a line stretches by some 8 %, and one that never snaps is pulled far harder.
    sim.line.stiffness = Math.max(this.strength === Infinity ? 8000 : 1800, STIFF * Math.min(4, this.strength) * sim.kite.lineStrength);
    sim.reelSpeed = 0;
    if (this.phase === 'ready') {
      this.moveToward(sim.position, this.launchSpot(), 1 - Math.exp(-6 * dt));
      sim.carry(sim.position, this.launchYaw(), LAUNCH_LEAN);
      if (this.launchQueued && this.phaseTime > 0.5 && this.windIsGood()) {
        this.letGo();
      }
    } else if (this.phase === 'returning') {
      this.carryBack();
    } else if (this.phase === 'carried') {
      this.followCarrier(dt);
    } else {
      this.runReel();
    }

    const before = sim.lineLength;
    sim.advance(dt);
    // Hauled in or let slip by the hands: it stays on this side of them.
    if (this.grips.length > 0) this.grips[this.grips.length - 1]!.s = Math.max(0.01, this.slack + before - sim.lineLength);
    this.settleGrips(dt);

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
      if (this.assist && this.recover && this.phaseTime > FALLEN_SECONDS) {
        this.launchQueued = this.inHand;
        this.beginReturn();
      }
      // A gust or a good pull can lift it off the grass again.
      this.quietTime = this.height > 2.5 && !sim.grounded ? this.quietTime + dt : 0;
      if (this.quietTime > 1) this.setPhase('flying');
    } else if (this.phase === 'lost' && (this.recover ? this.phaseTime > LOST_SECONDS : this.astray)) {
      this.launchQueued = this.inHand && this.assist;
      this.beginReturn();
    }
  }

  /** Blown so far that nobody would find it. */
  private get astray(): boolean {
    const { x, z } = this.sim.position;
    return Math.hypot(x - this.hand.x, z - this.hand.z) > ASTRAY;
  }

  private followCarrier(dt: number): void {
    const { sim, carriedAt: p, lastCarried: q, swing } = this;
    const ease = 1 - Math.exp(-dt / 0.06);
    swing.x += ((p.x - q.x) / dt - swing.x) * ease;
    swing.y += ((p.y - q.y) / dt - swing.y) * ease;
    swing.z += ((p.z - q.z) / dt - swing.z) * ease;
    Object.assign(q, p);
    sim.carryPose(p, this.carriedTurn);
    // The reel gives just enough line to walk with.
    const a = sim.getAnchor();
    const reach = Math.hypot(p.x - a.x, p.y - a.y, p.z - a.z) * 1.02 + 0.5;
    sim.lineLength = Math.min(sim.line.maxLength, Math.max(sim.line.minLength, reach));
  }

  private letGo(): void {
    this.launchQueued = false;
    this.airTime = 0;
    this.setPhase('flying');
    this.sim.letGo();
    this.payOut(this.firstLength);
  }

  /** A kite just let go needs line to climb: the reel gives it, up to this much. */
  private payOut(length: number): void {
    this.letting = true;
    this.outLimit = length;
  }

  /** The helper walks round as the wind settles in a new direction, but ignores puffs. */
  private watchWind(dt: number): void {
    const h = this.hand;
    this.sim.wind.sample(h.x, h.y + 3, h.z, this.sim.time, this.air);
    if (!(Math.hypot(this.air.x, this.air.z) >= 1)) return;
    const off = Math.atan2(-this.air.x, -this.air.z) - this.yaw;
    this.yaw += Math.atan2(Math.sin(off), Math.cos(off)) * (1 - Math.exp(-dt / 4));
  }

  /** Winding speed with this line: a heavy one comes in slowly. */
  private get windSpeed(): number {
    return WIND_SPEED * Math.min(1, (this.sim.kite.lineWeight ?? 1) ** -0.25);
  }

  private get isWinding(): boolean {
    return this.winding || (this.pressed && this.pressTime >= TAP_SECONDS);
  }

  private runReel(): void {
    const sim = this.sim;
    if (this.cranking) {
      const speed = Math.max(-MAX_CRANK_SPEED, Math.min(MAX_CRANK_SPEED, -this.cranked / this.frame));
      this.cranked = 0;
      if (this.grips.length > 0) { this.reelSlack(speed * this.frame); return; }
      sim.reelSpeed = speed;
      if (sim.reelSpeed < 0 && sim.lineLength <= sim.line.minLength + 0.01) this.beginReturn();
    } else if (this.grips.length > 0 && this.inHand) {
      // The hand on the line takes the pull, so the reel only has the slack to wind.
      if (this.isWinding) this.reelSlack(-this.windSpeed * this.pace * this.frame);
    } else if (this.isWinding && this.windsSlack && this.grips.length > 0) {
      this.reelSlack(-this.windSpeed * this.frame);
    } else if (this.isWinding) {
      // Winding against a hard pull is slow, as on a real hand reel.
      sim.reelSpeed = -this.windSpeed * (0.12 + 0.88 * this.pace) * (1 - 0.7 * Math.min(1, sim.tension / 60));
      if (sim.lineLength <= sim.line.minLength + 0.01 && this.grips.length === 0) {
        // Fully wound in: the kite is back in reach.
        this.launchQueued = false;
        this.beginReturn();
      }
    } else if (this.letting) {
      // A free spool gives line only when the kite pulls for it, so it never tangles.
      sim.reelSpeed = Math.min(6, Math.max(0, (sim.tension - 1 - 13 * (sim.kite.mass + sim.kite.tailMass)) * 0.4));
      if (this.lineOut >= this.outLimit && this.grips.length === 0) this.stopReel();
    }
  }

  /** The reel turns while hands have the line: only what is slack before the first of them can go in. */
  private reelSlack(metres: number): void {
    const first = this.grips[0]!, a = first.at, h = this.hand;
    if (metres > 0) { this.feed(metres); return; }
    const spare = first.s - Math.hypot(a.x - h.x, a.y - h.y, a.z - h.z) * 1.002 - 0.01;
    const take = Math.min(-metres, Math.max(0, spare));
    for (const grip of this.grips) grip.s -= take;
  }

  private lift = 0;

  private beginReturn(): void {
    Object.assign(this.from, this.sim.position);
    this.stopReel();
    this.setPhase('returning');
    this.lift = 0;
  }

  /** How far up something has to go to be clear of whatever stands there. */
  private clearance(p: Readonly<Vec3>): number {
    let up = 0;
    while (up < 60 && this.blocked(p.x, p.y + up, p.z)) up += 1;
    return up;
  }

  private blocked(x: number, y: number, z: number): boolean {
    return this.sim.wind.solid?.(x, y, z, touch) ?? false;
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
    // Over the roofs, not through the houses.
    const need = this.clearance(p);
    this.lift += Math.max(-CLIMB * this.frame, Math.min(CLIMB * this.frame, need - this.lift));
    p.y += this.lift;
    sim.carry(p, this.launchYaw(), LAUNCH_LEAN);
    const a = sim.getAnchor();
    const reach = Math.hypot(p.x - a.x, p.y - a.y, p.z - a.z);
    sim.lineLength = Math.min(sim.line.maxLength, Math.max(LAUNCH_LENGTH, reach + 0.6));
    if (t >= 1) this.setPhase('ready');
  }

  private followHand(dt: number): void {
    // Spinning round on a desktop whips the hand; a real arm has a speed limit.
    const a = this.sim.getAnchor(), to = this.grips[this.grips.length - 1]?.at ?? this.hand;
    const dx = to.x - a.x, dy = to.y - a.y, dz = to.z - a.z;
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
    // Whatever moves the kite now sets the line length itself.
    if (phase !== 'flying' && phase !== 'fallen') { this.grips.length = 0; this.ropes.length = 0; }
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
    // A great kite is lifted clear of the ground, all of it.
    const yaw = this.launchYaw(), high = Math.max(LAUNCH_HEIGHT, 0.6 - 1.2 * this.sim.kite.tailY);
    // On this side of a house, if one stands in the way.
    let reach = 1;
    while (reach < LAUNCH_LENGTH - 0.8 && !this.blocked(this.hand.x - Math.sin(yaw) * (reach + 1), high, this.hand.z - Math.cos(yaw) * (reach + 1))) reach = Math.min(LAUNCH_LENGTH - 0.8, reach + 0.5);
    return {
      x: this.hand.x - Math.sin(yaw) * reach,
      y: high,
      z: this.hand.z - Math.cos(yaw) * reach,
    };
  }

  private moveToward(p: Vec3, to: Vec3, t: number): void {
    p.x += (to.x - p.x) * t;
    p.y += (to.y - p.y) * t;
    p.z += (to.z - p.z) * t;
  }
}
