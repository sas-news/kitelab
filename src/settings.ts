import { DEFAULT_WIND, neverSnaps, setGoal, setSky, type Rig } from './rig'

export interface Setting {
  id: string
  label: string
  show: (rig: Rig) => string
  /** One press of − or +. */
  step: (rig: Rig, direction: 1 | -1) => void
}

type Knob = 'speed' | 'gust' | 'turbulence' | 'calm' | 'squall' | 'shift' | 'thermal' | 'whirl' | 'period'

function knob(id: Knob, label: string, step: number, min: number, max: number, show: (value: number) => string): Setting {
  return {
    id, label,
    show: (rig) => show(rig.goal[id]),
    step: (rig, direction) => {
      const value = Math.round((rig.goal[id] + direction * step) / step) * step
      setGoal(rig, id, Math.min(max, Math.max(min, value)))
    },
  }
}
const percent = (v: number) => `${Math.round(v * 100)}%`
const speed = (v: number) => `${v.toFixed(1)}m/s`

const STRONGEST = 2

/** Every number behind the skies, within what the simulation can take. */
export const SETTINGS: readonly Setting[] = [
  knob('speed', '風の強さ', 0.5, 0.5, 15, speed),
  knob('gust', '風のムラ', 0.1, 0, 0.6, percent),
  knob('turbulence', '細かい乱れ', 0.05, 0, 0.4, percent),
  knob('calm', '凪の深さ', 0.1, 0, 1, percent),
  knob('squall', '突風の強さ', 0.2, 0, 1.6, (v) => `+${percent(v)}`),
  knob('shift', '風向きの急変', Math.PI / 12, 0, Math.PI, (v) => `${Math.round(v * 180 / Math.PI)}°`),
  knob('thermal', '上昇・下降気流', 0.5, 0, 4, speed),
  knob('whirl', 'つむじ風', 1, 0, 14, speed),
  knob('period', '急変の間隔', 5, 20, 90, (v) => `${Math.round(v)}秒`),
  {
    id: 'strength', label: '糸の強さ',
    show: (rig) => (neverSnaps(rig) ? '切れない' : percent(rig.lineScale)),
    // Beyond the strongest comes one that never snaps.
    step: (rig, d) => {
      if (neverSnaps(rig)) { if (d < 0) { rig.unbreakable = false; rig.lineScale = STRONGEST } return }
      rig.unbreakable = d > 0 && rig.lineScale >= STRONGEST
      rig.lineScale = Math.min(STRONGEST, Math.max(0.2, Math.round(rig.lineScale * 10 + d) / 10))
    },
  },
  {
    id: 'length', label: '糸の長さ',
    show: (rig) => `${rig.session.sim.line.maxLength}m`,
    step: (rig, d) => {
      const length = Math.min(300, Math.max(60, rig.session.sim.line.maxLength + d * 20))
      for (const f of rig.flights) f.session.sim.line.maxLength = length
    },
  },
  {
    id: 'assist', label: '自動で揚げる',
    show: (rig) => (rig.session.assist ? 'する' : 'しない'),
    step: (rig) => {
      const assist = !rig.session.assist
      for (const f of rig.flights) f.session.assist = assist
    },
  },
]

/** Back to the chosen sky as it comes. */
export function resetSettings(rig: Rig): void {
  setSky(rig, rig.sky)
  setGoal(rig, 'speed', DEFAULT_WIND)
  rig.unbreakable = null
  for (const f of rig.flights) f.session.sim.line.maxLength = 120
}
