import { computeScriptEvaluation, type EvaluationPatternConfig } from '../evaluationPatterns'
import { cn } from '@/utils/cn'
import type { BlindScriptRow, LocalScriptDraft } from './types'

interface Props {
  gradableScripts: BlindScriptRow[]
  activeScriptId: string
  completedCount: number
  activePattern: EvaluationPatternConfig
  drafts: Record<string, LocalScriptDraft>
  getDraft: (s: BlindScriptRow) => LocalScriptDraft
  onSelectScript: (idx: number) => void
}

export function EvalScriptQueue({
  gradableScripts,
  activeScriptId,
  completedCount,
  activePattern,
  drafts,
  getDraft,
  onSelectScript,
}: Props) {
  return (
    <div className="lg:col-span-3 rounded-lg border border-slate-200 bg-white overflow-hidden">
      <div className="p-3 bg-slate-50 border-b border-slate-200 space-y-2">
        <div className="flex items-center justify-between text-xs">
          <span className="font-bold text-slate-800">Script Queue</span>
          <span className="font-mono font-bold text-indigo-700">
            {completedCount} / {gradableScripts.length}
          </span>
        </div>
        <div className="h-1.5 w-full rounded-full bg-slate-200 overflow-hidden">
          <div
            className="h-full bg-emerald-500 transition-all"
            style={{
              width: `${gradableScripts.length > 0 ? Math.round((completedCount / gradableScripts.length) * 100) : 0}%`,
            }}
          />
        </div>
        {completedCount < gradableScripts.length && (
          <button
            type="button"
            onClick={() => {
              const nextPending = gradableScripts.findIndex(
                (s) => s.final_see_marks === null && s.see_marks_raw === null && !drafts[s.id]?.dirty
              )
              if (nextPending >= 0) onSelectScript(nextPending)
            }}
            className="w-full rounded border border-indigo-200 bg-indigo-50 px-2 py-1 text-[11px] font-semibold text-indigo-800 hover:bg-indigo-100"
          >
            Jump to First Pending Script
          </button>
        )}
      </div>

      <div className="max-h-[600px] overflow-y-auto divide-y divide-slate-100">
        {gradableScripts.map((s, idx) => {
          const d = getDraft(s)
          const c = computeScriptEvaluation(activePattern, d.questionMarks, d.directRaw, d.moderation)
          const isActive = s.id === activeScriptId
          const hasSaved = s.final_see_marks !== null || s.see_marks_raw !== null
          const hasErr = c.exceededQuestions.length > 0
          return (
            <button
              key={s.id}
              type="button"
              onClick={() => onSelectScript(idx)}
              className={cn(
                'w-full px-3 py-2.5 text-left transition flex items-center justify-between gap-2',
                isActive
                  ? 'bg-indigo-50 border-l-4 border-l-indigo-600'
                  : 'hover:bg-slate-50 border-l-4 border-l-transparent'
              )}
            >
              <div className="min-w-0">
                <p className="text-[11px] font-mono font-bold text-slate-900 truncate">
                  <span className="text-slate-400 mr-1.5">#{idx + 1}</span>
                  {s.dummy_code}
                </p>
                <p className="text-[10px] text-slate-500 mt-0.5">
                  {hasErr
                    ? `Exceeds Q${c.exceededQuestions.join(', Q')}`
                    : d.dirty
                      ? 'Unsaved edits'
                      : hasSaved
                        ? 'Saved'
                        : 'Pending'}
                </p>
              </div>
              <div className="shrink-0 text-right">
                {c.finalSeeMarks !== null ? (
                  <span
                    className={cn(
                      'inline-block rounded-md px-2 py-0.5 font-mono text-[11px] font-bold',
                      hasErr
                        ? 'bg-red-100 text-red-700'
                        : d.dirty
                          ? 'bg-amber-100 text-amber-900'
                          : 'bg-emerald-100 text-emerald-800'
                    )}
                  >
                    {c.finalSeeMarks} → {c.scaledMarks}
                  </span>
                ) : (
                  <span className="inline-block rounded-md bg-slate-100 px-2 py-0.5 text-[10px] font-semibold text-slate-500">
                    —
                  </span>
                )}
              </div>
            </button>
          )
        })}
      </div>
    </div>
  )
}
