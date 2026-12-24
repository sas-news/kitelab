import { describe, expect, it } from 'vitest';
import {
  ConstantWind,
  KiteSimulation,
  ProfileWind,
  cloneVec,
  vec3,
  type SimulationSnapshot,
  type Wind,
} from '../src/index.js';
import { makeSlackConfig } from './helpers.js';

class MutableWind implements Wind {
  velocity = vec3();

  sample(_position: ReturnType<typeof vec3>, _time: number): ReturnType<typeof vec3> {
    return cloneVec(this.velocity);
  }
}

describe('KiteSimulation fixed-step motion', () => {
  it('matches semi-implicit gravity-only integrals exactly', () => {
    const config = makeSlackConfig();
    const dt = 0.01;
    const simulation = new KiteSimulation({
      config,
      wind: new ConstantWind(),
      fixedDt: dt,
      solverSubsteps: 1,
    });
    const steps = 10;
    for (let i = 0; i < steps; i += 1) simulation.stepFixed();
    const snapshot = simulation.getSnapshot();
    expect(snapshot.velocity.y).toBeCloseTo(-config.gravity * steps * dt, 10);
    expect(snapshot.position.y).toBeCloseTo(
      10 - config.gravity * dt * dt * steps * (steps + 1) / 2,
      12,
    );
    expect(snapshot.forces.gravity.y).toBeCloseTo(-config.mass * config.gravity, 12);
    expect(snapshot.forces.aerodynamic).toEqual(vec3());
    expect(snapshot.forces.tether).toEqual(vec3());
  });

  it('has zero aerodynamic force for stationary kite in zero wind', () => {
    const config = makeSlackConfig();
    config.gravity = 0;
    config.area = 1;
    const simulation = new KiteSimulation({ config, wind: new ConstantWind() });
    simulation.stepFixed();
    const snapshot = simulation.getSnapshot();
    expect(snapshot.airSpeed).toBe(0);
    expect(snapshot.apparentWind).toEqual(vec3());
    expect(snapshot.forces.aerodynamic).toEqual(vec3());
    expect(snapshot.forces.total).toEqual(vec3());
  });

  it('accelerates from constant wind according to q·S·C and semi-implicit Euler', () => {
    const config = makeSlackConfig();
    config.gravity = 0;
    config.area = 2;
    config.airDensity = 1.2;
    config.coefficients.cl0 = 0.4;
    config.coefficients.clAlpha = 0;
    config.coefficients.cd0 = 0.1;
    config.coefficients.inducedDragFactor = 0;
    const dt = 0.01;
    const simulation = new KiteSimulation({
      config,
      wind: new ConstantWind(vec3(-5, 0, 0)),
      fixedDt: dt,
      solverSubsteps: 1,
    });
    simulation.stepFixed();
    const snapshot = simulation.getSnapshot();
    const pressureArea = 0.5 * 1.2 * 25 * 2;
    const force = vec3(-pressureArea * 0.1, 0, -pressureArea * 0.4);
    expect(snapshot.forces.aerodynamic.x).toBeCloseTo(force.x, 10);
    expect(snapshot.forces.aerodynamic.z).toBeCloseTo(force.z, 10);
    expect(snapshot.velocity.x).toBeCloseTo(force.x * dt / config.mass, 10);
    expect(snapshot.velocity.z).toBeCloseTo(force.z * dt / config.mass, 10);
    expect(snapshot.position.x).toBeCloseTo(force.x * dt * dt / config.mass, 10);
    expect(snapshot.position.z).toBeCloseTo(force.z * dt * dt / config.mass, 10);
  });

  it('responds when an external wind source changes', () => {
    const config = makeSlackConfig();
    config.gravity = 0;
    config.area = 1;
    config.coefficients.cl0 = 0;
    config.coefficients.clAlpha = 0;
    config.coefficients.cd0 = 0.1;
    config.coefficients.inducedDragFactor = 0;
    const wind = new MutableWind();
    const simulation = new KiteSimulation({
      config,
      wind,
      fixedDt: 0.01,
      solverSubsteps: 1,
    });
    simulation.stepFixed();
    expect(simulation.getSnapshot().velocity.x).toBeCloseTo(0, 12);
    wind.velocity = vec3(-5, 0, 0);
    simulation.stepFixed();
    const downwindVelocity = simulation.getSnapshot().velocity.x;
    expect(downwindVelocity).toBeLessThan(0);
    wind.velocity = vec3();
    simulation.stepFixed();
    expect(simulation.getSnapshot().velocity.x).toBeGreaterThan(downwindVelocity);
  });

  it('uses line guide through bridle torque, never direct attitude setting', () => {
    const config = makeSlackConfig();
    config.gravity = 0;
    config.tether.segmentCount = 1;
    config.tether.initialLength = 10;
    config.initialState.position = vec3(10, 0, 0);
    config.bridleOffset = vec3(0, 0.5, 0);
    config.lineGuideOffset = 0.5;
    const simulation = new KiteSimulation({
      config,
      wind: new ConstantWind(),
      fixedDt: 0.01,
      solverSubsteps: 1,
      solverIterations: 4,
    });
    const before = simulation.getSnapshot();
    simulation.setInput({ lineGuide: 1, trim: 0.5, brake: 0.2 });
    const commanded = simulation.getSnapshot();
    expect(commanded.quaternion).toEqual(before.quaternion);
    expect(commanded.angularVelocity).toEqual(before.angularVelocity);
    simulation.stepFixed();
    const after = simulation.getSnapshot();
    expect(after.tension).toBeGreaterThan(0);
    expect(after.angularVelocity.z).toBeGreaterThan(0);
    expect(after.forces.tetherMoment.z).toBeGreaterThan(0);
  });

  it('clamps reel speed and rest length at payout and reel-in limits', () => {
    const config = makeSlackConfig();
    config.gravity = 0;
    config.initialState.position = vec3(0, 1, 0);
    config.tether.initialLength = 10;
    config.tether.minLength = 8;
    config.tether.maxLength = 12;
    config.tether.maxReelSpeed = 2;
    const simulation = new KiteSimulation({ config, wind: new ConstantWind(), fixedDt: 0.1 });
    simulation.setInput({ reelSpeed: 99 });
    expect(simulation.getSnapshot().input.reelSpeed).toBe(2);
    simulation.stepFixed();
    expect(simulation.getSnapshot().restLength).toBeCloseTo(10.2, 12);
    simulation.setInput({ reelSpeed: -99 });
    for (let i = 0; i < 20; i += 1) simulation.stepFixed();
    expect(simulation.getSnapshot().restLength).toBe(8);
    simulation.setInput({ reelSpeed: 99 });
    for (let i = 0; i < 20; i += 1) simulation.stepFixed();
    expect(simulation.getSnapshot().restLength).toBe(12);
  });
});

describe('determinism, accumulation, and interpolation', () => {
  it('reproduces seeded wind and input histories exactly, including after reset', () => {
    const options = {
      wind: new ProfileWind({ turbulenceSeed: 42 }),
      fixedDt: 1 / 120,
      solverSubsteps: 2,
      solverIterations: 8,
    };
    const first = new KiteSimulation(options);
    const second = new KiteSimulation(options);
    const run = (simulation: KiteSimulation): void => {
      for (let i = 0; i < 60; i += 1) {
        simulation.setInput({
          reelSpeed: 0.2 * Math.sin(i * 0.1),
          brake: (i % 20) / 100,
          lineGuide: 0.1 * Math.cos(i * 0.07),
          trim: 0,
        });
        simulation.stepFixed();
      }
    };
    run(first);
    run(second);
    const expected = first.getSnapshot();
    expect(second.getSnapshot()).toEqual(expected);
    first.reset();
    run(first);
    expect(first.getSnapshot()).toEqual(expected);
  });

  it('separates frame accumulation from fixed steps and interpolates endpoint states', () => {
    const config = makeSlackConfig();
    const simulation = new KiteSimulation({
      config,
      wind: new ConstantWind(),
      fixedDt: 0.1,
      solverSubsteps: 1,
    });
    expect(simulation.advance(0.04)).toBe(0);
    expect(simulation.time).toBe(0);
    expect(simulation.advance(0.06)).toBe(1);
    expect(simulation.time).toBeCloseTo(0.1, 12);
    expect(simulation.advance(0.025)).toBe(0);
    const current = simulation.getSnapshot();
    const halfway = simulation.getInterpolatedSnapshot(0.5);
    expect(halfway.position.y).toBeCloseTo((10 + current.position.y) / 2, 12);
    expect(simulation.getInterpolatedSnapshot(0).position.y).toBeCloseTo(10, 12);
    expect(simulation.getInterpolatedSnapshot(1).position.y).toBeCloseTo(current.position.y, 12);
    expect(simulation.accumulator / simulation.fixedDt).toBeCloseTo(0.25, 12);

    const defaultSimulation = new KiteSimulation();
    expect(defaultSimulation.fixedDt).toBeCloseTo(1 / 120, 12);
  });

  it('discards excessive wall time instead of spiraling through fixed steps', () => {
    const simulation = new KiteSimulation({
      config: makeSlackConfig(),
      wind: new ConstantWind(),
      fixedDt: 1 / 120,
      maxFrameSeconds: 0.1,
    });
    expect(simulation.advance(5)).toBe(12);
    expect(simulation.time).toBeCloseTo(0.1, 12);
    expect(simulation.accumulator).toBeLessThan(simulation.fixedDt);
  });

  it('keeps the kite above its simple ground clearance without bounce', () => {
    const config = makeSlackConfig();
    config.groundHeight = 0;
    config.groundClearance = 0.1;
    config.initialState.position = vec3(0, 0.05, 0);
    const simulation = new KiteSimulation({
      config,
      wind: new ConstantWind(),
      fixedDt: 0.01,
      solverSubsteps: 1,
    });
    for (let i = 0; i < 60; i += 1) simulation.stepFixed();
    const snapshot = simulation.getSnapshot();
    expect(snapshot.position.y).toBeCloseTo(0.1, 12);
    expect(snapshot.velocity.y).toBeGreaterThanOrEqual(0);
  });

  it('moves only the fixed anchor when setAnchor is called', () => {
    const config = makeSlackConfig();
    config.gravity = 0;
    const simulation = new KiteSimulation({ config, wind: new ConstantWind() });
    const before = simulation.getSnapshot();
    simulation.setAnchor(vec3(1, 2, 3));
    const after = simulation.getSnapshot();
    expect(after.nodes[0]!.position).toEqual(vec3(1, 2, 3));
    expect(after.position).toEqual(before.position);
    expect(after.time).toBe(before.time);
    simulation.stepFixed();
    expect(simulation.getSnapshot().nodes[0]!.position).toEqual(vec3(1, 2, 3));
  });

  it('returns defensive snapshot copies', () => {
    const simulation = new KiteSimulation({ config: makeSlackConfig(), wind: new ConstantWind() });
    const snapshot = simulation.getSnapshot();
    snapshot.position.x = 999;
    snapshot.nodes[0]!.position.x = 999;
    snapshot.tensions[0] = 999;
    const fresh = simulation.getSnapshot();
    expect(fresh.position.x).not.toBe(999);
    expect(fresh.nodes[0]!.position.x).not.toBe(999);
    expect(fresh.tensions[0]).not.toBe(999);
  });
});

describe('stability and timestep refinement', () => {
  it('keeps the default coupled system finite with bounded nonnegative tension', () => {
    const simulation = new KiteSimulation({
      wind: new ProfileWind({ turbulenceSeed: 7 }),
    });
    for (let frame = 0; frame < 300; frame += 1) {
      if (frame % 30 === 0) {
        simulation.setInput({
          reelSpeed: 0.1 * Math.sin(frame * 0.03),
          brake: 0.1,
          lineGuide: 0.05 * Math.sin(frame * 0.02),
          trim: 0,
        });
      }
      simulation.advance(1 / 60);
    }
    expectFiniteSnapshot(simulation.getSnapshot());
  });

  it('keeps the tuned default inside its 30 s numerical regression envelope', () => {
    // This guards the chosen prototype parameters, not real-world accuracy.
    const simulation = new KiteSimulation({
      wind: new ProfileWind({ turbulenceSeed: 1 }),
    });
    simulation.setInput({ reelSpeed: 0.05, brake: 0.1, lineGuide: 0, trim: 0 });
    let minAltitudeAfterFiveSeconds = Number.POSITIVE_INFINITY;
    let maxTensionAfterFiveSeconds = 0;
    for (let i = 0; i < 3600; i += 1) {
      simulation.stepFixed();
      const snapshot = simulation.getSnapshot();
      if (snapshot.time >= 5) {
        minAltitudeAfterFiveSeconds = Math.min(minAltitudeAfterFiveSeconds, snapshot.position.y);
        maxTensionAfterFiveSeconds = Math.max(maxTensionAfterFiveSeconds, snapshot.tension);
      }
    }
    expect(minAltitudeAfterFiveSeconds).toBeGreaterThan(1);
    expect(maxTensionAfterFiveSeconds).toBeLessThan(200);
    expect(simulation.getSnapshot().position.y).toBeGreaterThan(2);
    expectFiniteSnapshot(simulation.getSnapshot());
  });

  it('converges to the analytic linear-damping trajectory at first order', () => {
    const damping = 0.4;
    const duration = 0.5;
    const errors: number[] = [];
    for (const dt of [0.05, 0.025, 0.0125]) {
      const config = makeSlackConfig();
      config.gravity = 0;
      config.linearDamping = damping;
      config.initialState.position = vec3();
      config.initialState.velocity = vec3(1, 0, 0);
      const simulation = new KiteSimulation({
        config,
        wind: new ConstantWind(),
        fixedDt: dt,
        solverSubsteps: 1,
      });
      const steps = Math.round(duration / dt);
      for (let i = 0; i < steps; i += 1) simulation.stepFixed();
      const exactX = (config.mass / damping) * (1 - Math.exp(-damping * duration / config.mass));
      errors.push(Math.abs(simulation.getSnapshot().position.x - exactX));
    }
    expect(errors[1]!).toBeLessThan(errors[0]! * 0.65);
    expect(errors[2]!).toBeLessThan(errors[1]! * 0.65);
    expect(errors[2]!).toBeLessThan(0.002);
  });

  it('reduces constant-wind trajectory error under timestep refinement', () => {
    const duration = 0.4;
    const run = (dt: number): SimulationSnapshot => {
      const config = makeSlackConfig();
      config.gravity = 0;
      config.area = 0.8;
      config.initialState.position = vec3();
      config.coefficients.cl0 = 0;
      config.coefficients.clAlpha = 0;
      config.coefficients.clFlatPlate = 0;
      config.coefficients.cd0 = 0.15;
      config.coefficients.inducedDragFactor = 0;
      config.coefficients.stallDrag = 0;
      const simulation = new KiteSimulation({
        config,
        wind: new ConstantWind(vec3(-4, 0, 0)),
        fixedDt: dt,
        solverSubsteps: 1,
      });
      const steps = Math.round(duration / dt);
      for (let i = 0; i < steps; i += 1) simulation.stepFixed();
      return simulation.getSnapshot();
    };
    const reference = run(0.00625).position;
    const coarse = run(0.05).position;
    const medium = run(0.025).position;
    const fine = run(0.0125).position;
    const error = (position: ReturnType<typeof vec3>): number => Math.hypot(
      position.x - reference.x,
      position.y - reference.y,
      position.z - reference.z,
    );
    expect(error(medium)).toBeLessThan(error(coarse));
    expect(error(fine)).toBeLessThan(error(medium));
    expect(error(fine)).toBeLessThan(0.002);
  });
});

function expectFiniteSnapshot(snapshot: SimulationSnapshot): void {
  const vectors = [
    snapshot.position,
    snapshot.velocity,
    snapshot.angularVelocity,
    snapshot.apparentWind,
    snapshot.forces.total,
    snapshot.forces.tether,
  ];
  for (const vector of vectors) {
    expect(Number.isFinite(vector.x)).toBe(true);
    expect(Number.isFinite(vector.y)).toBe(true);
    expect(Number.isFinite(vector.z)).toBe(true);
  }
  expect(Number.isFinite(snapshot.quaternion.x)).toBe(true);
  expect(Number.isFinite(snapshot.quaternion.y)).toBe(true);
  expect(Number.isFinite(snapshot.quaternion.z)).toBe(true);
  expect(Number.isFinite(snapshot.quaternion.w)).toBe(true);
  expect(Math.hypot(
    snapshot.quaternion.x,
    snapshot.quaternion.y,
    snapshot.quaternion.z,
    snapshot.quaternion.w,
  )).toBeCloseTo(1, 10);
  expect(snapshot.tension).toBeGreaterThanOrEqual(0);
  expect(Number.isFinite(snapshot.tension)).toBe(true);
  for (const tension of snapshot.tensions) {
    expect(Number.isFinite(tension)).toBe(true);
    expect(tension).toBeGreaterThanOrEqual(0);
  }
  for (const node of snapshot.nodes) {
    expect(Number.isFinite(node.position.x)).toBe(true);
    expect(Number.isFinite(node.position.y)).toBe(true);
    expect(Number.isFinite(node.position.z)).toBe(true);
    if (node.kind === 'free') expect(node.position.y).toBeGreaterThanOrEqual(-1e-8);
  }
}
