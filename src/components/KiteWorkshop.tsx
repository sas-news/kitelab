import { buildKite, type KiteDesign } from '@kitelab/kpe'
import { Text } from '@react-three/drei'
import { useFrame } from '@react-three/fiber'
import { useXRift } from '@xrift/world-components'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { DoubleSide, type Group } from 'three'
import { COLORS, FONT_PATH } from '../constants'
import { changeDesign, KITE_LOOKS, PAINTS, sameDesign, TAIL_LABELS, warning } from '../kites'
import { Bows, TAIL_NODES, tieBows, tailGeometry, tailsOf, tailWidth, type TailPiece } from './Kite'
import { KiteModel } from './KiteModel'
import { BoardButton } from './SignBoard'
import { Surface } from './Surface'

const GREEN = '#4d7f52', GREY = '#59656d', ORANGE = '#c8642a'
/** The preview is this much smaller than the kite, so that sizes can be compared. */
const PREVIEW = 0.27
/** Put a kite together on the board, look at it, and swap it for the one on the line. */
export function KiteWorkshop({ design, onApply }: { design: KiteDesign; onApply: (design: KiteDesign) => void }) {
  const { baseUrl } = useXRift()
  const font = `${baseUrl}${FONT_PATH}`
  const [draft, setDraft] = useState(design)
  const [device] = useState(() => ({ draft, camera: design.camera }))
  device.draft = draft
  device.camera = design.camera
  const press = useCallback((name: string) => {
    const id = name.replace('kitelab-kite-', '')
    if (id === 'apply') onApply({ ...device.draft, camera: device.camera })
    else setDraft((d) => changeDesign(d, id))
  }, [device, onApply])
  // The camera is put on at its own board, and stays on whichever kite is chosen here.
  const look = KITE_LOOKS[draft.shape], caution = warning(draft), current = sameDesign({ ...draft, camera: design.camera }, design)
  const pull = useMemo(() => buildKite(draft).lineStrength, [draft])
  const button = (id: string, label: string, hint: string, color: string, at: [number, number], size: [number, number]) => (
    <BoardButton key={id} id={`kitelab-kite-${id}`} label={label} hint={hint} color={color} at={at} size={size} onPress={press} />
  )
  const text = (value: string, size: number, x: number, y: number, color: string = COLORS.ink) => (
    <Text font={font} fontSize={size} color={color} position={[x, y, 0.01]} anchorY="middle">{value}</Text>
  )
  const rows = [
    ['shape', '形', look.label], ['size', '大きさ', `${Math.round(draft.size * 100)}%`],
    ['tail', 'しっぽ', draft.tail > 0 ? `${draft.tail.toFixed(1)}m` : 'なし'],
    ['style', 'しっぽの形', TAIL_LABELS[draft.tailStyle]], ['color', '色', PAINTS[draft.color]!.label],
    ['train', '連凧', draft.train > 0 ? `${draft.train + 1}連` : '1つだけ'],
  ] as const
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
      {text('凧をつくる', 0.09, 0, 1.885, COLORS.red)}

      <mesh position={[-0.43, 1.35, 0.006]}>
        <planeGeometry args={[0.76, 0.92]} />
        <meshBasicMaterial color="#cfe6f3" />
      </mesh>
      <Preview key={JSON.stringify(draft)} design={draft} />
      {text(caution ?? look.note, 0.045, -0.43, 0.85, caution ? COLORS.red : COLORS.ink)}

      {rows.map(([id, name, value], i) => {
        const y = 1.775 - i * 0.123
        return (
          <group key={id}>
            {text(name, 0.034, 0.4, y + 0.04, GREY)}
            {text(value, 0.054, 0.4, y - 0.016, COLORS.navy)}
            {button(`${id}.down`, ['size', 'tail', 'train'].includes(id) ? '－' : '＜', `${name}：前へ`, COLORS.navy, [0.08, y], [0.12, 0.108])}
            {button(`${id}.up`, ['size', 'tail', 'train'].includes(id) ? '＋' : '＞', `${name}：次へ`, COLORS.navy, [0.72, y], [0.12, 0.108])}
          </group>
        )
      })}
      {button('hummer', `うなり：${draft.hummer ? 'あり' : 'なし'}`, '風で鳴る弓をつける／はずす', draft.hummer ? ORANGE : GREY, [0.2, 1.045], [0.37, 0.11])}
      {button('lights', `あかり：${draft.lights ? 'あり' : 'なし'}`, '光る玉をつける／はずす', draft.lights ? ORANGE : GREY, [0.6, 1.045], [0.37, 0.11])}
      {text(`糸の強さの目安 ${pull.toFixed(0)}N`, 0.038, 0.4, 0.945, GREY)}
      {button('usual', 'もとにもどす', 'この形のふつうの凧にもどす', GREY, [-0.43, 0.735], [0.76, 0.13])}
      {button('apply', current ? 'いま揚げている凧' : 'この凧にする', '糸の先の凧をこれに替える', current ? GREEN : COLORS.red, [0.4, 0.735], [0.76, 0.13])}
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
          <group key={i} position={[-1.08, 0.85 - i * 0.56, -0.35]} scale={0.24 / design.size}><KiteModel design={{ ...design, hummer: false, lights: false }} strings={false} /></group>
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
      const half = tail.width / 2 * tailWidth(tail.style, i)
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
