export interface HapticPhysicsState {
  tensionN: number
  gustSpeed: number
  angularSpeed: number
  slack: boolean
  paused: boolean
}

interface HapticActuatorLike {
  pulse?: (intensity: number, durationMs: number) => Promise<boolean>
}

interface VibrationActuatorLike {
  effects?: readonly string[]
  playEffect?: (
    type: 'dual-rumble',
    params: {
      duration: number
      startDelay: number
      strongMagnitude: number
      weakMagnitude: number
    },
  ) => Promise<unknown>
}

export interface HapticGamepadLike {
  hapticActuators?: readonly HapticActuatorLike[]
  vibrationActuator?: VibrationActuatorLike
}

export type HapticResult =
  | 'unavailable'
  | 'muted'
  | 'idle'
  | 'rate-limited'
  | 'dual-rumble'
  | 'legacy-pulse'
  | 'error'

const clamp01 = (value: number): number => Math.min(1, Math.max(0, value))

/**
 * Maps physics state to short vibration pulses. This is tactile feedback, not
 * force feedback: it cannot reproduce the actual force or impedance of a reel.
 * Standard dual-rumble is preferred; legacy pulse() is only a capability-detected
 * fallback because MDN marks it non-standard and deprecated.
 */
export class PhysicsHaptics {
  private lastPulseAt = -Infinity
  private wasSlack = false
  private lastResult: HapticResult = 'unavailable'

  get result(): HapticResult {
    return this.lastResult
  }

  reset(): void {
    this.lastPulseAt = -Infinity
    this.wasSlack = false
    this.lastResult = 'unavailable'
  }

  update(gamepad: HapticGamepadLike | null, state: HapticPhysicsState, nowMs: number): HapticResult {
    if (state.paused) {
      this.lastResult = 'muted'
      return this.lastResult
    }
    if (!gamepad) {
      this.lastResult = 'unavailable'
      return this.lastResult
    }

    const slackEdge = state.slack && !this.wasSlack
    this.wasSlack = state.slack
    if (nowMs - this.lastPulseAt < 90) {
      this.lastResult = 'rate-limited'
      return this.lastResult
    }

    const tension = clamp01(state.tensionN / 30)
    const gust = clamp01(state.gustSpeed / 8)
    const instability = clamp01(state.angularSpeed / 6)
    let intensity = Math.min(1, tension * 0.6 + gust * 0.25 + instability * 0.25)
    if (state.slack) intensity *= 0.12
    if (slackEdge) intensity = Math.max(intensity, 0.22)
    if (intensity < 0.025) {
      this.lastResult = 'idle'
      return this.lastResult
    }

    const duration = slackEdge ? 55 : Math.round(65 + intensity * 65)
    const actuator = gamepad.vibrationActuator
    const supportsDualRumble =
      typeof actuator?.playEffect === 'function' &&
      (!actuator.effects || actuator.effects.includes('dual-rumble'))
    const legacyPulse = gamepad.hapticActuators?.[0]?.pulse

    try {
      if (supportsDualRumble && actuator?.playEffect) {
        void actuator.playEffect('dual-rumble', {
          duration,
          startDelay: 0,
          strongMagnitude: intensity * 0.85,
          weakMagnitude: intensity,
        }).catch(() => undefined)
        this.lastResult = 'dual-rumble'
      } else if (legacyPulse) {
        void legacyPulse(intensity, duration).catch(() => undefined)
        this.lastResult = 'legacy-pulse'
      } else {
        this.lastResult = 'unavailable'
        return this.lastResult
      }
      this.lastPulseAt = nowMs
    } catch {
      this.lastResult = 'error'
    }
    return this.lastResult
  }
}
