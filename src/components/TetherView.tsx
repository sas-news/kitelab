import type { CableNodeSnapshot } from '@kitelab/kpe'
import { forwardRef, useEffect, useImperativeHandle, useMemo } from 'react'
import {
  Color,
  CylinderGeometry,
  DynamicDrawUsage,
  InstancedMesh,
  Matrix4,
  MeshBasicMaterial,
  Object3D,
  Quaternion,
  SphereGeometry,
  Vector3,
} from 'three'

const MAX_SEGMENTS = 512
const UP = new Vector3(0, 1, 0)

export interface TetherViewHandle {
  update(nodes: CableNodeSnapshot[], tensions: number[], showNodes: boolean): void
}

/** Instanced cable segments and optional node markers; no React state per frame. */
export const TetherView = forwardRef<TetherViewHandle, { showNodes?: boolean }>(function TetherView(
  { showNodes = false },
  ref,
) {
  const objects = useMemo(() => {
    const segmentGeometry = new CylinderGeometry(0.007, 0.007, 1, 6)
    const segmentMaterial = new MeshBasicMaterial({ color: 0xffffff })
    const segments = new InstancedMesh(segmentGeometry, segmentMaterial, MAX_SEGMENTS)
    segments.instanceMatrix.setUsage(DynamicDrawUsage)
    segments.frustumCulled = false

    const nodeGeometry = new SphereGeometry(0.035, 8, 6)
    const nodeMaterial = new MeshBasicMaterial({ color: 0xffd54f })
    const nodes = new InstancedMesh(nodeGeometry, nodeMaterial, MAX_SEGMENTS + 1)
    nodes.instanceMatrix.setUsage(DynamicDrawUsage)
    nodes.frustumCulled = false
    nodes.count = 0
    return {
      segments,
      nodes,
      dummy: new Object3D(),
      direction: new Vector3(),
      midpoint: new Vector3(),
      rotation: new Quaternion(),
      scale: new Vector3(),
      matrix: new Matrix4(),
      slackColor: new Color('#b0bec5'),
      tautColor: new Color('#ffca28'),
    }
  }, [])

  useImperativeHandle(ref, () => ({
    update(snapshotNodes, tensions, showNodeMarkers) {
      const {
        segments, nodes, dummy, direction, midpoint, rotation, scale, matrix,
        slackColor, tautColor,
      } = objects
      const count = Math.max(0, Math.min(MAX_SEGMENTS, snapshotNodes.length - 1))

      for (let i = 0; i < count; i += 1) {
        const a = snapshotNodes[i]!.position
        const b = snapshotNodes[i + 1]!.position
        direction.set(b.x - a.x, b.y - a.y, b.z - a.z)
        const segmentLength = direction.length()
        midpoint.set((a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2)
        if (segmentLength > 1e-9) {
          rotation.setFromUnitVectors(UP, direction.normalize())
        } else {
          rotation.identity()
        }
        scale.set(1, Math.max(segmentLength, 1e-6), 1)
        matrix.compose(midpoint, rotation, scale)
        segments.setMatrixAt(i, matrix)
        const tension = tensions[i] ?? 0
        segments.setColorAt(i, tension > 0.05 ? tautColor : slackColor)
      }
      segments.count = count
      segments.instanceMatrix.needsUpdate = true
      if (segments.instanceColor) segments.instanceColor.needsUpdate = true

      const nodeCount = showNodeMarkers ? Math.min(MAX_SEGMENTS + 1, snapshotNodes.length) : 0
      for (let i = 0; i < nodeCount; i += 1) {
        const p = snapshotNodes[i]!.position
        dummy.position.set(p.x, p.y, p.z)
        dummy.quaternion.identity()
        dummy.scale.setScalar(snapshotNodes[i]!.grounded ? 1.5 : 1)
        dummy.updateMatrix()
        nodes.setMatrixAt(i, dummy.matrix)
      }
      nodes.count = nodeCount
      nodes.instanceMatrix.needsUpdate = true
    },
  }), [objects])

  useEffect(() => {
    const { segments, nodes } = objects
    return () => {
      segments.geometry.dispose()
      ;(segments.material as MeshBasicMaterial).dispose()
      nodes.geometry.dispose()
      ;(nodes.material as MeshBasicMaterial).dispose()
    }
  }, [objects])

  useEffect(() => {
    if (!showNodes) objects.nodes.count = 0
  }, [objects, showNodes])

  return (
    <group>
      <primitive object={objects.segments} />
      <primitive object={objects.nodes} />
    </group>
  )
})
