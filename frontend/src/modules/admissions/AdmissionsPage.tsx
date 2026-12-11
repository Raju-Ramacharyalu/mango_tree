import { getDefaultAcademicYear } from '@/utils/academicYear'
import { useMemo, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  AlertTriangle,
  BellRing,
  Building2,
  Calculator,
  CheckCircle2,
  ClipboardList,
  Eye,
  Plus,
  QrCode,
  Receipt,
  Search,
  UserPlus,
  Users,
} from 'lucide-react'
import { supabase } from '@/services/supabase'
import { useAppStore } from '@/app/useAppStore'
import { resolveUserAccess } from '@/app/rbac'
import { cn } from '@/utils/cn'
import type {
  AdmissionApplicationRow,
  AdmissionFeeHead,
  AdmissionPaymentMode,
  AdmissionsGroupScope,
} from './types'
import { ADMISSION_STAGES, countVerifiedDocs, getStageStyle, summarizeAdmissionsPipeline } from './helpers'
import { KIOSK_LANE_META, type KioskVisitLane } from './kioskHelpers'
import { NewEnquiryModal, type CreateApplicationFormPayload } from './NewEnquiryModal'
import { ApplicationDetailDrawer } from './ApplicationDetailDrawer'
import { KioskStandeeModal } from './KioskStandeeModal'
import { CutoffBandsModal } from './CutoffBandsModal'

function extractErr(err: unknown, fallback: string): string {
  if (err instanceof Error && err.message) return err.message
  if (err && typeof err === 'object' && 'message' in err && typeof (err as { message?: unknown }).message === 'string') {
    return String((err as { message: string }).message)
  }
  return fallback
}

const COUNTER_OPTIONS = ['Counter 1', 'Counter 2', 'Counter 3', 'Counter 4', 'Counter 5', 'HOD Pod', 'Finance Desk']

export function AdmissionsPage() {
  const queryClient = useQueryClient()
  const {
    profile,
    session,
    context,
    activeInstitutionId,
    activeAcademicYear,
    platformRoles,
    memberships,
    previewTier,
  } = useAppStore()

  const activeMembership = memberships.find((m) => m.institution_id === activeInstitutionId)
  const access = resolveUserAccess({ platformRoles, activeMembership, context, previewTier })

  const [instFilter, setInstFilter] = useState<string>('ALL')
  const [stageFilter, setStageFilter] = useState<string>('ALL')
  const [searchQuery, setSearchQuery] = useState('')
  const [activeCounter, setActiveCounter] = useState('Counter 1')
  const [showNewModal, setShowNewModal] = useState(false)
  const [showStandeeModal, setShowStandeeModal] = useState(false)
  const [showCutoffsModal, setShowCutoffsModal] = useState(false)
  const [selectedAppId, setSelectedAppId] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [errorMsg, setErrorMsg] = useState<string | null>(null)

  const { data: scope, isLoading: loadingScope } = useQuery<AdmissionsGroupScope>({
    queryKey: ['admissions_group_scope', activeInstitutionId],
    enabled: context === 'INSTITUTION' && Boolean(activeInstitutionId),
    staleTime: 120_000,
    queryFn: async () => {
      const { data, error } = await supabase.rpc('get_admissions_group_scope', {
        p_institution_id: activeInstitutionId!,
      })
      if (error) throw error
      return data as AdmissionsGroupScope
    },
  })

  const instIdsKey = useMemo(() => (scope?.institutions ?? []).map((i) => i.id).join(','), [scope])

  const { data: applications = [], isLoading: loadingApps } = useQuery<AdmissionApplicationRow[]>({
    queryKey: ['admission_applications', activeInstitutionId, instIdsKey],
    enabled: Boolean(scope && scope.institutions.length > 0),
    refetchInterval: 15_000,
    queryFn: async () => {
      const ids = scope!.institutions.map((i) => i.id)
      const { data, error } = await supabase
        .from('admission_applications')
        .select('*')
        .in('target_institution_id', ids)
        .order('created_at', { ascending: false })
        .limit(500)
      if (error) throw error
      return (data ?? []) as AdmissionApplicationRow[]
    },
  })

  const createApplicationMutation = useMutation({
    mutationFn: async (payload: CreateApplicationFormPayload) => {
      const { data, error } = await supabase.rpc('create_admission_application_atomic', {
        p_organization_id: scope?.organization?.id ?? null,
        p_target_institution_id: payload.targetInstitutionId,
        p_academic_year: payload.academicYear,
        p_full_name: payload.fullName,
        p_phone: payload.phone,
        p_email: payload.email || null,
        p_dob: payload.dob || null,
        p_gender: payload.gender || null,
        p_parent_name: payload.parentName || null,
        p_parent_phone: payload.parentPhone || null,
        p_city: payload.city || null,
        p_source_channel: payload.sourceChannel,
        p_counselor_name: payload.counselorName || null,
        p_target_program_id: payload.targetProgramId || null,
        p_target_program_code: payload.targetProgramCode || null,
        p_entry_type: payload.entryType,
        p_admission_quota: payload.admissionQuota,
        p_qualifying_exam: payload.qualifyingExam || null,
        p_qualifying_percentage: payload.qualifyingPercentage ? Number(payload.qualifyingPercentage) : null,
        p_entrance_rank: payload.entranceRank || null,
        p_routed_to_role: payload.routedToRole,
        p_prospectus_fee_amount: Number(payload.prospectusFeeAmount) || 0,
        p_application_fee_amount: Number(payload.applicationFeeAmount) || 0,
        p_remarks: payload.remarks || null,
      })
      if (error) throw error
      const created = data as { id: string; application_no: string }

      const initialAmt = Number(payload.initialPaymentAmount) || 0
      if (initialAmt > 0) {
        const { error: recErr } = await supabase.rpc('record_admission_fee_receipt_atomic', {
          p_application_id: created.id,
          p_fee_head: payload.initialPaymentHead,
          p_amount: initialAmt,
          p_payment_mode: payload.initialPaymentMode,
          p_payment_reference: payload.initialPaymentRef || null,
          p_collected_by_name: profile?.full_name ?? payload.counselorName ?? null,
          p_remarks: 'Collected at intake',
        })
        if (recErr) throw recErr
      }
      return created
    },
    onSuccess: (created) => {
      setErrorMsg(null)
      setShowNewModal(false)
      setNotice(`Created application ${created.application_no}.`)
      setSelectedAppId(created.id)
      queryClient.invalidateQueries({ queryKey: ['admission_applications', activeInstitutionId] })
    },
    onError: (err) => setErrorMsg(extractErr(err, 'Failed to create admission application')),
  })

  const updateApplicationMutation = useMutation({
    mutationFn: async ({ id, patch }: { id: string; patch: Partial<AdmissionApplicationRow> }) => {
      const { error } = await supabase
        .from('admission_applications')
        .update({
          ...patch,
          updated_by: session?.user.id ?? null,
        })
        .eq('id', id)
      if (error) throw error
    },
    onSuccess: () => {
      setErrorMsg(null)
      queryClient.invalidateQueries({ queryKey: ['admission_applications', activeInstitutionId] })
    },
    onError: (err) => setErrorMsg(extractErr(err, 'Failed to update application')),
  })

  const recordReceiptMutation = useMutation({
    mutationFn: async (args: {
      applicationId: string
      feeHead: AdmissionFeeHead
      amount: number
      paymentMode: AdmissionPaymentMode
      paymentReference: string
      remarks: string
    }) => {
      const { data, error } = await supabase.rpc('record_admission_fee_receipt_atomic', {
        p_application_id: args.applicationId,
        p_fee_head: args.feeHead,
        p_amount: args.amount,
        p_payment_mode: args.paymentMode,
        p_payment_reference: args.paymentReference || null,
        p_collected_by_name: profile?.full_name ?? null,
        p_remarks: args.remarks || null,
      })
      if (error) throw error
      return data as { receipt_no: string; fee_paid_amount: number }
    },
    onSuccess: (res, vars) => {
      setErrorMsg(null)
      setNotice(`Recorded receipt ${res.receipt_no} (Total paid: ₹${Number(res.fee_paid_amount).toLocaleString('en-IN')}).`)
      queryClient.invalidateQueries({ queryKey: ['admission_applications', activeInstitutionId] })
      queryClient.invalidateQueries({ queryKey: ['admission_receipts', vars.applicationId] })
    },
    onError: (err) => setErrorMsg(extractErr(err, 'Failed to record receipt')),
  })

  const admitStudentMutation = useMutation({
    mutationFn: async (args: {
      applicationId: string
      programId: string
      periodId: string
      tempIdPrefix: string
    }) => {
      const { data, error } = await supabase.rpc('admit_applicant_to_student_atomic', {
        p_application_id: args.applicationId,
        p_program_id: args.programId,
        p_period_id: args.periodId || null,
        p_temp_id_prefix: args.tempIdPrefix,
      })
      if (error) throw error
      return data as { temp_id: string; application_no: string }
    },
    onSuccess: (res) => {
      setErrorMsg(null)
      setNotice(`Onboarded ${res.application_no} as live student with Temp ID ${res.temp_id}!`)
      queryClient.invalidateQueries({ queryKey: ['admission_applications', activeInstitutionId] })
      queryClient.invalidateQueries({ queryKey: ['front_office_students'] })
    },
    onError: (err) => setErrorMsg(extractErr(err, 'Failed to onboard student')),
  })

  const callNextTokenMutation = useMutation({
    mutationFn: async (laneChoice: 'AUTO' | KioskVisitLane) => {
      const targetId = instFilter !== 'ALL' ? instFilter : activeInstitutionId!
      const { data, error } = await supabase.rpc('call_next_kiosk_token_atomic', {
        p_institution_id: targetId,
        p_lane: laneChoice,
        p_counter: activeCounter,
      })
      if (error) throw error
      return data as { found: boolean; application_id?: string; queue_token?: string; full_name?: string; counter?: string }
    },
    onSuccess: (res) => {
      setErrorMsg(null)
      if (!res.found) {
        setNotice('No waiting kiosk tokens in the selected lane right now.')
        return
      }
      setNotice(`Called Token ${res.queue_token} (${res.full_name}) to ${res.counter}.`)
      if (res.application_id) setSelectedAppId(res.application_id)
      queryClient.invalidateQueries({ queryKey: ['admission_applications', activeInstitutionId] })
    },
    onError: (err) => setErrorMsg(extractErr(err, 'Failed to call next token')),
  })

  const tokenActionMutation = useMutation({
    mutationFn: async (args: { applicationId: string; action: 'CALL' | 'SERVE' | 'REQUEUE' | 'NO_SHOW' }) => {
      const { error } = await supabase.rpc('update_kiosk_token_status_atomic', {
        p_application_id: args.applicationId,
        p_action: args.action,
        p_counter: activeCounter,
      })
      if (error) throw error
    },
    onSuccess: (_res, vars) => {
      setErrorMsg(null)
      setNotice(`Token status updated (${vars.action}).`)
      queryClient.invalidateQueries({ queryKey: ['admission_applications', activeInstitutionId] })
    },
    onError: (err) => setErrorMsg(extractErr(err, 'Failed to update token status')),
  })

  const instById = useMemo(
    () => new Map((scope?.institutions ?? []).map((i) => [i.id, i])),
    [scope]
  )
  const progById = useMemo(
    () => new Map((scope?.programs ?? []).map((p) => [p.id, p])),
    [scope]
  )

  const kioskQueueStats = useMemo(() => {
    const waiting = applications.filter(
      (a) =>
        a.token_status === 'WAITING' &&
        (instFilter === 'ALL' || a.target_institution_id === instFilter)
    )
    const called = applications.filter(
      (a) =>
        a.token_status === 'CALLED' &&
        (instFilter === 'ALL' || a.target_institution_id === instFilter)
    )
    return {
      totalWaiting: waiting.length,
      greenWaiting: waiting.filter((a) => a.visit_lane === 'GREEN_ALLOTTED').length,
      blueWaiting: waiting.filter((a) => a.visit_lane === 'BLUE_EXPLORE').length,
      amberWaiting: waiting.filter((a) => a.visit_lane === 'AMBER_MANAGEMENT').length,
      calledCount: called.length,
    }
  }, [applications, instFilter])

  const filteredApps = useMemo(() => {
    const q = searchQuery.trim().toLowerCase()
    return applications.filter((a) => {
      if (instFilter !== 'ALL' && a.target_institution_id !== instFilter) return false
      if (stageFilter !== 'ALL' && a.stage !== stageFilter) return false
      if (q) {
        const inst = instById.get(a.target_institution_id)
        const hay = `${a.application_no} ${a.queue_token ?? ''} ${a.full_name} ${a.phone} ${a.target_program_code ?? ''} ${(a.preferred_branches ?? []).join(' ')} ${a.admission_quota} ${inst?.code ?? ''} ${a.admitted_temp_id ?? ''}`.toLowerCase()
        if (!hay.includes(q)) return false
      }
      return true
    })
  }, [applications, instFilter, stageFilter, searchQuery, instById])

  const stats = useMemo(() => summarizeAdmissionsPipeline(filteredApps), [filteredApps])
  const selectedApp = applications.find((a) => a.id === selectedAppId) ?? null

  if (!activeInstitutionId || context === 'PLATFORM') {
    return (
      <div className="rounded-lg border border-slate-200 bg-white p-8 text-center space-y-2">
        <UserPlus className="h-8 w-8 text-indigo-500 mx-auto" />
        <h1 className="text-lg font-semibold text-slate-900">Select an Institution Workspace</h1>
        <p className="text-sm text-slate-500">
          Switch to <strong>Institution</strong> mode to open the Group Admissions Desk.
        </p>
      </div>
    )
  }

  const { canCreateEnquiry, canCollectFee, canApproveSeat, canAdmitStudent } = access.admissionsCapabilities

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-slate-900">
            Group Student Admissions {scope?.organization ? `— ${scope.organization.name}` : ''}
          </h1>
          <p className="text-sm text-slate-500">
            Unified Enquiry, Zero-Wait QR Kiosk Queue, Prospectus &amp; Fee Desk across{' '}
            {(scope?.institutions ?? []).map((i) => i.code).join(' & ') || 'your group colleges'}.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {scope && (
            <>
            <button
              type="button"
              onClick={() => setShowStandeeModal(true)}
              className="inline-flex items-center gap-1.5 rounded-md border border-indigo-300 bg-indigo-50 px-3 py-2 text-xs font-semibold text-indigo-800 hover:bg-indigo-100"
            >
              <QrCode className="h-4 w-4" /> QR Kiosk &amp; Lobby TV
            </button>
            <button
              type="button"
              onClick={() => setShowCutoffsModal(true)}
              className="inline-flex items-center gap-1.5 rounded-md border border-indigo-300 bg-indigo-50 px-3 py-1.5 text-xs font-semibold text-indigo-800 hover:bg-indigo-100"
            >
              <Calculator className="h-3.5 w-3.5" /> Cutoff &amp; Fee Bands
            </button>
          </>
          )}
          {canCreateEnquiry && scope && (
            <button
              type="button"
              onClick={() => {
                setErrorMsg(null)
                setShowNewModal(true)
              }}
              className="inline-flex items-center gap-1.5 rounded-md bg-indigo-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-indigo-700"
            >
              <Plus className="h-4 w-4" /> New Enquiry / Application
            </button>
          )}
        </div>
      </div>

      {canCreateEnquiry && (
        <div className="rounded-xl border border-indigo-200 bg-indigo-50/50 p-3.5 flex flex-wrap items-center justify-between gap-3 text-xs">
          <div className="flex flex-wrap items-center gap-2.5">
            <span className="font-bold text-indigo-950 flex items-center gap-1.5">
              <BellRing className="h-4 w-4 text-indigo-600" /> Live QR Kiosk Queue:
            </span>
            <span className="rounded-full bg-emerald-100 text-emerald-900 border border-emerald-300 px-2.5 py-0.5 font-bold">
              Green (Allotted): {kioskQueueStats.greenWaiting}
            </span>
            <span className="rounded-full bg-sky-100 text-sky-900 border border-sky-300 px-2.5 py-0.5 font-bold">
              Blue (Explore): {kioskQueueStats.blueWaiting}
            </span>
            <span className="rounded-full bg-amber-100 text-amber-950 border border-amber-300 px-2.5 py-0.5 font-bold">
              Amber (Direct): {kioskQueueStats.amberWaiting}
            </span>
            {kioskQueueStats.calledCount > 0 && (
              <span className="rounded-full bg-indigo-600 text-white px-2.5 py-0.5 font-bold">
                At Counters Now: {kioskQueueStats.calledCount}
              </span>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <select
              value={activeCounter}
              onChange={(e) => setActiveCounter(e.target.value)}
              className="rounded-md border border-indigo-300 bg-white px-2.5 py-1.5 font-semibold text-slate-800"
            >
              {COUNTER_OPTIONS.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
            <button
              type="button"
              disabled={callNextTokenMutation.isPending || kioskQueueStats.totalWaiting === 0}
              onClick={() => callNextTokenMutation.mutate('AUTO')}
              className="inline-flex items-center gap-1.5 rounded-md bg-emerald-600 px-3 py-1.5 font-bold text-white hover:bg-emerald-700 disabled:opacity-40"
            >
              <BellRing className="h-3.5 w-3.5" />
              {callNextTokenMutation.isPending ? 'Calling...' : 'Call Next Token (Green Priority)'}
            </button>
          </div>
        </div>
      )}

      {scope && scope.institutions.length > 0 && (
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setInstFilter('ALL')}
            className={cn(
              'inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-semibold border transition',
              instFilter === 'ALL'
                ? 'bg-indigo-600 text-white border-indigo-600'
                : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
            )}
          >
            <Building2 className="h-3.5 w-3.5" />
            All Group Colleges ({applications.length})
          </button>
          {scope.institutions.map((inst) => {
            const count = applications.filter((a) => a.target_institution_id === inst.id).length
            return (
              <button
                key={inst.id}
                type="button"
                onClick={() => setInstFilter(inst.id)}
                className={cn(
                  'inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-semibold border transition',
                  instFilter === inst.id
                    ? 'bg-indigo-600 text-white border-indigo-600'
                    : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
                )}
              >
                <span>{inst.code}</span>
                {inst.university_affiliation && (
                  <span className="opacity-75 text-[10px]">({inst.university_affiliation})</span>
                )}
                <span className="rounded-full bg-black/10 px-1.5 py-0.2 text-[10px]">{count}</span>
              </button>
            )
          })}
        </div>
      )}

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

      <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
        <div className="rounded-lg border border-slate-200 bg-white p-3.5">
          <div className="flex items-center justify-between text-xs text-slate-500">
            <span>Total Funnel</span>
            <Users className="h-4 w-4 text-indigo-500" />
          </div>
          <p className="mt-1.5 text-2xl font-bold text-slate-900">{stats.total}</p>
          <p className="text-[11px] text-slate-500">{stats.enquiries} fresh enquiries</p>
        </div>
        <div className="rounded-lg border border-slate-200 bg-white p-3.5">
          <div className="flex items-center justify-between text-xs text-slate-500">
            <span>Active Pipeline</span>
            <ClipboardList className="h-4 w-4 text-blue-500" />
          </div>
          <p className="mt-1.5 text-2xl font-bold text-slate-900">{stats.inProgress}</p>
          <p className="text-[11px] text-slate-500">Prospectus → Seat Approved</p>
        </div>
        <div className="rounded-lg border border-amber-200 bg-amber-50/40 p-3.5">
          <div className="flex items-center justify-between text-xs text-amber-800">
            <span>Awaiting Approval</span>
            <AlertTriangle className="h-4 w-4 text-amber-600" />
          </div>
          <p className="mt-1.5 text-2xl font-bold text-amber-950">{stats.pendingApproval}</p>
          <p className="text-[11px] text-amber-700">Routed to Head / Principal</p>
        </div>
        <div className="rounded-lg border border-emerald-200 bg-emerald-50/40 p-3.5">
          <div className="flex items-center justify-between text-xs text-emerald-800">
            <span>Admitted &amp; Live</span>
            <UserPlus className="h-4 w-4 text-emerald-600" />
          </div>
          <p className="mt-1.5 text-2xl font-bold text-emerald-900">{stats.admitted}</p>
          <p className="text-[11px] text-emerald-700">Onboarded with Temp ID</p>
        </div>
        <div className="rounded-lg border border-slate-200 bg-white p-3.5 col-span-2 lg:col-span-1">
          <div className="flex items-center justify-between text-xs text-slate-500">
            <span>Fees Collected</span>
            <Receipt className="h-4 w-4 text-emerald-600" />
          </div>
          <p className="mt-1.5 text-2xl font-bold text-slate-900">
            ₹{stats.totalCollected.toLocaleString('en-IN')}
          </p>
          <p className="text-[11px] text-slate-500">Prospectus, App &amp; Seat</p>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2 rounded-lg border border-slate-200 bg-white p-3">
        <div className="relative flex-1 min-w-[220px]">
          <Search className="h-4 w-4 text-slate-400 absolute left-2.5 top-2" />
          <input
            type="text"
            placeholder="Search by Token (G-001), Application No, name, mobile, college, branch, or Temp ID..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="w-full rounded-md border border-slate-300 pl-8 pr-3 py-1.5 text-xs"
          />
        </div>
        <select
          value={stageFilter}
          onChange={(e) => setStageFilter(e.target.value)}
          className="rounded-md border border-slate-300 px-2.5 py-1.5 text-xs"
        >
          <option value="ALL">All Stages</option>
          {ADMISSION_STAGES.map((s) => (
            <option key={s.id} value={s.id}>
              {s.label}
            </option>
          ))}
        </select>
      </div>

      <div className="rounded-lg border border-slate-200 bg-white overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
              <tr>
                <th className="px-4 py-2.5">Token / Applicant</th>
                <th className="px-4 py-2.5">Target College &amp; Branches</th>
                <th className="px-4 py-2.5">Quota / Round</th>
                <th className="px-4 py-2.5 text-center">Docs</th>
                <th className="px-4 py-2.5">Fees Paid</th>
                <th className="px-4 py-2.5">Stage</th>
                <th className="px-4 py-2.5 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {loadingScope || loadingApps ? (
                <tr>
                  <td colSpan={7} className="px-4 py-8 text-center text-slate-500">
                    Loading group admissions queue...
                  </td>
                </tr>
              ) : filteredApps.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-4 py-8 text-center text-slate-500">
                    No student enquiries or applications recorded yet. Click <strong>New Enquiry / Application</strong>{' '}
                    or launch the <strong>QR Kiosk</strong> above.
                  </td>
                </tr>
              ) : (
                filteredApps.map((app) => {
                  const inst = instById.get(app.target_institution_id)
                  const prog = app.target_program_id ? progById.get(app.target_program_id) : null
                  const stageMeta = getStageStyle(app.stage)
                  const docs = countVerifiedDocs(app.documents_checklist)
                  const laneMeta = app.visit_lane ? KIOSK_LANE_META[app.visit_lane] : null
                  return (
                    <tr key={app.id} className={cn('hover:bg-slate-50', app.token_status === 'CALLED' && 'bg-emerald-50/40')}>
                      <td className="px-4 py-3">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          {app.queue_token && (
                            <span
                              className={cn(
                                'font-mono font-black px-2 py-0.5 rounded text-[11px]',
                                laneMeta?.badgeCls ?? 'bg-indigo-100 text-indigo-900'
                              )}
                            >
                              {app.queue_token}
                            </span>
                          )}
                          <span className="font-mono font-bold text-indigo-900">{app.application_no}</span>
                        </div>
                        <p className="font-semibold text-slate-900 mt-0.5">{app.full_name}</p>
                        <p className="text-[11px] text-slate-500">
                          {app.phone} · {app.source_channel}
                          {app.token_status && (
                            <span className="ml-1 font-bold text-slate-700">
                              · {app.token_status}
                              {app.assigned_counter ? ` (${app.assigned_counter})` : ''}
                            </span>
                          )}
                        </p>
                      </td>
                      <td className="px-4 py-3">
                        <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-bold text-slate-800">
                          {inst?.code ?? 'College'}
                        </span>
                        <span className="ml-1.5 font-semibold text-slate-800">
                          {prog?.code ?? app.target_program_code ?? 'Undecided'}
                        </span>
                        {app.preferred_branches && app.preferred_branches.length > 1 && (
                          <p className="text-[10px] text-indigo-700 font-medium mt-0.5">
                            Choices: {app.preferred_branches.join(' › ')}
                          </p>
                        )}
                      </td>
                      <td className="px-4 py-3">
                        <p className="font-semibold text-slate-800">
                          {app.admission_quota}
                          {app.entrance_rank ? ` · Rank ${app.entrance_rank}` : ''}
                        </p>
                        <p className="text-[10px] text-slate-500">
                          {(app.counselling_round ?? app.entry_type).replace(/_/g, ' ')} · {app.approval_status}
                        </p>
                      </td>
                      <td className="px-4 py-3 text-center font-mono font-semibold text-slate-700">
                        {docs.verified}/{docs.total}
                      </td>
                      <td className="px-4 py-3">
                        <p className="font-semibold text-slate-900">
                          ₹{Number(app.fee_paid_amount || 0).toLocaleString('en-IN')}
                        </p>
                        <p className="text-[10px] text-slate-500">{app.fee_payment_status}</p>
                      </td>
                      <td className="px-4 py-3">
                        <span className={cn('inline-block rounded-full px-2 py-0.5 text-[10px] font-bold', stageMeta.cls)}>
                          {stageMeta.label}
                        </span>
                        {app.admitted_temp_id && (
                          <p className="font-mono text-[10px] font-bold text-emerald-700 mt-0.5">
                            {app.admitted_temp_id}
                          </p>
                        )}
                      </td>
                      <td className="px-4 py-3 text-right space-x-1 whitespace-nowrap">
                        {canCreateEnquiry && app.token_status === 'WAITING' && (
                          <button
                            type="button"
                            disabled={tokenActionMutation.isPending}
                            onClick={() => tokenActionMutation.mutate({ applicationId: app.id, action: 'CALL' })}
                            className="inline-flex items-center gap-1 rounded bg-emerald-600 px-2 py-1.5 text-[11px] font-bold text-white hover:bg-emerald-700"
                          >
                            Call
                          </button>
                        )}
                        {canCreateEnquiry && app.token_status === 'CALLED' && (
                          <button
                            type="button"
                            disabled={tokenActionMutation.isPending}
                            onClick={() => tokenActionMutation.mutate({ applicationId: app.id, action: 'SERVE' })}
                            className="inline-flex items-center gap-1 rounded bg-slate-800 px-2 py-1.5 text-[11px] font-bold text-white hover:bg-slate-900"
                          >
                            Done
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => setSelectedAppId(app.id)}
                          className="inline-flex items-center gap-1 rounded bg-indigo-50 px-2.5 py-1.5 text-[11px] font-semibold text-indigo-700 hover:bg-indigo-100"
                        >
                          <Eye className="h-3.5 w-3.5" /> Manage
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

      {showNewModal && scope && (
        <NewEnquiryModal
          scope={scope}
          defaultInstitutionId={instFilter !== 'ALL' ? instFilter : activeInstitutionId}
          defaultAcademicYear={activeAcademicYear}
          defaultCounselorName={profile?.full_name ?? ''}
          isSubmitting={createApplicationMutation.isPending}
          errorMsg={errorMsg}
          onClose={() => setShowNewModal(false)}
          onSubmit={(payload) => createApplicationMutation.mutate(payload)}
        />
      )}

      {showCutoffsModal && activeInstitutionId && (
        <CutoffBandsModal
          institutionId={activeInstitutionId}
          institutionName={scope?.institutions.find((i) => i.id === activeInstitutionId)?.name ?? 'Institution'}
          academicYear={activeAcademicYear || getDefaultAcademicYear()}
          canManage={access.canAccessRoute('/admissions')}
          onClose={() => setShowCutoffsModal(false)}
        />
      )}

      {showStandeeModal && scope && (
        <KioskStandeeModal
          scope={scope}
          activeInstitutionId={instFilter !== 'ALL' ? instFilter : activeInstitutionId}
          onClose={() => setShowStandeeModal(false)}
        />
      )}

      {selectedApp && scope && (
        <ApplicationDetailDrawer
          application={selectedApp}
          scope={scope}
          canEdit={canCreateEnquiry}
          canCollectFee={canCollectFee}
          canApproveSeat={canApproveSeat}
          canAdmitStudent={canAdmitStudent}
          isMutating={
            updateApplicationMutation.isPending ||
            recordReceiptMutation.isPending ||
            admitStudentMutation.isPending
          }
          onClose={() => setSelectedAppId(null)}
          onUpdateApplication={(patch) => updateApplicationMutation.mutate({ id: selectedApp.id, patch })}
          onRecordReceipt={(payload) =>
            recordReceiptMutation.mutate({ applicationId: selectedApp.id, ...payload })
          }
          onAdmitStudent={(payload) =>
            admitStudentMutation.mutate({ applicationId: selectedApp.id, ...payload })
          }
        />
      )}
    </div>
  )
}
