/**
 * Plays the world the way a person would, on one device per run:
 *   tsx tests/e2e/play.ts desktop|mobile|vr
 * Needs `npm run dev` (KITELAB_URL) and a Chromium (CHROME_PATH, or Playwright's own).
 */
import { mkdir, readFile } from 'node:fs/promises'
import { chromium, type Page } from 'playwright'

const device = process.argv[2] ?? 'desktop'
const url = process.env.KITELAB_URL ?? 'http://127.0.0.1:5173/'
const out = process.env.SHOTS ?? 'test-results'
await mkdir(out, { recursive: true })

const browser = await chromium.launch({
  executablePath: process.env.CHROME_PATH,
  args: ['--no-sandbox', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--autoplay-policy=no-user-gesture-required'],
})
const context = await browser.newContext(device === 'mobile'
  ? { viewport: { width: 390, height: 760 }, hasTouch: true, isMobile: true }
  : { viewport: { width: 800, height: 460 } })
const page = await context.newPage()
const errors: string[] = []
page.on('pageerror', (e) => errors.push(e.message))
page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()) })
page.on('response', (r) => { if (r.status() >= 400) errors.push(`${r.status()} ${r.url()}`) })

interface State {
  phase: string; reel: string; held: boolean; height: number; line: number; tension: number
  inVR: boolean; time: number; tip: number[]; kite: number[]
}
const state = (p: Page = page) => p.evaluate(`(() => {
  const r = window.kitelab, s = r.session, k = s.sim.position
  return { phase: s.phase, reel: s.reel, held: r.held, height: s.height, line: s.sim.lineLength,
    tension: s.sim.tension, inVR: r.inVR, time: s.sim.time, tip: r.tip.toArray(), kite: [k.x, k.y, k.z] }
})()`) as Promise<State>
const shot = (name: string) => page.screenshot({ path: `${out}/${device}-${name}.png` })
/** Software rendering is slow, so wait in simulated seconds. */
async function sim(seconds: number): Promise<State> {
  const start = (await state()).time
  await page.waitForFunction(`window.kitelab.session.sim.time > ${start + seconds}`, undefined, { timeout: 90_000 })
  return state()
}
const travelled = (a: State, b: State) => Math.hypot(b.tip[0]! - a.tip[0]!, b.tip[2]! - a.tip[2]!)
function check(name: string, ok: boolean, detail: unknown = ''): void {
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${device}: ${name}`, detail)
  if (!ok) process.exitCode = 1
}

if (device === 'desktop') {
  // Headless Chromium reports the cursor's whole position (-400, -230) as one movement on
  // pointer lock, which turns the head to the sky. Nobody's mouse does that: drop it.
  await page.addInitScript(`window.addEventListener('mousemove', (e) => {
    if (document.pointerLockElement && e.movementX === -400 && e.movementY === -230) e.stopImmediatePropagation()
  }, true)`)
}
if (device === 'vr') {
  // Our own headset, installed before the page: DevEnvironment then uses it as a real one.
  const iwer = await readFile('node_modules/iwer/build/iwer.min.js', 'utf8')
  await page.addInitScript(`${iwer};(() => {
    const device = new IWER.XRDevice(IWER.metaQuest3); device.installRuntime({ forceInstall: true }); window.headset = device
    device.position.set(0, 1.6, 0)
    device.controllers.right.position.set(0.2, 1.2, -0.35)
    device.controllers.left.position.set(-0.2, 1.2, -0.35)
  })()`)
}

await page.goto(url)
await page.waitForFunction('window.kitelab && window.kitelab.reel', undefined, { timeout: 60_000 })
await page.waitForTimeout(2500)
await shot('1-start')
const before = await state()
check('kite waits for the player', before.phase === 'ready' && !before.held)

/** Headless frames are slow enough to miss a key edge; a person would simply press again. */
async function untilHeld(attempt: () => Promise<unknown>): Promise<void> {
  for (let i = 1; i <= 4; i += 1) {
    await attempt()
    const held = await page.waitForFunction('window.kitelab.held', undefined, { timeout: 2500 }).then(() => true, () => false)
    if (held) { console.log(`     ${device}: picked up on attempt ${i}`); return }
  }
}

let press: () => Promise<unknown>, release: () => Promise<unknown>, drop: () => Promise<unknown>
if (device === 'desktop') {
  await page.mouse.click(400, 230)
  await page.waitForFunction('document.pointerLockElement', undefined, { timeout: 5000 })
  await page.waitForTimeout(800)
  await untilHeld(() => page.keyboard.press('g'))
  press = () => page.mouse.down()
  release = () => page.mouse.up()
  drop = () => page.keyboard.press('g')
} else if (device === 'mobile') {
  const grab = page.getByRole('button', { name: /掴む|離す/ })
  await grab.waitFor({ state: 'visible', timeout: 20_000 })
  const hold = async (type: 'pointerdown' | 'pointerup', name: RegExp) =>
    page.getByRole('button', { name }).dispatchEvent(type, { pointerId: 5, pointerType: 'touch', isPrimary: true, bubbles: true })
  await hold('pointerdown', /掴む/)
  await hold('pointerup', /掴む|離す/)
  press = () => hold('pointerdown', /使う/)
  release = () => hold('pointerup', /使う/)
  drop = async () => { await hold('pointerdown', /離す/); await hold('pointerup', /掴む|離す/) }
} else {
  await page.getByRole('button', { name: /VR/ }).click()
  await page.waitForFunction('window.kitelab.inVR', undefined, { timeout: 30_000 })
  // The first XR frames compile shaders; press only once the controllers are being tracked.
  await sim(1.5)
  await page.waitForTimeout(1000)
  const button = (id: string, value: number) => page.evaluate(`window.headset.controllers.right.updateButtonValue('${id}', ${value})`)
  await untilHeld(async () => { await button('squeeze', 0); await page.waitForTimeout(400); await button('squeeze', 1) })
  press = () => button('trigger', 1)
  release = () => button('trigger', 0)
  drop = () => button('squeeze', 0)
}
await page.waitForFunction('window.kitelab.held', undefined, { timeout: 5000 }).catch(() => undefined)
check('grab picks the reel up', (await state()).held)

check('the helper waits for the word', (await state()).phase === 'ready')
// Fair weather for the rest, so that the outcome depends on the controls alone.
await page.evaluate("window.kitelab.sky = 'calm'")
const tap = async () => {
  // Down and up in one go: at a few frames a second, two round trips would be a long press.
  if (device === 'desktop') await page.mouse.click(400, 230)
  else { await press(); await release() }
}
await sim(3)
await tap()
let s = await sim(1.5)
check('a tap releases the kite', s.phase === 'flying', s.phase)
await tap()
await page.waitForFunction('window.kitelab.session.reel === "out"', undefined, { timeout: 5000 }).catch(() => undefined)
check('a tap lets line out', (await state()).reel === 'out')
await shot('2-launch')
await page.waitForFunction('window.kitelab.session.sim.lineLength > 26', undefined, { timeout: 60_000 }).catch(() => undefined)
await tap()
s = await sim(3)
check('another tap stops it, kite is up', s.phase === 'flying' && s.reel === 'hold' && s.height > 8, s)
await shot('3-flying')

await press()
await sim(0.6)
check('holding winds in', (await state()).reel === 'in')
const long = (await state()).line
s = await sim(2)
check('line gets shorter', s.line < long - 1, [long, s.line])
await shot('4-winding')
await release()
await page.waitForFunction('window.kitelab.session.reel === "hold"', undefined, { timeout: 5000 }).catch(() => undefined)
check('letting go stops', (await state()).reel === 'hold')

if (device === 'desktop') {
  await page.keyboard.down('s')
  await sim(1.2)
  await shot('5-walking')
  await page.keyboard.up('s')
  check('walking carries the line along', travelled(s, await state()) > 1, [s.tip, (await state()).tip])
}
if (device === 'mobile') {
  // Thumb on the joystick, never touching the view: the window must still show the kite.
  const stick = await page.evaluate(`(() => { const e = [...document.querySelectorAll('div')].find(d => d.style.touchAction === 'none' && d.style.width === '100px'); const r = e.getBoundingClientRect(); return [r.x + 50, r.y + 50] })()`) as number[]
  const cdp = await context.newCDPSession(page)
  const touch = (type: string, x: number, y: number) =>
    cdp.send('Input.dispatchTouchEvent', { type: type as 'touchStart', touchPoints: type === 'touchEnd' ? [] : [{ x, y }] })
  await touch('touchStart', stick[0]!, stick[1]!)
  await touch('touchMove', stick[0]!, stick[1]! + 36)
  await sim(1.5)
  await shot('5-walking')
  await touch('touchEnd', 0, 0)
  check('walking carries the line along', travelled(s, await state()) > 1, [s.tip, (await state()).tip])
}
if (device === 'vr') {
  const calm = (await state()).tip
  await page.evaluate('window.headset.controllers.right.position.set(0.2, 1.7, -0.1)')
  s = await sim(0.7)
  check('line follows the real hand', Math.hypot(s.tip[1]! - calm[1]!, s.tip[2]! - calm[2]!) > 0.4, [calm, s.tip])
  await page.evaluate('window.headset.quaternion.set(0.38, 0, 0, 0.925)')
  await sim(0.5)
  await shot('5-look-up')
}

if (device === 'mobile') {
  // Every kite on the rack can be picked (through the same handler a touch calls) and flies.
  const flown = await page.evaluate(`(async () => {
    let top = window.kitelab.root; while (top.parent) top = top.parent
    const flown = []
    for (const id of ['delta', 'rokkaku', 'yakko', 'box', 'diamond']) {
      let hit; top.traverse((o) => { if (o.userData.id === 'kitelab-kite-' + id) hit = o })
      hit.userData.onInteract(hit.userData.id)
      await new Promise((r) => setTimeout(r, 400))
      flown.push([id, window.kitelab.session.sim.kite.mass, window.kitelab.session.phase])
    }
    return flown
  })()`) as [string, number, string][]
  check('all five kites can be picked', new Set(flown.map((f) => f[1])).size === 5 && flown.every((f) => f[2] === 'ready'), flown)
  await tap()
  await sim(4)
}

await drop()
s = await sim(3)
check('reel can be put down, kite keeps flying', !s.held && s.phase === 'flying' && s.height > 6, s)
await shot('6-put-down')
check('no errors', errors.length === 0, errors.slice(0, 6))
await browser.close()
