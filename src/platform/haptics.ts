interface PulseActuator { pulse?: (intensity: number, durationMs: number) => Promise<unknown> }
interface RumbleActuator {
  playEffect?: (type: 'dual-rumble', params: {
    duration: number; startDelay: number; strongMagnitude: number; weakMagnitude: number
  }) => Promise<unknown>
}
export interface HapticGamepad {
  hapticActuators?: readonly PulseActuator[]
  vibrationActuator?: RumbleActuator | null
}

const INTERVAL_MS = 80

/**
 * Turns line pull into vibration. A steady pull is a faint hum, a sudden tug
 * is a thump, and line running over the spool ticks. A vibration motor cannot
 * pull on the hand, so changes are exaggerated and steady force is kept quiet.
 */
export class LineHaptics {
  private last = -Infinity
  private slowTension = 0
  private lineTicks = 0

  /** Pure mapping, separated so that it can be tested. */
  intensity(tension: number, lineLength: number): number {
    const tug = Math.max(0, tension - this.slowTension)
    this.slowTension += (tension - this.slowTension) * 0.12
    const ticks = Math.floor(lineLength / 0.25)
    const ticked = ticks !== this.lineTicks
    this.lineTicks = ticks
    if (tension < 0.5 && !ticked) return 0
    const value = Math.min(0.22, tension * 0.006) + Math.min(0.7, tug * 0.06) + (ticked ? 0.15 : 0)
    return Math.min(1, value)
  }

  update(gamepad: HapticGamepad | null | undefined, tension: number, lineLength: number, now: number): void {
    if (now - this.last < INTERVAL_MS) return
    this.last = now
    const strength = this.intensity(tension, lineLength)
    if (strength >= 0.03) pulse(gamepad, strength, INTERVAL_MS)
  }
}

/** The phone itself, where it can shake (Android; iPhones do not let a page do that). */
export function buzz(duration: number): void {
  try { navigator.vibrate?.(Math.round(duration)) } catch { /* not allowed before the first touch */ }
}

export function pulse(gamepad: HapticGamepad | null | undefined, strength: number, duration: number): void {
  const actuator = gamepad?.hapticActuators?.[0]
  // Quest Browser exposes hapticActuators; call through the object to keep `this`.
  if (typeof actuator?.pulse === 'function') {
    void actuator.pulse(strength, duration).catch(() => undefined)
  } else if (typeof gamepad?.vibrationActuator?.playEffect === 'function') {
    void gamepad.vibrationActuator.playEffect('dual-rumble', {
      duration, startDelay: 0, strongMagnitude: strength * 0.7, weakMagnitude: strength,
    }).catch(() => undefined)
  }
}
