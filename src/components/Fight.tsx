import { useFrame } from '@react-three/fiber'
import { useInstanceEvent, useUsers } from '@xrift/world-components'
import { useRef } from 'react'
import { fight } from '../duel'
import { announce, type Rig } from '../rig'

const short = (name: string) => (name.length > 9 ? `${name.slice(0, 8)}…` : name)
/** Seconds before it is explained again. */
const AGAIN = 90
interface Cut { by: string }

/** けんか凧 between whoever is there: who is cut says so, and who has cut gets the credit. */
export function Fight({ rig }: { rig: Rig }) {
  const { localUser, remoteUsers } = useUsers(), told = useRef(-AGAIN)
  const nameOf = (id: string) => short(remoteUsers.find((u) => u.id === id)?.displayName ?? '相手')
  const tell = useInstanceEvent<Cut>('kitelab-cut', ({ payload, senderId }) => {
    if (!localUser || !senderId || senderId === localUser.id || payload?.by !== localUser.id) return
    announce(rig, `${nameOf(senderId)} の糸を切った！`)
    rig.feats.add('duel')
    rig.cuts += 1
  })
  useFrame((_, delta) => {
    const lost = fight(rig, delta), now = performance.now() / 1000
    if (lost) {
      announce(rig, `${nameOf(lost.by.owner)} に糸を切られた！`)
      tell({ by: lost.by.owner })
    } else if (now - told.current > AGAIN && rig.flights.some((f) => f.held && f.wear > 0.02)) {
      told.current = now
      announce(rig, '糸がからんだ！ 糸を出し入れすると、相手の糸を切れる', 6)
    }
  })
  return null
}
