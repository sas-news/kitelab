import {
  add,
  cloneVec,
  length,
  lerpVec,
  scale,
  sub,
  vec3,
  type Vec3,
} from './math.js';
import type { CableNodeSnapshot, TetherConfig, Wind } from './types.js';

export interface TetherNode {
  position: Vec3;
  velocity: Vec3;
  grounded: boolean;
}

export interface TetherSolveResult {
  /** Corrected kite center-of-mass position. */
  kitePosition: Vec3;
  /** Sum of position corrections applied to the kite during this substep. */
  kiteCorrection: Vec3;
  /** Linear-effective-mass endpoint force, in newtons. */
  endpointForce: Vec3;
}

/** Quadratic drag on one lumped cable node. */
export function computeTetherNodeDrag(
  config: TetherConfig,
  airDensity: number,
  segmentLength: number,
  nodeVelocity: Vec3,
  windVelocity: Vec3,
): Vec3 {
  const apparent = sub(windVelocity, nodeVelocity);
  const speed = length(apparent);
  const area = config.diameter * segmentLength;
  return scale(apparent, 0.5 * airDensity * config.dragCoefficient * area * speed);
}

/**
 * Position-based tension-only cable. The anchor is fixed, interior nodes carry
 * line mass, and the last constraint terminates at the kite's bridle point.
 *
 * Attachment approximation: the kite endpoint has inverse linear mass 1/m;
 * rotational inverse mass is omitted inside the solve. Corrections move the
 * kite COM and endpoint together. The resulting endpoint force is also applied
 * as r × F torque by KiteSimulation. This preserves two-way linear coupling and
 * bridle torque without a fragile fully coupled rotational constraint solve.
 */
export class TensionOnlyTether {
  private readonly config: TetherConfig;
  private readonly groundHeight: number;
  private anchorPosition: Vec3;
  private freeNodes: TetherNode[] = [];
  private restLengthState: number;
  private tensionLambda: number[];

  constructor(
    config: TetherConfig,
    anchor: Vec3,
    attachment: Vec3,
    initialVelocity: Vec3 = vec3(),
    groundHeight = 0,
  ) {
    validateTetherConfig(config);
    if (!Number.isFinite(groundHeight)) throw new TypeError('groundHeight must be finite');
    this.config = { ...config };
    this.groundHeight = groundHeight;
    this.anchorPosition = cloneVec(anchor);
    this.restLengthState = config.initialLength;
    this.tensionLambda = Array<number>(config.segmentCount).fill(0);
    this.reset(anchor, attachment, initialVelocity);
  }

  get restLength(): number {
    return this.restLengthState;
  }

  get segmentRestLength(): number {
    return this.restLengthState / this.config.segmentCount;
  }

  get nodeMass(): number {
    return this.config.massPerMeter * this.segmentRestLength;
  }

  get anchor(): Vec3 {
    return cloneVec(this.anchorPosition);
  }

  get segmentCount(): number {
    return this.config.segmentCount;
  }

  reset(anchor: Vec3, attachment: Vec3, initialVelocity: Vec3 = vec3()): void {
    this.anchorPosition = cloneVec(anchor);
    this.restLengthState = this.config.initialLength;
    this.tensionLambda.fill(0);
    this.freeNodes = [];
    for (let i = 1; i < this.config.segmentCount; i += 1) {
      this.freeNodes.push({
        position: lerpVec(anchor, attachment, i / this.config.segmentCount),
        velocity: cloneVec(initialVelocity),
        grounded: false,
      });
    }
    this.clampGround();
  }

  setAnchor(anchor: Vec3): void {
    this.anchorPosition = cloneVec(anchor);
  }

  /** Positive reelSpeed pays out; negative reels in. Returns actual signed payout. */
  reel(dt: number, reelSpeed: number): number {
    const previous = this.restLengthState;
    let next = previous + reelSpeed * dt;
    const tolerance = 1e-12 * Math.max(1, this.config.maxLength);
    if (next <= this.config.minLength + tolerance) next = this.config.minLength;
    if (next >= this.config.maxLength - tolerance) next = this.config.maxLength;
    this.restLengthState = Math.min(this.config.maxLength, Math.max(this.config.minLength, next));
    return this.restLengthState - previous;
  }

  /** Integrate massive free nodes under gravity and per-node aerodynamic drag. */
  integrateFreeNodes(
    dt: number,
    gravityAcceleration: Vec3,
    airDensity: number,
    wind: Wind,
    time: number,
  ): Vec3[] {
    const previousPositions: Vec3[] = [];
    for (const node of this.freeNodes) {
      previousPositions.push(cloneVec(node.position));
      const windVelocity = wind.sample(node.position, time);
      const drag = computeTetherNodeDrag(
        this.config,
        airDensity,
        this.segmentRestLength,
        node.velocity,
        windVelocity,
      );
      const acceleration = add(gravityAcceleration, scale(drag, 1 / this.nodeMass));
      node.velocity = add(node.velocity, scale(acceleration, dt));
      node.position = add(node.position, scale(node.velocity, dt));
      node.grounded = false;
    }
    return previousPositions;
  }

  /**
   * Solve extended distance constraints only. C = distance - restLength <= 0
   * is slack and receives exactly zero correction and zero tension.
   */
  solve(
    kitePosition: Vec3,
    bridleOffsetWorld: Vec3,
    kiteMass: number,
    dt: number,
    iterations: number,
  ): TetherSolveResult {
    let correctedKite = cloneVec(kitePosition);
    let totalKiteCorrection = vec3();
    this.tensionLambda.fill(0);
    const rest = this.segmentRestLength;
    const compliance = this.config.compliance / (dt * dt);
    const nodeInverseMass = 1 / this.nodeMass;
    const kiteInverseMass = 1 / kiteMass;

    for (let iteration = 0; iteration < iterations; iteration += 1) {
      for (let segment = 0; segment < this.config.segmentCount; segment += 1) {
        const firstIsAnchor = segment === 0;
        const lastIsKite = segment === this.config.segmentCount - 1;
        const a = firstIsAnchor ? this.anchorPosition : this.freeNodes[segment - 1]!.position;
        const b = lastIsKite
          ? add(correctedKite, bridleOffsetWorld)
          : this.freeNodes[segment]!.position;
        const difference = sub(b, a);
        const currentLength = length(difference);
        const extension = currentLength - rest;
        if (currentLength <= 1e-12) {
          this.tensionLambda[segment] = 0;
          continue;
        }
        // Preserve accumulated lambda after an earlier iteration removed extension.
        if (extension <= 1e-12) continue;

        const direction = scale(difference, 1 / currentLength);
        const inverseMassA = firstIsAnchor ? 0 : nodeInverseMass;
        const inverseMassB = lastIsKite ? kiteInverseMass : nodeInverseMass;
        const inverseMassSum = inverseMassA + inverseMassB;
        if (inverseMassSum <= 0) continue;
        const oldLambda = this.tensionLambda[segment]!;
        const deltaLambda = (extension - compliance * oldLambda) /
          (inverseMassSum + compliance);
        const newLambda = Math.max(0, oldLambda + deltaLambda);
        const appliedLambda = newLambda - oldLambda;
        this.tensionLambda[segment] = newLambda;

        // Gradients point from a to b; these corrections shorten extension.
        const correctionA = scale(direction, inverseMassA * appliedLambda);
        const correctionB = scale(direction, -inverseMassB * appliedLambda);
        if (!firstIsAnchor) {
          const node = this.freeNodes[segment - 1]!;
          node.position = add(node.position, correctionA);
        }
        if (lastIsKite) {
          correctedKite = add(correctedKite, correctionB);
          totalKiteCorrection = add(totalKiteCorrection, correctionB);
        } else {
          const node = this.freeNodes[segment]!;
          node.position = add(node.position, correctionB);
        }
      }
      this.clampGround();
    }

    this.clearSlackTension(correctedKite, bridleOffsetWorld);
    return {
      kitePosition: correctedKite,
      kiteCorrection: totalKiteCorrection,
      endpointForce: scale(totalKiteCorrection, kiteMass / (dt * dt)),
    };
  }

  /** Derive node velocities from constrained positions; grounded nodes do not bounce. */
  updateFreeNodeVelocities(previousPositions: Vec3[], dt: number): void {
    const horizontalRetention = Math.exp(-this.config.groundFriction * dt);
    for (let i = 0; i < this.freeNodes.length; i += 1) {
      const node = this.freeNodes[i]!;
      const previous = previousPositions[i]!;
      node.velocity = scale(sub(node.position, previous), 1 / dt);
      if (node.grounded) {
        node.velocity = vec3(
          node.velocity.x * horizontalRetention,
          0,
          node.velocity.z * horizontalRetention,
        );
      }
    }
  }

  getTensionEstimates(dt: number): number[] {
    const inverseDtSquared = 1 / (dt * dt);
    return this.tensionLambda.map((lambda) => Math.max(0, lambda * inverseDtSquared));
  }

  getNodeSnapshots(attachment: Vec3, attachmentVelocity: Vec3): CableNodeSnapshot[] {
    const nodes: CableNodeSnapshot[] = [{
      kind: 'anchor',
      position: cloneVec(this.anchorPosition),
      velocity: vec3(),
      mass: 0,
      grounded: false,
    }];
    for (const node of this.freeNodes) {
      nodes.push({
        kind: 'free',
        position: cloneVec(node.position),
        velocity: cloneVec(node.velocity),
        mass: this.nodeMass,
        grounded: node.grounded,
      });
    }
    nodes.push({
      kind: 'kite',
      position: cloneVec(attachment),
      velocity: cloneVec(attachmentVelocity),
      mass: 0,
      grounded: false,
    });
    return nodes;
  }

  private clearSlackTension(kitePosition: Vec3, bridleOffsetWorld: Vec3): void {
    const rest = this.segmentRestLength;
    const slackTolerance = 1e-9 * Math.max(1, rest);
    for (let segment = 0; segment < this.config.segmentCount; segment += 1) {
      const a = segment === 0 ? this.anchorPosition : this.freeNodes[segment - 1]!.position;
      const b = segment === this.config.segmentCount - 1
        ? add(kitePosition, bridleOffsetWorld)
        : this.freeNodes[segment]!.position;
      if (length(sub(b, a)) < rest - slackTolerance) this.tensionLambda[segment] = 0;
    }
  }

  private clampGround(): void {
    for (const node of this.freeNodes) {
      if (node.position.y < this.groundHeight) node.position.y = this.groundHeight;
      node.grounded = node.position.y <= this.groundHeight + 1e-10;
    }
  }
}

export function validateTetherConfig(config: TetherConfig): void {
  const values = [
    config.segmentCount, config.massPerMeter, config.diameter, config.dragCoefficient,
    config.initialLength, config.minLength, config.maxLength, config.maxReelSpeed,
    config.compliance, config.groundFriction,
  ];
  if (!values.every(Number.isFinite)) throw new TypeError('Tether config must be finite');
  if (!Number.isInteger(config.segmentCount) || config.segmentCount < 1) {
    throw new RangeError('tether.segmentCount must be a positive integer');
  }
  if (config.massPerMeter <= 0 || config.diameter < 0 || config.dragCoefficient < 0 ||
      config.minLength <= 0 || config.maxLength < config.minLength ||
      config.initialLength < config.minLength || config.initialLength > config.maxLength ||
      config.maxReelSpeed < 0 || config.compliance < 0 || config.groundFriction < 0) {
    throw new RangeError('Invalid tether mass, geometry, reel limit, compliance, or friction');
  }
}
