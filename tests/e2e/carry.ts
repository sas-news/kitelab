/**
 * On a PC, without the reel in hand: walk to the waiting kite, take it with G and let it fly;
 * take the line itself and haul it in. The two can run side by side.
 *   tsx tests/e2e/carry.ts [kite|line|mend]
 */
import { check, easy, launch, open, out, push, sim } from './common'

const part = process.argv[2]
const browser = await launch()
const context = await browser.newContext({ viewport: { width: 640, height: 360 } })
// Headless pointer lock reports one jump of the whole cursor position; see play.ts.
await context.addInitScript(`window.addEventListener('mousemove', (e) => {
  if (document.pointerLockElement && e.movementX === -320 && e.movementY === -180) e.stopImmediatePropagation()
}, true)`)
const { page, errors } = await open(context)
const get = <T>(code: string) => page.evaluate(`(() => { const r = window.kitelab, s = r.session; return ${code} })()`) as Promise<T>
const start = async () => {
  await page.mouse.click(320, 180)
  await page.waitForFunction('document.pointerLockElement', undefined, { timeout: 5000 })
  await page.waitForTimeout(500)
  // Only now: on this sky the click above would have launched the kite.
  for (let i = 0; i < 5 && await get('r.sky') !== 'calm'; i += 1) { await push(page, 'kitelab-sky'); await page.waitForTimeout(200) }
  await easy(page)
}
await start()

/** Where the kite is on the screen (−1…1, up positive) and how far. */
const aim = () => get<{ x: number; y: number; away: number }>(`(() => {
  const cam = r.root.__r3f.root.getState().camera, p = r.render.position
  const w = r.root.localToWorld(r.tip.clone().set(p.x, p.y, p.z)), away = w.distanceTo(cam.getWorldPosition(r.tip.clone()))
  w.project(cam); return { x: w.x, y: w.y, away } })()`)
const turn = (dx: number, dy: number) => page.evaluate(`document.dispatchEvent(new MouseEvent('mousemove', { movementX: ${dx}, movementY: ${dy}, bubbles: true }))`)
if (part === 'mend') {
  // Should the reckoning of a line ever fail with the reel in hand, nothing of it may stay behind.
  for (let i = 0; i < 8 && !(await get('r.held')); i += 1) {
    const at = await get<{ x: number; y: number }>('(() => { const cam = r.root.__r3f.root.getState().camera, w = r.root.localToWorld(r.tip.clone()).project(cam); return { x: w.x, y: w.y } })()')
    await turn(Math.round(at.x * 180), Math.round(-at.y * 110)); await page.waitForTimeout(250); await page.keyboard.press('g'); await page.waitForTimeout(500)
  }
  check('the reel is taken', await get('r.held'))
  const sound = `[...r.tip.toArray(), ...r.hudPose.quaternion.toArray(), ...r.render.nodes, r.render.position.x, ...r.reel.matrixWorld.elements].every(Number.isFinite)`
  for (const phase of ['returning', 'ready', 'flying']) {
    await get(`(s.phase === '${phase}' || ${phase === 'returning' ? 's.beginReturn()' : phase === 'flying' ? 's.letGo()' : '0'}, s.sim.p.fill(NaN, 3), 0)`)
    await sim(page, 1.5)
    check(`it is mended while ${phase}`, await get(sound), await get('[r.tip.toArray(), r.render.position.x, s.phase]'))
  }
  await page.keyboard.press('g'); await page.waitForTimeout(800)
  check('and the reel stays where it is let go', await get(`!r.held && ${sound}`))
} else if (part !== 'line') {
  // Around the reel, then on toward the kite.
  // (wide of the boards, which would stop us)
  const aside = () => get<number>('r.root.__r3f.root.getState().camera.getWorldPosition(r.tip.clone()).x')
  await page.keyboard.down('d')
  for (let i = 0; i < 100 && await aside() < 3.6; i += 1) await page.waitForTimeout(50)
  await page.keyboard.up('d')
  await page.keyboard.down('w')
  for (let i = 0; i < 200; i += 1) {
    const a = await aim()
    if (a.away < 5) break
    await turn(Math.round(Math.max(-1, Math.min(1, a.x)) * 120), 0)
    await page.waitForTimeout(60)
  }
  await page.keyboard.up('w')
  console.log('     walked up to', await aim())
  for (let i = 0; i < 8 && !(await get('r.carrying')); i += 1) {
    for (let j = 0; j < 4; j += 1) { const a = await aim(); await turn(Math.round(a.x * 180), Math.round(-a.y * 110)); await page.waitForTimeout(120) }
    await page.keyboard.press('g')
    await page.waitForTimeout(400)
  }
  check('G takes the kite', await get('r.carrying && s.phase === "carried" && !r.held'), [await get('[r.carrying, s.phase, r.held]'), await aim()])
  await sim(page, 0.6)
  const held = await aim()
  check('it is held at arm’s length, in view and off the middle', held.away < 2 && held.x > 0.2 && held.x < 1.1, held)
  await page.screenshot({ path: `${out}/carry-1-held.png` }).catch(() => undefined)
  await page.keyboard.press('g')
  await sim(page, 5)
  check('let go, it flies', await get('s.phase === "flying" && s.height > 3'), await get('[s.phase, s.height]'))
}

if (part !== 'kite' && part !== 'mend') {
  // By now one stands where the kite was, too far from the reel to reach its line: back to where one came in.
  if (part !== 'line') {
    await page.reload()
    await page.waitForFunction('window.kitelab && window.kitelab.reel', undefined, { timeout: 60_000 })
    await page.waitForTimeout(2000)
    await start()
  }
  await get('s.launch()')
  await page.waitForFunction('window.kitelab.session.height > 9 && window.kitelab.session.lineOut > 31', undefined, { timeout: 60_000 })
  await page.evaluate('window.kitelab.session.letOut(false)')
  const point = (at: string) => get<{ x: number; y: number; behind: boolean }>(`(() => {
    const cam = r.root.__r3f.root.getState().camera, w = r.root.localToWorld(${at})
    const behind = w.clone().applyMatrix4(cam.matrixWorldInverse).z > 0; w.project(cam); return { x: w.x, y: w.y, behind } })()`)
  const face = async (at: string) => {
    for (let j = 0; j < 14; j += 1) {
      const a = await point(at)
      if (!a.behind && Math.hypot(a.x, a.y) < 0.02) break
      await turn(a.behind ? 300 : Math.round(Math.max(-1.5, Math.min(1.5, a.x)) * 180), a.behind ? 0 : Math.round(-Math.max(-1.5, Math.min(1.5, a.y)) * 110))
      await page.waitForTimeout(120)
    }
  }
  const LINE = `(() => { const n = r.render.nodes, a = r.tip.clone(); let left = 1.5
    for (let i = 3; i < n.length; i += 3) { const b = r.tip.clone().set(n[i], n[i + 1], n[i + 2]), l = a.distanceTo(b); if (l >= left) return a.lerp(b, left / l); left -= l; a.copy(b) } return a })()`
  for (let i = 0; i < 6 && !(await get('r.lineHold !== null')); i += 1) {
    await face(LINE)
    await page.keyboard.press('g')
    await page.waitForTimeout(500)
  }
  check('G takes the line of the standing reel', await get('r.lineHold !== null && s.pinching && !r.held'), [await get('[r.lineHold, s.pinching, r.held, r.carrying]')])
  const length = await get<number>('r.flying')
  await page.mouse.down()
  await sim(page, 1.6)
  await page.mouse.up()
  check('holding the click hauls it in', length - await get<number>('r.flying') > 0.7, [length, await get('r.flying')])
  await page.screenshot({ path: `${out}/carry-2-line.png` }).catch(() => undefined)
  await page.keyboard.press('g')
  await page.waitForTimeout(500)
  check('and G lets it go', await get('r.lineHold === null && !s.pinching && s.phase === "flying"'), await get('[r.lineHold, s.phase]'))
}
check('no errors', errors.length === 0, errors.slice(0, 5))
await browser.close()
