import { SpawnPoint } from '@xrift/world-components'
import type { KiteId } from '@kitelab/kpe'
import { Suspense, useCallback, useEffect, useMemo, useState } from 'react'
import { FlatHud } from './components/FlatHud'
import { Kite } from './components/Kite'
import { KiteRack } from './components/KiteRack'
import { KiteGrab } from './components/KiteGrab'
import { KiteLine } from './components/KiteLine'
import { LineGrab } from './components/LineGrab'
import { OffHandGuide } from './components/OffHandGuide'
import { Others } from './components/Others'
import { Reel } from './components/Reel'
import { Scenery } from './components/Scenery'
import { SharedSky } from './components/SharedSky'
import { SignBoard } from './components/SignBoard'
import { Simulate } from './components/Simulate'
import { SPAWN } from './constants'
import { LookContext, type Look } from './graphics'
import { createRig, DEFAULT_WIND, setKite, type Rig } from './rig'

export interface WorldProps {
  position?: [number, number, number]
  scale?: number
  /** Development and test hook; the platform never passes it. */
  onRig?: (rig: Rig) => void
}

export const World: React.FC<WorldProps> = ({ position = [0, 0, 0], scale = 1, onRig }) => {
  const rig = useMemo(() => createRig('normal', DEFAULT_WIND), [])
  const [kite, setKiteId] = useState<KiteId>('diamond')
  const [look, setLook] = useState<Look>({ graphics: 'normal', hour: 'noon' })
  const pick = useCallback((id: KiteId) => { setKite(rig, id); setKiteId(id) }, [rig])
  useEffect(() => onRig?.(rig), [onRig, rig])
  return (
    <LookContext.Provider value={look}>
    <group ref={(node) => { rig.root = node }} position={position} scale={scale}>
      <SpawnPoint position={SPAWN} yaw={0} />
      {/* Order matters: the HUD poses the reel, the simulation reads it, the rest draws. */}
      <SharedSky rig={rig} />
      <KiteGrab key={kite} rig={rig} />
      <LineGrab rig={rig} />
      <FlatHud rig={rig} />
      <Simulate rig={rig} />
      <Scenery rig={rig} />
      <Reel rig={rig} />
      <Kite view={rig} id={kite} />
      <KiteLine view={rig} />
      <OffHandGuide rig={rig} />
      <Others rig={rig} />
      <Suspense fallback={null}><SignBoard rig={rig} look={look} onLook={setLook} /></Suspense>
      <Suspense fallback={null}><KiteRack kite={kite} onPick={pick} /></Suspense>
    </group>
    </LookContext.Provider>
  )
}
