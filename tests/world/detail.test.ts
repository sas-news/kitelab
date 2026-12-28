import { BoxGeometry, Group, Mesh, MeshBasicMaterial, PerspectiveCamera, Raycaster, Vector3 } from 'three'
import { describe, expect, it } from 'vitest'
import { Detail } from '../../src/platform/detail'
import { unseen } from '../../src/platform/view'

const lens = new PerspectiveCamera(70, 1, 0.1, 1000), eye = new Vector3()
const drawn = (mesh: Mesh) => (mesh as { boundingSphere?: { radius: number } }).boundingSphere === undefined
const at = (size: number, far: number) => { const m = new Mesh(new BoxGeometry(size, size, size), new MeshBasicMaterial()); m.position.z = -far; return m }

describe('what is left out', () => {
  it('is what is too small to be seen, and it comes back', () => {
    const all = new Group(), small = at(0.02, 100), big = at(2, 100), close = at(0.02, 2), detail = new Detail()
    all.add(small, big, close); all.updateMatrixWorld()
    detail.gather(all); detail.from(lens, eye)
    expect([small, big, close].map(drawn)).toEqual([false, true, true])
    // It can be pointed at all the same.
    expect(new Raycaster(eye, new Vector3(0, 0, -1)).intersectObject(small)).not.toHaveLength(0)
    detail.gather(all); detail.from(lens, new Vector3(0, 0, -99))
    expect(drawn(small)).toBe(true)
    detail.from(lens, eye); detail.release()
    expect(drawn(small)).toBe(true)
  })
  it('is never a thing that is always to be drawn', () => {
    const all = new Group(), small = at(0.02, 100), detail = new Detail()
    small.frustumCulled = false; all.add(small); all.updateMatrixWorld()
    detail.gather(all); detail.from(lens, eye)
    expect(drawn(small)).toBe(true)
  })
})

it('nobody looks through what is only there to be bumped into', () => {
  const all = new Group(), node = new Group(), inside = at(1, 5)
  node.add(inside); all.add(node); all.updateMatrixWorld()
  unseen(node)
  const ray = new Raycaster(eye, new Vector3(0, 0, -1)); ray.layers.set(11); inside.layers.enable(11)
  expect(ray.intersectObject(all)).toHaveLength(0)
  // Whoever asks for its place still gets it.
  inside.position.x = 3; inside.updateWorldMatrix(true, false)
  expect(inside.matrixWorld.elements[12]).toBe(3)
})
