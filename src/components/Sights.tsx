import { useEffect, useMemo } from 'react'
import { DoubleSide, type Material, MeshBasicMaterial, MeshLambertMaterial, MeshStandardMaterial } from 'three'
import { useLook } from '../graphics'
import { createSights } from '../sights'

/**
 * With no hills in the photographs, they come out only for a lens that is well up. The ground
 * there is a picture too and hides nothing: what is below it has to be left out.
 */
function fromAbove<T extends Material>(material: T): T {
  material.onBeforeCompile = (shader) => {
    shader.vertexShader = `varying float vHigh;\n${shader.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nvHigh = position.y;')}`
    shader.fragmentShader = shader.fragmentShader.replace('#include <clipping_planes_fragment>', /* glsl */`#include <clipping_planes_fragment>
      if (vHigh < 0.2) discard;
      if (fract(sin(dot(floor(gl_FragCoord.xy), vec2(12.9898, 78.233))) * 43758.5453) > smoothstep(10.0, 26.0, cameraPosition.y)) discard;`)
    shader.fragmentShader = `varying float vHigh;\n${shader.fragmentShader}`
  }
  return material
}

/** Things out of reach on foot, to be found and photographed from the kite. */
export function Sights() {
  const real = useLook().graphics === 'real'
  const shapes = useMemo(createSights, [])
  const materials = useMemo(() => {
    const look = { vertexColors: true, side: DoubleSide }
    return {
      ground: real ? fromAbove(new MeshStandardMaterial({ ...look, roughness: 1 })) : new MeshLambertMaterial(look),
      lamps: real ? fromAbove(new MeshBasicMaterial(look)) : new MeshBasicMaterial(look),
    }
  }, [real])
  useEffect(() => () => { shapes.ground.dispose(); shapes.lamps.dispose() }, [shapes])
  useEffect(() => () => { materials.ground.dispose(); materials.lamps.dispose() }, [materials])
  return (
    <>
      <mesh geometry={shapes.ground} material={materials.ground} frustumCulled={false} />
      <mesh geometry={shapes.lamps} material={materials.lamps} frustumCulled={false} />
    </>
  )
}
