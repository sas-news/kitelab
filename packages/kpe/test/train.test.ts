import { describe, expect, it } from 'vitest';
import { buildKite, cameraAt, FlightSession, GustyWind, Hanger, loadForce, rotate, trimPose, uprightOf, usualDesign, type KiteDesign } from '../src/index.js';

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

  it('a thicker line is stronger, but much heavier, lower and slower to wind', () => {
    const usual = buildKite(usualDesign('diamond')), thick = buildKite({ ...usualDesign('diamond'), line: 3 });
    expect(thick.lineStrength).toBe(4 * usual.lineStrength);
    expect(fly({ line: 3 }).s.sim.line.density).toBeCloseTo(8 * fly({}).s.sim.line.density);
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
    expect(height(3)).toBeLessThan(height(1) - 10);
    const wound = (line: number) => {
      const { s } = fly({ line }), before = s.lineOut;
      s.windIn(true);
      for (let i = 0; i < 180; i += 1) s.update(1 / 60);
      return before - s.lineOut;
    };
    expect(wound(3)).toBeLessThan(0.8 * wound(1));
  });

  it('carries a camera up, which weighs the line down', () => {
    const { camera, s } = fly({ camera: 'picavet' });
    expect(s.phase).toBe('flying');
    expect(camera.y).toBeGreaterThan(12);
    expect(fly({ train: 2, camera: 'picavet' }).camera.y).toBeGreaterThan(camera.y);
  });

  it('a camera can be tied on and taken off in flight', () => {
    const { s } = fly({});
    // At the height of a line that stays as it is.
    s.letOut(false);
    for (let i = 0; i < 600; i += 1) s.update(1 / 60);
    const before = s.height;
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

  it('stays below a line that climbs fast or is thrown about', () => {
    const still = { x: 0, y: 0, z: 0 }, tilt = (h: Hanger, at: { x: number; y: number; z: number }) =>
      Math.atan2(Math.hypot(h.position.x - at.x, h.position.z - at.z), at.y - h.position.y);
    // Straight up at an even pace nothing pushes it aside: whatever swing it began with dies down.
    for (const delta of [1 / 60, 1 / 25]) {
      const h = new Hanger(0.7, 3), at = { x: 0, y: 20, z: 0 };
      h.update(delta, at, still);
      at.x = 0.3;
      for (let t = 0; t < 6; t += delta) { at.y += 9 * delta; h.update(delta, at, still); }
      expect(tilt(h, at)).toBeLessThan(0.1);
    }
    const h = new Hanger(0.7, 0.8), at = { x: 0, y: 40, z: 0 };
    let widest = 0;
    for (let i = 0; i < 1200; i += 1) {
      const t = i / 60;
      at.x = 2 * Math.sin(4 * t); at.y = 40 + 1.5 * Math.sin(7 * t);
      h.update(1 / 60, at, still);
      widest = Math.max(widest, tilt(h, at));
    }
    expect(widest).toBeLessThan(Math.PI / 2 - 0.4);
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

  it('keeps calm on the ground, however the line is dragged about, and follows its string in the air', () => {
    const h = new Hanger(0.7, 0.8), still = { x: 0, y: 0, z: 0 }, up = { x: 0, y: 1, z: 0 }, was = { ...up };
    let most = 0;
    for (let i = 0; i < 900; i += 1) {
      const t = i / 60, at = { x: 1.5 * Math.sin(2 * t), y: 0.15 + 0.13 * Math.sin(5 * t), z: Math.sin(3 * t) };
      h.update(1 / 60, at, still);
      uprightOf({ x: at.x - h.position.x, y: at.y - h.position.y, z: at.z - h.position.z }, at.y, 0.7, up);
      most = Math.max(most, Math.hypot(up.x - was.x, up.y - was.y, up.z - was.z));
      Object.assign(was, up);
      expect(h.position.y).toBeGreaterThan(0);
      expect(Math.hypot(at.x - h.position.x, at.z - h.position.z)).toBeLessThan(0.75);
    }
    expect(most).toBeLessThan(0.02);
    uprightOf({ x: 0.35, y: 0.6, z: 0 }, 30, 0.7, up);
    expect(up.x / up.y).toBeCloseTo(0.35 / 0.6);
  });

  it('bears being snatched away in somebody\'s hand, and a line that has come to grief is laid out anew', () => {
    for (const leap of [9, 60, 700]) {
      const { s } = fly({ train: 5, line: 3, camera: 'picavet' }, 10), p = { ...s.sim.position }, q = { ...s.sim.quaternion };
      for (let i = 0; i < 240; i += 1) {
        s.carryKite(i < 3 ? p : { x: p.x, y: 1.8, z: p.z + leap }, q); s.update(1 / 60);
        expect(Array.from(s.sim.getRenderState().nodes).every(Number.isFinite)).toBe(true);
      }
      s.sim.lineAt(3, p, { x: 0, y: 0, z: 0 });
      (s.sim as unknown as { p: Float64Array }).p.fill(NaN, 3);
      s.moveHand({ x: NaN, y: 1, z: 0 }); s.update(1 / 60); s.update(1 / 60);
      expect(Array.from(s.sim.getRenderState().nodes).every(Number.isFinite)).toBe(true);
      s.throwKite(); for (let i = 0; i < 300; i += 1) s.update(1 / 60);
      expect(Number.isFinite(s.sim.position.x + s.sim.position.y + s.sim.position.z)).toBe(true);
    }
  });
});
