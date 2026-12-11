import { useEffect, useMemo, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  AlertTriangle,
  Building2,
  CalendarClock,
  CheckCircle2,
  CreditCard,
  Landmark,
  Plus,
  Printer,
  Save,
  ShieldCheck,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react'
import { supabase } from '@/services/supabase'
import { cn } from '@/utils/cn'
import type { PublicPaymentConfig } from './challanPrint'
import { printBankFeeDemandLetterPdf, type DemandLetterAllocation } from './bankDemandLetterPrint'
import { resolveInstitutionFeeMasters, type InstitutionFeeMasters } from './feeMasterHelpers'
import {
  computeLayeredFeeSummary,
  generateTenureSchedule,
  SUBSIDY_SCHEME_PRESETS,
  TENURE_PLAN_OPTIONS,
  validateCustomInstallmentSum,
  type EducationLoanStatus,
  type FeeTenurePlanType,
  type InstallmentDraft,
  type StudentEducationLoanRow,
  type StudentFeeInstallmentRow,
  type StudentFeeSubsidyRow,
  type SubsidyAccountingMode,
  type SubsidyStatus,
} from './feeTenureHelpers'

interface TuitionLedgerRpcPayload {
  found: boolean
  allocation: (DemandLetterAllocation & {
    id: string
    student_id: string
    tenure_plan_type: FeeTenurePlanType
    status: string
    concession_reason: string | null
  }) | null
  installments: StudentFeeInstallmentRow[]
  subsidies: StudentFeeSubsidyRow[]
  loans: StudentEducationLoanRow[]
  payment_config: PublicPaymentConfig | null
}

interface Props {
  institutionId: string
  institutionName: string
  allocationId: string
  studentId: string
  academicYear: string
  canManage: boolean
  onClose: () => void
}

export function FeeAllocationTenureDrawer({
  institutionId,
  institutionName,
  allocationId,
  studentId,
  academicYear,
  canManage,
  onClose,
}: Props) {
  const queryClient = useQueryClient()
  const [tab, setTab] = useState<'TENURE' | 'LOANS' | 'SUBSIDIES'>('TENURE')
  const [notice, setNotice] = useState<string | null>(null)
  const [errorMsg, setErrorMsg] = useState<string | null>(null)

  const [planType, setPlanType] = useState<FeeTenurePlanType>('TWO_TERM')
  const [firstDueDate, setFirstDueDate] = useState(() => new Date().toISOString().slice(0, 10))
  const [drafts, setDrafts] = useState<InstallmentDraft[]>([])

  const [payAmount, setPayAmount] = useState('')
  const [payMode, setPayMode] = useState('UPI_QR')
  const [payRef, setPayRef] = useState('')

  const [loanBank, setLoanBank] = useState('')
  const [loanBranch, setLoanBranch] = useState('')
  const [loanRef, setLoanRef] = useState('')
  const [loanAmount, setLoanAmount] = useState('')
  const [loanExpDate, setLoanExpDate] = useState('')
  const [loanStatus, setLoanStatus] = useState<EducationLoanStatus>('SANCTIONED_AWAITING_DISBURSEMENT')

  const [subScheme, setSubScheme] = useState('')
  const [subMode, setSubMode] = useState<SubsidyAccountingMode>('COLLEGE_OFFSET')
  const [subRef, setSubRef] = useState('')
  const [subClaimed, setSubClaimed] = useState('')
  const [subSanctioned, setSubSanctioned] = useState('')
  const [subStatus, setSubStatus] = useState<SubsidyStatus>('SANCTIONED')
  const [subDeferDate, setSubDeferDate] = useState('')

  const { data: rawMasters } = useQuery<Partial<InstitutionFeeMasters> | null>({
    queryKey: ['institution_fee_masters', institutionId],
    enabled: Boolean(institutionId),
    staleTime: 120_000,
    queryFn: async () => {
      const { data, error } = await supabase
        .from('institution_fee_masters')
        .select('*')
        .eq('institution_id', institutionId)
        .maybeSingle()
      if (error) return null
      return (data as Partial<InstitutionFeeMasters> | null) ?? null
    },
  })
  const tenantSubsidyPresets = useMemo(
    () => resolveInstitutionFeeMasters(rawMasters).subsidy_schemes_json.map((s) => s.name),
    [rawMasters]
  )

  const { data: ledger, isLoading } = useQuery<TuitionLedgerRpcPayload>({
    queryKey: ['student_tuition_fee_ledger_drawer', institutionId, studentId, academicYear],
    enabled: Boolean(institutionId && studentId),
    queryFn: async () => {
      const { data, error } = await supabase.rpc('get_student_tuition_fee_ledger', {
        p_institution_id: institutionId,
        p_student_id: studentId,
        p_preview_usn: null,
        p_academic_year: academicYear,
      })
      if (error) throw error
      return data as TuitionLedgerRpcPayload
    },
  })

  const alloc = ledger?.allocation ?? null
  const installments = ledger?.installments ?? []
  const subsidies = ledger?.subsidies ?? []
  const loans = ledger?.loans ?? []
  const todayIso = new Date().toISOString().slice(0, 10)

  const summary = useMemo(() => {
    if (!alloc) return null
    return computeLayeredFeeSummary({
      grossAmount: alloc.gross_amount,
      concessionAmount: alloc.concession_amount,
      amountPaid: alloc.amount_paid,
      installments,
      subsidies,
      loans,
      todayIso,
    })
  }, [alloc, installments, subsidies, loans, todayIso])

  useEffect(() => {
    if (!alloc) return
    setPlanType((alloc.tenure_plan_type as FeeTenurePlanType) || 'TWO_TERM')
    if (installments.length > 0) {
      setDrafts(
        installments.map((it) => ({
          installment_no: it.installment_no,
          label: it.label,
          due_date: it.due_date,
          due_amount: Number(it.due_amount),
        }))
      )
      setFirstDueDate(installments[0].due_date)
    } else {
      const target = summary ? summary.studentSelfPayable || alloc.net_payable : alloc.net_payable
      setDrafts(
        generateTenureSchedule({
          targetAmount: target,
          planType: 'TWO_TERM',
          firstDueDateIso: todayIso,
        })
      )
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [alloc?.id, installments.length])

  const invalidate = () => {
    queryClient.invalidateQueries({ queryKey: ['student_tuition_fee_ledger_drawer', institutionId] })
    queryClient.invalidateQueries({ queryKey: ['student_fee_allocations', institutionId] })
    queryClient.invalidateQueries({ queryKey: ['student_tuition_fee_ledger', institutionId] })
  }

  const expectedScheduleTarget = summary
    ? Math.max(0, Number((alloc ? alloc.net_payable - summary.collegeSubsidyOffset - summary.loanSanctionedTotal : 0).toFixed(2)))
    : Number(alloc?.net_payable ?? 0)
  const draftCheck = useMemo(
    () => validateCustomInstallmentSum(drafts, expectedScheduleTarget || Number(alloc?.net_payable ?? 0)),
    [drafts, expectedScheduleTarget, alloc?.net_payable]
  )

  const saveTenureMutation = useMutation({
    mutationFn: async () => {
      if (drafts.length === 0) throw new Error('Add at least one installment row.')
      const { error } = await supabase.rpc('configure_student_fee_installments_atomic', {
        p_institution_id: institutionId,
        p_allocation_id: allocationId,
        p_plan_type: planType,
        p_installments: drafts.map((d, idx) => ({
          installment_no: idx + 1,
          label: d.label.trim() || `Installment ${idx + 1}`,
          due_date: d.due_date,
          due_amount: Math.max(0, Number(d.due_amount) || 0),
        })),
      })
      if (error) throw error
    },
    onSuccess: () => {
      setErrorMsg(null)
      setNotice('Saved payment tenure & installment schedule (existing receipts auto-allocated FIFO).')
      invalidate()
    },
    onError: (err) => setErrorMsg(err instanceof Error ? err.message : 'Failed to save tenure'),
  })

  const postPaymentMutation = useMutation({
    mutationFn: async (args: {
      amount: number
      mode: string
      ref: string
      sourceType: 'SELF' | 'LOAN' | 'SUBSIDY'
      sourceId?: string | null
    }) => {
      if (!(args.amount > 0)) throw new Error('Enter a valid positive payment amount.')
      const { error } = await supabase.rpc('post_student_fee_payment_fifo_atomic', {
        p_institution_id: institutionId,
        p_allocation_id: allocationId,
        p_amount: args.amount,
        p_payment_mode: args.mode,
        p_payment_ref: args.ref.trim() || null,
        p_source_type: args.sourceType,
        p_source_id: args.sourceId ?? null,
        p_remarks: null,
      })
      if (error) throw error
    },
    onSuccess: () => {
      setErrorMsg(null)
      setPayAmount('')
      setPayRef('')
      setNotice('Posted payment receipt & reconciled ledger FIFO.')
      invalidate()
    },
    onError: (err) => setErrorMsg(err instanceof Error ? err.message : 'Payment posting failed'),
  })

  const addLoanMutation = useMutation({
    mutationFn: async () => {
      if (!loanBank.trim()) throw new Error('Enter the Bank / Lender name.')
      const amt = Number(loanAmount)
      if (!(amt > 0)) throw new Error('Enter a valid sanctioned / applied loan amount.')
      const { error } = await supabase.from('student_education_loans').insert({
        institution_id: institutionId,
        allocation_id: allocationId,
        student_id: studentId,
        academic_year: academicYear,
        bank_name: loanBank.trim(),
        branch_name: loanBranch.trim() || null,
        loan_account_ref: loanRef.trim() || null,
        sanctioned_amount: amt,
        disbursed_amount: 0,
        expected_disbursement_date: loanExpDate || null,
        status: loanStatus,
        submitted_by_student: false,
      })
      if (error) throw error
    },
    onSuccess: () => {
      setErrorMsg(null)
      setLoanBank('')
      setLoanBranch('')
      setLoanRef('')
      setLoanAmount('')
      setNotice('Saved Education Loan record (grace shield active while awaiting bank NEFT).')
      invalidate()
    },
    onError: (err) => setErrorMsg(err instanceof Error ? err.message : 'Failed to save loan'),
  })

  const updateLoanStatusMutation = useMutation({
    mutationFn: async ({ id, status }: { id: string; status: EducationLoanStatus }) => {
      const { error } = await supabase
        .from('student_education_loans')
        .update({ status, updated_at: new Date().toISOString() })
        .eq('id', id)
        .eq('institution_id', institutionId)
      if (error) throw error
    },
    onSuccess: () => {
      setNotice('Updated Education Loan status.')
      invalidate()
    },
    onError: (err) => setErrorMsg(err instanceof Error ? err.message : 'Failed to update loan'),
  })

  const addSubsidyMutation = useMutation({
    mutationFn: async () => {
      if (!subScheme.trim()) throw new Error('Enter the Scholarship / Subsidy scheme name.')
      const claimed = Math.max(0, Number(subClaimed) || 0)
      const sanc = Math.max(0, Number(subSanctioned) || claimed)
      const { error } = await supabase.from('student_fee_subsidies').insert({
        institution_id: institutionId,
        allocation_id: allocationId,
        student_id: studentId,
        academic_year: academicYear,
        scheme_name: subScheme.trim(),
        accounting_mode: subMode,
        application_ref: subRef.trim() || null,
        claimed_amount: claimed,
        sanctioned_amount: sanc,
        disbursed_amount: 0,
        status: subStatus,
        deferred_until: subDeferDate || null,
        submitted_by_student: false,
      })
      if (error) throw error
    },
    onSuccess: () => {
      setErrorMsg(null)
      setSubRef('')
      setSubClaimed('')
      setSubSanctioned('')
      setNotice('Saved Govt Subsidy / Scholarship record.')
      invalidate()
    },
    onError: (err) => setErrorMsg(err instanceof Error ? err.message : 'Failed to save subsidy'),
  })

  const updateSubsidyStatusMutation = useMutation({
    mutationFn: async ({ id, status }: { id: string; status: SubsidyStatus }) => {
      const { error } = await supabase
        .from('student_fee_subsidies')
        .update({ status, updated_at: new Date().toISOString() })
        .eq('id', id)
        .eq('institution_id', institutionId)
      if (error) throw error
    },
    onSuccess: () => {
      setNotice('Updated Govt Subsidy status.')
      invalidate()
    },
    onError: (err) => setErrorMsg(err instanceof Error ? err.message : 'Failed to update subsidy'),
  })

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-slate-900/50">
      <div className="w-full max-w-3xl bg-white h-full flex flex-col shadow-2xl border-l border-slate-200 text-xs">
        <div className="px-5 py-3.5 border-b border-slate-200 bg-slate-50 flex items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-extrabold text-slate-900">
              Fee Tenure, Education Loans &amp; Subsidies — {alloc?.usn ?? '...'}
            </h3>
            <p className="text-[11px] text-slate-500">
              {alloc?.student_name} · {alloc?.program_code} · {alloc?.admission_route} · AY {academicYear}
            </p>
          </div>
          <div className="flex items-center gap-2">
            {alloc && (
              <button
                type="button"
                onClick={() =>
                  printBankFeeDemandLetterPdf({
                    institutionId,
                    institutionName,
                    allocation: alloc,
                    paymentConfig: ledger?.payment_config ?? null,
                  })
                }
                className="inline-flex items-center gap-1 rounded-md border border-indigo-300 bg-indigo-50 px-2.5 py-1.5 font-bold text-indigo-800 hover:bg-indigo-100"
              >
                <Printer className="h-3.5 w-3.5" /> Bank Demand Letter PDF
              </button>
            )}
            <button type="button" onClick={onClose} className="p-1.5 rounded-md text-slate-500 hover:bg-slate-200">
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        <div className="p-4 overflow-y-auto flex-1 space-y-4">
          {isLoading || !alloc || !summary ? (
            <div className="py-12 text-center text-slate-500">Loading student fee ledger...</div>
          ) : (
            <>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                <div className="rounded-lg border border-slate-200 bg-slate-50 p-2.5">
                  <p className="text-[10px] text-slate-500">Annual Net Demand</p>
                  <p className="text-sm font-black font-mono text-slate-900">
                    ₹{Number(alloc.net_payable).toLocaleString('en-IN')}
                  </p>
                </div>
                <div className="rounded-lg border border-emerald-200 bg-emerald-50/50 p-2.5">
                  <p className="text-[10px] text-emerald-800">Subsidy Offset / Loan</p>
                  <p className="text-sm font-black font-mono text-emerald-900">
                    ₹{(summary.collegeSubsidyOffset + summary.loanSanctionedTotal).toLocaleString('en-IN')}
                  </p>
                  <p className="text-[9px] text-emerald-700">
                    Govt Pending: ₹{summary.govtReceivablePending.toLocaleString('en-IN')}
                  </p>
                </div>
                <div className="rounded-lg border border-indigo-200 bg-indigo-50/50 p-2.5">
                  <p className="text-[10px] text-indigo-800">Paid So Far</p>
                  <p className="text-sm font-black font-mono text-indigo-950">
                    ₹{Number(alloc.amount_paid).toLocaleString('en-IN')}
                  </p>
                  <p className="text-[9px] text-indigo-700">Bal: ₹{summary.totalBalanceDue.toLocaleString('en-IN')}</p>
                </div>
                <div
                  className={cn(
                    'rounded-lg border p-2.5',
                    summary.hallTicketFeeClear
                      ? 'border-emerald-300 bg-emerald-50 text-emerald-950'
                      : 'border-amber-300 bg-amber-50 text-amber-950'
                  )}
                >
                  <p className="text-[10px] font-bold">Currently Due Now</p>
                  <p className="text-sm font-black font-mono">
                    ₹{summary.currentlyDueNow.toLocaleString('en-IN')}
                  </p>
                  <p className="text-[9px] font-bold">
                    {summary.hallTicketFeeClear ? 'Hall Ticket Clear' : 'Installment Due'}
                  </p>
                </div>
              </div>

              {notice && (
                <div className="flex items-center gap-2 rounded-md bg-emerald-50 border border-emerald-200 px-3 py-2 text-emerald-800">
                  <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" /> {notice}
                </div>
              )}
              {errorMsg && (
                <div className="flex items-center gap-2 rounded-md bg-red-50 border border-red-200 px-3 py-2 text-red-700">
                  <AlertTriangle className="h-4 w-4 shrink-0 text-red-600" /> {errorMsg}
                </div>
              )}

              <div className="inline-flex rounded-lg border border-slate-200 bg-slate-100 p-0.5">
                <button
                  type="button"
                  onClick={() => setTab('TENURE')}
                  className={cn(
                    'inline-flex items-center gap-1 rounded-md px-3 py-1.5 font-bold',
                    tab === 'TENURE' ? 'bg-white text-indigo-900 shadow-xs' : 'text-slate-600'
                  )}
                >
                  <CalendarClock className="h-3.5 w-3.5" /> Payment Tenure ({installments.length})
                </button>
                <button
                  type="button"
                  onClick={() => setTab('LOANS')}
                  className={cn(
                    'inline-flex items-center gap-1 rounded-md px-3 py-1.5 font-bold',
                    tab === 'LOANS' ? 'bg-white text-indigo-900 shadow-xs' : 'text-slate-600'
                  )}
                >
                  <Landmark className="h-3.5 w-3.5" /> Education Loans ({loans.length})
                </button>
                <button
                  type="button"
                  onClick={() => setTab('SUBSIDIES')}
                  className={cn(
                    'inline-flex items-center gap-1 rounded-md px-3 py-1.5 font-bold',
                    tab === 'SUBSIDIES' ? 'bg-white text-indigo-900 shadow-xs' : 'text-slate-600'
                  )}
                >
                  <Building2 className="h-3.5 w-3.5" /> Govt Subsidies / Scholarships ({subsidies.length})
                </button>
              </div>

              {tab === 'TENURE' && (
                <div className="space-y-4">
                  {canManage && summary.totalBalanceDue > 0 && (
                    <div className="rounded-xl border border-emerald-200 bg-emerald-50/40 p-3 space-y-2">
                      <p className="font-bold text-emerald-950 flex items-center gap-1.5">
                        <CreditCard className="h-3.5 w-3.5 text-emerald-600" /> Post Self-Payment Receipt (Auto FIFO
                        Allocation)
                      </p>
                      <div className="grid grid-cols-1 sm:grid-cols-4 gap-2">
                        <input
                          type="number"
                          min={1}
                          value={payAmount}
                          onChange={(e) => setPayAmount(e.target.value)}
                          placeholder={`Amount (Bal ₹${summary.totalBalanceDue})`}
                          className="rounded border border-emerald-300 bg-white px-2.5 py-1.5 font-mono"
                        />
                        <select
                          value={payMode}
                          onChange={(e) => setPayMode(e.target.value)}
                          className="rounded border border-emerald-300 bg-white px-2 py-1.5"
                        >
                          <option value="UPI_QR">UPI / QR</option>
                          <option value="BANK_TRANSFER">NEFT / RTGS</option>
                          <option value="COUNTER_CASH_DD">Cash / DD</option>
                          <option value="GATEWAY_RAZORPAY">Online Gateway</option>
                        </select>
                        <input
                          value={payRef}
                          onChange={(e) => setPayRef(e.target.value)}
                          placeholder="UTR / Receipt Ref"
                          className="rounded border border-emerald-300 bg-white px-2.5 py-1.5 font-mono"
                        />
                        <button
                          type="button"
                          disabled={postPaymentMutation.isPending || !payAmount}
                          onClick={() =>
                            postPaymentMutation.mutate({
                              amount: Number(payAmount),
                              mode: payMode,
                              ref: payRef,
                              sourceType: 'SELF',
                            })
                          }
                          className="rounded-md bg-emerald-600 px-3 py-1.5 font-bold text-white hover:bg-emerald-700 disabled:opacity-40"
                        >
                          Post FIFO Receipt
                        </button>
                      </div>
                    </div>
                  )}

                  <div className="rounded-xl border border-slate-200 p-3.5 space-y-3">
                    <div className="flex flex-wrap items-end justify-between gap-2">
                      <div className="flex flex-wrap items-end gap-2">
                        <div>
                          <label className="block font-semibold text-slate-700 mb-1">Tenure Preset</label>
                          <select
                            disabled={!canManage}
                            value={planType}
                            onChange={(e) => {
                              const next = e.target.value as FeeTenurePlanType
                              setPlanType(next)
                              setDrafts(
                                generateTenureSchedule({
                                  targetAmount: expectedScheduleTarget || alloc.net_payable,
                                  planType: next,
                                  firstDueDateIso: firstDueDate,
                                })
                              )
                            }}
                            className="rounded border border-slate-300 bg-white px-2.5 py-1.5 font-semibold"
                          >
                            {TENURE_PLAN_OPTIONS.map((o) => (
                              <option key={o.id} value={o.id}>
                                {o.label}
                              </option>
                            ))}
                          </select>
                        </div>
                        <div>
                          <label className="block font-semibold text-slate-700 mb-1">Term-1 Due Date</label>
                          <input
                            disabled={!canManage}
                            type="date"
                            value={firstDueDate}
                            onChange={(e) => setFirstDueDate(e.target.value)}
                            className="rounded border border-slate-300 px-2 py-1.5 font-mono"
                          />
                        </div>
                      </div>
                      {canManage && (
                        <button
                          type="button"
                          onClick={() => {
                            setPlanType('CUSTOM')
                            setDrafts((prev) => [
                              ...prev,
                              {
                                installment_no: prev.length + 1,
                                label: `Installment ${prev.length + 1}`,
                                due_date: firstDueDate,
                                due_amount: 0,
                              },
                            ])
                          }}
                          className="inline-flex items-center gap-1 rounded border border-indigo-300 bg-indigo-50 px-2.5 py-1.5 font-bold text-indigo-800 hover:bg-indigo-100"
                        >
                          <Plus className="h-3.5 w-3.5" /> Add Custom Row
                        </button>
                      )}
                    </div>

                    <div className="space-y-2">
                      {drafts.map((row, idx) => {
                        const existing = installments[idx]
                        return (
                          <div
                            key={idx}
                            className="grid grid-cols-12 gap-2 items-center rounded-lg border border-slate-200 bg-slate-50/70 p-2"
                          >
                            <div className="col-span-5">
                              <input
                                disabled={!canManage}
                                value={row.label}
                                onChange={(e) =>
                                  setDrafts((prev) =>
                                    prev.map((x, i) => (i === idx ? { ...x, label: e.target.value } : x))
                                  )
                                }
                                className="w-full rounded border border-slate-300 bg-white px-2 py-1 font-semibold"
                              />
                              {existing && (
                                <p className="text-[10px] text-slate-500 mt-0.5">
                                  Paid: ₹{Number(existing.paid_amount).toLocaleString('en-IN')} · Status:{' '}
                                  <strong>{existing.status}</strong>
                                  {existing.payment_reference ? ` · Ref: ${existing.payment_reference}` : ''}
                                </p>
                              )}
                            </div>
                            <div className="col-span-3">
                              <input
                                disabled={!canManage}
                                type="date"
                                value={row.due_date}
                                onChange={(e) =>
                                  setDrafts((prev) =>
                                    prev.map((x, i) => (i === idx ? { ...x, due_date: e.target.value } : x))
                                  )
                                }
                                className="w-full rounded border border-slate-300 bg-white px-1.5 py-1 font-mono"
                              />
                            </div>
                            <div className="col-span-3">
                              <input
                                disabled={!canManage}
                                type="number"
                                min={0}
                                value={row.due_amount}
                                onChange={(e) => {
                                  setPlanType('CUSTOM')
                                  setDrafts((prev) =>
                                    prev.map((x, i) =>
                                      i === idx ? { ...x, due_amount: Number(e.target.value) || 0 } : x
                                    )
                                  )
                                }}
                                className="w-full rounded border border-slate-300 bg-white px-2 py-1 text-right font-mono font-bold"
                              />
                            </div>
                            <div className="col-span-1 text-right">
                              {canManage && drafts.length > 1 && (
                                <button
                                  type="button"
                                  onClick={() => setDrafts((prev) => prev.filter((_, i) => i !== idx))}
                                  className="p-1 text-red-600 hover:bg-red-50 rounded"
                                >
                                  <Trash2 className="h-3.5 w-3.5" />
                                </button>
                              )}
                            </div>
                          </div>
                        )
                      })}
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-200">
                      <span
                        className={cn(
                          'text-[11px] font-bold',
                          draftCheck.valid ? 'text-emerald-700' : 'text-amber-700'
                        )}
                      >
                        Schedule Sum: ₹{draftCheck.sum.toLocaleString('en-IN')} vs Self-Payable Target ₹
                        {(expectedScheduleTarget || alloc.net_payable).toLocaleString('en-IN')}
                        {!draftCheck.valid && ` (Δ ₹${draftCheck.diff.toLocaleString('en-IN')})`}
                      </span>
                      {canManage && (
                        <button
                          type="button"
                          disabled={saveTenureMutation.isPending}
                          onClick={() => saveTenureMutation.mutate()}
                          className="inline-flex items-center gap-1.5 rounded-md bg-indigo-600 px-3.5 py-1.5 font-bold text-white hover:bg-indigo-700 disabled:opacity-50"
                        >
                          <Save className="h-3.5 w-3.5" />
                          {saveTenureMutation.isPending ? 'Saving...' : 'Save Installment Schedule'}
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              )}

              {tab === 'LOANS' && (
                <div className="space-y-3">
                  {canManage && (
                    <form
                      onSubmit={(e) => {
                        e.preventDefault()
                        addLoanMutation.mutate()
                      }}
                      className="rounded-xl border border-indigo-200 bg-indigo-50/40 p-3 space-y-2.5"
                    >
                      <p className="font-bold text-indigo-950">Register Education Loan Sanction</p>
                      <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                        <input
                          required
                          value={loanBank}
                          onChange={(e) => setLoanBank(e.target.value)}
                          placeholder="Bank Name * (e.g. SBI Scholar)"
                          className="rounded border border-slate-300 bg-white px-2.5 py-1.5"
                        />
                        <input
                          value={loanBranch}
                          onChange={(e) => setLoanBranch(e.target.value)}
                          placeholder="Branch (e.g. Main Road Branch)"
                          className="rounded border border-slate-300 bg-white px-2.5 py-1.5"
                        />
                        <input
                          value={loanRef}
                          onChange={(e) => setLoanRef(e.target.value)}
                          placeholder="Loan Sanction / Portal Ref ID"
                          className="rounded border border-slate-300 bg-white px-2.5 py-1.5 font-mono"
                        />
                        <input
                          required
                          type="number"
                          min={1}
                          value={loanAmount}
                          onChange={(e) => setLoanAmount(e.target.value)}
                          placeholder="Sanctioned Amount (₹) *"
                          className="rounded border border-slate-300 bg-white px-2.5 py-1.5 font-mono"
                        />
                        <input
                          type="date"
                          value={loanExpDate}
                          onChange={(e) => setLoanExpDate(e.target.value)}
                          title="Expected Bank Disbursement Date"
                          className="rounded border border-slate-300 bg-white px-2 py-1.5 font-mono"
                        />
                        <select
                          value={loanStatus}
                          onChange={(e) => setLoanStatus(e.target.value as EducationLoanStatus)}
                          className="rounded border border-slate-300 bg-white px-2 py-1.5"
                        >
                          <option value="SANCTIONED_AWAITING_DISBURSEMENT">Sanctioned (Grace Shield)</option>
                          <option value="APPLIED">Applied (Pending Bank)</option>
                        </select>
                      </div>
                      <button
                        type="submit"
                        disabled={addLoanMutation.isPending}
                        className="rounded-md bg-indigo-600 px-3.5 py-1.5 font-bold text-white hover:bg-indigo-700"
                      >
                        Save Education Loan
                      </button>
                    </form>
                  )}

                  {loans.length === 0 ? (
                    <p className="text-center py-6 text-slate-500">No education loan records for this student.</p>
                  ) : (
                    loans.map((l) => {
                      const rem = Math.max(0, Number(l.sanctioned_amount) - Number(l.disbursed_amount))
                      return (
                        <div key={l.id} className="rounded-xl border border-slate-200 p-3 space-y-2">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div>
                              <p className="font-bold text-slate-900">
                                {l.bank_name} {l.branch_name ? `(${l.branch_name})` : ''}
                                {l.submitted_by_student && (
                                  <span className="ml-1.5 rounded bg-sky-100 text-sky-900 px-1.5 py-0.2 text-[9px] font-bold">
                                    Student Submitted
                                  </span>
                                )}
                              </p>
                              <p className="text-[11px] font-mono text-slate-500">
                                Ref: {l.loan_account_ref || '—'} · Expected: {l.expected_disbursement_date || '—'}
                              </p>
                            </div>
                            <span className="rounded-full bg-indigo-100 text-indigo-900 px-2.5 py-0.5 text-[10px] font-bold">
                              {l.status.replace(/_/g, ' ')}
                            </span>
                          </div>
                          <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-100">
                            <p className="font-mono">
                              Sanctioned: <strong>₹{Number(l.sanctioned_amount).toLocaleString('en-IN')}</strong> ·
                              Disbursed: <strong className="text-emerald-700">₹{Number(l.disbursed_amount).toLocaleString('en-IN')}</strong>
                            </p>
                            {canManage && (
                              <div className="flex flex-wrap items-center gap-1.5">
                                {l.status === 'APPLIED' && (
                                  <button
                                    type="button"
                                    onClick={() =>
                                      updateLoanStatusMutation.mutate({
                                        id: l.id,
                                        status: 'SANCTIONED_AWAITING_DISBURSEMENT',
                                      })
                                    }
                                    className="inline-flex items-center gap-1 rounded bg-indigo-600 px-2.5 py-1 text-[11px] font-bold text-white hover:bg-indigo-700"
                                  >
                                    <ShieldCheck className="h-3.5 w-3.5" /> Verify Sanction
                                  </button>
                                )}
                                {rem > 0 && l.status !== 'REJECTED' && (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      const amtStr = window.prompt(
                                        `Enter Bank NEFT amount received from ${l.bank_name}:`,
                                        String(rem)
                                      )
                                      if (!amtStr) return
                                      const utr = window.prompt('Enter Bank NEFT UTR Reference:', '') ?? ''
                                      postPaymentMutation.mutate({
                                        amount: Number(amtStr),
                                        mode: 'BANK_TRANSFER',
                                        ref: utr,
                                        sourceType: 'LOAN',
                                        sourceId: l.id,
                                      })
                                    }}
                                    className="rounded bg-emerald-600 px-2.5 py-1 text-[11px] font-bold text-white hover:bg-emerald-700"
                                  >
                                    Record Bank NEFT Credit
                                  </button>
                                )}
                              </div>
                            )}
                          </div>
                        </div>
                      )
                    })
                  )}
                </div>
              )}

              {tab === 'SUBSIDIES' && (
                <div className="space-y-3">
                  {canManage && (
                    <form
                      onSubmit={(e) => {
                        e.preventDefault()
                        addSubsidyMutation.mutate()
                      }}
                      className="rounded-xl border border-emerald-200 bg-emerald-50/40 p-3 space-y-2.5"
                    >
                      <p className="font-bold text-emerald-950">Add Govt Subsidy / Scholarship</p>
                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                        <input
                          required
                          list="subsidy-presets"
                          value={subScheme}
                          onChange={(e) => setSubScheme(e.target.value)}
                          placeholder="Scheme Name *"
                          className="sm:col-span-2 rounded border border-slate-300 bg-white px-2.5 py-1.5"
                        />
                        <datalist id="subsidy-presets">
                          {(tenantSubsidyPresets.length > 0 ? tenantSubsidyPresets : SUBSIDY_SCHEME_PRESETS).map((s) => (
                            <option key={s} value={s} />
                          ))}
                        </datalist>
                        <select
                          value={subMode}
                          onChange={(e) => setSubMode(e.target.value as SubsidyAccountingMode)}
                          className="rounded border border-slate-300 bg-white px-2 py-1.5 font-semibold"
                        >
                          <option value="COLLEGE_OFFSET">College Offset / Direct Credit</option>
                          <option value="STUDENT_DBT">DBT to Student Bank (Deferral)</option>
                        </select>
                        <input
                          value={subRef}
                          onChange={(e) => setSubRef(e.target.value)}
                          placeholder="Scholarship / Subsidy Application ID"
                          className="rounded border border-slate-300 bg-white px-2.5 py-1.5 font-mono"
                        />
                        <input
                          required
                          type="number"
                          min={0}
                          value={subSanctioned}
                          onChange={(e) => {
                            setSubSanctioned(e.target.value)
                            if (!subClaimed) setSubClaimed(e.target.value)
                          }}
                          placeholder="Sanctioned Amount (₹) *"
                          className="rounded border border-slate-300 bg-white px-2.5 py-1.5 font-mono"
                        />
                        <select
                          value={subStatus}
                          onChange={(e) => setSubStatus(e.target.value as SubsidyStatus)}
                          className="rounded border border-slate-300 bg-white px-2 py-1.5"
                        >
                          <option value="SANCTIONED">Sanctioned (Offset Active)</option>
                          <option value="VERIFIED_BY_COLLEGE">Verified by College</option>
                          <option value="APPLIED">Applied</option>
                        </select>
                      </div>
                      {subMode === 'STUDENT_DBT' && (
                        <div className="flex items-center gap-2">
                          <label className="text-[11px] font-semibold text-slate-700">Deferral Grace Until:</label>
                          <input
                            type="date"
                            value={subDeferDate}
                            onChange={(e) => setSubDeferDate(e.target.value)}
                            className="rounded border border-slate-300 bg-white px-2 py-1 font-mono"
                          />
                        </div>
                      )}
                      <button
                        type="submit"
                        disabled={addSubsidyMutation.isPending}
                        className="rounded-md bg-emerald-600 px-3.5 py-1.5 font-bold text-white hover:bg-emerald-700"
                      >
                        Save Govt Subsidy
                      </button>
                    </form>
                  )}

                  {subsidies.length === 0 ? (
                    <p className="text-center py-6 text-slate-500">No scholarship or govt subsidy records yet.</p>
                  ) : (
                    subsidies.map((s) => {
                      const rem = Math.max(0, Number(s.sanctioned_amount) - Number(s.disbursed_amount))
                      return (
                        <div key={s.id} className="rounded-xl border border-slate-200 p-3 space-y-2">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div>
                              <p className="font-bold text-slate-900">
                                {s.scheme_name}
                                {s.submitted_by_student && (
                                  <span className="ml-1.5 rounded bg-sky-100 text-sky-900 px-1.5 py-0.2 text-[9px] font-bold">
                                    Student Submitted
                                  </span>
                                )}
                              </p>
                              <p className="text-[11px] text-slate-500">
                                {s.accounting_mode === 'COLLEGE_OFFSET'
                                  ? 'College Fee-Offset (Govt Receivable)'
                                  : `DBT to Student Bank${s.deferred_until ? ` · Deferred till ${s.deferred_until}` : ''}`}{' '}
                                {s.application_ref ? `· App ID: ${s.application_ref}` : ''}
                              </p>
                            </div>
                            <span className="rounded-full bg-emerald-100 text-emerald-900 px-2.5 py-0.5 text-[10px] font-bold">
                              {s.status.replace(/_/g, ' ')}
                            </span>
                          </div>
                          <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-100">
                            <p className="font-mono">
                              Sanctioned: <strong>₹{Number(s.sanctioned_amount).toLocaleString('en-IN')}</strong> ·
                              Credited:{' '}
                              <strong className="text-emerald-700">
                                ₹{Number(s.disbursed_amount).toLocaleString('en-IN')}
                              </strong>
                            </p>
                            {canManage && (
                              <div className="flex flex-wrap items-center gap-1.5">
                                {(s.status === 'APPLIED' || s.status === 'VERIFIED_BY_COLLEGE') && (
                                  <button
                                    type="button"
                                    onClick={() => updateSubsidyStatusMutation.mutate({ id: s.id, status: 'SANCTIONED' })}
                                    className="inline-flex items-center gap-1 rounded bg-indigo-600 px-2.5 py-1 text-[11px] font-bold text-white hover:bg-indigo-700"
                                  >
                                    <Sparkles className="h-3 w-3" /> Mark Sanctioned
                                  </button>
                                )}
                                {s.accounting_mode === 'COLLEGE_OFFSET' && rem > 0 && s.status !== 'REJECTED' && (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      const amtStr = window.prompt(
                                        `Enter Govt Treasury credit received for ${s.scheme_name}:`,
                                        String(rem)
                                      )
                                      if (!amtStr) return
                                      const utr = window.prompt('Enter Treasury / SSP Sanction UTR:', '') ?? ''
                                      postPaymentMutation.mutate({
                                        amount: Number(amtStr),
                                        mode: 'BANK_TRANSFER',
                                        ref: utr,
                                        sourceType: 'SUBSIDY',
                                        sourceId: s.id,
                                      })
                                    }}
                                    className="rounded bg-emerald-600 px-2.5 py-1 text-[11px] font-bold text-white hover:bg-emerald-700"
                                  >
                                    Record Treasury Credit
                                  </button>
                                )}
                              </div>
                            )}
                          </div>
                        </div>
                      )
                    })
                  )}
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  )
}
