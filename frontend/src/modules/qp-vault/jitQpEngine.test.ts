import { describe, expect, it } from 'vitest'
import {
  assemblePaperFromBank,
  BLUEPRINT_PRESETS,
  BOE_REJECTION_PRESETS,
  buildBoeStatusUpdatePatch,
  normalizeImportRow,
  type QuestionBankItem,
} from './jitQpEngine'

function makeQ(overrides: Partial<QuestionBankItem> & { id: string; module_number: number }): QuestionBankItem {
  return {
    institution_id: 'inst-1',
    course_id: 'crs-1',
    course_code: 'CS301',
    academic_unit_id: 'unit-1',
    scheme_year: 25,
    question_type: 'DESCRIPTIVE',
    co_code: `CO${overrides.module_number}`,
    bloom_level: 'L2',
    difficulty: 'MEDIUM',
    max_marks: 10,
    question_text: `Sample question ${overrides.id}`,
    options_json: [],
    correct_option: null,
    answer_scheme_text: 'Key steps',
    source_type: 'FACULTY_SUBMISSION',
    source_reference: null,
    status: 'BOE_APPROVED',
    boe_approved_at: '2026-12-01T00:00:00Z',
    boe_remarks: null,
    usage_count: 0,
    last_used_cycle_id: null,
    last_used_at: null,
    created_at: '2026-12-01T00:00:00Z',
    ...overrides,
  }
}

describe('jitQpEngine (Scheme-Year Isolation, Anti-Repeat & Blueprint Assembly)', () => {
  it('enforces scheme-year and BOE_APPROVED isolation while assembling 100M OR-pair papers without overlap', () => {
    const bank: QuestionBankItem[] = []
    for (let m = 1; m <= 5; m++) {
      for (let k = 1; k <= 4; k++) {
        bank.push(makeQ({ id: `m${m}-q${k}`, module_number: m, max_marks: 10 }))
      }
      bank.push(makeQ({ id: `m${m}-draft`, module_number: m, max_marks: 20, status: 'SUBMITTED' }))
      bank.push(makeQ({ id: `m${m}-legacy22`, module_number: m, max_marks: 20, scheme_year: 22 }))
    }

    const preset = BLUEPRINT_PRESETS[0]
    const setA = assemblePaperFromBank({
      bank,
      blueprint: {
        course_code: 'CS301',
        scheme_year: 25,
        paper_format: preset.paper_format,
        total_marks: preset.total_marks,
        duration_minutes: preset.duration_minutes,
        instructions_text: preset.instructions_text,
        slots_json: preset.slots,
      },
      courseTitle: 'Data Structures',
      setLabel: 'SET_A',
      seedHash: 'TEST-SEED-001',
    })

    expect(setA.audit.assembled_main_marks).toBe(100)
    expect(setA.audit.shortfall_count).toBe(0)
    expect(setA.selected_question_ids.length).toBe(20)
    expect(new Set(setA.selected_question_ids).size).toBe(20)
    expect(setA.selected_question_ids.some((id) => id.includes('draft') || id.includes('legacy22'))).toBe(false)
  })

  it('prefers unused questions over previously used questions and parses CSV/JSON imports cleanly', () => {
    const bank: QuestionBankItem[] = [
      makeQ({ id: 'used-old', module_number: 1, max_marks: 20, usage_count: 3, last_used_cycle_id: 'cyc-1' }),
      makeQ({ id: 'fresh-new', module_number: 1, max_marks: 20, usage_count: 0 }),
    ]

    const result = assemblePaperFromBank({
      bank,
      blueprint: {
        course_code: 'CS301',
        scheme_year: 25,
        paper_format: 'STANDARD',
        total_marks: 20,
        duration_minutes: 60,
        instructions_text: 'Answer Q1.',
        slots_json: [
          {
            slot_no: 1,
            section_label: 'Module 1',
            module_number: 1,
            marks_target: 20,
            has_or_pair: false,
            question_type: 'ANY',
            bloom_levels: ['L2'],
            co_codes: ['CO1'],
          },
        ],
      },
      courseTitle: 'Data Structures',
      setLabel: 'SET_A',
      seedHash: 'FRESH-TEST',
      excludeCycleId: 'cyc-1',
    })

    expect(result.selected_question_ids).toEqual(['fresh-new'])
    expect(result.audit.reused_questions_count).toBe(0)

    const parsed = normalizeImportRow({
      module: '3',
      type: 'omr',
      marks: '1',
      co: '3',
      bloom: 'L3',
      question: 'What is $O(n \\log n)$?',
      option_a: 'Merge Sort',
      option_b: 'Bubble Sort',
      correct: 'a',
    })
    expect(parsed?.module_number).toBe(3)
    expect(parsed?.question_type).toBe('OMR')
    expect(parsed?.co_code).toBe('CO3')
    expect(parsed?.options_json).toEqual(['Merge Sort', 'Bubble Sort'])
    expect(parsed?.correct_option).toBe('A')
  })

  it('builds BOE rejection remarks patches and clears stale remarks on approval', () => {
    expect(BOE_REJECTION_PRESETS.length).toBeGreaterThanOrEqual(4)

    const rejCustom = buildBoeStatusUpdatePatch({
      status: 'REJECTED',
      userId: 'boe-1',
      remarks: '  Fix integral bounds in LaTeX  ',
    })
    expect(rejCustom.status).toBe('REJECTED')
    expect(rejCustom.boe_remarks).toBe('Fix integral bounds in LaTeX')
    expect(rejCustom.boe_approved_by).toBeNull()

    const rejDefault = buildBoeStatusUpdatePatch({
      status: 'REJECTED',
      userId: 'boe-1',
      remarks: '   ',
    })
    expect(rejDefault.boe_remarks).toBe('Returned by BOE for revision.')

    const approved = buildBoeStatusUpdatePatch({
      status: 'BOE_APPROVED',
      userId: 'boe-1',
      remarks: 'ignored',
    })
    expect(approved.status).toBe('BOE_APPROVED')
    expect(approved.boe_approved_by).toBe('boe-1')
    expect(approved.boe_remarks).toBeNull()
  })
})
