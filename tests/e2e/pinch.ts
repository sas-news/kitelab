/**
 * Two fingers on a phone zoom what is in the hand, and do not turn the view.
 *   tsx tests/e2e/pinch.ts
 */
import { check, launch, open, sim } from './common'

const browser = await launch()
const phone = await browser.newContext({ viewport: { width: 390, height: 760 }, hasTouch: true, isMobile: true })
const { page, errors } = await open(phone), cdp = await phone.newCDPSession(page)
const get = <T>(code: string) => page.evaluate(`(() => { const r = window.kitelab, s = r.session; return ${code} })()`) as Promise<T>
const look = () => get<number[]>('r.root.__r3f.root.getState().camera.quaternion.toArray()')
const fingers = (type: string, ...at: [number, number][]) => cdp.send('Input.dispatchTouchEvent', { type: type as 'touchStart', touchPoints: at.map(([x, y], id) => ({ x, y, id })) })
const pinch = async (from: number, to: number) => {
  await fingers('touchStart', [195, 300]); await fingers('touchStart', [195, 300], [195, 300 + from])
  for (let i = 1; i <= 8; i += 1) { await fingers('touchMove', [195, 300 - (to - from) * i / 16], [195, 300 + from + (to - from) * i / 16]); await page.waitForTimeout(40) }
  // One finger stays a little longer, and moves.
  await fingers('touchEnd', [195, 300 - (to - from) / 2]); await fingers('touchMove', [240, 260]); await fingers('touchEnd'); await page.waitForTimeout(300)
}
// The transmitter in the hand, by the way the platform would say so, and a camera to work with.
await get('(r.active.design = { ...r.active.design, camera: "picavet" }, r.refresh(), r.unbreakable = true, s.assist = true, s.launch(), 0)')
await page.waitForFunction('window.kitelab.kap.out', undefined, { timeout: 60_000 })
await get('(r.inHand.push({ id: "kitelab-camera-0", kind: "camera", hand: "right" }), 0)'); await sim(page, 0.5)
const before = await look(), wide = await get<number>('r.kap.goal.fov')
await pinch(90, 200); await sim(page, 0.5)
const near = await get<number>('r.kap.goal.fov')
check('two fingers drawn apart bring it nearer', near < wide - 10, [wide, near])
await pinch(200, 90); await sim(page, 0.5)
check('and pinched, wider', await get<number>('r.kap.goal.fov') > near + 8, await get('r.kap.goal.fov'))
check('the view stands still meanwhile', (await look()).every((v, i) => Math.abs(v - before[i]!) < 1e-3), [before, await look()])
await fingers('touchStart', [200, 300]); await fingers('touchMove', [270, 300]); await fingers('touchEnd'); await page.waitForTimeout(300)
check('and one finger looks round again', (await look()).some((v, i) => Math.abs(v - before[i]!) > 0.01))
await get('(r.inHand.length = 0, 0)')
check('no errors', errors.length === 0, errors.slice(0, 5))
await browser.close()
