import { CAMERA_MOUNTS, cameraAt, GAP_RANGE, KITES, LINE_WEIGHTS, LONGEST_LINE, SIZE_RANGE, TAIL_RANGE, TAIL_STYLES, TRAIN_RANGE, usualDesign, type CameraMount, type KiteDesign, type KiteId, type TailStyle } from '@kitelab/kpe'
import { BufferGeometry, Color, DataTexture, Float32BufferAttribute, LinearFilter, LinearMipmapLinearFilter, SRGBColorSpace } from 'three'

type Point = [number, number, number]
export interface KiteLook {
  label: string
  note: string
  /** Colour of the cloth at a point of the face, in body metres. */
  paint: (x: number, y: number) => number
  /** Where a tail is tied on, and how it looks there; its length is the player's choice. */
  tails: { at: Point; width: number; colors: [string, string] }[]
  sticks: [Point, Point][]
  /** Where the bridle strings are tied to the frame. */
  ties: Point[]
}

export const KITE_ORDER: readonly KiteId[] = ['diamond', 'delta', 'rokkaku', 'yakko', 'box', 'giant', 'dragon']

const RED = 0xe0432f, YELLOW = 0xf7b733, NAVY = 0x24457a, PAPER = 0xfdf8ec, INK = 0x1d2226, TEAL = 0x1f9e95, SKIN = 0xf6d7b0
const inside = (x: number, y: number, cx: number, cy: number, rx: number, ry = rx) => ((x - cx) / rx) ** 2 + ((y - cy) / ry) ** 2 < 1
const mirror = (points: Point[]): Point[] => points.flatMap(([x, y, z]) => (x === 0 ? [[x, y, z]] : [[x, y, z], [-x, y, z]]) as Point[])
const S = 0.27

export const KITE_LOOKS: Readonly<Record<KiteId, KiteLook>> = {
  diamond: {
    label: 'ひし形', note: 'くせがなく扱いやすい',
    paint: (x, y) => {
      if (y > 0.17) return x > 0 ? RED : YELLOW
      if (y < -0.28) return RED
      return x > 0 ? PAPER : NAVY
    },
    tails: [{ at: [0, -0.83, 0], width: 0.09, colors: ['#e0432f', '#f7b733'] }],
    sticks: [[[0, 0.67, 0], [0, -0.83, 0]], [[0, 0.17, 0], [0.678, 0.17, -0.173]], [[0, 0.17, 0], [-0.678, 0.17, -0.173]]],
    ties: [[0, 0.5, 0], [0, -0.4, 0]],
  },
  delta: {
    label: 'デルタ', note: '弱い風でも揚がる。突風が苦手',
    paint: (x, y) => {
      const band = y + Math.abs(x) * 0.86
      if (band > 0.46) return PAPER
      if (band > 0.3) return YELLOW
      return band > 0.12 ? TEAL : 0x14606e
    },
    tails: [{ at: [0, -0.4, 0], width: 0.06, colors: ['#1f9e95', '#fdf8ec'] }],
    sticks: [
      [[0, 0.55, 0], [0, -0.4, 0]], [[0, 0.55, 0], [0.976, -0.3, -0.218]], [[0, 0.55, 0], [-0.976, -0.3, -0.218]],
      [[-0.6, 0.02, -0.14], [0.6, 0.02, -0.14]],
    ],
    ties: [[0, 0.3, 0], [0, -0.3, 0]],
  },
  rokkaku: {
    label: '六角凧', note: '大きくて引きが強い。力くらべ',
    paint: (x, y) => {
      const edge = Math.abs(x) > 0.52 || Math.abs(y + 0.08) + Math.abs(x) * 0.63 > 0.69
      if (edge) return INK
      if (inside(x, y, 0, 0.05, 0.3)) return RED
      // Stylised waves along the bottom.
      const wave = -0.42 + 0.05 * Math.sin(x * 21)
      if (y < wave - 0.13) return NAVY
      return y < wave && y > wave - 0.05 ? NAVY : PAPER
    },
    tails: [
      { at: [0, -0.83, 0], width: 0.07, colors: ['#1d2226', '#e0432f'] },
    ],
    sticks: [
      [[0, 0.67, 0], [0, -0.83, 0]], [[0, 0.3, 0], [0.583, 0.3, -0.143]], [[0, 0.3, 0], [-0.583, 0.3, -0.143]],
      [[0, -0.46, 0], [0.583, -0.46, -0.143]], [[0, -0.46, 0], [-0.583, -0.46, -0.143]],
    ],
    ties: mirror([[0.25, 0.3, -0.06], [0.25, -0.46, -0.06]]),
  },
  yakko: {
    label: 'やっこ凧', note: '強い風が好き。よく首をふる',
    paint: (x, y) => {
      const a = Math.abs(x)
      if (a > 0.27) {
        if (a > 0.56) return SKIN
        return inside(a, y, 0.42, 0.1, 0.085) ? PAPER : NAVY
      }
      if (y > 0.2) {
        // Face: topknot, brows, eyes, whiskers, mouth.
        if (y > 0.5 || (y > 0.38 && a > 0.2)) return INK
        if (inside(a, y, 0.1, 0.4 + (a - 0.1) * 0.5, 0.07, 0.016)) return INK
        if (inside(a, y, 0.1, 0.35, 0.045, 0.022)) return inside(a, y, 0.095, 0.35, 0.018) ? INK : PAPER
        if (a > 0.05 && a < 0.2 && Math.abs(y - 0.262 - a * 0.14) < 0.009) return INK
        if (inside(x, y, 0, 0.25, 0.055, 0.018)) return RED
        return inside(a, y, 0.17, 0.3, 0.035) ? 0xf0a58c : SKIN
      }
      const lapel = a * 1.5 + y
      if (lapel < 0.2 && lapel > 0.12 && y > -0.2) return PAPER
      if (y > -0.2) return RED
      if (y > -0.26) return YELLOW
      return Math.floor((x + 1) / 0.09) % 2 ? NAVY : 0x31599a
    },
    tails: [
      { at: [0.16, -0.55, -0.03], width: 0.07, colors: ['#fdf8ec', '#fdf8ec'] },
      { at: [-0.16, -0.55, -0.03], width: 0.07, colors: ['#fdf8ec', '#fdf8ec'] },
    ],
    sticks: [
      [[0, 0.6, 0], [0, -0.55, 0]], [[0, 0.28, 0], [0.62, 0.28, -0.15]], [[0, 0.28, 0], [-0.62, 0.28, -0.15]],
      [[-0.27, -0.5, -0.05], [0.27, -0.5, -0.05]],
    ],
    ties: [...mirror([[0.2, 0.28, -0.04]]), [0, -0.35, 0]],
  },
  box: {
    label: '箱凧', note: '重いが安定。強い風むき',
    paint: (_, y) => {
      const v = Math.abs(y)
      return v > 0.53 || v < 0.25 ? PAPER : y > 0 ? 0xe8662a : NAVY
    },
    tails: [{ at: [0, -0.62, 0], width: 0.08, colors: ['#e8662a', '#24457a'] }],
    sticks: ([[0, S], [S, 0], [0, -S], [-S, 0]] as [number, number][]).map(([x, z]) => [[x, 0.62, z], [x, -0.62, z]]),
    ties: [[0, 0.55, S], [0, -0.3, S]],
  },
  giant: {
    label: '大凧', note: '高さ6.4m。両足をふんばって',
    paint: (px, py) => {
      const x = px / 2, y = py / 2
      if (Math.abs(x) > 1.17 || Math.abs(y) > 1.5) return RED
      if (Math.abs(x) > 1.1 || Math.abs(y) > 1.43) return PAPER
      if (inside(x, y, 0, 0.42, 0.72)) return RED
      // Waves, scale over scale, each a set of arches.
      if (y > -0.35) return y > -0.32 + 0.05 * Math.cos(x * 9) ? PAPER : NAVY
      for (let row = 0; row < 7; row += 1) {
        const cy = -1.62 + row * 0.17, cx = (Math.floor((x + (row % 2 ? 0.2 : 0)) / 0.4) + 0.5) * 0.4 - (row % 2 ? 0.2 : 0), r = Math.hypot(x - cx, (y - cy) * 1.05)
        if (r < 0.215 && y > cy) return r > 0.185 || (r < 0.145 && r > 0.105) || r < 0.06 ? PAPER : NAVY
      }
      return NAVY
    },
    tails: [
      { at: [-1.8, -3.2, -0.32], width: 0.3, colors: ['#e0432f', '#fdf8ec'] },
      { at: [1.8, -3.2, -0.32], width: 0.3, colors: ['#e0432f', '#fdf8ec'] },
    ],
    sticks: [
      ...[3.1, 1.56, 0, -1.56, -3.1].flatMap((y) => [[[0, y, 0], [2.54, y, -0.516]], [[0, y, 0], [-2.54, y, -0.516]]] as [Point, Point][]),
      ...[0, 1.28, -1.28, 2.5, -2.5].map((x) => [[x, 3.2, -Math.abs(x) * 0.203], [x, -3.2, -Math.abs(x) * 0.203]] as [Point, Point]),
    ],
    ties: [...mirror([[1.28, 2.8, -0.26], [2.4, 1.56, -0.48], [1.28, 0, -0.26], [2.4, -1.56, -0.48]]), [0, -2.4, 0]],
  },
  dragon: {
    label: '龍', note: '長い胴がうねる。いい風で',
    paint: (x, y) => {
      const r = Math.hypot(x, y), a = Math.atan2(y, x), flame = 0.5 + 0.07 * Math.sin(a * 12)
      if (r > flame) return RED
      return r > flame - 0.1 ? YELLOW : TEAL
    },
    tails: [{ at: [0, -0.05, -0.08], width: 0.5, colors: ['#1f9e95', '#f7b733'] }],
    sticks: [[[0, 0.6, 0], [0, -0.6, 0]], [[0, 0, -0.01], [0.6, 0, -0.147]], [[0, 0, -0.01], [-0.6, 0, -0.147]]],
    ties: [...mirror([[0.3, 0.3, -0.07]]), [0, -0.4, 0]],
  },
}

export const MOUNT_LABELS: Readonly<Record<CameraMount, string>> = { none: 'なし', picavet: 'ピカベット', rod: 'じか吊り' }
export const TAIL_LABELS: Readonly<Record<TailStyle, string>> = { ribbon: 'リボン', bows: '蝶むすび', streamers: '吹き流し' }

/** Colour schemes: the painting's own colours turned round the colour wheel. */
export const PAINTS: readonly { label: string; turn: number; fade: number }[] = [
  { label: 'もとの色', turn: 0, fade: 1 },
  { label: 'みどり', turn: 0.33, fade: 0.9 },
  { label: 'そら色', turn: 0.55, fade: 1 },
  { label: 'むらさき', turn: 0.76, fade: 0.85 },
  { label: 'もも色', turn: 0.92, fade: 0.8 },
  { label: '白黒', turn: 0, fade: 0 },
  { label: '金', turn: 0, fade: -1 },
]
/** For those who keep coming back. */
export const GOLDEN = 6
/** The same for a cloth that shines by itself (`goldCloth`): only how much of it the drawing lets through. */
export const ON_GOLD = 7
/** Cloth of gold, without a picture of the player's on it. */
export const isGold = ({ color, paint }: Pick<KiteDesign, 'color' | 'paint'>): boolean => color === GOLDEN && paint === 0
const mixed = new Color(), hsl = { h: 0, s: 0, l: 0 }
export function repaint(color: number, scheme: number): number {
  if (scheme === ON_GOLD) { mixed.setHex(color).getHSL(hsl, SRGBColorSpace); return mixed.setHSL(0.09, hsl.l > 0.8 ? 0 : 0.42, 0.42 + 0.58 * Math.min(1, hsl.l * 1.05), SRGBColorSpace).getHex() }
  const { turn, fade } = PAINTS[scheme] ?? PAINTS[0]!
  // Faces keep their colour, and plain paper has none to change.
  if ((turn === 0 && fade === 1) || color === SKIN || (color === PAPER && scheme !== GOLDEN)) return color
  mixed.setHex(color).getHSL(hsl)
  // Gold leaf, darker where the painting is dark.
  if (scheme === GOLDEN) return mixed.setHSL(0.13 - (1 - hsl.l) * 0.02, 0.85, 0.3 + hsl.l * 0.4, SRGBColorSpace).getHex()
  return mixed.setHSL((hsl.h + turn) % 1, hsl.s * fade, hsl.l).getHex()
}

/** Join equal corners, so that normals run smoothly over the cloth. */
function mergeVertices(source: BufferGeometry): BufferGeometry {
  const p = source.getAttribute('position'), t = source.getAttribute('uv')
  const seen = new Map<string, number>()
  const position: number[] = [], uv: number[] = [], index: number[] = []
  for (let i = 0; i < p.count; i += 1) {
    const key = `${p.getX(i).toFixed(4)},${p.getY(i).toFixed(4)},${p.getZ(i).toFixed(4)}`
    let at = seen.get(key)
    if (at === undefined) {
      at = seen.size
      seen.set(key, at)
      position.push(p.getX(i), p.getY(i), p.getZ(i))
      uv.push(t.getX(i), t.getY(i))
    }
    index.push(at)
  }
  const geometry = new BufferGeometry()
  geometry.setAttribute('position', new Float32BufferAttribute(position, 3))
  geometry.setAttribute('uv', new Float32BufferAttribute(uv, 2))
  geometry.setIndex(index)
  return geometry
}

/** The cloth: exactly the surfaces the physics uses, with the painting laid over them. */
export function createSail(id: KiteId, cuts = 1): BufferGeometry {
  const { wings, noseY, tailY } = KITES[id]
  const half = Math.max(...wings.map((w) => w.x[1]))
  const position: number[] = [], uv: number[] = [], color: number[] = []
  for (const w of wings) {
    for (const side of [1, -1]) {
      const corner = (e: 0 | 1, y: number) => [side * w.x[e], y, w.z[e]]
      const a = corner(0, w.top[0]), b = corner(0, w.bottom[0]), c = corner(1, w.top[1]), d = corner(1, w.bottom[1])
      // A little fixed shade per panel keeps the folds readable without lighting.
      const shade = (side > 0 ? 0.93 : 1) * (w.z[0] < -0.1 ? 0.78 : 1)
      // Cut finely, the cloth can belly out between its sticks.
      const belly = 0.11 * Math.abs(w.x[1] - w.x[0])
      const at = (u: number, v: number): number[] => {
        const p = [0, 1, 2].map((k) => (a[k]! * (1 - v) + b[k]! * v) * (1 - u) + (c[k]! * (1 - v) + d[k]! * v) * u)
        if (cuts > 1) p[2]! -= belly * 4 * u * (1 - u) * Math.min(1, 5 * v * (1 - v) + 0.15)
        return p
      }
      for (let i = 0; i < cuts; i += 1) {
        for (let j = 0; j < cuts; j += 1) {
          const u = i / cuts, v = j / cuts, s = 1 / cuts
          const quad = [at(u, v), at(u, v + s), at(u + s, v), at(u + s, v), at(u, v + s), at(u + s, v + s)]
          for (const p of side > 0 ? quad : [quad[0]!, quad[2]!, quad[1]!, quad[3]!, quad[5]!, quad[4]!]) {
            position.push(...p)
            uv.push((p[0]! + half) / (2 * half), (p[1]! - tailY) / (noseY - tailY))
            color.push(shade, shade, shade)
          }
        }
      }
    }
  }
  const geometry = new BufferGeometry()
  geometry.setAttribute('position', new Float32BufferAttribute(position, 3))
  geometry.setAttribute('uv', new Float32BufferAttribute(uv, 2))
  geometry.setAttribute('color', new Float32BufferAttribute(color, 3))
  if (cuts === 1) return geometry
  geometry.deleteAttribute('color')
  const smooth = mergeVertices(geometry)
  geometry.dispose()
  smooth.computeVertexNormals()
  return smooth
}

const paintings = new Map<string, DataTexture>()
/** One texture for every kite that looks the same; there are only some fifty, so they are kept. */
export function paintingOf(id: KiteId, scheme: number): DataTexture {
  const key = `${id}${scheme}`
  let texture = paintings.get(key)
  if (!texture) { texture = createPainting(id, 256, scheme === GOLDEN ? ON_GOLD : scheme); paintings.set(key, texture) }
  return texture
}

/** Paints the face into a texture, 3×3 samples per texel. */
export function createPainting(id: KiteId, size = 256, scheme = 0): DataTexture {
  const { wings, noseY, tailY } = KITES[id]
  const { paint } = KITE_LOOKS[id]
  const half = Math.max(...wings.map((w) => w.x[1]))
  const data = new Uint8Array(size * size * 4)
  const colors = new Map<number, number>()
  for (let j = 0; j < size; j += 1) {
    for (let i = 0; i < size; i += 1) {
      let r = 0, g = 0, b = 0
      for (let s = 0; s < 9; s += 1) {
        const u = (i + (s % 3 + 0.5) / 3) / size, v = (j + (Math.floor(s / 3) + 0.5) / 3) / size
        const plain = paint((u * 2 - 1) * half, tailY + v * (noseY - tailY))
        let c = colors.get(plain)
        if (c === undefined) { c = repaint(plain, scheme); colors.set(plain, c) }
        r += c >> 16; g += (c >> 8) & 255; b += c & 255
      }
      data.set([r / 9, g / 9, b / 9, 255], (j * size + i) * 4)
    }
  }
  const texture = new DataTexture(data, size, size)
  texture.colorSpace = SRGBColorSpace
  texture.magFilter = LinearFilter
  texture.minFilter = LinearMipmapLinearFilter
  texture.generateMipmaps = true
  texture.anisotropy = 4
  texture.needsUpdate = true
  return texture
}

export const LINE_LABELS = ['細い', 'ふつう', '太い', '極太'] as const
/** How each looks: how many times the width of the usual one, its colours, and how many centimetres its twist is long (0 for a plain one). */
export const LINE_LOOKS = [
  { radius: 0.0005, colors: ['#bfe6f7', '#bfe6f7'], twist: 0 },
  { radius: 0.0008, colors: ['#ffffff', '#ffffff'], twist: 0 },
  { radius: 0.0014, colors: ['#fff3dc', '#e8743a'], twist: 5 },
  { radius: 0.0022, colors: ['#f6c22f', '#2b3440'], twist: 9 },
] as const
const turn = (now: number, count: number) => (now + 1) % count

/** What about a kite is a number. */
export interface DesignSlide { id: string; key: 'size' | 'tail' | 'train' | 'gap'; label: string; range: readonly [number, number]; step: number; /** Above 1 the low end has more of the track. */ curve?: number; show: (value: number) => string }
export const DESIGN_SLIDES: readonly DesignSlide[] = [
  { id: 'size', key: 'size', label: '大きさ', range: SIZE_RANGE, step: 0.05, show: (v) => `${Math.round(v * 100)}%` },
  { id: 'tail', key: 'tail', label: 'しっぽ', range: TAIL_RANGE, step: 0.5, show: (v) => (v > 0 ? `${v.toFixed(1)}m` : 'なし') },
  { id: 'train', key: 'train', label: '連凧', range: TRAIN_RANGE, step: 1, show: (v) => (v > 0 ? `${v + 1}連` : '1つだけ') },
  { id: 'gap', key: 'gap', label: '連凧の間隔', range: GAP_RANGE, step: 0.2, curve: 2.2, show: (v) => `${v.toFixed(v < 10 ? 1 : 0)}m` },
]

export interface DesignRow { id: string; label: string; show: (d: KiteDesign) => string; next: (d: KiteDesign, open: (id: string) => boolean) => KiteDesign }
/** What there is to choose about a kite; a press goes on to the next possibility, and round. */
export const DESIGN_ROWS: readonly DesignRow[] = [
  {
    id: 'shape', label: '形', show: (d) => KITE_LOOKS[d.shape].label,
    // Another shape brings its own tail, unless the player has already chosen one.
    next: (d, open) => {
      const all = KITE_ORDER.filter((id) => open(id) || id === d.shape), shape = all[turn(all.indexOf(d.shape), all.length)]!
      const single = shape === 'dragon' || shape === 'giant'
      return { ...d, shape, train: single ? 0 : d.train, word: single ? [...d.word][0] ?? '' : d.word, line: shape === 'giant' ? Math.max(1, d.line) : d.line, tail: d.tail === usualDesign(d.shape).tail ? usualDesign(shape).tail : d.tail }
    },
  },
  { id: 'color', label: '色', show: (d) => (d.paint ? '自分の絵' : PAINTS[d.color]!.label),
    next: (d, open) => {
      const all = PAINTS.map((_, i) => i).filter((i) => i !== GOLDEN || open('gold'))
      return { ...d, paint: 0, color: d.paint ? d.color : all[turn(all.indexOf(d.color), all.length)]! }
    } },
  {
    id: 'style', label: 'しっぽの形', show: (d) => TAIL_LABELS[d.tailStyle],
    next: (d) => ({ ...d, tailStyle: TAIL_STYLES[turn(TAIL_STYLES.indexOf(d.tailStyle), TAIL_STYLES.length)]! }),
  },
  {
    id: 'extra', label: 'かざり', show: (d) => (d.hummer ? (d.lights ? 'うなりとあかり' : 'うなり') : d.lights ? 'あかり' : 'なし'),
    next: (d) => ({ ...d, hummer: !d.hummer, lights: d.hummer ? !d.lights : d.lights }),
  },
  { id: 'camera', label: 'カメラ', show: (d) => MOUNT_LABELS[d.camera], next: (d) => ({ ...d, camera: CAMERA_MOUNTS[turn(CAMERA_MOUNTS.indexOf(d.camera), CAMERA_MOUNTS.length)]! }) },
  { id: 'line', label: '糸', show: (d) => LINE_LABELS[d.line]!, next: (d) => ({ ...d, line: turn(d.line, LINE_WEIGHTS.length) }) },
]
/** One press of a row on the board. */
export const changeDesign = (d: KiteDesign, id: string, open: (id: string) => boolean = () => true): KiteDesign => DESIGN_ROWS.find((row) => row.id === id)?.next(d, open) ?? d
export const sameDesign = (a: KiteDesign, b: KiteDesign) => (Object.keys(a) as (keyof KiteDesign)[]).every((k) => a[k] === b[k])

/** Why this kite would hardly fly, from trials of 30 s in winds of 5.5 and 8.5 m/s; null when it does. */
export function warning(design: KiteDesign): string | null {
  const { shape, size, tail, train, line } = design
  if (train > 0 && cameraAt(design) + 4 > LONGEST_LINE) return '糸が足りません。連か間隔をへらす'
  if (shape === 'box') return size > 1.5 ? '大きすぎて揚がりません' : '強い風（8m/s〜）で揚がります'
  if (tail === 0) return 'しっぽなしは暴れて落ちます'
  if (shape === 'giant') return tail < 5 ? 'しっぽを5m以上に' : LINE_WEIGHTS[line]! < 2 ? 'ふつうの糸では切れます。太い糸に' : null
  if (shape === 'dragon') return tail < 4 ? '胴を4m以上に' : null
  if (shape === 'yakko' && size > 1.5) return '大きすぎて落ちやすい凧です'
  if (shape !== 'delta' && size > 1.3 && tail < 5) return '大きい分、しっぽを5m以上に'
  if ((shape === 'yakko' || shape === 'delta') && tail > 6) return 'しっぽが重くて揚がりにくい'
  if (tail > (size > 1.5 ? 7 : 10)) return 'しっぽが重い分、強い風（8m/s〜）で'
  if (train >= 3) return '4連から先は強い風（8m/s〜）で'
  if (LINE_WEIGHTS[line]! < (train >= 3 ? 4 : train >= 1 ? 2 : 0)) return '引きが強い。もっと太い糸に'
  return null
}
