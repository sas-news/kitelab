import { createContext, useContext } from 'react'

/** `real` is the beta: a photographed field all round, with real shadows and grass that moves. */
export type Graphics = 'normal' | 'real'
export type Hour = 'morning' | 'noon' | 'evening' | 'night'
export interface Look { graphics: Graphics; hour: Hour }

export const LookContext = createContext<Look>({ graphics: 'normal', hour: 'noon' })
export const useLook = () => useContext(LookContext)
/** How bright things are that are drawn without light: thread, tails, paper. */
export const useDim = (): number => { const { graphics, hour } = useLook(); return graphics === 'real' ? HOURS[hour].night ?? 1 : 1 }

export interface Scene {
  label: string
  /** 360° photograph in public/, from the zenith down to just below the horizon. */
  photo: string
  /** Height of trees and hills all round it, left to right: half degrees, from '0'. Only what is above drifts. */
  skyline: string
  /** Which stretches of it are trees, as parts of the width: these sway. */
  trees: [number, number][]
  /** How far off its trees stand, metres: they shift and grow as the player walks. */
  distance: number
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
  /** Stars, and the moon for a sun: they stay where they are, and what has no light of its own in the drawing is darkened by this. */
  night?: number
}
const DEG = Math.PI / 180

export const HOURS: Readonly<Record<Hour, Scene>> = {
  morning: {
    label: '朝', photo: 'sky-morning.jpg', trees: [[0.12, 0.24], [0.84, 0.93]], distance: 420,
    skyline: '66666666666666669999888788888777666666666666666666666666666666666666666666666666666666666666666666666666666888888888888766666666',
    turn: 45 * DEG, sunAt: [0.5935, 7 * DEG], sunColor: '#ffd9a0', sunPower: 3, ambient: 1,
    far: [0.157, 0.158, 0.066], near: [0.105, 0.115, 0.046], shade: 0.5,
  },
  noon: {
    label: '昼', photo: 'sky-noon.jpg', trees: [[0, 1]], distance: 95,
    skyline: 'AA@<666>>>>=<<<<6666666666<?@BBBB@@<76666666:==???BBBBB?@DRTY\\\\\\\\\\YTNELMMPRRSSSS_bdffffed]]^``bbbba[POOMNNOOOOMHA==>>>>?BBCDDDDB',
    turn: 100 * DEG, sunAt: [0.6018, 24.7 * DEG], sunColor: '#fff1dc', sunPower: 3, ambient: 1.3,
    far: [0.1, 0.153, 0.047], near: [0.078, 0.145, 0.037], shade: 0.42,
  },
  evening: {
    label: '夕方', photo: 'sky-evening.jpg', trees: [[0.14, 0.46]], distance: 260,
    skyline: '77766777777777666;;;====>>>?????????>>@@@@@>>><<<::::;;;;:9776777766666666666666666666666666666666666666666666666677777777766777',
    turn: -88 * DEG, sunAt: [0.6, 6 * DEG], sunColor: '#ffb27a', sunPower: 1.6, ambient: 1.4,
    far: [0.077, 0.115, 0.044], near: [0.066, 0.09, 0.038], shade: 0.7,
  },
  night: {
    label: '夜', photo: 'sky-night.jpg', trees: [], distance: 420,
    skyline: '77778755654446545455344544456553533332312111112121213443222352221222122111111111111111111111111122222233333337763222221125676777',
    turn: 0, sunAt: [0.5986, 17.2 * DEG], sunColor: '#c4d8ff', sunPower: 0.9, ambient: 1.1,
    far: [0.034, 0.0355, 0.0185], near: [0.026, 0.0275, 0.0145], shade: 0.55, night: 0.45,
  },
}
export const HOUR_ORDER: readonly Hour[] = ['noon', 'evening', 'night', 'morning']

/** Direction toward the sun, once the photograph is turned. */
export function sunOf({ turn, sunAt: [u, up] }: Scene): [number, number, number] {
  const round = (u - 0.5) * Math.PI * 2 + turn
  return [Math.cos(up) * Math.sin(round), Math.sin(up), -Math.cos(up) * Math.cos(round)]
}

/** Above this height, radians, there is nothing but sky in it all round. */
export const clearOf = ({ skyline }: Scene): number => Math.max(...[...skyline].map((c) => c.charCodeAt(0) - 48)) / 2 * DEG + 0.05
