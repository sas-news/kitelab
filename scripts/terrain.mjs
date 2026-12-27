/**
 * Makes the land that is seen from the kite: public/land.glb (heights and where things stand)
 * and two raw pictures, which scripts/terrain_pictures.py turns into public/land-*.jpg.
 *   node scripts/terrain.mjs <folder for the raw pictures> [size of the colour picture]
 * Everything follows from the numbers in here; nothing is taken from maps or photographs.
 * x is east, z is south; metres; the flying field is flat at 0, the sea lies at SEA.
 */
import { writeFileSync } from 'node:fs'
import { availableParallelism } from 'node:os'
import { isMainThread, parentPort, Worker, workerData } from 'node:worker_threads'

const SPAN = 52000, SEA = -420, REACH = 25000
/** The mesh: rings that widen outward as the pictures' pixels do, see `out`. */
export const ROUND = 512, RINGS = 160
/** How far out a part 0–1 of the picture's half width lies. */
const out = (f) => REACH * f * f
const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v)), mix = (a, b, t) => a + (b - a) * t
const smooth = (a, b, v) => { const t = clamp((v - a) / (b - a)); return t * t * (3 - 2 * t) }

function hash(i, j) { let h = Math.imul(i | 0, 0x1f123bb5) ^ Math.imul(j | 0, 0x5f356495); h = Math.imul(h ^ (h >>> 15), 0x85ebca6b); h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35); return ((h ^ (h >>> 16)) >>> 0) / 4294967296 }
function noise(x, y) {
  const i = Math.floor(x), j = Math.floor(y), u = x - i, v = y - j, a = u * u * u * (u * (u * 6 - 15) + 10), b = v * v * v * (v * (v * 6 - 15) + 10)
  return mix(mix(hash(i, j), hash(i + 1, j), a), mix(hash(i, j + 1), hash(i + 1, j + 1), a), b) * 2 - 1
}
function fbm(x, y, n) { let s = 0, a = 0.5; for (let i = 0; i < n; i += 1) { s += a * noise(x, y); [x, y] = [1.6 * x + 1.2 * y + 17, -1.2 * x + 1.6 * y - 9]; a *= 0.5 } return s }
function ridged(x, y, n) { let s = 0, a = 0.5, w = 1; for (let i = 0; i < n; i += 1) { const r = (1 - Math.abs(noise(x, y))) ** 2; s += a * r * w; w = clamp(r * 1.6); [x, y] = [1.6 * x + 1.2 * y + 5, -1.2 * x + 1.6 * y + 31]; a *= 0.5 } return s }

/** North of here is sea. */
const coast = (x) => 7300 + 1400 * Math.sin(x / 4300 + 0.7) + 2600 * fbm(x / 3300, 3.3, 5)
/** What the land would be like without rain. */
function wanted(x, z) {
  const r = Math.hypot(x, z), n = -z, warp = 1900 * fbm(x / 2900 + 8, z / 2900, 4)
  // The field lies on a shoulder of the highland; to the north it breaks off to the plain.
  const edge = 250 + 0.3 * Math.abs(x) + warp * smooth(900, 4200, r)
  const fall = smooth(edge, edge + 1250 + 500 * smooth(500, 3000, Math.abs(x)), n)
  let h = mix(25 + 150 * fbm(x / 1700, z / 1700, 4) * smooth(500, 2500, r) * smooth(-900, 300, z), -398 + 22 * fbm(x / 2500, z / 2500, 3), fall)
  // Mountains to the south, and on both sides down to the sea.
  const side = smooth(4300, 11000, Math.abs(x + 900 * noise(z / 5000, 2))), south = smooth(1500, 11500, z)
  const high = Math.max(south, side * 0.8)
  h += high * (120 + mix(1250, 3100, south) * ridged(x / 6800 + 3, z / 6800 + 1, 6)) * mix(1, 0.75, fall)
  // Lone hills in the plain.
  for (const [hx, hz, hr, hh] of HILLOCKS) { const d = Math.hypot(x - hx, z - hz) / hr; h += hh * Math.exp(-d * d * 1.4) * (0.8 + 0.4 * noise(x / 160, z / 160)) }
  const sea = n - coast(x)
  if (sea > -500) h = mix(h, SEA - 6 - 70 * smooth(0, 5000, sea), smooth(-250, 260, sea))
  for (const [ix, iz, ir, ih] of ISLES) { const d = Math.hypot(x - ix + ir * 1.1 * fbm(x / ir / 0.9 + iz, z / ir / 0.9, 4), (z - iz) * 1.35 + ir * 1.1 * fbm(x / ir / 0.9, z / ir / 0.9 + ix, 4)) / ir; if (d < 1.6) h = Math.max(h, SEA - 25 + (ih + 25) * Math.exp(-d * d * 1.7) * (0.75 + 0.5 * ridged(x / 700, z / 700, 4))) }
  return h
}
const HILLOCKS = [[1150, -2750, 330, 95], [-2900, -4300, 520, 130], [3900, -5000, 600, 150], [-900, -5600, 260, 60]]
const ISLES = [[-1500, -10800, 1000, 190], [1900, -12600, 1500, 300], [-5600, -13400, 1200, 230], [600, -9500, 330, 75], [6500, -11200, 700, 140], [-400, -16500, 2000, 380]]
/** Rim of the hollow: low to the north, high enough elsewhere to hide the mountains. */
function rimAt(x, z) {
  const a = Math.atan2(x, -z), south = (1 - Math.cos(a)) / 2
  return { tall: mix(6, 44, smooth(0.06, 0.5, south)) + 32 * smooth(0.6, 0.97, south) + 1.5 * noise(a * 3, 4) * (1 + south), far: mix(292, 440, smooth(0, 0.5, south)) + 16 * noise(a * 2.2, 9) }
}
function hollow(x, z) {
  const r = Math.hypot(x, z), { tall, far } = rimAt(x, z)
  return { at: far, h: r < far ? tall * smooth(236, far, r) : tall * (1 - 0.5 * smooth(far, far + 700, r)) - 0.16 * Math.max(0, r - far) * smooth(0.35, 0.05, (1 - Math.cos(Math.atan2(x, -z))) / 2) }
}

/** Rain: every cell drains to its lowest neighbour, and where much water runs the ground is cut away. */
function drain(h, N) {
  const filled = Float32Array.from(h), order = new Int32Array(N * N), heap = new Int32Array(N * N + 1), done = new Uint8Array(N * N)
  let size = 0, count = 0
  const push = (c) => { let i = size++; const v = filled[c]; while (i > 0) { const p = (i - 1) >> 1; if (filled[heap[p]] <= v) break; heap[i] = heap[p]; i = p } heap[i] = c }
  const pop = () => { const top = heap[0], last = heap[--size], v = filled[last]; let i = 0; for (;;) { let k = 2 * i + 1; if (k >= size) break; if (k + 1 < size && filled[heap[k + 1]] < filled[heap[k]]) k += 1; if (filled[heap[k]] >= v) break; heap[i] = heap[k]; i = k } heap[i] = last; return top }
  for (let i = 0; i < N; i += 1) for (const c of [i, (N - 1) * N + i, i * N, i * N + N - 1]) if (!done[c]) { done[c] = 1; push(c) }
  while (size > 0) {
    const c = pop(), cx = c % N, cy = (c / N) | 0
    order[count++] = c
    for (let dy = -1; dy <= 1; dy += 1) for (let dx = -1; dx <= 1; dx += 1) {
      const x = cx + dx, y = cy + dy
      if (x < 0 || y < 0 || x >= N || y >= N) continue
      const k = y * N + x
      if (done[k]) continue
      done[k] = 1
      if (filled[k] <= filled[c]) filled[k] = filled[c] + 1e-3
      push(k)
    }
  }
  const to = new Int32Array(N * N), area = new Float32Array(N * N).fill(1)
  for (let c = 0; c < N * N; c += 1) {
    const cx = c % N, cy = (c / N) | 0
    let best = 0, pick = c
    for (let dy = -1; dy <= 1; dy += 1) for (let dx = -1; dx <= 1; dx += 1) {
      const x = cx + dx, y = cy + dy
      if ((!dx && !dy) || x < 0 || y < 0 || x >= N || y >= N) continue
      const s = (filled[c] - filled[y * N + x]) / (dx && dy ? 1.4142 : 1)
      if (s > best) { best = s; pick = y * N + x }
    }
    to[c] = pick
  }
  for (let i = N * N - 1; i >= 0; i -= 1) { const c = order[i]; if (to[c] !== c) area[to[c]] += area[c] }
  return { filled, order, to, area }
}
const at = (i, N) => ((i + 0.5) / N - 0.5) * SPAN
function erode(h, want, N, rounds, cut) {
  const cell = SPAN / N
  for (let k = 0; k < rounds; k += 1) {
    const { order, to, area } = drain(h, N)
    for (let i = 0; i < N * N; i += 1) h[i] += (want[i] - h[i]) * 0.03
    for (let i = 0; i < N * N; i += 1) {
      const c = order[i], d = to[c]
      if (d === c || h[c] <= h[d] || h[c] < SEA) continue
      const far = Math.abs(c - d) === 1 || Math.abs(c - d) === N ? cell : cell * 1.4142
      const f = cut * (area[c] * cell * cell) ** 0.45 / far
      h[c] = (h[c] + f * h[d]) / (1 + f)
    }
    // Slopes creep, and none stays steeper than it can stand.
    const old = Float32Array.from(h)
    for (let y = 1; y < N - 1; y += 1) for (let x = 1; x < N - 1; x += 1) { const c = y * N + x; h[c] += 0.1 * ((old[c - 1] + old[c + 1] + old[c - N] + old[c + N]) / 4 - old[c]) }
  }
}
function sampler(h, N) {
  // B-spline: no edges where the cells meet.
  const w = (t) => [(1 - t) ** 3 / 6, (3 * t ** 3 - 6 * t * t + 4) / 6, (-3 * t ** 3 + 3 * t * t + 3 * t + 1) / 6, t ** 3 / 6]
  return (x, z) => {
    const u = clamp((x / SPAN + 0.5) * N - 0.5, 1, N - 3), v = clamp((z / SPAN + 0.5) * N - 0.5, 1, N - 3), i = Math.floor(u), j = Math.floor(v), a = w(u - i), b = w(v - j)
    let s = 0
    for (let q = 0; q < 4; q += 1) for (let p = 0; p < 4; p += 1) s += a[p] * b[q] * h[(j + q - 1) * N + i + p - 1]
    return s
  }
}

/** From this far off the middle nothing beyond the rim may be seen. */
const FIELD = 60
const PEAK = { x: 3600, z: 12400, r: 7600, h: 2050 }
const LAKE = { x: -2350, z: 1150, r: 520 }
const TOWNS = [{ x: -700, z: -3300, r: 620 }, { x: 2300, z: -4100, r: 460 }, { x: -3700, z: -3300, r: 380 }, { x: 700, z: -6000, r: 760 }, { x: -2300, z: -6300, r: 420 }, { x: 4700, z: -3600, r: 340 }]
/** The railway crosses the plain on a viaduct and vanishes into the mountains on both sides. */
const railAt = (x) => -2350 - 420 * Math.sin(x / 2300 + 0.4) - 0.000035 * x * x
const DECK = -372

function land() {
  let N = 512, h = Float32Array.from({ length: N * N }, (_, i) => wanted(at(i % N, N), at((i / N) | 0, N)))
  let want = Float32Array.from(h)
  erode(h, want, N, 90, 0.0075)
  for (const [rounds] of [[22], [7]]) {
    const old = sampler(h, N), M = N * 2, cell = SPAN / M
    h = new Float32Array(M * M); want = new Float32Array(M * M)
    for (let i = 0; i < M * M; i += 1) { const x = at(i % M, M), z = at((i / M) | 0, M); h[i] = old(x, z) + 0.12 * cell * fbm(x / 160, z / 160, 3) * smooth(SEA, SEA + 60, old(x, z)); want[i] = wanted(x, z) }
    N = M
    erode(h, want, N, rounds, 0.0075)
  }
  // Whoever stands where the kites are flown must not see the mountains: they keep below the line over the rim.
  // (Out at the edge of the field they would show their tops; players are not shown the land beyond the rim at all.)
  const lineAt = (x, z) => {
    // Seen at a slant: the lowest part of the rim a little way round is what counts.
    let line = 1
    for (let k = -2; k <= 2; k += 1) { const c = Math.cos(k * 0.08), s = Math.sin(k * 0.08), { tall, far } = rimAt(x * c - z * s, x * s + z * c); line = Math.min(line, (tall - 3) / (far + FIELD)) }
    return line
  }
  const n = 128, over = { n, v: new Float32Array(n * n).fill(1) }
  for (let i = 0; i < N * N; i += 1) { const x = at(i % N, N), z = at((i / N) | 0, N), r = Math.hypot(x, z); if (h[i] > 0 && r > 1200) { const c = Math.floor(((i / N) | 0) / N * n) * n + Math.floor(i % N / N * n); over.v[c] = Math.max(over.v[c], h[i] / (lineAt(x, z) * (r - FIELD) + 2)) } }
  for (let t = 0; t < 4; t += 1) { const o = Float32Array.from(over.v); for (let j = 1; j < n - 1; j += 1) for (let i = 1; i < n - 1; i += 1) for (const d of [-1, 1, -n, n]) over.v[j * n + i] = Math.max(over.v[j * n + i], o[j * n + i + d]) }
  for (let t = 0; t < 14; t += 1) { const o = Float32Array.from(over.v); for (let j = 1; j < n - 1; j += 1) for (let i = 1; i < n - 1; i += 1) { const c = j * n + i; over.v[c] = (o[c] + o[c - 1] + o[c + 1] + o[c - n] + o[c + n]) / 5 } }
  for (let i = 0; i < N * N; i += 1) {
    if (h[i] <= 0) continue
    const x = at(i % N, N), z = at((i / N) | 0, N), r = Math.hypot(x, z)
    const most = lineAt(x, z) * (r - FIELD) + 2
    // What is too high is made smaller as a whole, so that peaks stay peaks; only the last bit is pressed down.
    const t = h[i] / most / sampleFlat(over, x, z)
    h[i] = most * t / (1 + t ** 10) ** 0.1
    // The great mountain stands by itself: a cone, steeper toward the top, with gullies down its sides.
    const vx = x - PEAK.x, vz = z - PEAK.z, d = Math.hypot(vx, vz) / PEAK.r
    if (d < 1) {
      const a = Math.atan2(vx, vz), gully = ridged(a * 5.5, d * 1.3 + 7, 4) - 0.45
      const cone = PEAK.h * (1 - d) ** 2.1 + 210 * gully * d * (1 - d) ** 1.2 - 60 * smooth(0.035, 0.012, d)
      h[i] = Math.min(Math.max(h[i] * mix(0.3, 1, smooth(0.35, 1, d)), cone + h[i] * 0.3 * smooth(0.1, 0.6, d)), most * 0.99)
    }
  }
  // The lake in the western highland, then the hollow, put in by hand.
  const level = sampler(h, N)(LAKE.x, LAKE.z) + 6
  for (let i = 0; i < N * N; i += 1) {
    const x = at(i % N, N), z = at((i / N) | 0, N), r = Math.hypot(x, z), l = Math.hypot(x - LAKE.x, z - LAKE.z) / (LAKE.r * (1 + 0.35 * noise(x / 420, z / 420)))
    if (l < 1.7) h[i] = mix(Math.max(h[i], level + 4), level - 45 * (1 - l * l), smooth(1.5, 0.95, l))
    if (r < 1400) { const { at: rim, h: own } = hollow(x, z); h[i] = mix(own, h[i], smooth(rim + 10, rim + mix(300, 700, clamp(z / 400 + 0.5)), r)) }
  }
  return { h, N, level }
}

function rivers(h, N) {
  const { to, area } = drain(h, N), cell = SPAN / N, km = (cell / 1000) ** 2, least = 2.2 / km
  const big = new Uint8Array(N * N), fed = new Uint8Array(N * N)
  for (let c = 0; c < N * N; c += 1) if (area[c] > least && h[c] > SEA - 3 && Math.hypot(at(c % N, N), at((c / N) | 0, N)) > 700) big[c] = 1
  for (let c = 0; c < N * N; c += 1) if (big[c]) fed[to[c]] = 1
  const seen = new Uint8Array(N * N), lines = []
  for (let c = 0; c < N * N; c += 1) {
    if (!big[c] || fed[c]) continue
    let line = [], k = c
    for (;;) {
      line.push([at(k % N, N), at((k / N) | 0, N), Math.min(75, 5 + 5.2 * Math.sqrt(area[k] * km))])
      if (seen[k] || !big[k] || to[k] === k) break
      seen[k] = 1
      k = to[k]
    }
    if (line.length < 6) continue
    // Even bends instead of the grid's corners; on the plain it wanders.
    for (let s = 0; s < 14; s += 1) line = line.map((p, i) => (i === 0 || i === line.length - 1 ? p : [0, 1, 2].map((n) => p[n] * 0.5 + (line[i - 1][n] + line[i + 1][n]) * 0.25)))
    lines.push(line.map(([x, z, w], i) => { const calm = Math.min(1, i / 12, (line.length - 1 - i) / 12); return [x + calm * w * 2.6 * noise(x / 330, z / 330 + 5), z + calm * w * 2.6 * noise(x / 330 + 40, z / 330), w] }))
  }
  return lines
}
const BIN = 200, BINS = Math.ceil(SPAN / BIN)
/** All stretches of the lines, by the squares they pass through. */
function index(lines, near = 90) {
  const bins = new Map(), parts = []
  for (const line of lines) for (let i = 1; i < line.length; i += 1) {
    const [ax, az, aw] = line[i - 1], [bx, bz, bw] = line[i], n = parts.length / 6
    parts.push(ax, az, bx, bz, aw, bw)
    const b = (v) => Math.floor((v + SPAN / 2) / BIN)
    for (let j = b(Math.min(az, bz) - near); j <= b(Math.max(az, bz) + near); j += 1) for (let k = b(Math.min(ax, bx) - near); k <= b(Math.max(ax, bx) + near); k += 1) { const key = j * BINS + k; if (!bins.has(key)) bins.set(key, []); bins.get(key).push(n) }
  }
  return { bins, parts }
}
/** Distance to the nearest bank: below 0 is in the water. */
function bank({ bins, parts }, x, z) {
  let best = 999
  for (const n of bins.get(Math.floor((z + SPAN / 2) / BIN) * BINS + Math.floor((x + SPAN / 2) / BIN)) ?? []) {
    const o = n * 6, ax = parts[o], az = parts[o + 1], dx = parts[o + 2] - ax, dz = parts[o + 3] - az, t = clamp(((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz + 1e-6))
    best = Math.min(best, Math.hypot(x - ax - dx * t, z - az - dz * t) - mix(parts[o + 4], parts[o + 5], t) / 2)
  }
  return best
}

const rgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255), tone = (a, b, t) => [0, 1, 2].map((i) => mix(a[i], b[i], t))
const C = Object.fromEntries(Object.entries({ meadow: '#7ba24e', meadow2: '#9bb062', dry: '#b3a661', wood: '#4a713c', wood2: '#628845', fir: '#37603f', rock: '#8b857a', rock2: '#6e6a63', snow: '#f4f7fb', sand: '#d9c79a', shoal: '#4fb3b0', sea: '#1f5f86', deep: '#164a70', river: '#3f7f95', road: '#b9b2a4', town: '#a8a49b', path: '#c4b78f' }).map(([k, v]) => [k, rgb(v)]))
const CROPS = ['#8fbf4d', '#a6cc58', '#79ad48', '#d6cf62', '#c2b35a', '#9bb85c', '#6f9e45', '#e0d873', '#a88a5c', '#86b552'].map(rgb), ROOFS = ['#5b6470', '#7b4b3c', '#8c8f94', '#4a5563', '#9b5a43', '#6b6f76'].map(rgb)
const townAt = (x, z) => { let best = 0; for (const t of TOWNS) best = Math.max(best, 1.25 - Math.hypot(x - t.x, z - t.z) / t.r + 0.35 * noise(x / 180, z / 180)); return best }

/** Country roads through the highland, where houses stand by themselves. */
const ROADS = [
  [[-5600, 700], [-4300, 380], [-3200, 330], [-2300, 420], [-1600, 700], [-1150, 1300], [-300, 1550], [700, 1400], [1600, 950], [2600, 620], [3800, 300], [5400, -150]],
  [[-300, 1550], [-120, 2400], [300, 3300], [150, 4500], [900, 5700], [1700, 7000]],
  [[1600, 950], [2000, 1900], [1700, 2900], [2500, 4000], [2700, 5600]],
  [[-1150, 1300], [-1500, 2300], [-2600, 2900], [-3300, 4000]],
  [[-3200, 330], [-3500, 1500], [-2600, 2900]],
  [[2600, 620], [3100, 1700], [4300, 2300], [5600, 2400]],
].map((line) => {
  const points = []
  for (let i = 1; i < line.length; i += 1) for (let k = 0; k < 24; k += 1) {
    // Rounded through the given points.
    const p = (n) => line[clamp(i + n, 0, line.length - 1)], t = k / 24, c = (n) => 0.5 * (2 * p(-1)[n] + (p(0)[n] - p(-2)[n]) * t + (2 * p(-2)[n] - 5 * p(-1)[n] + 4 * p(0)[n] - p(1)[n]) * t * t + (3 * p(-1)[n] - p(-2)[n] - 3 * p(0)[n] + p(1)[n]) * t ** 3)
    const x = c(0), z = c(1)
    points.push([x + 55 * noise(x / 420, z / 420 + 3) * Math.min(1, k / 6, (24 - k) / 6), z + 55 * noise(x / 420 + 8, z / 420) * Math.min(1, k / 6, (24 - k) / 6), 7])
  }
  points.push([...line[line.length - 1], 7])
  return points
})
/** Fields of flowers, in rows: where, how large, and in what colours. */
const FLOWERS = [{ x: 1900, z: 640, r: 330, c: ['#d8487a', '#f2c53d', '#e8e6ee', '#c93b3b', '#8a54b5'] }, { x: -900, z: 1750, r: 260, c: ['#7d5bb8', '#8f6cc4', '#6d4da8'] }, { x: 700, z: 2250, r: 240, c: ['#f0c832', '#e7b820'] }, { x: -3650, z: 760, r: 300, c: ['#e07aa4', '#f3e9ee', '#cf5b8c'] }, { x: 3500, z: 900, r: 280, c: ['#f0c832', '#d95f3b', '#f4efe6'] }]
const flowersAt = (x, z) => { let best = 0, of = null; for (const f of FLOWERS) { const d = 1.2 - Math.hypot(x - f.x, z - f.z) / f.r + 0.3 * noise(x / 130, z / 130); if (d > best) { best = d; of = f } } return { much: smooth(0.2, 0.26, best), of } }

/** Everything about one spot. */
function makeSpot({ h, N, level, net, roads }) {
  const ground = sampler(h, N), cell = 14
  return (x, z, fine) => {
    const r = Math.hypot(x, z), base = ground(x, z)
    const gx = (ground(x + cell, z) - ground(x - cell, z)) / (2 * cell), gz = (ground(x, z + cell) - ground(x, z - cell)) / (2 * cell), steep = Math.hypot(gx, gz)
    const river = r < 700 ? 999 : bank(net, x, z), lake = Math.hypot(x - LAKE.x, z - LAKE.z) < LAKE.r * 1.6 && base < level, sea = base < SEA
    const plain = smooth(0.09, 0.045, steep) * smooth(-300, -335, base) * smooth(SEA + 3, SEA + 9, base)
    const town = plain > 0.3 && river > 25 ? townAt(x, z) : 0
    const patch = fbm(x / 520 + 3, z / 520, 4), high = smooth(560, 860, base + 220 * fbm(x / 700, z / 700, 4))
    let wood = smooth(-0.06, 0.05, patch + steep * 0.9 - 0.08) * smooth(520, 700, r + 60 * patch) * (1 - plain * (patch < 0.24 ? 1 : 0.2)) * (1 - high) * (sea || lake ? 0 : 1) * smooth(4, 22, river) * smooth(SEA + 5, SEA + 14, base)
    if (town > 0.2) wood = 0
    // Along the roads the woods are cleared, and what lies level is farmed.
    const road = r > 600 && r < 9000 && !lake && !sea ? bank(roads, x, z) : 999
    const farm = plain > 0.3 || river < 14 ? 0 : smooth(230, 150, road + 90 * noise(x / 230, z / 230)) * smooth(0.24, 0.15, steep)
    wood *= 1 - Math.max(farm, smooth(40, 14, road))
    const bed = r > 620 && r < 6000 && plain < 0.1 && !lake && river > 10 && steep < 0.35 ? flowersAt(x, z) : { much: 0, of: null }
    wood *= 1 - bed.much
    return { r, base, gx, gz, steep, river, lake, sea, plain, town, patch, high, wood, road, farm, bed }
  }
}
function colour(s, x, z, px) {
  const near = clamp(9 / px), grain = noise(x / 7, z / 7) * near, blot = noise(x / 34, z / 34)
  let c = tone(C.meadow, C.meadow2, clamp(0.5 + 0.7 * fbm(x / 240, z / 240, 3)))
  // Round the players the grass is just grass; colour belongs to the open highland.
  if (s.r > 420) c = tone(c, C.dry, 0.55 * smooth(0.05, 0.4, fbm(x / 900 + 9, z / 900, 3)) * smooth(420, 1200, s.r))
  const tilled = Math.max(s.plain, s.farm)
  if (tilled > 0.02 && s.town < 0.5) {
    // Fields lie differently in each part of the plain.
    let one = 9, two = 9, ci = 0, cj = 0
    const u = x / 950, v = z / 950, iu = Math.floor(u), iv = Math.floor(v)
    for (let j = -1; j <= 1; j += 1) for (let i = -1; i <= 1; i += 1) { const d = Math.hypot(iu + i + hash(iu + i, iv + j) - u, iv + j + hash(iu + i + 91, iv + j) - v); if (d < one) { two = one; one = d; ci = iu + i; cj = iv + j } else if (d < two) two = d }
    const turn = hash(ci, cj + 77) * 3.14, a = x * Math.cos(turn) + z * Math.sin(turn), b = -x * Math.sin(turn) + z * Math.cos(turn), fw = 42 + 34 * hash(ci + 5, cj), fl = 95 + 60 * hash(ci, cj + 5)
    const row = Math.floor(b / fl), fu = a / fw + (row % 2) * 0.5, k = Math.floor(fu), edge = Math.min((fu - k) * fw, (1 - fu + k) * fw, (b / fl - row) * fl, (1 - b / fl + row) * fl)
    let crop = CROPS[Math.floor(hash(k + ci * 31, row + cj * 17) * CROPS.length)]
    crop = tone(crop, [0.3, 0.42, 0.16], 0.1 + 0.12 * Math.sin(a / 2.6) * near + 0.12 * blot)
    crop = tone(C.path, crop, smooth(1.5, 1.5 + Math.max(2.5, px), edge))
    crop = tone(C.road, crop, smooth(4, 4 + px, (two - one) * 475))
    c = tone(c, crop, tilled * (s.wood > 0.4 ? 0 : 1))
  }
  if (s.bed.much > 0) {
    // Rows of one colour each, with a path between the beds.
    const { of, much } = s.bed, a = (x * 0.94 + z * 0.34) / 26, k = Math.floor(a), b = (z * 0.94 - x * 0.34) / 120
    let f = tone(rgb(of.c[((k % of.c.length) + of.c.length) % of.c.length]), C.meadow, 0.16 + 0.1 * blot)
    f = tone(C.wood2, f, smooth(1, 1 + Math.max(2, px), Math.min(a - k, 1 - a + k) * 26))
    f = tone(C.path, f, smooth(2, 2 + Math.max(2, px), Math.min(b - Math.floor(b), 1 - b + Math.floor(b)) * 120))
    c = tone(c, f, much)
  }
  if (s.road < 6) c = tone(C.road, c, smooth(0, Math.max(3, px), s.road))
  if (s.wood > 0.01) {
    const kind = clamp(0.5 + 1.1 * fbm(x / 420 + 50, z / 420, 3) + s.base / 900)
    let f = tone(tone(C.wood2, C.wood, clamp(0.5 + blot * 0.7)), C.fir, smooth(0.35, 0.8, kind))
    const crown = noise(x / 4.6, z / 4.6) * 0.6 + noise(x / 11, z / 11) * 0.4
    f = f.map((v) => v * (1 + 0.42 * crown * clamp(6 / px, 0.25, 1)))
    c = tone(c, f, clamp(s.wood * 1.4 + 0.3 * grain))
  }
  if (s.town > 0.28) {
    const turn = 0.35, a = x * Math.cos(turn) + z * Math.sin(turn), b = -x * Math.sin(turn) + z * Math.cos(turn), i = Math.floor(a / 64), j = Math.floor(b / 46)
    const e = Math.min((a / 64 - i) * 64, (1 - a / 64 + i) * 64, (b / 46 - j) * 46, (1 - b / 46 + j) * 46), lot = hash(Math.floor(a / 16), Math.floor(b / 15.3))
    let t = lot < 0.32 ? tone(C.wood2, C.meadow, hash(i, j)) : tone(ROOFS[Math.floor(lot * 97) % 6], C.town, 0.62)
    t = tone(C.road, t, smooth(3, 3 + px, e))
    c = tone(c, t, smooth(0.28, 0.4, s.town))
  }
  const bare = smooth(0.62, 0.95, s.steep + 0.18 * blot) * (s.r > 480 ? 1 : 0)
  c = tone(c, tone(C.rock, C.rock2, clamp(0.5 + fbm(x / 60, z / 26, 3) * 1.4)), Math.max(bare, s.high * 0.85))
  c = tone(c, C.snow, smooth(640, 860, s.base + 260 * fbm(x / 420, z / 420, 4) - 260 * smooth(0.6, 1.25, s.steep)))
  if (s.river < 14 && !s.sea) c = tone(c, C.sand, 0.75 * smooth(14, 3, s.river) * (0.6 + 0.4 * blot))
  if (!s.sea) c = tone(c, C.sand, smooth(SEA + 8, SEA + 3, s.base) * smooth(0.25, 0.1, s.steep))
  if (s.river < 0 && !s.sea) c = tone(C.shoal, C.river, smooth(0, -9, s.river))
  if (s.lake) c = tone(C.shoal, C.sea, clamp((s.lakeDeep ?? 12) / 14))
  if (s.sea) { const d = SEA - s.base; c = tone(tone(C.shoal, C.sea, smooth(1, 16, d + 3 * blot)), C.deep, smooth(18, 60, d)) }
  return c.map((v) => v * (1 + 0.07 * grain))
}

function paint({ shared, from, to, size, small }) {
  const spot = makeSpot(shared), color = new Uint8Array(size * (to - from) * 3), relief = new Uint8Array(small * ((to - from) * small / size) * 3)
  const wide = shared.wide, wideAt = (x, z) => sampleFlat(wide, x, z)
  const world = (i, j, n) => { const u = (i + 0.5) / n * 2 - 1, v = (j + 0.5) / n * 2 - 1, f = Math.hypot(u, v), r = out(Math.min(f, 1.05)); return [f ? u / f * r : 0, f ? v / f * r : 0, r, f] }
  for (let j = from; j < to; j += 1) for (let i = 0; i < size; i += 1) {
    const [x, z, r, f] = world(i, j, size)
    if (f > 1.02) continue
    const px = Math.max(1, 2 * Math.sqrt(r * REACH) / size * 1.4), s = spot(x, z)
    if (s.lake) s.lakeDeep = shared.level - s.base
    const c = colour(s, x, z, px), o = ((j - from) * size + i) * 3
    // Valleys get less of the sky's light than ridges.
    const open = s.sea || s.lake ? 1 : clamp(1 + (s.base - wideAt(x, z)) / 150, 0.55, 1.12)
    for (let k = 0; k < 3; k += 1) color[o + k] = clamp(c[k] * open) * 255
  }
  const k = size / small
  for (let j = from / k; j < to / k; j += 1) for (let i = 0; i < small; i += 1) {
    const [x, z, r, f] = world(i, j, small)
    if (f > 1.02) continue
    const s = spot(x, z), wet = s.sea || s.lake || s.river < 0, o = ((j - from / k) * small + i) * 3
    let gx = s.gx, gz = s.gz
    if (!wet) {
      // Finer than the heights are kept: gullies in the rock, tree tops in the woods.
      const px = 2 * Math.sqrt(r * REACH) / small, e = Math.max(4, px * 0.7), rough = (0.35 * smooth(0.12, 0.7, s.steep) + 0.03) * smooth(420, 700, r), g = (a, b) => 26 * fbm(a / 70, b / 70, 4) * rough + s.wood * 3 * noise(a / 11, b / 11) * clamp(9 / px)
      gx += (g(x + e, z) - g(x - e, z)) / (2 * e); gz += (g(x, z + e) - g(x, z - e)) / (2 * e)
    }
    const l = Math.hypot(gx, 1, gz)
    relief[o] = clamp(0.5 - gx / l / 2) * 255; relief[o + 1] = clamp(0.5 - gz / l / 2) * 255; relief[o + 2] = wet ? 255 : 0
  }
  return { color, relief }
}
function sampleFlat({ v, n }, x, z) { const a = clamp((x / SPAN + 0.5) * n - 0.5, 0, n - 1.001), b = clamp((z / SPAN + 0.5) * n - 0.5, 0, n - 1.001), i = a | 0, j = b | 0, s = a - i, t = b - j; return mix(mix(v[j * n + i], v[j * n + i + 1], s), mix(v[(j + 1) * n + i], v[(j + 1) * n + i + 1], s), t) }

/** Lists of whole numbers, three to a point, as the points of a model: the one kind of file every client loads. */
function glb(lists) {
  const views = [], accessors = [], meshes = [], nodes = [], bufs = []
  let offset = 0
  for (const [name, values] of Object.entries(lists)) {
    const count = Math.ceil(values.length / 3), data = new Int16Array(count * 4), min = [1e9, 1e9, 1e9], max = [-1e9, -1e9, -1e9]
    for (let i = 0; i < count * 3; i += 1) { const v = Math.round(values[i] ?? 0), k = i % 3; data[Math.floor(i / 3) * 4 + k] = v; min[k] = Math.min(min[k], v); max[k] = Math.max(max[k], v) }
    views.push({ buffer: 0, byteOffset: offset, byteLength: data.byteLength, byteStride: 8, target: 34962 })
    accessors.push({ bufferView: views.length - 1, componentType: 5122, count, type: 'VEC3', min, max })
    meshes.push({ name, primitives: [{ attributes: { POSITION: accessors.length - 1 }, mode: 0 }] }); nodes.push({ name, mesh: meshes.length - 1 })
    bufs.push(Buffer.from(data.buffer)); offset += data.byteLength
  }
  let json = Buffer.from(JSON.stringify({ asset: { version: '2.0', generator: 'kitelab' }, extensionsUsed: ['KHR_mesh_quantization'], extensionsRequired: ['KHR_mesh_quantization'], buffers: [{ byteLength: offset }], bufferViews: views, accessors, meshes, nodes, scenes: [{ nodes: nodes.map((_, i) => i) }], scene: 0 }))
  json = Buffer.concat([json, Buffer.alloc((4 - json.length % 4) % 4, ' ')])
  const bin = Buffer.concat(bufs), head = (n, type) => { const b = Buffer.alloc(8); b.writeUInt32LE(n, 0); b.write(type, 4, 'latin1'); return b }, top = Buffer.alloc(12)
  top.write('glTF', 0); top.writeUInt32LE(2, 4); top.writeUInt32LE(28 + json.length + bin.length, 8)
  return Buffer.concat([top, head(json.length, 'JSON'), json, head(bin.length, 'BIN\0'), bin])
}

if (!isMainThread) { const { color, relief } = paint(workerData); parentPort.postMessage({ color, relief }) } else {
  const folder = process.argv[2], size = Number(process.argv[3] ?? 4096), small = 2048, start = Date.now(), say = (what) => console.log(`${((Date.now() - start) / 1000).toFixed(1)}s ${what}`)
  const { h, N, level } = land(); say('land')
  const lines = rivers(h, N), net = index(lines); say(`${lines.length} rivers`)
  // The land smoothed over some 300 m, to tell valleys from ridges.
  const n = 512, k = N / n, v = new Float32Array(n * n)
  for (let i = 0; i < N * N; i += 1) v[Math.floor(((i / N) | 0) / k) * n + Math.floor(i % N / k)] += h[i] / k / k
  for (let t = 0; t < 6; t += 1) { const o = Float32Array.from(v); for (let j = 1; j < n - 1; j += 1) for (let i = 1; i < n - 1; i += 1) { const c = j * n + i; v[c] = (o[c] + o[c - 1] + o[c + 1] + o[c - n] + o[c + n]) / 5 } }
  const shared = { h, N, level, net, roads: index(ROADS, 330), wide: { v, n } }, spot = makeSpot(shared), ground = sampler(h, N)

  // Heights, ring by ring, in quarters of a metre. Water lies flat.
  const heights = []
  for (let i = 0; i <= RINGS; i += 1) for (let j = 0; j < ROUND; j += 1) { const r = out(i / RINGS), a = j / ROUND * Math.PI * 2, x = Math.sin(a) * r, z = -Math.cos(a) * r, y = ground(x, z), wet = Math.hypot(x - LAKE.x, z - LAKE.z) < LAKE.r * 1.6 ? level : SEA; heights.push(Math.max(y, wet) * 4) }
  // Trees that stand on their own, near enough to be told apart: x, z, size and kind.
  const trees = []
  for (let i = 0; trees.length < 4600 * 3 && i < 400000; i += 1) {
    const a = hash(i, 1) * Math.PI * 2, r = 330 + 2300 * hash(i, 2) ** 1.6, x = Math.sin(a) * r, z = -Math.cos(a) * r, s = spot(x, z)
    if (s.steep > 0.8 || s.river < 6 || s.sea || s.lake || s.town > 0.2 || s.base > 300 || s.farm > 0.5 || s.road < 12 || s.bed.much > 0.2 || (r < 470 && z > -r * 0.5)) continue
    if (hash(i, 3) < (s.wood > 0.5 ? 0.85 : s.plain > 0.5 ? 0.004 : 0.035)) trees.push(x * 4, z * 4, Math.round((7 + 9 * hash(i, 4)) * 10) + (hash(i, 5) < 0.35 + s.base / 700 ? 1000 : 0))
  }
  // Houses along the streets: x, z, and size with height; farms here and there.
  const houses = []
  for (const t of TOWNS) {
    const turn = 0.35, c = Math.cos(turn), q = Math.sin(turn), m = Math.ceil(t.r * 1.5 / 16)
    const ca = Math.floor((t.x * c + t.z * q) / 16), cb = Math.floor((-t.x * q + t.z * c) / 15.3)
    for (let i = -m; i <= m; i += 1) for (let j = -m; j <= m; j += 1) {
      const A = ca + i, B = cb + j, a = (A + 0.5) * 16, b = (B + 0.5) * 15.3, lot = hash(A, B), x = a * c - b * q, z = a * q + b * c
      const ea = ((a % 64) + 64) % 64, eb = ((b % 46) + 46) % 46
      if (lot < 0.32 || Math.min(ea, 64 - ea) < 7 || Math.min(eb, 46 - eb) < 7) continue
      const s = spot(x, z), centre = 1 - Math.hypot(x - t.x, z - t.z) / t.r
      if (s.town < 0.42 || s.river < 20 || Math.abs(z - railAt(x)) < 22 || hash(A + 3, B) < 0.22) continue
      houses.push({ x, z, key: Math.floor(hash(A, B + 8) * 100) + 100 * Math.round(4 + 3 * lot + (centre > 0.55 && hash(A, B + 4) > 0.72 ? 8 + 22 * hash(A + 9, B) : 0)) })
    }
  }
  houses.sort((a, b) => Math.hypot(a.x, a.z) - Math.hypot(b.x, b.z))
  const list = houses.slice(0, 3600).flatMap(({ x, z, key }) => [x * 4, z * 4, key])
  // Houses by the country roads, each facing it: x, z, and turn (1/100) with kind (farmhouse, barn, cabin) in thousands.
  const cottages = [], put = (x, z, turn, kind, room) => {
    const s = spot(x, z)
    if (s.steep > 0.3 || s.river < 16 || s.lake || s.road < 7 || s.bed.much > 0.3 || s.base > 420) return false
    for (let i = 0; i < cottages.length; i += 3) if (Math.hypot(cottages[i] / 4 - x, cottages[i + 1] / 4 - z) < room) return false
    cottages.push(x * 4, z * 4, Math.round((((turn % 6.28) + 6.28) % 6.28) * 100) + kind * 1000)
    return true
  }
  ROADS.forEach((line, l) => line.forEach(([x, z], i) => {
    if (i === 0) return
    const [bx, bz] = line[i - 1], far = Math.hypot(x - bx, z - bz), turn = Math.atan2(x - bx, z - bz), dense = 0.24 + 0.5 * smooth(0, 0.35, noise(x / 700 + 4, z / 700))
    for (let t = 0; t < far; t += 24) for (const side of [-1, 1]) {
      const k = hash(l * 977 + i * 31 + Math.round(t / 24), side + 5), off = 17 + 24 * hash(i + t, side + l)
      if (k > dense * (Math.hypot(x, z) < 4200 ? 1 : 0.5)) continue
      const px = bx + (x - bx) * t / far + Math.cos(turn) * side * off, pz = bz + (z - bz) * t / far - Math.sin(turn) * side * off
      if (put(px, pz, turn + (side > 0 ? -1 : 1) * Math.PI / 2, 0, 20) && k < 0.09) put(px + Math.cos(turn) * side * 30, pz - Math.sin(turn) * side * 30, turn, 1, 20)
    }
  }))
  // Cabins round the lake.
  for (let i = 0; i < 90; i += 1) { const a = i / 90 * 6.283; for (let r = 300; r < 1000; r += 6) { const x = LAKE.x + Math.sin(a) * r, z = LAKE.z + Math.cos(a) * r; if (ground(x, z) > level + 3) { if (hash(i, 77) < 0.5) put(x + Math.sin(a) * 8, z + Math.cos(a) * 8, a + Math.PI, 2, 17); break } } }
  const rail = []
  for (let x = -6800; x <= 6800; x += 40) rail.push(x * 4, railAt(x) * 4, DECK * 4)
  writeFileSync('public/land.glb', glb({ heights, trees, houses: list, rail, cottages })); say(`${trees.length / 3} trees, ${houses.length} houses, ${cottages.length / 3} cottages, lake at ${level.toFixed(1)}`)
  const jobs = Math.min(8, availableParallelism()), step = size / 32
  const color = Buffer.alloc(size * size * 3), relief = Buffer.alloc(small * small * 3), rows = Array.from({ length: 32 }, (_, i) => i * step)
  await Promise.all(Array.from({ length: jobs }, async () => { for (let from = rows.shift(); from !== undefined; from = rows.shift()) await new Promise((done, fail) => {
    const start = from, w = new Worker(new URL(import.meta.url), { workerData: { shared, from: start, to: start + step, size, small } })
    w.on('message', (m) => { color.set(m.color, start * size * 3); relief.set(m.relief, start * small / size * small * 3) }); w.on('error', fail); w.on('exit', () => done()) }) }))
  writeFileSync(`${folder}/land-colour.ppm`, Buffer.concat([Buffer.from(`P6 ${size} ${size} 255\n`), color]))
  writeFileSync(`${folder}/land-relief.ppm`, Buffer.concat([Buffer.from(`P6 ${small} ${small} 255\n`), relief])); say('pictures')
}
