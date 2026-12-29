import { useFrame } from '@react-three/fiber'
import { useInstanceEvent, useInstanceState, useUsers, useWorldStorage } from '@xrift/world-components'
import { useCallback, useEffect, useReducer, useRef, useState } from 'react'
import { COLORS } from '../constants'
import { fight, readScores } from '../duel'
import { ARENA } from '../lobby'
import { type Board, fetchRecords, LEAST, type Record5, submit } from '../records'
import { announce, type Rig } from '../rig'
import { clock, Frame, Words } from './Frame'
import { BoardButton } from './SignBoard'

const GREY = '#59656d', GREEN = '#4d7f52', BOARDS: readonly { id: Board; label: string }[] = [{ id: 'hard', label: 'きびしい空' }, { id: 'wild', label: '理不尽な空' }]
const short = (name: string) => (name.length > 9 ? `${name.slice(0, 8)}…` : name)
/** Seconds between looks at whether there is something to write down, and between looks at what others have. */
const WRITE = 20, READ = 90, SEEN = 14
interface Cut { by: string }

/** くらべっこ: kite fighting for those who want to, and the longest flights there have ever been. */
export function Arena({ rig }: { rig: Rig }) {
  const { localUser, remoteUsers } = useUsers(), guest = localUser?.isGuest === true, storage = useWorldStorage()
  const [shared, setScores] = useInstanceState<unknown>('kitelab-duel', {}), scores = readScores(shared)
  const [records, setRecords] = useState<Record<Board, Record5[]>>({ hard: [], wild: [] })
  const [, redraw] = useReducer((n: number) => n + 1, 0)
  const s = useRef({ write: 0, read: READ, sent: { hard: 0, wild: 0 }, busy: false, rivals: 0, since: 0, wins: 0 })

  const tell = useInstanceEvent<Cut>('kitelab-cut', ({ payload, senderId }) => {
    if (!localUser || !senderId || senderId === localUser.id || payload?.by !== localUser.id || !rig.duel) return
    announce(rig, `${short(remoteUsers.find((u) => u.id === senderId)?.displayName ?? '相手')} の糸を切った！`)
    rig.feats.add('duel')
    // Whoever has won writes it down, so that no two write at once for the same fight.
    s.current.wins = Math.max(s.current.wins, scores[localUser.id]?.wins ?? 0) + 1
    setScores({ ...scores, [localUser.id]: { name: localUser.displayName, wins: s.current.wins } })
  })

  useFrame((_, delta) => {
    const t = s.current
    const lost = fight(rig, delta)
    if (lost) {
      const by = lost.by.owner
      announce(rig, `${short(remoteUsers.find((u) => u.id === by)?.displayName ?? '相手')} に糸を切られた！`)
      tell({ by })
    }
    t.since += delta
    if (t.since > 0.5) {
      t.since = 0
      const rivals = new Set([...rig.peers.values()].filter((p) => p.fights).map((p) => p.owner)).size
      if (rivals !== t.rivals) { t.rivals = rivals; redraw() }
    }
    t.write += delta; t.read += delta
    if (t.busy) return
    if (!guest && localUser && t.write > WRITE) {
      t.write = 0
      const better = BOARDS.filter(({ id }) => rig.runs[id] >= LEAST && rig.runs[id] > t.sent[id] + 1)
      if (better.length > 0) {
        t.busy = true
        Promise.all(better.map(async ({ id }) => {
          const time = rig.runs[id], list = await submit(storage, id, { id: localUser.id, name: localUser.displayName, time })
          t.sent[id] = time
          setRecords((old) => ({ ...old, [id]: list }))
        })).catch((error: unknown) => { console.warn('KiteLab: record not kept', error) }).finally(() => { t.busy = false })
        return
      }
    }
    if (t.read > READ && Math.hypot(rig.eye.x - rig.place.x - ARENA.at[0], rig.eye.z - ARENA.at[2]) < SEEN) {
      t.read = 0; t.busy = true
      Promise.all(BOARDS.map(async ({ id }) => [id, await fetchRecords(storage, id)] as const))
        .then((all) => setRecords(Object.fromEntries(all) as Record<Board, Record5[]>))
        .catch((error: unknown) => { console.warn('KiteLab: records not read', error) }).finally(() => { t.busy = false })
    }
  })
  useEffect(() => () => { rig.duel = false }, [rig])

  const join = useCallback(() => { rig.duel = !rig.duel; if (rig.duel) rig.tangling = true; rig.revision += 1; redraw() }, [rig])
  const clear = useCallback(() => { s.current.wins = 0; setScores({}) }, [setScores])
  const best = Object.entries(scores).sort((a, b) => b[1].wins - a[1].wins).slice(0, 4), { rivals } = s.current
  return (
    <Frame stand={ARENA} width={2.5} from={0.66} to={2.12}>
      <mesh position={[0, 1.37, 0.003]}><planeGeometry args={[0.008, 1.3]} /><meshBasicMaterial color="#d9d0b8" /></mesh>
      <Words size={0.1} at={[-0.62, 2]} color={COLORS.red}>けんか凧</Words>
      <Words size={0.044} at={[-0.62, 1.8]}>{'相手の糸にからめて、糸を出し入れ\n速く動いている糸が、相手の糸を切る'}</Words>
      <BoardButton id="kitelab-duel" label={rig.duel ? '参加中（やめる）' : '参加する'} hint={rig.duel ? 'けんか凧をやめる' : 'けんか凧に参加する'} color={rig.duel ? GREEN : COLORS.red} at={[-0.62, 1.61]} size={[0.95, 0.15]} onPress={join} />
      <Words size={0.04} at={[-0.62, 1.475]} color={GREY}>{rivals > 0 ? `ほかに${rivals}人が参加中` : '参加した人どうしだけ、糸が切れます'}</Words>
      {best.length === 0 && <Words size={0.046} at={[-0.62, 1.22]} color={GREY}>まだ勝負なし</Words>}
      {best.map(([id, score], i) => (
        <group key={id}>
          <Words size={0.056} at={[-1.1, 1.35 - i * 0.105]} left plain>{`${i + 1}. ${short(score.name || 'だれか')}`}</Words>
          <Words size={0.054} at={[-0.14, 1.35 - i * 0.105]} color={COLORS.navy} right>{`${score.wins}勝`}</Words>
        </group>
      ))}
      {best.length > 0 && <BoardButton id="kitelab-duel-clear" label="勝ち数を0にもどす" hint="みんなの勝ち数を0に" color={GREY} at={[-0.62, 0.85]} size={[0.6, 0.09]} onPress={clear} />}

      <Words size={0.1} at={[0.62, 2]} color={COLORS.red}>長く揚げた人</Words>
      {BOARDS.map(({ id, label }, k) => {
        const top = 1.86 - k * 0.55
        return (
          <group key={id}>
            <Words size={0.052} at={[0.12, top]} color="#8a3b7a" left>{label}</Words>
            <Words size={0.04} at={[1.15, top]} color={GREY} right>{rig.runs[id] >= LEAST ? `いまの自分 ${clock(rig.runs[id])}` : ''}</Words>
            {records[id].length === 0 && <Words size={0.044} at={[0.62, top - 0.2]} color={GREY}>{`まだだれもいません（${LEAST}秒から）`}</Words>}
            {records[id].map((r, i) => (
              <group key={r.id}>
                <Words size={0.05} at={[0.15, top - 0.085 - i * 0.082]} left plain>{`${i + 1}. ${short(r.name || 'だれか')}`}</Words>
                <Words size={0.05} at={[1.15, top - 0.085 - i * 0.082]} color={COLORS.navy} right>{clock(r.time)}</Words>
              </group>
            ))}
          </group>
        )
      })}
      <Words size={0.035} at={[0.62, 0.735]} color={GREY}>{guest ? 'ログインすると載ります' : '空と糸の強さをそのままで、リールを持っている間'}</Words>
    </Frame>
  )
}
