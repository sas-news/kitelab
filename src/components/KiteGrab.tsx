import { KITES } from '@kitelab/kpe'
import { useFrame } from '@react-three/fiber'
import { Grabbable, useViewpoint, type GrabbableProps } from '@xrift/world-components'
import { useMemo, useRef, useState } from 'react'
import { type Group, Matrix4, Quaternion, Vector3 } from 'three'
import type { Rig } from '../rig'

type Transform = GrabbableProps['transform']
const UP = new Vector3(0, 1, 0), RIGHT = new Vector3(1, 0, 0)
/** The hand points at the flyer and has the kite by the spine, nose up and leaning into the wind. */
const IN_HAND = new Quaternion().setFromAxisAngle(UP, Math.PI).multiply(new Quaternion().setFromAxisAngle(RIGHT, 0.35))
/** A flying kite may be caught, but only when it is really within reach. */
const CATCH = 2.5

/**
 * Lets the player take the kite itself: carry it downwind, let go, and it flies.
 * Only an invisible target lives here; the kite is drawn from the simulation as ever.
 */
export function KiteGrab({ rig }: { rig: Rig }) {
  const { session } = rig
  const { getViewpoint } = useViewpoint()
  const inner = useRef<Group>(null)
  const [home, setHome] = useState<Transform>(() => ({ position: { ...rig.render.position }, rotation: { x: 0, y: 0, z: 0 } }))
  const [near, setNear] = useState(true)
  const t = useMemo(() => ({
    since: 0, m: new Matrix4(), root: new Matrix4(), p: new Vector3(), q: new Quaternion(), s: new Vector3(), one: new Vector3(1, 1, 1),
    turn: new Quaternion(), side: new Vector3(), hold: new Vector3(),
  }), [])
  const k = KITES[rig.kite]
  const span = Math.max(...k.wings.map((w) => w.x[1])) * 1.6, tall = (k.noseY - k.tailY) * 0.8

  useFrame(({ camera }, delta) => {
    const group = inner.current, holder = group?.parent
    if (!group || !holder || !rig.root) return
    rig.root.updateWorldMatrix(true, false)
    t.root.copy(rig.root.matrixWorld).invert()
    if (rig.carrying) {
      if (!rig.inVR && getViewpoint() === 'first-person') {
        // At arm's length to the right, so that the way ahead stays in view.
        camera.updateWorldMatrix(true, false)
        t.m.multiplyMatrices(t.root, camera.matrixWorld).decompose(t.p, t.q, t.s)
        t.side.set(0, 0, -1).applyQuaternion(t.q)
        t.turn.setFromAxisAngle(UP, Math.atan2(-t.side.x, -t.side.z))
        t.p.add(t.side.set(0.62, -0.12, -1.05).applyQuaternion(t.turn))
      } else {
        holder.updateWorldMatrix(true, false)
        t.m.multiplyMatrices(t.root, holder.matrixWorld).decompose(t.p, t.turn, t.s)
      }
      t.q.copy(t.turn).multiply(IN_HAND)
      // The palm is behind the sail, on the spine.
      t.p.add(t.hold.set(0, (k.noseY + k.tailY) * -0.5, 0.02).applyQuaternion(t.q))
      session.carryKite(t.p, t.q)
      return
    }
    const { position: p, quaternion: q } = rig.render
    // Follow the kite, wherever the platform has our own origin.
    holder.updateWorldMatrix(true, false)
    t.m.copy(holder.matrixWorld).invert().multiply(rig.root.matrixWorld)
      .multiply(t.root.compose(t.p.set(p.x, p.y, p.z), t.q.set(q.x, q.y, q.z, q.w), t.one))
    t.m.decompose(group.position, group.quaternion, group.scale)

    t.since += delta
    if (t.since < 0.25) return
    t.since = 0
    const eye = rig.root.worldToLocal(camera.getWorldPosition(t.hold))
    const reachable = session.phase !== 'lost' && (session.phase !== 'flying' || eye.distanceTo(t.p) < CATCH)
    if (reachable !== near) setNear(reachable)
    // The platform measures the distance to our origin: keep it at the kite.
    if (reachable && Math.hypot(home.position.x - p.x, home.position.y - p.y, home.position.z - p.z) > 0.3) {
      setHome({ position: { x: p.x, y: p.y, z: p.z }, rotation: { x: 0, y: 0, z: 0 } })
    }
  })

  return (
    <Grabbable
      id="kitelab-kite" sync={false} transform={home} enabled={near}
      onGrab={({ isMine }) => { if (isMine) rig.carrying = true }}
      onRelease={({ isMine }) => { if (isMine) { rig.carrying = false; session.throwKite() } }}
    >
      <group ref={inner}>
        <mesh position={[0, (k.noseY + k.tailY) / 2, 0]}>
          <boxGeometry args={[span, tall, 0.25]} />
          <meshBasicMaterial transparent opacity={0} depthWrite={false} colorWrite={false} />
        </mesh>
      </group>
    </Grabbable>
  )
}
