import { Text } from '@react-three/drei'
import { useFrame } from '@react-three/fiber'
import { useXRift } from '@xrift/world-components'
import { useMemo, useRef, useState } from 'react'
import { Color, type Mesh, type MeshBasicMaterial } from 'three'
import { FONT_PATH } from '../constants'
import { HintHolder, hintFor, reelLabel } from '../hints'
import { CONTROL_WORDS, detectFlatDevice } from '../platform/device'
import { useLook } from '../graphics'
import { fightHint } from '../duel'
import { knotHint } from '../tangles'
import { newsOf, wayBack, type Rig } from '../rig'

const BAR = 0.9
const EASY = new Color('#7fd17a')
const HARD = new Color('#ff6a3d')

/** Height, line, pull and what the reel is doing. About 1 unit wide, centred. */
export function StatusPanel({ rig, withHints = false, overlay = false }: {
  rig: Rig
  withHints?: boolean
  overlay?: boolean
}) {
  const { baseUrl } = useXRift(), hints = useLook().guides && withHints
  const [text, setText] = useState({ main: '', reel: '', hint: '' })
  const bar = useRef<Mesh>(null)
  const clock = useRef(0)
  const temp = useMemo(() => ({ holder: new HintHolder(), air: { x: 0, y: 0, z: 0 } }), [])

  useFrame((_, delta) => {
    const { session } = rig
    const pull = session.phase === 'flying' ? Math.min(1, session.strain) : 0
    if (bar.current) {
      bar.current.scale.x = Math.max(0.001, pull)
      bar.current.position.x = -BAR / 2 * (1 - pull)
      ;(bar.current.material as MeshBasicMaterial).color.lerpColors(EASY, HARD, pull)
    }
    clock.current += delta
    if (clock.current < 0.2) return
    clock.current = 0
    const { x, y, z } = rig.tip
    rig.wind.sample(x, y + 1, z, session.sim.time, temp.air)
    const device = rig.inVR ? 'vr' : detectFlatDevice()
    const next = {
      main: `高さ ${session.height.toFixed(0)}m　糸 ${session.lineOut.toFixed(0)}m　風 ${Math.hypot(temp.air.x, temp.air.z).toFixed(0)}m/s`,
      reel: reelLabel(session),
      hint: hints ? temp.holder.next(newsOf(rig) || fightHint(rig) || knotHint(rig) || hintFor(session, CONTROL_WORDS[device]) || wayBack(rig), session.sim.time) : '',
    }
    setText((old) => (old.main === next.main && old.reel === next.reel && old.hint === next.hint ? old : next))
  })

  const style = {
    font: `${baseUrl}${FONT_PATH}`, color: '#ffffff', outlineColor: COLOR_INK, outlineWidth: '9%' as const,
    anchorX: 'center' as const, anchorY: 'middle' as const, renderOrder: overlay ? 1002 : 1,
    'material-depthTest': !overlay, 'material-fog': false, 'material-toneMapped': false,
  }
  return (
    <group>
      <Text {...style} fontSize={0.09} position={[0, 0.07, 0]}>{text.main}</Text>
      <mesh position={[0, -0.03, 0]} renderOrder={1000}>
        <planeGeometry args={[BAR + 0.02, 0.045]} />
        <meshBasicMaterial color={COLOR_INK} transparent opacity={0.6} depthTest={!overlay} depthWrite={false} fog={false} toneMapped={false} />
      </mesh>
      <mesh ref={bar} position={[0, -0.03, 0.002]} renderOrder={1001}>
        <planeGeometry args={[BAR, 0.028]} />
        <meshBasicMaterial transparent depthTest={!overlay} depthWrite={false} fog={false} toneMapped={false} />
      </mesh>
      <Text {...style} fontSize={0.07} position={[0, -0.11, 0]}>{text.reel}</Text>
      {withHints && <Text {...style} color="#ffe49a" fontSize={0.08} position={[0, 0.2, 0]}>{text.hint}</Text>}
    </group>
  )
}

const COLOR_INK = '#22313a'
