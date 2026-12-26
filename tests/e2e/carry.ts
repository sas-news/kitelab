/** On a PC: walk to the waiting kite, take it with G, let it go and see it fly. `tsx tests/e2e/carry.ts` */
import { check, launch, open, out, sim } from './common'

const browser = await launch()
const context = await browser.newContext({ viewport: { width: 640, height: 360 } })
// Headless pointer lock reports one jump of the whole cursor position; see play.ts.
await context.addInitScript(`window.addEventListener('mousemove', (e) => {
  if (document.pointerLockElement && e.movementX === -320 && e.movementY === -180) e.stopImmediatePropagation()
}, true)`)
const { page, errors } = await open(context)
const get = <T>(code: string) => page.evaluate(`(() => { const r = window.kitelab, s = r.session; return ${code} })()`) as Promise<T>
await page.mouse.click(320, 180)
await page.waitForFunction('document.pointerLockElement', undefined, { timeout: 5000 })
await page.waitForTimeout(500)

/** Where the kite is on the screen (−1…1, up positive) and how far. */
const aim = () => get<{ x: number; y: number; away: number }>(`(() => {
  const cam = r.root.__r3f.root.getState().camera, p = r.render.position
  const w = r.root.localToWorld(r.tip.clone().set(p.x, p.y, p.z)), away = w.distanceTo(cam.getWorldPosition(r.tip.clone()))
  w.project(cam); return { x: w.x, y: w.y, away } })()`)
const turn = (dx: number, dy: number) => page.evaluate(`document.dispatchEvent(new MouseEvent('mousemove', { movementX: ${dx}, movementY: ${dy}, bubbles: true }))`)
// Around the pole, then on toward the kite.
await page.keyboard.down('d'); await sim(page, 0.5); await page.keyboard.up('d')
await page.keyboard.down('w')
for (let i = 0; i < 100 && (await aim()).away > 5; i += 1) await page.waitForTimeout(150)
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
check('no errors', errors.length === 0, errors.slice(0, 5))
await browser.close()
