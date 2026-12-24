import type { ControlInput } from '@kitelab/kpe'

export const REEL_CLICK_METERS = 0.5
export const REEL_CLICK_SECONDS = 0.25
export const REEL_CLICK_SPEED = REEL_CLICK_METERS / REEL_CLICK_SECONDS

interface ControllerControlState {
  stickY: number
  trigger: number
}

export interface ControlFrame {
  delta: number
  maxReelSpeed: number
  brakeToggle: boolean
  keys: ReadonlySet<string>
  left?: ControllerControlState
  right?: ControllerControlState
}

/** A short, deterministic reel pulse for click/tap/click-only Interactable buttons. */
export class ReelPulse {
  private remainingSeconds = 0
  private speed = 0

  trigger(speed: number, durationSeconds: number): void {
    if (!Number.isFinite(speed) || !Number.isFinite(durationSeconds) || durationSeconds <= 0) {
      throw new RangeError('Pulse speed must be finite and duration must be positive')
    }
    this.speed = speed
    this.remainingSeconds = Math.min(1, this.remainingSeconds + durationSeconds)
  }

  update(delta: number): number {
    if (this.remainingSeconds <= 0) return 0
    this.remainingSeconds = Math.max(0, this.remainingSeconds - Math.max(0, delta))
    return this.remainingSeconds > 0 ? this.speed : 0
  }

  stop(): void {
    this.remainingSeconds = 0
    this.speed = 0
  }
}

export function applyStickDeadzone(value: number, deadzone = 0.15): number {
  if (!Number.isFinite(value)) return 0
  const magnitude = Math.abs(value)
  if (magnitude <= deadzone) return 0
  const scaled = (magnitude - deadzone) / (1 - deadzone)
  return Math.sign(value) * Math.min(1, scaled)
}

/**
 * One mapping shared by desktop and VR. Continuous input is spring-return;
 * click input is a short pulse. No attitude or angular-velocity command exists.
 */
export class ControlMapper {
  readonly pulse = new ReelPulse()

  triggerReelStep(direction: 'out' | 'in'): void {
    this.pulse.trigger(direction === 'out' ? REEL_CLICK_SPEED : -REEL_CLICK_SPEED, REEL_CLICK_SECONDS)
  }

  triggerTug(): void {
    this.pulse.trigger(-4, 0.15)
  }

  stop(): void {
    this.pulse.stop()
  }

  map(frame: ControlFrame): ControlInput {
    let continuousReel = 0
    let continuousActive = false
    if (frame.keys.has('ArrowUp')) {
      continuousReel -= 3
      continuousActive = true
    }
    if (frame.keys.has('ArrowDown')) {
      continuousReel += 3
      continuousActive = true
    }
    if (frame.keys.has('KeyT')) {
      continuousReel -= 4
      continuousActive = true
    }

    let vrBrake = 0
    if (frame.left) {
      const stick = applyStickDeadzone(frame.left.stickY)
      if (stick !== 0) {
        // xr-standard forward is negative: forward pays out, backward reels in.
        continuousReel += -2 * stick
        continuousActive = true
      }
      vrBrake = frame.left.trigger
    }
    if (frame.right && frame.right.trigger > 0.05) {
      continuousReel -= 2 * frame.right.trigger
      continuousActive = true
    }

    if (continuousActive) this.pulse.stop()
    const reelSpeed = continuousActive ? continuousReel : this.pulse.update(frame.delta)
    const brake = Math.max(
      frame.brakeToggle ? 1 : 0,
      frame.keys.has('KeyB') ? 1 : 0,
      vrBrake,
    )
    return {
      reelSpeed: Math.min(frame.maxReelSpeed, Math.max(-frame.maxReelSpeed, reelSpeed)),
      brake: Math.min(1, Math.max(0, brake)),
      lineGuide: 0,
      trim: 0,
    }
  }
}
