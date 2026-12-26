import { useFrame } from '@react-three/fiber'
import { useTeleport } from '@xrift/world-components'
import { useCallback, useMemo, useRef, useState } from 'react'
import { type Group, Vector3 } from 'three'
import { COLORS, SPAWN } from '../constants'
import { recall, type Rig } from '../rig'
import { BoardButton } from './SignBoard'
import { Surface } from './Surface'

/** Nearer than this, everything can be seen and walked to. */
const FAR = 22
const STILL = 0.8

/** Back to where the player came in. */
export function useGoHome(rig: Rig): () => void {
  const { teleport } = useTeleport()
  return useCallback(() => {
    const p = new Vector3(...SPAWN)
    rig.root?.localToWorld(p)
    teleport({ position: [p.x, p.y, p.z], yaw: 0 })
  }, [rig, teleport])
}

/** A signpost that turns up beside a player who has stopped far from the boards: home, or the reel to hand. */
export function ReturnPost({ rig }: { rig: Rig }) {
  const goHome = useGoHome(rig)
  const post = useRef<Group>(null)
  const [up, setUp] = useState(false)
  const t = useMemo(() => ({ eye: new Vector3(), last: new Vector3(), look: new Vector3(), still: 0 }), [])
  useFrame(({ camera }, delta) => {
    if (!rig.root || !post.current) return
    const { eye, last, look } = t
    rig.root.worldToLocal(camera.getWorldPosition(eye))
    const moved = Math.hypot(eye.x - last.x, eye.z - last.z) / Math.max(delta, 1e-3)
    last.copy(eye)
    t.still = moved < 0.3 ? t.still + delta : 0
    const far = Math.hypot(eye.x - SPAWN[0], eye.z - SPAWN[2]) > FAR
    const away = Math.hypot(eye.x - post.current.position.x, eye.z - post.current.position.z)
    if (up && (!far || away > 5)) setUp(false)
    else if (!up && far && t.still > STILL) {
      camera.getWorldDirection(look)
      const heading = Math.atan2(look.x, look.z) - 0.75
      post.current.position.set(eye.x + Math.sin(heading) * 1.9, 0, eye.z + Math.cos(heading) * 1.9)
      post.current.rotation.y = Math.atan2(eye.x - post.current.position.x, eye.z - post.current.position.z)
      setUp(true)
    }
  })
  const press = useCallback((id: string) => {
    if (id === 'kitelab-post-home') { goHome(); return }
    // Within reach, on the open side of the post.
    const { eye } = t, at = post.current!.position
    const dx = at.x - eye.x, dz = at.z - eye.z, l = Math.hypot(dx, dz) || 1, c = Math.cos(0.6), s = Math.sin(0.6)
    recall(rig, new Vector3(eye.x + (dx * c + dz * s) / l * 1.1, 1.15, eye.z + (dz * c - dx * s) / l * 1.1))
  }, [goHome, rig, t])
  return (
    <group ref={post}>
      {up && (
        <>
          <mesh position={[0, 0.5, -0.04]}><cylinderGeometry args={[0.025, 0.03, 1, 8]} /><Surface color="#7a5232" kind="wood" /></mesh>
          <BoardButton id="kitelab-post-home" label="はじめの場所へもどる" hint="はじめの場所へもどる" color={COLORS.red} at={[0, 1.07]} size={[0.7, 0.14]} onPress={press} />
          <BoardButton id="kitelab-post-reel" label="リールをここへ" hint="リールを手元に呼ぶ" color={COLORS.navy} at={[0, 0.91]} size={[0.7, 0.14]} onPress={press} />
        </>
      )}
    </group>
  )
}
