import {
  computeAerodynamics,
  computeBridleOffset,
  computeTailDrag,
  type AerodynamicResult,
} from './aerodynamics.js';
import {
  add,
  cloneQuat,
  cloneVec,
  cross,
  finiteQuat,
  finiteVec,
  identityQuat,
  integrateQuat,
  inverseRotateVector,
  lengthSquared,
  lerpVec,
  normalizeQuat,
  rotateVector,
  scale,
  slerpQuat,
  sub,
  sum,
  vec3,
  type Vec3,
} from './math.js';
import { TensionOnlyTether, validateTetherConfig } from './tether.js';
import {
  DEFAULT_CONTROL_INPUT,
  resolveKiteConfig,
  type ControlInput,
  type ForceSnapshot,
  type KiteConfig,
  type SimulationOptions,
  type SimulationSnapshot,
  type Wind,
} from './types.js';
import { ProfileWind } from './wind.js';

export const DEFAULT_FIXED_DT = 1 / 120;

/**
 * Deterministic fixed-timestep 6DOF kite prototype.
 *
 * Integration is semi-implicit Euler with quaternion exponential-map updates.
 * Each fixed step is divided into solver substeps. XPBD cable corrections alter
 * predicted positions; velocities are then derived from those positions, which
 * supplies two-way linear coupling without a stiff explicit tether spring.
 * Tether torque is applied as a separate r × F impulse (linear-effective-mass
 * attachment approximation). No render framework or physics dependency exists.
 */
export class KiteSimulation {
  readonly fixedDt: number;
  readonly solverSubsteps: number;
  readonly solverIterations: number;
  readonly maxFrameSeconds: number;

  private readonly configValue: KiteConfig;
  private readonly wind: Wind;
  private timeValue = 0;
  private accumulatorValue = 0;
  private position = vec3();
  private velocity = vec3();
  private quaternion = identityQuat();
  private angularVelocity = vec3();
  private input: ControlInput = { ...DEFAULT_CONTROL_INPUT };
  private tether!: TensionOnlyTether;
  private previousSnapshot!: SimulationSnapshot;
  private currentSnapshot!: SimulationSnapshot;
  private lastAerodynamic!: AerodynamicResult;
  private lastGravityForce = vec3();
  private lastTailForce = vec3();
  private lastTailMomentBody = vec3();
  private lastTetherForce = vec3();
  private lastTetherMomentBody = vec3();
  private lastDampingForce = vec3();

  constructor(options: SimulationOptions = {}) {
    this.configValue = resolveKiteConfig(options.config);
    validateKiteConfig(this.configValue);
    this.fixedDt = options.fixedDt ?? DEFAULT_FIXED_DT;
    this.solverSubsteps = options.solverSubsteps ?? 2;
    this.solverIterations = options.solverIterations ?? 8;
    this.maxFrameSeconds = options.maxFrameSeconds ?? 0.1;
    if (!Number.isFinite(this.fixedDt) || this.fixedDt <= 0) {
      throw new RangeError('fixedDt must be finite and positive');
    }
    if (!Number.isFinite(this.maxFrameSeconds) || this.maxFrameSeconds <= 0) {
      throw new RangeError('maxFrameSeconds must be finite and positive');
    }
    if (!Number.isInteger(this.solverSubsteps) || this.solverSubsteps < 1 ||
        !Number.isInteger(this.solverIterations) || this.solverIterations < 1) {
      throw new RangeError('solverSubsteps and solverIterations must be positive integers');
    }
    this.wind = options.wind ?? new ProfileWind();
    this.reset();
  }

  get time(): number {
    return this.timeValue;
  }

  /** Unconsumed frame time; use accumulator / fixedDt for render interpolation. */
  get accumulator(): number {
    return this.accumulatorValue;
  }

  getConfig(): KiteConfig {
    return resolveKiteConfig(this.configValue);
  }

  reset(): void {
    this.timeValue = 0;
    this.accumulatorValue = 0;
    const initial = this.configValue.initialState;
    this.position = cloneVec(initial.position);
    this.velocity = cloneVec(initial.velocity);
    this.quaternion = normalizeQuat(initial.quaternion);
    this.angularVelocity = cloneVec(initial.angularVelocity);
    this.input = { ...DEFAULT_CONTROL_INPUT };

    const bridleBody = computeBridleOffset(this.configValue, this.input);
    const attachment = add(this.position, rotateVector(this.quaternion, bridleBody));
    this.tether = new TensionOnlyTether(
      this.configValue.tether,
      this.configValue.anchor,
      attachment,
      this.velocity,
      this.configValue.groundHeight,
    );
    this.lastGravityForce = vec3(0, -this.configValue.mass * this.configValue.gravity, 0);
    this.lastTetherForce = vec3();
    this.lastTetherMomentBody = vec3();
    this.lastDampingForce = scale(this.velocity, -this.configValue.linearDamping);
    this.updateAerodynamicDebug(0);
    this.currentSnapshot = this.createSnapshot();
    this.previousSnapshot = cloneSnapshot(this.currentSnapshot);
  }

  /** Merge control inputs. Values are clamped to their documented physical ranges. */
  setInput(input: Partial<ControlInput>): void {
    const next = { ...this.input, ...input };
    if (![next.reelSpeed, next.brake, next.lineGuide, next.trim].every(Number.isFinite)) {
      throw new TypeError('Control input must be finite');
    }
    const maxReel = this.configValue.tether.maxReelSpeed;
    this.input = {
      reelSpeed: Math.min(maxReel, Math.max(-maxReel, next.reelSpeed)),
      brake: Math.min(1, Math.max(0, next.brake)),
      lineGuide: Math.min(1, Math.max(-1, next.lineGuide)),
      trim: Math.min(1, Math.max(-1, next.trim)),
    };
    // Input is discrete debug data; geometry and forces change on the next step.
    this.currentSnapshot = { ...this.currentSnapshot, input: { ...this.input } };
  }

  /** Teleport the fixed anchor; free nodes and kite state are preserved. */
  setAnchor(anchor: Vec3): void {
    if (!finiteVec(anchor)) throw new TypeError('Anchor must be finite');
    this.tether.setAnchor(anchor);
    this.currentSnapshot = this.createSnapshot();
    // Anchor teleports are not physically interpolated across the old location.
    this.previousSnapshot = cloneSnapshot(this.currentSnapshot);
  }

  /** Advance exactly one fixed physics step, independent of render frame rate. */
  stepFixed(): void {
    this.previousSnapshot = cloneSnapshot(this.currentSnapshot);
    const dt = this.fixedDt;
    const h = dt / this.solverSubsteps;
    this.tether.reel(dt, this.input.reelSpeed);
    for (let substep = 0; substep < this.solverSubsteps; substep += 1) {
      this.integrateSubstep(h, this.timeValue + substep * h);
    }
    this.timeValue += dt;
    this.assertFiniteState();
    this.currentSnapshot = this.createSnapshot();
  }

  /**
   * Consume render/wall time through the fixed-step accumulator.
   * Time beyond maxFrameSeconds is discarded to avoid a spiral of death after
   * a suspended tab or a long render frame. Returns the number of fixed steps.
   */
  advance(frameSeconds: number): number {
    if (!Number.isFinite(frameSeconds) || frameSeconds < 0) {
      throw new RangeError('frameSeconds must be finite and nonnegative');
    }
    const consumedSeconds = Math.min(frameSeconds, this.maxFrameSeconds);
    const targetAccumulator = this.accumulatorValue + consumedSeconds;
    const requiredSteps = Math.floor((targetAccumulator + 1e-12) / this.fixedDt);
    if (requiredSteps > 100_000) throw new RangeError('advance() exceeds 100000 fixed steps');
    this.accumulatorValue = targetAccumulator;
    let steps = 0;
    while (this.accumulatorValue + 1e-12 >= this.fixedDt) {
      this.stepFixed();
      this.accumulatorValue -= this.fixedDt;
      if (Math.abs(this.accumulatorValue) < 1e-12) this.accumulatorValue = 0;
      steps += 1;
    }
    return steps;
  }

  getSnapshot(): SimulationSnapshot {
    return cloneSnapshot(this.currentSnapshot);
  }

  /** Interpolate the two latest fixed states; alpha is normally accumulator/fixedDt. */
  getInterpolatedSnapshot(alpha: number): SimulationSnapshot {
    if (!Number.isFinite(alpha)) throw new TypeError('Interpolation alpha must be finite');
    const t = Math.min(1, Math.max(0, alpha));
    const a = this.previousSnapshot;
    const b = this.currentSnapshot;
    return {
      time: a.time + (b.time - a.time) * t,
      position: lerpVec(a.position, b.position, t),
      velocity: lerpVec(a.velocity, b.velocity, t),
      quaternion: slerpQuat(a.quaternion, b.quaternion, t),
      angularVelocity: lerpVec(a.angularVelocity, b.angularVelocity, t),
      alpha: a.alpha + (b.alpha - a.alpha) * t,
      beta: a.beta + (b.beta - a.beta) * t,
      airSpeed: a.airSpeed + (b.airSpeed - a.airSpeed) * t,
      apparentWind: lerpVec(a.apparentWind, b.apparentWind, t),
      forces: interpolateForces(a.forces, b.forces, t),
      restLength: a.restLength + (b.restLength - a.restLength) * t,
      tension: a.tension + (b.tension - a.tension) * t,
      tensions: b.tensions.map((value, index) => {
        const previous = a.tensions[index] ?? value;
        return previous + (value - previous) * t;
      }),
      nodes: b.nodes.map((node, index) => {
        const previous = a.nodes[index] ?? node;
        return {
          kind: node.kind,
          position: lerpVec(previous.position, node.position, t),
          velocity: lerpVec(previous.velocity, node.velocity, t),
          mass: previous.mass + (node.mass - previous.mass) * t,
          grounded: t < 0.5 ? previous.grounded : node.grounded,
        };
      }),
      input: { ...(t < 0.5 ? a.input : b.input) },
    };
  }

  private integrateSubstep(h: number, time: number): void {
    const c = this.configValue;
    const bridleBody = computeBridleOffset(c, this.input);
    const centerOfPressureWorld = rotateVector(this.quaternion, c.centerOfPressureOffset);
    const centerOfPressurePosition = add(this.position, centerOfPressureWorld);
    const windVelocity = this.wind.sample(centerOfPressurePosition, time);
    const aerodynamic = computeAerodynamics(c, {
      velocity: this.velocity,
      quaternion: this.quaternion,
      angularVelocity: this.angularVelocity,
      windVelocity,
      brake: this.input.brake,
    });
    this.lastAerodynamic = aerodynamic;
    this.lastGravityForce = vec3(0, -c.mass * c.gravity, 0);
    this.lastDampingForce = scale(this.velocity, -c.linearDamping);

    const tailOffsetWorld = rotateVector(this.quaternion, c.tailOffset);
    const omegaWorld = rotateVector(this.quaternion, this.angularVelocity);
    const tailVelocity = add(this.velocity, cross(omegaWorld, tailOffsetWorld));
    const tailPosition = add(this.position, tailOffsetWorld);
    this.lastTailForce = computeTailDrag(c, tailVelocity, this.wind.sample(tailPosition, time));
    this.lastTailMomentBody = cross(
      c.tailOffset,
      inverseRotateVector(this.quaternion, this.lastTailForce),
    );

    const externalForce = sum(
      this.lastGravityForce,
      aerodynamic.forceWorld,
      this.lastTailForce,
      this.lastDampingForce,
    );
    this.velocity = add(this.velocity, scale(externalForce, h / c.mass));

    const omega = this.angularVelocity;
    const inertia = c.inertia;
    const gyroscopic = cross(omega, vec3(
      inertia.x * omega.x,
      inertia.y * omega.y,
      inertia.z * omega.z,
    ));
    // Rate damping is linear in omega at the current airspeed. Integrate that
    // portion implicitly so refinement does not become unstable at high q.
    const explicitMoment = sum(
      sub(aerodynamic.momentBody, aerodynamic.dampingMomentBody),
      this.lastTailMomentBody,
    );
    const damping = aerodynamic.dampingCoefficients;
    this.angularVelocity = vec3(
      (inertia.x * omega.x + h * (explicitMoment.x - gyroscopic.x)) /
        (inertia.x + h * damping.x),
      (inertia.y * omega.y + h * (explicitMoment.y - gyroscopic.y)) /
        (inertia.y + h * damping.y),
      (inertia.z * omega.z + h * (explicitMoment.z - gyroscopic.z)) /
        (inertia.z + h * damping.z),
    );

    const previousKitePosition = cloneVec(this.position);
    this.position = add(this.position, scale(this.velocity, h));
    this.quaternion = integrateQuat(this.quaternion, this.angularVelocity, h);
    const previousNodePositions = this.tether.integrateFreeNodes(
      h,
      vec3(0, -c.gravity, 0),
      c.airDensity,
      this.wind,
      time,
    );

    const bridleOffsetWorld = rotateVector(this.quaternion, bridleBody);
    const solved = this.tether.solve(
      this.position,
      bridleOffsetWorld,
      c.mass,
      h,
      this.solverIterations,
    );
    this.position = solved.kitePosition;
    this.velocity = scale(sub(this.position, previousKitePosition), 1 / h);
    this.tether.updateFreeNodeVelocities(previousNodePositions, h);

    this.lastTetherForce = solved.endpointForce;
    this.lastTetherMomentBody = cross(
      bridleBody,
      inverseRotateVector(this.quaternion, this.lastTetherForce),
    );
    // Constraint corrections already changed linear velocity; apply only torque here.
    this.angularVelocity = add(this.angularVelocity, vec3(
      this.lastTetherMomentBody.x * h / inertia.x,
      this.lastTetherMomentBody.y * h / inertia.y,
      this.lastTetherMomentBody.z * h / inertia.z,
    ));
    this.applyGroundContact(h);
  }

  /** Prototype COM contact: no penetration, no bounce, and viscous scrubbing. */
  private applyGroundContact(dt: number): void {
    const c = this.configValue;
    const floor = c.groundHeight + c.groundClearance;
    if (this.position.y > floor) return;
    this.position.y = floor;
    if (this.velocity.y < 0) this.velocity.y = 0;
    const linearRetention = Math.exp(-8 * dt);
    this.velocity.x *= linearRetention;
    this.velocity.z *= linearRetention;
    this.angularVelocity = scale(this.angularVelocity, Math.exp(-10 * dt));
  }

  private updateAerodynamicDebug(time: number): void {
    const c = this.configValue;
    const centerOfPressureWorld = rotateVector(this.quaternion, c.centerOfPressureOffset);
    const centerOfPressurePosition = add(this.position, centerOfPressureWorld);
    this.lastAerodynamic = computeAerodynamics(c, {
      velocity: this.velocity,
      quaternion: this.quaternion,
      angularVelocity: this.angularVelocity,
      windVelocity: this.wind.sample(centerOfPressurePosition, time),
      brake: this.input.brake,
    });
    const tailOffsetWorld = rotateVector(this.quaternion, c.tailOffset);
    const omegaWorld = rotateVector(this.quaternion, this.angularVelocity);
    const tailVelocity = add(this.velocity, cross(omegaWorld, tailOffsetWorld));
    const tailPosition = add(this.position, tailOffsetWorld);
    this.lastTailForce = computeTailDrag(c, tailVelocity, this.wind.sample(tailPosition, time));
    this.lastTailMomentBody = cross(
      c.tailOffset,
      inverseRotateVector(this.quaternion, this.lastTailForce),
    );
  }

  private createSnapshot(): SimulationSnapshot {
    const bridleBody = computeBridleOffset(this.configValue, this.input);
    const bridleWorld = rotateVector(this.quaternion, bridleBody);
    const attachment = add(this.position, bridleWorld);
    const omegaWorld = rotateVector(this.quaternion, this.angularVelocity);
    const attachmentVelocity = add(this.velocity, cross(omegaWorld, bridleWorld));
    const tensions = this.tether.getTensionEstimates(this.fixedDt / this.solverSubsteps);
    const aerodynamicMomentBody = add(this.lastAerodynamic.momentBody, this.lastTailMomentBody);
    const forces: ForceSnapshot = {
      gravity: cloneVec(this.lastGravityForce),
      aerodynamic: cloneVec(this.lastAerodynamic.forceWorld),
      tail: cloneVec(this.lastTailForce),
      tether: cloneVec(this.lastTetherForce),
      damping: cloneVec(this.lastDampingForce),
      total: sum(
        this.lastGravityForce,
        this.lastAerodynamic.forceWorld,
        this.lastTailForce,
        this.lastTetherForce,
        this.lastDampingForce,
      ),
      aerodynamicMoment: rotateVector(this.quaternion, aerodynamicMomentBody),
      tetherMoment: rotateVector(this.quaternion, this.lastTetherMomentBody),
    };
    return {
      time: this.timeValue,
      position: cloneVec(this.position),
      velocity: cloneVec(this.velocity),
      quaternion: cloneQuat(this.quaternion),
      angularVelocity: cloneVec(this.angularVelocity),
      alpha: this.lastAerodynamic.alpha,
      beta: this.lastAerodynamic.beta,
      airSpeed: this.lastAerodynamic.airSpeed,
      apparentWind: cloneVec(this.lastAerodynamic.apparentWind),
      forces,
      restLength: this.tether.restLength,
      tension: tensions.reduce((maximum, value) => Math.max(maximum, value), 0),
      tensions,
      nodes: this.tether.getNodeSnapshots(attachment, attachmentVelocity),
      input: { ...this.input },
    };
  }

  private assertFiniteState(): void {
    const valid = finiteVec(this.position) && finiteVec(this.velocity) &&
      finiteQuat(this.quaternion) && finiteVec(this.angularVelocity) &&
      Number.isFinite(this.timeValue) && lengthSquared(this.position) < 1e30;
    if (!valid) throw new Error('KPE produced a non-finite or divergent state');
  }
}

function validateKiteConfig(c: KiteConfig): void {
  const scalars = [
    c.mass, c.area, c.airDensity, c.gravity, c.linearDamping, c.lineGuideOffset,
    c.trimOffset, c.tailArea, c.tailDragCoefficient, c.groundHeight, c.groundClearance,
  ];
  if (!scalars.every(Number.isFinite) || !finiteVec(c.inertia) ||
      !finiteVec(c.bridleOffset) || !finiteVec(c.centerOfPressureOffset) ||
      !finiteVec(c.tailOffset) || !finiteVec(c.anchor) ||
      !finiteVec(c.initialState.position) || !finiteVec(c.initialState.velocity) ||
      !finiteVec(c.initialState.angularVelocity) || !finiteQuat(c.initialState.quaternion)) {
    throw new TypeError('KiteConfig contains a non-finite value');
  }
  if (c.mass <= 0 || c.inertia.x <= 0 || c.inertia.y <= 0 || c.inertia.z <= 0 ||
      c.area < 0 || c.airDensity < 0 || c.gravity < 0 || c.linearDamping < 0 ||
      c.tailArea < 0 || c.tailDragCoefficient < 0 || c.groundClearance < 0 ||
      lengthSquared(vec3(c.initialState.quaternion.x, c.initialState.quaternion.y, c.initialState.quaternion.z)) +
        c.initialState.quaternion.w * c.initialState.quaternion.w <= 1e-20) {
    throw new RangeError('Invalid kite mass, inertia, area, environment, or initial quaternion');
  }
  const coefficients = c.coefficients;
  const coefficientValues = [
    coefficients.cl0, coefficients.clAlpha, coefficients.clFlatPlate, coefficients.cd0,
    coefficients.inducedDragFactor, coefficients.stallDrag, coefficients.cyBeta,
    coefficients.cmAlpha, coefficients.cmPitchDamping, coefficients.cnBeta,
    coefficients.cnYawDamping, coefficients.clBeta, coefficients.clRollDamping,
    coefficients.stallStart, coefficients.stallEnd, coefficients.referenceLength,
    coefficients.brakeDragIncrement, coefficients.brakeLiftReduction,
  ];
  if (!coefficientValues.every(Number.isFinite) || !finiteVec(coefficients.angularDamping)) {
    throw new TypeError('Aerodynamic coefficients must be finite');
  }
  if (coefficients.referenceLength <= 0 || coefficients.stallStart < 0 ||
      coefficients.stallEnd <= coefficients.stallStart) {
    throw new RangeError('Invalid reference length or stall blend interval');
  }
  validateTetherConfig(c.tether);
}

function cloneSnapshot(snapshot: SimulationSnapshot): SimulationSnapshot {
  return {
    ...snapshot,
    position: cloneVec(snapshot.position),
    velocity: cloneVec(snapshot.velocity),
    quaternion: cloneQuat(snapshot.quaternion),
    angularVelocity: cloneVec(snapshot.angularVelocity),
    apparentWind: cloneVec(snapshot.apparentWind),
    forces: cloneForces(snapshot.forces),
    tensions: [...snapshot.tensions],
    nodes: snapshot.nodes.map((node) => ({
      ...node,
      position: cloneVec(node.position),
      velocity: cloneVec(node.velocity),
    })),
    input: { ...snapshot.input },
  };
}

function cloneForces(forces: ForceSnapshot): ForceSnapshot {
  return {
    gravity: cloneVec(forces.gravity),
    aerodynamic: cloneVec(forces.aerodynamic),
    tail: cloneVec(forces.tail),
    tether: cloneVec(forces.tether),
    damping: cloneVec(forces.damping),
    total: cloneVec(forces.total),
    aerodynamicMoment: cloneVec(forces.aerodynamicMoment),
    tetherMoment: cloneVec(forces.tetherMoment),
  };
}

function interpolateForces(a: ForceSnapshot, b: ForceSnapshot, t: number): ForceSnapshot {
  return {
    gravity: lerpVec(a.gravity, b.gravity, t),
    aerodynamic: lerpVec(a.aerodynamic, b.aerodynamic, t),
    tail: lerpVec(a.tail, b.tail, t),
    tether: lerpVec(a.tether, b.tether, t),
    damping: lerpVec(a.damping, b.damping, t),
    total: lerpVec(a.total, b.total, t),
    aerodynamicMoment: lerpVec(a.aerodynamicMoment, b.aerodynamicMoment, t),
    tetherMoment: lerpVec(a.tetherMoment, b.tetherMoment, t),
  };
}
