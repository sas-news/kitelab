/**
 * What makes one come back: deeds and what they open, painting, and kite fighting.
 *   tsx tests/e2e/again.ts [paint|finger|deeds|duel]
 */
import { check, easy, launch, open, out, push, sim } from './common'

const part = process.argv[2] ?? 'paint'
const browser = await launch(), context = await browser.newContext({ viewport: { width: 640, height: 360 } })
await context.addInitScript(`window.addEventListener('mousemove', (e) => {
  if (document.pointerLockElement && e.movementX === -320 && e.movementY === -180) e.stopImmediatePropagation()
}, true)`)
type Player = Awaited<ReturnType<typeof open>>
const get = <T>(p: Player, code: string) => p.page.evaluate(`(() => { const r = window.kitelab, s = r.session; return ${code} })()`) as Promise<T>
const until = (p: Player, code: string, seconds = 20) => p.page.waitForFunction(`(() => { const r = window.kitelab, s = r.session; return ${code} })()`, undefined, { timeout: seconds * 1000 }).then(() => true, () => false)
const kept = (p: Player) => p.page.evaluate(`(JSON.parse(localStorage.getItem('kitelab-dev-storage') ?? '{}'))['own.save'] ?? null`) as Promise<{ done: string[]; arts: (string | null)[]; height: number } | null>
const words = (p: Player) => get<string>(p, `(() => { let t = r.root, l = ''; while (t.parent) t = t.parent; t.traverse((o) => { if (typeof o.text === 'string') l += o.text + '|' }); return l })()`)
const has = (p: Player, text: string, seconds = 15) => p.page.waitForFunction(`(() => { let t = window.kitelab.root, hit = false; while (t.parent) t = t.parent; t.traverse((o) => { hit ||= typeof o.text === 'string' && o.text.includes('${text}') }); return hit })()`, undefined, { timeout: seconds * 1000 }).then(() => true, () => false)

if (part === 'paint') {
  const one = await open(context, '?login'), { page } = one
  await page.mouse.click(320, 180)
  await page.waitForFunction('document.pointerLockElement', undefined, { timeout: 5000 })
  const turn = (dx: number, dy: number) => page.evaluate(`document.dispatchEvent(new MouseEvent('mousemove', { movementX: ${dx}, movementY: ${dy}, bubbles: true }))`)
  const canvas = `(() => { let t = r.root, hit; while (t.parent) t = t.parent; t.traverse((o) => { if (o.userData.id === 'kitelab-paint-canvas') hit = o }); return hit })()`
  const face = async (dx = 0) => { for (let j = 0; j < 40; j += 1) {
    const a = await get<{ x: number; y: number; behind: boolean }>(one, `(() => { const cam = r.root.__r3f.root.getState().camera, w = ${canvas}.localToWorld(r.tip.clone().set(${dx}, 0, 0))
      const behind = w.clone().applyMatrix4(cam.matrixWorldInverse).z > 0; w.project(cam); return { x: w.x, y: w.y, behind } })()`)
    if (!a.behind && Math.hypot(a.x, a.y) < 0.02) return
    const ease = j < 8 ? 1 : 0.5
    await turn(a.behind ? 300 : Math.round(Math.max(-1.5, Math.min(1.5, a.x)) * 180 * ease), a.behind ? 0 : Math.round(-Math.max(-1.5, Math.min(1.5, a.y)) * 110 * ease))
    await page.waitForTimeout(120)
  } }
  await face()
  // In short steps: at a few frames a second one soon walks right past.
  const near = () => get<number>(one, `(() => { const a = ${canvas}.getWorldPosition(r.tip.clone()); return Math.hypot(a.x - r.eye.x, a.z - r.eye.z) })()`)
  for (let i = 0; i < 40 && await near() > 2.6; i += 1) { await page.keyboard.down('w'); await page.waitForTimeout(await near() > 5 ? 500 : 120); await page.keyboard.up('w'); await page.waitForTimeout(150); await face() }
  const there = await near() <= 2.6
  await page.waitForTimeout(500)
  check('one can walk up to the easel', there)
  await push(page, 'kitelab-paint-blank')
  const place = await get<number[]>(one, `${canvas}.getWorldPosition(r.tip.clone()).toArray()`)
  const mode = () => has(one, '板の外を押しても', 5), look = () => get<number[]>(one, `r.root.__r3f.root.getState().camera.getWorldQuaternion(r.active.turn.clone()).toArray()`)
  const move = async (dx: number, dy: number, steps = 10) => { for (let i = 0; i < steps; i += 1) { await turn(dx / steps, dy / steps); await page.waitForTimeout(60) } }
  // The platform tells of a press only when the button is up again: a stroke has to begin before that.
  await get(one, `(${canvas}.userData.onInteract = () => {}, 0)`)
  await page.mouse.down()
  check('at a press on the picture the mouse has the brush', await mode())
  await page.waitForTimeout(400)
  const before = await look()
  const seen = await get<number[]>(one, `(() => { const f = ${canvas}, c = r.root.__r3f.root.getState().camera, a = f.localToWorld(r.tip.clone().set(-0.5, -0.5, 0)).project(c), b = f.localToWorld(r.tip.clone().set(0.5, 0.5, 0)).project(c), d = f.localToWorld(r.tip.clone().set(0.5, -0.5, 0)).project(c); return [(b.y - a.y) / 2, Math.abs(d.y - a.y)] })()`)
  check('the board comes up large and square before the eyes', seen[0]! > 0.6 && seen[1]! < 0.01, seen)
  await move(-40, 20)
  await page.mouse.up()
  await page.waitForTimeout(300)
  check('and the view stands still', (await look()).every((v, i) => Math.abs(v - before[i]!) < 1e-4))
  // To a colour on the same board, and back to draw with it.
  const go = async (id: string, dx = 0) => { for (let i = 0; i < 60; i += 1) {
    const [x, y] = await one.page.evaluate(`import(performance.getEntriesByType('resource').map((e) => e.name).find((n) => n.includes('/src/platform/mouse.ts'))).then(({ freeMouse: m }) => {
      let t = kitelab.root, hit; while (t.parent) t = t.parent; t.traverse((o) => { if (o.userData.id === '${id}') hit = o })
      const w = hit.localToWorld(kitelab.tip.clone().set(${dx}, 0, 0)).project(kitelab.root.__r3f.root.getState().camera); return [w.x - m.at.x, w.y - m.at.y] })`) as [number, number]
    if (Math.hypot(x, y) < 0.03) return
    await turn(Math.round(Math.max(-0.12, Math.min(0.12, x)) * 320), Math.round(-Math.max(-0.12, Math.min(0.12, y)) * 180)); await page.waitForTimeout(70)
  } }
  await go('kitelab-paint-ink1')
  await page.mouse.down(); await page.mouse.up(); await page.waitForTimeout(400)
  await go('kitelab-paint-canvas', -0.3)
  await page.mouse.down(); await page.waitForTimeout(200)
  await go('kitelab-paint-canvas', 0.3)
  await page.mouse.up()
  await go('kitelab-paint-canvas', -0.45)
  await page.waitForTimeout(500)
  const drift = await one.page.evaluate(`import(performance.getEntriesByType('resource').map((e) => e.name).find((n) => n.includes('/src/platform/mouse.ts'))).then(({ freeMouse: m }) => {
    let t = kitelab.root, dot; while (t.parent) t = t.parent; t.traverse((o) => { if (o.renderOrder === 11) dot = o }); const w = dot.getWorldPosition(kitelab.tip.clone()).project(kitelab.root.__r3f.root.getState().camera); return Math.hypot(w.x - m.at.x, w.y - m.at.y) })`) as number
  check('the pointer is drawn just where it paints', drift < 0.004, drift)
  await page.screenshot({ path: `${out}/again-mouse.png` })
  for (let i = 0; i < 30 && !(await kept(one))?.arts[0]?.includes('1'); i += 1) await page.waitForTimeout(500)
  const dark = [...((await kept(one))?.arts[0] ?? '')].filter((c) => c === '1').length
  check('a stroke goes along with the mouse, in the colour taken with it, and is kept', dark >= 12, dark)
  await go('kitelab-paint-close')
  await page.mouse.down(); await page.mouse.up()
  const back = await has(one, '絵を押すと、大きく', 10)
  await page.waitForTimeout(600)
  check('closed it stands in its place, and the view turns again', back && await has(one, '絵を押すと、大きく', 1) && (await get<number[]>(one, `${canvas}.getWorldPosition(r.tip.clone()).toArray()`)).every((v, i) => Math.abs(v - place[i]!) < 0.001), [back, await has(one, '絵を押すと、大きく', 1), await get(one, `[${canvas}.getWorldPosition(r.tip.clone()).toArray(), r.eye.toArray()]`)])
  await turn(60, 0); await page.waitForTimeout(300)
  check('with the mouse', (await look()).some((v, i) => Math.abs(v - before[i]!) > 0.01))
  await page.screenshot({ path: `${out}/again-paint.png` })
  await push(page, 'kitelab-paint-apply')
  check('it is on the kite', await until(one, 'r.design.paint !== 0'))
  await get(one, 's.launch()')
  await sim(page, 5)
  await page.screenshot({ path: `${out}/again-painted.png` })
  const other = await open(context, '?peer'), third = await open(context, '?peer')
  await push(other.page, 'kitelab-paint-ink7'); await push(other.page, 'kitelab-paint-blank'); await push(other.page, 'kitelab-paint-apply')
  const mark = await get<number>(other, 'r.design.paint')
  check('others are told of a picture', await until(third, `[...r.peers.values()][0]?.design.paint === ${mark}`))
  const known = async () => third.page.evaluate(`import(performance.getEntriesByType('resource').map((e) => e.name).find((n) => n.includes('/src/art.ts'))).then((m) => m.artOf(${mark}) !== undefined)`)
  let came = false
  for (let i = 0; i < 30 && !came; i += 1) { came = await known() as boolean; await third.page.waitForTimeout(500) }
  check('and get it', came)
  check('no errors', one.errors.length + other.errors.length + third.errors.length === 0, [...one.errors, ...other.errors, ...third.errors].slice(0, 5))
} else if (part === 'finger') {
  const phone = await browser.newContext({ viewport: { width: 390, height: 760 }, hasTouch: true, isMobile: true })
  const one = await open(phone, '?login'), { page } = one, cdp = await phone.newCDPSession(page)
  const spot = (id: string, dx = 0, dy = 0) => get<{ x: number; y: number }>(one, `(() => { let t = r.root, hit; while (t.parent) t = t.parent; t.traverse((o) => { if (o.userData.id === '${id}') hit = o }); const st = r.root.__r3f.root.getState(), b = st.gl.domElement.getBoundingClientRect(), w = hit.localToWorld(r.tip.clone().set(${dx}, ${dy}, 0)).project(st.camera); return { x: b.left + (w.x + 1) / 2 * b.width, y: b.top + (1 - w.y) / 2 * b.height } })()`)
  const touch = (type: string, at?: { x: number; y: number }) => cdp.send('Input.dispatchTouchEvent', { type: type as 'touchStart', touchPoints: at ? [at] : [] })
  const tap = async (id: string) => { const at = await spot(id); const down = touch('touchStart', at); await new Promise((done) => { setTimeout(done, 40) }); await Promise.all([down, touch('touchEnd')]); await page.waitForTimeout(700) }
  // Up to the easel, with the eyes kept on it.
  await get(one, `(() => { let t = r.root, c; while (t.parent) t = t.parent; t.traverse((o) => { if (o.userData.id === 'kitelab-paint-canvas') c = o }); const to = c.getWorldPosition(r.tip.clone()), cam = r.root.__r3f.root.getState().camera
    window.hold = setInterval(() => { if (!window.free) cam.lookAt(to) }, 5); window.away = () => Math.hypot(to.x - r.eye.x, to.z - r.eye.z); return 0 })()`)
  await page.waitForTimeout(300)
  const away = () => page.evaluate('window.away()') as Promise<number>
  for (let i = 0; i < 60 && await away() > 2.4; i += 1) { await page.keyboard.down('w'); await page.waitForTimeout(await away() > 5 ? 400 : 100); await page.keyboard.up('w'); await page.waitForTimeout(100) }
  for (let i = 0; i < 20 && await away() < 1.5; i += 1) { await page.keyboard.down('s'); await page.waitForTimeout(60); await page.keyboard.up('s'); await page.waitForTimeout(200) }
  check('one can walk up to the easel', await away() <= 3.2, await away())
  await page.waitForTimeout(500)
  const look = () => get<number[]>(one, `r.root.__r3f.root.getState().camera.quaternion.toArray()`)
  check('a phone is told to tap', await has(one, '板をタップすると'))
  await tap('kitelab-paint-canvas')
  await get(one, '(window.free = true, 0)')
  check('a tap brings the picture up as wide as the screen', await (async () => { const a = await spot('kitelab-paint-canvas', -0.5), b = await spot('kitelab-paint-canvas', 0.5); return b.x - a.x > 280 && Math.abs(a.y - b.y) < 2 })(), [await spot('kitelab-paint-canvas', -0.5), await spot('kitelab-paint-canvas', 0.5)])
  await tap('kitelab-paint-blank'); await tap('kitelab-paint-ink3'); await tap('kitelab-paint-shade2')
  await page.screenshot({ path: `${out}/again-finger-0.png` })
  const before = await look(), from = await spot('kitelab-paint-canvas', -0.3, 0.1), to = await spot('kitelab-paint-canvas', 0.3, 0.1)
  await touch('touchStart', from); await page.waitForTimeout(150)
  for (let i = 1; i <= 12; i += 1) { await touch('touchMove', { x: from.x + (to.x - from.x) * i / 12, y: from.y }); await page.waitForTimeout(60) }
  await touch('touchEnd'); await page.waitForTimeout(500)
  for (let i = 0; i < 30 && !(await kept(one))?.arts[0]?.includes('z'); i += 1) await page.waitForTimeout(500)
  const art = (await kept(one))?.arts[0] ?? '', row = [...art].findIndex((c) => c === 'z'), dark = [...art].filter((c) => c === 'z').length
  check('a finger drawn over it leaves a line, in the colour tapped', dark >= 12 && dark <= 24, [dark, row])
  check('where the finger went', Math.floor(row / 24) === 14, Math.floor(row / 24))
  check('and the view does not turn', (await look()).every((v, i) => Math.abs(v - before[i]!) < 1e-4))
  await page.screenshot({ path: `${out}/again-finger.png` })
  await tap('kitelab-paint-apply')
  check('it is on the kite', await until(one, 'r.design.paint !== 0'))
  await tap('kitelab-paint-close')
  check('closed, all is as before', await has(one, '板をタップすると'))
  await touch('touchStart', { x: 200, y: 300 }); await touch('touchMove', { x: 260, y: 300 }); await touch('touchEnd'); await page.waitForTimeout(300)
  check('and a finger looks round again', (await look()).some((v, i) => Math.abs(v - before[i]!) > 0.01))
  check('no errors', one.errors.length === 0, one.errors.slice(0, 5))
} else if (part === 'deeds') {
  const one = await open(context, '?login')
  check('nothing is done at first, and what is closed says how it opens', /0 \/ 18/.test(await words(one)) && /「連なる」を達成/.test(await words(one)))
  for (let i = 0; i < 12; i += 1) await push(one.page, 'kitelab-kite-shape')
  check('what there is to be won is not told', (await words(one)).includes('？？？') && !/金の凧|文字入りの凧/.test(await words(one)))
  check('the great kites are not offered yet', !/大凧は1つだけ|龍は1つだけ/.test(await words(one)))
  for (let i = 0; i < 5 && await get(one, 'r.sky') !== 'calm'; i += 1) { await push(one.page, 'kitelab-sky'); await one.page.waitForTimeout(150) }
  await easy(one.page)
  // Nothing counts on a line that never snaps.
  await get(one, '(r.unbreakable = false, 0)')
  // Nobody has to look on while it climbs: it is lifted there.
  await get(one, '(s.launch(), 0)')
  await until(one, "s.phase === 'flying'", 30)
  await sim(one.page, 3)
  await get(one, '(s.airTime = 200, 0)')
  check('and it is said what has been done, and what for', await has(one, 'できた！「ひと休み」3分落とさずに揚げる　ごほうび：大凧', 20), await get(one, 'r.news'))
  check('with a sound', await get(one, 'r.cheers') === 1)
  check('up long enough is a deed', await has(one, '1 / 18', 20), (await words(one)).slice(0, 200))
  for (let i = 0; i < 40 && !(await kept(one))?.done.includes('long'); i += 1) await one.page.waitForTimeout(500)
  check('which is kept', (await kept(one))?.done.includes('long') === true, await kept(one))
  await one.page.screenshot({ path: `${out}/again-deeds.png` })
  await one.page.close()
  const later = await open(context, '?login')
  check('and there the next time', await has(later, '1 / 18'))
  const single = async () => { for (let i = 0; i < 8; i += 1) { await push(later.page, 'kitelab-kite-shape'); await later.page.waitForTimeout(250); if (/大凧は1つだけ/.test(await words(later))) return true } return false }
  check('with what it has opened', await single())
  // The usual line would not stand it.
  await push(later.page, 'kitelab-kite-line'); await later.page.waitForTimeout(250)
  await push(later.page, 'kitelab-kite-apply')
  await until(later, "r.design.shape === 'giant'")
  await get(later, '(s.launch(), 0)')
  check('the big kite flies', await until(later, "s.phase === 'flying' && s.height > 8", 60), await get(later, '[s.phase, s.height]'))
  // Somebody else's lettered kite, in the hands of one who cannot write yet.
  await get(later, "(r.active.design = { ...r.active.design, word: '福' }, r.refresh(), 0)"); await later.page.waitForTimeout(300)
  await get(later, '(() => { const f = r.active; f.tag = f.tag + 1; r.refresh(); return 0 })()'); await later.page.waitForTimeout(900)
  await push(later.page, 'kitelab-kite-unword'); await later.page.waitForTimeout(250); await push(later.page, 'kitelab-kite-apply')
  check('letters one cannot write can still be taken off', await until(later, "r.design.word === ''"), await get(later, 'r.design'))
  const guest = await open(context)
  check('a guest is told what is missing', await has(guest, 'ログインすると、次に来たときも'))
  check('no errors', one.errors.length + later.errors.length + guest.errors.length === 0, [...one.errors, ...later.errors, ...guest.errors].slice(0, 5))
} else {
  const [one, two] = await Promise.all([open(context, '?peer&login'), open(context, '?peer')])
  await push(one.page, 'kitelab-sky')
  for (let i = 0; i < 5 && await get(one, 'r.sky') !== 'calm'; i += 1) { await push(one.page, 'kitelab-sky'); await one.page.waitForTimeout(200) }
  await easy(one.page)
  // Nothing counts on a line that never snaps.
  await get(one, '(r.unbreakable = false, 0)')
  for (const p of [one, two]) { await get(p, '(r.active.used = true, s.launch(), 0)'); await until(p, "s.phase === 'flying'", 30) }
  // Two kites do not cross by themselves in a test: here they are said to.
  const cross = (p: Player) => get(p, `(() => { const [t] = r.tangles.values(); if (!t) return false; Object.defineProperty(t, 'tangled', { get: () => true }); return true })()`)
  for (const p of [one, two]) for (let i = 0; i < 40 && !await cross(p); i += 1) await p.page.waitForTimeout(250)
  await get(one, '(r.cuts = 4, 0)')
  check('lines that are caught wear', await until(two, 'r.active.wear > 0.01'), await get(two, '[r.active.wear, r.tangles.size, [...r.peers.values()].map((p) => p.catches)]'))
  await get(two, '(r.active.wear = 0.98, 0)')
  check('until one is cut', await until(two, "s.phase === 'lost' || s.sim.cut", 30))
  check('and whoever did it is told', await until(one, 'r.cuts === 5'), await get(one, 'r.news'))
  check('with the deed, and the hidden one of the fifth', await has(one, '1 / 18') && await has(one, 'けんか凧の名人'), await kept(one))
  await one.page.screenshot({ path: `${out}/again-duel.png` })
  check('no errors', one.errors.length + two.errors.length === 0, [...one.errors, ...two.errors].slice(0, 5))
}
await browser.close()
