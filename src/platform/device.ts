export type Device = 'desktop' | 'mobile' | 'vr'

export interface ControlWords {
  grab: string
  use: string
  /** Letting go of what is in the hand. */
  drop: string
  /** Both hands are free to work the reel. */
  twoHands?: boolean
}

/** The buttons XRift itself shows or documents for grab / use on each device. */
export const CONTROL_WORDS: Record<Device, ControlWords> = {
  desktop: { grab: 'G キー', use: 'クリック', drop: 'G キー' },
  mobile: { grab: '「掴む」ボタン', use: '「使う」ボタン', drop: '「離す」ボタン' },
  vr: { grab: 'グリップ', use: 'トリガー', drop: 'グリップをゆるめる', twoHands: true },
}

/** Same rule as the platform: anything without a precise pointer is touch. */
export function detectFlatDevice(): Exclude<Device, 'vr'> {
  if (typeof window === 'undefined' || !window.matchMedia) return 'desktop'
  return window.matchMedia('(hover: hover) and (pointer: fine)').matches ? 'desktop' : 'mobile'
}
