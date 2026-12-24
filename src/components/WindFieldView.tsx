import type { SimulationSnapshot, Wind } from '@kitelab/kpe'
import { forwardRef, useEffect, useImperativeHandle, useMemo } from 'react'
import {
  Color,
  ConeGeometry,
  CylinderGeometry,
  DoubleSide,
  DynamicDrawUsage,
  Group,
  InstancedMesh,
  Mesh,
  MeshBasicMaterial,
  Object3D,
  Quaternion,
  SphereGeometry,
  Vector3,
} from 'three'

export interface WindFieldViewHandle {
  update(snapshot: SimulationSnapshot, wind: Wind): void
}

interface Tracer {
  position: Vector3
  age: number
  lifetime: number
  resets: number
}

const UP = new Vector3(0, 1, 0)
const GRID_POINTS = [-25, -10, 5].flatMap((x) =>
  [3, 10, 18].flatMap((y) => [-8, 8].map((z) => ({ x, y, z }))),
)
const TRACER_COUNT = 18

function random01(index: number, salt: number): number {
  const value = Math.sin(index * 12.9898 + salt * 78.233) * 43758.5453
  return value - Math.floor(value)
}

function resetTracer(tracer: Tracer, index: number): void {
  tracer.resets += 1
  tracer.age = 0
  tracer.lifetime = 3 + random01(index, tracer.resets + 2) * 3
  tracer.position.set(
    -35 + 70 * random01(index, tracer.resets + 11),
    1 + 22 * random01(index, tracer.resets + 23),
    -15 + 30 * random01(index, tracer.resets + 37),
  )
}

function speedColor(speed: number, baseSpeed: number, target: Color): Color {
  const ratio = Math.min(1, speed / Math.max(1, baseSpeed * 1.5))
  return target.setHSL(0.58 * (1 - ratio), 0.85, 0.55)
}

/** Instanced global wind arrows, visual tracers, and a physical-time windsock. */
export const WindFieldView = forwardRef<WindFieldViewHandle, { visible?: boolean; baseSpeed?: number; showTracers?: boolean }>(function WindFieldView(
  { visible = true, baseSpeed = 5, showTracers = false },
  ref,
) {
  const objects = useMemo(() => {
    const group = new Group()
    const shaftMaterial = new MeshBasicMaterial({ color: 0xffffff })
    const headMaterial = new MeshBasicMaterial({ color: 0xffffff })
    const shafts = new InstancedMesh(
      new CylinderGeometry(0.025, 0.025, 1, 5),
      shaftMaterial,
      GRID_POINTS.length,
    )
    const heads = new InstancedMesh(
      new ConeGeometry(0.09, 1, 6),
      headMaterial,
      GRID_POINTS.length,
    )
    for (const mesh of [shafts, heads]) {
      mesh.instanceMatrix.setUsage(DynamicDrawUsage)
      mesh.frustumCulled = false
      group.add(mesh)
    }

    const tracerGeometry = new SphereGeometry(0.045, 6, 4)
    const tracerMaterial = new MeshBasicMaterial({ color: 0xffffff })
    const tracers = new InstancedMesh(tracerGeometry, tracerMaterial, TRACER_COUNT)
    tracers.instanceMatrix.setUsage(DynamicDrawUsage)
    tracers.frustumCulled = false
    group.add(tracers)
    const tracerStates = Array.from({ length: TRACER_COUNT }, (_, index) => {
      const tracer: Tracer = { position: new Vector3(), age: 0, lifetime: 1, resets: 0 }
      resetTracer(tracer, index)
      tracer.age = random01(index, 91) * tracer.lifetime
      return tracer
    })

    const sock = new Group()
    sock.position.set(4, 0, 4)
    const pole = new Mesh(
      new CylinderGeometry(0.025, 0.025, 2.4, 8),
      new MeshBasicMaterial({ color: 0xeceff1 }),
    )
    pole.position.y = 1.2
    sock.add(pole)
    const pivot = new Group()
    pivot.position.y = 2.4
    sock.add(pivot)
    const sockMaterials = [
      new MeshBasicMaterial({ color: 0xff7043, side: DoubleSide }),
      new MeshBasicMaterial({ color: 0xeceff1, side: DoubleSide }),
      new MeshBasicMaterial({ color: 0xff7043, side: DoubleSide }),
    ]
    const segments = [
      new Mesh(new CylinderGeometry(0.14, 0.18, 0.4, 12, 1, true), sockMaterials[0]!),
      new Mesh(new CylinderGeometry(0.09, 0.14, 0.4, 12, 1, true), sockMaterials[1]!),
      new Mesh(new CylinderGeometry(0.04, 0.09, 0.4, 12, 1, true), sockMaterials[2]!),
    ]
    segments[0]!.position.y = 0.2
    segments[1]!.position.y = 0.6
    segments[2]!.position.y = 1.0
    pivot.add(...segments)
    group.add(sock)

    return {
      group,
      shafts,
      heads,
      tracers,
      tracerStates,
      sock,
      pivot,
      dummy: new Object3D(),
      windVector: new Vector3(),
      color: new Color(),
      rotation: new Quaternion(),
      lastArrowTime: -Infinity,
      lastTracerTime: -Infinity,
    }
  }, [])

  useImperativeHandle(ref, () => ({
    update(snapshot, windField) {
      // RESET rewinds simulation time; do not freeze visualization until the old time returns.
      if (snapshot.time < objects.lastArrowTime) objects.lastArrowTime = -Infinity
      if (snapshot.time < objects.lastTracerTime) objects.lastTracerTime = -Infinity
      if (snapshot.time - objects.lastArrowTime >= 0.25 || objects.lastArrowTime === -Infinity) {
        objects.lastArrowTime = snapshot.time
        GRID_POINTS.forEach((point, index) => {
          const sample = windField.sample(point, snapshot.time)
          objects.windVector.set(sample.x, sample.y, sample.z)
          const speed = objects.windVector.length()
          const length = 0.6 + Math.min(2.4, speed * 0.25)
          const headLength = Math.min(0.25, length * 0.25)
          const shaftLength = Math.max(0, length - headLength)
          const color = speedColor(speed, baseSpeed, objects.color)

          if (speed <= 0.01) {
            objects.dummy.position.set(point.x, point.y, point.z)
            objects.dummy.scale.set(0, 0, 0)
            objects.dummy.updateMatrix()
            objects.shafts.setMatrixAt(index, objects.dummy.matrix)
            objects.heads.setMatrixAt(index, objects.dummy.matrix)
            return
          }

          objects.windVector.normalize()
          objects.rotation.setFromUnitVectors(UP, objects.windVector)
          objects.dummy.quaternion.copy(objects.rotation)

          objects.dummy.position.set(point.x, point.y, point.z)
            .addScaledVector(objects.windVector, shaftLength / 2)
          objects.dummy.scale.set(1, shaftLength, 1)
          objects.dummy.updateMatrix()
          objects.shafts.setMatrixAt(index, objects.dummy.matrix)
          objects.shafts.setColorAt(index, color)

          objects.dummy.position.set(point.x, point.y, point.z)
            .addScaledVector(objects.windVector, shaftLength + headLength / 2)
          objects.dummy.scale.set(1, headLength, 1)
          objects.dummy.updateMatrix()
          objects.heads.setMatrixAt(index, objects.dummy.matrix)
          objects.heads.setColorAt(index, color)
        })
        for (const mesh of [objects.shafts, objects.heads]) {
          mesh.instanceMatrix.needsUpdate = true
          if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true
        }
      }

      if (showTracers && (objects.lastTracerTime === -Infinity || snapshot.time - objects.lastTracerTime >= 1 / 30)) {
        const tracerDt = objects.lastTracerTime === -Infinity
          ? 0
          : Math.min(0.1, Math.max(0, snapshot.time - objects.lastTracerTime))
        objects.lastTracerTime = snapshot.time
        objects.tracerStates.forEach((tracer, index) => {
          tracer.age += tracerDt
          if (tracer.age >= tracer.lifetime) resetTracer(tracer, index)
          const sample = windField.sample(
            { x: tracer.position.x, y: tracer.position.y, z: tracer.position.z },
            snapshot.time,
          )
          objects.windVector.set(sample.x, sample.y, sample.z)
          const speed = objects.windVector.length()
          tracer.position.addScaledVector(objects.windVector, tracerDt * 0.35)
          objects.dummy.position.copy(tracer.position)
          objects.dummy.quaternion.identity()
          objects.dummy.scale.setScalar(0.75 + Math.min(1, speed / 8) * 0.65)
          objects.dummy.updateMatrix()
          objects.tracers.setMatrixAt(index, objects.dummy.matrix)
          objects.tracers.setColorAt(index, speedColor(speed, baseSpeed, objects.color))
        })
        objects.tracers.instanceMatrix.needsUpdate = true
        if (objects.tracers.instanceColor) objects.tracers.instanceColor.needsUpdate = true
      }

      const sockWind = windField.sample({ x: 4, y: 2.4, z: 4 }, snapshot.time)
      objects.windVector.set(sockWind.x, 0, sockWind.z)
      const speed = objects.windVector.length()
      objects.pivot.visible = speed > 0.01
      if (speed > 0.01) {
        objects.rotation.setFromUnitVectors(UP, objects.windVector.normalize())
        objects.pivot.quaternion.copy(objects.rotation)
        objects.pivot.scale.set(1, 0.75 + Math.min(1, speed / 10) * 0.5, 1)
      }
    },
  }), [objects, baseSpeed, showTracers])

  useEffect(() => {
    objects.group.visible = visible
    objects.tracers.visible = showTracers
  }, [objects, visible, showTracers])

  useEffect(() => () => {
    for (const mesh of [objects.shafts, objects.heads, objects.tracers]) {
      mesh.geometry.dispose()
      ;(mesh.material as MeshBasicMaterial).dispose()
    }
    objects.sock.traverse((object) => {
      if (object instanceof Mesh) {
        object.geometry.dispose()
        const materials = Array.isArray(object.material) ? object.material : [object.material]
        for (const material of materials) material.dispose()
      }
    })
    objects.group.removeFromParent()
    objects.group.clear()
  }, [objects])

  return <primitive object={objects.group} visible={visible} />
})
