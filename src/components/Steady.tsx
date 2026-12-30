import { useFrame } from '@react-three/fiber'
import { type ReactNode, useEffect, useMemo, useRef } from 'react'
import { type Group, type PerspectiveCamera, Vector3 } from 'three'
import { lensOnly } from '../platform/view'

/** So near, metres, everything stands out from its board just as it is made. */
const NEAR = 6
const all = new Set<Group>(), eye = new Vector3(), at = new Vector3()

function spread(from: Vector3): void {
  for (const node of all) {
    if (node.parent) node.scale.z = Math.max(1, at.setFromMatrixPosition(node.matrixWorld).distanceTo(from) / NEAR)
  }
}

/**
 * What lies on a board: paper, buttons and words, a few millimetres over one another. From some way
 * off a picture's depth is no longer fine enough to tell them apart, and they glitter through each
 * other. So the further one stands, the further apart they are set, square to the board: by just as
 * much as would look the same from near by.
 */
export function Steady({ children, z = 0 }: { children: ReactNode; z?: number }) {
  const node = useRef<Group>(null)
  useEffect(() => { const it = node.current; if (!it) return undefined; all.add(it); return () => { all.delete(it) } }, [])
  return <group ref={node} name="steady" position={[0, 0, z]}>{children}</group>
}

/** Keeps them so for the player's eyes, and for every lens while it takes its picture. */
export function Steadier() {
  const own = useMemo(() => new Vector3(), [])
  useEffect(() => {
    const show = (lens: PerspectiveCamera | null) => { spread(lens ? eye.setFromMatrixPosition(lens.matrixWorld) : own) }
    lensOnly.add(show)
    return () => { lensOnly.delete(show) }
  }, [own])
  useFrame(({ camera }) => { spread(camera.getWorldPosition(own)) })
  return null
}
