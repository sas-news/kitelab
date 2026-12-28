import { SpawnPoint, useInstanceState } from '@xrift/world-components'
import type { CameraMount, KiteDesign } from '@kitelab/kpe'
import { memo, Suspense, useCallback, useEffect, useMemo, useReducer, useState } from 'react'
import { FlatHud } from './components/FlatHud'
import { FootMat } from './components/FootMat'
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
import { Portals } from './components/Portals'
import { Props } from './components/Props'
import { Reel } from './components/Reel'
import { Scenery } from './components/Scenery'
import { SharedSky } from './components/SharedSky'
import { SignBoard } from './components/SignBoard'
import { Whereabouts } from './components/Whereabouts'
import { Simulate } from './components/Simulate'
import { SPAWN } from './constants'
import { isHour, LookContext, type Look } from './graphics'
import { activate, addFlight, createRig, DEFAULT_WIND, type Flight, removeFlight, setCamera, setKite, type Rig } from './rig'

export interface WorldProps {
  position?: [number, number, number]
  scale?: number
  /** Development and test hook; the platform never passes it. */
  onRig?: (rig: Rig) => void
}

export const World: React.FC<WorldProps> = ({ position = [0, 0, 0], scale = 1, onRig }) => {
  const rig = useMemo(() => createRig('normal', DEFAULT_WIND), [])
  const [, refresh] = useReducer((n: number) => n + 1, 0)
  const [own, setOwn] = useState<Pick<Look, 'graphics' | 'guides'>>({ graphics: 'normal', guides: true })
  // Everybody flies at the same time of day, whatever graphics each has chosen.
  const [shared, setHour] = useInstanceState<unknown>('kitelab-hour', 'noon'), hour = isHour(shared) ? shared : 'noon'
  const look = useMemo<Look>(() => ({ ...own, hour }), [own, hour])
  const setLook = useCallback(({ hour: next, ...rest }: Look) => { setOwn(rest); if (next !== hour) setHour(next) }, [hour, setHour])
  const { chosen, design } = rig
  const apply = useCallback((next: KiteDesign) => { setKite(rig.chosen, next); refresh() }, [rig])
  const hang = useCallback((mount: CameraMount) => { setCamera(rig.chosen, mount); refresh() }, [rig])
  const add = useCallback((next: KiteDesign) => { addFlight(rig, next) }, [rig])
  const remove = useCallback(() => { removeFlight(rig, rig.chosen) }, [rig])
  const choose = useCallback(() => {
    const { flights } = rig
    activate(rig, flights[(flights.indexOf(rig.chosen) + 1) % flights.length]!)
  }, [rig])
  useEffect(() => { rig.refresh = refresh; onRig?.(rig) }, [onRig, rig])
  return (
    <LookContext.Provider value={look}>
    <group ref={(node) => { rig.root = node }} position={position} scale={scale}>
      <SpawnPoint position={SPAWN} yaw={0} />
      {/* Order matters: the HUD poses the reel, the simulation reads it, the rest draws. */}
      <SharedSky rig={rig} />
      <KiteGrab key={`${rig.tag}${design.shape}${design.size}`} rig={rig} />
      <LineGrab rig={rig} />
      <FlatHud rig={rig} />
      <Simulate rig={rig} />
      <Scenery rig={rig} />
      <Props rig={rig} />
      {rig.flights.map((flight) => <OwnFlight key={flight.tag} flight={flight} design={flight.design} />)}
      {/* In one list, own and others': a reel stays the same object when it changes hands. */}
      {[...rig.flights, ...rig.peers.values()].map((view) => <Reel key={view.tag} rig={rig} view={view} />)}
      <Glasses rig={rig} />
      <Suspense fallback={null}><KapStudio rig={rig} camera={chosen.design.camera} onMount={hang} /></Suspense>
      <Suspense fallback={null}><FootMat rig={rig} /></Suspense>
      <OffHandGuide rig={rig} />
      <Others rig={rig} />
      <Whereabouts rig={rig} />
      <Suspense fallback={null}><Portals rig={rig} /></Suspense>
      {/* The boards are each player's own, and wherever they are. */}
      <group position={[rig.place.x, 0, 0]}>
      <Suspense fallback={null}><SignBoard rig={rig} look={look} onLook={setLook} /></Suspense>
      <Suspense fallback={null}>
        <KiteWorkshop
          key={chosen.tag} rig={rig} design={chosen.design} number={rig.flights.indexOf(chosen) + 1} count={rig.flights.length}
          onApply={apply} onAdd={add} onRemove={remove} onChoose={choose}
        />
      </Suspense>
      </group>
    </group>
    </LookContext.Provider>
  )
}

const OwnFlight = memo(function OwnFlight({ flight, design }: { flight: Flight; design: KiteDesign }) {
  return (
    <>
      <Kite view={flight} design={design} />
      <KiteLine view={flight} line={design.line} />
      <KapRig view={flight} design={design} />
    </>
  )
})
