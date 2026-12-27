import { describe, expect, it } from 'vitest';
import { buildKite, cameraAt, FlightSession, GustyWind, Hanger, loadForce, rotate, trimPose, usualDesign, type KiteDesign } from '../src/index.js';

const fly = (change: Partial<KiteDesign>, seconds = 35) => {
  const design = { ...usualDesign('diamond'), ...change };
  const s = new FlightSession(new GustyWind({ speed: 5.5, seed: 5 }), { x: 0, y: 1.2, z: 0 });
  s.changeKite(buildKite(design));
  s.take();
  s.launch();
  for (let i = 0; i < seconds * 60; i += 1) s.update(1 / 60);
  let pull = 0;
  for (let i = 0; i < 600; i += 1) { s.update(1 / 60); pull += s.sim.tension / 600; }
  const camera = { x: 0, y: 0, z: 0 };
  s.pointAt(s.lineOut - cameraAt(design), camera);
  return { s, pull, camera };
};

describe('things tied into the line', () => {
  it('a train pulls harder than one kite', () => {
    expect(fly({ train: 2 }).pull).toBeGreaterThan(2 * fly({}).pull);
  });

  it('a thicker line is stronger, but heavier and lower', () => {
    const usual = buildKite(usualDesign('diamond')), thick = buildKite({ ...usualDesign('diamond'), line: 3 });
    expect(thick.lineStrength).toBe(4 * usual.lineStrength);
    expect(fly({ line: 3 }).s.sim.line.density).toBeCloseTo(4 * fly({}).s.sim.line.density);
    // What it weighs tells in a light wind, with much of it out.
    const height = (line: number) => {
      const s = new FlightSession(new GustyWind({ speed: 3.8, seed: 5 }), { x: 0, y: 1.2, z: 0 });
      s.changeKite(buildKite({ ...usualDesign('diamond'), line }));
      s.take();
      for (let i = 0; i < 1200; i += 1) s.update(1 / 60);
      s.letOut(true);
      for (let i = 0; i < 3600; i += 1) s.update(1 / 60);
      return s.height;
    };
    expect(height(3)).toBeLessThan(height(1) - 4);
  });

  it('carries a camera up, which weighs the line down', () => {
    const { camera, s } = fly({ camera: 'picavet' });
    expect(s.phase).toBe('flying');
    expect(camera.y).toBeGreaterThan(12);
    expect(fly({ train: 2, camera: 'picavet' }).camera.y).toBeGreaterThan(camera.y);
  });

  it('a camera can be tied on and taken off in flight', () => {
    const { s } = fly({}), before = s.height;
    s.refit(buildKite({ ...usualDesign('diamond'), camera: 'rod' }));
    for (let i = 0; i < 300; i += 1) s.update(1 / 60);
    s.refit(buildKite(usualDesign('diamond')));
    for (let i = 0; i < 300; i += 1) s.update(1 / 60);
    expect(s.phase).toBe('flying');
    expect(Math.abs(s.height - before)).toBeLessThan(10);
  });

  it('a kite of the train lifts more than it drags, and not at all in still air', () => {
    const f = loadForce(1, 0.02, 0, 0, -6, { x: 0, y: 0, z: 0 });
    expect(f.y).toBeGreaterThan(-f.z);
    expect(f.z).toBeLessThan(0);
    expect(loadForce(1, 0.02, 0, 0, 0, f)).toEqual({ x: 0, y: 0, z: 0 });
  });

  it.each([[0, -6], [5, 2], [-3, 4]])('its nose points up and into a wind of (%d, %d), face down', (x, z) => {
    const q = trimPose({ x, y: 0, z }, 0, { x: 0, y: 0, z: 0, w: 1 }), speed = Math.hypot(x, z);
    const nose = rotate(q, { x: 0, y: 1, z: 0 }, { x: 0, y: 0, z: 0 }), face = rotate(q, { x: 0, y: 0, z: 1 }, { x: 0, y: 0, z: 0 });
    expect((nose.x * x + nose.z * z) / speed).toBeLessThan(-0.8);
    expect(nose.y).toBeGreaterThan(0.2);
    expect(face.y).toBeLessThan(-0.8);
  });

  it('the pulleys of a Picavet calm a swing sooner than a hook does', () => {
    const swing = (friction: number) => {
      const h = new Hanger(0.7, friction), still = { x: 0, y: 0, z: 0 };
      h.update(1 / 60, { x: 0, y: 20, z: 0 }, still);
      let most = 0;
      for (let i = 0; i < 480; i += 1) {
        h.update(1 / 60, { x: i < 60 ? i * 0.02 : 1.2, y: 20, z: 0 }, still);
        if (i > 300) most = Math.max(most, Math.abs(h.position.x - 1.2));
      }
      return most;
    };
    expect(swing(0.9)).toBeLessThan(swing(0.12) * 0.5);
  });
});
