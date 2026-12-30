import { Text } from '@react-three/drei'
import { useFrame } from '@react-three/fiber'
import { Interactable, useUsers, useXRift } from '@xrift/world-components'
import { Suspense, useCallback, useRef, useState } from 'react'
import { COLORS, FONT_PATH, SKY_LEVELS, WIND_LEVELS } from '../constants'
import { HOUR_ORDER, HOURS, type Look } from '../graphics'
import { CONTROL_WORDS, detectFlatDevice, type Device } from '../platform/device'
import { SIGN } from '../lobby'
import { recall, setGoal, setSky, windLevel, type Rig } from '../rig'
import { resetOwn, resetShared, SLIDES, SWITCHES } from '../settings'
import { BoardSlider } from './BoardSlider'
import { Steady } from './Steady'
import { Surface } from './Surface'
import { POINT_OUT } from './Whereabouts'

const PURPLE = '#8a3b7a', GREEN = '#4d7f52', GREY = '#59656d', PALE = '#ebe3cd'

interface ButtonProps {
  id: string
  label: string
  hint: string
  color: string
  at: [number, number]
  size: [number, number]
  onPress: (id: string) => void
  ink?: string
  /** For names of people, which our own font has not all the characters for. */
  plainFont?: boolean
  /** No larger letters than these. */
  most?: number
}

export function BoardButton({ id, label, hint, color, at, size, onPress, ink = '#ffffff', plainFont = false, most = 0.058 }: ButtonProps) {
  const { baseUrl } = useXRift()
  return (
    <group position={[at[0], at[1], 0.02]}>
      <Interactable id={id} onInteract={onPress} interactionText={hint}>
        <mesh>
          <boxGeometry args={[size[0], size[1], 0.04]} />
          <Surface color={color} glow={0.3} />
        </mesh>
      </Interactable>
      <Suspense fallback={null}><Text font={plainFont ? undefined : `${baseUrl}${FONT_PATH}`} fontSize={Math.min(most, size[1] * 0.6)} color={ink} position={[0, 0, 0.025]} anchorY="middle">{label}</Text></Suspense>
    </group>
  )
}

/** One line of a list, quiet until looked at: what it is about, what is chosen, and that there is more. */
export function BoardRow({ id, label, value, at, width, onPress, plainFont = false, fresh = false }: {
  id: string; label: string; value: string; at: [number, number]; width: number; onPress: (id: string) => void
  /** For names of people, which our own font has not all the characters for. */
  plainFont?: boolean
  /** There is something new to choose. */
  fresh?: boolean
}) {
  const { baseUrl } = useXRift()
  const style = { font: `${baseUrl}${FONT_PATH}`, anchorY: 'middle' as const }
  return (
    <group position={[at[0], at[1], 0.004]}>
      <Interactable id={id} onInteract={onPress} interactionText={`${label}を変える`}>
        <mesh><boxGeometry args={[width, 0.088, 0.016]} /><Surface color={PALE} kind="paper" glow={0.25} /></mesh>
      </Interactable>
      <Text {...style} fontSize={0.038} color={GREY} position={[-width / 2 + 0.03, 0, 0.012]} anchorX="left">{label}</Text>
      <Suspense fallback={null}>
        <Text {...style} font={plainFont ? undefined : style.font} fontSize={0.048} color={COLORS.navy} position={[width / 2 - 0.075, 0, 0.012]} anchorX="right">
          {plainFont && value.length > 10 ? `${value.slice(0, 9)}…` : value}
        </Text>
      </Suspense>
      <Text {...style} fontSize={0.05} color={GREY} position={[width / 2 - 0.035, 0, 0.012]} anchorX="center">›</Text>
      {fresh && <Dot at={[width / 2, 0.042]} />}
    </group>
  )
}
/** On the corner of what has something new in it. */
export function Dot({ at }: { at: readonly [number, number] }) {
  return <mesh position={[at[0], at[1], 0.016]}><circleGeometry args={[0.017, 20]} /><meshBasicMaterial color={COLORS.red} toneMapped={false} /></mesh>
}

/**
 * How to play, in the words of the device in use, and the few things everybody needs.
 * A second page holds every number behind the skies.
 */
export function SignBoard({ rig, look, onLook }: { rig: Rig; look: Look; onLook: (look: Look) => void }) {
  const { baseUrl } = useXRift()
  const font = `${baseUrl}${FONT_PATH}`
  const [device, setDevice] = useState<Device>(detectFlatDevice)
  const company = useUsers().remoteUsers.length > 0
  const [page, setPage] = useState<'main' | 'settings'>('main')
  // The rig is plain mutable state; redraw the board after every press.
  const [, setPresses] = useState(0)
  const revision = useRef(0)
  const seen = useRef(device)
  const words = CONTROL_WORDS[device]

  useFrame(() => {
    const now: Device = rig.inVR ? 'vr' : detectFlatDevice()
    if (now !== seen.current) { seen.current = now; setDevice(now) }
    if (rig.revision !== revision.current) { revision.current = rig.revision; setPresses((n) => n + 1) }
  })

  const press = useCallback((name: string) => {
    const id = name.replace('kitelab-', '')
    const next = <T,>(list: readonly T[], i: number) => list[(i + 1) % list.length]!
    if (id === 'sky') setSky(rig, rig.custom ? rig.sky : next(SKY_LEVELS, SKY_LEVELS.findIndex((s) => s.id === rig.sky)).id)
    else if (id.startsWith('wind')) setGoal(rig, 'speed', WIND_LEVELS[Number(id.slice(4))]!.speed)
    else if (id === 'launch') rig.chosen.session.relaunch()
    else if (id === 'graphics') onLook({ ...look, graphics: look.graphics === 'real' ? 'normal' : 'real' })
    else if (id === 'hour') onLook({ ...look, hour: next(HOUR_ORDER, HOUR_ORDER.indexOf(look.hour)) })
    else if (id === 'guides') onLook({ ...look, guides: !look.guides })
    else if (id === 'page') setPage((p) => (p === 'main' ? 'settings' : 'main'))
    else if (id === 'recall') recall(rig)
    else if (id === 'where') rig.pointing = POINT_OUT
    else if (id === 'reset') { resetShared(rig); onLook({ ...look, hour: 'noon' }) }
    else if (id === 'reset-own') { resetOwn(rig); onLook({ ...look, guides: true }) }
    else SWITCHES.find((s) => s.id === id)?.flip(rig)
    setPresses((n) => n + 1)
  }, [look, onLook, rig])

  const sky = SKY_LEVELS.find((s) => s.id === rig.sky)!
  const slide = (s: typeof SLIDES[number], id: string, at: [number, number], width: number) => (
    <BoardSlider key={id} rig={rig} id={`kitelab-${id}`} slide={s} value={s.get(rig)} at={at} width={width} onChange={(v, done) => { s.set(rig, v); if (done) setPresses((n) => n + 1) }} />
  )
  const button = (id: string, label: string, hint: string, color: string, at: [number, number], size: [number, number], ink?: string) => (
    <BoardButton key={id} id={`kitelab-${id}`} label={label} hint={hint} color={color} at={at} size={size} onPress={press} ink={ink} />
  )
  /** Side by side, each to be pressed at once, and the usual one in the middle. */
  const winds = (x: number, y: number, width: number, tall: number) => {
    const wide = (width - 0.05) / WIND_LEVELS.length, now = windLevel(rig)
    return (
      <group>
        <Text font={font} fontSize={0.038} color={GREY} position={[x - width / 2 + 0.024, y, 0.01]} anchorY="middle">風</Text>
        {WIND_LEVELS.map(({ label }, i) => <BoardButton key={label} id={`kitelab-wind${i}`} label={label} hint={`風を「${label}」に`} color={i === now ? COLORS.navy : PALE} ink={i === now ? '#ffffff' : COLORS.ink} at={[x - width / 2 + 0.05 + wide * (i + 0.5), y]} size={[wide - 0.006, tall]} most={0.036} onPress={press} />)}
      </group>
    )
  }
  return (
    <group position={SIGN.at} rotation={[0, SIGN.turn, 0]} scale={SIGN.size}>
      {[-0.72, 0.72].map((x) => (
        <mesh key={x} position={[x, 0.85, -0.08]}>
          <cylinderGeometry args={[0.03, 0.035, 1.7, 8]} />
          <Surface color="#7a5232" kind="wood" />
        </mesh>
      ))}
      <mesh position={[0, page === 'main' ? 1.3 : 1.255, -0.02]}>
        <boxGeometry args={[1.7, page === 'main' ? 1.32 : 1.41, 0.04]} />
        <Surface color={COLORS.paper} kind="paper" glow={0.25} />
      </mesh>
      {page === 'main' ? (
        <Steady key="main">
          <Text font={font} fontSize={0.12} color={COLORS.red} position={[0, 1.85, 0.01]} anchorY="middle">凧をあげよう</Text>
          {([
            [`${words.grab}`, 'リールを持つ／離す'],
            [`${words.use}をちょん押し`, '凧を放す、糸を出す／止める'],
            [`${words.use}を長押し`, '糸を巻く'],
          ] as const).map(([how, what], i) => (
            <group key={what} position={[0, 1.69 - i * 0.135, 0.01]}>
              <Text font={font} fontSize={0.062} color={COLORS.ink} position={[-0.78, 0, 0]} anchorX="left" anchorY="middle">{`${i + 1}. ${how}`}</Text>
              <Text font={font} fontSize={0.056} color={COLORS.navy} position={[0.78, -0.002, 0]} anchorX="right" anchorY="middle">{what}</Text>
            </group>
          ))}
          <Text font={font} fontSize={0.05} color={PURPLE} position={[0, 1.29, 0.01]} anchorY="middle">
            {rig.custom ? '自分で調整した空' : sky.note}
          </Text>
          {button('sky', `空：${rig.custom ? 'カスタム' : sky.label}`, rig.custom ? '空をリセット' : 'むずかしさを変える', PURPLE, [-0.56, 1.18], [0.52, 0.13])}
          {button('hour', `時刻：${HOURS[look.hour].label}`, '時刻を変える', COLORS.navy, [-0.07, 1.18], [0.42, 0.13])}
          {winds(0.49, 1.18, 0.66, 0.13)}
          {button('launch', '凧を揚げなおす', '揚げなおす', COLORS.red, [-0.55, 1.01], [0.54, 0.13])}
          {button('recall', '道具をリセット', 'リール、双眼鏡、送信機を元の場所へ', GREEN, [0.02, 1.01], [0.52, 0.13])}
          {button('page', 'くわしい設定', 'くわしい設定をひらく', GREY, [0.56, 1.01], [0.52, 0.13])}
          {company && button('where', 'みんなの場所', 'ほかの人の場所を10秒だけ出す', COLORS.navy, [0, 0.872], [0.8, 0.1])}
          {look.guides && !company && <Text font={font} fontSize={0.046} color={COLORS.ink} position={[0, 0.87, 0.01]} anchorY="middle">足もとを見ると、もどるボタン</Text>}
          {look.guides && <Text font={font} fontSize={0.036} lineHeight={1.4} textAlign="center" color={GREY} position={[0, company ? 0.732 : 0.755, 0.01]} anchorY="middle">
            {`${company ? '足もとを見ると、もどる・人のところへ\n' : ''}糸も凧も手で持てます。空と時刻と風は全員同じです\nこうした説明は「くわしい設定」で消せます`}
          </Text>}
        </Steady>
      ) : (
        <Steady key="settings">
          <Text font={font} fontSize={0.066} color={COLORS.red} position={[0, 1.905, 0.01]} anchorY="middle">くわしい設定</Text>
          {/* On the left what everybody shares, on the right what is the player's own. */}
          {([[-0.42, 'みんなで同じ', PURPLE], [0.42, '自分だけ', GREEN]] as const).map(([x, label, color]) => (
            <group key={label} position={[x, 1.815, 0.004]}>
              <mesh><boxGeometry args={[0.8, 0.075, 0.012]} /><Surface color={color} kind="paper" glow={0.3} /></mesh>
              <Text font={font} fontSize={0.05} color="#ffffff" position={[0, 0, 0.01]} anchorY="middle">{label}</Text>
            </group>
          ))}
          {winds(-0.42, 1.712, 0.8, 0.1)}
          {SLIDES.filter((s) => s.shared).map((s, i) => slide(s, s.id, [-0.42, 1.59 - i * 0.122], 0.8))}
          {button('reset', 'リセット', 'みんなの空、風、時刻を初期値に', PURPLE, [-0.42, 0.62], [0.8, 0.088])}
          {SLIDES.filter((s) => !s.shared).map((s, i) => slide(s, s.id, [0.42, 1.712 - i * 0.122], 0.8))}
          {[
            ...SWITCHES.map((s) => [s.id, s.label, s.show(rig)] as const),
            ['graphics', '画質', look.graphics === 'real' ? 'きれい' : 'かるい'] as const, ['guides', '操作の説明', look.guides ? '出す' : '出さない'] as const,
          ].map(([id, label, value], i) => <BoardRow key={id} id={`kitelab-${id}`} label={label} value={value} at={[0.42, 1.47 - i * 0.093]} width={0.8} onPress={press} />)}
          {button('reset-own', 'リセット', '自分の設定を初期値に', GREEN, [0.215, 0.62], [0.39, 0.088])}
          {button('page', 'とじる', 'もとの看板にもどる', GREY, [0.625, 0.62], [0.39, 0.088])}
        </Steady>
      )}
    </group>
  )
}
