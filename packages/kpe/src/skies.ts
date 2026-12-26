import type { WeatherConfig } from './weather.js';

export type SkyId = 'calm' | 'normal' | 'hard' | 'wild';

export interface Sky {
  /** The helper judges the wind, launches, pays line out and relaunches by itself. */
  assist: boolean;
  /** Line strength as a multiple of what suits the kite. */
  strength: number;
  weather: Omit<WeatherConfig, 'speed' | 'heading' | 'shear' | 'seed'>;
}

/** How unkind the sky is. Wind strength is chosen separately. */
export const SKIES: Readonly<Record<SkyId, Sky>> = {
  calm: {
    assist: true, strength: Infinity,
    weather: { gust: 0.24, turbulence: 0.09, swing: 0.16, calm: 0, squall: 0, shift: 0, thermal: 0, whirl: 0, period: 40 },
  },
  normal: {
    assist: false, strength: 1,
    weather: { gust: 0.3, turbulence: 0.12, swing: 0.25, calm: 0.96, squall: 0.45, shift: 0.7, thermal: 0.5, whirl: 0, period: 42 },
  },
  hard: {
    assist: false, strength: 0.9,
    weather: { gust: 0.38, turbulence: 0.17, swing: 0.4, calm: 1, squall: 0.75, shift: 1.6, thermal: 1.2, whirl: 0, period: 34 },
  },
  wild: {
    assist: false, strength: 0.8,
    weather: { gust: 0.45, turbulence: 0.24, swing: 0.6, calm: 1, squall: 1.1, shift: Math.PI, thermal: 2, whirl: 9, period: 25 },
  },
};
