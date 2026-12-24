export interface XRControllerSample {
  handedness: 'left' | 'right'
  position: { x: number; y: number; z: number } | null
  orientation: { x: number; y: number; z: number; w: number } | null
  trigger: number
  squeeze: number
  stickX: number
  stickY: number
  stickPressed: boolean
  gamepad: Gamepad | null
}

const buttonValue = (gamepad: Gamepad | null, index: number): number => {
  const button = gamepad?.buttons[index]
  if (!button) return 0
  return button.value || (button.pressed ? 1 : 0)
}

const axisValue = (gamepad: Gamepad | null, index: number): number =>
  gamepad?.axes[index] ?? 0

/**
 * Reads the standard WebXR gamepad mapping without depending on XRift internals.
 * xr-standard: buttons 0=trigger, 1=squeeze, 3=thumbstick; axes 2/3=thumbstick.
 * Pose is expressed in the WebXR reference space; the rendering adapter converts
 * it to the world group's local space before passing it to KPE.
 */
export function sampleWebXRControllers(
  frame: XRFrame,
  referenceSpace: XRReferenceSpace,
): XRControllerSample[] {
  const samples: XRControllerSample[] = []

  for (const source of frame.session.inputSources) {
    if (source.handedness !== 'left' && source.handedness !== 'right') continue

    const gamepad = source.gamepad ?? null
    const space = source.gripSpace ?? source.targetRaySpace
    let position: XRControllerSample['position'] = null
    let orientation: XRControllerSample['orientation'] = null

    if (space) {
      try {
        const pose = frame.getPose(space, referenceSpace)
        if (pose) {
          const p = pose.transform.position
          const q = pose.transform.orientation
          position = { x: p.x, y: p.y, z: p.z }
          orientation = { x: q.x, y: q.y, z: q.z, w: q.w }
        }
      } catch {
        // A stale input space must not stop physics or the render loop.
      }
    }

    samples.push({
      handedness: source.handedness,
      position,
      orientation,
      trigger: buttonValue(gamepad, 0),
      squeeze: buttonValue(gamepad, 1),
      stickX: axisValue(gamepad, 2),
      stickY: axisValue(gamepad, 3),
      stickPressed: buttonValue(gamepad, 3) > 0.5,
      gamepad,
    })
  }

  return samples
}
