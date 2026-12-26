export interface Vec3 { x: number; y: number; z: number }
export interface Quat { x: number; y: number; z: number; w: number }

/** Anything that can report air velocity. Must be a pure function. */
export interface WindField {
  /** Mean direction the air moves toward, radians about +y; 0 = toward -z. */
  readonly heading: number;
  sample(x: number, y: number, z: number, time: number, out: Vec3): Vec3;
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
  /** Nose y, tail y and half span of the diamond, relative to the centre of mass. */
  noseY: number;
  tailY: number;
  /** y of the cross spar. */
  sparY: number;
  halfSpan: number;
  /** Backward sweep of each wing half, radians. Gives roll/yaw self-righting. */
  dihedral: number;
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
}

export const DEFAULT_KITE: Readonly<KiteConfig> = Object.freeze({
  mass: 0.18,
  addedMass: 0.1,
  inertia: Object.freeze({ x: 0.075, y: 0.05, z: 0.08 }),
  noseY: 0.67,
  tailY: -0.83,
  sparY: 0.17,
  halfSpan: 0.7,
  dihedral: 0.25,
  bridle: Object.freeze({ x: 0, y: 0.34, z: 0.3 }),
  normalSlope: 2.6,
  normalMax: 1.2,
  skinDrag: 0.03,
  pitchDamping: 0.6,
  tailDragArea: 0.09,
  tailMass: 0.03,
});

export const DEFAULT_LINE: Readonly<LineConfig> = Object.freeze({
  segments: 14,
  density: 0.0007,
  diameter: 0.0008,
  dragCoefficient: 1.1,
  stiffness: 1800,
  minLength: 4,
  maxLength: 80,
});
