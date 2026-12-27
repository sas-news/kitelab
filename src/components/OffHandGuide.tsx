import { useFrame } from '@react-three/fiber'
import { useRef } from 'react'
import { type Mesh, type MeshBasicMaterial, Vector3 } from 'three'
import { useLook } from '../graphics'
import type { Side } from '../platform/hands'
import { AXLE, CRANK_ARM, CRANK_OUT, headOffset, LINE_PER_RADIAN, type Rig } from '../rig'

/** A soft bead on what the free hand could take: the crank, or the line. */
export function OffHandGuide({ rig }: { rig: Rig }) {
  return !useLook().guides ? null : <><Bead rig={rig} side="left" /><Bead rig={rig} side="right" /></>
}

function Bead({ rig, side }: { rig: Rig; side: Side }) {
  const bead = useRef<Mesh>(null)
  const head = useRef(new Vector3())
  useFrame(() => {
    const mesh = bead.current
    if (!mesh || !rig.root) return
    const { near, mode, spot } = rig.offHands[side]
    mesh.visible = rig.inVR && (near !== null || mode === 'line')
    if (!mesh.visible) return
    if (mode === 'line' || near === 'line') mesh.position.copy(spot)
    else if (rig.reel) {
      const turn = rig.spool - rig.out / LINE_PER_RADIAN
      headOffset(rig.lean, head.current)
      mesh.position.set((rig.hand === 'right' ? -1 : 1) * CRANK_OUT, AXLE + Math.cos(turn) * CRANK_ARM, Math.sin(turn) * CRANK_ARM).add(head.current)
      rig.root.worldToLocal(rig.reel.localToWorld(mesh.position))
    }
    mesh.scale.setScalar(mode ? 0.012 : 0.022)
    ;(mesh.material as MeshBasicMaterial).opacity = mode ? 0.9 : 0.5
  })
  return (
    <mesh ref={bead} visible={false}>
      <sphereGeometry args={[1, 12, 8]} />
      <meshBasicMaterial color="#ffe49a" transparent depthWrite={false} toneMapped={false} />
    </mesh>
  )
}
