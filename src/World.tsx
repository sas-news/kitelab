import { SpawnPoint, useInstanceState, useUsers, useWorldStorage } from '@xrift/world-components'
import type { KiteDesign } from '@kitelab/kpe'
import { memo, Suspense, useCallback, useEffect, useMemo, useReducer, useState } from 'react'
import { DeedBoard } from './components/DeedBoard'
import { Easel } from './components/Easel'
import { Fight } from './components/Fight'
import { FlatHud } from './components/FlatHud'
import { FootMat } from './components/FootMat'
import { Kite } from './components/Kite'
import { KiteWorkshop } from './components/KiteWorkshop'
import { KiteGrab } from './components/KiteGrab'
import { Glasses } from './components/Glasses'
import { KapRig } from './components/KapRig'
import { KapStudio } from './components/KapStudio'
import { InPlace } from './components/InPlace'
import { KiteLine } from './components/KiteLine'
import { LineGrab } from './components/LineGrab'
import { OffHandGuide } from './components/OffHandGuide'
import { Others } from './components/Others'
import { PhotoBoard } from './components/PhotoBoard'
import { Pace } from './components/Pace'
import { Portals } from './components/Portals'
import { Pinwheels } from './components/Pinwheels'
import { Reel } from './components/Reel'
import { Scenery } from './components/Scenery'
import { SharedSky } from './components/SharedSky'
import { SignBoard } from './components/SignBoard'
import { Spare } from './components/Spare'
import { Whereabouts } from './components/Whereabouts'
import { Simulate } from './components/Simulate'
import { Steadier } from './components/Steady'
import { SPAWN } from './constants'
import { Keeper } from './deeds'
import { type Graphics, HOURS, isHour, LookContext, type Look } from './graphics'
import { sameDesign } from './kites'
import { placeAt } from './places'
import { setOut } from './together'
import { activate, announce, createRig, DEFAULT_WIND, type Flight, introduce, markOf, removeFlight, setCamera, setKite, type Rig } from './rig'

export interface WorldProps {
  position?: [number, number, number]
  scale?: number
  /** Development and test hook; the platform never passes it. */
  onRig?: (rig: Rig) => void
  /** The same: what to begin with, where there is no graphics chip. */
  first?: Graphics
}

export const World: React.FC<WorldProps> = ({ position = [0, 0, 0], scale = 1, onRig, first }) => {
  const rig = useMemo(() => createRig('normal', DEFAULT_WIND), [])
  const [, refresh] = useReducer((n: number) => n + 1, 0)
  /** Fine graphics, unless the device cannot keep up; and whatever the player says, once they have said it. */
  const [asked, setAsked] = useState<Graphics | null>(first ?? null), [able, setAble] = useState(true), [guides, setGuides] = useState(true)
  const graphics = asked ?? (able ? 'real' : 'normal')
  // Everybody flies at the same time of day, whatever graphics each has chosen.
  const [shared, setHour] = useInstanceState<unknown>('kitelab-hour', 'noon'), hour = isHour(shared) ? shared : 'noon'
  const look = useMemo<Look>(() => ({ graphics, guides, hour }), [graphics, guides, hour])
  const setLook = useCallback((next: Look) => { if (next.graphics !== graphics) setAsked(next.graphics); setGuides(next.guides); if (next.hour !== hour) setHour(next.hour) }, [graphics, hour, setHour])
  rig.night = HOURS[hour].night
  const slow = useCallback(() => setAble(false), [])
  const { chosen, design } = rig
  const apply = useCallback((next: KiteDesign) => {
    // A camera is hung up, or taken off, with the kite staying where it is.
    if (sameDesign({ ...next, camera: rig.chosen.design.camera }, rig.chosen.design)) setCamera(rig.chosen, next.camera)
    else setKite(rig.chosen, next)
    refresh()
  }, [rig])
  const add = useCallback((next: KiteDesign) => { if (!setOut(rig, next, performance.now() / 1000)) announce(rig, 'あなたの凧は3つとも、だれかが手に持っています') }, [rig])
  const remove = useCallback(() => { if (!removeFlight(rig, rig.chosen)) announce(rig, '手に持っている凧は片づけられません') }, [rig])
  const choose = useCallback(() => {
    const { flights } = rig
    activate(rig, flights[(flights.indexOf(rig.chosen) + 1) % flights.length]!)
  }, [rig])
  const storage = useWorldStorage(), [keeper] = useState(() => new Keeper(storage))
  const id = useUsers().localUser?.id
  useEffect(() => { if (id) { introduce(rig, markOf(id)); refresh() } }, [id, rig])
  useEffect(() => { rig.refresh = refresh; onRig?.(rig) }, [onRig, rig])
  return (
    <LookContext.Provider value={look}>
    <group ref={(node) => { rig.root = node }} position={position} scale={scale}>
      <SpawnPoint position={SPAWN} yaw={0} />
      {/* Order matters: the HUD poses the reel, the simulation reads it, the rest draws. */}
      <SharedSky rig={rig} />
      <Steadier />
      <KiteGrab key={`${rig.tag}${design.shape}${design.size}`} rig={rig} />
      <LineGrab rig={rig} />
      <FlatHud rig={rig} />
      <Simulate rig={rig} />
      {asked === null && able && <Pace rig={rig} onSlow={slow} />}
      <Scenery rig={rig} />
      <Pinwheels rig={rig} />
      {rig.flights.map((flight) => <InPlace key={flight.tag} rig={rig} at={() => placeAt(flight.tip.x)}><OwnFlight flight={flight} design={flight.design} /></InPlace>)}
      {/* In one list, own and others': a reel stays the same object when it changes hands. */}
      {[...rig.flights, ...rig.peers.values()].map((view) => <Reel key={view.tag} rig={rig} view={view} />)}
      <Glasses rig={rig} />
      <Suspense fallback={null}><KapStudio rig={rig} camera={chosen.design.camera} /></Suspense>
      <Suspense fallback={null}><FootMat rig={rig} /></Suspense>
      <OffHandGuide rig={rig} />
      <Others rig={rig} />
      <Fight rig={rig} />
      <Whereabouts rig={rig} />
      <Suspense fallback={null}><Portals rig={rig} /></Suspense>
      {/* The boards are each player's own, and wherever they are. */}
      <group position={[rig.place.x, 0, 0]}>
      <Spare><Suspense fallback={null}><PhotoBoard rig={rig} /></Suspense></Spare>
      <Spare><DeedBoard rig={rig} keeper={keeper} /></Spare>
      <Spare><Easel rig={rig} keeper={keeper} /></Spare>
      <Suspense fallback={null}><SignBoard rig={rig} look={look} onLook={setLook} /></Suspense>
      <Suspense fallback={null}>
        <KiteWorkshop
          key={chosen.tag} rig={rig} keeper={keeper} design={chosen.design} number={rig.flights.indexOf(chosen) + 1} count={rig.flights.length}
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
