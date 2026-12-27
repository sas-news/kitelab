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
await one.page.waitForFunction('window.kitelab.kap.goal.mode === "free"', undefined, { timeout: 15_000 }).catch(() => undefined)
check('the other player can set it', await get(one, 'r.kap.goal.mode') === 'free' && await get(two, 'r.design.camera') === 'none', await get(one, 'r.kap.goal'))
await push(two.page, 'kitelab-kap-mode')
await two.page.waitForFunction(`(() => { let hit = false; window.kitelab.root.traverse((o) => { hit ||= o.userData.id === 'kitelab-kap-whom' }); return hit })()`, undefined, { timeout: 15_000 }).catch(() => undefined)
// Whoever is in the picture can be chosen: here from the flyer to the one on the ground.
await push(two.page, 'kitelab-kap-whom')
await one.page.waitForFunction('window.kitelab.kap.goal.whom !== ""', undefined, { timeout: 10_000 }).catch(() => undefined)
check('and choose whom it follows', await get(one, 'r.kap.goal.mode === "follow" && r.kap.goal.whom !== ""'), await get(one, 'r.kap.goal'))
await push(two.page, 'kitelab-kap-shoot')
await two.page.waitForTimeout(800)
check('and photograph with it', await get(two, 'r.shots') === 1)

// The reel, left standing, is simply taken in the hand, and the kite goes on flying there.
// At a few frames a second it may have come down by now.
if (await get(one, 's.phase') !== 'flying') { await get(one, 's.launch()'); await sim(one.page, 5) }
type Player = typeof one
/** Everything with this tag in sight of a player: more than one would be a reel too many. */
const reels = (p: Player, tag: number) => get<number>(p, `(() => { let t = r.root, n = 0; while (t.parent) t = t.parent; t.traverse((o) => { if (o.userData.grabbableId === 'kitelab-reel-${tag}' || Object.values(o.userData).includes('kitelab-reel-${tag}')) n += 1 }); return n })()`)
const camera = 'r.root.__r3f.root.getState().camera'
const turn = (p: Player, dx: number, dy: number) => p.page.evaluate(`document.dispatchEvent(new MouseEvent('mousemove', { movementX: ${dx}, movementY: ${dy}, bubbles: true }))`)
async function face(p: Player, spot: string): Promise<void> {
  for (let j = 0; j < 20; j += 1) {
    const a = await get<{ x: number; y: number; behind: boolean }>(p, `(() => { const cam = ${camera}, w = ${spot}; const behind = w.clone().applyMatrix4(cam.matrixWorldInverse).z > 0; w.project(cam); return { x: w.x, y: w.y, behind } })()`)
    if (!a.behind && Math.hypot(a.x, a.y) < 0.02) return
    await turn(p, a.behind ? 300 : Math.round(Math.max(-1.5, Math.min(1.5, a.x)) * 180), a.behind ? 0 : Math.round(-Math.max(-1.5, Math.min(1.5, a.y)) * 110))
    await p.page.waitForTimeout(90)
  }
}
async function lock(p: Player): Promise<void> {
  await p.page.bringToFront()
  if (await p.page.evaluate('!document.pointerLockElement')) await p.page.mouse.click(240, 135)
  await p.page.waitForFunction('document.pointerLockElement', undefined, { timeout: 5000 }).catch(() => undefined)
  await p.page.waitForTimeout(300)
}
const tag = await get<number>(one, 'r.active.tag')
/** Take somebody else's reel by looking at it and pressing G, as with one's own. */
async function takeIt(p: Player): Promise<void> {
  await lock(p)
  const mine = `r.flights.some((f) => f.tag === ${tag} && f.held)`
  for (let i = 0; i < 5 && !await get(p, mine); i += 1) {
    await face(p, `(() => { const q = r.peers.get(${tag}); return r.root.localToWorld((q ? q.tip : r.flights.find((f) => f.tag === ${tag}).tip).clone().add({ x: 0, y: -0.13, z: 0.05 })) })()`)
    await p.page.keyboard.press('g')
    await p.page.waitForTimeout(500)
  }
}
const owns = (p: Player) => get<boolean>(p, `r.flights.some((f) => f.tag === ${tag})`)
const sees = (p: Player) => get<boolean>(p, `r.peers.has(${tag})`)
// Its height is noted by the owner up to the last frame before the other has it: a kite climbs meanwhile.
await get(one, `(() => { const f = r.flights.find((f) => f.tag === ${tag}); const note = () => { if (r.flights.includes(f)) { window.last = f.session.height; requestAnimationFrame(note) } }; note() })()`)
await takeIt(two)
const high = await one.page.evaluate('window.last') as number
await one.page.waitForFunction(`window.kitelab.peers.has(${tag})`, undefined, { timeout: 5000 }).catch(() => undefined)
check('it can be taken in the hand', await owns(two) && !await sees(two) && !await owns(one) && await sees(one), [await owns(two), await sees(two), await owns(one), await sees(one)])
check('and there is one of it, for both', await reels(one, tag) === 1 && await reels(two, tag) === 1, [await reels(one, tag), await reels(two, tag)])
const now = await get<number>(two, `r.flights.find((f) => f.tag === ${tag}).session.height`)
check('and flies on from where it was', Math.abs(now - high) < 8 && now > 3, [high, now])
// Let go, and taken back at once.
await two.page.keyboard.press('g')
await two.page.waitForTimeout(250)
await takeIt(one)
await two.page.waitForFunction(`window.kitelab.peers.has(${tag})`, undefined, { timeout: 5000 }).catch(() => undefined)
check('it can be taken back the moment it is let go', await owns(one) && !await sees(one) && !await owns(two) && await sees(two), [await owns(one), await sees(one), await owns(two), await sees(two)])
await one.page.keyboard.press('g')
await one.page.waitForTimeout(300)

// The other player pulls on the line.
const flying = `r.flights.find((f) => f.tag === ${tag})`
if (await get(one, `${flying}.session.phase`) !== 'flying') { await get(one, `${flying}.session.launch()`); await sim(one.page, 5) }
await lock(two)
for (let i = 0; i < 6 && !await get(two, 'r.pulls.has("flat")'); i += 1) {
  await face(two, `(() => { const q = r.peers.get(${tag}), n = q.render.nodes; const k = 1.1 / Math.max(1.1, q.flying / (n.length / 3 - 1)); return r.root.localToWorld(r.tip.clone().set(n[0] + (n[3] - n[0]) * k, n[1] + (n[4] - n[1]) * k, n[2] + (n[5] - n[2]) * k)) })()`)
  await two.page.waitForTimeout(250)
  await two.page.keyboard.press('g')
  await two.page.waitForTimeout(400)
}
check("somebody else's line can be taken hold of", await get(two, 'r.pulls.has("flat")'))
await one.page.waitForTimeout(500)
const pinched = () => get<number>(one, `${flying}.session.grips.length`)
check('and its owner feels it', await pinched() === 1, await pinched())
await two.page.screenshot({ path: `${out}/together-pull.png` }).catch(() => undefined)
await two.page.keyboard.press('g')
await two.page.waitForTimeout(1200)
check('until it is let go', !await get(two, 'r.pulls.has("flat")') && await pinched() === 0, await pinched())

// A line that snaps is seen to snap: the kite stays, no longer tied to the reel.
if (await get(one, `${flying}.session.phase`) !== 'flying') { await get(one, `${flying}.session.launch()`); await sim(one.page, 5) }
await one.page.waitForTimeout(600)
await get(one, `${flying}.session.sim.cut = true`)
const loose = `(() => { const q = window.kitelab.peers.get(${tag}); return q && q.ready && q.cut && q.start.distanceTo(q.tip) > 1.5 })()`
await two.page.waitForFunction(loose, undefined, { timeout: 8000 }).catch(() => undefined)
check('a snapped line drifts off with its kite for the others too', await two.page.evaluate(loose) === true, await get(two, `[...r.peers.values()].map((q) => [q.tag, q.ready, q.cut, q.start.distanceTo(q.tip)])`))
await two.page.screenshot({ path: `${out}/together-cut.png` }).catch(() => undefined)

await one.page.close()
await two.page.waitForFunction('window.kitelab.others === 0', undefined, { timeout: 20_000 }).catch(() => undefined)
check('it goes when its player does', await get(two, 'r.others') === 0)
check('no errors', one.errors.length + two.errors.length === 0, [...one.errors, ...two.errors].slice(0, 5))
await browser.close()
