import { buildKite, DEFAULT_LINE, type KiteDesign } from '@kitelab/kpe'
import { Text } from '@react-three/drei'
import { useFrame } from '@react-three/fiber'
import { useXRift } from '@xrift/world-components'
import { useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } from 'react'
import { DoubleSide, type Group } from 'three'
import { type Look, LookContext, useLook } from '../graphics'
import { COLORS, FONT_PATH } from '../constants'
import { MOST_FLIGHTS, type Rig } from '../rig'
import { changeDesign, DESIGN_ROWS, DESIGN_SLIDES, KITE_LOOKS, sameDesign, warning } from '../kites'
import { TAIL_NODES, tailsOf, tailWidth, type TailPiece } from '../tails'
import { Bows, tieBows, tailGeometry } from './Kite'
import { KiteModel } from './KiteModel'
import { BoardSlider } from './BoardSlider'
import { BoardButton, BoardRow } from './SignBoard'
import { Surface } from './Surface'

const GREEN = '#4d7f52', GREY = '#59656d'
/** The preview is this much smaller than the kite, so that sizes can be compared. */
const PREVIEW = 0.27
const ORDER = ['shape', 'size', 'color', 'tail', 'style', 'extra', 'train', 'line']
/** Heights of the rows: sliders need a little more room. */
const ROWS = [1.775, 1.668, 1.561, 1.454, 1.347, 1.254, 1.147, 1.04]
interface Props {
  rig: Rig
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

export function KiteWorkshop({ rig, design, number, count, onApply, onAdd, onRemove, onChoose }: Props) {
  const { baseUrl } = useXRift(), { guides } = useLook()
  const font = `${baseUrl}${FONT_PATH}`
  const [draft, setDraft] = useState(design)
  // While a slider moves, the sample follows as fast as it can be built, and the knob does not wait for it.
  const sample = useDeferredValue(draft)
  const [now] = useState(() => ({ draft, camera: design.camera }))
  now.draft = draft
  // Lights come and go with the night by themselves.
  useEffect(() => { setDraft((d) => (d.lights === design.lights ? d : { ...d, lights: design.lights })) }, [design.lights])
  now.camera = design.camera
  const press = useCallback((name: string) => {
    const id = name.replace('kitelab-kite-', '')
    if (id === 'apply') onApply({ ...now.draft, camera: now.camera })
    else if (id === 'add') onAdd({ ...now.draft, camera: 'none' })
    else if (id === 'remove') onRemove()
    else if (id === 'which') onChoose()
    else setDraft((d) => changeDesign(d, id))
  }, [now, onAdd, onApply, onChoose, onRemove])
  // The camera is put on at its own board, and stays on whichever kite is chosen here.
  const look = KITE_LOOKS[draft.shape], caution = warning(draft), current = sameDesign({ ...draft, camera: design.camera }, design)
  const built = useMemo(() => buildKite(draft), [draft])
  const button = (id: string, label: string, hint: string, color: string, at: [number, number], size: [number, number]) => (
    <BoardButton key={id} id={`kitelab-kite-${id}`} label={label} hint={hint} color={color} at={at} size={size} onPress={press} />
  )
  const text = (value: string, size: number, x: number, y: number, color: string = COLORS.ink) => (
    <Text font={font} fontSize={size} color={color} position={[x, y, 0.01]} anchorY="middle">{value}</Text>
  )
  const room = count < MOST_FLIGHTS
  return (
    <group position={[1.5, 0, -1.4]} rotation={[0, -0.47, 0]} scale={0.86}>
      {[-0.8, 0.8].map((x) => (
        <mesh key={x} position={[x, 0.95, -0.08]}>
          <cylinderGeometry args={[0.03, 0.035, 1.9, 8]} />
          <Surface color="#7a5232" kind="wood" />
        </mesh>
      ))}
      <mesh position={[0, 1.3, -0.02]}>
        <boxGeometry args={[1.7, 1.32, 0.04]} />
        <Surface color={COLORS.paper} kind="paper" glow={0.25} />
      </mesh>
      {text('凧をつくる', 0.09, count > 1 ? -0.43 : 0, 1.885, COLORS.red)}
      {count > 1 && <BoardRow id="kitelab-kite-which" label="どの凧" value={`${number}つめ`} at={[0.4, 1.885]} width={0.76} onPress={press} />}

      <mesh position={[-0.43, 1.35, 0.006]}>
        <planeGeometry args={[0.76, 0.92]} />
        <Surface color="#cfe6f3" kind="paper" glow={0.4} />
      </mesh>
      {/* A sample to choose by has to show its colours at any hour. */}
      <LookContext.Provider value={SAMPLE}><Preview key={JSON.stringify(sample)} design={sample} /></LookContext.Provider>
      {text(caution ?? look.note, 0.045, -0.43, 0.85, caution ? COLORS.red : COLORS.ink)}

      {ORDER.map((id, i) => {
        const at: [number, number] = [0.4, ROWS[i]!], slide = DESIGN_SLIDES.find((d) => d.id === id), row = DESIGN_ROWS.find((d) => d.id === id)
        if (slide) return <BoardSlider key={id} rig={rig} id={`kitelab-kite-${id}`} slide={slide} value={draft[slide.key]} at={at} width={0.76} onChange={(v) => setDraft((d) => ({ ...d, [slide.key]: v }))} />
        return row && <BoardRow key={id} id={`kitelab-kite-${id}`} label={row.label} value={row.show(draft)} at={at} width={0.76} onPress={press} />
      })}
      {text(`糸の強さ ${built.lineStrength.toFixed(0)}N　重さ 100mで${(DEFAULT_LINE.density * (built.lineWeight ?? 1) * 1e5).toFixed(0)}g`, 0.034, 0.4, 0.958, GREY)}
      {button('apply', current ? 'いま揚げている凧' : 'この凧にする', 'この凧に替える', current ? GREEN : COLORS.red, [0.4, 0.82], [0.76, 0.14])}
      {room && button('add', 'もう1つ出す', 'もう1つ出す（3つまで）', COLORS.navy, count > 1 ? [-0.24, 0.735] : [-0.43, 0.735], [count > 1 ? 0.38 : 0.76, 0.13])}
      {count > 1 && button('remove', '片づける', '片づける', GREY, room ? [-0.63, 0.735] : [-0.43, 0.735], [0.36, 0.13])}
      {guides && text('置いたリールは、ほかの人も使えます', 0.034, 0.4, 0.69, GREY)}
    </group>
  )
}

function Preview({ design }: { design: KiteDesign }) {
  const sway = useRef<Group>(null)
  const tails = useMemo(() => tailsOf(design), [design])
  useFrame(({ clock }) => {
    const t = clock.elapsedTime
    sway.current?.rotation.set(-0.12 + 0.05 * Math.sin(t * 1.3), 0.45 * Math.sin(t * 0.6), 0.07 * Math.sin(t * 1.1))
  })
  return (
    <group position={[-0.43, 1.53, 0.16]} scale={PREVIEW}>
      <group ref={sway}>
        <KiteModel design={design} strings={false} />
        {tails.map((tail, i) => <PreviewTail key={i} tail={tail} />)}
      </group>
      {/* The rest of a train, off to the side. */}
        {Array.from({ length: design.train }, (_, i) => (
          <group key={i} position={[-1.08, 0.85 - i * 0.56, -0.35]} scale={0.24 / design.size}><KiteModel design={design} strings={false} />{tails.map((tail, k) => <PreviewTail key={k} tail={tail} />)}</group>
        ))}
    </group>
  )
}

/** The tail swung to and fro in the little room there is, its loops tighter the longer it is. */
function PreviewTail({ tail }: { tail: TailPiece }) {
  const bows = useRef<Group>(null)
  const { geometry, attribute } = useMemo(() => tailGeometry(tail.colors), [tail])
  useEffect(() => () => geometry.dispose(), [geometry])
  useFrame(({ clock }) => {
    const [x, y, z] = tail.at
    // Down to the lower edge of the picture at most.
    const room = 1.95 + y, drop = Math.min(tail.length * 0.9, Math.max(0.3, room)), loops = Math.sqrt(Math.max(0, tail.length ** 2 - drop ** 2))
    for (let i = 0; i < TAIL_NODES; i += 1) {
      const s = i / (TAIL_NODES - 1), wave = s * 11 - clock.elapsedTime * 2.4, wide = Math.min(0.55, 0.09 + loops * 0.09) * Math.min(1, s * 3)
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
