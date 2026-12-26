/**
 * 開発環境用エントリーポイント
 *
 * ローカル開発時（npm run dev）に使用されます。
 * 本番ビルド（npm run build）では使用されません（vite.config.ts で入口から外しています）。
 */

import { XRiftContext, XRiftProvider, useXRift } from '@xrift/world-components'
import { DevEnvironment } from '@xrift/world-components/dev'
import type { CameraConfig, PhysicsConfig } from '@xrift/world-components'
import { useMemo } from 'react'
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

createRoot(rootElement).render(
  <XRiftProvider baseUrl={import.meta.env.BASE_URL}>
    <DevEnvironment
      physicsConfig={worldConfig.physics}
      camera={worldConfig.camera}
      outputBufferType={worldConfig.outputBufferType}
    >
      <DevWorld />
    </DevEnvironment>
  </XRiftProvider>,
)
