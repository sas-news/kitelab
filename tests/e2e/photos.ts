/**
 * The photo board: two players in one place, one puts up a picture, both have it before them.
 *   tsx tests/e2e/photos.ts
 */
import { mkdir } from 'node:fs/promises'
import type { Page } from 'playwright'
import { check, launch, open, out, push } from './common'

await mkdir(out, { recursive: true })
const browser = await launch(), context = await browser.newContext({ viewport: { width: 640, height: 360 } })
const { page, errors } = await open(context, '?peer&login')
const second = await open(context, '?peer')
/** What is written or can be pressed on the board. */
const words = (on: Page) => on.evaluate(`(() => { let t = window.kitelab.root; while (t.parent) t = t.parent; const l = []; t.traverse((o) => { if (typeof o.text === 'string') l.push(o.text) }); return l.join('|') })()`) as Promise<string>
const has = (on: Page, id: string) => on.evaluate(`(() => { let t = window.kitelab.root; while (t.parent) t = t.parent; let n = 0; t.traverse((o) => { if (o.userData.id === '${id}') n += 1 }); return n > 0 })()`) as Promise<boolean>
const until = async (test: () => Promise<boolean>, seconds = 40) => { for (let i = 0; i < seconds * 2; i += 1) { if (await test()) return true; await page.waitForTimeout(500) } return false }
const turnRound = (on: Page) => on.evaluate(`(() => { const c = window.kitelab.root.__r3f.root.getState().camera; c.lookAt(c.position.x, 1.6, 30) })()`)

await push(page, 'kitelab-kap-mount')
await page.evaluate('window.kitelab.session.launch()')
check('the camera goes up', await until(() => page.evaluate('window.kitelab.kap.out') as Promise<boolean>))
await push(page, 'kitelab-kap-shoot')
await until(() => page.evaluate('window.kitelab.shots > 0') as Promise<boolean>)
for (const on of [page, second.page]) await turnRound(on)
check('an empty board says so', await until(async () => (await words(page)).includes('まだ写真がありません') && (await words(second.page)).includes('まだ写真がありません')))
check('a guest is told to log in', (await words(second.page)).includes('ログインすると'))
// XRift aims by a layer that it gives once, to what is there when the thing to press first appears.
check('and the player sees something to press', await page.evaluate(`(() => { let t = window.kitelab.root; while (t.parent) t = t.parent; let ok = false; t.traverse((o) => { if (o.userData.id === 'kitelab-post-0' && o.userData.enabled) o.traverse((m) => { if (m.isMesh && m.layers.isEnabled(11)) ok = true }) }); return ok })()`) as boolean)
await push(page, 'kitelab-post-0')
await page.getByRole('button', { name: '張る', exact: true }).click({ timeout: 20_000 })
check('the picture hangs on the board', await until(() => has(page, 'kitelab-photo-0')), await words(page))
check('and the other player sees it at once', await until(() => has(second.page, 'kitelab-photo-0')))
await page.screenshot({ path: `${out}/photos.png`, timeout: 60_000 })
check('only its owner can take it down', await has(page, 'kitelab-photo-down') && !await has(second.page, 'kitelab-photo-down'))
await push(page, 'kitelab-photo-down')
await page.getByRole('button', { name: 'はずす', exact: true }).click({ timeout: 20_000 })
check('taken down, it is gone for both', await until(async () => !await has(page, 'kitelab-photo-0') && !await has(second.page, 'kitelab-photo-0')))
check('no errors', errors.length + second.errors.length === 0, [...errors, ...second.errors].slice(0, 5))
await browser.close()
