import { Text } from '@react-three/drei'
import { useFrame } from '@react-three/fiber'
import { Interactable, useXRift } from '@xrift/world-components'
import { useCallback, useRef, useState } from 'react'
import { COLORS, FONT_PATH, SKY_LEVELS, WIND_LEVELS } from '../constants'
import { HOUR_ORDER, HOURS, type Look } from '../graphics'
import { CONTROL_WORDS, detectFlatDevice, type Device } from '../platform/device'
import { neverSnaps, recall, setGoal, setSky, type Rig } from '../rig'
import { resetSettings, SETTINGS } from '../settings'
import { useGoHome } from './ReturnPost'
import { Surface } from './Surface'

const PURPLE = '#8a3b7a', GREEN = '#4d7f52', GREY = '#59656d'

interface ButtonProps {
  id: string
  label: string
  hint: string
  color: string
  at: [number, number]
  size: [number, number]
  onPress: (id: string) => void
}

export function BoardButton({ id, label, hint, color, at, size, onPress }: ButtonProps) {
  const { baseUrl } = useXRift()
  return (
    <group position={[at[0], at[1], 0.02]}>
      <Interactable id={id} onInteract={onPress} interactionText={hint}>
        <mesh>
          <boxGeometry args={[size[0], size[1], 0.04]} />
          <Surface color={color} glow={0.3} />
        </mesh>
      </Interactable>
      <Text font={`${baseUrl}${FONT_PATH}`} fontSize={Math.min(0.058, size[1] * 0.6)} color="#ffffff" position={[0, 0, 0.025]} anchorY="middle">{label}</Text>
    </group>
  )
}

/**
 * How to play, in the words of the device in use, plus buttons. The buttons
 * also cover everything the reel does, for players who cannot grab (hand tracking).
 * A second page holds every number behind the skies.
 */
export function SignBoard({ rig, look, onLook }: { rig: Rig; look: Look; onLook: (look: Look) => void }) {
  const { baseUrl } = useXRift()
  const font = `${baseUrl}${FONT_PATH}`
  const [device, setDevice] = useState<Device>(detectFlatDevice)
  const [page, setPage] = useState<'main' | 'settings'>('main')
  // The rig is plain mutable state; redraw the board after every press.
  const [, setPresses] = useState(0)
  const revision = useRef(0)
  const [reel, setReel] = useState(rig.session.reel)
  const seen = useRef(device)
  const words = CONTROL_WORDS[device]
  const { session } = rig

  useFrame(() => {
    const now: Device = rig.inVR ? 'vr' : detectFlatDevice()
    if (now !== seen.current) { seen.current = now; setDevice(now) }
    if (session.reel !== reel) setReel(session.reel)
    if (rig.revision !== revision.current) { revision.current = rig.revision; setPresses((n) => n + 1) }
  })

  const goHome = useGoHome(rig)

  const press = useCallback((name: string) => {
    const id = name.replace('kitelab-', '')
    const next = <T,>(list: readonly T[], i: number) => list[(i + 1) % list.length]!
    if (id === 'wind') setGoal(rig, 'speed', (WIND_LEVELS.find((w) => w.speed > rig.goal.speed + 0.01) ?? WIND_LEVELS[0]).speed)
    else if (id === 'sky') setSky(rig, rig.custom ? rig.sky : next(SKY_LEVELS, SKY_LEVELS.findIndex((s) => s.id === rig.sky)).id)
    else if (id === 'launch') session.relaunch()
    else if (id === 'out') session.letOut(session.reel !== 'out')
    else if (id === 'in') session.windIn(session.reel !== 'in')
    else if (id === 'line') rig.unbreakable = !neverSnaps(rig)
    else if (id === 'graphics') onLook({ ...look, graphics: look.graphics === 'real' ? 'normal' : 'real' })
    else if (id === 'hour') onLook({ ...look, graphics: 'real', hour: next(HOUR_ORDER, HOUR_ORDER.indexOf(look.hour)) })
    else if (id === 'page') setPage((p) => (p === 'main' ? 'settings' : 'main'))
    else if (id === 'recall') recall(rig)
    else if (id === 'home') goHome()
    else if (id === 'reset') resetSettings(rig)
    else {
      const [setting, direction] = id.split('.')
      SETTINGS.find((s) => s.id === setting)?.step(rig, direction === 'up' ? 1 : -1)
    }
    setPresses((n) => n + 1)
  }, [goHome, look, onLook, rig, session])

  const sky = SKY_LEVELS.find((s) => s.id === rig.sky)!
  const wind = WIND_LEVELS.find((w) => w.speed === rig.goal.speed)?.label ?? `${rig.goal.speed.toFixed(1)}m/s`
  const button = (id: string, label: string, hint: string, color: string, at: [number, number], size: [number, number]) => (
    <BoardButton key={id} id={`kitelab-${id}`} label={label} hint={hint} color={color} at={at} size={size} onPress={press} />
  )
  const graphics = (at: [number, number]) =>
    button('graphics', look.graphics === 'real' ? '画質：リアルβ' : '画質：ふつう', '画質を切りかえる', GREY, at, [0.52, 0.13])

  return (
    <group position={[-1.5, 0, -1.4]} rotation={[0, 0.47, 0]} scale={0.86}>
      {[-0.72, 0.72].map((x) => (
        <mesh key={x} position={[x, 0.85, -0.08]}>
          <cylinderGeometry args={[0.03, 0.035, 1.7, 8]} />
          <Surface color="#7a5232" kind="wood" />
        </mesh>
      ))}
      <mesh position={[0, 1.3, -0.02]}>
        <boxGeometry args={[1.7, 1.32, 0.04]} />
        <Surface color={COLORS.paper} kind="paper" glow={0.25} />
      </mesh>
      {page === 'main' ? (
        <group key="main">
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
          {button('sky', `空：${rig.custom ? 'カスタム' : sky.label}`, rig.custom ? 'もとの空にもどす' : 'むずかしさを変える', PURPLE, [-0.42, 1.185], [0.8, 0.13])}
          {button('wind', `風：${wind}`, '風の強さを変える', COLORS.navy, [0.42, 1.185], [0.8, 0.13])}
          {button('launch', '凧を揚げる', '凧を放す／とりに行く', COLORS.red, [-0.55, 1.045], [0.52, 0.125])}
          {button('out', reel === 'out' ? '止める' : '糸を出す', '糸を出す／止める', GREEN, [0, 1.045], [0.52, 0.125])}
          {button('in', reel === 'in' ? '止める' : '糸を巻く', '糸を巻く／止める', GREEN, [0.55, 1.045], [0.52, 0.125])}
          {button('line', neverSnaps(rig) ? '糸：切れない' : '糸：切れる', '糸切れのあり／なし', GREY, [-0.55, 0.905], [0.52, 0.125])}
          {graphics([0, 0.905])}
          {button('page', 'くわしい設定', 'くわしい設定をひらく', GREY, [0.55, 0.905], [0.52, 0.125])}
          {button('recall', '道具を元の場所へ', 'リール、送信機、双眼鏡を元の場所にもどす', COLORS.navy, [-0.42, 0.775], [0.8, 0.115])}
          {button('home', 'はじめの場所へもどる', '自分がはじめの場所にもどる', COLORS.navy, [0.42, 0.775], [0.8, 0.115])}
          <Text font={font} fontSize={0.034} lineHeight={1.35} textAlign="center" color={GREY} position={[0, 0.683, 0.01]} anchorY="middle">
            {`${device === 'vr' ? 'リールを持っていない手で押せます' : 'リールを持ったままでも押せます'}。空と風はみんなで同じです\n糸はどこでも両手でたぐれます。凧も持てます。凧は風下で離すと飛びます`}
          </Text>
        </group>
      ) : (
        <group key="settings">
          <Text font={font} fontSize={0.08} color={COLORS.red} position={[0, 1.88, 0.01]} anchorY="middle">くわしい設定</Text>
          {SETTINGS.map((s, i) => {
            const x = i % 2 ? 0.425 : -0.425, y = 1.76 - Math.floor(i / 2) * 0.145
            return (
              <group key={s.id}>
                <Text font={font} fontSize={0.044} color={COLORS.ink} position={[x - 0.385, y, 0.01]} anchorX="left" anchorY="middle">{s.label}</Text>
                <Text font={font} fontSize={0.046} color={COLORS.navy} position={[x + 0.17, y, 0.01]} anchorY="middle">{s.show(rig)}</Text>
                {button(`${s.id}.down`, '－', `${s.label}を下げる`, COLORS.navy, [x + 0.01, y], [0.1, 0.11])}
                {button(`${s.id}.up`, '＋', `${s.label}を上げる`, COLORS.navy, [x + 0.335, y], [0.1, 0.11])}
              </group>
            )
          })}
          {button('line', neverSnaps(rig) ? '糸：切れない' : '糸：切れる', '糸切れのあり／なし', GREY, [-0.55, 0.87], [0.52, 0.12])}
          {graphics([0, 0.87])}
          {button('hour', `時刻：${HOURS[look.hour].label}（β）`, '時刻を変える（リアルβ）', GREY, [0.55, 0.87], [0.52, 0.12])}
          {button('reset', '初期値にもどす', 'すべて初期値にもどす', COLORS.red, [-0.42, 0.72], [0.8, 0.12])}
          {button('page', 'とじる', 'もとの看板にもどる', GREEN, [0.42, 0.72], [0.8, 0.12])}
        </group>
      )}
    </group>
  )
}
