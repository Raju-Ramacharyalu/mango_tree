import type { KeyboardEvent, RefObject } from 'react'
import { ChevronLeft, ChevronRight, RotateCcw, Save } from 'lucide-react'
import {
  computeScriptEvaluation,
  getQuestionMax,
  marksToDigitWords,
  type EvaluationPatternConfig,
} from '../evaluationPatterns'
import { cn } from '@/utils/cn'
import { NO_SPINNER_CLS, type BlindScriptRow, type LocalScriptDraft } from './types'

interface Props {
  focusWorkspaceRef: RefObject<HTMLDivElement | null>
  activeScript: BlindScriptRow
  activeScriptIndex: number
  totalGradable: number
  activePattern: EvaluationPatternConfig
  activeDraft: LocalScriptDraft
  activeComputed: ReturnType<typeof computeScriptEvaluation>
  isDirectOmr: boolean
  subparts: string[]
  orPairs: Array<[number, number]>
  isBundleLocked: boolean
  isSaving: boolean
  onClearScript: (s: BlindScriptRow) => void
  onSelectScript: (idx: number) => void
  onInputKeyDown: (e: KeyboardEvent<HTMLInputElement>) => void
  onUpdateSubpart: (s: BlindScriptRow, qNum: number, subpart: string, rawText: string) => void
  onUpdateDirectOrMod: (s: BlindScriptRow, field: 'directRaw' | 'moderation', rawText: string) => void
  onSaveOnly: () => void
  onSaveAndAdvance: () => void
  containerClassName?: string
}

export function EvalFocusCard({
  focusWorkspaceRef,
  activeScript,
  activeScriptIndex,
  totalGradable,
  activePattern,
  activeDraft,
  activeComputed,
  isDirectOmr,
  subparts,
  orPairs,
  isBundleLocked,
  isSaving,
  onClearScript,
  onSelectScript,
  onInputKeyDown,
  onUpdateSubpart,
  onUpdateDirectOrMod,
  onSaveOnly,
  onSaveAndAdvance,
  containerClassName = 'lg:col-span-9',
}: Props) {
  return (
    <div
      ref={focusWorkspaceRef}
      className={cn(containerClassName, "rounded-lg border border-slate-200 bg-white overflow-hidden shadow-xs")}
    >
      <div className="px-4 py-3 bg-slate-900 text-white flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <span className="rounded-md bg-white/15 px-2.5 py-1 text-xs font-bold">
            Script {activeScriptIndex + 1} / {totalGradable}
          </span>
          <div>
            <p className="font-mono text-base font-extrabold tracking-wide text-amber-300">
              {activeScript.dummy_code}
            </p>
            <p className="text-[11px] text-slate-300">{activePattern.name}</p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          {!isBundleLocked && (
            <button
              type="button"
              onClick={() => {
                if (window.confirm(`Clear entered marks for ${activeScript.dummy_code}?`)) {
                  onClearScript(activeScript)
                }
              }}
              className="inline-flex items-center gap-1 rounded-md border border-slate-600 bg-slate-800 px-2.5 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-700"
            >
              <RotateCcw className="h-3.5 w-3.5" /> Clear
            </button>
          )}
          <button
            type="button"
            disabled={activeScriptIndex <= 0}
            onClick={() => onSelectScript(activeScriptIndex - 1)}
            className="inline-flex items-center gap-1 rounded-md border border-slate-600 bg-slate-800 px-2.5 py-1.5 text-xs font-semibold text-white hover:bg-slate-700 disabled:opacity-35"
          >
            <ChevronLeft className="h-4 w-4" /> Prev
          </button>
          <button
            type="button"
            disabled={activeScriptIndex >= totalGradable - 1}
            onClick={() => onSelectScript(activeScriptIndex + 1)}
            className="inline-flex items-center gap-1 rounded-md border border-slate-600 bg-slate-800 px-2.5 py-1.5 text-xs font-semibold text-white hover:bg-slate-700 disabled:opacity-35"
          >
            Next <ChevronRight className="h-4 w-4" />
          </button>
        </div>
      </div>

      <div className="p-4 space-y-3">
        {isDirectOmr ? (
          <div className="max-w-md mx-auto py-8 space-y-4 text-center">
            <label className="block text-sm font-bold text-slate-800">
              Enter Direct SEE / OMR Marks (0 – {activePattern.max_raw_marks})
            </label>
            <input
              type="number"
              min={0}
              max={activePattern.max_raw_marks}
              step="0.5"
              disabled={isBundleLocked}
              data-eval-input="true"
              data-eval-group={0}
              value={activeDraft.directRaw ?? ''}
              placeholder={`0 – ${activePattern.max_raw_marks}`}
              onFocus={(e) => e.currentTarget.select()}
              onWheel={(e) => e.currentTarget.blur()}
              onKeyDown={onInputKeyDown}
              onChange={(e) => onUpdateDirectOrMod(activeScript, 'directRaw', e.target.value)}
              className={cn(
                'w-48 h-14 mx-auto rounded-lg border-2 border-indigo-300 bg-white px-4 text-center font-mono text-2xl font-extrabold text-slate-900 focus:border-indigo-600 focus:outline-none disabled:bg-slate-100',
                NO_SPINNER_CLS
              )}
            />
            <p className="text-xs text-slate-500">
              Press <kbd className="rounded border border-slate-300 bg-slate-50 px-1.5 py-0.5 font-mono">Enter</kbd>{' '}
              to move to Moderation, or{' '}
              <kbd className="rounded border border-slate-300 bg-slate-50 px-1.5 py-0.5 font-mono">Ctrl+Enter</kbd> to
              Save &amp; Next.
            </p>
          </div>
        ) : activePattern.rule_type === 'PAIRED_OR' ? (
          <div className="space-y-2.5">
            {orPairs.map(([qA, qB], modIdx) => (
              <div key={`${qA}-${qB}`} className="rounded-lg border border-slate-200 bg-slate-50/60 p-3">
                <div className="flex items-center justify-between mb-2">
                  <span className="text-xs font-extrabold uppercase tracking-wide text-indigo-900">
                    Module {modIdx + 1} · Q.{qA} OR Q.{qB}
                  </span>
                  <span className="text-[11px] font-mono font-semibold text-slate-500">
                    Best of pair counts:{' '}
                    <strong className="text-emerald-700">
                      {Math.max(activeComputed.questionTotals[qA] ?? 0, activeComputed.questionTotals[qB] ?? 0)}
                    </strong>{' '}
                    / {Math.max(getQuestionMax(activePattern, qA), getQuestionMax(activePattern, qB))}
                  </span>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-11 gap-2.5 items-center">
                  <div className="md:col-span-5">
                    <FocusQuestionBox
                      qNum={qA}
                      groupIdx={modIdx}
                      subparts={subparts}
                      qMax={getQuestionMax(activePattern, qA)}
                      qValues={activeDraft.questionMarks[String(qA)] ?? {}}
                      qTotal={activeComputed.questionTotals[qA] ?? 0}
                      isCounted={activeComputed.countedQuestions.has(qA)}
                      isExceeded={activeComputed.exceededQuestions.includes(qA)}
                      isMandatory={false}
                      disabled={isBundleLocked}
                      onKeyDown={onInputKeyDown}
                      onChange={(sp, val) => onUpdateSubpart(activeScript, qA, sp, val)}
                    />
                  </div>

                  <div className="md:col-span-1 flex items-center justify-center">
                    <span className="rounded-full bg-slate-200 px-2.5 py-0.5 text-[10px] font-extrabold text-slate-700">
                      OR
                    </span>
                  </div>

                  <div className="md:col-span-5">
                    <FocusQuestionBox
                      qNum={qB}
                      groupIdx={modIdx}
                      subparts={subparts}
                      qMax={getQuestionMax(activePattern, qB)}
                      qValues={activeDraft.questionMarks[String(qB)] ?? {}}
                      qTotal={activeComputed.questionTotals[qB] ?? 0}
                      isCounted={activeComputed.countedQuestions.has(qB)}
                      isExceeded={activeComputed.exceededQuestions.includes(qB)}
                      isMandatory={false}
                      disabled={isBundleLocked}
                      onKeyDown={onInputKeyDown}
                      onChange={(sp, val) => onUpdateSubpart(activeScript, qB, sp, val)}
                    />
                  </div>
                </div>
              </div>
            ))}
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {Array.from({ length: activePattern.total_questions }, (_, idx) => {
              const qNum = idx + 1
              const isMand = activePattern.mandatory_questions.includes(qNum)
              return (
                <FocusQuestionBox
                  key={qNum}
                  qNum={qNum}
                  groupIdx={idx}
                  subparts={subparts}
                  qMax={getQuestionMax(activePattern, qNum)}
                  qValues={activeDraft.questionMarks[String(qNum)] ?? {}}
                  qTotal={activeComputed.questionTotals[qNum] ?? 0}
                  isCounted={activeComputed.countedQuestions.has(qNum)}
                  isExceeded={activeComputed.exceededQuestions.includes(qNum)}
                  isMandatory={isMand}
                  disabled={isBundleLocked}
                  onKeyDown={onInputKeyDown}
                  onChange={(sp, val) => onUpdateSubpart(activeScript, qNum, sp, val)}
                />
              )
            })}
          </div>
        )}
      </div>

      <div className="sticky bottom-0 px-4 py-3 bg-slate-100 border-t-2 border-slate-200 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-3 text-xs">
          <div className="rounded-md bg-white border border-slate-200 px-3 py-1.5">
            <p className="text-[10px] font-semibold uppercase text-slate-500">
              Total SEE (/{activePattern.max_raw_marks})
            </p>
            <p className="font-mono text-base font-extrabold text-slate-900">
              {activeComputed.totalSeeMarks ?? '—'}
            </p>
          </div>

          <div className="rounded-md bg-white border border-slate-200 px-2.5 py-1">
            <label className="block text-[10px] font-semibold uppercase text-slate-500">Moderation</label>
            <input
              type="number"
              min={0}
              max={activePattern.max_raw_marks}
              step="0.5"
              disabled={isBundleLocked}
              data-eval-input="true"
              data-eval-group={99}
              value={activeDraft.moderation ?? ''}
              placeholder="—"
              onFocus={(e) => e.currentTarget.select()}
              onWheel={(e) => e.currentTarget.blur()}
              onKeyDown={onInputKeyDown}
              onChange={(e) => onUpdateDirectOrMod(activeScript, 'moderation', e.target.value)}
              className={cn(
                'w-20 rounded border border-slate-300 px-2 py-0.5 text-center font-mono text-sm font-bold text-slate-900 focus:border-indigo-500 focus:outline-none disabled:bg-slate-100',
                NO_SPINNER_CLS
              )}
            />
          </div>

          {activeComputed.marksDifference !== null && (
            <div className="rounded-md bg-white border border-slate-200 px-2.5 py-1.5">
              <p className="text-[10px] font-semibold uppercase text-slate-500">Diff</p>
              <p className="font-mono text-sm font-bold text-slate-700">{activeComputed.marksDifference}</p>
            </div>
          )}

          <div className="rounded-md bg-indigo-50 border border-indigo-200 px-3 py-1.5">
            <p className="text-[10px] font-semibold uppercase text-indigo-700">
              Final (/{activePattern.max_raw_marks})
            </p>
            <p className="font-mono text-base font-extrabold text-indigo-900">
              {activeComputed.finalSeeMarks ?? '—'}
            </p>
          </div>

          <div className="rounded-md bg-emerald-50 border border-emerald-200 px-3 py-1.5">
            <p className="text-[10px] font-semibold uppercase text-emerald-700">
              Scaled (/{activePattern.scale_to_marks})
            </p>
            <p className="font-mono text-base font-extrabold text-emerald-800">
              {activeComputed.scaledMarks ?? '—'}
            </p>
          </div>

          {activeComputed.finalSeeMarks !== null && (
            <div className="hidden xl:block">
              <p className="text-[10px] font-semibold uppercase text-slate-500">In Words</p>
              <p className="text-xs font-bold text-slate-800">
                {marksToDigitWords(activeComputed.finalSeeMarks)}
              </p>
            </div>
          )}
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            disabled={
              isBundleLocked ||
              !activeDraft.dirty ||
              activeComputed.exceededQuestions.length > 0 ||
              isSaving
            }
            onClick={onSaveOnly}
            className="rounded-md border border-indigo-300 bg-white px-3 py-2 text-xs font-semibold text-indigo-800 hover:bg-indigo-50 disabled:opacity-35"
          >
            Save Only
          </button>
          <button
            type="button"
            disabled={
              isBundleLocked ||
              activeComputed.exceededQuestions.length > 0 ||
              isSaving ||
              (!activeDraft.dirty && activeScriptIndex >= totalGradable - 1)
            }
            onClick={onSaveAndAdvance}
            className="inline-flex items-center gap-1.5 rounded-md bg-indigo-600 px-4 py-2 text-xs font-bold text-white hover:bg-indigo-700 disabled:opacity-35"
          >
            <Save className="h-3.5 w-3.5" />
            {isSaving
              ? 'Saving...'
              : activeScriptIndex + 1 < totalGradable
                ? activeDraft.dirty
                  ? 'Save & Next Script (Ctrl+Enter)'
                  : 'Next Script →'
                : 'Save Final Script (Ctrl+Enter)'}
          </button>
        </div>
      </div>
    </div>
  )
}

function FocusQuestionBox({
  qNum,
  groupIdx,
  subparts,
  qMax,
  qValues,
  qTotal,
  isCounted,
  isExceeded,
  isMandatory,
  disabled,
  onKeyDown,
  onChange,
}: {
  qNum: number
  groupIdx: number
  subparts: string[]
  qMax: number
  qValues: Record<string, number | null>
  qTotal: number
  isCounted: boolean
  isExceeded: boolean
  isMandatory: boolean
  disabled: boolean
  onKeyDown: (e: KeyboardEvent<HTMLInputElement>) => void
  onChange: (sp: string, val: string) => void
}) {
  const hasMarks = qTotal > 0
  return (
    <div
      className={cn(
        'rounded-lg border p-2.5 transition bg-white',
        isExceeded
          ? 'border-red-400 bg-red-50/40 ring-1 ring-red-300'
          : isCounted
            ? 'border-emerald-400 bg-emerald-50/25'
            : isMandatory
              ? 'border-amber-300 bg-amber-50/20'
              : 'border-slate-200'
      )}
    >
      <div className="flex items-center justify-between gap-2 mb-2">
        <div className="flex items-center gap-1.5">
          <span className="text-xs font-extrabold text-slate-900">Q.{qNum}</span>
          {isMandatory && (
            <span className="rounded bg-amber-100 px-1.5 py-0.5 text-[9px] font-extrabold text-amber-900">
              MANDATORY
            </span>
          )}
          {isExceeded ? (
            <span className="rounded bg-red-100 px-1.5 py-0.5 text-[9px] font-extrabold text-red-700">
              EXCEEDS /{qMax}
            </span>
          ) : isCounted ? (
            <span className="rounded bg-emerald-100 px-1.5 py-0.5 text-[9px] font-extrabold text-emerald-800">
              COUNTED
            </span>
          ) : hasMarks ? (
            <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[9px] font-semibold text-slate-500">
              DROPPED
            </span>
          ) : null}
        </div>
        <span
          className={cn(
            'font-mono text-xs font-extrabold',
            isExceeded ? 'text-red-700' : isCounted ? 'text-emerald-700' : 'text-slate-500'
          )}
        >
          {qTotal} / {qMax}
        </span>
      </div>

      <div
        className="grid gap-2"
        style={{ gridTemplateColumns: `repeat(${subparts.length}, minmax(0, 1fr))` }}
      >
        {subparts.map((sp) => (
          <label key={`${qNum}-${sp}`} className="block">
            <span className="block text-[10px] font-bold uppercase text-slate-500 text-center mb-0.5">
              {sp}
            </span>
            <input
              type="number"
              min={0}
              max={qMax}
              step="0.5"
              disabled={disabled}
              data-eval-input="true"
              data-eval-group={groupIdx}
              value={qValues[sp] ?? ''}
              placeholder="—"
              onFocus={(e) => e.currentTarget.select()}
              onWheel={(e) => e.currentTarget.blur()}
              onKeyDown={onKeyDown}
              onChange={(e) => onChange(sp, e.target.value)}
              className={cn(
                'w-full h-10 rounded-md border border-slate-300 bg-white px-2 text-center font-mono text-base font-bold text-slate-900 focus:border-indigo-600 focus:ring-2 focus:ring-indigo-100 focus:outline-none disabled:bg-slate-100',
                NO_SPINNER_CLS
              )}
            />
          </label>
        ))}
      </div>
    </div>
  )
}
