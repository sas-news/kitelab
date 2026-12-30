import { describe, expect, it } from 'vitest';
import { buildKite, FlightSession, GustyWind, KITES, SIZE_RANGE, usualDesign, Weather, type KiteId } from '../src/index.js';

const SHAPES = Object.keys(KITES) as KiteId[];
const fly = (design: ReturnType<typeof usualDesign>, speed: number, seconds = 25) => {
  const s = new FlightSession(new GustyWind({ speed, seed: 5 }), { x: 0, y: 1.2, z: 0 });
  s.changeKite(buildKite(design));
  s.take();
  for (let i = 0; i < seconds * 60; i += 1) s.update(1 / 60);
  return s;
};

describe('kite designs', () => {
  it.each(SHAPES)('the usual %s is the one it always was', (shape) => {
    const built = buildKite(usualDesign(shape)), base = KITES[shape];
    for (const key of ['mass', 'addedMass', 'tailDragArea', 'tailMass', 'lineStrength', 'noseY'] as const) expect(built[key]).toBeCloseTo(base[key], 9);
    expect(built.wings).toEqual(base.wings);
  });

  it.each(SHAPES)('%s stays sane at every size, with and without a tail', (shape) => {
    for (const size of SIZE_RANGE) {
      for (const tail of [0, 8]) {
        const s = fly({ ...usualDesign(shape), size, tail, hummer: true, lights: true }, 7, 8);
        expect(Number.isFinite(s.height + s.sim.tension)).toBe(true);
        expect(s.sim.tension).toBeLessThan(shape === 'giant' ? 9000 : 2000);
      }
    }
  });

  it('a bigger kite pulls harder', () => {
    const pull = (size: number) => {
      const s = fly({ ...usualDesign('rokkaku'), size }, 6);
      let sum = 0;
      for (let i = 0; i < 600; i += 1) { s.update(1 / 60); sum += s.sim.tension / 600; }
      return sum;
    };
    expect(pull(1.4)).toBeGreaterThan(pull(0.8) * 1.8);
  });
  it('a line of 300 m is not much longer under a great kite', () => {
    const s = new FlightSession(new Weather({ speed: 9 }), { x: 0, y: 1.3, z: 0 });
    s.changeKite(buildKite({ ...usualDesign('giant'), line: 3 })); s.strength = 1; s.sim.line.maxLength = 300; s.take(); s.launch();
    for (let i = 0; i < 60 * 100; i += 1) { s.update(1 / 60); if (i === 600) s.letOut(true); }
    const { x, y, z } = s.sim.position;
    expect(s.lineOut).toBeGreaterThan(250); expect(Math.hypot(x, y - 1.3, z)).toBeLessThan(s.lineOut * 1.08 + 4);
  });
  it('off its line it is fetched by itself, or stays where it came down until asked for', () => {
    for (const recover of [true, false]) {
      const s = new FlightSession(new Weather({ speed: 7 }), { x: 0, y: 1.3, z: 0 }), run = (n: number) => { for (let i = 0; i < 60 * n; i += 1) s.update(1 / 60) };
      s.assist = false; s.recover = recover; s.changeKite(buildKite(usualDesign('diamond'))); s.take(); s.press(); s.release(); run(8); s.sim.cut = true; run(30);
      expect(s.phase).toBe(recover ? 'ready' : 'lost');
      if (recover) continue;
      expect(s.sim.grounded).toBe(true); expect(Math.hypot(s.sim.position.x, s.sim.position.z)).toBeGreaterThan(20);
      s.press(); s.release(); run(3); expect(s.phase).toBe('ready');
      // Or picked up by hand.
      s.press(); s.release(); run(8); s.sim.cut = true; run(30); expect(s.phase).toBe('lost');
      s.carryKite({ x: 0, y: 1.2, z: -20 }, { x: 0, y: 0, z: 0, w: 1 }); run(1); expect(s.phase).toBe('carried'); expect(s.sim.cut).toBe(false);
    }
  });
});
