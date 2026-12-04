import { useEffect, useMemo, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { CheckCircle2, CreditCard, Plus, Printer, RotateCcw, Save, ShieldCheck, X } from 'lucide-react'
import { supabase } from '@/services/supabase'
import { cn } from '@/utils/cn'
import type { RemunerationBillItemRow, RemunerationBillRow, RemunerationCategory, RemunerationRateRow } from './types'
import { BILL_STATUS_META, computeDutyLineTotal } from './helpers'
import { printRemunerationVoucherPdf } from './remunerationPrint'

interface Props {
  institutionId: string
  institutionName: string
  cycleCode: string
  bill: RemunerationBillRow
  rates: RemunerationRateRow[]
  canEditDraft: boolean
  canVerifyCoe: boolean
  canApproveFinance: boolean
  canMarkPaid: boolean
  isMutating: boolean
  onClose: () => void
  onUpdateBankAndDeduction: (patch: {
    bank_name: string | null
    bank_account_no: string | null
    bank_ifsc: string | null
    pan_number: string | null
    deduction_amount: number
    remarks: string | null
  }) => void
  onAddManualLine: (line: {
    dutyCategory: RemunerationCategory
    rateCode: string
    description: string
    dutyDate: string
    quantity: number
    unitRate: number
    minAmount: number
    maxAmount: number | null
    allowanceAmount: number
  }) => void
  onTransitionStatus: (payload: {
    action: 'VERIFY' | 'APPROVE' | 'MARK_PAID' | 'REOPEN' | 'HOLD' | 'CANCEL'
    paymentMode?: string
    paymentReference?: string
    deductionAmount?: number
    remarks?: string
  }) => void
}

export function BillDetailDrawer({
  institutionId,
  institutionName,
  cycleCode,
  bill,
  rates,
  canEditDraft,
  canVerifyCoe,
  canApproveFinance,
  canMarkPaid,
  isMutating,
  onClose,
  onUpdateBankAndDeduction,
  onAddManualLine,
  onTransitionStatus,
}: Props) {
  const [bankName, setBankName] = useState(bill.bank_name ?? '')
  const [bankAcc, setBankAcc] = useState(bill.bank_account_no ?? '')
  const [bankIfsc, setBankIfsc] = useState(bill.bank_ifsc ?? '')
  const [panNo, setPanNo] = useState(bill.pan_number ?? '')
  const [deduction, setDeduction] = useState(String(bill.deduction_amount ?? 0))
  const [remarks, setRemarks] = useState(bill.remarks ?? '')

  const [payMode, setPayMode] = useState(bill.payment_mode ?? 'NEFT')
  const [payRef, setPayRef] = useState(bill.payment_reference ?? '')

  const activeRates = useMemo(() => rates.filter((r) => r.is_active), [rates])
  const [pickedRateId, setPickedRateId] = useState('')
  const [lineCat, setLineCat] = useState<RemunerationCategory>('OTHER')
  const [lineCode, setLineCode] = useState('MISC_EXAM_DUTY')
  const [lineDesc, setLineDesc] = useState('')
  const [lineDate, setLineDate] = useState('')
  const [lineQty, setLineQty] = useState('1')
  const [lineRate, setLineRate] = useState('500')
  const [lineMin, setLineMin] = useState('0')
  const [lineMax, setLineMax] = useState('')
  const [lineTada, setLineTada] = useState('0')

  useEffect(() => {
    setBankName(bill.bank_name ?? '')
    setBankAcc(bill.bank_account_no ?? '')
    setBankIfsc(bill.bank_ifsc ?? '')
    setPanNo(bill.pan_number ?? '')
    setDeduction(String(bill.deduction_amount ?? 0))
    setRemarks(bill.remarks ?? '')
    setPayMode(bill.payment_mode ?? 'NEFT')
    setPayRef(bill.payment_reference ?? '')
  }, [bill])

  const { data: items = [], isLoading } = useQuery<RemunerationBillItemRow[]>({
    queryKey: ['remuneration_bill_items', bill.id],
    queryFn: async () => {
      const { data, error } = await supabase
        .from('exam_remuneration_bill_items')
        .select('*')
        .eq('bill_id', bill.id)
        .order('created_at', { ascending: true })
      if (error) throw error
      return (data ?? []) as RemunerationBillItemRow[]
    },
  })

  const handlePickRate = (rateId: string) => {
    setPickedRateId(rateId)
    const r = activeRates.find((x) => x.id === rateId)
    if (!r) return
    setLineCat(r.duty_category)
    setLineCode(r.rate_code)
    setLineDesc(r.label)
    setLineRate(String(r.default_rate))
    setLineMin(String(r.min_amount ?? 0))
    setLineMax(r.max_amount != null ? String(r.max_amount) : '')
    setLineTada(String(r.ta_da_allowance ?? 0))
  }

  const linePreview = useMemo(
    () =>
      computeDutyLineTotal({
        quantity: Number(lineQty) || 0,
        unitRate: Number(lineRate) || 0,
        minAmount: Number(lineMin) || 0,
        maxAmount: lineMax.trim() !== '' ? Number(lineMax) : null,
        allowanceAmount: Number(lineTada) || 0,
      }),
    [lineQty, lineRate, lineMin, lineMax, lineTada]
  )

  const meta = BILL_STATUS_META[bill.status]
  const isLocked = bill.status === 'PAID' || bill.status === 'CANCELLED'

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-slate-900/50">
      <div className="w-full max-w-2xl bg-white h-full overflow-y-auto shadow-2xl border-l border-slate-200 p-5 space-y-5 text-xs">
        <div className="flex items-start justify-between gap-3 border-b border-slate-200 pb-3">
          <div>
            <div className="flex items-center gap-2 flex-wrap">
              <span className="font-mono text-sm font-extrabold text-indigo-900">{bill.bill_number}</span>
              <span className={cn('rounded-full px-2.5 py-0.5 text-[10px] font-bold', meta.cls)}>{meta.label}</span>
              <span className="rounded bg-slate-100 px-2 py-0.5 text-[10px] font-bold text-slate-700">
                {bill.payee_type}
              </span>
            </div>
            <h3 className="text-base font-bold text-slate-900 mt-1">
              {bill.payee_name} {bill.payee_code ? `(${bill.payee_code})` : ''}
            </h3>
            <p className="text-slate-500">
              {bill.designation ?? 'Examiner'} · {bill.department_or_college ?? '—'}
              {bill.phone ? ` · ${bill.phone}` : ''}
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() =>
                printRemunerationVoucherPdf({
                  institutionId,
                  institutionName,
                  cycleCode,
                  bill,
                  items,
                })
              }
              className="inline-flex items-center gap-1 rounded border border-slate-300 bg-white px-2.5 py-1.5 font-semibold text-slate-700 hover:bg-slate-50"
            >
              <Printer className="h-3.5 w-3.5" /> Print Voucher
            </button>
            <button type="button" onClick={onClose} className="p-1 text-slate-400 hover:text-slate-700">
              <X className="h-5 w-5" />
            </button>
          </div>
        </div>

        <div className="rounded-lg border border-slate-200 bg-white overflow-hidden">
          <div className="px-3.5 py-2.5 bg-slate-50 border-b border-slate-200 flex items-center justify-between">
            <span className="font-bold text-slate-800">Duty Line Items ({items.length})</span>
            <span className="font-extrabold text-emerald-700">
              Net Payable: ₹{Number(bill.net_payable).toLocaleString('en-IN', { minimumFractionDigits: 2 })}
            </span>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50/70 border-b border-slate-200 text-slate-600">
                <tr>
                  <th className="px-3 py-2">Category &amp; Particulars</th>
                  <th className="px-3 py-2 text-center">Qty</th>
                  <th className="px-3 py-2 text-right">Rate</th>
                  <th className="px-3 py-2 text-right">TA/DA</th>
                  <th className="px-3 py-2 text-right">Total</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {isLoading ? (
                  <tr>
                    <td colSpan={5} className="px-3 py-4 text-center text-slate-500">
                      Loading line items...
                    </td>
                  </tr>
                ) : (
                  items.map((it) => (
                    <tr key={it.id}>
                      <td className="px-3 py-2">
                        <span className="rounded bg-indigo-50 text-indigo-800 px-1.5 py-0.5 text-[10px] font-bold mr-1">
                          {it.duty_category}
                        </span>
                        <span className="text-slate-800">{it.description}</span>
                        {it.duty_date && (
                          <span className="ml-1.5 text-[10px] text-slate-400">({it.duty_date})</span>
                        )}
                      </td>
                      <td className="px-3 py-2 text-center font-mono">{Number(it.quantity)}</td>
                      <td className="px-3 py-2 text-right font-mono">₹{Number(it.unit_rate).toFixed(0)}</td>
                      <td className="px-3 py-2 text-right font-mono">₹{Number(it.allowance_amount).toFixed(0)}</td>
                      <td className="px-3 py-2 text-right font-mono font-bold text-slate-900">
                        ₹{Number(it.line_total).toFixed(2)}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>

          {canEditDraft && bill.status === 'DRAFT' && (
            <div className="p-3 bg-slate-50 border-t border-slate-200 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="font-semibold text-slate-800">Add Duty Line from Rate Card / Custom</p>
                <span className="text-[11px] font-bold text-indigo-900">
                  Preview: ₹{linePreview.lineTotal.toFixed(2)}
                  {linePreview.minApplied && ' (Min Floor Applied)'}
                  {linePreview.maxApplied && ' (Cap Applied)'}
                </span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-1.5">
                <select
                  value={pickedRateId}
                  onChange={(e) => handlePickRate(e.target.value)}
                  className="sm:col-span-2 rounded border border-indigo-300 bg-white px-2 py-1.5 font-medium text-indigo-950"
                >
                  <option value="">Pick a configured Rate Card head (auto-fills rate &amp; floor)...</option>
                  {activeRates.map((r) => (
                    <option key={r.id} value={r.id}>
                      [{r.duty_category}] {r.label} — ₹{r.default_rate}/{r.unit_label}
                      {r.min_amount > 0 ? ` (Min ₹${r.min_amount})` : ''}
                      {r.ta_da_allowance > 0 ? ` + ₹${r.ta_da_allowance} DA` : ''}
                    </option>
                  ))}
                </select>
                <input
                  type="date"
                  value={lineDate}
                  onChange={(e) => setLineDate(e.target.value)}
                  title="Optional Duty Date"
                  className="rounded border border-slate-300 bg-white px-2 py-1.5"
                />
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-6 gap-1.5">
                <input
                  value={lineDesc}
                  onChange={(e) => setLineDesc(e.target.value)}
                  placeholder="Particulars (e.g. BOE Scrutiny / Project Viva)..."
                  className="col-span-2 rounded border border-slate-300 bg-white px-2 py-1"
                />
                <input
                  type="number"
                  min={1}
                  value={lineQty}
                  onChange={(e) => setLineQty(e.target.value)}
                  placeholder="Qty"
                  title="Quantity"
                  className="rounded border border-slate-300 bg-white px-2 py-1"
                />
                <input
                  type="number"
                  min={0}
                  value={lineRate}
                  onChange={(e) => setLineRate(e.target.value)}
                  placeholder="Rate ₹"
                  title="Unit Rate ₹"
                  className="rounded border border-slate-300 bg-white px-2 py-1 font-semibold"
                />
                <input
                  type="number"
                  min={0}
                  value={lineTada}
                  onChange={(e) => setLineTada(e.target.value)}
                  placeholder="TA/DA ₹"
                  title="TA/DA Allowance ₹"
                  className="rounded border border-slate-300 bg-white px-2 py-1"
                />
                <button
                  type="button"
                  disabled={isMutating || !lineDesc.trim()}
                  onClick={() => {
                    onAddManualLine({
                      dutyCategory: lineCat,
                      rateCode: lineCode,
                      description: lineDesc.trim(),
                      dutyDate: lineDate,
                      quantity: Number(lineQty) || 1,
                      unitRate: Number(lineRate) || 0,
                      minAmount: Number(lineMin) || 0,
                      maxAmount: lineMax.trim() !== '' ? Number(lineMax) : null,
                      allowanceAmount: Number(lineTada) || 0,
                    })
                    setPickedRateId('')
                    setLineDesc('')
                    setLineDate('')
                    setLineQty('1')
                    setLineMin('0')
                    setLineMax('')
                    setLineTada('0')
                  }}
                  className="inline-flex items-center justify-center gap-1 rounded bg-indigo-600 px-2 py-1 font-bold text-white hover:bg-indigo-700 disabled:opacity-40"
                >
                  <Plus className="h-3 w-3" /> Add
                </button>
              </div>
            </div>
          )}
        </div>

        <div className="rounded-lg border border-slate-200 bg-slate-50 p-3.5 space-y-2.5">
          <h4 className="font-bold text-slate-900">NEFT Bank Details &amp; Deductions</h4>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Bank Name</label>
              <input
                disabled={isLocked || (!canEditDraft && !canApproveFinance)}
                value={bankName}
                onChange={(e) => setBankName(e.target.value)}
                placeholder="e.g. SBI, Canara Bank, HDFC"
                className="w-full rounded border border-slate-300 bg-white px-2.5 py-1.5"
              />
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Account Number</label>
              <input
                disabled={isLocked || (!canEditDraft && !canApproveFinance)}
                value={bankAcc}
                onChange={(e) => setBankAcc(e.target.value)}
                className="w-full rounded border border-slate-300 bg-white px-2.5 py-1.5 font-mono"
              />
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">IFSC Code</label>
              <input
                disabled={isLocked || (!canEditDraft && !canApproveFinance)}
                value={bankIfsc}
                onChange={(e) => setBankIfsc(e.target.value.toUpperCase())}
                className="w-full rounded border border-slate-300 bg-white px-2.5 py-1.5 font-mono uppercase"
              />
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">PAN Number</label>
              <input
                disabled={isLocked || (!canEditDraft && !canApproveFinance)}
                value={panNo}
                onChange={(e) => setPanNo(e.target.value.toUpperCase())}
                className="w-full rounded border border-slate-300 bg-white px-2.5 py-1.5 font-mono uppercase"
              />
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">TDS / Deduction (₹)</label>
              <input
                type="number"
                min={0}
                disabled={isLocked || (!canEditDraft && !canApproveFinance)}
                value={deduction}
                onChange={(e) => setDeduction(e.target.value)}
                className="w-full rounded border border-slate-300 bg-white px-2.5 py-1.5 font-semibold"
              />
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Accounts / COE Remarks</label>
              <input
                disabled={isLocked || (!canEditDraft && !canApproveFinance)}
                value={remarks}
                onChange={(e) => setRemarks(e.target.value)}
                className="w-full rounded border border-slate-300 bg-white px-2.5 py-1.5"
              />
            </div>
          </div>
          {!isLocked && (canEditDraft || canApproveFinance) && (
            <div className="flex justify-end">
              <button
                type="button"
                disabled={isMutating}
                onClick={() =>
                  onUpdateBankAndDeduction({
                    bank_name: bankName.trim() || null,
                    bank_account_no: bankAcc.trim() || null,
                    bank_ifsc: bankIfsc.trim().toUpperCase() || null,
                    pan_number: panNo.trim().toUpperCase() || null,
                    deduction_amount: Math.max(0, Number(deduction) || 0),
                    remarks: remarks.trim() || null,
                  })
                }
                className="inline-flex items-center gap-1 rounded bg-slate-800 px-3 py-1.5 font-semibold text-white hover:bg-slate-900 disabled:opacity-40"
              >
                <Save className="h-3.5 w-3.5" /> Save Bank &amp; Deduction
              </button>
            </div>
          )}
        </div>

        <div className="rounded-xl border border-indigo-200 bg-indigo-50/40 p-4 space-y-3">
          <h4 className="font-bold text-indigo-950 flex items-center gap-1.5">
            <ShieldCheck className="h-4 w-4 text-indigo-700" />
            COE Verification → Finance Approval → Settlement
          </h4>

          <div className="flex flex-wrap gap-2">
            {bill.status === 'DRAFT' && canVerifyCoe && (
              <button
                type="button"
                disabled={isMutating}
                onClick={() => onTransitionStatus({ action: 'VERIFY', deductionAmount: Number(deduction) || 0 })}
                className="inline-flex items-center gap-1.5 rounded-md bg-blue-600 px-3.5 py-2 font-bold text-white hover:bg-blue-700 disabled:opacity-40"
              >
                <CheckCircle2 className="h-4 w-4" /> Mark COE Verified
              </button>
            )}

            {(bill.status === 'COE_VERIFIED' || bill.status === 'DRAFT') && canApproveFinance && (
              <button
                type="button"
                disabled={isMutating}
                onClick={() => onTransitionStatus({ action: 'APPROVE', deductionAmount: Number(deduction) || 0 })}
                className="inline-flex items-center gap-1.5 rounded-md bg-amber-600 px-3.5 py-2 font-bold text-white hover:bg-amber-700 disabled:opacity-40"
              >
                <ShieldCheck className="h-4 w-4" /> Finance Approve for Payout
              </button>
            )}

            {(bill.status === 'COE_VERIFIED' || bill.status === 'ON_HOLD') && (canVerifyCoe || canApproveFinance) && (
              <button
                type="button"
                disabled={isMutating}
                onClick={() => onTransitionStatus({ action: 'REOPEN' })}
                className="inline-flex items-center gap-1 rounded-md border border-slate-300 bg-white px-3 py-2 font-semibold text-slate-700 hover:bg-slate-50"
              >
                <RotateCcw className="h-3.5 w-3.5" /> Reopen to Draft
              </button>
            )}
          </div>

          {bill.status === 'FINANCE_APPROVED' && canMarkPaid && (
            <div className="pt-2 border-t border-indigo-200 grid grid-cols-1 sm:grid-cols-4 gap-2">
              <select
                value={payMode}
                onChange={(e) => setPayMode(e.target.value)}
                className="rounded border border-slate-300 bg-white px-2 py-1.5"
              >
                <option value="NEFT">NEFT / RTGS</option>
                <option value="UPI">UPI</option>
                <option value="CHEQUE">Cheque</option>
                <option value="CASH">Cash</option>
              </select>
              <input
                value={payRef}
                onChange={(e) => setPayRef(e.target.value)}
                placeholder="UTR / Cheque / Voucher Ref *"
                className="sm:col-span-2 rounded border border-slate-300 bg-white px-2.5 py-1.5 font-mono"
              />
              <button
                type="button"
                disabled={isMutating || !payRef.trim()}
                onClick={() =>
                  onTransitionStatus({
                    action: 'MARK_PAID',
                    paymentMode: payMode,
                    paymentReference: payRef.trim(),
                  })
                }
                className="inline-flex items-center justify-center gap-1 rounded-md bg-emerald-600 px-3 py-1.5 font-bold text-white hover:bg-emerald-700 disabled:opacity-40"
              >
                <CreditCard className="h-3.5 w-3.5" /> Mark Paid
              </button>
            </div>
          )}

          {bill.status === 'PAID' && (
            <p className="text-emerald-800 font-semibold">
              Settled via {bill.payment_mode ?? 'NEFT'} · Ref: <span className="font-mono">{bill.payment_reference}</span>{' '}
              ({bill.paid_at?.slice(0, 10) ?? ''})
            </p>
          )}
        </div>
      </div>
    </div>
  )
}
