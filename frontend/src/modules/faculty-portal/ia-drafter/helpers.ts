import type { IaDescriptiveQuestion, IaOmrQuestion, IaQpPattern, IaQuestionSet } from '@/types/qpVault'

export type FocusTarget =
  | { kind: 'DESC'; qIdx: number; pIdx: number }
  | { kind: 'OMR_STEM'; qIdx: number }
  | { kind: 'OMR_OPT'; qIdx: number; optKey: 'A' | 'B' | 'C' | 'D' }

export const IA_SYMBOLS: ReadonlyArray<{ label: string; snippet: string }> = [
  { label: 'a/b', snippet: '$\\frac{a}{b}$' },
  { label: '√x', snippet: '$\\sqrt{x}$' },
  { label: 'xⁿ', snippet: '$x^{n}$' },
  { label: 'xᵢ', snippet: '$x_{i}$' },
  { label: '∫', snippet: '$\\int_{a}^{b} f(x)\\,dx$' },
  { label: '∑', snippet: '$\\sum_{i=1}^{n}$' },
  { label: 'lim', snippet: '$\\lim_{x \\to 0}$' },
  { label: 'dy/dx', snippet: '$\\frac{dy}{dx}$' },
  { label: '[Matrix]', snippet: '$\\begin{bmatrix} a & b \\\\ c & d \\end{bmatrix}$' },
  { label: '[3×3]', snippet: '$\\begin{bmatrix} a & b & c \\\\ d & e & f \\\\ g & h & i \\end{bmatrix}$' },
  { label: '|Det|', snippet: '$\\begin{vmatrix} a & b \\\\ c & d \\end{vmatrix}$' },
  { label: 'α', snippet: 'α' },
  { label: 'β', snippet: 'β' },
  { label: 'θ', snippet: 'θ' },
  { label: 'λ', snippet: 'λ' },
  { label: 'π', snippet: 'π' },
  { label: 'Ω', snippet: 'Ω' },
  { label: '≤', snippet: '≤' },
  { label: '≥', snippet: '≥' },
  { label: '±', snippet: '±' },
  { label: '→', snippet: '→' },
  { label: '⇌', snippet: '⇌' },
]

export function blankDescriptive(iaNum: number): IaDescriptiveQuestion[] {
  return [1, 2, 3, 4, 5, 6].map((qNum) => {
    const targetMarks = qNum <= 4 ? 20 : 10
    const defaultCo = qNum <= 2 ? (iaNum === 2 ? 'CO4' : 'CO1') : qNum <= 4 ? (iaNum === 2 ? 'CO5' : 'CO2') : 'CO3'
    return targetMarks === 20
      ? {
          qNum,
          targetMarks,
          parts: [
            { id: 'a', text: '', marks: '7', co: defaultCo, blooms: 'L2', image: null },
            { id: 'b', text: '', marks: '7', co: defaultCo, blooms: 'L2', image: null },
            { id: 'c', text: '', marks: '6', co: defaultCo, blooms: 'L3', image: null },
          ],
        }
      : {
          qNum,
          targetMarks,
          parts: [
            { id: 'a', text: '', marks: '5', co: defaultCo, blooms: 'L2', image: null },
            { id: 'b', text: '', marks: '5', co: defaultCo, blooms: 'L3', image: null },
          ],
        }
  })
}

export function blankOmr(pattern: IaQpPattern, iaNum: number): IaOmrQuestion[] {
  const count = pattern === 'OMR_25' ? 25 : 50
  const marks = pattern === 'OMR_25' ? '2' : '1'
  return Array.from({ length: count }, (_, idx) => ({
    qNum: idx + 1,
    isOmr: true,
    text: '',
    options: { A: '', B: '', C: '', D: '' },
    ans: 'A',
    marks,
    co: idx / count < 0.4 ? (iaNum === 2 ? 'CO4' : 'CO1') : idx / count < 0.8 ? (iaNum === 2 ? 'CO5' : 'CO2') : 'CO3',
    blooms: idx % 3 === 0 ? 'L1' : 'L2',
    image: null,
  }))
}

export function shuffleOmrQuestionsFromSet(
  setA: IaOmrQuestion[],
  rng: () => number = Math.random
): IaOmrQuestion[] {
  const shuffle = <T,>(arr: T[]): T[] => {
    const c = [...arr]
    for (let i = c.length - 1; i > 0; i--) {
      const j = Math.floor(rng() * (i + 1))
      ;[c[i], c[j]] = [c[j], c[i]]
    }
    return c
  }

  return shuffle(setA).map((q, idx) => {
    const letters: Array<'A' | 'B' | 'C' | 'D'> = ['A', 'B', 'C', 'D']
    const origAnsText = q.options[q.ans]
    const mixed = shuffle(letters.map((k) => ({ orig: k, text: q.options[k] })))
    const nextOpts = { A: '', B: '', C: '', D: '' }
    let nextAns: 'A' | 'B' | 'C' | 'D' = 'A'
    mixed.forEach((m, i) => {
      const l = letters[i]
      nextOpts[l] = m.text
      if (m.orig === q.ans || (origAnsText && m.text === origAnsText)) nextAns = l
    })
    return { ...q, qNum: idx + 1, options: nextOpts, ans: nextAns }
  })
}

export function buildOmrCsvContent(list: IaOmrQuestion[]): string {
  const esc = (s: string) => `"${String(s ?? '').replace(/"/g, '""')}"`
  const lines = [
    'QNo,Question,OptionA,OptionB,OptionC,OptionD,AnswerKey,CO,Blooms',
    ...list.map(
      (q) =>
        `${q.qNum},${esc(q.text)},${esc(q.options.A)},${esc(q.options.B)},${esc(q.options.C)},${esc(q.options.D)},${q.ans},${q.co},${q.blooms}`
    ),
  ]
  return '\uFEFF' + lines.join('\r\n')
}

export function applyOmrCsvRows(
  baseList: IaOmrQuestion[],
  rows: Array<Record<string, string>>
): IaOmrQuestion[] {
  const list = [...baseList]
  rows.forEach((row, idx) => {
    const qIdx = (Number(row.QNo) || idx + 1) - 1
    if (qIdx >= 0 && qIdx < list.length) {
      const rawAns = String(row.AnswerKey || row['AnswerKey(A/B/C/D)'] || 'A')
        .trim()
        .toUpperCase()
      const ans: 'A' | 'B' | 'C' | 'D' = ['A', 'B', 'C', 'D'].includes(rawAns)
        ? (rawAns as 'A' | 'B' | 'C' | 'D')
        : 'A'
      list[qIdx] = {
        ...list[qIdx],
        text: row.Question || '',
        options: {
          A: row.OptionA || '',
          B: row.OptionB || '',
          C: row.OptionC || '',
          D: row.OptionD || '',
        },
        ans,
        co: row.CO || list[qIdx].co,
        blooms: row.Blooms || row.BloomsLevel || list[qIdx].blooms,
      }
    }
  })
  return list
}

export function computeScrutinyMetrics(
  list: IaQuestionSet,
  isOmr: boolean
): {
  blooms: Record<string, number>
  coMap: Record<string, { qs: string[]; lvls: Set<string> }>
} {
  const blooms: Record<string, number> = { L1: 0, L2: 0, L3: 0, L4: 0, L5: 0, L6: 0 }
  const coMap: Record<string, { qs: string[]; lvls: Set<string> }> = {}

  if (isOmr) {
    ;(list as IaOmrQuestion[])
      .filter((q) => q.text.trim())
      .forEach((q) => {
        if (blooms[q.blooms] !== undefined) blooms[q.blooms] += 1
        const co = q.co.toUpperCase()
        if (!coMap[co]) coMap[co] = { qs: [], lvls: new Set() }
        coMap[co].qs.push(`Q${q.qNum}`)
        coMap[co].lvls.add(q.blooms)
      })
  } else {
    ;(list as IaDescriptiveQuestion[]).forEach((q) => {
      q.parts
        .filter((p) => p.text.trim())
        .forEach((p) => {
          if (blooms[p.blooms] !== undefined) blooms[p.blooms] += 1
          const co = p.co.toUpperCase()
          if (!coMap[co]) coMap[co] = { qs: [], lvls: new Set() }
          coMap[co].qs.push(`${q.qNum}${p.id}`)
          coMap[co].lvls.add(p.blooms)
        })
    })
  }

  return { blooms, coMap }
}
