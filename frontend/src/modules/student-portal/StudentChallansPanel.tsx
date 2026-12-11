import { useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { Receipt, Printer, ExternalLink, CheckCircle2, AlertTriangle, ShieldAlert, Send } from 'lucide-react'
import { supabase } from '@/services/supabase'
import {
  buildUpiDeepLink,
  printOfficialExamChallanPdf,
  type ChallanPrintRecord,
  type PublicPaymentConfig,
} from '@/modules/front-office/challanPrint'
import { cn } from '@/utils/cn'
import { StudentTuitionLedgerSection } from './StudentTuitionLedgerSection'

export type StudentChallanItem = ChallanPrintRecord & {
  id: string
  dispute_reason?: string | null
}

export interface StudentChallansResponse {
  payment_config: PublicPaymentConfig | null
  challans: StudentChallanItem[]
}

export function StudentChallansPanel({
  institutionId,
  institutionName,
  studentId,
  previewUsn,
  data,
  isLoading,
}: {
  institutionId: string
  institutionName: string
  studentId?: string
  previewUsn?: string
  data: StudentChallansResponse | undefined
  isLoading: boolean
}) {
  const queryClient = useQueryClient()
  const [utrInputs, setUtrInputs] = useState<Record<string, string>>({})
  const [channelInputs, setChannelInputs] = useState<Record<string, string>>({})
  const [notice, setNotice] = useState<string | null>(null)
  const [errorMsg, setErrorMsg] = useState<string | null>(null)

  const submitMutation = useMutation({
    mutationFn: async (ch: StudentChallanItem) => {
      const ref = (utrInputs[ch.id] ?? '').trim().toUpperCase()
      if (ref.length < 6) throw new Error('Enter your valid 12-digit UTR / Transaction Reference.')
      const { data: res, error } = await supabase.rpc('submit_challan_payment', {
        p_institution_id: institutionId,
        p_challan_id: ch.id,
        p_channel: channelInputs[ch.id] ?? 'UPI_QR',
        p_reference: ref,
      })
      if (error) throw error
      return res as { challan_number: string; provisional_unlocked: boolean }
    },
    onSuccess: (res) => {
      setErrorMsg(null)
      setNotice(
        `UTR submitted for ${res.challan_number}! Your exam registration is provisionally unlocked immediately.`
      )
      queryClient.invalidateQueries({ queryKey: ['student_exam_challans', institutionId] })
      queryClient.invalidateQueries({ queryKey: ['student_portal_snapshot', institutionId] })
    },
    onError: (err) => setErrorMsg(err instanceof Error ? err.message : 'Unable to submit UTR'),
  })

  if (isLoading) {
    return <div className="rounded-2xl bg-white border border-slate-200 p-6 text-center text-xs text-slate-500">Loading exam challans...</div>
  }

  const challans = data?.challans ?? []
  const payCfg = data?.payment_config ?? null

  return (
    <div className="space-y-3 text-xs">
      <StudentTuitionLedgerSection
        institutionId={institutionId}
        institutionName={institutionName}
        studentId={studentId}
        previewUsn={previewUsn}
      />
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

      {challans.length === 0 ? (
        <div className="rounded-2xl bg-white border border-slate-200 p-6 text-center space-y-1.5">
          <Receipt className="h-7 w-7 text-slate-300 mx-auto" />
          <p className="font-bold text-slate-800">No Pending Exam Fee Challans</p>
          <p className="text-[11px] text-slate-500">
            Arrear, Summer, On-Demand (ODE), and Revaluation fee challans issued for your USN will appear here.
          </p>
        </div>
      ) : (
        challans.map((ch) => {
          const upiHref = buildUpiDeepLink(payCfg, ch)
          const needsPayment = ch.status === 'GENERATED' || ch.status === 'DISPUTED'
          return (
            <div
              key={ch.id}
              className={cn(
                'rounded-2xl border bg-white p-4 space-y-3 shadow-xs',
                ch.status === 'DISPUTED' ? 'border-red-300 bg-red-50/30' : 'border-slate-200'
              )}
            >
              <div className="flex items-start justify-between gap-2">
                <div>
                  <span className="font-mono text-xs font-extrabold text-indigo-900">{ch.challan_number}</span>
                  <p className="text-[11px] text-slate-600 font-semibold">
                    {ch.fee_category} Fee {ch.cycle_code ? `· ${ch.cycle_code}` : ''}
                  </p>
                </div>
                <div className="text-right">
                  <p className="text-base font-extrabold text-slate-900">₹{Number(ch.total_amount).toLocaleString('en-IN')}</p>
                  <span
                    className={cn(
                      'inline-block rounded-full px-2 py-0.5 text-[9px] font-bold',
                      ch.status === 'ACCOUNTS_RECONCILED'
                        ? 'bg-emerald-100 text-emerald-800'
                        : ch.status === 'PAYMENT_SUBMITTED'
                          ? 'bg-sky-100 text-sky-900'
                          : ch.status === 'DISPUTED'
                            ? 'bg-red-100 text-red-800'
                            : 'bg-amber-100 text-amber-900'
                    )}
                  >
                    {ch.status === 'PAYMENT_SUBMITTED' ? 'PROVISIONALLY UNLOCKED' : ch.status}
                  </span>
                </div>
              </div>

              {ch.status === 'DISPUTED' && (
                <div className="rounded-xl border border-red-200 bg-red-50 p-2.5 text-[11px] text-red-800 flex items-start gap-2">
                  <ShieldAlert className="h-4 w-4 shrink-0 text-red-600 mt-0.5" />
                  <div>
                    <p className="font-bold">Payment Disputed by Accounts — Action Required</p>
                    <p>{ch.dispute_reason || 'Please submit a valid UTR or contact Accounts Desk.'}</p>
                  </div>
                </div>
              )}

              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => printOfficialExamChallanPdf(institutionId, institutionName, ch, payCfg)}
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 font-semibold text-slate-700 hover:bg-slate-50"
                >
                  <Printer className="h-3.5 w-3.5" /> Print Challan PDF
                </button>
                {needsPayment && upiHref && (
                  <a
                    href={upiHref}
                    className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-3 py-1.5 font-bold text-white hover:bg-emerald-700"
                  >
                    <ExternalLink className="h-3.5 w-3.5" /> Pay via UPI App
                  </a>
                )}
                {needsPayment && payCfg?.gateway_payment_link && (
                  <a
                    href={payCfg.gateway_payment_link}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 rounded-lg bg-indigo-600 px-3 py-1.5 font-bold text-white hover:bg-indigo-700"
                  >
                    <ExternalLink className="h-3.5 w-3.5" /> Online Payment Portal
                  </a>
                )}
              </div>

              {needsPayment ? (
                <div className="pt-2 border-t border-slate-100 flex flex-wrap gap-2">
                  <select
                    value={channelInputs[ch.id] ?? 'UPI_QR'}
                    onChange={(e) => setChannelInputs((prev) => ({ ...prev, [ch.id]: e.target.value }))}
                    className="rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-[11px]"
                  >
                    <option value="UPI_QR">UPI</option>
                    <option value="BANK_TRANSFER">NEFT / Bank</option>
                    <option value="GATEWAY_RAZORPAY">Online Gateway</option>
                  </select>
                  <input
                    placeholder="Enter 12-digit UTR / Txn Ref..."
                    value={utrInputs[ch.id] ?? ''}
                    onChange={(e) => setUtrInputs((prev) => ({ ...prev, [ch.id]: e.target.value.toUpperCase() }))}
                    className="flex-1 min-w-[140px] rounded-lg border border-slate-300 px-2.5 py-1.5 font-mono uppercase text-[11px]"
                  />
                  <button
                    type="button"
                    disabled={submitMutation.isPending}
                    onClick={() => submitMutation.mutate(ch)}
                    className="inline-flex items-center gap-1 rounded-lg bg-indigo-600 px-3 py-1.5 font-bold text-white hover:bg-indigo-700 disabled:opacity-40"
                  >
                    <Send className="h-3 w-3" /> Submit UTR
                  </button>
                </div>
              ) : (
                ch.payment_reference && (
                  <p className="text-[11px] text-slate-500 pt-1 border-t border-slate-100">
                    Ref: <strong className="font-mono text-slate-800">{ch.payment_reference}</strong> ({ch.payment_channel})
                  </p>
                )
              )}
            </div>
          )
        })
      )}
    </div>
  )
}
