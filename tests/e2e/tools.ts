/**
 * Things other than the reel: binoculars, the camera on the line and its transmitter, and putting it all back.
 *   tsx tests/e2e/tools.ts [glasses|camera|home|vr]
 */
import { check, launch, open, out, push, sim, wearHeadset } from './common'

const part = process.argv[2] ?? 'glasses'
const browser = await launch()
const context = await browser.newContext({ viewport: part === 'vr' ? { width: 800, height: 460 } : { width: 640, height: 360 } })
if (part === 'vr') await wearHeadset(context)
// Headless pointer lock reports one jump of the whole cursor position; see play.ts.
await context.addInitScript(`window.addEventListener('mousemove', (e) => {
  if (document.pointerLockElement && e.movementX === -320 && e.movementY === -180) e.stopImmediatePropagation()
}, true)`)
const { page, errors } = await open(context)
const get = <T>(code: string) => page.evaluate(`(() => { const r = window.kitelab, s = r.session; return ${code} })()`) as Promise<T>
const camera = 'r.root.__r3f.root.getState().camera'
const find = (id: string) => `(() => { let t = r.root; while (t.parent) t = t.parent; let hit = null
  t.traverse((o) => { if (Object.values(o.userData).includes('${id}')) hit ??= o }); return hit })()`
const place = (id: string) => get<number[]>(`${find(id)}.getWorldPosition(r.tip.clone()).toArray()`)
const eye = () => get<number[]>(`${camera}.getWorldPosition(r.tip.clone()).toArray()`)
const turn = (dx: number, dy: number) => page.evaluate(`document.dispatchEvent(new MouseEvent('mousemove', { movementX: ${dx}, movementY: ${dy}, bubbles: true }))`)
async function face(at: number[]): Promise<void> {
  for (let j = 0; j < 16; j += 1) {
    const a = await get<{ x: number; y: number; behind: boolean }>(`(() => { const cam = ${camera}, w = r.tip.clone().set(${at.join()})
      const behind = w.clone().applyMatrix4(cam.matrixWorldInverse).z > 0; w.project(cam); return { x: w.x, y: w.y, behind } })()`)
    if (!a.behind && Math.hypot(a.x, a.y) < 0.02) return
    await turn(a.behind ? 300 : Math.round(Math.max(-1.5, Math.min(1.5, a.x)) * 180), a.behind ? 0 : Math.round(-Math.max(-1.5, Math.min(1.5, a.y)) * 110))
    await page.waitForTimeout(110)
  }
}
async function take(tool: string): Promise<void> {
  for (let i = 0; i < 6 && await get('r.tool') !== tool; i += 1) {
    await face(await place(`kitelab-${tool}`))
    await page.keyboard.press('g')
    await page.waitForTimeout(450)
  }
}
/** Up in the calm sky with a camera on the line. */
async function hoist(): Promise<void> {
  await push(page, 'kitelab-kap-mount')
  await page.waitForTimeout(200)
  await get('s.launch()')
  await page.waitForFunction('window.kitelab.kap.out && window.kitelab.kap.position.y > 8', undefined, { timeout: 60_000 })
}

if (part !== 'vr') {
  await page.mouse.click(320, 180)
  await page.waitForFunction('document.pointerLockElement', undefined, { timeout: 5000 })
  await page.waitForTimeout(400)
}
for (let i = 0; i < 5 && await get('r.sky') !== 'calm'; i += 1) { await push(page, 'kitelab-sky'); await page.waitForTimeout(150) }

if (part === 'glasses') {
  await take('glasses')
  check('G takes the binoculars', await get('r.tool === "glasses" && !r.held'), await get('r.tool'))
  const kite = await get<number[]>('r.root.localToWorld(r.tip.clone().copy(r.render.position)).toArray()')
  await face(kite)
  await page.waitForTimeout(900)
  await page.screenshot({ path: `${out}/tools-1-glasses.png` })
  await page.mouse.click(320, 180)
  await page.waitForTimeout(1200)
  await page.screenshot({ path: `${out}/tools-2-nearer.png` })
  await page.keyboard.press('g')
  await page.waitForTimeout(500)
  check('and lets go of them', await get('r.tool === null'), await get('r.tool'))
}

if (part === 'camera') {
  await hoist()
  check('the camera goes up with the kite', await get('s.phase === "flying" && r.design.camera === "picavet"'), await get('[s.phase, r.design]'))
  await sim(page, 1.5)
  const off = await get<number>(`(() => { const k = r.kap, d = r.tip.clone().set(0, 0, -1).applyQuaternion(k.quaternion); return d.angleTo(r.tip.clone().sub(k.position)) })()`)
  check('it keeps the flyer in the picture', off < 0.15, off)
  await take('camera')
  check('G takes the transmitter', await get('r.tool === "camera"'), await get('r.tool'))
  await turn(260, 120)
  await sim(page, 2.5)
  const apart = await get<number>(`(() => { const a = ${camera}.getWorldDirection(r.tip.clone()), b = r.tip.clone().set(0, 0, -1).applyQuaternion(r.kap.quaternion); return a.angleTo(b) })()`)
  check('the camera looks where its operator looks', apart < 0.12, apart)
  const shots = await get<number>('r.shots'), wide = await get<number>('r.kap.fov')
  // Down and up in one go; see play.ts.
  await page.mouse.click(320, 180)
  await page.waitForTimeout(500)
  check('a click takes a photograph', await get<number>('r.shots') === shots + 1, await get('r.shots'))
  await page.mouse.down(); await sim(page, 1.2); await page.mouse.up()
  await sim(page, 0.4)
  check('holding it zooms in, without taking one', await get<number>('r.kap.fov') < wide * 0.75 && await get<number>('r.shots') === shots + 1, [wide, await get('r.kap.fov')])
  await page.screenshot({ path: `${out}/tools-3-transmitter.png` })
  await page.keyboard.press('g')
  await page.waitForTimeout(300)
  for (const id of ['mount', 'mount']) { await push(page, `kitelab-kap-${id}`); await page.waitForTimeout(150) }
  check('it can be taken off in flight', await get('r.design.camera === "none" && s.phase === "flying" && !r.kap.out'), await get('[r.design.camera, s.phase]'))
}

if (part === 'home') {
  await take('glasses')
  // Off across the field, there to let go of them.
  await turn(700, 0)
  await page.keyboard.down('w')
  for (let i = 0; i < 300; i += 1) { const [x, , z] = await eye(); if (Math.hypot(x!, z!) > 26) break; await page.waitForTimeout(60) }
  await page.keyboard.up('w')
  await page.keyboard.press('g')
  await page.waitForFunction(`(() => { const r = window.kitelab; return ${find('kitelab-post-home')} !== null })()`, undefined, { timeout: 15_000 })
  check('a signpost turns up far from the boards', true)
  await page.waitForTimeout(400)
  await push(page, 'kitelab-post-reel')
  await sim(page, 0.5)
  const [ex, , ez] = await eye(), [rx, ry, rz] = await get<number[]>('r.reel.getWorldPosition(r.tip.clone()).toArray()')
  check('it brings the reel within reach', Math.hypot(rx! - ex!, rz! - ez!) < 1.6 && ry! > 0.8, [ex, ez, rx, ry, rz])
  await sim(page, 1)
  const away = await get<number>('Math.hypot(r.render.position.x - r.tip.x, r.render.position.z - r.tip.z)')
  check('and the kite with it', away < 13, away)
  await page.screenshot({ path: `${out}/tools-4-post.png` })
  await push(page, 'kitelab-post-home')
  await page.waitForTimeout(700)
  const [hx, , hz] = await eye()
  check('the player goes back to the start', Math.hypot(hx!, hz! - 1.6) < 0.6, [hx, hz])
  await push(page, 'kitelab-recall')
  await sim(page, 1)
  const reel = await get<number[]>('r.reel.getWorldPosition(r.tip.clone()).toArray()'), glasses = await place('kitelab-glasses')
  check('the reel and the tools go back to their places', Math.hypot(reel[0]!, reel[2]!) < 0.1 && Math.hypot(glasses[0]! + 2.02, glasses[2]! - 0.42) < 0.1, [reel, glasses])
}

if (part === 'vr') {
  await hoist()
  await page.getByRole('button', { name: /VR/ }).click()
  await page.waitForFunction('window.kitelab.inVR', undefined, { timeout: 30_000 })
  await sim(page, 1.5)
  const button = (id: string, value: number) => page.evaluate(`window.headset.controllers.right.updateButtonValue('${id}', ${value})`)
  const reach = async (target: string) => {
    for (let i = 0; i < 3; i += 1) {
      await page.evaluate(`(() => { const r = window.kitelab, V = r.tip.constructor, to = ${target}, parent = ${camera}.parent
        const d = parent.worldToLocal(to.clone()).sub(parent.worldToLocal(r.hands.right.position.clone())), p = window.headset.controllers.right.position
        p.set(p.x + d.x, p.y + d.y, p.z + d.z) })()`)
      await page.waitForTimeout(220)
    }
  }
  const grab = async (tool: string) => {
    await reach(`${find(`kitelab-${tool}`)}.getWorldPosition(new V())`)
    for (let i = 0; i < 4 && await get('r.tool') !== tool; i += 1) {
      await button('squeeze', 0); await page.waitForTimeout(250); await button('squeeze', 1); await page.waitForTimeout(500)
    }
  }
  await grab('camera')
  check('the transmitter is taken in the hand', await get('r.tool === "camera"'), await get('r.tool'))
  await sim(page, 2)
  const pan = await get<number>('r.kap.pan')
  await page.evaluate(`(() => { const q = window.headset.controllers.right.quaternion, a = 0.4, c = Math.cos(a), s = Math.sin(a)
    q.set(c * q.x + s * q.z, c * q.y + s * q.w, c * q.z - s * q.x, c * q.w - s * q.y) })()`)
  await sim(page, 2)
  const turned = await get<number>('r.kap.pan') - pan
  check('turning it turns the camera as far', Math.abs(Math.atan2(Math.sin(turned), Math.cos(turned)) - 0.8) < 0.2, turned)
  check('and that hand takes nothing else', await get('r.offHands.right.mode === null'), await get('r.offHands.right.mode'))
  await page.screenshot({ path: `${out}/tools-5-vr.png` }).catch(() => undefined)
  await button('squeeze', 0)
  await page.waitForTimeout(500)
  await grab('glasses')
  await reach(`${camera}.localToWorld(new V(0, -0.05, -0.15))`)
  await page.waitForTimeout(900)
  check('binoculars work held to the eyes', await get('r.tool === "glasses"'), await get('r.tool'))
  await page.screenshot({ path: `${out}/tools-6-vr-glasses.png` }).catch(() => undefined)
}
check('no errors', errors.length === 0, errors.slice(0, 5))
await browser.close()
