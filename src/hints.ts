import type { FlightSession } from '@kitelab/kpe'
import type { ControlWords } from './platform/device'

const clock = (seconds: number) => `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, '0')}`

export function reelLabel(session: FlightSession): string {
  if (session.phase !== 'flying') return session.bestTime > 0 ? `最高記録 ${clock(session.bestTime)}` : ''
  const reel = { in: '巻いています', out: '出しています', hold: '止めています' }[session.reel]
  return `糸を${reel}　飛行 ${clock(session.airTime)}`
}

/**
 * One thing at a time. Trouble comes first (only when `coach` is on: on the
 * harder skies reading the air is the player's job), then things not yet tried.
 */
export function hintFor(session: FlightSession, words: ControlWords, coach = true): string {
  const { sim } = session
  switch (session.phase) {
    case 'ready':
      if (session.assist) return !session.inHand ? '' : session.launching ? '風を待っています…' : `${words.use}：もう一度揚げる`
      return session.inHand ? `いい風が来たら${words.use}：凧を放す` : ''
    case 'carried': return session.carriedDownwind ? `${words.drop}：手を離して飛ばす` : 'リールの風下へ歩く（吹き流しの向く方）'
    case 'returning': return session.assist && !session.launching && session.inHand ? `${words.use}：もう一度揚げる` : '凧をとりに行っています'
    case 'fallen': return session.assist ? '落ちました。すぐ揚げなおします' : `落ちた！ ${words.use}：とりに行く`
    case 'lost': return '糸が切れた！'
    case 'flying': {
      if (coach && session.strain > 0.55 && session.reel !== 'out') return `引きが強い！ ${words.use}をちょん押し：糸を出して逃がす`
      const weight = 9.81 * (sim.kite.mass + sim.kite.tailMass)
      if (coach && sim.tension < weight * 1.3 && sim.velocity.y < -0.4 && session.airTime > 3 && session.reel !== 'in') {
        return `風が抜けた！ ${words.use}を長押し：巻いて支える`
      }
      if (session.tapCount === 0) return `${words.use}をちょん押し：糸を出す／止める`
      if (session.windCount === 0) return `${words.use}を長押し：糸を巻く`
      if (words.twoHands && session.airTime < 120) {
        if (session.crankCount === 0) return '反対の手でハンドルを握って回す：少しずつ巻く／出す'
        if (session.pinchCount === 0) return '糸を握って引く。リールを離せば両手でたぐれる'
      }
      return ''
    }
  }
}

/** Keeps a hint up long enough to be read when conditions flicker. */
export class HintHolder {
  private shown = ''
  private since = -Infinity
  next(hint: string, now: number): string {
    if (hint !== this.shown && now - this.since > 1.2) { this.shown = hint; this.since = now }
    return this.shown
  }
}
