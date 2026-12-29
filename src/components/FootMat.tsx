import { useFrame } from '@react-three/fiber'
import { useTeleport, useUsers } from '@xrift/world-components'
import { useCallback, useMemo, useRef, useState } from 'react'
import { type Group, MathUtils, Vector3 } from 'three'
import { COLORS, FIELD_RADIUS, SPAWN } from '../constants'
import { buildings, placeAt } from '../places'
import { inside } from '../town/plan'
import { recall, type Rig } from '../rig'
import { BoardButton } from './SignBoard'
import { POINT_OUT } from './Whereabouts'

/** Looking down as steeply as this (the height of the gaze on a unit circle) brings the buttons up: not a glance at what one is doing. */
const DOWN = -0.62
const PATIENCE = 0.35
/**
 * They lie just before the feet, out of the way of whatever is going on above. In a headset one
 * looks further down with the eyes than with the head, so the head may turn well away from them
 * before they go, and only once it has stayed away.
 */
const AHEAD = 0.55, HEIGHT = 0.16, AWAY = Math.cos(1.15), LINGER = 0.8
/** With home, or the reel, nearer than this there is nothing to go back to. */
const NEAR = 4
/** From here on, players are told about it. */
const FAR = 15
/** One leap ahead; and somebody nearer than that can as well be walked to. */
const STRIDE = 30, WALK = 10, MOST = 3, PURPLE = '#8a3b7a', GREEN = '#4d7f52'
type Offer = { home: boolean; reel: boolean; people: { id: string; name: string }[] }

/** Whether one can stand there: on the ground of a place, and not in a wall. */
export function standable(x: number, z: number): boolean {
  const place = placeAt(x), u = x - place.x
  if (place.id === 'field') return Math.hypot(u, z) < FIELD_RADIUS - 4
  return inside(u, z) > 6 && [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1]].every(([a, b]) => !buildings(x + a!, 1, z + b!, { depth: 0, nx: 0, ny: 0, nz: 0 }))
}

/** Wherever the player is: a look at the ground before their feet brings up the button for the way home, one that calls the reel, one that takes them a good way ahead, and those that take them to the others: running there is slow, and a kite in the hand comes along. */
export function FootMat({ rig }: { rig: Rig }) {
  const { teleport } = useTeleport(), { remoteUsers, getMovement } = useUsers()
  const mat = useRef<Group>(null)
  const [offer, setOffer] = useState<Offer | null>(null)
  const t = useMemo(() => ({ eye: new Vector3(), look: new Vector3(), to: new Vector3(), since: 0, away: 0, known: false }), [])
  useFrame(({ camera }, delta) => {
    if (!rig.root || !mat.current) return
    const { eye, look } = t
    rig.root.worldToLocal(camera.getWorldPosition(eye))
    camera.getWorldDirection(look)
    const home = Math.hypot(eye.x - rig.place.x - SPAWN[0], eye.z - SPAWN[2])
    rig.lost = home > FAR && !t.known
    if (offer) {
      const { position: p } = mat.current
      t.away = look.dot(t.to.copy(p).sub(eye).normalize()) < AWAY ? t.away + Math.min(delta, 0.1) : 0
      if (t.away > LINGER || Math.hypot(eye.x - p.x, eye.z - p.z) > 2.2) { setOffer(null); t.since = 0 }
      return
    }
    t.since = look.y < DOWN ? t.since + Math.min(delta, 0.1) : 0
    if (t.since < PATIENCE) return
    const people = remoteUsers.flatMap(({ id, displayName: name }) => {
      const at = getMovement(id)?.position
      if (!at) return []
      const away = rig.root!.worldToLocal(t.to.set(at.x, at.y, at.z)).distanceTo(eye)
      return away > WALK ? [{ id, name, away }] : []
    }).sort((a, b) => a.away - b.away).slice(0, MOST).map(({ id, name }) => ({ id, name }))
    const next = { home: home > NEAR, reel: !rig.held && eye.distanceTo(rig.tip) > NEAR, people }
    if (!next.home && !next.reel && people.length === 0) return
    const flat = Math.hypot(look.x, look.z)
    // Looking straight down there is no heading in the gaze; the top of the head points there.
    if (flat < 0.2) look.set(0, 1, 0).transformDirection(camera.matrixWorld)
    const heading = Math.atan2(look.x, look.z)
    mat.current.position.set(eye.x + Math.sin(heading) * AHEAD, HEIGHT, eye.z + Math.cos(heading) * AHEAD)
    t.away = 0
    mat.current.rotation.y = heading + Math.PI
    setOffer(next)
  })
  const press = useCallback((id: string) => {
    if (id === 'kitelab-whereabouts') { rig.pointing = POINT_OUT; setOffer(null); t.since = -1; return }
    const go = (x: number, z: number, yaw: number) => {
      const p = rig.root!.localToWorld(new Vector3(x, 0, z))
      teleport({ position: [p.x, p.y, p.z], yaw })
    }
    if (id.startsWith('kitelab-to-')) {
      const at = getMovement(id.slice('kitelab-to-'.length))?.position
      if (at && rig.root) {
        const p = rig.root.worldToLocal(new Vector3(at.x, at.y, at.z)), way = Math.atan2(t.eye.x - p.x, t.eye.z - p.z)
        // Next to them, on whichever side there is room, and looking at them.
        for (let i = 0; i < 8; i += 1) {
          const a = way + Math.ceil(i / 2) * (i % 2 ? 1 : -1) * Math.PI / 4, x = p.x + Math.sin(a) * 1.8, z = p.z + Math.cos(a) * 1.8
          if (standable(x, z)) { go(x, z, MathUtils.radToDeg(a)); break }
        }
      }
      setOffer(null); t.since = -1; return
    }
    if (id === 'kitelab-ahead') {
      const { eye } = t, way = mat.current!.rotation.y + Math.PI
      for (let far = STRIDE; far > 3; far -= 1.5) {
        const x = eye.x + Math.sin(way) * far, z = eye.z + Math.cos(way) * far
        if (placeAt(x) === rig.place && standable(x, z)) { go(x, z, MathUtils.radToDeg(way + Math.PI)); break }
      }
      setOffer(null); t.since = -0.6; return
    }
    t.known = true
    if (id === 'kitelab-home') {
      const p = new Vector3(...SPAWN)
      p.x += rig.place.x
      rig.root?.localToWorld(p)
      teleport({ position: [p.x, p.y, p.z], yaw: 0 })
    } else {
      // Within reach, a little to the right of the way ahead.
      const { eye } = t, heading = mat.current!.rotation.y + Math.PI - 0.5
      recall(rig, new Vector3(eye.x + Math.sin(heading) * 1.05, 1.15, eye.z + Math.cos(heading) * 1.05))
    }
    setOffer(null)
    t.since = -1
  }, [getMovement, rig, t, teleport])
  return (
    <group ref={mat}>
      {offer && (
        <group rotation={[-1.25, 0, 0]}>
          {offer.home && <BoardButton id="kitelab-home" label="はじめの場所へもどる" hint="はじめの場所へもどる" color={COLORS.red} at={[0, 0.075]} size={[0.6, 0.13]} onPress={press} />}
          {offer.reel && <BoardButton id="kitelab-call" label="リールをここへ" hint="リールを手元に呼ぶ" color={COLORS.navy} at={[0, -0.075]} size={[0.6, 0.13]} onPress={press} />}
          <BoardButton id="kitelab-ahead" label={`前へ ${STRIDE}m 進む`} hint="向いている方へ一気に進む" color={GREEN} at={[0, 0.225]} size={[0.6, 0.13]} onPress={press} />
          {remoteUsers.length > 0 && <BoardButton id="kitelab-whereabouts" label="みんなの場所" hint="ほかの人の場所を10秒だけ出す" color="#59656d" at={[0, 0.375]} size={[0.6, 0.13]} onPress={press} />}
          {offer.people.map(({ id, name }, i) => <BoardButton key={id} id={`kitelab-to-${id}`} label={`${name.slice(0, 10)} のところへ`} hint="この人のそばへ行く" color={PURPLE} at={[0, 0.525 + i * 0.15]} size={[0.6, 0.13]} onPress={press} plainFont />)}
        </group>
      )}
    </group>
  )
}
