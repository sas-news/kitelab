import type { SimulationSnapshot, Wind } from '@kitelab/kpe'
import { forwardRef, useEffect, useImperativeHandle, useMemo } from 'react'
import { ArrowHelper, Group, Vector3 } from 'three'

export interface DebugVectorsHandle {
  update(snapshot: SimulationSnapshot, wind: Wind): void
}

const toVector = (v: { x: number; y: number; z: number }): Vector3 => new Vector3(v.x, v.y, v.z)

function setArrow(arrow: ArrowHelper, origin: Vector3, vector: Vector3, scale: number, maxLength: number): void {
  const magnitude = vector.length()
  arrow.position.copy(origin)
  arrow.visible = magnitude > 1e-6
  if (magnitude <= 1e-6) return
  arrow.setDirection(vector.normalize())
  const length = Math.min(maxLength, magnitude * scale)
  arrow.setLength(length, Math.min(0.22, length * 0.25), Math.min(0.12, length * 0.14))
}

/** Force and wind vectors in world space. Lengths are scaled for visibility, not to scale. */
export const DebugVectorsView = forwardRef<DebugVectorsHandle, { visible?: boolean }>(function DebugVectorsView(
  { visible = false },
  ref,
) {
  const objects = useMemo(() => {
    const group = new Group()
    const aerodynamic = new ArrowHelper(new Vector3(0, 1, 0), new Vector3(), 1, 0x55ee88)
    const gravity = new ArrowHelper(new Vector3(0, -1, 0), new Vector3(), 1, 0xff5555)
    const tether = new ArrowHelper(new Vector3(0, 1, 0), new Vector3(), 1, 0xffdd55)
    const wind = new ArrowHelper(new Vector3(1, 0, 0), new Vector3(), 1, 0x55ccff)
    const grid = Array.from({ length: 27 }, () => new ArrowHelper(new Vector3(1, 0, 0), new Vector3(), 1, 0x80deea))
    group.add(aerodynamic, gravity, tether, wind, ...grid)
    return { group, aerodynamic, gravity, tether, wind, grid }
  }, [])

  useImperativeHandle(ref, () => ({
    update(snapshot, windField) {
      const origin = toVector(snapshot.position)
      setArrow(objects.aerodynamic, origin, toVector(snapshot.forces.aerodynamic), 0.3, 4)
      setArrow(objects.gravity, origin, toVector(snapshot.forces.gravity), 0.3, 4)
      setArrow(objects.tether, origin, toVector(snapshot.forces.tether), 0.3, 4)
      setArrow(objects.wind, origin, toVector(snapshot.apparentWind), 0.25, 4)

      let index = 0
      for (let x = -15; x <= 5; x += 10) {
        for (let y = 2; y <= 14; y += 6) {
          for (let z = -5; z <= 5; z += 5) {
            const arrow = objects.grid[index]!
            const point = new Vector3(x, y, z)
            const sample = windField.sample({ x, y, z }, snapshot.time)
            setArrow(arrow, point, toVector(sample), 0.35, 2.5)
            index += 1
          }
        }
      }
    },
  }), [objects])

  useEffect(() => {
    objects.group.visible = visible
  }, [objects, visible])

  useEffect(() => () => {
    for (const arrow of [
      objects.aerodynamic,
      objects.gravity,
      objects.tether,
      objects.wind,
      ...objects.grid,
    ]) arrow.dispose()
    objects.group.removeFromParent()
    objects.group.clear()
  }, [objects])

  return <primitive object={objects.group} visible={visible} />
})
