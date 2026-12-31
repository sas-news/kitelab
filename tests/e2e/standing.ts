/**
 * A reel that nobody holds, worked by its button: a click gives line and stops by turns, held it winds in by itself.
 *   tsx tests/e2e/standing.ts [desktop|mobile|vr]
 */
import { check, easy, launch, open, out, sim, wearHeadset } from './common'

const device = process.argv[2] ?? 'desktop'
const browser = await launch()
const context = await browser.newContext(device === 'mobile' ? { viewport: { width: 390, height: 760 }, hasTouch: true, isMobile: true } : { viewport: { width: 800, height: 460 } })
if (device === 'vr') await wearHeadset(context)
// Headless Chromium reports the cursor's whole position as one movement on pointer lock.
else await context.addInitScript(`window.addEventListener('mousemove', (e) => { if (document.pointerLockElement && e.movementX === -400) e.stopImmediatePropagation() }, true)`)
const { page, errors } = await open(context)
const get = <T>(code: string) => page.evaluate(`(() => { const r = window.kitelab, s = r.session; return ${code} })()`) as Promise<T>
const until = (code: string) => page.waitForFunction(`(() => { const r = window.kitelab, s = r.session; return ${code} })()`, undefined, { timeout: 8000 }).then(() => true, () => false)

let down: () => Promise<unknown>, up: () => Promise<unknown>
if (device === 'desktop') {
  await page.mouse.click(400, 230)
  await page.waitForFunction('document.pointerLockElement', undefined, { timeout: 5000 })
  down = () => page.mouse.down()
  up = () => page.mouse.up()
} else if (device === 'mobile') {
  const button = (type: string) => page.getByRole('button', { name: 'インタラクト' }).dispatchEvent(type, { pointerId: 5, pointerType: 'touch', isPrimary: true, bubbles: true })
  down = () => button('pointerdown')
  up = () => button('pointerup')
} else {
  await page.getByRole('button', { name: /VR/ }).click()
  await page.waitForFunction('window.kitelab.inVR', undefined, { timeout: 30_000 })
  await sim(page, 1.5)
  // DevEnvironment's beam goes straight ahead from this hand: level with the reel it meets it.
  await page.evaluate('window.headset.controllers.right.position.set(0, 1.1, -0.3)')
  const trigger = (v: number) => page.evaluate(`window.headset.controllers.right.updateButtonValue('trigger', ${v})`)
  down = () => trigger(1)
  up = () => trigger(0)
}
await easy(page)
await get('(r.goal.turbulence = 0, r.goal.calm = 0, r.goal.squall = 0, s.launch())')
check('the kite goes up from a reel left standing', await page.waitForFunction('window.kitelab.session.height > 6 && window.kitelab.session.reel === "hold"', undefined, { timeout: 60_000 }).then(() => true, () => false), await get('[s.phase, s.reel, s.height]'))
await page.waitForTimeout(500)
/** A click in one go: at a few frames a second two round trips would be a long press. */
const click = async () => {
  // Controllers are polled once a frame: let the pull be seen, and end it from within the page at once.
  if (device === 'vr') await page.evaluate(`(async () => {
    const pull = (v) => window.headset.controllers.right.updateButtonValue('trigger', v), end = performance.now() + 5000
    pull(1); while (window.kitelab.hands.right.trigger < 0.5 && performance.now() < end) await new Promise((ok) => setTimeout(ok, 4)); pull(0)
  })()`)
  else await Promise.all([down(), up()])
  await page.waitForTimeout(500)
}

await click()
check('a click gives line', await until('s.reel === "out"') && !(await get('r.held')), await get('s.reel'))
await click()
check('another stops it', await until('s.reel === "hold"'), await get('s.reel'))
await down()
check('held, it winds in', await until('s.reel === "in"'), await get('s.reel'))
await up()
const line = await get<number>('r.out')
await sim(page, 1.5)
check('and goes on by itself', await get('s.reel') === 'in' && await get<number>('r.out') < line - 1, [line, await get('r.out')])
await page.screenshot({ path: `${out}/standing-${device}.png` }).catch(() => undefined)
await click()
check('until it is clicked', await until('s.reel === "hold"'), await get('s.reel'))
await click()
check('and then it gives line again', await until('s.reel === "out"'), await get('s.reel'))
check('no errors', errors.length === 0, errors.slice(0, 5))
await browser.close()
