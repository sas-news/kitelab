import type { LineLoad, Quat, Vec3 } from './types.js';

/** Angle to the wind at which a kite settles on its bridle, and its normal-force coefficient there. */
const TRIM = 0.35;
const TRIM_FORCE = 1.2 * Math.tanh(2.6 / 1.2 * Math.sin(TRIM));
const COS = Math.cos(TRIM), SIN = Math.sin(TRIM);
const AIR_DENSITY = 1.225;

/**
 * Pull of something hung on the line in air moving at `u` past it. A small kite on a line
 * swings to its trim angle far quicker than the line moves, so it is always taken to be there:
 * its force stands square to a sail leaning `TRIM` against the wind.
 */
export function loadForce(area: number, drag: number, ux: number, uy: number, uz: number, out: Vec3): Vec3 {
  const speed = Math.sqrt(ux * ux + uy * uy + uz * uz);
  out.x = 0; out.y = 0; out.z = 0;
  if (speed < 1e-6) return out;
  const q = 0.5 * AIR_DENSITY * speed * speed;
  const x = ux / speed, y = uy / speed, z = uz / speed, level = Math.sqrt(Math.max(1e-6, 1 - y * y));
  const normal = q * area * TRIM_FORCE, along = normal * SIN + q * drag;
  // "Up" is whatever is up and square to the wind.
  out.x = along * x - normal * COS * y * x / level;
  out.y = along * y + normal * COS * level;
  out.z = along * z - normal * COS * y * z / level;
  return out;
}

/** How a kite of the train sits in the air there: nose into the wind; in still air it hangs from its nose. */
export function trimPose(air: Readonly<Vec3>, heading: number, out: Quat): Quat {
  const flow = Math.hypot(air.x, air.z), still = Math.min(1, Math.max(0, 1 - (flow - 0.8) / 2.5));
  const lean = TRIM + (1.25 - TRIM) * still;
  const yaw = flow > 0.3 ? Math.atan2(-air.x, -air.z) : heading;
  // Lying on its back with the nose upwind is lean 0; standing upright with its face to the wind π/2.
  const half = (Math.PI / 2 - lean) / 2, cx = Math.cos(half), sx = Math.sin(half), cy = Math.cos(yaw / 2), sy = Math.sin(yaw / 2);
  out.x = cy * sx; out.y = sy * cx; out.z = -sy * sx; out.w = cy * cx;
  return out;
}

/** Something hanging below the line: a point on a string, with a little drag. It swings out to `WIDEST` and no further. */
const WIDEST = Math.PI / 3;
/** It is this high itself, and drags on the grass. */
const LYING = 0.12, DRAGS = 9;
export class Hanger {
  readonly position: Vec3 = { x: 0, y: 0, z: 0 };
  private readonly velocity: Vec3 = { x: 0, y: 0, z: 0 };
  /** Where the line was last time: it moves on evenly in between, or every step would throw what hangs from it. */
  private readonly was: Vec3 = { x: 0, y: 0, z: 0 };
  private started = false;

  /** `friction` is what the suspension eats of the swing below the line, per second. */
  constructor(readonly length = 0.7, public friction = 0.2) {}

  update(delta: number, at: Readonly<Vec3>, air: Readonly<Vec3>): void {
    const { position: p, velocity: v, was, length } = this;
    if (!this.started || Math.hypot(p.x - at.x, p.y - at.y, p.z - at.z) > 4) {
      p.x = at.x; p.y = at.y - length; p.z = at.z;
      v.x = 0; v.y = 0; v.z = 0;
      was.x = at.x; was.y = at.y; was.z = at.z;
      this.started = true;
    }
    const steps = Math.max(1, Math.ceil(Math.min(delta, 0.1) * 120)), h = Math.min(delta, 0.1) / steps;
    if (!(h > 0)) return;
    const keep = Math.exp(-this.friction * h), blow = 0.05 * h;
    const sx = (at.x - was.x) / steps, sy = (at.y - was.y) / steps, sz = (at.z - was.z) / steps;
    const ux = sx / h, uy = sy / h, uz = sz / h;
    for (let i = 0; i < steps; i += 1) {
      const ox = p.x, oy = p.y, oz = p.z;
      was.x += sx; was.y += sy; was.z += sz;
      v.x = ux + (v.x - ux) * keep + (air.x - v.x) * blow;
      v.y = uy + (v.y - uy) * keep - 9.81 * h;
      v.z = uz + (v.z - uz) * keep + (air.z - v.z) * blow;
      p.x += v.x * h; p.y += v.y * h; p.z += v.z * h;
      const dx = p.x - was.x, dy = p.y - was.y, dz = p.z - was.z, out = Math.hypot(dx, dz);
      if (was.y - length < LYING && p.y <= LYING) {
        // It lies on the ground with the string slack, and is only dragged along once that is used up.
        const drop = was.y - LYING, reach = Math.sqrt(Math.max(0, length * length - drop * drop)), pull = out > reach ? reach / out : 1, rub = Math.exp(-DRAGS * h);
        p.x = was.x + dx * pull; p.y = LYING; p.z = was.z + dz * pull;
        v.x = (p.x - ox) / h * rub; v.y = 0; v.z = (p.z - oz) / h * rub;
        continue;
      }
      const angle = Math.min(WIDEST, Math.atan2(out, -dy)), k = out > 1e-6 ? length * Math.sin(angle) / out : 0;
      p.x = was.x + dx * k; p.y = Math.max(LYING, was.y - length * Math.cos(angle)); p.z = was.z + dz * k;
      v.x = (p.x - ox) / h; v.y = (p.y - oy) / h; v.z = (p.z - oz) / h;
    }
    was.x = at.x; was.y = at.y; was.z = at.z;
  }
}

/**
 * Which way is up for what hangs there: along its string to the line. But near the ground it is
 * dragged and knocked about, and the string pulls it now this way and now that: there it keeps
 * upright, and follows the string by and by as the line comes `height` up. `to` is from it to the line.
 */
export function uprightOf(to: Readonly<Vec3>, height: number, length: number, out: Vec3): Vec3 {
  const t = Math.min(1, Math.max(0, (height / length - 1) / 3)), says = t * t * (3 - 2 * t), far = Math.hypot(to.x, to.y, to.z) || 1;
  const x = to.x / far * says, z = to.z / far * says, y = to.y / far * says + 1 - says, n = Math.hypot(x, y, z) || 1;
  out.x = x / n; out.y = y / n; out.z = z / n;
  return out;
}

/** How much of a load is off the reel yet: it is clipped on as its place on the line comes out. */
export const loadOut = (load: Pick<LineLoad, 'at'>, line: number): number => Math.min(1, Math.max(0, line - load.at - 1));
