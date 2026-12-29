import { describe, expect, it } from 'vitest';
import { buildKite, FlightSession, GustyWind, KITES, SIZE_RANGE, usualDesign, type KiteId } from '../src/index.js';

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
});
