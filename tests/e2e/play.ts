/**
 * Plays the world the way a person would, on one device per run:
 *   tsx tests/e2e/play.ts desktop|mobile|vr [flight|board]
 * The two parts, flying and the sign board (with both graphics), can run side by side.
 * Needs `npm run dev` (KITELAB_URL) and a Chromium (CHROME_PATH, or Playwright's own).
 */
import { mkdir, readFile } from 'node:fs/promises'
import { chromium, type Page } from 'playwright'

const device = process.argv[2] ?? 'desktop'
const part = process.argv[3]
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
/** Pictures are for people to look at; a machine too busy to take one has not failed the test. */
const shot = (name: string) => page.screenshot({ path: `${out}/${device}-${name}.png` })
  .catch(() => console.log(`     ${device}: no picture of ${name}`))
/** Software rendering is slow, so wait in simulated seconds. */
async function sim(seconds: number): Promise<State> {
  const start = (await state()).time
  await page.waitForFunction(`window.kitelab.session.sim.time > ${start + seconds}`, undefined, { timeout: 90_000 })
  return state()
}
const travelled = (a: State, b: State) => Math.hypot(b.tip[0]! - a.tip[0]!, b.tip[2]! - a.tip[2]!)
function check(name: string, ok: boolean, detail: unknown = ''): void {
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${device}: ${name}`, ok ? '' : detail)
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

/** Press a board button through the handler the platform calls. */
const push = (id: string) => page.evaluate(`(() => {
  let top = window.kitelab.root; while (top.parent) top = top.parent
  let hit; top.traverse((o) => { if (o.userData.id === '${id}') hit = o })
  hit.userData.onInteract('${id}')
})()`)
/** Fair weather, so that the outcome depends on the controls alone; no helper. */
async function fairWeather(): Promise<void> {
  for (let i = 0; i < 4 && await page.evaluate('window.kitelab.sky') !== 'calm'; i += 1) {
    await push('kitelab-sky')
    await page.waitForTimeout(300)
  }
  // The wind before may have been a strong one, and takes a while to drop.
  await page.evaluate('(() => { window.kitelab.session.assist = false; window.kitelab.unbreakable = true })()')
}

if (part !== 'flight') {
/** Where a board button is: direction error from the crosshair in pixels of turn, and its pose. */
const find = (id: string) => page.evaluate(`(() => {
  const r = window.kitelab; let top = r.root; while (top.parent) top = top.parent
  let hit; top.traverse((o) => { if (o.userData.id === '${id}') hit = o })
  const s = r.root.__r3f.root.getState(), at = r.tip.clone(), eye = r.tip.clone()
  hit.updateWorldMatrix(true, false)
  at.setFromMatrixPosition(hit.matrixWorld); s.camera.getWorldPosition(eye)
  const local = s.camera.worldToLocal(at.clone())
  return { yaw: Math.atan2(local.x, -local.z), pitch: Math.atan2(local.y, Math.hypot(local.x, local.z)),
    at: at.toArray(), eye: eye.toArray(), aimed: r.aimed?.userData.id ?? null }
})()`) as Promise<{ yaw: number; pitch: number; at: number[]; eye: number[]; aimed: string | null }>
/** The strength of the line that is written on the track where the crosshair, or the left hand's beam, meets it. */
const pointedAt = (hand = false) => page.evaluate(`(() => {
  const r = window.kitelab; let top = r.root; while (top.parent) top = top.parent
  let pad; top.traverse((o) => { if (o.userData.id === 'kitelab-strength') pad = o })
  pad.updateWorldMatrix(true, false)
  const camera = r.root.__r3f.root.getState().camera, V = r.tip.constructor
  const from = ${hand} ? r.hands.left.ray.origin.clone() : camera.getWorldPosition(new V()), way = ${hand} ? r.hands.left.ray.direction.clone() : camera.getWorldDirection(new V())
  const a = pad.worldToLocal(from.clone()), b = pad.worldToLocal(from.add(way)), k = a.z / (a.z - b.z)
  return Math.min(2.1, Math.max(0.2, 0.2 + 1.9 * (0.5 + (a.x + (b.x - a.x) * k) / 0.7)))
})()`) as Promise<number>
const choice = () => page.evaluate('window.kitelab.unbreakable ? 2.1 : window.kitelab.lineScale') as Promise<number>
/** A busy machine may take a while to draw the frame in which a press is dealt with; one that is lost never comes. */
const comesTo = async (wanted: number) => {
  for (let i = 0; i < 40 && Math.abs(await choice() - wanted) >= 0.08; i += 1) await page.waitForTimeout(100)
  return Math.abs(await choice() - wanted) < 0.08
}
// A slider of the player's own, on the second page.
if (device !== 'mobile') { await push('kitelab-page'); await page.evaluate('(() => { const r = window.kitelab; r.unbreakable = false; r.lineScale = 0.5; r.revision += 1 })()'); await page.waitForTimeout(800) }
if (device === 'desktop') {
  // Headless pointer lock reports positions rather than movements, so send the movement itself.
  const turnTo = async (yaw: number, pitch: number) => {
    await page.evaluate(`document.dispatchEvent(new MouseEvent('mousemove', { bubbles: true, movementX: ${yaw * 300}, movementY: ${-pitch * 300} }))`)
    await page.waitForTimeout(300)
    // Two whole frames, so that the beam has come along.
    await page.evaluate('new Promise((ok) => requestAnimationFrame(() => requestAnimationFrame(() => requestAnimationFrame(ok))))')
  }
  const aim = async () => {
    let target = await find('kitelab-strength')
    for (let i = 0; i < 20 && (target.aimed !== 'kitelab-strength' || Math.hypot(target.yaw, target.pitch) > 0.012); i += 1) {
      await turnTo(target.yaw, target.pitch)
      target = await find('kitelab-strength')
      if (process.env.VERBOSE) console.log(target.yaw, target.pitch, target.aimed)
    }
    return target
  }
  // The first move of the headless mouse turns the view: have it over with before aiming.
  await page.mouse.move(400, 230)
  await page.waitForTimeout(200)
  const target = await aim()
  check('a board button can be aimed at with the reel in hand', target.aimed === 'kitelab-strength', target)
  await shot('1b-aiming')
  const meant = await pointedAt()
  await page.mouse.click(400, 230)
  check('a tap beside the knob brings it there, and does nothing to the reel', await comesTo(meant) && Math.abs(meant - 1.15) < 0.11 && (await state()).phase === 'ready', [await choice(), meant])
  // A hand's breadth to the right: where one points is where it goes.
  {
    const middle = await choice()
    await aim()
    await turnTo(0.09, 0)
    const wanted = await pointedAt()
    await page.mouse.click(400, 230)
    check('and just there', await comesTo(wanted) && wanted > middle + 0.2, [middle, await choice(), wanted])
    await aim()
    await page.mouse.click(400, 230)
    await page.waitForTimeout(600)
  }
  // Held down, the knob goes along with the view, also when that strays off the board; let go, it stays.
  // The click has moved the headless mouse, and with it the view.
  await aim()
  const was = await choice()
  await page.mouse.down()
  await page.waitForTimeout(500)
  check('taking hold of it moves nothing', await choice() === was, [was, await choice()])
  await turnTo(0.09, 0.05)
  const moved = await choice()
  check('held down, the slider comes along', moved > was + 0.13, [was, moved])
  await turnTo(-0.05, 0.02)
  const less = await choice()
  check('both ways', less < moved - 0.05, [moved, less])
  await page.mouse.up()
  await page.waitForTimeout(300)
  await turnTo(-0.1, 0)
  await page.waitForTimeout(1500)
  check('and let go it stays', await choice() === less, [less, await choice()])
  // Empty-handed the platform tells of a press only when the button is up again: the slider may not wait for that.
  await page.keyboard.press('g')
  await page.waitForFunction('!window.kitelab.held', undefined, { timeout: 5000 }).catch(() => undefined)
  const deaf = (on: boolean) => page.evaluate(`(() => { let t = window.kitelab.root; while (t.parent) t = t.parent; t.traverse((o) => { if (o.userData.id === 'kitelab-strength') { window.pressed ??= o.userData.onInteract; o.userData.onInteract = ${on} ? () => {} : window.pressed } }) })()`)
  await aim(); await deaf(true)
  const spot = await pointedAt()
  await page.mouse.down()
  // The knob comes to where it is pressed first, wherever it was before: from there on it is dragged.
  check('with empty hands too the knob comes to where it is pressed', await comesTo(spot), [await choice(), spot])
  const free = await choice()
  await turnTo(0.09, 0.03); await page.waitForTimeout(300)
  check('and is dragged', await choice() > free + 0.13, [free, await choice()])
  await turnTo(-0.05, 0); await page.mouse.up(); await deaf(false); await page.waitForTimeout(300)
  await page.keyboard.press('g')
  await page.waitForFunction('window.kitelab.held', undefined, { timeout: 5000 }).catch(() => undefined)
  // Look back up at the kite's side of the field.
  const kite = await find('kitelab-kite-apply')
  await turnTo(kite.yaw - 0.45, 0.35)
  await page.waitForTimeout(600)
  check('looking away gives clicks back to the reel', (await find('kitelab-strength')).aimed === null)
}
if (device === 'vr') {
  // The free hand: put the left controller right in front of the button, facing it.
  const target = await find('kitelab-strength')
  await page.evaluate(`(() => {
    const c = window.headset.controllers.left, h = window.headset.position
    const at = ${JSON.stringify(target.at)}, eye = ${JSON.stringify(target.eye)}
    const d = [0, 1, 2].map((i) => at[i] - eye[i]), k = 0.55, down = d[1] * k + 0.1
    c.position.set(h.x + d[0] * k, h.y + d[1] * k, h.z + d[2] * k)
    const yaw = Math.atan2(-d[0], -d[2]), pitch = Math.atan2(d[1], Math.hypot(d[0], d[2]))
    const cy = Math.cos(yaw / 2), sy = Math.sin(yaw / 2), cp = Math.cos(pitch / 2), sp = Math.sin(pitch / 2)
    c.quaternion.set(cy * sp, sy * cp, -sy * sp, cy * cp)
  })()`)
  await page.waitForTimeout(1200)
  // XRift's beam leaves the grip at an angle of its own: turn the hand until that is on the button.
  for (let i = 0; i < 4; i += 1) {
    await page.evaluate(`(() => {
      const c = window.headset.controllers.left, r = window.kitelab, V = r.tip.constructor, Q = r.hands.left.quaternion.constructor, { origin, direction } = r.hands.left.ray
      const wanted = new V(...${JSON.stringify(target.at)}).sub(origin).normalize(), turn = new Q().setFromUnitVectors(direction, wanted)
      const { x, y, z, w } = c.quaternion, q = turn.multiply(new Q(x, y, z, w)); c.quaternion.set(q.x, q.y, q.z, q.w)
    })()`)
    await page.waitForTimeout(400)
  }
  const pointed = await pointedAt(true)
  for (let i = 0; i < 4 && await choice() === 0.5; i += 1) {
    await page.evaluate("window.headset.controllers.left.updateButtonValue('trigger', 1)")
    await page.waitForTimeout(700)
    await page.evaluate("window.headset.controllers.left.updateButtonValue('trigger', 0)")
    await page.waitForTimeout(500)
  }
  check('the free hand works the board while the other holds the reel', Math.abs(await choice() - pointed) < 0.11 && (await state()).held, [await choice(), pointed])
  const before = await choice()
  await page.evaluate("window.headset.controllers.left.updateButtonValue('trigger', 1)")
  await page.waitForTimeout(700)
  await page.evaluate('window.headset.controllers.left.position.x += 0.12')
  await page.waitForTimeout(500)
  await page.evaluate("window.headset.controllers.left.updateButtonValue('trigger', 0)")
  await page.waitForTimeout(500)
  const dragged = await choice()
  check('with the trigger held, the slider comes along', dragged > before + 0.13, [before, dragged])
  await page.evaluate('window.headset.controllers.left.position.x -= 0.2')
  await page.waitForTimeout(500)
  check('and stays when it is let go', await choice() === dragged, [dragged, await choice()])
}
if (device !== 'mobile') { await push('kitelab-page'); await page.evaluate('(() => { const r = window.kitelab; r.unbreakable = true; r.lineScale = 1 })()'); await page.waitForTimeout(500) }
await push('kitelab-wind3'); await page.waitForTimeout(300)
check('the wind is chosen by its name', await page.evaluate('window.kitelab.goal.speed') === 8.5)
await push('kitelab-wind2'); await page.waitForTimeout(300)
{
  await fairWeather()
  await page.evaluate('window.kitelab.goal.speed = 5.5')
  await push('kitelab-launch')
  await push('kitelab-page')
  await page.waitForTimeout(500)
  await push('kitelab-graphics')
  await page.waitForTimeout(1500)
  let s = await sim(1.5)
  check('the plain graphics come up in flight', s.phase === 'flying', s)
  await shot('5b-plain')
  await push('kitelab-tangling')
  check('the settings page works', await page.evaluate('window.kitelab.tangling') === false)
  await push('kitelab-tangling')
  if (device !== 'vr') {
    const words = () => page.evaluate(`(() => { let t = window.kitelab.root, n = 0; while (t.parent) t = t.parent; t.traverseVisible((o) => { if (typeof o.text === 'string' && o.renderOrder === 1002 && o.text.includes('：')) n += 1 }); return n })()`) as Promise<number>
    await push('kitelab-guides')
    await page.waitForTimeout(1500)
    check('what to press can be left unsaid', await words() === 0, await words())
    await push('kitelab-guides')
  }
  await push('kitelab-graphics')
  await page.waitForTimeout(800)
  s = await sim(0.5)
  check('and go again', s.phase === 'flying', s)
}
}
if (part === 'board') {
  check('no errors', errors.length === 0, errors.slice(0, 6))
  await browser.close()
  process.exit()
}
if (part !== 'flight') { await push('kitelab-launch'); await page.waitForTimeout(500) }
await fairWeather()
const tap = async () => {
  // Down and up in one go: at a few frames a second, two round trips would be a long press.
  if (device === 'desktop') await page.mouse.click(400, 230)
  // Controllers are polled once a frame: let the pull be seen, and end it from within the page at once.
  else if (device === 'vr') await page.evaluate(`(async () => {
    const pull = (v) => window.headset.controllers.right.updateButtonValue('trigger', v), end = performance.now() + 5000
    pull(1); while (!window.kitelab.session.pressed && performance.now() < end) await new Promise((ok) => setTimeout(ok, 4)); pull(0)
  })()`)
  else {
    await press()
    await release()
  }
}
await sim(3)
await tap()
let s = await sim(1.5)
check('a tap releases the kite', s.phase === 'flying', s.phase)
check('and the reel gives line by itself', s.reel === 'out', s)
await shot('2-launch')
await page.waitForFunction('window.kitelab.session.sim.lineLength > 24', undefined, { timeout: 60_000 }).catch(() => undefined)
await tap()
s = await sim(3)
check('a tap stops it, kite is up', s.phase === 'flying' && s.reel === 'hold' && s.height > 8, s)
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
  // The browser's bars make the canvas taller or lower than the window: what is under the crosshair must still be what is pressed.
  // A tug of the kite may move the picture for a moment: not while this is measured.
  await page.evaluate('(() => { window.kitelab.heft = false })()')
  for (const tall of [700, 820]) {
    await page.evaluate(`(() => { const c = window.kitelab.root.__r3f.root.getState().gl.domElement, box = c.parentElement.parentElement; box.style.height = '${tall}px' })()`)
    await page.waitForTimeout(1500)
    const off = await page.evaluate(`(() => { const s = window.kitelab.root.__r3f.root.getState(), c = s.camera, r = s.gl.domElement.getBoundingClientRect()
      const v = c.getWorldDirection(window.kitelab.tip.clone()).multiplyScalar(5).add(c.getWorldPosition(window.kitelab.tip.clone())).project(c)
      return [r.top + (1 - v.y) / 2 * r.height - innerHeight / 2, r.height] })()`) as number[]
    check(`straight ahead is under the crosshair on a canvas ${tall} tall`, Math.abs(off[0]!) < 1.5 && Math.abs(off[1]! - tall) < 2, off)
  }
  await page.evaluate(`window.kitelab.root.__r3f.root.getState().gl.domElement.parentElement.parentElement.style.height = '760px'`)
  await page.waitForTimeout(800)
  // Every shape in the workshop can be made (through the same handler a touch calls) and flies.
  const flown = await page.evaluate(`(async () => {
    let top = window.kitelab.root; while (top.parent) top = top.parent
    const flown = []
    const press = async (id) => {
      let hit; top.traverse((o) => { if (o.userData.id === 'kitelab-kite-' + id) hit = o })
      hit.userData.onInteract(hit.userData.id)
      await new Promise((r) => setTimeout(r, 150))
    }
    for (const id of ['delta', 'rokkaku', 'yakko', 'box', 'diamond']) {
      await press('shape')
      await press('apply')
      await new Promise((r) => setTimeout(r, 400))
      flown.push([id, window.kitelab.session.sim.kite.mass, window.kitelab.session.phase])
    }
    return flown
  })()`) as [string, number, string][]
  check('all five kites can be made', new Set(flown.map((f) => f[1])).size === 5 && flown.every((f) => f[2] === 'ready'), flown)
  await tap()
  await sim(4)
}

const seen = await page.evaluate('window.kitelab.hudPose?.position.toArray() ?? null') as number[] | null
await drop()
s = await sim(3)
if (seen) {
  const rests = await page.evaluate('(() => { const r = window.kitelab; return r.root.worldToLocal(r.reel.getWorldPosition(r.tip.clone())).toArray() })()') as number[]
  check('the reel stays where it was let go', travelled({ ...s, tip: seen } as typeof s, { ...s, tip: rests } as typeof s) < 0.4, [seen, rests])
}
check('reel can be put down, kite keeps flying', !s.held && s.phase === 'flying' && s.height > 6, s)
await shot('6-put-down')
check('no errors', errors.length === 0, errors.slice(0, 6))
await browser.close()
