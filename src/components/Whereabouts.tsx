import { Text } from '@react-three/drei'
import { useFrame } from '@react-three/fiber'
import { useUsers } from '@xrift/world-components'
import { Suspense, useEffect, useMemo, useRef } from 'react'
import { type Group, type Mesh, type PerspectiveCamera, Vector3 } from 'three'
import { COLORS } from '../constants'
import { type PlaceId, placeAt } from '../places'
import { forEyesOnly } from '../platform/view'
import type { Rig } from '../rig'
import { OVER_GATE } from './Portals'

/** Asked for, the others are pointed out for this long, and fade in the last second. */
export const POINT_OUT = 10
const HEAD = 2.05, NAMES: Record<PlaceId, string> = { field: '凧あげ場', town: '壁の街' }
/** troika's text, as far as it is used here. */
type Words = Mesh & { text: string; fillOpacity: number; outlineOpacity: number; sync: () => void }

/** Where on the picture, one ahead of the eye, something is to be shown: held at the edge, with an arrow, if it lies further round than `wide`. */
export function inView(x: number, y: number, z: number, wide: number, high: number): { right: number; up: number; side: -1 | 0 | 1 } {
  const ahead = z < 0 ? x / -z : Infinity * (x < 0 ? -1 : 1), side = ahead > wide ? 1 : ahead < -wide ? -1 : 0
  return { right: side === 0 ? ahead : side * wide, up: Math.min(high, Math.max(-high, y / (side === 0 ? -z : Math.max(0.5, Math.hypot(x, z))))), side }
}

/** Who is where: names over the heads of the others, through whatever stands between, but only for a moment after asking, unless the player wants them there always. Those in the other place are named over the gate to it. */
export function Whereabouts({ rig }: { rig: Rig }) {
  const { remoteUsers, getMovement } = useUsers()
  const all = useRef<Group>(null), names = useRef(new Map<string, Words>())
  const t = useMemo(() => ({ at: new Vector3(), eye: new Vector3(), used: [] as { right: number; up: number }[] }), [])
  useEffect(() => forEyesOnly(all.current), [])
  useFrame(({ camera }, delta) => {
    if (!all.current || !rig.root) return
    rig.pointing = Math.max(0, rig.pointing - delta)
    all.current.visible = rig.pointing > 0 || rig.pointAlways
    if (!all.current.visible) return
    const lens = camera as PerspectiveCamera, up = Math.tan(lens.fov * Math.PI / 360)
    // Clear of the platform's own buttons, which are at the top of the picture.
    const [size, high] = rig.inVR ? [0.034, 0.3] : [up * 0.055, up * 0.5], wide = rig.inVR ? 0.42 : Math.max(up * lens.aspect * 0.25, up * lens.aspect - size * 6)
    camera.updateWorldMatrix(true, false)
    all.current.matrix.copy(rig.root.matrixWorld).invert().multiply(camera.matrixWorld)
    all.current.matrixWorldNeedsUpdate = true
    t.used.length = 0
    for (const user of remoteUsers) {
      const words = names.current.get(user.id), at = getMovement(user.id)?.position
      if (!words) continue
      words.visible = at !== undefined
      if (!at) continue
      const { at: p } = t, away = placeAt(rig.root.worldToLocal(p.set(at.x, at.y, at.z)).x)
      const far = Math.hypot(p.x - rig.eye.x, p.z - rig.eye.z), here = away === rig.place
      if (here) p.y += HEAD
      else p.set(rig.place.x + OVER_GATE.x, OVER_GATE.y, OVER_GATE.z)
      camera.worldToLocal(rig.root.localToWorld(p))
      const near = Math.min(6, Math.max(1, p.length())), { right, up: level, side } = inView(p.x, p.y, p.z, wide, high)
      // One above the other where they would cover each other.
      let y = level
      for (let i = 0; i < t.used.length; i += 1) if (t.used.some((o) => Math.abs(o.right - right) < size * 9 && Math.abs(o.up - y) < size * 1.35)) y += size * 1.4
      t.used.push({ right, up: y })
      words.position.set(right, y, -1).multiplyScalar(near)
      words.scale.setScalar(near * size)
      const name = user.displayName.length > 12 ? `${user.displayName.slice(0, 11)}…` : user.displayName
      const next = `${side < 0 ? '← ' : ''}${name}　${here ? `${Math.round(far)}m` : NAMES[away.id]}${side > 0 ? ' →' : ''}`
      if (words.text !== next) { words.text = next; words.sync() }
      words.fillOpacity = words.outlineOpacity = rig.pointAlways ? 0.8 : Math.min(1, rig.pointing)
    }
  })
  return (
    <group ref={all} matrixAutoUpdate={false} visible={false}>
      {remoteUsers.map(({ id }) => (
        <Suspense key={id} fallback={null}>
          {/* Names have characters that our own font has not. */}
          <Text
            ref={(node: unknown) => { if (node) names.current.set(id, node as Words); else names.current.delete(id) }} visible={false}
            fontSize={1} color="#ffffff" outlineColor={COLORS.ink} outlineWidth="12%" anchorX="center" anchorY="middle" renderOrder={1100}
            material-depthTest={false} material-fog={false} material-toneMapped={false}
          >{' '}</Text>
        </Suspense>
      ))}
    </group>
  )
}
