import { Plus, Trash2 } from 'lucide-react'
import type { IaDescriptiveQuestion } from '@/types/qpVault'
import {
  compressDiagramToDataUrl,
  containsMathOrSpecialSymbols,
  getBase64SizeKB,
  renderMathToHtmlString,
} from '@/modules/qp-vault/vaultCrypto'
import { cn } from '@/utils/cn'
import type { FocusTarget } from './helpers'

interface Props {
  isSubmitted: boolean
  questions: IaDescriptiveQuestion[]
  onFocusField: (target: FocusTarget) => void
  onUpdateQuestion: (qIdx: number, updater: (q: IaDescriptiveQuestion) => IaDescriptiveQuestion) => void
  onError: (msg: string) => void
}

export function IaDescriptiveEditor({
  isSubmitted,
  questions,
  onFocusField,
  onUpdateQuestion,
  onError,
}: Props) {
  return (
    <div className="space-y-3">
      {questions.map((q, qIdx) => {
        const enteredSum = q.parts.reduce((sum, p) => (p.text.trim() ? sum + (parseFloat(p.marks) || 0) : sum), 0)
        return (
          <div key={q.qNum} className="rounded-xl border border-slate-200 bg-white p-4 space-y-3 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-2">
              <strong className="text-sm text-indigo-950">
                Question {q.qNum} ({q.targetMarks} Marks)
              </strong>
              <div className="flex items-center gap-2">
                {q.qNum >= 5 && !isSubmitted && (
                  <button
                    type="button"
                    onClick={() =>
                      onUpdateQuestion(qIdx, (cur) => ({
                        ...cur,
                        parts:
                          cur.parts.length === 2
                            ? [...cur.parts, { id: 'c', text: '', marks: '0', co: 'CO3', blooms: 'L2', image: null }]
                            : cur.parts.slice(0, 2),
                      }))
                    }
                    className="inline-flex items-center gap-1 rounded border border-slate-300 bg-slate-50 px-2 py-0.5 text-[11px] font-semibold text-slate-700"
                  >
                    {q.parts.length === 2 ? (
                      <>
                        <Plus className="h-3 w-3" /> Add Part c
                      </>
                    ) : (
                      <>
                        <Trash2 className="h-3 w-3" /> Remove Part c
                      </>
                    )}
                  </button>
                )}
                <span
                  className={cn(
                    'rounded-full px-2.5 py-0.5 text-[11px] font-bold',
                    enteredSum === q.targetMarks ? 'bg-emerald-100 text-emerald-800' : 'bg-amber-100 text-amber-800'
                  )}
                >
                  Entered: {enteredSum} / {q.targetMarks} Marks
                </span>
              </div>
            </div>

            {q.parts.map((p, pIdx) => (
              <div key={p.id} className="grid grid-cols-1 md:grid-cols-12 gap-2 items-start">
                <div className="md:col-span-9 space-y-1.5">
                  <textarea
                    disabled={isSubmitted}
                    rows={2}
                    value={p.text}
                    onFocus={() => onFocusField({ kind: 'DESC', qIdx, pIdx })}
                    onChange={(e) =>
                      onUpdateQuestion(qIdx, (cur) => ({
                        ...cur,
                        parts: cur.parts.map((part, i) => (i === pIdx ? { ...part, text: e.target.value } : part)),
                      }))
                    }
                    placeholder={`Q${q.qNum}.${p.id}) Question text ($...$ for LaTeX)...`}
                    className="w-full rounded-md border border-slate-300 p-2"
                  />
                  {containsMathOrSpecialSymbols(p.text) && (
                    <div
                      className="rounded bg-slate-50 border border-dashed border-indigo-200 px-2.5 py-1.5"
                      dangerouslySetInnerHTML={{ __html: renderMathToHtmlString(p.text) }}
                    />
                  )}
                  <div className="flex flex-wrap items-center gap-2">
                    {!isSubmitted && (
                      <label className="text-[11px] font-bold text-indigo-700 bg-indigo-50 border border-indigo-200 rounded px-2 py-0.5 cursor-pointer">
                        {p.image ? 'Replace Diagram' : '+ Diagram (<18 KB)'}
                        <input
                          type="file"
                          accept="image/*"
                          className="hidden"
                          onChange={async (e) => {
                            const f = e.target.files?.[0]
                            if (!f) return
                            try {
                              const dataUrl = await compressDiagramToDataUrl(f)
                              onUpdateQuestion(qIdx, (cur) => ({
                                ...cur,
                                parts: cur.parts.map((part, i) => (i === pIdx ? { ...part, image: dataUrl } : part)),
                              }))
                            } catch (err) {
                              onError(err instanceof Error ? err.message : 'Diagram error')
                            }
                            e.target.value = ''
                          }}
                        />
                      </label>
                    )}
                    {p.image && (
                      <div className="inline-flex items-center gap-2 rounded border border-slate-200 bg-slate-50 px-2 py-1">
                        <img src={p.image} alt="Diagram" className="h-10 rounded" />
                        <span className="text-[10px] font-bold text-emerald-700">{getBase64SizeKB(p.image)} KB</span>
                        {!isSubmitted && (
                          <button
                            type="button"
                            onClick={() =>
                              onUpdateQuestion(qIdx, (cur) => ({
                                ...cur,
                                parts: cur.parts.map((part, i) => (i === pIdx ? { ...part, image: null } : part)),
                              }))
                            }
                            className="text-red-600 font-bold"
                          >
                            ✕
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                </div>

                <div className="md:col-span-3 grid grid-cols-3 gap-1.5">
                  <input
                    disabled={isSubmitted}
                    value={p.marks}
                    onChange={(e) =>
                      onUpdateQuestion(qIdx, (cur) => ({
                        ...cur,
                        parts: cur.parts.map((part, i) => (i === pIdx ? { ...part, marks: e.target.value } : part)),
                      }))
                    }
                    className="rounded border border-slate-300 px-1.5 py-1.5 text-center font-bold"
                  />
                  <input
                    disabled={isSubmitted}
                    value={p.co}
                    onChange={(e) =>
                      onUpdateQuestion(qIdx, (cur) => ({
                        ...cur,
                        parts: cur.parts.map((part, i) => (i === pIdx ? { ...part, co: e.target.value } : part)),
                      }))
                    }
                    className="rounded border border-slate-300 px-1.5 py-1.5 text-center"
                  />
                  <select
                    disabled={isSubmitted}
                    value={p.blooms}
                    onChange={(e) =>
                      onUpdateQuestion(qIdx, (cur) => ({
                        ...cur,
                        parts: cur.parts.map((part, i) => (i === pIdx ? { ...part, blooms: e.target.value } : part)),
                      }))
                    }
                    className="rounded border border-slate-300 px-1 py-1.5"
                  >
                    {['L1', 'L2', 'L3', 'L4', 'L5', 'L6'].map((l) => (
                      <option key={l} value={l}>
                        {l}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
            ))}
          </div>
        )
      })}
    </div>
  )
}
