import { describe, expect, it } from 'vitest'
import {
  classifyMissionBand,
  computeEdasDelta,
  computeEdasPercent,
  computeMissionAttainmentIndex,
} from './growthHelpers'

describe('expectation-delivery alignment & vision-mission scorecard helpers', () => {
  it('computes EDAS percentage on the 4-point agreement scale and mid-to-end growth delta', () => {
    expect(computeEdasPercent([4, 4, 4, 4])).toBe(100)
    expect(computeEdasPercent([3, 3, 4, 2])).toBe(75)
    expect(computeEdasPercent([])).toBe(0)

    expect(computeEdasDelta(68.5, 86.0)).toBe(17.5)
    expect(computeEdasDelta(72.0, null)).toBeNull()
  })

  it('computes weighted Mission Attainment Index (0-100%) and classifies institutional band', () => {
    const idx = computeMissionAttainmentIndex([
      { key: 'academic', title: 'Academic Excellence', weight: 30, score_pct: 80, evidence: '' },
      { key: 'uplift', title: 'Student Uplift', weight: 20, score_pct: 70, evidence: '' },
      { key: 'excellence', title: 'High Performers', weight: 15, score_pct: 85, evidence: '' },
      { key: 'alignment', title: 'Mutual Alignment', weight: 20, score_pct: 90, evidence: '' },
      { key: 'calendar', title: 'Calendar Adherence', weight: 15, score_pct: 100, evidence: '' },
    ])
    expect(idx).toBe(83.8)
    expect(classifyMissionBand(idx).label).toBe('Exemplary Alignment')
    expect(classifyMissionBand(58).label).toBe('Developing — Action Needed')
  })
})
