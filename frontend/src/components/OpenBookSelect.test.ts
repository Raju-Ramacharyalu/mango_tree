import { describe, expect, it } from 'vitest'
import { buildBundleCourseFolderOptions, buildEvaluationPatternFolderOptions } from './OpenBookSelect'

describe('OpenBookSelect folder builders', () => {
  it('groups evaluation bundles into Course Code folders with progress badges', () => {
    const opts = buildBundleCourseFolderOptions([
      {
        id: 'b1',
        bundle_code: '1BMATS101-CS-1AM-B01',
        effective_course_code: '1BMATS101',
        course_title: 'Calculus and Linear Algebra',
        program_code: 'CS',
        usn_series_prefix: '1AM',
        script_count: 20,
        status: 'EVALUATED',
        entered_count: 18,
        mpc_count: 1,
      },
      {
        id: 'b2',
        bundle_code: '1BESC104B-EC-B01',
        effective_course_code: '1BESC104B',
        course_title: 'Intro to Electrical Engg',
        program_code: 'EC',
        script_count: 12,
        status: 'CREATED',
      },
    ])

    expect(opts[0].folder).toBe('1BMATS101 — Calculus and Linear Algebra')
    expect(opts[0].label).toBe('1BMATS101-CS-1AM-B01 (CS · 1AM)')
    expect(opts[0].badge).toBe('18/19 · EVALUATED')
    expect(opts[1].folder).toBe('1BESC104B — Intro to Electrical Engg')
    expect(opts[1].badge).toBe('12 scripts · CREATED')
  })

  it('groups evaluation patterns into rule-type and custom folders', () => {
    const opts = buildEvaluationPatternFolderOptions([
      { code: 'VTU_10Q_5MOD_OR', name: '10Q Paired OR', rule_type: 'PAIRED_OR', is_system: true },
      { code: 'CUSTOM_1', name: 'Custom Lab', rule_type: 'SUM_ALL', is_system: false },
    ])
    expect(opts[0].folder).toBe('Paired Module (OR) Patterns')
    expect(opts[1].folder).toBe('Custom Institution Patterns')
  })
})
