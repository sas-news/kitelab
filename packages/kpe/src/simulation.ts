import { KITES } from './kites.js';
import type { Snag } from './tangle.js';
import { loadForce, loadOut } from './train.js';
import {
  DEFAULT_LINE,
  type Contact, type KiteConfig, type LineConfig, type Quat, type Vec3, type WindField,
} from './types.js';

export const FIXED_DT = 1 / 120;
const SUBSTEPS = 5;
const GRAVITY = 9.81;
const AIR_DENSITY = 1.225;
const MAX_FRAME = 0.1;
const SLACK_SWEEPS = 40;
/** Where lines cross: stiffness N/m, damping N·s/m, and the distance beyond which the pull grows no more. */
const SNAG = 160;
const SNAG_DRAG = 1.6;
const SNAG_REACH = 1.2;
const MAX_ROUNDS = 16;

const NOSE: Readonly<Vec3> = { x: 0, y: 1, z: 0 };
const SPAN: Readonly<Vec3> = { x: 1, y: 0, z: 0 };

interface SailStrip {
  /** Mid-chord point and unit normal in body axes. */
  x: number; y: number; z: number;
  nx: number; nz: number;
  area: number;
  chord: number;
}

export interface SimulationOptions {
  wind: WindField;
  kite?: Partial<KiteConfig>;
  line?: Partial<LineConfig>;
}

/** Interpolated state for drawing. The same object is reused every frame. */
export interface RenderState {
  position: Vec3;
  quaternion: Quat;
  /** xyz triples: node 0 is the flyer's hand, the last node is the bridle. */
  nodes: Float32Array;
}

/** How fast what is stuck in a wall or a roof is eased out of it, m/s. */
const EASE = 12;
/** And for a line this much more with each metre it is in, 1/s. */
const HASTE = 10;
/** The line is felt for walls and roofs about this often along it, metres, and at most so many times a segment. */
const CUT = 1.5, MAX_CUTS = 8;
const contact: Contact = { depth: 0, nx: 0, ny: 1, nz: 0 };

/**
 * Single-line kite: a rigid sail made of strips, towed by a chain of line
 * nodes. All motion comes from forces; there is no attitude assist.
 *
 * - Every strip sees its own air velocity (wind − strip motion). Weather-cocking,
 *   dihedral righting and rate damping therefore emerge from geometry.
 * - A chain of distance constraints is a tridiagonal system, so a taut line is
 *   solved exactly in one O(n) pass and the reported tension is the converged
 *   one. Segments can only pull.
 */
export class KiteSimulation {
  kite!: KiteConfig;
  readonly line: LineConfig;
  private readonly plainLine: Readonly<LineConfig>;
  readonly wind: WindField;

  time = 0;
  readonly position: Vec3 = { x: 0, y: 2, z: 0 };
  readonly velocity: Vec3 = { x: 0, y: 0, z: 0 };
  readonly quaternion: Quat = { x: 0, y: 0, z: 0, w: 1 };
  /** World-frame angular velocity. */
  readonly omega: Vec3 = { x: 0, y: 0, z: 0 };
  /** Line paid out, metres. */
  lineLength = 12;
  /** Line speed commanded by the reel; positive pays out. */
  reelSpeed = 0;
  /** Smoothed pull at the hand, newtons. */
  tension = 0;
  /** Air speed and angle of attack at the sail, for display. */
  airSpeed = 0;
  angleOfAttack = 0;
  /** True while any part of the kite touches the ground. */
  grounded = false;
  /** When true the kite is carried by hand: its pose is fixed and it feels no forces. */
  held = true;

  /** The line has snapped at the reel; the kite drifts off with it. */
  cut = false;

  /** Other lines this one is crossed with. Set before `advance`. */
  snags: readonly Snag[] = [];
  sailArea = 0;
  private strips: SailStrip[] = [];
  private corners: Vec3[] = [];
  private reach = 1;
  /** Air at every line node, refreshed once per fixed step. */
  private readonly nodeAir: Float64Array;
  private readonly n: number;
  private readonly p: Float64Array;
  private readonly v: Float64Array;
  private readonly q: Float64Array;
  private readonly lambda: Float64Array;
  private readonly dir: Float64Array;
  private readonly diag: Float64Array;
  private readonly off: Float64Array;
  private readonly rhs: Float64Array;
  private readonly gap: Float64Array;
  private readonly pivot: Float64Array;
  /** What is tied into the line, shared out to its nodes: weight, carried air, sail, drag. */
  private readonly hung: Float64Array;
  /** Inverse inertia of every node. */
  private readonly light: Float64Array;
  private hungMass = 0;
  private readonly taut: Uint8Array;
  private readonly flip: Uint8Array;
  private readonly anchor: Vec3 = { x: 0, y: 1, z: 0 };
  private readonly anchorTarget: Vec3 = { x: 0, y: 1, z: 0 };
  private accumulator = 0;
  private peak = 0;
  private readonly prevPosition: Vec3 = { x: 0, y: 0, z: 0 };
  private readonly prevQuaternion: Quat = { x: 0, y: 0, z: 0, w: 1 };
  private readonly prevNodes: Float64Array;
  private readonly render: RenderState;
  private readonly w: Vec3 = { x: 0, y: 0, z: 0 };
  private readonly a: Vec3 = { x: 0, y: 0, z: 0 };
  private readonly b: Vec3 = { x: 0, y: 0, z: 0 };
  private readonly noseDir: Vec3 = { x: 0, y: 0, z: 0 };
  private readonly spanDir: Vec3 = { x: 0, y: 0, z: 0 };
  private readonly force: Vec3 = { x: 0, y: 0, z: 0 };
  private readonly torque: Vec3 = { x: 0, y: 0, z: 0 };

  constructor(options: SimulationOptions) {
    this.line = { ...DEFAULT_LINE, ...options.line };
    this.plainLine = { ...this.line };
    this.wind = options.wind;
    if (!Number.isInteger(this.line.segments) || this.line.segments < 2) {
      throw new RangeError('The line needs at least 2 segments');
    }
    this.setKite({ ...KITES.diamond, ...options.kite });
    this.n = this.line.segments;
    const size = (this.n + 1) * 3;
    this.p = new Float64Array(size);
    this.q = new Float64Array(size);
    this.nodeAir = new Float64Array(size);
    this.v = new Float64Array(size);
    this.prevNodes = new Float64Array(size);
    this.dir = new Float64Array(this.n * 3);
    this.lambda = new Float64Array(this.n);
    this.diag = new Float64Array(this.n);
    this.off = new Float64Array(this.n);
    this.rhs = new Float64Array(this.n);
    this.gap = new Float64Array(this.n);
    this.pivot = new Float64Array(this.n);
    this.hung = new Float64Array((this.n + 1) * 4);
    this.light = new Float64Array(this.n + 1);
    this.taut = new Uint8Array(this.n);
    this.flip = new Uint8Array(this.n);
    this.render = {
      position: { x: 0, y: 0, z: 0 },
      quaternion: { x: 0, y: 0, z: 0, w: 1 },
      nodes: new Float32Array(size),
    };
    this.place({ x: 0, y: 2, z: -11 }, 0);
  }

  /** Swap the kite on the end of the line. Call `place` or `carry` afterwards. */
  setKite(kite: KiteConfig): void {
    if (!(kite.mass > 0)) throw new RangeError('Kite mass must be positive');
    this.kite = kite;
    const line = kite.lineWeight ?? 1;
    this.line.density = this.plainLine.density * line;
    this.line.diameter = this.plainLine.diameter * Math.sqrt(line);
    this.hungMass = (kite.loads ?? []).reduce((sum, l) => sum + l.mass, 0);
    this.strips = buildStrips(kite);
    this.sailArea = this.strips.reduce((sum, s) => sum + s.area, 0);
    this.corners = kite.wings.flatMap((w) => [0, 1].flatMap((e) => [w.top[e]!, w.bottom[e]!].flatMap((y) =>
      (w.x[e] === 0 ? [1] : [1, -1]).map((side) => ({ x: side * w.x[e]!, y, z: w.z[e]! })))));
    this.reach = Math.max(...this.corners.map((c) => Math.hypot(c.x, c.y, c.z))) + 0.05;
  }

  /** Put the kite somewhere, at rest, leaning `lean` radians into the wind about its spar. */
  place(position: Vec3, yaw = 0, lean = 0.5): void {
    copy(this.position, position);
    this.setAttitude(yaw, lean);
    zero(this.velocity);
    zero(this.omega);
    this.tension = 0;
    this.cut = false;
    this.layLine();
    this.savePrevious();
  }

  /** Hold the kite by hand at a pose; the line stays physical. Call `letGo` to fly. */
  carry(position: Readonly<Vec3>, yaw = 0, lean = 0.5): void {
    this.held = true;
    this.grounded = false;
    if (this.cut) { this.cut = false; this.layLine(); }
    copy(this.position, position);
    this.setAttitude(yaw, lean);
    zero(this.velocity);
    zero(this.omega);
  }

  /** As `carry`, but in whatever attitude the hand has it. */
  carryPose(position: Readonly<Vec3>, q: Readonly<Quat>): void {
    if (!Number.isFinite(position.x + position.y + position.z + q.x + q.y + q.z + q.w)) return;
    this.carry(position);
    this.quaternion.x = q.x; this.quaternion.y = q.y; this.quaternion.z = q.z; this.quaternion.w = q.w;
    normalizeQuat(this.quaternion);
  }

  /** Release the kite, with the speed the hand gave it. */
  letGo(velocity?: Readonly<Vec3>): void {
    this.held = false;
    if (velocity) copy(this.velocity, velocity);
  }

  /** Move the hand. The simulation sweeps there over the next step, so tugs are felt. */
  setAnchor(x: number, y: number, z: number): void {
    if (!Number.isFinite(x + y + z)) return;
    this.anchorTarget.x = x;
    this.anchorTarget.y = Math.max(0.1, y);
    this.anchorTarget.z = z;
  }

  /** Jump the hand without dragging the line (spawn, reset). */
  teleportAnchor(x: number, y: number, z: number): void {
    this.setAnchor(x, y, z);
    copy(this.anchor, this.anchorTarget);
    this.layLine();
    this.savePrevious();
  }

  /**
   * The line is now held somewhere else along itself: take the shape and speed given for
   * t = 0 (the hand) to 1 (the kite), so that changing grip does not tug.
   */
  rehang(length: number, sample: (t: number, position: Vec3, velocity: Vec3) => void): void {
    const { p, v, n } = this, at = { x: 0, y: 0, z: 0 }, speed = { x: 0, y: 0, z: 0 };
    const next = new Float64Array(p.length), fast = new Float64Array(v.length);
    for (let i = 0; i <= n; i += 1) {
      sample(i / n, at, speed);
      next.set([at.x, at.y, at.z], i * 3);
      fast.set([speed.x, speed.y, speed.z], i * 3);
    }
    p.set(next);
    v.set(fast);
    this.lineLength = clamp(length, this.line.minLength, this.line.maxLength);
    this.setAnchor(p[0]!, p[1]!, p[2]!);
    copy(this.anchor, this.anchorTarget);
    this.prevNodes.set(p);
  }

  /** Go on from a flight as seen from outside: pose, speed, and the line as given for `rehang`. */
  resume(position: Readonly<Vec3>, q: Readonly<Quat>, velocity: Readonly<Vec3>, length: number, sample: (t: number, position: Vec3, velocity: Vec3) => void): void {
    this.carryPose(position, q);
    this.cut = false;
    this.rehang(length, sample);
    this.savePrevious();
    this.letGo(velocity);
  }

  /** Line node `i` and its speed; may be fractional. */
  lineAt(i: number, position: Vec3, velocity: Vec3): void {
    const { p, v, n } = this;
    const a = Math.min(n - 1, Math.max(0, Math.floor(i))), t = Math.min(1, Math.max(0, i - a)), j = a * 3;
    const mix = (s: Float64Array, k: number) => s[j + k]! + (s[j + 3 + k]! - s[j + k]!) * t;
    position.x = mix(p, 0); position.y = mix(p, 1); position.z = mix(p, 2);
    velocity.x = mix(v, 0); velocity.y = mix(v, 1); velocity.z = mix(v, 2);
  }

  getAnchor(): Readonly<Vec3> {
    return this.anchor;
  }

  /** Advance by a render frame. Returns the number of fixed steps taken. */
  advance(frameSeconds: number): number {
    if (!Number.isFinite(frameSeconds) || frameSeconds < 0) return 0;
    this.accumulator += Math.min(frameSeconds, MAX_FRAME);
    const steps = Math.floor(this.accumulator / FIXED_DT + 1e-9);
    const ax = this.anchor.x, ay = this.anchor.y, az = this.anchor.z;
    for (let i = 1; i <= steps; i += 1) {
      // A render frame may span several steps: glide the hand across all of them.
      const t = i / steps;
      this.fixedStep(
        ax + (this.anchorTarget.x - ax) * t,
        ay + (this.anchorTarget.y - ay) * t,
        az + (this.anchorTarget.z - az) * t,
      );
    }
    this.accumulator = Math.max(0, this.accumulator - steps * FIXED_DT);
    return steps;
  }

  getRenderState(): RenderState {
    const t = Math.min(1, this.accumulator / FIXED_DT);
    const r = this.render;
    const a = this.prevPosition, b = this.position;
    r.position.x = a.x + (b.x - a.x) * t;
    r.position.y = a.y + (b.y - a.y) * t;
    r.position.z = a.z + (b.z - a.z) * t;
    const p = this.prevQuaternion, q = this.quaternion;
    const s = p.x * q.x + p.y * q.y + p.z * q.z + p.w * q.w < 0 ? -1 : 1;
    r.quaternion.x = p.x + (q.x * s - p.x) * t;
    r.quaternion.y = p.y + (q.y * s - p.y) * t;
    r.quaternion.z = p.z + (q.z * s - p.z) * t;
    r.quaternion.w = p.w + (q.w * s - p.w) * t;
    normalizeQuat(r.quaternion);
    for (let i = 0; i < r.nodes.length; i += 1) {
      r.nodes[i] = this.prevNodes[i]! + (this.p[i]! - this.prevNodes[i]!) * t;
    }
    return r;
  }

  private fixedStep(ax: number, ay: number, az: number): void {
    this.savePrevious();
    const l = this.line;
    this.lineLength = clamp(this.lineLength + this.reelSpeed * FIXED_DT, l.minLength, l.maxLength);
    const h = FIXED_DT / SUBSTEPS;
    for (let i = 0; i < this.n; i += 1) {
      const j = i * 3, air = this.wind.sample(this.p[j]!, this.p[j + 1]!, this.p[j + 2]!, this.time, this.w);
      this.nodeAir[j] = air.x; this.nodeAir[j + 1] = air.y; this.nodeAir[j + 2] = air.z;
    }
    const sx = this.anchor.x, sy = this.anchor.y, sz = this.anchor.z;
    let pull = 0;
    for (let i = 1; i <= SUBSTEPS; i += 1) {
      const t = i / SUBSTEPS;
      this.anchor.x = sx + (ax - sx) * t;
      this.anchor.y = sy + (ay - sy) * t;
      this.anchor.z = sz + (az - sz) * t;
      this.substep(h);
      pull += this.lambda[0]! / (h * h);
    }
    // ~60 ms smoothing: what a hand (or a reel clutch) would respond to.
    this.tension += (pull / SUBSTEPS - this.tension) * (1 - Math.exp(-FIXED_DT / 0.06));
    if (this.tension > l.strength && !this.held) this.cut = true;
    this.time += FIXED_DT;
    const check = this.position.x + this.position.y + this.position.z + this.quaternion.w + this.omega.x;
    if (!Number.isFinite(check)) throw new Error('Kite simulation diverged');
    // While somebody carries the kite, the line can come to grief by itself: it is laid out anew.
    let line = this.tension;
    for (let i = 0; i < this.p.length; i += 1) line += this.p[i]! + this.v[i]!;
    if (!Number.isFinite(line)) { this.tension = 0; this.layLine(); this.savePrevious(); }
  }

  private substep(h: number): void {
    const k = this.kite;
    const { position: x, velocity: v, omega, quaternion: q } = this;
    if (this.held) {
      zero(v);
      zero(omega);
    } else {
      this.computeForces();
      const inertialMass = k.mass + k.addedMass;
      v.x += this.force.x * h / inertialMass;
      v.y += this.force.y * h / inertialMass;
      v.z += this.force.z * h / inertialMass;
      // Euler's equations in body axes.
      const w = rotateInv(q, omega, this.a);
      const m = rotateInv(q, this.torque, this.b);
      const I = k.inertia;
      const wx = w.x + h * (m.x - (I.z - I.y) * w.y * w.z) / I.x;
      const wy = w.y + h * (m.y - (I.x - I.z) * w.z * w.x) / I.y;
      const wz = w.z + h * (m.z - (I.y - I.x) * w.x * w.y) / I.z;
      w.x = wx; w.y = wy; w.z = wz;
      rotate(q, w, omega);
      x.x += v.x * h; x.y += v.y * h; x.z += v.z * h;
      turn(q, omega.x * h, omega.y * h, omega.z * h);
    }
    // Sustained pull only: a single jerk must not make the line heavy.
    let pull = 0;
    for (let i = 0; i < this.n; i += 1) pull = Math.max(pull, this.lambda[i]! / (h * h));
    this.peak += (pull - this.peak) * (1 - Math.exp(-h / 0.03));
    this.integrateNodes(h);
    this.solveLine(h);
    if (!this.held) this.collideKite(h);
  }

  /** Gravity, sail and tail loads at the current state. */
  private computeForces(): void {
    const k = this.kite;
    const { position: x, velocity: v, omega, quaternion: q, force: f, torque: t } = this;
    f.x = 0; f.y = -k.mass * GRAVITY; f.z = 0;
    zero(t);
    const nose = rotate(q, NOSE, this.noseDir);
    const span = rotate(q, SPAN, this.spanDir);
    const pitchRate = omega.x * span.x + omega.y * span.y + omega.z * span.z;
    let speedSum = 0;
    let alphaSum = 0;
    const r = this.a, normal = this.b;
    for (const s of this.strips) {
      r.x = s.x; r.y = s.y; r.z = s.z;
      rotate(q, r, r);
      const air = this.wind.sample(x.x + r.x, x.y + r.y, x.z + r.z, this.time, this.w);
      normal.x = s.nx; normal.y = 0; normal.z = s.nz;
      rotate(q, normal, normal);
      const mx = air.x - v.x, my = air.y - v.y, mz = air.z - v.z;
      const flow = Math.sqrt(mx * mx + my * my + mz * mz);
      if (flow < 1e-6) continue;
      // Edge-on air loads the front of the sail, broadside air loads it evenly:
      // the centre of pressure moves from quarter chord to mid chord.
      const along = clamp((mx * nose.x + my * nose.y + mz * nose.z) / flow, -1, 1);
      for (let i = -1; i <= 1; i += 1) {
        const share = 1 / 3 - 0.32 * along * i;
        r.x = s.x; r.y = s.y + i * s.chord / 3; r.z = s.z;
        rotate(q, r, r);
        // Each patch is pushed only against its own motion through the air, so the
        // sail can never gain energy in still air however it tumbles.
        const ux = mx - (omega.y * r.z - omega.z * r.y);
        const uy = my - (omega.z * r.x - omega.x * r.z);
        const uz = mz - (omega.x * r.y - omega.y * r.x);
        const speed = Math.sqrt(ux * ux + uy * uy + uz * uz);
        if (speed < 1e-6) continue;
        const sin = (ux * normal.x + uy * normal.y + uz * normal.z) / speed;
        // The sail only holds its shape with air on its face; from behind it luffs.
        const fill = sin < 0 || k.stiff ? 1 : 0.55;
        const cn = fill * k.normalMax * Math.tanh(k.normalSlope / k.normalMax * sin);
        const load = 0.5 * AIR_DENSITY * speed * speed * s.area * share;
        const drag = load * k.skinDrag / speed;
        addForceAt(f, t, r,
          load * cn * normal.x + drag * ux,
          load * cn * normal.y + drag * uy,
          load * cn * normal.z + drag * uz);
        speedSum += speed * s.area / 3;
      }
      alphaSum += Math.acos(clamp(along, -1, 1)) * s.area;
      // Air carried round a pitching plate resists the rotation (thin-aerofoil
      // apparent-mass couple). Without it a tethered sail porpoises endlessly.
      const couple = -k.pitchDamping * Math.PI / 16 * AIR_DENSITY * s.chord * s.chord * s.area * flow * pitchRate;
      t.x += couple * span.x; t.y += couple * span.y; t.z += couple * span.z;
    }
    this.airSpeed = speedSum / this.sailArea;
    this.angleOfAttack = Math.PI - alphaSum / this.sailArea;

    r.x = 0; r.y = k.tailY; r.z = 0;
    rotate(q, r, r);
    const air = this.wind.sample(x.x + r.x, x.y + r.y, x.z + r.z, this.time, this.w);
    const ux = air.x - (v.x + omega.y * r.z - omega.z * r.y);
    const uy = air.y - (v.y + omega.z * r.x - omega.x * r.z);
    const uz = air.z - (v.z + omega.x * r.y - omega.y * r.x);
    const drag = 0.5 * AIR_DENSITY * k.tailDragArea * Math.sqrt(ux * ux + uy * uy + uz * uz);
    addForceAt(f, t, r, drag * ux, drag * uy - k.tailMass * GRAVITY, drag * uz);
  }

  /**
   * Inertia of one line node. A light node on a short, hard-pulled segment swings
   * sideways faster than the step can follow and would rattle from side to side,
   * so its inertia (never its weight or drag) has a floor that grows with the pull.
   */
  private nodeMass(h: number): number {
    const rest = this.lineLength / this.n;
    const floor = Math.min(3 * this.peak * h * h / rest, 0.3 * (this.kite.mass + this.hungMass) / this.n);
    return Math.max(this.line.density * rest, floor);
  }

  /** Share the loads out to the nodes on either side of where they are tied. */
  private hangLoads(): void {
    const { hung, n, kite: { loads }, lineLength } = this;
    if (!loads || loads.length === 0) { if (this.hungMass === 0) hung.fill(0); return; }
    hung.fill(0);
    for (const load of loads) {
      const out = loadOut(load, lineLength);
      if (out <= 0) continue;
      const f = (lineLength - load.at) / lineLength * n, i = Math.min(n - 1, Math.floor(f)), t = f - i;
      // Neither the hand nor the kite itself takes a share.
      const upper = i + 1 >= n ? 0 : i === 0 ? 1 : t;
      for (const [node, part] of [[i, 1 - upper], [i + 1, upper]] as const) {
        const j = node * 4, share = part * out;
        hung[j] = hung[j]! + share * load.mass;
        hung[j + 1] = hung[j + 1]! + share * load.addedMass;
        hung[j + 2] = hung[j + 2]! + share * load.area;
        hung[j + 3] = hung[j + 3]! + share * load.drag;
      }
    }
  }

  private integrateNodes(h: number): void {
    const { p, q, v, n, line, nodeAir } = this;
    const first = this.cut ? 0 : 1;
    const seg = this.lineLength / n;
    const bare = this.nodeMass(h), { hung, light, force: pull } = this;
    this.hangLoads();
    for (let i = 0; i <= n; i += 1) light[i] = 1 / (bare + hung[i * 4]! + hung[i * 4 + 1]!);
    const weight = line.density * seg;
    const drag = 0.5 * AIR_DENSITY * line.dragCoefficient * line.diameter * seg;
    q.set(p);
    for (let i = first; i < n; i += 1) {
      const j = i * 3, b = i === 0 ? 0 : j - 3;
      let tx = p[j + 3]! - p[b]!, ty = p[j + 4]! - p[b + 1]!, tz = p[j + 5]! - p[b + 2]!;
      const tl = Math.sqrt(tx * tx + ty * ty + tz * tz) || 1;
      tx /= tl; ty /= tl; tz /= tl;
      let ux = nodeAir[j]! - v[j]!, uy = nodeAir[j + 1]! - v[j + 1]!, uz = nodeAir[j + 2]! - v[j + 2]!;
      const along = 0.97 * (ux * tx + uy * ty + uz * tz);
      ux -= along * tx; uy -= along * ty; uz -= along * tz;
      const w = light[i]!, k = i * 4, fall = GRAVITY * h * (weight + hung[k]!) * w;
      if (hung[k + 2]! + hung[k + 3]! > 0) {
        loadForce(hung[k + 2]!, hung[k + 3]!, nodeAir[j]! - v[j]!, nodeAir[j + 1]! - v[j + 1]!, nodeAir[j + 2]! - v[j + 2]!, pull);
        // The air can bring a thing along with it, and never throw it past: jerked hard, it would else swing wider with every step.
        const push = h * w * Math.hypot(pull.x, pull.y, pull.z), most = 0.5 * Math.hypot(nodeAir[j]! - v[j]!, nodeAir[j + 1]! - v[j + 1]!, nodeAir[j + 2]! - v[j + 2]!);
        const g = push > most ? h * w * most / push : h * w;
        v[j] = v[j]! + g * pull.x; v[j + 1] = v[j + 1]! + g * pull.y; v[j + 2] = v[j + 2]! + g * pull.z;
      }
      const rate = drag * w * Math.sqrt(ux * ux + uy * uy + uz * uz);
      // Implicit in the drag rate so a very light line stays stable in strong wind.
      const g = h * rate / (1 + h * rate);
      v[j] = v[j]! + g * ux;
      v[j + 1] = v[j + 1]! + g * uy - fall;
      v[j + 2] = v[j + 2]! + g * uz;
      p[j] = p[j]! + v[j]! * h;
      p[j + 1] = p[j + 1]! + v[j + 1]! * h;
      p[j + 2] = p[j + 2]! + v[j + 2]! * h;
    }
    if (!this.cut) for (const snag of this.snags) this.press(snag, h);
    if (!this.cut) { p[0] = this.anchor.x; p[1] = this.anchor.y; p[2] = this.anchor.z; }
  }

  /** Hold the line against another one: a spring to where they meet, taken implicitly as the nodes weigh next to nothing. */
  private press(snag: Snag, h: number): void {
    const { p, v, n, light } = this, f = clamp(snag.along, 0, 1) * n, i = Math.min(n - 1, Math.floor(f)), t = f - i, j = i * 3;
    const a = i === 0 ? 0 : 1 - t, b = i + 1 >= n ? 0 : i === 0 ? 1 : t, w = a * a * light[i]! + b * b * light[i + 1]!;
    if (w <= 0) return;
    const k = SNAG * snag.grip, scale = 1 / (1 + h * w * (SNAG_DRAG + h * k)), to = [snag.x, snag.y, snag.z], own = [snag.vx, snag.vy, snag.vz];
    let far = 0;
    for (let c = 0; c < 3; c += 1) { to[c] = to[c]! - (p[j + c]! * (1 - t) + p[j + 3 + c]! * t); far += to[c]! ** 2; }
    // However far off, it never pulls harder than a line can take.
    const soft = Math.min(1, SNAG_REACH / Math.sqrt(Math.max(far, 1e-12)));
    for (let c = 0; c < 3; c += 1) {
      const speed = a * v[j + c]! + b * v[j + 3 + c]! - own[c]!, push = (k * soft * to[c]! - SNAG_DRAG * snag.grip * speed) * scale * h;
      for (const [node, share] of [[j, a], [j + 3, b]] as const) {
        const dv = push * share * light[node / 3]!;
        v[node + c] = v[node + c]! + dv;
        p[node + c] = p[node + c]! + dv * h;
      }
    }
    // The spot goes on with the lines through the steps of a frame.
    snag.x += snag.vx * h; snag.y += snag.vy * h; snag.z += snag.vz * h;
  }

  /**
   * Pull-only distance chain, including the kite's rotation. A taut line is one
   * exact tridiagonal solve; with slack in it, every taut run is one, and an
   * active-set loop settles which segments those are.
   */
  private solveLine(h: number): void {
    const { p, q, v, n, dir, lambda, diag, off, rhs, gap, pivot, light, kite: k, position: x, quaternion: quat } = this;
    const rest = this.lineLength / n;
    const handW = this.cut ? light[0]! : 0;
    const compliance = rest / this.line.stiffness / (h * h);
    const kiteW = this.held ? 0 : 1 / (k.mass + k.addedMass);
    const end = n * 3;
    const r = rotate(quat, k.bridle, this.a);
    p[end] = x.x + r.x; p[end + 1] = x.y + r.y; p[end + 2] = x.z + r.z;

    for (let i = 0; i < n; i += 1) {
      const j = i * 3;
      const dx = p[j + 3]! - p[j]!, dy = p[j + 4]! - p[j + 1]!, dz = p[j + 5]! - p[j + 2]!;
      const len = Math.sqrt(dx * dx + dy * dy + dz * dz) || 1e-9;
      dir[j] = dx / len; dir[j + 1] = dy / len; dir[j + 2] = dz / len;
      gap[i] = len - rest;
    }
    // Angular part of the kite's response to a pull along the last segment.
    const e = end - 3;
    const lx = dir[e]!, ly = dir[e + 1]!, lz = dir[e + 2]!;
    const arm = this.b;
    arm.x = r.y * lz - r.z * ly; arm.y = r.z * lx - r.x * lz; arm.z = r.x * ly - r.y * lx;
    const ax = arm.x, ay = arm.y, az = arm.z;
    rotateInv(quat, arm, arm);
    arm.x /= k.inertia.x; arm.y /= k.inertia.y; arm.z /= k.inertia.z;
    rotate(quat, arm, arm);
    const spinW = this.held ? 0 : ax * arm.x + ay * arm.y + az * arm.z;

    for (let i = 0; i < n; i += 1) {
      const j = i * 3;
      const wa = i === 0 ? handW : light[i]!;
      const wb = i === n - 1 ? kiteW + spinW : light[i + 1]!;
      diag[i] = wa + wb + compliance;
      off[i] = i < n - 1
        ? -light[i + 1]! * (dir[j]! * dir[j + 3]! + dir[j + 1]! * dir[j + 4]! + dir[j + 2]! * dir[j + 5]!)
        : 0;
    }
    // Which segments pull is part of the answer: solve for a guess, drop those that would
    // have to push, take back those that would be overstretched, until the guess holds.
    const { taut } = this;
    taut.fill(1);
    let settled = false;
    for (let round = 0; round < MAX_ROUNDS && !settled; round += 1) {
      for (let i = 0; i < n; i += 1) {
        if (!taut[i]) { pivot[i] = 1; rhs[i] = 0; continue; }
        const m = i > 0 && taut[i - 1] ? off[i - 1]! / pivot[i - 1]! : 0;
        pivot[i] = diag[i]! - (m === 0 ? 0 : m * off[i - 1]!);
        rhs[i] = gap[i]! - (m === 0 ? 0 : m * rhs[i - 1]!);
      }
      for (let i = n - 1; i >= 0; i -= 1) {
        lambda[i] = taut[i]
          ? (rhs[i]! - (i < n - 1 && taut[i + 1] ? off[i]! * lambda[i + 1]! : 0)) / pivot[i]!
          : 0;
      }
      settled = true;
      for (let i = 0; i < n; i += 1) {
        let pulls = lambda[i]! > 0;
        if (!taut[i]) {
          let need = gap[i]!;
          if (i > 0) need -= off[i - 1]! * lambda[i - 1]!;
          if (i < n - 1) need -= off[i]! * lambda[i + 1]!;
          pulls = need > 1e-9;
        }
        if (pulls !== (taut[i] === 1)) { this.flip[i] = 1; settled = false; } else this.flip[i] = 0;
      }
      if (!settled) for (let i = 0; i < n; i += 1) if (this.flip[i]) taut[i] = taut[i] ? 0 : 1;
    }
    if (!settled) {
      // A sharply folded line can cycle; relax the last guess instead.
      for (let i = 0; i < n; i += 1) lambda[i] = Math.max(0, lambda[i]!);
      for (let sweep = 0; sweep < SLACK_SWEEPS; sweep += 1) {
        let change = 0;
        for (let k2 = 0; k2 < n; k2 += 1) {
          const i = sweep % 2 ? n - 1 - k2 : k2;
          let need = gap[i]!;
          if (i > 0) need -= off[i - 1]! * lambda[i - 1]!;
          if (i < n - 1) need -= off[i]! * lambda[i + 1]!;
          const next = Math.max(0, need / diag[i]!);
          change = Math.max(change, Math.abs(next - lambda[i]!) * diag[i]!);
          lambda[i] = next;
        }
        if (change < 1e-6) break;
      }
    }

    for (let i = 0; i < n; i += 1) {
      const j = i * 3;
      const l = lambda[i]!;
      if (i > 0 || this.cut) {
        p[j] = p[j]! + light[i]! * l * dir[j]!;
        p[j + 1] = p[j + 1]! + light[i]! * l * dir[j + 1]!;
        p[j + 2] = p[j + 2]! + light[i]! * l * dir[j + 2]!;
      }
      if (i < n - 1) {
        p[j + 3] = p[j + 3]! - light[i + 1]! * l * dir[j]!;
        p[j + 4] = p[j + 4]! - light[i + 1]! * l * dir[j + 1]!;
        p[j + 5] = p[j + 5]! - light[i + 1]! * l * dir[j + 2]!;
      }
    }
    const friction = Math.exp(-6 * h);
    for (let i = this.cut ? 0 : 1; i < n; i += 1) {
      const j = i * 3;
      if (p[j + 1]! < 0.02) p[j + 1] = 0.02;
      const keep = p[j + 1]! <= 0.021 ? friction : 1;
      v[j] = keep * (p[j]! - q[j]!) / h;
      v[j + 1] = (p[j + 1]! - q[j + 1]!) / h;
      v[j + 2] = keep * (p[j + 2]! - q[j + 2]!) / h;
    }
    if (this.wind.solid) this.collideLine(h, friction);

    if (this.held) return;
    const l = lambda[n - 1]!;
    const move = -kiteW * l;
    x.x += move * lx; x.y += move * ly; x.z += move * lz;
    this.velocity.x += move * lx / h;
    this.velocity.y += move * ly / h;
    this.velocity.z += move * lz / h;
    turn(quat, -arm.x * l, -arm.y * l, -arm.z * l);
    this.omega.x -= arm.x * l / h;
    this.omega.y -= arm.y * l / h;
    this.omega.z -= arm.z * l / h;
    const tow = rotate(quat, k.bridle, this.a);
    p[end] = x.x + tow.x; p[end + 1] = x.y + tow.y; p[end + 2] = x.z + tow.z;
  }

  /** The line lies against walls and roofs anywhere along it, not only at its nodes: the deepest spot of every segment is pushed out by moving both its ends. */
  private collideLine(h: number, friction: number): void {
    const { p, v, n, wind } = this, cuts = Math.min(MAX_CUTS, Math.max(1, Math.ceil(this.lineLength / n / CUT)));
    for (let i = 0; i < n; i += 1) {
      const j = i * 3;
      let deepest = 0, at = 0, nx = 0, ny = 0, nz = 0;
      for (let c = i === 0 ? 1 : 0; c < cuts; c += 1) {
        const t = c / cuts;
        if (!wind.solid!(p[j]! + (p[j + 3]! - p[j]!) * t, p[j + 1]! + (p[j + 4]! - p[j + 1]!) * t, p[j + 2]! + (p[j + 5]! - p[j + 2]!) * t, contact, true) || contact.depth <= deepest) continue;
        deepest = contact.depth; at = t; nx = contact.nx; ny = contact.ny; nz = contact.nz;
      }
      if (deepest <= 0) continue;
      // Eased out rather than thrown out, and dragged along the edge it lies on. Neither the hand nor the kite gives way here.
      const a = i === 0 && !this.cut ? 0 : 1 - at, b = i + 1 === n ? 0 : at, w = a * a + b * b;
      if (w < 1e-3) continue;
      // The further a hard pull has drawn it in, the faster it comes out.
      const pace = (EASE + HASTE * deepest) * h, push = Math.min(deepest, pace) / w;
      for (const [k, share] of [[j, a], [j + 3, b]] as const) {
        if (share === 0) continue;
        const into = Math.min(0, v[k]! * nx + v[k + 1]! * ny + v[k + 2]! * nz) * share, keep = 1 - (1 - friction) * share, move = Math.min(push * share, 2 * pace);
        p[k] = p[k]! + nx * move; p[k + 1] = p[k + 1]! + ny * move; p[k + 2] = p[k + 2]! + nz * move;
        v[k] = keep * (v[k]! - into * nx); v[k + 1] = keep * (v[k + 1]! - into * ny); v[k + 2] = keep * (v[k + 2]! - into * nz);
      }
    }
  }

  /** Inelastic, frictional contact at the corners of the frame, with the ground and whatever stands on it. */
  private collideKite(h: number): void {
    const { position: x } = this;
    this.grounded = false;
    const low = x.y <= this.reach;
    if (!low && !this.wind.solid) return;
    for (const c of this.corners) {
      const r = rotate(this.quaternion, c, this.a);
      const depth = 0.02 - (x.y + r.y);
      if (low && depth >= 0) { x.y += depth; this.strike(r, 0, 1, 0, h); }
      if (!this.wind.solid?.(x.x + r.x, x.y + r.y, x.z + r.z, contact)) continue;
      const { nx, ny, nz } = contact, push = Math.min(contact.depth, EASE * h);
      x.x += nx * push; x.y += ny * push; x.z += nz * push;
      this.strike(r, nx, ny, nz, h);
    }
    if (this.grounded) {
      const damp = Math.exp(-3 * h), { omega } = this;
      omega.x *= damp; omega.y *= damp; omega.z *= damp;
    }
  }

  /** The point `r` of the kite is stopped by a surface that faces `n`, and rubs along it. */
  private strike(r: Vec3, nx: number, ny: number, nz: number, h: number): void {
    const { velocity: v, omega, quaternion: q, kite: k } = this, w = 1 / (k.mass + k.addedMass);
    this.grounded = true;
    const vx = v.x + omega.y * r.z - omega.z * r.y;
    const vy = v.y + omega.z * r.x - omega.x * r.z;
    const vz = v.z + omega.x * r.y - omega.y * r.x;
    const into = vx * nx + vy * ny + vz * nz, sx = vx - into * nx, sy = vy - into * ny, sz = vz - into * nz;
    const lever = r.x * r.x + r.y * r.y + r.z * r.z;
    const jn = into < 0 ? -into / (w + lever / 0.075) : 0;
    const slide = Math.hypot(sx, sy, sz);
    const jt = slide > 1e-6 ? Math.min(0.6 * jn + 0.3 * h * k.mass * GRAVITY * Math.max(0, ny), slide / (w + lever / 0.075)) / slide : 0;
    const fx = jn * nx - jt * sx, fy = jn * ny - jt * sy, fz = jn * nz - jt * sz;
    v.x += w * fx; v.y += w * fy; v.z += w * fz;
    const b = this.b;
    b.x = r.y * fz - r.z * fy; b.y = r.z * fx - r.x * fz; b.z = r.x * fy - r.y * fx;
    rotateInv(q, b, b);
    b.x /= k.inertia.x; b.y /= k.inertia.y; b.z /= k.inertia.z;
    rotate(q, b, b);
    omega.x += b.x; omega.y += b.y; omega.z += b.z;
  }

  private setAttitude(yaw: number, lean: number): void {
    const cy = Math.cos(yaw / 2), sy = Math.sin(yaw / 2);
    const cx = Math.cos(lean / 2), sx = Math.sin(lean / 2);
    this.quaternion.x = cy * sx;
    this.quaternion.y = sy * cx;
    this.quaternion.z = -sy * sx;
    this.quaternion.w = cy * cx;
  }

  private layLine(): void {
    const { p, v, n } = this;
    const tow = rotate(this.quaternion, this.kite.bridle, this.a);
    const ex = this.position.x + tow.x, ey = this.position.y + tow.y, ez = this.position.z + tow.z;
    const s = this.anchor;
    for (let i = 0; i <= n; i += 1) {
      const t = i / n;
      p[i * 3] = s.x + (ex - s.x) * t;
      p[i * 3 + 1] = Math.max(0.02, s.y + (ey - s.y) * t);
      p[i * 3 + 2] = s.z + (ez - s.z) * t;
    }
    v.fill(0);
    this.lambda.fill(0);
    this.peak = 0;
  }

  private savePrevious(): void {
    copy(this.prevPosition, this.position);
    const a = this.prevQuaternion, b = this.quaternion;
    a.x = b.x; a.y = b.y; a.z = b.z; a.w = b.w;
    this.prevNodes.set(this.p);
  }
}

/** Two strips per wing, mirrored: the inner one feels the spine's air, the outer one the tip's. */
function buildStrips(k: KiteConfig): SailStrip[] {
  const strips: SailStrip[] = [];
  for (const w of k.wings) {
    const dx = w.x[1] - w.x[0], dz = w.z[1] - w.z[0], width = Math.hypot(dx, dz);
    for (const t of [0.25, 0.75]) {
      const at = (v: readonly [number, number]) => v[0] + (v[1] - v[0]) * t;
      const top = at(w.top), bottom = at(w.bottom);
      for (const side of [1, -1]) {
        strips.push({
          x: side * at(w.x), y: (top + bottom) / 2, z: at(w.z),
          nx: -side * dz / width, nz: dx / width,
          chord: top - bottom, area: (top - bottom) * width / 2,
        });
      }
    }
  }
  return strips;
}

function addForceAt(f: Vec3, t: Vec3, r: Vec3, x: number, y: number, z: number): void {
  f.x += x; f.y += y; f.z += z;
  t.x += r.y * z - r.z * y;
  t.y += r.z * x - r.x * z;
  t.z += r.x * y - r.y * x;
}

function clamp(v: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, v));
}
function copy(a: Vec3, b: Readonly<Vec3>): void { a.x = b.x; a.y = b.y; a.z = b.z; }
function zero(a: Vec3): void { a.x = 0; a.y = 0; a.z = 0; }

/** out = q · v · q⁻¹; `out` may alias `v`. */
export function rotate(q: Quat, v: Readonly<Vec3>, out: Vec3): Vec3 {
  const { x, y, z } = v;
  const tx = 2 * (q.y * z - q.z * y), ty = 2 * (q.z * x - q.x * z), tz = 2 * (q.x * y - q.y * x);
  out.x = x + q.w * tx + q.y * tz - q.z * ty;
  out.y = y + q.w * ty + q.z * tx - q.x * tz;
  out.z = z + q.w * tz + q.x * ty - q.y * tx;
  return out;
}
export function rotateInv(q: Quat, v: Readonly<Vec3>, out: Vec3): Vec3 {
  const { x, y, z } = v;
  const tx = 2 * (q.z * y - q.y * z), ty = 2 * (q.x * z - q.z * x), tz = 2 * (q.y * x - q.x * y);
  out.x = x + q.w * tx - q.y * tz + q.z * ty;
  out.y = y + q.w * ty - q.z * tx + q.x * tz;
  out.z = z + q.w * tz - q.x * ty + q.y * tx;
  return out;
}
/** Apply a small world-frame rotation vector. */
function turn(q: Quat, x: number, y: number, z: number): void {
  const { x: a, y: b, z: c, w } = q;
  q.x = a + 0.5 * (x * w + y * c - z * b);
  q.y = b + 0.5 * (y * w + z * a - x * c);
  q.z = c + 0.5 * (z * w + x * b - y * a);
  q.w = w - 0.5 * (x * a + y * b + z * c);
  normalizeQuat(q);
}
function normalizeQuat(q: Quat): void {
  const l = 1 / Math.sqrt(q.x * q.x + q.y * q.y + q.z * q.z + q.w * q.w);
  q.x *= l; q.y *= l; q.z *= l; q.w *= l;
}
