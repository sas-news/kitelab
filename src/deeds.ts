import type { WorldStorageContextValue } from '@xrift/world-components'
import { trainSpacing } from '@kitelab/kpe'
import { isArt, type Art } from './art'
import { isFair, isPlain, type Rig } from './rig'
import { inside } from './town/plan'

/**
 * 実績: going through them shows what can be done here, all but a few hidden ones. What a player has done here, and what that opens up. None of it takes a changed line or a
 * sky made easier by hand: all can be done with everything as it comes, and with a line of another strength nothing counts.
 */
export type Reward = 'word' | 'giant' | 'dragon' | 'gold'
export interface Deed { id: string; name: string; how: string; /** Not on the board until it has been done. */ hidden?: true }
export const DEEDS: readonly Deed[] = [
  { id: 'up', name: '初めての空', how: '高さ20mまで揚げる' },
  { id: 'high', name: '高く高く', how: '高さ80mまで揚げる' },
  { id: 'long', name: 'ひと休み', how: '3分落とさずに揚げる' },
  { id: 'endure', name: 'どっしり', how: '10分落とさずに揚げる' },
  { id: 'hard', name: '風を読む', how: 'そのままの「きびしい」空で2分揚げる' },
  { id: 'wild', name: '何でも来い', how: 'そのままの「理不尽」な空で1分揚げる' },
  { id: 'throw', name: '手投げ', how: '凧を手で持って投げ、10mまで揚げる' },
  { id: 'night', name: '夜の凧', how: '夜の空で1分揚げる' },
  { id: 'train', name: '連なる', how: '3連以上の連凧を1分揚げる' },
  { id: 'photo', name: '空からの一枚', how: '高さ30mより上から写真をとる' },
  { id: 'wall', name: '壁のむこう', how: '凧で街の壁をこえる' },
  { id: 'paint', name: '自分の絵', how: '自分で描いた凧を20mまで揚げる' },
  { id: 'gift', name: '引きつぎ', how: 'ほかの人のリールを受け取る' },
  { id: 'knot', name: 'ほどく', how: 'からんだ糸を、落とさずにほどく' },
  { id: 'duel', name: 'けんか凧', how: '糸をからめて、相手の糸を切る' },
  { id: 'giant', name: '力くらべ', how: '大凧を1分揚げる' },
  { id: 'dragon', name: '龍、天へ', how: '龍を50mまで揚げる' },
  { id: 'days', name: 'また来た', how: '別の日に3回来る' },
  { id: 'cloud', name: '壁の倍', how: '壁の街で高さ100mまで揚げる', hidden: true },
  { id: 'half', name: '日が暮れる', how: '30分落とさずに揚げる', hidden: true },
  { id: 'top', name: '豆つぶ', how: '高さ200mまで揚げる', hidden: true },
  { id: 'last', name: '最後の一枚', how: 'カメラをつけた凧の糸が切れる', hidden: true },
  { id: 'river', name: '天の川', how: '夜に、あかりをつけた6連凧を1分揚げる', hidden: true },
  { id: 'far', name: 'はなればなれ', how: '40m以上あけた連凧を3つとも揚げる', hidden: true },
  { id: 'two', name: '二刀流', how: '凧を2つ同時に1分揚げる', hidden: true },
  { id: 'cuts', name: 'けんか凧の名人', how: '相手の糸を5回切る', hidden: true },
]
export const REWARDS: readonly { id: Reward; name: string; how: string; open: (done: ReadonlySet<string>) => boolean }[] = [
  { id: 'word', name: '文字入りの凧', how: '「連なる」を達成', open: (d) => d.has('train') },
  { id: 'giant', name: '大凧', how: '「ひと休み」を達成', open: (d) => d.has('long') },
  { id: 'dragon', name: '龍', how: '実績を8つ達成', open: (d) => d.size >= 8 },
  { id: 'gold', name: '金の凧', how: '「また来た」を達成', open: (d) => d.has('days') },
]
export const OPEN = DEEDS.filter((d) => !d.hidden), HIDDEN = DEEDS.filter((d) => d.hidden)
export const canUse = (rig: Rig, id: string): boolean => rig.trial || isOpen(rig.deeds, id)
export const isOpen = (done: ReadonlySet<string>, id: string): boolean => REWARDS.find((r) => r.id === id)?.open(done) ?? true

/** Earned, and not tried yet: to be pointed out where it is to be had. */
export const isNew = (rig: Rig, save: Save, id: Reward): boolean => isOpen(rig.deeds, id) && !save.seen.includes(id)

/** What is kept of a player from one visit to the next. */
export interface Save { v: 1; done: string[]; /** Days on which they have been here, and the last of them. */ days: number; last: string; /** Highest, metres, and longest, seconds. */ height: number; time: number; /** Others' lines cut. */ cuts: number; /** Rewards that have been tried. */ seen: string[]; arts: (Art | null)[] }
export const SLOTS = 3
export const fresh = (): Save => ({ v: 1, done: [], days: 0, last: '', height: 0, time: 0, cuts: 0, seen: [], arts: Array.from({ length: SLOTS }, () => null) })
const KEY = 'save', known = new Set(DEEDS.map((d) => d.id))
const number = (v: unknown, most: number) => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? Math.min(v, most) : 0)
export function readSave(value: unknown): Save {
  const v = (typeof value === 'object' && value !== null ? value : {}) as Record<string, unknown>, arts = Array.isArray(v.arts) ? v.arts : []
  return {
    v: 1, done: Array.isArray(v.done) ? [...new Set(v.done.filter((d): d is string => typeof d === 'string' && known.has(d)))] : [],
    days: Math.floor(number(v.days, 1e5)), last: typeof v.last === 'string' ? v.last.slice(0, 10) : '', height: number(v.height, 1000), time: number(v.time, 1e6), cuts: Math.floor(number(v.cuts, 1e5)),
    seen: Array.isArray(v.seen) ? REWARDS.map((r) => r.id).filter((id) => (v.seen as unknown[]).includes(id)) : [],
    arts: Array.from({ length: SLOTS }, (_, i) => (isArt(arts[i]) ? arts[i] : null)),
  }
}
/** Both what was kept and what has been done before that had been read. */
export const merge = (kept: Save, now: Save): Save => ({
  v: 1, done: [...new Set([...kept.done, ...now.done])], days: Math.max(kept.days, now.days), last: kept.last > now.last ? kept.last : now.last,
  height: Math.max(kept.height, now.height), time: Math.max(kept.time, now.time), cuts: kept.cuts + now.cuts, seen: [...new Set([...kept.seen, ...now.seen])], arts: now.arts.map((a, i) => a ?? kept.arts[i] ?? null),
})
/** One more day, if it is another than the last. */
export const visit = (save: Save, today: string): Save => (save.last === today ? save : { ...save, days: save.days + 1, last: today })

/** So many make a master of it. */
export const MASTER = 5

/** Reads and writes it; whoever is not logged in has it only for as long as they stay. */
export class Keeper {
  save = fresh()
  private loaded = false
  private dirty = false
  private wait = 0
  constructor(private readonly storage: WorldStorageContextValue) {}
  async load(today: string, guest: boolean): Promise<void> {
    let kept: unknown
    if (guest) { this.save = visit(this.save, today); return }
    // Without knowing what is there nothing may be written over it.
    try { kept = await this.storage.player.get(KEY) } catch { this.save = visit(this.save, today); return }
    this.save = visit(merge(readSave(kept), this.save), today)
    this.loaded = this.dirty = true
  }
  change(next: Partial<Save>): void { this.save = { ...this.save, ...next }; this.dirty = true }
  /** Now and then, and not at every turn: the platform takes only so many a minute. */
  async update(delta: number, guest: boolean): Promise<void> {
    this.wait -= delta
    if (!this.dirty || !this.loaded || guest || this.wait > 0) return
    this.dirty = false
    this.wait = 6
    try { await this.storage.player.set(KEY, this.save) } catch { this.dirty = true; this.wait = 30 }
  }
}

const STEP = 0.25
/** How long each flight has been up under some condition, seconds. */
interface Clock { night: number; hard: number; wild: number; knot: number; thrown: boolean; /** The line has been stronger or weaker than it comes at some time in this flight. */ eased: boolean }
/** Looks a few times a second at what the player's flights are doing. */
export class Witness {
  private readonly clocks = new Map<number, Clock>()
  private since = 0
  private shots = 0
  /** How long there have been two up. */
  private both = 0
  /** What has been done now. `painted` tells the player's own pictures. */
  watch(rig: Rig, delta: number, painted: (mark: number) => boolean): string[] {
    this.since += Math.min(delta, 0.5)
    if (this.since < STEP) return []
    const step = this.since, done: string[] = [], town = rig.place.id === 'town'
    this.since = 0
    const line = isPlain(rig)
    if (line) done.push(...rig.feats)
    rig.feats.clear()
    for (const tag of this.clocks.keys()) if (!rig.flights.some((f) => f.tag === tag)) this.clocks.delete(tag)
    for (const f of rig.flights) {
      let clock = this.clocks.get(f.tag)
      if (!clock) { clock = { night: 0, hard: 0, wild: 0, knot: 0, thrown: false, eased: false }; this.clocks.set(f.tag, clock) }
      const { session, design } = f, { phase, airTime, height } = session, up = phase === 'flying' && !f.cut && height > 3
      if (!line) clock.eased = true
      else if (phase === 'ready' || phase === 'returning' || phase === 'carried') clock.eased = false
      if (!clock.eased && phase === 'lost' && design.camera !== 'none' && airTime > 5) done.push('last')
      if (phase === 'carried') clock.thrown = true
      else if (phase !== 'flying') clock.thrown = false
      if (line && f.maker !== rig.maker && f.held) done.push('gift')
      if (!up) { Object.assign(clock, { night: 0, hard: 0, wild: 0, knot: 0 }); continue }
      // Not until it has been brought back, and goes up on a line as it comes.
      if (clock.eased) { Object.assign(clock, { night: 0, hard: 0, wild: 0, knot: 0 }); continue }
      const plain = isFair(rig)
      clock.night = rig.night ? clock.night + step : 0
      clock.hard = plain && rig.sky === 'hard' ? clock.hard + step : 0
      clock.wild = plain && rig.sky === 'wild' ? clock.wild + step : 0
      // Wound round another line for a moment, and then free again with both kites still up.
      if (f.knot !== 0) clock.knot += step
      else if (clock.knot > 1) { done.push('knot'); clock.knot = 0 } else clock.knot = 0
      if (height >= 20) done.push('up')
      if (height >= 80) done.push('high')
      if (town && height >= 100) done.push('cloud')
      if (height >= 200) done.push('top')
      if (airTime >= 180) done.push('long')
      if (airTime >= 600) done.push('endure')
      if (airTime >= 1800) done.push('half')
      if (design.train === 5 && design.lights && clock.night >= 60) done.push('river')
      if (design.train >= 2 && design.gap >= 40 && height > 30 && f.flying > design.train * trainSpacing(design) + 2) done.push('far')
      if (clock.night >= 60) done.push('night')
      if (clock.hard >= 120) done.push('hard')
      if (clock.wild >= 60) done.push('wild')
      if (clock.thrown && height >= 10) done.push('throw')
      if (design.train >= 2 && airTime >= 60) done.push('train')
      if (design.shape === 'giant' && airTime >= 60) done.push('giant')
      if (design.shape === 'dragon' && height >= 50) done.push('dragon')
      if (design.paint !== 0 && painted(design.paint) && height >= 20) done.push('paint')
      const { x, z } = f.render.position
      if (town && height > 50 && inside(x - rig.place.x, z) < 0) done.push('wall')
    }
    this.both = rig.flights.filter((f) => f.session.phase === 'flying' && !f.cut && f.session.height > 3 && !this.clocks.get(f.tag)?.eased).length >= 2 ? this.both + step : 0
    if (this.both >= 60) done.push('two')
    if (rig.shots !== this.shots) { this.shots = rig.shots; if (line && rig.shotFrom >= 30) done.push('photo') }
    return done
  }
}
