import { describe, expect, it } from 'vitest'
import {
  applyOmrCsvRows,
  blankDescriptive,
  blankOmr,
  buildOmrCsvContent,
  computeScrutinyMetrics,
  shuffleOmrQuestionsFromSet,
} from './helpers'

describe('ia-drafter helpers', () => {
  it('builds blank descriptive and OMR templates with IA-specific CO defaults', () => {
    const desc1 = blankDescriptive(1)
    expect(desc1).toHaveLength(6)
    expect(desc1[0].targetMarks).toBe(20)
    expect(desc1[0].parts).toHaveLength(3)
    expect(desc1[0].parts[0].co).toBe('CO1')
    expect(desc1[4].targetMarks).toBe(10)
    expect(desc1[4].parts).toHaveLength(2)

    const desc2 = blankDescriptive(2)
    expect(desc2[0].parts[0].co).toBe('CO4')
    expect(desc2[2].parts[0].co).toBe('CO5')
    expect(desc2[5].parts[0].co).toBe('CO3')

    const omr25 = blankOmr('OMR_25', 1)
    expect(omr25).toHaveLength(25)
    expect(omr25[0].marks).toBe('2')

    const omr50 = blankOmr('OMR_50', 2)
    expect(omr50).toHaveLength(50)
    expect(omr50[0].marks).toBe('1')
    expect(omr50[0].co).toBe('CO4')
  })

  it('shuffles OMR questions and options while preserving the exact answer key text', () => {
    const base = blankOmr('OMR_25', 1).slice(0, 3)
    base[0] = { ...base[0], text: 'Q1 stem', options: { A: '10', B: '20', C: '30', D: '40' }, ans: 'C' }
    base[1] = { ...base[1], text: 'Q2 stem', options: { A: 'Red', B: 'Blue', C: 'Green', D: 'Gold' }, ans: 'B' }
    base[2] = { ...base[2], text: 'Q3 stem', options: { A: 'O(1)', B: 'O(n)', C: 'O(log n)', D: 'O(n^2)' }, ans: 'D' }

    let seed = 42
    const deterministicRng = () => {
      seed = (seed * 1664525 + 1013904223) % 4294967296
      return seed / 4294967296
    }

    const shuffled = shuffleOmrQuestionsFromSet(base, deterministicRng)
    expect(shuffled).toHaveLength(3)
    expect(shuffled.map((q) => q.qNum)).toEqual([1, 2, 3])

    const expectedByStem: Record<string, string> = {
      'Q1 stem': '30',
      'Q2 stem': 'Blue',
      'Q3 stem': 'O(n^2)',
    }
    for (const q of shuffled) {
      expect(q.options[q.ans]).toBe(expectedByStem[q.text])
    }
  })

  it('imports OMR CSV rows, exports escaped CSV, and computes scrutiny CO/Blooms counts', () => {
    const base = blankOmr('OMR_25', 1).slice(0, 2)
    const updated = applyOmrCsvRows(base, [
      {
        QNo: '1',
        Question: 'Find "det(A)" now',
        OptionA: '0',
        OptionB: '1',
        OptionC: '2',
        OptionD: '3',
        AnswerKey: 'b',
        CO: 'CO1',
        Blooms: 'L3',
      },
      {
        QNo: '2',
        Question: 'Order of tree?',
        OptionA: '1',
        OptionB: '2',
        OptionC: '3',
        OptionD: '4',
        AnswerKey: 'INVALID',
        CO: 'CO2',
        BloomsLevel: 'L1',
      },
    ])

    expect(updated[0].ans).toBe('B')
    expect(updated[1].ans).toBe('A')
    expect(updated[1].blooms).toBe('L1')

    const csv = buildOmrCsvContent(updated)
    expect(csv).toContain('1,"Find ""det(A)"" now","0","1","2","3",B,CO1,L3')

    const metrics = computeScrutinyMetrics(updated, true)
    expect(metrics.blooms.L3).toBe(1)
    expect(metrics.blooms.L1).toBe(1)
    expect(metrics.coMap.CO1.qs).toEqual(['Q1'])
    expect(Array.from(metrics.coMap.CO2.lvls)).toEqual(['L1'])
  })
})
