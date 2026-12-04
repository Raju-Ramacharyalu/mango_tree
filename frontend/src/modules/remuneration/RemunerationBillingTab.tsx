import { useMemo, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  AlertTriangle,
  BookUser,
  CheckCircle2,
  Download,
  Eye,
  RefreshCw,
  Search,
  Settings,
  UserPlus,
  Wallet,
} from 'lucide-react'
import { supabase } from '@/services/supabase'
import type { ExamCycle } from '@/types/exams'
import { cn } from '@/utils/cn'
import type {
  RemunerationBillRow,
  RemunerationCategory,
  RemunerationPayeeRow,
  RemunerationRateRow,
  StaffDirectoryLiteRow,
} from './types'
import { BILL_STATUS_META, buildNeftPayoutCsv, summarizeRemunerationBills } from './helpers'
import { RateCardModal, type CreateRatePayload, type RateDraftUpdate } from './RateCardModal'
import { BillDetailDrawer } from './BillDetailDrawer'
import { AssignDutyModal, type BulkAssignPayload } from './AssignDutyModal'
import { PayeeDirectoryModal, type UpsertPayeePayload } from './PayeeDirectoryModal'

interface Props {
  institutionId: string
  institutionName: string
  cycle: ExamCycle | null
  canConfigureRates: boolean
  canGenerateBills: boolean
  canVerifyCoe: boolean
  canApproveFinance: boolean
  canMarkPaid: boolean
}

function extractErr(err: unknown, fallback: string): string {
  if (err instanceof Error && err.message) return err.message
  if (err && typeof err === 'object' && 'message' in err && typeof (err as { message?: unknown }).message === 'string') {
    return String((err as { message: string }).message)
  }
  return fallback
}

export function RemunerationBillingTab({
  institutionId,
  institutionName,
  cycle,
  canConfigureRates,
  canGenerateBills,
  canVerifyCoe,
  canApproveFinance,
  canMarkPaid,
}: Props) {
  const queryClient = useQueryClient()
  const [statusFilter, setStatusFilter] = useState('ALL')
  const [payeeTypeFilter, setPayeeTypeFilter] = useState('ALL')
  const [searchQuery, setSearchQuery] = useState('')
  const [showRatesModal, setShowRatesModal] = useState(false)
  const [showAssignModal, setShowAssignModal] = useState(false)
  const [showPayeeDirModal, setShowPayeeDirModal] = useState(false)
  const [selectedBillId, setSelectedBillId] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [errorMsg, setErrorMsg] = useState<string | null>(null)

  const { data: rates = [] } = useQuery<RemunerationRateRow[]>({
    queryKey: ['exam_remuneration_rates', institutionId],
    enabled: Boolean(institutionId),
    queryFn: async () => {
      const { data, error } = await supabase
        .from('exam_remuneration_rates')
        .select('*')
        .eq('institution_id', institutionId)
        .order('duty_category')
        .order('rate_code')
      if (error) throw error
      return (data ?? []) as RemunerationRateRow[]
    },
  })

  const { data: payees = [] } = useQuery<RemunerationPayeeRow[]>({
    queryKey: ['exam_remuneration_payees', institutionId],
    enabled: Boolean(institutionId && (showAssignModal || showPayeeDirModal)),
    queryFn: async () => {
      const { data, error } = await supabase
        .from('exam_remuneration_payees')
        .select('*')
        .eq('institution_id', institutionId)
        .order('full_name')
      if (error) throw error
      return (data ?? []) as RemunerationPayeeRow[]
    },
  })

  const { data: staffDirectory = [] } = useQuery<StaffDirectoryLiteRow[]>({
    queryKey: ['remuneration_staff_directory', institutionId],
    enabled: Boolean(institutionId && showAssignModal),
    staleTime: 120_000,
    queryFn: async () => {
      const { data, error } = await supabase
        .from('staff_profiles')
        .select('id, employee_code, full_name, designation, department_label, branch_label, phone, email, is_evaluator')
        .eq('institution_id', institutionId)
        .is('deleted_at', null)
        .eq('is_active', true)
        .order('full_name')
      if (error) throw error
      return (data ?? []) as StaffDirectoryLiteRow[]
    },
  })

  const { data: bills = [], isLoading: loadingBills } = useQuery<RemunerationBillRow[]>({
    queryKey: ['exam_remuneration_bills', institutionId, cycle?.id],
    enabled: Boolean(institutionId && cycle?.id),
    queryFn: async () => {
      const { data, error } = await supabase
        .from('exam_remuneration_bills')
        .select('*')
        .eq('institution_id', institutionId)
        .eq('exam_cycle_id', cycle!.id)
        .order('bill_number', { ascending: false })
      if (error) throw error
      return (data ?? []) as RemunerationBillRow[]
    },
  })

  const generateBillsMutation = useMutation({
    mutationFn: async () => {
      if (!cycle?.id) throw new Error('Select an Exam Cycle first.')
      const { data, error } = await supabase.rpc('generate_cycle_remuneration_bills_atomic', {
        p_institution_id: institutionId,
        p_exam_cycle_id: cycle.id,
      })
      if (error) throw error
      return data as { bills_created: number; bills_updated: number; lines_added: number; total_new_amount: number }
    },
    onSuccess: (res) => {
      setErrorMsg(null)
      setNotice(
        res.lines_added > 0
          ? `Synced ${res.lines_added} new duty line(s) across ${res.bills_created} new + ${res.bills_updated} updated bills (+₹${Number(res.total_new_amount).toLocaleString('en-IN')}).`
          : 'All completed invigilation, evaluation, lab batch, and SEE setter duties in this cycle are already billed.'
      )
      queryClient.invalidateQueries({ queryKey: ['exam_remuneration_bills', institutionId, cycle?.id] })
      queryClient.invalidateQueries({ queryKey: ['exam_remuneration_rates', institutionId] })
    },
    onError: (err) => setErrorMsg(extractErr(err, 'Failed to generate remuneration bills')),
  })

  const bulkAssignMutation = useMutation({
    mutationFn: async (payload: BulkAssignPayload) => {
      if (!cycle?.id) throw new Error('Select an Exam Cycle first.')
      const { data, error } = await supabase.rpc('assign_remuneration_duties_bulk_atomic', {
        p_institution_id: institutionId,
        p_exam_cycle_id: cycle.id,
        p_rate_id: payload.rateId,
        p_duty_date: payload.dutyDate || null,
        p_custom_description: payload.customDescription || null,
        p_entries: payload.entries,
      })
      if (error) throw error
      return data as { bills_created: number; bills_updated: number; lines_added: number; total_amount: number }
    },
    onSuccess: (res) => {
      setErrorMsg(null)
      setShowAssignModal(false)
      setNotice(
        `Posted ${res.lines_added} claim line(s) across ${res.bills_created} new + ${res.bills_updated} existing bills (+₹${Number(res.total_amount).toLocaleString('en-IN')}).`
      )
      queryClient.invalidateQueries({ queryKey: ['exam_remuneration_bills', institutionId, cycle?.id] })
      queryClient.invalidateQueries({ queryKey: ['exam_remuneration_payees', institutionId] })
    },
    onError: (err) => setErrorMsg(extractErr(err, 'Failed to post bulk duty claims')),
  })

  const savePayeeMutation = useMutation({
    mutationFn: async (payload: UpsertPayeePayload) => {
      const row = {
        institution_id: institutionId,
        payee_group: payload.payee_group,
        staff_profile_id: payload.staff_profile_id ?? null,
        payee_key: payload.payee_key,
        payee_code: payload.payee_code ?? null,
        full_name: payload.full_name,
        designation: payload.designation ?? null,
        department_or_college: payload.department_or_college ?? null,
        phone: payload.phone ?? null,
        email: payload.email ?? null,
        bank_name: payload.bank_name ?? null,
        bank_account_no: payload.bank_account_no ?? null,
        bank_ifsc: payload.bank_ifsc ?? null,
        pan_number: payload.pan_number ?? null,
        remarks: payload.remarks ?? null,
        is_active: true,
        updated_at: new Date().toISOString(),
      }
      if (payload.id) {
        const { error } = await supabase
          .from('exam_remuneration_payees')
          .update(row)
          .eq('id', payload.id)
          .eq('institution_id', institutionId)
        if (error) throw error
      } else {
        const { error } = await supabase
          .from('exam_remuneration_payees')
          .upsert(row, { onConflict: 'institution_id,payee_key' })
        if (error) throw error
      }
    },
    onSuccess: () => {
      setErrorMsg(null)
      setNotice('Saved payee & bank details to directory.')
      queryClient.invalidateQueries({ queryKey: ['exam_remuneration_payees', institutionId] })
    },
    onError: (err) => setErrorMsg(extractErr(err, 'Failed to save payee')),
  })

  const deletePayeeMutation = useMutation({
    mutationFn: async (id: string) => {
      const { error } = await supabase
        .from('exam_remuneration_payees')
        .delete()
        .eq('id', id)
        .eq('institution_id', institutionId)
      if (error) throw error
    },
    onSuccess: () => {
      setNotice('Removed payee from directory.')
      queryClient.invalidateQueries({ queryKey: ['exam_remuneration_payees', institutionId] })
    },
    onError: (err) => setErrorMsg(extractErr(err, 'Failed to remove payee')),
  })

  const saveRatesBulkMutation = useMutation({
    mutationFn: async (updates: RateDraftUpdate[]) => {
      for (const u of updates) {
        const { error } = await supabase
          .from('exam_remuneration_rates')
          .update({
            label: u.label,
            unit_label: u.unit_label,
            program_level: u.program_level,
            cycle_type: u.cycle_type,
            payee_audience: u.payee_audience,
            default_rate: u.default_rate,
            min_amount: u.min_amount,
            max_amount: u.max_amount,
            ta_da_allowance: u.ta_da_allowance,
            allowance_basis: u.allowance_basis,
            updated_at: new Date().toISOString(),
          })
          .eq('id', u.id)
          .eq('institution_id', institutionId)
        if (error) throw error
      }
      return updates.length
    },
    onSuccess: (count) => {
      setErrorMsg(null)
      setNotice(`Saved ${count} updated rate head${count === 1 ? '' : 's'}.`)
      queryClient.invalidateQueries({ queryKey: ['exam_remuneration_rates', institutionId] })
    },
    onError: (err) => setErrorMsg(extractErr(err, 'Failed to save rate changes')),
  })

  const createRateMutation = useMutation({
    mutationFn: async (payload: CreateRatePayload) => {
      const { error } = await supabase.from('exam_remuneration_rates').insert({
        institution_id: institutionId,
        duty_category: payload.duty_category,
        rate_code: payload.rate_code,
        label: payload.label,
        unit_label: payload.unit_label,
        program_level: payload.program_level,
        cycle_type: payload.cycle_type,
        payee_audience: payload.payee_audience,
        mapping_mode: 'MANUAL_ASSIGN',
        default_rate: payload.default_rate,
        min_amount: payload.min_amount,
        max_amount: payload.max_amount,
        ta_da_allowance: payload.ta_da_allowance,
        allowance_basis: payload.allowance_basis,
        is_system: false,
        is_active: true,
      })
      if (error) throw error
    },
    onSuccess: () => {
      setErrorMsg(null)
      setNotice('Added custom remuneration rate head.')
      queryClient.invalidateQueries({ queryKey: ['exam_remuneration_rates', institutionId] })
    },
    onError: (err) => setErrorMsg(extractErr(err, 'Failed to create custom rate head')),
  })

  const toggleRateActiveMutation = useMutation({
    mutationFn: async ({ id, isActive }: { id: string; isActive: boolean }) => {
      const { error } = await supabase
        .from('exam_remuneration_rates')
        .update({ is_active: isActive, updated_at: new Date().toISOString() })
        .eq('id', id)
        .eq('institution_id', institutionId)
      if (error) throw error
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['exam_remuneration_rates', institutionId] })
    },
    onError: (err) => setErrorMsg(extractErr(err, 'Failed to update rate status')),
  })

  const deleteRateMutation = useMutation({
    mutationFn: async (id: string) => {
      const { error } = await supabase
        .from('exam_remuneration_rates')
        .delete()
        .eq('id', id)
        .eq('institution_id', institutionId)
        .eq('is_system', false)
      if (error) throw error
    },
    onSuccess: () => {
      setErrorMsg(null)
      setNotice('Deleted custom rate head.')
      queryClient.invalidateQueries({ queryKey: ['exam_remuneration_rates', institutionId] })
    },
    onError: (err) => setErrorMsg(extractErr(err, 'Failed to delete custom rate head')),
  })

  const updateBankMutation = useMutation({
    mutationFn: async ({
      billId,
      patch,
    }: {
      billId: string
      patch: {
        bank_name: string | null
        bank_account_no: string | null
        bank_ifsc: string | null
        pan_number: string | null
        deduction_amount: number
        remarks: string | null
      }
    }) => {
      const cur = bills.find((b) => b.id === billId)
      const nextNet = Math.max(
        0,
        Number(cur?.gross_amount ?? 0) + Number(cur?.allowance_amount ?? 0) - Number(patch.deduction_amount ?? 0)
      )
      const { error } = await supabase
        .from('exam_remuneration_bills')
        .update({
          ...patch,
          net_payable: Number(nextNet.toFixed(2)),
        })
        .eq('id', billId)
        .eq('institution_id', institutionId)
      if (error) throw error
    },
    onSuccess: () => {
      setErrorMsg(null)
      setNotice('Saved bank details & deduction (synced to Payee Directory for future cycles).')
      queryClient.invalidateQueries({ queryKey: ['exam_remuneration_bills', institutionId, cycle?.id] })
      queryClient.invalidateQueries({ queryKey: ['exam_remuneration_payees', institutionId] })
    },
    onError: (err) => setErrorMsg(extractErr(err, 'Failed to update bill details')),
  })

  const addManualLineMutation = useMutation({
    mutationFn: async (args: {
      billId: string
      dutyCategory: RemunerationCategory
      rateCode: string
      description: string
      dutyDate: string
      quantity: number
      unitRate: number
      minAmount: number
      maxAmount: number | null
      allowanceAmount: number
    }) => {
      const { error } = await supabase.rpc('add_manual_remuneration_line_atomic', {
        p_bill_id: args.billId,
        p_duty_category: args.dutyCategory,
        p_description: args.description,
        p_quantity: args.quantity,
        p_unit_rate: args.unitRate,
        p_allowance_amount: args.allowanceAmount,
        p_rate_code: args.rateCode || 'MISC_EXAM_DUTY',
        p_duty_date: args.dutyDate || null,
        p_min_amount: args.minAmount || 0,
        p_max_amount: args.maxAmount,
      })
      if (error) throw error
    },
    onSuccess: (_res, vars) => {
      setErrorMsg(null)
      setNotice('Added honorarium line item to bill.')
      queryClient.invalidateQueries({ queryKey: ['exam_remuneration_bills', institutionId, cycle?.id] })
      queryClient.invalidateQueries({ queryKey: ['remuneration_bill_items', vars.billId] })
    },
    onError: (err) => setErrorMsg(extractErr(err, 'Failed to add line item')),
  })

  const transitionStatusMutation = useMutation({
    mutationFn: async (args: {
      billId: string
      action: 'VERIFY' | 'APPROVE' | 'MARK_PAID' | 'REOPEN' | 'HOLD' | 'CANCEL'
      paymentMode?: string
      paymentReference?: string
      deductionAmount?: number
      remarks?: string
    }) => {
      const { error } = await supabase.rpc('update_remuneration_bill_status_atomic', {
        p_bill_id: args.billId,
        p_action: args.action,
        p_payment_mode: args.paymentMode ?? null,
        p_payment_reference: args.paymentReference ?? null,
        p_deduction_amount: args.deductionAmount ?? null,
        p_remarks: args.remarks ?? null,
      })
      if (error) throw error
    },
    onSuccess: (_res, vars) => {
      setErrorMsg(null)
      setNotice(`Bill status updated (${vars.action}).`)
      queryClient.invalidateQueries({ queryKey: ['exam_remuneration_bills', institutionId, cycle?.id] })
    },
    onError: (err) => setErrorMsg(extractErr(err, 'Failed to update bill status')),
  })

  const filteredBills = useMemo(() => {
    const q = searchQuery.trim().toLowerCase()
    return bills.filter((b) => {
      if (statusFilter !== 'ALL' && b.status !== statusFilter) return false
      if (payeeTypeFilter !== 'ALL' && b.payee_type !== payeeTypeFilter) return false
      if (q) {
        const hay = `${b.bill_number} ${b.payee_name} ${b.payee_code ?? ''} ${b.department_or_college ?? ''} ${b.payment_reference ?? ''}`.toLowerCase()
        if (!hay.includes(q)) return false
      }
      return true
    })
  }, [bills, statusFilter, payeeTypeFilter, searchQuery])

  const stats = useMemo(() => summarizeRemunerationBills(filteredBills), [filteredBills])
  const selectedBill = bills.find((b) => b.id === selectedBillId) ?? null
  const activeRatesCount = rates.filter((r) => r.is_active).length

  const exportNeftCsv = () => {
    const csv = buildNeftPayoutCsv(filteredBills, cycle?.code ?? 'CYCLE')
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `Exam_Remuneration_NEFT_${cycle?.code ?? 'Cycle'}.csv`
    a.click()
    URL.revokeObjectURL(url)
  }

  if (!cycle) {
    return (
      <div className="rounded-lg border border-slate-200 bg-white p-8 text-center text-xs text-slate-500">
        Select an Exam Cycle to generate, verify, and settle examination remuneration bills.
      </div>
    )
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-base font-bold text-slate-900 flex items-center gap-1.5">
            <Wallet className="h-4 w-4 text-indigo-600" />
            Exam Remuneration &amp; Honorarium Billing — {cycle.code}
          </h2>
          <p className="text-xs text-slate-500">
            Auto-sync cycle duties or bulk-assign any custom head across Internal Faculty, Non-Teaching/Others, and
            Externals — merged into one voucher &amp; NEFT payout row per person.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setShowRatesModal(true)}
            className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
          >
            <Settings className="h-3.5 w-3.5" /> Rate Card ({activeRatesCount}/{rates.length})
          </button>
          <button
            type="button"
            onClick={() => setShowPayeeDirModal(true)}
            className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
          >
            <BookUser className="h-3.5 w-3.5" /> Payee &amp; Bank Directory
          </button>
          {filteredBills.length > 0 && (
            <button
              type="button"
              onClick={exportNeftCsv}
              className="inline-flex items-center gap-1.5 rounded-md border border-emerald-300 bg-emerald-50 px-3 py-1.5 text-xs font-semibold text-emerald-800 hover:bg-emerald-100"
            >
              <Download className="h-3.5 w-3.5" /> Export NEFT CSV
            </button>
          )}
          {canGenerateBills && (
            <>
              <button
                type="button"
                onClick={() => {
                  setErrorMsg(null)
                  setShowAssignModal(true)
                }}
                className="inline-flex items-center gap-1.5 rounded-md bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700"
              >
                <UserPlus className="h-3.5 w-3.5" /> Assign Duty / Claim
              </button>
              <button
                type="button"
                disabled={generateBillsMutation.isPending}
                onClick={() => generateBillsMutation.mutate()}
                className="inline-flex items-center gap-1.5 rounded-md bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
              >
                <RefreshCw className={cn('h-3.5 w-3.5', generateBillsMutation.isPending && 'animate-spin')} />
                {generateBillsMutation.isPending ? 'Syncing...' : 'Auto-Generate Duties'}
              </button>
            </>
          )}
        </div>
      </div>

      {notice && (
        <div className="flex items-center gap-2 rounded-md bg-emerald-50 border border-emerald-200 px-3 py-2 text-xs text-emerald-800">
          <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" /> {notice}
        </div>
      )}
      {errorMsg && (
        <div className="flex items-center gap-2 rounded-md bg-red-50 border border-red-200 px-3 py-2 text-xs text-red-700">
          <AlertTriangle className="h-4 w-4 shrink-0 text-red-600" /> {errorMsg}
        </div>
      )}

      <div className="grid grid-cols-2 lg:grid-cols-5 gap-3 text-xs">
        <div className="rounded-lg border border-slate-200 bg-white p-3">
          <p className="text-slate-500">Total Claim Bills</p>
          <p className="text-xl font-bold text-slate-900 mt-1">{stats.totalBills}</p>
          <p className="text-[11px] text-slate-500">{stats.draftCount} draft · {stats.verifiedCount} COE verified</p>
        </div>
        <div className="rounded-lg border border-amber-200 bg-amber-50/40 p-3">
          <p className="text-amber-800">Finance Approved</p>
          <p className="text-xl font-bold text-amber-950 mt-1">{stats.approvedCount}</p>
          <p className="text-[11px] text-amber-700">Ready for NEFT payout</p>
        </div>
        <div className="rounded-lg border border-slate-200 bg-white p-3">
          <p className="text-slate-500">Total Payable</p>
          <p className="text-xl font-bold text-slate-900 mt-1">₹{stats.totalPayable.toLocaleString('en-IN')}</p>
          <p className="text-[11px] text-slate-500">Active cycle bill book</p>
        </div>
        <div className="rounded-lg border border-emerald-200 bg-emerald-50/40 p-3">
          <p className="text-emerald-800">Settled / Paid</p>
          <p className="text-xl font-bold text-emerald-900 mt-1">₹{stats.totalPaid.toLocaleString('en-IN')}</p>
          <p className="text-[11px] text-emerald-700">{stats.paidCount} bills paid</p>
        </div>
        <div className="rounded-lg border border-indigo-200 bg-indigo-50/40 p-3 col-span-2 lg:col-span-1">
          <p className="text-indigo-800">Pending Payout</p>
          <p className="text-xl font-bold text-indigo-950 mt-1">₹{stats.pendingPayout.toLocaleString('en-IN')}</p>
          <p className="text-[11px] text-indigo-700">Unsettled balance</p>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2 rounded-lg border border-slate-200 bg-white p-3 text-xs">
        <div className="relative flex-1 min-w-[210px]">
          <Search className="h-4 w-4 text-slate-400 absolute left-2.5 top-2" />
          <input
            type="text"
            placeholder="Search by Bill No, faculty/examiner name, dept/college, or UTR..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="w-full rounded-md border border-slate-300 pl-8 pr-3 py-1.5"
          />
        </div>
        <select
          value={payeeTypeFilter}
          onChange={(e) => setPayeeTypeFilter(e.target.value)}
          className="rounded-md border border-slate-300 px-2.5 py-1.5"
        >
          <option value="ALL">All Payees</option>
          <option value="INTERNAL">Internal Faculty / Staff / Others</option>
          <option value="EXTERNAL">External Examiners / Setters</option>
        </select>
        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          className="rounded-md border border-slate-300 px-2.5 py-1.5"
        >
          <option value="ALL">All Statuses</option>
          <option value="DRAFT">Draft (COE)</option>
          <option value="COE_VERIFIED">COE Verified</option>
          <option value="FINANCE_APPROVED">Finance Approved</option>
          <option value="PAID">Paid</option>
          <option value="ON_HOLD">On Hold</option>
        </select>
      </div>

      <div className="rounded-lg border border-slate-200 bg-white overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
              <tr>
                <th className="px-4 py-2.5">Bill No &amp; Payee</th>
                <th className="px-4 py-2.5">Dept / College</th>
                <th className="px-4 py-2.5 text-right">Gross + TA/DA</th>
                <th className="px-4 py-2.5 text-right">Net Payable</th>
                <th className="px-4 py-2.5">Status</th>
                <th className="px-4 py-2.5 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {loadingBills ? (
                <tr>
                  <td colSpan={6} className="px-4 py-8 text-center text-slate-500">
                    Loading remuneration bills...
                  </td>
                </tr>
              ) : filteredBills.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-4 py-8 text-center text-slate-500">
                    No remuneration bills generated for <strong>{cycle.code}</strong> yet. Click{' '}
                    <strong>Auto-Generate Duties</strong> or <strong>Assign Duty / Claim</strong> above.
                  </td>
                </tr>
              ) : (
                filteredBills.map((b) => {
                  const meta = BILL_STATUS_META[b.status]
                  return (
                    <tr key={b.id} className="hover:bg-slate-50">
                      <td className="px-4 py-3">
                        <p className="font-mono font-bold text-indigo-900">{b.bill_number}</p>
                        <p className="font-semibold text-slate-900">
                          {b.payee_name}{' '}
                          <span className="text-[10px] font-normal text-slate-500">
                            ({b.payee_type}
                            {b.payee_code ? ` · ${b.payee_code}` : ''})
                          </span>
                        </p>
                      </td>
                      <td className="px-4 py-3 text-slate-600">
                        <p>{b.department_or_college || '—'}</p>
                        <p className="text-[11px] text-slate-400">{b.designation || ''}</p>
                      </td>
                      <td className="px-4 py-3 text-right font-mono text-slate-700">
                        ₹{Number(b.gross_amount).toFixed(0)}
                        {Number(b.allowance_amount) > 0 && (
                          <span className="text-emerald-700"> + ₹{Number(b.allowance_amount).toFixed(0)}</span>
                        )}
                      </td>
                      <td className="px-4 py-3 text-right font-mono font-extrabold text-slate-900">
                        ₹{Number(b.net_payable).toLocaleString('en-IN', { minimumFractionDigits: 2 })}
                      </td>
                      <td className="px-4 py-3">
                        <span className={cn('inline-block rounded-full px-2 py-0.5 text-[10px] font-bold', meta.cls)}>
                          {meta.label}
                        </span>
                        {b.payment_reference && (
                          <p className="font-mono text-[10px] text-emerald-700 mt-0.5">{b.payment_reference}</p>
                        )}
                      </td>
                      <td className="px-4 py-3 text-right">
                        <button
                          type="button"
                          onClick={() => setSelectedBillId(b.id)}
                          className="inline-flex items-center gap-1 rounded bg-indigo-50 px-2.5 py-1.5 text-[11px] font-semibold text-indigo-700 hover:bg-indigo-100"
                        >
                          <Eye className="h-3.5 w-3.5" /> Inspect / Pay
                        </button>
                      </td>
                    </tr>
                  )
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {showRatesModal && (
        <RateCardModal
          rates={rates}
          canEdit={canConfigureRates}
          isSaving={
            saveRatesBulkMutation.isPending ||
            createRateMutation.isPending ||
            toggleRateActiveMutation.isPending ||
            deleteRateMutation.isPending
          }
          onSaveBulk={(updates) => saveRatesBulkMutation.mutate(updates)}
          onCreateRate={(payload) => createRateMutation.mutate(payload)}
          onToggleActive={(id, isActive) => toggleRateActiveMutation.mutate({ id, isActive })}
          onDeleteRate={(id) => deleteRateMutation.mutate(id)}
          onClose={() => setShowRatesModal(false)}
        />
      )}

      {showAssignModal && (
        <AssignDutyModal
          cycleCode={cycle.code}
          rates={rates}
          staff={staffDirectory}
          payees={payees}
          isSubmitting={bulkAssignMutation.isPending}
          errorMsg={errorMsg}
          onSubmit={(payload) => bulkAssignMutation.mutate(payload)}
          onClose={() => setShowAssignModal(false)}
        />
      )}

      {showPayeeDirModal && (
        <PayeeDirectoryModal
          payees={payees}
          canEdit={canGenerateBills || canApproveFinance || canConfigureRates}
          isSaving={savePayeeMutation.isPending || deletePayeeMutation.isPending}
          onSavePayee={(payload) => savePayeeMutation.mutate(payload)}
          onDeletePayee={(id) => deletePayeeMutation.mutate(id)}
          onClose={() => setShowPayeeDirModal(false)}
        />
      )}

      {selectedBill && (
        <BillDetailDrawer
          institutionId={institutionId}
          institutionName={institutionName}
          cycleCode={cycle.code}
          bill={selectedBill}
          rates={rates}
          canEditDraft={canGenerateBills}
          canVerifyCoe={canVerifyCoe}
          canApproveFinance={canApproveFinance}
          canMarkPaid={canMarkPaid}
          isMutating={
            updateBankMutation.isPending ||
            addManualLineMutation.isPending ||
            transitionStatusMutation.isPending
          }
          onClose={() => setSelectedBillId(null)}
          onUpdateBankAndDeduction={(patch) => updateBankMutation.mutate({ billId: selectedBill.id, patch })}
          onAddManualLine={(line) => addManualLineMutation.mutate({ billId: selectedBill.id, ...line })}
          onTransitionStatus={(payload) => transitionStatusMutation.mutate({ billId: selectedBill.id, ...payload })}
        />
      )}
    </div>
  )
}
