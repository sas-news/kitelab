import type { KiteConfig, Vec3, Wing } from './types.js';

export type KiteId = 'diamond' | 'delta' | 'rokkaku' | 'yakko' | 'box' | 'giant' | 'dragon';

function kite(c: Omit<KiteConfig, 'pitchDamping' | 'skinDrag' | 'normalSlope' | 'normalMax' | 'stiff'> & Partial<KiteConfig>): Readonly<KiteConfig> {
  return Object.freeze({ pitchDamping: 0.6, skinDrag: 0.03, normalSlope: 2.6, normalMax: 1.2, stiff: false, ...c });
}
const bridle = (y: number, z: number): Vec3 => ({ x: 0, y, z });
/** A wing half swept back by `dihedral`, from the spine out to `span`. */
function swept(span: number, dihedral: number, top: [number, number], bottom: [number, number]): Wing {
  return { x: [0, Math.cos(dihedral) * span], z: [0, -Math.sin(dihedral) * span], top, bottom };
}

/** Two square cells flown edge-on, each side a pair of slanted walls front and back. */
const S = 0.27;
const cell = (top: number, bottom: number): Wing[] => [
  { x: [0, S], z: [S, 0], top: [top, top], bottom: [bottom, bottom] },
  { x: [0, S], z: [-S, 0], top: [top, top], bottom: [bottom, bottom] },
];

/**
 * Single-line kites. Dimensions and masses are typical of the real
 * thing; how each one flies follows from its shape, weight, bridle and tail.
 */
export const KITES: Readonly<Record<KiteId, Readonly<KiteConfig>>> = Object.freeze({
  diamond: kite({
    lineStrength: 80,
    mass: 0.18, addedMass: 0.1, inertia: { x: 0.075, y: 0.05, z: 0.08 },
    noseY: 0.67, tailY: -0.83, wings: [swept(0.7, 0.25, [0.67, 0.17], [-0.83, 0.17])],
    bridle: bridle(0.34, 0.3), tailDragArea: 0.09, tailMass: 0.03,
  }),
  delta: kite({
    lineStrength: 70,
    mass: 0.13, addedMass: 0.08, inertia: { x: 0.035, y: 0.06, z: 0.075 },
    noseY: 0.55, tailY: -0.4, wings: [swept(1, 0.22, [0.55, -0.3], [-0.4, -0.38])],
    bridle: bridle(0.06, 0.18), tailDragArea: 0.036, tailMass: 0.01,
  }),
  rokkaku: kite({
    lineStrength: 130,
    mass: 0.27, addedMass: 0.16, inertia: { x: 0.11, y: 0.08, z: 0.14 },
    noseY: 0.67, tailY: -0.83, wings: [swept(0.6, 0.24, [0.67, 0.3], [-0.83, -0.46])],
    bridle: bridle(0.2, 0.22), tailDragArea: 0.09, tailMass: 0.02,
  }),
  yakko: kite({
    lineStrength: 125,
    mass: 0.2, addedMass: 0.08, inertia: { x: 0.06, y: 0.035, z: 0.07 },
    noseY: 0.6, tailY: -0.55, wings: [
      { x: [0, 0.27], z: [0, -0.05], top: [0.6, 0.55], bottom: [-0.55, -0.55] },
      { x: [0.27, 0.62], z: [-0.05, -0.15], top: [0.3, 0.3], bottom: [-0.12, -0.05] },
    ],
    bridle: bridle(0.4, 0.42), tailDragArea: 0.1, tailMass: 0.04,
  }),
  box: kite({
    lineStrength: 110,
    mass: 0.3, addedMass: 0.12, inertia: { x: 0.11, y: 0.03, z: 0.11 },
    noseY: 0.6, tailY: -0.6, wings: [...cell(0.6, 0.18), ...cell(-0.18, -0.6)],
    bridle: bridle(0.24, 0.62), tailDragArea: 0, tailMass: 0, stiff: true,
  }),
  // 大凧: a rectangle of paper as large as a room's floor, bowed back a little, on many legs of bridle.
  giant: kite({
    lineStrength: 900,
    mass: 1.35, addedMass: 1.5, inertia: { x: 1.7, y: 1.2, z: 2.6 },
    noseY: 1.6, tailY: -1.6, wings: [swept(1.3, 0.2, [1.6, 1.6], [-1.6, -1.6])],
    bridle: bridle(1.05, 0.4), tailDragArea: 0.7, tailMass: 0.25,
  }),
  // 龍: the head carries, and a long body of discs streams behind it like a tail that has some lift of its own.
  dragon: kite({
    lineStrength: 190,
    mass: 0.26, addedMass: 0.18, inertia: { x: 0.12, y: 0.1, z: 0.17 },
    noseY: 0.62, tailY: -0.62, wings: [swept(0.62, 0.24, [0.62, 0.3], [-0.62, -0.3])],
    bridle: bridle(0.34, 0.22), tailDragArea: 0.2, tailMass: 0.05,
  }),
});
