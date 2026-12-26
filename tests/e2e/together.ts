/** Two players in one instance, stood in for by two tabs. `tsx tests/e2e/together.ts` */
import { check, launch, open, out, push, sim } from './common'

const browser = await launch()
const context = await browser.newContext({ viewport: { width: 480, height: 270 } })
const [one, two] = await Promise.all([open(context, '?peer'), open(context, '?peer')])
const get = <T>(p: typeof one, code: string) => p.page.evaluate(`(() => { const r = window.kitelab, s = r.session; return ${code} })()`) as Promise<T>
/** What is drawn of the others: every group carrying a kite that is not our own. */
check('nobody else is drawn while all wait', await get<number>(two, 'r.others') === 0)

for (let i = 0; i < 5 && await get(one, 'r.sky') !== 'calm'; i += 1) { await push(one.page, 'kitelab-sky'); await one.page.waitForTimeout(250) }
await one.page.waitForTimeout(600)
check('the sky is shared', await get(two, 'r.sky') === 'calm', await get(two, 'r.sky'))
const [a, b] = await Promise.all([one, two].map((p) => get<number>(p, '(s.sim.time + r.wind.clock) - (Date.now() / 1000 % 604800)')))
check('and so is the clock of its wind', Math.abs(a! - b!) < 0.5, [a, b])

for (const id of ['shape.up', 'shape.up', 'size.up', 'apply']) { await push(one.page, `kitelab-kite-${id}`); await one.page.waitForTimeout(150) }
check('the workshop puts the new kite on the line', await get(one, 'r.kite === "rokkaku" && r.design.size === 1.2'), await get(one, 'r.design'))
await get(one, 's.launch()')
await two.page.waitForFunction('window.kitelab.others === 1', undefined, { timeout: 20_000 }).catch(() => undefined)
check('a flying kite appears to the other player', await get(two, 'r.others') === 1)
await sim(one.page, 6)
await two.page.waitForTimeout(1500)
const from = await get<number[]>(one, '[r.render.position.x, r.render.position.y, r.render.position.z]')
const near = await get<number>(two, `(() => { let best = 99; const V = r.tip.constructor; r.root.traverse((o) => {
  if (o.isMesh && o.visible && o.parent && o.parent !== r.root) { const p = r.root.worldToLocal(o.getWorldPosition(new V())); best = Math.min(best, Math.hypot(p.x - ${from[0]}, p.y - ${from[1]}, p.z - ${from[2]})) } })
  return best })()`)
check('where it really is', near < 4, [near, from])
check('and their own is untouched', await get(two, 's.phase') === 'ready' && await get(two, 'r.kite') === 'diamond')
await two.page.screenshot({ path: `${out}/together-seen.png` }).catch(() => undefined)

await one.page.close()
await two.page.waitForFunction('window.kitelab.others === 0', undefined, { timeout: 20_000 }).catch(() => undefined)
check('it goes when its player does', await get(two, 'r.others') === 0)
check('no errors', one.errors.length + two.errors.length === 0, [...one.errors, ...two.errors].slice(0, 5))
await browser.close()
