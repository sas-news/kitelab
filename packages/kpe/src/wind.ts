import { add, cloneVec, length, scale, vec3, type Vec3 } from './math.js';
import type { Wind } from './types.js';

export class ConstantWind implements Wind {
  readonly velocity: Vec3;

  constructor(velocity: Vec3 = vec3()) {
    if (![velocity.x, velocity.y, velocity.z].every(Number.isFinite)) {
      throw new TypeError('ConstantWind velocity must be finite');
    }
    this.velocity = cloneVec(velocity);
  }

  sample(_position: Vec3, _time: number): Vec3 {
    return cloneVec(this.velocity);
  }
}

export interface ProfileWindConfig {
  /** Speed at referenceHeight before gust/turbulence, in m/s. */
  baseSpeed: number;
  /** Horizontal direction toward which the air moves. */
  direction: Vec3;
  referenceHeight: number;
  /** Altitude power-law exponent: speed ∝ (height / referenceHeight)^exponent. */
  shearExponent: number;
  /** Right-handed rotation about world +y per metre above reference height. */
  veerRadiansPerMeter: number;
  /** Fractional periodic gust amplitude; zero disables gusts. */
  gustAmplitude: number;
  /** Gust period in seconds; zero disables the periodic term. */
  gustPeriodSeconds: number;
  gustPhaseRadians: number;
  /** Turbulence RMS-like amplitude as a fraction of local mean speed. */
  turbulenceIntensity: number;
  turbulenceSeed: number;
  turbulenceLengthScale: number;
  turbulenceTimeScale: number;
}

export function createDefaultProfileWindConfig(): ProfileWindConfig {
  return {
    baseSpeed: 5,
    // Air moves west; the default kite faces east into the relative wind.
    direction: vec3(-1, 0, 0),
    referenceHeight: 10,
    shearExponent: 0.14,
    veerRadiansPerMeter: 0.002,
    gustAmplitude: 0.12,
    gustPeriodSeconds: 7,
    gustPhaseRadians: 0,
    turbulenceIntensity: 0.08,
    turbulenceSeed: 0x4b504531,
    turbulenceLengthScale: 8,
    turbulenceTimeScale: 3,
  };
}

/**
 * Deterministic altitude shear, direction veer, periodic gusts, and seeded
 * trilinear value-noise turbulence. Sampling is pure: no random generator
 * state advances, so rewinding time or repeating a reset reproduces exactly.
 */
export class ProfileWind implements Wind {
  readonly config: ProfileWindConfig;
  private readonly horizontalDirection: Vec3;

  constructor(overrides: Partial<ProfileWindConfig> = {}) {
    this.config = { ...createDefaultProfileWindConfig(), ...overrides };
    const c = this.config;
    const numbers = [
      c.baseSpeed, c.referenceHeight, c.shearExponent, c.veerRadiansPerMeter,
      c.gustAmplitude, c.gustPeriodSeconds, c.gustPhaseRadians,
      c.turbulenceIntensity, c.turbulenceSeed, c.turbulenceLengthScale,
      c.turbulenceTimeScale, c.direction.x, c.direction.y, c.direction.z,
    ];
    if (!numbers.every(Number.isFinite)) throw new TypeError('ProfileWind config must be finite');
    if (c.baseSpeed < 0 || c.referenceHeight <= 0 || c.gustPeriodSeconds < 0 ||
        c.turbulenceIntensity < 0 || c.turbulenceLengthScale <= 0 || c.turbulenceTimeScale <= 0) {
      throw new RangeError('Invalid ProfileWind speed, height, period, intensity, or scale');
    }
    const horizontal = vec3(c.direction.x, 0, c.direction.z);
    if (length(horizontal) <= 1e-12) throw new RangeError('ProfileWind direction needs a horizontal component');
    this.horizontalDirection = scale(horizontal, 1 / length(horizontal));
  }

  sample(position: Vec3, time: number): Vec3 {
    const c = this.config;
    const altitude = Math.max(0, position.y);
    const height = Math.max(0.1, altitude);
    const meanSpeed = c.baseSpeed * Math.pow(height / c.referenceHeight, c.shearExponent);
    const veer = c.veerRadiansPerMeter * (altitude - c.referenceHeight);
    const cosine = Math.cos(veer);
    const sine = Math.sin(veer);
    const d = this.horizontalDirection;
    const veered = vec3(
      cosine * d.x + sine * d.z,
      0,
      -sine * d.x + cosine * d.z,
    );
    const gust = c.gustPeriodSeconds > 0
      ? 1 + c.gustAmplitude * Math.sin(2 * Math.PI * time / c.gustPeriodSeconds + c.gustPhaseRadians)
      : 1;
    const mean = scale(veered, meanSpeed * gust);
    if (c.turbulenceIntensity === 0 || meanSpeed === 0) return mean;

    const spatial = 1 / c.turbulenceLengthScale;
    const temporal = time / c.turbulenceTimeScale;
    const seed = c.turbulenceSeed | 0;
    const turbulence = vec3(
      valueNoise(position.x * spatial + temporal + 17.17, position.y * spatial - temporal * 0.31, position.z * spatial + 3.1, seed),
      0.35 * valueNoise(position.x * spatial - temporal * 0.47 + 41.41, position.y * spatial + temporal + 7.7, position.z * spatial - 9.2, seed ^ 0x9e3779b9),
      valueNoise(position.x * spatial + temporal * 0.73 - 23.23, position.y * spatial + temporal * 0.29 - 5.5, position.z * spatial + temporal + 29.29, seed ^ 0x85ebca6b),
    );
    return add(mean, scale(turbulence, meanSpeed * c.turbulenceIntensity));
  }
}

function smooth(t: number): number {
  return t * t * (3 - 2 * t);
}

function mix(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function hash(ix: number, iy: number, iz: number, seed: number): number {
  let h = Math.imul(ix, 0x1f123bb5) ^ Math.imul(iy, 0x5f356495) ^
    Math.imul(iz, 0x6c8e9cf5) ^ Math.imul(seed, 0x27d4eb2d);
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  h ^= h >>> 16;
  return ((h >>> 0) / 0xffffffff) * 2 - 1;
}

function valueNoise(x: number, y: number, z: number, seed: number): number {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const iz = Math.floor(z);
  const fx = smooth(x - ix);
  const fy = smooth(y - iy);
  const fz = smooth(z - iz);

  const x00 = mix(hash(ix, iy, iz, seed), hash(ix + 1, iy, iz, seed), fx);
  const x10 = mix(hash(ix, iy + 1, iz, seed), hash(ix + 1, iy + 1, iz, seed), fx);
  const x01 = mix(hash(ix, iy, iz + 1, seed), hash(ix + 1, iy, iz + 1, seed), fx);
  const x11 = mix(hash(ix, iy + 1, iz + 1, seed), hash(ix + 1, iy + 1, iz + 1, seed), fx);
  return mix(mix(x00, x10, fy), mix(x01, x11, fy), fz);
}
