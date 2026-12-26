import { useFrame } from '@react-three/fiber'
import { useEffect, useMemo } from 'react'
import {
  Color, CylinderGeometry, DynamicDrawUsage, InstancedMesh, Matrix4, MeshBasicMaterial, Quaternion, Vector3,
} from 'three'
import type { FlightView } from '../rig'

const UP = new Vector3(0, 1, 0)
const SLACK = new Color('#ffffff')
const TIGHT = new Color('#ff6a2d')
const PIECES = 80
/** Pieces between the reel and a hand that has hold of the line. */
const SLACK_PIECES = 6

/**
 * The line: a smooth curve through the simulated nodes, cut finely near the
 * hand where it is seen up close, and shivering in the wind. The shiver is
 * drawn only; sag and bow come from the simulation.
 */
export function KiteLine({ view }: { view: FlightView }) {
  const mesh = useMemo(() => {
    const m = new InstancedMesh(new CylinderGeometry(1, 1, 1, 4, 1, true), new MeshBasicMaterial(), PIECES + SLACK_PIECES)
    m.instanceMatrix.setUsage(DynamicDrawUsage)
    m.frustumCulled = false
    return m
  }, [])
  const temp = useMemo(() => ({
    a: new Vector3(), b: new Vector3(), dir: new Vector3(), mid: new Vector3(), scale: new Vector3(),
    eye: new Vector3(), side: new Vector3(), q: new Quaternion(), m: new Matrix4(), color: new Color(),
    air: { x: 0, y: 0, z: 0 },
  }), [])
  useEffect(() => () => { mesh.geometry.dispose(); (mesh.material as MeshBasicMaterial).dispose(); mesh.dispose() }, [mesh])

  useFrame(({ camera }) => {
    const { a, b, dir, mid, scale, eye, side, q, m, color, air } = temp
    camera.getWorldPosition(eye)
    view.root?.worldToLocal(eye)
    const n = view.render.nodes, last = n.length / 3 - 1
    // The hand end is drawn at the reel itself, even while the simulated hand catches up.
    const at = (i: number, k: number) => (i <= 0 && !view.cut
      ? view.start.getComponent(k) : n[Math.min(last, Math.max(0, i)) * 3 + k]!)
    view.wind.sample(view.start.x, view.start.y + 2, view.start.z, view.time, air)
    const shiver = 0.018 * Math.min(1.5, Math.hypot(air.x, air.z) / 5) / (1 + view.tension / 25)
    side.set(n[last * 3 + 2]! - view.start.z, 0, view.start.x - n[last * 3]!).normalize()

    a.set(at(0, 0), at(0, 1), at(0, 2))
    for (let i = 0; i < PIECES; i += 1) {
      // Quadratic spacing: centimetres at the hand, metres near the kite.
      const u = ((i + 1) / PIECES) ** 2 * last
      const j = Math.min(last - 1, Math.floor(u)), t = u - j
      for (let k = 0; k < 3; k += 1) {
        const p1 = at(j, k), p2 = at(j + 1, k)
        const p0 = j > 0 ? at(j - 1, k) : 2 * p1 - p2, p3 = j < last - 1 ? at(j + 2, k) : 2 * p2 - p1
        b.setComponent(k, p1 + 0.5 * t * (p2 - p0 + t * (2 * p0 - 5 * p1 + 4 * p2 - p3 + t * (3 * (p1 - p2) + p3 - p0))))
      }
      const s = u * view.flying / last
      // Pieces longer than the ripple cannot show it; it would turn into a zigzag.
      const piece = (2 * i + 1) / PIECES ** 2 * view.flying
      const swing = shiver / (1 + (piece / 0.35) ** 4) * Math.min(1, s * 0.8, (view.flying - s) * 0.8)
      b.addScaledVector(side, swing * (Math.sin(s * 2.3 - view.time * 23) + Math.sin(s * 0.9 + view.time * 15)))
      b.y = Math.max(0.01, b.y + swing * Math.sin(s * 1.7 + view.time * 19))
      dir.subVectors(b, a)
      const length = Math.max(1e-6, dir.length())
      mid.addVectors(a, b).multiplyScalar(0.5)
      q.setFromUnitVectors(UP, dir.multiplyScalar(1 / length))
      // About a pixel wide at any distance.
      const radius = Math.max(0.0004, mid.distanceTo(eye) * 0.0007)
      m.compose(mid, q, scale.set(radius, length, radius))
      mesh.setMatrixAt(i, m)
      a.copy(b)
    }
    const behind = view.out - view.flying
    mesh.count = behind > 0.001 ? PIECES + SLACK_PIECES : PIECES
    if (mesh.count > PIECES) {
      const span = view.tip.distanceTo(view.start), sag = Math.sqrt(0.375 * span * Math.max(0, behind - span))
      a.copy(view.tip)
      for (let i = 1; i <= SLACK_PIECES; i += 1) {
        const t = i / SLACK_PIECES
        b.lerpVectors(view.tip, view.start, t)
        b.y -= 4 * sag * t * (1 - t)
        dir.subVectors(b, a)
        const length = Math.max(1e-6, dir.length())
        mid.addVectors(a, b).multiplyScalar(0.5)
        q.setFromUnitVectors(UP, dir.multiplyScalar(1 / length))
        const radius = Math.max(0.0004, mid.distanceTo(eye) * 0.0007)
        mesh.setMatrixAt(PIECES - 1 + i, m.compose(mid, q, scale.set(radius, length, radius)))
        a.copy(b)
      }
    }
    mesh.instanceMatrix.needsUpdate = true
    color.lerpColors(SLACK, TIGHT, Math.min(1, Math.max(0, (view.strain - 0.35) / 0.5)))
    ;(mesh.material as MeshBasicMaterial).color.copy(color)
  })

  return <primitive object={mesh} />
}
