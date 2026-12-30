/** Two players in one instance, stood in for by two tabs. `tsx tests/e2e/together.ts` */
import { hang, check, easy, launch, open, out, push, sim } from './common'

const browser = await launch()
const context = await browser.newContext({ viewport: { width: 480, height: 270 } })
const [one, two] = await Promise.all([open(context, '?peer'), open(context, '?peer')])
const get = <T>(p: typeof one, code: string) => p.page.evaluate(`(() => { const r = window.kitelab, s = r.session; return ${code} })()`) as Promise<T>
/** What is drawn of the others: every group carrying a kite that is not our own. */
for (const p of [one, two]) await p.page.waitForFunction('window.kitelab.others === 1', undefined, { timeout: 30_000 }).catch(() => undefined)
const apart = '(() => { const q = [...r.peers.values()][0]; return q ? Math.hypot(q.tip.x - r.tip.x, q.tip.z - r.tip.z) : 0 })()'
for (let i = 0; i < 40 && (await get<number>(one, apart) < 0.6 || await get<number>(two, apart) < 0.6); i += 1) await one.page.waitForTimeout(250)
check('the reels wait side by side, for both to see', await get<number>(one, apart) > 0.6 && await get<number>(two, apart) > 0.6, [await get(one, apart), await get(two, apart)])
await two.page.screenshot({ path: `${out}/together-wait.png` }).catch(() => undefined)

for (let i = 0; i < 5 && await get(one, 'r.sky') !== 'calm'; i += 1) { await push(one.page, 'kitelab-sky'); await one.page.waitForTimeout(250) }
for (const p of [one, two]) await easy(p.page)
await two.page.waitForFunction('window.kitelab.sky === "calm"', undefined, { timeout: 10_000 }).catch(() => undefined)
await sim(two.page, 1)
check('the sky is shared', await get(two, 'r.sky') === 'calm', await get(two, 'r.sky'))
const [a, b] = await Promise.all([one, two].map((p) => get<number>(p, '(s.sim.time + r.wind.clock) - (Date.now() / 1000 % 604800)')))
check('and so is the clock of its wind', Math.abs(a! - b!) < 0.5, [a, b])

for (const id of ['shape', 'shape', 'color', 'apply']) { await push(one.page, `kitelab-kite-${id}`); await one.page.waitForTimeout(150) }
check('the workshop puts the new kite on the line', await get(one, 'r.kite === "rokkaku" && r.design.color === 1'), await get(one, 'r.design'))
await hang(one.page)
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
await two.page.waitForFunction('window.kitelab.shots === 1', undefined, { timeout: 8000 }).catch(() => undefined)
check('and photograph with it', await get(two, 'r.shots') === 1, await get(two, '[r.shots, r.cameras, [...r.peers.values()].map((p) => p.kap.out)]'))

// The board shows everybody the same camera, and the time of day is one for all.
const row = (p: typeof one, id: string) => get<string>(p, `(() => { let t = r.root, words = ''; while (t.parent) t = t.parent; t.traverse((o) => { if (o.userData.id === '${id}') o.parent.traverse((c) => { if (typeof c.text === 'string') words += c.text + '|' }) }); return words })()`)
const second = await get<number>(one, 'r.active.tag')
await push(one.page, 'kitelab-kite-add')
await one.page.waitForTimeout(300)
await hang(one.page)
// One that has never been up is not told of.
// A new reel is still settling at its place, which forgets the word to let go; and then it waits for its wind.
for (let i = 0; i < 40 && await get(one, 'r.chosen.session.phase') !== 'flying'; i += 1) { await get(one, 'r.chosen.session.launch()'); await one.page.waitForTimeout(1000) }
await two.page.waitForFunction('window.kitelab.cameras === 2', undefined, { timeout: 15_000 }).catch(() => undefined)
for (const p of [one, two]) for (let i = 0; i < 40 && await row(p, 'kitelab-kap-whose') === ''; i += 1) await p.page.waitForTimeout(250)
check('both boards offer the two cameras', await row(one, 'kitelab-kap-whose') !== '' && await row(two, 'kitelab-kap-whose') !== '', await get(two, '[r.cameras, [...r.peers.values()].map((p) => [p.nth, p.of])]'))
const nth = async (p: typeof one) => /2つめ/.test(await row(p, 'kitelab-kap-whose')) ? 2 : 1
const agree = async () => { for (let i = 0; i < 20 && await nth(one) !== await nth(two); i += 1) await one.page.waitForTimeout(250); return [await nth(one), await nth(two)] }
const first = await agree()
await push(two.page, 'kitelab-kap-whose')
for (let i = 0; i < 40 && (await nth(one) === first[0] || await nth(two) === first[1]); i += 1) await two.page.waitForTimeout(250)
const then = await agree()
check('whoever turns the board to another camera turns it for all', first[0] === first[1] && then[0] === then[1] && first[0] !== then[0], [first, then])
await push(two.page, 'kitelab-hour')
for (let i = 0; i < 40 && !((await row(one, 'kitelab-hour')).includes('夕方') && (await row(two, 'kitelab-hour')).includes('夕方')); i += 1) await one.page.waitForTimeout(250)
check('and the hour', (await row(one, 'kitelab-hour')).includes('夕方') && (await row(two, 'kitelab-hour')).includes('夕方'), [await row(one, 'kitelab-hour'), await row(two, 'kitelab-hour')])
// Back to the kite that is up, for what follows.
await get(one, `(() => { const f = r.flights.find((v) => v.tag === ${second}); for (let i = 0; i < 3 && r.active !== f; i += 1) { Object.assign(r, { active: f, chosen: f }); r.refresh() } })()`)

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
// And by the other in the first frame that they have it.
await get(two, `(() => { const note = () => { const f = r.flights.find((f) => f.tag === ${tag}); if (f) window.first = f.session.height; else requestAnimationFrame(note) }; note() })()`)
await takeIt(two)
const high = await one.page.evaluate('window.last') as number
await one.page.waitForFunction(`window.kitelab.peers.has(${tag})`, undefined, { timeout: 5000 }).catch(() => undefined)
check('it can be taken in the hand', await owns(two) && !await sees(two) && !await owns(one) && await sees(one), [await owns(two), await sees(two), await owns(one), await sees(one)])
check('and there is one of it, for both', await reels(one, tag) === 1 && await reels(two, tag) === 1, [await reels(one, tag), await reels(two, tag)])
const now = await two.page.evaluate('window.first ?? 0') as number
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
const pinched = () => get<number>(one, `${flying}.session.grips.length`)
for (let i = 0; i < 40 && await pinched() !== 1; i += 1) await one.page.waitForTimeout(250)
check('and its owner feels it', await pinched() === 1, await pinched())
await two.page.screenshot({ path: `${out}/together-pull.png` }).catch(() => undefined)
await two.page.keyboard.press('g')
await two.page.waitForTimeout(1200)
check('until it is let go', !await get(two, 'r.pulls.has("flat")') && await pinched() === 0, await pinched())

// "Have a look at this": whoever stands by sees on a transmitter what its holder does, not what the board shows.
const lying = `(() => { let hit; r.root.traverse((o) => { if (Object.values(o.userData).includes('kitelab-camera-0')) hit ??= o }); return hit.getWorldPosition(r.tip.clone()) })()`
await lock(one)
for (let i = 0; i < 6 && await get(one, 'r.tool') !== 'camera'; i += 1) { await face(one, lying); await one.page.waitForTimeout(400); await one.page.keyboard.press('g'); await one.page.waitForFunction('window.kitelab.tool === "camera"', undefined, { timeout: 3000 }).catch(() => undefined) }
// The label follows some frames later, and frames are slow here.
await one.page.waitForTimeout(3000)
/** The number on the transmitter, as this player sees it. */
const label = async (p: Player) => Number((await get<string>(p, `(() => { let w = ''; r.root.traverse((o) => { if (typeof o.text === 'string' && / [123]つめ$/.test(o.text) && o.fontSize < 0.02) w = o.text }); return w })()`)).at(-3))
const settles = async (p: Player, n: number) => { for (let k = 0; k < 24 && await label(p) !== n; k += 1) await p.page.waitForTimeout(250); return label(p) }
const held = await label(one), shown = 3 - held
for (let i = 0; i < 3 && await nth(two) !== shown; i += 1) { await push(one.page, 'kitelab-kap-whose'); for (let k = 0; k < 20 && await nth(two) !== shown; k += 1) await one.page.waitForTimeout(250) }
await lock(two)
// With few frames a second the turning overshoots: make sure of where they look.
const gaze = () => get<number>(two, `${lying}.sub(${camera}.getWorldPosition(r.tip.clone())).normalize().dot(${camera}.getWorldDirection(r.tip.clone()))`)
await two.page.waitForTimeout(500)
for (let i = 0; i < 12 && await gaze() < 0.95; i += 1) { await lock(two); await face(two, lying); await two.page.waitForTimeout(1000) }
// Near enough to look at something in somebody's hand.
const farOff = () => get<number>(two, `${lying}.distanceTo(${camera}.getWorldPosition(r.tip.clone()))`)
for (let i = 0; i < 30 && await farOff() > 3; i += 1) { await two.page.keyboard.down('w'); await two.page.waitForTimeout(120); await two.page.keyboard.up('w'); await two.page.waitForTimeout(150) }
for (let i = 0; i < 12 && await gaze() < 0.95; i += 1) { await lock(two); await face(two, lying); await two.page.waitForTimeout(1000) }
const aside = await settles(two, shown)
// Tabs do not pass on who holds what, as XRift does: say so by hand.
await get(two, "r.toolsHeld.add('kitelab-camera-0')")
const seen = await settles(two, held)
check("somebody else's transmitter shows what its holder sees", await get(one, 'r.tool') === 'camera' && aside === shown && seen === held, [await get(one, 'r.tool'), held, shown, aside, seen, await get(two, `${lying}.distanceTo(${camera}.getWorldPosition(r.tip.clone()))`), await gaze()])
await get(two, "r.toolsHeld.delete('kitelab-camera-0')")

// A line that snaps is seen to snap: the kite stays, no longer tied to the reel.
if (await get(one, `${flying}.session.phase`) !== 'flying') { await get(one, `${flying}.session.launch()`); await sim(one.page, 5) }
await one.page.waitForTimeout(600)
await get(one, `${flying}.session.sim.cut = true`)
const loose = `(() => { const q = window.kitelab.peers.get(${tag}); return q && q.ready && q.cut && q.start.distanceTo(q.tip) > 1.5 })()`
await two.page.waitForFunction(loose, undefined, { timeout: 8000 }).catch(() => undefined)
check('a snapped line drifts off with its kite for the others too', await two.page.evaluate(loose) === true, await get(two, `[...r.peers.values()].map((q) => [q.tag, q.ready, q.cut, q.start.distanceTo(q.tip)])`))
await two.page.screenshot({ path: `${out}/together-cut.png` }).catch(() => undefined)

// Where the others are is told on asking, and not for long.
const pointed = () => get<string>(two, `(() => { let w = ''; let t = r.root; t.traverse((o) => { if (typeof o.text === 'string' && /Player/.test(o.text) && o.renderOrder === 1100 && o.visible && o.parent.visible) w += o.text }); return w })()`)
const told = async (what: RegExp) => { for (let i = 0; i < 40 && !what.test(await pointed()); i += 1) await two.page.waitForTimeout(200); return pointed() }
check('nobody is pointed out unasked', await pointed() === '', await pointed())
await push(two.page, 'kitelab-where')
const near2 = await told(/Player .*\dm/)
check('asked, it says who is where', /Player .*\dm/.test(near2), near2)
await two.page.screenshot({ path: `${out}/together-where.png` }).catch(() => undefined)
await push(one.page, 'kitelab-portal-town')
await one.page.waitForFunction('window.kitelab.place.id === "town"', undefined, { timeout: 15_000 }).catch(() => undefined)
await push(two.page, 'kitelab-where')
const beyond = await told(/壁の街/)
check('and who is in the other place', /壁の街/.test(beyond) && await get(two, 'r.place.id') === 'field', beyond)
await two.page.waitForTimeout(700)
await two.page.screenshot({ path: `${out}/together-beyond.png` }).catch(() => undefined)
await two.page.waitForFunction('window.kitelab.pointing === 0', undefined, { timeout: 60_000 }).catch(() => undefined)
await two.page.waitForTimeout(300)
check('and then no more', await pointed() === '', await pointed())
await push(two.page, 'kitelab-page'); await two.page.waitForTimeout(300)
await push(two.page, 'kitelab-always')
check('unless one wants it always', /壁の街/.test(await told(/壁の街/)) && await get(two, 'r.pointing') === 0 && !await get(one, 'r.pointAlways'))
await two.page.screenshot({ path: `${out}/together-always.png` }).catch(() => undefined)

await one.page.close()
await two.page.waitForFunction('window.kitelab.others === 0', undefined, { timeout: 20_000 }).catch(() => undefined)
check('it goes when its player does', await get(two, 'r.others') === 0)
check('no errors', one.errors.length + two.errors.length === 0, [...one.errors, ...two.errors].slice(0, 5))
await browser.close()
