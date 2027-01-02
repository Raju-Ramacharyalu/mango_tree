import { describe, expect, it } from 'vitest'
import {
  computePortfolioReadiness,
  computeRecruiterFitScore,
  parseCommaTags,
} from './careerCopoHelpers'

describe('careerCopoHelpers', () => {
  it('parses and deduplicates comma-separated skill tags case-insensitively', () => {
    expect(parseCommaTags('Python, React, python; SQL\nReact')).toEqual(['Python', 'React', 'SQL'])
  })

  it('computes CO-PO weighted Recruiter Fit Score and flags eligibility gaps cleanly', () => {
    const strong = computeRecruiterFitScore({
      poScores: { PO1: 86, PO2: 88, PO3: 90, PO5: 92 },
      targetOutcomes: ['PO2', 'PO3', 'PO5'],
      studentSkills: ['Python', 'React', 'PostgreSQL'],
      requiredSkills: ['Python', 'React'],
      cgpa: 8.6,
      minCgpa: 7.0,
      activeBacklogs: 0,
      maxBacklogs: 0,
      verifiedProjects: 2,
      minVerifiedProjects: 1,
      verifiedAchievements: 3,
    })
    expect(strong.isEligible).toBe(true)
    expect(strong.poMatchPct).toBe(90)
    expect(strong.skillMatchPct).toBe(100)
    expect(strong.fitScore).toBeGreaterThan(90)

    const gap = computeRecruiterFitScore({
      poScores: { PO2: 65, PO3: 60 },
      targetOutcomes: ['PO2', 'PO3'],
      studentSkills: ['Java'],
      requiredSkills: ['Python', 'React'],
      cgpa: 6.2,
      minCgpa: 7.0,
      activeBacklogs: 1,
      maxBacklogs: 0,
      verifiedProjects: 0,
      minVerifiedProjects: 1,
      verifiedAchievements: 0,
    })
    expect(gap.isEligible).toBe(false)
    expect(gap.eligibilityGaps).toHaveLength(3)
    expect(gap.skillMatchPct).toBe(0)
  })

  it('calculates Sem 1->8 portfolio readiness percentage and actionable next steps', () => {
    const fresh = computePortfolioReadiness({
      hasHeadline: false,
      skillsCount: 1,
      hasExternalLink: false,
      achievementsCount: 0,
      verifiedCount: 0,
      poCount: 0,
    })
    expect(fresh.pct).toBe(0)
    expect(fresh.nextTips.length).toBeGreaterThanOrEqual(4)

    const ready = computePortfolioReadiness({
      hasHeadline: true,
      skillsCount: 5,
      hasExternalLink: true,
      achievementsCount: 3,
      verifiedCount: 2,
      poCount: 8,
    })
    expect(ready.pct).toBe(100)
    expect(ready.nextTips).toHaveLength(0)
  })
})
