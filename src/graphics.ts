import { createContext, useContext } from 'react'
import { COLORS } from './constants'

/** What one gets unless the device is too slow is `real`: it draws the same land under a computed sky: light by the hour, clouds with depth, shadows, and grass that moves. */
export type Graphics = 'normal' | 'real'
export type Hour = 'morning' | 'noon' | 'evening' | 'night'
/** `hour` is the same for everybody here; the rest is each player's own. */
export interface Look { graphics: Graphics; hour: Hour; /** Words on what to press and do next. */ guides: boolean }

export const LookContext = createContext<Look>({ graphics: 'real', hour: 'noon', guides: true })
export const useLook = () => useContext(LookContext)
/** How bright things are that are drawn without light: thread, tails, cloth. As much as falls on them at that hour, so that only what shines by itself is bright at night. */
export const useNight = (): boolean => { const { hour } = useLook(); return HOURS[hour].night }
export const useDim = (): number => { const { hour } = useLook(); return HOURS[hour].dim }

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

export const isHour = (value: unknown): value is Hour => HOUR_ORDER.includes(value as Hour)

/** The same hours for the plain graphics, whose sky is painted and not reckoned out. */
export interface PlainLight {
  sunAt: Triple
  sun: Triple
  sky: Triple
  /** Air over the horizon, the same toward the sun, and the sky overhead. */
  haze: string
  glow: string
  top: string
  /** Clouds in the light, clouds in their own shade, and the shine round the sun; linear. */
  cloud: Triple
  shade: Triple
  shine: Triple
  /** For things lit by three's lamps: from above, from below, how much; and the sun's. */
  dome: readonly [string, string, number]
  lamp: readonly [string, number]
}
export const PLAIN: Readonly<Record<Hour, PlainLight>> = {
  morning: {
    sunAt: sunOf(HOURS.morning), sun: [1.3, 1.0, 0.68], sky: [0.4, 0.45, 0.54], haze: '#e9dccb', glow: '#ffd9a0', top: '#6fa3d6',
    cloud: [1, 0.9, 0.78], shade: [0.6, 0.62, 0.72], shine: [1, 0.8, 0.5], dome: ['#e2e6f2', '#8a9a62', 1.45], lamp: ['#ffdcae', 1.7],
  },
  noon: {
    sunAt: [0.62, 0.62, 0.48], sun: [1.35, 1.25, 1.06], sky: [0.42, 0.52, 0.64], haze: COLORS.horizon, glow: '#fff3d6', top: COLORS.skyTop,
    cloud: [1, 0.99, 0.97], shade: [0.66, 0.73, 0.82], shine: [1, 0.9, 0.7], dome: ['#dcefff', '#87a35f', 1.7], lamp: ['#fff3dc', 1.9],
  },
  evening: {
    sunAt: sunOf(HOURS.evening), sun: [1.25, 0.6, 0.27], sky: [0.34, 0.31, 0.4], haze: '#e8a981', glow: '#ff9a4a', top: '#4a5f9c',
    cloud: [1, 0.55, 0.32], shade: [0.36, 0.3, 0.42], shine: [1, 0.6, 0.28], dome: ['#b9a8c4', '#6b6a48', 1.15], lamp: ['#ff9d5c', 1.5],
  },
  night: {
    sunAt: sunOf(HOURS.night), sun: [0.085, 0.11, 0.17], sky: [0.022, 0.032, 0.058], haze: '#1c2b46', glow: '#2b3f62', top: '#070d20',
    cloud: [0.055, 0.07, 0.11], shade: [0.016, 0.022, 0.042], shine: [0, 0, 0], dome: ['#7f9ccb', '#1c2a24', 0.13], lamp: ['#a9c3f0', 0.16],
  },
}
