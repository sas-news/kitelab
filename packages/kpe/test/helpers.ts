import {
  createDefaultKiteConfig,
  identityQuat,
  vec3,
  type KiteConfig,
} from '../src/index.js';

/** A neutral, slack-line configuration for isolating equations of motion. */
export function makeSlackConfig(): KiteConfig {
  const config = createDefaultKiteConfig();
  config.mass = 1;
  config.inertia = vec3(1, 1, 1);
  config.area = 0;
  config.tailArea = 0;
  config.tailDragCoefficient = 0;
  config.linearDamping = 0;
  config.gravity = 9.81;
  config.bridleOffset = vec3();
  config.centerOfPressureOffset = vec3();
  config.tailOffset = vec3();
  config.lineGuideOffset = 0;
  config.trimOffset = 0;
  config.anchor = vec3();
  config.groundHeight = -100;
  config.initialState = {
    position: vec3(0, 10, 0),
    quaternion: identityQuat(),
    velocity: vec3(),
    angularVelocity: vec3(),
  };
  config.tether = {
    segmentCount: 4,
    massPerMeter: 0.01,
    diameter: 0,
    dragCoefficient: 0,
    initialLength: 100,
    minLength: 1,
    maxLength: 200,
    maxReelSpeed: 100,
    compliance: 0,
    groundFriction: 0,
  };
  config.coefficients.angularDamping = vec3();
  config.coefficients.cmAlpha = 0;
  config.coefficients.cmPitchDamping = 0;
  config.coefficients.cnBeta = 0;
  config.coefficients.cnYawDamping = 0;
  config.coefficients.clBeta = 0;
  config.coefficients.clRollDamping = 0;
  return config;
}

export function assertClose(actual: number, expected: number, tolerance = 1e-9): void {
  if (Math.abs(actual - expected) > tolerance) {
    throw new Error(`Expected ${actual} to be within ${tolerance} of ${expected}`);
  }
}
