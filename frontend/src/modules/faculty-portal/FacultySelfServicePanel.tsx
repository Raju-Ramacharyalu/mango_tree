import { useMemo, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  AlertTriangle,
  Award,
  BookOpen,
  CalendarClock,
  CheckCircle2,
  ChevronLeft,
  ClipboardCheck,
  Lock,
  Plus,
  Printer,
  Trash2,
  Wallet,
  X,
} from 'lucide-react'
import { supabase } from '@/services/supabase'
import { useAppStore } from '@/app/useAppStore'
import type { FacultyProfileSummary } from '@/types/facultyPortal'
import type {
  Faculty360ResearchRecord,
  FacultyStaff360Response,
  ResearchRecordType,
} from '@/types/analytics'
import type { LeaveType } from '@/types/governance'
import {
  RND_TYPE_META,
  computeLeaveDaysInclusive,
  summarizeLeaveLogs,
  summarizeRemunerationBills,
  summarizeResearchRecords,
  summarizeTeachingDelivery,
} from '@/modules/analytics/faculty360Helpers'
import { printFaculty360DossierPdf } from '@/modules/analytics/faculty360Print'
import { cn } from '@/utils/cn'

interface LeaveRow {
  id: string
  start_date: string
  end_date: string
  leave_type: LeaveType
  reason: string | null
  status: 'RECORDED' | 'APPROVED' | 'CANCELLED'
  created_at: string
}

const LEAVE_TYPES: Array<{ value: LeaveType; label: string }> = [
  { value: 'CASUAL', label: 'Casual Leave (CL)' },
  { value: 'MEDICAL', label: 'Medical Leave (ML)' },
  { value: 'FDP', label: 'FDP / Conference Leave' },
  { value: 'ON_DUTY', label: 'On-Duty (OOD / VTU Valuation)' },
  { value: 'MATERNITY', label: 'Maternity / Paternity' },
  { value: 'OTHER', label: 'Other / Earned Leave' },
]

export function FacultySelfServicePanel({
  institutionId,
  institutionName,
  academicYear,
  faculty,
  isPreviewMode,
  onBack,
}: {
  institutionId: string
  institutionName: string
  academicYear: string
  faculty: FacultyProfileSummary
  isPreviewMode: boolean
  onBack: () => void
}) {
  const queryClient = useQueryClient()
  const session = useAppStore((s) => s.session)

  const [tab, setTab] = useState<'PORTFOLIO' | 'RND' | 'LEAVES'>('PORTFOLIO')
  const [notice, setNotice] = useState<string | null>(null)
  const [errorMsg, setErrorMsg] = useState<string | null>(null)

  // R&D Form state
  const [rndFormOpen, setRndFormOpen] = useState(false)
  const [rndType, setRndType] = useState<ResearchRecordType>('JOURNAL')
  const [rndTitle, setRndTitle] = useState('')
  const [rndVenue, setRndVenue] = useState('')
  const [rndIndex, setRndIndex] = useState('')
  const [rndAy, setRndAy] = useState(academicYear || '2026-27')
  const [rndDate, setRndDate] = useState('')
  const [rndDoi, setRndDoi] = useState('')
  const [rndGrant, setRndGrant] = useState('')
  const [rndRole, setRndRole] = useState('')

  // Leave Form state
  const [leaveFormOpen, setLeaveFormOpen] = useState(false)
  const [leaveStart, setLeaveStart] = useState(() => new Date().toISOString().slice(0, 10))
  const [leaveEnd, setLeaveEnd] = useState(() => new Date().toISOString().slice(0, 10))
  const [leaveType, setLeaveType] = useState<LeaveType>('CASUAL')
  const [leaveReason, setLeaveReason] = useState('')

  const { data: selfDossier, isLoading: loadingDossier } = useQuery<FacultyStaff360Response>({
    queryKey: ['faculty_self_360_dossier', institutionId, faculty.id],
    enabled: Boolean(institutionId && faculty.id),
    queryFn: async () => {
      const { data, error } = await supabase.rpc('get_faculty_staff_360_profile', {
        p_institution_id: institutionId,
        p_query: faculty.id,
      })
      if (error) throw error
      return data as FacultyStaff360Response
    },
  })

  const { data: rndRecords = [], isLoading: loadingRnd } = useQuery<Faculty360ResearchRecord[]>({
    queryKey: ['faculty_self_rnd', institutionId, faculty.id],
    enabled: Boolean(institutionId && faculty.id),
    queryFn: async () => {
      const { data, error } = await supabase
        .from('faculty_research_records')
        .select('*')
        .eq('institution_id', institutionId)
        .eq('staff_profile_id', faculty.id)
        .order('event_date', { ascending: false, nullsFirst: false })
        .order('created_at', { ascending: false })
      if (error) throw error
      return (data ?? []) as Faculty360ResearchRecord[]
    },
  })

  const { data: leaveRows = [], isLoading: loadingLeaves } = useQuery<LeaveRow[]>({
    queryKey: ['faculty_self_leaves', institutionId, faculty.id],
    enabled: Boolean(institutionId && faculty.id),
    queryFn: async () => {
      const { data, error } = await supabase
        .from('faculty_leave_logs')
        .select('id, start_date, end_date, leave_type, reason, status, created_at')
        .eq('institution_id', institutionId)
        .eq('staff_profile_id', faculty.id)
        .order('start_date', { ascending: false })
      if (error) throw error
      return (data ?? []) as LeaveRow[]
    },
  })

  const rndSummary = useMemo(() => summarizeResearchRecords(rndRecords), [rndRecords])
  const leaveSummary = useMemo(() => summarizeLeaveLogs(leaveRows), [leaveRows])
  const requestedDays = computeLeaveDaysInclusive(leaveStart, leaveEnd)

  const remBills = selfDossier?.remuneration_bills ?? []
  const allocations = selfDossier?.allocations ?? []
  const invigCount = (selfDossier?.invigilation_duties ?? []).length
  const evalCount = (selfDossier?.evaluation_duties ?? []).length
  const scriptsCount = (selfDossier?.evaluation_duties ?? []).reduce(
    (s, d) => s + Number(d.assigned_scripts_count || 0),
    0
  )
  const qbank = selfDossier?.qbank_summary ?? { total: 0, approved: 0, submitted: 0, courses_count: 0 }
  const remMetrics = useMemo(() => summarizeRemunerationBills(remBills), [remBills])
  const teachMetrics = useMemo(() => summarizeTeachingDelivery(allocations), [allocations])

  const refreshSelfCaches = () => {
    queryClient.invalidateQueries({ queryKey: ['faculty_self_rnd', institutionId, faculty.id] })
    queryClient.invalidateQueries({ queryKey: ['faculty_self_leaves', institutionId, faculty.id] })
    queryClient.invalidateQueries({ queryKey: ['faculty_self_360_dossier', institutionId, faculty.id] })
    queryClient.invalidateQueries({ queryKey: ['principal_office_brief', institutionId] })
    queryClient.invalidateQueries({ queryKey: ['campus_rnd_rollup', institutionId] })
  }

  const submitRndMutation = useMutation({
    mutationFn: async () => {
      if (!rndTitle.trim()) throw new Error('Title / Topic is required.')
      const parsedGrant = rndGrant.trim() ? Number(rndGrant) : null
      if (parsedGrant !== null && (Number.isNaN(parsedGrant) || parsedGrant < 0)) {
        throw new Error('Grant amount must be a valid non-negative number.')
      }
      const { error } = await supabase.from('faculty_research_records').insert({
        institution_id: institutionId,
        staff_profile_id: faculty.id,
        record_type: rndType,
        title: rndTitle.trim(),
        venue_or_agency: rndVenue.trim() || null,
        indexing_or_level: rndIndex.trim() || null,
        academic_year: rndAy.trim() || academicYear || '2026-27',
        event_date: rndDate || null,
        doi_or_ref: rndDoi.trim() || null,
        grant_amount: parsedGrant,
        role_label: rndRole.trim() || null,
        verification_status: 'PENDING',
        created_by: session?.user.id ?? null,
        updated_by: session?.user.id ?? null,
      })
      if (error) throw error
    },
    onSuccess: () => {
      setErrorMsg(null)
      setNotice('Submitted to Principal / HOD Office for verification.')
      setRndFormOpen(false)
      setRndTitle('')
      setRndVenue('')
      setRndIndex('')
      setRndDate('')
      setRndDoi('')
      setRndGrant('')
      setRndRole('')
      refreshSelfCaches()
    },
    onError: (e) => setErrorMsg(e instanceof Error ? e.message : 'Could not submit R&D entry'),
  })

  const deletePendingRndMutation = useMutation({
    mutationFn: async (id: string) => {
      const { error } = await supabase
        .from('faculty_research_records')
        .delete()
        .eq('id', id)
        .eq('institution_id', institutionId)
        .eq('staff_profile_id', faculty.id)
      if (error) throw error
    },
    onSuccess: () => refreshSelfCaches(),
    onError: (e) => setErrorMsg(e instanceof Error ? e.message : 'Could not remove pending entry'),
  })

  const submitLeaveMutation = useMutation({
    mutationFn: async () => {
      if (!leaveStart || !leaveEnd) throw new Error('Select both Start Date and End Date.')
      if (leaveEnd < leaveStart) throw new Error('End Date cannot be earlier than Start Date.')
      const { error } = await supabase.from('faculty_leave_logs').insert({
        institution_id: institutionId,
        staff_profile_id: faculty.id,
        start_date: leaveStart,
        end_date: leaveEnd,
        leave_type: leaveType,
        reason: leaveReason.trim() || null,
        status: 'RECORDED',
        recorded_by: session?.user.id ?? null,
      })
      if (error) throw error
    },
    onSuccess: () => {
      setErrorMsg(null)
      setNotice('Leave request submitted to Principal Office Desk for approval.')
      setLeaveFormOpen(false)
      setLeaveReason('')
      refreshSelfCaches()
    },
    onError: (e) => setErrorMsg(e instanceof Error ? e.message : 'Could not submit leave request'),
  })

  const withdrawLeaveMutation = useMutation({
    mutationFn: async (id: string) => {
      const { error } = await supabase
        .from('faculty_leave_logs')
        .update({ status: 'CANCELLED' })
        .eq('id', id)
        .eq('institution_id', institutionId)
        .eq('staff_profile_id', faculty.id)
      if (error) throw error
    },
    onSuccess: () => {
      setNotice('Pending leave request withdrawn.')
      refreshSelfCaches()
    },
    onError: (e) => setErrorMsg(e instanceof Error ? e.message : 'Could not withdraw leave request'),
  })

  const handlePrintAppraisalPdf = async () => {
    if (!selfDossier?.found) return
    await printFaculty360DossierPdf({
      institutionId,
      institutionName,
      dossier: selfDossier,
      reportTitle: 'FACULTY 360° SELF-APPRAISAL & CONTRIBUTION PORTFOLIO',
    })
  }

  return (
    <div className="space-y-4 text-xs">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <button
          type="button"
          onClick={onBack}
          className="inline-flex items-center gap-1 text-xs font-bold text-indigo-700 hover:underline"
        >
          <ChevronLeft className="h-4 w-4" /> Back to Faculty Portal
        </button>
        <span className="text-[11px] font-semibold text-slate-500">
          {faculty.full_name} ({faculty.employee_code})
        </span>
      </div>

      {isPreviewMode && (
        <div className="rounded-xl border border-amber-300 bg-amber-50 px-3.5 py-2 text-amber-900">
          <strong>Admin Preview Active:</strong> Viewing portfolio &amp; self-service records for{' '}
          <strong>{faculty.full_name}</strong> ({faculty.employee_code}).
        </div>
      )}

      {notice && (
        <div className="flex items-center justify-between gap-2 rounded-xl bg-emerald-50 border border-emerald-200 px-3.5 py-2 text-emerald-800">
          <span className="inline-flex items-center gap-1.5">
            <CheckCircle2 className="h-4 w-4 text-emerald-600 shrink-0" /> {notice}
          </span>
          <button type="button" onClick={() => setNotice(null)}>
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}
      {errorMsg && (
        <div className="flex items-center gap-2 rounded-xl bg-red-50 border border-red-200 px-3.5 py-2 text-red-700">
          <AlertTriangle className="h-4 w-4 shrink-0" /> {errorMsg}
        </div>
      )}

      {/* 3-Tab Pill Switcher */}
      <div className="inline-flex flex-wrap rounded-xl border border-amber-200 bg-white p-1 shadow-xs gap-1">
        <button
          type="button"
          onClick={() => setTab('PORTFOLIO')}
          className={cn(
            'inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 font-bold transition',
            tab === 'PORTFOLIO' ? 'bg-[#1A1C4B] text-white' : 'text-slate-600 hover:bg-amber-50'
          )}
        >
          <Wallet className="h-3.5 w-3.5" />
          Payouts &amp; 360° Appraisal ({remBills.length})
        </button>
        <button
          type="button"
          onClick={() => setTab('RND')}
          className={cn(
            'inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 font-bold transition',
            tab === 'RND' ? 'bg-[#1A1C4B] text-white' : 'text-slate-600 hover:bg-amber-50'
          )}
        >
          <Award className="h-3.5 w-3.5" />
          My R&amp;D &amp; FDPs ({rndRecords.length})
        </button>
        <button
          type="button"
          onClick={() => setTab('LEAVES')}
          className={cn(
            'inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 font-bold transition',
            tab === 'LEAVES' ? 'bg-[#1A1C4B] text-white' : 'text-slate-600 hover:bg-amber-50'
          )}
        >
          <CalendarClock className="h-3.5 w-3.5" />
          My Leave Requests ({leaveRows.length})
        </button>
      </div>

      {/* TAB 1: PAYOUTS & 360° ANNUAL APPRAISAL PORTFOLIO */}
      {tab === 'PORTFOLIO' && (
        <div className="space-y-4">
          {loadingDossier ? (
            <div className="rounded-2xl border border-amber-200/80 bg-white p-8 text-center text-slate-500">
              Compiling your remuneration settlements &amp; 360° appraisal summary...
            </div>
          ) : (
            <>
              {/* Appraisal Hero Banner */}
              <div className="rounded-2xl border border-amber-200/80 bg-white p-4 shadow-xs space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h2 className="text-sm font-extrabold text-[#1A1C4B]">
                      My COE Remuneration &amp; 360° Appraisal Portfolio
                    </h2>
                    <p className="text-[11px] text-slate-600">
                      Track your valuation/invigilation bill settlements and print your official institutional 360° appraisal dossier.
                    </p>
                  </div>
                  <button
                    type="button"
                    disabled={!selfDossier?.found}
                    onClick={() => void handlePrintAppraisalPdf()}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-[#1A1C4B] px-3.5 py-2 font-bold text-white hover:bg-indigo-900 disabled:opacity-40 shrink-0"
                  >
                    <Printer className="h-3.5 w-3.5 text-amber-300" />
                    Print 360° Appraisal PDF
                  </button>
                </div>

                {/* KPI Strip */}
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                  <div className="rounded-xl bg-emerald-50/70 border border-emerald-200 p-3">
                    <p className="text-[10px] font-bold uppercase text-emerald-700">Settled / Paid</p>
                    <p className="text-lg font-extrabold text-emerald-950 mt-0.5">
                      {selfDossier?.can_view_finance
                        ? `₹${remMetrics.paidNet.toLocaleString('en-IN')}`
                        : '—'}
                    </p>
                    <p className="text-[10px] text-emerald-700">
                      of ₹{remMetrics.totalNet.toLocaleString('en-IN')} billed
                    </p>
                  </div>
                  <div className="rounded-xl bg-amber-50/70 border border-amber-200 p-3">
                    <p className="text-[10px] font-bold uppercase text-amber-800">Pending Settlement</p>
                    <p className="text-lg font-extrabold text-amber-950 mt-0.5">
                      {selfDossier?.can_view_finance
                        ? `₹${remMetrics.pendingNet.toLocaleString('en-IN')}`
                        : '—'}
                    </p>
                    <p className="text-[10px] text-amber-800">{remMetrics.totalBills} total bill(s)</p>
                  </div>
                  <div className="rounded-xl bg-indigo-50/70 border border-indigo-200 p-3">
                    <p className="text-[10px] font-bold uppercase text-indigo-700">Teaching &amp; Hours</p>
                    <p className="text-lg font-extrabold text-indigo-950 mt-0.5">
                      {teachMetrics.totalSections} Sec · {teachMetrics.totalHours}h
                    </p>
                    <p className="text-[10px] text-indigo-700">
                      {teachMetrics.cieApprovedCount} CIE approved
                    </p>
                  </div>
                  <div className="rounded-xl bg-purple-50/70 border border-purple-200 p-3">
                    <p className="text-[10px] font-bold uppercase text-purple-800">R&amp;D &amp; COE Duties</p>
                    <p className="text-lg font-extrabold text-purple-950 mt-0.5">
                      {rndSummary.verified} R&amp;D · {invigCount + evalCount} Duties
                    </p>
                    <p className="text-[10px] text-purple-700">
                      {scriptsCount} scripts · {qbank.approved}/{qbank.total} QBank
                    </p>
                  </div>
                </div>
              </div>

              {/* Remuneration Bill Settlement Ledger */}
              <div className="rounded-2xl border border-amber-200/80 bg-white overflow-hidden shadow-xs">
                <div className="px-4 py-3 bg-[#FFFBF2] border-b border-amber-200/70 flex items-center justify-between">
                  <span className="font-extrabold text-[#1A1C4B] inline-flex items-center gap-1.5">
                    <Wallet className="h-4 w-4 text-amber-700" />
                    My Exam &amp; Duty Remuneration Bills ({remBills.length})
                  </span>
                  <span className="text-[10px] font-semibold text-slate-500">
                    Generated → COE Verified → Finance Approved → Paid
                  </span>
                </div>

                {!selfDossier?.can_view_finance ? (
                  <div className="p-8 text-center text-slate-500 space-y-1.5">
                    <Lock className="h-5 w-5 text-slate-400 mx-auto" />
                    <p className="font-semibold text-slate-700">Portal Account Link Required</p>
                    <p className="text-[11px]">
                      Sign in with your own Faculty ID &amp; 4-digit PIN at <strong>/faculty</strong> to view your personal bank settlement &amp; remuneration bills.
                    </p>
                  </div>
                ) : remBills.length === 0 ? (
                  <div className="p-8 text-center text-slate-500">
                    No exam remuneration bills have been generated for <strong>{faculty.employee_code}</strong> yet.
                  </div>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-xs">
                      <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
                        <tr>
                          <th className="px-3.5 py-2.5">Bill #</th>
                          <th className="px-3.5 py-2.5">Exam Cycle</th>
                          <th className="px-3.5 py-2.5 text-right">Gross</th>
                          <th className="px-3.5 py-2.5 text-right">TA/DA</th>
                          <th className="px-3.5 py-2.5 text-right">Net Payable</th>
                          <th className="px-3.5 py-2.5 text-center">Status</th>
                          <th className="px-3.5 py-2.5">UTR / Settlement Ref</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {remBills.map((b) => (
                          <tr key={b.id} className="hover:bg-slate-50">
                            <td className="px-3.5 py-2.5 font-mono font-bold text-indigo-900">{b.bill_number}</td>
                            <td className="px-3.5 py-2.5 text-slate-700">{b.cycle_code}</td>
                            <td className="px-3.5 py-2.5 text-right font-mono">
                              ₹{Number(b.gross_amount).toLocaleString('en-IN')}
                            </td>
                            <td className="px-3.5 py-2.5 text-right font-mono">
                              ₹{Number(b.allowance_amount).toLocaleString('en-IN')}
                            </td>
                            <td className="px-3.5 py-2.5 text-right font-mono font-bold text-slate-900">
                              ₹{Number(b.net_payable).toLocaleString('en-IN')}
                            </td>
                            <td className="px-3.5 py-2.5 text-center">
                              <span
                                className={cn(
                                  'rounded-full px-2 py-0.5 text-[10px] font-bold',
                                  b.status === 'PAID'
                                    ? 'bg-emerald-100 text-emerald-800'
                                    : b.status === 'FINANCE_APPROVED'
                                      ? 'bg-sky-100 text-sky-800'
                                      : b.status === 'COE_VERIFIED'
                                        ? 'bg-indigo-100 text-indigo-800'
                                        : 'bg-amber-100 text-amber-900'
                                )}
                              >
                                {b.status.replace(/_/g, ' ')}
                              </span>
                            </td>
                            <td className="px-3.5 py-2.5 text-slate-600">
                              {b.payment_reference || b.settlement_batch_code || 'Awaiting payout'}
                              {b.paid_at ? ` · ${b.paid_at.slice(0, 10)}` : ''}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>

              {/* Compact Longitudinal Teaching & Duties Summary */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="rounded-2xl border border-slate-200 bg-white p-4 space-y-2">
                  <p className="font-bold text-slate-900 inline-flex items-center gap-1.5">
                    <BookOpen className="h-4 w-4 text-indigo-600" /> Longitudinal Teaching History ({allocations.length})
                  </p>
                  {allocations.length === 0 ? (
                    <p className="text-slate-400">No section allocations recorded yet.</p>
                  ) : (
                    <div className="space-y-1.5 max-h-44 overflow-y-auto">
                      {allocations.slice(0, 8).map((a) => (
                        <div key={a.id} className="flex items-center justify-between gap-2 rounded-lg bg-slate-50 px-2.5 py-1.5">
                          <div className="min-w-0">
                            <p className="font-mono font-bold text-indigo-900 truncate">
                              {a.course_code} · {a.program_code} S{a.semester_number} {a.section_name}
                            </p>
                            <p className="text-[10px] text-slate-500">
                              {a.academic_year} ({a.term}) · {a.sessions_logged} sess ({a.hours_logged}h)
                            </p>
                          </div>
                          <span className="text-[10px] font-bold text-emerald-700 shrink-0">
                            {a.cie_status ?? 'Active'}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                <div className="rounded-2xl border border-slate-200 bg-white p-4 space-y-2">
                  <p className="font-bold text-slate-900 inline-flex items-center gap-1.5">
                    <ClipboardCheck className="h-4 w-4 text-amber-600" /> Appraisal Evidence Snapshot
                  </p>
                  <div className="grid grid-cols-2 gap-2 text-[11px]">
                    <div className="rounded-lg bg-slate-50 p-2.5">
                      <p className="text-slate-500">Invigilation Duties</p>
                      <p className="text-base font-extrabold text-slate-900">{invigCount}</p>
                    </div>
                    <div className="rounded-lg bg-slate-50 p-2.5">
                      <p className="text-slate-500">Scripts Evaluated</p>
                      <p className="text-base font-extrabold text-slate-900">{scriptsCount}</p>
                    </div>
                    <div className="rounded-lg bg-slate-50 p-2.5">
                      <p className="text-slate-500">QBank Approved</p>
                      <p className="text-base font-extrabold text-slate-900">
                        {qbank.approved} / {qbank.total}
                      </p>
                    </div>
                    <div className="rounded-lg bg-slate-50 p-2.5">
                      <p className="text-slate-500">Mentored Students</p>
                      <p className="text-base font-extrabold text-slate-900">
                        {(selfDossier?.mentoring_plans ?? []).length}
                      </p>
                    </div>
                  </div>
                </div>
              </div>
            </>
          )}
        </div>
      )}

      {/* TAB 2: MY R&D, PUBLICATIONS & FDPs */}
      {tab === 'RND' && (
        <div className="rounded-2xl border border-amber-200/80 bg-white overflow-hidden shadow-xs">
          <div className="px-4 py-3 bg-[#FFFBF2] border-b border-amber-200/70 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-extrabold text-[#1A1C4B]">
                R&amp;D, Publications, Patents, Grants &amp; FDPs
              </h2>
              <p className="text-[11px] text-slate-600">
                Verified: <strong>{rndSummary.verified}</strong> · Pending Principal/HOD Review:{' '}
                <strong>{rndSummary.pending}</strong> · Grants:{' '}
                <strong>₹{rndSummary.grantsTotal.toLocaleString('en-IN')}</strong>
              </p>
            </div>
            <button
              type="button"
              onClick={() => {
                setErrorMsg(null)
                setRndFormOpen((v) => !v)
              }}
              className="inline-flex items-center gap-1.5 rounded-xl mt-mango-btn px-3.5 py-2 font-bold text-white"
            >
              <Plus className="h-3.5 w-3.5" /> Submit R&amp;D / FDP
            </button>
          </div>

          {rndFormOpen && (
            <div className="p-4 bg-indigo-50/40 border-b border-indigo-200 space-y-3">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Category *</label>
                  <select
                    value={rndType}
                    onChange={(e) => setRndType(e.target.value as ResearchRecordType)}
                    className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5"
                  >
                    {(Object.keys(RND_TYPE_META) as ResearchRecordType[]).map((k) => (
                      <option key={k} value={k}>
                        {RND_TYPE_META[k].label}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="sm:col-span-2">
                  <label className="block font-semibold text-slate-700 mb-1">Title / Topic *</label>
                  <input
                    value={rndTitle}
                    onChange={(e) => setRndTitle(e.target.value)}
                    placeholder="Paper title, patent title, funded grant, or FDP/workshop name..."
                    className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Journal / Agency / Organizer</label>
                  <input
                    value={rndVenue}
                    onChange={(e) => setRndVenue(e.target.value)}
                    placeholder="e.g., IEEE, Elsevier, AICTE ATAL"
                    className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Indexing / Status</label>
                  <input
                    value={rndIndex}
                    onChange={(e) => setRndIndex(e.target.value)}
                    placeholder="SCIE, Scopus, UGC-CARE, Granted"
                    className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Your Role</label>
                  <input
                    value={rndRole}
                    onChange={(e) => setRndRole(e.target.value)}
                    placeholder="First Author / PI / Participant"
                    className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Academic Year</label>
                  <input
                    value={rndAy}
                    onChange={(e) => setRndAy(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Date</label>
                  <input
                    type="date"
                    value={rndDate}
                    onChange={(e) => setRndDate(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">DOI / Patent / Ref No.</label>
                  <input
                    value={rndDoi}
                    onChange={(e) => setRndDoi(e.target.value)}
                    placeholder="DOI / ISBN / Patent No."
                    className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Grant Amount (₹, optional)</label>
                  <input
                    type="number"
                    min={0}
                    value={rndGrant}
                    onChange={(e) => setRndGrant(e.target.value)}
                    placeholder="e.g., 300000"
                    className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5"
                  />
                </div>
              </div>
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setRndFormOpen(false)}
                  className="rounded-lg border border-slate-300 bg-white px-3 py-1.5"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={submitRndMutation.isPending || !rndTitle.trim()}
                  onClick={() => submitRndMutation.mutate()}
                  className="rounded-lg bg-[#1A1C4B] px-4 py-1.5 font-bold text-white hover:bg-indigo-900 disabled:opacity-40"
                >
                  {submitRndMutation.isPending ? 'Submitting...' : 'Submit for Verification'}
                </button>
              </div>
            </div>
          )}

          <div className="divide-y divide-slate-100">
            {loadingRnd ? (
              <p className="p-6 text-center text-slate-500">Loading your R&amp;D &amp; FDP records...</p>
            ) : rndRecords.length === 0 ? (
              <p className="p-8 text-center text-slate-500">
                No publications, patents, grants, or FDPs logged yet. Tap <strong>Submit R&amp;D / FDP</strong> above —
                submitted entries appear directly in your Faculty 360° dossier once verified.
              </p>
            ) : (
              rndRecords.map((r) => {
                const meta = RND_TYPE_META[r.record_type] ?? {
                  label: r.record_type,
                  badgeCls: 'bg-slate-100 text-slate-700',
                }
                return (
                  <div key={r.id} className="p-4 flex flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className={cn('rounded-full px-2 py-0.5 text-[10px] font-bold', meta.badgeCls)}>
                          {meta.label}
                        </span>
                        {r.indexing_or_level && (
                          <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-semibold text-slate-700">
                            {r.indexing_or_level}
                          </span>
                        )}
                        <span className="text-[10px] text-slate-400">
                          {r.academic_year || ''}
                          {r.event_date ? ` · ${r.event_date}` : ''}
                        </span>
                      </div>
                      <p className="font-bold text-slate-900">{r.title}</p>
                      <p className="text-[11px] text-slate-600">
                        {[
                          r.venue_or_agency,
                          r.role_label,
                          r.doi_or_ref ? `Ref: ${r.doi_or_ref}` : null,
                          r.grant_amount ? `₹${Number(r.grant_amount).toLocaleString('en-IN')}` : null,
                        ]
                          .filter(Boolean)
                          .join(' · ') || '—'}
                      </p>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <span
                        className={cn(
                          'rounded-full px-2.5 py-0.5 text-[10px] font-bold',
                          r.verification_status === 'VERIFIED'
                            ? 'bg-emerald-100 text-emerald-800'
                            : r.verification_status === 'REJECTED'
                              ? 'bg-rose-100 text-rose-800'
                              : 'bg-amber-100 text-amber-900'
                        )}
                      >
                        {r.verification_status}
                      </span>
                      {r.verification_status === 'PENDING' && (
                        <button
                          type="button"
                          onClick={() => {
                            if (window.confirm('Delete this pending R&D entry?')) {
                              deletePendingRndMutation.mutate(r.id)
                            }
                          }}
                          className="p-1 rounded text-slate-400 hover:bg-red-50 hover:text-red-600"
                          title="Delete pending entry"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                )
              })
            )}
          </div>
        </div>
      )}

      {/* TAB 3: MY LEAVE REQUESTS */}
      {tab === 'LEAVES' && (
        <div className="rounded-2xl border border-amber-200/80 bg-white overflow-hidden shadow-xs">
          <div className="px-4 py-3 bg-[#FFFBF2] border-b border-amber-200/70 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-extrabold text-[#1A1C4B]">Leave Applications &amp; Status</h2>
              <p className="text-[11px] text-slate-600">
                Active Leave Entries: <strong>{leaveSummary.entries}</strong> · Total Days:{' '}
                <strong>{leaveSummary.totalDays}</strong>
              </p>
            </div>
            <button
              type="button"
              onClick={() => {
                setErrorMsg(null)
                setLeaveFormOpen((v) => !v)
              }}
              className="inline-flex items-center gap-1.5 rounded-xl mt-mango-btn px-3.5 py-2 font-bold text-white"
            >
              <Plus className="h-3.5 w-3.5" /> Apply for Leave
            </button>
          </div>

          {leaveFormOpen && (
            <div className="p-4 bg-indigo-50/40 border-b border-indigo-200 space-y-3">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Leave Type *</label>
                  <select
                    value={leaveType}
                    onChange={(e) => setLeaveType(e.target.value as LeaveType)}
                    className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5"
                  >
                    {LEAVE_TYPES.map((lt) => (
                      <option key={lt.value} value={lt.value}>
                        {lt.label}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">From Date *</label>
                  <input
                    type="date"
                    value={leaveStart}
                    onChange={(e) => {
                      setLeaveStart(e.target.value)
                      if (e.target.value > leaveEnd) setLeaveEnd(e.target.value)
                    }}
                    className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">
                    To Date * {requestedDays > 0 ? `(${requestedDays} day${requestedDays === 1 ? '' : 's'})` : ''}
                  </label>
                  <input
                    type="date"
                    value={leaveEnd}
                    min={leaveStart}
                    onChange={(e) => setLeaveEnd(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5"
                  />
                </div>
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Reason / Alternate Class Arrangement</label>
                <input
                  value={leaveReason}
                  onChange={(e) => setLeaveReason(e.target.value)}
                  placeholder="Brief reason & alternate faculty arrangement if classes are scheduled..."
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5"
                />
              </div>
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setLeaveFormOpen(false)}
                  className="rounded-lg border border-slate-300 bg-white px-3 py-1.5"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={submitLeaveMutation.isPending || requestedDays <= 0}
                  onClick={() => submitLeaveMutation.mutate()}
                  className="rounded-lg bg-[#1A1C4B] px-4 py-1.5 font-bold text-white hover:bg-indigo-900 disabled:opacity-40"
                >
                  {submitLeaveMutation.isPending ? 'Submitting...' : 'Submit Leave Request'}
                </button>
              </div>
            </div>
          )}

          <div className="divide-y divide-slate-100">
            {loadingLeaves ? (
              <p className="p-6 text-center text-slate-500">Loading your leave history...</p>
            ) : leaveRows.length === 0 ? (
              <p className="p-8 text-center text-slate-500">
                No leave requests recorded yet. Click <strong>Apply for Leave</strong> above to submit directly to the
                Principal Office Inbox.
              </p>
            ) : (
              leaveRows.map((l) => {
                const days = computeLeaveDaysInclusive(l.start_date, l.end_date)
                return (
                  <div key={l.id} className="p-4 flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <p className="font-bold text-slate-900">
                        {l.start_date} → {l.end_date}{' '}
                        <span className="text-indigo-700">({days} day{days === 1 ? '' : 's'})</span> ·{' '}
                        <span className="text-amber-800">{l.leave_type}</span>
                      </p>
                      {l.reason && <p className="text-[11px] text-slate-600 mt-0.5">{l.reason}</p>}
                    </div>
                    <div className="flex items-center gap-2">
                      <span
                        className={cn(
                          'rounded-full px-2.5 py-0.5 text-[10px] font-bold',
                          l.status === 'APPROVED'
                            ? 'bg-emerald-100 text-emerald-800'
                            : l.status === 'CANCELLED'
                              ? 'bg-slate-100 text-slate-500'
                              : 'bg-amber-100 text-amber-900'
                        )}
                      >
                        {l.status === 'RECORDED' ? 'PENDING APPROVAL' : l.status}
                      </span>
                      {l.status === 'RECORDED' && (
                        <button
                          type="button"
                          disabled={withdrawLeaveMutation.isPending}
                          onClick={() => withdrawLeaveMutation.mutate(l.id)}
                          className="rounded-md border border-slate-300 bg-white px-2 py-1 text-[10px] font-semibold text-slate-600 hover:bg-rose-50 hover:text-rose-700"
                        >
                          Withdraw
                        </button>
                      )}
                    </div>
                  </div>
                )
              })
            )}
          </div>
        </div>
      )}
    </div>
  )
}
