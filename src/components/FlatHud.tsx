import { Text, useFBO } from '@react-three/drei'
import { useFrame } from '@react-three/fiber'
import { LAYERS, useXRift } from '@xrift/world-components'
import { Suspense, useEffect, useMemo, useRef, useState } from 'react'
import { KITES } from '@kitelab/kpe'
import {
  type Group, HalfFloatType, MathUtils, Matrix4, type Mesh, type Object3D, PerspectiveCamera, Quaternion, Raycaster, Vector3,
} from 'three'
import { FONT_PATH } from '../constants'
import { HintHolder, hintFor } from '../hints'
import { Heft } from '../heft'
import { aimRay, centreOnCrosshair } from '../platform/crosshair'
import { CONTROL_WORDS, detectFlatDevice } from '../platform/device'
import { fightHint } from '../duel'
import { knotHint } from '../tangles'
import { eyeOf, newsOf, wayBack, type Rig } from '../rig'
import { useLook } from '../graphics'
import { buzz } from '../platform/haptics'
import { freeMouse } from '../platform/mouse'
import { forEyesOnly, renderView } from '../platform/view'
import { ReelModel } from './ReelModel'
import { StatusPanel } from './StatusPanel'

const FORWARD = new Vector3(0, 0, -1)
/** The kite counts as visible while it is this far inside the screen edge (NDC). */
const SHOW_AT = 0.97
const HIDE_AT = 0.82

/** Seconds that a word on how to use something stays. */
const READ = 7
/** Same reach as the platform's own crosshair. */
const REACH = 3.5
/** XRift's own buttons (back, menu) lie along the top, this many CSS pixels deep whatever the screen. */
const BUTTONS = 80

function aimAt(ray: Raycaster, camera: PerspectiveCamera, objects: Iterable<Object3D>): Object3D | null {
  ray.layers.set(LAYERS.INTERACTABLE)
  ray.far = REACH
  aimRay(camera, ray.ray)
  ray.camera = camera
  let node: Object3D | null = ray.intersectObjects([...objects], true)[0]?.object ?? null
  while (node && typeof node.userData.onInteract !== 'function') node = node.parent
  return node && node.userData.enabled !== false ? node : null
}

/**
 * Flat-screen first person only (VR players just look up):
 * - the reel, held low in the corner instead of over the crosshair;
 * - a telescope window that always shows the kite while it is off screen, so a
 *   phone player can walk with one thumb and still watch it fly.
 *
 * It is ordinary 3D geometry parented to the view, as XRift worlds may not use DOM.
 */
export function FlatHud({ rig }: { rig: Rig }) {
  const { baseUrl, interactableObjects } = useXRift()
  const hud = useRef<Group>(null)
  const reel = useRef<Group>(null)
  const scope = useRef<Group>(null)
  const arrow = useRef<Mesh>(null)
  const status = useRef<Group>(null)
  const hintGroup = useRef<Group>(null)
  const [hint, setHint] = useState('')
  const { graphics, guides } = useLook(), real = graphics === 'real'
  const target = useFBO(384, 384, { samples: 4, depthBuffer: true, type: HalfFloatType })
  const t = useMemo(() => ({
    ray: new Raycaster(), lens: new PerspectiveCamera(10, 1, 1, 1500),
    inverse: new Matrix4(), eye: new Vector3(), kite: new Vector3(), view: new Vector3(), ndc: new Vector3(),
    dir: new Vector3(), aim: new Quaternion(), frame: 0, holder: new HintHolder(), heft: new Heft(), buzzed: 0, open: 0, wanted: false, pulled: 0, doing: '', since: 0,
  }), [])

  useEffect(() => forEyesOnly(hud.current), [])

  useFrame((state, delta) => {
    const camera = state.camera as PerspectiveCamera, { heft } = t, { session } = rig
    heft.update(delta, rig.tension, rig.strain, rig.heft && rig.viewModel && session.phase === 'flying' && !rig.cut)
    // While a button is aimed at, the picture keeps still.
    if (rig.aimed) heft.rest()
    const raised = centreOnCrosshair(camera, state.gl.domElement, rig.inVR || state.gl.xr.isPresenting, delta, heft.sway)
    t.buzzed -= delta
    if (t.buzzed < 0 && (heft.jolt > 0.3 || heft.shake > 0.3) && detectFlatDevice() === 'mobile') { t.buzzed = heft.shake > 0.3 ? 0.16 : 0.3; buzz(15 + 45 * Math.max(heft.jolt, heft.shake)) }
    const group = hud.current
    if (!group || !rig.root) return
    // With the kite itself in hand there is no reel to show, only what to do next.
    const carrying = (rig.carrying || rig.tool === 'glasses' || rig.tool === 'wheel' || rig.pulls.has('flat')) && !rig.inVR
    const sending = rig.tool === 'camera' && !rig.inVR
    const watching = rig.viewModel || sending || rig.lineHold !== null
    const shown = watching || carrying
    // The easel has the picture to itself.
    group.visible = shown && !freeMouse.on
    if (reel.current) reel.current.visible = rig.viewModel
    if (status.current) status.current.visible = watching
    if (!shown) { t.open = 0; rig.aimed = null; return }
    camera.updateWorldMatrix(true, false)
    rig.root.updateWorldMatrix(true, false)
    group.matrix.copy(t.inverse.copy(rig.root.matrixWorld).invert()).multiply(camera.matrixWorld)
    group.matrixWorldNeedsUpdate = true

    // Screen half extents at one metre; everything below is laid out in these.
    const halfH = Math.tan(MathUtils.degToRad(camera.fov / 2))
    const halfW = halfH * camera.aspect
    const unit = Math.min(halfH, halfW * 1.25)

    const p = rig.render.position
    t.kite.set(p.x, p.y, p.z)
    rig.root.localToWorld(t.kite)
    t.eye.setFromMatrixPosition(camera.matrixWorld)
    t.view.copy(t.kite).applyMatrix4(camera.matrixWorldInverse.copy(camera.matrixWorld).invert())
    t.ndc.copy(t.view).applyMatrix4(camera.projectionMatrix)
    const edge = t.view.z > -0.1 ? 9 : Math.max(Math.abs(t.ndc.x), Math.abs(t.ndc.y))
    t.wanted = carrying ? false : t.wanted ? edge > HIDE_AT : edge > SHOW_AT
    t.open += ((t.wanted ? 1 : 0) - t.open) * (1 - Math.exp(-delta * 12))

    if (reel.current && rig.viewModel) {
      const n = rig.render.nodes
      t.dir.set(n[3]!, n[4]!, n[5]!)
      // Nothing that is not a place may come into the hand: it would stay there for good.
      if (!Number.isFinite(t.dir.x + t.dir.y + t.dir.z)) t.dir.copy(rig.tip).z -= 1
      if (!Number.isFinite(reel.current.quaternion.w)) reel.current.quaternion.identity()
      rig.root.localToWorld(t.dir).applyMatrix4(camera.matrixWorldInverse).sub(reel.current.position)
      // Lean toward the line, as a wrist would; the last bend happens at the eye.
      t.dir.z = -Math.max(Math.hypot(t.dir.x, t.dir.y, t.dir.z), 0.01)
      t.dir.x = MathUtils.clamp(t.dir.x / -t.dir.z, -0.5, 0.35) - 0.12
      t.dir.y = MathUtils.clamp(t.dir.y / -t.dir.z, -0.2, 0.3)
      t.dir.z = -1
      t.aim.setFromUnitVectors(FORWARD, t.dir.normalize())
      reel.current.quaternion.slerp(t.aim, 1 - Math.exp(-delta * 10))
      t.pulled += ((rig.session.reel === 'in' ? 1 : 0) - t.pulled) * (1 - Math.exp(-delta * 9))
      const size = MathUtils.clamp(halfW / 0.55, 0.75, 1.25)
      reel.current.scale.setScalar(size)
      reel.current.position.set(
        halfW * (0.34 - 0.05 * heft.reach) + 0.004 * heft.shake * Math.sin(state.clock.elapsedTime * 67),
        -halfH * 0.42 - 0.075 * size - 0.02 * t.pulled + 0.05 * heft.reach + 0.03 * heft.jolt + 0.005 * heft.shake * Math.sin(state.clock.elapsedTime * 83),
        -0.8 + 0.1 * t.pulled - 0.2 * heft.reach - 0.07 * heft.jolt)
      eyeOf(0, t.dir).multiplyScalar(size).applyQuaternion(reel.current.quaternion).add(reel.current.position)
      rig.tip.copy(t.dir.applyMatrix4(group.matrix))
      rig.hudPose ??= { position: new Vector3(), quaternion: new Quaternion() }
      rig.hudPose.position.copy(reel.current.position).applyMatrix4(group.matrix)
      rig.hudPose.quaternion.setFromRotationMatrix(group.matrix).multiply(reel.current.quaternion)
    }

    // The figures are always there, so they take the edge; the window, there only while the
    // kite is out of view, comes below them. Upright phone: centred, clear of both thumbs.
    // Wide screen: top left, clear of the crosshair.
    const wide = camera.aspect > 1
    const radius = Math.min(halfW * 0.42, halfH * (wide ? 0.25 : 0.27))
    const statusSize = wide ? radius * 2.3 : unit * 0.72
    const statusY = halfH * (1 - raised - 2 * Math.min(0.15, BUTTONS / state.size.height)) - statusSize * 0.13
    const scopeY = statusY - statusSize * 0.17 - radius * 1.32
    const scopeX = wide ? radius * 1.7 - halfW : 0
    if (scope.current) {
      scope.current.visible = t.open > 0.02 && watching
      scope.current.position.set(scopeX, scopeY, -1)
      scope.current.scale.setScalar(radius * t.open)
    }
    if (arrow.current) {
      // Which way to look to find it. Behind the player, point to the shorter side.
      const angle = t.view.z > 0
        ? (t.view.x >= 0 ? 0 : Math.PI)
        : Math.atan2(t.view.y, t.view.x)
      arrow.current.position.set(Math.cos(angle) * 1.2, Math.sin(angle) * 1.2, 0)
      arrow.current.rotation.z = angle - Math.PI / 2
    }
    status.current?.position.set(scopeX, statusY, -1)
    status.current?.scale.setScalar(statusSize)
    if (!rig.viewModel && !sending) rig.aimed = null
    else if (t.frame % 3 === 0) rig.aimed = aimAt(t.ray, camera, interactableObjects)
    const words = CONTROL_WORDS[detectFlatDevice()]
    const held = t.holder.next(newsOf(rig) || fightHint(rig) || knotHint(rig) || hintFor(rig.session, words) || wayBack(rig), rig.session.sim.time)
    const doing = rig.pulls.has('flat') ? 'pull' : rig.tool ?? (rig.lineHold ? 'line' : '')
    if (doing !== t.doing) { t.doing = doing; t.since = 0 }
    t.since += delta
    const how = doing === 'pull' ? `${words.drop}：はなす` : doing === 'glasses' ? `${detectFlatDevice() === 'mobile' ? '2本の指' : 'ホイール'}か${words.use}：倍率　${words.drop}：はなす`
      : doing === 'wheel' ? `${words.drop}：はなす`
      : sending ? `${words.use}：写真　長押し：見ている方を写す　${detectFlatDevice() === 'mobile' ? '2本の指' : 'ホイール'}：ズーム${rig.cameras > 1 ? '　2回押す：カメラ切りかえ' : ''}`
      : doing === 'line' && held === '' ? `${words.use}を長押し：たぐる　${words.drop}：はなす` : null
    // What the thing in hand is for need be said only once, when it has been taken up.
    const tool = how === null || t.since < READ ? how : doing === 'line' ? held : ''
    const next = !guides ? '' : rig.aimed ? `${words.use}：${String(rig.aimed.userData.interactionText ?? 'えらぶ')}` : tool ?? held
    // Full-width glyphs are one em each: shrink a long hint to fit. Wide screen: along the top, beside the
    // figures and centred if there is room, as XRift's microphone button is in the middle at the bottom.
    const from = wide ? scopeX + statusSize * 0.58 : -halfW * 0.96, ems = next.length + 1.2
    const hintSize = Math.min(unit * 0.075, (halfW * 0.96 - from) / ems)
    hintGroup.current?.position.set(
      wide ? Math.max(0, from + hintSize * ems / 2) : 0,
      wide ? statusY : MathUtils.lerp(statusY - statusSize * 0.3, scopeY - radius * 1.32 - unit * 0.06, t.open), -1)
    hintGroup.current?.scale.setScalar(hintSize)
    if (next !== hint) setHint(next)

    // Every other frame is plenty for a small window.
    t.frame += 1
    if (t.open > 0.02 && t.frame % 2 === 0) {
      const distance = t.eye.distanceTo(t.kite)
      t.lens.position.copy(t.eye)
      // All of it, however large it is.
      const { noseY, tailY, wings } = KITES[rig.design.shape], half = Math.max(1.8, 1.45 * rig.design.size * Math.max(noseY, -tailY, ...wings.map((w) => w.x[1])))
      t.lens.fov = MathUtils.clamp(MathUtils.radToDeg(2 * Math.atan(half / Math.max(1, distance))), 4, 80)
      t.lens.updateProjectionMatrix()
      t.lens.lookAt(t.kite)
      const { gl, scene } = state
      renderView(gl, scene, t.lens, target)
    }
  })

  const flat = { depthTest: false, depthWrite: false, transparent: true, fog: false, toneMapped: false }
  return (
    <group ref={hud} matrixAutoUpdate={false} visible={false}>
      <group ref={reel}><ReelModel view={rig} /></group>
      <group ref={scope}>
        <mesh renderOrder={1000}>
          <circleGeometry args={[1.05, 48]} />
          <meshBasicMaterial color="#fdf8ec" {...flat} />
        </mesh>
        <mesh renderOrder={1001}>
          <circleGeometry args={[1, 48]} />
          <meshBasicMaterial key={String(real)} map={target.texture} {...flat} toneMapped={real} />
        </mesh>
        <mesh ref={arrow} renderOrder={1001}>
          <circleGeometry args={[0.13, 3, Math.PI / 2]} />
          <meshBasicMaterial color="#f7b733" {...flat} />
        </mesh>
      </group>
      {/* Only text waits for the font; suspending the whole HUD would mount it after Simulate. */}
      <group ref={status}><Suspense fallback={null}><StatusPanel rig={rig} overlay /></Suspense></group>
      <group ref={hintGroup}><Suspense fallback={null}>
        <mesh renderOrder={1001} visible={hint !== ''}>
          <planeGeometry args={[hint.length + 1.2, 1.9]} />
          <meshBasicMaterial color="#22313a" opacity={0.55} {...flat} />
        </mesh>
        <Text
          font={`${baseUrl}${FONT_PATH}`} fontSize={1} color="#ffe49a" outlineColor="#22313a" outlineWidth="9%"
          anchorX="center" anchorY="middle" renderOrder={1002}
          material-depthTest={false} material-fog={false} material-toneMapped={false}
        >{hint}</Text>
      </Suspense></group>
    </group>
  )
}
