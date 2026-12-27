import { useFrame } from '@react-three/fiber'
import { Grabbable, type GrabbableProps } from '@xrift/world-components'
import { useMemo, useRef, useState } from 'react'
import { type Group, Matrix4, Vector3 } from 'three'
import { eachPiece } from '../offhand'
import type { Rig } from '../rig'
import { nearestLine, touch } from '../together'

type Transform = GrabbableProps['transform']
const UP = new Vector3(0, 1, 0)
/** Taken no nearer to the reel than this, and no farther from the player. */
const FROM = 0.4, ARM = 3.2
/** Length of the target laid over the line where the player looks. */
const TARGET = 1.2

/**
 * On a flat screen, takes the line in the hand wherever the player looks at it. Looking up or
 * stepping back pulls it, and holding the use button hauls it in. In VR the real hands do
 * this (see OffHand). Somebody else's line can be taken as well, and pulled.
 */
export function LineGrab({ rig }: { rig: Rig }) {
  const inner = useRef<Group>(null)
  const [home, setHome] = useState<Transform>(() => ({ position: { ...rig.tip }, rotation: { x: 0, y: 0, z: 0 } }))
  const [near, setNear] = useState(false)
  const t = useMemo(() => ({
    since: 0, along: 0, found: false, m: new Matrix4(), eye: new Vector3(), look: new Vector3(), a: new Vector3(), b: new Vector3(), p: new Vector3(),
    at: new Vector3(), dir: new Vector3(), theirs: touch(), other: false,
  }), [])

  useFrame(({ camera }, delta) => {
    const group = inner.current, holder = group?.parent
    if (!group || !holder || !rig.root) return
    const { session } = rig
    camera.updateWorldMatrix(true, false)
    const held = rig.lineHold ?? rig.pulls.get('flat')?.at
    if (held) {
      rig.root.worldToLocal(camera.localToWorld(held.set(0.24, -0.2, -0.7)))
      return
    }
    // The point of the line closest to the middle of the view.
    rig.root.updateWorldMatrix(true, false)
    rig.root.worldToLocal(t.eye.setFromMatrixPosition(camera.matrixWorld))
    rig.root.worldToLocal(camera.localToWorld(t.look.set(0, 0, -1))).sub(t.eye).normalize()
    let best = -1
    eachPiece(rig, (nodes, i, from, length) => {
      t.a.fromArray(nodes, i)
      t.b.fromArray(nodes, i + 3)
      const steps = Math.min(12, Math.ceil(length / 0.15))
      for (let k = 0; k <= steps; k += 1) {
        const s = from + length * k / steps
        t.p.lerpVectors(t.a, t.b, k / steps)
        const away = t.p.distanceTo(t.eye)
        if (s < FROM || away > ARM) continue
        const facing = t.dir.subVectors(t.p, t.eye).dot(t.look) / Math.max(0.01, away)
        if (facing > best) { best = facing; t.along = s; t.at.copy(t.p); t.dir.subVectors(t.b, t.a); group.userData.way = t.dir.toArray() }
      }
    })
    if (rig.held || session.phase !== 'flying') best = -1
    // The lines of the others, by the same measure.
    t.other = nearestLine(rig, (at) => -t.p.subVectors(at, t.eye).normalize().dot(t.look), t.theirs, t.eye, ARM) && -t.theirs.away > Math.max(0, best + 0.002)
    if (t.other) { best = -t.theirs.away; t.along = t.theirs.along; t.at.copy(t.theirs.at); group.userData.way = t.theirs.way.toArray() }
    t.found = best > 0
    if (t.found) {
      holder.updateWorldMatrix(true, false)
      t.m.copy(holder.matrixWorld).invert().multiply(rig.root.matrixWorld)
      t.dir.fromArray(group.userData.way as number[]).normalize()
      group.quaternion.setFromUnitVectors(UP, t.dir.transformDirection(t.m))
      group.position.copy(t.at).applyMatrix4(t.m)
    }

    t.since += delta
    if (t.since < 0.2) return
    t.since = 0
    const reachable = !rig.inVR && !rig.held && !rig.carrying && t.found
    if (reachable !== near) setNear(reachable)
    if (reachable && Math.hypot(home.position.x - t.at.x, home.position.y - t.at.y, home.position.z - t.at.z) > 0.3) {
      setHome({ position: { x: t.at.x, y: t.at.y, z: t.at.z }, rotation: { x: 0, y: 0, z: 0 } })
    }
  })

  const take = () => {
    if (t.other) rig.pulls.set('flat', { tag: t.theirs.peer.tag, along: t.along, at: t.at.clone() })
    else if (rig.session.pinch(t.along, 'flat')) rig.lineHold = t.at.clone()
  }
  const letGo = () => { rig.pulls.delete('flat'); if (!rig.lineHold) return; rig.lineHold = null; rig.session.release(); rig.session.unpinch('flat') }
  return (
    <Grabbable
      id="kitelab-line-grab" sync={false} transform={home} enabled={near}
      onGrab={({ isMine }) => { if (isMine) take() }}
      onRelease={({ isMine }) => { if (isMine) letGo() }}
      onUseStart={() => { if (rig.lineHold) rig.session.press() }}
      onUseEnd={() => rig.session.release()}
    >
      <group ref={inner}>
        <mesh>
          <cylinderGeometry args={[0.09, 0.09, TARGET, 8]} />
          <meshBasicMaterial transparent opacity={0} depthWrite={false} colorWrite={false} />
        </mesh>
      </group>
    </Grabbable>
  )
}
