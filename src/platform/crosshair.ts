import { LAYERS } from '@xrift/world-components'
import type { Object3D, PerspectiveCamera, Ray, Raycaster } from 'three'

/** Same reach as the platform's own crosshair. */
const REACH = 3.5

/** Off by more than this share of the screen, it is something else: an open keyboard, or a picture of another shape. */
const MOST = 0.15
const STILL = { x: 0, y: 0 }
let page: { top: number; height: number } | null = null, wait = 0

/**
 * Along what the platform goes by when a button is pressed: straight out of the camera, wherever in
 * the picture that is. As in the picture last drawn: the view may have turned since, but nobody has seen that yet.
 */
export function aimRay(camera: PerspectiveCamera, ray: Ray): Ray {
  const { elements: e } = camera.matrixWorld
  ray.origin.setFromMatrixPosition(camera.matrixWorld)
  ray.direction.set(-e[8]!, -e[9]!, -e[10]!).normalize()
  return ray
}

/**
 * The platform draws its crosshair in the middle of the browser's window, but presses what lies
 * straight ahead of the camera, which is the middle of the canvas. On a phone, where bars come and
 * go, the two can be of different heights, and then something lower or higher than the crosshair is
 * pressed. So the picture is moved until what lies ahead is under the crosshair.
 * `sway` moves it further, as a share of half the height, for a moment's jolt.
 * Returns by how much, as a share of half the height, upward.
 */
export function centreOnCrosshair(camera: PerspectiveCamera, canvas: HTMLCanvasElement, away: boolean, delta: number, sway: Readonly<{ x: number; y: number }> = STILL): number {
  // Measuring makes the browser lay out the page: now and then is enough.
  if (page === null || (wait -= delta) < 0) { const { top, height } = canvas.getBoundingClientRect(); page = { top, height }; wait = 0.5 }
  const { top, height } = page, down = innerHeight / 2 - (top + height / 2), off = away || height < 1 || Math.abs(down) < 1 || Math.abs(down) > height * MOST ? 0 : down
  const wide = Math.round(height * camera.aspect), { view } = camera
  // To an eighth of a pixel: a picture that stands still is not set up anew.
  const right = Math.round(sway.x * height * 4) / 8, down8 = Math.round(sway.y * height * 4) / 8, x = -right, y = down8 - off
  if (x === 0 && y === 0) { if (view?.enabled) camera.clearViewOffset(); return 0 }
  if (!view?.enabled || view.offsetY !== y || view.offsetX !== x || view.fullHeight !== height || view.fullWidth !== wide) camera.setViewOffset(wide, height, x, y, wide, height)
  return off === 0 ? 0 : -2 * off / height
}

/** The button of the world that a press would go to now, if any. */
export function aimAt(ray: Raycaster, camera: PerspectiveCamera, objects: Iterable<Object3D>): Object3D | null {
  ray.layers.set(LAYERS.INTERACTABLE)
  ray.far = REACH
  aimRay(camera, ray.ray)
  ray.camera = camera
  let node: Object3D | null = ray.intersectObjects([...objects], true)[0]?.object ?? null
  while (node && typeof node.userData.onInteract !== 'function') node = node.parent
  return node && node.userData.enabled !== false ? node : null
}
