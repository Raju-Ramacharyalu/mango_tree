import { useMemo, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  AlertTriangle,
  Building2,
  CalendarClock,
  CheckCircle2,
  Landmark,
  Printer,
  Send,
  ShieldCheck,
} from 'lucide-react'
import { supabase } from '@/services/supabase'
import { cn } from '@/utils/cn'
import type { PublicPaymentConfig } from '@/modules/front-office/challanPrint'
import { resolveInstitutionFeeMasters, type InstitutionFeeMasters } from '@/modules/front-office/feeMasterHelpers'
import {
  printBankFeeDemandLetterPdf,
  type DemandLetterAllocation,
} from '@/modules/front-office/bankDemandLetterPrint'
import {
  computeLayeredFeeSummary,
  SUBSIDY_SCHEME_PRESETS,
  type StudentEducationLoanRow,
  type StudentFeeInstallmentRow,
  type StudentFeeSubsidyRow,
  type SubsidyAccountingMode,
} from '@/modules/front-office/feeTenureHelpers'

interface StudentTuitionLedgerResponse {
  found: boolean
  allocation: (DemandLetterAllocation & {
    id: string
    student_id: string
    tenure_plan_type: string
    status: string
  }) | null
  installments: StudentFeeInstallmentRow[]
  subsidies: StudentFeeSubsidyRow[]
  loans: StudentEducationLoanRow[]
  payment_config: PublicPaymentConfig | null
}

interface Props {
  institutionId: string
  institutionName: string
  studentId?: string
  previewUsn?: string
}

export function StudentTuitionLedgerSection({
  institutionId,
  institutionName,
  studentId,
  previewUsn,
}: Props) {
  const queryClient = useQueryClient()
  const [utrByInst, setUtrByInst] = useState<Record<string, string>>({})
  const [chanByInst, setChanByInst] = useState<Record<string, string>>({})
  const [claimFormMode, setClaimFormMode] = useState<'NONE' | 'LOAN' | 'SUBSIDY'>('NONE')
  const [providerName, setProviderName] = useState('')
  const [refNo, setRefNo] = useState('')
  const [claimAmt, setClaimAmt] = useState('')
  const [expDate, setExpDate] = useState('')
  const [accMode, setAccMode] = useState<SubsidyAccountingMode>('COLLEGE_OFFSET')
  const [notice, setNotice] = useState<string | null>(null)
  const [errorMsg, setErrorMsg] = useState<string | null>(null)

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
  const tenantSubsidySchemes = useMemo(
    () => resolveInstitutionFeeMasters(rawMasters).subsidy_schemes_json,
    [rawMasters]
  )

  const { data: ledger, isLoading } = useQuery<StudentTuitionLedgerResponse | null>({
    queryKey: ['student_tuition_fee_ledger', institutionId, studentId || '', previewUsn || ''],
    enabled: Boolean(institutionId),
    staleTime: 60_000,
    queryFn: async () => {
      const { data, error } = await supabase.rpc('get_student_tuition_fee_ledger', {
        p_institution_id: institutionId,
        p_student_id: studentId || null,
        p_preview_usn: previewUsn?.trim() || null,
        p_academic_year: null,
      })
      if (error) return null
      return (data as StudentTuitionLedgerResponse) ?? null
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

  const submitInstUtrMutation = useMutation({
    mutationFn: async (instId: string) => {
      const ref = (utrByInst[instId] ?? '').trim().toUpperCase()
      if (ref.length < 6) throw new Error('Enter a valid UTR / Transaction Reference (min 6 chars).')
      const { error } = await supabase.rpc('submit_student_installment_utr_atomic', {
        p_institution_id: institutionId,
        p_installment_id: instId,
        p_channel: chanByInst[instId] ?? 'UPI_QR',
        p_reference: ref,
      })
      if (error) throw error
    },
    onSuccess: () => {
      setErrorMsg(null)
      setNotice('Submitted installment UTR to Accounts Office for reconciliation.')
      queryClient.invalidateQueries({ queryKey: ['student_tuition_fee_ledger', institutionId] })
    },
    onError: (err) => setErrorMsg(err instanceof Error ? err.message : 'Unable to submit UTR'),
  })

  const submitClaimMutation = useMutation({
    mutationFn: async () => {
      if (!alloc) throw new Error('No fee allocation found.')
      if (!providerName.trim()) throw new Error('Enter Bank Name or Scholarship Scheme Name.')
      const amt = Number(claimAmt)
      if (!(amt > 0)) throw new Error('Enter a valid amount.')
      const { error } = await supabase.rpc('submit_student_fee_support_claim_atomic', {
        p_institution_id: institutionId,
        p_allocation_id: alloc.id,
        p_claim_type: claimFormMode,
        p_provider_name: providerName.trim(),
        p_reference_no: refNo.trim() || null,
        p_amount: amt,
        p_expected_date: expDate || null,
        p_accounting_mode: accMode,
        p_remarks: null,
      })
      if (error) throw error
    },
    onSuccess: () => {
      setErrorMsg(null)
      setNotice(
        claimFormMode === 'LOAN'
          ? 'Education Loan sanction details submitted to Accounts Desk for verification & grace shield.'
          : 'Govt Subsidy / Scholarship application submitted to Accounts Desk for verification.'
      )
      setClaimFormMode('NONE')
      setProviderName('')
      setRefNo('')
      setClaimAmt('')
      setExpDate('')
      queryClient.invalidateQueries({ queryKey: ['student_tuition_fee_ledger', institutionId] })
    },
    onError: (err) => setErrorMsg(err instanceof Error ? err.message : 'Unable to submit claim'),
  })

  if (isLoading || !alloc || !summary) return null

  return (
    <div className="rounded-2xl border border-indigo-200 bg-white p-4 space-y-3.5 text-xs shadow-xs">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <p className="text-sm font-extrabold text-indigo-950 flex items-center gap-1.5">
            <CalendarClock className="h-4 w-4 text-indigo-600" />
            College Tuition Fee Ledger — AY {alloc.academic_year}
          </p>
          <p className="text-[11px] text-slate-500">
            {alloc.program_code} · Year {alloc.study_year} · Quota: <strong>{alloc.admission_route}</strong>
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          <span
            className={cn(
              'inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[10px] font-bold',
              summary.hallTicketFeeClear
                ? 'bg-emerald-100 text-emerald-900 border border-emerald-200'
                : 'bg-amber-100 text-amber-900 border border-amber-200'
            )}
          >
            <ShieldCheck className="h-3 w-3" />
            {summary.hallTicketFeeClear ? 'Current Terms Cleared' : `Due Now: ₹${summary.currentlyDueNow.toLocaleString('en-IN')}`}
          </span>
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
            className="inline-flex items-center gap-1 rounded-lg border border-indigo-300 bg-indigo-50 px-2.5 py-1 text-[11px] font-bold text-indigo-800 hover:bg-indigo-100"
          >
            <Printer className="h-3.5 w-3.5" /> Bank Loan Demand PDF
          </button>
        </div>
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
        <div className="rounded-xl bg-slate-50 border border-slate-200 p-2.5">
          <p className="text-[10px] text-slate-500">Annual Demand</p>
          <p className="text-sm font-black font-mono text-slate-900">
            ₹{Number(alloc.net_payable).toLocaleString('en-IN')}
          </p>
        </div>
        <div className="rounded-xl bg-emerald-50/60 border border-emerald-200 p-2.5">
          <p className="text-[10px] text-emerald-800">Govt Subsidy / Waiver</p>
          <p className="text-sm font-black font-mono text-emerald-900">
            ₹{(summary.collegeSubsidyOffset + summary.concession).toLocaleString('en-IN')}
          </p>
        </div>
        <div className="rounded-xl bg-sky-50/60 border border-sky-200 p-2.5">
          <p className="text-[10px] text-sky-800">Approved Bank Loan</p>
          <p className="text-sm font-black font-mono text-sky-900">
            ₹{summary.loanSanctionedTotal.toLocaleString('en-IN')}
          </p>
        </div>
        <div className="rounded-xl bg-indigo-50/60 border border-indigo-200 p-2.5">
          <p className="text-[10px] text-indigo-800">Paid / Total Balance</p>
          <p className="text-sm font-black font-mono text-indigo-950">
            ₹{Number(alloc.amount_paid).toLocaleString('en-IN')}{' '}
            <span className="text-[10px] font-semibold text-slate-500">
              / Bal ₹{summary.totalBalanceDue.toLocaleString('en-IN')}
            </span>
          </p>
        </div>
      </div>

      {notice && (
        <div className="flex items-center gap-2 rounded-xl bg-emerald-50 border border-emerald-200 px-3 py-2 text-emerald-800">
          <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" /> {notice}
        </div>
      )}
      {errorMsg && (
        <div className="flex items-center gap-2 rounded-xl bg-red-50 border border-red-200 px-3 py-2 text-red-700">
          <AlertTriangle className="h-4 w-4 shrink-0 text-red-600" /> {errorMsg}
        </div>
      )}

      {installments.length > 0 && (
        <div className="space-y-2">
          <p className="font-bold text-slate-800">Installment Tenure Schedule</p>
          {installments.map((inst) => {
            const rem = Math.max(0, Number(inst.due_amount) - Number(inst.paid_amount))
            const isOverdue = rem > 0 && inst.status !== 'DEFERRED' && inst.status !== 'WAIVED' && inst.due_date < todayIso
            return (
              <div
                key={inst.id}
                className={cn(
                  'rounded-xl border p-2.5 space-y-2',
                  inst.status === 'PAID'
                    ? 'border-emerald-200 bg-emerald-50/30'
                    : isOverdue
                      ? 'border-amber-300 bg-amber-50/40'
                      : 'border-slate-200 bg-slate-50/50'
                )}
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <p className="font-bold text-slate-900">{inst.label}</p>
                    <p className="text-[10px] font-mono text-slate-500">
                      Due: {inst.due_date} · Paid ₹{Number(inst.paid_amount).toLocaleString('en-IN')} / ₹
                      {Number(inst.due_amount).toLocaleString('en-IN')}
                    </p>
                  </div>
                  <span
                    className={cn(
                      'rounded-full px-2 py-0.5 text-[10px] font-bold',
                      inst.status === 'PAID'
                        ? 'bg-emerald-100 text-emerald-800'
                        : isOverdue
                          ? 'bg-amber-100 text-amber-900'
                          : 'bg-slate-200 text-slate-700'
                    )}
                  >
                    {inst.status === 'PAID' ? 'PAID' : isOverdue ? 'DUE NOW' : inst.due_date > todayIso ? 'UPCOMING' : inst.status}
                  </span>
                </div>

                {rem > 0 && inst.status !== 'WAIVED' && (
                  <div className="flex flex-wrap gap-1.5 pt-1 border-t border-slate-200/70">
                    <select
                      value={chanByInst[inst.id] ?? 'UPI_QR'}
                      onChange={(e) => setChanByInst((p) => ({ ...p, [inst.id]: e.target.value }))}
                      className="rounded border border-slate-300 bg-white px-2 py-1 text-[11px]"
                    >
                      <option value="UPI_QR">UPI</option>
                      <option value="BANK_TRANSFER">NEFT / RTGS</option>
                    </select>
                    <input
                      value={utrByInst[inst.id] ?? inst.payment_reference ?? ''}
                      onChange={(e) => setUtrByInst((p) => ({ ...p, [inst.id]: e.target.value.toUpperCase() }))}
                      placeholder="Enter UTR / Bank Ref..."
                      className="flex-1 min-w-[130px] rounded border border-slate-300 bg-white px-2 py-1 font-mono text-[11px]"
                    />
                    <button
                      type="button"
                      disabled={submitInstUtrMutation.isPending}
                      onClick={() => submitInstUtrMutation.mutate(inst.id)}
                      className="inline-flex items-center gap-1 rounded bg-indigo-600 px-2.5 py-1 text-[11px] font-bold text-white hover:bg-indigo-700"
                    >
                      <Send className="h-3 w-3" /> Submit UTR
                    </button>
                  </div>
                )}
              </div>
            )
          })}
        </div>
      )}

      <div className="flex flex-wrap items-center gap-2 pt-1 border-t border-slate-100">
        <button
          type="button"
          onClick={() => {
            setClaimFormMode((m) => (m === 'LOAN' ? 'NONE' : 'LOAN'))
            setProviderName('')
          }}
          className="inline-flex items-center gap-1 rounded-lg border border-sky-300 bg-sky-50 px-2.5 py-1.5 text-[11px] font-bold text-sky-900 hover:bg-sky-100"
        >
          <Landmark className="h-3.5 w-3.5" /> Submit Education Loan Sanction
        </button>
        <button
          type="button"
          onClick={() => {
            setClaimFormMode((m) => (m === 'SUBSIDY' ? 'NONE' : 'SUBSIDY'))
            setProviderName(tenantSubsidySchemes[0]?.name ?? SUBSIDY_SCHEME_PRESETS[0])
          }}
          className="inline-flex items-center gap-1 rounded-lg border border-emerald-300 bg-emerald-50 px-2.5 py-1.5 text-[11px] font-bold text-emerald-900 hover:bg-emerald-100"
        >
          <Building2 className="h-3.5 w-3.5" /> Submit Govt Subsidy / Scholarship
        </button>
      </div>

      {claimFormMode !== 'NONE' && (
        <form
          onSubmit={(e) => {
            e.preventDefault()
            submitClaimMutation.mutate()
          }}
          className="rounded-xl border border-indigo-200 bg-indigo-50/40 p-3 space-y-2"
        >
          <p className="font-bold text-indigo-950">
            {claimFormMode === 'LOAN'
              ? 'Submit Bank Education Loan Details (Bank Sanction)'
              : 'Submit Govt Subsidy / Scholarship Acknowledgement'}
          </p>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            <input
              required
              value={providerName}
              onChange={(e) => setProviderName(e.target.value)}
              placeholder={claimFormMode === 'LOAN' ? 'Bank / Lender Name *' : 'Scholarship / Subsidy Scheme Name *'}
              className="rounded border border-slate-300 bg-white px-2.5 py-1.5"
            />
            <input
              value={refNo}
              onChange={(e) => setRefNo(e.target.value)}
              placeholder={claimFormMode === 'LOAN' ? 'Loan Sanction / Portal Ref ID' : 'Scholarship / Subsidy Application ID'}
              className="rounded border border-slate-300 bg-white px-2.5 py-1.5 font-mono"
            />
            <input
              required
              type="number"
              min={1}
              value={claimAmt}
              onChange={(e) => setClaimAmt(e.target.value)}
              placeholder="Amount (₹) *"
              className="rounded border border-slate-300 bg-white px-2.5 py-1.5 font-mono"
            />
            <input
              type="date"
              value={expDate}
              onChange={(e) => setExpDate(e.target.value)}
              title={claimFormMode === 'LOAN' ? 'Expected Bank Disbursement Date' : 'Expected Credit Date'}
              className="rounded border border-slate-300 bg-white px-2 py-1.5 font-mono"
            />
          </div>
          {claimFormMode === 'SUBSIDY' && (
            <select
              value={accMode}
              onChange={(e) => setAccMode(e.target.value as SubsidyAccountingMode)}
              className="w-full rounded border border-slate-300 bg-white px-2 py-1.5"
            >
              <option value="COLLEGE_OFFSET">Credited Directly to College Account (Fee Offset)</option>
              <option value="STUDENT_DBT">Credited to My Bank Account via DBT (Request Deferral)</option>
            </select>
          )}
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setClaimFormMode('NONE')}
              className="rounded border border-slate-300 bg-white px-3 py-1 font-semibold text-slate-700"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitClaimMutation.isPending}
              className="rounded bg-indigo-600 px-3.5 py-1 font-bold text-white hover:bg-indigo-700"
            >
              {submitClaimMutation.isPending ? 'Submitting...' : 'Submit to Accounts Desk'}
            </button>
          </div>
        </form>
      )}

      {(loans.length > 0 || subsidies.length > 0) && (
        <div className="space-y-1.5 text-[11px]">
          {loans.map((l) => (
            <div key={l.id} className="flex items-center justify-between gap-2 rounded-lg bg-sky-50/70 border border-sky-200 px-2.5 py-1.5">
              <span>
                <strong>Loan:</strong> {l.bank_name} · ₹{Number(l.sanctioned_amount).toLocaleString('en-IN')}
                {l.loan_account_ref ? ` (${l.loan_account_ref})` : ''}
              </span>
              <span className="font-bold text-sky-900">{l.status.replace(/_/g, ' ')}</span>
            </div>
          ))}
          {subsidies.map((s) => (
            <div key={s.id} className="flex items-center justify-between gap-2 rounded-lg bg-emerald-50/70 border border-emerald-200 px-2.5 py-1.5">
              <span>
                <strong>Subsidy:</strong> {s.scheme_name} · ₹{Number(s.sanctioned_amount || s.claimed_amount).toLocaleString('en-IN')}
              </span>
              <span className="font-bold text-emerald-900">{s.status.replace(/_/g, ' ')}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
