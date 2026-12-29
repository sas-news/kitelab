/**
 * 開発環境用エントリーポイント
 *
 * ローカル開発時（npm run dev）に使用されます。
 * 本番ビルド（npm run build）では使用されません（vite.config.ts で入口から外しています）。
 */

import { UsersContext, UsersProvider, useWorldStorage, WorldStorageProvider, XRiftContext, XRiftProvider, useXRift } from '@xrift/world-components'
import { DevEnvironment } from '@xrift/world-components/dev'
import type { SharedWorldStorage, WorldStorageContextValue, CameraConfig, PhysicsConfig, PlayerMovement, UsersContextValue } from '@xrift/world-components'
import { createContext, type ReactNode, useContext, useEffect, useMemo, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { World } from './World'
import xriftConfig from '../xrift.json'

const rootElement = document.getElementById('root')
if (!rootElement) throw new Error('Root element not found')

const worldConfig = xriftConfig.world as {
  physics?: PhysicsConfig
  camera?: CameraConfig
  outputBufferType?: string
}

/**
 * DevEnvironment's walking code (0.77.4) stops every key event on window before its own
 * grab handler hears G, so nothing can be picked up locally on a PC. Let G through.
 * Registered here, before DevEnvironment mounts, so that it runs first. Not in production.
 */
window.addEventListener('keydown', (event) => {
  if (event.key.toLowerCase() !== 'g') return
  event.stopPropagation = () => {}
  event.stopImmediatePropagation = () => {}
}, { capture: true })

/** Lets tests/e2e read the flight; dev entry only. */
const exposeRig = (rig: unknown) => { (window as unknown as { kitelab: unknown }).kitelab = rig }

/** Handed on past DevEnvironment, which knows of nobody else. */
const Crowd = createContext<UsersContextValue | undefined>(undefined)

/** DevEnvironment reads what is stored only once; two tabs are to see what the other writes. */
const SHELF = 'kitelab-dev-storage'
const shelf = () => JSON.parse(localStorage.getItem(SHELF) ?? '{}') as Record<string, unknown>
const put = (key: string, value: unknown) => localStorage.setItem(SHELF, JSON.stringify({ ...shelf(), [key]: value }))
const together: SharedWorldStorage = {
  get: async (key) => shelf()[key],
  list: async () => Object.entries(shelf()).map(([key, value]) => ({ key, value })),
  set: async (key, value) => put(key, value),
  increment: async (key, delta) => { const n = Number(shelf()[key] ?? 0) + delta; put(key, n); return n },
  delete: async (key) => put(key, undefined),
}

/** Whoever is logged in finds what they have done again after a reload, as on the platform. */
const own: Pick<WorldStorageContextValue['player'], 'get' | 'set'> = {
  get: async (key: string) => shelf()[`own.${key}`] as never,
  set: async (key: string, value: unknown) => put(`own.${key}`, value),
}

/** For tests on a machine without a graphics chip. */
const plain = new URLSearchParams(window.location.search).has('plain') ? 'normal' as const : undefined
const login = new URLSearchParams(window.location.search).has('login')

/** DevEnvironment supplies '/'; preserve its interaction set but honor Vite's base. */
function DevWorld() {
  const context = useXRift(), users = useContext(UsersContext), others = useContext(Crowd)
  // Everybody is a guest here; with ?login they are not, and may put up pictures.
  const crowd = useMemo(() => {
    const all = others ?? users
    return login && all?.localUser ? { ...all, localUser: { ...all.localUser, isGuest: false } } : others
  }, [others, users])
  const kept = useWorldStorage(), storage = useMemo(() => ({ ...kept, ...(others ? { shared: together } : {}), ...(login ? { player: { ...kept.player, ...own } } : {}) }), [others, kept])
  const value = useMemo(() => ({
    ...context,
    baseUrl: import.meta.env.BASE_URL,
  }), [context])
  return (
    <XRiftContext.Provider value={value}>
      <WorldStorageProvider value={storage}>
        {crowd ? <UsersProvider implementation={crowd}><World onRig={exposeRig} first={plain} /></UsersProvider> : <World onRig={exposeRig} first={plain} />}
      </WorldStorageProvider>
    </XRiftContext.Provider>
  )
}

/**
 * Open the page twice with ?peer to fly together: DevEnvironment delivers no events and
 * shares no state, so tabs of one browser stand in for the instance.
 */
function Peers({ children }: { children: ReactNode }) {
  const [states, setStates] = useState(() => new Map<string, unknown>())
  const link = useMemo(() => {
    const channel = new BroadcastChannel('kitelab-dev'), me = Math.random().toString(36).slice(2)
    const listeners = new Map<string, Set<(data: unknown) => void>>()
    return {
      channel, me, listeners,
      events: {
        subscribe: (name: string, listener: (data: unknown) => void) => {
          if (!listeners.has(name)) listeners.set(name, new Set())
          listeners.get(name)!.add(listener)
          return () => { listeners.get(name)?.delete(listener) }
        },
        emit: (name: string, payload: unknown) => channel.postMessage({ name, payload, senderId: me, timestamp: Date.now() }),
      },
    }
  }, [])
  useEffect(() => {
    link.channel.onmessage = ({ data }) => {
      if (data.state) setStates((old) => new Map(old).set(data.state, data.payload))
      else link.listeners.get(data.name)?.forEach((listener) => listener({ payload: data.payload, senderId: data.senderId, timestamp: data.timestamp }))
    }
  }, [link])
  // Who else is here and where they stand, for whatever looks at the other players.
  const [crowd, setCrowd] = useState<string[]>([])
  const places = useMemo(() => new Map<string, PlayerMovement>(), [])
  const stand = (x: number, y: number, z: number): PlayerMovement => ({
    position: { x, y, z }, direction: { x: 0, z: 0 }, horizontalSpeed: 0, verticalSpeed: 0, rotation: { yaw: 0, pitch: 0 }, isGrounded: true, isJumping: false,
  })
  useEffect(() => {
    const said = link.listeners.get('dev-place') ?? new Set()
    link.listeners.set('dev-place', said)
    const hear = (event: unknown) => {
      const { payload, senderId } = event as { payload: [number, number, number]; senderId: string }
      places.set(senderId, stand(...payload))
      setCrowd((old) => (old.includes(senderId) ? old : [...old, senderId]))
    }
    said.add(hear)
    const timer = setInterval(() => {
      const rig = (window as unknown as { kitelab?: { eye?: { toArray: () => number[] } } }).kitelab
      if (rig?.eye) { const [x, y, z] = rig.eye.toArray(); link.events.emit('dev-place', [x, y! - 1.6, z]) }
    }, 200)
    return () => { said.delete(hear); clearInterval(timer) }
  }, [link, places])
  const users = useMemo<UsersContextValue>(() => {
    const user = (id: string) => ({ id, displayName: `Player ${id.slice(0, 3)}`, avatarUrl: null, isGuest: true })
    return { localUser: user(link.me), remoteUsers: crowd.map(user), getMovement: (id) => places.get(id), getLocalMovement: () => stand(0, 0, 0) }
  }, [crowd, link, places])
  const shared = useMemo(() => ({
    states,
    sendState: (state: string, payload: unknown) => {
      setStates((old) => new Map(old).set(state, payload))
      link.channel.postMessage({ state, payload })
    },
  }), [link, states])
  return (
    <XRiftProvider baseUrl={import.meta.env.BASE_URL} instanceStateImplementation={shared} instanceEventImplementation={link.events}>
      <Crowd.Provider value={users}>{children}</Crowd.Provider>
    </XRiftProvider>
  )
}
const Alone = ({ children }: { children: ReactNode }) => <XRiftProvider baseUrl={import.meta.env.BASE_URL}>{children}</XRiftProvider>
const Instance = new URLSearchParams(window.location.search).has('peer') ? Peers : Alone

createRoot(rootElement).render(
  <Instance>
    <DevEnvironment
      physicsConfig={worldConfig.physics}
      camera={worldConfig.camera}
      outputBufferType={worldConfig.outputBufferType}
    >
      <DevWorld />
    </DevEnvironment>
  </Instance>,
)
