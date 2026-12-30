import { Text } from '@react-three/drei'
import { useFrame, useThree } from '@react-three/fiber'
import { Interactable, useConfirm, useInstanceEvent, useInstanceState, useUsers, useWorld, useWorldStorage, useXRift } from '@xrift/world-components'
import { type ReactNode, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { type Group, LinearFilter, LinearMipmapLinearFilter, PlaneGeometry, SRGBColorSpace, Texture, Vector3 } from 'three'
import { COLORS, FONT_PATH } from '../constants'
import { EACH, fetchCount, fetchPhotos, fetchSlot, fetchWhole, LARGEST, type Photo, PLACES_ON_BOARD, putUp, slotOf, SMALL, takeDown, thumbOf } from '../photos'
import { developPhoto, fitPhoto } from '../platform/photo'
import { PHOTOS } from '../lobby'
import type { Rig } from '../rig'
import { Screen } from './KapStudio'
import { BoardButton } from './SignBoard'
import { Steady } from './Steady'
import { Surface } from './Surface'

const GREY = '#59656d', FRAME = '#39464f', WOOD = '#8a5f3b', POST = '#6b472c', ROOF = '#4a5a63', GREEN = '#4d7f52'
/** Behind where one arrives, turned towards it: up the wind, where no kite flies. */
const AT = new Vector3(...PHOTOS)
/** Nobody can make out a picture from further off, nor needs them loaded. */
const SEEN = 16
/** Now and then a look at whether somebody elsewhere has put one up. */
const ASK_AGAIN = 45
const ON_WING = 6, PAGE = ON_WING * 2, PRINTS = 3
const BIG = 3.2, THUMB = 0.78
/** Whose world it is may take down anything that does not belong there. */
const WORLD = '9d55da72-8a8e-43c2-b86a-d0f877e9d627'

/** Pictures come with their top row first. */
const SHEET = new PlaneGeometry(1, 9 / 16)
{ const uv = SHEET.getAttribute('uv'); for (let i = 0; i < uv.count; i += 1) uv.setY(i, 1 - uv.getY(i)) }

function usePicture(bytes: Uint8Array<ArrayBuffer> | null): Texture | null {
  const { gl } = useThree(), [texture, setTexture] = useState<Texture | null>(null)
  useEffect(() => {
    if (!bytes) { setTexture(null); return undefined }
    let gone = false, made: Texture | null = null
    createImageBitmap(new Blob([bytes], { type: 'image/jpeg' })).then((image) => {
      if (gone) { image.close(); return }
      made = new Texture(image)
      made.flipY = false; made.colorSpace = SRGBColorSpace; made.magFilter = LinearFilter; made.minFilter = LinearMipmapLinearFilter
      made.anisotropy = Math.min(4, gl.capabilities.getMaxAnisotropy()); made.needsUpdate = true
      setTexture(made)
    }, () => { if (!gone) setTexture(null) })
    // It is still on the board until the next one is ready.
    return () => { gone = true; if (made) { const old = made; setTimeout(() => { old.dispose(); (old.image as ImageBitmap).close() }, 1500) } }
  }, [bytes, gl])
  return texture
}

function Picture({ texture, at, width }: { texture: Texture | null; at: [number, number]; width: number }) {
  return (
    <group position={[at[0], at[1], 0.006]}>
      <mesh><planeGeometry args={[width + 0.04, width * 9 / 16 + 0.04]} /><meshBasicMaterial color={FRAME} /></mesh>
      <mesh position={[0, 0, 0.004]} scale={width} geometry={SHEET}>
        <meshBasicMaterial key={texture ? 'on' : 'off'} map={texture} color={texture ? '#ffffff' : GREY} toneMapped={false} fog={false} />
      </mesh>
    </group>
  )
}

const day = (at: number) => { const d = new Date(at); return `${d.getMonth() + 1}/${d.getDate()}` }
const short = (name: string, most: number) => (name.length > most ? `${name.slice(0, most - 1)}…` : name)

type State = '' | 'busy' | 'done' | 'failed'

/**
 * Where the best pictures hang, for everybody who ever comes: kept by the world, not by the visit.
 * One of them stands large in the middle, the same for all who are here, so that they can talk
 * about it. Below lie the player's own last photographs; pressing one puts it up.
 */
export function PhotoBoard({ rig }: { rig: Rig }) {
  const { baseUrl } = useXRift(), font = `${baseUrl}${FONT_PATH}`, { gl } = useThree()
  const storage = useWorldStorage(), { requestConfirm } = useConfirm(), { localUser } = useUsers(), guest = localUser?.isGuest === true, me = localUser?.id ?? ''
  const [photos, setPhotos] = useState<Photo[] | null>(null), [page, setPage] = useState(0), [state, setState] = useState<State>(''), [shots, setShots] = useState(0)
  const [large, setLarge] = useInstanceState<number | null>('kitelab-photo', null)
  const [whole, setWhole] = useState<{ seq: number; bytes: Uint8Array<ArrayBuffer> } | null>(null)
  const station = useRef<Group>(null)
  const t = useMemo(() => ({ p: new Vector3(), q: new Vector3(), since: Infinity, asking: false, count: -1, near: false }), [])

  /** What has changed on these places of the board. */
  const renew = useCallback(async (slots: readonly number[]) => {
    const found = await Promise.all(slots.map((slot) => fetchSlot(storage, slot)))
    setPhotos((old) => [...(old ?? []).filter((p) => !slots.includes(slotOf(p.seq))), ...found.filter((p) => p !== null)].sort((a, b) => b.seq - a.seq))
  }, [storage])
  const tell = useInstanceEvent<unknown>('kitelab-photos', ({ payload }) => {
    if (t.count < 0 || !Array.isArray(payload) || payload.length > PLACES_ON_BOARD) return
    const slots = payload.filter((s): s is number => Number.isInteger(s) && s >= 0 && s < PLACES_ON_BOARD)
    renew(slots).catch(() => {})
  })
  const ask = useCallback(async () => {
    const count = await fetchCount(storage)
    if (t.count < 0) setPhotos(await fetchPhotos(storage))
    else if (count > t.count) await renew(Array.from({ length: Math.min(PLACES_ON_BOARD, count - t.count) }, (_, i) => slotOf(count - i)))
    t.count = count
  }, [renew, storage, t])

  useFrame(({ camera }, delta) => {
    if (rig.shots !== shots) setShots(rig.shots)
    if (!station.current) return
    t.since += delta
    const away = station.current.getWorldPosition(t.p).sub(camera.getWorldPosition(t.q)), far = away.length()
    const near = far < SEEN && away.dot(camera.getWorldDirection(t.q)) > far * 0.3
    if (!near || t.asking || t.since < ASK_AGAIN) return
    t.since = 0; t.asking = true
    ask().catch((error: unknown) => { console.warn('KiteLab: photo board not read', error) }).finally(() => { t.asking = false })
  })

  const list = photos ?? [], shown = list.find((p) => p.seq === large) ?? list[0] ?? null, pages = Math.max(1, Math.ceil(list.length / PAGE)), now = Math.min(page, pages - 1)
  const seq = shown?.seq ?? -1
  useEffect(() => {
    if (!shown) return undefined
    let gone = false
    fetchWhole(storage, shown).then((bytes) => { if (!gone && bytes) setWhole({ seq: shown.seq, bytes }) }, () => {})
    return () => { gone = true }
    // Only another picture is another picture.
  }, [seq, storage])
  const small = useMemo(() => (shown ? thumbOf(shown) : null), [seq])
  const picture = usePicture(whole?.seq === seq ? whole.bytes : small)

  useEffect(() => {
    if (state !== 'done' && state !== 'failed') return undefined
    const timer = setTimeout(() => setState(''), 5000)
    return () => clearTimeout(timer)
  }, [state])
  const own = list.filter((p) => p.by === me).length
  const post = useCallback((id: string) => {
    const { film } = rig, n = film ? film.taken - 1 - Number(id.slice(-1)) : -1
    if (!film || n < 0 || guest || state === 'busy') return
    setState('busy')
    const run = async () => {
      // Developed at once: another photograph may take its place while the question is up.
      const picture = await developPhoto(gl, film.rolls[n % film.rolls.length]!, film.mapped[n % film.rolls.length]!)
      const message = `この写真を掲示板に張りますか？\nこのワールドに来る人みんなに、名前といっしょに見えます。${own >= EACH ? `\nひとり${EACH}枚までなので、いちばん古い自分の写真がはずれます。` : ''}`
      if (!await requestConfirm({ title: '掲示板に張る', message, confirmLabel: '張る', cancelLabel: 'やめる' })) { setState(''); return }
      const [full, thumb] = await Promise.all([fitPhoto(picture, 1280, LARGEST), fitPhoto(picture, 320, SMALL)])
      const { photo, gone } = await putUp(storage, { id: me, name: localUser?.displayName ?? '' }, full, thumb, Date.now())
      const slots = [photo.seq, ...gone].map(slotOf)
      await renew(slots)
      t.count = Math.max(t.count, photo.seq)
      tell(slots); setLarge(photo.seq); setPage(0); setState('done')
    }
    run().catch((error: unknown) => { console.error('KiteLab: photograph not put up', error); setState('failed') })
  }, [gl, guest, localUser, me, own, renew, requestConfirm, rig, setLarge, state, storage, t, tell])
  const remove = useCallback(() => {
    if (!shown) return
    const run = async () => {
      if (!await requestConfirm({ title: '写真をはずす', message: 'この写真を掲示板からはずしますか？\n元にはもどせません。', confirmLabel: 'はずす', cancelLabel: 'やめる' })) return
      await takeDown(storage, shown.seq, shown.by)
      const slots = [slotOf(shown.seq)]
      await renew(slots); tell(slots)
    }
    run().catch((error: unknown) => { console.error('KiteLab: photograph not taken down', error); setState('failed') })
  }, [renew, requestConfirm, shown, storage, tell])
  const enlarge = useCallback((id: string) => { const p = list[now * PAGE + Number(id.replace('kitelab-photo-', ''))]; if (p) setLarge(p.seq) }, [list, now, setLarge])
  const turn = useCallback((id: string) => setPage((now + (id.endsWith('next') ? 1 : pages - 1)) % pages), [now, pages])

  const text = (value: string, size: number, x: number, y: number, color: string = COLORS.ink, anchorX: 'left' | 'center' | 'right' = 'center') => (
    <Text font={font} fontSize={size} color={color} position={[x, y, 0.012]} anchorX={anchorX} anchorY="middle" textAlign="center" lineHeight={1.4}>{value}</Text>
  )
  const wing = (side: -1 | 1, children: ReactNode) => (
    <group position={[side * 1.86, 0, 0]} rotation={[0, side * -0.42, 0]}>
      <group position={[side * 0.93, 0, 0]}>
        <Panel width={1.8} from={0.84} to={2.98} />
        <Steady>
        {Array.from({ length: ON_WING }, (_, i) => {
          const n = i + (side > 0 ? ON_WING : 0)
          return <Thumb key={n} n={n} photo={list[now * PAGE + n] ?? null} chosen={list[now * PAGE + n]?.seq === seq} at={[i % 2 ? 0.42 : -0.42, 2.66 - Math.floor(i / 2) * 0.575]} onPress={enlarge} />
        })}
        {children}
        </Steady>
      </group>
    </group>
  )
  const note = guest ? 'ログインすると\n写真を張れます' : state === 'busy' ? '張っています…' : state === 'done' ? '張りました！' : state === 'failed' ? '張れませんでした' : shots === 0 ? '凧から写真をとると\nここに並びます' : `押すと張れます\n（ひとり${EACH}枚まで）`
  return (
    <group position={AT} rotation={[0, Math.PI, 0]}>
      <group ref={station} position={[0, 1.8, 0]} />
      <Panel width={3.6} from={0.62} to={3.3} />
      {[-1.84, 1.84].map((x) => <mesh key={x} position={[x, 1.75, -0.05]}><boxGeometry args={[0.13, 3.5, 0.13]} /><Surface color={POST} kind="wood" /></mesh>)}
      {/* A little roof, as over any village notice board. */}
      {[-1, 1].map((side) => <mesh key={side} position={[0, 3.62, side * 0.24 - 0.05]} rotation={[side * 0.5, 0, 0]}><boxGeometry args={[4.3, 0.06, 0.62]} /><Surface color={ROOF} /></mesh>)}
      <mesh position={[0, 3.42, 0.02]}><boxGeometry args={[1.7, 0.27, 0.06]} /><Surface color={COLORS.paper} kind="paper" glow={0.6} /></mesh>
      <Steady z={0.045}>{text('みんなの写真', 0.17, 0, 3.415, COLORS.red)}</Steady>
      <Steady>
      <Picture texture={picture} at={[0, 2.35]} width={BIG} />
      {!shown && text(photos === null ? '写真を読みこんでいます…' : 'まだ写真がありません\n凧にカメラをつけて、最初の1枚をどうぞ', 0.11, 0, 2.35, COLORS.paper)}
      {shown && <Name value={`${short(shown.name || 'だれか', 16)}　${day(shown.at)}`} size={0.085} at={[-BIG / 2, 1.31]} left />}
      {shown && !guest && (shown.by === me ? <Down onPress={remove} /> : <Suspense fallback={null}><OwnersDown me={me} onPress={remove} /></Suspense>)}
      {text('自分がとった写真', 0.07, -1.6, 1.02, COLORS.ink, 'left')}
      {text(note, 0.062, -1.6, 0.85, state === 'failed' ? COLORS.red : GREY, 'left')}
      {Array.from({ length: PRINTS }, (_, i) => {
        const n = shots - 1 - i, roll = rig.film?.rolls[((n % PRINTS) + PRINTS) % PRINTS]
        return (
          <Interactable key={i} id={`kitelab-post-${i}`} onInteract={post} interactionText="この写真を掲示板に張る" enabled={n >= 0 && !guest && state !== 'busy'}>
            {/* XRift marks what can be pressed once, when it first appears: the picture comes later, so there is always this to press. */}
            <mesh position={[0.02 + i * 0.66, 0.9, 0.02]}><planeGeometry args={[0.63, 0.38]} /><meshBasicMaterial visible={false} /></mesh>
            {roll ? <Screen texture={roll.texture} on={n >= 0} at={[0.02 + i * 0.66, 0.9]} width={0.6} /> : <Picture texture={null} at={[0.02 + i * 0.66, 0.9]} width={0.6} />}
          </Interactable>
        )
      })}
      </Steady>
      {wing(-1, text('写真を押すと、まんなかに大きく映ります', 0.062, 0, 0.98, GREY))}
      {wing(1, pages > 1 ? <>
        <BoardButton id="kitelab-photos-back" label="まえ" hint="まえの写真" color={GREEN} at={[-0.55, 0.985]} size={[0.5, 0.14]} onPress={turn} />
        {text(`${now + 1} / ${pages}`, 0.075, 0, 0.985)}
        <BoardButton id="kitelab-photos-next" label="つぎ" hint="つぎの写真" color={GREEN} at={[0.55, 0.985]} size={[0.5, 0.14]} onPress={turn} />
      </> : text('いいのがとれたら、張ってみよう', 0.062, 0, 0.98, GREY))}
    </group>
  )
}

const Down = ({ onPress }: { onPress: () => void }) => <BoardButton id="kitelab-photo-down" label="はずす" hint="この写真をはずす" color={GREY} at={[1.4, 1.31]} size={[0.4, 0.1]} onPress={onPress} />
function OwnersDown({ me, onPress }: { me: string; onPress: () => void }) {
  const { info } = useWorld(WORLD)
  return me !== '' && info?.owner?.id === me ? <Down onPress={onPress} /> : null
}

function Panel({ width, from, to }: { width: number; from: number; to: number }) {
  return <>
    <mesh position={[0, (from + to) / 2, -0.05]}><boxGeometry args={[width, to - from, 0.05]} /><Surface color={WOOD} kind="wood" /></mesh>
    {/* The paper has a front only: from behind it would glitter through the wood. */}
    <mesh position={[0, (from + to) / 2, 0]}><planeGeometry args={[width - 0.1, to - from - 0.1]} /><Surface color={COLORS.paper} kind="paper" glow={0.6} /></mesh>
    {[-1, 1].map((side) => <mesh key={side} position={[side * (width / 2 - 0.12), from / 2, -0.05]}><boxGeometry args={[0.09, from, 0.09]} /><Surface color={POST} kind="wood" /></mesh>)}
  </>
}

/** Names are in whatever letters people have, which our own font may lack. */
function Name({ value, size, at, left = false }: { value: string; size: number; at: [number, number]; left?: boolean }) {
  return <Suspense fallback={null}><Text fontSize={size} color={COLORS.ink} position={[at[0], at[1], 0.012]} anchorX={left ? 'left' : 'center'} anchorY="middle">{value}</Text></Suspense>
}

function Thumb({ n, photo, chosen, at, onPress }: { n: number; photo: Photo | null; chosen: boolean; at: [number, number]; onPress: (id: string) => void }) {
  const bytes = useMemo(() => (photo ? thumbOf(photo) : null), [photo?.seq]), texture = usePicture(bytes)
  if (!photo) return <mesh position={[at[0], at[1], 0.003]}><planeGeometry args={[THUMB, THUMB * 9 / 16]} /><meshBasicMaterial color="#e6dcc3" toneMapped={false} /></mesh>
  return (
    <>
      {chosen && <mesh position={[at[0], at[1], 0.003]}><planeGeometry args={[THUMB + 0.08, THUMB * 9 / 16 + 0.08]} /><meshBasicMaterial color={COLORS.red} toneMapped={false} /></mesh>}
      <Interactable id={`kitelab-photo-${n}`} onInteract={onPress} interactionText="大きく映す"><Picture texture={texture} at={at} width={THUMB} /></Interactable>
      <Name value={short(photo.name || 'だれか', 12)} size={0.05} at={[at[0], at[1] - THUMB * 9 / 32 - 0.055]} />
    </>
  )
}
