import type { KeyboardEvent, RefObject } from 'react'
import {
  computeScriptEvaluation,
  getQuestionMax,
  marksToDigitWords,
  type EvaluationPatternConfig,
} from '../evaluationPatterns'
import { cn } from '@/utils/cn'
import { NO_SPINNER_CLS, type BlindScriptRow, type LocalScriptDraft } from './types'

interface Props {
  gridTableRef: RefObject<HTMLTableElement | null>
  loadingScripts: boolean
  gradableScripts: BlindScriptRow[]
  activePattern: EvaluationPatternConfig
  isDirectOmr: boolean
  subparts: string[]
  isBundleLocked: boolean
  isSaving: boolean
  getDraft: (s: BlindScriptRow) => LocalScriptDraft
  onOpenFocusScript: (scriptId: string) => void
  onInputKeyDown: (e: KeyboardEvent<HTMLInputElement>) => void
  onUpdateSubpart: (s: BlindScriptRow, qNum: number, subpart: string, rawText: string) => void
  onUpdateDirectOrMod: (s: BlindScriptRow, field: 'directRaw' | 'moderation', rawText: string) => void
  onSaveScript: (s: BlindScriptRow) => void
}

export function EvalFullGrid({
  gridTableRef,
  loadingScripts,
  gradableScripts,
  activePattern,
  isDirectOmr,
  subparts,
  isBundleLocked,
  isSaving,
  getDraft,
  onOpenFocusScript,
  onInputKeyDown,
  onUpdateSubpart,
  onUpdateDirectOrMod,
  onSaveScript,
}: Props) {
  return (
    <div className="rounded-lg border border-slate-200 bg-white overflow-hidden">
      <div className="overflow-x-auto">
        <table ref={gridTableRef} className="w-full text-left text-xs border-collapse">
          <thead className="bg-slate-50 text-slate-700 border-b border-slate-200">
            <tr>
              <th
                rowSpan={isDirectOmr ? 1 : 2}
                className="sticky left-0 z-20 bg-slate-100 px-2 py-2 border-r border-slate-200 text-center w-10"
              >
                Sl.
              </th>
              <th
                rowSpan={isDirectOmr ? 1 : 2}
                className="sticky left-10 z-20 bg-slate-100 px-2.5 py-2 border-r border-slate-300 min-w-[165px]"
              >
                Coding / Dummy ID
              </th>
              {!isDirectOmr &&
                Array.from({ length: activePattern.total_questions }, (_, idx) => {
                  const qNum = idx + 1
                  const isMand = activePattern.mandatory_questions.includes(qNum)
                  const qMax = getQuestionMax(activePattern, qNum)
                  return (
                    <th
                      key={qNum}
                      colSpan={subparts.length + 1}
                      className={cn(
                        'px-1.5 py-1.5 border-r border-slate-200 text-center font-bold whitespace-nowrap',
                        isMand
                          ? 'bg-amber-50 text-amber-900'
                          : Math.floor(idx / 2) % 2 === 0
                            ? 'bg-slate-50'
                            : 'bg-indigo-50/40'
                      )}
                    >
                      Q.{qNum} {isMand ? '(MAND)' : ''}{' '}
                      <span className="font-normal text-[10px]">/{qMax}</span>
                    </th>
                  )
                })}
              <th
                rowSpan={isDirectOmr ? 1 : 2}
                className="px-2 py-2 border-r border-slate-200 text-center min-w-[76px]"
              >
                SEE ({activePattern.max_raw_marks})
              </th>
              <th
                rowSpan={isDirectOmr ? 1 : 2}
                className="px-2 py-2 border-r border-slate-200 text-center min-w-[74px]"
              >
                Mod.
              </th>
              <th
                rowSpan={isDirectOmr ? 1 : 2}
                className="px-2 py-2 border-r border-slate-200 text-center min-w-[54px]"
              >
                Diff
              </th>
              <th
                rowSpan={isDirectOmr ? 1 : 2}
                className="px-2 py-2 border-r border-slate-200 min-w-[110px]"
              >
                In Words
              </th>
              <th
                rowSpan={isDirectOmr ? 1 : 2}
                className="sticky right-[136px] z-20 bg-indigo-50 px-2 py-2 border-l border-r border-slate-300 text-center w-[72px]"
              >
                Final
              </th>
              <th
                rowSpan={isDirectOmr ? 1 : 2}
                className="sticky right-[64px] z-20 bg-emerald-50 px-2 py-2 border-r border-slate-200 text-center w-[72px]"
              >
                Scaled
              </th>
              <th
                rowSpan={isDirectOmr ? 1 : 2}
                className="sticky right-0 z-20 bg-slate-100 px-2 py-2 text-center w-[64px]"
              >
                Save
              </th>
            </tr>
            {!isDirectOmr && (
              <tr className="bg-slate-50/70 border-t border-slate-200">
                {Array.from({ length: activePattern.total_questions }, (_, idx) => (
                  <FragmentSubHeaders key={idx + 1} subparts={subparts} />
                ))}
              </tr>
            )}
          </thead>
          <tbody className="divide-y divide-slate-100">
            {loadingScripts ? (
              <tr>
                <td colSpan={50} className="px-4 py-8 text-center text-slate-500">
                  Loading blind scripts...
                </td>
              </tr>
            ) : (
              gradableScripts.map((s, idx) => {
                const d = getDraft(s)
                const computed = computeScriptEvaluation(
                  activePattern,
                  d.questionMarks,
                  d.directRaw,
                  d.moderation
                )
                const rowBg = d.dirty ? 'bg-amber-50/40' : 'bg-white'
                return (
                  <tr key={s.id} className={cn('hover:bg-slate-50', rowBg)}>
                    <td
                      className={cn(
                        'sticky left-0 z-10 px-2 py-1.5 border-r border-slate-200 text-center text-slate-500',
                        rowBg
                      )}
                    >
                      {idx + 1}
                    </td>
                    <td
                      className={cn(
                        'sticky left-10 z-10 px-2.5 py-1.5 border-r border-slate-300 font-mono font-bold text-slate-900 whitespace-nowrap',
                        rowBg
                      )}
                    >
                      <button
                        type="button"
                        onClick={() => onOpenFocusScript(s.id)}
                        title="Open in Focus Card"
                        className="hover:text-indigo-700 hover:underline text-left"
                      >
                        {s.dummy_code}
                      </button>
                    </td>

                    {!isDirectOmr &&
                      Array.from({ length: activePattern.total_questions }, (_, qIdx) => {
                        const qNum = qIdx + 1
                        const qTot = computed.questionTotals[qNum] ?? 0
                        const isCounted = computed.countedQuestions.has(qNum)
                        const isExceeded = computed.exceededQuestions.includes(qNum)
                        return (
                          <QuestionCells
                            key={qNum}
                            qNum={qNum}
                            subparts={subparts}
                            qValues={d.questionMarks[String(qNum)] ?? {}}
                            qTotal={qTot}
                            isCounted={isCounted}
                            isExceeded={isExceeded}
                            disabled={isBundleLocked}
                            onKeyDown={onInputKeyDown}
                            onChange={(sp, val) => onUpdateSubpart(s, qNum, sp, val)}
                          />
                        )
                      })}

                    <td className="px-1.5 py-1.5 border-r border-slate-100 text-center font-mono font-bold">
                      {isDirectOmr ? (
                        <input
                          type="number"
                          min={0}
                          max={activePattern.max_raw_marks}
                          step="0.5"
                          disabled={isBundleLocked}
                          data-grid-input="true"
                          value={d.directRaw ?? ''}
                          onFocus={(e) => e.currentTarget.select()}
                          onWheel={(e) => e.currentTarget.blur()}
                          onKeyDown={onInputKeyDown}
                          onChange={(e) => onUpdateDirectOrMod(s, 'directRaw', e.target.value)}
                          className={cn(
                            'w-16 h-8 rounded border border-slate-300 px-1.5 text-center font-mono',
                            NO_SPINNER_CLS
                          )}
                        />
                      ) : (
                        <span className="text-slate-900">{computed.totalSeeMarks ?? '—'}</span>
                      )}
                    </td>

                    <td className="px-1.5 py-1.5 border-r border-slate-100 text-center">
                      <input
                        type="number"
                        min={0}
                        max={activePattern.max_raw_marks}
                        step="0.5"
                        disabled={isBundleLocked}
                        data-grid-input="true"
                        value={d.moderation ?? ''}
                        placeholder="—"
                        onFocus={(e) => e.currentTarget.select()}
                        onWheel={(e) => e.currentTarget.blur()}
                        onKeyDown={onInputKeyDown}
                        onChange={(e) => onUpdateDirectOrMod(s, 'moderation', e.target.value)}
                        className={cn(
                          'w-14 h-8 rounded border border-slate-300 px-1 text-center font-mono disabled:bg-slate-100',
                          NO_SPINNER_CLS
                        )}
                      />
                    </td>

                    <td className="px-1.5 py-1.5 border-r border-slate-100 text-center font-mono text-slate-600">
                      {computed.marksDifference !== null ? computed.marksDifference : '—'}
                    </td>

                    <td className="px-2 py-1.5 border-r border-slate-100 text-slate-600 whitespace-nowrap">
                      {marksToDigitWords(computed.finalSeeMarks)}
                    </td>

                    <td className="sticky right-[136px] z-10 bg-indigo-50/90 px-2 py-1.5 border-l border-r border-slate-300 text-center font-mono font-bold text-indigo-800">
                      {computed.finalSeeMarks ?? '—'}
                    </td>

                    <td className="sticky right-[64px] z-10 bg-emerald-50/90 px-2 py-1.5 border-r border-slate-200 text-center font-mono font-bold text-emerald-700">
                      {computed.scaledMarks ?? '—'}
                    </td>

                    <td className={cn('sticky right-0 z-10 px-2 py-1.5 text-center', rowBg)}>
                      <button
                        type="button"
                        disabled={isBundleLocked || !d.dirty || isSaving}
                        onClick={() => onSaveScript(s)}
                        className="rounded bg-indigo-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-indigo-700 disabled:opacity-30"
                      >
                        Save
                      </button>
                    </td>
                  </tr>
                )
              })
            )}
          </tbody>
        </table>
      </div>
    </div>
  )
}

function FragmentSubHeaders({ subparts }: { subparts: string[] }) {
  return (
    <>
      {subparts.map((sp) => (
        <th key={sp} className="px-1 py-1 text-center font-medium text-slate-500 border-r border-slate-100 w-12">
          {sp}
        </th>
      ))}
      <th className="px-1 py-1 text-center font-semibold text-slate-700 border-r border-slate-200 w-12">Tot</th>
    </>
  )
}

function QuestionCells({
  qNum,
  subparts,
  qValues,
  qTotal,
  isCounted,
  isExceeded,
  disabled,
  onKeyDown,
  onChange,
}: {
  qNum: number
  subparts: string[]
  qValues: Record<string, number | null>
  qTotal: number
  isCounted: boolean
  isExceeded: boolean
  disabled: boolean
  onKeyDown: (e: KeyboardEvent<HTMLInputElement>) => void
  onChange: (sp: string, val: string) => void
}) {
  return (
    <>
      {subparts.map((sp) => (
        <td key={`${qNum}-${sp}`} className="px-1 py-1 border-r border-slate-100 text-center">
          <input
            type="number"
            min={0}
            step="0.5"
            disabled={disabled}
            data-grid-input="true"
            value={qValues[sp] ?? ''}
            onFocus={(e) => e.currentTarget.select()}
            onWheel={(e) => e.currentTarget.blur()}
            onKeyDown={onKeyDown}
            onChange={(e) => onChange(sp, e.target.value)}
            className={cn(
              'w-11 h-8 rounded border border-slate-200 px-1 text-center font-mono text-xs font-semibold focus:border-indigo-500 focus:outline-none disabled:bg-slate-100',
              NO_SPINNER_CLS
            )}
          />
        </td>
      ))}
      <td
        className={cn(
          'px-1.5 py-1 border-r border-slate-200 text-center font-mono font-bold',
          isExceeded
            ? 'bg-red-100 text-red-700'
            : isCounted
              ? 'bg-emerald-50 text-emerald-800'
              : 'bg-slate-50/70 text-slate-400'
        )}
      >
        {qTotal}
      </td>
    </>
  )
}
