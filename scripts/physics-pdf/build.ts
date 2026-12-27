/**
 * The physics booklet (docs/KiteLab-physics.pdf). Every chart is drawn from flights of the real engine.
 *   npx tsx scripts/physics-pdf/measure.ts > /tmp/physics.json
 *   npx tsx scripts/physics-pdf/build.ts /tmp/physics.json docs/KiteLab-physics.pdf
 */
import { readFile } from 'node:fs/promises'
import { chromium } from 'playwright'

type Pt = readonly number[]
interface Settled { height: number; pull: number; alpha: number; air: number; up: number; falls: number; area: number; shape: Pt[]; mass: number; tail: number; strength: number }
interface Data {
  profile: Pt[]; gusts: Pt[]; kites: Record<string, Settled>; speeds: (Settled & { v: number })[]; box: (Settled & { v: number })[]
  bridle: (Settled & { d: number })[]; lines: { line: number; shape: Pt[]; height: number; pull: number }[]; trace: [number, number, number, number, string][]; cost: number
}
const [from, to] = process.argv.slice(2)
if (!from || !to) throw new Error('usage: build.ts <measured.json> <out.pdf>')
const d = JSON.parse(await readFile(from, 'utf8')) as Data

const BLUE = '#257de0', ORANGE = '#f47230', AQUA = '#00b894', INK = '#191919', SOFT = '#666', GRID = '#e7e7e7', AXIS = '#c2c2c2'
const t = (x: number, y: number, s: string, o: { size?: number; fill?: string; anchor?: string; weight?: number } = {}) =>
  `<text x="${x}" y="${y}" font-size="${o.size ?? 11}" fill="${o.fill ?? INK}" text-anchor="${o.anchor ?? 'start'}" font-weight="${o.weight ?? 400}">${s}</text>`
const defs = `<defs>${([['k', INK], ['b', BLUE], ['o', ORANGE], ['a', AQUA], ['g', SOFT]] as const).map(([id, c]) => `<marker id="${id}" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse"><path d="M0 0L10 5L0 10z" fill="${c}"/></marker>`).join('')}</defs>`
const arrow = (x1: number, y1: number, x2: number, y2: number, id: 'k' | 'b' | 'o' | 'a' | 'g', w = 2.5) => `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="${{ k: INK, b: BLUE, o: ORANGE, a: AQUA, g: SOFT }[id]}" stroke-width="${w}" marker-end="url(#${id})"/>`
const svg = (w: number, h: number, body: string) => `<svg viewBox="0 0 ${w} ${h}" width="100%">${defs}${body}</svg>`
const fig = (body: string, caption: string) => `<figure>${body}<figcaption>${caption}</figcaption></figure>`

interface Series { pts: Pt[]; color: string; name?: string; at?: number; dy?: number; dots?: boolean; anchor?: string }
/** One chart, one scale each way. */
function chart(o: { w?: number; h?: number; x: [number, number, number]; y: [number, number, number]; xl: string; yl: string; series: Series[]; bands?: [number, number][]; equal?: boolean }): string {
  const w = o.w ?? 640, h = o.h ?? 230, L = 46, R = 16, T = 26, B = 40
  const X = (v: number) => L + (v - o.x[0]) / (o.x[1] - o.x[0]) * (w - L - R), Y = (v: number) => h - B - (v - o.y[0]) / (o.y[1] - o.y[0]) * (h - T - B)
  let s = (o.bands ?? []).map(([a, b]) => `<rect x="${X(a)}" y="${T}" width="${X(b) - X(a)}" height="${h - T - B}" fill="#f0f0f0"/>`).join('')
  for (let v = o.y[0]; v <= o.y[1] + 1e-9; v += o.y[2]) s += `<line x1="${L}" x2="${w - R}" y1="${Y(v)}" y2="${Y(v)}" stroke="${GRID}"/>` + t(L - 6, Y(v) + 4, String(Number(v.toFixed(2))), { fill: SOFT, anchor: 'end', size: 10 })
  for (let v = o.x[0]; v <= o.x[1] + 1e-9; v += o.x[2]) s += t(X(v), h - B + 15, String(Number(v.toFixed(2))), { fill: SOFT, anchor: 'middle', size: 10 })
  s += `<line x1="${L}" x2="${w - R}" y1="${Y(o.y[0])}" y2="${Y(o.y[0])}" stroke="${AXIS}"/>` + t((L + w - R) / 2, h - 7, o.xl, { fill: SOFT, anchor: 'middle' }) + t(4, 14, o.yl, { fill: SOFT })
  for (const q of o.series) {
    s += `<polyline fill="none" stroke="${q.color}" stroke-width="2" stroke-linejoin="round" points="${q.pts.map((p) => `${X(p[0]!).toFixed(1)},${Y(p[1]!).toFixed(1)}`).join(' ')}"/>`
    if (q.dots) s += q.pts.map((p) => `<circle cx="${X(p[0]!)}" cy="${Y(p[1]!)}" r="4" fill="${q.color}" stroke="#fff" stroke-width="2"/>`).join('')
    if (q.name) { const p = q.pts[q.at ?? q.pts.length - 1]!; s += t(X(p[0]!), Y(p[1]!) + (q.dy ?? -8), q.name, { anchor: q.anchor ?? 'middle', size: 11, weight: 600 }) }
  }
  return svg(w, h, s)
}
const legend = (items: [string, string][]) => `<div class="legend">${items.map(([c, n]) => `<span><i style="background:${c}"></i>${n}</span>`).join('')}</div>`

/* ---- drawings ---- */
const forces = svg(640, 300, `
  <rect width="640" height="300" fill="#f4f8fd"/><path d="M0 268H640V300H0z" fill="#dfe9d3"/>
  ${[70, 120, 170].map((y) => arrow(24, y, 104, y, 'g', 1.8)).join('')}${t(24, 54, '風', { size: 14, weight: 700 })}
  <path d="M150 262Q260 232 392 118" fill="none" stroke="${INK}" stroke-width="1.6"/>
  <circle cx="150" cy="240" r="8" fill="${INK}"/><path d="M150 248V270M150 254L160 262" stroke="${INK}" stroke-width="4"/>${t(116, 290, '揚げる人')}
  <line x1="378" y1="82" x2="470" y2="122" stroke="${ORANGE}" stroke-width="7" stroke-linecap="round"/>
  <path d="M396 90L392 118L446 112" fill="none" stroke="${INK}" stroke-width="1.2"/><circle cx="392" cy="118" r="3.5" fill="${INK}"/>
  <path d="M470 122q22 14 12 34t10 38t-8 30" fill="none" stroke="${ORANGE}" stroke-width="2.5"/>
  ${arrow(424, 102, 458, 24, 'b', 3.5)}${t(466, 30, '帆の力（帆にほぼ垂直）', { weight: 700 })}
  ${arrow(424, 102, 424, 166, 'k', 3)}${t(430, 180, '重さ', { weight: 700 })}
  ${arrow(392, 118, 340, 164, 'a', 3.5)}${t(262, 150, '糸の張力', { weight: 700 })}
  ${arrow(486, 170, 546, 176, 'g', 2.5)}${t(552, 180, '尾の抵抗', { weight: 700 })}${t(330, 104, '糸目', { weight: 700 })}`)
const loop = (() => {
  const box = (x: number, a: string, b: string) => `<rect x="${x}" y="30" width="112" height="62" rx="8" fill="#fff" stroke="${BLUE}" stroke-width="1.5"/>${t(x + 56, 56, a, { anchor: 'middle', weight: 700, size: 12 })}${t(x + 56, 76, b, { anchor: 'middle', fill: SOFT, size: 10 })}`
  const names = [['風をしらべる', '小片・糸の節ごと'], ['力を合計する', '帆・重さ・尾'], ['動かしてみる', '速度→位置・向き'], ['糸を張りなおす', '長さを守らせる'], ['地面とぶつける', '跳ねずに摩擦']] as const
  return svg(640, 128, names.map(([a, b], i) => box(8 + i * 128, a, b) + (i < 4 ? arrow(121 + i * 128, 61, 134 + i * 128, 61, 'k', 2) : '')).join('') + `<path d="M576 94V114H64V98" fill="none" stroke="${SOFT}" stroke-width="1.5" marker-end="url(#g)"/>` + t(320, 108, '1秒に600回くり返す（風だけは、糸の節で120回）', { anchor: 'middle', fill: SOFT }))
})()
const strips = (() => {
  const cx = 150, top = 24, k = 138, y = (v: number) => top + (0.67 - v) * k, x = (v: number) => cx + v * k * 0.968 * 0.7 / 0.7
  let s = `<polygon points="${x(0)},${y(0.67)} ${x(0.7)},${y(0.17)} ${x(0)},${y(-0.83)} ${x(-0.7)},${y(0.17)}" fill="#fde9dd" stroke="${ORANGE}" stroke-width="2"/><line x1="${x(0)}" x2="${x(0)}" y1="${y(0.67)}" y2="${y(-0.83)}" stroke="${ORANGE}" stroke-width="2"/>`
  for (const side of [1, -1]) {
    const w = x(0.35 * side); s += `<line x1="${w}" x2="${w}" y1="${y(0.42)}" y2="${y(-0.33)}" stroke="${ORANGE}" stroke-dasharray="4 3"/>`
    for (const u of [0.25, 0.75]) { const hi = 0.67 - 0.5 * u, lo = -0.83 + u, mid = (hi + lo) / 2, c = hi - lo; for (const i of [-1, 0, 1]) s += `<circle cx="${x(0.7 * u * side)}" cy="${y(mid + i * c / 3)}" r="4.5" fill="${BLUE}" stroke="#fff" stroke-width="1.5"/>` }
  }
  s += t(cx, 246, '前から見たところ：4枚 × 前・中・後 = 12か所', { anchor: 'middle' })
  s += `<path d="M330 74L440 118L550 74" fill="none" stroke="${ORANGE}" stroke-width="6" stroke-linejoin="round"/><path d="M440 118H550" stroke="${SOFT}" stroke-dasharray="4 3"/>${t(500, 112, '上反角 約14°')}<circle cx="440" cy="118" r="4" fill="${INK}"/>${arrow(440, 196, 440, 134, 'g', 2)}${t(450, 180, '風')}${t(440, 246, '上から見たところ：左右の羽は風下へ折れている', { anchor: 'middle' })}`
  return svg(640, 258, s)
})()
const cnCurve = (() => {
  const c = (deg: number, fill: number) => fill * 1.2 * Math.tanh(2.6 / 1.2 * Math.sin(deg * Math.PI / 180))
  const line = (fill: number) => Array.from({ length: 46 }, (_, i) => [i * 2, c(i * 2, fill)])
  return chart({ x: [0, 90, 15], y: [0, 1.25, 0.25], xl: '帆と風のなす角（度）', yl: '力の係数', h: 220, series: [{ pts: line(1), color: BLUE, name: '表から風を受けたとき', at: 33 }, { pts: line(0.55), color: ORANGE, name: '裏から（布がばたついて55%）', at: 33 }] })
})()
const pressure = svg(640, 118, [0, 1].map((k) => {
  const x = 40 + k * 320, share = k ? [1 / 3, 1 / 3, 1 / 3] : [1 / 3 + 0.3, 1 / 3, 1 / 3 - 0.3]
  return `<line x1="${x}" x2="${x + 220}" y1="84" y2="84" stroke="${ORANGE}" stroke-width="6" stroke-linecap="round"/>` + share.map((v, i) => arrow(x + 36 + i * 74, 78, x + 36 + i * 74, 76 - v * 84, 'b', 3)).join('')
    + (k ? [0, 1, 2].map((i) => arrow(x + 60 + i * 50, 116, x + 60 + i * 50, 96, 'g', 1.8)).join('') : arrow(x - 36, 100, x - 6, 92, 'g', 1.8)) + t(x + 110, 16, k ? '真正面の風：均等に押される' : '浅い角の風：前のほうが強い', { anchor: 'middle', weight: 600 })
}).join(''))
const chain = svg(640, 196, (() => {
  const pts = [[60, 160], [168, 138], [276, 108], [384, 72], [492, 30]] as const
  let s = `<polyline points="${pts.map((p) => p.join()).join(' ')}" fill="none" stroke="${INK}" stroke-width="2"/>`
  pts.forEach(([x, y], i) => { s += `<circle cx="${x}" cy="${y}" r="7" fill="${i === 0 || i === 4 ? INK : BLUE}" stroke="#fff" stroke-width="2"/>` })
  s += t(30, 186, '手（リール）') + t(506, 28, '糸目（凧）') + arrow(276, 118, 276, 158, 'k', 2.5) + t(284, 158, '重さ') + arrow(276, 108, 326, 116, 'g', 2.5) + t(332, 122, '風の抵抗')
    + arrow(276, 108, 324, 92, 'a', 3) + arrow(276, 108, 226, 122, 'a', 3) + t(168, 108, '両どなりが引く力') + t(440, 104, '区間の長さ ＝ 出した糸 ÷ 24', { fill: SOFT })
  return s
})())
const rounds = svg(640, 118, (() => {
  const row = (x: number, label: string, on: number[]) => t(x + 92, 16, label, { anchor: 'middle', weight: 600 }) + [0, 1, 2, 3, 4].map((i) => `<path d="M${x + i * 38} ${on[i] ? 52 : 52}${on[i] ? `h34` : `q17 26 34 0`}" fill="none" stroke="${on[i] ? BLUE : ORANGE}" stroke-width="4" stroke-linecap="round"/>`).join('')
  return row(8, '① 全部が張っている', [1, 1, 1, 1, 1]) + row(226, '② 押すことになる所を外す', [1, 1, 0, 0, 1]) + row(444, '③ 伸びすぎる所を戻す', [1, 1, 0, 1, 1]) + arrow(200, 52, 218, 52, 'k', 2) + arrow(418, 52, 436, 52, 'k', 2)
    + `<path d="M8 96h24" stroke="${BLUE}" stroke-width="4"/>${t(38, 100, '張って引いている')}<path d="M170 92q12 16 24 0" fill="none" stroke="${ORANGE}" stroke-width="4"/>${t(202, 100, 'たるんでいる（力はゼロ）')}` + t(632, 100, '答えが変わらなくなるまで最大16回', { anchor: 'end', fill: SOFT })
})())
const timeline = svg(640, 130, (() => {
  let s = t(8, 22, '画面 60コマ/秒の場合') + t(8, 64, '計算の1刻み 1/120秒') + t(8, 106, '5分割 1/600秒')
  for (let i = 0; i <= 2; i += 1) s += `<line x1="${170 + i * 220}" x2="${170 + i * 220}" y1="8" y2="30" stroke="${INK}" stroke-width="3"/>`
  for (let i = 0; i <= 4; i += 1) s += `<line x1="${170 + i * 110}" x2="${170 + i * 110}" y1="48" y2="72" stroke="${BLUE}" stroke-width="3"/>`
  for (let i = 0; i <= 20; i += 1) s += `<line x1="${170 + i * 22}" x2="${170 + i * 22}" y1="94" y2="112" stroke="${ORANGE}" stroke-width="2"/>`
  return s + `<path d="M170 19H610M170 60H610M170 103H610" stroke="${AXIS}"/>`
})())
const tangle = svg(640, 200, (() => {
  const one = (x: number, name: string, a: string, b: string, note: string) => `<path d="${a}" transform="translate(${x} 0)" fill="none" stroke="${BLUE}" stroke-width="3"/><path d="${b}" transform="translate(${x} 0)" fill="none" stroke="${ORANGE}" stroke-width="3"/>${t(x + 80, 178, name, { anchor: 'middle', weight: 700 })}${t(x + 80, 194, note, { anchor: 'middle', fill: SOFT })}`
  return one(20, 'ならんでいる', 'M50 156L50 14', 'M110 156L110 14', 'ねじれ 0') + one(240, '交わった', 'M50 156L76 88L110 14', 'M110 156L84 88L50 14', 'ねじれ 半回転') + one(460, '巻きついた', 'M50 156C60 128 72 118 88 106S72 82 72 78S88 62 88 60L50 14', 'M110 156C100 128 88 118 72 106S88 82 88 78S72 62 72 60L110 14', 'ねじれ 1回転半（上限）')
})())
const train = svg(640, 200, `<path d="M40 186Q230 170 560 34" fill="none" stroke="${INK}" stroke-width="1.6"/>${[[560, 34], [492, 68], [424, 98]].map(([x, y]) => `<path d="M${x! - 26} ${y! - 34}L${x! + 22} ${y! - 14}" stroke="${ORANGE}" stroke-width="6" stroke-linecap="round"/><path d="M${x} ${y}L${x! - 4} ${y! - 24}" stroke="${INK}"/>`).join('')}
  <path d="M330 132V160" stroke="${INK}"/><rect x="318" y="160" width="24" height="15" rx="3" fill="${INK}"/>${t(350, 172, 'カメラ 300g')}${t(596, 34, '剛体', { weight: 700 })}${t(500, 92, 'おもり＋帆の力として', { fill: SOFT })}${t(500, 107, '糸の節に加える', { fill: SOFT })}`)

/* ---- charts from flights ---- */
const NAMES: Record<string, string> = { diamond: 'ひし形', delta: 'デルタ', rokkaku: '六角', yakko: 'やっこ', box: '箱' }
const lineChart = chart({ x: [0, 60, 10], y: [0, 60, 10], w: 480, h: 360, xl: '手からの水平距離（m）', yl: '高さ（m）', series: [{ pts: d.lines[0]!.shape, color: BLUE, name: `ふつう ${d.lines[0]!.height}m`, dy: -10, anchor: 'end' }, { pts: d.lines[1]!.shape, color: ORANGE, name: `極太 ${d.lines[1]!.height}m`, dy: 16, anchor: 'start' }] })
const profile = chart({ x: [0, 9, 1], y: [0, 100, 20], w: 310, h: 260, xl: '風速（m/s）', yl: '高さ（m）', series: [{ pts: d.profile.map(([y, v]) => [v!, y!]), color: BLUE }] })
const ground = chart({ x: [0, 6, 1], y: [0, 5, 1], w: 310, h: 260, xl: '風速（m/s）', yl: '高さ（m）地面の近く', series: [{ pts: d.profile.filter(([y]) => y! <= 5).map(([y, v]) => [v!, y!]), color: BLUE }] })
const gusts = chart({ x: [0, 120, 20], y: [0, 12, 3], xl: '時間（秒）', yl: '風速（m/s）', series: [{ pts: d.gusts.map((r) => [r[0]!, r[2]!]), color: ORANGE }, { pts: d.gusts.map((r) => [r[0]!, r[1]!]), color: BLUE }] })
const slack: [number, number][] = []
for (const [s, , pull, , phase] of d.trace) { if (phase !== 'flying' || pull >= 1) continue; const last = slack[slack.length - 1]; if (last && s - last[1] <= 0.6) last[1] = s; else slack.push([s, s]) }
const bands = slack.filter(([a, b]) => b - a > 2)
const height = chart({ x: [0, 120, 20], y: [0, 40, 10], h: 176, xl: '時間（秒）', yl: '凧の高さ（m）', bands, series: [{ pts: d.trace.map((r) => [r[0], r[1]]), color: BLUE }] })
const topPull = Math.ceil(Math.max(...d.trace.map((r) => r[2])) / 10) * 10
const tension = chart({ x: [0, 120, 20], y: [0, topPull, 10], h: 176, xl: '時間（秒）', yl: '手元の張力（N）', bands, series: [{ pts: d.trace.map((r) => [r[0], r[2]]), color: ORANGE }] })
const bridle = (key: 'alpha' | 'pull' | 'height', y: [number, number, number], yl: string, color: string) => chart({ w: 210, h: 200, x: [-12, 12, 6], y, xl: '糸目を頭側へ（cm）', yl, series: [{ pts: d.bridle.map((r) => [Math.round(r.d * 100), r[key]]), color, dots: true }] })
const box = d.box.find((r) => r.falls === 0)
const rows = Object.entries(d.kites).map(([id, k]) => { const r = id === 'box' && box ? { ...k, ...box } : k; return `<tr><td>${NAMES[id]}</td><td>${Math.round(k.mass * 1000)}</td><td>${r.area.toFixed(2)}</td><td>${k.tail ? k.tail.toFixed(1) : 'なし'}</td><td>${id === 'box' && box ? box.v : 5.5}</td><td>${r.height.toFixed(0)}</td><td>${r.up.toFixed(0)}°</td><td>${r.alpha.toFixed(0)}°</td><td>${r.pull.toFixed(0)}</td><td>${k.strength}</td></tr>` }).join('')
const winds = d.speeds.map((r) => `<tr><td>${r.v}</td>${r.falls ? '<td colspan="4">揚がらない</td>' : `<td>${r.height.toFixed(0)}</td><td>${r.up.toFixed(0)}°</td><td>${r.alpha.toFixed(0)}°</td><td>${r.pull.toFixed(0)}</td>`}</tr>`).join('')

const m = (body: string) => `<div class="eq"><math display="block">${body}</math></div>`
const i = (s: string) => `<mi>${s}</mi>`, o = (s: string) => `<mo>${s}</mo>`, n = (s: string | number) => `<mn>${s}</mn>`, sub = (a: string, b: string) => `<msub><mi>${a}</mi><mi>${b}</mi></msub>`, frac = (a: string, b: string) => `<mfrac><mrow>${a}</mrow><mrow>${b}</mrow></mfrac>`, sq = (a: string) => `<msup><mrow>${a}</mrow><mn>2</mn></msup>`
const chapter = (no: string, title: string, body: string) => `<section><h2><b>${no}</b>${title}</h2>${body}</section>`
const point = (s: string) => `<p class="point">${s}</p>`

const html = `<!doctype html><html lang="ja"><meta charset="utf-8"><title>KiteLab 凧の物理エンジン解説</title><style>
@page{size:A4;margin:17mm 17mm 18mm}*{box-sizing:border-box}
body{font:10.6pt/1.8 "Noto Sans CJK JP",sans-serif;color:${INK};margin:0}svg{font-family:"Noto Sans CJK JP",sans-serif;display:block}
h1{font-size:27pt;line-height:1.3;margin:0 0 4mm}h2{font-size:17pt;line-height:1.4;margin:0 0 4mm;padding-bottom:2mm;border-bottom:2px solid ${BLUE}}h2 b{color:${BLUE};margin-right:4mm}
h3{font-size:12pt;margin:5mm 0 1mm;break-after:avoid}p{margin:0 0 2.6mm}section{margin-top:11mm}section:first-of-type{break-before:page;margin-top:0}h2{break-after:avoid}
figure{margin:3mm 0 4mm;break-inside:avoid}figcaption{font-size:9pt;line-height:1.6;color:${SOFT};margin-top:1mm}
.point{background:#eef5fd;border-radius:2mm;padding:2.5mm 4mm;break-inside:avoid}.eq{margin:2mm 0 3mm;break-inside:avoid}math{font-size:13pt}
table{border-collapse:collapse;width:100%;font-size:9.4pt;margin:2mm 0;break-inside:avoid;font-variant-numeric:tabular-nums}th,td{border-bottom:1px solid #ddd;padding:1.2mm 1.5mm;text-align:right}th{color:${SOFT};font-weight:600;line-height:1.35;vertical-align:bottom}th:first-child,td:first-child{text-align:left}td[colspan]{text-align:center;color:${SOFT}}table.words td{text-align:left}table.words td:first-child{white-space:nowrap}
.row{display:flex;gap:4mm;align-items:center}.row>*{flex:1;min-width:0}.legend{font-size:9pt;display:flex;gap:6mm}.legend i{display:inline-block;width:5mm;height:1mm;margin-right:2mm;vertical-align:middle}
caption{caption-side:bottom;text-align:left;font-size:9pt;color:${SOFT};padding-top:1mm}ul{margin:0 0 3mm;padding-left:5mm}.toc{columns:2;font-size:10pt;margin-top:4mm}.toc div{break-inside:avoid}.lead{font-size:12pt;color:${SOFT}}</style>
<h1>凧はなぜ揚がるのか<br>KiteLab 物理エンジン解説</h1><p class="lead">画面の中の凧が、動きを決め打ちせずに力の計算だけで飛ぶしくみ</p>
${fig(forces, '図1　凧にはたらく4つの力。エンジンは、この力を1秒に600回計算しなおして凧を動かします。')}
<p>KiteLabの凧には「こう飛べ」という命令がありません。風が帆を押す力、重さ、糸が引く力、尾の抵抗を足し合わせ、その結果として揚がったり落ちたりします。揚げる人にできるのは、手を動かすことと糸を出し入れすることだけです。</p>
${point('<b>この資料の読み方</b>　式は飛ばしても、図と本文で流れがつかめます。グラフは、ことわりのない限り実際のエンジンを動かして記録した値です。')}
<div class="toc">${['計算のながれ', '帆が受ける力', '糸目と角度', 'なぜ安定するのか', '糸の計算', '風のつくり方', 'こまかい刻みで動かす', '飛ばした結果', '連凧・カメラ・糸のからみ', 'みんなで揚げる', '確かめたことと、簡単にしたこと'].map((s, k) => `<div>${k + 1}　${s}</div>`).join('')}</div>
${chapter('1', '計算のながれ', `<p>エンジンは、同じ手順を短い時間ごとにくり返します。</p>${fig(loop, '図2　1回ぶんの計算。')}
<p>凧は、曲がらない1枚の板（剛体）として扱います。覚えておくのは、どこにいるか（位置）、どちらを向いているか（姿勢）、どれだけの速さで動き、回っているかです。力を質量で割ると速度の変わり方が、回す力（モーメント）を回りにくさで割ると回転の変わり方が出ます。</p>
${m(`${o('(')}${i('m')}${o('+')}${sub('m', '空気')}${o(')')}${frac('<mi>Δ</mi><mi mathvariant="bold">v</mi>', '<mi>Δ</mi><mi>t</mi>')}${o('=')}<msub><mi mathvariant="bold">F</mi><mi>帆</mi></msub>${o('+')}<msub><mi mathvariant="bold">F</mi><mi>尾</mi></msub>${o('+')}<msub><mi mathvariant="bold">F</mi><mi>重さ</mi></msub>${o('+')}<msub><mi mathvariant="bold">F</mi><mi>糸</mi></msub>`)}
<p><b>m<sub>空気</sub></b> は、帆が動くときに一緒に動かされる空気のぶんです。軽くて大きい凧では無視できません。ひし形の凧は本体180gに対し、空気が100gぶん加わります。動かしにくくはなりますが、重くはなりません。</p>
<h3>物理エンジンを新しく作った理由</h3><p>ゲーム用の汎用エンジンは、箱や球がぶつかる計算が得意です。一方で凧は、とても軽い糸の先に、風で大きな力を受ける薄い板が付いています。この組み合わせは計算が暴れやすいので、凧と糸に絞ったエンジンを用意しました。地面を歩く人の動きには、これまでどおり汎用エンジン（Rapier）を使っています。</p>`)}
${chapter('2', '帆が受ける力', `<p>帆は小さく分けて考えます。左右の羽をそれぞれ内側と外側に分け、さらに前・中・後の3か所で力を計算します。場所ごとに風も動きも違うので、同じ1枚の帆でも、受ける力は場所によって変わります。</p>
${fig(strips, '図3　ひし形の凧の分け方。青い点の場所ごとに力を計算する。')}
<p>1か所が受ける力は、空気の濃さ ρ（1.225kg/m³）、そこに当たる風の速さ u、面積 S、角度で決まる係数 C で決まります。風が2倍になると、力は4倍です。</p>
${m(`${i('F')}${o('=')}${frac(n(1), n(2))}${i('ρ')}${sq(i('u'))}${i('S')}${i('C')}<mspace width="2em"/>${i('C')}${o('=')}${n('1.2')}<mspace width=".2em"/>${i('tanh')}${o('(')}${frac(n('2.6'), n('1.2'))}${i('sin')}${i('α')}${o(')')}`)}
${fig(cnCurve, '図4　角度と力の係数。角度を増やすと力も増えるが、だんだん頭打ちになる（式から描いた曲線）。')}
<p>ここでの風は、空気の動きから<b>帆自身の動き</b>を引いたものです。凧が風下へ流されると当たる風は弱まり、糸を引くと強まります。糸を引くと凧が上がるのは、このためです。</p>
${fig(pressure, '図5　風が浅く当たると、力の中心は帆の前寄りに移る。角度によって凧を起こす力・倒す力が変わるのはこのため。')}`)}
${chapter('3', '糸目と角度', `<p>糸目は、糸を凧につなぐ場所です。凧は糸目を支点に回り、風に押される力とつり合う角度で落ち着きます。エンジンにも「角度は何度」という設定はなく、糸目の位置から角度が決まります。</p>
<div class="row">${bridle('alpha', [0, 30, 10], '風との角度（度）', BLUE)}${bridle('pull', [0, 30, 10], '張力（N）', ORANGE)}${bridle('height', [0, 60, 20], '高さ（m）', AQUA)}</div>
<figure><figcaption>図6　ひし形の凧の糸目を上下に動かした結果。横軸の0が標準の位置。風速5.5m/s、糸60m。糸目の移動は±12cm。</figcaption></figure>
${point(`糸目を頭側へ上げると、凧は寝て引きが軽くなります。尻尾側へ下げると起き上がり、強く引きます。標準の位置では張力が約${d.bridle[3]!.pull.toFixed(0)}N（${(d.bridle[3]!.pull / 9.81).toFixed(1)}kgの物を持つくらい）、12cm下げると約${d.bridle[0]!.pull.toFixed(0)}Nです。`)}
<p>いちばん高く揚がったのは、標準より4cm下げたときでした。起こしすぎると風の抵抗で後ろへ流され、寝かせすぎると持ち上げる力が足りなくなります。本物の凧で糸目を調節するときと同じ悩みどころです。</p>`)}
${chapter('4', 'なぜ安定するのか', `<p>「まっすぐに戻れ」という力は入れていません。次の4つがそろうと、結果として姿勢が戻ります。</p>
<h3>1. 羽の折れ（上反角）</h3><p>左右の羽は風下へ少し折れています。凧が横へ傾くと、片方の羽が風に正面を向け、もう片方は斜めになります。力の差が凧を元へ戻します。</p>
<h3>2. 場所ごとの計算</h3><p>凧が回ると、風へ向かって動く側は風を強く受け、逃げる側は弱く受けます。これが回転のブレーキになります。羽を分けて計算しているので、専用の係数がなくても出てきます。</p>
<h3>3. 尾</h3><p>尾は、うしろの端を風下へ引く抵抗です。尾が長いほど姿勢は落ち着きますが、抵抗と重さが増えます。箱の凧は形そのもので安定するので、尾がありません。</p>
<h3>4. 回される空気</h3><p>薄い板が縦に首を振ると、まわりの空気も一緒に回されます。その抵抗を加えないと、凧はいつまでも頭を上下に揺らしつづけました。</p>
${m(`<msub><mi>M</mi><mi>縦揺れ</mi></msub>${o('=')}${o('−')}${n('0.6')}${frac(i('π'), n('16'))}${i('ρ')}${sq(i('c'))}${i('S')}${i('u')}${i('ω')}`)}
<p class="lead" style="font-size:9.5pt">c は帆の前後の長さ、ω は縦に首を振る速さ。</p>
${point('<b>勝手に元気にならない</b>　風のない場所で凧をどう転がしても、空気の計算がエネルギーを増やすことはありません。力はいつも「その場所の動き」に逆らう向きだからです。これは自動テストで毎回確かめています。')}`)}
${chapter('5', '糸の計算', `<p>糸は、24本の短い区間をつないだ鎖として計算します。つなぎ目（節）はそれぞれ重さと風の抵抗を持つので、糸は自然にたわみます。</p>
${fig(chain, '図7　節ひとつにはたらく力（実際は24区間）。')}
<h3>糸は引くだけで、押さない</h3><p>各区間は、決められた長さより長くなろうとすると引き合います。短くなるぶんには何もしません。どこが張っていて、どこがたるんでいるかは解いてみないと分からないので、予想しては直すことをくり返します。</p>
${fig(rounds, '図8　張っている区間の決め方（有効制約法）。')}
<p>ひとつの区間の張力は両どなりにも響くため、全部を一度に解きます。となりどうしだけが関係する連立方程式（三重対角）なので、節の数に比例する手間で正確に解けます。</p>
${m(`${sub('a', 'i')}${sub('λ', 'i−1')}${o('+')}${sub('b', 'i')}${sub('λ', 'i')}${o('+')}${sub('c', 'i')}${sub('λ', 'i+1')}${o('=')}${sub('ℓ', 'i')}${o('−')}${frac(i('L'), n(24))}<mspace width="1.5em"/>${sub('λ', 'i')}${o('≥')}${n(0)}`)}
<p>λ を時間刻みの2乗で割ると張力になります。L は出した糸の長さ、ℓ は区間のいまの長さです。</p>
<div class="row" style="align-items:flex-start"><div>${lineChart}</div><div style="flex:.72"><h3>太い糸は損をする</h3><p>図9は、弱い風（3.8m/s）で糸を60m出したときの、実際の糸の形です。</p><p>極太の糸は、ふつうの糸の4倍の重さと強さ、2倍の太さです。風の抵抗と重さのぶん余計にたわみ、凧は${(d.lines[0]!.height - d.lines[1]!.height).toFixed(0)}m低くなりました。</p><p class="lead" style="font-size:9pt">図9　糸の太さとたわみ。</p></div></div>
<h3>切れる・たるむ</h3><p>手元の張力が糸の強さを超えると切れます。ひし形の凧の標準は80N（約8kg）です。切れた凧は、糸を引きずったまま風に流されます。リールと手のあいだにたるんだ糸は、40区間の別の簡単な計算で垂らしています。</p>`)}
${chapter('6', '風のつくり方', `<p>風は、場所と時刻を入れると速さと向きが出てくる関数です。録画した風を流しているのではなく、空のどこでも、いつでも計算できます。</p>
<h3>高いほど強い</h3><p>地面に近いほど、草や地面との摩擦で風は弱まります。高さ10mの風速を V とすると、高さ y では次のようになります。1.5mより下では、草の影響でさらに弱めます。</p>
${m(`${i('u')}${o('(')}${i('y')}${o(')')}${o('=')}${i('V')}<msup><mrow>${o('(')}${frac(i('y'), n(10))}${o(')')}</mrow><mn>0.15</mn></msup>`)}
<div class="row">${profile}${ground}</div><figure><figcaption>図10　高さと風速（10mで5.5m/sの設定）。右は地面の近く。地面すれすれに落ちた凧が揚がりにくいのはこのため。</figcaption></figure>
<h3>突風は風に乗ってやってくる</h3><p>強い風のかたまりは、形を保ったまま風下へ流れます。手元に来た風は、数秒おくれて凧に届きます。</p>
${legend([[BLUE, '手元（高さ1.2m）'], [ORANGE, '凧のあたり（45m風下、高さ30m）']])}${fig(gusts, '図11　「ふつう」の空での2分間。手元の風が止むと、少しあとで凧の風も止む。')}
${point('<b>あそびのコツ</b>　手元の風が止んだら、凧の風が止むまで数秒あります。その間に糸を巻くと、凪のあいだも糸を張っておけます。')}
<h3>空に起きるできごと</h3><table class="words"><tr><td><b>凪</b></td><td>風がほとんど止まる。凧は木の葉のように降りてくる。</td></tr><tr><td><b>突風</b></td><td>数秒間、風が強まる。糸に急な力がかかる。</td></tr><tr><td><b>風向の急変</b></td><td>空全体の風が5秒ほどで向きを変える。「あらし」では真逆になることもある。</td></tr><tr><td><b>上昇・下降気流</b></td><td>幅30mほどの空気の柱が流れてくる。</td></tr><tr><td><b>つむじ風</b></td><td>中心は板のように一緒に回り、外側ほど弱い渦。近づくと凧が振り回される。</td></tr></table>`)}
${chapter('7', 'こまかい刻みで動かす', `<p>糸はとても軽く、強く引かれるとすばやく震えます。大きな時間刻みで計算すると、震えを追いきれずに暴れます。そこで1/120秒ごとに進め、その中をさらに5つに分けています。</p>
${fig(timeline, '図12　画面の1コマと計算の刻み。画面の速さが変わっても、計算の刻みは変わらない。')}
<p>刻みは画面の速さから切り離してあるので、性能の違う端末でも同じように飛びます。画面には、最後の2つの計算結果のあいだをなめらかにつないで描きます。</p>
<h3>暴れを防ぐ工夫</h3><ul><li><b>節の動きにくさに下限をつける。</b>糸を強く引いている間だけ、節を少し動かしにくくします。重さと風の抵抗は変えません。</li><li><b>空気抵抗を「後ろ向き」に解く。</b>軽い糸に強い風が当たっても、行き過ぎない解き方です。</li><li><b>張力をなめらかにする。</b>画面の数値と糸切れの判定には、約0.06秒でならした値を使います。一瞬の計算の跳ねで糸が切れないようにするためです。</li></ul>
${point(`<b>計算の重さ</b>　この資料を作ったPCでは、凧1つの1秒ぶんの計算が約${d.cost.toFixed(1)}ミリ秒で終わりました。スマホやVRゴーグルではこれより長くかかります。`)}`)}
${chapter('8', '飛ばした結果', `<p>5種類の凧は、同じ計算を使っています。違うのは形、重さ、糸目、尾だけです。</p>
<table><caption>表1　むらのない風で糸を60m出し、落ち着いた15秒間の平均。箱の凧は、この条件では7m/s以下で揚がらなかったため、8.5m/sの値。</caption><tr><th>凧</th><th>重さ<br>g</th><th>帆の面積<br>m²</th><th>尾<br>m</th><th>風速<br>m/s</th><th>高さ<br>m</th><th>見上げる<br>角度</th><th>風との<br>角度</th><th>張力<br>N</th><th>糸の強さ<br>N</th></tr>${rows}</table>

<div class="row" style="align-items:flex-start"><table><tr><th>風速<br>m/s</th><th>高さ<br>m</th><th>見上げる<br>角度</th><th>風との<br>角度</th><th>張力<br>N</th></tr>${winds}</table><div style="flex:.8"><p>表2は、ひし形の凧を風速だけ変えて飛ばした結果です。風が強いほど凧は寝て、力を逃がします。</p><p>高さは4m/sをこえるとほとんど変わらず、増えるのは張力でした。</p></div></div>
<h3>何もしないと落ちる</h3><p>「ふつう」の空で、32mまで糸を出したあと何もしなかった2分間の記録です。</p>
${fig(height + tension, '図13　灰色は糸がたるんでいる時間。凪で糸がゆるむと高さが落ち、風が戻るとまた揚がる。糸を巻いて張りを保てば、落ち方をゆるめられる。')}`)}
${chapter('9', '連凧・カメラ・糸のからみ', `<h3>連凧とカメラ</h3>${fig(train, '図14　同じ糸に付くものの扱い。')}
<p>いちばん上の凧は、これまで説明したとおり計算します。下の凧は「風に対して20度に落ち着いた凧」とみなし、その力を糸の節へ加えます。向きの変化は計算しません。カメラは300gのおもりです。</p>
<p>カメラの揺れは振り子として別に計算し、写真の傾きに使います。糸へは力を返しません。ピカベットは水平を保つ台なので、揺れの5%だけがカメラに伝わります。糸に直接付けると100%伝わります。</p>
<h3>糸のからみ</h3>${fig(tangle, '図15　2本の糸を、糸の向きから見たねじれの角度で数える。')}
<p>すり抜けた瞬間を見つけようとすると、速い動きで見逃します。そこで、2本の糸が互いに何度ねじれているかを続けて数えます。張った糸は半回転ねじれたところで必ず交わるので、見逃しません。どちらへ回ればほどけるかも、この角度から分かります。</p>
<p>交わったところでは、両方の糸をばねで中間へ引き寄せます。相手の糸に引かれて自分の凧が動き、糸も折れ曲がります。巻きつきは1回転半までにして、歩けば必ずほどけるようにしました。</p>`)}
${chapter('10', 'みんなで揚げる', `<p>凧の計算は、その凧を持っている人の端末だけで行います。ほかの人には、位置や糸の形を1秒に3〜10回送ります。通信がおくれても、自分の凧の手ごたえは変わりません。</p>
${fig(svg(640, 190, `<rect x="20" y="20" width="220" height="104" rx="10" fill="#eef5fd" stroke="${BLUE}"/>${t(130, 48, 'Aさんの端末', { anchor: 'middle', weight: 700 })}${t(130, 74, '自分の凧を計算する', { anchor: 'middle' })}${t(130, 96, 'Bさんの凧は受け取って描く', { anchor: 'middle' })}<rect x="400" y="20" width="220" height="104" rx="10" fill="#fdf0e8" stroke="${ORANGE}"/>${t(510, 48, 'Bさんの端末', { anchor: 'middle', weight: 700 })}${t(510, 74, '自分の凧を計算する', { anchor: 'middle' })}${t(510, 96, 'Aさんの凧は受け取って描く', { anchor: 'middle' })}${arrow(246, 56, 394, 56, 'b', 2.5)}${arrow(394, 92, 246, 92, 'o', 2.5)}${t(320, 48, '凧と糸の形', { anchor: 'middle' })}${t(320, 110, '凧と糸の形', { anchor: 'middle' })}${t(320, 160, '同じ時計 ＋ 同じ空の設定 ＝ 風は送らなくても同じになる', { anchor: 'middle', weight: 600 })}`), '図16　計算の分担。')}
<p>風は場所と時刻だけで決まるので、時計と設定をそろえれば、全員に同じ突風が同じ瞬間に来ます。</p>
<p>置いてあるリールをほかの人が持つと、凧の位置・速さ・糸の形を引き継ぎ、そこから先はその人の端末が計算します。糸がからんだときは、それぞれが自分の糸の側だけを計算します。</p>`)}
${chapter('11', '確かめたことと、簡単にしたこと', `<h3>自動テストで確かめていること</h3><ul><li>風がなければ、空気の計算が凧を加速させない</li><li>弱い風から強い風まで、揚がりつづける</li><li>糸の長さと張力のつじつまが合い、たるんだ糸が押さない</li><li>画面の速さを変えても、同じ結果になる</li><li>「のんびり」は放っておいても落ちず、「ふつう」以上は落ちる</li></ul>
<h3>本物と違うところ</h3><table class="words"><tr><td><b>帆はたわまない</b></td><td>形の決まった板として計算。布のふくらみは、裏から受けたときに力を55%にすることで表す。</td></tr><tr><td><b>空気の流れは解かない</b></td><td>風が帆をどう回り込むかは計算せず、角度と力の関係を式で与える。</td></tr><tr><td><b>凧どうしは影響しない</b></td><td>上の凧が下の凧の風をさえぎる効果や、凧どうしの衝突はない。</td></tr><tr><td><b>糸は摩擦で切れない</b></td><td>からんだ糸がこすれて切れる「けんか凧」にはならない。</td></tr><tr><td><b>数値は仮の値</b></td><td>重さや係数は、一般的な大きさの凧から決めた。実物の凧を測って合わせてはいない。</td></tr></table>
${point('飛び方の傾向は、本物の凧で知られていることと合うように作っています。ただし、実物の高さや張力を予測する道具としては使えません。')}
<h3>おもな定数</h3><table><tr><th>名前</th><th>値</th><th style="text-align:left">名前</th><th>値</th></tr><tr><td>空気の密度</td><td>1.225 kg/m³</td><td style="text-align:left">糸の区間</td><td>24</td></tr><tr><td>重力</td><td>9.81 m/s²</td><td style="text-align:left">糸の重さ</td><td>0.7 g/m</td></tr><tr><td>計算の刻み</td><td>1/120秒 × 5分割</td><td style="text-align:left">糸の直径</td><td>0.8 mm</td></tr><tr><td>高さによる風の増え方</td><td>0.15乗</td><td style="text-align:left">糸の抵抗係数</td><td>1.1</td></tr><tr><td>突風が流れる速さ</td><td>5.5 m/s</td><td style="text-align:left">糸の伸びにくさ EA</td><td>1800 N</td></tr></table>
<p>ソースコードは <code>packages/kpe/src</code>、くわしい設計メモは <code>docs/PHYSICS.md</code>、参考にした研究は <code>docs/RESEARCH.md</code> にあります。</p>`)}</html>`

const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH })
const page = await browser.newPage()
await page.setContent(html, { waitUntil: 'load' })
await page.evaluate('document.fonts.ready')
await page.pdf({ path: to, format: 'A4', printBackground: true, preferCSSPageSize: true, displayHeaderFooter: true, headerTemplate: '<span></span>', footerTemplate: '<div style="font-size:8px;color:#888;width:100%;text-align:center"><span class="pageNumber"></span> / <span class="totalPages"></span></div>', tagged: true, outline: true })
await browser.close()
