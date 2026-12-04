import { useRef } from 'react'
import { Download, Shuffle, UploadCloud } from 'lucide-react'
import type { IaOmrQuestion, IaQpPattern } from '@/types/qpVault'
import { containsMathOrSpecialSymbols, renderMathToHtmlString } from '@/modules/qp-vault/vaultCrypto'
import type { FocusTarget } from './helpers'

interface Props {
  qpPattern: IaQpPattern
  activeSet: number
  isSubmitted: boolean
  questions: IaOmrQuestion[]
  onFocusField: (target: FocusTarget) => void
  onUpdateQuestion: (qIdx: number, updater: (q: IaOmrQuestion) => IaOmrQuestion) => void
  onDownloadCsv: () => void
  onUploadCsv: (file: File) => void
  onAutoShuffleFromSetA: () => void
}

export function IaOmrEditor({
  qpPattern,
  activeSet,
  isSubmitted,
  questions,
  onFocusField,
  onUpdateQuestion,
  onDownloadCsv,
  onUploadCsv,
  onAutoShuffleFromSetA,
}: Props) {
  const csvRef = useRef<HTMLInputElement | null>(null)

  return (
    <div className="space-y-3">
      <div className="rounded-xl bg-purple-50 border border-purple-200 p-3 flex flex-wrap items-center justify-between gap-2 text-xs">
        <span className="font-bold text-purple-900">
          OMR Mode ({qpPattern}) — Set {String.fromCharCode(64 + activeSet)}
        </span>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={onDownloadCsv}
            className="inline-flex items-center gap-1 rounded-md border border-purple-300 bg-white px-2.5 py-1 font-bold text-purple-800"
          >
            <Download className="h-3.5 w-3.5" /> CSV Template
          </button>
          {!isSubmitted && (
            <>
              <input
                ref={csvRef}
                type="file"
                accept=".csv"
                className="hidden"
                onChange={(e) => {
                  const f = e.target.files?.[0]
                  if (f) onUploadCsv(f)
                  e.target.value = ''
                }}
              />
              <button
                type="button"
                onClick={() => csvRef.current?.click()}
                className="inline-flex items-center gap-1 rounded-md bg-purple-600 px-2.5 py-1 font-bold text-white"
              >
                <UploadCloud className="h-3.5 w-3.5" /> Upload CSV
              </button>
              {activeSet > 1 && (
                <button
                  type="button"
                  onClick={onAutoShuffleFromSetA}
                  className="inline-flex items-center gap-1 rounded-md bg-emerald-600 px-2.5 py-1 font-bold text-white"
                >
                  <Shuffle className="h-3.5 w-3.5" /> Auto-Shuffle from Set A
                </button>
              )}
            </>
          )}
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
        {questions.map((q, qIdx) => (
          <div key={q.qNum} className="rounded-xl border border-slate-200 bg-white p-3.5 space-y-2 text-xs">
            <div className="flex items-center justify-between">
              <strong className="text-indigo-900">
                Q{q.qNum}. ({q.marks}M)
              </strong>
              <div className="flex items-center gap-1.5">
                <select
                  disabled={isSubmitted}
                  value={q.ans}
                  onChange={(e) =>
                    onUpdateQuestion(qIdx, (cur) => ({ ...cur, ans: e.target.value as 'A' | 'B' | 'C' | 'D' }))
                  }
                  className="rounded border border-emerald-400 bg-emerald-50 px-1.5 py-0.5 font-bold text-emerald-800"
                >
                  <option value="A">Key: A</option>
                  <option value="B">Key: B</option>
                  <option value="C">Key: C</option>
                  <option value="D">Key: D</option>
                </select>
                <input
                  disabled={isSubmitted}
                  value={q.co}
                  onChange={(e) => onUpdateQuestion(qIdx, (cur) => ({ ...cur, co: e.target.value }))}
                  className="w-12 rounded border border-slate-300 px-1 py-0.5 text-center"
                />
              </div>
            </div>
            <textarea
              disabled={isSubmitted}
              rows={2}
              value={q.text}
              onFocus={() => onFocusField({ kind: 'OMR_STEM', qIdx })}
              onChange={(e) => onUpdateQuestion(qIdx, (cur) => ({ ...cur, text: e.target.value }))}
              placeholder={`MCQ ${q.qNum} stem...`}
              className="w-full rounded border border-slate-300 p-1.5"
            />
            {containsMathOrSpecialSymbols(q.text) && (
              <div
                className="rounded bg-slate-50 border border-dashed border-indigo-200 px-2 py-1"
                dangerouslySetInnerHTML={{ __html: renderMathToHtmlString(q.text) }}
              />
            )}
            <div className="grid grid-cols-2 gap-1.5">
              {(['A', 'B', 'C', 'D'] as const).map((k) => (
                <input
                  key={k}
                  disabled={isSubmitted}
                  placeholder={`Option ${k}`}
                  value={q.options[k]}
                  onFocus={() => onFocusField({ kind: 'OMR_OPT', qIdx, optKey: k })}
                  onChange={(e) =>
                    onUpdateQuestion(qIdx, (cur) => ({
                      ...cur,
                      options: { ...cur.options, [k]: e.target.value },
                    }))
                  }
                  className="rounded border border-slate-300 px-2 py-1"
                />
              ))}
            </div>
          </div>
        ))}
      </div>
    </div>
  )
}
