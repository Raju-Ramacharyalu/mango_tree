import { AlertTriangle, Printer, ShieldAlert } from 'lucide-react'
import type { ExamCycle } from '@/types/exams'
import type { StudentFrontOfficeRecord } from '@/types/frontOffice'
import { computeOdeFeeBreakdown, computeSummerFeeBreakdown, type FailedCourseCandidate } from './types'

interface Props {
  mode: 'SUMMER' | 'ODE'
  targetId: string
  onTargetIdChange: (v: string) => void
  examCycles: ExamCycle[]
  activeSpecialCycle: ExamCycle | null
  onSelectSpecialCycle: (cycleId: string) => void
  activeStudent: StudentFrontOfficeRecord | null
  failedCandidates: FailedCourseCandidate[]
  selectedFailedIds: string[]
  onToggleFailedCourse: (courseId: string) => void
  odeAttemptChoice: Record<string, number>
  onChangeOdeAttempt: (courseId: string, attempt: number) => void
  canApproveCreditOverride: boolean
  allowCreditOverride: boolean
  onAllowCreditOverrideChange: (v: boolean) => void
  overrideReason: string
  onOverrideReasonChange: (v: string) => void
  utrRef: string
  onUtrRefChange: (v: string) => void
  canManage: boolean
  isSubmitting: boolean
  onSubmit: () => void
  onPrintForm: () => void
}

export function SpecialCycleRegPanel({
  mode,
  targetId,
  onTargetIdChange,
  examCycles,
  activeSpecialCycle,
  onSelectSpecialCycle,
  activeStudent,
  failedCandidates,
  selectedFailedIds,
  onToggleFailedCourse,
  odeAttemptChoice,
  onChangeOdeAttempt,
  canApproveCreditOverride,
  allowCreditOverride,
  onAllowCreditOverrideChange,
  overrideReason,
  onOverrideReasonChange,
  utrRef,
  onUtrRefChange,
  canManage,
  isSubmitting,
  onSubmit,
  onPrintForm,
}: Props) {
  const chosenFailed = failedCandidates.filter((c) => selectedFailedIds.includes(c.course_id))
  const summerRule1Credits = chosenFailed.filter((c) => c.summerRule === 'RULE_1').reduce((s, c) => s + c.credits, 0)
  const summerBreakdown = computeSummerFeeBreakdown(chosenFailed)
  const odeSummary = computeOdeFeeBreakdown(
    chosenFailed.map((c) => ({ attemptNum: odeAttemptChoice[c.course_id] ?? (c.priorOdeAttempts >= 1 ? 2 : 1) }))
  )

  return (
    <div className="space-y-4">
      <div className="rounded-lg border border-slate-200 bg-white p-4 space-y-3">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div className="flex-1 min-w-[220px]">
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              Enter Student USN for {mode} Registration
            </label>
            <input
              type="text"
              placeholder="e.g. INST25EC008"
              value={targetId}
              onChange={(e) => onTargetIdChange(e.target.value.toUpperCase())}
              className="w-full rounded-md border border-slate-300 px-3 py-2 text-xs font-mono uppercase"
            />
          </div>
          <div className="flex items-center gap-2 text-xs">
            <label className="font-semibold text-slate-600">Target {mode} Cycle:</label>
            <select
              value={activeSpecialCycle?.id ?? ''}
              onChange={(e) => onSelectSpecialCycle(e.target.value)}
              className="rounded-md border border-indigo-300 bg-indigo-50/40 px-2.5 py-1.5 font-semibold text-indigo-950 max-w-xs"
            >
              <option value="">Select cycle...</option>
              {examCycles.map((ec) => (
                <option key={ec.id} value={ec.id}>
                  {ec.code} ({ec.cycle_type} · {ec.program_level ?? 'ALL'}) — {ec.name}
                </option>
              ))}
            </select>
          </div>
        </div>
      </div>

      {activeStudent && !['ACTIVE', 'DETAINED'].includes(activeStudent.enrollment_status) ? (
        <div className="rounded-lg border border-red-200 bg-red-50 p-4 text-xs text-red-800 flex items-center gap-2">
          <AlertTriangle className="h-4 w-4 shrink-0 text-red-600" />
          <span>
            <strong>Registration Blocked:</strong> {activeStudent.full_name} ({activeStudent.registration_number}) is
            marked <strong>{activeStudent.enrollment_status}</strong> and cannot apply for {mode} examinations.
          </span>
        </div>
      ) : (
        activeStudent && (
          <div className="rounded-lg border border-slate-200 bg-white p-4 space-y-4">
            {activeStudent.enrollment_status === 'DETAINED' && (
              <div className="rounded-md bg-amber-50 border border-amber-200 px-3 py-2 text-xs text-amber-900">
                <strong>DETAINED (NFT) Student:</strong> Eligible to register backlogs under {mode} to qualify for
                vertical progression / re-admission.
              </div>
            )}
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-semibold text-slate-900">
                  {activeStudent.full_name} ({activeStudent.registration_number}) — Eligible Unpassed Courses (Latest
                  Attempts)
                </h3>
                <p className="text-xs text-slate-500">
                  {mode === 'SUMMER'
                    ? 'Base ₹400 · Rule 1 (CIE Fail) ₹5,600 · Rule 2 (AB) ₹2,000 / ₹1,000 · Rule 3 (SEE Fail) ₹600'
                    : 'Attempt 1: ₹6,000/subj · Attempt 2+: ₹3,000/subj · + ₹100 App Fee + ₹600 Grade Card Fee'}
                </p>
              </div>
              <button
                type="button"
                disabled={chosenFailed.length === 0}
                onClick={onPrintForm}
                className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-40"
              >
                <Printer className="h-3.5 w-3.5" /> Print Form
              </button>
            </div>

            {failedCandidates.length === 0 ? (
              <p className="text-xs text-emerald-700 bg-emerald-50 border border-emerald-200 rounded-md p-3">
                Zero active backlogs based on canonical latest attempts for{' '}
                <strong>{activeStudent.registration_number}</strong>.
              </p>
            ) : (
              <>
                <div className="divide-y divide-slate-100 border border-slate-200 rounded-md">
                  {failedCandidates.map((c) => {
                    const defaultAttempt = c.priorOdeAttempts >= 1 ? 2 : 1
                    const pickedAttempt = odeAttemptChoice[c.course_id] ?? defaultAttempt
                    return (
                      <div
                        key={c.course_id}
                        className="flex flex-wrap items-center justify-between gap-3 px-3 py-2.5 text-xs"
                      >
                        <label className="flex items-center gap-2 cursor-pointer flex-1 min-w-[220px]">
                          <input
                            type="checkbox"
                            checked={selectedFailedIds.includes(c.course_id)}
                            onChange={() => onToggleFailedCourse(c.course_id)}
                            className="rounded border-slate-300 text-indigo-600"
                          />
                          <span className="font-mono font-semibold text-slate-900">{c.course_code}</span>
                          <span className="text-slate-700">{c.course_title}</span>
                          <span className="rounded bg-red-50 px-1.5 py-0.5 text-[10px] font-semibold text-red-700">
                            {c.grade_code} · CIE {c.cie_marks} · {c.credits} Cr
                          </span>
                        </label>
                        {mode === 'SUMMER' ? (
                          <span className="rounded bg-amber-50 border border-amber-200 px-2 py-0.5 text-[11px] font-medium text-amber-900">
                            {c.summerRuleLabel}
                          </span>
                        ) : (
                          <select
                            value={pickedAttempt}
                            onChange={(e) => onChangeOdeAttempt(c.course_id, Number(e.target.value))}
                            className="rounded border border-slate-300 px-2 py-1 text-xs"
                          >
                            <option value={1}>Attempt 1 (₹6,000)</option>
                            <option value={2}>Attempt 2+ (₹3,000)</option>
                          </select>
                        )}
                      </div>
                    )
                  })}
                </div>

                {mode === 'SUMMER' && (
                  <div className="rounded-md bg-slate-50 border border-slate-200 p-3 space-y-2 text-xs">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span>
                        Rule 1 Credits:{' '}
                        <strong>
                          {summerRule1Credits} / {allowCreditOverride && canApproveCreditOverride ? 15 : 14}
                        </strong>
                      </span>
                      <span className="text-sm font-bold text-indigo-700">
                        Total Payable: ₹{summerBreakdown.total.toLocaleString('en-IN')}
                      </span>
                    </div>
                    {canApproveCreditOverride && (
                      <div className="flex flex-wrap items-center gap-3 pt-1 border-t border-slate-200">
                        <label className="inline-flex items-center gap-1.5 font-medium text-amber-900">
                          <input
                            type="checkbox"
                            checked={allowCreditOverride}
                            onChange={(e) => onAllowCreditOverrideChange(e.target.checked)}
                            className="rounded border-amber-400 text-amber-600"
                          />
                          <ShieldAlert className="h-3.5 w-3.5 text-amber-600" />
                          Principal / HOD Override: Allow 15 Credits
                        </label>
                        {allowCreditOverride && (
                          <input
                            type="text"
                            placeholder="Approval note..."
                            value={overrideReason}
                            onChange={(e) => onOverrideReasonChange(e.target.value)}
                            className="flex-1 min-w-[180px] rounded border border-amber-300 bg-white px-2 py-1 text-xs"
                          />
                        )}
                      </div>
                    )}
                  </div>
                )}

                {mode === 'ODE' && (
                  <div className="grid grid-cols-2 md:grid-cols-4 gap-3 text-xs">
                    <div className="rounded bg-slate-50 border border-slate-200 p-2.5">
                      <p className="text-slate-500">Attempt 1 ({odeSummary.att1Count} × ₹6,000)</p>
                      <p className="text-base font-bold text-slate-900">
                        ₹{(odeSummary.att1Count * 6000).toLocaleString('en-IN')}
                      </p>
                    </div>
                    <div className="rounded bg-slate-50 border border-slate-200 p-2.5">
                      <p className="text-slate-500">Attempt 2+ ({odeSummary.att2Count} × ₹3,000)</p>
                      <p className="text-base font-bold text-slate-900">
                        ₹{(odeSummary.att2Count * 3000).toLocaleString('en-IN')}
                      </p>
                    </div>
                    <div className="rounded bg-slate-50 border border-slate-200 p-2.5">
                      <p className="text-slate-500">App (₹100) + Grade Card (₹600)</p>
                      <p className="text-base font-bold text-slate-900">₹{chosenFailed.length > 0 ? '700' : '0'}</p>
                    </div>
                    <div className="rounded bg-indigo-50 border border-indigo-200 p-2.5">
                      <p className="text-indigo-700 font-medium">Total ODE Payable</p>
                      <p className="text-base font-bold text-indigo-900">
                        ₹{odeSummary.total.toLocaleString('en-IN')}
                      </p>
                    </div>
                  </div>
                )}

                <div className="flex flex-wrap items-center justify-between gap-2">
                  <input
                    type="text"
                    placeholder="Optional UTR / Payment Reference"
                    value={utrRef}
                    onChange={(e) => onUtrRefChange(e.target.value.toUpperCase())}
                    className="flex-1 min-w-[220px] rounded-md border border-slate-300 px-3 py-1.5 text-xs font-mono uppercase"
                  />
                  {canManage && (
                    <button
                      type="button"
                      disabled={isSubmitting || chosenFailed.length === 0 || !activeSpecialCycle}
                      onClick={onSubmit}
                      className="rounded-md bg-indigo-600 px-4 py-2 text-xs font-medium text-white hover:bg-indigo-700 disabled:opacity-40"
                    >
                      {isSubmitting ? 'Submitting...' : `Submit ${mode} Application to COE`}
                    </button>
                  )}
                </div>
              </>
            )}
          </div>
        )
      )}
    </div>
  )
}
