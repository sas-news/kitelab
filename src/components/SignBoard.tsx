import { Text } from '@react-three/drei'
import { useFrame } from '@react-three/fiber'
import { Interactable, useXRift } from '@xrift/world-components'
import { useCallback, useRef, useState } from 'react'
import { COLORS, FONT_PATH, SKY_LEVELS, WIND_LEVELS } from '../constants'
import { CONTROL_WORDS, detectFlatDevice, type Device } from '../platform/device'
import { setSky, type Rig } from '../rig'

/**
 * How to play, in the words of the device in use, plus buttons. The buttons
 * also cover everything the reel does, for players who cannot grab (hand tracking).
 */
export function SignBoard({ rig }: { rig: Rig }) {
  const { baseUrl } = useXRift()
  const font = `${baseUrl}${FONT_PATH}`
  const [device, setDevice] = useState<Device>(detectFlatDevice)
  const [level, setLevel] = useState(1)
  const [sky, setSkyLevel] = useState(() => SKY_LEVELS.findIndex((s) => s.id === rig.sky))
  const [reel, setReel] = useState(rig.session.reel)
  const seen = useRef(device)
  const words = CONTROL_WORDS[device]
  const { session } = rig

  useFrame(() => {
    const now: Device = rig.inVR ? 'vr' : detectFlatDevice()
    if (now !== seen.current) { seen.current = now; setDevice(now) }
    if (session.reel !== reel) setReel(session.reel)
  })

  const onButton = useCallback((id: string) => {
    if (id === 'kitelab-wind') {
      const next = (level + 1) % WIND_LEVELS.length
      setLevel(next)
      rig.windTarget = WIND_LEVELS[next]!.speed
    } else if (id === 'kitelab-sky') {
      const next = (sky + 1) % SKY_LEVELS.length
      setSkyLevel(next)
      setSky(rig, SKY_LEVELS[next]!.id)
    } else if (id === 'kitelab-launch') session.relaunch()
    else if (id === 'kitelab-out') session.letOut(session.reel !== 'out')
    else if (id === 'kitelab-in') session.windIn(session.reel !== 'in')
  }, [level, rig, session, sky])

  const steps: [string, string][] = [
    [`${words.grab}`, 'リールを持つ／置く'],
    [`${words.use}をちょん押し`, '凧を放す、糸を出す／止める'],
    [`${words.use}を長押し`, '糸を巻く'],
  ]
  const buttons = [
    { id: 'kitelab-sky', label: `空：${SKY_LEVELS[sky]!.label}`, color: '#8a3b7a', hint: 'むずかしさを変える' },
    { id: 'kitelab-wind', label: `風：${WIND_LEVELS[level]!.label}`, color: COLORS.navy, hint: '風の強さを変える' },
    { id: 'kitelab-launch', label: '凧を揚げる', color: COLORS.red, hint: '凧を放す／とりに行く' },
    { id: 'kitelab-out', label: reel === 'out' ? '止める' : '糸を出す', color: '#4d7f52', hint: '糸を出す／止める' },
    { id: 'kitelab-in', label: reel === 'in' ? '止める' : '糸を巻く', color: '#4d7f52', hint: '糸を巻く／止める' },
  ]

  return (
    <group position={[-1.5, 0, -1.4]} rotation={[0, 0.47, 0]} scale={0.86}>
      {[-0.72, 0.72].map((x) => (
        <mesh key={x} position={[x, 0.85, -0.08]}>
          <cylinderGeometry args={[0.03, 0.035, 1.7, 8]} />
          <meshLambertMaterial color="#7a5232" />
        </mesh>
      ))}
      <mesh position={[0, 1.36, -0.02]}>
        <boxGeometry args={[1.7, 1.2, 0.04]} />
        <meshLambertMaterial color={COLORS.paper} emissive={COLORS.paper} emissiveIntensity={0.25} />
      </mesh>
      <Text font={font} fontSize={0.12} color={COLORS.red} position={[0, 1.83, 0.01]} anchorY="middle">凧をあげよう</Text>
      {steps.map(([how, what], i) => (
        <group key={what} position={[0, 1.65 - i * 0.15, 0.01]}>
          <Text font={font} fontSize={0.062} color={COLORS.ink} position={[-0.78, 0, 0]} anchorX="left" anchorY="middle">{`${i + 1}. ${how}`}</Text>
          <Text font={font} fontSize={0.056} color={COLORS.navy} position={[0.78, -0.002, 0]} anchorX="right" anchorY="middle">{what}</Text>
        </group>
      ))}
      <Text font={font} fontSize={0.05} color="#8a3b7a" position={[0, 1.2, 0.01]} anchorY="middle">
        {SKY_LEVELS[sky]!.note}
      </Text>
      {buttons.map((b, i) => (
        <group key={b.id} position={[i < 2 ? i * 0.84 - 0.42 : (i - 3) * 0.55, i < 2 ? 1.08 : 0.9, 0.02]}>
          <Interactable id={b.id} onInteract={onButton} interactionText={b.hint}>
            <mesh>
              <boxGeometry args={[i < 2 ? 0.8 : 0.52, 0.14, 0.04]} />
              <meshLambertMaterial color={b.color} emissive={b.color} emissiveIntensity={0.3} />
            </mesh>
          </Interactable>
          <Text font={font} fontSize={0.06} color="#ffffff" position={[0, 0, 0.025]} anchorY="middle">{b.label}</Text>
        </group>
      ))}
    </group>
  )
}
