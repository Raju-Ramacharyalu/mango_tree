import { describe, expect, it } from 'vitest'
import {
  buildCanonicalIaMeta,
  buildRubricCsvColumns,
  computeClassIaAnalytics,
  computeRubricScore,
  extractStudentIaProgression,
  getPrimaryIaRubric,
  matchCsvRecordToRubricComponents,
  STANDARD_RUBRIC_PRESETS,
  summarizeRubricMarks,
} from './cieRubricHelpers'

describe('faculty CIE rubric dual-mode & progressive IA checkpoint helpers', () => {
  it('computes Theory (25+25) Best-of-2 IA + CCA accurately with ceiling total', () => {
    const rubrics = STANDARD_RUBRIC_PRESETS.THEORY_25_25.rubrics
    const comp = {
      'preset_theory_ia::1': '40',
      'preset_theory_ia::2': '30',
      'preset_theory_ia::3': '46',
      preset_theory_cca: '22',
    }
    expect(computeRubricScore(rubrics[0], comp)).toBe(21.5)
    expect(computeRubricScore(rubrics[1], comp)).toBe(22)

    const sum = summarizeRubricMarks(rubrics, comp)
    expect(sum.hasAny).toBe(true)
    expect(sum.theory).toBe(43.5)
    expect(sum.total).toBe(44)
  })

  it('evaluates IA-1 alone on 50-mark scale without false LOW CIE and tracks IA1->IA2 rescue lift', () => {
    const rubrics = STANDARD_RUBRIC_PRESETS.THEORY_25_25.rubrics
    const iaRub = getPrimaryIaRubric(rubrics)
    expect(iaRub?.id).toBe('preset_theory_ia')

    const safeIa1 = extractStudentIaProgression(iaRub, { 'preset_theory_ia::1': '38' })
    expect(safeIa1.ia1Pct).toBe(76)
    expect(safeIa1.isIa1AtRisk).toBe(false)

    const rescued = extractStudentIaProgression(iaRub, {
      'preset_theory_ia::1': '14',
      'preset_theory_ia::2': '30',
    })
    expect(rescued.isIa1AtRisk).toBe(true)
    expect(rescued.isRescued).toBe(true)
    expect(rescued.liftDelta).toBe(16)

    const meta = buildCanonicalIaMeta(iaRub, { 'preset_theory_ia::1': '14', 'preset_theory_ia::2': '30' })
    expect(meta.__ia1_score).toBe(14)
    expect(meta.__ia2_score).toBe(30)
    expect(meta.__ia_lift_delta).toBe(16)

    const clsStats = computeClassIaAnalytics(iaRub, [
      { is_absent: false, components: { 'preset_theory_ia::1': '14', 'preset_theory_ia::2': '30' } },
      { is_absent: false, components: { 'preset_theory_ia::1': '16', 'preset_theory_ia::2': '18' } },
      { is_absent: false, components: { 'preset_theory_ia::1': '44', 'preset_theory_ia::2': '46' } },
    ])
    expect(clsStats.ia1AtRisk).toBe(2)
    expect(clsStats.rescuedCount).toBe(1)
    expect(clsStats.persistentRiskCount).toBe(1)
    expect(clsStats.rescueRatePct).toBe(50)
    expect(clsStats.ia1Top).toBe(1)
    expect(clsStats.meanLiftDelta).toBe(6.7)
  })

  it('supports focused single-stage IA-1 CSV upload without overwriting other slots', () => {
    const rubrics = STANDARD_RUBRIC_PRESETS.THEORY_25_25.rubrics
    const cols = buildRubricCsvColumns(rubrics)
    expect(cols).toHaveLength(4)

    const ia1Parsed = matchCsvRecordToRubricComponents(
      { USN: '1AM25EC054', 'IA1 (50)': '39' },
      rubrics,
      'IA1'
    )
    expect(ia1Parsed.matchedAnyComponent).toBe(true)
    expect(ia1Parsed.components['preset_theory_ia::1']).toBe('39')
    expect(ia1Parsed.components['preset_theory_ia::2']).toBeUndefined()
  })

  it('separates IPCC theory and practical totals properly', () => {
    const rubrics = STANDARD_RUBRIC_PRESETS.IPCC_15_10_15_10.rubrics
    const comp = {
      'preset_ipcc_ia::1': '40',
      'preset_ipcc_ia::2': '40',
      preset_ipcc_cca: '9',
      preset_ipcc_lab_rec: '14',
      preset_ipcc_lab_test: '45',
    }
    const sum = summarizeRubricMarks(rubrics, comp)
    expect(sum.theory).toBe(21)
    expect(sum.practical).toBe(23)
    expect(sum.total).toBe(44)
  })
})
