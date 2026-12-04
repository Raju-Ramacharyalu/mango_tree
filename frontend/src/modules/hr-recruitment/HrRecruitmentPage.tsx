import { useMemo, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  AlertTriangle,
  Briefcase,
  Building2,
  CheckCircle2,
  ClipboardCheck,
  Eye,
  Plus,
  Search,
  UserCheck,
  Users,
} from 'lucide-react'
import { supabase } from '@/services/supabase'
import { useAppStore } from '@/app/useAppStore'
import { resolveUserAccess } from '@/app/rbac'
import { cn } from '@/utils/cn'
import type { HrCandidateRow, HrGroupScope } from './types'
import { CANDIDATE_STAGES, getCandidateStageStyle, summarizeHrPipeline } from './helpers'
import { NewCandidateModal, type CreateCandidateFormPayload } from './NewCandidateModal'
import { CandidateDetailDrawer } from './CandidateDetailDrawer'

function extractErr(err: unknown, fallback: string): string {
  if (err instanceof Error && err.message) return err.message
  if (err && typeof err === 'object' && 'message' in err && typeof (err as { message?: unknown }).message === 'string') {
    return String((err as { message: string }).message)
  }
  return fallback
}

export function HrRecruitmentPage() {
  const queryClient = useQueryClient()
  const {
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
  const [categoryFilter, setCategoryFilter] = useState<string>('ALL')
  const [searchQuery, setSearchQuery] = useState('')
  const [showNewModal, setShowNewModal] = useState(false)
  const [prefillVacancyId, setPrefillVacancyId] = useState('')
  const [selectedCandidateId, setSelectedCandidateId] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [errorMsg, setErrorMsg] = useState<string | null>(null)

  const { data: scope, isLoading: loadingScope } = useQuery<HrGroupScope>({
    queryKey: ['hr_recruitment_group_scope', activeInstitutionId],
    enabled: context === 'INSTITUTION' && Boolean(activeInstitutionId),
    staleTime: 120_000,
    queryFn: async () => {
      const { data, error } = await supabase.rpc('get_hr_recruitment_group_scope', {
        p_institution_id: activeInstitutionId!,
      })
      if (error) throw error
      return data as HrGroupScope
    },
  })

  const instIdsKey = useMemo(() => (scope?.institutions ?? []).map((i) => i.id).join(','), [scope])

  const { data: candidates = [], isLoading: loadingCandidates } = useQuery<HrCandidateRow[]>({
    queryKey: ['hr_candidates', activeInstitutionId, instIdsKey],
    enabled: Boolean(scope && scope.institutions.length > 0),
    queryFn: async () => {
      const ids = scope!.institutions.map((i) => i.id)
      const { data, error } = await supabase
        .from('hr_candidates')
        .select('*')
        .in('target_institution_id', ids)
        .order('created_at', { ascending: false })
        .limit(500)
      if (error) throw error
      return (data ?? []) as HrCandidateRow[]
    },
  })

  const createCandidateMutation = useMutation({
    mutationFn: async (payload: CreateCandidateFormPayload) => {
      const { data, error } = await supabase.rpc('create_hr_candidate_atomic', {
        p_organization_id: scope?.organization?.id ?? null,
        p_target_institution_id: payload.targetInstitutionId,
        p_academic_unit_id: payload.academicUnitId || null,
        p_vacancy_id: payload.vacancyId || null,
        p_staff_category: payload.staffCategory,
        p_designation_applied: payload.designationApplied,
        p_full_name: payload.fullName,
        p_phone: payload.phone,
        p_email: payload.email || null,
        p_qualification: payload.qualification || null,
        p_specialization: payload.specialization || null,
        p_experience_years: Number(payload.experienceYears) || 0,
        p_current_organization: payload.currentOrganization || null,
        p_expected_ctc: payload.expectedCtc ? Number(payload.expectedCtc) : null,
        p_notice_period_days: payload.noticePeriodDays ? Number(payload.noticePeriodDays) : null,
        p_source_channel: payload.sourceChannel,
        p_interview_date: payload.interviewDate || null,
        p_remarks: payload.remarks || null,
      })
      if (error) throw error
      return data as { id: string; candidate_code: string }
    },
    onSuccess: (res) => {
      setErrorMsg(null)
      setShowNewModal(false)
      setPrefillVacancyId('')
      setNotice(`Logged candidate ${res.candidate_code} into recruitment pipeline.`)
      setSelectedCandidateId(res.id)
      queryClient.invalidateQueries({ queryKey: ['hr_candidates', activeInstitutionId] })
    },
    onError: (err) => setErrorMsg(extractErr(err, 'Failed to log candidate')),
  })

  const updateCandidateMutation = useMutation({
    mutationFn: async ({ id, patch }: { id: string; patch: Partial<HrCandidateRow> }) => {
      const { error } = await supabase
        .from('hr_candidates')
        .update({
          ...patch,
          updated_by: session?.user.id ?? null,
        })
        .eq('id', id)
      if (error) throw error
    },
    onSuccess: () => {
      setErrorMsg(null)
      setNotice('Updated candidate stage and evaluation scorecard.')
      queryClient.invalidateQueries({ queryKey: ['hr_candidates', activeInstitutionId] })
    },
    onError: (err) => setErrorMsg(extractErr(err, 'Failed to update candidate')),
  })

  const onboardStaffMutation = useMutation({
    mutationFn: async (args: {
      candidateId: string
      academicUnitId: string
      designation: string
      employeeCodePrefix: string
      customEmployeeCode: string
      isEvaluator: boolean
    }) => {
      const { data, error } = await supabase.rpc('onboard_hr_candidate_to_staff_atomic', {
        p_candidate_id: args.candidateId,
        p_academic_unit_id: args.academicUnitId || null,
        p_designation: args.designation,
        p_employee_code_prefix: args.employeeCodePrefix,
        p_custom_employee_code: args.customEmployeeCode || null,
        p_is_evaluator: args.isEvaluator,
      })
      if (error) throw error
      return data as { employee_code: string; candidate_code: string; vacancy_status: string | null }
    },
    onSuccess: (res) => {
      setErrorMsg(null)
      setNotice(
        `Onboarded ${res.candidate_code} into live Staff Directory with Employee Code ${res.employee_code}` +
          (res.vacancy_status ? ` (Vacancy status: ${res.vacancy_status}).` : '.')
      )
      queryClient.invalidateQueries({ queryKey: ['hr_candidates', activeInstitutionId] })
      queryClient.invalidateQueries({ queryKey: ['hr_recruitment_group_scope', activeInstitutionId] })
      queryClient.invalidateQueries({ queryKey: ['cadre_vacancies'] })
      queryClient.invalidateQueries({ queryKey: ['governance_staff'] })
    },
    onError: (err) => setErrorMsg(extractErr(err, 'Failed to onboard candidate')),
  })

  const instById = useMemo(() => new Map((scope?.institutions ?? []).map((i) => [i.id, i])), [scope])
  const unitById = useMemo(() => new Map((scope?.units ?? []).map((u) => [u.id, u])), [scope])

  const visibleVacancies = useMemo(() => {
    const list = scope?.vacancies ?? []
    if (instFilter === 'ALL') return list
    return list.filter((v) => v.institution_id === instFilter)
  }, [scope, instFilter])

  const filteredCandidates = useMemo(() => {
    const q = searchQuery.trim().toLowerCase()
    return candidates.filter((c) => {
      if (instFilter !== 'ALL' && c.target_institution_id !== instFilter) return false
      if (stageFilter !== 'ALL' && c.stage !== stageFilter) return false
      if (categoryFilter !== 'ALL' && c.staff_category !== categoryFilter) return false
      if (q) {
        const inst = instById.get(c.target_institution_id)
        const unit = c.academic_unit_id ? unitById.get(c.academic_unit_id) : null
        const hay = `${c.candidate_code} ${c.full_name} ${c.phone} ${c.designation_applied} ${c.specialization ?? ''} ${inst?.code ?? ''} ${unit?.code ?? ''} ${c.onboarded_employee_code ?? ''}`.toLowerCase()
        if (!hay.includes(q)) return false
      }
      return true
    })
  }, [candidates, instFilter, stageFilter, categoryFilter, searchQuery, instById, unitById])

  const stats = useMemo(() => summarizeHrPipeline(filteredCandidates), [filteredCandidates])
  const selectedCandidate = candidates.find((c) => c.id === selectedCandidateId) ?? null

  if (!activeInstitutionId || context === 'PLATFORM') {
    return (
      <div className="rounded-lg border border-slate-200 bg-white p-8 text-center space-y-2">
        <Briefcase className="h-8 w-8 text-indigo-500 mx-auto" />
        <h1 className="text-lg font-semibold text-slate-900">Select an Institution Workspace</h1>
        <p className="text-sm text-slate-500">
          Switch to <strong>Institution</strong> mode to open Faculty &amp; Staff Recruitment.
        </p>
      </div>
    )
  }

  const { canManageCandidates, canScoreDemo, canApproveOffer, canOnboardStaff } = access.hrCapabilities

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-slate-900">
            Faculty &amp; Staff Recruitment {scope?.organization ? `— ${scope.organization.name}` : ''}
          </h1>
          <p className="text-sm text-slate-500">
            Lightweight HR vacancy-gap fulfillment across{' '}
            {(scope?.institutions ?? []).map((i) => i.code).join(' & ') || 'your group colleges'}: Interview → Demo
            Lecture → Principal Sign-Off → Live Staff Onboarding.
          </p>
        </div>

        {canManageCandidates && scope && (
          <button
            type="button"
            onClick={() => {
              setErrorMsg(null)
              setPrefillVacancyId('')
              setShowNewModal(true)
            }}
            className="inline-flex items-center gap-1.5 rounded-md bg-indigo-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-indigo-700"
          >
            <Plus className="h-4 w-4" /> Log Candidate
          </button>
        )}
      </div>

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
            All Group Colleges ({candidates.length})
          </button>
          {scope.institutions.map((inst) => {
            const count = candidates.filter((c) => c.target_institution_id === inst.id).length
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

      {visibleVacancies.length > 0 && (
        <div className="rounded-xl border border-amber-200 bg-amber-50/40 p-3.5 space-y-2 text-xs">
          <div className="flex items-center justify-between">
            <p className="font-bold text-amber-950">
              Open Faculty &amp; Staff Vacancies from Cadre Compliance ({visibleVacancies.length})
            </p>
            <span className="text-[11px] text-amber-800">Click any gap to log a candidate against it</span>
          </div>
          <div className="flex flex-wrap gap-2">
            {visibleVacancies.map((v) => {
              const inst = instById.get(v.institution_id)
              const unit = unitById.get(v.academic_unit_id)
              return (
                <button
                  key={v.id}
                  type="button"
                  disabled={!canManageCandidates}
                  onClick={() => {
                    setPrefillVacancyId(v.id)
                    setShowNewModal(true)
                  }}
                  className="rounded-lg border border-amber-300 bg-white px-2.5 py-1.5 text-left hover:border-indigo-400 transition disabled:opacity-70"
                >
                  <span className="font-mono font-bold text-indigo-900">
                    {inst?.code ?? 'College'} · {unit?.code ?? 'Dept'}
                  </span>
                  <span className="ml-1.5 font-semibold text-slate-800">
                    {v.designation} ({v.positions_count})
                  </span>
                  {v.specialization && <span className="ml-1 text-slate-500">— {v.specialization}</span>}
                </button>
              )
            })}
          </div>
        </div>
      )}

      <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
        <div className="rounded-lg border border-slate-200 bg-white p-3.5">
          <div className="flex items-center justify-between text-xs text-slate-500">
            <span>Total Candidates</span>
            <Users className="h-4 w-4 text-indigo-500" />
          </div>
          <p className="mt-1.5 text-2xl font-bold text-slate-900">{stats.total}</p>
          <p className="text-[11px] text-slate-500">Teaching &amp; Non-Teaching</p>
        </div>
        <div className="rounded-lg border border-slate-200 bg-white p-3.5">
          <div className="flex items-center justify-between text-xs text-slate-500">
            <span>Interview / Demo</span>
            <ClipboardCheck className="h-4 w-4 text-blue-500" />
          </div>
          <p className="mt-1.5 text-2xl font-bold text-slate-900">{stats.inEvaluation}</p>
          <p className="text-[11px] text-slate-500">Active technical rounds</p>
        </div>
        <div className="rounded-lg border border-amber-200 bg-amber-50/40 p-3.5">
          <div className="flex items-center justify-between text-xs text-amber-800">
            <span>Principal Round</span>
            <AlertTriangle className="h-4 w-4 text-amber-600" />
          </div>
          <p className="mt-1.5 text-2xl font-bold text-amber-950">{stats.awaitingPrincipal}</p>
          <p className="text-[11px] text-amber-700">Awaiting selection sign-off</p>
        </div>
        <div className="rounded-lg border border-purple-200 bg-purple-50/40 p-3.5">
          <div className="flex items-center justify-between text-xs text-purple-800">
            <span>Offers Issued</span>
            <Briefcase className="h-4 w-4 text-purple-600" />
          </div>
          <p className="mt-1.5 text-2xl font-bold text-purple-950">{stats.offersIssued}</p>
          <p className="text-[11px] text-purple-700">Pending joining date</p>
        </div>
        <div className="rounded-lg border border-emerald-200 bg-emerald-50/40 p-3.5 col-span-2 lg:col-span-1">
          <div className="flex items-center justify-between text-xs text-emerald-800">
            <span>Joined &amp; Live</span>
            <UserCheck className="h-4 w-4 text-emerald-600" />
          </div>
          <p className="mt-1.5 text-2xl font-bold text-emerald-900">{stats.joined}</p>
          <p className="text-[11px] text-emerald-700">In Staff Directory</p>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2 rounded-lg border border-slate-200 bg-white p-3">
        <div className="relative flex-1 min-w-[220px]">
          <Search className="h-4 w-4 text-slate-400 absolute left-2.5 top-2" />
          <input
            type="text"
            placeholder="Search by Candidate ID, name, phone, specialization, department, or Employee Code..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="w-full rounded-md border border-slate-300 pl-8 pr-3 py-1.5 text-xs"
          />
        </div>
        <select
          value={categoryFilter}
          onChange={(e) => setCategoryFilter(e.target.value)}
          className="rounded-md border border-slate-300 px-2.5 py-1.5 text-xs"
        >
          <option value="ALL">All Staff Categories</option>
          <option value="TEACHING">Teaching Faculty</option>
          <option value="TECHNICAL_LAB">Technical / Lab Staff</option>
          <option value="NON_TEACHING_ADMIN">Non-Teaching / Admin</option>
        </select>
        <select
          value={stageFilter}
          onChange={(e) => setStageFilter(e.target.value)}
          className="rounded-md border border-slate-300 px-2.5 py-1.5 text-xs"
        >
          <option value="ALL">All Stages</option>
          {CANDIDATE_STAGES.map((s) => (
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
                <th className="px-4 py-2.5">Candidate</th>
                <th className="px-4 py-2.5">College &amp; Role</th>
                <th className="px-4 py-2.5">Qualification &amp; Exp</th>
                <th className="px-4 py-2.5 text-center">Int / Demo Scores</th>
                <th className="px-4 py-2.5">Stage</th>
                <th className="px-4 py-2.5 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {loadingScope || loadingCandidates ? (
                <tr>
                  <td colSpan={6} className="px-4 py-8 text-center text-slate-500">
                    Loading recruitment pipeline...
                  </td>
                </tr>
              ) : filteredCandidates.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-4 py-8 text-center text-slate-500">
                    No candidates logged yet. Click <strong>Log Candidate</strong> above to track interviews and fill
                    faculty gaps.
                  </td>
                </tr>
              ) : (
                filteredCandidates.map((c) => {
                  const inst = instById.get(c.target_institution_id)
                  const unit = c.academic_unit_id ? unitById.get(c.academic_unit_id) : null
                  const stageMeta = getCandidateStageStyle(c.stage)
                  return (
                    <tr key={c.id} className="hover:bg-slate-50">
                      <td className="px-4 py-3">
                        <p className="font-mono font-bold text-indigo-900">{c.candidate_code}</p>
                        <p className="font-semibold text-slate-900">{c.full_name}</p>
                        <p className="text-[11px] text-slate-500">
                          {c.phone} · {c.source_channel}
                        </p>
                      </td>
                      <td className="px-4 py-3">
                        <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-bold text-slate-800">
                          {inst?.code ?? 'College'}
                        </span>
                        <span className="ml-1.5 font-semibold text-slate-800">{unit?.code ?? 'General'}</span>
                        <p className="text-[11px] text-slate-600 mt-0.5">{c.designation_applied}</p>
                      </td>
                      <td className="px-4 py-3">
                        <p className="font-medium text-slate-800">{c.qualification || '—'}</p>
                        <p className="text-[11px] text-slate-500">
                          {c.experience_years} yrs{c.specialization ? ` · ${c.specialization}` : ''}
                        </p>
                      </td>
                      <td className="px-4 py-3 text-center font-mono">
                        <span className="text-slate-700">
                          Int: <strong>{c.interview_score ?? '—'}</strong>
                        </span>
                        <span className="mx-1 text-slate-300">|</span>
                        <span className="text-indigo-800">
                          Demo: <strong>{c.demo_score ?? '—'}</strong>
                        </span>
                      </td>
                      <td className="px-4 py-3">
                        <span className={cn('inline-block rounded-full px-2 py-0.5 text-[10px] font-bold', stageMeta.cls)}>
                          {stageMeta.label}
                        </span>
                        {c.onboarded_employee_code && (
                          <p className="font-mono text-[10px] font-bold text-emerald-700 mt-0.5">
                            Emp: {c.onboarded_employee_code}
                          </p>
                        )}
                      </td>
                      <td className="px-4 py-3 text-right">
                        <button
                          type="button"
                          onClick={() => setSelectedCandidateId(c.id)}
                          className="inline-flex items-center gap-1 rounded bg-indigo-50 px-2.5 py-1.5 text-[11px] font-semibold text-indigo-700 hover:bg-indigo-100"
                        >
                          <Eye className="h-3.5 w-3.5" /> Evaluate / Onboard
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
        <NewCandidateModal
          scope={scope}
          defaultInstitutionId={instFilter !== 'ALL' ? instFilter : activeInstitutionId}
          defaultVacancyId={prefillVacancyId}
          isSubmitting={createCandidateMutation.isPending}
          errorMsg={errorMsg}
          onClose={() => {
            setShowNewModal(false)
            setPrefillVacancyId('')
          }}
          onSubmit={(payload) => createCandidateMutation.mutate(payload)}
        />
      )}

      {selectedCandidate && scope && (
        <CandidateDetailDrawer
          candidate={selectedCandidate}
          scope={scope}
          academicYear={activeAcademicYear}
          canManageCandidates={canManageCandidates}
          canScoreDemo={canScoreDemo}
          canApproveOffer={canApproveOffer}
          canOnboardStaff={canOnboardStaff}
          isMutating={updateCandidateMutation.isPending || onboardStaffMutation.isPending}
          onClose={() => setSelectedCandidateId(null)}
          onUpdateCandidate={(patch) => updateCandidateMutation.mutate({ id: selectedCandidate.id, patch })}
          onOnboardStaff={(payload) =>
            onboardStaffMutation.mutate({ candidateId: selectedCandidate.id, ...payload })
          }
        />
      )}
    </div>
  )
}
