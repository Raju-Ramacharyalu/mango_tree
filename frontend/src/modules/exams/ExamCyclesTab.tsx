import { OpenBookSelect } from '@/components/OpenBookSelect'
import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Plus, Star, Edit2, Trash2, X, Check } from 'lucide-react'
import { supabase } from '@/services/supabase'
import { useAppStore } from '@/app/useAppStore'
import { resolveUserAccess } from '@/app/rbac'
import { getCurrentDefaultAcademicYear } from '@/services/institutionPolicy'
import type {
  ExamCycle,
  ExamCycleProgramScope,
  ExamCycleStatus,
  ExamCycleTerm,
  ExamCycleType,
  ExamFeeTriggerMode,
} from '@/types/exams'
import { cn } from '@/utils/cn'

const CYCLE_TYPES: ExamCycleType[] = ['REGULAR', 'ARREAR', 'SUPPLEMENTARY', 'SUMMER', 'ODE', 'MAKEUP']
const CYCLE_TERMS: ExamCycleTerm[] = ['ODD', 'EVEN', 'SUMMER', 'SPECIAL']
const PROGRAM_SCOPES: Array<{ value: ExamCycleProgramScope; label: string }> = [
  { value: 'UG', label: 'UG (Undergraduate)' },
  { value: 'PG', label: 'PG (Postgraduate)' },
  { value: 'ALL', label: 'UG & PG (All Programs)' },
  { value: 'DIPLOMA', label: 'Diploma' },
]
const CYCLE_STATUSES: ExamCycleStatus[] = [
  'DRAFT',
  'REGISTRATION_OPEN',
  'LOCKED',
  'IN_PROGRESS',
  'COMPLETED',
  'ARCHIVED',
]

const STATUS_BADGES: Record<ExamCycleStatus, string> = {
  DRAFT: 'bg-slate-100 text-slate-700',
  REGISTRATION_OPEN: 'bg-emerald-50 text-emerald-700 border border-emerald-200',
  LOCKED: 'bg-amber-50 text-amber-700 border border-amber-200',
  IN_PROGRESS: 'bg-indigo-50 text-indigo-700 border border-indigo-200',
  COMPLETED: 'bg-blue-50 text-blue-700 border border-blue-200',
  ARCHIVED: 'bg-slate-200 text-slate-600',
}

interface Props {
  institutionId: string
  cycles: ExamCycle[]
  canManage: boolean
}

interface CycleFormState {
  code: string
  name: string
  academic_year: string
  cycle_type: ExamCycleType
  term: ExamCycleTerm
  program_level: ExamCycleProgramScope
  target_program_ids: string[]
  target_semesters: number[]
  scheme_batch: string
  status: ExamCycleStatus
  fee_trigger_mode: ExamFeeTriggerMode
  enforce_attendance: boolean
  is_default_active: boolean
  registration_starts_at: string
  registration_ends_at: string
  late_fee_starts_at: string
  exam_starts_on: string
  exam_ends_on: string
}

const emptyForm = (defaultAy = getCurrentDefaultAcademicYear()): CycleFormState => ({
  code: '',
  name: '',
  academic_year: defaultAy,
  cycle_type: 'REGULAR',
  term: 'ODD',
  program_level: 'UG',
  target_program_ids: [],
  target_semesters: [1, 3, 5, 7],
  scheme_batch: '',
  status: 'REGISTRATION_OPEN',
  fee_trigger_mode: 'ARREAR_ONLY',
  enforce_attendance: false,
  is_default_active: false,
  registration_starts_at: '',
  registration_ends_at: '',
  late_fee_starts_at: '',
  exam_starts_on: '',
  exam_ends_on: '',
})

const toDateInput = (iso: string | null) => (iso ? iso.slice(0, 10) : '')

function extractError(err: unknown, fallback: string): string {
  if (err instanceof Error && err.message) return err.message
  if (err && typeof err === 'object' && 'message' in err && typeof (err as { message?: unknown }).message === 'string') {
    return String((err as { message: string }).message)
  }
  return fallback
}

export function ExamCyclesTab({ institutionId, cycles, canManage }: Props) {
  const queryClient = useQueryClient()
  const { activeExamCycleId, setActiveExamCycle, activeAcademicYear, session, platformRoles, memberships, context, previewTier } = useAppStore()
  const activeMembership = memberships.find((m) => m.institution_id === institutionId)
  const isCoe = resolveUserAccess({ platformRoles, activeMembership, context, previewTier }).isCoe
  const [showForm, setShowForm] = useState(false)
  const [editingId, setEditingId] = useState<string | null>(null)
  const [form, setForm] = useState<CycleFormState>(() => emptyForm(activeAcademicYear))
  const [formError, setFormError] = useState<string | null>(null)

  const { data: programs = [] } = useQuery<
    Array<{ id: string; code: string; name: string; program_level: string }>
  >({
    queryKey: ['exam_cycle_programs', institutionId],
    enabled: Boolean(institutionId),
    queryFn: async () => {
      const { data, error } = await supabase
        .from('programs')
        .select('id, code, name, program_level')
        .eq('institution_id', institutionId)
        .is('deleted_at', null)
        .eq('is_active', true)
        .order('code')
      if (error) throw error
      return (data ?? []) as Array<{ id: string; code: string; name: string; program_level: string }>
    },
  })

  const programsForSelectedLevel = programs.filter(
    (p) =>
      form.program_level === 'ALL' ||
      String(p.program_level ?? '').toUpperCase() === form.program_level.toUpperCase()
  )

  const toggleProgram = (programId: string) => {
    setForm((f) => ({
      ...f,
      target_program_ids: f.target_program_ids.includes(programId)
        ? f.target_program_ids.filter((id) => id !== programId)
        : [...f.target_program_ids, programId],
    }))
  }

  const handleCycleTypeChange = (nextType: ExamCycleType) => {
    let nextTerm: ExamCycleTerm = form.term
    let nextSems = form.target_semesters
    if (nextType === 'SUMMER') {
      nextTerm = 'SUMMER'
      nextSems = []
    } else if (nextType === 'ODE' || nextType === 'ARREAR' || nextType === 'SUPPLEMENTARY' || nextType === 'MAKEUP') {
      nextTerm = 'SPECIAL'
      nextSems = []
    } else if (nextType === 'REGULAR') {
      nextTerm = form.term === 'EVEN' ? 'EVEN' : 'ODD'
      if (nextSems.length === 0) {
        nextSems =
          form.program_level === 'PG'
            ? nextTerm === 'EVEN'
              ? [2, 4]
              : [1, 3]
            : nextTerm === 'EVEN'
              ? [2, 4, 6, 8]
              : [1, 3, 5, 7]
      }
    }
    setForm((f) => ({ ...f, cycle_type: nextType, term: nextTerm, target_semesters: nextSems }))
  }

  const handleTermChange = (nextTerm: ExamCycleTerm) => {
    let nextSems = form.target_semesters
    if (form.cycle_type === 'REGULAR') {
      if (nextTerm === 'ODD') nextSems = form.program_level === 'PG' ? [1, 3] : [1, 3, 5, 7]
      else if (nextTerm === 'EVEN') nextSems = form.program_level === 'PG' ? [2, 4] : [2, 4, 6, 8]
    }
    setForm((f) => ({ ...f, term: nextTerm, target_semesters: nextSems }))
  }

  const handleProgramLevelChange = (nextLevel: ExamCycleProgramScope) => {
    let nextSems = form.target_semesters
    if (form.cycle_type === 'REGULAR') {
      if (nextLevel === 'PG') nextSems = form.term === 'EVEN' ? [2, 4] : [1, 3]
      else if (nextLevel === 'UG' || nextLevel === 'ALL') nextSems = form.term === 'EVEN' ? [2, 4, 6, 8] : [1, 3, 5, 7]
    }
    const allowedIds = new Set(
      programs
        .filter((p) => nextLevel === 'ALL' || String(p.program_level ?? '').toUpperCase() === nextLevel.toUpperCase())
        .map((p) => p.id)
    )
    setForm((f) => ({
      ...f,
      program_level: nextLevel,
      target_program_ids: f.target_program_ids.filter((id) => allowedIds.has(id)),
      target_semesters: nextSems,
    }))
  }

  const toggleSemester = (sem: number) => {
    setForm((f) => ({
      ...f,
      target_semesters: f.target_semesters.includes(sem)
        ? f.target_semesters.filter((s) => s !== sem)
        : [...f.target_semesters, sem].sort((a, b) => a - b),
    }))
  }

  const saveMutation = useMutation({
    mutationFn: async () => {
      const code = form.code.trim().toUpperCase()
      const name = form.name.trim()
      const academicYear = form.academic_year.trim()
      if (!code || !name || !academicYear) {
        throw new Error('Cycle code, name, and academic year are required.')
      }
      if (form.cycle_type === 'REGULAR' && form.target_semesters.length === 0) {
        throw new Error('Select at least one target semester for a REGULAR exam cycle.')
      }

      if (form.is_default_active) {
        const { error: clearErr } = await supabase
          .from('exam_cycles')
          .update({ is_default_active: false, updated_by: session?.user.id ?? null })
          .eq('institution_id', institutionId)
          .eq('is_default_active', true)
          .is('deleted_at', null)
        if (clearErr) throw clearErr
      }

      const parsedScheme = form.scheme_batch.trim() ? Number(form.scheme_batch.trim()) : null
      if (parsedScheme !== null && (Number.isNaN(parsedScheme) || parsedScheme < 15 || parsedScheme > 99)) {
        throw new Error('Scheme Batch must be a 2-digit year like 22, 25, or 26 (or leave blank for All Schemes).')
      }

      const payload = {
        institution_id: institutionId,
        code,
        name,
        academic_year: academicYear,
        cycle_type: form.cycle_type,
        term: form.term,
        program_level: form.program_level,
        target_program_ids: form.target_program_ids.length > 0 ? form.target_program_ids : null,
        target_semesters: form.target_semesters.length > 0 ? form.target_semesters : null,
        scheme_batch: parsedScheme,
        status: form.status,
        fee_trigger_mode: form.fee_trigger_mode,
        ...(isCoe ? { enforce_attendance: form.enforce_attendance } : {}),
        is_default_active: form.is_default_active,
        registration_starts_at: form.registration_starts_at
          ? new Date(`${form.registration_starts_at}T00:00:00+05:30`).toISOString()
          : null,
        registration_ends_at: form.registration_ends_at
          ? new Date(`${form.registration_ends_at}T23:59:59+05:30`).toISOString()
          : null,
        late_fee_starts_at: form.late_fee_starts_at
          ? new Date(`${form.late_fee_starts_at}T00:00:00+05:30`).toISOString()
          : null,
        exam_starts_on: form.exam_starts_on || null,
        exam_ends_on: form.exam_ends_on || null,
        updated_by: session?.user.id ?? null,
      }

      if (editingId) {
        const { data, error } = await supabase
          .from('exam_cycles')
          .update(payload)
          .eq('id', editingId)
          .select('id')
          .single()
        if (error) throw error
        return data.id as string
      }

      const { data, error } = await supabase
        .from('exam_cycles')
        .insert({ ...payload, created_by: session?.user.id ?? null })
        .select('id')
        .single()
      if (error) throw error
      return data.id as string
    },
    onSuccess: (cycleId) => {
      queryClient.invalidateQueries({ queryKey: ['exam_cycles', institutionId] })
      if (form.is_default_active || !activeExamCycleId) {
        setActiveExamCycle(cycleId)
      }
      setShowForm(false)
      setEditingId(null)
      setForm(emptyForm(activeAcademicYear))
      setFormError(null)
    },
    onError: (err) => {
      setFormError(extractError(err, 'Failed to save exam cycle'))
    },
  })

  const setDefaultMutation = useMutation({
    mutationFn: async (cycleId: string) => {
      const { error: clearErr } = await supabase
        .from('exam_cycles')
        .update({ is_default_active: false, updated_by: session?.user.id ?? null })
        .eq('institution_id', institutionId)
        .eq('is_default_active', true)
        .is('deleted_at', null)
      if (clearErr) throw clearErr

      const { error } = await supabase
        .from('exam_cycles')
        .update({ is_default_active: true, updated_by: session?.user.id ?? null })
        .eq('id', cycleId)
      if (error) throw error
      return cycleId
    },
    onSuccess: (cycleId) => {
      queryClient.invalidateQueries({ queryKey: ['exam_cycles', institutionId] })
      setActiveExamCycle(cycleId)
    },
  })

  const statusMutation = useMutation({
    mutationFn: async ({ id, status }: { id: string; status: ExamCycleStatus }) => {
      const { error } = await supabase
        .from('exam_cycles')
        .update({ status, updated_by: session?.user.id ?? null })
        .eq('id', id)
      if (error) throw error
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['exam_cycles', institutionId] })
    },
  })

  const feeModeMutation = useMutation({
    mutationFn: async ({
      id,
      fee_trigger_mode,
      autoOpen,
    }: {
      id: string
      fee_trigger_mode: ExamFeeTriggerMode
      autoOpen?: boolean
    }) => {
      const patch: Record<string, unknown> = {
        fee_trigger_mode,
        updated_by: session?.user.id ?? null,
      }
      if (autoOpen) patch.status = 'REGISTRATION_OPEN'
      const { error } = await supabase.from('exam_cycles').update(patch).eq('id', id)
      if (error) throw error
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['exam_cycles', institutionId] })
      queryClient.invalidateQueries({ queryKey: ['student_exam_application_ctx', institutionId] })
    },
  })

  const attendanceToggleMutation = useMutation({
    mutationFn: async ({ id, enforce_attendance }: { id: string; enforce_attendance: boolean }) => {
      const { error } = await supabase
        .from('exam_cycles')
        .update({ enforce_attendance, updated_by: session?.user.id ?? null })
        .eq('id', id)
      if (error) throw error
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['exam_cycles', institutionId] })
      queryClient.invalidateQueries({ queryKey: ['student_exam_application_ctx', institutionId] })
    },
  })

  const deleteMutation = useMutation({
    mutationFn: async (cycleId: string) => {
      const { error } = await supabase
        .from('exam_cycles')
        .update({ deleted_at: new Date().toISOString(), is_default_active: false })
        .eq('id', cycleId)
      if (error) throw error
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['exam_cycles', institutionId] })
    },
  })

  const openCreate = () => {
    setEditingId(null)
    setForm({ ...emptyForm(activeAcademicYear), is_default_active: cycles.length === 0 })
    setFormError(null)
    setShowForm(true)
  }

  const openEdit = (cycle: ExamCycle) => {
    setEditingId(cycle.id)
    setForm({
      code: cycle.code,
      name: cycle.name,
      academic_year: cycle.academic_year,
      cycle_type: cycle.cycle_type,
      term: cycle.term ?? (cycle.cycle_type === 'SUMMER' ? 'SUMMER' : cycle.cycle_type === 'REGULAR' ? 'ODD' : 'SPECIAL'),
      program_level: cycle.program_level ?? 'ALL',
      target_program_ids: Array.isArray(cycle.target_program_ids) ? cycle.target_program_ids : [],
      target_semesters: Array.isArray(cycle.target_semesters) ? cycle.target_semesters : [],
      scheme_batch: cycle.scheme_batch != null ? String(cycle.scheme_batch) : '',
      status: cycle.status,
      fee_trigger_mode: cycle.fee_trigger_mode ?? 'ARREAR_ONLY',
      enforce_attendance: Boolean(cycle.enforce_attendance),
      is_default_active: cycle.is_default_active,
      registration_starts_at: toDateInput(cycle.registration_starts_at),
      registration_ends_at: toDateInput(cycle.registration_ends_at),
      late_fee_starts_at: toDateInput(cycle.late_fee_starts_at),
      exam_starts_on: cycle.exam_starts_on ?? '',
      exam_ends_on: cycle.exam_ends_on ?? '',
    })
    setFormError(null)
    setShowForm(true)
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold text-slate-900">Examination Cycles</h2>
          <p className="text-xs text-slate-500">
            Manage Regular, Arrear, Summer, and On-Demand (ODE) sessions scoped by UG/PG, Term Parity, Target
            Semesters, and Scheme.
          </p>
        </div>
        {canManage && (
          <button
            type="button"
            onClick={openCreate}
            className="inline-flex items-center gap-1.5 rounded-md bg-indigo-600 px-3 py-2 text-xs font-medium text-white hover:bg-indigo-700"
          >
            <Plus className="h-4 w-4" />
            New Exam Cycle
          </button>
        )}
      </div>

      {showForm && (
        <div className="rounded-lg border border-indigo-200 bg-white p-4 shadow-sm space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-semibold text-slate-900">
              {editingId ? 'Edit Exam Cycle' : 'Create Exam Cycle'}
            </h3>
            <button
              type="button"
              onClick={() => setShowForm(false)}
              className="p-1 text-slate-400 hover:text-slate-600"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          {formError && (
            <div className="rounded-md bg-red-50 border border-red-200 px-3 py-2 text-xs text-red-700">
              {formError}
            </div>
          )}

          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Cycle Code *</label>
              <input
                type="text"
                placeholder="e.g. DEC2026_UG_ODD or NOV2026_ODE"
                value={form.code}
                onChange={(e) => setForm({ ...form, code: e.target.value })}
                className="w-full rounded-md border border-slate-300 px-2.5 py-1.5 text-sm"
              />
            </div>
            <div className="md:col-span-2">
              <label className="block text-xs font-medium text-slate-700 mb-1">Cycle Name *</label>
              <input
                type="text"
                placeholder="e.g. ODD Semester End Examination — UG Dec 2026 / Jan 2027"
                value={form.name}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
                className="w-full rounded-md border border-slate-300 px-2.5 py-1.5 text-sm"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Academic Year *</label>
              <input
                type="text"
                placeholder="YYYY-YY"
                value={form.academic_year}
                onChange={(e) => setForm({ ...form, academic_year: e.target.value })}
                className="w-full rounded-md border border-slate-300 px-2.5 py-1.5 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Cycle Type</label>
              <OpenBookSelect
                value={form.cycle_type}
                onChange={(v) => v && handleCycleTypeChange(v as ExamCycleType)}
                options={CYCLE_TYPES.map((t) => ({ value: t, label: t, folder: 'Exam Cycle Types' }))}
                allowClear={false}
                searchPlaceholder="Search cycle type..."
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Term / Semester Parity</label>
              <OpenBookSelect
                value={form.term}
                onChange={(v) => v && handleTermChange(v as ExamCycleTerm)}
                options={CYCLE_TERMS.map((t) => ({
                  value: t,
                  label:
                    t === 'ODD'
                      ? 'ODD Semester'
                      : t === 'EVEN'
                        ? 'EVEN Semester'
                        : t === 'SUMMER'
                          ? 'SUMMER Term'
                          : 'SPECIAL (Any Term / ODE / Arrear)',
                  folder: 'Term / Semester Parity',
                }))}
                allowClear={false}
                searchPlaceholder="Search term..."
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Program Level (UG / PG)</label>
              <OpenBookSelect
                value={form.program_level}
                onChange={(v) => v && handleProgramLevelChange(v as ExamCycleProgramScope)}
                options={PROGRAM_SCOPES.map((ps) => ({
                  value: ps.value,
                  label: ps.label,
                  folder: 'Program Scope',
                }))}
                allowClear={false}
                searchPlaceholder="Search level..."
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Scheme Batch <span className="font-normal text-slate-400">(blank = All)</span>
              </label>
              <input
                type="number"
                placeholder="All Schemes (or 25 / 26)"
                value={form.scheme_batch}
                onChange={(e) => setForm({ ...form, scheme_batch: e.target.value })}
                className="w-full rounded-md border border-slate-300 px-2.5 py-1.5 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Workflow Status</label>
              <OpenBookSelect
                value={form.status}
                onChange={(v) => v && setForm({ ...form, status: v as ExamCycleStatus })}
                options={CYCLE_STATUSES.map((s) => ({
                  value: s,
                  label: s.replace('_', ' '),
                  folder: 'Workflow Status',
                }))}
                allowClear={false}
                searchPlaceholder="Search status..."
              />
            </div>

            {/* Exam Fee Trigger Mode (Arrear-Only vs Both Regular + Arrear) */}
            <div className="md:col-span-3 rounded-md border border-indigo-200 bg-indigo-50/40 p-3 space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label className="text-xs font-semibold text-indigo-950">
                  Student &amp; Front Office Exam Fee Trigger Mode *
                </label>
                <span className="text-[11px] text-slate-600">
                  Applies to combined Regular + Arrear exam applications when status is REGISTRATION OPEN
                </span>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setForm((f) => ({ ...f, fee_trigger_mode: 'ARREAR_ONLY', status: f.status === 'DRAFT' ? 'REGISTRATION_OPEN' : f.status }))}
                  className={cn(
                    'rounded-lg border p-2.5 text-left transition',
                    form.fee_trigger_mode === 'ARREAR_ONLY'
                      ? 'border-indigo-600 bg-white ring-2 ring-indigo-500/20'
                      : 'border-slate-200 bg-white/70 hover:border-indigo-300'
                  )}
                >
                  <p className="text-xs font-bold text-slate-900">1. Only Arrear Fees Trigger</p>
                  <p className="text-[11px] text-slate-500 mt-0.5">
                    Auto-opens &amp; auto-approves Regular subjects at ₹0 (covered in college fees); triggers Fee
                    Challans strictly for selected Arrear / Backlog subjects. Tuition dues clearance is managed
                    independently by Accounts Dept.
                  </p>
                </button>
                <button
                  type="button"
                  onClick={() => setForm({ ...form, fee_trigger_mode: 'BOTH_REGULAR_AND_ARREAR' })}
                  className={cn(
                    'rounded-lg border p-2.5 text-left transition',
                    form.fee_trigger_mode === 'BOTH_REGULAR_AND_ARREAR'
                      ? 'border-indigo-600 bg-white ring-2 ring-indigo-500/20'
                      : 'border-slate-200 bg-white/70 hover:border-indigo-300'
                  )}
                >
                  <p className="text-xs font-bold text-slate-900">2. Both Regular &amp; Arrear Fees Trigger</p>
                  <p className="text-[11px] text-slate-500 mt-0.5">
                    Bills Regular subjects (1st-attempt fee) + any selected Arrear subjects (re-attempt fee) together
                    in one combined application &amp; Fee Challan.
                  </p>
                </button>
              </div>
            </div>

            {/* COE-Only Attendance Enforcement Toggle */}
            <div className="md:col-span-3 rounded-md border border-slate-200 bg-white p-3 flex flex-wrap items-center justify-between gap-3">
              <div>
                <p className="text-xs font-semibold text-slate-900">
                  Attendance Eligibility Enforcement{' '}
                  <span className="ml-1 rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-bold text-slate-700">
                    COE ONLY
                  </span>
                </p>
                <p className="text-[11px] text-slate-500 mt-0.5">
                  When ON, Regular subjects below the institutional attendance cutoff are detained on Hall Tickets
                  (Arrear subjects are never blocked by classroom attendance).
                </p>
              </div>
              {isCoe ? (
                <div className="inline-flex rounded-md border border-slate-300 bg-slate-50 p-0.5 text-xs font-bold">
                  <button
                    type="button"
                    onClick={() => setForm({ ...form, enforce_attendance: false })}
                    className={cn(
                      'rounded px-3 py-1 transition',
                      !form.enforce_attendance ? 'bg-slate-800 text-white' : 'text-slate-600 hover:text-slate-900'
                    )}
                  >
                    Attendance OFF
                  </button>
                  <button
                    type="button"
                    onClick={() => setForm({ ...form, enforce_attendance: true })}
                    className={cn(
                      'rounded px-3 py-1 transition',
                      form.enforce_attendance ? 'bg-emerald-600 text-white' : 'text-slate-600 hover:text-slate-900'
                    )}
                  >
                    Enforce Attendance ON
                  </button>
                </div>
              ) : (
                <span className="rounded-full bg-slate-100 px-2.5 py-1 text-[11px] font-semibold text-slate-600">
                  {form.enforce_attendance ? 'Attendance ON (COE Locked)' : 'Attendance OFF (COE Locked)'}
                </span>
              )}
            </div>

            {/* Target Programs Selector (e.g. MCA, MBA, M.Tech, or specific UG branches) */}
            <div className="md:col-span-3 rounded-md border border-slate-200 bg-slate-50/70 p-3 space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label className="text-xs font-semibold text-slate-700">
                  Specific Programs ({form.program_level}){' '}
                  <span className="font-normal text-slate-500">
                    (
                    {form.target_program_ids.length === 0
                      ? `All ${form.program_level} Programs eligible`
                      : `${form.target_program_ids.length} selected`}
                    )
                  </span>
                </label>
                <div className="flex flex-wrap gap-1.5 text-[11px]">
                  {programsForSelectedLevel.length > 0 && (
                    <button
                      type="button"
                      onClick={() =>
                        setForm((f) => ({
                          ...f,
                          target_program_ids: programsForSelectedLevel.map((p) => p.id),
                        }))
                      }
                      className="rounded border border-slate-300 bg-white px-2 py-0.5 text-slate-700 hover:bg-indigo-50"
                    >
                      Select All ({programsForSelectedLevel.length})
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setForm((f) => ({ ...f, target_program_ids: [] }))}
                    className="rounded border border-slate-300 bg-white px-2 py-0.5 text-slate-700 hover:bg-amber-50"
                  >
                    All {form.program_level} (Clear)
                  </button>
                </div>
              </div>
              {programsForSelectedLevel.length === 0 ? (
                <p className="text-[11px] text-slate-500">
                  No active programs found under {form.program_level}. Add programs in Academics → Programs.
                </p>
              ) : (
                <div className="flex flex-wrap gap-1.5">
                  {programsForSelectedLevel.map((prog) => {
                    const active = form.target_program_ids.includes(prog.id)
                    return (
                      <button
                        key={prog.id}
                        type="button"
                        onClick={() => toggleProgram(prog.id)}
                        title={prog.name}
                        className={cn(
                          'rounded-md px-2.5 py-1 text-xs font-semibold border transition',
                          active
                            ? 'bg-emerald-600 text-white border-emerald-600'
                            : 'bg-white text-slate-700 border-slate-300 hover:border-emerald-400'
                        )}
                      >
                        {prog.code}
                        <span className={cn('ml-1 font-normal text-[10px]', active ? 'text-emerald-100' : 'text-slate-400')}>
                          · {prog.name.length > 26 ? `${prog.name.slice(0, 26)}…` : prog.name}
                        </span>
                      </button>
                    )
                  })}
                </div>
              )}
            </div>

            {/* Target Semesters Selector */}
            <div className="md:col-span-3 rounded-md border border-slate-200 bg-slate-50/70 p-3 space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label className="text-xs font-semibold text-slate-700">
                  Target Semesters{' '}
                  <span className="font-normal text-slate-500">
                    ({form.target_semesters.length === 0 ? 'All Semesters eligible' : `Sem ${form.target_semesters.join(', ')}`})
                  </span>
                </label>
                <div className="flex flex-wrap gap-1.5 text-[11px]">
                  <button
                    type="button"
                    onClick={() => setForm({ ...form, target_semesters: [1, 3, 5, 7] })}
                    className="rounded border border-slate-300 bg-white px-2 py-0.5 text-slate-700 hover:bg-indigo-50"
                  >
                    UG Odd (1,3,5,7)
                  </button>
                  <button
                    type="button"
                    onClick={() => setForm({ ...form, target_semesters: [2, 4, 6, 8] })}
                    className="rounded border border-slate-300 bg-white px-2 py-0.5 text-slate-700 hover:bg-indigo-50"
                  >
                    UG Even (2,4,6,8)
                  </button>
                  <button
                    type="button"
                    onClick={() => setForm({ ...form, target_semesters: [1, 3] })}
                    className="rounded border border-slate-300 bg-white px-2 py-0.5 text-slate-700 hover:bg-indigo-50"
                  >
                    PG Odd (1,3)
                  </button>
                  <button
                    type="button"
                    onClick={() => setForm({ ...form, target_semesters: [2, 4] })}
                    className="rounded border border-slate-300 bg-white px-2 py-0.5 text-slate-700 hover:bg-indigo-50"
                  >
                    PG Even (2,4)
                  </button>
                  <button
                    type="button"
                    onClick={() => setForm({ ...form, target_semesters: [] })}
                    className="rounded border border-slate-300 bg-white px-2 py-0.5 text-slate-700 hover:bg-amber-50"
                  >
                    All Sems (Clear)
                  </button>
                </div>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {[1, 2, 3, 4, 5, 6, 7, 8].map((sem) => {
                  const active = form.target_semesters.includes(sem)
                  return (
                    <button
                      key={sem}
                      type="button"
                      onClick={() => toggleSemester(sem)}
                      className={cn(
                        'rounded-md px-3 py-1 text-xs font-semibold border transition',
                        active
                          ? 'bg-indigo-600 text-white border-indigo-600'
                          : 'bg-white text-slate-600 border-slate-300 hover:border-indigo-400'
                      )}
                    >
                      Sem {sem}
                    </button>
                  )
                })}
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Registration Opens</label>
              <input
                type="date"
                value={form.registration_starts_at}
                onChange={(e) => setForm({ ...form, registration_starts_at: e.target.value })}
                className="w-full rounded-md border border-slate-300 px-2.5 py-1.5 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Late Fee Starts</label>
              <input
                type="date"
                value={form.late_fee_starts_at}
                onChange={(e) => setForm({ ...form, late_fee_starts_at: e.target.value })}
                className="w-full rounded-md border border-slate-300 px-2.5 py-1.5 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Registration Closes</label>
              <input
                type="date"
                value={form.registration_ends_at}
                onChange={(e) => setForm({ ...form, registration_ends_at: e.target.value })}
                className="w-full rounded-md border border-slate-300 px-2.5 py-1.5 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Exam Start Date</label>
              <input
                type="date"
                value={form.exam_starts_on}
                onChange={(e) => setForm({ ...form, exam_starts_on: e.target.value })}
                className="w-full rounded-md border border-slate-300 px-2.5 py-1.5 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Exam End Date</label>
              <input
                type="date"
                value={form.exam_ends_on}
                onChange={(e) => setForm({ ...form, exam_ends_on: e.target.value })}
                className="w-full rounded-md border border-slate-300 px-2.5 py-1.5 text-sm"
              />
            </div>
            <div className="flex items-end">
              <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-700 pb-2">
                <input
                  type="checkbox"
                  checked={form.is_default_active}
                  onChange={(e) => setForm({ ...form, is_default_active: e.target.checked })}
                  className="rounded border-slate-300 text-indigo-600"
                />
                Set as Default Active Cycle
              </label>
            </div>
          </div>

          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setShowForm(false)}
              className="rounded-md border border-slate-300 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={saveMutation.isPending}
              onClick={() => saveMutation.mutate()}
              className="inline-flex items-center gap-1.5 rounded-md bg-indigo-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-indigo-700 disabled:opacity-50"
            >
              <Check className="h-3.5 w-3.5" />
              {saveMutation.isPending ? 'Saving...' : 'Save Exam Cycle'}
            </button>
          </div>
        </div>
      )}

      <div className="rounded-lg border border-slate-200 bg-white overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
              <tr>
                <th className="px-4 py-2.5 font-semibold">Cycle</th>
                <th className="px-4 py-2.5 font-semibold">Scope (Type / UG-PG / Sem)</th>
                <th className="px-4 py-2.5 font-semibold">Registration Window</th>
                <th className="px-4 py-2.5 font-semibold">Exam Dates</th>
                <th className="px-4 py-2.5 font-semibold">Status</th>
                <th className="px-4 py-2.5 font-semibold text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {cycles.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-4 py-8 text-center text-slate-500">
                    No exam cycles configured yet. Create your first Regular, Arrear, Summer, or ODE cycle above.
                  </td>
                </tr>
              ) : (
                cycles.map((cycle) => {
                  const isSelected = cycle.id === activeExamCycleId
                  const semsLabel =
                    Array.isArray(cycle.target_semesters) && cycle.target_semesters.length > 0
                      ? `Sem ${cycle.target_semesters.join(', ')}`
                      : 'All Sems'
                  return (
                    <tr
                      key={cycle.id}
                      className={cn('hover:bg-slate-50', isSelected && 'bg-indigo-50/40')}
                    >
                      <td className="px-4 py-3">
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => setActiveExamCycle(cycle.id)}
                            className="font-semibold text-slate-900 hover:text-indigo-600 text-left"
                          >
                            {cycle.code}
                          </button>
                          {cycle.is_default_active && (
                            <span className="inline-flex items-center gap-0.5 rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-semibold text-amber-800">
                              <Star className="h-2.5 w-2.5 fill-amber-500 text-amber-500" />
                              Default
                            </span>
                          )}
                          {isSelected && (
                            <span className="rounded bg-indigo-100 px-1.5 py-0.5 text-[10px] font-medium text-indigo-700">
                              Selected
                            </span>
                          )}
                        </div>
                        <p className="text-slate-500 mt-0.5">{cycle.name}</p>
                      </td>
                      <td className="px-4 py-3">
                        <div className="flex flex-wrap items-center gap-1">
                          <span className="rounded bg-slate-100 px-1.5 py-0.5 font-semibold text-slate-700">
                            {cycle.cycle_type}
                          </span>
                          {cycle.term && (
                            <span className="rounded bg-indigo-50 px-1.5 py-0.5 font-semibold text-indigo-800">
                              {cycle.term}
                            </span>
                          )}
                          <span className="rounded bg-emerald-50 px-1.5 py-0.5 font-semibold text-emerald-800">
                            {cycle.program_level ?? 'ALL'}
                          </span>
                          {Array.isArray(cycle.target_program_ids) &&
                            cycle.target_program_ids.length > 0 &&
                            cycle.target_program_ids.map((pid) => {
                              const pr = programs.find((p) => p.id === pid)
                              return (
                                <span
                                  key={pid}
                                  className="rounded bg-teal-50 border border-teal-200 px-1.5 py-0.5 font-bold text-teal-900"
                                  title={pr?.name}
                                >
                                  {pr?.code ?? 'PROG'}
                                </span>
                              )
                            })}
                          {cycle.scheme_batch != null && (
                            <span className="rounded bg-amber-50 px-1.5 py-0.5 font-semibold text-amber-800">
                              {cycle.scheme_batch}S
                            </span>
                          )}
                        </div>
                        <p className="text-slate-500 mt-1">
                          AY {cycle.academic_year} · {semsLabel}
                        </p>
                        <div className="mt-1.5 flex flex-wrap items-center gap-1">
                          {canManage ? (
                            <button
                              type="button"
                              disabled={feeModeMutation.isPending}
                              onClick={() => {
                                const nextMode: ExamFeeTriggerMode =
                                  (cycle.fee_trigger_mode ?? 'ARREAR_ONLY') === 'ARREAR_ONLY'
                                    ? 'BOTH_REGULAR_AND_ARREAR'
                                    : 'ARREAR_ONLY'
                                feeModeMutation.mutate({
                                  id: cycle.id,
                                  fee_trigger_mode: nextMode,
                                  autoOpen: nextMode === 'ARREAR_ONLY' && cycle.status === 'DRAFT',
                                })
                              }}
                              title="Click to toggle between Only Arrear Fees Trigger and Both Regular + Arrear Fees Trigger"
                              className={cn(
                                'rounded-full px-2 py-0.5 text-[10px] font-bold border transition',
                                (cycle.fee_trigger_mode ?? 'ARREAR_ONLY') === 'BOTH_REGULAR_AND_ARREAR'
                                  ? 'bg-violet-50 text-violet-800 border-violet-200 hover:bg-violet-100'
                                  : 'bg-amber-50 text-amber-900 border-amber-200 hover:bg-amber-100'
                              )}
                            >
                              {(cycle.fee_trigger_mode ?? 'ARREAR_ONLY') === 'BOTH_REGULAR_AND_ARREAR'
                                ? 'Fee Trigger: Regular + Arrear'
                                : 'Fee Trigger: Arrear Only (Reg ₹0)'}
                            </button>
                          ) : (
                            <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-semibold text-slate-700">
                              {(cycle.fee_trigger_mode ?? 'ARREAR_ONLY') === 'BOTH_REGULAR_AND_ARREAR'
                                ? 'Fee: Regular + Arrear'
                                : 'Fee: Arrear Only'}
                            </span>
                          )}
                          {isCoe ? (
                            <button
                              type="button"
                              disabled={attendanceToggleMutation.isPending}
                              onClick={() =>
                                attendanceToggleMutation.mutate({
                                  id: cycle.id,
                                  enforce_attendance: !Boolean(cycle.enforce_attendance),
                                })
                              }
                              title="COE Only: Toggle Attendance Eligibility Enforcement for this cycle"
                              className={cn(
                                'rounded-full px-2 py-0.5 text-[10px] font-bold border transition',
                                cycle.enforce_attendance
                                  ? 'bg-emerald-50 text-emerald-800 border-emerald-200 hover:bg-emerald-100'
                                  : 'bg-slate-100 text-slate-600 border-slate-200 hover:bg-slate-200'
                              )}
                            >
                              {cycle.enforce_attendance ? 'Attendance: ON' : 'Attendance: OFF'}
                            </button>
                          ) : (
                            <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-semibold text-slate-600">
                              {cycle.enforce_attendance ? 'Attendance: ON' : 'Attendance: OFF'}
                            </span>
                          )}
                          {cycle.status === 'REGISTRATION_OPEN' && (
                            <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-bold text-emerald-800">
                              Portal Open
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="px-4 py-3 text-slate-600">
                        {cycle.registration_starts_at || cycle.registration_ends_at ? (
                          <span>
                            {toDateInput(cycle.registration_starts_at) || '—'} to{' '}
                            {toDateInput(cycle.registration_ends_at) || '—'}
                          </span>
                        ) : (
                          <span className="text-slate-400">Not scheduled</span>
                        )}
                      </td>
                      <td className="px-4 py-3 text-slate-600">
                        {cycle.exam_starts_on || cycle.exam_ends_on ? (
                          <span>
                            {cycle.exam_starts_on || '—'} to {cycle.exam_ends_on || '—'}
                          </span>
                        ) : (
                          <span className="text-slate-400">TBD</span>
                        )}
                      </td>
                      <td className="px-4 py-3">
                        {canManage ? (
                          <OpenBookSelect
                            value={cycle.status}
                            onChange={(v) =>
                              v &&
                              statusMutation.mutate({
                                id: cycle.id,
                                status: v as ExamCycleStatus,
                              })
                            }
                            options={CYCLE_STATUSES.map((s) => ({
                              value: s,
                              label: s.replace('_', ' '),
                              folder: 'Cycle Workflow Status',
                            }))}
                            allowClear={false}
                            className="min-w-[155px]"
                            searchPlaceholder="Change status..."
                          />
                        ) : (
                          <span
                            className={cn(
                              'inline-block rounded-full px-2.5 py-0.5 text-[11px] font-medium',
                              STATUS_BADGES[cycle.status]
                            )}
                          >
                            {cycle.status.replace('_', ' ')}
                          </span>
                        )}
                      </td>
                      <td className="px-4 py-3 text-right">
                        <div className="inline-flex items-center gap-1">
                          {canManage && !cycle.is_default_active && (
                            <button
                              type="button"
                              title="Set as Default Active Cycle"
                              onClick={() => setDefaultMutation.mutate(cycle.id)}
                              className="p-1.5 rounded text-slate-400 hover:text-amber-600 hover:bg-amber-50"
                            >
                              <Star className="h-3.5 w-3.5" />
                            </button>
                          )}
                          {canManage && (
                            <>
                              <button
                                type="button"
                                title="Edit cycle"
                                onClick={() => openEdit(cycle)}
                                className="p-1.5 rounded text-slate-400 hover:text-indigo-600 hover:bg-indigo-50"
                              >
                                <Edit2 className="h-3.5 w-3.5" />
                              </button>
                              <button
                                type="button"
                                title="Archive / Remove cycle"
                                onClick={() => {
                                  if (window.confirm(`Remove exam cycle ${cycle.code}?`)) {
                                    deleteMutation.mutate(cycle.id)
                                  }
                                }}
                                className="p-1.5 rounded text-slate-400 hover:text-red-600 hover:bg-red-50"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            </>
                          )}
                        </div>
                      </td>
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
