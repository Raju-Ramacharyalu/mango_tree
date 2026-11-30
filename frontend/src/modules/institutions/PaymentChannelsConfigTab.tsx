import { useEffect, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Landmark, QrCode, CreditCard, Save, CheckCircle2, AlertTriangle, ShieldCheck } from 'lucide-react'
import { supabase } from '@/services/supabase'
import { useAppStore } from '@/app/useAppStore'

const ALL_CHANNELS = [
  { code: 'UPI_QR', label: 'UPI QR / App (GPay, PhonePe, BHIM)' },
  { code: 'BANK_TRANSFER', label: 'Bank Transfer (NEFT / RTGS / IMPS / SBI Collect)' },
  { code: 'GATEWAY_RAZORPAY', label: 'Razorpay Payment Gateway' },
  { code: 'GATEWAY_EASEBUZZ', label: 'Easebuzz / BillDesk Gateway' },
  { code: 'COUNTER_CASH_DD', label: 'Accounts Counter Cash / DD' },
]

const FEE_CATEGORIES = [
  'REGULAR',
  'ARREAR',
  'SUMMER',
  'ODE',
  'REVALUATION',
  'PHOTOCOPY',
  'GRADE_CARD',
  'OTHER',
] as const

const DEFAULT_LEDGERS: Record<string, string> = {
  REGULAR: 'EXAM-REG-FEE',
  ARREAR: 'EXAM-ARREAR-FEE',
  SUMMER: 'EXAM-SUMMER-FEE',
  ODE: 'EXAM-ODE-FEE',
  REVALUATION: 'EXAM-REVAL-FEE',
  PHOTOCOPY: 'EXAM-PHOTOCOPY-FEE',
  GRADE_CARD: 'EXAM-GC-FEE',
  OTHER: 'EXAM-MISC-FEE',
}

interface Props {
  institutionId: string
  institutionName: string
  canEdit: boolean
}

export function PaymentChannelsConfigTab({ institutionId, institutionName, canEdit }: Props) {
  const queryClient = useQueryClient()
  const { session } = useAppStore()

  const [challanPrefix, setChallanPrefix] = useState('CH')
  const [beneficiaryName, setBeneficiaryName] = useState(institutionName)
  const [bankName, setBankName] = useState('')
  const [bankBranch, setBankBranch] = useState('')
  const [accountNumber, setAccountNumber] = useState('')
  const [ifscCode, setIfscCode] = useState('')
  const [upiVpa, setUpiVpa] = useState('')
  const [upiPayeeName, setUpiPayeeName] = useState(institutionName)
  const [enabledChannels, setEnabledChannels] = useState<string[]>(['UPI_QR', 'BANK_TRANSFER', 'COUNTER_CASH_DD'])
  const [gatewayProvider, setGatewayProvider] = useState('NONE')
  const [gatewayKeyId, setGatewayKeyId] = useState('')
  const [gatewayPaymentLink, setGatewayPaymentLink] = useState('')
  const [autoUnlockOnUtr, setAutoUnlockOnUtr] = useState(true)
  const [holdHtOnDispute, setHoldHtOnDispute] = useState(true)
  const [ledgers, setLedgers] = useState<Record<string, string>>(DEFAULT_LEDGERS)
  const [instructionsNote, setInstructionsNote] = useState(
    'Quote the exact Challan Number in UPI/NEFT remarks and submit the 12-digit UTR immediately to unlock your registration.'
  )
  const [notice, setNotice] = useState<string | null>(null)
  const [errorMsg, setErrorMsg] = useState<string | null>(null)

  const { data: cfg, isLoading } = useQuery({
    queryKey: ['institution_payment_config', institutionId],
    queryFn: async () => {
      const { data, error } = await supabase
        .from('institution_payment_configs')
        .select('*')
        .eq('institution_id', institutionId)
        .maybeSingle()
      if (error) throw error
      return data
    },
  })

  useEffect(() => {
    if (!cfg) return
    setChallanPrefix(cfg.challan_prefix || 'CH')
    setBeneficiaryName(cfg.beneficiary_name || institutionName)
    setBankName(cfg.bank_name || '')
    setBankBranch(cfg.bank_branch || '')
    setAccountNumber(cfg.account_number || '')
    setIfscCode(cfg.ifsc_code || '')
    setUpiVpa(cfg.upi_vpa || '')
    setUpiPayeeName(cfg.upi_payee_name || institutionName)
    if (Array.isArray(cfg.enabled_channels)) setEnabledChannels(cfg.enabled_channels)
    setGatewayProvider(cfg.gateway_provider || 'NONE')
    setGatewayKeyId(cfg.gateway_key_id || '')
    setGatewayPaymentLink(cfg.gateway_payment_link || '')
    setAutoUnlockOnUtr(Boolean(cfg.auto_unlock_on_utr ?? true))
    setHoldHtOnDispute(Boolean(cfg.hold_hall_ticket_on_dispute ?? true))
    if (cfg.ledger_codes_json && typeof cfg.ledger_codes_json === 'object') {
      setLedgers({ ...DEFAULT_LEDGERS, ...(cfg.ledger_codes_json as Record<string, string>) })
    }
    if (cfg.instructions_note) setInstructionsNote(cfg.instructions_note)
  }, [cfg, institutionName])

  const toggleChannel = (code: string) => {
    setEnabledChannels((prev) => (prev.includes(code) ? prev.filter((x) => x !== code) : [...prev, code]))
  }

  const saveMutation = useMutation({
    mutationFn: async () => {
      const { error } = await supabase.from('institution_payment_configs').upsert(
        {
          institution_id: institutionId,
          challan_prefix: challanPrefix.trim().toUpperCase() || 'CH',
          beneficiary_name: beneficiaryName.trim(),
          bank_name: bankName.trim(),
          bank_branch: bankBranch.trim(),
          account_number: accountNumber.trim(),
          ifsc_code: ifscCode.trim().toUpperCase(),
          upi_vpa: upiVpa.trim(),
          upi_payee_name: upiPayeeName.trim(),
          enabled_channels: enabledChannels.length > 0 ? enabledChannels : ['UPI_QR', 'BANK_TRANSFER'],
          gateway_provider: gatewayProvider,
          gateway_key_id: gatewayKeyId.trim(),
          gateway_payment_link: gatewayPaymentLink.trim(),
          auto_unlock_on_utr: autoUnlockOnUtr,
          hold_hall_ticket_on_dispute: holdHtOnDispute,
          ledger_codes_json: ledgers,
          instructions_note: instructionsNote.trim(),
          updated_by: session?.user.id ?? null,
        },
        { onConflict: 'institution_id' }
      )
      if (error) throw error
    },
    onSuccess: () => {
      setErrorMsg(null)
      setNotice('Payment channels, bank/UPI details, provisional unlock policy, and Tally ledger codes saved.')
      queryClient.invalidateQueries({ queryKey: ['institution_payment_config', institutionId] })
    },
    onError: (err) => setErrorMsg(err instanceof Error ? err.message : 'Save failed'),
  })

  if (isLoading) {
    return <div className="py-8 text-center text-xs text-slate-500">Loading payment configuration...</div>
  }

  return (
    <div className="space-y-5 text-xs">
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

      {/* Bank & UPI Details */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <div className="rounded-lg border border-slate-200 bg-white p-5 space-y-3">
          <h3 className="text-sm font-bold text-slate-900 flex items-center gap-1.5 border-b border-slate-100 pb-2">
            <Landmark className="h-4 w-4 text-indigo-600" />
            Exam Fee Collection Bank Account &amp; Challan Series
          </h3>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Challan Prefix</label>
              <input
                disabled={!canEdit}
                value={challanPrefix}
                onChange={(e) => setChallanPrefix(e.target.value.toUpperCase())}
                placeholder="e.g. AMC"
                className="w-full rounded border border-slate-300 px-2.5 py-1.5 font-mono uppercase disabled:bg-slate-50"
              />
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Beneficiary / Account Name</label>
              <input
                disabled={!canEdit}
                value={beneficiaryName}
                onChange={(e) => setBeneficiaryName(e.target.value)}
                className="w-full rounded border border-slate-300 px-2.5 py-1.5 disabled:bg-slate-50"
              />
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Bank Name</label>
              <input
                disabled={!canEdit}
                value={bankName}
                onChange={(e) => setBankName(e.target.value)}
                placeholder="e.g. State Bank of India"
                className="w-full rounded border border-slate-300 px-2.5 py-1.5 disabled:bg-slate-50"
              />
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Branch</label>
              <input
                disabled={!canEdit}
                value={bankBranch}
                onChange={(e) => setBankBranch(e.target.value)}
                placeholder="Bannerghatta Road, Bengaluru"
                className="w-full rounded border border-slate-300 px-2.5 py-1.5 disabled:bg-slate-50"
              />
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Account Number</label>
              <input
                disabled={!canEdit}
                value={accountNumber}
                onChange={(e) => setAccountNumber(e.target.value)}
                className="w-full rounded border border-slate-300 px-2.5 py-1.5 font-mono disabled:bg-slate-50"
              />
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">IFSC Code</label>
              <input
                disabled={!canEdit}
                value={ifscCode}
                onChange={(e) => setIfscCode(e.target.value.toUpperCase())}
                className="w-full rounded border border-slate-300 px-2.5 py-1.5 font-mono uppercase disabled:bg-slate-50"
              />
            </div>
          </div>
        </div>

        {/* UPI & Payment Gateway Adapter */}
        <div className="rounded-lg border border-slate-200 bg-white p-5 space-y-3">
          <h3 className="text-sm font-bold text-slate-900 flex items-center gap-1.5 border-b border-slate-100 pb-2">
            <QrCode className="h-4 w-4 text-emerald-600" />
            UPI QR &amp; Online Gateway Adapter (Razorpay / Easebuzz / SBI Collect)
          </h3>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Official UPI ID (VPA)</label>
              <input
                disabled={!canEdit}
                value={upiVpa}
                onChange={(e) => setUpiVpa(e.target.value)}
                placeholder="e.g. amcec.exams@sbi"
                className="w-full rounded border border-slate-300 px-2.5 py-1.5 font-mono disabled:bg-slate-50"
              />
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">UPI Payee Display Name</label>
              <input
                disabled={!canEdit}
                value={upiPayeeName}
                onChange={(e) => setUpiPayeeName(e.target.value)}
                className="w-full rounded border border-slate-300 px-2.5 py-1.5 disabled:bg-slate-50"
              />
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Payment Gateway Provider</label>
              <select
                disabled={!canEdit}
                value={gatewayProvider}
                onChange={(e) => setGatewayProvider(e.target.value)}
                className="w-full rounded border border-slate-300 bg-white px-2.5 py-1.5 disabled:bg-slate-50"
              >
                <option value="NONE">None (UPI QR + Bank NEFT + Counter)</option>
                <option value="RAZORPAY">Razorpay</option>
                <option value="EASEBUZZ">Easebuzz</option>
                <option value="BILLDESK">BillDesk</option>
                <option value="CASHFREE">Cashfree</option>
                <option value="SBI_EPAY">SBI Collect / ePay</option>
              </select>
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Public Key ID (Never Secret)</label>
              <input
                disabled={!canEdit}
                value={gatewayKeyId}
                onChange={(e) => setGatewayKeyId(e.target.value)}
                placeholder="rzp_live_..."
                className="w-full rounded border border-slate-300 px-2.5 py-1.5 font-mono disabled:bg-slate-50"
              />
            </div>
            <div className="sm:col-span-2">
              <label className="block font-semibold text-slate-700 mb-1">
                Hosted Payment Portal URL (Optional — SBI Collect / Razorpay Payment Page)
              </label>
              <input
                disabled={!canEdit}
                value={gatewayPaymentLink}
                onChange={(e) => setGatewayPaymentLink(e.target.value)}
                placeholder="https://pages.razorpay.com/... or https://www.onlinesbi.sbi/sbicollect/..."
                className="w-full rounded border border-slate-300 px-2.5 py-1.5 disabled:bg-slate-50"
              />
            </div>
          </div>
        </div>
      </div>

      {/* Enabled Channels + Provisional Unlock Policy */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <div className="rounded-lg border border-slate-200 bg-white p-5 space-y-3">
          <h3 className="text-sm font-bold text-slate-900 flex items-center gap-1.5 border-b border-slate-100 pb-2">
            <CreditCard className="h-4 w-4 text-indigo-600" />
            Enabled Payment Channels &amp; Operational Policy
          </h3>
          <div className="space-y-1.5">
            {ALL_CHANNELS.map((ch) => (
              <label key={ch.code} className="flex items-center gap-2 text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  disabled={!canEdit}
                  checked={enabledChannels.includes(ch.code)}
                  onChange={() => toggleChannel(ch.code)}
                  className="rounded border-slate-300 text-indigo-600"
                />
                <span>{ch.label}</span>
              </label>
            ))}
          </div>

          <div className="pt-3 border-t border-slate-100 space-y-2">
            <label className="flex items-start gap-2 cursor-pointer">
              <input
                type="checkbox"
                disabled={!canEdit}
                checked={autoUnlockOnUtr}
                onChange={(e) => setAutoUnlockOnUtr(e.target.checked)}
                className="mt-0.5 rounded border-emerald-400 text-emerald-600"
              />
              <span>
                <strong className="text-emerald-900">Provisional Unlock on UTR Submission (Recommended):</strong>{' '}
                Unlocks exam registration immediately when payment reference is submitted so Accounts verification timing
                never delays exams or Hall Tickets.
              </span>
            </label>
            <label className="flex items-start gap-2 cursor-pointer">
              <input
                type="checkbox"
                disabled={!canEdit}
                checked={holdHtOnDispute}
                onChange={(e) => setHoldHtOnDispute(e.target.checked)}
                className="mt-0.5 rounded border-red-400 text-red-600"
              />
              <span>
                <strong className="text-red-900">Hold Hall Ticket Only on Disputed Payments:</strong> Automatically moves
                flagged/invalid UTRs to the separate Disputed Exception Queue and holds the student&apos;s Hall Ticket
                until resolved.
              </span>
            </label>
          </div>

          <div>
            <label className="block font-semibold text-slate-700 mb-1">Challan Footer Instructions</label>
            <textarea
              rows={2}
              disabled={!canEdit}
              value={instructionsNote}
              onChange={(e) => setInstructionsNote(e.target.value)}
              className="w-full rounded border border-slate-300 px-2.5 py-1.5 disabled:bg-slate-50"
            />
          </div>
        </div>

        {/* Accounting / Tally Ledger Code Mapping */}
        <div className="rounded-lg border border-slate-200 bg-white p-5 space-y-3">
          <h3 className="text-sm font-bold text-slate-900 flex items-center gap-1.5 border-b border-slate-100 pb-2">
            <ShieldCheck className="h-4 w-4 text-indigo-600" />
            Tally / Accounts Ledger Codes (Included in Reconciliation CSV)
          </h3>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            {FEE_CATEGORIES.map((cat) => (
              <div key={cat}>
                <label className="block text-[11px] font-semibold text-slate-600 mb-0.5">{cat} Fee Ledger</label>
                <input
                  disabled={!canEdit}
                  value={ledgers[cat] ?? ''}
                  onChange={(e) => setLedgers((prev) => ({ ...prev, [cat]: e.target.value.toUpperCase() }))}
                  className="w-full rounded border border-slate-300 px-2.5 py-1 font-mono uppercase disabled:bg-slate-50"
                />
              </div>
            ))}
          </div>

          {canEdit && (
            <div className="pt-3 flex justify-end">
              <button
                type="button"
                disabled={saveMutation.isPending}
                onClick={() => saveMutation.mutate()}
                className="inline-flex items-center gap-1.5 rounded-md bg-indigo-600 px-4 py-2 font-bold text-white hover:bg-indigo-700 disabled:opacity-40"
              >
                <Save className="h-4 w-4" />
                {saveMutation.isPending ? 'Saving...' : 'Save Payment & Ledger Config'}
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
