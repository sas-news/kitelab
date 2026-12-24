import { describe, expect, it } from 'vitest';
import {
  ConstantWind,
  ProfileWind,
  computeAerodynamicCoefficients,
  computeAerodynamics,
  computeTailDrag,
  createDefaultKiteConfig,
  identityQuat,
  quatFromAxisAngle,
  vec3,
  type ProfileWindConfig,
} from '../src/index.js';

function quietWind(overrides: Partial<ProfileWindConfig> = {}): ProfileWind {
  return new ProfileWind({
    gustAmplitude: 0,
    gustPeriodSeconds: 0,
    turbulenceIntensity: 0,
    veerRadiansPerMeter: 0,
    ...overrides,
  });
}

describe('wind profiles', () => {
  it('returns defensive copies from constant wind', () => {
    const wind = new ConstantWind(vec3(1, 2, 3));
    const sample = wind.sample(vec3(), 0);
    sample.x = 99;
    expect(wind.sample(vec3(), 100)).toEqual(vec3(1, 2, 3));
  });

  it('obeys the altitude power law', () => {
    const wind = quietWind({
      baseSpeed: 10,
      direction: vec3(-1, 0, 0),
      referenceHeight: 10,
      shearExponent: 0.5,
    });
    const sample = wind.sample(vec3(0, 40, 0), 0);
    expect(sample.x).toBeCloseTo(-20, 12);
    expect(sample.y).toBeCloseTo(0, 12);
    expect(sample.z).toBeCloseTo(0, 12);
  });

  it('veers direction about world +y with altitude', () => {
    const veer = 0.1;
    const wind = quietWind({
      baseSpeed: 1,
      direction: vec3(1, 0, 0),
      referenceHeight: 10,
      shearExponent: 0,
      veerRadiansPerMeter: veer,
    });
    const sample = wind.sample(vec3(0, 10 + Math.PI / (2 * veer), 0), 0);
    expect(sample.x).toBeCloseTo(0, 12);
    expect(sample.z).toBeCloseTo(-1, 12);
  });

  it('evaluates periodic gusts at the configured phase', () => {
    const wind = quietWind({
      baseSpeed: 2,
      direction: vec3(1, 0, 0),
      shearExponent: 0,
      gustAmplitude: 0.25,
      gustPeriodSeconds: 4,
    });
    expect(wind.sample(vec3(0, 10, 0), 0).x).toBeCloseTo(2, 12);
    expect(wind.sample(vec3(0, 10, 0), 1).x).toBeCloseTo(2.5, 12);
  });

  it('is reproducible for a seed and sensitive to seed and time', () => {
    const settings: Partial<ProfileWindConfig> = {
      baseSpeed: 3,
      direction: vec3(1, 0, 0),
      shearExponent: 0,
      turbulenceIntensity: 0.2,
      turbulenceSeed: 123,
    };
    const first = quietWind(settings);
    const second = quietWind(settings);
    const different = quietWind({ ...settings, turbulenceSeed: 456 });
    const position = vec3(2, 12, -3);
    expect(first.sample(position, 0.7)).toEqual(second.sample(position, 0.7));
    expect(first.sample(position, 0.7)).not.toEqual(different.sample(position, 0.7));
    expect(first.sample(position, 0.7)).not.toEqual(first.sample(position, 1.7));
  });
});

describe('quasi-steady aerodynamics', () => {
  it('derives drag and lift from dynamic pressure at zero alpha', () => {
    const config = createDefaultKiteConfig();
    config.area = 2;
    config.airDensity = 1.2;
    config.coefficients.cl0 = 0.4;
    config.coefficients.clAlpha = 0;
    config.coefficients.cd0 = 0.1;
    config.coefficients.inducedDragFactor = 0;
    config.coefficients.angularDamping = vec3();
    const result = computeAerodynamics(config, {
      velocity: vec3(),
      quaternion: identityQuat(),
      angularVelocity: vec3(),
      windVelocity: vec3(-5, 0, 0),
      brake: 0,
    });
    const dynamicPressure = 0.5 * 1.2 * 5 * 5;
    expect(result.dynamicPressure).toBeCloseTo(dynamicPressure, 12);
    expect(result.alpha).toBeCloseTo(0, 12);
    expect(result.forceWorld.x).toBeCloseTo(-dynamicPressure * 2 * 0.1, 12);
    expect(result.forceWorld.y).toBeCloseTo(0, 12);
    expect(result.forceWorld.z).toBeCloseTo(-dynamicPressure * 2 * 0.4, 12);
  });

  it('uses restoring pitch/yaw signs and opposing rate damping', () => {
    const config = createDefaultKiteConfig();
    config.area = 1;
    config.airDensity = 1;
    config.coefficients.cmAlpha = 0.5;
    config.coefficients.cnBeta = 0.4;
    config.coefficients.cmPitchDamping = 0;
    config.coefficients.cnYawDamping = 0;
    config.coefficients.clBeta = 0;
    config.coefficients.clRollDamping = 0;
    config.coefficients.angularDamping = vec3();
    const alpha = 0.1;
    const relativeAlpha = vec3(10 * Math.cos(alpha), 0, -10 * Math.sin(alpha));
    const pitch = computeAerodynamics(config, {
      velocity: vec3(),
      quaternion: identityQuat(),
      angularVelocity: vec3(),
      windVelocity: vec3(-relativeAlpha.x, -relativeAlpha.y, -relativeAlpha.z),
      brake: 0,
    });
    expect(pitch.alpha).toBeCloseTo(alpha, 12);
    expect(pitch.momentBody.y).toBeGreaterThan(0);

    const beta = 0.12;
    const relativeBeta = vec3(10 * Math.cos(beta), 10 * Math.sin(beta), 0);
    const yaw = computeAerodynamics(config, {
      velocity: vec3(),
      quaternion: identityQuat(),
      angularVelocity: vec3(),
      windVelocity: vec3(-relativeBeta.x, -relativeBeta.y, -relativeBeta.z),
      brake: 0,
    });
    expect(yaw.beta).toBeCloseTo(beta, 12);
    expect(yaw.momentBody.z).toBeGreaterThan(0);

    config.coefficients.cmPitchDamping = -2;
    const damped = computeAerodynamics(config, {
      velocity: vec3(),
      quaternion: identityQuat(),
      angularVelocity: vec3(0, 2, 0),
      windVelocity: vec3(-10, 0, 0),
      brake: 0,
    });
    expect(damped.momentBody.y).toBeLessThan(0);
  });

  it('smoothly blends attached lift to separated flat-plate behavior', () => {
    const c = createDefaultKiteConfig().coefficients;
    const attachedAlpha = 0.1;
    const attached = computeAerodynamicCoefficients(attachedAlpha, 0, 0, c);
    expect(attached.stallBlend).toBe(0);
    expect(attached.lift).toBeCloseTo(c.cl0 + c.clAlpha * attachedAlpha, 12);
    expect(computeAerodynamicCoefficients(c.stallStart, 0, 0, c).stallBlend).toBe(0);
    expect(computeAerodynamicCoefficients(c.stallEnd, 0, 0, c).stallBlend).toBe(1);

    const middleAlpha = (c.stallStart + c.stallEnd) / 2;
    const middle = computeAerodynamicCoefficients(middleAlpha, 0, 0, c);
    expect(middle.stallBlend).toBeGreaterThan(0);
    expect(middle.stallBlend).toBeLessThan(1);
    const separatedAlpha = Math.PI / 2;
    const separated = computeAerodynamicCoefficients(separatedAlpha, 0, 0, c);
    expect(separated.stallBlend).toBe(1);
    expect(separated.lift).toBeCloseTo(c.clFlatPlate * Math.sin(2 * separatedAlpha), 12);
    expect(separated.drag).toBeGreaterThan(attached.drag);
  });

  it('brake adds drag and reduces lift without a steering command', () => {
    const c = createDefaultKiteConfig().coefficients;
    const unbraked = computeAerodynamicCoefficients(0.1, 0, 0, c);
    const braked = computeAerodynamicCoefficients(0.1, 0, 1, c);
    expect(braked.lift).toBeCloseTo(unbraked.lift * (1 - c.brakeLiftReduction), 12);
    expect(braked.drag).toBeGreaterThan(unbraked.drag);
  });

  it('computes quadratic tail drag from apparent air velocity', () => {
    const config = createDefaultKiteConfig();
    config.airDensity = 1.225;
    config.tailArea = 0.2;
    config.tailDragCoefficient = 1.1;
    const force = computeTailDrag(config, vec3(1, 0, 0), vec3(-2, 0, 0));
    const expectedMagnitude = 0.5 * 1.225 * 1.1 * 0.2 * 3 * 3;
    expect(force.x).toBeCloseTo(-expectedMagnitude, 12);
    expect(force.y).toBe(0);
    expect(force.z).toBe(0);
  });

  it('keeps drag in the body frame before rotating it into world', () => {
    const config = createDefaultKiteConfig();
    config.area = 1;
    config.airDensity = 1;
    config.coefficients.cl0 = 0;
    config.coefficients.clAlpha = 0;
    config.coefficients.clFlatPlate = 0;
    config.coefficients.cd0 = 0.2;
    config.coefficients.inducedDragFactor = 0;
    config.coefficients.stallDrag = 0;
    config.coefficients.cyBeta = 0;
    const rotation = quatFromAxisAngle(vec3(0, 1, 0), Math.PI / 2);
    const result = computeAerodynamics(config, {
      velocity: vec3(),
      quaternion: rotation,
      angularVelocity: vec3(),
      windVelocity: vec3(0, 0, 5),
      brake: 0,
    });
    // Body +x maps to world -z, so relative air is body +x and drag is body -x.
    expect(result.forceBody.x).toBeCloseTo(-2.5, 12);
    expect(result.forceWorld.x).toBeCloseTo(0, 12);
    expect(result.forceWorld.y).toBeCloseTo(0, 12);
    expect(result.forceWorld.z).toBeCloseTo(2.5, 12);
  });

  it('includes rotation-induced local velocity at the center of pressure', () => {
    const config = createDefaultKiteConfig();
    config.centerOfPressureOffset = vec3(1, 0, 0);
    const result = computeAerodynamics(config, {
      velocity: vec3(),
      quaternion: identityQuat(),
      angularVelocity: vec3(0, 0, 1),
      windVelocity: vec3(),
      brake: 0,
    });
    // omega × rCP = (0, 1, 0), hence apparent wind = (0, -1, 0).
    expect(result.apparentWind.x).toBeCloseTo(0, 12);
    expect(result.apparentWind.y).toBeCloseTo(-1, 12);
    expect(result.apparentWind.z).toBeCloseTo(0, 12);
    expect(result.airSpeed).toBeCloseTo(1, 12);
  });
});
