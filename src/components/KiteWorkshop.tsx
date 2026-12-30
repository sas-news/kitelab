import { buildKite, DEFAULT_LINE, LONGEST_WORD, TRAIN_RANGE, type KiteDesign } from '@kitelab/kpe'
import { Text } from '@react-three/drei'
import { useFrame } from '@react-three/fiber'
import { TextInput, useXRift } from '@xrift/world-components'
import { Suspense, useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } from 'react'
import { DoubleSide, type Group } from 'three'
import { type Look, LookContext, useLook } from '../graphics'
import { canUse, isNew, type Keeper, type Reward } from '../deeds'
import { BRUSH_PATH, COLORS, FONT_PATH } from '../constants'
import { WORKSHOP } from '../lobby'
import { canAdd, type Rig } from '../rig'
import { oldest } from '../together'
import { changeDesign, DESIGN_ROWS, DESIGN_SLIDES, GOLDEN, KITE_LOOKS, sameDesign, warning } from '../kites'
import { TAIL_NODES, tailsOf, tailWidth, type TailPiece } from '../tails'
import { DragonSample } from './Dragon'
import { Bows, tieBows, tailGeometry } from './Kite'
import { KiteModel } from './KiteModel'
import { BoardSlider } from './BoardSlider'
import { BoardButton, BoardRow, Dot } from './SignBoard'
import { Steady } from './Steady'
import { Surface } from './Surface'

const GREEN = '#4d7f52', GREY = '#59656d'
/** The preview is this much smaller than the kite, so that sizes can be compared. */
const PREVIEW = 0.27
const ORDER = ['shape', 'size', 'color', 'word', 'tail', 'style', 'extra', 'train', 'gap', 'camera', 'line']
/** Heights of the rows, from the lowest up: sliders need a little more room. */
const ROWS = ORDER.map((_, i) => ORDER.slice(i + 1).reduce((y, id, k) => y + (tall(id) + tall(ORDER[i + k]!)) / 2, 1.04))
const TOP = ROWS[0]! + 0.11
function tall(id: string): number { return DESIGN_SLIDES.some((d) => d.id === id) ? 0.121 : 0.093 }
interface Props {
  rig: Rig
  keeper: Keeper
  design: KiteDesign
  /** Which of how many kites this is about. */
  number: number
  count: number
  onApply: (design: KiteDesign) => void
  onAdd: (design: KiteDesign) => void
  onRemove: () => void
  onChoose: () => void
}

/** Put a kite together on the board, look at it, and swap it for the one on the line, or set out one more. */
const SAMPLE: Look = { graphics: 'normal', hour: 'noon', guides: true }

export function KiteWorkshop({ rig, keeper, design, number, count, onApply, onAdd, onRemove, onChoose }: Props) {
  const { baseUrl } = useXRift(), { guides } = useLook()
  const font = `${baseUrl}${FONT_PATH}`
  const [draft, setDraft] = useState(design)
  // While a slider moves, the sample follows as fast as it can be built, and the knob does not wait for it.
  const sample = useDeferredValue(draft)
  const [now] = useState(() => ({ draft }))
  now.draft = draft
  // Lights come and go with the night by themselves.
  useEffect(() => { setDraft((d) => (d.lights === design.lights ? d : { ...d, lights: design.lights })) }, [design.lights])
  useEffect(() => { setDraft((d) => (d.paint === design.paint ? d : { ...d, paint: design.paint })) }, [design.paint])
  const write = useCallback((value: string) => setDraft((d) => withWord(d, value)), [])
  useEffect(() => { setDraft((d) => (d.camera === design.camera ? d : { ...d, camera: design.camera })) }, [design.camera])
  const press = useCallback((name: string) => {
    const id = name.replace('kitelab-kite-', '')
    if (id === 'apply') onApply(now.draft)
    else if (id === 'add') onAdd(now.draft)
    else if (id === 'remove') onRemove()
    else if (id === 'which') onChoose()
    else if (id === 'unword') write('')
    else setDraft((d) => changeDesign(d, id, (what) => canUse(rig, what)))
  }, [rig, now, onAdd, onApply, onChoose, onRemove, write])
  const look = KITE_LOOKS[draft.shape], caution = warning(draft), current = sameDesign(draft, design), hung = current ? 'いま揚げている凧' : sameDesign({ ...draft, camera: design.camera }, design) ? (draft.camera === 'none' ? 'カメラをはずす' : 'カメラをつける') : 'この凧にする'
  const built = useMemo(() => buildKite(draft), [draft])
  const button = (id: string, label: string, hint: string, color: string, at: [number, number], size: [number, number]) => (
    <BoardButton key={id} id={`kitelab-kite-${id}`} label={label} hint={hint} color={color} at={at} size={size} onPress={press} />
  )
  const text = (value: string, size: number, x: number, y: number, color: string = COLORS.ink) => (
    <Text font={font} fontSize={size} color={color} position={[x, y, 0.01]} anchorY="middle">{value}</Text>
  )
  // What the others do with the player's kites changes what can be done here.
  const [room, setRoom] = useState(() => roomFor(rig)), wait = useRef(0)
  useFrame((_, delta) => {
    if ((wait.current -= delta) > 0) return
    wait.current = 0.4
    const next = roomFor(rig)
    if (next !== room) setRoom(next)
  })
  // Whatever has been earned is pointed out until it has been tried.
  const tried = ([[draft.shape, draft.shape === 'giant' || draft.shape === 'dragon'], ['gold', draft.color === GOLDEN && !draft.paint], ['word', draft.word !== '']] as const).flatMap(([id, on]) => (on && isNew(rig, keeper.save, id as Reward) ? [id] : [])).join()
  useEffect(() => { if (tried) { keeper.change({ seen: [...keeper.save.seen, ...tried.split(',')] }); rig.refresh() } }, [keeper, rig, tried])
  const news = (id: string) => (id === 'shape' ? ['giant', 'dragon'] as const : id === 'color' ? ['gold'] as const : id === 'word' ? ['word'] as const : []).some((r) => isNew(rig, keeper.save, r))
  return (
    <group position={WORKSHOP.at} rotation={[0, WORKSHOP.turn, 0]} scale={WORKSHOP.size}>
      {[-0.8, 0.8].map((x) => (
        <mesh key={x} position={[x, TOP / 2, -0.08]}>
          <cylinderGeometry args={[0.03, 0.035, TOP, 8]} />
          <Surface color="#7a5232" kind="wood" />
        </mesh>
      ))}
      <mesh position={[0, (TOP + 0.71) / 2, -0.02]}>
        <boxGeometry args={[1.7, TOP - 0.57, 0.04]} />
        <Surface color={COLORS.paper} kind="paper" glow={0.25} />
      </mesh>
      <Steady>
      {text('凧をつくる', 0.09, count > 1 ? -0.43 : 0, TOP, COLORS.red)}
      {count > 1 && <BoardRow id="kitelab-kite-which" label="どの凧" value={`${number}つめ`} at={[0.4, TOP]} width={0.76} onPress={press} />}

      <mesh position={[-0.43, (TOP + 0.83) / 2, 0.006]}>
        <planeGeometry args={[0.76, TOP - 0.96]} />
        <Surface color="#cfe6f3" kind="paper" glow={0.4} />
      </mesh>
      {text(caution ?? look.note, 0.045, -0.43, 0.85, caution ? COLORS.red : COLORS.ink)}

      {ORDER.map((id, i) => {
        const at: [number, number] = [0.4, ROWS[i]!]
        // Letters on a kite somebody has passed on can always be taken off, also by who cannot write any yet.
        if (id === 'word' && draft.word !== '' && !canUse(rig, 'word')) return <BoardRow key={id} id="kitelab-kite-unword" label="文字（押すと消す）" value={draft.word} at={at} width={0.76} onPress={press} plainFont />
        if (id === 'word') return <WordRow key={id} word={draft.word} at={at} locked={!canUse(rig, 'word')} fresh={news('word')} train={!isSingle(draft)} onWrite={write} />
        // Neither goes up in a row with others.
        if (isSingle(draft) && (id === 'train' || id === 'gap')) return id === 'gap' ? null : <group key={id}>{text(`${look.label}は1つだけで揚げます`, 0.036, at[0], at[1], GREY)}</group>
        const slide = DESIGN_SLIDES.find((d) => d.id === id), row = DESIGN_ROWS.find((d) => d.id === id)
        if (slide) return <BoardSlider key={id} rig={rig} id={`kitelab-kite-${id}`} slide={slide} value={draft[slide.key]} at={at} width={0.76} onChange={(v) => setDraft((d) => ({ ...d, [slide.key]: v }))} />
        return row && <BoardRow key={id} id={`kitelab-kite-${id}`} label={row.label} value={row.show(draft)} at={at} width={0.76} onPress={press} fresh={news(id)} />
      })}
      {text(`糸の強さ ${built.lineStrength.toFixed(0)}N　重さ 100mで${(DEFAULT_LINE.density * (built.lineWeight ?? 1) * 1e5).toFixed(0)}g`, 0.034, 0.4, 0.958, GREY)}
      {button('apply', hung, 'この凧に替える', current ? GREEN : COLORS.red, [0.4, 0.82], [0.76, 0.14])}
      {/* Always there, both of them, and saying what they will do. */}
      {button('add', ADD[room][0], ADD[room][1], room === 'none' ? GREY : COLORS.navy, [-0.24, 0.735], [0.38, 0.13])}
      {button('remove', '片づける', count > 1 ? 'この凧を片づける' : '片づけて、新しい凧から始める', GREY, [-0.63, 0.735], [0.36, 0.13])}
      {guides && text('置いたリールは、ほかの人も使えます', 0.034, 0.4, 0.69, GREY)}
      </Steady>
      {/* A sample to choose by has to show its colours at any hour. */}
      <LookContext.Provider value={SAMPLE}><Preview key={JSON.stringify(sample)} design={sample} /></LookContext.Provider>
    </group>
  )
}

const ADD = {
  free: ['もう1つ出す', 'もう1つ出す（1人3つまで）'], full: ['1つ入れかえ', '3つ出ています。古い凧を片づけて出す'], none: ['3つ使用中', '3つとも、だれかが手に持っています'],
} as const
const roomFor = (rig: Rig): keyof typeof ADD => (canAdd(rig) ? 'free' : oldest(rig) ? 'full' : 'none')

/** Too large, or too long, to have others below. */
const isSingle = (d: KiteDesign) => d.shape === 'giant' || d.shape === 'dragon'
/** A letter to each kite, so there have to be as many. */
function withWord(d: KiteDesign, value: string): KiteDesign {
  const letters = [...value.normalize('NFC').trim()].slice(0, isSingle(d) ? 1 : LONGEST_WORD), word = letters.join('')
  return { ...d, word, train: isSingle(d) || letters.length < 2 ? d.train : Math.min(TRAIN_RANGE[1], letters.length - 1) }
}

function WordRow({ word, at, locked, fresh, train, onWrite }: { word: string; at: [number, number]; locked: boolean; fresh: boolean; train: boolean; onWrite: (value: string) => void }) {
  const { baseUrl } = useXRift(), style = { font: `${baseUrl}${FONT_PATH}`, anchorY: 'middle' as const }
  return (
    <group position={[at[0], at[1], 0.004]}>
      <TextInput id="kitelab-kite-word" value={word} placeholder="凧に書く文字" maxLength={LONGEST_WORD} onSubmit={onWrite} disabled={locked} interactionText={locked ? 'まだ使えません' : train ? '1つに1文字、6文字まで' : '1文字書く'}>
        <mesh><boxGeometry args={[0.76, 0.088, 0.016]} /><Surface color={locked ? '#ddd8ca' : '#ebe3cd'} kind="paper" glow={0.25} /></mesh>
      </TextInput>
      <Text {...style} fontSize={0.038} color={GREY} position={[-0.35, 0, 0.012]} anchorX="left">{locked ? '？？？' : '文字'}</Text>
      <Suspense fallback={null}><Text {...style} font={word && !locked ? `${baseUrl}${BRUSH_PATH}` : style.font} fontSize={locked ? 0.032 : 0.048} color={locked ? GREY : COLORS.navy} position={[0.305, 0, 0.012]} anchorX="right">{locked ? '' : word || 'なし'}</Text></Suspense>
      {!locked && <Text {...style} fontSize={0.05} color={GREY} position={[0.345, 0, 0.012]} anchorX="center">›</Text>}
      {fresh && <Dot at={[0.38, 0.042]} />}
    </group>
  )
}

function Preview({ design }: { design: KiteDesign }) {
  const sway = useRef<Group>(null)
  const tails = useMemo(() => tailsOf(design), [design])
  // A large one is shown larger, but not by so much: there has to be room for its tail.
  const scale = PREVIEW * (design.shape === 'giant' ? 0.21 : design.shape === 'dragon' ? 0.75 : 1) / Math.sqrt(Math.max(1, design.size))
  useFrame(({ clock }) => {
    const t = clock.elapsedTime
    sway.current?.rotation.set(-0.12 + 0.05 * Math.sin(t * 1.3), 0.45 * Math.sin(t * 0.6), 0.07 * Math.sin(t * 1.1))
  })
  return (
    <group position={[-0.43, 1.62, 0.16]} scale={scale}>
      <group ref={sway}>
        <KiteModel design={design} strings={false} />
        {design.shape === 'dragon' && design.tail > 0 && <DragonSample design={design} />}
        {tails.map((tail, i) => <PreviewTail key={i} tail={tail} unit={PREVIEW / scale} />)}
      </group>
      {/* The rest of a train, off to the side. */}
        {Array.from({ length: design.train }, (_, i) => (
          <group key={i} position={[-1.08, 0.85 - i * 0.56, -0.35]} scale={0.24 / design.size}><KiteModel design={design} strings={false} nth={i + 1} />{tails.map((tail, k) => <PreviewTail key={k} tail={tail} unit={PREVIEW / scale} />)}</group>
        ))}
    </group>
  )
}

/** The tail swung to and fro in the little room there is, its loops tighter the longer it is. */
function PreviewTail({ tail, unit }: { tail: TailPiece; /** Metres of the kite to one of a kite of the usual size. */ unit: number }) {
  const bows = useRef<Group>(null)
  const { geometry, attribute } = useMemo(() => tailGeometry(tail.colors), [tail])
  useEffect(() => () => geometry.dispose(), [geometry])
  useFrame(({ clock }) => {
    const [x, y, z] = tail.at
    // Down to the lower edge of the picture at most.
    const room = 2.2 * unit + y, drop = Math.min(tail.length * 0.9, Math.max(0.3 * unit, room)), loops = Math.sqrt(Math.max(0, tail.length ** 2 - drop ** 2))
    for (let i = 0; i < TAIL_NODES; i += 1) {
      const s = i / (TAIL_NODES - 1), wave = s * 11 - clock.elapsedTime * 2.4, wide = Math.min(0.55 * unit, 0.09 * unit + loops * 0.09) * Math.min(1, s * 3)
      const cx = x + Math.sin(wave) * wide, cy = y - drop * s, cz = z + Math.cos(wave) * wide * 0.4
      const half = tail.width / 2 * tailWidth(tail.style, s)
      attribute.setXYZ(i * 2, cx - half, cy, cz)
      attribute.setXYZ(i * 2 + 1, cx + half, cy, cz)
    }
    attribute.needsUpdate = true
    if (bows.current) tieBows(bows.current, attribute)
  })
  return (
    <>
      <mesh geometry={geometry} frustumCulled={false}><meshBasicMaterial vertexColors side={DoubleSide} toneMapped={false} /></mesh>
      {tail.style === 'bows' && <Bows ref={bows} tail={tail} />}
    </>
  )
}
