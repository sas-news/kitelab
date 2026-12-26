import { useFrame } from '@react-three/fiber'
import { Grabbable, type GrabbableProps } from '@xrift/world-components'
import { useMemo, useRef, useState } from 'react'
import { type Group, Matrix4, Vector3 } from 'three'
import type { Rig } from '../rig'

type Transform = GrabbableProps['transform']
const UP = new Vector3(0, 1, 0)
/** The stretch of line that can be taken, metres from the reel. */
const FROM = 0.45, TO = 2.2

/**
 * On a flat screen, takes the line of the standing reel in the hand. Looking up or stepping
 * back pulls it, and the use button works as it does with the reel in hand. In VR the real
 * hands do this (see OffHand).
 */
export function LineGrab({ rig }: { rig: Rig }) {
  const { session } = rig
  const inner = useRef<Group>(null)
  const [home, setHome] = useState<Transform>(() => ({ position: { ...rig.tip }, rotation: { x: 0, y: 0, z: 0 } }))
  const [near, setNear] = useState(false)
  const t = useMemo(() => ({ since: 0, m: new Matrix4(), a: new Vector3(), b: new Vector3(), hand: new Vector3() }), [])

  /** The point this far along the line, from the reel. */
  const along = (distance: number, out: Vector3) => {
    const { nodes } = rig.render
    let left = distance
    out.copy(rig.tip)
    for (let i = 3; i < nodes.length; i += 3) {
      t.hand.set(nodes[i]!, nodes[i + 1]!, nodes[i + 2]!).sub(out)
      const length = t.hand.length()
      if (length >= left) return out.addScaledVector(t.hand, left / Math.max(length, 1e-6))
      out.add(t.hand)
      left -= length
    }
    return out
  }

  useFrame(({ camera }, delta) => {
    const group = inner.current, holder = group?.parent
    if (!group || !holder || !rig.root) return
    if (rig.lineHold) {
      camera.updateWorldMatrix(true, false)
      rig.root.worldToLocal(camera.localToWorld(rig.lineHold.set(0.24, -0.2, -0.7)))
      return
    }
    along(FROM, t.a)
    along(TO, t.b)
    rig.root.updateWorldMatrix(true, false)
    holder.updateWorldMatrix(true, false)
    t.m.copy(holder.matrixWorld).invert().multiply(rig.root.matrixWorld)
    t.a.applyMatrix4(t.m)
    t.b.applyMatrix4(t.m)
    group.position.addVectors(t.a, t.b).multiplyScalar(0.5)
    group.scale.setY(Math.max(0.01, t.a.distanceTo(t.b)))
    group.quaternion.setFromUnitVectors(UP, t.b.sub(t.a).normalize())

    t.since += delta
    if (t.since < 0.25) return
    t.since = 0
    const reachable = !rig.inVR && !rig.held && session.phase === 'flying'
    if (reachable !== near) setNear(reachable)
    if (reachable && Math.hypot(home.position.x - rig.tip.x, home.position.z - rig.tip.z) > 0.3) {
      setHome({ position: { ...rig.tip }, rotation: { x: 0, y: 0, z: 0 } })
    }
  })

  const letGo = () => { rig.lineHold = null; session.release(); session.unpinch() }
  return (
    <Grabbable
      id="kitelab-line-grab" sync={false} transform={home} enabled={near}
      onGrab={({ isMine }) => { if (isMine && session.pinch(0.8)) rig.lineHold = rig.tip.clone() }}
      onRelease={({ isMine }) => { if (isMine) letGo() }}
      onUseStart={() => { if (rig.lineHold) session.press() }}
      onUseEnd={() => session.release()}
    >
      <group ref={inner}>
        <mesh>
          <cylinderGeometry args={[0.09, 0.09, 1, 8]} />
          <meshBasicMaterial transparent opacity={0} depthWrite={false} colorWrite={false} />
        </mesh>
      </group>
    </Grabbable>
  )
}
