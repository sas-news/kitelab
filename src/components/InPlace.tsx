import { useFrame } from '@react-three/fiber'
import { type ReactNode, useEffect, useMemo, useRef } from 'react'
import { type Group, type PerspectiveCamera, Vector3 } from 'three'
import { type Place, placeAt } from '../places'
import { lensOnly } from '../platform/view'
import type { Rig } from '../rig'

/**
 * The two places lie in one space, and from high over the one the other would be made out:
 * this is drawn only for eyes and lenses that are where it is.
 */
export function InPlace({ rig, at, children }: { rig: Rig; at: () => Place; children: ReactNode }) {
  const all = useRef<Group>(null), where = useRef(at), eye = useMemo(() => new Vector3(), [])
  where.current = at
  useEffect(() => {
    const show = (lens: PerspectiveCamera | null) => {
      if (!all.current) return
      const from = lens && rig.root ? placeAt(rig.root.worldToLocal(eye.setFromMatrixPosition(lens.matrixWorld)).x) : rig.place
      all.current.visible = where.current() === from
    }
    lensOnly.add(show)
    return () => { lensOnly.delete(show) }
  }, [eye, rig])
  useFrame(() => { if (all.current) all.current.visible = where.current() === rig.place })
  return <group ref={all}>{children}</group>
}
