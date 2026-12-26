import { createContext, useContext } from 'react'

/** `real` is the beta: sunlight, shadows, sky, terrain and grass computed in shaders. */
export type Graphics = 'normal' | 'real'
export type Hour = 'morning' | 'noon' | 'evening'
export interface Look { graphics: Graphics; hour: Hour }

export const LookContext = createContext<Look>({ graphics: 'normal', hour: 'noon' })
export const useLook = () => useContext(LookContext)

export const HOURS: Readonly<Record<Hour, {
  label: string
  /** Where the sun stands. */
  sun: [number, number, number]
  sunColor: string
  sunPower: number
  zenith: string
  horizon: string
  glow: number
  /** Sky light on grass and leaves. */
  fill: number
}>> = {
  morning: { label: '朝', sun: [0.75, 0.42, 0.5], sunColor: '#ffdcae', sunPower: 3.6, zenith: '#2f6fb8', horizon: '#cfdfe8', glow: 0.5, fill: 1.1 },
  noon: { label: '昼', sun: [0.45, 0.82, 0.38], sunColor: '#fff4e2', sunPower: 4.2, zenith: '#1c5fb4', horizon: '#b4d2ea', glow: 0.3, fill: 0.9 },
  evening: { label: '夕方', sun: [-0.62, 0.17, -0.76], sunColor: '#ff9a55', sunPower: 3.4, zenith: '#34528c', horizon: '#f0b48a', glow: 1, fill: 1.7 },
}
export const HOUR_ORDER: readonly Hour[] = ['noon', 'evening', 'morning']
