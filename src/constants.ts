/** Everything the player reaches first is laid out for wind blowing toward -z. */
export const REEL_POLE_HEIGHT = 1.2
export const SPAWN: [number, number, number] = [0, 0, 1.6]
export const FIELD_RADIUS = 110
export const FONT_PATH = 'fonts/KiteLab-JP-Sans.ttf'

export const WIND_LEVELS = [
  { label: 'よわい', speed: 4 },
  { label: 'ふつう', speed: 5.5 },
  { label: 'つよい', speed: 8 },
] as const

export const COLORS = {
  skyTop: '#3f8fd6',
  horizon: '#d5ebf5',
  ink: '#22313a',
  paper: '#fdf8ec',
  red: '#e0432f',
  yellow: '#f7b733',
  navy: '#24457a',
} as const
