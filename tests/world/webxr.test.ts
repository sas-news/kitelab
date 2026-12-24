import { describe, expect, it, vi } from 'vitest'
import { sampleWebXRControllers } from '../../src/platform/webxr'

function makeFrame(handedness: 'left' | 'right', throwPose = false): XRFrame {
  const gamepad = {
    buttons: [
      { value: 0.75, pressed: true },
      { value: 0.5, pressed: true },
      { value: 0, pressed: false },
      { value: 1, pressed: true },
    ],
    axes: [0, 0, 0.25, -0.5],
  } as unknown as Gamepad
  const source = {
    handedness,
    gamepad,
    gripSpace: {},
    targetRaySpace: {},
  } as unknown as XRInputSource
  return {
    session: { inputSources: [source] },
    getPose: throwPose ? vi.fn(() => { throw new Error('stale space') }) : vi.fn(() => ({
      transform: {
        position: { x: 1, y: 2, z: 3, w: 1 },
        orientation: { x: 0, y: 0, z: 0, w: 1 },
      },
    })),
  } as unknown as XRFrame
}

describe('sampleWebXRControllers', () => {
  it('reads xr-standard buttons, axes, handedness, and grip pose', () => {
    const frame = makeFrame('left')
    const samples = sampleWebXRControllers(frame, {} as XRReferenceSpace)
    expect(samples).toHaveLength(1)
    expect(samples[0]).toMatchObject({
      handedness: 'left',
      position: { x: 1, y: 2, z: 3 },
      orientation: { x: 0, y: 0, z: 0, w: 1 },
      trigger: 0.75,
      squeeze: 0.5,
      stickX: 0.25,
      stickY: -0.5,
      stickPressed: true,
    })
  })

  it('contains stale-space errors without stopping other input', () => {
    const samples = sampleWebXRControllers(makeFrame('right', true), {} as XRReferenceSpace)
    expect(samples[0]?.position).toBeNull()
    expect(samples[0]?.trigger).toBe(0.75)
  })
})
