import { Vector3 } from 'three'
import type { FlightView } from './rig'

/** Something long and limp that streams from a kite: points a fixed way apart. */
export interface Strand { points: Vector3[]; previous: Vector3[]; root: Vector3; delta: Vector3; air: { x: number; y: number; z: number }; started: boolean }
export const createStrand = (nodes: number): Strand => ({
  points: Array.from({ length: nodes }, () => new Vector3()), previous: Array.from({ length: nodes }, () => new Vector3()),
  root: new Vector3(), delta: new Vector3(), air: { x: 0, y: 0, z: 0 }, started: false,
})

/**
 * One frame of it, tied to the kite at `at` (in the kite's axes). `weight` is how much of its weight
 * the air does not carry, `flutter` how much it waves (m/s) and `wave` how much later each point does so than the one before.
 */
export function stepStrand(s: Strand, view: FlightView, at: readonly [number, number, number], segment: number, frame: number, passes: number, weight = 1, flutter = 1.6, wave = 0.9): void {
  const { points, previous, root, delta, air } = s, nodes = points.length, dt = Math.min(frame, 1 / 30), { position: p, quaternion: q } = view.render
  root.set(...at).applyQuaternion(q as never)
  root.x += p.x; root.y += p.y; root.z += p.z
  if (!s.started || points[0]!.distanceTo(root) > 5) {
    points.forEach((point, i) => { point.copy(root); point.y -= i * 0.05; previous[i]!.copy(point) })
    s.started = true
  }
  const time = view.time, drag = 1 - Math.exp(-5 * dt)
  for (let i = 1; i < nodes; i += 1) {
    const point = points[i]!, old = previous[i]!
    view.wind.sample(point.x, point.y, point.z, time, air)
    const sway = Math.sin(time * (wave < 0.8 ? 4 : 9) - i * wave) * flutter
    delta.subVectors(point, old)
    old.copy(point)
    point.x += delta.x + (((air.x + sway) * dt) - delta.x) * drag
    point.y += delta.y + ((air.y * dt) - delta.y) * drag - 9.81 * weight * dt * dt
    point.z += delta.z + ((air.z * dt) - delta.z) * drag
  }
  points[0]!.copy(root)
  for (let pass = 0; pass < passes; pass += 1) {
    for (let i = 1; i < nodes; i += 1) {
      const a = points[i - 1]!, b = points[i]!
      delta.subVectors(b, a)
      const error = 1 - segment / Math.max(1e-6, delta.length())
      delta.multiplyScalar(error * (i === 1 ? 1 : 0.5))
      b.sub(delta)
      if (i > 1) a.add(delta)
      if (b.y < 0.04) b.y = 0.04
    }
  }
}
