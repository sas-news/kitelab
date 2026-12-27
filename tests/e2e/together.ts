/** Two players in one instance, stood in for by two tabs. `tsx tests/e2e/together.ts` */
import { check, launch, open, out, push, sim } from './common'

const browser = await launch()
const context = await browser.newContext({ viewport: { width: 480, height: 270 } })
const [one, two] = await Promise.all([open(context, '?peer'), open(context, '?peer')])
const get = <T>(p: typeof one, code: string) => p.page.evaluate(`(() => { const r = window.kitelab, s = r.session; return ${code} })()`) as Promise<T>
/** What is drawn of the others: every group carrying a kite that is not our own. */
check('nobody else is drawn while all wait', await get<number>(two, 'r.others') === 0)

for (let i = 0; i < 5 && await get(one, 'r.sky') !== 'calm'; i += 1) { await push(one.page, 'kitelab-sky'); await one.page.waitForTimeout(250) }
await two.page.waitForFunction('window.kitelab.sky === "calm"', undefined, { timeout: 10_000 }).catch(() => undefined)
await sim(two.page, 1)
check('the sky is shared', await get(two, 'r.sky') === 'calm', await get(two, 'r.sky'))
const [a, b] = await Promise.all([one, two].map((p) => get<number>(p, '(s.sim.time + r.wind.clock) - (Date.now() / 1000 % 604800)')))
check('and so is the clock of its wind', Math.abs(a! - b!) < 0.5, [a, b])

for (const id of ['shape', 'shape', 'color', 'apply']) { await push(one.page, `kitelab-kite-${id}`); await one.page.waitForTimeout(150) }
check('the workshop puts the new kite on the line', await get(one, 'r.kite === "rokkaku" && r.design.color === 1'), await get(one, 'r.design'))
await push(one.page, 'kitelab-kap-mount')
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

// One flies, the other photographs: the second player works the first one's camera from the ground.
await one.page.waitForFunction('window.kitelab.kap.out', undefined, { timeout: 40_000 }).catch(() => undefined)
await two.page.waitForFunction('[...window.kitelab.peers.values()][0]?.kap.out', undefined, { timeout: 20_000 }).catch(() => undefined)
const [mine, theirs] = await Promise.all([get<number[]>(one, 'r.kap.position.toArray()'), get<number[]>(two, '[...r.peers.values()][0].kap.position.toArray()')])
check('their camera hangs where it really is', Math.hypot(...mine.map((v, i) => v - theirs[i]!)) < 4, [mine, theirs])
await push(two.page, 'kitelab-kap-mode')
await one.page.waitForFunction('window.kitelab.kap.tilt < -1.5', undefined, { timeout: 15_000 }).catch(() => undefined)
check('the other player can aim it', await get<number>(one, 'r.kap.tilt') < -1.5 && await get(two, 'r.design.camera') === 'none', await get(one, 'r.kap.goal'))
await push(two.page, 'kitelab-kap-mode'); await push(two.page, 'kitelab-kap-mode')
await two.page.waitForFunction(`(() => { let hit = false; window.kitelab.root.traverse((o) => { hit ||= o.userData.id === 'kitelab-kap-whom' }); return hit })()`, undefined, { timeout: 15_000 }).catch(() => undefined)
// Whoever is in the picture can be chosen: here from the flyer to the one on the ground.
await push(two.page, 'kitelab-kap-whom')
await one.page.waitForFunction('window.kitelab.kap.goal.whom !== ""', undefined, { timeout: 10_000 }).catch(() => undefined)
check('and choose whom it follows', await get(one, 'r.kap.goal.mode === "follow" && r.kap.goal.whom !== ""'), await get(one, 'r.kap.goal'))
await push(two.page, 'kitelab-kap-shoot')
await two.page.waitForTimeout(800)
check('and photograph with it', await get(two, 'r.shots') === 1)

// A second kite, left standing, passes into the other player's hands and goes on flying there.
// At a few frames a second the first one may have come down by now.
if (await get(one, 's.phase') !== 'flying') { await get(one, 's.launch()'); await sim(one.page, 5) }
await push(one.page, 'kitelab-kite-add')
await one.page.waitForTimeout(500)
check('a second reel with a kite is put out', await get(one, 'r.flights.length === 2 && r.flights[0].session.phase === "flying"'), await get(one, 'r.flights.map((f) => f.session.phase)'))
await get(one, 'r.chosen.session.launch()')
await two.page.waitForFunction('window.kitelab.others === 2', undefined, { timeout: 20_000 }).catch(() => undefined)
check('the other player sees both', await get(two, 'r.others') === 2, [await get(two, 'r.others'), await get(one, 'r.flights.map((f) => [f.session.phase, f.session.height, f.session.airTime, f.session.sim.tension])')])
await sim(one.page, 4)
const tag = await get<number>(one, 'r.chosen.tag'), high = await get<number>(one, 'r.chosen.session.height')
await push(two.page, `kitelab-take-${tag}`)
await two.page.waitForFunction('window.kitelab.flights.length === 2', undefined, { timeout: 10_000 }).catch(() => undefined)
await two.page.waitForTimeout(800)
check('it can be taken over', await get(two, 'r.flights.length === 2 && r.chosen.session.phase === "flying" && r.others === 1') && await get(one, 'r.flights.length === 1 && r.others === 1'),
  [await get(two, '[r.flights.length, r.session.phase, r.others]'), await get(one, '[r.flights.length, r.others]')])
const now = await get<number>(two, 'r.chosen.session.height')
check('and flies on from where it was', Math.abs(now - high) < 6, [high, now])
await sim(two.page, 5)
check('steadily', await get(two, 'r.chosen.session.phase') === 'flying' && await get<number>(two, 'r.chosen.session.height') > 5, await get(two, '[s.phase, s.height]'))

await one.page.close()
await two.page.waitForFunction('window.kitelab.others === 0', undefined, { timeout: 20_000 }).catch(() => undefined)
check('it goes when its player does', await get(two, 'r.others') === 0)
check('no errors', one.errors.length + two.errors.length === 0, [...one.errors, ...two.errors].slice(0, 5))
await browser.close()
