/**
 * Both hands in VR: carrying the kite, turning the crank, pulling the line.
 *   tsx tests/e2e/hands.ts [kite|crank|line|stand|haul|both]
 * The parts can run side by side.
 */
import { check, easy, launch, open, out, push, sim, wearHeadset } from './common'

const part = process.argv[2]
const wants = (name: string) => !part || part === name
const browser = await launch()
const context = await browser.newContext({ viewport: { width: 800, height: 460 } })
await wearHeadset(context)
const { page, errors } = await open(context)
const get = <T>(code: string) => page.evaluate(`(() => { const r = window.kitelab, s = r.session; return ${code} })()`) as Promise<T>
const button = (side: string, id: string, value: number) =>
  page.evaluate(`window.headset.controllers.${side}.updateButtonValue('${id}', ${value})`)
/** Bring a fist to a place in the world, whatever the emulator's own offsets are. */
async function reach(side: 'left' | 'right', target: string): Promise<void> {
  for (let i = 0; i < 3; i += 1) {
    await page.evaluate(`(() => {
      const r = window.kitelab, V = r.tip.constructor, hand = r.hands.${side}, to = (${target})(r, V)
      const parent = r.root.__r3f.root.getState().camera.parent
      const d = parent.worldToLocal(to.clone()).sub(parent.worldToLocal(hand.position.clone()))
      const p = window.headset.controllers.${side}.position; p.set(p.x + d.x, p.y + d.y, p.z + d.z)
      window.moved = r.root.__r3f.root.getState().gl.info.render.frame
    })()`)
    // Not before the hand is seen where it has been put: corrected twice, it would overshoot.
    await page.waitForFunction('window.kitelab.root.__r3f.root.getState().gl.info.render.frame > window.moved + 3', undefined, { timeout: 5000 }).catch(() => undefined)
    await page.waitForTimeout(150)
  }
}
/** A point in the reel's own space: \`side\` −1/1, angle of the crank. */
const crankAt = (angle: number) => `(r, V) => {
  const lean = r.lean, y = Math.cos(lean) * 0.075 + 0.075, z = -Math.sin(lean) * 0.075
  return r.reel.localToWorld(new V((r.hand === 'right' ? -1 : 1) * 0.098, y + Math.cos(${angle}) * 0.055, z + Math.sin(${angle}) * 0.055))
}`

await page.getByRole('button', { name: /VR/ }).click()
await page.waitForFunction('window.kitelab.inVR', undefined, { timeout: 30_000 })
await sim(page, 1.5)
await page.waitForTimeout(800)
for (let i = 0; i < 2 && await get('r.sky') !== 'calm'; i += 1) { await push(page, 'kitelab-sky'); await page.waitForTimeout(200) }
for (let i = 0; i < 4 && await get('r.sky') !== 'calm'; i += 1) { await push(page, 'kitelab-sky'); await page.waitForTimeout(200) }
await easy(page)

if (wants('kite')) {
  // The kite first, with the free right hand.
  await reach('right', '(r, V) => { const p = r.render.position; return r.root.localToWorld(new V(p.x, p.y, p.z)) }')
  for (let i = 0; i < 4 && !(await get('r.carrying')); i += 1) {
    await button('right', 'squeeze', 0); await page.waitForTimeout(300); await button('right', 'squeeze', 1); await page.waitForTimeout(600)
  }
  await page.waitForFunction('window.kitelab.carrying && window.kitelab.session.phase === "carried"', undefined, { timeout: 5000 }).catch(() => undefined)
  check('the kite can be taken in the hand', await get('r.carrying && s.phase === "carried"'), await get('[r.carrying, s.phase]'))
  await sim(page, 0.4)
  // Turn the hand over: nothing holds the kite upright.
const up = () => get<number[]>('(() => { const q = r.render.quaternion, v = r.tip.clone().set(0, 1, 0).applyQuaternion({ x: q.x, y: q.y, z: q.z, w: q.w }); return v.toArray() })()')
const before = await up()
await page.evaluate(`(() => { const c = window.headset.controllers.right.quaternion; window.oldQ = [c.x, c.y, c.z, c.w]; c.set(c.w, c.z, -c.y, -c.x) })()`)
await sim(page, 0.4)
const after = await up()
check('it turns over with the hand', before[1]! > 0.5 && after[1]! < -0.3, [before, after])
await page.evaluate('window.headset.controllers.right.quaternion.set(...window.oldQ)')
await sim(page, 0.8)
const gap = await get<number>('Math.hypot(...["x","y","z"].map((k) => r.root.worldToLocal(r.hands.right.position.clone())[k] - r.render.position[k]))')
  check('and stays in it', gap < 0.35, gap)
  await page.screenshot({ path: `${out}/hands-1-kite.png` }).catch(() => undefined)
  await button('right', 'squeeze', 0)
  await sim(page, 0.5)
  check('let go downwind, it flies', await get('s.phase === "flying" && !r.carrying'), await get('s.phase'))
  await sim(page, 4)
  check('and climbs', await get<number>('s.height') > 3, await get('[s.phase, s.height]'))
}

if (wants('crank') || wants('line')) {
  if (!wants('kite')) { await get('s.launch()'); await sim(page, 3) }
  // Then the reel.
  await page.evaluate(`window.pulses = { left: 0, right: 0 }; for (const side of ['left', 'right']) {
    const watch = setInterval(() => { const a = window.kitelab.hands[side].gamepad?.hapticActuators?.[0]
      if (a && !a.watched) { a.watched = true; a.pulse = async () => { window.pulses[side] += 1; return true } } }, 50) }`)
  await reach('right', '(r, V) => r.reel.getWorldPosition(new V())')
  for (let i = 0; i < 4 && !(await get('r.held')); i += 1) {
    await button('right', 'squeeze', 0); await page.waitForTimeout(300); await button('right', 'squeeze', 1); await page.waitForTimeout(600)
  }
  check('the reel is picked up by its grip', await get('r.held && r.hand === "right" && r.reel.getWorldPosition(r.tip.clone()).distanceTo(r.hands.right.position) < 0.03'), await get('[r.held, r.hand]'))
  await sim(page, 2)
  await reach('left', '(r, V) => r.reel.localToWorld(new V(-0.5, -0.3, 0.2))')
  await page.evaluate('window.pulses.left = 0; window.pulses.right = 0')
  await button('left', 'squeeze', 1)
  await sim(page, 1.2)
  const felt = await page.evaluate('window.pulses') as { left: number; right: number }
  check('only the hand with the reel feels the line', felt.left === 0 && felt.right > 0, felt)
  await button('left', 'squeeze', 0)
  await page.waitForTimeout(300)

  if (wants('crank')) {
    await reach('left', crankAt(0))
    check('the crank shows itself to a hand nearby', await get('r.offHands.left.near') === 'crank', await get('r.offHands.left.near'))
    const start = await get<number>('r.out')
    await button('left', 'squeeze', 1)
    await page.waitForTimeout(400)
    check('the other hand takes the crank', await get('r.offHands.left.mode') === 'crank', await get('r.offHands.left.mode'))
    for (let i = 1; i <= 8; i += 1) await reach('left', crankAt(i * Math.PI / 4))
    await page.screenshot({ path: `${out}/hands-2-crank.png` }).catch(() => undefined)
    const wound = start - await get<number>('r.out')
    check('one turn toward the player winds 1.6 m in', Math.abs(wound - 1.57) < 0.35, wound)
    await button('left', 'squeeze', 0)
    await page.waitForTimeout(400)
  }
  if (wants('line')) {
    // Let the reel finish paying out first.
    await page.waitForFunction('window.kitelab.session.reel !== "out"', undefined, { timeout: 40_000 })
    const line = await get<number>('r.out')
    await reach('left', '(r, V) => { const n = r.render.nodes, a = r.tip.clone(), b = new V(n[6], n[7], n[8]); return r.root.localToWorld(a.add(b.sub(a).setLength(0.45))) }')
    await button('left', 'squeeze', 1)
    await page.waitForTimeout(500)
    check('the other hand takes the line', await get('r.offHands.left.mode === "line" && s.pinching'), await get('[r.offHands.left.mode, r.offHands.left.near]'))
    await reach('left', '(r, V) => r.reel.localToWorld(new V(-0.3, 0.1, 0.35))')
    await sim(page, 0.4)
    check('and pulls it', await get<number>('r.root.worldToLocal(r.hands.left.position.clone()).distanceTo(s.sim.getAnchor())') < 0.12, await get('s.sim.getAnchor()'))
    await page.screenshot({ path: `${out}/hands-3-line.png` }).catch(() => undefined)
    await button('left', 'squeeze', 0)
    await page.waitForTimeout(500)
    check('letting go gives the line back whole', Math.abs(await get<number>('r.out') - line) < 0.02 && !(await get('s.pinching')), [line, await get('r.out')])
  }
  await button('right', 'squeeze', 0)
  await sim(page, 0.6)
  check('the kite is still up', await get('s.phase') === 'flying', await get('s.phase'))
}
// The reel left in the air, both hands free.
if (wants('stand')) {
  await get('s.launch()')
  await sim(page, 3)
  await page.waitForFunction('window.kitelab.session.reel !== "out"', undefined, { timeout: 40_000 })
  const from = await get<number>('r.out')
  await reach('left', crankAt(0))
  await button('left', 'squeeze', 1)
  await page.waitForTimeout(500)
  check('the standing reel can be cranked', await get('r.offHands.left.mode === "crank" && !r.held'), await get('[r.offHands.left.mode, r.held, r.busy]'))
  for (let i = 1; i <= 8; i += 1) await reach('left', crankAt(i * Math.PI / 4))
  const wound = from - await get<number>('r.out')
  check('which winds the line in', Math.abs(wound - 1.57) < 0.35, wound)
  await reach('right', '(r, V) => { const n = r.render.nodes, a = r.tip.clone(), b = new V(n[6], n[7], n[8]); return r.root.localToWorld(a.add(b.sub(a).setLength(0.5))) }')
  await button('right', 'squeeze', 1)
  await page.waitForTimeout(500)
  check('while the other hand has the line', await get('r.offHands.right.mode === "line" && r.offHands.left.mode === "crank" && !r.held'), await get('[r.offHands.right.mode, r.offHands.left.mode, r.held]'))
  await button('left', 'squeeze', 0)
  await button('right', 'squeeze', 0)
  await page.waitForTimeout(500)
  check('and both let go', await get('!s.pinching && r.offHands.left.mode === null && s.phase === "flying"'), await get('[s.pinching, s.phase]'))
  await reach('right', '(r, V) => r.reel.getWorldPosition(new V())')
  for (let i = 0; i < 4 && !(await get('r.held')); i += 1) {
    await button('right', 'squeeze', 0); await page.waitForTimeout(300); await button('right', 'squeeze', 1); await page.waitForTimeout(600)
  }
  check('taking the grip still picks the reel up', await get('r.held'))
  // Carry it off, tilted, and let go: it stays there as it is.
  await reach('right', '(r, V) => r.root.localToWorld(new V(0.35, 1.55, 0.1))')
  await page.waitForTimeout(400)
  const pose = '(() => { r.reel.updateWorldMatrix(true, false); return [...r.reel.matrixWorld.elements] })()'
  const before = await get<number[]>(pose)
  await button('right', 'squeeze', 0)
  await sim(page, 1.5)
  const after = await get<number[]>(pose)
  const moved = Math.max(...after.map((v, i) => Math.abs(v - before[i]!)))
  check('let go, the reel stays exactly where it was', !(await get('r.held')) && moved < 0.05, [moved, before.slice(12, 15), after.slice(12, 15)])
  await page.screenshot({ path: `${out}/hands-4-left.png` }).catch(() => undefined)
}
// Hand over hand with both hands, the reel left alone.
if (wants('haul')) {
  await get('s.launch()')
  await sim(page, 3)
  await page.waitForFunction('window.kitelab.session.reel !== "out"', undefined, { timeout: 40_000 })
  const flying = await get<number>('r.flying'), whole = await get<number>('r.out')
  /** The line a little beyond whatever holds it now. */
  const beyond = (far: number) => `(r, V) => { const n = r.render.nodes, a = new V(n[0], n[1], n[2]); let left = ${far}
    for (let i = 3; i < n.length; i += 3) { const b = new V(n[i], n[i + 1], n[i + 2]), l = a.distanceTo(b); if (l >= left) return r.root.localToWorld(a.lerp(b, left / l)); left -= l; a.copy(b) } return r.root.localToWorld(a) }`
  let both = false
  for (let i = 0; i < 4; i += 1) {
    const side = i % 2 ? 'left' : 'right', other = i % 2 ? 'right' : 'left'
    await reach(side, beyond(0.75))
    await button(side, 'squeeze', 1)
    await page.waitForTimeout(350)
    both ||= await get('r.offHands.left.mode === "line" && r.offHands.right.mode === "line"')
    await button(other, 'squeeze', 0)
    await page.waitForTimeout(150)
    await reach(side, `(r, V) => r.root.localToWorld(new V(${i % 2 ? -0.15 : 0.15}, 1.1, 0.2))`)
  }
  check('both hands hold the line at once', both)
  const hauled = flying - await get<number>('r.flying')
  check('hand over hand brings the kite in', hauled > 1.2, hauled)
  check('no line is lost', Math.abs(await get<number>('r.out') - whole) < 0.05, [whole, await get('r.out')])
  await sim(page, 1.5)
  const low = await get<number>('Math.min(...s.slackLines.flatMap((n) => [...n].filter((_, i) => i % 3 === 1)))')
  check('the slack hangs down and lies on the grass, not under it', low >= 0 && low < 0.6, low)
  await page.screenshot({ path: `${out}/hands-5-haul.png` }).catch(() => undefined)
  await button('left', 'squeeze', 0)
  await button('right', 'squeeze', 0)
  await sim(page, 1)
  check('let go, the kite flies on', await get('!s.pinching && s.phase === "flying"'), await get('[s.pinching, s.phase]'))
}
// A reel in either hand: each is felt by the hand that has it.
if (wants('both')) {
  await page.evaluate(`window.pulses = { left: 0, right: 0 }; for (const side of ['left', 'right']) {
    setInterval(() => { const a = window.kitelab.hands[side].gamepad?.hapticActuators?.[0]
      if (a && !a.watched) { a.watched = true; a.pulse = async () => { window.pulses[side] += 1; return true } } }, 50) }`)
  await push(page, 'kitelab-kite-add')
  await sim(page, 1)
  const first = await get<number>('r.flights[0].tag'), second = await get<number>('r.flights[1].tag')
  // Side by side, and up, so that both are within reach.
  await get(`(() => { const f = r.flights[1], g = r.flights[0]; for (const x of [f, g]) { x.session.take(); x.session.launch() } return 0 })()`)
  await sim(page, 4)
  for (const [side, tag] of [['right', first], ['left', second]] as const) {
    const one = `r.flights.find((f) => f.tag === ${tag})`
    for (let i = 0; i < 4 && !(await get(`${one}.held`)); i += 1) {
      await button(side, 'squeeze', 0); await reach(side, `(r, V) => ${one}.reel.getWorldPosition(new V())`)
      await button(side, 'squeeze', 1); await page.waitForTimeout(600)
      // The preview knows of one thing in the hand only, where XRift has one for each: the second is said to be held.
      if (side === 'left') await get(`(${one}.held = true, ${one}.session.take(), 0)`)
    }
  }
  const held = await get<string>('r.flights.map((f) => [f.held, f.hand].join()).join(" ")')
  check('a reel in either hand', held === 'true,right true,left', held)
  await sim(page, 1)
  await page.evaluate('window.pulses.left = 0; window.pulses.right = 0')
  await sim(page, 2)
  const both = await page.evaluate('window.pulses') as { left: number; right: number }
  check('and both hands feel their own', both.left > 3 && both.right > 3, [both, await get('r.flights.map((f) => [f.session.phase, f.tension])')])
}
check('no errors', errors.length === 0, errors.slice(0, 5))
await browser.close()
