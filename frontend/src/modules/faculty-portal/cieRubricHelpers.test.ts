import { describe, expect, it } from 'vitest'
import {
  buildRubricCsvColumns,
  computeRubricScore,
  matchCsvRecordToRubricComponents,
  STANDARD_RUBRIC_PRESETS,
  summarizeRubricMarks,
} from './cieRubricHelpers'

describe('faculty CIE rubric dual-mode helpers', () => {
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

  it('generates raw component CSV columns and parses uploaded component rows cleanly', () => {
    const rubrics = STANDARD_RUBRIC_PRESETS.THEORY_25_25.rubrics
    const cols = buildRubricCsvColumns(rubrics)
    expect(cols.map((c) => c.header)).toEqual([
      'IA Test 1 & 2 - IA1 (50)',
      'IA Test 1 & 2 - IA2 (50)',
      'IA Test 1 & 2 - IA3 (50)',
      'CCA / Assignment (25)',
    ])

    const parsed = matchCsvRecordToRubricComponents(
      {
        USN: '1AM25EC054',
        'IA Test 1 & 2 - IA1 (50)': '42',
        'IA Test 1 & 2 - IA2 (50)': '48',
        'CCA / Assignment (25)': '24',
      },
      rubrics
    )
    expect(parsed.matchedAnyComponent).toBe(true)
    const sum = summarizeRubricMarks(rubrics, parsed.components)
    expect(sum.total).toBe(47)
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
