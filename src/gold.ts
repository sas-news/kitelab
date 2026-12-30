import { DataTexture, DoubleSide, LinearFilter, LinearMipmapLinearFilter, MeshMatcapMaterial, NoColorSpace, RepeatWrapping, SRGBColorSpace, type Texture, Vector2 } from 'three'

/**
 * Gold leaf. What makes gold of a yellow is what is mirrored in it, so the cloth carries a small
 * picture of bright and dark as seen in polished gold from every side (a "matcap"): it needs no
 * lamps, and glints as the kite turns, in plain graphics too.
 */
const SIDE = 128, LEAVES = 7
const step = (a: number, b: number, x: number) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t) }
const bell = (x: number, at: number, wide: number) => Math.exp(-(((x - at) / wide) ** 2))

/** From the deepest shade in it to where the light itself is seen. */
const SHINE = [[0, 84, 56, 10], [0.22, 158, 112, 24], [0.42, 222, 176, 50], [0.62, 250, 216, 92], [0.82, 255, 240, 164], [1, 255, 254, 240]] as const
function shine(v: number, out: Uint8Array, i: number): void {
  const x = Math.min(1, Math.max(0, v)), k = Math.max(1, SHINE.findIndex((s) => s[0] >= x)), a = SHINE[k - 1]!, b = SHINE[k]!, t = (x - a[0]) / (b[0] - a[0])
  for (let c = 0; c < 3; c += 1) out[i + c] = a[c + 1]! + (b[c + 1]! - a[c + 1]!) * t
  out[i + 3] = 255
}

function createShine(): DataTexture {
  const data = new Uint8Array(SIDE * SIDE * 4)
  for (let j = 0; j < SIDE; j += 1) for (let i = 0; i < SIDE; i += 1) {
    let x = (i + 0.5) / SIDE * 2 - 1, y = (j + 0.5) / SIDE * 2 - 1
    const r = Math.hypot(x, y); if (r > 0.99) { x *= 0.99 / r; y *= 0.99 / r }
    const z = Math.sqrt(1 - x * x - y * y), up = 2 * z * y, side = 2 * z * x
    // Sky above, a dark rim of land, ground below that throws some light back; and two long bright windows aslant.
    const slant = up * 0.82 + side * 0.57
    const v = 0.46 + 0.24 * step(-0.1, 0.8, up) - 0.24 * bell(up, -0.2, 0.17) + 0.05 * step(-0.35, -0.9, up) + 0.6 * bell(slant, 0.42, 0.1) + 0.3 * bell(slant, 0.74, 0.05) + 0.24 * bell(slant, -0.5, 0.08) - 0.12 * step(0.75, 1, r)
    shine(v, data, (j * SIDE + i) * 4)
  }
  return finish(new DataTexture(data, SIDE, SIDE), true)
}

/** The leaves it is laid on in, each lying a little otherwise, and the creases in them: as directions of the surface. */
function createCreases(): DataTexture {
  const size = 256, data = new Uint8Array(size * size * 4), dice = (a: number, b: number, c: number) => { const v = Math.sin(a * 127.1 + b * 311.7 + c * 74.7) * 43758.5453; return v - Math.floor(v) }
  const height = (x: number, y: number) => {
    const u = x / size, v = y / size, W = Math.PI * 2
    return 0.5 * Math.sin(W * (3 * u + 2 * v) + 2.2 * Math.sin(W * (2 * v - u))) + 0.35 * Math.sin(W * (5 * v - 4 * u) + 1.7 * Math.sin(W * 3 * u)) + 0.16 * Math.sin(W * (11 * u + 7 * v) + 2 * Math.sin(W * 5 * v))
  }
  for (let j = 0; j < size; j += 1) for (let i = 0; i < size; i += 1) {
    const u = i / size * LEAVES, v = j / size * LEAVES, a = Math.floor(u), b = Math.floor(v), edge = Math.min(u - a, 1 - u + a, v - b, 1 - v + b)
    const nx = (dice(a, b, 1) - 0.5) * 0.3 + (height(i + 1, j) - height(i - 1, j)) * 1.1 + (edge < 0.035 ? 0.25 : 0)
    const ny = (dice(a, b, 2) - 0.5) * 0.3 + (height(i, j + 1) - height(i, j - 1)) * 1.1 + (edge < 0.035 ? 0.25 : 0), n = Math.hypot(nx, ny, 1)
    data.set([(nx / n * 0.5 + 0.5) * 255, (ny / n * 0.5 + 0.5) * 255, (0.5 / n + 0.5) * 255, 255], (j * size + i) * 4)
  }
  return finish(new DataTexture(data, size, size), false)
}
function finish(texture: DataTexture, color: boolean): DataTexture {
  texture.colorSpace = color ? SRGBColorSpace : NoColorSpace
  texture.magFilter = LinearFilter; texture.minFilter = LinearMipmapLinearFilter; texture.generateMipmaps = true
  texture.wrapS = texture.wrapT = RepeatWrapping; texture.anisotropy = 4; texture.needsUpdate = true
  return texture
}

let mirrored: DataTexture | null = null, creases: DataTexture | null = null
/** Solid gold, a little deeper wherever the colours of its corners are darker. */
export const goldMetal = (): MeshMatcapMaterial => new MeshMatcapMaterial({ matcap: (mirrored ??= createShine()), vertexColors: true, side: DoubleSide, toneMapped: false })
/** Cloth of gold with this drawn on it. The two pictures behind it are shared by all there is. */
export const goldCloth = (map: Texture): MeshMatcapMaterial => new MeshMatcapMaterial({
  map, matcap: (mirrored ??= createShine()), normalMap: (creases ??= createCreases()), normalScale: new Vector2(0.8, 0.8), side: DoubleSide, toneMapped: false,
})
