import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  AlertTriangle,
  ArrowRight,
  Award,
  Briefcase,
  Building2,
  CalendarClock,
  Check,
  CheckCircle2,
  ClipboardCheck,
  Download,
  FileText,
  Inbox,
  Mail,
  PenLine,
  Plus,
  Printer,
  Search,
  Send,
  X,
} from 'lucide-react'
import { supabase } from '@/services/supabase'
import { useAppStore } from '@/app/useAppStore'
import { resolveUserAccess } from '@/app/rbac'
import {
  escapeHtml,
  fetchInstitutionBranding,
  openBrandedPrintWindow,
  renderBrandedHeaderHtml,
  signPrivateAssets,
} from '@/modules/exams/printBranding'
import { cn } from '@/utils/cn'
import {
  AUDIENCE_LABELS,
  CIRCULAR_DOC_LABELS,
  buildNextTapalRegisterNo,
  buildTapalCsv,
  classifyTapalDueStatus,
  computeTotalPendingApprovals,
  type CircularAudience,
  type CircularDocType,
  type CircularPriority,
  type PrincipalBriefMetrics,
  type PrincipalCircularRow,
  type PrincipalTapalRow,
  type TapalEntryType,
  type TapalPriority,
  type TapalStatus,
} from './principalDeskHelpers'

type PrincipalTab = 'BRIEF' | 'APPROVALS' | 'CIRCULARS' | 'TAPAL'

interface PrincipalBriefPayload {
  metrics: PrincipalBriefMetrics
  on_leave_today: Array<{
    id: string
    employee_code: string
    full_name: string
    designation: string
    department: string
    start_date: string
    end_date: string
    leave_type: string
    status: string
  }>
  pending_leaves: Array<{
    id: string
    employee_code: string
    full_name: string
    designation: string
    department: string
    start_date: string
    end_date: string
    leave_type: string
    reason: string | null
    status: string
  }>
  pending_rnd: Array<{
    id: string
    employee_code: string
    full_name: string
    department: string
    record_type: string
    title: string
    venue_or_agency: string | null
    indexing_or_level: string | null
    event_date: string | null
    grant_amount: number | null
  }>
  pending_vacancies: Array<{
    id: string
    academic_year: string
    unit_code: string
    unit_name: string
    designation: string
    specialization: string
    positions_count: number
    justification: string | null
    status: string
  }>
  pending_hr_round: Array<{
    id: string
    candidate_code: string
    full_name: string
    designation_applied: string
    staff_category: string
    unit_code: string
    qualification: string | null
    experience_years: number
    expected_ctc: number | null
    demo_score: number | null
    interview_score: number | null
    hod_remarks: string | null
  }>
  pending_indents: Array<{
    id: string
    indent_number: string
    department_name: string
    requester_name: string
    purpose: string
    estimated_total: number
    status: string
    created_at: string
  }>
}

const SOURCE_BODIES = ['VTU', 'AICTE', 'NAAC', 'NBA', 'DTE / Govt', 'Trust / Management', 'Industry / MoU', 'Other']

export function PrincipalDeskPage() {
  const queryClient = useQueryClient()
  const {
    context,
    activeInstitutionId,
    activeAcademicYear,
    platformRoles,
    memberships,
    previewTier,
    session,
  } = useAppStore()

  const activeMembership = memberships.find((m) => m.institution_id === activeInstitutionId)
  const access = resolveUserAccess({ platformRoles, activeMembership, context, previewTier })
  const instRoles = (activeMembership?.roles ?? []).map((r) => r.toUpperCase())
  const canManageDesk =
    access.isFullAdmin ||
    access.isPrincipalOrExecutive ||
    instRoles.includes('ACADEMIC_ADMIN')

  const [activeTab, setActiveTab] = useState<PrincipalTab>('BRIEF')
  const [notice, setNotice] = useState<string | null>(null)
  const [errorMsg, setErrorMsg] = useState<string | null>(null)

  // Circular composer state
  const [circOpen, setCircOpen] = useState(false)
  const [circType, setCircType] = useState<CircularDocType>('CIRCULAR')
  const [circDate, setCircDate] = useState(() => new Date().toISOString().slice(0, 10))
  const [circAudience, setCircAudience] = useState<CircularAudience>('ALL')
  const [circPriority, setCircPriority] = useState<CircularPriority>('NORMAL')
  const [circSubject, setCircSubject] = useState('')
  const [circBody, setCircBody] = useState('')
  const [circCopyTo, setCircCopyTo] = useState('1. All HODs & Deans\n2. Controller of Examinations\n3. Office File / Notice Board')
  const [circSignatory, setCircSignatory] = useState('Principal')
  const [circIncludeSig, setCircIncludeSig] = useState(true)
  const [circSearch, setCircSearch] = useState('')

  // Tapal composer & filter state
  const [tapalOpen, setTapalOpen] = useState(false)
  const [tapalType, setTapalType] = useState<TapalEntryType>('INWARD')
  const [tapalDate, setTapalDate] = useState(() => new Date().toISOString().slice(0, 10))
  const [tapalBody, setTapalBody] = useState('VTU')
  const [tapalCounterparty, setTapalCounterparty] = useState('')
  const [tapalLetterRef, setTapalLetterRef] = useState('')
  const [tapalSubject, setTapalSubject] = useState('')
  const [tapalOwner, setTapalOwner] = useState('')
  const [tapalDue, setTapalDue] = useState('')
  const [tapalPriority, setTapalPriority] = useState<TapalPriority>('NORMAL')
  const [tapalNotes, setTapalNotes] = useState('')
  const [tapalFilter, setTapalFilter] = useState<'ALL' | TapalEntryType>('ALL')
  const [tapalStatusFilter, setTapalStatusFilter] = useState<'OPEN_ALL' | 'ALL' | 'CLOSED'>('OPEN_ALL')
  const [tapalSearch, setTapalSearch] = useState('')

  const {
    data: brief,
    isLoading: loadingBrief,
    error: briefError,
  } = useQuery<PrincipalBriefPayload>({
    queryKey: ['principal_office_brief', activeInstitutionId],
    enabled: Boolean(activeInstitutionId && context === 'INSTITUTION'),
    queryFn: async () => {
      const { data, error } = await supabase.rpc('get_principal_office_brief', {
        p_institution_id: activeInstitutionId!,
      })
      if (error) throw error
      return data as PrincipalBriefPayload
    },
  })

  const { data: circulars = [], isLoading: loadingCirculars } = useQuery<PrincipalCircularRow[]>({
    queryKey: ['principal_circulars', activeInstitutionId],
    enabled: Boolean(activeInstitutionId && context === 'INSTITUTION'),
    queryFn: async () => {
      const { data, error } = await supabase
        .from('principal_circulars')
        .select('*')
        .eq('institution_id', activeInstitutionId!)
        .order('issue_date', { ascending: false })
        .order('created_at', { ascending: false })
        .limit(150)
      if (error) throw error
      return (data ?? []) as PrincipalCircularRow[]
    },
  })

  const { data: tapalRows = [], isLoading: loadingTapal } = useQuery<PrincipalTapalRow[]>({
    queryKey: ['principal_correspondence_register', activeInstitutionId],
    enabled: Boolean(activeInstitutionId && context === 'INSTITUTION'),
    queryFn: async () => {
      const { data, error } = await supabase
        .from('principal_correspondence_register')
        .select('*')
        .eq('institution_id', activeInstitutionId!)
        .order('entry_date', { ascending: false })
        .order('created_at', { ascending: false })
        .limit(200)
      if (error) throw error
      return (data ?? []) as PrincipalTapalRow[]
    },
  })

  const refreshBrief = () => {
    queryClient.invalidateQueries({ queryKey: ['principal_office_brief', activeInstitutionId] })
  }

  // Unified Approval Mutations
  const leaveActionMutation = useMutation({
    mutationFn: async ({ id, status }: { id: string; status: 'APPROVED' | 'CANCELLED' }) => {
      const { error } = await supabase
        .from('faculty_leave_logs')
        .update({ status })
        .eq('id', id)
        .eq('institution_id', activeInstitutionId!)
      if (error) throw error
    },
    onSuccess: (_, vars) => {
      setErrorMsg(null)
      setNotice(`Leave request marked ${vars.status}.`)
      refreshBrief()
    },
    onError: (e) => setErrorMsg(e instanceof Error ? e.message : 'Leave update failed'),
  })

  const rndActionMutation = useMutation({
    mutationFn: async ({ id, status }: { id: string; status: 'VERIFIED' | 'REJECTED' }) => {
      const { error } = await supabase
        .from('faculty_research_records')
        .update({
          verification_status: status,
          verified_by: session?.user.id ?? null,
          verified_at: new Date().toISOString(),
        })
        .eq('id', id)
        .eq('institution_id', activeInstitutionId!)
      if (error) throw error
    },
    onSuccess: (_, vars) => {
      setErrorMsg(null)
      setNotice(`R&D / FDP entry marked ${vars.status}.`)
      refreshBrief()
    },
    onError: (e) => setErrorMsg(e instanceof Error ? e.message : 'R&D verification failed'),
  })

  const vacancyActionMutation = useMutation({
    mutationFn: async ({ id, status }: { id: string; status: 'PRINCIPAL_APPROVED' | 'REJECTED' }) => {
      const { error } = await supabase
        .from('cadre_vacancy_requisitions')
        .update({
          status,
          approved_by: session?.user.id ?? null,
          approved_at: new Date().toISOString(),
        })
        .eq('id', id)
        .eq('institution_id', activeInstitutionId!)
      if (error) throw error
    },
    onSuccess: (_, vars) => {
      setErrorMsg(null)
      setNotice(`Cadre vacancy requisition marked ${vars.status.replace('_', ' ')}.`)
      refreshBrief()
    },
    onError: (e) => setErrorMsg(e instanceof Error ? e.message : 'Vacancy decision failed'),
  })

  const hrCandidateMutation = useMutation({
    mutationFn: async ({ id, stage }: { id: string; stage: 'OFFER_ISSUED' | 'ON_HOLD' | 'REJECTED' }) => {
      const { error } = await supabase
        .from('hr_candidates')
        .update({
          stage,
          updated_by: session?.user.id ?? null,
          updated_at: new Date().toISOString(),
        })
        .eq('id', id)
        .eq('target_institution_id', activeInstitutionId!)
      if (error) throw error
    },
    onSuccess: (_, vars) => {
      setErrorMsg(null)
      setNotice(`Candidate moved to ${vars.stage.replace('_', ' ')}.`)
      refreshBrief()
    },
    onError: (e) => setErrorMsg(e instanceof Error ? e.message : 'Candidate update failed'),
  })

  const indentActionMutation = useMutation({
    mutationFn: async ({ id, status }: { id: string; status: 'APPROVED' | 'REJECTED' }) => {
      const { error } = await supabase
        .from('operational_indents')
        .update({ status })
        .eq('id', id)
        .eq('institution_id', activeInstitutionId!)
      if (error) throw error
    },
    onSuccess: (_, vars) => {
      setErrorMsg(null)
      setNotice(`Operational indent marked ${vars.status}.`)
      refreshBrief()
    },
    onError: (e) => setErrorMsg(e instanceof Error ? e.message : 'Indent update failed'),
  })

  // Create Circular
  const createCircularMutation = useMutation({
    mutationFn: async () => {
      if (!circSubject.trim() || !circBody.trim()) {
        throw new Error('Subject and circular body are required.')
      }
      const { data, error } = await supabase.rpc('create_principal_circular_atomic', {
        p_institution_id: activeInstitutionId!,
        p_doc_type: circType,
        p_academic_year: activeAcademicYear || '2026-27',
        p_issue_date: circDate,
        p_subject: circSubject.trim(),
        p_body_text: circBody.trim(),
        p_target_audience: circAudience,
        p_priority: circPriority,
        p_status: 'PUBLISHED',
        p_copy_to_list: circCopyTo.trim() || null,
        p_signatory_label: circSignatory.trim() || 'Principal',
        p_include_signature: circIncludeSig,
      })
      if (error) throw error
      return data as { id: string; ref_number: string }
    },
    onSuccess: (res) => {
      setErrorMsg(null)
      setNotice(`Published ${res.ref_number}. Ready to print on official letterhead.`)
      setCircOpen(false)
      setCircSubject('')
      setCircBody('')
      queryClient.invalidateQueries({ queryKey: ['principal_circulars', activeInstitutionId] })
      refreshBrief()
    },
    onError: (e) => setErrorMsg(e instanceof Error ? e.message : 'Failed to issue circular'),
  })

  // Create Tapal entry
  const createTapalMutation = useMutation({
    mutationFn: async () => {
      if (!tapalCounterparty.trim() || !tapalSubject.trim()) {
        throw new Error('Sender/Recipient and Subject are required.')
      }
      const yr = (tapalDate || new Date().toISOString().slice(0, 10)).slice(2, 4)
      const regNo = buildNextTapalRegisterNo(
        tapalType,
        tapalRows.map((r) => r.register_number),
        yr
      )
      const { error } = await supabase.from('principal_correspondence_register').insert({
        institution_id: activeInstitutionId!,
        entry_type: tapalType,
        register_number: regNo,
        entry_date: tapalDate,
        source_body: tapalBody,
        counterparty_name: tapalCounterparty.trim(),
        letter_ref_no: tapalLetterRef.trim() || null,
        subject: tapalSubject.trim(),
        assigned_to_label: tapalOwner.trim() || null,
        due_date: tapalDue || null,
        priority: tapalPriority,
        status: 'OPEN',
        action_notes: tapalNotes.trim() || null,
        created_by: session?.user.id ?? null,
        updated_by: session?.user.id ?? null,
      })
      if (error) throw error
      return regNo
    },
    onSuccess: (regNo) => {
      setErrorMsg(null)
      setNotice(`Logged correspondence entry ${regNo}.`)
      setTapalOpen(false)
      setTapalCounterparty('')
      setTapalLetterRef('')
      setTapalSubject('')
      setTapalOwner('')
      setTapalDue('')
      setTapalNotes('')
      queryClient.invalidateQueries({ queryKey: ['principal_correspondence_register', activeInstitutionId] })
      refreshBrief()
    },
    onError: (e) => setErrorMsg(e instanceof Error ? e.message : 'Failed to log correspondence'),
  })

  const updateTapalStatusMutation = useMutation({
    mutationFn: async ({ id, status }: { id: string; status: TapalStatus }) => {
      const { error } = await supabase
        .from('principal_correspondence_register')
        .update({
          status,
          closed_at: status === 'CLOSED' ? new Date().toISOString() : null,
          updated_by: session?.user.id ?? null,
          updated_at: new Date().toISOString(),
        })
        .eq('id', id)
        .eq('institution_id', activeInstitutionId!)
      if (error) throw error
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['principal_correspondence_register', activeInstitutionId] })
      refreshBrief()
    },
  })

  const handlePrintCircular = async (c: PrincipalCircularRow) => {
    if (!activeInstitutionId) return
    const branding = await fetchInstitutionBranding(
      activeInstitutionId,
      activeMembership?.institution.name ?? 'Institution'
    )
    let sigUrl: string | null = null
    if (c.include_signature && branding.principal_signature_path) {
      const map = await signPrivateAssets([branding.principal_signature_path], 300)
      sigUrl = map.get(branding.principal_signature_path) ?? null
    }

    const bodyParagraphs = c.body_text
      .split(/\n{2,}/)
      .map((para) => `<p style="margin:0 0 10px;line-height:1.65;text-align:justify">${escapeHtml(para).replace(/\n/g, '<br/>')}</p>`)
      .join('')

    const copyToHtml = c.copy_to_list
      ? `<div style="margin-top:26px;font-size:10.5px;color:#334155">
           <div style="font-weight:700;margin-bottom:4px">Copy to:</div>
           <div style="white-space:pre-line;line-height:1.5">${escapeHtml(c.copy_to_list)}</div>
         </div>`
      : ''

    openBrandedPrintWindow({
      title: c.ref_number.replace(/[^A-Za-z0-9_-]+/g, '_'),
      landscape: false,
      branding,
      bodyHtml: `
        ${renderBrandedHeaderHtml(branding, CIRCULAR_DOC_LABELS[c.doc_type].toUpperCase())}
        <div style="display:flex;justify-content:space-between;font-size:11px;font-weight:700;margin:14px 0 16px;color:#1e293b">
          <span>Ref: ${escapeHtml(c.ref_number)}</span>
          <span>Date: ${escapeHtml(c.issue_date)}</span>
        </div>
        <div style="margin-bottom:14px;font-size:12px">
          <strong>Sub:</strong> <span style="text-decoration:underline;font-weight:700">${escapeHtml(c.subject)}</span>
        </div>
        <div style="margin-bottom:8px;font-size:10.5px;color:#475569">
          <strong>To:</strong> ${escapeHtml(AUDIENCE_LABELS[c.target_audience])}
        </div>
        <div style="margin-top:14px;font-size:11.5px;color:#0f172a">
          ${bodyParagraphs}
        </div>
        <div style="margin-top:36px;display:flex;justify-content:flex-end">
          <div style="text-align:center;min-width:160px">
            <div style="height:48px;display:flex;align-items:flex-end;justify-content:center;margin-bottom:4px">
              ${sigUrl ? `<img src="${escapeHtml(sigUrl)}" style="max-height:44px;max-width:140px;object-fit:contain" alt="" />` : ''}
            </div>
            <div style="border-top:1px solid #334155;padding-top:4px;font-size:11px;font-weight:800">${escapeHtml(c.signatory_label || 'Principal')}</div>
            <div style="font-size:9.5px;color:#475569">${escapeHtml(branding.short_name || branding.name)}</div>
          </div>
        </div>
        ${copyToHtml}
      `,
    })
  }

  const todayIso = new Date().toISOString().slice(0, 10)
  const metrics = brief?.metrics
  const totalApprovals = computeTotalPendingApprovals(metrics)

  const filteredCirculars = useMemo(() => {
    const q = circSearch.trim().toLowerCase()
    if (!q) return circulars
    return circulars.filter(
      (c) =>
        c.ref_number.toLowerCase().includes(q) ||
        c.subject.toLowerCase().includes(q) ||
        c.body_text.toLowerCase().includes(q)
    )
  }, [circulars, circSearch])

  const filteredTapal = useMemo(() => {
    const q = tapalSearch.trim().toLowerCase()
    return tapalRows.filter((r) => {
      if (tapalFilter !== 'ALL' && r.entry_type !== tapalFilter) return false
      if (tapalStatusFilter === 'OPEN_ALL' && r.status === 'CLOSED') return false
      if (tapalStatusFilter === 'CLOSED' && r.status !== 'CLOSED') return false
      if (q) {
        const hay = `${r.register_number} ${r.source_body} ${r.counterparty_name} ${r.subject} ${r.letter_ref_no ?? ''} ${r.assigned_to_label ?? ''}`.toLowerCase()
        if (!hay.includes(q)) return false
      }
      return true
    })
  }, [tapalRows, tapalFilter, tapalStatusFilter, tapalSearch])

  const exportTapalCsv = () => {
    if (filteredTapal.length === 0) return
    const csv = buildTapalCsv(filteredTapal)
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `Principal_Tapal_Register_${todayIso}.csv`
    a.click()
    URL.revokeObjectURL(url)
  }

  if (!activeInstitutionId || context === 'PLATFORM') {
    return (
      <div className="rounded-lg border border-slate-200 bg-white p-8 text-center space-y-2">
        <Building2 className="h-8 w-8 text-indigo-500 mx-auto" />
        <h1 className="text-lg font-semibold text-slate-900">Select an Institution Workspace</h1>
        <p className="text-sm text-slate-500">
          Switch to <strong>Institution</strong> mode to open the Principal Office Desk.
        </p>
      </div>
    )
  }

  const tabs: Array<{ id: PrincipalTab; label: string; badge?: number; icon: typeof Award }> = [
    { id: 'BRIEF', label: 'Morning Executive Brief', icon: Award },
    { id: 'APPROVALS', label: 'Unified Approvals Inbox', badge: totalApprovals, icon: ClipboardCheck },
    { id: 'CIRCULARS', label: 'Circulars & Office Orders', badge: circulars.length, icon: FileText },
    { id: 'TAPAL', label: 'Correspondence (Tapal)', badge: metrics?.open_tapal_count ?? 0, icon: Inbox },
  ]

  return (
    <div className="space-y-5">
      {/* Header Banner */}
      <div className="rounded-2xl mt-indigo-hero text-white p-5 shadow-md flex flex-wrap items-center justify-between gap-4">
        <div>
          <p className="text-[11px] font-bold uppercase tracking-widest text-amber-300">
            Executive Command · {activeMembership?.institution.name ?? 'Institution'}
          </p>
          <h1 className="text-xl font-extrabold text-white mt-0.5">Principal Office Desk</h1>
          <p className="text-xs text-indigo-100/85 mt-0.5">
            Daily campus brief, unified sign-offs, digitally signed circulars/office orders, and regulatory Tapal register.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <Link
            to="/analytics"
            className="inline-flex items-center gap-1 rounded-lg bg-white/15 hover:bg-white/25 border border-white/20 px-3 py-1.5 font-semibold text-white transition"
          >
            360° Profiles <ArrowRight className="h-3.5 w-3.5" />
          </Link>
          <Link
            to="/exams"
            className="inline-flex items-center gap-1 rounded-lg bg-white/15 hover:bg-white/25 border border-white/20 px-3 py-1.5 font-semibold text-white transition"
          >
            COE Exams <ArrowRight className="h-3.5 w-3.5" />
          </Link>
        </div>
      </div>

      {notice && (
        <div className="flex items-center justify-between gap-2 rounded-lg bg-emerald-50 border border-emerald-200 px-3.5 py-2 text-xs text-emerald-800">
          <span className="inline-flex items-center gap-1.5">
            <CheckCircle2 className="h-4 w-4 text-emerald-600 shrink-0" /> {notice}
          </span>
          <button type="button" onClick={() => setNotice(null)}>
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}
      {(errorMsg || briefError) && (
        <div className="flex items-center gap-2 rounded-lg bg-red-50 border border-red-200 px-3.5 py-2 text-xs text-red-700">
          <AlertTriangle className="h-4 w-4 shrink-0" /> {errorMsg || (briefError as Error)?.message}
        </div>
      )}

      {/* Navigation Tabs */}
      <div className="border-b border-slate-200 flex gap-6 text-sm overflow-x-auto">
        {tabs.map(({ id, label, badge, icon: Icon }) => (
          <button
            key={id}
            type="button"
            onClick={() => setActiveTab(id)}
            className={cn(
              'pb-2.5 font-medium border-b-2 transition whitespace-nowrap inline-flex items-center gap-1.5',
              activeTab === id
                ? 'border-indigo-600 text-indigo-700'
                : 'border-transparent text-slate-500 hover:text-slate-800'
            )}
          >
            <Icon className="h-4 w-4" />
            {label}
            {typeof badge === 'number' && badge > 0 && (
              <span
                className={cn(
                  'rounded-full px-1.5 py-0.2 text-[10px] font-bold',
                  id === 'APPROVALS' ? 'bg-amber-100 text-amber-900' : 'bg-slate-100 text-slate-700'
                )}
              >
                {badge}
              </span>
            )}
          </button>
        ))}
      </div>

      {/* TAB 1: MORNING EXECUTIVE BRIEF */}
      {activeTab === 'BRIEF' && (
        <div className="space-y-5">
          {loadingBrief ? (
            <div className="rounded-xl border border-slate-200 bg-white p-10 text-center text-xs text-slate-500">
              Compiling live Principal Executive Brief...
            </div>
          ) : metrics ? (
            <>
              <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-3 text-xs">
                <div className="rounded-xl border border-slate-200 bg-white p-3.5 shadow-xs">
                  <p className="text-[10px] font-bold uppercase text-slate-500">Active Students</p>
                  <p className="text-2xl font-extrabold text-[#1A1C4B] mt-1">
                    {metrics.active_students.toLocaleString('en-IN')}
                  </p>
                  <p className="text-[10px] text-slate-500">Live master roster</p>
                </div>
                <div className="rounded-xl border border-indigo-200 bg-indigo-50/50 p-3.5 shadow-xs">
                  <p className="text-[10px] font-bold uppercase text-indigo-700">Teaching Faculty</p>
                  <p className="text-2xl font-extrabold text-indigo-950 mt-1">{metrics.teaching_count}</p>
                  <p className="text-[10px] text-indigo-700">
                    FSR: {metrics.fsr_ratio != null ? `1 : ${metrics.fsr_ratio}` : '—'}
                  </p>
                </div>
                <div className="rounded-xl border border-teal-200 bg-teal-50/50 p-3.5 shadow-xs">
                  <p className="text-[10px] font-bold uppercase text-teal-800">Non-Teaching / Staff</p>
                  <p className="text-2xl font-extrabold text-teal-950 mt-1">
                    {metrics.technical_lab_count + metrics.admin_staff_count + metrics.non_teaching_count}
                  </p>
                  <p className="text-[10px] text-teal-800">
                    {metrics.technical_lab_count} Lab · {metrics.admin_staff_count} Off · {metrics.non_teaching_count} Sup
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setActiveTab('APPROVALS')}
                  className="text-left rounded-xl border border-amber-300 bg-amber-50/70 p-3.5 shadow-xs hover:border-amber-400 transition"
                >
                  <p className="text-[10px] font-bold uppercase text-amber-800">Pending Sign-Offs</p>
                  <p className="text-2xl font-extrabold text-amber-950 mt-1">{totalApprovals}</p>
                  <p className="text-[10px] text-amber-800 font-semibold">Open inbox →</p>
                </button>
                <div className="rounded-xl border border-rose-200 bg-rose-50/50 p-3.5 shadow-xs">
                  <p className="text-[10px] font-bold uppercase text-rose-800">On Leave Today</p>
                  <p className="text-2xl font-extrabold text-rose-950 mt-1">{metrics.staff_on_leave_today}</p>
                  <p className="text-[10px] text-rose-700">{todayIso}</p>
                </div>
                <button
                  type="button"
                  onClick={() => setActiveTab('TAPAL')}
                  className="text-left rounded-xl border border-slate-200 bg-white p-3.5 shadow-xs hover:border-indigo-300 transition"
                >
                  <p className="text-[10px] font-bold uppercase text-slate-600">Open Tapal</p>
                  <p className="text-2xl font-extrabold text-slate-900 mt-1">{metrics.open_tapal_count}</p>
                  <p className="text-[10px] text-rose-600 font-semibold">
                    {metrics.overdue_tapal_count > 0 ? `${metrics.overdue_tapal_count} overdue` : 'All on schedule'}
                  </p>
                </button>
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 text-xs">
                {/* Staff on Leave Today */}
                <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
                  <div className="px-4 py-3 bg-slate-50 border-b border-slate-200 font-bold text-slate-900 flex items-center justify-between">
                    <span className="inline-flex items-center gap-1.5">
                      <CalendarClock className="h-4 w-4 text-rose-600" /> Staff on Leave Today ({brief.on_leave_today.length})
                    </span>
                    <span className="text-[11px] font-normal text-slate-500">{todayIso}</span>
                  </div>
                  <div className="divide-y divide-slate-100 max-h-64 overflow-y-auto">
                    {brief.on_leave_today.length === 0 ? (
                      <p className="p-6 text-center text-slate-400">All active staff present today (no leave logged).</p>
                    ) : (
                      brief.on_leave_today.map((l) => (
                        <div key={l.id} className="px-4 py-2.5 flex items-center justify-between gap-2">
                          <div>
                            <p className="font-bold text-slate-900">
                              {l.full_name} <span className="font-mono text-indigo-800">({l.employee_code})</span>
                            </p>
                            <p className="text-[11px] text-slate-500">
                              {l.designation} · {l.department} · {l.start_date} → {l.end_date}
                            </p>
                          </div>
                          <span className="rounded-full bg-amber-100 text-amber-900 px-2 py-0.5 text-[10px] font-bold">
                            {l.leave_type}
                          </span>
                        </div>
                      ))
                    )}
                  </div>
                </div>

                {/* Executive Action Queue Summary */}
                <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
                  <div className="px-4 py-3 bg-slate-50 border-b border-slate-200 font-bold text-slate-900 flex items-center gap-1.5">
                    <Briefcase className="h-4 w-4 text-indigo-600" /> Executive Governance Snapshot
                  </div>
                  <div className="p-4 space-y-2.5">
                    {[
                      { label: 'Pending Staff Leave Approvals', count: metrics.pending_leaves_count, action: () => setActiveTab('APPROVALS') },
                      { label: 'Faculty R&D / FDP Verification Requests', count: metrics.pending_rnd_count, action: () => setActiveTab('APPROVALS') },
                      { label: 'Department Cadre Vacancy Requisitions', count: metrics.pending_vacancies_count, action: () => setActiveTab('APPROVALS') },
                      { label: 'HR Candidates Awaiting Principal Round', count: metrics.pending_hr_offers_count, action: () => setActiveTab('APPROVALS') },
                      { label: 'Submitted Store / Operational Indents', count: metrics.pending_indents_count, action: () => setActiveTab('APPROVALS') },
                      { label: 'Exam Cycles Awaiting Result Publish Sign-Off', count: metrics.pending_results_publish_count, link: '/exams' },
                    ].map((row) => (
                      <div key={row.label} className="flex items-center justify-between gap-2 rounded-lg border border-slate-100 bg-slate-50/70 px-3 py-2">
                        <span className="font-medium text-slate-700">{row.label}</span>
                        <div className="flex items-center gap-2">
                          <span
                            className={cn(
                              'rounded-full px-2 py-0.5 font-mono font-bold text-[11px]',
                              row.count > 0 ? 'bg-amber-100 text-amber-900' : 'bg-emerald-50 text-emerald-700'
                            )}
                          >
                            {row.count}
                          </span>
                          {row.link ? (
                            <Link to={row.link} className="text-indigo-600 font-semibold hover:underline">
                              Open →
                            </Link>
                          ) : (
                            <button type="button" onClick={row.action} className="text-indigo-600 font-semibold hover:underline">
                              Review →
                            </button>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            </>
          ) : null}
        </div>
      )}

      {/* TAB 2: UNIFIED APPROVALS INBOX */}
      {activeTab === 'APPROVALS' && brief && (
        <div className="space-y-4 text-xs">
          {totalApprovals === 0 ? (
            <div className="rounded-xl border border-emerald-200 bg-emerald-50/50 p-10 text-center space-y-2">
              <CheckCircle2 className="h-8 w-8 text-emerald-600 mx-auto" />
              <p className="text-sm font-bold text-emerald-950">All Caught Up</p>
              <p className="text-xs text-emerald-800">
                No pending leaves, R&amp;D verifications, cadre requisitions, HR Principal-round candidates, or store indents.
              </p>
            </div>
          ) : (
            <>
              {/* 1. Pending Staff Leaves */}
              {brief.pending_leaves.length > 0 && (
                <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
                  <div className="px-4 py-2.5 bg-amber-50/70 border-b border-amber-200 font-bold text-amber-950">
                    Staff Leave Approvals ({brief.pending_leaves.length})
                  </div>
                  <div className="divide-y divide-slate-100">
                    {brief.pending_leaves.map((l) => (
                      <div key={l.id} className="px-4 py-3 flex flex-wrap items-center justify-between gap-3">
                        <div>
                          <p className="font-bold text-slate-900">
                            {l.full_name} <span className="font-mono text-indigo-800">({l.employee_code})</span> · {l.department}
                          </p>
                          <p className="text-slate-600">
                            {l.leave_type} · <strong>{l.start_date}</strong> to <strong>{l.end_date}</strong>
                            {l.reason ? ` — ${l.reason}` : ''}
                          </p>
                        </div>
                        {canManageDesk && (
                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => leaveActionMutation.mutate({ id: l.id, status: 'APPROVED' })}
                              className="inline-flex items-center gap-1 rounded-md bg-emerald-600 px-2.5 py-1.5 font-semibold text-white hover:bg-emerald-700"
                            >
                              <Check className="h-3.5 w-3.5" /> Approve
                            </button>
                            <button
                              type="button"
                              onClick={() => leaveActionMutation.mutate({ id: l.id, status: 'CANCELLED' })}
                              className="inline-flex items-center gap-1 rounded-md border border-rose-300 bg-rose-50 px-2.5 py-1.5 font-semibold text-rose-800 hover:bg-rose-100"
                            >
                              <X className="h-3.5 w-3.5" /> Decline
                            </button>
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* 2. Pending R&D / FDP Verifications */}
              {brief.pending_rnd.length > 0 && (
                <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
                  <div className="px-4 py-2.5 bg-purple-50/70 border-b border-purple-200 font-bold text-purple-950">
                    Faculty R&amp;D, Publications &amp; FDP Verifications ({brief.pending_rnd.length})
                  </div>
                  <div className="divide-y divide-slate-100">
                    {brief.pending_rnd.map((r) => (
                      <div key={r.id} className="px-4 py-3 flex flex-wrap items-center justify-between gap-3">
                        <div className="min-w-0 flex-1">
                          <p className="font-bold text-slate-900">
                            {r.title}{' '}
                            <span className="rounded bg-purple-100 text-purple-900 px-1.5 py-0.5 text-[10px]">
                              {r.record_type}
                            </span>
                          </p>
                          <p className="text-slate-600">
                            {r.full_name} ({r.employee_code} · {r.department})
                            {r.venue_or_agency ? ` · ${r.venue_or_agency}` : ''}
                            {r.indexing_or_level ? ` · ${r.indexing_or_level}` : ''}
                            {r.grant_amount ? ` · ₹${Number(r.grant_amount).toLocaleString('en-IN')}` : ''}
                          </p>
                        </div>
                        {canManageDesk && (
                          <div className="flex items-center gap-1.5 shrink-0">
                            <button
                              type="button"
                              onClick={() => rndActionMutation.mutate({ id: r.id, status: 'VERIFIED' })}
                              className="inline-flex items-center gap-1 rounded-md bg-emerald-600 px-2.5 py-1.5 font-semibold text-white hover:bg-emerald-700"
                            >
                              <Check className="h-3.5 w-3.5" /> Verify
                            </button>
                            <button
                              type="button"
                              onClick={() => rndActionMutation.mutate({ id: r.id, status: 'REJECTED' })}
                              className="inline-flex items-center gap-1 rounded-md border border-rose-300 bg-rose-50 px-2.5 py-1.5 font-semibold text-rose-800 hover:bg-rose-100"
                            >
                              <X className="h-3.5 w-3.5" /> Reject
                            </button>
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* 3. Department Cadre Vacancy Requisitions */}
              {brief.pending_vacancies.length > 0 && (
                <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
                  <div className="px-4 py-2.5 bg-indigo-50/70 border-b border-indigo-200 font-bold text-indigo-950">
                    Department Cadre Vacancy Requisitions ({brief.pending_vacancies.length})
                  </div>
                  <div className="divide-y divide-slate-100">
                    {brief.pending_vacancies.map((v) => (
                      <div key={v.id} className="px-4 py-3 flex flex-wrap items-center justify-between gap-3">
                        <div>
                          <p className="font-bold text-slate-900">
                            {v.positions_count} × {v.designation} — {v.unit_code} ({v.unit_name})
                          </p>
                          <p className="text-slate-600">
                            AY {v.academic_year}
                            {v.specialization ? ` · Specialization: ${v.specialization}` : ''}
                            {v.justification ? ` · ${v.justification}` : ''}
                          </p>
                        </div>
                        {canManageDesk && (
                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => vacancyActionMutation.mutate({ id: v.id, status: 'PRINCIPAL_APPROVED' })}
                              className="inline-flex items-center gap-1 rounded-md bg-emerald-600 px-2.5 py-1.5 font-semibold text-white hover:bg-emerald-700"
                            >
                              <Check className="h-3.5 w-3.5" /> Sanction Vacancy
                            </button>
                            <button
                              type="button"
                              onClick={() => vacancyActionMutation.mutate({ id: v.id, status: 'REJECTED' })}
                              className="inline-flex items-center gap-1 rounded-md border border-rose-300 bg-rose-50 px-2.5 py-1.5 font-semibold text-rose-800 hover:bg-rose-100"
                            >
                              <X className="h-3.5 w-3.5" /> Reject
                            </button>
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* 4. HR Candidates in Principal Round */}
              {brief.pending_hr_round.length > 0 && (
                <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
                  <div className="px-4 py-2.5 bg-sky-50/70 border-b border-sky-200 font-bold text-sky-950">
                    HR Recruitment — Principal Round Sign-Off ({brief.pending_hr_round.length})
                  </div>
                  <div className="divide-y divide-slate-100">
                    {brief.pending_hr_round.map((c) => (
                      <div key={c.id} className="px-4 py-3 flex flex-wrap items-center justify-between gap-3">
                        <div>
                          <p className="font-bold text-slate-900">
                            {c.full_name} <span className="font-mono text-indigo-800">({c.candidate_code})</span> · {c.designation_applied} ({c.unit_code})
                          </p>
                          <p className="text-slate-600">
                            {c.qualification || 'Qualification N/A'} · {c.experience_years} yrs exp
                            {c.demo_score != null ? ` · Demo ${c.demo_score}/10` : ''}
                            {c.interview_score != null ? ` · Interview ${c.interview_score}/10` : ''}
                            {c.expected_ctc ? ` · Expected ₹${Number(c.expected_ctc).toLocaleString('en-IN')}` : ''}
                          </p>
                        </div>
                        {canManageDesk && (
                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => hrCandidateMutation.mutate({ id: c.id, stage: 'OFFER_ISSUED' })}
                              className="inline-flex items-center gap-1 rounded-md bg-emerald-600 px-2.5 py-1.5 font-semibold text-white hover:bg-emerald-700"
                            >
                              <Check className="h-3.5 w-3.5" /> Approve Offer
                            </button>
                            <button
                              type="button"
                              onClick={() => hrCandidateMutation.mutate({ id: c.id, stage: 'ON_HOLD' })}
                              className="rounded-md border border-amber-300 bg-amber-50 px-2.5 py-1.5 font-semibold text-amber-900"
                            >
                              Hold
                            </button>
                            <button
                              type="button"
                              onClick={() => hrCandidateMutation.mutate({ id: c.id, stage: 'REJECTED' })}
                              className="rounded-md border border-rose-300 bg-rose-50 px-2.5 py-1.5 font-semibold text-rose-800"
                            >
                              Reject
                            </button>
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* 5. Operational / Store Indents */}
              {brief.pending_indents.length > 0 && (
                <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
                  <div className="px-4 py-2.5 bg-slate-100 border-b border-slate-200 font-bold text-slate-900 flex items-center justify-between">
                    <span>Operational &amp; Store Indents ({brief.pending_indents.length})</span>
                    <Link to="/operations" className="text-indigo-600 font-semibold hover:underline">
                      Open Stores Desk →
                    </Link>
                  </div>
                  <div className="divide-y divide-slate-100">
                    {brief.pending_indents.map((ind) => (
                      <div key={ind.id} className="px-4 py-3 flex flex-wrap items-center justify-between gap-3">
                        <div>
                          <p className="font-bold text-slate-900">
                            <span className="font-mono text-indigo-800">{ind.indent_number}</span> · {ind.department_name} ({ind.requester_name})
                          </p>
                          <p className="text-slate-600">
                            {ind.purpose} · Est. <strong>₹{Number(ind.estimated_total).toLocaleString('en-IN')}</strong>
                          </p>
                        </div>
                        {canManageDesk && (
                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => indentActionMutation.mutate({ id: ind.id, status: 'APPROVED' })}
                              className="inline-flex items-center gap-1 rounded-md bg-emerald-600 px-2.5 py-1.5 font-semibold text-white hover:bg-emerald-700"
                            >
                              <Check className="h-3.5 w-3.5" /> Approve
                            </button>
                            <button
                              type="button"
                              onClick={() => indentActionMutation.mutate({ id: ind.id, status: 'REJECTED' })}
                              className="rounded-md border border-rose-300 bg-rose-50 px-2.5 py-1.5 font-semibold text-rose-800"
                            >
                              Reject
                            </button>
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </>
          )}
        </div>
      )}

      {/* TAB 3: SIGNED CIRCULARS & OFFICE ORDERS */}
      {activeTab === 'CIRCULARS' && (
        <div className="space-y-4 text-xs">
          <div className="rounded-xl border border-slate-200 bg-white p-4 flex flex-wrap items-center justify-between gap-3">
            <div className="relative flex-1 min-w-[220px] max-w-md">
              <Search className="h-4 w-4 text-slate-400 absolute left-3 top-2" />
              <input
                value={circSearch}
                onChange={(e) => setCircSearch(e.target.value)}
                placeholder="Search circulars by Ref No, subject, or content..."
                className="w-full rounded-md border border-slate-300 pl-9 pr-3 py-1.5"
              />
            </div>
            {canManageDesk && (
              <button
                type="button"
                onClick={() => setCircOpen((v) => !v)}
                className="inline-flex items-center gap-1.5 rounded-md bg-[#1A1C4B] px-3.5 py-2 font-semibold text-white hover:bg-indigo-900"
              >
                <Plus className="h-3.5 w-3.5 text-amber-300" />
                Draft New Circular / Office Order
              </button>
            )}
          </div>

          {circOpen && canManageDesk && (
            <div className="rounded-xl border border-indigo-200 bg-indigo-50/40 p-4 space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-bold text-indigo-950 flex items-center gap-1.5">
                  <PenLine className="h-4 w-4 text-indigo-600" /> Issue Official Circular / Office Order
                </h3>
                <button type="button" onClick={() => setCircOpen(false)} className="text-slate-400 hover:text-slate-700">
                  <X className="h-4 w-4" />
                </button>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-4 gap-2.5">
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Document Type</label>
                  <select
                    value={circType}
                    onChange={(e) => setCircType(e.target.value as CircularDocType)}
                    className="w-full rounded border border-slate-300 bg-white px-2.5 py-1.5"
                  >
                    {(Object.keys(CIRCULAR_DOC_LABELS) as CircularDocType[]).map((k) => (
                      <option key={k} value={k}>
                        {CIRCULAR_DOC_LABELS[k]}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Issue Date</label>
                  <input
                    type="date"
                    value={circDate}
                    onChange={(e) => setCircDate(e.target.value)}
                    className="w-full rounded border border-slate-300 bg-white px-2.5 py-1.5"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Target Audience</label>
                  <select
                    value={circAudience}
                    onChange={(e) => setCircAudience(e.target.value as CircularAudience)}
                    className="w-full rounded border border-slate-300 bg-white px-2.5 py-1.5"
                  >
                    {(Object.keys(AUDIENCE_LABELS) as CircularAudience[]).map((k) => (
                      <option key={k} value={k}>
                        {AUDIENCE_LABELS[k]}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Priority</label>
                  <select
                    value={circPriority}
                    onChange={(e) => setCircPriority(e.target.value as CircularPriority)}
                    className="w-full rounded border border-slate-300 bg-white px-2.5 py-1.5"
                  >
                    <option value="NORMAL">Normal</option>
                    <option value="IMPORTANT">Important</option>
                    <option value="URGENT">Urgent</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="block font-semibold text-slate-700 mb-1">Subject *</label>
                <input
                  value={circSubject}
                  onChange={(e) => setCircSubject(e.target.value)}
                  placeholder="e.g., Commencement of Even Semester Classes & Attendance Compliance"
                  className="w-full rounded border border-slate-300 bg-white px-3 py-1.5"
                />
              </div>

              <div>
                <label className="block font-semibold text-slate-700 mb-1">Official Text / Directive *</label>
                <textarea
                  rows={5}
                  value={circBody}
                  onChange={(e) => setCircBody(e.target.value)}
                  placeholder="Write the official circular / office order text. Leave a blank line between paragraphs..."
                  className="w-full rounded border border-slate-300 bg-white px-3 py-2"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                <div className="sm:col-span-2">
                  <label className="block font-semibold text-slate-700 mb-1">Copy To (Distribution List)</label>
                  <textarea
                    rows={2}
                    value={circCopyTo}
                    onChange={(e) => setCircCopyTo(e.target.value)}
                    className="w-full rounded border border-slate-300 bg-white px-2.5 py-1.5"
                  />
                </div>
                <div className="space-y-2">
                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">Signatory Label</label>
                    <input
                      value={circSignatory}
                      onChange={(e) => setCircSignatory(e.target.value)}
                      className="w-full rounded border border-slate-300 bg-white px-2.5 py-1.5"
                    />
                  </div>
                  <label className="inline-flex items-center gap-2 font-medium text-slate-700 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={circIncludeSig}
                      onChange={(e) => setCircIncludeSig(e.target.checked)}
                      className="rounded border-slate-300"
                    />
                    Attach Principal Digital Signature on PDF
                  </label>
                </div>
              </div>

              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setCircOpen(false)}
                  className="rounded border border-slate-300 bg-white px-3 py-1.5"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={createCircularMutation.isPending || !circSubject.trim() || !circBody.trim()}
                  onClick={() => createCircularMutation.mutate()}
                  className="inline-flex items-center gap-1.5 rounded bg-indigo-600 px-4 py-1.5 font-semibold text-white hover:bg-indigo-700 disabled:opacity-40"
                >
                  <Send className="h-3.5 w-3.5" />
                  {createCircularMutation.isPending ? 'Publishing...' : 'Publish & Assign Ref No.'}
                </button>
              </div>
            </div>
          )}

          <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
            {loadingCirculars ? (
              <div className="p-6 text-center text-slate-500">Loading circulars...</div>
            ) : filteredCirculars.length === 0 ? (
              <div className="p-8 text-center text-slate-500">
                No circulars or office orders issued yet. Click <strong>Draft New Circular / Office Order</strong> above.
              </div>
            ) : (
              <div className="divide-y divide-slate-100">
                {filteredCirculars.map((c) => (
                  <div key={c.id} className="p-4 flex flex-wrap items-start justify-between gap-3 hover:bg-slate-50/70">
                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono font-bold text-indigo-900">{c.ref_number}</span>
                        <span className="rounded-full bg-indigo-50 text-indigo-800 px-2 py-0.5 text-[10px] font-bold">
                          {CIRCULAR_DOC_LABELS[c.doc_type]}
                        </span>
                        <span className="rounded-full bg-slate-100 text-slate-700 px-2 py-0.5 text-[10px] font-semibold">
                          {AUDIENCE_LABELS[c.target_audience]}
                        </span>
                        {c.priority !== 'NORMAL' && (
                          <span
                            className={cn(
                              'rounded-full px-2 py-0.5 text-[10px] font-bold',
                              c.priority === 'URGENT' ? 'bg-rose-100 text-rose-800' : 'bg-amber-100 text-amber-900'
                            )}
                          >
                            {c.priority}
                          </span>
                        )}
                        <span className="text-[11px] text-slate-400">{c.issue_date}</span>
                      </div>
                      <p className="text-sm font-bold text-slate-900">{c.subject}</p>
                      <p className="text-slate-600 line-clamp-2">{c.body_text}</p>
                    </div>
                    <button
                      type="button"
                      onClick={() => void handlePrintCircular(c)}
                      className="inline-flex items-center gap-1.5 rounded-md border border-indigo-300 bg-white px-3 py-1.5 font-semibold text-indigo-900 hover:bg-indigo-50 shrink-0"
                    >
                      <Printer className="h-3.5 w-3.5" />
                      Print Letterhead PDF
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 4: CORRESPONDENCE & ACTION REGISTER (TAPAL) */}
      {activeTab === 'TAPAL' && (
        <div className="space-y-4 text-xs">
          <div className="rounded-xl border border-slate-200 bg-white p-4 flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2 flex-1 min-w-[240px]">
              <div className="relative flex-1 min-w-[180px] max-w-xs">
                <Search className="h-4 w-4 text-slate-400 absolute left-3 top-2" />
                <input
                  value={tapalSearch}
                  onChange={(e) => setTapalSearch(e.target.value)}
                  placeholder="Search Tapal No, VTU/AICTE, subject..."
                  className="w-full rounded-md border border-slate-300 pl-9 pr-3 py-1.5"
                />
              </div>
              <select
                value={tapalFilter}
                onChange={(e) => setTapalFilter(e.target.value as 'ALL' | TapalEntryType)}
                className="rounded-md border border-slate-300 bg-white px-2.5 py-1.5"
              >
                <option value="ALL">Inward &amp; Outward</option>
                <option value="INWARD">Inward Only</option>
                <option value="OUTWARD">Outward Only</option>
              </select>
              <select
                value={tapalStatusFilter}
                onChange={(e) => setTapalStatusFilter(e.target.value as 'OPEN_ALL' | 'ALL' | 'CLOSED')}
                className="rounded-md border border-slate-300 bg-white px-2.5 py-1.5"
              >
                <option value="OPEN_ALL">Open &amp; In Progress</option>
                <option value="ALL">All Statuses</option>
                <option value="CLOSED">Closed Only</option>
              </select>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={filteredTapal.length === 0}
                onClick={exportTapalCsv}
                className="inline-flex items-center gap-1 rounded-md border border-slate-300 bg-white px-3 py-1.5 font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-40"
              >
                <Download className="h-3.5 w-3.5" /> Export CSV
              </button>
              {canManageDesk && (
                <button
                  type="button"
                  onClick={() => setTapalOpen((v) => !v)}
                  className="inline-flex items-center gap-1.5 rounded-md bg-[#1A1C4B] px-3.5 py-1.5 font-semibold text-white hover:bg-indigo-900"
                >
                  <Plus className="h-3.5 w-3.5 text-amber-300" />
                  Log Correspondence
                </button>
              )}
            </div>
          </div>

          {tapalOpen && canManageDesk && (
            <div className="rounded-xl border border-indigo-200 bg-indigo-50/40 p-4 space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-bold text-indigo-950 flex items-center gap-1.5">
                  <Mail className="h-4 w-4 text-indigo-600" /> Log Inward / Outward Official Letter
                </h3>
                <button type="button" onClick={() => setTapalOpen(false)} className="text-slate-400 hover:text-slate-700">
                  <X className="h-4 w-4" />
                </button>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-4 gap-2.5">
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Direction</label>
                  <select
                    value={tapalType}
                    onChange={(e) => setTapalType(e.target.value as TapalEntryType)}
                    className="w-full rounded border border-slate-300 bg-white px-2.5 py-1.5"
                  >
                    <option value="INWARD">Inward (Received)</option>
                    <option value="OUTWARD">Outward (Dispatched)</option>
                  </select>
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Date</label>
                  <input
                    type="date"
                    value={tapalDate}
                    onChange={(e) => setTapalDate(e.target.value)}
                    className="w-full rounded border border-slate-300 bg-white px-2.5 py-1.5"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Body / Agency</label>
                  <select
                    value={tapalBody}
                    onChange={(e) => setTapalBody(e.target.value)}
                    className="w-full rounded border border-slate-300 bg-white px-2.5 py-1.5"
                  >
                    {SOURCE_BODIES.map((b) => (
                      <option key={b} value={b}>
                        {b}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Priority</label>
                  <select
                    value={tapalPriority}
                    onChange={(e) => setTapalPriority(e.target.value as TapalPriority)}
                    className="w-full rounded border border-slate-300 bg-white px-2.5 py-1.5"
                  >
                    <option value="NORMAL">Normal</option>
                    <option value="HIGH">High</option>
                    <option value="URGENT">Urgent</option>
                  </select>
                </div>
                <div className="sm:col-span-2">
                  <label className="block font-semibold text-slate-700 mb-1">Sender / Recipient Name *</label>
                  <input
                    value={tapalCounterparty}
                    onChange={(e) => setTapalCounterparty(e.target.value)}
                    placeholder="e.g., Registrar, VTU Belagavi / Regional Officer, AICTE"
                    className="w-full rounded border border-slate-300 bg-white px-2.5 py-1.5"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Letter Ref No.</label>
                  <input
                    value={tapalLetterRef}
                    onChange={(e) => setTapalLetterRef(e.target.value)}
                    placeholder="e.g., VTU/BGM/2027/..."
                    className="w-full rounded border border-slate-300 bg-white px-2.5 py-1.5"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Due Date (Optional)</label>
                  <input
                    type="date"
                    value={tapalDue}
                    onChange={(e) => setTapalDue(e.target.value)}
                    className="w-full rounded border border-slate-300 bg-white px-2.5 py-1.5"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="block font-semibold text-slate-700 mb-1">Subject *</label>
                  <input
                    value={tapalSubject}
                    onChange={(e) => setTapalSubject(e.target.value)}
                    placeholder="Concise summary of letter or action required..."
                    className="w-full rounded border border-slate-300 bg-white px-2.5 py-1.5"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Assigned Owner (HOD / Office)</label>
                  <input
                    value={tapalOwner}
                    onChange={(e) => setTapalOwner(e.target.value)}
                    placeholder="e.g., COE / HOD CSE / IQAC"
                    className="w-full rounded border border-slate-300 bg-white px-2.5 py-1.5"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Action Notes</label>
                  <input
                    value={tapalNotes}
                    onChange={(e) => setTapalNotes(e.target.value)}
                    placeholder="Filing / follow-up note"
                    className="w-full rounded border border-slate-300 bg-white px-2.5 py-1.5"
                  />
                </div>
              </div>
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setTapalOpen(false)}
                  className="rounded border border-slate-300 bg-white px-3 py-1.5"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={createTapalMutation.isPending || !tapalCounterparty.trim() || !tapalSubject.trim()}
                  onClick={() => createTapalMutation.mutate()}
                  className="rounded bg-indigo-600 px-4 py-1.5 font-semibold text-white hover:bg-indigo-700 disabled:opacity-40"
                >
                  {createTapalMutation.isPending ? 'Saving...' : 'Save Tapal Entry'}
                </button>
              </div>
            </div>
          )}

          <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                  <tr>
                    <th className="px-3.5 py-2.5">Register #</th>
                    <th className="px-3.5 py-2.5">Body &amp; Counterparty</th>
                    <th className="px-3.5 py-2.5">Subject &amp; Notes</th>
                    <th className="px-3.5 py-2.5">Owner &amp; Due</th>
                    <th className="px-3.5 py-2.5 text-center">Status</th>
                    {canManageDesk && <th className="px-3.5 py-2.5 text-right">Update</th>}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {loadingTapal ? (
                    <tr>
                      <td colSpan={canManageDesk ? 6 : 5} className="px-4 py-8 text-center text-slate-500">
                        Loading correspondence register...
                      </td>
                    </tr>
                  ) : filteredTapal.length === 0 ? (
                    <tr>
                      <td colSpan={canManageDesk ? 6 : 5} className="px-4 py-8 text-center text-slate-500">
                        No correspondence entries match the current filter.
                      </td>
                    </tr>
                  ) : (
                    filteredTapal.map((r) => {
                      const dueState = classifyTapalDueStatus(r.due_date, r.status, todayIso)
                      return (
                        <tr key={r.id} className="hover:bg-slate-50">
                          <td className="px-3.5 py-2.5 whitespace-nowrap">
                            <p className="font-mono font-bold text-indigo-900">{r.register_number}</p>
                            <span
                              className={cn(
                                'inline-block mt-0.5 rounded px-1.5 py-0.2 text-[10px] font-bold',
                                r.entry_type === 'INWARD' ? 'bg-sky-100 text-sky-800' : 'bg-amber-100 text-amber-900'
                              )}
                            >
                              {r.entry_type}
                            </span>
                            <p className="text-[10px] text-slate-400 mt-0.5">{r.entry_date}</p>
                          </td>
                          <td className="px-3.5 py-2.5">
                            <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-bold text-slate-700">
                              {r.source_body}
                            </span>
                            <p className="font-semibold text-slate-900 mt-1">{r.counterparty_name}</p>
                            {r.letter_ref_no && (
                              <p className="text-[10px] font-mono text-slate-500">Ref: {r.letter_ref_no}</p>
                            )}
                          </td>
                          <td className="px-3.5 py-2.5">
                            <p className="font-semibold text-slate-900">{r.subject}</p>
                            {r.action_notes && <p className="text-[11px] text-slate-500 mt-0.5">{r.action_notes}</p>}
                          </td>
                          <td className="px-3.5 py-2.5 whitespace-nowrap">
                            <p className="font-medium text-slate-800">{r.assigned_to_label || 'Principal Office'}</p>
                            {r.due_date ? (
                              <span
                                className={cn(
                                  'inline-block mt-0.5 rounded-full px-2 py-0.5 text-[10px] font-bold',
                                  dueState === 'OVERDUE'
                                    ? 'bg-rose-100 text-rose-800'
                                    : dueState === 'DUE_SOON'
                                      ? 'bg-amber-100 text-amber-900'
                                      : 'bg-slate-100 text-slate-600'
                                )}
                              >
                                {dueState === 'OVERDUE' ? `Overdue (${r.due_date})` : `Due ${r.due_date}`}
                              </span>
                            ) : (
                              <span className="text-[10px] text-slate-400">No deadline</span>
                            )}
                          </td>
                          <td className="px-3.5 py-2.5 text-center">
                            <span
                              className={cn(
                                'rounded-full px-2 py-0.5 text-[10px] font-bold',
                                r.status === 'CLOSED'
                                  ? 'bg-emerald-100 text-emerald-800'
                                  : r.status === 'IN_PROGRESS'
                                    ? 'bg-sky-100 text-sky-800'
                                    : 'bg-amber-100 text-amber-900'
                              )}
                            >
                              {r.status.replace('_', ' ')}
                            </span>
                          </td>
                          {canManageDesk && (
                            <td className="px-3.5 py-2.5 text-right whitespace-nowrap space-x-1">
                              {r.status === 'OPEN' && (
                                <button
                                  type="button"
                                  onClick={() => updateTapalStatusMutation.mutate({ id: r.id, status: 'IN_PROGRESS' })}
                                  className="rounded border border-sky-300 bg-sky-50 px-2 py-1 text-[10px] font-bold text-sky-800 hover:bg-sky-100"
                                >
                                  Start
                                </button>
                              )}
                              {r.status !== 'CLOSED' ? (
                                <button
                                  type="button"
                                  onClick={() => updateTapalStatusMutation.mutate({ id: r.id, status: 'CLOSED' })}
                                  className="rounded bg-emerald-600 px-2 py-1 text-[10px] font-bold text-white hover:bg-emerald-700"
                                >
                                  Close
                                </button>
                              ) : (
                                <button
                                  type="button"
                                  onClick={() => updateTapalStatusMutation.mutate({ id: r.id, status: 'OPEN' })}
                                  className="rounded border border-slate-300 bg-white px-2 py-1 text-[10px] font-medium text-slate-600"
                                >
                                  Reopen
                                </button>
                              )}
                            </td>
                          )}
                        </tr>
                      )
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
