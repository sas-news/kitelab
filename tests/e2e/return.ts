/** A kite belongs to whoever put it out: passed on it keeps their name, and comes back when the other leaves. `tsx tests/e2e/return.ts` */
import { check, launch, open, sim } from './common'

const browser = await launch()
const context = await browser.newContext({ viewport: { width: 480, height: 270 } })
const [one, two] = await Promise.all([open(context, '?peer'), open(context, '?peer')])
type Player = typeof one
const get = <T>(p: Player, code: string) => p.page.evaluate(`(() => { const r = window.kitelab; return ${code} })()`) as Promise<T>
const until = async (p: Player, code: string, seconds = 15) => p.page.waitForFunction(`(() => { const r = window.kitelab; return ${code} })()`, undefined, { timeout: seconds * 1000 }).then(() => true, () => false)
/** The very module the page runs on, however the server has named it. */
const using = (p: Player, file: string, code: string) => p.page.evaluate(`import(performance.getEntriesByType('resource').map((e) => e.name).find((n) => n.includes('/src/${file}.ts'))).then((m) => { const r = window.kitelab; ${code} })`)

check('each knows the other by another name', await until(one, 'r.peers.size === 1') && await until(two, 'r.peers.size === 1') && await get(one, 'r.maker') !== await get(two, 'r.maker'))
const tag = await get<number>(one, 'r.active.tag'), it = `r.flights.find((f) => f.tag === ${tag})`
await get(one, `(${it}.used = true, ${it}.session.launch())`)
await until(one, `${it}.session.phase === 'flying'`, 30)
await sim(one.page, 4)
await until(two, `r.peers.get(${tag})?.phase === 'flying'`)
await using(two, 'together', `const f = m.takeOver(r, ${tag}); f.session.putDown()`)
check('the other has it', await until(one, `!${it} && r.peers.has(${tag})`) && await get(two, `${it} !== undefined`))
check('it is still theirs who put it out', await get(two, `${it}.maker`) === await get(one, 'r.maker'))
const names = `(() => { let w = ''; r.root.traverse((o) => { if (typeof o.text === 'string' && /のリール/.test(o.text)) w += o.text + '|' }); return w })()`
check('and named so for both', await until(one, `(${names}.match(/あなたのリール/g) ?? []).length === 2`) && await until(two, `/Player .* のリール/.test(${names})`), [await get(one, names), await get(two, names)])
check('another waits for them meanwhile', await get(one, `r.flights.length === 1 && r.active.session.phase === 'ready'`))

const active = await get<number>(one, 'r.active.tag'), up = await get<string>(two, `${it}.session.phase`)
await two.page.close()
check('it comes back when the other leaves', await until(one, `r.peers.size === 0 && ${it} !== undefined`))
check('as it was, and nothing is taken out of the hands', await get(one, 'r.active.tag') === active && await get(one, `${it}.session.phase`) === up, [up, await get(one, `${it}?.session.phase`)])
check('no errors', one.errors.length + two.errors.length === 0, [...one.errors, ...two.errors].slice(0, 5))
await browser.close()
