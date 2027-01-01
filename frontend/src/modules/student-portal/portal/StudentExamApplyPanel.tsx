import { useEffect, useMemo, useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { AlertTriangle, CheckCircle2, ClipboardCheck, FileCheck2, Receipt, Sparkles } from 'lucide-react'
import { supabase } from '@/services/supabase'
import { cn } from '@/utils/cn'
import type { StudentExamApplicationContext } from './types'

interface Props {
  institutionId: string
  previewUsn: string
  selectedCycleId: string
  onSelectCycleId: (id: string) => void
  ctx: StudentExamApplicationContext | undefined
  isLoading: boolean
  onOpenChallans: () => void
}

export function StudentExamApplyPanel({
  institutionId,
  previewUsn,
  selectedCycleId,
  onSelectCycleId,
  ctx,
  isLoading,
  onOpenChallans,
}: Props) {
  const queryClient = useQueryClient()
  const [selectedRegularIds, setSelectedRegularIds] = useState<string[]>([])
  const [selectedArrearIds, setSelectedArrearIds] = useState<string[]>([])
  const [notice, setNotice] = useState<string | null>(null)
  const [errorMsg, setErrorMsg] = useState<string | null>(null)

  const activeCycle = ctx?.active_cycle ?? null
  const regularCourses = ctx?.regular_courses ?? []
  const arrearCourses = ctx?.arrear_courses ?? []
  const existingReg = ctx?.existing_registration ?? null
  const existingChallan = ctx?.existing_challan ?? null
  const feeCfg = ctx?.fee_config ?? null

  const isLockedByPayment =
    existingReg?.payment_status === 'PAID' ||
    existingChallan?.status === 'PAYMENT_SUBMITTED' ||
    existingChallan?.status === 'ACCOUNTS_RECONCILED'

  // Initialize selections from existing registration or default all regular courses checked
  useEffect(() => {
    setNotice(null)
    setErrorMsg(null)
    if (!activeCycle) {
      setSelectedRegularIds([])
      setSelectedArrearIds([])
      return
    }
    if (existingReg && existingReg.courses.length > 0) {
      const regIds = existingReg.courses
        .filter((c) => c.registration_category === 'REGULAR')
        .map((c) => c.course_id)
      const arrIds = existingReg.courses
        .filter((c) => c.registration_category !== 'REGULAR')
        .map((c) => c.course_id)
      setSelectedRegularIds(regIds)
      setSelectedArrearIds(arrIds)
    } else {
      setSelectedRegularIds(regularCourses.map((c) => c.course_id))
      setSelectedArrearIds([])
    }
  }, [ctx?.student?.id, activeCycle?.id, existingReg?.id, regularCourses])

  const feeMode = feeCfg?.fee_trigger_mode ?? activeCycle?.fee_trigger_mode ?? 'ARREAR_ONLY'

  const liveCalc = useMemo(() => {
    const regSet = new Set(selectedRegularIds)
    const arrSet = new Set(selectedArrearIds)
    const regSelected = regularCourses.filter((c) => regSet.has(c.course_id))
    const arrSelected = arrearCourses.filter((c) => arrSet.has(c.course_id))

    const regSubjTotal = regSelected.reduce((sum, c) => {
      if (feeMode === 'ARREAR_ONLY' || c.is_audit) return sum
      if (c.is_online) return sum + Number(feeCfg?.online_course_fee ?? 0)
      return sum + Number(feeCfg?.regular_subject_fee ?? 0)
    }, 0)

    const arrSubjTotal = arrSelected.reduce((sum, c) => {
      if (c.is_audit) return sum
      if (c.is_online) return sum + Number(feeCfg?.online_course_fee ?? 0)
      return sum + Number(feeCfg?.arrear_subject_fee ?? 0)
    }, 0)

    const shouldBillBase =
      (feeMode === 'BOTH_REGULAR_AND_ARREAR' && (regSelected.length > 0 || arrSelected.length > 0)) ||
      (feeMode === 'ARREAR_ONLY' && arrSelected.length > 0)

    const appFee = shouldBillBase ? Number(feeCfg?.application_fee ?? 0) : 0
    const gcFee = shouldBillBase ? Number(feeCfg?.grade_card_fee ?? 0) : 0
    const lateFee = shouldBillBase ? Number(feeCfg?.late_fee ?? 0) : 0
    const subjectTotal = regSubjTotal + arrSubjTotal
    const total = appFee + gcFee + subjectTotal + lateFee

    const hasNonAuditArrear = arrSelected.some((c) => !c.is_audit)
    const arrearFeeRuleMissing =
      hasNonAuditArrear &&
      Number(feeCfg?.arrear_subject_fee ?? 0) <= 0 &&
      Number(feeCfg?.application_fee ?? 0) <= 0 &&
      Number(feeCfg?.grade_card_fee ?? 0) <= 0

    return {
      regCount: regSelected.length,
      arrCount: arrSelected.length,
      regSubjTotal,
      arrSubjTotal,
      appFee,
      gcFee,
      lateFee,
      subjectTotal,
      total,
      arrearFeeRuleMissing,
    }
  }, [selectedRegularIds, selectedArrearIds, regularCourses, arrearCourses, feeCfg, feeMode])

  const submitMutation = useMutation({
    mutationFn: async () => {
      if (!activeCycle) throw new Error('No open Exam Cycle selected.')
      const { data, error } = await supabase.rpc('submit_student_exam_application', {
        p_institution_id: institutionId,
        p_exam_cycle_id: activeCycle.id,
        p_regular_course_ids: selectedRegularIds,
        p_arrear_course_ids: selectedArrearIds,
        p_preview_usn: previewUsn.trim() || null,
        p_remarks: null,
      })
      if (error) throw error
      return data as {
        ok: boolean
        cycle_code: string
        regular_count: number
        arrear_count: number
        total_fee: number
        challan_number: string | null
      }
    },
    onSuccess: (res) => {
      setErrorMsg(null)
      queryClient.invalidateQueries({ queryKey: ['student_exam_application_ctx', institutionId] })
      queryClient.invalidateQueries({ queryKey: ['student_exam_challans', institutionId] })
      queryClient.invalidateQueries({ queryKey: ['student_portal_snapshot', institutionId] })
      if (res.challan_number) {
        setNotice(
          `Application submitted (${res.regular_count} Regular + ${res.arrear_count} Arrear). Challan ${res.challan_number} (₹${Number(res.total_fee).toLocaleString('en-IN')}) generated — routing you to Fee Challans to complete payment & unlock your Hall Ticket.`
        )
        onOpenChallans()
      } else {
        setNotice(
          `Regular Exam Application Auto-Approved (${res.regular_count} Regular subjects · ₹0 Waived). Your Hall Ticket is now available under Hall Ticket.`
        )
      }
    },
    onError: (err) => {
      const msg =
        err instanceof Error
          ? err.message
          : typeof (err as { message?: unknown })?.message === 'string'
            ? String((err as { message: string }).message)
            : 'Unable to submit exam application'
      setErrorMsg(msg)
    },
  })

  if (isLoading) {
    return (
      <div className="rounded-2xl bg-white border border-slate-200 p-6 text-center text-xs text-slate-500">
        Checking open examination cycles &amp; pending arrears...
      </div>
    )
  }

  const openCycles = ctx?.open_cycles ?? []

  if (!activeCycle) {
    return (
      <div className="rounded-2xl bg-white border border-slate-200 p-6 text-center space-y-2 text-xs">
        <ClipboardCheck className="h-7 w-7 text-slate-300 mx-auto" />
        <p className="font-bold text-slate-800">No Open Exam Application Window</p>
        <p className="text-[11px] text-slate-500">
          When COE opens an Examination Cycle for registration, your Regular semester subjects and any pending Arrear /
          Backlog subjects will appear here automatically for combined application.
        </p>
        {(ctx?.pending_arrear_count ?? 0) > 0 && (
          <p className="inline-block rounded-full bg-amber-50 border border-amber-200 px-3 py-1 text-[11px] font-semibold text-amber-900">
            You have {ctx?.pending_arrear_count} pending Arrear subject(s) ready once COE opens registration.
          </p>
        )}
      </div>
    )
  }

  const toggleRegular = (id: string) => {
    if (isLockedByPayment) return
    setSelectedRegularIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]))
  }

  const toggleArrear = (id: string) => {
    if (isLockedByPayment) return
    setSelectedArrearIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]))
  }

  return (
    <div className="space-y-3 text-xs">
      {notice && (
        <div className="rounded-2xl bg-emerald-50 border border-emerald-200 p-3 text-emerald-900 font-semibold flex items-start gap-2">
          <CheckCircle2 className="h-4 w-4 text-emerald-600 shrink-0 mt-0.5" />
          <div className="space-y-1.5 flex-1">
            <p>{notice}</p>
            {existingChallan && existingChallan.status === 'GENERATED' && (
              <button
                type="button"
                onClick={onOpenChallans}
                className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-3 py-1 text-[11px] font-bold text-white hover:bg-emerald-700"
              >
                <Receipt className="h-3.5 w-3.5" /> Pay / Submit UTR Now →
              </button>
            )}
          </div>
        </div>
      )}

      {errorMsg && (
        <div className="rounded-2xl bg-red-50 border border-red-200 p-3 text-red-700 font-semibold flex items-start gap-2">
          <AlertTriangle className="h-4 w-4 text-red-600 shrink-0 mt-0.5" />
          <span>{errorMsg}</span>
        </div>
      )}

      {/* Cycle Header & Fee Trigger Mode Banner */}
      <div className="rounded-2xl bg-[#1a1c4b] text-white p-4 space-y-2.5 shadow-xs">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <p className="text-[10px] font-bold uppercase tracking-wider text-amber-300">
              Combined Exam Application (Regular + Arrear)
            </p>
            <h3 className="text-sm font-extrabold leading-tight">{activeCycle.name}</h3>
            <p className="text-[11px] text-indigo-200 mt-0.5">
              Cycle: <strong className="font-mono">{activeCycle.code}</strong> · AY {activeCycle.academic_year}
              {activeCycle.registration_ends_at ? ` · Closes ${activeCycle.registration_ends_at.slice(0, 10)}` : ''}
            </p>
          </div>
          <span
            className={cn(
              'rounded-full px-2.5 py-0.5 text-[10px] font-extrabold',
              feeMode === 'ARREAR_ONLY'
                ? 'bg-amber-400 text-slate-950'
                : 'bg-emerald-400 text-slate-950'
            )}
          >
            {feeMode === 'ARREAR_ONLY' ? 'Arrear Fees Only (Regular ₹0)' : 'Regular + Arrear Fees'}
          </span>
        </div>

        {openCycles.length > 1 && (
          <select
            value={selectedCycleId || activeCycle.id}
            onChange={(e) => onSelectCycleId(e.target.value)}
            className="w-full rounded-xl bg-slate-900/70 border border-indigo-400/40 px-2.5 py-1.5 text-xs font-semibold text-white"
          >
            {openCycles.map((oc) => (
              <option key={oc.id} value={oc.id} className="text-slate-900">
                {oc.code} — {oc.name}
              </option>
            ))}
          </select>
        )}

        <p className="text-[11px] text-indigo-100/90">
          {feeMode === 'ARREAR_ONLY'
            ? 'Regular current-semester exam fees are covered under college fees (₹0). Select any pending Arrear subjects below to pay Arrear exam fees and generate your Challan.'
            : 'Both Regular current-semester subjects and selected Arrear subjects are billed together in a single combined Exam Fee Challan.'}
        </p>
      </div>

      {/* Existing Submission Status Card */}
      {existingReg && (
        <div className="rounded-2xl border border-emerald-200 bg-emerald-50/50 p-3.5 space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="font-extrabold text-emerald-900 flex items-center gap-1.5">
              <FileCheck2 className="h-4 w-4 text-emerald-600" />
              Application Status: {existingReg.status} ({existingReg.courses.length} subjects)
            </p>
            <span
              className={cn(
                'rounded-full px-2 py-0.5 text-[10px] font-bold',
                existingReg.payment_status === 'PAID' || existingReg.payment_status === 'WAIVED'
                  ? 'bg-emerald-100 text-emerald-800'
                  : 'bg-amber-100 text-amber-900'
              )}
            >
              Fee: ₹{Number(existingReg.total_fee).toLocaleString('en-IN')} ({existingReg.payment_status})
            </span>
          </div>
          {existingChallan && (
            <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-emerald-200/70">
              <p className="text-[11px] text-slate-700">
                Challan <strong className="font-mono">{existingChallan.challan_number}</strong> ·{' '}
                <strong>{existingChallan.status}</strong>
              </p>
              <button
                type="button"
                onClick={onOpenChallans}
                className="inline-flex items-center gap-1 rounded-lg bg-indigo-600 px-3 py-1 text-[11px] font-bold text-white hover:bg-indigo-700"
              >
                <Receipt className="h-3.5 w-3.5" /> Open Challan &amp; Pay →
              </button>
            </div>
          )}
          {isLockedByPayment && (
            <p className="text-[11px] text-amber-900 font-semibold">
              Payment has already been submitted/reconciled. Contact Front Office / COE if you need to add more arrears.
            </p>
          )}
        </div>
      )}

      {/* Section 1: Regular Current-Semester Subjects */}
      <div className="rounded-2xl bg-white border border-slate-200 p-3.5 space-y-2.5 shadow-xs">
        <div className="flex items-center justify-between gap-2">
          <div>
            <p className="font-extrabold text-slate-900">
              1. Regular Subjects — Sem {ctx?.student?.current_sem ?? ''} ({selectedRegularIds.length}/
              {regularCourses.length})
            </p>
            <p className="text-[10px] text-slate-500">
              {feeMode === 'ARREAR_ONLY'
                ? '₹0 per regular subject (covered in annual/tuition fee)'
                : `₹${Number(feeCfg?.regular_subject_fee ?? 0)} per regular subject`}
            </p>
          </div>
          {regularCourses.length > 0 && !isLockedByPayment && (
            <button
              type="button"
              onClick={() =>
                setSelectedRegularIds((prev) =>
                  prev.length === regularCourses.length ? [] : regularCourses.map((c) => c.course_id)
                )
              }
              className="text-[11px] font-bold text-indigo-600 hover:underline"
            >
              {selectedRegularIds.length === regularCourses.length ? 'Unselect All' : 'Select All'}
            </button>
          )}
        </div>

        {regularCourses.length === 0 ? (
          <p className="text-[11px] text-slate-500 py-2">
            No current-semester Regular subjects apply to this cycle (or enrollment status is{' '}
            <strong>{ctx?.student?.enrollment_status}</strong>). You can still select Arrear subjects below.
          </p>
        ) : (
          <div className="divide-y divide-slate-100 border border-slate-200 rounded-xl overflow-hidden">
            {regularCourses.map((c) => {
              const checked = selectedRegularIds.includes(c.course_id)
              const subjFee =
                feeMode === 'ARREAR_ONLY' || c.is_audit
                  ? 0
                  : c.is_online
                    ? Number(feeCfg?.online_course_fee ?? 0)
                    : Number(feeCfg?.regular_subject_fee ?? 0)
              return (
                <label
                  key={c.course_id}
                  className={cn(
                    'flex items-center gap-2.5 px-3 py-2 cursor-pointer transition',
                    checked ? 'bg-indigo-50/40' : 'bg-white hover:bg-slate-50',
                    isLockedByPayment && 'opacity-70 cursor-not-allowed'
                  )}
                >
                  <input
                    type="checkbox"
                    disabled={isLockedByPayment}
                    checked={checked}
                    onChange={() => toggleRegular(c.course_id)}
                    className="h-4 w-4 rounded border-slate-300 text-indigo-600 shrink-0"
                  />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <span className="font-mono font-bold text-slate-900">{c.course_code}</span>
                      <span className="rounded bg-indigo-100 px-1.5 py-0.2 text-[9px] font-bold text-indigo-800">
                        REGULAR
                      </span>
                      {c.is_online && (
                        <span className="rounded bg-amber-100 px-1.5 py-0.2 text-[9px] font-bold text-amber-800">
                          ONLINE
                        </span>
                      )}
                    </div>
                    <p className="text-[10px] text-slate-600 truncate">{c.course_title}</p>
                  </div>
                  <span className="font-mono font-bold text-slate-700 shrink-0">
                    {subjFee === 0 ? '₹0' : `₹${subjFee}`}
                  </span>
                </label>
              )
            })}
          </div>
        )}
      </div>

      {/* Section 2: Pending Arrear / Backlog Subjects */}
      <div className="rounded-2xl bg-white border border-amber-200 p-3.5 space-y-2.5 shadow-xs">
        <div className="flex items-center justify-between gap-2">
          <div>
            <p className="font-extrabold text-amber-950">
              2. Pending Arrear / Backlog Subjects ({selectedArrearIds.length}/{arrearCourses.length})
            </p>
            <p className="text-[10px] text-amber-800/80">
              Auto-detected from published past results · ₹{Number(feeCfg?.arrear_subject_fee ?? 0)} per arrear subject
            </p>
          </div>
          {arrearCourses.length > 0 && !isLockedByPayment && (
            <button
              type="button"
              onClick={() =>
                setSelectedArrearIds((prev) =>
                  prev.length === arrearCourses.length ? [] : arrearCourses.map((c) => c.course_id)
                )
              }
              className="text-[11px] font-bold text-amber-700 hover:underline"
            >
              {selectedArrearIds.length === arrearCourses.length ? 'Clear All' : 'Select All Arrears'}
            </button>
          )}
        </div>

        {arrearCourses.length === 0 ? (
          <div className="rounded-xl bg-emerald-50/70 border border-emerald-200 px-3 py-2.5 text-[11px] font-semibold text-emerald-800 flex items-center gap-2">
            <CheckCircle2 className="h-4 w-4 text-emerald-600 shrink-0" />
            Zero pending Arrears / Backlogs found for your USN.
          </div>
        ) : (
          <div className="divide-y divide-amber-100 border border-amber-200 rounded-xl overflow-hidden">
            {arrearCourses.map((c) => {
              const checked = selectedArrearIds.includes(c.course_id)
              const subjFee = c.is_audit
                ? 0
                : c.is_online
                  ? Number(feeCfg?.online_course_fee ?? 0)
                  : Number(feeCfg?.arrear_subject_fee ?? 0)
              return (
                <label
                  key={c.course_id}
                  className={cn(
                    'flex items-center gap-2.5 px-3 py-2 cursor-pointer transition',
                    checked ? 'bg-amber-50/80' : 'bg-white hover:bg-amber-50/30',
                    isLockedByPayment && 'opacity-70 cursor-not-allowed'
                  )}
                >
                  <input
                    type="checkbox"
                    disabled={isLockedByPayment}
                    checked={checked}
                    onChange={() => toggleArrear(c.course_id)}
                    className="h-4 w-4 rounded border-amber-400 text-amber-600 shrink-0"
                  />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <span className="font-mono font-bold text-slate-900">{c.course_code}</span>
                      <span className="rounded bg-amber-100 px-1.5 py-0.2 text-[9px] font-extrabold text-amber-900">
                        ARREAR · S{c.semester_number} · Att #{c.attempt_number}
                      </span>
                      {c.last_grade_code && (
                        <span className="rounded bg-red-100 px-1 py-0.2 text-[9px] font-bold text-red-700">
                          Prev: {c.last_grade_code}
                        </span>
                      )}
                    </div>
                    <p className="text-[10px] text-slate-600 truncate">{c.course_title}</p>
                  </div>
                  <span className="font-mono font-extrabold text-amber-900 shrink-0">₹{subjFee}</span>
                </label>
              )
            })}
          </div>
        )}
      </div>

      {/* Live Fee Breakdown & Submit */}
      <div className="rounded-2xl bg-white border border-indigo-200 p-4 space-y-3 shadow-xs">
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-center">
          <div className="rounded-xl bg-slate-50 p-2">
            <p className="text-[10px] text-slate-500">Selected</p>
            <p className="font-extrabold text-slate-900">
              {liveCalc.regCount} Reg + {liveCalc.arrCount} Arr
            </p>
          </div>
          <div className="rounded-xl bg-slate-50 p-2">
            <p className="text-[10px] text-slate-500">App + Grade Card</p>
            <p className="font-mono font-bold text-slate-800">
              ₹{(liveCalc.appFee + liveCalc.gcFee).toLocaleString('en-IN')}
            </p>
          </div>
          <div className="rounded-xl bg-slate-50 p-2">
            <p className="text-[10px] text-slate-500">Subject Fees</p>
            <p className="font-mono font-bold text-slate-800">₹{liveCalc.subjectTotal.toLocaleString('en-IN')}</p>
          </div>
          <div className="rounded-xl bg-indigo-50 border border-indigo-200 p-2">
            <p className="text-[10px] font-bold text-indigo-700">Total Payable</p>
            <p className="text-base font-black font-mono text-indigo-950">
              ₹{liveCalc.total.toLocaleString('en-IN')}
            </p>
          </div>
        </div>

        {liveCalc.lateFee > 0 && (
          <p className="text-[11px] font-semibold text-red-700">
            Includes Late Fee of ₹{liveCalc.lateFee.toLocaleString('en-IN')} (late window active).
          </p>
        )}

        {liveCalc.arrearFeeRuleMissing && (
          <div className="rounded-xl border border-amber-300 bg-amber-50 p-2.5 text-[11px] text-amber-950 font-semibold flex items-start gap-2">
            <AlertTriangle className="h-4 w-4 text-amber-700 shrink-0 mt-0.5" />
            <span>
              Arrear exam fee rule is not configured yet for {ctx?.student?.program_level ?? 'this'} program level.
              COE / Admin must set up an active Arrear Fee Rule under <strong>Exams → Fee Rules</strong> before arrear
              challans can be generated.
            </span>
          </div>
        )}

        {liveCalc.arrCount > 0 && !liveCalc.arrearFeeRuleMissing && (
          <p className="text-[11px] text-amber-900 font-medium">
            Regular subjects under Arrear-Only mode are auto-approved at ₹0, while selected Arrear subjects stay pending
            until you pay the generated Fee Challan and submit your UTR.
          </p>
        )}

        <button
          type="button"
          disabled={
            isLockedByPayment ||
            submitMutation.isPending ||
            (liveCalc.regCount === 0 && liveCalc.arrCount === 0) ||
            liveCalc.arrearFeeRuleMissing
          }
          onClick={() => submitMutation.mutate()}
          className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-[#1a1c4b] px-4 py-3 text-xs font-extrabold text-white hover:bg-slate-900 disabled:opacity-40"
        >
          <Sparkles className="h-4 w-4 text-amber-300" />
          {submitMutation.isPending
            ? 'Submitting Application...'
            : liveCalc.arrearFeeRuleMissing
              ? 'Arrear Fee Rule Not Configured Yet — Contact COE'
            : existingReg
              ? liveCalc.total > 0
                ? `Update Application & Refresh Challan (₹${liveCalc.total.toLocaleString('en-IN')})`
                : 'Update Combined Exam Application (₹0)'
              : liveCalc.total > 0
                ? `Submit & Generate Fee Challan (₹${liveCalc.total.toLocaleString('en-IN')})`
                : 'Confirm Exam Application (₹0 — No Fee Due)'}
        </button>
      </div>
    </div>
  )
}
