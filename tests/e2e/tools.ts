/**
 * Things other than the reel: binoculars, the camera on the line and its transmitter, and putting it all back.
 *   tsx tests/e2e/tools.ts [glasses|camera|cameras|edge|home|wheel|vr]
 */
import { readFile } from 'node:fs/promises'
import { onTable } from '../../src/lobby'
import { hang, check, easy, launch, open, out, push, sim, wearHeadset } from './common'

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
/** Every one of a kind of tool there is, by number: the last is the one waiting to be taken. */
const all = (tool: string) => get<{ id: string; at: number[] }[]>(`(() => { let t = r.root; while (t.parent) t = t.parent; const list = []
  t.traverse((o) => { for (const v of Object.values(o.userData)) if (/^kitelab-${tool}-\\d+$/.test(v)) list.push({ id: v, at: o.getWorldPosition(r.tip.clone()).toArray() }) })
  return list.sort((a, b) => Number(a.id.split('-').pop()) - Number(b.id.split('-').pop())) })()`)
const waiting = async (tool: string) => (await all(tool)).pop()!
const place = (id: string) => get<number[]>(`${find(id)}.getWorldPosition(r.tip.clone()).toArray()`)
const eye = () => get<number[]>(`${camera}.getWorldPosition(r.tip.clone()).toArray()`)
const turn = (dx: number, dy: number) => page.evaluate(`document.dispatchEvent(new MouseEvent('mousemove', { movementX: ${dx}, movementY: ${dy}, bubbles: true }))`)
/** Until it is so, or for good if it never is: a fixed wait says more about the machine than about the world. */
const until = (what: string, timeout = 8000) => page.waitForFunction(`(() => { const r = window.kitelab; return ${what} })()`, undefined, { timeout }).then(() => true, () => false)
/** Two whole frames drawn. */
const drawn = () => page.evaluate('new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)))')
async function face(at: number[]): Promise<void> {
  // On a busy machine the view lags behind: ever smaller turns, or it swings from side to side.
  for (let j = 0; j < 40; j += 1) {
    const ease = j < 8 ? 1 : 0.55
    const a = await get<{ x: number; y: number; behind: boolean }>(`(() => { const cam = ${camera}, w = r.tip.clone().set(${at.join()})
      const behind = w.clone().applyMatrix4(cam.matrixWorldInverse).z > 0; w.project(cam); return { x: w.x, y: w.y, behind } })()`)
    if (!a.behind && Math.hypot(a.x, a.y) < 0.02) return
    await turn(a.behind ? 300 : Math.round(Math.max(-1.5, Math.min(1.5, a.x)) * 180 * ease), a.behind ? 0 : Math.round(-Math.max(-1.5, Math.min(1.5, a.y)) * 110 * ease))
    await drawn()
    await page.waitForTimeout(60)
  }
}
async function take(tool: string, kind = tool): Promise<void> {
  for (let i = 0; i < 6 && await get('r.tool') !== kind; i += 1) {
    await face((await waiting(tool)).at)
    await page.keyboard.press('g')
    await page.waitForTimeout(450)
  }
}
/** Up in the calm sky with a camera on the line. */
async function hoist(): Promise<void> {
  await hang(page)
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
await easy(page)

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
  const power = () => get<number>(`(() => { let hit = 0; r.root.traverse((o) => { if (typeof o.text === 'string' && /^[0-9.]+倍$/.test(o.text)) hit = Math.max(hit, parseFloat(o.text)) }); return hit })()`)
  /** Shown for a moment only, so it is looked for all the while. */
  const wheel = async (by: number) => { await page.mouse.wheel(0, by); let seen = 0; for (let k = 0; k < 40 && seen < 2; k += 1) { seen = await power(); await page.waitForTimeout(40) } return seen }
  const wider = await wheel(300)
  await page.waitForTimeout(2500)
  const nearer = await wheel(-2000)
  check('the wheel turns them wider and nearer', wider > 8 && wider < 12 && nearer === 20, [wider, nearer])
  check('another pair lies where they were', (await all('glasses')).length === 2 && Math.abs((await waiting('glasses')).at[0]! - onTable(-0.3, 0.02).x) < 0.05, await all('glasses'))
  await page.keyboard.press('g')
  await page.waitForTimeout(500)
  check('and lets go of them', await get('r.tool === null'), await get('r.tool'))
  const [left] = await all('glasses')
  await take('glasses')
  await page.keyboard.press('g')
  await page.waitForTimeout(500)
  check('each time one more', (await all('glasses')).length === 3, await all('glasses'))
  check('and the first stays where it was left', (await all('glasses'))[0]!.at.every((v, i) => Math.abs(v - left!.at[i]!) < 0.02), [left, await all('glasses')])
}

/** How the solid part of a tool is turned in the world: its first mesh, whatever moves on it besides. */
const lie = (id: string) => get<{ q: number[]; p: number[] }>(`(() => { let mesh; ${find(id)}.traverse((o) => { if (o.isMesh && !mesh) mesh = o }); const q = r.active.turn.clone(); mesh.getWorldQuaternion(q); return { q: q.toArray(), p: mesh.getWorldPosition(r.tip.clone()).toArray() } })()`)
const between = (a: number[], b: number[]) => 2 * Math.acos(Math.min(1, Math.abs(a.reduce((n, v, i) => n + v * b[i]!, 0))))

if (part === 'wheel') {
  const upright = await lie('kitelab-wheel0-0')
  await take('wheel0', 'wheel')
  await page.waitForTimeout(700)
  const carried = await lie('kitelab-wheel0-0')
  check('taking the pinwheel does not turn it', between(upright.q, carried.q) < 0.06, between(upright.q, carried.q))
  check('a pinwheel can be carried', await get('r.tool === "wheel"'), await get('r.tool'))
  await page.waitForTimeout(500)
  await page.screenshot({ path: `${out}/tools-7-wheel.png` })
  // Its speed, over a while: which way it goes round, and how fast.
  const spin = () => page.evaluate(`(async () => { const r = window.kitelab, id = r.inHand[0].id; let t = r.root, hit; t.traverse((o) => { if (Object.values(o.userData).includes(id)) hit = o })
    let wheel; hit.traverse((o) => { if (o.geometry?.attributes.color && !wheel) wheel = o })
    const from = wheel.rotation.z, at = performance.now(); await new Promise((ok) => setTimeout(ok, 500)); return (wheel.rotation.z - from) / (performance.now() - at) * 1000 })()`) as Promise<number>
  check('and there is only the one', (await all('wheel0')).length === 1, await all('wheel0'))
  await get('Object.assign(r.goal, { speed: 0.5, gust: 0, turbulence: 0 })')
  await page.waitForTimeout(5000)
  const still = await spin()
  await page.keyboard.down('w'); await page.waitForTimeout(1500); const ahead = await spin(); await page.keyboard.up('w')
  await page.keyboard.down('s'); await page.waitForTimeout(1500); const back = await spin(); await page.keyboard.up('s')
  check('running turns it, and running backwards turns it the other way', Math.abs(still) < 3 && Math.sign(ahead) === -Math.sign(back) && Math.min(Math.abs(ahead), Math.abs(back)) > 3, [still, ahead, back])
  await turn(200, 0)
  await page.waitForTimeout(500)
  const before = await lie('kitelab-wheel0-0')
  await page.keyboard.press('g')
  await page.waitForTimeout(1500)
  const after = await lie('kitelab-wheel0-0')
  check('nor does letting go of it', await get('r.tool === null') && between(before.q, after.q) < 0.03, between(before.q, after.q))
}

if (part === 'camera') {
  await hoist()
  check('the camera goes up with the kite', await get('s.phase === "flying" && r.design.camera === "picavet"'), await get('[s.phase, r.design]'))
  await sim(page, 1.5)
  const off = () => get<number>(`(() => { const k = r.kap, d = r.tip.clone().set(0, 0, -1).applyQuaternion(k.quaternion), to = r.eye.clone(); to.y -= 0.35; return d.angleTo(to.sub(k.position)) })()`)
  check('it keeps the player in the picture', await off() < 0.15, await off())
  await take('camera')
  check('G takes the transmitter', await get('r.tool === "camera"'), await get('r.tool'))
  await turn(260, 120)
  await sim(page, 2)
  check('carrying it about does not disturb what the camera was set to do', await off() < 0.15, await off())
  await page.mouse.down(); await sim(page, 3)
  const apart = await get<number>(`(() => { const a = ${camera}.getWorldDirection(r.tip.clone()), b = r.tip.clone().set(0, 0, -1).applyQuaternion(r.kap.quaternion); return a.angleTo(b) })()`)
  check('while its button is held, the camera looks where the operator does', apart < 0.12, apart)
  await page.screenshot({ path: `${out}/tools-3-transmitter.png` })
  await page.mouse.up()
  await turn(-300, 0)
  await sim(page, 3)
  const kept = await get<number>('Math.abs(r.kap.goal.pan - r.kap.pan)')
  check('let go, it stays as it was left', kept < 0.05 && await get('r.kap.goal.mode') === 'free' && await off() > 0.3, [kept, await off(), await get('r.kap.goal.mode')])
  await push(page, 'kitelab-kap-mode')
  await sim(page, 4)
  check('and follows again when told to', await off() < 0.15 && await get('r.kap.goal.mode') === 'follow', await off())
  const across = await get<number>('r.kap.goal.fov')
  await page.mouse.wheel(0, -300); await sim(page, 1.5)
  const near = await get<number>('r.kap.goal.fov')
  await page.mouse.wheel(0, 3000); await sim(page, 1.5)
  check('the wheel brings it nearer, and back as wide as it goes', near < across - 8 && Math.abs(await get<number>('r.kap.goal.fov') - 60) < 0.5, [across, near, await get('r.kap.goal.fov')])
  const shots = await get<number>('r.shots'), wide = await get<number>('r.kap.fov')
  check('and that took no photograph', shots === 0, shots)
  // Down and up in one go; see play.ts.
  await page.mouse.click(320, 180)
  await until(`r.shots > ${shots}`)
  check('a click takes a photograph', await get<number>('r.shots') === shots + 1, await get('r.shots'))
  await page.waitForTimeout(1200)
  const [saved] = await Promise.all([page.waitForEvent('download', { timeout: 40_000 }), push(page, 'kitelab-print-0')])
  await saved.saveAs(`${out}/photo.jpg`)
  const bytes = await readFile(`${out}/photo.jpg`)
  check('a photograph can be kept, as a JPEG', /^kitelab-[0-9]{8}-[0-9]{6}[.]jpg$/.test(saved.suggestedFilename()) && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes.length > 20_000, [saved.suggestedFilename(), bytes.length])
  await face(await place('kitelab-kap-zoom'))
  // It stands a few steps away.
  const away = () => get<number>(`(() => { const a = ${find('kitelab-kap-zoom')}.getWorldPosition(r.tip.clone()); return Math.hypot(a.x - r.eye.x, a.z - r.eye.z) })()`)
  for (let i = 0; i < 40 && await away() > 2.8; i += 1) { await page.keyboard.down('w'); await page.waitForTimeout(150); await page.keyboard.up('w'); await page.waitForTimeout(150) }
  await face(await place('kitelab-kap-zoom'))
  await page.waitForTimeout(400)
  await page.mouse.click(320, 180)
  await until(`r.kap.fov < ${wide} - 2`)
  const zoomOf = (fov: number) => Math.tan(Math.PI / 6) / Math.tan(fov * Math.PI / 360)
  check('a tap on the zoom goes a step closer, and takes no photograph', zoomOf(await get<number>('r.kap.fov')) - zoomOf(wide) > 0.05 && await get('r.shots') === shots + 1, [wide, await get('r.kap.fov')])
}

if (part === 'cameras') {
  await hoist()
  await sim(page, 1.5)
  await take('camera')
  const shots = await get<number>('r.shots')
  // As XRift draws the player: headless for their own eyes, whole for everybody else's.
  const head = await get<number>(`(() => { const lens = { layers: null }; const gl = r.root.__r3f.root.getState().gl, draw = gl.render
    let seen = -1; gl.render = function (scene, camera) { if (camera !== ${camera} && Math.abs(camera.aspect - 16 / 9) < 0.01) seen = camera.layers.mask; return draw.call(this, scene, camera) }
    window.seenBy = () => { gl.render = draw; return seen }; return 0 })()`)
  await drawn(); await page.waitForTimeout(2500)
  const mask = await page.evaluate('window.seenBy()') as number
  check('players have their heads in its picture', head === 0 && (mask & (1 << 10)) !== 0 && (mask & (1 << 9)) === 0, mask)
  // A second kite with a camera: two clicks go from one to the other, and take no photograph.
  await push(page, 'kitelab-kite-add')
  await page.waitForTimeout(300)
  await hang(page)
  await page.waitForFunction('window.kitelab.cameras === 2', undefined, { timeout: 5000 }).catch(() => undefined)
  // Up into the sky, where no button is aimed at: one would have the click. The first click moves the
  // headless mouse, and with it the view, so that is done beforehand.
  await page.mouse.move(320, 180)
  await turn(0, -450)
  await drawn(); await page.waitForTimeout(400)
  check('nothing but sky is aimed at', await until('r.aimed === null'), await get('r.aimed?.userData.id'))
  const owner = () => get<string>(`(() => { let t = r.root, hit = ''; t.traverse((o) => { if (typeof o.text === 'string' && /^じぶん \\dつめ$/.test(o.text)) hit = o.text }); return hit })()`)
  const reads = (n: number) => until(`(() => { let t = r.root, hit = false; t.traverse((o) => { hit ||= o.text === 'じぶん ${n}つめ' }); return hit })()`)
  await reads(2)
  const showing = await owner()
  // In one go: sent one by one, they come too far apart when the computer is busy.
  await page.mouse.dblclick(320, 180)
  await reads(1); await page.waitForTimeout(1200)
  check('two clicks go to the other camera', showing === 'じぶん 2つめ' && await owner() === 'じぶん 1つめ' && await get('r.shots') === shots, [showing, await owner(), await get('r.shots')])
  // The board stays with the first until the holder has their picture put up there for all.
  const words = () => get<string>(`(() => { let t = r.root, w = ''; t.traverse((o) => { if (o.userData.id === 'kitelab-kap-whose') o.parent.traverse((c) => { if (typeof c.text === 'string') w += c.text }) }); return w })()`)
  const castable = () => until(`(() => { let hit = false; r.root.traverse((o) => { hit ||= o.userData.id === 'kitelab-kap-cast' }); return hit })()`)
  const kept = await words(), offered = await castable()
  await push(page, 'kitelab-kap-cast')
  for (let i = 0; i < 24 && !/1つめ/.test(await words()); i += 1) await page.waitForTimeout(250)
  check('what the transmitter shows can be put on the board', /2つめ/.test(kept) && offered && /1つめ/.test(await words()), [kept, offered, await words()])
  // The clicks may have turned the view on to a button, which would have the next one: back to the sky.
  for (let i = 0; i < 6 && !(await get('r.aimed === null')); i += 1) { await turn(0, -200); await drawn(); await page.waitForTimeout(300) }
  await page.mouse.click(320, 180)
  await until(`r.shots > ${shots}`)
  check('one still takes a photograph', await get('r.shots') === shots + 1, await get('[r.shots, r.aimed?.userData.id, r.flights.map((f) => [f.kap.out, f.session.phase]), r.tool, !!document.pointerLockElement]'))
  await push(page, 'kitelab-kite-which')
  await page.keyboard.press('g')
  await page.waitForTimeout(300)
  for (const id of ['camera', 'camera', 'apply']) { await push(page, `kitelab-kite-${id}`); await page.waitForTimeout(150) }
  await page.waitForFunction('!window.kitelab.kap.out', undefined, { timeout: 5000 }).catch(() => undefined)
  check('it can be taken off in flight', await get('r.design.camera === "none" && s.phase === "flying" && !r.kap.out'), await get('[r.design.camera, s.phase]'))
}

if (part === 'edge') {
  // Walking on and on: the hollow ends somewhere, and nobody falls off or looks over its rim.
  await page.keyboard.down('Shift'); await page.keyboard.down('w')
  let far = 0, still = 0
  for (let i = 0; i < 900 && still < 12; i += 1) { await page.waitForTimeout(100); const [x, , z] = await eye(), now = Math.hypot(x!, z!); still = now > 100 && now - far < 0.05 ? still + 1 : 0; far = Math.max(far, now) }
  await page.keyboard.up('w'); await page.keyboard.up('Shift')
  check('the field has an end', far > 190 && far < 224, far)
  await page.screenshot({ path: `${out}/tools-10-edge.png` })
}

if (part === 'home') {
  await take('glasses')
  // Off across the field, there to let go of them.
  await turn(700, 0)
  await page.keyboard.down('w')
  for (let i = 0; i < 300; i += 1) { const [x, , z] = await eye(); if (Math.hypot(x!, z!) > 26) break; await page.waitForTimeout(60) }
  await page.keyboard.up('w')
  await page.keyboard.press('g')
  await page.waitForTimeout(300)
  check('nothing stands in the way out there', await get(`${find('kitelab-home')} === null`))
  // A look at the ground before the feet.
  await turn(0, 420)
  await page.waitForFunction(`(() => { const r = window.kitelab; return ${find('kitelab-home')} !== null })()`, undefined, { timeout: 15_000 }).catch(() => undefined)
  check('looking down brings the ways back', await get(`${find('kitelab-home')} !== null && ${find('kitelab-call')} !== null`))
  await page.waitForTimeout(400)
  await page.screenshot({ path: `${out}/tools-4-feet.png` })
  await push(page, 'kitelab-call')
  await sim(page, 0.5)
  const [ex, , ez] = await eye(), [rx, ry, rz] = await get<number[]>('r.reel.getWorldPosition(r.tip.clone()).toArray()')
  check('it brings the reel within reach', Math.hypot(rx! - ex!, rz! - ez!) < 1.6 && ry! > 0.8, [ex, ez, rx, ry, rz])
  await sim(page, 1)
  const away = await get<number>('Math.hypot(r.render.position.x - r.tip.x, r.render.position.z - r.tip.z)')
  check('and the kite with it', away < 13, away)
  await page.waitForFunction(`(() => { const r = window.kitelab; return ${find('kitelab-home')} !== null })()`, undefined, { timeout: 15_000 }).catch(() => undefined)
  await push(page, 'kitelab-home')
  await page.waitForTimeout(700)
  const [hx, , hz] = await eye()
  check('the player goes back to the start', Math.hypot(hx!, hz! - 1.6) < 0.6, [hx, hz])
  await push(page, 'kitelab-recall')
  await sim(page, 1)
  const reel = await get<number[]>('r.reel.getWorldPosition(r.tip.clone()).toArray()'), glasses = await all('glasses')
  check('the reel goes back to its place, and tools left about are cleared away', Math.hypot(reel[0]!, reel[2]!) < 0.1 && glasses.length === 1 && Math.hypot(glasses[0]!.at[0]! - onTable(-0.3, 0.02).x, glasses[0]!.at[2]! - onTable(-0.3, 0.02).z) < 0.1, [reel, glasses])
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
    await reach(`${find((await waiting(tool)).id)}.getWorldPosition(new V())`)
    for (let i = 0; i < 4 && await get('r.tool') !== tool; i += 1) {
      await button('squeeze', 0); await page.waitForTimeout(250); await button('squeeze', 1); await page.waitForTimeout(500)
    }
  }
  /** Turned in every direction about the fist, how far does the thing itself wander off? */
  const wander = async (tool: string) => {
    const { id } = (await all(tool))[0]!, spots: number[] = []
    const old = await page.evaluate('[...window.headset.controllers.right.quaternion.quat ?? (({ x, y, z, w }) => [x, y, z, w])(window.headset.controllers.right.quaternion)]') as number[]
    for (const [x, y, z] of [[0, 0, 0], [0.5, 0, 0], [-0.5, 0, 0], [0, 0.5, 0], [0, 0, 0.6]] as const) {
      const w = Math.sqrt(1 - x * x - y * y - z * z)
      await page.evaluate(`window.headset.controllers.right.quaternion.set(${x}, ${y}, ${z}, ${w})`)
      await page.waitForTimeout(350)
      spots.push(await get<number>(`(() => { const o = ${find(id)}, box = o.position.clone(), n = o.position.clone().set(0, 0, 0); let c = 0
        o.traverse((m) => { if (m.isMesh && m.material.opacity !== 0) { n.add(m.getWorldPosition(box)); c += 1 } }); return n.divideScalar(c).distanceTo(r.hands.right.position) })()`))
    }
    await page.evaluate(`window.headset.controllers.right.quaternion.set(${old.join()})`)
    return spots
  }
  await grab('camera')
  check('the transmitter is taken in the hand', await get('r.tool === "camera"'), await get('r.tool'))
  const swing = await wander('camera')
  check('it turns about the hand', Math.max(...swing) < 0.12, swing)
  await sim(page, 2)
  const pan = await get<number>('r.kap.pan')
  await page.evaluate(`(() => { const q = window.headset.controllers.right.quaternion, a = 0.4, c = Math.cos(a), s = Math.sin(a)
    q.set(c * q.x + s * q.z, c * q.y + s * q.w, c * q.z - s * q.x, c * q.w - s * q.y) })()`)
  await sim(page, 1.5)
  check('turning it alone changes nothing', Math.abs(Math.sin((await get<number>('r.kap.pan') - pan) / 2)) < 0.08, [pan, await get('r.kap.pan')])
  await button('trigger', 1)
  await sim(page, 3)
  const turned = await get<number>('r.kap.pan') - pan
  const aside = await get<number>(`(() => { const o = ${find((await all('camera'))[0]!.id)}, V = r.tip.constructor, d = new V(0, 0, -1).applyQuaternion(o.getWorldQuaternion(r.hudPose?.quaternion.clone() ?? o.quaternion.clone())), a = Math.atan2(-d.x, -d.z) - r.kap.pan; return Math.atan2(Math.sin(a), Math.cos(a)) })()`)
  check('with the trigger held, the camera looks where it points', Math.abs(aside) < 0.2, [aside, turned])
  await button('trigger', 0)
  const was = await get<number>('r.kap.goal.fov'), stick = (x: number, y: number) => page.evaluate(`window.headset.controllers.right.updateAxes('thumbstick', ${x}, ${y})`)
  await stick(0, -1); await sim(page, 0.7); await stick(0, 0); await sim(page, 0.3)
  const near = await get<number>('r.kap.goal.fov')
  await stick(0, 1); await sim(page, 2); await stick(0, 0)
  check('the right stick zooms, both ways', near < was - 8 && await get<number>('r.kap.goal.fov') > near + 8, [was, near, await get('r.kap.goal.fov')])
  // Held up before the face, as one would to look at it.
  await page.evaluate(`(() => { const h = window.headset, c = h.controllers.right, q = h.quaternion, a = 0.3
    c.position.set(h.position.x + 0.05, h.position.y - 0.12, h.position.z - 0.42); c.quaternion.set(Math.sin(a), 0, 0, Math.cos(a)) })()`)
  await sim(page, 1)
  await page.screenshot({ path: `${out}/tools-5-vr.png` }).catch(() => undefined)
  check('and that hand takes nothing else', await get('r.offHands.right.mode === null'), await get('r.offHands.right.mode'))
  await button('squeeze', 0)
  await page.waitForTimeout(500)
  await grab('glasses')
  const sway = await wander('glasses')
  check('so do the binoculars', Math.max(...sway) < 0.08, sway)
  await reach(`${camera}.localToWorld(new V(0, -0.05, -0.15))`)
  await page.waitForTimeout(900)
  check('binoculars work held to the eyes', await get('r.tool === "glasses"'), await get('r.tool'))
  await page.screenshot({ path: `${out}/tools-6-vr-glasses.png` }).catch(() => undefined)
}
{ const [, high] = await eye(); check('the player still stands on the ground', high! > 0.9 && high! < 2.4, high) }
check('no errors', errors.length === 0, errors.slice(0, 5))
await browser.close()
