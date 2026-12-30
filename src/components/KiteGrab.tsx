import { buildKite } from '@kitelab/kpe'
import { useFrame } from '@react-three/fiber'
import { Grabbable, useViewpoint, type GrabbableProps } from '@xrift/world-components'
import { useMemo, useRef, useState } from 'react'
import { type Group, Matrix4, Quaternion, Vector3 } from 'three'
import type { Flight, Rig } from '../rig'

type Transform = GrabbableProps['transform']
/** Within an arm's length the kite stays where it was taken; from afar it comes to the hand. */
const ARM = 0.7
/** A flying kite may be caught, but only when it is really within reach. */
const CATCH = 2.5

/**
 * Lets the player take the kite itself: carry it downwind, let go, and it flies.
 * It keeps the attitude it was taken in and turns with the hand from there, any way up.
 * Only an invisible target lives here; the kite is drawn from the simulation as ever.
 */
export function KiteGrab({ rig }: { rig: Rig }) {
  const { getViewpoint } = useViewpoint()
  const inner = useRef<Group>(null)
  const [home, setHome] = useState<Transform>(() => ({ position: { ...rig.render.position }, rotation: { x: 0, y: 0, z: 0 } }))
  const [near, setNear] = useState(true)
  const t = useMemo(() => ({
    since: 0, m: new Matrix4(), root: new Matrix4(), p: new Vector3(), q: new Quaternion(), s: new Vector3(), one: new Vector3(1, 1, 1),
    turn: new Quaternion(), hold: new Vector3(),
    /** The kite seen from the hand, settled when it is taken. */
    frames: 0, whose: null as Flight | null, grip: new Quaternion(), offset: new Vector3(), taken: new Quaternion(),
  }), [])
  const k = useMemo(() => buildKite(rig.design), [rig.design])
  const span = Math.max(...k.wings.map((w) => w.x[1])) * 1.6, tall = (k.noseY - k.tailY) * 0.8

  useFrame(({ camera }, delta) => {
    const group = inner.current, holder = group?.parent
    if (!group || !holder || !rig.root) return
    const { session } = rig
    rig.root.updateWorldMatrix(true, false)
    t.root.copy(rig.root.matrixWorld).invert()
    if (rig.carrying) {
      const { position: at, quaternion: q } = rig.render
      const flat = !rig.inVR && getViewpoint() === 'first-person'
      const hand = flat ? camera : holder
      hand.updateWorldMatrix(true, false)
      t.m.multiplyMatrices(t.root, hand.matrixWorld).decompose(t.p, t.turn, t.s)
      // Held up to the right, out of the slow air above the grass and clear of the way ahead.
      if (flat) t.p.add(t.hold.set(0.66, 0.22, -1.05).applyQuaternion(t.turn))
      // The platform needs a frame or two to bring its own pose to the hand.
      t.frames += 1
      if (t.frames < 3) return
      if (t.frames === 3) {
        t.q.copy(t.turn).invert()
        t.grip.set(q.x, q.y, q.z, q.w).premultiply(t.q)
        t.offset.set(at.x, at.y, at.z).sub(t.p)
        if (flat || t.offset.length() > ARM) t.offset.set(0, (k.noseY + k.tailY) * -0.5, 0.02).applyQuaternion(t.taken.set(q.x, q.y, q.z, q.w))
        t.offset.applyQuaternion(t.q)
      }
      t.q.copy(t.turn).multiply(t.grip)
      t.p.add(t.hold.copy(t.offset).applyQuaternion(t.turn))
      session.carryKite(t.p, t.q)
      return
    }
    t.frames = 0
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
    const reachable = (session.phase !== 'lost' || (!session.recover && session.sim.grounded)) && !rig.busy && (session.phase !== 'flying' || eye.distanceTo(t.p) < CATCH)
    if (reachable !== near) setNear(reachable)
    // The platform measures the distance to our origin: keep it at the kite.
    if (reachable && Math.hypot(home.position.x - p.x, home.position.y - p.y, home.position.z - p.z) > 0.3) {
      setHome({ position: { x: p.x, y: p.y, z: p.z }, rotation: { x: 0, y: 0, z: 0 } })
    }
  })

  return (
    <Grabbable
      id="kitelab-kite" sync={false} transform={home} enabled={near}
      onGrab={({ isMine }) => { if (isMine) { t.whose = rig.active; t.whose.carrying = true } }}
      // Of the very kite that was taken, whichever the player is concerned with by now.
      onRelease={({ isMine }) => { if (isMine && t.whose) { t.whose.carrying = false; t.whose.session.throwKite(); t.whose = null } }}
    >
      <group ref={inner}>
        <mesh position={[0, (k.noseY + k.tailY) / 2, 0]}>
          <boxGeometry args={[span, tall, 0.25]} />
          <meshBasicMaterial visible={false} />
        </mesh>
      </group>
    </Grabbable>
  )
}
