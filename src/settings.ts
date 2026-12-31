import { lineFor, LONGEST_LINE } from '@kitelab/kpe'
import { ASSIST, DEFAULT_WIND, neverSnaps, setGoal, setSky, TRIAL, type Rig } from './rig'

/** A number to slide between two ends. */
export interface Slide {
  id: string
  /** Changes it for everybody here, not just for the player. */
  shared: boolean
  label: string
  range: readonly [number, number]
  step: number
  /** Above 1 the low end has more of the track. */
  curve?: number
  get: (rig: Rig) => number
  set: (rig: Rig, value: number) => void
  show: (value: number) => string
  /** Said in red in place of the label while it stands there. */
  warn?: (value: number) => string | null
}
/** Something that is on or off. */
export interface Switch { id: string; label: string; show: (rig: Rig) => string; flip: (rig: Rig) => void }

type Knob = 'speed' | 'gust' | 'turbulence' | 'calm' | 'squall' | 'shift' | 'thermal' | 'whirl' | 'period'
const knob = (id: Knob, label: string, step: number, min: number, max: number, show: (value: number) => string): Slide => ({
  id, label, step, range: [min, max], show, shared: true, get: (rig) => rig.goal[id], set: (rig, value) => setGoal(rig, id, value),
})
const percent = (v: number) => `${Math.round(v * 100)}%`
const speed = (v: number) => `${v.toFixed(1)}m/s`

const STRONGEST = 2, NEVER = 2.1

/** Every number behind the skies, within what the simulation can take. */
export const SLIDES: readonly Slide[] = [
  // The board in front has five of these by name; here is everything between and around them.
  knob('speed', '風の強さ', 0.1, 1, 12, speed),
  knob('gust', '風のムラ', 0.05, 0, 0.6, percent),
  knob('turbulence', '細かい乱れ', 0.05, 0, 0.4, percent),
  knob('calm', '凪の深さ', 0.1, 0, 1, percent),
  knob('squall', '突風の強さ', 0.1, 0, 1.6, (v) => `+${percent(v)}`),
  knob('shift', '風向きの急変', Math.PI / 12, 0, Math.PI, (v) => `${Math.round(v * 180 / Math.PI)}°`),
  knob('thermal', '上昇・下降気流', 0.5, 0, 4, speed),
  knob('whirl', 'つむじ風', 1, 0, 14, speed),
  knob('period', '急変の間隔', 5, 20, 90, (v) => `${Math.round(v)}秒`),
  {
    // Beyond the strongest comes one that never snaps.
    id: 'strength', shared: false, label: '糸の強さ（変えると実績なし）', warn: (v) => (Math.abs(v - 1) < 0.01 ? null : '糸の強さ（いま実績なし）'), range: [0.2, NEVER], step: 0.1, show: (v) => (v > STRONGEST + 0.01 ? '切れない' : percent(v)),
    get: (rig) => (neverSnaps(rig) ? NEVER : rig.lineScale),
    set: (rig, v) => { rig.unbreakable = v > STRONGEST + 0.01; rig.lineScale = Math.min(STRONGEST, v) },
  },
  {
    id: 'length', shared: false, label: '糸の長さ', range: [60, LONGEST_LINE], step: 20, show: (v) => `${v}m`,
    get: (rig) => rig.session.sim.line.maxLength,
    set: (rig, v) => { for (const f of rig.flights) f.session.sim.line.maxLength = v },
  },
]
export const SWITCHES: readonly Switch[] = [
  {
    id: 'assist', label: '自動で揚げる', show: (rig) => (rig.session.assist ? 'する' : 'しない'),
    flip: (rig) => {
      const assist = !rig.session.assist
      for (const f of rig.flights) f.session.assist = assist
    },
  },
  {
    id: 'recover', label: '落ちた凧の回収', show: (rig) => (rig.session.recover ? '自動' : '押したとき'),
    flip: (rig) => {
      const recover = !rig.session.recover
      for (const f of rig.flights) f.session.recover = recover
    },
  },
  { id: 'tangling', label: '糸のからみ・けんか凧', show: (rig) => (rig.tangling ? 'あり' : 'なし'), flip: (rig) => { rig.tangling = !rig.tangling } },
  {
    id: 'night-lights', label: '夜は凧にあかり', show: (rig) => (rig.nightLights ? 'つける' : 'つけない'),
    // Asked for again, they are for every kite, also one that had been without.
    flip: (rig) => { rig.nightLights = !rig.nightLights; if (rig.nightLights) for (const f of rig.flights) f.lights = null },
  },
  { id: 'always', label: 'みんなの場所', show: (rig) => (rig.pointAlways ? 'いつも出す' : '押すと10秒'), flip: (rig) => { rig.pointAlways = !rig.pointAlways; rig.pointing = 0 } },
  { id: 'heft', label: '引きの手ごたえ', show: (rig) => (rig.heft ? 'あり' : 'なし'), flip: (rig) => { rig.heft = !rig.heft } },
  ...(TRIAL ? [{ id: 'trial', label: 'おためし（公開前だけ）', show: (rig: Rig) => (rig.trial ? '全部使う' : 'しない'), flip: (rig: Rig) => { rig.trial = !rig.trial; rig.refresh() } }] : []),
]

/** The nearest value a slider can stand at, `t` of the way along it. */
export function valueAt({ range: [min, max], step, curve = 1 }: Pick<Slide, 'range' | 'step' | 'curve'>, t: number): number {
  const value = Math.round((min + Math.min(1, Math.max(0, t)) ** curve * (max - min)) / step) * step
  return Math.min(max, Math.max(min, Number(value.toFixed(6))))
}

/** And how far along that is, 0 to 1. */
export const partOf = ({ range: [min, max], curve = 1 }: Pick<Slide, 'range' | 'curve'>, value: number): number => Math.min(1, Math.max(0, (value - min) / (max - min))) ** (1 / curve)

/** Back to the chosen sky as it comes, for everybody. What is the player's own stays as it is. */
export function resetShared(rig: Rig): void {
  setSky(rig, rig.sky)
  setGoal(rig, 'speed', DEFAULT_WIND)
}

/** The player's own settings back to what they are at first. */
export function resetOwn(rig: Rig): void {
  for (const f of rig.flights) { f.session.assist = ASSIST; f.session.recover = true }
  rig.lineScale = 1
  rig.unbreakable = false
  rig.tangling = true
  rig.nightLights = true
  rig.pointAlways = false
  rig.heft = true
  rig.trial = false
  for (const f of rig.flights) f.session.sim.line.maxLength = Math.max(120, lineFor(f.design))
}
