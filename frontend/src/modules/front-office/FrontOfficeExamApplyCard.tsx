import { useEffect, useMemo, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { AlertTriangle, CheckCircle2, ClipboardList, Search, Sparkles } from 'lucide-react'
import { supabase } from '@/services/supabase'
import type { ExamCycle } from '@/types/exams'
import type { StudentExamApplicationContext } from '@/modules/student-portal/portal/types'
import { cn } from '@/utils/cn'

interface Props {
  institutionId: string
  cycle: ExamCycle | null
}

export function FrontOfficeExamApplyCard({ institutionId, cycle }: Props) {
  const queryClient = useQueryClient()
  const [usnInput, setUsnInput] = useState('')
  const [activeUsn, setActiveUsn] = useState('')
  const [regIds, setRegIds] = useState<string[]>([])
  const [arrIds, setArrIds] = useState<string[]>([])
  const [notice, setNotice] = useState<string | null>(null)
  const [errorMsg, setErrorMsg] = useState<string | null>(null)

  const { data: ctx, isFetching, error: loadErr } = useQuery<StudentExamApplicationContext | null>({
    queryKey: ['fo_exam_apply_ctx', institutionId, cycle?.id ?? null, activeUsn],
    enabled: Boolean(institutionId && activeUsn.trim().length >= 3),
    queryFn: async () => {
      const { data, error } = await supabase.rpc('get_student_exam_application_context', {
        p_institution_id: institutionId,
        p_exam_cycle_id: cycle?.id ?? null,
        p_preview_usn: activeUsn.trim().toUpperCase(),
      })
      if (error) throw error
      return (data as StudentExamApplicationContext) ?? null
    },
  })

  const targetCycle = ctx?.active_cycle ?? null
  const regularCourses = ctx?.regular_courses ?? []
  const arrearCourses = ctx?.arrear_courses ?? []
  const feeCfg = ctx?.fee_config ?? null
  const feeMode = feeCfg?.fee_trigger_mode ?? targetCycle?.fee_trigger_mode ?? 'ARREAR_ONLY'

  useEffect(() => {
    if (!ctx?.found || !targetCycle) {
      setRegIds([])
      setArrIds([])
      return
    }
    if (ctx.existing_registration && ctx.existing_registration.courses.length > 0) {
      setRegIds(
        ctx.existing_registration.courses
          .filter((c) => c.registration_category === 'REGULAR')
          .map((c) => c.course_id)
      )
      setArrIds(
        ctx.existing_registration.courses
          .filter((c) => c.registration_category !== 'REGULAR')
          .map((c) => c.course_id)
      )
    } else {
      setRegIds(regularCourses.map((c) => c.course_id))
      setArrIds(arrearCourses.map((c) => c.course_id))
    }
  }, [ctx?.student?.id, targetCycle?.id, ctx?.existing_registration?.id])

  const summary = useMemo(() => {
    const rSet = new Set(regIds)
    const aSet = new Set(arrIds)
    const rList = regularCourses.filter((c) => rSet.has(c.course_id))
    const aList = arrearCourses.filter((c) => aSet.has(c.course_id))
    const rSubj = rList.reduce((s, c) => {
      if (feeMode === 'ARREAR_ONLY' || c.is_audit) return s
      return s + Number(c.is_online ? feeCfg?.online_course_fee ?? 0 : feeCfg?.regular_subject_fee ?? 0)
    }, 0)
    const aSubj = aList.reduce((s, c) => {
      if (c.is_audit) return s
      return s + Number(c.is_online ? feeCfg?.online_course_fee ?? 0 : feeCfg?.arrear_subject_fee ?? 0)
    }, 0)
    const billBase =
      (feeMode === 'BOTH_REGULAR_AND_ARREAR' && (rList.length > 0 || aList.length > 0)) ||
      (feeMode === 'ARREAR_ONLY' && aList.length > 0)
    const base = billBase
      ? Number(feeCfg?.application_fee ?? 0) + Number(feeCfg?.grade_card_fee ?? 0) + Number(feeCfg?.late_fee ?? 0)
      : 0
    const hasNonAuditArr = aList.some((c) => !c.is_audit)
    const arrearFeeRuleMissing =
      hasNonAuditArr &&
      Number(feeCfg?.arrear_subject_fee ?? 0) <= 0 &&
      Number(feeCfg?.application_fee ?? 0) <= 0 &&
      Number(feeCfg?.grade_card_fee ?? 0) <= 0
    return { rCount: rList.length, aCount: aList.length, total: base + rSubj + aSubj, arrearFeeRuleMissing }
  }, [regIds, arrIds, regularCourses, arrearCourses, feeCfg, feeMode])

  const submitMutation = useMutation({
    mutationFn: async () => {
      if (!targetCycle) throw new Error('No open/selected Exam Cycle available.')
      const { data, error } = await supabase.rpc('submit_student_exam_application', {
        p_institution_id: institutionId,
        p_exam_cycle_id: targetCycle.id,
        p_regular_course_ids: regIds,
        p_arrear_course_ids: arrIds,
        p_preview_usn: activeUsn.trim().toUpperCase(),
        p_remarks: null,
      })
      if (error) throw error
      return data as {
        cycle_code: string
        regular_count: number
        arrear_count: number
        total_fee: number
        challan_number: string | null
      }
    },
    onSuccess: (res) => {
      setErrorMsg(null)
      setNotice(
        res.challan_number
          ? `Saved ${activeUsn} (${res.regular_count} Reg + ${res.arrear_count} Arr) in ${res.cycle_code} & issued Challan ${res.challan_number} (₹${Number(res.total_fee).toLocaleString('en-IN')}).`
          : `Saved ${activeUsn} (${res.regular_count} Reg + ${res.arrear_count} Arr) in ${res.cycle_code} (₹0 — Waived).`
      )
      queryClient.invalidateQueries({ queryKey: ['exam_fee_challans', institutionId] })
      queryClient.invalidateQueries({ queryKey: ['pending_exam_regs_for_challan', institutionId] })
      queryClient.invalidateQueries({ queryKey: ['fo_exam_apply_ctx', institutionId] })
    },
    onError: (err) => setErrorMsg(err instanceof Error ? err.message : 'Failed to submit exam application'),
  })

  return (
    <div className="rounded-lg border-2 border-indigo-200 bg-indigo-50/30 p-4 space-y-3 text-xs">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="text-sm font-bold text-indigo-950 flex items-center gap-1.5">
            <ClipboardList className="h-4 w-4 text-indigo-600" />
            Combined Exam Application Desk (Regular + Arrear)
          </h3>
          <p className="text-[11px] text-slate-600">
            Lookup any USN to load Regular semester subjects &amp; auto-detected Pending Arrears together and issue the
            Exam Fee Challan based on the cycle&apos;s fee trigger mode.
          </p>
        </div>
        {cycle && (
          <span className="rounded-full bg-white border border-indigo-200 px-2.5 py-0.5 text-[10px] font-bold text-indigo-900">
            {cycle.code} · {cycle.status.replace('_', ' ')} ·{' '}
            {(cycle.fee_trigger_mode ?? 'ARREAR_ONLY') === 'ARREAR_ONLY' ? 'Arrear Fees Only' : 'Regular + Arrear Fees'}
          </span>
        )}
      </div>

      <form
        onSubmit={(e) => {
          e.preventDefault()
          setNotice(null)
          setErrorMsg(null)
          setActiveUsn(usnInput.trim().toUpperCase())
        }}
        className="flex flex-wrap gap-2"
      >
        <div className="relative flex-1 min-w-[220px]">
          <Search className="h-3.5 w-3.5 text-slate-400 absolute left-2.5 top-2.5" />
          <input
            value={usnInput}
            onChange={(e) => setUsnInput(e.target.value.toUpperCase())}
            placeholder="Enter Student USN (e.g. 1AM25AI001)..."
            className="w-full rounded-md border border-indigo-300 bg-white pl-8 pr-3 py-1.5 font-mono uppercase text-xs"
          />
        </div>
        <button
          type="submit"
          disabled={isFetching || usnInput.trim().length < 3}
          className="rounded-md bg-indigo-600 px-4 py-1.5 font-bold text-white hover:bg-indigo-700 disabled:opacity-40"
        >
          {isFetching ? 'Loading...' : 'Load Regular + Arrears'}
        </button>
      </form>

      {notice && (
        <div className="flex items-center gap-2 rounded-md bg-emerald-50 border border-emerald-200 px-3 py-2 text-emerald-800">
          <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" /> {notice}
        </div>
      )}
      {(errorMsg || loadErr) && (
        <div className="flex items-center gap-2 rounded-md bg-red-50 border border-red-200 px-3 py-2 text-red-700">
          <AlertTriangle className="h-4 w-4 shrink-0 text-red-600" />{' '}
          {errorMsg || (loadErr instanceof Error ? loadErr.message : 'Lookup failed')}
        </div>
      )}

      {ctx && !ctx.found && (
        <p className="text-red-700 font-semibold">{ctx.reason || `No student found for ${activeUsn}.`}</p>
      )}

      {ctx?.found && ctx.student && (
        <div className="rounded-lg border border-slate-200 bg-white p-3.5 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-2">
            <div>
              <p className="font-extrabold text-slate-900">
                {ctx.student.full_name}{' '}
                <span className="font-mono text-indigo-700">({ctx.student.registration_number})</span>
              </p>
              <p className="text-[11px] text-slate-500">
                {ctx.student.program_code} · Sem {ctx.student.current_sem} · Status: {ctx.student.enrollment_status}
              </p>
            </div>
            {targetCycle && (
              <span
                className={cn(
                  'rounded-full px-2.5 py-0.5 text-[10px] font-bold',
                  feeMode === 'ARREAR_ONLY' ? 'bg-amber-100 text-amber-900' : 'bg-indigo-100 text-indigo-900'
                )}
              >
                {targetCycle.code} · {feeMode === 'ARREAR_ONLY' ? 'Arrear Fees Only (Reg ₹0)' : 'Regular + Arrear Fees'}
              </span>
            )}
          </div>

          {!targetCycle ? (
            <p className="text-amber-800 font-semibold">
              No active/open Exam Cycle selected. Open a cycle in Exams → Exam Cycles first.
            </p>
          ) : (
            <>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <p className="font-bold text-slate-800">
                    Regular Subjects ({regIds.length}/{regularCourses.length})
                  </p>
                  {regularCourses.length === 0 ? (
                    <p className="text-[11px] text-slate-400">No regular subjects for this cycle.</p>
                  ) : (
                    <div className="max-h-44 overflow-y-auto divide-y divide-slate-100 border border-slate-200 rounded-md">
                      {regularCourses.map((c) => (
                        <label key={c.course_id} className="flex items-center gap-2 px-2.5 py-1.5 hover:bg-slate-50 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={regIds.includes(c.course_id)}
                            onChange={() =>
                              setRegIds((p) =>
                                p.includes(c.course_id) ? p.filter((x) => x !== c.course_id) : [...p, c.course_id]
                              )
                            }
                            className="rounded border-slate-300 text-indigo-600"
                          />
                          <span className="font-mono font-bold text-slate-900">{c.course_code}</span>
                          <span className="text-slate-600 truncate flex-1">{c.course_title}</span>
                          <span className="font-mono text-slate-500">
                            {feeMode === 'ARREAR_ONLY' ? '₹0' : `₹${feeCfg?.regular_subject_fee ?? 0}`}
                          </span>
                        </label>
                      ))}
                    </div>
                  )}
                </div>

                <div className="space-y-1.5">
                  <p className="font-bold text-amber-950">
                    Pending Arrear / Backlog Subjects ({arrIds.length}/{arrearCourses.length})
                  </p>
                  {arrearCourses.length === 0 ? (
                    <p className="text-[11px] text-emerald-700 font-medium">No pending published arrears found.</p>
                  ) : (
                    <div className="max-h-44 overflow-y-auto divide-y divide-amber-100 border border-amber-200 rounded-md">
                      {arrearCourses.map((c) => (
                        <label key={c.course_id} className="flex items-center gap-2 px-2.5 py-1.5 hover:bg-amber-50/40 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={arrIds.includes(c.course_id)}
                            onChange={() =>
                              setArrIds((p) =>
                                p.includes(c.course_id) ? p.filter((x) => x !== c.course_id) : [...p, c.course_id]
                              )
                            }
                            className="rounded border-amber-400 text-amber-600"
                          />
                          <span className="font-mono font-bold text-slate-900">{c.course_code}</span>
                          <span className="rounded bg-amber-100 px-1 text-[9px] font-bold text-amber-900">
                            S{c.semester_number}
                          </span>
                          <span className="text-slate-600 truncate flex-1">{c.course_title}</span>
                          <span className="font-mono font-bold text-amber-900">
                            ₹{feeCfg?.arrear_subject_fee ?? 0}
                          </span>
                        </label>
                      ))}
                    </div>
                  )}
                </div>
              </div>

              {summary.arrearFeeRuleMissing && (
                <div className="rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-[11px] font-semibold text-amber-950 flex items-start gap-2">
                  <AlertTriangle className="h-4 w-4 text-amber-700 shrink-0 mt-0.5" />
                  <span>
                    Arrear exam fee rule is not configured yet for {ctx.student.program_level} programs. Go to{' '}
                    <strong>Exams → Fee Rules</strong> and create an active <strong>ARREAR</strong> fee rule before
                    submitting arrear applications.
                  </span>
                </div>
              )}

              <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-100">
                <p className="text-xs text-slate-700">
                  Selected: <strong>{summary.rCount} Regular + {summary.aCount} Arrear</strong> · Payable:{' '}
                  <strong className="font-mono text-indigo-800 text-sm">
                    ₹{summary.total.toLocaleString('en-IN')}
                  </strong>
                </p>
                <button
                  type="button"
                  disabled={submitMutation.isPending || (summary.rCount === 0 && summary.aCount === 0) || summary.arrearFeeRuleMissing}
                  onClick={() => submitMutation.mutate()}
                  className="inline-flex items-center gap-1.5 rounded-md bg-indigo-600 px-4 py-1.5 font-bold text-white hover:bg-indigo-700 disabled:opacity-40"
                >
                  <Sparkles className="h-3.5 w-3.5" />
                  {submitMutation.isPending
                    ? 'Submitting...'
                    : summary.total > 0
                      ? 'Submit Combined Application & Issue Challan'
                      : summary.arrearFeeRuleMissing
                        ? 'Configure Arrear Fee Rule First'
                        : 'Submit Combined Application (₹0 Waived)'}
                </button>
              </div>
            </>
          )}
        </div>
      )}
    </div>
  )
}
