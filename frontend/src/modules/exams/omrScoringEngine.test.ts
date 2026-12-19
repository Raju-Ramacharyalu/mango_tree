import { describe, expect, it } from 'vitest'
import {
  buildOmrResponseTemplateCsv,
  buildPublishedOmrKeyPayload,
  classifyOmrBubbleValue,
  normalizeOmrVersionCode,
  parseOmrKeyCsvRecords,
  parseOmrResponseRecords,
  scoreOmrResponseBatch,
} from './omrScoringEngine'
import { assemblePaperFromBank, generateOmrVersionPack, type QuestionBankItem } from '@/modules/qp-vault/jitQpEngine'

function makeOmrQ(idx: number): QuestionBankItem {
  return {
    id: `q-${idx}`,
    institution_id: 'inst-1',
    course_id: 'crs-1',
    course_code: 'OMR201',
    academic_unit_id: 'u-1',
    scheme_year: 25,
    module_number: ((idx - 1) % 2) + 1,
    question_type: 'OMR',
    co_code: `CO${((idx - 1) % 2) + 1}`,
    bloom_level: 'L2',
    difficulty: 'MEDIUM',
    max_marks: 1,
    question_text: `Objective Q${idx}`,
    options_json: [`O1-${idx}`, `O2-${idx}`, `O3-${idx}`, `O4-${idx}`],
    correct_option: (['A', 'B', 'C', 'D'] as const)[(idx - 1) % 4],
    answer_scheme_text: null,
    source_type: 'BOE_AUTHORED',
    source_reference: null,
    status: 'BOE_APPROVED',
    boe_approved_at: '2026-12-01T00:00:00Z',
    boe_remarks: null,
    usage_count: 0,
    last_used_cycle_id: null,
    last_used_at: null,
    created_at: '2026-12-01T00:00:00Z',
  }
}

describe('omrScoringEngine (JIT A/B/C/D Keys -> Version-Aware Scoring & Flags)', () => {
  it('publishes JIT OMR pack keys and accurately grades Version A/B/C/D responses with irregular-mark flags', () => {
    const bank = Array.from({ length: 10 }, (_, i) => makeOmrQ(i + 1))
    const assembled = assemblePaperFromBank({
      bank,
      blueprint: {
        course_code: 'OMR201',
        scheme_year: 25,
        paper_format: 'OMR',
        total_marks: 10,
        duration_minutes: 60,
        instructions_text: 'Answer all 10.',
        slots_json: [
          {
            slot_no: 1,
            section_label: 'M1',
            module_number: 1,
            marks_target: 5,
            has_or_pair: false,
            question_type: 'OMR',
            bloom_levels: ['L2'],
            co_codes: ['CO1'],
            mcq_count: 5,
          },
          {
            slot_no: 2,
            section_label: 'M2',
            module_number: 2,
            marks_target: 5,
            has_or_pair: false,
            question_type: 'OMR',
            bloom_levels: ['L2'],
            co_codes: ['CO2'],
            mcq_count: 5,
          },
        ],
      },
      courseTitle: 'Engineering Ethics OMR',
      setLabel: 'SET_A',
      seedHash: 'OMR-PUB-01',
    })

    const pack = generateOmrVersionPack(assembled, { shuffleOptions: true })
    const published = buildPublishedOmrKeyPayload({
      pack,
      institutionId: 'inst-1',
      examCycleId: 'cyc-1',
      academicYear: '2026-27',
      term: 'ODD',
      courseId: 'crs-1',
      assessmentScope: 'SEE',
      scaleToMarks: 50,
      publishedBy: 'coe-1',
    })

    expect(published.total_questions).toBe(10)
    expect(published.scale_to_marks).toBe(50)

    const stu1Rec: Record<string, string> = { USN: '1XX25CS001', Version: 'Ver B' }
    const stu2Rec: Record<string, string> = { USN: '1XX25CS002', Version: 'C' }
    for (let q = 1; q <= 10; q++) {
      stu1Rec[`Q${q}`] = published.version_keys_json.B[String(q)]
      stu2Rec[`Q${q}`] =
        q === 1 ? 'A,B' : q === 2 ? '' : published.version_keys_json.C[String(q)]
    }
    const stu3Rec: Record<string, string> = { USN: '1XX25CS003', Version: 'Z', Q1: 'A' }

    const parsed = parseOmrResponseRecords([stu1Rec, stu2Rec, stu3Rec], 10)
    const batch = scoreOmrResponseBatch({
      responses: parsed,
      versionKeys: published.version_keys_json,
      questionMarks: published.question_marks_json,
      totalQuestions: 10,
      maxRawMarks: 10,
      scaleToMarks: 50,
    })

    expect(batch.rows[0].version_code).toBe('B')
    expect(batch.rows[0].raw_marks).toBe(10)
    expect(batch.rows[0].scaled_marks).toBe(50)
    expect(batch.rows[0].flags).toEqual([])

    expect(batch.rows[1].version_code).toBe('C')
    expect(batch.rows[1].correct_count).toBe(8)
    expect(batch.rows[1].multi_fill_count).toBe(1)
    expect(batch.rows[1].blank_count).toBe(1)
    expect(batch.rows[1].scaled_marks).toBe(40)
    expect(batch.rows[1].flags).toContain('MULTI_FILL')
    expect(batch.rows[1].irregular_questions).toEqual([1])

    expect(batch.rows[2].version_code).toBeNull()
    expect(batch.rows[2].flags).toContain('INVALID_VERSION')
    expect(batch.summary.flagged_scripts).toBe(2)
  })

  it('parses external A/B/C/D key CSVs and classifies irregular bubbles cleanly', () => {
    expect(normalizeOmrVersionCode('Version C')).toBe('C')
    expect(normalizeOmrVersionCode('Set-D')).toBe('D')
    expect(normalizeOmrVersionCode('X')).toBeNull()

    expect(classifyOmrBubbleValue('')).toEqual({ kind: 'BLANK', choice: null })
    expect(classifyOmrBubbleValue('A/C')).toEqual({ kind: 'MULTI', choice: null })
    expect(classifyOmrBubbleValue('b')).toEqual({ kind: 'CHOICE', choice: 'B' })

    const ext = parseOmrKeyCsvRecords([
      { Q_No: '1', Version_A: 'A', Version_B: 'D', Version_C: 'B', Version_D: 'C' },
      { Q_No: '2', Version_A: 'C', Version_B: 'A', Version_C: 'D', Version_D: 'B' },
    ])
    expect(ext.totalQuestions).toBe(2)
    expect(ext.versionKeys.B['1']).toBe('D')
    expect(ext.versionKeys.D['2']).toBe('B')

    const tpl = buildOmrResponseTemplateCsv(5, 'Dummy_Code')
    expect(tpl.split('\r\n')[0]).toBe('Dummy_Code,Version,Q1,Q2,Q3,Q4,Q5')
  })
})
