import type { Vector3 } from 'three'
import type { FlightView } from './rig'

/** The point `below` metres down the line from the kite, on whichever part of it is in the air. */
export function pointBelow(view: FlightView, below: number, out: Vector3): Vector3 {
  const { nodes } = view.render, n = nodes.length / 3 - 1
  const f = Math.min(n, Math.max(0, (1 - below / Math.max(0.1, view.flying)) * n)), i = Math.min(n - 1, Math.floor(f)), t = f - i, j = i * 3
  const at = (k: number) => nodes[j + k]! + (nodes[j + 3 + k]! - nodes[j + k]!) * t
  return out.set(at(0), at(1), at(2))
}
