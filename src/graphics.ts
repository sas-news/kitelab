import { createContext, useContext } from 'react'

/** `real` is the beta: a photographed field all round, with real shadows and grass that moves. */
export type Graphics = 'normal' | 'real'
export type Hour = 'morning' | 'noon' | 'evening'
export interface Look { graphics: Graphics; hour: Hour }

export const LookContext = createContext<Look>({ graphics: 'normal', hour: 'noon' })
export const useLook = () => useContext(LookContext)

export interface Scene {
  label: string
  /** 360° photograph in public/, from the zenith down to just below the horizon. */
  photo: string
  /** Turns the photograph so that its sun stands well for a kite downwind (−z). */
  turn: number
  /** Where the sun is in it: across (0–1) and up (radians). */
  sunAt: [number, number]
  sunColor: string
  sunPower: number
  /** Light from the photograph on everything that is not part of it. */
  ambient: number
  /** Linear colour of its grass, far off and nearby, so that ours continues it. */
  far: [number, number, number]
  near: [number, number, number]
  /** How much light is left in a shadow. */
  shade: number
}
const DEG = Math.PI / 180

export const HOURS: Readonly<Record<Hour, Scene>> = {
  morning: {
    label: '朝', photo: 'sky-morning.jpg', turn: 45 * DEG, sunAt: [0.5935, 7 * DEG], sunColor: '#ffd9a0', sunPower: 3, ambient: 1,
    far: [0.157, 0.158, 0.066], near: [0.105, 0.115, 0.046], shade: 0.5,
  },
  noon: {
    label: '昼', photo: 'sky-noon.jpg', turn: 100 * DEG, sunAt: [0.6018, 24.7 * DEG], sunColor: '#fff1dc', sunPower: 3, ambient: 1.3,
    far: [0.1, 0.153, 0.047], near: [0.078, 0.145, 0.037], shade: 0.42,
  },
  evening: {
    label: '夕方', photo: 'sky-evening.jpg', turn: -88 * DEG, sunAt: [0.6, 6 * DEG], sunColor: '#ffb27a', sunPower: 1.6, ambient: 1.4,
    far: [0.077, 0.115, 0.044], near: [0.066, 0.09, 0.038], shade: 0.7,
  },
}
export const HOUR_ORDER: readonly Hour[] = ['noon', 'evening', 'morning']

/** Direction toward the sun, once the photograph is turned. */
export function sunOf({ turn, sunAt: [u, up] }: Scene): [number, number, number] {
  const round = (u - 0.5) * Math.PI * 2 + turn
  return [Math.cos(up) * Math.sin(round), Math.sin(up), -Math.cos(up) * Math.cos(round)]
}
