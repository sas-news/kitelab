import type { PerspectiveCamera, Camera, Object3D, Scene, WebGLRenderer, WebGLRenderTarget } from 'three'

/** Things only the player's own eyes should see: view models, figures, and every screen showing a lens's picture. */
export const eyesOnly = new Set<Object3D>()
export const forEyesOnly = (node: Object3D | null): (() => void) | undefined => {
  if (!node) return undefined
  eyesOnly.add(node)
  return () => { eyesOnly.delete(node) }
}

/** Puts up what only a lens sees, for that lens; with null it is taken down again. */
export const lensOnly = new Set<(lens: PerspectiveCamera | null) => void>()

/**
 * For what is only there to be bumped into. The physics engine asks each of these for its place
 * once; after that nobody has to pass by more than a thousand of them for every picture and
 * every look at what is being pointed at.
 */
export function unseen(node: Object3D | null): void {
  if (!node) return
  node.visible = false
  node.updateMatrixWorld = () => {}
  node.layers.enableAll()
  // To three this means: look no further down here.
  node.raycast = () => false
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
  for (const show of lensOnly) show(lens as PerspectiveCamera)
  gl.render(scene, lens)
  for (const show of lensOnly) show(null)
  gl.setRenderTarget(previous)
  gl.shadowMap.autoUpdate = shadows
  gl.xr.enabled = xr
  for (const node of hidden) node.visible = true
}
