import type { KiteId } from '@kitelab/kpe'
import { Text } from '@react-three/drei'
import { Interactable, useXRift } from '@xrift/world-components'
import { useCallback } from 'react'
import { COLORS, FONT_PATH } from '../constants'
import { KITE_LOOKS, KITE_ORDER } from '../kites'
import { KiteModel } from './KiteModel'
import { Surface } from './Surface'

/** The five kites, hung up in front of the player: touch one to fly it. */
export function KiteRack({ kite, onPick }: { kite: KiteId; onPick: (id: KiteId) => void }) {
  const { baseUrl } = useXRift()
  const font = `${baseUrl}${FONT_PATH}`
  const pick = useCallback((id: string) => onPick(id.replace('kitelab-kite-', '') as KiteId), [onPick])
  return (
    <group position={[1.5, 0, -1.4]} rotation={[0, -0.47, 0]} scale={0.86}>
      {[-0.8, 0.8].map((x) => (
        <mesh key={x} position={[x, 0.95, -0.05]}>
          <cylinderGeometry args={[0.03, 0.035, 1.9, 8]} />
          <Surface color="#7a5232" kind="wood" />
        </mesh>
      ))}
      <mesh position={[0, 1.36, -0.05]}>
        <boxGeometry args={[1.7, 1.2, 0.03]} />
        <Surface color="#cfa878" kind="wood" glow={0.7} />
      </mesh>
      <Text font={font} fontSize={0.075} color={COLORS.ink} position={[0, 1.89, -0.02]} anchorY="middle">凧をえらぶ</Text>
      {KITE_ORDER.map((id, i) => {
        const x = i < 3 ? (i - 1) * 0.53 : (i - 3.5) * 0.62
        const chosen = id === kite
        return (
          <group key={id} position={[x, i < 3 ? 1.6 : 1.13, 0]}>
            <Interactable id={`kitelab-kite-${id}`} onInteract={pick} interactionText={`${KITE_LOOKS[id].label}にする`}>
              <mesh position={[0, -0.02, -0.025]}>
                <boxGeometry args={[0.5, 0.44, 0.02]} />
                <meshBasicMaterial color={chosen ? COLORS.yellow : COLORS.paper} />
              </mesh>
              <group position={[0, 0.035, 0.08]} scale={0.2}><KiteModel id={id} strings={false} /></group>
            </Interactable>
            <Text font={font} fontSize={0.05} color={COLORS.ink} position={[0, -0.19, 0]} anchorY="middle">{KITE_LOOKS[id].label}</Text>
          </group>
        )
      })}
      <Text font={font} fontSize={0.052} color={COLORS.ink} position={[0, 0.83, -0.02]} anchorY="middle">
        {`${KITE_LOOKS[kite].label}：${KITE_LOOKS[kite].note}`}
      </Text>
    </group>
  )
}
