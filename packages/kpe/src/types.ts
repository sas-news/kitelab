import { multiplyQuat, quatFromAxisAngle, vec3, type Quat, type Vec3 } from './math.js';

/** Pure wind sampling interface; implementations must not require a renderer. */
export interface Wind {
  /** Air velocity in world coordinates (the direction the air moves toward). */
  sample(position: Vec3, time: number): Vec3;
}

export interface ControlInput {
  /** Positive pays out line, negative reels in; unit m/s. */
  reelSpeed: number;
  /** Symmetric brake/depower input in [0, 1]. */
  brake: number;
  /** Right-hand line guide in [-1, 1]; moves the bridle tow point laterally. */
  lineGuide: number;
  /** Bridle trim in [-1, 1]; moves the tow point fore/aft, not the attitude directly. */
  trim: number;
}

export interface AeroCoefficients {
  cl0: number;
  /** Attached lift-curve slope per radian. */
  clAlpha: number;
  /** Separated/flat-plate lift amplitude; separated CL = this * sin(2 alpha). */
  clFlatPlate: number;
  cd0: number;
  inducedDragFactor: number;
  stallDrag: number;
  cyBeta: number;
  /** Positive values restore body +x toward the relative-air velocity. */
  cmAlpha: number;
  cmPitchDamping: number;
  cnBeta: number;
  cnYawDamping: number;
  clBeta: number;
  clRollDamping: number;
  stallStart: number;
  stallEnd: number;
  referenceLength: number;
  brakeDragIncrement: number;
  brakeLiftReduction: number;
  /** Direct body-rate damping in N·m·s, a stable quasi-steady damping proxy. */
  angularDamping: Vec3;
}

export interface TetherConfig {
  /** Number of distance constraints; snapshots contain segmentCount + 1 nodes. */
  segmentCount: number;
  /** Distributed line mass in kg/m. Paid-out line adds mass; reeled-in line removes it. */
  massPerMeter: number;
  diameter: number;
  dragCoefficient: number;
  initialLength: number;
  minLength: number;
  maxLength: number;
  maxReelSpeed: number;
  /** XPBD distance compliance in m/N. Zero is inextensible. */
  compliance: number;
  /** Horizontal velocity retention per second is exp(-groundFriction * dt) on contact. */
  groundFriction: number;
}

export interface InitialState {
  position: Vec3;
  /** Body-to-world orientation. */
  quaternion: Quat;
  velocity: Vec3;
  /** Body-frame angular velocity in rad/s. */
  angularVelocity: Vec3;
}

export interface KiteConfig {
  mass: number;
  /** Diagonal body-frame inertia in kg·m². */
  inertia: Vec3;
  /** Reference wing area in m². */
  area: number;
  airDensity: number;
  /** Positive magnitude; gravity acceleration is (0, -gravity, 0). */
  gravity: number;
  /** Optional linear viscous damping in kg/s; zero gives exact gravity-only motion. */
  linearDamping: number;
  /** Body-frame tow-point offset from the center of mass. */
  bridleOffset: Vec3;
  /** Body-frame wing force application point, used for r × F moments. */
  centerOfPressureOffset: Vec3;
  /** Body-frame tail force application point. Set tailArea to zero to disable. */
  tailOffset: Vec3;
  /** Lateral tow-point travel at lineGuide = ±1, in metres. */
  lineGuideOffset: number;
  /** Fore/aft tow-point travel at trim = ±1, in metres. */
  trimOffset: number;
  tailArea: number;
  tailDragCoefficient: number;
  coefficients: AeroCoefficients;
  tether: TetherConfig;
  initialState: InitialState;
  anchor: Vec3;
  groundHeight: number;
  /** Simple COM clearance above groundHeight for the prototype contact model. */
  groundClearance: number;
}

export type KiteConfigOverrides = Partial<Omit<KiteConfig, 'coefficients' | 'tether' | 'initialState'>> & {
  coefficients?: Partial<AeroCoefficients>;
  tether?: Partial<TetherConfig>;
  initialState?: Partial<InitialState>;
};

export interface SimulationOptions {
  config?: KiteConfigOverrides;
  wind?: Wind;
  /** Fixed physics step in seconds. Default 1 / 120. */
  fixedDt?: number;
  /** Physics substeps per fixed step. Default 2. */
  solverSubsteps?: number;
  /** XPBD Gauss-Seidel iterations per substep. Default 8. */
  solverIterations?: number;
  /** Maximum wall time consumed by one advance() call. Default 0.1 s. */
  maxFrameSeconds?: number;
}

export interface ForceSnapshot {
  gravity: Vec3;
  aerodynamic: Vec3;
  tail: Vec3;
  tether: Vec3;
  damping: Vec3;
  /** Sum of the preceding world-frame forces at the latest solver substep. */
  total: Vec3;
  /** World-frame moments; angularVelocity itself remains body-frame. */
  aerodynamicMoment: Vec3;
  tetherMoment: Vec3;
}

export type CableNodeKind = 'anchor' | 'free' | 'kite';

export interface CableNodeSnapshot {
  kind: CableNodeKind;
  position: Vec3;
  velocity: Vec3;
  /** Lumped cable mass; anchor and kite attachment entries have zero cable mass. */
  mass: number;
  grounded: boolean;
}

export interface SimulationSnapshot {
  time: number;
  position: Vec3;
  velocity: Vec3;
  quaternion: Quat;
  /** Body-frame angular velocity in rad/s. */
  angularVelocity: Vec3;
  /** Angle of attack in radians; positive when relative air velocity has body -z component. */
  alpha: number;
  /** Sideslip in radians; positive when relative air velocity has body +y component. */
  beta: number;
  airSpeed: number;
  /** Apparent air velocity at CP: wind - (kite velocity + omega × rCP), world frame. */
  apparentWind: Vec3;
  forces: ForceSnapshot;
  /** Current total distance-constraint rest length in metres. */
  restLength: number;
  /** Maximum nonnegative segment tension estimate in newtons. */
  tension: number;
  /** One nonnegative tension estimate per segment, in newtons. */
  tensions: number[];
  /** Anchor, free massive nodes, then kite attachment. */
  nodes: CableNodeSnapshot[];
  input: ControlInput;
}

export const DEFAULT_CONTROL_INPUT: Readonly<ControlInput> = Object.freeze({
  reelSpeed: 0,
  brake: 0,
  lineGuide: 0,
  trim: 0,
});

/** Fresh defaults: a small delta kite, not a validated model of a particular product. */
export function createDefaultKiteConfig(): KiteConfig {
  return {
    mass: 0.45,
    inertia: vec3(0.035, 0.055, 0.025),
    area: 0.65,
    airDensity: 1.225,
    gravity: 9.81,
    linearDamping: 0,
    bridleOffset: vec3(0.28, 0, 0.12),
    centerOfPressureOffset: vec3(),
    tailOffset: vec3(-0.65, 0, 0),
    lineGuideOffset: 0.18,
    trimOffset: 0.16,
    tailArea: 0.08,
    tailDragCoefficient: 1.1,
    coefficients: {
      cl0: 0.45,
      clAlpha: 4.2,
      clFlatPlate: 1.1,
      cd0: 0.08,
      inducedDragFactor: 0.12,
      stallDrag: 1.4,
      cyBeta: 0.65,
      cmAlpha: 0.32,
      cmPitchDamping: -2.4,
      cnBeta: 0.28,
      cnYawDamping: -2,
      clBeta: -0.08,
      clRollDamping: -1.8,
      stallStart: 12 * Math.PI / 180,
      stallEnd: 30 * Math.PI / 180,
      referenceLength: 1.2,
      brakeDragIncrement: 0.55,
      brakeLiftReduction: 0.65,
      angularDamping: vec3(0.025, 0.035, 0.025),
    },
    tether: {
      segmentCount: 16,
      massPerMeter: 0.0015,
      diameter: 0.001,
      dragCoefficient: 1.15,
      initialLength: 25,
      minLength: 2,
      maxLength: 200,
      maxReelSpeed: 6,
      compliance: 0.001,
      groundFriction: 2.5,
    },
    initialState: {
      // Slack-line launch downwind (-x), with +8 degree initial angle of attack.
      position: vec3(-5, 15, 0),
      quaternion: multiplyQuat(
        quatFromAxisAngle(vec3(1, 0, 0), Math.PI / 2),
        quatFromAxisAngle(vec3(0, 1, 0), -8 * Math.PI / 180),
      ),
      velocity: vec3(),
      angularVelocity: vec3(),
    },
    anchor: vec3(),
    groundHeight: 0,
    groundClearance: 0.08,
  };
}

export function resolveKiteConfig(overrides: KiteConfigOverrides = {}): KiteConfig {
  const defaults = createDefaultKiteConfig();
  return {
    ...defaults,
    ...overrides,
    coefficients: {
      ...defaults.coefficients,
      ...overrides.coefficients,
      angularDamping: overrides.coefficients?.angularDamping
        ? { ...overrides.coefficients.angularDamping }
        : { ...defaults.coefficients.angularDamping },
    },
    tether: { ...defaults.tether, ...overrides.tether },
    initialState: {
      ...defaults.initialState,
      ...overrides.initialState,
      position: overrides.initialState?.position
        ? { ...overrides.initialState.position }
        : { ...defaults.initialState.position },
      quaternion: overrides.initialState?.quaternion
        ? { ...overrides.initialState.quaternion }
        : { ...defaults.initialState.quaternion },
      velocity: overrides.initialState?.velocity
        ? { ...overrides.initialState.velocity }
        : { ...defaults.initialState.velocity },
      angularVelocity: overrides.initialState?.angularVelocity
        ? { ...overrides.initialState.angularVelocity }
        : { ...defaults.initialState.angularVelocity },
    },
    inertia: overrides.inertia ? { ...overrides.inertia } : { ...defaults.inertia },
    bridleOffset: overrides.bridleOffset ? { ...overrides.bridleOffset } : { ...defaults.bridleOffset },
    centerOfPressureOffset: overrides.centerOfPressureOffset
      ? { ...overrides.centerOfPressureOffset }
      : { ...defaults.centerOfPressureOffset },
    tailOffset: overrides.tailOffset ? { ...overrides.tailOffset } : { ...defaults.tailOffset },
    anchor: overrides.anchor ? { ...overrides.anchor } : { ...defaults.anchor },
  };
}
