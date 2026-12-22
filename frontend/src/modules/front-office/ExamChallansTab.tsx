import { useMemo, useRef, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import Papa from 'papaparse'
import {
  FileSpreadsheet,
  Plus,
  Printer,
  CheckCircle2,
  AlertTriangle,
  ShieldAlert,
  Search,
  Upload,
  CreditCard,
  XCircle,
  RefreshCw,
} from 'lucide-react'
import { supabase } from '@/services/supabase'
import type { ExamCycle } from '@/types/exams'
import type { StudentFrontOfficeRecord } from '@/types/frontOffice'
import {
  printOfficialExamChallanPdf,
  type ChallanPrintRecord,
  type PublicPaymentConfig,
} from './challanPrint'
import { cn } from '@/utils/cn'
import { FrontOfficeExamApplyCard } from './FrontOfficeExamApplyCard'

type ChallanRow = ChallanPrintRecord & {
  id: string
  student_id: string
  exam_cycle_id: string | null
  registration_id: string | null
  paid_amount: number | null
  reconciled_at: string | null
  dispute_reason: string | null
  disputed_at: string | null
  resolved_at: string | null
}

interface PendingRegItem {
  id: string
  student_id: string
  usn: string
  student_name: string
  program_code: string
  registration_type: string
  application_fee: number
  grade_card_fee: number
  subject_fee_total: number
  late_fee: number
  total_fee: number
  courses: Array<{ course_code: string; course_title: string; fee: number }>
}

interface Props {
  institutionId: string
  institutionName: string
  cycle: ExamCycle | null
  students: StudentFrontOfficeRecord[]
  canManage: boolean
  canReconcile: boolean
}

const FEE_CATEGORIES = ['ARREAR', 'SUMMER', 'ODE', 'REVALUATION', 'PHOTOCOPY', 'GRADE_CARD', 'REGULAR', 'OTHER'] as const

const CHANNELS = [
  { code: 'UPI_QR', label: 'UPI QR / App' },
  { code: 'BANK_TRANSFER', label: 'NEFT / RTGS / SBI Collect' },
  { code: 'GATEWAY_RAZORPAY', label: 'Razorpay' },
  { code: 'GATEWAY_EASEBUZZ', label: 'Easebuzz / BillDesk' },
  { code: 'COUNTER_CASH_DD', label: 'Counter Cash / DD' },
]

function unwrap<T>(val: T | T[] | null | undefined): T | null {
  if (!val) return null
  return Array.isArray(val) ? (val[0] ?? null) : val
}

function extractErr(err: unknown, fallback: string): string {
  if (err instanceof Error && err.message) return err.message
  if (err && typeof err === 'object' && 'message' in err && typeof (err as { message?: unknown }).message === 'string') {
    return String((err as { message: string }).message)
  }
  return fallback
}

export function ExamChallansTab({
  institutionId,
  institutionName,
  cycle,
  students,
  canManage,
  canReconcile,
}: Props) {
  const queryClient = useQueryClient()
  const bankCsvRef = useRef<HTMLInputElement | null>(null)

  const [view, setView] = useState<'DESK' | 'RECONCILE' | 'DISPUTED'>('DESK')
  const [search, setSearch] = useState('')
  const [statusFilter, setStatusFilter] = useState('ALL')
  const [notice, setNotice] = useState<string | null>(null)
  const [errorMsg, setErrorMsg] = useState<string | null>(null)

  // Standalone Challan Generator state
  const [stuUsnInput, setStuUsnInput] = useState('')
  const [feeCat, setFeeCat] = useState<(typeof FEE_CATEGORIES)[number]>('ARREAR')
  const [appFee, setAppFee] = useState('100')
  const [gcFee, setGcFee] = useState('0')
  const [subjFee, setSubjFee] = useState('600')
  const [lateFee, setLateFee] = useState('0')
  const [remarks, setRemarks] = useState('')

  // Inline Payment Modal / Drawer state
  const [payingChallan, setPayingChallan] = useState<ChallanRow | null>(null)
  const [payChannel, setPayChannel] = useState('UPI_QR')
  const [payRef, setPayRef] = useState('')
  const [payAmount, setPayAmount] = useState('')

  const { data: payCfg = null } = useQuery<PublicPaymentConfig | null>({
    queryKey: ['institution_payment_config', institutionId],
    queryFn: async () => {
      const { data, error } = await supabase
        .from('institution_payment_configs')
        .select('beneficiary_name, bank_name, bank_branch, account_number, ifsc_code, upi_vpa, upi_payee_name, gateway_payment_link, instructions_note')
        .eq('institution_id', institutionId)
        .maybeSingle()
      if (error) throw error
      return (data as PublicPaymentConfig | null) ?? null
    },
  })

  const { data: challans = [], isLoading } = useQuery<ChallanRow[]>({
    queryKey: ['exam_fee_challans', institutionId],
    queryFn: async () => {
      const { data, error } = await supabase
        .from('exam_fee_challans')
        .select('*')
        .eq('institution_id', institutionId)
        .order('created_at', { ascending: false })
        .limit(500)
      if (error) throw error
      return (data ?? []) as ChallanRow[]
    },
  })

  // Pending unpaid exam registrations in active cycle that don't yet have an active challan
  const { data: pendingRegs = [] } = useQuery<PendingRegItem[]>({
    queryKey: ['pending_exam_regs_for_challan', institutionId, cycle?.id],
    enabled: Boolean(cycle?.id && canManage),
    queryFn: async () => {
      const { data, error } = await supabase
        .from('exam_registrations')
        .select(`
          id, student_id, registration_type, application_fee, grade_card_fee, subject_fee_total, late_fee, total_fee,
          students (registration_number, full_name),
          programs (code),
          exam_registration_courses (subject_fee, course_catalog (course_code, title))
        `)
        .eq('institution_id', institutionId)
        .eq('exam_cycle_id', cycle!.id)
        .eq('payment_status', 'PENDING')
        .gt('total_fee', 0)
        .order('created_at', { ascending: false })
        .limit(80)
      if (error) throw error
      return (data ?? []).map((r) => {
        const st = unwrap(r.students as { registration_number: string; full_name: string } | { registration_number: string; full_name: string }[] | null)
        const pr = unwrap(r.programs as { code: string } | { code: string }[] | null)
        const rawC = (r.exam_registration_courses ?? []) as Array<Record<string, unknown>>
        return {
          id: r.id as string,
          student_id: r.student_id as string,
          usn: st?.registration_number ?? '—',
          student_name: st?.full_name ?? '—',
          program_code: pr?.code ?? 'GEN',
          registration_type: String(r.registration_type ?? 'ARREAR'),
          application_fee: Number(r.application_fee ?? 0),
          grade_card_fee: Number(r.grade_card_fee ?? 0),
          subject_fee_total: Number(r.subject_fee_total ?? 0),
          late_fee: Number(r.late_fee ?? 0),
          total_fee: Number(r.total_fee ?? 0),
          courses: rawC.map((c) => {
            const cc = unwrap(c.course_catalog as { course_code: string; title: string } | { course_code: string; title: string }[] | null)
            return {
              course_code: cc?.course_code ?? '',
              course_title: cc?.title ?? '',
              fee: Number(c.subject_fee ?? 0),
            }
          }),
        }
      })
    },
  })

  const linkedRegIds = useMemo(
    () => new Set(challans.filter((c) => c.status !== 'CANCELLED' && c.registration_id).map((c) => c.registration_id!)),
    [challans]
  )
  const unchallanedRegs = useMemo(() => pendingRegs.filter((r) => !linkedRegIds.has(r.id)), [pendingRegs, linkedRegIds])

  const kpis = useMemo(() => {
    let generated = 0
    let provisional = 0
    let reconciled = 0
    let disputed = 0
    let collectedAmt = 0
    for (const c of challans) {
      if (c.status === 'GENERATED') generated += 1
      else if (c.status === 'PAYMENT_SUBMITTED') {
        provisional += 1
        collectedAmt += Number(c.paid_amount ?? c.total_amount ?? 0)
      } else if (c.status === 'ACCOUNTS_RECONCILED') {
        reconciled += 1
        collectedAmt += Number(c.paid_amount ?? c.total_amount ?? 0)
      } else if (c.status === 'DISPUTED') {
        disputed += 1
      }
    }
    return { generated, provisional, reconciled, disputed, collectedAmt }
  }, [challans])

  const generateStandaloneMutation = useMutation({
    mutationFn: async () => {
      const q = stuUsnInput.trim().toUpperCase()
      const stu = students.find(
        (s) => s.registration_number.toUpperCase() === q || (s.admission_number ?? '').toUpperCase() === q
      )
      if (!stu) throw new Error(`No student found matching USN / Admission No "${q}".`)
      const { data, error } = await supabase.rpc('generate_exam_fee_challan', {
        p_institution_id: institutionId,
        p_student_id: stu.id,
        p_fee_category: feeCat,
        p_application_fee: Number(appFee) || 0,
        p_grade_card_fee: Number(gcFee) || 0,
        p_subject_fee: Number(subjFee) || 0,
        p_late_fee: Number(lateFee) || 0,
        p_exam_cycle_id: cycle?.id ?? null,
        p_registration_id: null,
        p_course_items: [],
        p_remarks: remarks.trim() || null,
      })
      if (error) throw error
      return data as { challan_number: string; total_amount: number }
    },
    onSuccess: (res) => {
      setErrorMsg(null)
      setNotice(`Generated Challan ${res.challan_number} (₹${res.total_amount.toLocaleString('en-IN')}).`)
      setStuUsnInput('')
      setRemarks('')
      queryClient.invalidateQueries({ queryKey: ['exam_fee_challans', institutionId] })
    },
    onError: (err) => setErrorMsg(extractErr(err, 'Failed to generate challan')),
  })

  const generateFromRegMutation = useMutation({
    mutationFn: async (reg: PendingRegItem) => {
      const validCat = (FEE_CATEGORIES as readonly string[]).includes(reg.registration_type.toUpperCase())
        ? reg.registration_type.toUpperCase()
        : 'ARREAR'
      const { data, error } = await supabase.rpc('generate_exam_fee_challan', {
        p_institution_id: institutionId,
        p_student_id: reg.student_id,
        p_fee_category: validCat,
        p_application_fee: reg.application_fee,
        p_grade_card_fee: reg.grade_card_fee,
        p_subject_fee: reg.subject_fee_total,
        p_late_fee: reg.late_fee,
        p_exam_cycle_id: cycle?.id ?? null,
        p_registration_id: reg.id,
        p_course_items: reg.courses,
        p_remarks: `Auto-linked to ${cycle?.code ?? 'Exam'} Registration`,
      })
      if (error) throw error
      return data as { challan_number: string; total_amount: number }
    },
    onSuccess: (res) => {
      setErrorMsg(null)
      setNotice(`Issued Challan ${res.challan_number} (₹${res.total_amount.toLocaleString('en-IN')}).`)
      queryClient.invalidateQueries({ queryKey: ['exam_fee_challans', institutionId] })
      queryClient.invalidateQueries({ queryKey: ['pending_exam_regs_for_challan', institutionId, cycle?.id] })
    },
    onError: (err) => setErrorMsg(extractErr(err, 'Failed to generate challan from registration')),
  })

  const submitPaymentMutation = useMutation({
    mutationFn: async () => {
      if (!payingChallan) return
      const { data, error } = await supabase.rpc('submit_challan_payment', {
        p_institution_id: institutionId,
        p_challan_id: payingChallan.id,
        p_channel: payChannel,
        p_reference: payRef.trim(),
        p_paid_amount: payAmount ? Number(payAmount) : payingChallan.total_amount,
      })
      if (error) throw error
      return data as { challan_number: string; status: string; provisional_unlocked: boolean }
    },
    onSuccess: (res) => {
      setPayingChallan(null)
      setPayRef('')
      setErrorMsg(null)
      setNotice(
        `Payment recorded for ${res?.challan_number} (${res?.status}).` +
          (res?.provisional_unlocked ? ' Registration provisionally unlocked immediately!' : '')
      )
      queryClient.invalidateQueries({ queryKey: ['exam_fee_challans', institutionId] })
      queryClient.invalidateQueries({ queryKey: ['pending_exam_regs_for_challan', institutionId] })
    },
    onError: (err) => setErrorMsg(extractErr(err, 'Payment submission failed')),
  })

  const reconcileActionMutation = useMutation({
    mutationFn: async ({
      challanId,
      action,
      reason,
    }: {
      challanId: string
      action: 'RECONCILE' | 'DISPUTE' | 'CANCEL'
      reason?: string
    }) => {
      const { data, error } = await supabase.rpc('reconcile_or_dispute_challan', {
        p_institution_id: institutionId,
        p_challan_id: challanId,
        p_action: action,
        p_reason: reason ?? null,
      })
      if (error) throw error
      return data as { challan_number: string; status: string }
    },
    onSuccess: (res) => {
      setErrorMsg(null)
      setNotice(`Challan ${res.challan_number} updated → ${res.status}.`)
      queryClient.invalidateQueries({ queryKey: ['exam_fee_challans', institutionId] })
    },
    onError: (err) => setErrorMsg(extractErr(err, 'Action failed')),
  })

  // Bulk Bank/Gateway Statement CSV Auto-Reconciler
  const handleBankStatementCsv = (file: File) => {
    setErrorMsg(null)
    setNotice(null)
    Papa.parse<Record<string, string>>(file, {
      header: true,
      skipEmptyLines: true,
      complete: async (parsed) => {
        const bankRefs = new Set<string>()
        for (const row of parsed.data) {
          for (const [k, v] of Object.entries(row)) {
            const lk = k.toLowerCase()
            const val = String(v ?? '').trim().toUpperCase()
            if (val.length >= 6 && (lk.includes('utr') || lk.includes('ref') || lk.includes('txn') || lk.includes('narration') || lk.includes('description'))) {
              bankRefs.add(val)
            }
          }
        }
        const candidates = challans.filter((c) => c.status === 'PAYMENT_SUBMITTED' && c.payment_reference)
        let matched = 0
        for (const ch of candidates) {
          const ref = (ch.payment_reference ?? '').trim().toUpperCase()
          const hit = Array.from(bankRefs).some((b) => b === ref || b.includes(ref))
          if (hit) {
            const { error } = await supabase.rpc('reconcile_or_dispute_challan', {
              p_institution_id: institutionId,
              p_challan_id: ch.id,
              p_action: 'RECONCILE',
            })
            if (!error) matched += 1
          }
        }
        queryClient.invalidateQueries({ queryKey: ['exam_fee_challans', institutionId] })
        setNotice(
          `Bank Statement Auto-Reconcile complete: matched & reconciled ${matched} of ${candidates.length} provisionally unlocked challan(s).`
        )
      },
    })
  }

  // Export Accounting / Tally Reconciliation CSV
  const exportAccountingCsv = () => {
    const esc = (v: unknown) => `"${String(v ?? '').replace(/"/g, '""')}"`
    const header = [
      'Challan_No',
      'Created_Date',
      'Paid_Date',
      'Reconciled_Date',
      'USN',
      'Student_Name',
      'Branch',
      'Exam_Cycle',
      'Fee_Category',
      'Ledger_Code',
      'Payment_Channel',
      'UTR_Or_Txn_Ref',
      'Application_Fee',
      'Grade_Card_Fee',
      'Subject_Fee',
      'Late_Fee',
      'Total_Billed',
      'Paid_Amount',
      'Reconciliation_Status',
      'Dispute_Reason',
    ].join(',')

    const lines = filteredChallans.map((c) =>
      [
        c.challan_number,
        c.created_at.slice(0, 10),
        c.paid_at ? c.paid_at.slice(0, 10) : '',
        c.reconciled_at ? c.reconciled_at.slice(0, 10) : '',
        c.usn,
        c.student_name,
        c.program_code,
        c.cycle_code ?? '',
        c.fee_category,
        c.ledger_code,
        c.payment_channel ?? '',
        c.payment_reference ?? '',
        c.application_fee,
        c.grade_card_fee,
        c.subject_fee,
        c.late_fee,
        c.total_amount,
        c.paid_amount ?? '',
        c.status,
        c.dispute_reason ?? '',
      ]
        .map(esc)
        .join(',')
    )

    const blob = new Blob(['\uFEFF' + [header, ...lines].join('\r\n')], { type: 'text/csv;charset=utf-8;' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `Exam_Fee_Accounting_Reconciliation_${new Date().toISOString().slice(0, 10)}.csv`
    a.click()
    URL.revokeObjectURL(url)
  }

  const filteredChallans = useMemo(() => {
    const q = search.trim().toLowerCase()
    return challans.filter((c) => {
      if (view === 'RECONCILE' && c.status !== 'PAYMENT_SUBMITTED') return false
      if (view === 'DISPUTED' && c.status !== 'DISPUTED') return false
      if (view === 'DESK' && statusFilter !== 'ALL' && c.status !== statusFilter) return false
      if (!q) return true
      return `${c.challan_number} ${c.usn} ${c.student_name} ${c.payment_reference ?? ''} ${c.fee_category} ${c.ledger_code}`
        .toLowerCase()
        .includes(q)
    })
  }, [challans, view, statusFilter, search])

  return (
    <div className="space-y-4 text-xs">
      {/* KPI Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-2.5">
        <div className="rounded-lg border border-slate-200 bg-white p-3">
          <p className="text-[10px] font-bold uppercase text-slate-500">Unpaid Challans</p>
          <p className="text-xl font-extrabold text-slate-900 mt-0.5">{kpis.generated}</p>
        </div>
        <div className="rounded-lg border border-sky-200 bg-sky-50/60 p-3">
          <p className="text-[10px] font-bold uppercase text-sky-800">Provisionally Unlocked</p>
          <p className="text-xl font-extrabold text-sky-900 mt-0.5">{kpis.provisional}</p>
          <p className="text-[10px] text-sky-700">Awaiting async bank verify</p>
        </div>
        <div className="rounded-lg border border-emerald-200 bg-emerald-50/60 p-3">
          <p className="text-[10px] font-bold uppercase text-emerald-800">Accounts Reconciled</p>
          <p className="text-xl font-extrabold text-emerald-900 mt-0.5">{kpis.reconciled}</p>
        </div>
        <button
          type="button"
          onClick={() => setView('DISPUTED')}
          className="text-left rounded-lg border border-red-200 bg-red-50/70 p-3 hover:bg-red-100/60 transition"
        >
          <p className="text-[10px] font-bold uppercase text-red-700">Disputed Exceptions</p>
          <p className="text-xl font-extrabold text-red-700 mt-0.5">{kpis.disputed}</p>
          <p className="text-[10px] text-red-700">Only these hold Hall Tickets</p>
        </button>
        <div className="rounded-lg border border-indigo-200 bg-indigo-50/60 p-3">
          <p className="text-[10px] font-bold uppercase text-indigo-800">Total Collected</p>
          <p className="text-xl font-extrabold text-indigo-950 mt-0.5">₹{kpis.collectedAmt.toLocaleString('en-IN')}</p>
        </div>
      </div>

      {/* Mode Switcher & Accounting Export */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="inline-flex rounded-md border border-slate-300 bg-white p-0.5">
          <button
            type="button"
            onClick={() => setView('DESK')}
            className={cn(
              'rounded px-3 py-1.5 font-bold transition',
              view === 'DESK' ? 'bg-indigo-600 text-white' : 'text-slate-600 hover:text-slate-900'
            )}
          >
            All Challans &amp; Generator
          </button>
          <button
            type="button"
            onClick={() => setView('RECONCILE')}
            className={cn(
              'rounded px-3 py-1.5 font-bold transition',
              view === 'RECONCILE' ? 'bg-sky-600 text-white' : 'text-slate-600 hover:text-slate-900'
            )}
          >
            Accounts Reconcile Queue ({kpis.provisional})
          </button>
          <button
            type="button"
            onClick={() => setView('DISPUTED')}
            className={cn(
              'rounded px-3 py-1.5 font-bold transition inline-flex items-center gap-1',
              view === 'DISPUTED' ? 'bg-red-600 text-white' : 'text-red-700 hover:bg-red-50'
            )}
          >
            <ShieldAlert className="h-3.5 w-3.5" />
            Disputed Exceptions ({kpis.disputed})
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {canReconcile && (
            <>
              <input
                ref={bankCsvRef}
                type="file"
                accept=".csv"
                className="hidden"
                onChange={(e) => {
                  const f = e.target.files?.[0]
                  if (f) handleBankStatementCsv(f)
                  e.target.value = ''
                }}
              />
              <button
                type="button"
                onClick={() => bankCsvRef.current?.click()}
                className="inline-flex items-center gap-1.5 rounded-md border border-sky-300 bg-sky-50 px-3 py-1.5 font-semibold text-sky-900 hover:bg-sky-100"
              >
                <Upload className="h-3.5 w-3.5" /> Auto-Match Bank Statement CSV
              </button>
            </>
          )}
          <button
            type="button"
            onClick={exportAccountingCsv}
            className="inline-flex items-center gap-1.5 rounded-md bg-emerald-600 px-3 py-1.5 font-bold text-white hover:bg-emerald-700"
          >
            <FileSpreadsheet className="h-3.5 w-3.5" /> Export Tally / Accounting CSV
          </button>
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

      {/* Pending Unchallaned Exam Registrations Quick Strip */}
      {view === 'DESK' && canManage && unchallanedRegs.length > 0 && (
        <div className="rounded-lg border border-amber-200 bg-amber-50/70 p-3 space-y-2">
          <p className="font-bold text-amber-950">
            Pending Exam Registrations without Challan in {cycle?.code} ({unchallanedRegs.length}) — 1-Click Issue:
          </p>
          <div className="flex flex-wrap gap-1.5">
            {unchallanedRegs.slice(0, 10).map((reg) => (
              <button
                key={reg.id}
                type="button"
                disabled={generateFromRegMutation.isPending}
                onClick={() => generateFromRegMutation.mutate(reg)}
                className="rounded-md border border-amber-300 bg-white px-2.5 py-1 text-[11px] font-semibold text-amber-950 hover:bg-amber-100"
              >
                + {reg.usn} ({reg.registration_type} · ₹{reg.total_fee.toLocaleString('en-IN')})
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Combined Regular + Arrear Exam Application Desk */}
      {view === 'DESK' && canManage && (
        <FrontOfficeExamApplyCard institutionId={institutionId} cycle={cycle} />
      )}

      {/* Standalone Challan Generator (Arrear / Summer / ODE / Reval / Photocopy / Grade Card) */}
      {view === 'DESK' && canManage && (
        <div className="rounded-lg border border-slate-200 bg-white p-4 space-y-3">
          <h3 className="text-sm font-bold text-slate-900 flex items-center gap-1.5">
            <Plus className="h-4 w-4 text-indigo-600" />
            Generate Exam Fee Challan (Arrear / Summer / ODE / Revaluation / Photocopy / Grade Card)
          </h3>
          <div className="grid grid-cols-2 md:grid-cols-8 gap-2 items-end">
            <div className="col-span-2">
              <label className="block font-semibold text-slate-700 mb-1">Student USN *</label>
              <input
                placeholder="e.g. 1AM25CS001"
                value={stuUsnInput}
                onChange={(e) => setStuUsnInput(e.target.value.toUpperCase())}
                className="w-full rounded border border-slate-300 px-2.5 py-1.5 font-mono uppercase"
              />
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Fee Category</label>
              <select
                value={feeCat}
                onChange={(e) => setFeeCat(e.target.value as (typeof FEE_CATEGORIES)[number])}
                className="w-full rounded border border-slate-300 bg-white px-2 py-1.5"
              >
                {FEE_CATEGORIES.map((c) => (
                  <option key={c} value={c}>{c}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">App Fee (₹)</label>
              <input type="number" min={0} value={appFee} onChange={(e) => setAppFee(e.target.value)} className="w-full rounded border border-slate-300 px-2 py-1.5" />
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Grade Card (₹)</label>
              <input type="number" min={0} value={gcFee} onChange={(e) => setGcFee(e.target.value)} className="w-full rounded border border-slate-300 px-2 py-1.5" />
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Subjects (₹)</label>
              <input type="number" min={0} value={subjFee} onChange={(e) => setSubjFee(e.target.value)} className="w-full rounded border border-slate-300 px-2 py-1.5" />
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Late Fee (₹)</label>
              <input type="number" min={0} value={lateFee} onChange={(e) => setLateFee(e.target.value)} className="w-full rounded border border-slate-300 px-2 py-1.5" />
            </div>
            <div>
              <button
                type="button"
                disabled={generateStandaloneMutation.isPending || !stuUsnInput.trim()}
                onClick={() => generateStandaloneMutation.mutate()}
                className="w-full rounded-md bg-indigo-600 px-3 py-1.5 font-bold text-white hover:bg-indigo-700 disabled:opacity-40"
              >
                Issue Challan
              </button>
            </div>
          </div>
          <input
            placeholder="Optional remarks (e.g. Revaluation of 1BMATC101 & 1BPHYS102)..."
            value={remarks}
            onChange={(e) => setRemarks(e.target.value)}
            className="w-full rounded border border-slate-300 px-2.5 py-1.5"
          />
        </div>
      )}

      {/* Inline Record Payment Drawer */}
      {payingChallan && (
        <div className="rounded-lg border border-indigo-300 bg-indigo-50/60 p-4 space-y-3">
          <div className="flex items-center justify-between">
            <h4 className="font-bold text-indigo-950">
              Record Payment &amp; Provisionally Unlock — {payingChallan.challan_number} ({payingChallan.usn} · ₹
              {Number(payingChallan.total_amount).toLocaleString('en-IN')})
            </h4>
            <button type="button" onClick={() => setPayingChallan(null)} className="text-slate-500 hover:text-slate-800">
              Close
            </button>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-4 gap-2.5 items-end">
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Payment Channel</label>
              <select
                value={payChannel}
                onChange={(e) => setPayChannel(e.target.value)}
                className="w-full rounded border border-slate-300 bg-white px-2.5 py-1.5"
              >
                {CHANNELS.map((c) => (
                  <option key={c.code} value={c.code}>{c.label}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">UTR / Gateway Txn / Receipt No *</label>
              <input
                value={payRef}
                onChange={(e) => setPayRef(e.target.value.toUpperCase())}
                placeholder="12-digit UTR or Txn ID"
                className="w-full rounded border border-slate-300 bg-white px-2.5 py-1.5 font-mono uppercase"
              />
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Paid Amount (₹)</label>
              <input
                type="number"
                value={payAmount}
                onChange={(e) => setPayAmount(e.target.value)}
                className="w-full rounded border border-slate-300 bg-white px-2.5 py-1.5 font-bold"
              />
            </div>
            <button
              type="button"
              disabled={submitPaymentMutation.isPending}
              onClick={() => submitPaymentMutation.mutate()}
              className="rounded-md bg-emerald-600 px-4 py-1.5 font-bold text-white hover:bg-emerald-700 disabled:opacity-40"
            >
              {submitPaymentMutation.isPending ? 'Unlocking...' : 'Submit Payment & Unlock'}
            </button>
          </div>
        </div>
      )}

      {/* Search & Challan Ledger Table */}
      <div className="rounded-lg border border-slate-200 bg-white overflow-hidden">
        <div className="p-3 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
          <div className="relative flex-1 min-w-[220px] max-w-md">
            <Search className="h-3.5 w-3.5 text-slate-400 absolute left-2.5 top-2" />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search challan no, USN, name, UTR, or ledger code..."
              className="w-full rounded border border-slate-300 bg-white pl-8 pr-2.5 py-1.5"
            />
          </div>
          {view === 'DESK' && (
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="rounded border border-slate-300 bg-white px-2.5 py-1.5"
            >
              <option value="ALL">All Statuses</option>
              <option value="GENERATED">Unpaid (Generated)</option>
              <option value="PAYMENT_SUBMITTED">Provisionally Unlocked</option>
              <option value="ACCOUNTS_RECONCILED">Accounts Reconciled</option>
              <option value="DISPUTED">Disputed Exceptions</option>
              <option value="CANCELLED">Cancelled</option>
            </select>
          )}
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left">
            <thead className="bg-slate-50/70 border-b border-slate-200 text-slate-600">
              <tr>
                <th className="px-3 py-2.5">Challan &amp; Ledger</th>
                <th className="px-3 py-2.5">Student</th>
                <th className="px-3 py-2.5">Amount &amp; Breakup</th>
                <th className="px-3 py-2.5">Payment / UTR</th>
                <th className="px-3 py-2.5">Status</th>
                <th className="px-3 py-2.5 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {isLoading ? (
                <tr><td colSpan={6} className="px-4 py-8 text-center text-slate-500">Loading challans...</td></tr>
              ) : filteredChallans.length === 0 ? (
                <tr><td colSpan={6} className="px-4 py-8 text-center text-slate-500">No challans in this queue.</td></tr>
              ) : (
                filteredChallans.map((c) => (
                  <tr key={c.id} className={c.status === 'DISPUTED' ? 'bg-red-50/40' : 'hover:bg-slate-50'}>
                    <td className="px-3 py-2.5">
                      <span className="font-mono font-bold text-indigo-900">{c.challan_number}</span>
                      <p className="text-[10px] text-slate-500">
                        {c.fee_category} · <span className="font-mono">{c.ledger_code}</span>
                      </p>
                    </td>
                    <td className="px-3 py-2.5">
                      <span className="font-mono font-bold text-slate-900">{c.usn}</span>
                      <p className="text-[11px] text-slate-600">{c.student_name} ({c.program_code})</p>
                    </td>
                    <td className="px-3 py-2.5">
                      <p className="font-extrabold text-slate-900">₹{Number(c.total_amount).toLocaleString('en-IN')}</p>
                      <p className="text-[10px] text-slate-500">
                        App ₹{c.application_fee} · Sub ₹{c.subject_fee} · GC ₹{c.grade_card_fee}
                      </p>
                    </td>
                    <td className="px-3 py-2.5">
                      {c.payment_reference ? (
                        <>
                          <p className="font-mono font-bold text-slate-800">{c.payment_reference}</p>
                          <p className="text-[10px] text-slate-500">
                            {c.payment_channel} · {c.paid_at ? c.paid_at.slice(0, 10) : ''}
                          </p>
                        </>
                      ) : (
                        <span className="text-slate-400">Awaiting Payment</span>
                      )}
                    </td>
                    <td className="px-3 py-2.5">
                      <span
                        className={cn(
                          'rounded-full px-2 py-0.5 text-[10px] font-bold',
                          c.status === 'ACCOUNTS_RECONCILED'
                            ? 'bg-emerald-100 text-emerald-800'
                            : c.status === 'PAYMENT_SUBMITTED'
                              ? 'bg-sky-100 text-sky-900'
                              : c.status === 'DISPUTED'
                                ? 'bg-red-100 text-red-800'
                                : c.status === 'CANCELLED'
                                  ? 'bg-slate-200 text-slate-600'
                                  : 'bg-amber-100 text-amber-900'
                        )}
                      >
                        {c.status === 'PAYMENT_SUBMITTED' ? 'PROVISIONAL PAID' : c.status}
                      </span>
                      {c.status === 'DISPUTED' && c.dispute_reason && (
                        <p className="text-[10px] text-red-700 mt-0.5 max-w-[190px] truncate" title={c.dispute_reason}>
                          {c.dispute_reason}
                        </p>
                      )}
                    </td>
                    <td className="px-3 py-2.5 text-right">
                      <div className="inline-flex items-center gap-1 flex-wrap justify-end">
                        <button
                          type="button"
                          onClick={() => printOfficialExamChallanPdf(institutionId, institutionName, c, payCfg)}
                          className="inline-flex items-center gap-1 rounded border border-slate-300 bg-white px-2 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-50"
                        >
                          <Printer className="h-3 w-3" /> PDF
                        </button>
                        {canManage && (c.status === 'GENERATED' || c.status === 'DISPUTED') && (
                          <button
                            type="button"
                            onClick={() => {
                              setPayingChallan(c)
                              setPayAmount(String(c.total_amount))
                              setPayRef('')
                            }}
                            className="inline-flex items-center gap-1 rounded bg-indigo-600 px-2 py-1 text-[11px] font-semibold text-white hover:bg-indigo-700"
                          >
                            <CreditCard className="h-3 w-3" /> {c.status === 'DISPUTED' ? 'Re-Submit UTR' : 'Record Pay'}
                          </button>
                        )}
                        {canReconcile && (c.status === 'PAYMENT_SUBMITTED' || c.status === 'DISPUTED') && (
                          <button
                            type="button"
                            onClick={() => reconcileActionMutation.mutate({ challanId: c.id, action: 'RECONCILE' })}
                            className="inline-flex items-center gap-1 rounded bg-emerald-600 px-2 py-1 text-[11px] font-semibold text-white hover:bg-emerald-700"
                          >
                            <RefreshCw className="h-3 w-3" /> {c.status === 'DISPUTED' ? 'Clear Hold' : 'Reconcile'}
                          </button>
                        )}
                        {canReconcile && c.status === 'PAYMENT_SUBMITTED' && (
                          <button
                            type="button"
                            onClick={() => {
                              const reason = window.prompt(
                                `Reason to flag ${c.challan_number} (${c.usn}) as DISPUTED (this holds the student's Hall Ticket):`,
                                'UTR not matched in bank statement / short payment'
                              )
                              if (reason !== null) {
                                reconcileActionMutation.mutate({ challanId: c.id, action: 'DISPUTE', reason })
                              }
                            }}
                            className="inline-flex items-center gap-1 rounded border border-red-300 bg-red-50 px-2 py-1 text-[11px] font-semibold text-red-700 hover:bg-red-100"
                          >
                            <ShieldAlert className="h-3 w-3" /> Dispute
                          </button>
                        )}
                        {canManage && c.status === 'GENERATED' && (
                          <button
                            type="button"
                            title="Cancel unpaid challan"
                            onClick={() => {
                              if (window.confirm(`Cancel unpaid challan ${c.challan_number}?`)) {
                                reconcileActionMutation.mutate({ challanId: c.id, action: 'CANCEL' })
                              }
                            }}
                            className="p-1 text-slate-400 hover:text-red-600"
                          >
                            <XCircle className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  )
}
