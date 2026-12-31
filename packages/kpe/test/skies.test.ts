import { describe, expect, it, vi } from 'vitest';
import { FlightSession, GustyWind, KITES, KiteSimulation, SKIES, Weather, type KiteId, type SkyId } from '../src/index.js';

const LIMIT = 100;

/** Seconds aloft. `idle` stops the line at 32 m and does nothing; `skilled` works the reel from pull alone. */
function fly(sky: SkyId, kite: KiteId, speed: number, seed: number, who: 'idle' | 'skilled'): number {
  const wind = new Weather({ speed, seed, ...SKIES[sky].weather });
  const s = new FlightSession(wind, { x: 0, y: 1.2, z: 0 });
  s.assist = false;
  s.strength = 1;
  s.changeKite(KITES[kite]);
  s.take();
  const air = { x: 0, y: 0, z: 0 }, weight = 9.8 * (KITES[kite].mass + KITES[kite].tailMass);
  let start = -1, decided = 0;
  for (let now = 0; now < LIMIT + 30; now += 1 / 60) {
    if (s.phase === 'ready') {
      const p = s.sim.position;
      wind.sample(p.x, p.y, p.z, s.sim.time, air);
      if (now > 1 && (Math.hypot(air.x, air.z) > speed * 0.75 || now > 20)) { s.press(); s.release(); s.letOut(true); start = now; }
    } else if (s.phase !== 'flying') return now - start;
    else if (who === 'idle') { if (s.sim.lineLength > 32 && s.reel === 'out') s.letOut(false); }
    else if (now - decided > 0.4) {
      const pull = s.sim.tension / weight, length = s.sim.lineLength;
      const want = s.strain > 0.5 && length < 115 ? 'out' : pull < 1.6 ? 'in'
        : (length < 30 && pull > 2.5) || (length < 60 && pull > 6) ? 'out' : 'hold';
      if (s.reel !== want) { decided = now; if (want === 'in') s.windIn(true); else s.letOut(want === 'out'); }
    }
    s.update(1 / 60);
    if (start >= 0 && now - start > LIMIT) return LIMIT;
  }
  return LIMIT;
}
// Hours of simulated flight: allow for a busy machine.
vi.setConfig({ testTimeout: 60_000 });
const seeds = [1, 2, 3, 4, 5, 6];
const mean = (a: number[]) => a.reduce((x, y) => x + y, 0) / a.length;

describe('skies', () => {
  it.each([['diamond', 5.5], ['diamond', 3.8], ['delta', 3.8], ['rokkaku', 5.5], ['yakko', 8.5]] as [KiteId, number][])(
    'a calm sky keeps an idle %s up at %d m/s', (kite, speed) => {
      expect(seeds.filter((s) => fly('calm', kite, speed, s, 'idle') === LIMIT).length).toBeGreaterThanOrEqual(5);
    });

  it.each([['normal', 'diamond', 5.5], ['normal', 'rokkaku', 5.5], ['hard', 'rokkaku', 5.5]] as [SkyId, KiteId, number][])(
    'a %s sky brings down whoever does nothing, and rewards working the reel (%s, %d m/s)', (sky, kite, speed) => {
      const idle = seeds.map((s) => fly(sky, kite, speed, s, 'idle'));
      const skilled = seeds.map((s) => fly(sky, kite, speed, s, 'skilled'));
      expect(idle.filter((t) => t < LIMIT).length).toBeGreaterThanOrEqual(4);
      expect(mean(skilled)).toBeGreaterThan(mean(idle) * 1.3);
    });

  it('a wild sky is hard even with skill', () => {
    expect(mean(seeds.map((s) => fly('wild', 'diamond', 5.5, s, 'skilled')))).toBeLessThan(80);
  });

  it('really does stop, and really does reverse', () => {
    const wind = new Weather({ speed: 6, seed: 3, ...SKIES.wild.weather });
    const air = { x: 0, y: 0, z: 0 };
    let still = 0, against = 0;
    for (let t = 0; t < 900; t += 0.5) {
      wind.sample(0, 10, 0, t, air);
      if (Math.hypot(air.x, air.z) < 0.5) still += 1;
      if (air.z > 2) against += 1;
    }
    expect(still).toBeGreaterThan(20);
    expect(against).toBeGreaterThan(20);
  });

  it('is a pure function of place and time', () => {
    const wind = new Weather({ seed: 5, ...SKIES.wild.weather });
    const at = () => ({ ...wind.sample(3, 12, -20, 77.7, { x: 0, y: 0, z: 0 }) });
    const first = at();
    wind.sample(9, 1, 5, 400, { x: 0, y: 0, z: 0 });
    expect(at()).toEqual(first);
  });
});

describe('line and launch', () => {
  it('snaps under too much pull; the kite drifts off and a new one comes', () => {
    const s = new FlightSession(new GustyWind({ speed: 8 }), { x: 0, y: 1.2, z: 0 });
    s.take();
    for (let i = 0; i < 60 * 25; i += 1) s.update(1 / 60);
    const before = s.sim.position.z;
    s.strength = 0.03;
    s.update(1 / 60);
    expect(s.phase).toBe('lost');
    for (let i = 0; i < 60 * 4; i += 1) s.update(1 / 60);
    expect(s.sim.position.z).toBeLessThan(before - 5);
    const n = s.sim.getRenderState().nodes;
    expect(Math.hypot(n[0]! - 0, n[2]! - 0)).toBeGreaterThan(3);
    s.strength = Infinity;
    for (let i = 0; i < 60 * 12; i += 1) s.update(1 / 60);
    expect(s.sim.cut).toBe(false);
    expect(s.phase).toBe('flying');
  });

  it('without assist: a tap releases the kite, a tap after the crash fetches it', () => {
    const wind = new GustyWind();
    const s = new FlightSession(wind, { x: 0, y: 1.2, z: 0 });
    s.assist = false;
    const tap = () => { s.press(); s.update(0.05); s.release(); };
    s.take();
    for (let i = 0; i < 600; i += 1) s.update(1 / 60);
    expect(s.phase).toBe('ready');
    tap();
    expect(s.phase).toBe('flying');
    // Line comes by itself, to the very end of it: a kite let go needs it to climb.
    expect(s.reel).toBe('out');
    for (let i = 0; i < 60 * 60 && s.reel === 'out'; i += 1) s.update(1 / 60);
    expect(s.phase).toBe('flying');
    expect(s.sim.lineLength).toBeCloseTo(s.sim.line.maxLength, 0);
    wind.config.speed = 0;
    for (let i = 0; i < 60 * 60 && s.phase === 'flying'; i += 1) s.update(1 / 60);
    expect(s.phase).toBe('fallen');
    for (let i = 0; i < 300; i += 1) s.update(1 / 60);
    expect(s.phase).toBe('fallen');
    tap();
    expect(s.phase).toBe('returning');
  });

  it.each(Object.keys(KITES) as KiteId[])('%s is symmetric and hangs still from its line in still air', (id) => {
    const sim = new KiteSimulation({ wind: { heading: 0, sample: (_x, _y, _z, _t, o) => { o.x = 0; o.y = 0; o.z = 0; return o; } } });
    sim.setKite(KITES[id]);
    sim.teleportAnchor(0, 30, 0);
    sim.lineLength = 10;
    sim.place({ x: 0, y: 20, z: 0 }, 0, 0);
    sim.letGo();
    // The big one hangs from a long bridle and takes its time to swing out: still on its way down by then.
    for (let i = 0; i < 60 * (id === 'giant' ? 150 : 40); i += 1) sim.advance(1 / 60);
    expect(Math.abs(sim.position.x)).toBeLessThan(0.05);
    expect(Math.hypot(sim.velocity.x, sim.velocity.y, sim.velocity.z)).toBeLessThan(id === 'giant' ? 1.2 : 0.1);
  });

  it('is the same for everyone on the same clock, and calmer at the grass', () => {
    const one = new Weather({ speed: 6, seed: 3, ...SKIES.wild.weather }), two = new Weather({ speed: 6, seed: 3, ...SKIES.wild.weather });
    one.clock = 1000; two.clock = 940;
    const a = one.sample(3, 8, -20, 10, { x: 0, y: 0, z: 0 }), b = two.sample(3, 8, -20, 70, { x: 0, y: 0, z: 0 });
    expect(a).toEqual(b);
    const calm = new GustyWind({ speed: 6, gust: 0, turbulence: 0 });
    const at = (y: number) => Math.abs(calm.sample(0, y, 0, 0, { x: 0, y: 0, z: 0 }).z);
    expect(at(0.3)).toBeLessThan(at(2.5) * 0.55);
  });
});
