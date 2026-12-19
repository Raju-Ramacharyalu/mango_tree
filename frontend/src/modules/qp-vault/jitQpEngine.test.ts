import { describe, expect, it } from 'vitest'
import {
  assemblePaperFromBank,
  BLUEPRINT_PRESETS,
  BOE_REJECTION_PRESETS,
  buildA3BookletDocumentHtml,
  buildA3BookletPages,
  buildBoeStatusUpdatePatch,
  buildOmrAnswerKeyCsv,
  generateOmrVersionPack,
  OMR_VERSION_CODES,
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

  it('generates deterministic OMR A/B/C/D versions with remapped option keys, CSV export, and A3 4-page booklet imposition', () => {
    const omrBank: QuestionBankItem[] = Array.from({ length: 12 }, (_, idx) => {
      const m = (idx % 3) + 1
      return makeQ({
        id: `omr-${idx + 1}`,
        module_number: m,
        question_type: 'OMR',
        max_marks: 1,
        question_text: `MCQ stem ${idx + 1} with $x^2 + ${idx}$`,
        options_json: [`Alpha-${idx + 1}`, `Beta-${idx + 1}`, `Gamma-${idx + 1}`, `Delta-${idx + 1}`],
        correct_option: (['A', 'B', 'C', 'D'] as const)[idx % 4],
      })
    })

    const assembled = assemblePaperFromBank({
      bank: omrBank,
      blueprint: {
        course_code: 'OMR101',
        scheme_year: 25,
        paper_format: 'OMR',
        total_marks: 12,
        duration_minutes: 60,
        instructions_text: 'Answer all 12 MCQs.',
        slots_json: [1, 2, 3].map((m) => ({
          slot_no: m,
          section_label: `Module ${m}`,
          module_number: m,
          marks_target: 4,
          has_or_pair: false,
          question_type: 'OMR',
          bloom_levels: ['L1', 'L2'],
          co_codes: [`CO${m}`],
          mcq_count: 4,
        })),
      },
      courseTitle: 'Foundations OMR',
      setLabel: 'SET_A',
      seedHash: 'OMR-SEED-77',
    })

    const pack1 = generateOmrVersionPack(assembled, { shuffleOptions: true })
    const pack2 = generateOmrVersionPack(assembled, { shuffleOptions: true })

    expect(pack1.versions.B.answer_key).toEqual(pack2.versions.B.answer_key)
    expect(pack1.versions.A.total_questions).toBe(12)

    const masterAnswerTextById = new Map<string, string>()
    for (const item of pack1.versions.A.items) {
      const ans = item.options.find((o) => o.label === item.correct_option)
      expect(ans).toBeDefined()
      masterAnswerTextById.set(item.question_id, ans!.text)
    }

    const orderSigs = new Set<string>()
    for (const code of OMR_VERSION_CODES) {
      const ver = pack1.versions[code]
      expect(ver.items).toHaveLength(12)
      orderSigs.add(ver.items.map((x) => x.question_id).join(','))
      for (const it of ver.items) {
        const mapped = it.options.find((o) => o.label === it.correct_option)
        expect(mapped?.text).toBe(masterAnswerTextById.get(it.question_id))
        expect(ver.answer_key[it.q_no]).toBe(it.correct_option)
      }
    }
    expect(orderSigs.size).toBe(4)

    const csvLines = buildOmrAnswerKeyCsv(pack1).split('\r\n')
    expect(csvLines[0]).toBe('Q_No,Version_A,Version_B,Version_C,Version_D')
    expect(csvLines).toHaveLength(13)

    const pages = buildA3BookletPages({
      payload: assembled,
      headerHtml: '<div>INSTITUTION HEADER</div>',
      academicYear: '2026-27',
      term: 'ODD',
      omrVersion: pack1.versions.B,
    })
    expect(pages.imposition).toEqual([
      [4, 1],
      [2, 3],
    ])
    expect(pages.page1).toContain('VERSION B')
    expect(pages.page4).toContain('END OF QUESTION PAPER')

    const docHtml = buildA3BookletDocumentHtml({
      title: 'OMR101_A3_BOOKLET',
      booklets: [{ courseCode: 'OMR101', footerTag: 'SET_A · VERSION B', pages }],
    })
    expect(docHtml).toContain('@page { size: A3 landscape; margin: 0; }')
    expect(docHtml).toContain('Page 4 of 4')
    expect(docHtml).toContain('Page 1 of 4')
  })
})
