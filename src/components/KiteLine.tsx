import { useFrame } from '@react-three/fiber'
import { useEffect, useMemo } from 'react'
import {
  Color, CylinderGeometry, DynamicDrawUsage, InstancedMesh, Matrix4, MeshBasicMaterial, Quaternion, Vector3,
} from 'three'
import type { Rig } from '../rig'

const UP = new Vector3(0, 1, 0)
const SLACK = new Color('#ffffff')
const TIGHT = new Color('#ff8a3d')

/** The line. Drawn thicker with distance so that it never thins out below a pixel. */
export function KiteLine({ rig }: { rig: Rig }) {
  const segments = rig.session.sim.line.segments
  const mesh = useMemo(() => {
    const m = new InstancedMesh(new CylinderGeometry(1, 1, 1, 5, 1, true), new MeshBasicMaterial(), segments)
    m.instanceMatrix.setUsage(DynamicDrawUsage)
    m.frustumCulled = false
    return m
  }, [segments])
  const temp = useMemo(() => ({
    a: new Vector3(), b: new Vector3(), dir: new Vector3(), mid: new Vector3(), scale: new Vector3(),
    eye: new Vector3(), q: new Quaternion(), m: new Matrix4(), color: new Color(),
  }), [])
  useEffect(() => () => { mesh.geometry.dispose(); (mesh.material as MeshBasicMaterial).dispose(); mesh.dispose() }, [mesh])

  useFrame(({ camera }) => {
    const { a, b, dir, mid, scale, eye, q, m, color } = temp
    camera.getWorldPosition(eye)
    rig.root?.worldToLocal(eye)
    const n = rig.render.nodes
    // The hand end is drawn at the reel tip itself, even while the simulated hand catches up.
    a.copy(rig.tip)
    for (let i = 0; i < segments; i += 1) {
      const j = (i + 1) * 3
      b.set(n[j]!, n[j + 1]!, n[j + 2]!)
      dir.subVectors(b, a)
      const length = Math.max(1e-6, dir.length())
      mid.addVectors(a, b).multiplyScalar(0.5)
      q.setFromUnitVectors(UP, dir.multiplyScalar(1 / length))
      const radius = Math.max(0.0012, mid.distanceTo(eye) * 0.0007)
      m.compose(mid, q, scale.set(radius, length, radius))
      mesh.setMatrixAt(i, m)
      a.copy(b)
    }
    mesh.instanceMatrix.needsUpdate = true
    color.lerpColors(SLACK, TIGHT, Math.min(1, Math.max(0, (rig.session.sim.tension - 12) / 35)))
    ;(mesh.material as MeshBasicMaterial).color.copy(color)
  })

  return <primitive object={mesh} />
}
