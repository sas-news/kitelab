import { useFrame } from '@react-three/fiber'
import { useUsers } from '@xrift/world-components'
import { useEffect, useMemo, useReducer, useRef, useState } from 'react'
import { markOfArt } from '../art'
import { COLORS } from '../constants'
import { DEEDS, HIDDEN, type Keeper, MASTER, OPEN, REWARDS, Witness } from '../deeds'
import { DEED_BOARD } from '../lobby'
import { announce, isFair, isPlain, type Rig } from '../rig'
import { clock, Frame, Words } from './Frame'
import { Surface } from './Surface'

const GREY = '#59656d', GREEN = '#4d7f52', PALE = '#ebe3cd'
const today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}` }
const ROWS = Math.ceil(OPEN.length / 2), COLUMNS = [-1.38, -0.44, 0.5] as const

const NOTES = {
  plain: '糸の強さを変えている間は、実績になりません',
  line: 'いまは実績になりません。糸の強さを100%にもどして、揚げなおしてください',
  sky: 'いまは「きびしい」「理不尽」の2つだけ、実績になりません（空を変えているため）',
}

/** できたこと: what the player has done in this world, and what that has opened up. */
export function DeedBoard({ rig, keeper }: { rig: Rig; keeper: Keeper }) {
  const { localUser } = useUsers(), guest = localUser?.isGuest === true, id = localUser?.id
  const [, redraw] = useReducer((n: number) => n + 1, 0)
  const witness = useMemo(() => new Witness(), [])

  const settle = (told: boolean) => {
    const before = rig.deeds, had = REWARDS.filter((r) => r.open(before))
    rig.deeds = new Set(keeper.save.done)
    if (told) {
      const now = DEEDS.filter((d) => rig.deeds.has(d.id) && !before.has(d.id))
      const open = REWARDS.filter((r) => r.open(rig.deeds) && !had.includes(r)).map((r) => r.name).join('、')
      if (now.length > 0) {
        // What has been done, in full: several at once by their names only.
        const what = now.length === 1 ? `「${now[0]!.name}」${now[0]!.how}` : now.map((d) => `「${d.name}」`).join('')
        announce(rig, `できた！${what}${open ? `　ごほうび：${open}` : ''}`, open ? 12 : 8)
        rig.cheers += 1
      }
    }
    rig.refresh(); redraw()
  }
  /** Those for days come by coming here. */
  const count = () => { if (keeper.save.days >= 3 && !keeper.save.done.includes('days')) { keeper.change({ done: [...keeper.save.done, 'days'] }); return true } return false }

  useEffect(() => {
    if (!id) return
    keeper.load(today(), guest).then(() => {
      for (const art of keeper.save.arts) if (art) rig.painted.add(markOfArt(art))
      settle(false)
      if (count()) settle(true)
    }).catch(() => {})
  }, [id, guest, keeper, rig])

  const cuts = useRef(0)
  const [state, setState] = useState<'plain' | 'sky' | 'line'>('plain')
  useFrame((_, delta) => {
    const now = !isPlain(rig) ? 'line' : isFair(rig) ? 'plain' : 'sky'
    if (now !== state) setState(now)
    const more = rig.cuts - cuts.current
    cuts.current = rig.cuts
    if (more > 0 && isPlain(rig)) keeper.change({ cuts: keeper.save.cuts + more })
    const found = witness.watch(rig, delta, (mark) => rig.painted.has(mark)), { save } = keeper
    if (save.cuts >= MASTER) found.push('cuts')
    const fresh = [...new Set(found)].filter((d) => !save.done.includes(d))
    let height = save.height, time = save.time
    for (const f of rig.flights) if (f.session.phase === 'flying' && !f.cut) { height = Math.max(height, Math.floor(f.session.height)); time = Math.max(time, Math.floor(f.session.airTime)) }
    if (fresh.length > 0) { keeper.change({ done: [...save.done, ...fresh], height, time }); settle(true) }
    else if (height > save.height || time >= save.time + 10) { keeper.change({ height, time }); redraw() }
    keeper.update(delta, guest || !id).catch(() => {})
  })

  const { save } = keeper, done = new Set(save.done)
  // Hidden ones join the others as they are found.
  const found = save.done.flatMap((id) => HIDDEN.find((d) => d.id === id) ?? [])
  return (
    <Frame stand={DEED_BOARD} width={2.9} from={0.3} to={2.3}>
      <Words size={0.11} at={[-1.37, 2.19]} color={COLORS.red} left>できたこと</Words>
      <Words size={0.06} at={[-0.7, 2.18]} color={COLORS.navy} left>{`${done.size - found.length} / ${OPEN.length}`}</Words>
      <Words size={0.052} at={[1.37, 2.185]} color={GREY} right>{`最高 ${save.height}m　最長 ${clock(save.time)}　${save.days}日め`}</Words>
      {REWARDS.map((r, i) => {
        const open = r.open(done), x = -1.035 + i * 0.69
        return (
          <group key={r.id}>
            <mesh position={[x, 1.99, 0.004]}><boxGeometry args={[0.66, 0.2, 0.012]} /><Surface color={open ? GREEN : PALE} kind="paper" glow={0.3} /></mesh>
            <Words size={0.06} at={[x, 2.027]} color={open ? '#ffffff' : GREY}>{open ? r.name : '？？？'}</Words>
            <Words size={0.042} at={[x, 1.94]} color={open ? '#ffffff' : GREY}>{r.how}</Words>
          </group>
        )
      })}
      {[...OPEN, ...found].map((d, i) => {
        const has = done.has(d.id), hidden = i >= OPEN.length, k = hidden ? i - OPEN.length + 1 : i % ROWS, x = COLUMNS[hidden ? 2 : Math.floor(i / ROWS)]!, y = 1.795 - k * 0.132
        return (
          <group key={d.id}>
            <mesh position={[x + 0.035, y, 0.004]}><circleGeometry args={[0.034, 20]} /><meshBasicMaterial color={has ? COLORS.red : '#d9d0b8'} toneMapped={false} /></mesh>
            <Words size={0.056} at={[x + 0.09, y + 0.022]} color={has ? COLORS.red : COLORS.ink} left>{d.name}</Words>
            <Words size={0.039} at={[x + 0.09, y - 0.036]} color={GREY} left>{d.how}</Words>
          </group>
        )
      })}
      <Words size={0.056} at={[COLUMNS[2], 1.795]} color="#8a3b7a" left>かくれた実績</Words>
      {found.length === 0 && <Words size={0.042} at={[COLUMNS[2], 1.68]} color={GREY} left>見つけると、ここに出ます</Words>}
      <mesh position={[0, 0.53, 0.003]}><planeGeometry args={[2.8, 0.11]} /><meshBasicMaterial color={state === 'plain' ? '#efe6cf' : '#f3d3c4'} toneMapped={false} /></mesh>
      <Words size={0.046} at={[0, 0.53]} color={state === 'plain' ? COLORS.ink : COLORS.red}>{NOTES[state]}</Words>
      <Words size={0.042} at={[0, 0.385]} color={GREY}>{guest ? 'ログインすると、次に来たときも残っています' : '次に来たときも残っています'}</Words>
    </Frame>
  )
}
