import { SpawnPoint } from '@xrift/world-components'
import type { CameraMount, KiteDesign } from '@kitelab/kpe'
import { Suspense, useCallback, useEffect, useMemo, useState } from 'react'
import { FlatHud } from './components/FlatHud'
import { Kite } from './components/Kite'
import { KiteWorkshop } from './components/KiteWorkshop'
import { KiteGrab } from './components/KiteGrab'
import { Glasses } from './components/Glasses'
import { KapRig } from './components/KapRig'
import { KapStudio } from './components/KapStudio'
import { KiteLine } from './components/KiteLine'
import { LineGrab } from './components/LineGrab'
import { OffHandGuide } from './components/OffHandGuide'
import { Others } from './components/Others'
import { Props } from './components/Props'
import { Reel } from './components/Reel'
import { ReturnPost } from './components/ReturnPost'
import { Scenery } from './components/Scenery'
import { SharedSky } from './components/SharedSky'
import { SignBoard } from './components/SignBoard'
import { Simulate } from './components/Simulate'
import { SPAWN } from './constants'
import { LookContext, type Look } from './graphics'
import { createRig, DEFAULT_WIND, setCamera, setKite, type Rig } from './rig'

export interface WorldProps {
  position?: [number, number, number]
  scale?: number
  /** Development and test hook; the platform never passes it. */
  onRig?: (rig: Rig) => void
}

export const World: React.FC<WorldProps> = ({ position = [0, 0, 0], scale = 1, onRig }) => {
  const rig = useMemo(() => createRig('normal', DEFAULT_WIND), [])
  const [design, setDesign] = useState(rig.design)
  const [look, setLook] = useState<Look>({ graphics: 'normal', hour: 'noon' })
  const apply = useCallback((next: KiteDesign) => { setKite(rig, next); setDesign(next) }, [rig])
  const hang = useCallback((mount: CameraMount) => { setCamera(rig, mount); setDesign(rig.design) }, [rig])
  useEffect(() => onRig?.(rig), [onRig, rig])
  return (
    <LookContext.Provider value={look}>
    <group ref={(node) => { rig.root = node }} position={position} scale={scale}>
      <SpawnPoint position={SPAWN} yaw={0} />
      {/* Order matters: the HUD poses the reel, the simulation reads it, the rest draws. */}
      <SharedSky rig={rig} />
      <KiteGrab key={design.shape + design.size} rig={rig} />
      <LineGrab rig={rig} />
      <FlatHud rig={rig} />
      <Simulate rig={rig} />
      <Scenery rig={rig} />
      <Props rig={rig} />
      <Reel rig={rig} />
      <Kite view={rig} design={design} />
      <KiteLine view={rig} />
      <KapRig view={rig} design={design} />
      <Glasses rig={rig} />
      <Suspense fallback={null}><KapStudio rig={rig} camera={design.camera} onMount={hang} /></Suspense>
      <Suspense fallback={null}><ReturnPost rig={rig} /></Suspense>
      <OffHandGuide rig={rig} />
      <Others rig={rig} />
      <Suspense fallback={null}><SignBoard rig={rig} look={look} onLook={setLook} /></Suspense>
      <Suspense fallback={null}><KiteWorkshop design={design} onApply={apply} /></Suspense>
    </group>
    </LookContext.Provider>
  )
}
