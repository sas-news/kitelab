import { describe, expect, it } from 'vitest'
import { runKiteLabSelfTests } from '../../src/platform/selftest'

describe('in-world self tests', () => {
  it('passes every numerical smoke test', () => {
    const report = runKiteLabSelfTests()
    expect(report.results).toHaveLength(10)
    expect(report.passed).toBe(report.total)
    expect(report.results.filter((result) => !result.passed)).toEqual([])
    expect(report.scope).toContain('not real-world validation')
  })

  it('returns details that can be shown in the 3D panel', () => {
    const report = runKiteLabSelfTests()
    for (const result of report.results) {
      expect(result.title.length).toBeGreaterThan(0)
      expect(result.details.length).toBeGreaterThan(0)
    }
  })
})
