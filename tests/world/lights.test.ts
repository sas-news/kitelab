import { usualDesign } from '@kitelab/kpe'
import { describe, expect, it } from 'vitest'
import { addFlight, createRig, lightUp, setKite } from '../../src/rig'
import { resetOwn, SWITCHES } from '../../src/settings'

const lit = (rig: ReturnType<typeof createRig>) => rig.flights.map((f) => f.design.lights)
const flip = SWITCHES.find((s) => s.id === 'night-lights')!.flip

describe('lights on the kites', () => {
  it('come on at night by themselves, on every kite, and go out in the morning', () => {
    const rig = createRig('normal', 5)
    lightUp(rig); expect(lit(rig)).toEqual([false])
    rig.night = true; lightUp(rig); addFlight(rig, usualDesign('delta')); lightUp(rig)
    expect(lit(rig)).toEqual([true, true])
    rig.night = false; lightUp(rig); expect(lit(rig)).toEqual([false, false])
  })
  it('stay as the player wants them', () => {
    const rig = createRig('normal', 5), [flight] = rig.flights
    setKite(flight!, { ...flight!.design, lights: true })
    for (const night of [true, false]) { rig.night = night; lightUp(rig); expect(lit(rig)).toEqual([true]) }
    rig.night = true
    setKite(flight!, { ...flight!.design, lights: false }); lightUp(rig); expect(lit(rig)).toEqual([false])
    flip(rig); flip(rig); lightUp(rig); expect(lit(rig)).toEqual([true])
    flip(rig); lightUp(rig); expect(lit(rig)).toEqual([false])
    resetOwn(rig); lightUp(rig); expect(lit(rig)).toEqual([true])
  })
  it('do not disturb a kite in the air', () => {
    const rig = createRig('calm', 6), s = rig.session
    s.launch(); for (let i = 0; i < 900; i += 1) s.update(1 / 60)
    const { y } = s.sim.getRenderState().position
    rig.night = true; lightUp(rig)
    expect(s.phase).toBe('flying'); expect(s.sim.getRenderState().position.y).toBeCloseTo(y, 5)
    for (let i = 0; i < 600; i += 1) s.update(1 / 60)
    expect(s.phase).toBe('flying')
  })
})
