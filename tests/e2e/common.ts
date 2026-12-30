import { readFile } from 'node:fs/promises'
import { chromium, type BrowserContext, type Page } from 'playwright'

export const url = process.env.KITELAB_URL ?? 'http://127.0.0.1:5173/'
export const out = process.env.SHOTS ?? 'test-results'

export const launch = () => chromium.launch({
  executablePath: process.env.CHROME_PATH,
  args: ['--no-sandbox', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--autoplay-policy=no-user-gesture-required',
    '--disable-renderer-backgrounding', '--disable-backgrounding-occluded-windows'],
})

export function check(name: string, ok: boolean, detail: unknown = ''): void {
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}`, ok ? '' : detail)
  if (!ok) process.exitCode = 1
}

export async function open(context: BrowserContext, query = ''): Promise<{ page: Page; errors: string[] }> {
  const page = await context.newPage()
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()) })
  // The fine graphics are too much for a machine that reckons them out without a chip; play.ts sees to those.
  await page.goto(`${url}${query === '' ? '?' : `${query}&`}plain`)
  await page.waitForFunction('window.kitelab && window.kitelab.reel', undefined, { timeout: 60_000 })
  await page.waitForTimeout(2000)
  return { page, errors }
}

/** Press a board button through the handler the platform calls; a board that has just changed takes a moment to be there again. */
export async function push(page: Page, id: string): Promise<void> {
  const find = `(() => { let top = window.kitelab.root; while (top.parent) top = top.parent; let hit; top.traverse((o) => { if (o.userData.id === '${id}') hit = o }); return hit })()`
  await page.waitForFunction(`${find} !== undefined`, undefined, { timeout: 8000 })
  await page.evaluate(`${find}.userData.onInteract('${id}')`)
}

/** Kites go up by themselves and their lines hold, for tests that are about something else. */
export const easy = (page: Page) => page.evaluate('(() => { const r = window.kitelab; r.unbreakable = true; r.flights.forEach((f) => { f.session.assist = true }) })()')

/** Software rendering is slow, so wait in simulated seconds. */
export async function sim(page: Page, seconds: number): Promise<void> {
  const start = await page.evaluate('window.kitelab.session.sim.time') as number
  await page.waitForFunction(`window.kitelab.session.sim.time > ${start + seconds}`, undefined, { timeout: 60_000 })
}

/** An emulated headset, installed before the page: DevEnvironment then uses it as a real one. */
export async function wearHeadset(context: BrowserContext): Promise<void> {
  const iwer = await readFile('node_modules/iwer/build/iwer.min.js', 'utf8')
  await context.addInitScript(`${iwer};(() => {
    const device = new IWER.XRDevice(IWER.metaQuest3); device.installRuntime({ forceInstall: true }); window.headset = device
    device.position.set(0, 1.6, 0)
    device.controllers.right.position.set(0.2, 1.2, -0.35)
    device.controllers.left.position.set(-0.35, 1.0, -0.1)
  })()`)
}

/** A camera on the line, at the workshop. */
export async function hang(page: Page): Promise<void> {
  await push(page, 'kitelab-kite-camera')
  await page.waitForTimeout(250)
  await push(page, 'kitelab-kite-apply')
  await page.waitForTimeout(150)
}
