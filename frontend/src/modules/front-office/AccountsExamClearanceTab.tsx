import { useEffect, useMemo, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  AlertTriangle,
  CheckCircle2,
  RotateCcw,
  Save,
  Search,
  ShieldAlert,
  ShieldCheck,
  SlidersHorizontal,
  UserCheck,
  UserX,
} from 'lucide-react'
import { supabase } from '@/services/supabase'
import type { ExamCycle } from '@/types/exams'
import { cn } from '@/utils/cn'

interface AccountsClearancePolicy {
  enforce_tuition_clearance: boolean
  block_scope: 'HALL_TICKET_ONLY' | 'BOTH_APPLICATION_AND_HALL_TICKET'
  min_paid_percentage: number
  max_allowed_due_amount: number
  threshold_match_mode: 'EITHER' | 'BOTH'
  allow_if_no_fee_card: boolean
  hold_message: string
}

interface ClearanceRosterRow {
  student_id: string
  usn: string
  full_name: string
  program_code: string
  current_sem: number
  enrollment_status: string
  override_decision: 'ALLOW' | 'HOLD' | null
  override_reason: string | null
  override_cycle_id: string | null
  override_approved_at: string | null
  allowed: boolean
  source: string
  reason: string | null
  net_payable: number
  amount_paid: number
  balance_due: number
  paid_percentage: number
  has_fee_card: boolean
}

interface Props {
  institutionId: string
  cycle: ExamCycle | null
  canManage: boolean
}

const DEFAULT_POLICY: AccountsClearancePolicy = {
  enforce_tuition_clearance: false,
  block_scope: 'HALL_TICKET_ONLY',
  min_paid_percentage: 50,
  max_allowed_due_amount: 0,
  threshold_match_mode: 'EITHER',
  allow_if_no_fee_card: true,
  hold_message:
    'Tuition fee dues pending. Clear dues at Accounts Desk or obtain Accounts Exam Clearance to unlock your Hall Ticket.',
}

export function AccountsExamClearanceTab({ institutionId, cycle, canManage }: Props) {
  const queryClient = useQueryClient()
  const [enforce, setEnforce] = useState(false)
  const [blockScope, setBlockScope] = useState<'HALL_TICKET_ONLY' | 'BOTH_APPLICATION_AND_HALL_TICKET'>('HALL_TICKET_ONLY')
  const [minPaidPct, setMinPaidPct] = useState('50')
  const [maxDueAmt, setMaxDueAmt] = useState('0')
  const [matchMode, setMatchMode] = useState<'EITHER' | 'BOTH'>('EITHER')
  const [allowNoCard, setAllowNoCard] = useState(true)
  const [holdMsg, setHoldMsg] = useState(DEFAULT_POLICY.hold_message)

  const [scopeMode, setScopeMode] = useState<'CYCLE' | 'ALL'>('CYCLE')
  const [searchInput, setSearchInput] = useState('')
  const [activeSearch, setActiveSearch] = useState('')
  const [filterStatus, setFilterStatus] = useState<'ALL' | 'BLOCKED' | 'EXCLUSIVE_ALLOW' | 'EXCLUSIVE_HOLD' | 'CLEARED'>('ALL')
  const [defaultOverrideReason, setDefaultOverrideReason] = useState('Accounts Officer exclusive clearance granted')
  const [notice, setNotice] = useState<string | null>(null)
  const [errorMsg, setErrorMsg] = useState<string | null>(null)

  const targetCycleId = scopeMode === 'CYCLE' ? (cycle?.id ?? null) : null

  const { data: livePolicy } = useQuery<AccountsClearancePolicy>({
    queryKey: ['accounts_exam_clearance_policy', institutionId],
    enabled: Boolean(institutionId),
    queryFn: async () => {
      const { data, error } = await supabase.rpc('get_accounts_exam_clearance_policy', {
        p_institution_id: institutionId,
      })
      if (error) throw error
      return { ...DEFAULT_POLICY, ...((data as Partial<AccountsClearancePolicy>) ?? {}) }
    },
  })

  useEffect(() => {
    if (!livePolicy) return
    setEnforce(Boolean(livePolicy.enforce_tuition_clearance))
    setBlockScope(livePolicy.block_scope === 'BOTH_APPLICATION_AND_HALL_TICKET' ? 'BOTH_APPLICATION_AND_HALL_TICKET' : 'HALL_TICKET_ONLY')
    setMinPaidPct(String(livePolicy.min_paid_percentage ?? 50))
    setMaxDueAmt(String(livePolicy.max_allowed_due_amount ?? 0))
    setMatchMode(livePolicy.threshold_match_mode === 'BOTH' ? 'BOTH' : 'EITHER')
    setAllowNoCard(livePolicy.allow_if_no_fee_card !== false)
    setHoldMsg(livePolicy.hold_message || DEFAULT_POLICY.hold_message)
  }, [livePolicy])

  const { data: roster = [], isFetching: loadingRoster } = useQuery<ClearanceRosterRow[]>({
    queryKey: ['accounts_exam_clearance_roster', institutionId, targetCycleId, activeSearch],
    enabled: Boolean(institutionId),
    queryFn: async () => {
      const { data, error } = await supabase.rpc('get_accounts_exam_clearance_roster', {
        p_institution_id: institutionId,
        p_exam_cycle_id: targetCycleId,
        p_search: activeSearch.trim() || null,
        p_limit: 250,
      })
      if (error) throw error
      return (data ?? []) as ClearanceRosterRow[]
    },
  })

  const savePolicyMutation = useMutation({
    mutationFn: async () => {
      const pct = Number(minPaidPct)
      const due = Number(maxDueAmt)
      if (Number.isNaN(pct) || pct < 0 || pct > 100) throw new Error('Minimum Paid % must be between 0 and 100.')
      if (Number.isNaN(due) || due < 0) throw new Error('Max Allowed Balance Due must be 0 or higher.')
      const { data, error } = await supabase.rpc('save_accounts_exam_clearance_policy', {
        p_institution_id: institutionId,
        p_policy: {
          enforce_tuition_clearance: enforce,
          block_scope: blockScope,
          min_paid_percentage: pct,
          max_allowed_due_amount: due,
          threshold_match_mode: matchMode,
          allow_if_no_fee_card: allowNoCard,
          hold_message: holdMsg.trim() || DEFAULT_POLICY.hold_message,
        },
      })
      if (error) throw error
      return data as AccountsClearancePolicy
    },
    onSuccess: (saved) => {
      setErrorMsg(null)
      setNotice(
        saved.enforce_tuition_clearance
          ? `Accounts Exam Clearance ACTIVE (${saved.block_scope === 'BOTH_APPLICATION_AND_HALL_TICKET' ? 'Blocks Exam Application & Hall Ticket' : 'Withholds Hall Ticket Only'} · Min Paid ${saved.min_paid_percentage}%${saved.max_allowed_due_amount > 0 ? ` ${saved.threshold_match_mode} Balance ≤ ₹${saved.max_allowed_due_amount.toLocaleString('en-IN')}` : ''}). Takes effect immediately for all students.`
          : 'Accounts Tuition Fee Clearance Gate turned OFF — all students are allowed to write exams unless individually held.'
      )
      queryClient.invalidateQueries({ queryKey: ['accounts_exam_clearance_policy', institutionId] })
      queryClient.invalidateQueries({ queryKey: ['accounts_exam_clearance_roster', institutionId] })
    },
    onError: (err) => setErrorMsg(err instanceof Error ? err.message : 'Failed to save Accounts policy'),
  })

  const overrideMutation = useMutation({
    mutationFn: async ({
      studentId,
      decision,
      reason,
    }: {
      studentId: string
      decision: 'ALLOW' | 'HOLD' | 'RESET'
      reason?: string
    }) => {
      const { error } = await supabase.rpc('upsert_accounts_exam_clearance_override', {
        p_institution_id: institutionId,
        p_student_id: studentId,
        p_decision: decision,
        p_reason: reason?.trim() || null,
        p_exam_cycle_id: targetCycleId,
        p_academic_year: cycle?.academic_year ?? null,
      })
      if (error) throw error
      return decision
    },
    onSuccess: (decision) => {
      setErrorMsg(null)
      setNotice(
        decision === 'ALLOW'
          ? 'Exclusive Exam Approval granted! Student Hall Ticket & exam access unlocked immediately.'
          : decision === 'HOLD'
            ? 'Individual Accounts Hold applied — student Hall Ticket withheld immediately.'
            : 'Individual override cleared; student reverted to global Accounts threshold rules.'
      )
      queryClient.invalidateQueries({ queryKey: ['accounts_exam_clearance_roster', institutionId] })
      queryClient.invalidateQueries({ queryKey: ['student_portal_snapshot', institutionId] })
    },
    onError: (err) => setErrorMsg(err instanceof Error ? err.message : 'Failed to update override'),
  })

  const kpis = useMemo(() => {
    let blocked = 0
    let exclusiveAllow = 0
    let exclusiveHold = 0
    let cleared = 0
    for (const r of roster) {
      if (r.source === 'EXCLUSIVE_ALLOW') exclusiveAllow += 1
      else if (r.source === 'EXCLUSIVE_HOLD') exclusiveHold += 1
      if (r.allowed) cleared += 1
      else blocked += 1
    }
    return { total: roster.length, blocked, exclusiveAllow, exclusiveHold, cleared }
  }, [roster])

  const visibleRoster = useMemo(() => {
    return roster.filter((r) => {
      if (filterStatus === 'BLOCKED') return !r.allowed
      if (filterStatus === 'EXCLUSIVE_ALLOW') return r.source === 'EXCLUSIVE_ALLOW'
      if (filterStatus === 'EXCLUSIVE_HOLD') return r.source === 'EXCLUSIVE_HOLD'
      if (filterStatus === 'CLEARED') return r.allowed
      return true
    })
  }, [roster, filterStatus])

  return (
    <div className="space-y-4 text-xs">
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

      {/* 1. Global Accounts Tuition Clearance Thresholds Card */}
      <div className="rounded-lg border-2 border-indigo-200 bg-white p-4 space-y-4 shadow-xs">
        <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-100 pb-3">
          <div>
            <h3 className="text-sm font-bold text-slate-900 flex items-center gap-1.5">
              <SlidersHorizontal className="h-4 w-4 text-indigo-600" />
              Accounts Dept Exam Fee Clearance Policy (Independent of COE)
            </h3>
            <p className="text-[11px] text-slate-500 mt-0.5">
              Control whether students with pending tuition/college fee dues can write exams based on payment thresholds,
              or grant individual exclusive approval below. Changes reflect immediately on Student Hall Tickets.
            </p>
          </div>
          {canManage && (
            <button
              type="button"
              disabled={savePolicyMutation.isPending}
              onClick={() => savePolicyMutation.mutate()}
              className="inline-flex items-center gap-1.5 rounded-md bg-indigo-600 px-4 py-2 text-xs font-bold text-white hover:bg-indigo-700 disabled:opacity-40"
            >
              <Save className="h-3.5 w-3.5" />
              {savePolicyMutation.isPending ? 'Saving...' : 'Save Accounts Policy'}
            </button>
          )}
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-3 space-y-2">
            <label className="block font-bold text-slate-800">1. Dues Enforcement Gate</label>
            <div className="grid grid-cols-2 gap-1 rounded-md bg-white border border-slate-300 p-0.5 font-bold">
              <button
                type="button"
                disabled={!canManage}
                onClick={() => setEnforce(false)}
                className={cn(
                  'rounded py-1.5 transition',
                  !enforce ? 'bg-slate-800 text-white' : 'text-slate-600 hover:bg-slate-100'
                )}
              >
                OFF (Allow All)
              </button>
              <button
                type="button"
                disabled={!canManage}
                onClick={() => setEnforce(true)}
                className={cn(
                  'rounded py-1.5 transition',
                  enforce ? 'bg-amber-600 text-white' : 'text-slate-600 hover:bg-slate-100'
                )}
              >
                ON (Enforce Dues)
              </button>
            </div>
            <label className="inline-flex items-center gap-2 text-[11px] text-slate-600 pt-1">
              <input
                type="checkbox"
                disabled={!canManage}
                checked={allowNoCard}
                onChange={(e) => setAllowNoCard(e.target.checked)}
                className="rounded border-slate-300 text-indigo-600"
              />
              Allow students without an annual fee card yet
            </label>
          </div>

          <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-3 space-y-2">
            <label className="block font-bold text-slate-800">2. What Should Dues Block?</label>
            <select
              disabled={!canManage}
              value={blockScope}
              onChange={(e) => setBlockScope(e.target.value as 'HALL_TICKET_ONLY' | 'BOTH_APPLICATION_AND_HALL_TICKET')}
              className="w-full rounded-md border border-slate-300 bg-white px-2.5 py-1.5 font-semibold text-slate-800"
            >
              <option value="HALL_TICKET_ONLY">Withhold Hall Ticket Only (Students Can Still Apply)</option>
              <option value="BOTH_APPLICATION_AND_HALL_TICKET">Block Both Exam Application &amp; Hall Ticket</option>
            </select>
            <p className="text-[10px] text-slate-500">
              Recommended: <strong>Withhold Hall Ticket Only</strong> so COE collects exam applications &amp; arrear
              fees on time while Accounts controls final Hall Ticket release.
            </p>
          </div>

          <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-3 space-y-2">
            <label className="block font-bold text-slate-800">3. Auto-Approval Threshold Limits</label>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="block text-[10px] font-semibold text-slate-600 mb-0.5">Min Paid (%)</label>
                <input
                  type="number"
                  min={0}
                  max={100}
                  disabled={!canManage}
                  value={minPaidPct}
                  onChange={(e) => setMinPaidPct(e.target.value)}
                  className="w-full rounded border border-slate-300 bg-white px-2 py-1 font-mono font-bold"
                />
              </div>
              <div>
                <label className="block text-[10px] font-semibold text-slate-600 mb-0.5">Max Balance Due (₹)</label>
                <input
                  type="number"
                  min={0}
                  step={500}
                  disabled={!canManage}
                  value={maxDueAmt}
                  onChange={(e) => setMaxDueAmt(e.target.value)}
                  className="w-full rounded border border-slate-300 bg-white px-2 py-1 font-mono font-bold"
                />
              </div>
            </div>
            <select
              disabled={!canManage}
              value={matchMode}
              onChange={(e) => setMatchMode(e.target.value as 'EITHER' | 'BOTH')}
              className="w-full rounded border border-slate-300 bg-white px-2 py-1 text-[11px] font-semibold"
            >
              <option value="EITHER">Allow if EITHER Paid % ≥ limit OR Balance ≤ limit</option>
              <option value="BOTH">Strict: Require BOTH Paid % ≥ limit AND Balance ≤ limit</option>
            </select>
          </div>
        </div>

        <div>
          <label className="block font-semibold text-slate-700 mb-1">
            Hold Message Shown to Blocked Students (Student Portal Hall Ticket / Application)
          </label>
          <input
            disabled={!canManage}
            value={holdMsg}
            onChange={(e) => setHoldMsg(e.target.value)}
            className="w-full rounded-md border border-slate-300 px-3 py-1.5"
          />
        </div>
      </div>

      {/* 2. Individual Exclusive Exam Approval Desk */}
      <div className="rounded-lg border border-slate-200 bg-white p-4 space-y-3 shadow-xs">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-bold text-slate-900 flex items-center gap-1.5">
              <ShieldCheck className="h-4 w-4 text-emerald-600" />
              Individual Exclusive Exam Approval &amp; Dues Clearance Roster
            </h3>
            <p className="text-[11px] text-slate-500">
              Search any USN to grant exclusive approval (e.g., PDC submitted, Bank Loan sanction, Management approval)
              or place an explicit Accounts Hold.
            </p>
          </div>
          <div className="inline-flex rounded-md border border-slate-300 bg-slate-50 p-0.5 text-[11px] font-bold">
            <button
              type="button"
              onClick={() => setScopeMode('CYCLE')}
              className={cn(
                'rounded px-2.5 py-1',
                scopeMode === 'CYCLE' ? 'bg-indigo-600 text-white' : 'text-slate-600'
              )}
            >
              Active Cycle ({cycle?.code ?? 'None'})
            </button>
            <button
              type="button"
              onClick={() => setScopeMode('ALL')}
              className={cn(
                'rounded px-2.5 py-1',
                scopeMode === 'ALL' ? 'bg-indigo-600 text-white' : 'text-slate-600'
              )}
            >
              All Cycles (Global Override)
            </button>
          </div>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 text-center">
          <div className="rounded-md bg-slate-50 border border-slate-200 p-2">
            <p className="text-[10px] text-slate-500">Loaded Roster</p>
            <p className="text-base font-extrabold text-slate-900">{kpis.total}</p>
          </div>
          <div className="rounded-md bg-red-50 border border-red-200 p-2">
            <p className="text-[10px] text-red-700 font-semibold">Blocked / Held</p>
            <p className="text-base font-extrabold text-red-800">{kpis.blocked}</p>
          </div>
          <div className="rounded-md bg-emerald-50 border border-emerald-200 p-2">
            <p className="text-[10px] text-emerald-700 font-semibold">Cleared to Write</p>
            <p className="text-base font-extrabold text-emerald-900">{kpis.cleared}</p>
          </div>
          <div className="rounded-md bg-indigo-50 border border-indigo-200 p-2">
            <p className="text-[10px] text-indigo-700 font-semibold">Exclusive Allows</p>
            <p className="text-base font-extrabold text-indigo-900">{kpis.exclusiveAllow}</p>
          </div>
          <div className="rounded-md bg-amber-50 border border-amber-200 p-2">
            <p className="text-[10px] text-amber-800 font-semibold">Manual Holds</p>
            <p className="text-base font-extrabold text-amber-950">{kpis.exclusiveHold}</p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <form
            onSubmit={(e) => {
              e.preventDefault()
              setActiveSearch(searchInput.trim())
            }}
            className="flex flex-1 min-w-[240px] gap-1.5"
          >
            <div className="relative flex-1">
              <Search className="h-3.5 w-3.5 text-slate-400 absolute left-2.5 top-2.5" />
              <input
                value={searchInput}
                onChange={(e) => setSearchInput(e.target.value)}
                placeholder="Search any student USN, name, or program..."
                className="w-full rounded-md border border-slate-300 pl-8 pr-3 py-1.5 text-xs"
              />
            </div>
            <button
              type="submit"
              className="rounded-md bg-slate-800 px-3 py-1.5 font-bold text-white hover:bg-slate-900"
            >
              Search
            </button>
          </form>

          <input
            value={defaultOverrideReason}
            onChange={(e) => setDefaultOverrideReason(e.target.value)}
            placeholder="Reason for exclusive approval / hold..."
            className="flex-1 min-w-[220px] rounded-md border border-indigo-200 bg-indigo-50/30 px-2.5 py-1.5 text-xs"
          />

          <div className="inline-flex flex-wrap gap-1">
            {(
              [
                ['ALL', 'All'],
                ['BLOCKED', 'Blocked'],
                ['EXCLUSIVE_ALLOW', 'Exclusive Allow'],
                ['EXCLUSIVE_HOLD', 'Force Hold'],
                ['CLEARED', 'Cleared'],
              ] as const
            ).map(([k, lbl]) => (
              <button
                key={k}
                type="button"
                onClick={() => setFilterStatus(k)}
                className={cn(
                  'rounded-full px-2.5 py-1 text-[10px] font-bold border',
                  filterStatus === k
                    ? 'bg-indigo-600 text-white border-indigo-600'
                    : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
                )}
              >
                {lbl}
              </button>
            ))}
          </div>
        </div>

        <div className="overflow-x-auto border border-slate-200 rounded-lg">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50 border-b border-slate-200 text-[11px] text-slate-600">
              <tr>
                <th className="px-3 py-2">Student (USN)</th>
                <th className="px-3 py-2 text-right">Annual Demand</th>
                <th className="px-3 py-2 text-right">Paid (₹ / %)</th>
                <th className="px-3 py-2 text-right">Balance Due</th>
                <th className="px-3 py-2">Exam Clearance Status</th>
                {canManage && <th className="px-3 py-2 text-right">Accounts Action</th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {loadingRoster ? (
                <tr>
                  <td colSpan={6} className="px-4 py-6 text-center text-slate-400">
                    Evaluating tuition fee cards &amp; overrides...
                  </td>
                </tr>
              ) : visibleRoster.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-4 py-6 text-center text-slate-400">
                    No matching students found. Search any USN above to apply an exclusive approval or hold.
                  </td>
                </tr>
              ) : (
                visibleRoster.map((r) => (
                  <tr key={r.student_id} className="hover:bg-slate-50">
                    <td className="px-3 py-2">
                      <p className="font-mono font-bold text-slate-900">{r.usn}</p>
                      <p className="text-[11px] text-slate-600">
                        {r.full_name} · {r.program_code} S{r.current_sem}
                      </p>
                    </td>
                    <td className="px-3 py-2 text-right font-mono text-slate-700">
                      {r.has_fee_card ? `₹${Number(r.net_payable).toLocaleString('en-IN')}` : 'No Card'}
                    </td>
                    <td className="px-3 py-2 text-right font-mono">
                      {r.has_fee_card ? (
                        <>
                          <span className="font-semibold text-emerald-800">
                            ₹{Number(r.amount_paid).toLocaleString('en-IN')}
                          </span>
                          <span className="ml-1 text-[10px] text-slate-500">({Number(r.paid_percentage).toFixed(0)}%)</span>
                        </>
                      ) : (
                        '—'
                      )}
                    </td>
                    <td className="px-3 py-2 text-right font-mono font-bold text-rose-700">
                      {r.has_fee_card ? `₹${Number(r.balance_due).toLocaleString('en-IN')}` : '—'}
                    </td>
                    <td className="px-3 py-2">
                      <span
                        className={cn(
                          'inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-bold',
                          r.source === 'EXCLUSIVE_ALLOW'
                            ? 'bg-indigo-100 text-indigo-900'
                            : r.allowed
                              ? 'bg-emerald-100 text-emerald-800'
                              : 'bg-red-100 text-red-800'
                        )}
                      >
                        {r.allowed ? <ShieldCheck className="h-3 w-3" /> : <ShieldAlert className="h-3 w-3" />}
                        {r.source === 'EXCLUSIVE_ALLOW'
                          ? 'EXCLUSIVE ALLOW'
                          : r.source === 'EXCLUSIVE_HOLD'
                            ? 'FORCE HOLD'
                            : r.allowed
                              ? 'CLEARED'
                              : 'BLOCKED BY DUES'}
                      </span>
                      {r.override_reason && (
                        <p className="text-[10px] text-slate-500 mt-0.5 max-w-[260px] truncate" title={r.override_reason}>
                          {r.override_reason}
                        </p>
                      )}
                    </td>
                    {canManage && (
                      <td className="px-3 py-2 text-right">
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            disabled={overrideMutation.isPending}
                            onClick={() =>
                              overrideMutation.mutate({
                                studentId: r.student_id,
                                decision: 'ALLOW',
                                reason: defaultOverrideReason,
                              })
                            }
                            className="inline-flex items-center gap-1 rounded bg-emerald-600 px-2 py-1 text-[10px] font-bold text-white hover:bg-emerald-700"
                            title="Grant Exclusive Approval to write exams"
                          >
                            <UserCheck className="h-3 w-3" /> Exclusive Allow
                          </button>
                          <button
                            type="button"
                            disabled={overrideMutation.isPending}
                            onClick={() =>
                              overrideMutation.mutate({
                                studentId: r.student_id,
                                decision: 'HOLD',
                                reason: defaultOverrideReason,
                              })
                            }
                            className="inline-flex items-center gap-1 rounded border border-red-300 bg-red-50 px-2 py-1 text-[10px] font-bold text-red-800 hover:bg-red-100"
                            title="Explicitly hold student Hall Ticket"
                          >
                            <UserX className="h-3 w-3" /> Hold
                          </button>
                          {r.override_decision && (
                            <button
                              type="button"
                              disabled={overrideMutation.isPending}
                              onClick={() =>
                                overrideMutation.mutate({
                                  studentId: r.student_id,
                                  decision: 'RESET',
                                })
                              }
                              className="p-1 rounded border border-slate-300 text-slate-500 hover:text-slate-800 hover:bg-slate-100"
                              title="Reset to automatic threshold rule"
                            >
                              <RotateCcw className="h-3 w-3" />
                            </button>
                          )}
                        </div>
                      </td>
                    )}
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
