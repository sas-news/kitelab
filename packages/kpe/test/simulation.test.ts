import { describe, expect, it } from 'vitest';
import { GustyWind, KiteSimulation, rotate, rotateInv, type WindField } from '../src/index.js';

const still: WindField = { heading: 0, sample: (_x, _y, _z, _t, out) => { out.x = 0; out.y = 0; out.z = 0; return out; } };

function fly(speed: number, seed: number, seconds: number, frame = 1 / 60) {
  const sim = new KiteSimulation({ wind: new GustyWind({ speed, seed }) });
  sim.teleportAnchor(0, 1.2, 0);
  sim.lineLength = 25;
  sim.place({ x: 0, y: 14, z: -19 }, 0, 1.1);
  sim.held = false;
  for (let i = Math.round(seconds / frame); i > 0; i -= 1) sim.advance(frame);
  return sim;
}

describe('KiteSimulation', () => {
  it('hangs with a line tension equal to its weight when there is no air movement', () => {
    const sim = new KiteSimulation({ wind: still });
    sim.teleportAnchor(0, 30, 0);
    sim.lineLength = 10;
    sim.place({ x: 0, y: 20.2, z: 0 }, 0, 0);
    sim.held = false;
    for (let i = 0; i < 60 * 40; i += 1) sim.advance(1 / 60);
    const line = sim.line.density * 10 * 23 / 24;
    const weight = (sim.kite.mass + sim.kite.tailMass + line) * 9.81;
    expect(sim.tension / weight).toBeGreaterThan(0.97);
    expect(sim.tension / weight).toBeLessThan(1.03);
  });

  it('never gains energy in still air, with a line that keeps going slack and taut', () => {
    for (const kite of [{}, { normalMax: 1e-9, skinDrag: 0, tailDragArea: 0, pitchDamping: 0 }]) {
      const sim = new KiteSimulation({ wind: still, kite });
      sim.teleportAnchor(0, 30, 0);
      sim.lineLength = 10;
      sim.place({ x: 0, y: 20.2, z: 0 }, 0, 0);
      sim.held = false;
      const energy = () => {
        const k = sim.kite, v = sim.velocity;
        const w = rotateInv(sim.quaternion, sim.omega, { x: 0, y: 0, z: 0 });
        const tail = rotate(sim.quaternion, { x: 0, y: k.tailY, z: 0 }, { x: 0, y: 0, z: 0 });
        return 0.5 * (k.mass + k.addedMass) * (v.x ** 2 + v.y ** 2 + v.z ** 2)
          + 0.5 * (k.inertia.x * w.x ** 2 + k.inertia.y * w.y ** 2 + k.inertia.z * w.z ** 2)
          + 9.81 * (k.mass * sim.position.y + k.tailMass * (sim.position.y + tail.y));
      };
      const start = energy();
      for (let i = 0; i < 120 * 30; i += 1) {
        sim.advance(1 / 120);
        expect(energy()).toBeLessThan(start + 0.05);
      }
    }
  });

  it('free-falls onto the ground and stays there', () => {
    const sim = new KiteSimulation({ wind: still });
    sim.teleportAnchor(0, 1, 0);
    sim.lineLength = 20;
    sim.place({ x: 0, y: 5, z: -5 });
    sim.held = false;
    for (let i = 0; i < 60 * 15; i += 1) sim.advance(1 / 60);
    expect(sim.grounded).toBe(true);
    expect(sim.position.y).toBeGreaterThan(0);
    expect(Math.hypot(sim.velocity.x, sim.velocity.y, sim.velocity.z)).toBeLessThan(0.2);
  });

  it('never stretches the line noticeably, even in strong wind', () => {
    const sim = fly(9, 5, 1);
    for (let i = 0; i < 60 * 20; i += 1) {
      sim.advance(1 / 60);
      const n = sim.getRenderState().nodes;
      let length = 0;
      for (let j = 3; j < n.length; j += 3) {
        length += Math.hypot(n[j]! - n[j - 3]!, n[j + 1]! - n[j - 2]!, n[j + 2]! - n[j - 1]!);
      }
      expect(length).toBeLessThan(sim.lineLength * 1.05);
      expect(sim.tension).toBeGreaterThanOrEqual(0);
    }
  });

  it('does not rattle or stretch on a short line in a violent squall', () => {
    const sim = fly(9, 5, 1);
    sim.lineLength = 16;
    (sim.wind as GustyWind).config.speed = 24;
    let worst = 0;
    for (let i = 0; i < 60 * 15; i += 1) {
      sim.advance(1 / 60);
      if (i < 60) continue;
      const a = sim.getAnchor(), p = sim.position;
      worst = Math.max(worst, Math.hypot(p.x - a.x, p.y - a.y, p.z - a.z) / sim.lineLength);
    }
    expect(sim.time).toBeGreaterThan(10);
    expect(worst).toBeLessThan(1.35);
  });

  it.each([[4.5, 1], [5.5, 2], [5.5, 9], [7.5, 3], [9, 4]])(
    'stays up, nose up, for 60 s in %d m/s wind (seed %d)', (speed, seed) => {
      const sim = fly(speed, seed, 10);
      for (let i = 0; i < 60 * 50; i += 1) {
        sim.advance(1 / 60);
        expect(sim.position.y).toBeGreaterThan(5);
        expect(rotate(sim.quaternion, { x: 0, y: 1, z: 0 }, { x: 0, y: 0, z: 0 }).y).toBeGreaterThan(-0.3);
      }
    });

  it('sinks when the wind dies', () => {
    const wind = new GustyWind({ speed: 5.5 });
    const sim = new KiteSimulation({ wind });
    sim.teleportAnchor(0, 1.2, 0);
    sim.lineLength = 25;
    sim.place({ x: 0, y: 14, z: -19 }, 0, 1.1);
    sim.held = false;
    for (let i = 0; i < 600; i += 1) sim.advance(1 / 60);
    const before = sim.position.y;
    wind.config.speed = 0.5;
    for (let i = 0; i < 900; i += 1) sim.advance(1 / 60);
    expect(sim.position.y).toBeLessThan(before / 2);
  });

  it('gives the same flight at any frame rate', () => {
    const a = fly(5.5, 2, 5, 1 / 120);
    const b = fly(5.5, 2, 5, 1 / 30);
    expect(Math.abs(a.time - b.time)).toBeLessThan(0.02);
    expect(Math.hypot(a.position.x - b.position.x, a.position.y - b.position.y, a.position.z - b.position.z)).toBeLessThan(0.3);
  });

  it('passes a tug on the hand to the kite', () => {
    const pulled = fly(5.5, 2, 10);
    const rest = pulled.tension;
    let peak = 0;
    for (let i = 1; i <= 15; i += 1) {
      pulled.setAnchor(0, 1.2 - i * 0.01, i * 0.05);
      pulled.advance(1 / 60);
      peak = Math.max(peak, pulled.tension);
    }
    expect(peak).toBeGreaterThan(rest * 1.3);
  });
});
