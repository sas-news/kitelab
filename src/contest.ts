import { PerspectiveCamera, Vector3 } from 'three'
import { CASTLE, heightAt, type Land, random, SEA, sightEnd, TOWNS } from './land'

/**
 * The same picture again: everybody is shown a photograph and has a minute or so to take one just
 * like it from their own kite. What counts is where the camera hangs, how high, where it looks and
 * how close: the ground near the rim shifts against the valley behind it with every metre.
 */
export interface Contest { seed: number; at: number }
export const TASKS = 3, READY = 20, EACH = 75, AFTER = 40
export const NOBODY: Contest = { seed: 0, at: 0 }
export const isContest = (v: unknown): v is Contest => { const o = v as Contest | null; return typeof o === 'object' && o !== null && Number.isInteger(o.seed) && o.seed > 0 && Number.isFinite(o.at) }

export type Stage = { kind: 'idle' } | { kind: 'ready' | 'task' | 'after'; task: number; left: number }
export function stageOf(contest: Contest, now: number): Stage {
  const t = (now - contest.at) / 1000
  // A clock far off is no reason to be stuck in a contest for ever.
  if (!isContest(contest) || t < -5 || t >= READY + TASKS * EACH + AFTER) return { kind: 'idle' }
  if (t < READY) return { kind: 'ready', task: 0, left: Math.ceil(READY - t) }
  const task = Math.floor((t - READY) / EACH)
  if (task < TASKS) return { kind: 'task', task, left: Math.ceil(EACH - (t - READY - task * EACH)) }
  return { kind: 'after', task: TASKS - 1, left: Math.ceil(READY + TASKS * EACH + AFTER - t) }
}

export interface Task { position: Vector3; pan: number; tilt: number; fov: number; /** What it is a picture of. */ of: string }
const PLACES: readonly { of: string; at: readonly [number, number]; up?: number }[] = [
  { of: '城', at: CASTLE, up: 25 }, { of: '川ぞいの町', at: TOWNS[0] }, { of: '東の町', at: TOWNS[1] }, { of: '海の近くの町', at: TOWNS[3] },
  { of: '高架の線路', at: [-1500, -2200] }, { of: '島', at: [1900, -12600], up: 120 }, { of: '遠くの島', at: [-5600, -13400], up: 100 },
  { of: '風車の丘', at: [3000, 300], up: 50 }, { of: '西の湖', at: [-2350, 1150] }, { of: '南の雪山', at: [-3500, 13500], up: 300 }, { of: '東の雪山', at: [9700, 700], up: 250 },
]
/** Always a little higher than the last time. */
const HEIGHTS = [[32, 42], [46, 60], [70, 88]] as const

const end = new Vector3(), to = new Vector3(), way = new Vector3()
const probe = new PerspectiveCamera(50, 16 / 9, 0.1, 100)
/** How much of the picture shows the land beyond the rim, 0–1: a picture of grass is nothing to match. */
function worth(land: Land, { position, pan, tilt, fov }: Task): number {
  setLens(probe, position, pan, tilt, fov)
  let n = 0
  for (const x of [-0.8, -0.4, 0, 0.4, 0.8]) for (const y of [-0.8, -0.4, 0, 0.4]) if (sightEnd(land, position, way.set(x, y, 0.5).unproject(probe).sub(position).normalize(), end) && Math.hypot(end.x, end.z) > 900) n += 1
  return n / 20
}
export function tasksOf(seed: number, land: Land): Task[] {
  const next = random(seed), taken = new Set<string>()
  return HEIGHTS.map(([low, high]) => {
    let best: Task | null = null, most = -1
    for (let k = 0; k < 30 && most < 0.5; k += 1) {
      const y = low + next() * (high - low), position = new Vector3((next() - 0.5) * 24, y, -y * (0.7 + next() * 0.25)), { of, at: [x, z], up = 5 } = PLACES[Math.floor(next() * PLACES.length)]!
      to.set(x, Math.max(SEA, heightAt(land, x, z)) + up, z)
      const far = to.distanceTo(position), fov = 28 + next() * 28, off = fov * Math.PI / 180 * 0.2, a = next(), b = next()
      if (taken.has(of)) continue
      const hidden = sightEnd(land, position, way.subVectors(to, position).normalize(), end) && end.distanceTo(position) < far * 0.93
      const task = {
        position, of, fov, pan: Math.atan2(position.x - to.x, position.z - to.z) + (a - 0.5) * off,
        tilt: Math.atan2(to.y - position.y, Math.hypot(to.x - position.x, to.z - position.z)) + (b - 0.35) * 0.6 * off,
      }
      const value = worth(land, task) * (hidden ? 0.5 : 1)
      if (value > most) { most = value; best = task }
    }
    taken.add(best!.of)
    return best!
  })
}

/** `fov` across the picture, as for a real lens. */
export function setLens(lens: PerspectiveCamera, position: Vector3, pan: number, tilt: number, fov: number): PerspectiveCamera {
  lens.position.copy(position)
  lens.rotation.set(tilt, pan, 0, 'YXZ')
  lens.fov = 2 * Math.atan(Math.tan(fov * Math.PI / 360) / lens.aspect) * 180 / Math.PI
  lens.updateProjectionMatrix()
  lens.updateMatrixWorld()
  return lens
}

const STEPS = [-0.7, 0, 0.7], one = new PerspectiveCamera(50, 16 / 9, 0.1, 100), spot = new Vector3()
/** 0–100: how far things have moved in the picture, against where they were in the one to be matched. Both cameras in the land's own space. */
export function likeness(land: Land, task: Task, shot: PerspectiveCamera): number {
  setLens(one, task.position, task.pan, task.tilt, task.fov)
  shot.updateMatrixWorld()
  let sum = 0
  for (const x of STEPS) for (const y of STEPS) {
    way.set(x, y, 0.5).unproject(one).sub(task.position).normalize()
    sightEnd(land, task.position, way, spot)
    const behind = end.copy(spot).applyMatrix4(shot.matrixWorldInverse).z > -0.1
    spot.project(shot)
    sum += behind ? 1.5 : Math.min(1.5, Math.hypot(spot.x - x, (spot.y - y) * 9 / 16))
  }
  const off = sum / 9
  return Math.round(100 * Math.exp(-((off / 0.3) ** 1.5)))
}

export interface Score { seed: number; scores: number[] }
export const isScore = (v: unknown): v is Score => { const o = v as Score | null; return typeof o === 'object' && o !== null && Number.isInteger(o.seed) && Array.isArray(o.scores) && o.scores.length === TASKS && o.scores.every((n) => Number.isInteger(n) && n >= 0 && n <= 100) }
export const totalOf = (scores: readonly number[]) => scores.reduce((a, b) => a + b, 0)
