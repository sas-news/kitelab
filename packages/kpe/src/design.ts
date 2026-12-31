import { KITES, type KiteId } from './kites.js';
import type { KiteConfig, LineLoad } from './types.js';

export const TAIL_STYLES = ['ribbon', 'bows', 'streamers'] as const;
export type TailStyle = typeof TAIL_STYLES[number];

/** How the camera hangs from the line: not at all, on a Picavet, or simply on a rod. */
export const CAMERA_MOUNTS = ['none', 'picavet', 'rod'] as const;
export type CameraMount = typeof CAMERA_MOUNTS[number];

/** Cross-section of the line against the usual one, and its strength. */
export const LINE_WEIGHTS = [0.5, 1, 2, 4] as const;
/** What it weighs against the usual one: a thick line is paid for with more than its share. */
export const lineBurden = (thickness: number): number => (thickness > 1 ? thickness ** 1.5 : thickness);
export const USUAL_LINE = 1;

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
  /** A picture painted by a player, by its mark; 0 is the kite's own. */
  paint: number;
  /** A letter for each kite of a train, the uppermost first. */
  word: string;
  /** A humming bow at the nose. */
  hummer: boolean;
  lights: boolean;
  /** Further kites on the same line (連凧), the same in everything. */
  train: number;
  /** Metres of line between two kites of it, for kites of the usual size. */
  gap: number;
  camera: CameraMount;
  /** Which of LINE_WEIGHTS it is flown on. */
  line: number;
}

/** Letters at most: one for each kite. */
export const LONGEST_WORD = 6;
export const SIZE_RANGE = [0.6, 1.8] as const;
/** As steady as a kite of the usual size with 8 m, one of 1.8 needs some 14: it is heavier to turn. */
export const TAIL_RANGE = [0, 15] as const;
export const TRAIN_RANGE = [0, 5] as const;
export const GAP_RANGE = [1.6, 50] as const;
export const USUAL_GAP = 3.2;
/** Metres of line between two kites of a train: larger ones need more room. */
export const trainSpacing = ({ size, gap }: Pick<KiteDesign, 'size' | 'gap'>): number => gap * (1 + size) / 2;
/** From the last of them to the camera, for a kite of a common size: it has to hang clear of a great one. */
const CAMERA_BELOW = 6;
const CAMERA_MASS = 0.3;
/** Tail each shape comes with, metres. */
export const USUAL_TAIL: Readonly<Record<KiteId, number>> = { diamond: 3.9, delta: 1.8, rokkaku: 2.6, yakko: 3, box: 0, giant: 10, dragon: 9 };
/** Drag against a plain ribbon of the same length. */
const TAIL_DRAG: Readonly<Record<TailStyle, number>> = { ribbon: 1, bows: 1.35, streamers: 1.7 };

export const usualDesign = (shape: KiteId): KiteDesign =>
  ({ shape, size: 1, tail: USUAL_TAIL[shape], tailStyle: 'ribbon', color: 0, paint: 0, word: '', hummer: false, lights: false, train: 0, gap: USUAL_GAP, camera: 'none', line: USUAL_LINE });

export const cameraAt = (design: Pick<KiteDesign, 'shape' | 'size' | 'train' | 'gap'>): number =>
  design.train * trainSpacing(design) + CAMERA_BELOW + 1.5 * Math.max(0, -KITES[design.shape].tailY * design.size - 1);
/** The longest line there is, metres. */
export const LONGEST_LINE = 300;
/** Line enough for everything that hangs from it to be well up. */
export const lineFor = (design: KiteDesign): number => (design.train > 0 ? Math.min(LONGEST_LINE, Math.ceil((cameraAt(design) + 24) / 20) * 20) : 0);

function tailOf({ shape, size, tail, tailStyle }: KiteDesign): { drag: number; mass: number } {
  const base = KITES[shape], usual = USUAL_TAIL[shape];
  const drag = usual > 0 ? base.tailDragArea / usual : 0.022, mass = usual > 0 ? base.tailMass / usual : 0.008;
  return { drag: drag * tail * size * TAIL_DRAG[tailStyle], mass: mass * tail * size };
}

function loadsOf(design: KiteDesign): LineLoad[] {
  const { shape, size: k, train, camera } = design, base = KITES[shape], tail = tailOf(design);
  // The slanted walls of a box catch the air at an angle.
  const area = (shape === 'box' ? 0.6 : 1) * k * k * base.wings.reduce((sum, w) =>
    sum + (w.top[0] - w.bottom[0] + w.top[1] - w.bottom[1]) * Math.hypot(w.x[1] - w.x[0], w.z[1] - w.z[0]), 0);
  const loads: LineLoad[] = Array.from({ length: train }, (_, i) => ({
    at: (i + 1) * trainSpacing(design), mass: base.mass * k ** 2.2 + tail.mass, addedMass: base.addedMass * k ** 3, area, drag: 0.02 * k * k + tail.drag,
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
  const { shape, size: k, hummer, lights } = design;
  const base = KITES[shape], tail = tailOf(design), line = LINE_WEIGHTS[design.line] ?? 1;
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
    tailDragArea: tail.drag,
    tailMass: tail.mass,
    loads: loadsOf(design),
    lineStrength: base.lineStrength * k * k * line,
    lineWeight: lineBurden(line),
  };
}
