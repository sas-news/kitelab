/**
 * Paints the country round the walled town, as src/town/country.ts has it, into two raw pictures,
 * and turns them into public/town-land.jpg and public/town-relief.jpg:
 *   npx tsx scripts/country.ts <folder for the raw pictures> && python3 scripts/country_pictures.py <folder>
 * Everything follows from the numbers; nothing is taken from maps, photographs or anybody's drawings.
 */
import { writeFileSync } from 'node:fs'
import { isMainThread, parentPort, Worker, workerData } from 'node:worker_threads'
import { REACH } from '../src/land'
import { RADIUS } from '../src/town/plan'
import { fbm, GIANTS, groundAt, hash, KNOLL, mix, noise, riverAt, roadAt, safeAt, SEA_LEVEL, smooth, villageAt, wet, woodAt } from '../src/town/country'

type Rgb = [number, number, number]
const rgb = (hex: string): Rgb => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255) as Rgb
const tone = (a: Rgb, b: Rgb, t: number): Rgb => [mix(a[0], b[0], t), mix(a[1], b[1], t), mix(a[2], b[2], t)]
const C = { grass: rgb('#789a4b'), grass2: rgb('#93a95c'), dry: rgb('#b2a65f'), wood: rgb('#47693a'), wood2: rgb('#5d8043'), giant: rgb('#3a5a37'), road: rgb('#b7a27c'), sand: rgb('#d9cba0'), rock: rgb('#8b857a'), snow: rgb('#f0f3f5'), shoal: rgb('#4f9ba3'), sea: rgb('#2a6f8d'), deep: rgb('#1c4f73'), river: rgb('#3f7f90'), village: rgb('#a08f74'), hedge: rgb('#50723c'), bloom: rgb('#c9b85a'), bloom2: rgb('#c3c98e') }
const CROPS = ['#8fb550', '#a9c45c', '#7ba04a', '#d2c763', '#c0ad5c', '#9db05c', '#6f9546', '#dccc74', '#a48a5e'].map(rgb)
const SIZE = 2048, SMALL = 1024, PARTS = 16
const spot = (i: number, j: number, n: number) => { const u = (i + 0.5) / n * 2 - 1, v = (j + 0.5) / n * 2 - 1, f = Math.hypot(u, v), r = REACH * Math.min(f, 1.03) ** 2; return { x: f ? u / f * r : 0, z: f ? v / f * r : 0, r, f } }

function colour(x: number, z: number, r: number, px: number): Rgb {
  const y = groundAt(x, z), blot = fbm(x / 140, z / 140, 3), grain = noise(x / Math.max(5, px * 1.3), z / Math.max(5, px * 1.3)), sea = y < SEA_LEVEL
  if (sea) { const d = SEA_LEVEL - y; return tone(tone(C.shoal, C.sea, smooth(1, 9, d + 2 * blot)), C.deep, smooth(12, 24, d)) }
  let c = tone(tone(C.grass, C.grass2, smooth(-0.3, 0.4, blot)), C.dry, 0.35 * smooth(0.1, 0.5, fbm(x / 500 + 9, z / 500, 3)))
  const wood = woodAt(x, z), village = villageAt(x, z), steep = Math.hypot(groundAt(x + 12, z) - y, groundAt(x, z + 12) - y) / 12
  // Strips of field, each farm's lying its own way, with a hedge between one farm's and the next.
  const a = x + 60 * noise(x / 420, z / 420), b = z + 60 * noise(x / 420 + 40, z / 420), I = Math.floor(a / 260), J = Math.floor(b / 210), way = hash(I, J) < 0.5
  const s = way ? a / 260 - I : b / 210 - J, e = Math.min((a / 260 - I) * 260, (1 - a / 260 + I) * 260, (b / 210 - J) * 210, (1 - b / 210 + J) * 210), strips = 3 + Math.floor(hash(I, J + 5) * 5), k = Math.floor(s * strips)
  const tilled = (safeAt(x, z - 25) ? 1 : 0) * smooth(480, 700, r) * (Math.hypot(x - KNOLL.x, z - KNOLL.z) < KNOLL.r * 1.7 ? 0 : 1) * (hash(I + 3, J) < 0.72 ? 1 : 0) * smooth(0.2, 0.1, steep) * smooth(5, 14, y - SEA_LEVEL) * smooth(180, 60, y)
  if (tilled > 0) {
    let f = CROPS[Math.floor(hash(I * 7 + k, J * 3) * CROPS.length)]!
    const edge = Math.min(s * strips - k, 1 - s * strips + k) * (way ? 260 : 210) / strips
    f = tone(C.grass2, f, smooth(1.5, 1.5 + px, edge))
    f = tone(C.hedge, f, smooth(3, 3 + px, e))
    c = tone(c, f, tilled * 0.85)
  }
  // Flowers where no plough goes, in drifts.
  if (!safeAt(x, z)) c = tone(c, blot > 0 ? C.bloom : C.bloom2, 0.45 * smooth(0.12, 0.4, fbm(x / 210 + 31, z / 210, 4)) * smooth(330, 500, r) * smooth(4, 9, y - SEA_LEVEL))
  // Those who ride out come back the same way, but not many go far.
  if (r > RADIUS && z < 0) c = tone(c, C.road, 0.55 * smooth(Math.max(7, 3 + px), 3, Math.abs(x - roadAt(z))) * smooth(-1100, -350, z))
  if (r > RADIUS && z > 0 && z < 2600) c = tone(C.road, c, smooth(4, Math.max(8, 4 + px), Math.abs(x - 90 * Math.sin(z / 430) * smooth(200, 700, z))))
  if (wood > 0.01) {
    const giant = Math.hypot(x - GIANTS.x, z - GIANTS.z) < GIANTS.r * 1.05, crown = noise(x / (giant ? 17 : 5), z / (giant ? 17 : 5)) * 0.6 + noise(x / 12, z / 12) * 0.4
    const f = (giant ? C.giant : tone(C.wood2, C.wood, smooth(-0.4, 0.4, blot))).map((v) => v * (1 + 0.38 * crown * Math.min(1, Math.max(0.25, 6 / px)))) as Rgb
    c = tone(c, f, Math.min(1, wood * 1.3 + 0.25 * grain * wood))
  }
  if (village > 0.3) c = tone(c, C.village, 0.55 * smooth(0.3, 0.5, village) * (0.7 + 0.5 * blot))
  c = tone(c, C.rock, smooth(0.5, 0.85, steep + 0.15 * blot))
  c = tone(c, C.snow, smooth(900, 1250, y + 300 * fbm(x / 500, z / 500, 4) - 300 * smooth(0.6, 1.2, steep)))
  c = tone(c, C.sand, smooth(5, 2, y - SEA_LEVEL) * smooth(0.3, 0.12, steep))
  if (z < -205 && r > RADIUS + 10) { const d = Math.abs(x - riverAt(z)); c = tone(c, C.sand, 0.4 * smooth(18, 10, d)); if (d < 9) c = C.river }
  return c.map((v) => v * (1 + 0.07 * grain)) as Rgb
}

const byte = (v: number) => Math.min(1, Math.max(0, v)) * 255
if (isMainThread) {
  const folder = process.argv[2]!, color = Buffer.alloc(SIZE * SIZE * 3), relief = Buffer.alloc(SMALL * SMALL * 3)
  await Promise.all(Array.from({ length: PARTS }, (_, part) => new Promise<void>((done, fail) => {
    const w = new Worker(new URL('data:text/javascript,' + encodeURIComponent(`import { tsImport } from ${JSON.stringify(import.meta.resolve('tsx/esm/api'))}; await tsImport(${JSON.stringify(import.meta.url)}, ${JSON.stringify(import.meta.url)})`)), { workerData: part })
    w.on('message', (m: { color: Uint8Array; relief: Uint8Array }) => { color.set(m.color, part * SIZE / PARTS * SIZE * 3); relief.set(m.relief, part * SMALL / PARTS * SMALL * 3); done() })
    w.on('error', fail)
  })))
  writeFileSync(`${folder}/town-land.ppm`, Buffer.concat([Buffer.from(`P6 ${SIZE} ${SIZE} 255\n`), color]))
  writeFileSync(`${folder}/town-relief.ppm`, Buffer.concat([Buffer.from(`P6 ${SMALL} ${SMALL} 255\n`), relief]))
} else {
  const part = workerData as number, tall = SIZE / PARTS, low = SMALL / PARTS, color = new Uint8Array(SIZE * tall * 3), relief = new Uint8Array(SMALL * low * 3)
  for (let j = 0; j < tall; j += 1) for (let i = 0; i < SIZE; i += 1) {
    const { x, z, r, f } = spot(i, j + part * tall, SIZE)
    if (f > 1.02) continue
    const c = colour(x, z, r, Math.max(1, 2 * Math.sqrt(r * REACH) / SIZE * 1.4))
    for (let k = 0; k < 3; k += 1) color[(j * SIZE + i) * 3 + k] = byte(c[k]!)
  }
  for (let j = 0; j < low; j += 1) for (let i = 0; i < SMALL; i += 1) {
    const { x, z, r, f } = spot(i, j + part * low, SMALL)
    if (f > 1.02) continue
    const o = (j * SMALL + i) * 3, water = wet(x, z), e = Math.max(4, 2 * Math.sqrt(r * REACH) / SMALL * 0.7), h = (a: number, b: number) => groundAt(a, b) + 2.5 * woodAt(a, b) * noise(a / 11, b / 11)
    const gx = water ? 0 : (h(x + e, z) - h(x - e, z)) / (2 * e), gz = water ? 0 : (h(x, z + e) - h(x, z - e)) / (2 * e), l = Math.hypot(gx, 1, gz)
    relief[o] = byte(0.5 - gx / l / 2); relief[o + 1] = byte(0.5 - gz / l / 2); relief[o + 2] = water ? 255 : 0
  }
  parentPort!.postMessage({ color, relief })
}
