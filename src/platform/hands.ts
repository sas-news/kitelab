import type { PerspectiveCamera, WebGLRenderer } from 'three'
import { Matrix4, Quaternion, Ray, Vector3 } from 'three'
import type { HapticGamepad } from './haptics'

export type Side = 'left' | 'right'
export const other = (side: Side): Side => (side === 'left' ? 'right' : 'left')

export interface Hand {
  tracked: boolean
  /** Palm, in world space. */
  readonly position: Vector3
  readonly quaternion: Quaternion
  /** The beam the platform shows, in world space. */
  readonly ray: Ray
  /** Which way the headset says the controller points; tools lie in the hand by this. */
  readonly aim: Quaternion
  /** Fist closed, with the platform's own thresholds. */
  grip: boolean
  trigger: number
  /** Its stick, up and to the right positive. */
  readonly stick: { x: number; y: number }
  gamepad: HapticGamepad | null
}

const PRESS = 0.6, RELEASE = 0.3
/**
 * XRift's beam leaves a controller from the palm, 45° down from the way the grip points, and not
 * along the ray the headset gives. Whoever wants to know what is being pointed at has to go by
 * the beam that is seen. Bare hands do point along the headset's ray.
 */
const BEAM = new Vector3(0, 0, -1).applyAxisAngle(new Vector3(1, 0, 0), -Math.PI / 4)

/** Both VR controllers, read directly: XRift tells a world about the holding hand only. */
export class Hands {
  readonly left = createHand()
  readonly right = createHand()
  private readonly pose = new Matrix4()
  private readonly scale = new Vector3()

  update(gl: WebGLRenderer, camera: PerspectiveCamera): void {
    this.left.tracked = false
    this.right.tracked = false
    const frame = gl.xr.isPresenting ? gl.xr.getFrame() : null
    const space = gl.xr.getReferenceSpace()
    if (frame && space) {
      // three itself places the headset under the camera's parent; hands belong there too.
      camera.parent?.updateWorldMatrix(true, false)
      for (const source of frame.session.inputSources) {
        if (source.handedness === 'none' || !source.gripSpace) continue
        const found = frame.getPose(source.gripSpace, space)
        if (!found) continue
        const hand = this[source.handedness]
        this.pose.fromArray(found.transform.matrix)
        if (camera.parent) this.pose.premultiply(camera.parent.matrixWorld)
        this.pose.decompose(hand.position, hand.quaternion, this.scale)
        hand.tracked = true
        hand.ray.origin.copy(hand.position)
        hand.ray.direction.copy(BEAM).applyQuaternion(hand.quaternion)
        const aim = frame.getPose(source.targetRaySpace, space)
        if (aim) {
          this.pose.fromArray(aim.transform.matrix)
          if (camera.parent) this.pose.premultiply(camera.parent.matrixWorld)
          if (source.hand) { hand.ray.origin.setFromMatrixPosition(this.pose); hand.ray.direction.set(0, 0, -1).transformDirection(this.pose) }
          hand.aim.setFromRotationMatrix(this.pose)
        }
        const squeeze = source.gamepad?.buttons[1]?.value ?? 0
        hand.grip = squeeze > (hand.grip ? RELEASE : PRESS)
        hand.trigger = source.gamepad?.buttons[0]?.value ?? 0
        hand.stick.x = source.gamepad?.axes[2] ?? 0
        hand.stick.y = -(source.gamepad?.axes[3] ?? 0)
        hand.gamepad = (source.gamepad as HapticGamepad | undefined) ?? null
      }
    }
    for (const hand of [this.left, this.right]) if (!hand.tracked) { hand.grip = false; hand.stick.x = 0; hand.stick.y = 0 }
  }
}

function createHand(): Hand {
  return { tracked: false, position: new Vector3(), quaternion: new Quaternion(), ray: new Ray(), aim: new Quaternion(), grip: false, trigger: 0, stick: { x: 0, y: 0 }, gamepad: null }
}
