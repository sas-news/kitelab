import { describe, expect, it } from 'vitest'
import { applyStickDeadzone, ControlMapper, REEL_CLICK_METERS, REEL_CLICK_SPEED } from '../../src/platform/controls'

const frame = (overrides: Partial<Parameters<ControlMapper['map']>[0]> = {}) => ({
  delta: 1 / 60,
  maxReelSpeed: 6,
  brakeToggle: false,
  keys: new Set<string>(),
  ...overrides,
})

describe('unified controls', () => {
  it('maps one click to a deterministic 0.5 m reel pulse', () => {
    const mapper = new ControlMapper()
    mapper.triggerReelStep('out')
    let distance = 0
    for (let i = 0; i < 60; i += 1) distance += mapper.map(frame()).reelSpeed / 60
    expect(REEL_CLICK_METERS).toBe(0.5)
    expect(REEL_CLICK_SPEED).toBe(2)
    expect(distance).toBeCloseTo(0.5, 10)
    expect(mapper.map(frame()).reelSpeed).toBe(0)
  })

  it('uses spring-return arrows and never commands attitude', () => {
    const mapper = new ControlMapper()
    const held = mapper.map(frame({ keys: new Set(['ArrowUp']) }))
    expect(held.reelSpeed).toBe(-3)
    expect(held.lineGuide).toBe(0)
    expect(held.trim).toBe(0)
    expect(mapper.map(frame()).reelSpeed).toBe(0)
  })

  it('maps VR stick to reel, left trigger to brake, and right trigger to tug', () => {
    const mapper = new ControlMapper()
    const result = mapper.map(frame({
      left: { stickY: -1, trigger: 0.8 },
      right: { stickY: 0, trigger: 0.5 },
    }))
    expect(result.reelSpeed).toBeCloseTo(1, 10)
    expect(result.brake).toBeCloseTo(0.8, 10)
    expect(result.lineGuide).toBe(0)
    expect(result.trim).toBe(0)
    expect(mapper.map(frame()).reelSpeed).toBe(0)
  })

  it('ignores stick drift and lets continuous input cancel a click pulse', () => {
    expect(applyStickDeadzone(0.1)).toBe(0)
    expect(applyStickDeadzone(-1)).toBe(-1)
    expect(applyStickDeadzone(Number.NaN)).toBe(0)
    const mapper = new ControlMapper()
    mapper.triggerReelStep('out')
    const result = mapper.map(frame({ keys: new Set(['ArrowUp']) }))
    expect(result.reelSpeed).toBe(-3)
    expect(mapper.map(frame()).reelSpeed).toBe(0)
  })

  it('STOP clears the pulse and brake can be toggled independently', () => {
    const mapper = new ControlMapper()
    mapper.triggerReelStep('out')
    mapper.stop()
    expect(mapper.map(frame({ brakeToggle: true })).reelSpeed).toBe(0)
    expect(mapper.map(frame({ brakeToggle: true })).brake).toBe(1)
  })
})
