import { useFrame } from '@react-three/fiber'
import { useEffect, useMemo, useRef } from 'react'
import { CylinderGeometry, type Group, InstancedBufferAttribute, InstancedMesh, Matrix4, type Mesh, type MeshBasicMaterial, Quaternion, Vector3 } from 'three'
import { useDim } from '../graphics'
import { AXLE, CRANK_ARM, CRANK_OUT, headOffset, LINE_PER_RADIAN, REEL_TIP, type FlightView } from '../rig'
import { LINE_LOOKS } from '../kites'
import { createThread, RUN, tint } from './KiteLine'
import { Surface } from './Surface'

const MATRIX = new Matrix4(), AT = new Vector3(), TILT = new Quaternion(), SIZE = new Vector3(), AXIS = new Vector3(1, 0, 0)

const WOOD = '#b98350', DARK = '#7a4f2c', RED = '#d8402d', STEEL = '#c9d1d6'

/**
 * Hand reel: a turned grip carrying a fork, and between its arms a spool with a
 * crank. The origin is the middle of the grip, −z points down the line.
 */
export function ReelModel({ view }: { view: FlightView }) {
  const spool = useRef<Group>(null)
  const wound = useRef<Mesh>(null)
  const cotton = useRef<Group>(null)
  const { line } = view.design, dim = useDim()
  const lead = useMemo(() => {
    const mesh = new InstancedMesh(new CylinderGeometry(1, 1, 1, 7, 1, true), createThread(line, true), 1)
    mesh.geometry.setAttribute(RUN, new InstancedBufferAttribute(new Float32Array(2), 2))
    mesh.frustumCulled = false
    return mesh
  }, [line])
  useEffect(() => () => { lead.geometry.dispose(); (lead.material as MeshBasicMaterial).dispose(); lead.dispose() }, [lead])
  const head = useRef<Group>(null)
  const grip = useRef<Group>(null)
  const crank = useRef<Mesh>(null)
  const arm = useRef<Mesh>(null)
  useFrame(() => {
    headOffset(view.lean, head.current!.position)
    if (grip.current) grip.current.rotation.x = -view.lean
    crank.current?.position.setX(view.hand === 'right' ? -CRANK_OUT : CRANK_OUT)
    if (arm.current) arm.current.position.x = (view.hand === 'right' ? -1 : 1) * (CRANK_OUT - 0.018)
    // The line runs onto the top of the bobbin, so winding in brings the top toward the
    // hand (+x turn).
    if (spool.current) spool.current.rotation.x = view.spool - view.out / LINE_PER_RADIAN
    // Only the colour of the line in use is shown.
    cotton.current?.children.forEach((c, i) => { c.visible = i === view.design.line })
    if (wound.current) {
      // The bobbin gets visibly thinner as line goes out.
      const fat = 0.024 + 0.022 * (1 - view.out / view.max)
      wound.current.scale.set(fat, 1, fat)
      // From the bobbin up to the eye it is the same line that goes on from there, and runs with it.
      const y = AXLE + fat - REEL_TIP.y, z = -REEL_TIP.z, length = Math.hypot(y, z)
      lead.setMatrixAt(0, MATRIX.compose(AT.set(0, REEL_TIP.y + y / 2, REEL_TIP.z + z / 2), TILT.setFromAxisAngle(AXIS, Math.atan2(z, y) + Math.PI), SIZE.set(1, length, 1)))
      lead.instanceMatrix.needsUpdate = true
      const run = lead.geometry.getAttribute(RUN) as InstancedBufferAttribute
      run.setXY(0, -view.out - length, length)
      run.needsUpdate = true
      tint((lead.material as MeshBasicMaterial).color, line, view.strain, dim)
    }
  })
  return (
    <group>
      <group ref={grip}>
        {/* Grip */}
        <mesh position={[0, 0.000, 0]}>
          <cylinderGeometry args={[0.0135, 0.017, 0.12, 14]} />
          <Surface color={WOOD} kind="wood" />
        </mesh>
        <mesh position={[0, -0.062, 0]}>
          <sphereGeometry args={[0.0195, 14, 10]} />
          <Surface color={DARK} kind="wood" />
        </mesh>
        <mesh position={[0, 0.061, 0]}>
          <cylinderGeometry args={[0.018, 0.0145, 0.012, 14]} />
          <Surface color={DARK} kind="wood" />
        </mesh>
      </group>
      <group ref={head}>
        {/* Fork */}
        <mesh position={[0, -0.002, 0]}>
          <boxGeometry args={[0.122, 0.013, 0.022]} />
          <Surface color={WOOD} kind="wood" />
        </mesh>
        {[-0.056, 0.056].map((x) => (
          <mesh key={x} position={[x, 0.043, 0]}>
            <boxGeometry args={[0.01, 0.088, 0.02]} />
            <Surface color={WOOD} kind="wood" />
          </mesh>
        ))}
        {/* Wire and eye the line runs through */}
        <mesh position={[0, REEL_TIP.y / 2 - 0.004, REEL_TIP.z / 2 - 0.004]} rotation={[-Math.atan2(-REEL_TIP.z, REEL_TIP.y), 0, 0]}>
          <cylinderGeometry args={[0.0022, 0.0022, Math.hypot(REEL_TIP.y, REEL_TIP.z) - 0.012, 6]} />
          <Surface color={STEEL} kind="metal" />
        </mesh>
        <mesh position={REEL_TIP}>
          <torusGeometry args={[0.009, 0.0022, 6, 16]} />
          <Surface color={STEEL} kind="metal" />
        </mesh>
        <primitive object={lead} />
        {/* Spool, turning about x */}
        <group ref={spool} position={[0, AXLE, 0]}>
          <mesh rotation={[0, 0, Math.PI / 2]}>
            <cylinderGeometry args={[0.004, 0.004, 0.166, 8]} />
            <Surface color={STEEL} kind="metal" />
          </mesh>
          <mesh ref={wound} rotation={[0, 0, Math.PI / 2]}>
            <group ref={cotton}>
              {LINE_LOOKS.map(({ colors, twist }, k) => (
                <group key={k}>
                  {(twist > 0 ? [-0.03, -0.01, 0.01, 0.03] : [0]).map((y, i, all) => (
                    <mesh key={y} position={[0, y, 0]}><cylinderGeometry args={[1, 1, 0.08 / all.length, 20]} /><Surface color={twist > 0 ? colors[i % 2]! : k === 1 ? '#fffaf0' : colors[0]} kind="cloth" /></mesh>
                  ))}
                </group>
              ))}
            </group>
          </mesh>
          {[-0.043, 0.043].map((x) => (
            <group key={x} position={[x, 0, 0]} rotation={[0, Math.PI / 2, 0]}>
              <mesh>
                <torusGeometry args={[0.055, 0.0045, 8, 28]} />
                <Surface color={RED} />
              </mesh>
              <mesh rotation={[Math.PI / 2, 0, 0]}>
                <cylinderGeometry args={[0.026, 0.026, 0.006, 18]} />
                <Surface color={RED} />
              </mesh>
              {[0, 1, 2].map((i) => (
                <mesh key={i} rotation={[0, 0, i * Math.PI / 3]}>
                  <boxGeometry args={[0.108, 0.008, 0.005]} />
                  <Surface color={RED} />
                </mesh>
              ))}
            </group>
          ))}
          {/* Crank */}
          <mesh ref={arm} position={[0.08, CRANK_ARM / 2, 0]}>
            <boxGeometry args={[0.006, CRANK_ARM + 0.014, 0.011]} />
            <Surface color={STEEL} kind="metal" />
          </mesh>
          <mesh ref={crank} position={[CRANK_OUT, CRANK_ARM, 0]} rotation={[0, 0, Math.PI / 2]}>
            <cylinderGeometry args={[0.009, 0.0105, 0.036, 12]} />
            <Surface color={DARK} kind="wood" />
          </mesh>
        </group>
      </group>
    </group>
  )
}
