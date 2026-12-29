import { useFrame } from '@react-three/fiber'
import { useUsers } from '@xrift/world-components'
import { useEffect, useMemo, useReducer, useState } from 'react'
import { markOfArt } from '../art'
import { COLORS } from '../constants'
import { DEEDS, HIDDEN, type Keeper, OPEN, REWARDS, Witness } from '../deeds'
import { DEED_BOARD } from '../lobby'
import { announce, isFair, type Rig } from '../rig'
import { clock, Frame, Words } from './Frame'
import { Surface } from './Surface'

const GREY = '#59656d', GREEN = '#4d7f52', PALE = '#ebe3cd'
const today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}` }
const HALF = Math.ceil(OPEN.length / 2)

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

  const [fair, setFair] = useState(true)
  useFrame((_, delta) => {
    if (isFair(rig) !== fair) setFair(!fair)
    const found = witness.watch(rig, delta, (mark) => rig.painted.has(mark)), { save } = keeper, fresh = [...new Set(found)].filter((d) => !save.done.includes(d))
    let height = save.height, time = save.time
    for (const f of rig.flights) if (f.session.phase === 'flying' && !f.cut) { height = Math.max(height, Math.floor(f.session.height)); time = Math.max(time, Math.floor(f.session.airTime)) }
    if (fresh.length > 0) { keeper.change({ done: [...save.done, ...fresh], height, time }); settle(true) }
    else if (height > save.height || time >= save.time + 10) { keeper.change({ height, time }); redraw() }
    keeper.update(delta, guest || !id).catch(() => {})
  })

  const { save } = keeper, done = new Set(save.done), found = HIDDEN.filter((d) => done.has(d.id))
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
      {OPEN.map((d, i) => {
        const has = done.has(d.id), x = i < HALF ? -1.37 : 0.04, y = 1.795 - (i % HALF) * 0.132
        return (
          <group key={d.id}>
            <mesh position={[x + 0.035, y, 0.004]}><circleGeometry args={[0.034, 20]} /><meshBasicMaterial color={has ? COLORS.red : '#d9d0b8'} toneMapped={false} /></mesh>
            <Words size={0.058} at={[x + 0.1, y + 0.022]} color={has ? COLORS.red : COLORS.ink} left>{d.name}</Words>
            <Words size={0.041} at={[x + 0.1, y - 0.036]} color={GREY} left>{d.how}</Words>
          </group>
        )
      })}
      <Words size={0.046} at={[-1.37, 0.605]} color={found.length > 0 ? COLORS.red : GREY} left>{found.length > 0 ? `かくれていた実績　${found.map((d) => d.name).join('・')}` : 'ここに出ていない、かくれた実績もあります'}</Words>
      <mesh position={[0, 0.49, 0.003]}><planeGeometry args={[2.8, 0.1]} /><meshBasicMaterial color={fair ? '#efe6cf' : '#f3d3c4'} toneMapped={false} /></mesh>
      <Words size={0.042} at={[0, 0.49]} color={fair ? COLORS.ink : COLORS.red}>{fair ? '「きびしい」「理不尽」の2つは、空をいじるか、糸を100%より強くすると数えません' : 'いまは「きびしい」「理不尽」の2つを数えません（空か糸の強さを変えているため）'}</Words>
      <Words size={0.042} at={[0, 0.385]} color={GREY}>{guest ? 'ログインすると、次に来たときも残っています' : '次に来たときも残っています'}</Words>
    </Frame>
  )
}
