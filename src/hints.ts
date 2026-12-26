import type { FlightSession } from '@kitelab/kpe'
import type { ControlWords } from './platform/device'

export function reelLabel(session: FlightSession): string {
  if (session.phase !== 'flying') return ''
  return { in: '糸を巻いています', out: '糸を出しています', hold: '糸を止めています' }[session.reel]
}

/** One thing to try at a time; each hint retires once the player has done it. */
export function hintFor(session: FlightSession, words: ControlWords): string {
  switch (session.phase) {
    case 'ready': return session.inHand ? '風を待っています…' : ''
    case 'returning': return '凧をとりに行っています'
    case 'fallen': return '落ちました。すぐ揚げなおします'
    case 'flying':
      if (session.windCount === 0) return `${words.use}を長押し：糸を巻く`
      if (session.tapCount === 0) return `${words.use}をちょん押し：糸を出す／止める`
      return ''
  }
}
