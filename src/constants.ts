/** Everything the player reaches first is laid out for wind blowing toward -z. */
/** Where the reel waits, in the air in front of the player. */
export const REEL_HEIGHT = 1.2
export const SPAWN: [number, number, number] = [0, 0, 2]
export const FIELD_RADIUS = 110
export const FONT_PATH = 'fonts/KiteLab-JP-Sans.ttf'
/** For the letters on kites: a broad brush, to be read from far below. */
export const BRUSH_PATH = 'fonts/PottaOne-Regular.woff'

/** Only so many, and with names, so that people can tell each other what they fly in. */
export const WIND_LEVELS = [
  { label: 'そよ風', speed: 3 },
  { label: '弱い', speed: 4.2 },
  { label: 'ふつう', speed: 5.5 },
  { label: '強い', speed: 8.5 },
  { label: '暴風', speed: 12 },
] as const

export const SKY_LEVELS = [
  { id: 'calm', label: 'のんびり', note: 'ずっといい風。はじめてならここから' },
  { id: 'normal', label: 'ふつう', note: '風が止んだり強まったり。巻いて出してしのぐ' },
  { id: 'hard', label: 'きびしい', note: '上昇気流、下降気流、急な風向き。読んでしのぐ' },
  { id: 'wild', label: '理不尽', note: '逆風、つむじ風、突然の凪。何でも起きる' },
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
