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

/** DevEnvironment supplies '/'; preserve its interaction set but honor Vite's base. */
function DevWorld() {
  const context = useXRift()
  const value = useMemo(() => ({
    ...context,
    baseUrl: import.meta.env.BASE_URL,
  }), [context])
  return (
    <XRiftContext.Provider value={value}>
      <World />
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
