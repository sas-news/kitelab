import {
  KiteSimulation,
  ProfileWind,
  resolveKiteConfig,
  type KiteConfigOverrides,
  type ProfileWindConfig,
  type SimulationSnapshot,
  type Vec3,
} from '@kitelab/kpe'
import { RigidBody } from '@react-three/rapier'
import { useFrame, useLoader } from '@react-three/fiber'
import { SpawnPoint, useXRift } from '@xrift/world-components'
import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { FileLoader, Group, Vector3 } from 'three'
import { DebugVectorsView, type DebugVectorsHandle } from './components/DebugVectorsView'
import { KiteView } from './components/KiteView'
import { TetherView, type TetherViewHandle } from './components/TetherView'
import { TelemetryPanel, type DeviceMode, type PanelCommand } from './components/TelemetryPanel'
import { WindFieldView, type WindFieldViewHandle } from './components/WindFieldView'
import { ControlMapper } from './platform/controls'
import { PhysicsHaptics, type HapticGamepadLike } from './platform/haptics'
import { runKiteLabSelfTests, type SelfTestReport } from './platform/selftest'
import { sampleWebXRControllers } from './platform/webxr'
import { COLORS, WORLD_CONFIG } from './constants'

export interface WorldProps {
  position?: [number, number, number]
  scale?: number
}

const CONTROL_KEYS = new Set([
  'ArrowUp', 'ArrowDown', 'KeyB', 'KeyT', 'KeyP', 'KeyV', 'KeyM', 'KeyC', 'KeyU', 'KeyF',
  'BracketLeft', 'BracketRight',
])

function detectDevice(): DeviceMode {
  if (typeof navigator !== 'undefined' && navigator.maxTouchPoints > 0) return 'mobile'
  return 'desktop'
}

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
  const initialBaseSpeed = useRef(wind.config.baseSpeed)
  const simulation = useMemo(() => new KiteSimulation({ config, wind }), [config, wind])
  const mapper = useMemo(() => new ControlMapper(), [])
  const haptics = useMemo(() => new PhysicsHaptics(), [])

  const localGroup = useRef<Group>(null)
  const kite = useRef<Group>(null)
  const reel = useRef<Group>(null)
  const spool = useRef<Group>(null)
  const leftController = useRef<Group>(null)
  const rightController = useRef<Group>(null)
  const tether = useRef<TetherViewHandle>(null)
  const debugVectors = useRef<DebugVectorsHandle>(null)
  const windView = useRef<WindFieldViewHandle>(null)

  const keys = useRef<Set<string>>(new Set())
  const brakeRef = useRef(false)
  const reelFollowRef = useRef(false)
  const reelHeld = useRef(false)
  const telemetryClock = useRef(0)
  const deviceRef = useRef<DeviceMode>(detectDevice())
  const [device, setDevice] = useState<DeviceMode>(deviceRef.current)
  const [paused, setPaused] = useState(false)
  const [debug, setDebug] = useState(false)
  const [windVisible, setWindVisible] = useState(true)
  const [flowVisible, setFlowVisible] = useState(false)
  const [brake, setBrake] = useState(false)
  const [reelFollow, setReelFollow] = useState(false)
  const [snapshot, setSnapshot] = useState<SimulationSnapshot | null>(null)
  const [windSample, setWindSample] = useState<Vec3>({ x: 0, y: 0, z: 0 })
  const [hapticMode, setHapticMode] = useState('unavailable')
  const [selfTest, setSelfTest] = useState<SelfTestReport | null>(null)
  const [helpRequest, setHelpRequest] = useState(0)
  const [testRequest, setTestRequest] = useState(0)

  const handleCommand = useCallback((command: PanelCommand) => {
    switch (command) {
      case 'reel-out':
        mapper.triggerReelStep('out')
        break
      case 'reel-in':
        mapper.triggerReelStep('in')
        break
      case 'tug':
        mapper.triggerTug()
        break
      case 'reel-stop':
        mapper.stop()
        brakeRef.current = true
        setBrake(true)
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
      case 'wind-view':
        setWindVisible((value) => !value)
        break
      case 'flow-view':
        setFlowVisible((value) => !value)
        break
      case 'pause':
        setPaused((value) => !value)
        break
      case 'debug':
        setDebug((value) => !value)
        break
      case 'reset':
        mapper.stop()
        wind.config.baseSpeed = initialBaseSpeed.current
        setPaused(false)
        setDebug(false)
        setWindVisible(true)
        brakeRef.current = false
        reelFollowRef.current = false
        reelHeld.current = false
        setBrake(false)
        setReelFollow(false)
        setFlowVisible(false)
        setSelfTest(null)
        simulation.reset()
        haptics.reset()
        break
      case 'self-test':
        setSelfTest(runKiteLabSelfTests())
        break
      case 'reel-mode':
        if (deviceRef.current === 'vr') {
          const next = !reelFollowRef.current
          reelFollowRef.current = next
          setReelFollow(next)
        }
        break
    }
  }, [haptics, mapper, simulation, wind])

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (!CONTROL_KEYS.has(event.code)) return
      event.preventDefault()
      if (event.code === 'KeyP' && !event.repeat) handleCommand('pause')
      if (event.code === 'KeyV' && !event.repeat) handleCommand('debug')
      if (event.code === 'KeyM' && !event.repeat) handleCommand('wind-view')
      if (event.code === 'KeyF' && !event.repeat) handleCommand('flow-view')
      if (event.code === 'KeyC' && !event.repeat) setHelpRequest((value) => value + 1)
      if (event.code === 'KeyU' && !event.repeat) {
        setTestRequest((value) => value + 1)
        handleCommand('self-test')
      }
      if (event.code === 'BracketLeft' && !event.repeat) handleCommand('wind-down')
      if (event.code === 'BracketRight' && !event.repeat) handleCommand('wind-up')
      keys.current.add(event.code)
    }
    const onKeyUp = (event: KeyboardEvent) => keys.current.delete(event.code)
    const onBlur = () => {
      keys.current.clear()
      mapper.stop()
    }
    window.addEventListener('keydown', onKeyDown)
    window.addEventListener('keyup', onKeyUp)
    window.addEventListener('blur', onBlur)
    return () => {
      window.removeEventListener('keydown', onKeyDown)
      window.removeEventListener('keyup', onKeyUp)
      window.removeEventListener('blur', onBlur)
      haptics.reset()
    }
  }, [handleCommand, haptics, mapper])

  useFrame(({ gl }, delta, frame) => {
    let leftControl: { stickY: number; trigger: number } | undefined
    let rightControl: { stickY: number; trigger: number } | undefined
    let leftPoseAvailable = false
    let hapticGamepad: HapticGamepadLike | null = null
    const isVR = Boolean(frame && gl.xr.isPresenting)

    if (frame && isVR) {
      const referenceSpace = gl.xr.getReferenceSpace()
      if (referenceSpace) {
        const controllers = sampleWebXRControllers(frame, referenceSpace)
        const left = controllers.find((controller) => controller.handedness === 'left')
        const right = controllers.find((controller) => controller.handedness === 'right')
        hapticGamepad = (left?.gamepad ?? right?.gamepad ?? null) as HapticGamepadLike | null
        if (left) {
          leftControl = { stickY: left.stickY, trigger: left.trigger }
          leftPoseAvailable = Boolean(left.position)
          updateControllerPose(localGroup.current, leftController.current, left.position)
          if (reelFollowRef.current && left.position) {
            simulation.setAnchor(toLocalPosition(localGroup.current, left.position))
            reelHeld.current = true
          }
        }
        if (right) {
          rightControl = { stickY: right.stickY, trigger: right.trigger }
          updateControllerPose(localGroup.current, rightController.current, right.position)
        }
      }
    } else {
      if (leftController.current) leftController.current.visible = false
      if (rightController.current) rightController.current.visible = false
    }

    if ((!isVR || !reelFollowRef.current || !leftPoseAvailable) && reelHeld.current) {
      simulation.setAnchor(config.anchor)
      reelHeld.current = false
    }

    const control = mapper.map({
      delta: Math.min(delta, 0.1),
      maxReelSpeed: config.tether.maxReelSpeed,
      brakeToggle: brakeRef.current,
      keys: keys.current,
      left: leftControl,
      right: rightControl,
    })
    simulation.setInput(control)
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
    if (debug) debugVectors.current?.update(renderSnapshot)
    if (windVisible) windView.current?.update(renderSnapshot, wind)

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
      const nextDevice: DeviceMode = isVR ? 'vr' : detectDevice()
      if (nextDevice !== deviceRef.current) {
        deviceRef.current = nextDevice
        setDevice(nextDevice)
      }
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
      <WindFieldView
        ref={windView}
        visible={windVisible}
        baseSpeed={wind.config.baseSpeed}
        showTracers={flowVisible}
      />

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
        windVisible={windVisible}
        flowVisible={flowVisible}
        brake={brake}
        reelFollow={reelFollow}
        device={device}
        hapticMode={hapticMode}
        selfTest={selfTest}
        helpRequest={helpRequest}
        testRequest={testRequest}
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
