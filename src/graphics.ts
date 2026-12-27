import { createContext, useContext } from 'react'

/** `real` draws the same land under a computed sky: light by the hour, clouds with depth, shadows, and grass that moves. */
export type Graphics = 'normal' | 'real'
export type Hour = 'morning' | 'noon' | 'evening' | 'night'
export interface Look { graphics: Graphics; hour: Hour; /** Words on what to press and do next. */ guides: boolean }

export const LookContext = createContext<Look>({ graphics: 'normal', hour: 'noon', guides: true })
export const useLook = () => useContext(LookContext)
/** How bright things are that are drawn without light: thread, tails, cloth. As much as falls on them at that hour, so that only what shines by itself is bright at night. */
export const useNight = (): boolean => { const { graphics, hour } = useLook(); return graphics === 'real' && HOURS[hour].night }
export const useDim = (): number => { const { graphics, hour } = useLook(); return graphics === 'real' ? HOURS[hour].dim : 1 }

type Triple = readonly [number, number, number]
/** One hour of the day. Sky, land, grass and kites are all lit from this one table, so that none can differ from the rest. */
export interface Daylight {
  label: string
  /** Where the sun stands, or the moon: degrees round from −z toward +x, and up. */
  at: readonly [number, number]
  /** What a white surface gives back that faces it, and what it gives back of the rest of the sky; linear. */
  sun: Triple
  sky: Triple
  /** How bright the computed air comes out. */
  exposure: number
  /** Colour of the light that has come a long way through it, near the horizon. */
  tint: Triple
  /** How hazy the air is: near the sun for the sky, and over distance for the land. */
  dust: number
  thick: number
  /** How much of the sky is clouded, from 0 (clear) to 1. */
  cover: number
  dim: number
  night: boolean
}

export const HOURS: Readonly<Record<Hour, Daylight>> = {
  morning: { label: '朝', at: [78, 13], sun: [1.35, 0.92, 0.55], sky: [0.3, 0.36, 0.47], exposure: 0.04, tint: [1.08, 0.97, 0.92], dust: 1.8, thick: 1.2, cover: 0.4, dim: 0.8, night: false },
  noon: { label: '昼', at: [128, 50], sun: [1.42, 1.32, 1.16], sky: [0.3, 0.4, 0.55], exposure: 0.032, tint: [0.97, 1, 1.05], dust: 0.8, thick: 0.55, cover: 0.42, dim: 1, night: false },
  // Low over the sea, where the kites' cameras look.
  evening: { label: '夕方', at: [-42, 5], sun: [1.45, 0.66, 0.27], sky: [0.3, 0.29, 0.38], exposure: 0.042, tint: [1.3, 0.8, 0.62], dust: 1.6, thick: 0.85, cover: 0.55, dim: 0.62, night: false },
  night: { label: '夜', at: [38, 33], sun: [0.075, 0.095, 0.14], sky: [0.018, 0.025, 0.045], exposure: 0.0016, tint: [0.62, 0.86, 1.5], dust: 1, thick: 0.9, cover: 0.35, dim: 0.055, night: true },
}
export const HOUR_ORDER: readonly Hour[] = ['noon', 'evening', 'night', 'morning']

/** Direction toward the sun. */
export function sunOf({ at: [round, up] }: Daylight): [number, number, number] {
  const a = round * Math.PI / 180, e = up * Math.PI / 180
  return [Math.sin(a) * Math.cos(e), Math.sin(e), -Math.cos(a) * Math.cos(e)]
}
