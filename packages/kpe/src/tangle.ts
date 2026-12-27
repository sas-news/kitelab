import type { Vec3 } from './types.js';

/** One line held against another: where along the flying line (0 the hand, 1 the kite), and to what point. */
export interface Snag { along: number; x: number; y: number; z: number; /** 0–1: how firmly, as the lines come together. */ grip: number }

const SAMPLES = 24;
/** Metres per second a crossing creeps along the lines to where they press on each other least. */
const CREEP = 1.2;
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
  readonly a: Snag = { along: 0, x: 0, y: 0, z: 0, grip: 0 };
  readonly b: Snag = { along: 0, x: 0, y: 0, z: 0, grip: 0 };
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
    if (!this.tangled) { this.a.grip = 0; return false; }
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
    const h = low + (high - low) * this.level, grip = Math.min(1, this.a.grip + dt / 0.6);
    const alongA = this.pointAt(first, h, p), alongB = this.pointAt(second, h, q);
    // Drawn to the middle by equal springs, each pushes the other just as hard.
    for (const [snag, along] of [[this.a, alongA], [this.b, alongB]] as const) {
      snag.along = along; snag.grip = grip;
      snag.x = (p.x + q.x) / 2; snag.y = (p.y + q.y) / 2; snag.z = (p.z + q.z) / 2;
    }
    return true;
  }

  private part(): false {
    this.turn = null;
    this.tangled = false;
    this.a.grip = 0;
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
