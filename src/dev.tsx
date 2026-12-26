/**
 * 開発環境用エントリーポイント
 *
 * ローカル開発時（npm run dev）に使用されます。
 * 本番ビルド（npm run build）では使用されません（vite.config.ts で入口から外しています）。
 */

import { XRiftContext, XRiftProvider, useXRift } from '@xrift/world-components'
import { DevEnvironment } from '@xrift/world-components/dev'
import type { CameraConfig, PhysicsConfig } from '@xrift/world-components'
import { type ReactNode, useEffect, useMemo, useState } from 'react'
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

/** DevEnvironment supplies '/'; preserve its interaction set but honor Vite's base. */
function DevWorld() {
  const context = useXRift()
  const value = useMemo(() => ({
    ...context,
    baseUrl: import.meta.env.BASE_URL,
  }), [context])
  return (
    <XRiftContext.Provider value={value}>
      <World onRig={exposeRig} />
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
  const shared = useMemo(() => ({
    states,
    sendState: (state: string, payload: unknown) => {
      setStates((old) => new Map(old).set(state, payload))
      link.channel.postMessage({ state, payload })
    },
  }), [link, states])
  return (
    <XRiftProvider baseUrl={import.meta.env.BASE_URL} instanceStateImplementation={shared} instanceEventImplementation={link.events}>
      {children}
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
