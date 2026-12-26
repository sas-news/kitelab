import { KITES, type KiteId } from './kites.js';
import type { KiteConfig } from './types.js';

export const TAIL_STYLES = ['ribbon', 'bows', 'streamers'] as const;
export type TailStyle = typeof TAIL_STYLES[number];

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
}

export const SIZE_RANGE = [0.6, 1.8] as const;
export const TAIL_RANGE = [0, 8] as const;
/** Tail each shape comes with, metres. */
export const USUAL_TAIL: Readonly<Record<KiteId, number>> = { diamond: 3.9, delta: 1.8, rokkaku: 2.6, yakko: 3, box: 0 };
/** Drag against a plain ribbon of the same length. */
const TAIL_DRAG: Readonly<Record<TailStyle, number>> = { ribbon: 1, bows: 1.35, streamers: 1.7 };

export const usualDesign = (shape: KiteId): KiteDesign =>
  ({ shape, size: 1, tail: USUAL_TAIL[shape], tailStyle: 'ribbon', color: 0, hummer: false, lights: false });

/**
 * What the design weighs and how the air takes hold of it. Cloth grows with the
 * square of the size, sticks a little faster, inertia with about the fourth power:
 * a big kite pulls hard and turns slowly, a small one is nervous.
 */
export function buildKite({ shape, size: k, tail, tailStyle, hummer, lights }: KiteDesign): KiteConfig {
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
    lineStrength: base.lineStrength * k * k,
  };
}
