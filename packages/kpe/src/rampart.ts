import type { Contact, Vec3 } from './types.js';
import { noise } from './wind.js';

/** A town wall: part of a circle, cut off straight where it joins a longer wall. Metres, in the field's own space. */
export interface RampartShape {
  /** Middle of the circle. */
  x: number;
  z: number;
  /** To the inner face. */
  radius: number;
  /** The inner face of the straight wall, as far as this beyond the middle, toward +z. */
  back: number;
  height: number;
  /** What stands on top along the edges; it stops things, but the wind does not mind it. */
  rail?: number;
  /** Its dressings stand out from both faces this far, for things as well. */
  skirt?: number;
  thickness: number;
}

/** What a wall makes of the wind at one place. */
export interface WallFlow {
  /** How much of all this holds here: 0 = open country. */
  much: number;
  /** Along the wind and upward, as multiples of what blows freely at `at`. */
  along: number;
  up: number;
  /** The height whose free wind drives the air here. */
  at: number;
  /** Turbulence on top, as a fraction of that wind. */
  rough: number;
}

/**
 * Edge of the turned-over air before and behind a wall, in wall heights: distance from the wall
 * downwind, height, and slope. It starts one and a half heights before the wall, goes up over its
 * top, stands highest behind it, and the wind is back on the ground after six and a half.
 */
const EDGE = [[-1.5, 0, 0], [0, 1, 0.75], [1.5, 1.45, 0], [6.5, 0, 0]] as const;
/** Over how many wall heights the wind above closes up again. */
const FADE = 2;
/** The wake swells and shrinks this much, once in so many seconds. */
const BREATH = 0.13, BREATH_SECONDS = 41;
/** Roofs and chimneys stir the air up to about here, metres. */
const ROOFS = 32;

const edge = { b: 0, slope: 0 };
function edgeAt(d: number, out: { b: number; slope: number }): void {
  out.b = 0; out.slope = 0;
  for (let i = 0; i < EDGE.length - 1; i += 1) {
    const [x0, y0, m0] = EDGE[i]!, [x1, y1, m1] = EDGE[i + 1]!;
    if (d < x0 || d >= x1) continue;
    const w = x1 - x0, t = (d - x0) / w, t2 = t * t, t3 = t2 * t;
    out.b = (2 * t3 - 3 * t2 + 1) * y0 + (t3 - 2 * t2 + t) * w * m0 + (3 * t2 - 2 * t3) * y1 + (t3 - t2) * w * m1;
    out.slope = ((6 * t2 - 6 * t) * y0 + (3 * t2 - 4 * t + 1) * w * m0 + (6 * t - 6 * t2) * y1 + (3 * t2 - 2 * t) * w * m1) / w;
  }
}
const smooth = (a: number, b: number, v: number) => { const t = Math.min(1, Math.max(0, (v - a) / (b - a))); return t * t * (3 - 2 * t); };

/** No line that only leans on the wall gets this deep into it, metres. */
const THROUGH = 1.5;

/**
 * A high wall round a town, as wind and kites meet it. The wind cannot go through: it climbs over,
 * faster than before, and leaves air turning over on itself on both sides, a small roll at the
 * foot of the side it meets and a long one behind. Both come from one stream function, so that no
 * air appears or vanishes: above the edge the streamlines follow it, below it they close.
 */
export class Rampart {
  constructor(readonly shape: Readonly<RampartShape>) {}

  /** Beyond this there is nothing of it to be felt. */
  private near(x: number, z: number): boolean {
    const { shape: s } = this;
    return Math.hypot(x - s.x, z - s.z) < s.radius + 7.5 * s.height;
  }

  /** For wind that blows toward `heading` (radians about +y; 0 = toward -z). */
  flow(x: number, y: number, z: number, heading: number, time: number, out: WallFlow): WallFlow {
    out.much = 0; out.along = 1; out.up = 0; out.at = y; out.rough = 0;
    if (!this.near(x, z)) return out;
    const { shape: s } = this, h = s.height, ex = -Math.sin(heading), ez = -Math.cos(heading);
    // Where the wind that comes by here enters the town, and where it leaves it.
    const px = x - s.x, pz = z - s.z, mid = -(px * ex + pz * ez), miss = px * px + pz * pz - mid * mid, half = s.radius * s.radius - miss;
    if (half <= 0) return out;
    const root = Math.sqrt(half);
    let enter = mid - root, leave = mid + root;
    const cut = (s.back - pz) / (Math.abs(ez) > 1e-6 ? ez : 1e-6);
    if (ez > 0) leave = Math.min(leave, cut); else enter = Math.max(enter, cut);
    // Past the side of the town the wind goes round rather than over.
    const much = smooth(0.25, 1.1, (leave - enter) / s.radius);
    if (much <= 0) return out;
    edgeAt(-enter / h, edge);
    const b1 = edge.b, s1 = edge.slope;
    edgeAt(-leave / h, edge);
    const b2 = edge.b, s2 = edge.slope, breath = 1 + BREATH * Math.sin(time * Math.PI * 2 / BREATH_SECONDS);
    // The higher of the two, rounded where they meet.
    const four = b1 ** 4 + b2 ** 4, b = four > 1e-12 ? four ** 0.25 * breath : 0;
    const slope = b > 0 ? (b1 ** 3 * s1 + b2 ** 3 * s2) / four ** 0.75 * breath : 0;
    const v = Math.max(0, y) / h, gain = 1 + b / FADE;
    out.much = much;
    if (v >= b) {
      const left = Math.exp(-(v - b) / FADE);
      out.along = 1 + b / FADE * left;
      out.up = slope * gain * left;
    } else {
      const q = v / b;
      out.along = gain * (3 * q * q - 2 * q);
      out.up = gain * slope * (2 * q * q * q - q * q);
      out.at = b * h;
    }
    // Between the wind above and the air turning over below, it is all eddies.
    const body = smooth(0.1, 0.8, b), inside = enter < 0 && leave > 0 ? 1 - smooth(ROOFS * 0.5, ROOFS, y) : 0;
    out.rough = body * (0.3 * Math.exp(-(((v - b) / 0.3) ** 2)) + (v < b ? 0.16 : 0)) + 0.07 * inside;
    out.along = 1 + (out.along - 1) * much; out.up *= much; out.at = y + (out.at - y) * much; out.rough *= much;
    return out;
  }

  /** Where a point sticks in the wall: how deep, and the shortest way out. */
  solid(x: number, y: number, z: number, out: Contact, line = false): boolean {
    const { shape: s } = this, top = s.height + (s.rail ?? 0);
    if (y >= top) return false;
    const px = x - s.x, pz = z - s.z, r = Math.hypot(px, pz), skirt = s.skirt ?? 0, thick = s.thickness + 2 * skirt, flat = pz - s.back + skirt, round = r - s.radius + skirt;
    const straight = flat > skirt || round >= thick || flat > round, deep = straight ? flat : round;
    if (deep <= 0 || deep >= thick) return false;
    const nx = straight ? 0 : -px / r, nz = straight ? -1 : -pz / r;
    const over = top - y;
    // A line this far in goes right through: pushed out to either side it would stay there for good.
    if ((over < deep && over < thick - deep) || (line && Math.min(deep, thick - deep) > THROUGH)) { out.depth = over; out.nx = 0; out.ny = 1; out.nz = 0; return true; }
    const back = thick - deep, sign = back < deep ? -1 : 1;
    out.depth = Math.min(deep, back); out.nx = nx * sign; out.ny = 0; out.nz = nz * sign;
    return true;
  }
}

/** Three turbulent gusts at a place, each about -1 to 1, carried along by the wind. */
export function eddies(x: number, y: number, z: number, heading: number, time: number, seed: number, out: Vec3): void {
  const ex = -Math.sin(heading), ez = -Math.cos(heading), s = 4.5 * time - (x * ex + z * ez), side = x * ez - z * ex;
  out.x = noise(s / 17, side / 15 + y / 13, seed + 61) + 0.5 * noise(s / 7, side / 6 - y / 6, seed + 67);
  out.y = noise(s / 14, side / 17 - y / 15, seed + 71) + 0.5 * noise(s / 6, side / 7 + y / 6, seed + 73);
  out.z = noise(s / 16, side / 14 - y / 12, seed + 79) + 0.5 * noise(s / 7, side / 6 + y / 7, seed + 83);
}
