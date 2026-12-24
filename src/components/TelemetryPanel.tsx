import { Text } from '@react-three/drei'
import type { SimulationSnapshot } from '@kitelab/kpe'
import { BillboardY, Interactable, useXRift } from '@xrift/world-components'
import { useMemo } from 'react'
import { DoubleSide, Euler, Quaternion } from 'three'

export type PanelCommand =
  | 'reel-out'
  | 'reel-in'
  | 'reel-stop'
  | 'brake'
  | 'wind-down'
  | 'wind-up'
  | 'pause'
  | 'debug'
  | 'reset'

interface TelemetryPanelProps {
  position?: [number, number, number]
  snapshot: SimulationSnapshot | null
  wind: { x: number; y: number; z: number }
  maxLineLength: number
  paused: boolean
  debug: boolean
  brake: boolean
  hapticMode: string
  onCommand: (command: PanelCommand) => void
}

interface ButtonProps {
  id: string
  label: string
  position: [number, number, number]
  command: PanelCommand
  active?: boolean
  onCommand: (command: PanelCommand) => void
  font: string
}

function PanelButton({ id, label, position, command, active = false, onCommand, font }: ButtonProps) {
  return (
    <Interactable id={`kitelab-${id}`} onInteract={() => onCommand(command)} interactionText={label}>
      <group position={position}>
        <mesh>
          <boxGeometry args={[0.43, 0.16, 0.035]} />
          <meshStandardMaterial color={active ? '#00897b' : '#37474f'} roughness={0.8} />
        </mesh>
        <Text
          font={font}
          fontSize={0.043}
          color="#ffffff"
          anchorX="center"
          anchorY="middle"
          position={[0, 0, 0.022]}
        >
          {label}
        </Text>
      </group>
    </Interactable>
  )
}

const fixed = (value: number, digits = 1): string => Number.isFinite(value) ? value.toFixed(digits) : '---'

/** DOM-free telemetry and controls, visible on desktop, mobile, and in VR. */
export function TelemetryPanel({
  position = [-2.4, 1.65, 3.5],
  snapshot,
  wind,
  maxLineLength,
  paused,
  debug,
  brake,
  hapticMode,
  onCommand,
}: TelemetryPanelProps) {
  const { baseUrl } = useXRift()
  const font = `${baseUrl}fonts/NotoSans-Regular.ttf`
  const lines = useMemo(() => {
    if (!snapshot) return ['LOADING PHYSICS...']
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
      `WIND   ${fixed(windSpeed)} m/s  ${fixed(windDirection, 0)} deg`,
      `ALT    ${fixed(snapshot.position.y)} m    DIST ${fixed(distance)} m`,
      `LINE   ${fixed(snapshot.restLength)} m    LEFT ${fixed(maxLineLength - snapshot.restLength)} m`,
      `TENS   ${fixed(snapshot.tension)} N    SPEED ${fixed(speed)} m/s`,
      `ALPHA  ${fixed(snapshot.alpha * 180 / Math.PI)} deg`,
      `ATT    P${fixed(attitude.x * 180 / Math.PI, 0)} R${fixed(attitude.z * 180 / Math.PI, 0)} Y${fixed(attitude.y * 180 / Math.PI, 0)}`,
      `REEL   ${fixed(snapshot.input.reelSpeed, 2)} m/s   BRAKE ${fixed(snapshot.input.brake, 2)}`,
      `HAPTIC ${hapticMode} (vibration, not force feedback)`,
    ]
  }, [snapshot, wind, maxLineLength, hapticMode])

  return (
    <BillboardY position={position}>
      <group>
        <mesh position={[0, 0, -0.025]}>
          <planeGeometry args={[2.55, 2.15]} />
          <meshBasicMaterial color="#102027" transparent opacity={0.88} side={DoubleSide} />
        </mesh>
        <Text font={font} fontSize={0.105} color="#80deea" anchorX="left" position={[-1.16, 0.94, 0]}>
          KITELAB / LOCAL PROTOTYPE
        </Text>
        {lines.map((line, index) => (
          <Text
            key={`${index}-${line}`}
            font={font}
            fontSize={index === 7 ? 0.038 : 0.052}
            color={index === 7 ? '#ffcc80' : '#eceff1'}
            anchorX="left"
            position={[-1.16, 0.76 - index * 0.115, 0]}
            maxWidth={2.35}
          >
            {line}
          </Text>
        ))}
        <PanelButton id="out" label="OUT" position={[-0.92, -0.37, 0.02]} command="reel-out" onCommand={onCommand} font={font} />
        <PanelButton id="in" label="IN" position={[-0.43, -0.37, 0.02]} command="reel-in" onCommand={onCommand} font={font} />
        <PanelButton id="stop" label="STOP" position={[0.06, -0.37, 0.02]} command="reel-stop" onCommand={onCommand} font={font} />
        <PanelButton id="brake" label="BRAKE" position={[0.55, -0.37, 0.02]} command="brake" active={brake} onCommand={onCommand} font={font} />
        <PanelButton id="wind-down" label="W-" position={[-0.92, -0.59, 0.02]} command="wind-down" onCommand={onCommand} font={font} />
        <PanelButton id="wind-up" label="W+" position={[-0.43, -0.59, 0.02]} command="wind-up" onCommand={onCommand} font={font} />
        <PanelButton id="pause" label={paused ? 'RESUME' : 'PAUSE'} position={[0.06, -0.59, 0.02]} command="pause" active={paused} onCommand={onCommand} font={font} />
        <PanelButton id="debug" label="DEBUG" position={[0.55, -0.59, 0.02]} command="debug" active={debug} onCommand={onCommand} font={font} />
        <PanelButton id="reset" label="RESET" position={[-0.18, -0.83, 0.02]} command="reset" onCommand={onCommand} font={font} />
        <Text font={font} fontSize={0.038} color="#b0bec5" anchorX="center" position={[0, -0.99, 0]}>
          COEFFICIENTS ARE ASSUMED / NOT REAL-VALIDATED
        </Text>
      </group>
    </BillboardY>
  )
}
