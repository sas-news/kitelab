import type { Vec3 } from './types.js';

/** One line held against another: where along the flying line (0 the hand, 1 the kite), and to what point. */
export interface Snag { along: number; x: number; y: number; z: number; /** How that point moves, m/s. */ vx: number; vy: number; vz: number; /** 0–1: how firmly, as the lines come together. */ grip: number }

const SAMPLES = 24;
/** Metres per second a crossing creeps along the lines to where they press on each other least: wound lines hold by friction. */
const CREEP = 0.35;
/** Metres over which the lines run wound together: hardly any at the first half turn, where they just hook, and more for each further turn. */
const WOUND = 0.3, WOUND_MORE = 1.4;
const snag = (): Snag => ({ along: 0, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, grip: 0 });
/** Wound round more often than this they slip, so that walking round once or twice always frees them. */
const MOST_TURN = 3 * Math.PI;
/** Lines this much back from half a turn have come apart. */
const LOOSE = 0.12;

const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));

/**
 * Two lines and how often they go round each other. Seen along their common direction, the
 * stretch from one line to the other turns by some angle between the hands and the kites. Taut
 * lines meet exactly when that reaches half a turn, so nothing needs to be caught in the act of
 * passing through: the angle, followed from frame to frame, says whether they are crossed,
 * which way, and how many times over.
 */
export class Tangle {
  /** Radians the upper ends are turned about each other against the lower ones; null while they are not side by side. */
  turn: number | null = null;
  tangled = false;
  /** The two ends of the stretch over which they are wound together, lower first, for the one line and the other. */
  readonly a: readonly [Snag, Snag] = [snag(), snag()];
  readonly b: readonly [Snag, Snag] = [snag(), snag()];
  private level = 0;
  private readonly u: Vec3 = { x: 0, y: 0, z: 0 };
  private readonly p: Vec3 = { x: 0, y: 0, z: 0 };
  private readonly q: Vec3 = { x: 0, y: 0, z: 0 };

  /** Both lines as xyz triples from hand to kite. */
  update(first: ArrayLike<number>, second: ArrayLike<number>, dt: number): boolean {
    const { u, p, q } = this, endA = first.length - 3, endB = second.length - 3;
    const ax = first[endA]! - first[0]!, ay = first[endA + 1]! - first[1]!, az = first[endA + 2]! - first[2]!, la = Math.hypot(ax, ay, az);
    const bx = second[endB]! - second[0]!, by = second[endB + 1]! - second[1]!, bz = second[endB + 2]! - second[2]!, lb = Math.hypot(bx, by, bz);
    if (!(la > 1 && lb > 1)) return this.part();
    u.x = ax / la + bx / lb; u.y = ay / la + by / lb; u.z = az / la + bz / lb;
    const l = Math.hypot(u.x, u.y, u.z);
    // Pulling nearly opposite ways they have no common direction to turn about.
    if (l < 0.8) return this.part();
    u.x /= l; u.y /= l; u.z /= l;
    const height = (n: ArrayLike<number>, i: number) => n[i]! * u.x + n[i + 1]! * u.y + n[i + 2]! * u.z;
    const low = Math.max(height(first, 0), height(second, 0)), high = Math.min(height(first, endA), height(second, endB));
    if (high - low < 1.5) return this.part();

    this.pointAt(first, low, p); this.pointAt(second, low, q);
    let x = p.x - q.x, y = p.y - q.y, z = p.z - q.z;
    const under = Math.hypot(x, y, z);
    this.pointAt(first, high, p); this.pointAt(second, high, q);
    const X = p.x - q.x, Y = p.y - q.y, Z = p.z - q.z, over = Math.hypot(X, Y, Z);
    if (under > 0.03 && over > 0.03) {
      const now = Math.atan2(u.x * (y * Z - z * Y) + u.y * (z * X - x * Z) + u.z * (x * Y - y * X), x * X + y * Y + z * Z);
      this.turn = this.turn === null ? now : this.turn + wrap(now - this.turn);
    }
    if (this.turn === null) return false;
    this.turn = Math.min(MOST_TURN, Math.max(-MOST_TURN, this.turn));

    const was = this.tangled;
    this.tangled = Math.abs(this.turn) > Math.PI - (was ? LOOSE : 0);
    if (!this.tangled) { this.loosen(); return false; }
    if (!was) {
      let least = Infinity;
      for (let i = 1; i < SAMPLES; i += 1) {
        const h = low + (high - low) * i / SAMPLES;
        this.pointAt(first, h, p); this.pointAt(second, h, q);
        x = p.x - q.x; y = p.y - q.y; z = p.z - q.z;
        const apart = x * x + y * y + z * z;
        if (apart < least) { least = apart; this.level = (h - low) / (high - low); }
      }
    }
    // Straight lines would cross here: nearest to the ends that are closest together.
    const rest = Math.min(0.95, Math.max(0.05, under / Math.max(1e-6, under + over))), most = CREEP * dt / (high - low);
    this.level += Math.min(most, Math.max(-most, rest - this.level));
    const grip = Math.min(1, this.a[0].grip + dt / 0.3), middle = low + (high - low) * this.level;
    const half = Math.min((high - low) * 0.2, (WOUND + WOUND_MORE * (Math.abs(this.turn) - Math.PI) / (2 * Math.PI)) / 2);
    for (const i of [0, 1] as const) {
      const h = Math.min(high, Math.max(low, middle + (i ? half : -half)));
      this.a[i].along = this.pointAt(first, h, p); this.b[i].along = this.pointAt(second, h, q);
      this.a[i].grip = this.b[i].grip = grip;
    }
    this.meet(first, second, dt);
    return true;
  }

  /**
   * Put the meeting points where the lines are now: half way between, so that drawn to them by
   * equal springs each pushes the other just as hard. Called again once both have moved, it
   * gives whoever draws them one and the same spot for both.
   */
  meet(first: ArrayLike<number>, second: ArrayLike<number>, dt = 0): void {
    const { p, q } = this;
    for (const i of [0, 1] as const) {
      const a = this.a[i], b = this.b[i];
      at(first, a.along, p); at(second, b.along, q);
      const x = (p.x + q.x) / 2, y = (p.y + q.y) / 2, z = (p.z + q.z) / 2;
      if (dt > 0) {
        // A leap is a new hold, not a movement.
        const dx = x - a.x, dy = y - a.y, dz = z - a.z, k = Math.hypot(dx, dy, dz) > 20 * dt ? 0 : 0.5 / dt;
        a.vx = b.vx = a.vx * 0.5 + dx * k; a.vy = b.vy = a.vy * 0.5 + dy * k; a.vz = b.vz = a.vz * 0.5 + dz * k;
      }
      a.x = b.x = x; a.y = b.y = y; a.z = b.z = z;
    }
  }

  private loosen(): void {
    for (const s of [...this.a, ...this.b]) { s.grip = 0; s.vx = s.vy = s.vz = 0; }
  }

  private part(): false {
    this.turn = null;
    this.tangled = false;
    this.loosen();
    return false;
  }

  /** Where the line first gets this far along the common direction; returns how much of it lies before. */
  private pointAt(nodes: ArrayLike<number>, h: number, out: Vec3): number {
    const { u } = this, last = nodes.length / 3 - 1;
    let before = nodes[0]! * u.x + nodes[1]! * u.y + nodes[2]! * u.z;
    for (let i = 0; i < last; i += 1) {
      const j = i * 3, after = nodes[j + 3]! * u.x + nodes[j + 4]! * u.y + nodes[j + 5]! * u.z;
      if (after >= h || i === last - 1) {
        const t = Math.min(1, Math.max(0, (h - before) / Math.max(1e-9, after - before)));
        out.x = nodes[j]! + (nodes[j + 3]! - nodes[j]!) * t;
        out.y = nodes[j + 1]! + (nodes[j + 4]! - nodes[j + 1]!) * t;
        out.z = nodes[j + 2]! + (nodes[j + 5]! - nodes[j + 2]!) * t;
        return (i + t) / last;
      }
      before = after;
    }
    return 1;
  }
}

/** The point this part of the way along the line. */
function at(nodes: ArrayLike<number>, along: number, out: Vec3): void {
  const last = nodes.length / 3 - 1, f = Math.min(1, Math.max(0, along)) * last, j = Math.min(last - 1, Math.floor(f)), t = f - j, k = j * 3;
  out.x = nodes[k]! + (nodes[k + 3]! - nodes[k]!) * t;
  out.y = nodes[k + 1]! + (nodes[k + 4]! - nodes[k + 1]!) * t;
  out.z = nodes[k + 2]! + (nodes[k + 5]! - nodes[k + 2]!) * t;
}
