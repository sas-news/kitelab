/** Through the gate into the walled town: arriving, a flight from the square, and back. */
import { hang, check, easy, launch, open, out, push } from './common'

const browser = await launch()
const context = await browser.newContext({ viewport: { width: 640, height: 360 } })
const { page, errors } = await open(context)
const get = <T>(code: string) => page.evaluate(`(() => { const r = window.kitelab, s = r.session; return ${code} })()`) as Promise<T>
const until = (what: string, timeout = 15_000) => page.waitForFunction(`(() => { const r = window.kitelab, s = r.session; return ${what} })()`, undefined, { timeout }).then(() => true, () => false)
const state = () => get('[r.place.id, r.eye.x, r.eye.y, r.tip.x, r.render.position.x, s.phase].join()')
const standing = 'r.eye.y > 0.9 && r.eye.y < 2.4'

check('one starts in the field, on the ground', await until(`r.place.id === 'field' && ${standing}`), await state())
await push(page, 'kitelab-portal-town')
check('the gate leads into the town, onto its ground', await until(`r.place.id === 'town' && r.eye.x > 600 && ${standing}`), await state())
check('a reel and a kite are set out there', await until('Math.abs(r.tip.x - 700) < 5 && Math.abs(r.render.position.x - 700) < 30 && s.phase === "ready"'), await state())
check('with line enough', await get('s.sim.line.maxLength >= 220'))
await page.screenshot({ path: `${out}/town-1-square.png` }).catch(() => undefined)

for (let i = 0; i < 5 && await get('r.sky') !== 'calm'; i += 1) { await push(page, 'kitelab-sky'); await page.waitForTimeout(150) }
await easy(page)
await hang(page)
await page.waitForTimeout(300)
await get('(s.take(), s.launch(), 0)')
check('a kite goes up from the square', await until('s.phase === "flying" && r.render.position.y > 10', 60_000), await state())
check('and the camera on its line sees the town', await until('r.kap.out && r.kap.position.y > 8', 60_000), await state())
await page.waitForTimeout(1500)
await page.screenshot({ path: `${out}/town-2-flight.png` }).catch(() => undefined)

await push(page, 'kitelab-portal-field')
check('the other gate leads back', await until(`r.place.id === 'field' && Math.abs(r.eye.x) < 50 && ${standing}`), await state())
check('where a kite is waiting again', await until('Math.abs(r.tip.x) < 5 && Math.abs(r.render.position.x) < 60'), await state())
check('and the one that is up stays up in the town', await get('r.flights.length === 2 && r.flights.some((f) => f !== r.active && f.tip.x > 600 && f.render.position.y > 5)'), await get('r.flights.map((f) => [f.tip.x, f.render.position.y, f.session.phase].join())'))
// From behind the gate is only an arch: nothing to press, and nobody is taken along.
check('the gate can be pressed from the front only', await until(`(() => { let g; r.root.traverse((o) => { if (o.userData.id === 'kitelab-portal-town') g = o }); return g && g.userData.enabled !== false })()`))
check('no errors', errors.length === 0, errors.slice(0, 5))
await browser.close()
