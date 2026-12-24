import {
  add,
  cross,
  inverseRotateVector,
  length,
  normalize,
  rotateVector,
  scale,
  sub,
  sum,
  vec3,
  type Quat,
  type Vec3,
} from './math.js';
import type { AeroCoefficients, ControlInput, KiteConfig } from './types.js';

export interface AerodynamicCoefficientState {
  lift: number;
  drag: number;
  side: number;
  stallBlend: number;
}

export interface AerodynamicState {
  velocity: Vec3;
  quaternion: Quat;
  /** Body-frame angular velocity. */
  angularVelocity: Vec3;
  /** World-frame air velocity sampled at the center of pressure. */
  windVelocity: Vec3;
  brake: number;
}

export interface AerodynamicResult extends AerodynamicCoefficientState {
  alpha: number;
  beta: number;
  airSpeed: number;
  dynamicPressure: number;
  /** Wind - velocity, world frame. */
  apparentWind: Vec3;
  forceBody: Vec3;
  forceWorld: Vec3;
  momentBody: Vec3;
  /** Portion of momentBody proportional to body rate, removed for implicit integration. */
  dampingMomentBody: Vec3;
  /** Positive diagonal rate-damping coefficients in N·m·s. */
  dampingCoefficients: Vec3;
}

export function smoothStep(edge0: number, edge1: number, value: number): number {
  if (edge1 <= edge0) return value < edge0 ? 0 : 1;
  const t = Math.min(1, Math.max(0, (value - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

/**
 * Quasi-steady coefficients. Attached lift transitions with a C1 smoothstep
 * to a flat-plate approximation. Drag always includes the configured parasitic
 * term; brake adds drag and reduces lift rather than commanding a rotation.
 */
export function computeAerodynamicCoefficients(
  alpha: number,
  beta: number,
  brake: number,
  c: AeroCoefficients,
): AerodynamicCoefficientState {
  const stallBlend = smoothStep(c.stallStart, c.stallEnd, Math.abs(alpha));
  const attachedLift = c.cl0 + c.clAlpha * alpha;
  const separatedLift = c.clFlatPlate * Math.sin(2 * alpha);
  const liftBeforeBrake = attachedLift + (separatedLift - attachedLift) * stallBlend;
  const lift = liftBeforeBrake * Math.max(0, 1 - brake * c.brakeLiftReduction);
  const sine = Math.sin(alpha);
  const drag = c.cd0 + c.inducedDragFactor * lift * lift +
    c.stallDrag * stallBlend * sine * sine + brake * c.brakeDragIncrement;
  return { lift, drag, side: -c.cyBeta * beta, stallBlend };
}

/**
 * Compute wing force/moment at the center of pressure. Relative air velocity is
 * V = CP velocity - wind, with CP velocity = v + omega × rCP.
 * alpha = atan2(-V_body.z, V_body.x), beta = atan2(V_body.y, |V_body.xz|).
 * Drag opposes V. Lift is perpendicular to V in the body x/z plane and points
 * along body -z at alpha = 0. Positive alpha commands positive body-y pitch
 * and positive beta commands positive body-z yaw, aligning body +x with V.
 */
export function computeAerodynamics(config: KiteConfig, state: AerodynamicState): AerodynamicResult {
  const centerOfPressureWorld = rotateVector(state.quaternion, config.centerOfPressureOffset);
  const omegaWorld = rotateVector(state.quaternion, state.angularVelocity);
  const localVelocity = add(
    state.velocity,
    cross(omegaWorld, centerOfPressureWorld),
  );
  const apparentWind = sub(state.windVelocity, localVelocity);
  const relativeAir = scale(apparentWind, -1);
  const bodyRelative = inverseRotateVector(state.quaternion, relativeAir);
  const airSpeed = length(relativeAir);
  const alpha = Math.atan2(-bodyRelative.z, bodyRelative.x);
  const beta = Math.atan2(bodyRelative.y, Math.hypot(bodyRelative.x, bodyRelative.z));
  const dynamicPressure = 0.5 * config.airDensity * airSpeed * airSpeed;
  const coefficients = computeAerodynamicCoefficients(alpha, beta, state.brake, config.coefficients);
  const pressureArea = dynamicPressure * config.area;

  const dragBody = scale(normalize(bodyRelative), -pressureArea * coefficients.drag);
  const planarRelative = vec3(bodyRelative.x, 0, bodyRelative.z);
  // cross(body +y, V_xz) is body -z for V along +x.
  const liftDirection = length(planarRelative) > 1e-10
    ? normalize(cross(vec3(0, 1, 0), planarRelative))
    : vec3();
  const liftBody = scale(liftDirection, pressureArea * coefficients.lift);
  const sideBody = vec3(0, pressureArea * coefficients.side, 0);
  const forceBody = sum(dragBody, liftBody, sideBody);

  const c = config.coefficients;
  const momentScale = pressureArea * c.referenceLength;
  const rateScale = c.referenceLength / (2 * Math.max(airSpeed, 0.5));
  const omega = state.angularVelocity;
  const roll = momentScale * c.clBeta * beta;
  const pitch = momentScale * c.cmAlpha * alpha * (1 - 0.5 * coefficients.stallBlend);
  const yaw = momentScale * c.cnBeta * beta;
  const dampingCoefficients = vec3(
    Math.max(0, c.angularDamping.x - momentScale * c.clRollDamping * rateScale),
    Math.max(0, c.angularDamping.y - momentScale * c.cmPitchDamping * rateScale),
    Math.max(0, c.angularDamping.z - momentScale * c.cnYawDamping * rateScale),
  );
  const dampingMomentBody = vec3(
    -dampingCoefficients.x * omega.x,
    -dampingCoefficients.y * omega.y,
    -dampingCoefficients.z * omega.z,
  );
  const pressureMoment = cross(config.centerOfPressureOffset, forceBody);
  const momentBody = sum(vec3(roll, pitch, yaw), dampingMomentBody, pressureMoment);

  return {
    alpha,
    beta,
    airSpeed,
    dynamicPressure,
    apparentWind,
    lift: coefficients.lift,
    drag: coefficients.drag,
    side: coefficients.side,
    stallBlend: coefficients.stallBlend,
    forceBody,
    forceWorld: rotateVector(state.quaternion, forceBody),
    momentBody,
    dampingMomentBody,
    dampingCoefficients,
  };
}

/** Quadratic drag on an optional tail; apparent air velocity is wind - tail velocity. */
export function computeTailDrag(
  config: KiteConfig,
  tailVelocity: Vec3,
  windVelocity: Vec3,
): Vec3 {
  if (config.tailArea === 0 || config.tailDragCoefficient === 0) return vec3();
  const apparent = sub(windVelocity, tailVelocity);
  const speed = length(apparent);
  return scale(apparent, 0.5 * config.airDensity * config.tailDragCoefficient * config.tailArea * speed);
}

/** Control moves a physical tow point; it never writes attitude or angular velocity. */
export function computeBridleOffset(config: KiteConfig, input: ControlInput): Vec3 {
  return add(config.bridleOffset, vec3(
    input.trim * config.trimOffset,
    input.lineGuide * config.lineGuideOffset,
    0,
  ));
}
