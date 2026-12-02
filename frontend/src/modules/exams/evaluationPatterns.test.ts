import { describe, expect, it } from 'vitest'
import {
  BUILTIN_EVALUATION_PATTERNS,
  computeScriptEvaluation,
  getQuestionMax,
  marksToDigitWords,
  resolvePattern,
  type EvaluationPatternConfig,
} from './evaluationPatterns'

describe('evaluationPatterns', () => {
  const vtuPattern = BUILTIN_EVALUATION_PATTERNS.find((p) => p.code === 'VTU_10Q_5MOD_OR')!
  const pgBest4 = BUILTIN_EVALUATION_PATTERNS.find((p) => p.code === 'PG_8Q_BEST4_Q8M')!
  const pgBest5 = BUILTIN_EVALUATION_PATTERNS.find((p) => p.code === 'PG_8Q_BEST5_Q8M')!
  const omr100 = BUILTIN_EVALUATION_PATTERNS.find((p) => p.code === 'OMR_100')!

  it('scores PAIRED_OR modules by taking the higher question per pair and scales to 50', () => {
    const res = computeScriptEvaluation(
      vtuPattern,
      {
        '1': { a: 6, b: 8, c: 4 },
        '2': { a: 5, b: 5, c: 2 },
        '3': { a: 4, b: 4, c: 0 },
        '4': { a: 8, b: 7, c: 5 },
        '5': { a: 10, b: 6 },
        '7': { a: 7, b: 7 },
        '10': { a: 6, b: 6 },
      },
      null,
      null
    )

    expect(res.exceededQuestions).toEqual([])
    expect(res.totalSeeMarks).toBe(80)
    expect(res.finalSeeMarks).toBe(80)
    expect(res.scaledMarks).toBe(40)
    expect(Array.from(res.countedQuestions).sort((a, b) => a - b)).toEqual([1, 4, 5, 7, 10])
  })

  it('flags per-question max mark overflows', () => {
    const res = computeScriptEvaluation(vtuPattern, { '1': { a: 12, b: 10 } }, null, null)
    expect(res.exceededQuestions).toEqual([1])
  })

  it('scores BEST_N_PLUS_MANDATORY with question max overrides', () => {
    expect(getQuestionMax(pgBest5, 1)).toBe(16)
    expect(getQuestionMax(pgBest5, 8)).toBe(20)

    const res = computeScriptEvaluation(
      pgBest4,
      {
        '1': { a: 10 },
        '2': { a: 18 },
        '3': { a: 15 },
        '4': { a: 12 },
        '5': { a: 20 },
        '6': { a: 5 },
        '8': { a: 17 },
      },
      null,
      null
    )
    expect(res.totalSeeMarks).toBe(82)
    expect(res.scaledMarks).toBe(41)
    expect(res.countedQuestions.has(8)).toBe(true)
    expect(res.countedQuestions.has(6)).toBe(false)
  })

  it('applies favorable moderation rule for DIRECT_OMR', () => {
    const res = computeScriptEvaluation(omr100, {}, 64, 72)
    expect(res.totalSeeMarks).toBe(64)
    expect(res.marksDifference).toBe(-8)
    expect(res.finalSeeMarks).toBe(72)
    expect(res.scaledMarks).toBe(36)
  })

  it('fails closed on unknown evaluation pattern codes instead of silent fallback', () => {
    const custom: EvaluationPatternConfig = {
      code: 'CUSTOM_SUM_50',
      name: 'Custom 5Q Sum 50',
      rule_type: 'SUM_ALL',
      total_questions: 5,
      subparts: ['a', 'b'],
      or_pairs: [],
      optional_questions: [],
      pick_best_n: 0,
      mandatory_questions: [],
      per_question_max: 10,
      question_max_overrides: {},
      max_raw_marks: 50,
      scale_to_marks: 50,
    }

    expect(resolvePattern('CUSTOM_SUM_50', null, [custom]).code).toBe('CUSTOM_SUM_50')
    expect(() => resolvePattern('NON_EXISTENT_PATTERN', null, [custom])).toThrow(/Unknown QP evaluation pattern/)
  })

  it('converts marks to digit-by-digit words', () => {
    expect(marksToDigitWords(85)).toBe('Eight Five')
    expect(marksToDigitWords(0)).toBe('Zero')
    expect(marksToDigitWords(100)).toBe('One Zero Zero')
    expect(marksToDigitWords(null)).toBe('')
  })
})
