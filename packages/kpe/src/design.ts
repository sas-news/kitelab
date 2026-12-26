import { KITES, type KiteId } from './kites.js';
import type { KiteConfig, LineLoad } from './types.js';

export const TAIL_STYLES = ['ribbon', 'bows', 'streamers'] as const;
export type TailStyle = typeof TAIL_STYLES[number];

/** How the camera hangs from the line: not at all, on a Picavet, or simply on a rod. */
export const CAMERA_MOUNTS = ['none', 'picavet', 'rod'] as const;
export type CameraMount = typeof CAMERA_MOUNTS[number];

/** A kite as put together by the player. */
export interface KiteDesign {
  shape: KiteId;
  /** 1 is the usual size. */
  size: number;
  /** Metres of tail; 0 is none. */
  tail: number;
  tailStyle: TailStyle;
  /** Number of a colour scheme. Looks only. */
  color: number;
  /** A humming bow at the nose. */
  hummer: boolean;
  lights: boolean;
  /** Further kites of the same kind on the same line (連凧). */
  train: number;
  camera: CameraMount;
}

export const SIZE_RANGE = [0.6, 1.8] as const;
export const TAIL_RANGE = [0, 8] as const;
export const TRAIN_RANGE = [0, 5] as const;
/** Metres of line between two kites of a train, and from the last of them to the camera. */
export const trainSpacing = (size: number): number => 1.6 + 1.6 * size;
const CAMERA_BELOW = 6;
const CAMERA_MASS = 0.3;
/** Tail each shape comes with, metres. */
export const USUAL_TAIL: Readonly<Record<KiteId, number>> = { diamond: 3.9, delta: 1.8, rokkaku: 2.6, yakko: 3, box: 0 };
/** Drag against a plain ribbon of the same length. */
const TAIL_DRAG: Readonly<Record<TailStyle, number>> = { ribbon: 1, bows: 1.35, streamers: 1.7 };

export const usualDesign = (shape: KiteId): KiteDesign =>
  ({ shape, size: 1, tail: USUAL_TAIL[shape], tailStyle: 'ribbon', color: 0, hummer: false, lights: false, train: 0, camera: 'none' });

export const cameraAt = ({ size, train }: Pick<KiteDesign, 'size' | 'train'>): number => train * trainSpacing(size) + CAMERA_BELOW;

function loadsOf(design: KiteDesign): LineLoad[] {
  const { shape, size: k, train, camera } = design, base = KITES[shape];
  // The slanted walls of a box catch the air at an angle.
  const area = (shape === 'box' ? 0.6 : 1) * k * k * base.wings.reduce((sum, w) =>
    sum + (w.top[0] - w.bottom[0] + w.top[1] - w.bottom[1]) * Math.hypot(w.x[1] - w.x[0], w.z[1] - w.z[0]), 0);
  const loads: LineLoad[] = Array.from({ length: train }, (_, i) => ({
    at: (i + 1) * trainSpacing(k), mass: base.mass * k ** 2.2, addedMass: base.addedMass * k ** 3, area, drag: 0.02 * k * k,
  }));
  if (camera !== 'none') loads.push({ at: cameraAt(design), mass: CAMERA_MASS, addedMass: 0, area: 0, drag: 0.012 });
  return loads;
}

/**
 * What the design weighs and how the air takes hold of it. Cloth grows with the
 * square of the size, sticks a little faster, inertia with about the fourth power:
 * a big kite pulls hard and turns slowly, a small one is nervous.
 */
export function buildKite(design: KiteDesign): KiteConfig {
  const { shape, size: k, tail, tailStyle, hummer, lights, train } = design;
  const base = KITES[shape], usual = USUAL_TAIL[shape];
  const drag = usual > 0 ? base.tailDragArea / usual : 0.022, weight = usual > 0 ? base.tailMass / usual : 0.008;
  const extra = (hummer ? 0.012 : 0) + (lights ? 0.01 : 0), heavier = k ** 2.2, inertia = k ** 4.2 * (1 + extra / base.mass);
  const pair = ([a, b]: readonly [number, number]): [number, number] => [a * k, b * k];
  return {
    ...base,
    mass: base.mass * heavier + extra,
    addedMass: base.addedMass * k ** 3,
    inertia: { x: base.inertia.x * inertia, y: base.inertia.y * inertia, z: base.inertia.z * inertia },
    noseY: base.noseY * k, tailY: base.tailY * k,
    wings: base.wings.map((w) => ({ x: pair(w.x), z: pair(w.z), top: pair(w.top), bottom: pair(w.bottom) })),
    bridle: { x: 0, y: base.bridle.y * k, z: base.bridle.z * k },
    tailDragArea: drag * tail * k * TAIL_DRAG[tailStyle],
    tailMass: weight * tail * k,
    loads: loadsOf(design),
    // A longer train is flown on a stronger line.
    lineStrength: base.lineStrength * k * k * (1 + 0.9 * train),
  };
}
