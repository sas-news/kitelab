import { eddies, type Rampart, type WallFlow } from './rampart.js';
import type { Contact, Vec3, WindField } from './types.js';
import { GustyWind, type WindConfig } from './wind.js';

/** What the sky throws at the flyer on top of ordinary gusts. All values may be changed mid-flight. */
export interface WeatherConfig extends WindConfig {
  /** Depth of calms: 0 = none, 1 = the air stops completely. */
  calm: number;
  /** Extra speed in a squall, as a fraction of the mean. */
  squall: number;
  /** Largest sudden change of direction, radians. π means the wind may reverse. */
  shift: number;
  /** Peak speed of rising and sinking air, m/s. */
  thermal: number;
  /** Peak speed of a passing dust devil, m/s. */
  whirl: number;
  /** Mean seconds between events of one kind. */
  period: number;
}

export type WeatherEvent = 'calm' | 'squall' | 'shift' | 'whirl';

const CALM = 101, SQUALL = 211, SHIFT = 307, WHIRL = 401;

/**
 * Gusty wind plus events: calms, squalls, wind shifts, thermals and dust devils.
 * Events are derived from the seed and the clock alone, so the field stays a pure
 * function of place and time and every flight can be replayed. Calms and squalls
 * travel with the wind: they reach an upwind flyer before they reach the kite.
 */
export class Weather implements WindField {
  readonly config: WeatherConfig;
  private readonly base: GustyWind;
  /** Whirl centres are laid out around this point (the flyer). */
  readonly centre: Vec3 = { x: 0, y: 0, z: 0 };
  /** Seconds added to every time asked for, so that players sharing a clock share the wind. */
  clock = 0;
  /** A walled town somewhere in the field, and what stands in it; elsewhere it makes no difference. */
  rampart: Rampart | null = null;
  buildings: ((x: number, y: number, z: number, out: Contact) => boolean) | null = null;
  /** How high the land is there, where it is not flat at 0. */
  ground: ((x: number, z: number) => number) | null = null;

  constructor(overrides: Partial<WeatherConfig> = {}) {
    this.base = new GustyWind();
    this.config = Object.assign(this.base.config, {
      calm: 0, squall: 0, shift: 0, thermal: 0, whirl: 0, period: 30, ...overrides,
    });
  }

  get heading(): number { return this.config.heading; }

  sample(x: number, y: number, z: number, at: number, out: Vec3): Vec3 {
    const c = this.config;
    const time = at + this.clock;
    // A shift swings the whole field round together.
    const turn = c.shift > 0 ? this.turn(time) : 0;
    const wall = this.rampart?.flow(x, y, z, c.heading + turn, time, flow);
    this.base.sample(x, wall ? wall.at : y, z, time, out);
    const down = -(x * Math.sin(c.heading) + z * Math.cos(c.heading));
    const local = time - down / 7;
    const calm = c.calm * pulse(local, c.period, CALM + c.seed, c.period * 0.25, c.period * 0.5, 2.2);
    const squall = c.squall * pulse(local, c.period * 1.15, SQUALL + c.seed, 3, 8, 0.9);
    const scale = (1 - calm) * (1 + squall);
    const cos = Math.cos(turn), sin = Math.sin(turn);
    const ax = out.x * scale, az = out.z * scale;
    out.x = ax * cos + az * sin;
    out.z = -ax * sin + az * cos;
    out.y *= scale;
    if (wall && wall.much > 0) this.addWall(x, y, z, c.heading + turn, time, wall, out);
    if (c.thermal > 0) {
      // Columns some 30 m wide drifting by: strong lift with weaker, wider sink between.
      const s = (down - 3 * time) / 30, k = (x * Math.cos(c.heading) - z * Math.sin(c.heading)) / 26;
      const cell = Math.sin(s * 2.1 + c.seed) * Math.cos(k * 1.7 + Math.sin(time / 19)) + 0.4 * Math.sin(time / 7 + s);
      out.y += c.thermal * cell * (cell > 0 ? 0.8 : 0.6) * Math.min(1, y / 15);
    }
    if (c.whirl > 0) this.addWhirl(x, y, z, time, out);
    return out;
  }

  solid(x: number, y: number, z: number, out: Contact, line = false): boolean {
    if (this.rampart?.solid(x, y, z, out, line)) return true;
    if (this.buildings?.(x, y, z, out)) return true;
    const high = this.ground?.(x, z) ?? 0;
    if (!this.ground || high <= 0 || y >= high) return false;
    // Out of a slope square to it.
    const sx = (high - this.ground(x + 3, z)) / 3, sz = (high - this.ground(x, z + 3)) / 3, steep = Math.hypot(sx, 1, sz);
    out.depth = (high - y) / steep; out.nx = sx / steep; out.ny = 1 / steep; out.nz = sz / steep;
    return true;
  }

  /** The wind as the wall has it: turned over, sped up or lifted, and stirred. */
  private addWall(x: number, y: number, z: number, heading: number, time: number, wall: WallFlow, out: Vec3): void {
    const ex = -Math.sin(heading), ez = -Math.cos(heading), along = out.x * ex + out.z * ez, free = Math.abs(along);
    // What blows across is not turned over, but there is less of it down there.
    const left = 1 - 0.45 * wall.much * Math.min(1, Math.max(0, wall.at - y) / 15), more = along * wall.along;
    out.x = (out.x - along * ex) * left + more * ex;
    out.z = (out.z - along * ez) * left + more * ez;
    out.y = out.y * left + free * wall.up;
    if (wall.rough <= 0) return;
    eddies(x, y, z, heading, time, this.config.seed, stir);
    const amount = 1.5 * wall.rough * free, low = Math.min(1, 0.35 + y / 8);
    out.x += amount * stir.x * low; out.z += amount * stir.z * low; out.y += amount * stir.y * Math.min(1, y / 6);
  }

  /** The event dominating the air at a place, if any. For signs and sounds, not for physics. */
  event(x: number, z: number, at: number): WeatherEvent | null {
    const c = this.config;
    const time = at + this.clock;
    const local = time + (x * Math.sin(c.heading) + z * Math.cos(c.heading)) / 7;
    if (c.whirl > 0 && this.whirl(time, scratch) && Math.hypot(x - scratch.x, z - scratch.z) < 14) return 'whirl';
    if (c.calm * pulse(local, c.period, CALM + c.seed, c.period * 0.25, c.period * 0.5, 2.2) > 0.45) return 'calm';
    if (c.squall * pulse(local, c.period * 1.15, SQUALL + c.seed, 3, 8, 0.9) > 0.35) return 'squall';
    if (Math.abs(this.turn(time)) > 0.6) return 'shift';
    return null;
  }

  /** Where a dust devil is now. `strength` 0–1 is returned in y. */
  whirlAt(time: number, out: Vec3): boolean {
    return this.whirl(time + this.clock, out);
  }

  private whirl(time: number, out: Vec3): boolean {
    const c = this.config;
    const period = c.period * 1.6, cell = Math.floor(time / period);
    const life = (time - cell * period) / 16;
    if (c.whirl <= 0 || life > 1 || random(cell, WHIRL + c.seed) > 0.75) return false;
    const side = (random(cell, WHIRL + c.seed + 1) - 0.5) * 26;
    const along = -14 + life * 70;
    const sin = Math.sin(c.heading), cos = Math.cos(c.heading);
    out.x = this.centre.x - sin * along + cos * side + 3 * Math.sin(time * 0.9);
    out.z = this.centre.z - cos * along - sin * side + 3 * Math.cos(time * 0.7);
    out.y = Math.min(1, life * 6, (1 - life) * 6);
    return true;
  }

  private addWhirl(x: number, y: number, z: number, time: number, out: Vec3): void {
    if (!this.whirl(time, scratch)) return;
    const dx = x - scratch.x, dz = z - scratch.z;
    const r = Math.hypot(dx, dz), core = 2.5 + y * 0.12;
    // Rankine-like swirl: solid rotation inside the core, fading outside.
    const swirl = this.config.whirl * scratch.y * (2 * r / core) / (1 + (r / core) ** 2) / core;
    const fade = Math.exp(-y / 40);
    out.x += (dz * swirl - dx * swirl * 0.35) * fade * core / Math.max(r, 0.5);
    out.z += (-dx * swirl - dz * swirl * 0.35) * fade * core / Math.max(r, 0.5);
    out.y += this.config.whirl * scratch.y * 0.6 * Math.exp(-((r / core) ** 2)) * Math.min(1, y / 3);
  }

  private turn(time: number): number {
    const c = this.config;
    const period = c.period * 1.3, cell = Math.floor(time / period);
    const goal = (i: number) => {
      const r = random(i, SHIFT + c.seed);
      // Half of the time the wind is back where it belongs.
      return r < 0.5 || i < 1 ? 0 : (r - 0.75) * 4 * c.shift;
    };
    const t = Math.min(1, (time - cell * period) / 5);
    return goal(cell - 1) + (goal(cell) - goal(cell - 1)) * t * t * (3 - 2 * t);
  }
}

const scratch: Vec3 = { x: 0, y: 0, z: 0 }, stir: Vec3 = { x: 0, y: 0, z: 0 };
const flow: WallFlow = { much: 0, along: 1, up: 0, at: 0, rough: 0 };

function random(i: number, seed: number): number {
  let h = Math.imul(i + 1013, 0x1f123bb5) ^ Math.imul(seed, 0x5f356495);
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  return ((h ^ (h >>> 16)) >>> 0) / 0xffffffff;
}

/** One smooth 0→1→0 bump at a random moment of every period, lasting `min`–`max` s. */
function pulse(time: number, period: number, seed: number, min: number, max: number, edge: number): number {
  const cell = Math.floor(time / period);
  // Nothing in the first few seconds: let the player take the reel.
  if (cell < 0) return 0;
  const length = min + (max - min) * random(cell, seed);
  const start = cell * period + 4 + (period - length - 2 * edge - 4) * random(cell, seed + 7);
  const t = time - start;
  const up = Math.min(1, Math.max(0, t / edge)), off = Math.min(1, Math.max(0, (length + 2 * edge - t) / edge));
  const e = Math.min(up, off);
  return e * e * (3 - 2 * e);
}
