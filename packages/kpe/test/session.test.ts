import { describe, expect, it } from 'vitest';
import { FlightSession, GustyWind, LAUNCH_LENGTH } from '../src/index.js';

const make = (speed = 5.5, seed = 7) => new FlightSession(new GustyWind({ speed, seed }), { x: 0, y: 1.2, z: 0 });
const run = (s: FlightSession, seconds: number) => {
  for (let i = 0; i < seconds * 60; i += 1) s.update(1 / 60);
};
/** Goes up, and has the reel stopped at 32 m of line. */
const climb = (s: FlightSession, seconds: number) => {
  for (let i = 0; i < seconds * 60; i += 1) { if (s.reel === 'out' && s.lineOut >= 32) s.letOut(false); s.update(1 / 60); }
};

describe('FlightSession', () => {
  it('waits in the helper’s hands until the reel is taken', () => {
    const s = make();
    run(s, 5);
    expect(s.phase).toBe('ready');
    expect(s.sim.position.y).toBeCloseTo(2.2, 1);
  });

  it.each([[4, 1], [4, 2], [5.5, 3], [5.5, 4], [8, 5], [8, 6]])(
    'flies by itself once the reel is taken: %d m/s, seed %d', (speed, seed) => {
      const s = make(speed, seed);
      s.take();
      run(s, 60);
      expect(s.phase).toBe('flying');
      // Nobody stops it, so the reel goes on giving line, to the end of it if there is wind enough.
      expect(s.sim.lineLength).toBeGreaterThan(40);
      expect(s.reel).toBe(s.lineOut < s.sim.line.maxLength ? 'out' : 'hold');
      expect(s.height).toBeGreaterThan(8);
    });

  it('holding winds in and climbs in angle; letting go stops', () => {
    const s = make();
    s.take();
    climb(s, 40);
    s.press();
    run(s, 3);
    expect(s.reel).toBe('in');
    s.release();
    const length = s.sim.lineLength;
    expect(length).toBeLessThan(29);
    run(s, 2);
    expect(s.reel).toBe('hold');
    expect(s.sim.lineLength).toBeCloseTo(length, 5);
  });

  it('a tap lets line out, another tap stops it', () => {
    const s = make();
    s.take();
    climb(s, 40);
    const tap = () => { s.press(); run(s, 0.1); s.release(); };
    const before = s.sim.lineLength;
    tap();
    expect(s.reel).toBe('out');
    run(s, 5);
    expect(s.sim.lineLength).toBeGreaterThan(before + 2);
    tap();
    expect(s.reel).toBe('hold');
  });

  it('keeps flying, locked, after the reel is put down', () => {
    const s = make();
    s.take();
    run(s, 40);
    s.press();
    s.putDown();
    const length = s.sim.lineLength;
    run(s, 10);
    expect(s.phase).toBe('flying');
    expect(s.sim.lineLength).toBe(length);
  });

  it('recovers from a crash without any input', () => {
    const s = make();
    s.take();
    run(s, 20);
    s.sim.place({ x: 0, y: 0.5, z: -20 }, 0, -1.2);
    s.sim.lineLength = 40;
    const seen = new Set<string>();
    for (let i = 0; i < 60 * 40; i += 1) { s.update(1 / 60); seen.add(s.phase); }
    expect(seen.has('fallen')).toBe(true);
    expect(seen.has('returning')).toBe(true);
    expect(s.phase).toBe('flying');
    expect(s.height).toBeGreaterThan(8);
  });

  it('hands the kite back when it is wound all the way in', () => {
    const s = make();
    s.take();
    run(s, 30);
    s.press();
    run(s, 30);
    expect(s.phase).toBe('ready');
    expect(s.sim.lineLength).toBeCloseTo(LAUNCH_LENGTH, 0);
  });

  it('a press sends a kite that was wound in up again, without letting go of the reel', () => {
    const s = make();
    s.take();
    run(s, 25);
    s.press();
    for (let i = 0; i < 60 * 60 && s.phase === 'flying'; i += 1) s.update(1 / 60);
    expect(s.phase).toBe('returning');
    s.release();
    run(s, 8);
    expect([s.phase, s.launching]).toEqual(['ready', false]);
    s.press(); s.release();
    run(s, 25);
    expect(s.phase).toBe('flying');
    expect(s.height).toBeGreaterThan(8);
  });

  it('goes on with a flight taken over from somebody else', () => {
    const s = make(), other = make();
    s.take();
    climb(s, 30);
    const { sim } = s, state = sim.getRenderState();
    other.sim.time = sim.time;
    other.adopt({ position: { ...state.position }, quaternion: { ...state.quaternion }, velocity: { ...sim.velocity }, nodes: state.nodes, length: s.lineOut });
    run(other, 10); run(s, 10);
    expect(other.phase).toBe('flying');
    expect(Math.hypot(other.sim.position.x - sim.position.x, other.sim.position.y - sim.position.y, other.sim.position.z - sim.position.z)).toBeLessThan(4);
  });

  it('survives walking about and whipping round with the reel', () => {
    const s = make();
    s.take();
    run(s, 25);
    for (let i = 0; i < 60 * 30; i += 1) {
      const t = i / 60;
      const side = Math.floor(t / 2) % 2 ? 0.8 : -0.8;
      s.moveHand({ x: 6 * Math.sin(t / 3) + side, y: 1.2, z: 8 * Math.sin(t / 5) });
      s.update(1 / 60);
    }
    expect(s.phase).toBe('flying');
    expect(s.height).toBeGreaterThan(5);
  });

  it('switching wind strength in flight does not throw the kite down', () => {
    const wind = new GustyWind({ speed: 4 });
    const s = new FlightSession(wind, { x: 0, y: 1.2, z: 0 });
    s.take();
    run(s, 25);
    for (const speed of [8, 4, 5.5]) {
      wind.config.speed = speed;
      run(s, 12);
      expect(s.phase).toBe('flying');
    }
  });

  it('the crank moves exactly the line the hand turns, both ways', () => {
    const s = make();
    s.take();
    run(s, 40);
    const before = s.sim.lineLength;
    s.holdCrank(true);
    for (let i = 0; i < 120; i += 1) { s.crank(0.02); s.update(1 / 60); }
    expect(s.reel).toBe('in');
    expect(before - s.sim.lineLength).toBeCloseTo(2.4, 1);
    for (let i = 0; i < 60; i += 1) { s.crank(-0.02); s.update(1 / 60); }
    expect(before - s.sim.lineLength).toBeCloseTo(1.2, 1);
    s.holdCrank(false);
    run(s, 2);
    expect(s.reel).toBe('hold');
  });

  it('pulling the pinched line tugs the kite, and letting go gives every metre back', () => {
    const s = make();
    s.take();
    climb(s, 40);
    const line = s.lineOut;
    expect(s.pinch(0.5)).toBe(true);
    expect(s.lineOut).toBeCloseTo(line, 6);
    const calm = s.sim.tension;
    let peak = 0;
    for (let i = 0; i < 30; i += 1) {
      s.moveGrip('hand', { x: 0, y: 1.2, z: -0.4 + i * 0.03 });
      s.update(1 / 60);
      peak = Math.max(peak, s.sim.tension);
    }
    expect(peak).toBeGreaterThan(calm * 1.3);
    s.unpinch();
    run(s, 3);
    expect(s.phase).toBe('flying');
    expect(s.sim.lineLength).toBeCloseTo(line, 6);
  });

  it('taking the line anywhere, or letting it go, does not jerk the kite', () => {
    for (const along of [0.5, 6, 20]) {
      const s = make();
      s.take();
      climb(s, 40);
      s.putDown();
      const before = s.sim.tension, line = s.lineOut, at = { x: 0, y: 0, z: 0 };
      s.pointAt(along, at);
      s.pinch(along);
      let peak = 0;
      for (let i = 0; i < 20; i += 1) { s.moveGrip('hand', at); s.update(1 / 60); peak = Math.max(peak, s.sim.tension); }
      expect(peak).toBeLessThan(before * 2 + 5);
      s.unpinch('hand');
      for (let i = 0; i < 20; i += 1) { s.update(1 / 60); peak = Math.max(peak, s.sim.tension); }
      expect(peak).toBeLessThan(before * 2 + 8);
      expect(s.lineOut).toBeGreaterThanOrEqual(line - 1e-6);
    }
  });

  it('hand over hand hauls the line in, and the slack lies on the grass', () => {
    const s = make();
    s.take();
    run(s, 40);
    s.putDown();
    const line = s.lineOut, flying = s.sim.lineLength;
    // Reach a metre up the line, pull it down to the chest, with one hand after the other.
    for (let pull = 0; pull < 16; pull += 1) {
      const id = pull % 2 ? 'left' : 'right', other = pull % 2 ? 'right' : 'left';
      const up = { x: 0, y: 0, z: 0 }, slack = s.lineOut - s.sim.lineLength;
      s.pointAt(slack + 0.9, up);
      expect(s.pinch(slack + 0.9, id)).toBe(true);
      s.unpinch(other);
      const down = { x: pull % 2 ? -0.2 : 0.2, y: 1.2, z: 0.6 };
      for (let i = 1; i <= 24; i += 1) {
        const t = i / 24;
        s.moveGrip(id, { x: up.x + (down.x - up.x) * t, y: up.y + (down.y - up.y) * t, z: up.z + (down.z - up.z) * t });
        s.update(1 / 60);
      }
    }
    expect(s.phase).toBe('flying');
    expect(flying - s.sim.lineLength).toBeGreaterThan(8);
    expect(s.lineOut).toBeCloseTo(line, 1);
    run(s, 1);
    const [rope] = s.slackLines, heights = Array.from({ length: 41 }, (_, i) => rope![i * 3 + 1]!);
    expect(Math.min(...heights)).toBeGreaterThan(0.005);
    expect(heights.filter((y) => y < 0.03).length).toBeGreaterThan(8);
    // The reel can then take up what lies there, and no more.
    s.windIn(true);
    run(s, 6);
    expect(s.lineOut - s.sim.lineLength).toBeLessThan(1.2);
    expect(s.phase).toBe('flying');
    s.unpinch();
    run(s, 2);
    expect(s.slackLines).toHaveLength(0);
  });

  it('holding the button with the line in hand hauls; the reel keeps its line', () => {
    const s = make();
    s.take();
    run(s, 40);
    s.putDown();
    const line = s.lineOut;
    s.pinch(1);
    s.press();
    for (let i = 0; i < 120; i += 1) { s.moveGrip('hand', { x: 0.2, y: 1.3, z: 0.5 }); s.update(1 / 60); }
    s.release();
    expect(s.sim.lineLength).toBeLessThan(line - 3);
    expect(s.lineOut).toBeCloseTo(line, 3);
  });

  it('pinching while the reel pays out does not add line', () => {
    const s = make();
    s.take();
    while (s.lineOut < 25) s.update(1 / 60);
    expect(s.pinch(0.6)).toBe(true);
    run(s, 15);
    s.unpinch();
    run(s, 1);
    expect(s.lineOut).toBeLessThan(32.2);
  });

  it('a kite carried downwind and thrown flies', () => {
    const s = make();
    s.assist = false;
    const turn = { x: Math.sin(0.4), y: 0, z: 0, w: Math.cos(0.4) };
    for (let i = 0; i < 120; i += 1) {
      s.carryKite({ x: 0, y: 1.5 + 0.004 * i, z: -10 - 0.02 * i }, turn);
      s.update(1 / 60);
    }
    expect(s.phase).toBe('carried');
    expect(s.sim.lineLength).toBeGreaterThan(12);
    s.throwKite();
    expect(s.sim.velocity.z).toBeLessThan(-0.8);
    run(s, 15);
    expect(s.phase).toBe('flying');
    expect(s.height).toBeGreaterThan(4);
  });

  it('walking off with the line draws it from the reel, up to what there is', () => {
    const s = make();
    s.take();
    run(s, 40);
    s.putDown();
    const line = s.lineOut;
    s.pinch(0.8);
    const walk = (z: number) => { for (let i = 0; i < 60; i += 1) { s.moveGrip('hand', { x: 0, y: 1.2, z }); s.update(1 / 60); } };
    walk(0.5);
    expect(s.lineOut).toBeCloseTo(line, 6);
    walk(3);
    expect(s.lineOut).toBeCloseTo(line + 2.2, 3);
    walk(500);
    expect(s.lineOut).toBeLessThanOrEqual(s.sim.line.maxLength + 1e-6);
  });

  it('a kite thrown any way up stays sane, and flies from a rough hold', () => {
    // Leaning back 0.6 as a hand would hold it, then turned or tipped; the last is back to front.
    const flies = [[0, 0], [1, 0], [0, 0.8], [0, -0.8], [Math.PI, 0]].map(([yaw, roll]) => {
      const s = make();
      s.assist = false;
      const [sy, cy, sx, cx, sz, cz] = [yaw! / 2, 0.3, roll! / 2].flatMap((a) => [Math.sin(a), Math.cos(a)]) as [number, number, number, number, number, number];
      // yaw · lean · roll
      const a = { x: cy * sx, y: sy * cx, z: -sy * sx, w: cy * cx };
      const turn = { x: a.x * cz + a.y * sz, y: a.y * cz - a.x * sz, z: a.z * cz + a.w * sz, w: a.w * cz - a.z * sz };
      for (let i = 0; i < 40; i += 1) { s.carryKite({ x: 0, y: 2, z: -12 }, turn); s.update(1 / 60); }
      s.throwKite();
      run(s, 15);
      expect(Number.isFinite(s.height + s.sim.tension)).toBe(true);
      return s.phase === 'flying' && s.height > 3;
    });
    expect(flies.slice(0, 4)).toEqual([true, true, true, true]);
  });

  it('pressing gently winds slowly', () => {
    const wound = (pace: number) => {
      const s = make();
      s.take();
      run(s, 40);
      const before = s.sim.lineLength;
      s.pace = pace;
      s.press();
      run(s, 2);
      return before - s.sim.lineLength;
    };
    expect(wound(0.1)).toBeLessThan(wound(1) * 0.4);
  });
});
