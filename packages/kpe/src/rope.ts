import type { Vec3 } from './types.js';

/** Pieces in every length of slack line. */
export const ROPE_PIECES = 40;
const STEP = 1 / 120;
const SWEEPS = 24;
const GROUND = 0.012;

/** Line hanging or lying between two points that hold it: gravity, a little air, and grass that it rests on. */
export class SlackRope {
  readonly nodes = new Float32Array((ROPE_PIECES + 1) * 3);
  private readonly old = new Float32Array((ROPE_PIECES + 1) * 3);
  private left = 0;

  /** Take the shape given, at rest. */
  lay(sample: (t: number, out: Vec3) => void): void {
    const out = { x: 0, y: 0, z: 0 };
    for (let i = 0; i <= ROPE_PIECES; i += 1) {
      sample(i / ROPE_PIECES, out);
      this.nodes.set([out.x, Math.max(GROUND, out.y), out.z], i * 3);
    }
    this.old.set(this.nodes);
  }

  update(dt: number, from: Readonly<Vec3>, to: Readonly<Vec3>, length: number): void {
    const { nodes: p, old } = this;
    const rest = length / ROPE_PIECES, last = ROPE_PIECES * 3;
    this.left = Math.min(this.left + dt, 0.1);
    const pin = () => {
      p[0] = from.x; p[1] = from.y; p[2] = from.z;
      p[last] = to.x; p[last + 1] = to.y; p[last + 2] = to.z;
    };
    pin();
    for (; this.left >= STEP; this.left -= STEP) {
      for (let j = 3; j < last; j += 3) {
        const lying = p[j + 1]! <= GROUND + 0.002;
        const keep = lying ? 0.7 : 0.985;
        for (let k = 0; k < 3; k += 1) {
          const now = p[j + k]!;
          p[j + k] = now + (now - old[j + k]!) * keep - (k === 1 ? 9.81 * STEP * STEP : 0);
          old[j + k] = now;
        }
      }
      for (let sweep = 0; sweep < SWEEPS; sweep += 1) {
        // Back and forth, so that a pull runs through the whole length at once.
        for (let n = 0; n < ROPE_PIECES; n += 1) {
          const i = sweep % 2 ? ROPE_PIECES - 1 - n : n, a = i * 3, b = a + 3;
          const dx = p[b]! - p[a]!, dy = p[b + 1]! - p[a + 1]!, dz = p[b + 2]! - p[a + 2]!;
          const d = Math.sqrt(dx * dx + dy * dy + dz * dz);
          // It can only pull.
          if (d <= rest || d < 1e-9) continue;
          const wa = i === 0 ? 0 : 1, wb = i === ROPE_PIECES - 1 ? 0 : 1, k = (d - rest) / d / Math.max(1, wa + wb);
          p[a] = p[a]! + dx * k * wa; p[a + 1] = p[a + 1]! + dy * k * wa; p[a + 2] = p[a + 2]! + dz * k * wa;
          p[b] = p[b]! - dx * k * wb; p[b + 1] = p[b + 1]! - dy * k * wb; p[b + 2] = p[b + 2]! - dz * k * wb;
        }
        for (let j = 4; j < last; j += 3) if (p[j]! < GROUND) p[j] = GROUND;
      }
    }
  }
}
