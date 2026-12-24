import { describe, expect, it, vi } from 'vitest'
import { PhysicsHaptics, type HapticGamepadLike, type HapticPhysicsState } from '../../src/platform/haptics'

const state = (overrides: Partial<HapticPhysicsState> = {}): HapticPhysicsState => ({
  tensionN: 15,
  gustSpeed: 0,
  angularSpeed: 0,
  slack: false,
  paused: false,
  ...overrides,
})

describe('PhysicsHaptics', () => {
  it('prefers standard dual-rumble and maps tension to intensity', () => {
    const playEffect = vi.fn().mockResolvedValue('complete')
    const pulse = vi.fn().mockResolvedValue(true)
    const gamepad: HapticGamepadLike = {
      vibrationActuator: { effects: ['dual-rumble'], playEffect },
      hapticActuators: [{ pulse }],
    }
    const haptics = new PhysicsHaptics()
    expect(haptics.update(gamepad, state(), 1000)).toBe('dual-rumble')
    expect(playEffect).toHaveBeenCalledOnce()
    expect(pulse).not.toHaveBeenCalled()
    const params = playEffect.mock.calls[0]![1]
    expect(params.strongMagnitude).toBeGreaterThan(0)
    expect(params.weakMagnitude).toBeGreaterThan(params.strongMagnitude)
    expect(params.duration).toBeGreaterThan(0)
  })

  it('rate-limits repeated calls and falls back to legacy pulse only when needed', () => {
    const pulse = vi.fn().mockResolvedValue(true)
    const gamepad: HapticGamepadLike = { hapticActuators: [{ pulse }] }
    const haptics = new PhysicsHaptics()
    expect(haptics.update(gamepad, state(), 1000)).toBe('legacy-pulse')
    expect(haptics.update(gamepad, state(), 1010)).toBe('rate-limited')
    expect(pulse).toHaveBeenCalledOnce()
    expect(haptics.update(gamepad, state(), 1100)).toBe('legacy-pulse')
    expect(pulse).toHaveBeenCalledTimes(2)
  })

  it('uses a slack transition, mutes pause, and reports missing hardware', () => {
    const pulse = vi.fn().mockResolvedValue(true)
    const gamepad: HapticGamepadLike = { hapticActuators: [{ pulse }] }
    const haptics = new PhysicsHaptics()
    expect(haptics.update(gamepad, state({ tensionN: 0, slack: true }), 1000)).toBe('legacy-pulse')
    expect(pulse).toHaveBeenCalledOnce()
    expect(haptics.update(gamepad, state({ paused: true }), 2000)).toBe('muted')
    expect(haptics.update(null, state(), 3000)).toBe('unavailable')
    expect(haptics.update({}, state(), 4000)).toBe('unavailable')
    expect(pulse).toHaveBeenCalledOnce()
  })

  it('is deterministic for identical physics samples', () => {
    const first = vi.fn().mockResolvedValue(true)
    const second = vi.fn().mockResolvedValue(true)
    const a = new PhysicsHaptics()
    const b = new PhysicsHaptics()
    a.update({ hapticActuators: [{ pulse: first }] }, state({ tensionN: 12, angularSpeed: 2 }), 1000)
    b.update({ hapticActuators: [{ pulse: second }] }, state({ tensionN: 12, angularSpeed: 2 }), 1000)
    expect(first.mock.calls).toEqual(second.mock.calls)
  })
})
