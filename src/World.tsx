import { SpawnPoint } from '@xrift/world-components'
import { Suspense, useEffect, useMemo } from 'react'
import { FlatHud } from './components/FlatHud'
import { Kite } from './components/Kite'
import { KiteLine } from './components/KiteLine'
import { Reel } from './components/Reel'
import { Scenery } from './components/Scenery'
import { SignBoard } from './components/SignBoard'
import { Simulate } from './components/Simulate'
import { SPAWN } from './constants'
import { createRig, type Rig } from './rig'

export interface WorldProps {
  position?: [number, number, number]
  scale?: number
  /** Development and test hook; the platform never passes it. */
  onRig?: (rig: Rig) => void
}

export const World: React.FC<WorldProps> = ({ position = [0, 0, 0], scale = 1, onRig }) => {
  const rig = useMemo(createRig, [])
  useEffect(() => onRig?.(rig), [onRig, rig])
  return (
    <group ref={(node) => { rig.root = node }} position={position} scale={scale}>
      <SpawnPoint position={SPAWN} yaw={0} />
      {/* Order matters: the HUD poses the reel, the simulation reads it, the rest draws. */}
      <FlatHud rig={rig} />
      <Simulate rig={rig} />
      <Scenery rig={rig} />
      <Reel rig={rig} />
      <Kite rig={rig} />
      <KiteLine rig={rig} />
      <Suspense fallback={null}><SignBoard rig={rig} /></Suspense>
    </group>
  )
}
