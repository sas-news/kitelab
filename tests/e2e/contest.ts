/** Two players in one contest, stood in for by two tabs. `tsx tests/e2e/contest.ts` */
import { check, launch, open, out, push } from './common'

const browser = await launch()
const context = await browser.newContext({ viewport: { width: 480, height: 270 } })
const [one, two] = await Promise.all([open(context, '?peer'), open(context, '?peer')])
const get = <T>(p: typeof one, code: string) => p.page.evaluate(`(() => { const r = window.kitelab, s = r.session; return ${code} })()`) as Promise<T>
const until = (p: typeof one, code: string, timeout = 15_000) => p.page.waitForFunction(`(() => { const r = window.kitelab, s = r.session; return ${code} })()`, undefined, { timeout }).then(() => true, () => false)
const words = (pattern: string) => `(() => { let t = r.root, hit = ''; while (t.parent) t = t.parent; t.traverse((o) => { if (typeof o.text === 'string') hit = (/${pattern}/.exec(o.text) || [hit])[0] }); return hit })()`
/** The rest of a contest is waited for by nobody: both clocks go on together. */
const later = (seconds: number) => Promise.all([one, two].map((p) => p.page.evaluate(`{ const now = Date.now.bind(Date); Date.now = () => now() + ${seconds * 1000} }`)))

await Promise.all([one, two].map((p) => p.page.waitForFunction('window.kitelab.land', undefined, { timeout: 40_000 })))
await push(one.page, 'kitelab-kap-mount')
await push(two.page, 'kitelab-kap-game')
check('one player starts it, both are in it', await until(one, 'r.tasks.length === 3') && await until(two, 'r.tasks.length === 3'))
const plans = await Promise.all([one, two].map((p) => get<string>(p, 'JSON.stringify(r.tasks)')))
check('with the same pictures to match', plans[0] === plans[1], plans)
await get(one, 's.launch()')
await until(one, 'r.kap.out', 40_000)
await later(12)
check('the first begins for both', await until(one, words('1問め')) && await until(two, words('1問め')))
await push(one.page, 'kitelab-kap-shoot')
await until(one, 'r.shots === 1')
await later(230)
const rows = '\\d位　[^\\n]*点'
check('at the end the points are listed for the one', await until(one, words(rows)), await get(one, words('.*位.*')))
check('and for the other', await until(two, words(rows)))
const [mine, theirs] = await Promise.all([one, two].map((p) => get<string>(p, words(rows))))
check('as many for both', mine!.split('　').pop() === theirs!.split('　').pop(), [mine, theirs])
await one.page.screenshot({ path: `${out}/contest-end.png` }).catch(() => undefined)
await later(60)
check('then another can be started', await until(two, words('お題あわせ：') + " !== ''"))
check('no errors', one.errors.length + two.errors.length === 0, [...one.errors, ...two.errors].slice(0, 5))
await browser.close()
