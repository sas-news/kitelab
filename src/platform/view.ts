import type { Fog, Camera, Object3D, Scene, WebGLRenderer, WebGLRenderTarget } from 'three'

/** Things only the player's own eyes should see: view models, figures, and every screen showing a lens's picture. */
export const eyesOnly = new Set<Object3D>()
export const forEyesOnly = (node: Object3D | null): (() => void) | undefined => {
  if (!node) return undefined
  eyesOnly.add(node)
  return () => { eyesOnly.delete(node) }
}

const hidden: Object3D[] = []

/** Draw the world through another lens into a texture, also while a headset is presenting. */
export function renderView(gl: WebGLRenderer, scene: Scene, lens: Camera, target: WebGLRenderTarget): void {
  const previous = gl.getRenderTarget(), shadows = gl.shadowMap.autoUpdate, xr = gl.xr.enabled
  hidden.length = 0
  for (const node of eyesOnly) if (node.visible) { node.visible = false; hidden.push(node) }
  gl.xr.enabled = false
  gl.shadowMap.autoUpdate = false
  gl.setRenderTarget(target)
  gl.clear()
  // The haze lies low: from up there one sees a good deal further.
  const fog = scene.fog as Fog | null, far = fog?.far ?? 0
  if (fog && far) fog.far = far + Math.max(0, lens.matrixWorld.elements[13]! - 10) * 14
  gl.render(scene, lens)
  if (fog && far) fog.far = far
  gl.setRenderTarget(previous)
  gl.shadowMap.autoUpdate = shadows
  gl.xr.enabled = xr
  for (const node of hidden) node.visible = true
}
