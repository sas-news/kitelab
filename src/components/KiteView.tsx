import { Line } from '@react-three/drei'
import { forwardRef, useEffect, useMemo } from 'react'
import type { Group } from 'three'
import { BufferGeometry, DoubleSide, Float32BufferAttribute } from 'three'

function createDeltaGeometry(): BufferGeometry {
  // KPE body axes: +x forward, +y right, +z down.
  const vertices = new Float32Array([
    0.65, 0, 0,       // 0 nose
    -0.25, -0.75, 0.04, // 1 left tip
    -0.25, 0.75, 0.04,  // 2 right tip
    -0.55, 0, 0,      // 3 tail
    0, 0, -0.08,      // 4 billowed center
  ])
  const geometry = new BufferGeometry()
  geometry.setAttribute('position', new Float32BufferAttribute(vertices, 3))
  geometry.setIndex([
    0, 1, 4, 1, 3, 4,
    0, 4, 2, 4, 3, 2,
  ])
  geometry.computeVertexNormals()
  return geometry
}

/** Visual only: all pose values are written by the KPE render adapter. */
export const KiteView = forwardRef<Group>(function KiteView(_, ref) {
  const geometry = useMemo(createDeltaGeometry, [])
  useEffect(() => () => geometry.dispose(), [geometry])

  return (
    <group ref={ref}>
      <mesh geometry={geometry} castShadow>
        <meshStandardMaterial color="#ff7043" side={DoubleSide} roughness={0.72} />
      </mesh>
      <Line points={[[0.65, 0, 0], [-0.25, -0.75, 0.04]]} color="#503b32" lineWidth={1} />
      <Line points={[[0.65, 0, 0], [-0.25, 0.75, 0.04]]} color="#503b32" lineWidth={1} />
      <Line points={[[0.65, 0, 0], [-0.55, 0, 0]]} color="#503b32" lineWidth={1} />
      <Line
        points={[[0.28, 0, 0.12], [0.65, 0, 0], [0.28, 0, 0.12], [-0.25, -0.75, 0.04], [0.28, 0, 0.12], [-0.25, 0.75, 0.04]]}
        color="#f5f5f5"
        lineWidth={0.7}
        transparent
        opacity={0.75}
      />
      <Line
        points={[[-0.55, 0, 0], [-0.9, 0.08, 0.08], [-1.25, -0.06, 0.14]]}
        color="#ffd54f"
        lineWidth={2}
      />
    </group>
  )
})
