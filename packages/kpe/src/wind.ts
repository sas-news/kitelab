import type { Vec3, WindField } from './types.js';

export interface WindConfig {
  /** Mean speed at 10 m, m/s. */
  speed: number;
  /** Direction the air moves toward, radians about +y; 0 = toward -z. */
  heading: number;
  /** Power-law exponent of the height profile (open grass ≈ 0.14–0.16). */
  shear: number;
  /** Slow gust / lull amplitude as a fraction of mean speed. */
  gust: number;
  /** Fast turbulence amplitude as a fraction of mean speed. */
  turbulence: number;
  /** Slow direction swing, radians. */
  swing: number;
  seed: number;
}

const GUST_CARRY_SPEED = 5.5;

export const DEFAULT_WIND: Readonly<WindConfig> = Object.freeze({
  speed: 5.5,
  heading: 0,
  shear: 0.15,
  gust: 0.24,
  turbulence: 0.09,
  swing: 0.16,
  seed: 7,
});

/**
 * Height-sheared wind with travelling gusts and lulls. Gusts are carried
 * downwind (frozen turbulence), so what reaches the flyer
 * reaches the kite a few seconds later. Pure function of position and time.
 */
export class GustyWind implements WindField {
  readonly config: WindConfig;

  constructor(overrides: Partial<WindConfig> = {}) {
    this.config = { ...DEFAULT_WIND, ...overrides };
    if (!Object.values(this.config).every(Number.isFinite) || this.config.speed < 0) {
      throw new RangeError('Invalid wind configuration');
    }
  }

  get heading(): number {
    return this.config.heading;
  }

  sample(x: number, y: number, z: number, time: number, out: Vec3): Vec3 {
    const c = this.config;
    const mean = c.speed * Math.pow(Math.max(0.3, y) / 10, c.shear) * groundLayer(y);
    const hx = -Math.sin(c.heading);
    const hz = -Math.cos(c.heading);
    // Distance travelled by the frozen field at this point. The carrying speed is a
    // constant so that changing `speed` mid-flight does not jump to another gust.
    const s = GUST_CARRY_SPEED * time - (x * hx + z * hz);
    const slow = 0.7 * noise(s / 38, 0.5, c.seed) + 0.3 * noise(s / 14, 3.5, c.seed);
    const cross = x * hz - z * hx;
    const f1 = noise(s / 6, cross / 9 + y / 11, c.seed + 11);
    const f2 = noise(s / 7, cross / 9 - y / 10, c.seed + 23);
    const f3 = noise(s / 6, cross / 8 + y / 8, c.seed + 37);
    const speed = mean * Math.max(0.1, 1 + c.gust * 1.5 * slow + c.turbulence * 1.5 * f1);
    const angle = c.heading + c.swing * 1.5 * noise(time / 13, 9.5, c.seed + 5) + c.turbulence * 1.5 * f2;
    out.x = -Math.sin(angle) * speed;
    out.y = mean * c.turbulence * 0.8 * f3 * Math.min(1, y / 6);
    out.z = -Math.cos(angle) * speed;
    return out;
  }
}

/** Grass slows the last metre or two: a kite on the ground feels half the wind it would at head height. */
function groundLayer(y: number): number {
  const t = Math.min(1, Math.max(0, y / 1.5));
  return 0.5 + 0.5 * t * t * (3 - 2 * t);
}

function hash(ix: number, iy: number, seed: number): number {
  let h = Math.imul(ix, 0x1f123bb5) ^ Math.imul(iy, 0x5f356495) ^ Math.imul(seed, 0x27d4eb2d);
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  h ^= h >>> 16;
  return ((h >>> 0) / 0xffffffff) * 2 - 1;
}

/** Smooth 2D value noise in [-1, 1]. */
export function noise(x: number, y: number, seed: number): number {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  let fx = x - ix;
  let fy = y - iy;
  fx = fx * fx * fx * (fx * (fx * 6 - 15) + 10);
  fy = fy * fy * fy * (fy * (fy * 6 - 15) + 10);
  const a = hash(ix, iy, seed);
  const b = hash(ix + 1, iy, seed);
  const c = hash(ix, iy + 1, seed);
  const d = hash(ix + 1, iy + 1, seed);
  return a + (b - a) * fx + (c - a) * fy + (a - b - c + d) * fx * fy;
}
