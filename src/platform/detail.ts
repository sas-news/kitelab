import { Mesh, type Object3D, type PerspectiveCamera, Sphere, Vector3 } from 'three'

/** In parts of the height of the picture: thinner than the one a thing is no more than a dot, and lower than the other nobody can read a word. */
const DOT = 0.0003, WORD = 0.0018
/** What has gone comes back only when it is this much larger again, so that nothing blinks at the border. */
const AGAIN = 1.2
/** Nothing is seen of this from anywhere. */
const NOWHERE = new Sphere(new Vector3(), -Infinity)
interface Item { mesh: Mesh & { boundingSphere?: Sphere | null }; size: number; least: number }

/** The second longest side: a long thin thing goes when it gets too thin. */
function thickness(mesh: Mesh): number {
  const { geometry } = mesh
  if (!geometry.boundingBox) geometry.computeBoundingBox()
  const { min, max } = geometry.boundingBox!
  return [max.x - min.x, max.y - min.y, max.z - min.z].sort((a, b) => b - a)[1]!
}

/**
 * Leaves out what is too small to be made out from where one looks: the words on a board across the
 * field, or all of the boards for a camera a hundred metres up. Works through the culling of three:
 * nothing is switched off, so whatever else shows and hides these things is not disturbed, and they
 * can still be pointed at. What is itself never culled is left alone.
 */
export class Detail {
  private items: Item[] = []
  private readonly at = new Vector3()

  /** Looks round for what there is; now and then, as things come and go. */
  gather(root: Object3D): void {
    const gone = new Set(this.items.filter(({ mesh }) => mesh.boundingSphere === NOWHERE).map(({ mesh }) => mesh))
    this.release()
    root.traverse((o) => {
      if (!(o instanceof Mesh) || !o.frustumCulled || 'isInstancedMesh' in o || Array.isArray(o.material) || (o as Item['mesh']).boundingSphere !== undefined) return
      const letters = (o as { fontSize?: number }).fontSize
      this.items.push({ mesh: o, size: letters ?? thickness(o), least: letters === undefined ? DOT : WORD })
    })
    for (const { mesh } of this.items) if (gone.has(mesh)) mesh.boundingSphere = NOWHERE
  }

  /** Everything is as it was. */
  release(): void {
    for (const { mesh } of this.items) if (mesh.boundingSphere === NOWHERE) delete mesh.boundingSphere
    this.items = []
  }

  /** For whoever looks from here, with this lens. */
  from(lens: PerspectiveCamera, eye: Vector3): void {
    const zoom = lens.projectionMatrix.elements[5]! / 2
    for (const { mesh, size, least } of this.items) {
      const e = mesh.matrixWorld.elements, far = this.at.set(e[12]!, e[13]!, e[14]!).distanceTo(eye), [, scale] = [Math.hypot(e[0]!, e[1]!, e[2]!), Math.hypot(e[4]!, e[5]!, e[6]!), Math.hypot(e[8]!, e[9]!, e[10]!)].sort((a, b) => a - b)
      // The middle one of the three: what lies on a board is drawn out along the third (see `Steady`).
      if (size * scale! * zoom < least * far * (mesh.boundingSphere === NOWHERE ? AGAIN : 1)) mesh.boundingSphere = NOWHERE
      else if (mesh.boundingSphere === NOWHERE) delete mesh.boundingSphere
    }
  }
}
