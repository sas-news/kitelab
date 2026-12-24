import {
  KiteSimulation,
  ProfileWind,
  resolveKiteConfig,
  type ControlInput,
  type KiteConfigOverrides,
  type ProfileWindConfig,
  type SimulationSnapshot,
  type Vec3,
} from '@kitelab/kpe'
import { RigidBody } from '@react-three/rapier'
import { useFrame, useLoader } from '@react-three/fiber'
import { SpawnPoint, useXRift } from '@xrift/world-components'
import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  FileLoader,
  Group,
  MathUtils,
  Vector3,
} from 'three'
import { DebugVectorsView, type DebugVectorsHandle } from './components/DebugVectorsView'
import { KiteView } from './components/KiteView'
import { TetherView, type TetherViewHandle } from './components/TetherView'
import { TelemetryPanel, type PanelCommand } from './components/TelemetryPanel'
import { PhysicsHaptics, type HapticGamepadLike } from './platform/haptics'
import { sampleWebXRControllers } from './platform/webxr'
import { COLORS, WORLD_CONFIG } from './constants'

export interface WorldProps {
  position?: [number, number, number]
  scale?: number
}

const ZERO_INPUT: ControlInput = { reelSpeed: 0, brake: 0, lineGuide: 0, trim: 0 }
const CONTROL_KEYS = new Set([
  'KeyR', 'KeyF', 'KeyB', 'KeyT', 'KeyP', 'KeyV', 'BracketLeft', 'BracketRight',
])

export const World: React.FC<WorldProps> = ({ position = [0, 0, 0], scale = 1 }) => {
  return (
    <group position={position} scale={scale}>
      <color attach="background" args={[COLORS.sky]} />
      <fog attach="fog" args={[COLORS.sky, 80, 450]} />
      <ambientLight intensity={0.55} />
      <directionalLight
        position={[-30, 50, 20]}
        intensity={1.8}
        castShadow
        shadow-mapSize-width={1024}
        shadow-mapSize-height={1024}
        shadow-camera-far={180}
        shadow-camera-left={-60}
        shadow-camera-right={60}
        shadow-camera-top={60}
        shadow-camera-bottom={-60}
      />
      <RigidBody type="fixed" colliders="cuboid" restitution={0} friction={0.8}>
        <mesh position={[0, -0.1, 0]} receiveShadow>
          <boxGeometry args={[WORLD_CONFIG.size, 0.2, WORLD_CONFIG.size]} />
          <meshStandardMaterial color={COLORS.ground} roughness={1} />
        </mesh>
      </RigidBody>
      <gridHelper args={[WORLD_CONFIG.size, 100, COLORS.grid, COLORS.grid]} position={[0, 0.006, 0]} />
      <SpawnPoint position={WORLD_CONFIG.spawn} yaw={90} />
      <Suspense fallback={null}>
        <KiteLab />
      </Suspense>
    </group>
  )
}

function KiteLab() {
  const { baseUrl } = useXRift()
  const kiteJson = useLoader(
    FileLoader,
    `${baseUrl}config/kites/delta.json`,
    (loader) => loader.setResponseType('json'),
  ) as KiteConfigOverrides
  const windJson = useLoader(
    FileLoader,
    `${baseUrl}config/wind/breeze.json`,
    (loader) => loader.setResponseType('json'),
  ) as Partial<ProfileWindConfig>

  const config = useMemo(() => resolveKiteConfig(kiteJson), [kiteJson])
  const wind = useMemo(() => new ProfileWind(windJson), [windJson])
  const simulation = useMemo(() => new KiteSimulation({ config, wind }), [config, wind])

  const localGroup = useRef<Group>(null)
  const kite = useRef<Group>(null)
  const reel = useRef<Group>(null)
  const spool = useRef<Group>(null)
  const leftController = useRef<Group>(null)
  const rightController = useRef<Group>(null)
  const tether = useRef<TetherViewHandle>(null)
  const debugVectors = useRef<DebugVectorsHandle>(null)
  const haptics = useMemo(() => new PhysicsHaptics(), [])

  const input = useRef<ControlInput>({ ...ZERO_INPUT })
  const keys = useRef<Set<string>>(new Set())
  const commandReel = useRef(0)
  const brakeRef = useRef(false)
  const reelHeld = useRef(false)
  const telemetryClock = useRef(0)
  const [paused, setPaused] = useState(false)
  const [debug, setDebug] = useState(false)
  const [brake, setBrake] = useState(false)
  const [snapshot, setSnapshot] = useState<SimulationSnapshot | null>(null)
  const [windSample, setWindSample] = useState<Vec3>({ x: 0, y: 0, z: 0 })
  const [hapticMode, setHapticMode] = useState('unavailable')

  const handleCommand = useCallback((command: PanelCommand) => {
    switch (command) {
      case 'reel-out':
        commandReel.current = 2
        break
      case 'reel-in':
        commandReel.current = -2
        break
      case 'reel-stop':
        commandReel.current = 0
        break
      case 'brake': {
        const next = !brakeRef.current
        brakeRef.current = next
        setBrake(next)
        break
      }
      case 'wind-down':
        wind.config.baseSpeed = Math.max(0, wind.config.baseSpeed - 0.5)
        break
      case 'wind-up':
        wind.config.baseSpeed = Math.min(30, wind.config.baseSpeed + 0.5)
        break
      case 'pause':
        setPaused((value) => !value)
        break
      case 'debug':
        setDebug((value) => !value)
        break
      case 'reset':
        commandReel.current = 0
        brakeRef.current = false
        setBrake(false)
        input.current = { ...ZERO_INPUT }
        simulation.reset()
        haptics.reset()
        break
    }
  }, [haptics, simulation, wind])

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (!CONTROL_KEYS.has(event.code)) return
      event.preventDefault()
      if (event.code === 'KeyP' && !event.repeat) handleCommand('pause')
      if (event.code === 'KeyV' && !event.repeat) handleCommand('debug')
      if (event.code === 'BracketLeft' && !event.repeat) handleCommand('wind-down')
      if (event.code === 'BracketRight' && !event.repeat) handleCommand('wind-up')
      keys.current.add(event.code)
    }
    const onKeyUp = (event: KeyboardEvent) => keys.current.delete(event.code)
    const onBlur = () => keys.current.clear()
    window.addEventListener('keydown', onKeyDown)
    window.addEventListener('keyup', onKeyUp)
    window.addEventListener('blur', onBlur)
    return () => {
      window.removeEventListener('keydown', onKeyDown)
      window.removeEventListener('keyup', onKeyUp)
      window.removeEventListener('blur', onBlur)
      haptics.reset()
    }
  }, [handleCommand, haptics])

  useFrame(({ gl }, delta, frame) => {
    let reelSpeed = commandReel.current
    if (keys.current.has('KeyR')) reelSpeed -= 3
    if (keys.current.has('KeyF')) reelSpeed += 3
    if (keys.current.has('KeyT')) reelSpeed -= 4
    let brakeInput = brakeRef.current || keys.current.has('KeyB') ? 1 : 0
    let hapticGamepad: HapticGamepadLike | null = null

    if (frame && gl.xr.isPresenting) {
      const referenceSpace = gl.xr.getReferenceSpace()
      if (referenceSpace) {
        const controllers = sampleWebXRControllers(frame, referenceSpace)
        const left = controllers.find((controller) => controller.handedness === 'left')
        const right = controllers.find((controller) => controller.handedness === 'right')
        hapticGamepad = (left?.gamepad ?? right?.gamepad ?? null) as HapticGamepadLike | null

        if (left) {
          reelSpeed += -3 * left.trigger - 2 * left.stickY
          brakeInput = Math.max(brakeInput, left.stickPressed ? 1 : 0)
          updateControllerPose(localGroup.current, leftController.current, left.position)
          if (left.position && left.squeeze > 0.5) {
            const anchor = toLocalPosition(localGroup.current, left.position)
            simulation.setAnchor(anchor)
            reelHeld.current = true
          } else if (reelHeld.current) {
            simulation.setAnchor(config.anchor)
            reelHeld.current = false
          }
        }
        if (right) {
          // A short line tug and guide brake, never a direct attitude command.
          reelSpeed -= 2 * right.trigger
          brakeInput = Math.max(brakeInput, right.squeeze)
          updateControllerPose(localGroup.current, rightController.current, right.position)
        }
      }
    } else {
      if (leftController.current) leftController.current.visible = false
      if (rightController.current) rightController.current.visible = false
      if (reelHeld.current) {
        simulation.setAnchor(config.anchor)
        reelHeld.current = false
      }
    }

    input.current = {
      reelSpeed: MathUtils.clamp(reelSpeed, -config.tether.maxReelSpeed, config.tether.maxReelSpeed),
      brake: MathUtils.clamp(brakeInput, 0, 1),
      // Bridle trim/line-guide geometry is not mapped to magical direct steering.
      lineGuide: 0,
      trim: 0,
    }
    simulation.setInput(input.current)
    if (!paused) simulation.advance(Math.min(delta, 0.1))

    const renderSnapshot = simulation.getInterpolatedSnapshot(simulation.accumulator / simulation.fixedDt)
    if (kite.current) {
      kite.current.position.set(
        renderSnapshot.position.x,
        renderSnapshot.position.y,
        renderSnapshot.position.z,
      )
      kite.current.quaternion.set(
        renderSnapshot.quaternion.x,
        renderSnapshot.quaternion.y,
        renderSnapshot.quaternion.z,
        renderSnapshot.quaternion.w,
      )
    }
    tether.current?.update(renderSnapshot.nodes, renderSnapshot.tensions, debug)
    if (debug) debugVectors.current?.update(renderSnapshot, wind)

    const anchor = renderSnapshot.nodes[0]?.position ?? config.anchor
    if (reel.current) reel.current.position.set(anchor.x, anchor.y, anchor.z)
    if (spool.current) spool.current.rotation.x = -renderSnapshot.restLength * 3

    const currentWind = wind.sample(renderSnapshot.position, renderSnapshot.time)
    const angularSpeed = Math.hypot(
      renderSnapshot.angularVelocity.x,
      renderSnapshot.angularVelocity.y,
      renderSnapshot.angularVelocity.z,
    )
    const meanWindSpeed = Math.hypot(currentWind.x, currentWind.z)
    haptics.update(hapticGamepad, {
      tensionN: renderSnapshot.tension,
      gustSpeed: Math.max(0, meanWindSpeed - wind.config.baseSpeed),
      angularSpeed,
      slack: renderSnapshot.tension < 0.001,
      paused,
    }, performance.now())

    telemetryClock.current += delta
    if (telemetryClock.current >= 0.1) {
      telemetryClock.current = 0
      setSnapshot(renderSnapshot)
      setWindSample(currentWind)
      setHapticMode(haptics.result)
    }
  })

  return (
    <group ref={localGroup}>
      <KiteView ref={kite} />
      <TetherView ref={tether} showNodes={debug} />
      <DebugVectorsView ref={debugVectors} visible={debug} />

      <group ref={reel} position={[config.anchor.x, config.anchor.y, config.anchor.z]}>
        <group ref={spool}>
          <mesh rotation={[0, 0, Math.PI / 2]} castShadow>
            <cylinderGeometry args={[0.18, 0.18, 0.14, 20]} />
            <meshStandardMaterial color="#455a64" metalness={0.45} roughness={0.45} />
          </mesh>
          <mesh position={[0.16, 0, 0]}>
            <boxGeometry args={[0.04, 0.32, 0.05]} />
            <meshStandardMaterial color="#ffb300" />
          </mesh>
        </group>
      </group>

      <group ref={leftController} visible={false}>
        <mesh><sphereGeometry args={[0.045, 12, 8]} /><meshBasicMaterial color="#4fc3f7" /></mesh>
      </group>
      <group ref={rightController} visible={false}>
        <mesh><sphereGeometry args={[0.045, 12, 8]} /><meshBasicMaterial color="#ffb74d" /></mesh>
      </group>

      <TelemetryPanel
        snapshot={snapshot}
        wind={windSample}
        maxLineLength={config.tether.maxLength}
        paused={paused}
        debug={debug}
        brake={brake}
        hapticMode={hapticMode}
        onCommand={handleCommand}
      />
    </group>
  )
}

function toLocalPosition(group: Group | null, position: { x: number; y: number; z: number }): Vec3 {
  if (!group) return { ...position }
  group.updateWorldMatrix(true, false)
  const local = group.worldToLocal(new Vector3(position.x, position.y, position.z))
  return { x: local.x, y: local.y, z: local.z }
}

function updateControllerPose(
  group: Group | null,
  target: Group | null,
  position: { x: number; y: number; z: number } | null,
): void {
  if (!target) return
  if (!position) {
    target.visible = false
    return
  }
  const local = toLocalPosition(group, position)
  target.position.set(local.x, local.y, local.z)
  target.visible = true
}
