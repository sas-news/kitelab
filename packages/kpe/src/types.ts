export interface Vec3 { x: number; y: number; z: number }
export interface Quat { x: number; y: number; z: number; w: number }

/** Anything that can report air velocity. Must be a pure function. */
export interface WindField {
  /** Mean direction the air moves toward, radians about +y; 0 = toward -z. */
  readonly heading: number;
  sample(x: number, y: number, z: number, time: number, out: Vec3): Vec3;
  /** Whether a point sticks in something that stands there, and the way out of it. The ground at 0 needs no mention. */
  /** How high the land is there, if it is not flat everywhere. */
  ground?: ((x: number, z: number) => number) | null;
  /** `line`: asked for a point of a line, which where it goes through a wall can only come out over the top. */
  solid?(x: number, y: number, z: number, out: Contact, line?: boolean): boolean;
}

/** How deep something is stuck, metres, and the direction out of it. */
export interface Contact { depth: number; nx: number; ny: number; nz: number }

/** A trapezoid of cloth. Each pair gives the value at its inner and outer edge. */
export interface Wing {
  x: readonly [number, number];
  z: readonly [number, number];
  top: readonly [number, number];
  bottom: readonly [number, number];
}

/** Something tied into the line, `at` metres below the kite. */
export interface LineLoad {
  at: number;
  mass: number;
  /** Air carried along: inertia without weight. */
  addedMass: number;
  /** Sail area, 0 for anything but a kite. */
  area: number;
  /** Plain drag area (Cd·A). */
  drag: number;
}

/**
 * Body axes (origin = centre of mass): +x to the right as the flyer sees it, +y toward the nose, +z out of the face, toward the flyer.
 */
export interface KiteConfig {
  mass: number;
  /** Air carried along with the sail; adds inertia but no weight. */
  addedMass: number;
  /** Diagonal inertia about body x/y/z, including carried air, kg·m². */
  inertia: Vec3;
  /** Highest and lowest point of the spine. */
  noseY: number;
  tailY: number;
  /** Sail surfaces of the right half; the left half mirrors them. */
  wings: readonly Wing[];
  /** Tow point, in front of the face. Moving it toward the nose lowers the angle of attack. */
  bridle: Vec3;
  /** Normal-force coefficient slope and plateau of the sail. */
  normalSlope: number;
  normalMax: number;
  skinDrag: number;
  /** Finite-span factor on the 2D pitch-rate damping term (1 = infinite wing). */
  pitchDamping: number;
  /** Ribbon tail: drag area (Cd·A) and mass. */
  tailDragArea: number;
  tailMass: number;
  /** Framed on every edge, so the cloth holds its shape with air from behind too. */
  stiff: boolean;
  /** Further kites and whatever else is tied into the line below it. */
  loads?: readonly LineLoad[];
  /** Breaking strength of its line, newtons. */
  lineStrength: number;
  /** Cross-section of that line against the usual one: as many times heavier and stronger. */
  lineWeight?: number;
}

export interface LineConfig {
  segments: number;
  /** kg/m */
  density: number;
  diameter: number;
  dragCoefficient: number;
  /** Axial stiffness EA in newtons. */
  stiffness: number;
  minLength: number;
  maxLength: number;
  /** Pull at which the line snaps, newtons. */
  strength: number;
}

export const DEFAULT_LINE: Readonly<LineConfig> = Object.freeze({
  segments: 24,
  density: 0.0007,
  diameter: 0.0008,
  dragCoefficient: 1.1,
  stiffness: 1800,
  minLength: 4,
  maxLength: 120,
  strength: Infinity,
});
