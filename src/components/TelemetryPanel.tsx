import { Text } from '@react-three/drei'
import type { SimulationSnapshot } from '@kitelab/kpe'
import { BillboardY, Interactable, useXRift } from '@xrift/world-components'
import { useEffect, useMemo, useState } from 'react'
import { DoubleSide, Euler, Quaternion } from 'three'
import type { SelfTestReport } from '../platform/selftest'

export type PanelCommand =
  | 'reel-out'
  | 'reel-in'
  | 'reel-stop'
  | 'tug'
  | 'brake'
  | 'wind-down'
  | 'wind-up'
  | 'wind-view'
  | 'flow-view'
  | 'pause'
  | 'debug'
  | 'reset'
  | 'self-test'
  | 'reel-mode'

type LocalCommand = 'page-fly' | 'page-system' | 'help' | 'close-overlay'
type PanelAction = PanelCommand | LocalCommand
export type DeviceMode = 'desktop' | 'mobile' | 'vr'

interface TelemetryPanelProps {
  position?: [number, number, number]
  snapshot: SimulationSnapshot | null
  wind: { x: number; y: number; z: number }
  maxLineLength: number
  paused: boolean
  debug: boolean
  windVisible: boolean
  flowVisible: boolean
  brake: boolean
  reelFollow: boolean
  device: DeviceMode
  hapticMode: string
  selfTest: SelfTestReport | null
  helpRequest?: number
  testRequest?: number
  onCommand: (command: PanelCommand) => void
}

interface ButtonProps {
  id: string
  label: string
  position: [number, number, number]
  command: PanelAction
  active?: boolean
  tone?: 'default' | 'primary' | 'warning' | 'danger'
  width?: number
  onCommand: (command: PanelAction) => void
  font: string
}

const BUTTON_COLORS = {
  default: '#37474f',
  primary: '#1565c0',
  warning: '#ef6c00',
  danger: '#c62828',
  active: '#00897b',
} as const

function PanelButton({
  id,
  label,
  position,
  command,
  active = false,
  tone = 'default',
  width = 0.72,
  onCommand,
  font,
}: ButtonProps) {
  return (
    <Interactable id={`kitelab-${id}`} onInteract={() => onCommand(command)} interactionText={label}>
      <group position={position}>
        <mesh>
          <boxGeometry args={[width, 0.22, 0.04]} />
          <meshStandardMaterial color={active ? BUTTON_COLORS.active : BUTTON_COLORS[tone]} roughness={0.72} />
        </mesh>
        <Text
          font={font}
          fontSize={0.052}
          color="#ffffff"
          anchorX="center"
          anchorY="middle"
          position={[0, 0, 0.025]}
          maxWidth={width * 0.9}
        >
          {label}
        </Text>
      </group>
    </Interactable>
  )
}

const fixed = (value: number, digits = 1): string => Number.isFinite(value) ? value.toFixed(digits) : '---'

function helpLines(device: DeviceMode): string[] {
  const common = [
    '共通: OUT / IN は1クリックで 0.5 m。',
    'BRAKE は ON / OFF。STOP で reel 停止＋BRAKE ON。',
    'WIND VIEW で矢印とウィンドソック、FLOW で流跡を表示。',
  ]
  if (device === 'vr') {
    return [
      ...common,
      'VR: 左スティック 上=放出 / 下=巻取（離すと停止）。',
      '左トリガー=BRAKE、右トリガー=TUG。',
      'REEL MODE: FIXED=固定、HAND=左手に追従。',
      'パネルのボタンもコントローラーのレイで操作できます。',
    ]
  }
  if (device === 'mobile') {
    return [
      ...common,
      'Mobile: 大きな OUT / IN をタップしてください。',
      '連続操作はありません。意図しない糸の流出を防ぎます。',
      'SELF TEST で物理の数値チェックを実行できます。',
    ]
  }
  return [
    ...common,
    'Desktop: ↑=巻取 / ↓=放出（押している間だけ）。',
    'B=BRAKE / T=TUG / M=WIND / C=HELP。',
    'P=PAUSE / V=FORCES / U=SELF TEST / F=FLOW / [ ]=風速。',
  ]
}

/** DOM-free telemetry, unified controls, device help, and numerical self-tests. */
export function TelemetryPanel({
  position = [-1.4, 1.65, 3.2],
  snapshot,
  wind,
  maxLineLength,
  paused,
  debug,
  windVisible,
  flowVisible,
  brake,
  reelFollow,
  device,
  hapticMode,
  selfTest,
  helpRequest = 0,
  testRequest = 0,
  onCommand,
}: TelemetryPanelProps) {
  const { baseUrl } = useXRift()
  const font = `${baseUrl}fonts/KiteLab-JP-Sans.ttf`
  const [page, setPage] = useState<'fly' | 'system'>('fly')
  const [overlay, setOverlay] = useState<'none' | 'help' | 'test'>('none')

  useEffect(() => {
    if (helpRequest > 0) setOverlay((current) => current === 'help' ? 'none' : 'help')
  }, [helpRequest])

  useEffect(() => {
    if (testRequest > 0) setOverlay('test')
  }, [testRequest])

  const execute = (command: PanelAction): void => {
    if (command === 'page-fly') {
      setPage('fly')
      return
    }
    if (command === 'page-system') {
      setPage('system')
      return
    }
    if (command === 'help') {
      setOverlay('help')
      return
    }
    if (command === 'close-overlay') {
      setOverlay('none')
      return
    }
    if (command === 'self-test') setOverlay('test')
    onCommand(command)
  }

  const lines = useMemo(() => {
    if (!snapshot) return ['物理を読み込み中...']
    const anchor = snapshot.nodes[0]?.position ?? { x: 0, y: 0, z: 0 }
    const distance = Math.hypot(
      snapshot.position.x - anchor.x,
      snapshot.position.y - anchor.y,
      snapshot.position.z - anchor.z,
    )
    const speed = Math.hypot(snapshot.velocity.x, snapshot.velocity.y, snapshot.velocity.z)
    const windSpeed = Math.hypot(wind.x, wind.z)
    const windDirection = (Math.atan2(wind.x, wind.z) * 180 / Math.PI + 360) % 360
    const attitude = new Euler().setFromQuaternion(new Quaternion(
      snapshot.quaternion.x,
      snapshot.quaternion.y,
      snapshot.quaternion.z,
      snapshot.quaternion.w,
    ), 'YXZ')
    return [
      `風  ${fixed(windSpeed)} m/s / ${fixed(windDirection, 0)}°`,
      `高度 ${fixed(snapshot.position.y)} m / 距離 ${fixed(distance)} m`,
      `糸 ${fixed(snapshot.restLength)} m / 残り ${fixed(maxLineLength - snapshot.restLength)} m`,
      `張力 ${fixed(snapshot.tension)} N / 速度 ${fixed(speed)} m/s`,
      `迎角 ${fixed(snapshot.alpha * 180 / Math.PI)}°`,
      `姿勢 P${fixed(attitude.x * 180 / Math.PI, 0)} R${fixed(attitude.z * 180 / Math.PI, 0)} Y${fixed(attitude.y * 180 / Math.PI, 0)}`,
      `REEL ${fixed(snapshot.input.reelSpeed, 2)} m/s / BRAKE ${snapshot.input.brake > 0.01 ? 'ON' : 'OFF'}`,
    ]
  }, [snapshot, wind, maxLineLength])

  const button = (
    id: string,
    label: string,
    x: number,
    y: number,
    command: PanelAction,
    options: { active?: boolean; tone?: ButtonProps['tone']; width?: number } = {},
  ) => (
    <PanelButton
      id={id}
      label={label}
      position={[x, y, 0.02]}
      command={command}
      active={options.active}
      tone={options.tone}
      width={options.width}
      onCommand={execute}
      font={font}
    />
  )

  if (overlay !== 'none') {
    const reportLines = overlay === 'help'
      ? helpLines(device)
      : selfTest
        ? [
            `結果: ${selfTest.passed} / ${selfTest.total} ${selfTest.passed === selfTest.total ? 'PASS' : 'FAIL'}`,
            `実行時間: ${fixed(selfTest.durationMs, 1)} ms`,
            ...selfTest.results.map((result) =>
              `${result.passed ? 'OK' : 'NG'} ${result.title} — ${result.details}`),
            '数値スモークテストのみ。実機較正ではありません。',
          ]
        : ['SELF TESTを実行中...']
    const lineStep = overlay === 'test' ? 0.145 : 0.22
    return (
      <BillboardY position={position}>
        <group>
          <mesh position={[0, 0, -0.025]}>
            <planeGeometry args={[3.1, 2.85]} />
            <meshBasicMaterial color="#102027" transparent opacity={0.94} side={DoubleSide} />
          </mesh>
          <Text font={font} fontSize={0.11} color="#80deea" anchorX="left" position={[-1.4, 1.22, 0]}>
            {overlay === 'help' ? `HELP / ${device.toUpperCase()}` : 'SELF TEST / 数値検証'}
          </Text>
          {reportLines.map((line, index) => (
            <Text
              key={`${index}-${line}`}
              font={font}
              fontSize={overlay === 'test' ? 0.041 : 0.047}
              color={line.startsWith('NG') ? '#ff8a80' : '#eceff1'}
              anchorX="left"
              position={[-1.4, 1.0 - index * lineStep, 0]}
              maxWidth={2.8}
            >
              {line}
            </Text>
          ))}
          {button('close-overlay', '戻る', 0, -1.18, 'close-overlay', { tone: 'primary', width: 1.0 })}
        </group>
      </BillboardY>
    )
  }

  return (
    <BillboardY position={position}>
      <group>
        <mesh position={[0, 0, -0.025]}>
          <planeGeometry args={[2.65, 2.85]} />
          <meshBasicMaterial color="#102027" transparent opacity={0.9} side={DoubleSide} />
        </mesh>
        <Text font={font} fontSize={0.115} color="#80deea" anchorX="left" position={[-1.2, 1.22, 0]}>
          KiteLab / {page === 'fly' ? '操作' : '表示・テスト'}
        </Text>
        {lines.map((line, index) => (
          <Text
            key={`${index}-${line}`}
            font={font}
            fontSize={0.047}
            color="#eceff1"
            anchorX="left"
            position={[-1.2, 1.0 - index * 0.135, 0]}
            maxWidth={2.4}
          >
            {line}
          </Text>
        ))}
        <Text font={font} fontSize={0.035} color="#ffcc80" anchorX="left" position={[-1.2, 0.02, 0]} maxWidth={2.4}>
          振動: {hapticMode}（力覚ではありません）
        </Text>
        {button('page-fly', '操作', -0.52, -0.18, 'page-fly', { active: page === 'fly', width: 0.9 })}
        {button('page-system', '表示・テスト', 0.52, -0.18, 'page-system', { active: page === 'system', width: 1.15 })}

        {page === 'fly' ? (
          <>
            {button('out', 'OUT +0.5m', -0.82, -0.48, 'reel-out', { tone: 'primary' })}
            {button('in', 'IN -0.5m', 0, -0.48, 'reel-in', { tone: 'primary' })}
            {button('tug', 'TUG', 0.82, -0.48, 'tug', { tone: 'warning' })}
            {button('brake', `BRAKE ${brake ? 'ON' : 'OFF'}`, -0.82, -0.78, 'brake', { active: brake, tone: 'warning' })}
            {button('stop', 'STOP', 0, -0.78, 'reel-stop', { tone: 'danger' })}
            {button('help', 'HELP', 0.82, -0.78, 'help', { tone: 'primary' })}
            {button('wind-down', '風 -', -0.82, -1.08, 'wind-down')}
            {button('wind-up', '風 +', 0, -1.08, 'wind-up')}
            {button('wind-view', 'WIND VIEW', 0.82, -1.08, 'wind-view', { active: windVisible })}
          </>
        ) : (
          <>
            {button('pause', paused ? 'RESUME' : 'PAUSE', -0.82, -0.48, 'pause', { active: paused })}
            {button('debug', 'FORCES', 0, -0.48, 'debug', { active: debug })}
            {button('reset', 'RESET', 0.82, -0.48, 'reset', { tone: 'danger' })}
            {button('self-test', 'SELF TEST', -0.82, -0.78, 'self-test', { tone: 'primary' })}
            {button('help', 'HELP', 0, -0.78, 'help', { tone: 'primary' })}
            {button('reel-mode', device === 'vr' ? (reelFollow ? 'REEL: HAND' : 'REEL: FIXED') : 'REEL: VR ONLY', 0.82, -0.78, 'reel-mode', { active: device === 'vr' && reelFollow })}
            {button('wind-view-system', 'WIND VIEW', -0.52, -1.08, 'wind-view', { active: windVisible, width: 0.9 })}
            {button('flow-view', 'FLOW', 0.52, -1.08, 'flow-view', { active: flowVisible, width: 0.9 })}
          </>
        )}
        <Text font={font} fontSize={0.036} color="#b0bec5" anchorX="center" position={[0, -1.31, 0]} maxWidth={2.5}>
          {page === 'fly' ? 'クリック=0.5m / キー・スティック=押している間' : selfTest ? `SELF TEST: ${selfTest.passed}/${selfTest.total}` : '係数は仮定値 / 実機未検証'}
        </Text>
      </group>
    </BillboardY>
  )
}
