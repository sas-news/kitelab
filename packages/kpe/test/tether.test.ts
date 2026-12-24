import { describe, expect, it } from 'vitest';
import {
  ConstantWind,
  KiteSimulation,
  computeTetherNodeDrag,
  vec3,
} from '../src/index.js';
import { makeSlackConfig } from './helpers.js';

describe('tension-only tether', () => {
  it('does not push a slack line or create negative tension', () => {
    const config = makeSlackConfig();
    config.gravity = 0;
    config.tether.segmentCount = 1;
    config.tether.initialLength = 10;
    config.initialState.position = vec3(5, 0, 0);
    const simulation = new KiteSimulation({
      config,
      wind: new ConstantWind(),
      fixedDt: 0.01,
      solverSubsteps: 1,
      solverIterations: 4,
    });
    simulation.stepFixed();
    const snapshot = simulation.getSnapshot();
    expect(snapshot.position.x).toBeCloseTo(5, 12);
    expect(snapshot.velocity.x).toBeCloseTo(0, 12);
    expect(snapshot.tension).toBe(0);
    expect(snapshot.tensions).toEqual([0]);
  });

  it('matches the analytic perfectly inextensible one-segment impulse', () => {
    const config = makeSlackConfig();
    config.gravity = 0;
    config.mass = 2;
    config.tether.segmentCount = 1;
    config.tether.initialLength = 10;
    config.initialState.position = vec3(10, 0, 0);
    config.initialState.velocity = vec3(3, 0, 0);
    const dt = 0.01;
    const simulation = new KiteSimulation({
      config,
      wind: new ConstantWind(),
      fixedDt: dt,
      solverSubsteps: 1,
      solverIterations: 1,
    });
    simulation.stepFixed();
    const snapshot = simulation.getSnapshot();
    // Predicted extension is v*dt. With a fixed anchor, lambda = m*v*dt,
    // so tension = lambda/dt² = m*v/dt and corrected velocity is zero.
    expect(snapshot.position.x).toBeCloseTo(10, 12);
    expect(snapshot.velocity.x).toBeCloseTo(0, 12);
    expect(snapshot.forces.tether.x).toBeCloseTo(-config.mass * 3 / dt, 8);
    expect(snapshot.tension).toBeCloseTo(config.mass * 3 / dt, 8);
    expect(snapshot.tension).toBeGreaterThanOrEqual(0);
  });

  it('distributes line mass and applies quadratic per-node drag', () => {
    const config = makeSlackConfig();
    config.tether.segmentCount = 4;
    config.tether.massPerMeter = 0.02;
    config.tether.initialLength = 8;
    config.tether.diameter = 0.01;
    config.tether.dragCoefficient = 1.2;
    const simulation = new KiteSimulation({ config, wind: new ConstantWind() });
    const snapshot = simulation.getSnapshot();
    const freeNodes = snapshot.nodes.filter((node) => node.kind === 'free');
    expect(freeNodes).toHaveLength(3);
    for (const node of freeNodes) {
      expect(node.mass).toBeCloseTo(0.02 * (8 / 4), 12);
    }

    const drag = computeTetherNodeDrag(
      config.tether,
      1.2,
      2,
      vec3(1, 0, 0),
      vec3(4, 0, 0),
    );
    const expected = 0.5 * 1.2 * 1.2 * (0.01 * 2) * 3 * 3;
    expect(drag.x).toBeCloseTo(expected, 12);
  });

  it('clamps grounded cable nodes without injecting upward velocity', () => {
    const config = makeSlackConfig();
    config.anchor = vec3(0, -5, 0);
    config.groundHeight = 0;
    config.initialState.position = vec3(0, 1, 0);
    const simulation = new KiteSimulation({ config, wind: new ConstantWind() });
    simulation.stepFixed();
    const freeNodes = simulation.getSnapshot().nodes.filter((node) => node.kind === 'free');
    expect(freeNodes.length).toBeGreaterThan(0);
    for (const node of freeNodes) {
      expect(node.position.y).toBeGreaterThanOrEqual(0);
      expect(node.grounded).toBe(true);
      expect(node.velocity.y).toBe(0);
    }
  });
});
