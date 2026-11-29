import { useMemo, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  ShieldCheck,
  Plus,
  Trash2,
  Power,
  CheckCircle2,
  AlertTriangle,
  RefreshCw,
} from 'lucide-react'
import { supabase } from '@/services/supabase'
import { useAppStore } from '@/app/useAppStore'
import type { GovernanceProgramRow, GovernanceStaffRow, GovernanceUnitRow } from '@/types/governance'
import { OpenBookSelect, buildCourseFolderOptions, buildStaffFolderOptions } from '@/components/OpenBookSelect'
import { cn } from '@/utils/cn'

type GovRoleCode =
  | 'PRINCIPAL_DIRECTOR'
  | 'VICE_PRINCIPAL'
  | 'ACADEMIC_ADVISOR'
  | 'EXAM_CONTROLLER'
  | 'DEAN_ACADEMICS'
  | 'DEAN_FIRST_YEAR'
  | 'HOD'
  | 'BOS_CHAIR'
  | 'BOS_MEMBER'
  | 'BOE_CHAIR'
  | 'BOE_MEMBER'
  | 'DEPT_COORDINATOR'

type ScopeType = 'INSTITUTION' | 'FIRST_YEAR' | 'ACADEMIC_UNIT' | 'PROGRAM_CLUSTER' | 'COURSE_SET'

interface AssignmentRow {
  id: string
  institution_id: string
  staff_profile_id: string
  role_code: GovRoleCode
  scope_type: ScopeType
  academic_unit_ids: string[]
  program_ids: string[]
  course_ids: string[]
  academic_year: string
  resolution_ref: string | null
  effective_from: string
  effective_to: string | null
  is_active: boolean
  remarks: string | null
  created_at: string
}

const ROLE_OPTIONS: Array<{ code: GovRoleCode; label: string; defaultScope: ScopeType }> = [
  { code: 'PRINCIPAL_DIRECTOR', label: 'Principal / Director', defaultScope: 'INSTITUTION' },
  { code: 'VICE_PRINCIPAL', label: 'Vice Principal', defaultScope: 'INSTITUTION' },
  { code: 'ACADEMIC_ADVISOR', label: 'Academic Advisor', defaultScope: 'INSTITUTION' },
  { code: 'EXAM_CONTROLLER', label: 'Controller of Examinations (COE)', defaultScope: 'INSTITUTION' },
  { code: 'DEAN_ACADEMICS', label: 'Dean Academics', defaultScope: 'INSTITUTION' },
  { code: 'DEAN_FIRST_YEAR', label: 'Dean First Year (Sem 1 & 2)', defaultScope: 'FIRST_YEAR' },
  { code: 'HOD', label: 'Head of Department (HOD)', defaultScope: 'PROGRAM_CLUSTER' },
  { code: 'BOS_CHAIR', label: 'BOS Chairperson (Board of Studies)', defaultScope: 'PROGRAM_CLUSTER' },
  { code: 'BOS_MEMBER', label: 'BOS Member', defaultScope: 'PROGRAM_CLUSTER' },
  { code: 'BOE_CHAIR', label: 'BOE Chairperson (Board of Examiners)', defaultScope: 'PROGRAM_CLUSTER' },
  { code: 'BOE_MEMBER', label: 'BOE Member', defaultScope: 'COURSE_SET' },
  { code: 'DEPT_COORDINATOR', label: 'Department Coordinator', defaultScope: 'PROGRAM_CLUSTER' },
]

interface Props {
  institutionId: string
  academicYear: string
  staff: GovernanceStaffRow[]
  units: GovernanceUnitRow[]
  programs: GovernanceProgramRow[]
  courses: Array<{
    id: string
    course_code: string
    title: string
    default_credits: number
    course_type?: string
    unit_code?: string | null
    unit_name?: string | null
  }>
  canManage: boolean
}

export function GovernanceRolesTab({
  institutionId,
  academicYear,
  staff,
  units,
  programs,
  courses,
  canManage,
}: Props) {
  const queryClient = useQueryClient()
  const { session } = useAppStore()

  const [staffId, setStaffId] = useState('')
  const [roleCode, setRoleCode] = useState<GovRoleCode>('BOS_CHAIR')
  const [scopeType, setScopeType] = useState<ScopeType>('PROGRAM_CLUSTER')
  const [selectedUnitIds, setSelectedUnitIds] = useState<string[]>([])
  const [selectedProgramIds, setSelectedProgramIds] = useState<string[]>([])
  const [selectedCourseIds, setSelectedCourseIds] = useState<string[]>([])
  const [coursePickerId, setCoursePickerId] = useState('')
  const [resolutionRef, setResolutionRef] = useState('')
  const [effectiveFrom, setEffectiveFrom] = useState(() => new Date().toISOString().slice(0, 10))
  const [effectiveTo, setEffectiveTo] = useState('')
  const [remarks, setRemarks] = useState('')
  const [roleFilter, setRoleFilter] = useState<string>('ALL')
  const [notice, setNotice] = useState<string | null>(null)
  const [errorMsg, setErrorMsg] = useState<string | null>(null)

  const { data: assignments = [], isLoading } = useQuery<AssignmentRow[]>({
    queryKey: ['governance_role_assignments', institutionId],
    queryFn: async () => {
      const { data, error } = await supabase
        .from('governance_role_assignments')
        .select('*')
        .eq('institution_id', institutionId)
        .order('is_active', { ascending: false })
        .order('created_at', { ascending: false })
      if (error) throw error
      return (data ?? []) as AssignmentRow[]
    },
  })

  const staffById = useMemo(() => new Map(staff.map((s) => [s.id, s])), [staff])
  const unitById = useMemo(() => new Map(units.map((u) => [u.id, u])), [units])
  const progById = useMemo(() => new Map(programs.map((p) => [p.id, p])), [programs])
  const courseById = useMemo(() => new Map(courses.map((c) => [c.id, c])), [courses])

  const staffOptions = useMemo(() => buildStaffFolderOptions(staff.filter((s) => s.is_active)), [staff])
  const courseOptions = useMemo(() => buildCourseFolderOptions(courses), [courses])

  const toggleId = (list: string[], id: string) =>
    list.includes(id) ? list.filter((x) => x !== id) : [...list, id]

  const createMutation = useMutation({
    mutationFn: async () => {
      if (!staffId) throw new Error('Select a faculty / leadership member.')
      if (scopeType === 'ACADEMIC_UNIT' && selectedUnitIds.length === 0) {
        throw new Error('Select at least one Department / Academic Unit.')
      }
      if (scopeType === 'PROGRAM_CLUSTER' && selectedProgramIds.length === 0) {
        throw new Error('Select at least one Program / Branch (e.g. CS + CI + CD + AI).')
      }
      if (scopeType === 'COURSE_SET' && selectedCourseIds.length === 0) {
        throw new Error('Add at least one Course for Course-Wise BOS/BOE scope.')
      }

      const { error } = await supabase.from('governance_role_assignments').insert({
        institution_id: institutionId,
        staff_profile_id: staffId,
        role_code: roleCode,
        scope_type: scopeType,
        academic_unit_ids: scopeType === 'ACADEMIC_UNIT' ? selectedUnitIds : [],
        program_ids: scopeType === 'PROGRAM_CLUSTER' ? selectedProgramIds : [],
        course_ids: scopeType === 'COURSE_SET' ? selectedCourseIds : [],
        academic_year: academicYear,
        resolution_ref: resolutionRef.trim() || null,
        effective_from: effectiveFrom || new Date().toISOString().slice(0, 10),
        effective_to: effectiveTo || null,
        is_active: true,
        remarks: remarks.trim() || null,
        created_by: session?.user.id ?? null,
        updated_by: session?.user.id ?? null,
      })
      if (error) throw error

      const { data: syncRes } = await supabase.rpc('sync_governance_role_rbac', {
        p_institution_id: institutionId,
        p_staff_profile_id: staffId,
      })
      return syncRes as { synced?: boolean; reason?: string } | null
    },
    onSuccess: (syncRes) => {
      setErrorMsg(null)
      const st = staffById.get(staffId)
      const syncMsg = syncRes?.synced
        ? 'RBAC login role synced automatically.'
        : syncRes?.reason || 'Saved.'
      setNotice(`Assigned ${roleCode} to ${st?.full_name ?? 'staff'}. ${syncMsg}`)
      setSelectedUnitIds([])
      setSelectedProgramIds([])
      setSelectedCourseIds([])
      setResolutionRef('')
      setRemarks('')
      queryClient.invalidateQueries({ queryKey: ['governance_role_assignments', institutionId] })
      queryClient.invalidateQueries({ queryKey: ['my_governance_scope', institutionId] })
    },
    onError: (err) => setErrorMsg(err instanceof Error ? err.message : 'Failed to save role assignment'),
  })

  const toggleActiveMutation = useMutation({
    mutationFn: async (row: AssignmentRow) => {
      const { error } = await supabase
        .from('governance_role_assignments')
        .update({ is_active: !row.is_active, updated_by: session?.user.id ?? null })
        .eq('id', row.id)
      if (error) throw error
      await supabase.rpc('sync_governance_role_rbac', {
        p_institution_id: institutionId,
        p_staff_profile_id: row.staff_profile_id,
      })
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['governance_role_assignments', institutionId] })
      queryClient.invalidateQueries({ queryKey: ['my_governance_scope', institutionId] })
    },
  })

  const deleteMutation = useMutation({
    mutationFn: async (row: AssignmentRow) => {
      const { error } = await supabase.from('governance_role_assignments').delete().eq('id', row.id)
      if (error) throw error
      await supabase.rpc('sync_governance_role_rbac', {
        p_institution_id: institutionId,
        p_staff_profile_id: row.staff_profile_id,
      })
    },
    onSuccess: () => {
      setNotice('Governance assignment removed and RBAC roles re-synced.')
      queryClient.invalidateQueries({ queryKey: ['governance_role_assignments', institutionId] })
      queryClient.invalidateQueries({ queryKey: ['my_governance_scope', institutionId] })
    },
  })

  const filtered = useMemo(
    () => assignments.filter((a) => roleFilter === 'ALL' || a.role_code === roleFilter),
    [assignments, roleFilter]
  )

  const formatScopeSummary = (a: AssignmentRow): string => {
    if (a.scope_type === 'INSTITUTION') return 'Entire Institution'
    if (a.scope_type === 'FIRST_YEAR') return '1st Year (Sem 1 & 2 · All UG Branches)'
    if (a.scope_type === 'ACADEMIC_UNIT') {
      return a.academic_unit_ids.map((id) => unitById.get(id)?.code ?? 'Dept').join(', ') || 'Department'
    }
    if (a.scope_type === 'PROGRAM_CLUSTER') {
      return a.program_ids.map((id) => progById.get(id)?.code ?? 'Branch').join(' + ') || 'Branch Cluster'
    }
    if (a.scope_type === 'COURSE_SET') {
      return a.course_ids.map((id) => courseById.get(id)?.course_code ?? 'Course').join(', ') || 'Courses'
    }
    return a.scope_type
  }

  return (
    <div className="space-y-4">
      {notice && (
        <div className="flex items-center gap-2 rounded-md bg-emerald-50 border border-emerald-200 px-3 py-2 text-xs text-emerald-800">
          <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
          {notice}
        </div>
      )}
      {errorMsg && (
        <div className="flex items-center gap-2 rounded-md bg-red-50 border border-red-200 px-3 py-2 text-xs text-red-700">
          <AlertTriangle className="h-4 w-4 shrink-0 text-red-600" />
          {errorMsg}
        </div>
      )}

      {canManage && (
        <div className="rounded-lg border border-indigo-200 bg-white p-4 space-y-3 text-xs">
          <div className="border-b border-slate-100 pb-2">
            <h2 className="text-sm font-bold text-slate-900 flex items-center gap-1.5">
              <ShieldCheck className="h-4 w-4 text-indigo-600" />
              Dynamic Leadership, HOD, BOS &amp; BOE Role Allocation
            </h2>
            <p className="text-[11px] text-slate-500 mt-0.5">
              Assign Principal, Vice Principal, Academic Advisor, HOD, BOS Chair/Member, or BOE Chair/Member dynamically
              by <strong>Institution</strong>, <strong>Department</strong>, <strong>Multi-Branch Cluster</strong> (e.g.
              CSE + Allied CS/CI/CD/AI), or <strong>Specific Courses</strong> per BOS meeting resolution. Automatically
              syncs RBAC login permissions and Open-Book folder priority.
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Faculty / Executive *</label>
              <OpenBookSelect
                value={staffId}
                onChange={setStaffId}
                options={staffOptions}
                placeholder="Open department folder & pick staff..."
                searchPlaceholder="Search faculty name, code, or dept..."
              />
            </div>

            <div>
              <label className="block font-semibold text-slate-700 mb-1">Governance Role *</label>
              <select
                value={roleCode}
                onChange={(e) => {
                  const next = e.target.value as GovRoleCode
                  setRoleCode(next)
                  const def = ROLE_OPTIONS.find((r) => r.code === next)
                  if (def) setScopeType(def.defaultScope)
                }}
                className="w-full rounded-md border border-slate-300 bg-white px-2.5 py-1.5"
              >
                {ROLE_OPTIONS.map((r) => (
                  <option key={r.code} value={r.code}>
                    {r.label}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block font-semibold text-slate-700 mb-1">Jurisdiction / Scope Mode *</label>
              <select
                value={scopeType}
                onChange={(e) => setScopeType(e.target.value as ScopeType)}
                className="w-full rounded-md border border-indigo-300 bg-indigo-50/40 px-2.5 py-1.5 font-semibold text-indigo-950"
              >
                <option value="INSTITUTION">Institution-Wide</option>
                <option value="FIRST_YEAR">First Year (Sem 1 &amp; 2 All UG)</option>
                <option value="ACADEMIC_UNIT">Department(s) / Academic Unit(s)</option>
                <option value="PROGRAM_CLUSTER">Multi-Branch Cluster (e.g. CS + CI + CD + AI)</option>
                <option value="COURSE_SET">Specific Course-Wise (BOS / BOE Resolution)</option>
              </select>
            </div>
          </div>

          {scopeType === 'ACADEMIC_UNIT' && (
            <div className="rounded-md border border-slate-200 bg-slate-50 p-3 space-y-2">
              <p className="font-semibold text-slate-700">Select Department(s) ({selectedUnitIds.length} chosen):</p>
              <div className="flex flex-wrap gap-1.5">
                {units.map((u) => {
                  const active = selectedUnitIds.includes(u.id)
                  return (
                    <button
                      key={u.id}
                      type="button"
                      onClick={() => setSelectedUnitIds((prev) => toggleId(prev, u.id))}
                      className={cn(
                        'rounded-md border px-2.5 py-1 text-[11px] font-semibold transition',
                        active
                          ? 'bg-indigo-600 text-white border-indigo-600'
                          : 'bg-white text-slate-700 border-slate-300 hover:border-indigo-400'
                      )}
                    >
                      {u.code} — {u.name}
                    </button>
                  )
                })}
              </div>
            </div>
          )}

          {scopeType === 'PROGRAM_CLUSTER' && (
            <div className="rounded-md border border-slate-200 bg-slate-50 p-3 space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="font-semibold text-slate-700">
                  Select Branch / Program Cluster ({selectedProgramIds.length} chosen):
                </p>
                <button
                  type="button"
                  onClick={() => {
                    const cseCluster = programs
                      .filter((p) => ['CS', 'CSE', 'CI', 'CD', 'AI', 'AIML', 'ISE', 'IS'].includes(p.code.toUpperCase()))
                      .map((p) => p.id)
                    setSelectedProgramIds(cseCluster)
                  }}
                  className="rounded border border-indigo-300 bg-indigo-50 px-2 py-0.5 text-[10px] font-bold text-indigo-800 hover:bg-indigo-100"
                >
                  Quick Select: CSE &amp; Allied
                </button>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {programs.map((p) => {
                  const active = selectedProgramIds.includes(p.id)
                  return (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => setSelectedProgramIds((prev) => toggleId(prev, p.id))}
                      className={cn(
                        'rounded-md border px-2.5 py-1 text-[11px] font-semibold transition',
                        active
                          ? 'bg-indigo-600 text-white border-indigo-600'
                          : 'bg-white text-slate-700 border-slate-300 hover:border-indigo-400'
                      )}
                    >
                      {p.code} ({p.program_level})
                    </button>
                  )
                })}
              </div>
            </div>
          )}

          {scopeType === 'COURSE_SET' && (
            <div className="rounded-md border border-slate-200 bg-slate-50 p-3 space-y-2">
              <label className="block font-semibold text-slate-700">
                Add Specific Courses ({selectedCourseIds.length} selected):
              </label>
              <div className="flex gap-2">
                <div className="flex-1">
                  <OpenBookSelect
                    value={coursePickerId}
                    onChange={(val) => {
                      if (val && !selectedCourseIds.includes(val)) {
                        setSelectedCourseIds((prev) => [...prev, val])
                      }
                      setCoursePickerId('')
                    }}
                    options={courseOptions}
                    placeholder="Open folder & click courses to add to this BOS/BOE scope..."
                  />
                </div>
              </div>
              {selectedCourseIds.length > 0 && (
                <div className="flex flex-wrap gap-1.5 pt-1">
                  {selectedCourseIds.map((cid) => {
                    const c = courseById.get(cid)
                    return (
                      <span
                        key={cid}
                        className="inline-flex items-center gap-1 rounded-full bg-indigo-100 text-indigo-900 px-2.5 py-0.5 text-[11px] font-semibold"
                      >
                        {c?.course_code ?? cid}
                        <button
                          type="button"
                          onClick={() => setSelectedCourseIds((prev) => prev.filter((x) => x !== cid))}
                          className="text-indigo-700 hover:text-red-600"
                        >
                          ×
                        </button>
                      </span>
                    )
                  })}
                </div>
              )}
            </div>
          )}

          <div className="grid grid-cols-1 md:grid-cols-4 gap-2.5 items-end">
            <div>
              <label className="block font-medium text-slate-700 mb-1">BOS / Council Resolution Ref</label>
              <input
                type="text"
                placeholder="e.g. BOS-2026-04 / Order #12"
                value={resolutionRef}
                onChange={(e) => setResolutionRef(e.target.value)}
                className="w-full rounded border border-slate-300 px-2.5 py-1.5"
              />
            </div>
            <div>
              <label className="block font-medium text-slate-700 mb-1">Effective From</label>
              <input
                type="date"
                value={effectiveFrom}
                onChange={(e) => setEffectiveFrom(e.target.value)}
                className="w-full rounded border border-slate-300 px-2.5 py-1.5"
              />
            </div>
            <div>
              <label className="block font-medium text-slate-700 mb-1">Effective To (Optional)</label>
              <input
                type="date"
                value={effectiveTo}
                onChange={(e) => setEffectiveTo(e.target.value)}
                className="w-full rounded border border-slate-300 px-2.5 py-1.5"
              />
            </div>
            <div className="flex justify-end">
              <button
                type="button"
                disabled={createMutation.isPending}
                onClick={() => createMutation.mutate()}
                className="w-full inline-flex items-center justify-center gap-1.5 rounded-md bg-indigo-600 px-4 py-2 font-semibold text-white hover:bg-indigo-700 disabled:opacity-40"
              >
                <Plus className="h-3.5 w-3.5" />
                {createMutation.isPending ? 'Saving & Syncing RBAC...' : 'Assign Role & Sync'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Active Dynamic Role Assignments Table */}
      <div className="rounded-lg border border-slate-200 bg-white overflow-hidden">
        <div className="p-3 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2 text-xs">
          <span className="font-semibold text-slate-800">
            Active Governance Appointments ({filtered.filter((a) => a.is_active).length} active / {filtered.length} total)
          </span>
          <select
            value={roleFilter}
            onChange={(e) => setRoleFilter(e.target.value)}
            className="rounded border border-slate-300 bg-white px-2.5 py-1"
          >
            <option value="ALL">All Governance Roles</option>
            {ROLE_OPTIONS.map((r) => (
              <option key={r.code} value={r.code}>
                {r.label}
              </option>
            ))}
          </select>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50/70 text-slate-600 border-b border-slate-200">
              <tr>
                <th className="px-3 py-2.5">Faculty / Executive</th>
                <th className="px-3 py-2.5">Role</th>
                <th className="px-3 py-2.5">Dynamic Scope (Dept / Cluster / Courses)</th>
                <th className="px-3 py-2.5">Resolution &amp; Dates</th>
                <th className="px-3 py-2.5">Status</th>
                {canManage && <th className="px-3 py-2.5 text-right">Actions</th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {isLoading ? (
                <tr><td colSpan={6} className="px-4 py-8 text-center text-slate-500">Loading role assignments...</td></tr>
              ) : filtered.length === 0 ? (
                <tr><td colSpan={6} className="px-4 py-8 text-center text-slate-500">No dynamic governance role assignments created yet.</td></tr>
              ) : (
                filtered.map((a) => {
                  const st = staffById.get(a.staff_profile_id)
                  return (
                    <tr key={a.id} className={cn('hover:bg-slate-50', !a.is_active && 'opacity-60')}>
                      <td className="px-3 py-2.5">
                        <p className="font-semibold text-slate-900">{st?.full_name ?? 'Staff'}</p>
                        <p className="font-mono text-[10px] text-slate-500">
                          {st?.employee_code ?? ''} · {st?.email ?? 'No email linked'}
                        </p>
                      </td>
                      <td className="px-3 py-2.5">
                        <span className="rounded bg-indigo-50 border border-indigo-200 px-2 py-0.5 text-[10px] font-bold text-indigo-900">
                          {a.role_code}
                        </span>
                      </td>
                      <td className="px-3 py-2.5">
                        <span className="text-[10px] uppercase font-semibold text-slate-400 block">
                          {a.scope_type.replace('_', ' ')}
                        </span>
                        <span className="font-medium text-slate-800">{formatScopeSummary(a)}</span>
                      </td>
                      <td className="px-3 py-2.5 text-slate-600">
                        <p>{a.resolution_ref || '—'}</p>
                        <p className="text-[10px] text-slate-400">
                          {a.effective_from} {a.effective_to ? `→ ${a.effective_to}` : '→ Ongoing'}
                        </p>
                      </td>
                      <td className="px-3 py-2.5">
                        <span
                          className={cn(
                            'rounded-full px-2 py-0.5 text-[10px] font-bold',
                            a.is_active ? 'bg-emerald-100 text-emerald-800' : 'bg-slate-200 text-slate-600'
                          )}
                        >
                          {a.is_active ? 'ACTIVE' : 'INACTIVE'}
                        </span>
                      </td>
                      {canManage && (
                        <td className="px-3 py-2.5 text-right">
                          <div className="inline-flex items-center gap-1">
                            <button
                              type="button"
                              title="Re-sync RBAC login permissions"
                              onClick={async () => {
                                const { data } = await supabase.rpc('sync_governance_role_rbac', {
                                  p_institution_id: institutionId,
                                  p_staff_profile_id: a.staff_profile_id,
                                })
                                const r = data as { synced?: boolean; reason?: string } | null
                                setNotice(
                                  r?.synced
                                    ? `Re-synced login RBAC permissions for ${st?.full_name ?? 'staff'}.`
                                    : r?.reason || 'Sync completed.'
                                )
                              }}
                              className="p-1 rounded text-slate-400 hover:text-indigo-600 hover:bg-indigo-50"
                            >
                              <RefreshCw className="h-3.5 w-3.5" />
                            </button>
                            <button
                              type="button"
                              title={a.is_active ? 'Deactivate' : 'Reactivate'}
                              onClick={() => toggleActiveMutation.mutate(a)}
                              className="p-1 rounded text-slate-400 hover:text-amber-600 hover:bg-amber-50"
                            >
                              <Power className="h-3.5 w-3.5" />
                            </button>
                            <button
                              type="button"
                              title="Remove assignment"
                              onClick={() => {
                                if (window.confirm(`Remove ${a.role_code} assignment for ${st?.full_name ?? 'staff'}?`)) {
                                  deleteMutation.mutate(a)
                                }
                              }}
                              className="p-1 rounded text-slate-400 hover:text-red-600 hover:bg-red-50"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>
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
  )
}
