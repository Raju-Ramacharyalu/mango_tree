import { useMemo, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  Users,
  Plus,
  CheckCircle2,
  AlertTriangle,
  Sparkles,
  UserPlus,
  Trash2,
  Save,
  ShieldCheck,
} from 'lucide-react'
import { supabase } from '@/services/supabase'
import { useAppStore } from '@/app/useAppStore'
import type { GovernanceStaffRow, GovernanceUnitRow } from '@/types/governance'
import { cn } from '@/utils/cn'

type CadreDesignation =
  | 'Professor'
  | 'Associate Professor'
  | 'Assistant Professor'
  | 'Lab Instructor / Technical Staff'

type VacancyStatus =
  | 'DRAFT'
  | 'SUBMITTED'
  | 'PRINCIPAL_APPROVED'
  | 'HR_SOURCING'
  | 'INTERVIEWING'
  | 'OFFERED'
  | 'FILLED'
  | 'REJECTED'

interface CadreNormRow {
  id: string
  academic_year: string
  academic_unit_id: string
  sanctioned_intake: number
  program_years: number
  sfr_denominator: number
  required_professors: number
  required_assoc_professors: number
  required_asst_professors: number
  required_technical_staff: number
  required_phd_count: number
  notes: string | null
}

interface VacancyRow {
  id: string
  academic_year: string
  academic_unit_id: string
  designation: CadreDesignation
  specialization: string
  positions_count: number
  justification: string | null
  status: VacancyStatus
  approved_at: string | null
  hr_notes: string | null
  created_at: string
}

interface Props {
  institutionId: string
  academicYear: string
  units: GovernanceUnitRow[]
  staff: GovernanceStaffRow[]
  scopedUnitId: string | null
  canManageNorms: boolean
  canApproveVacancies: boolean
}

function classifyDesignation(raw: string): CadreDesignation {
  const d = (raw || '').toLowerCase()
  if (d.includes('associate') || d.includes('assoc')) return 'Associate Professor'
  if (d.includes('assistant') || d.includes('asst')) return 'Assistant Professor'
  if (d.includes('prof') || d.includes('hod') || d.includes('dean') || d.includes('principal')) return 'Professor'
  return 'Lab Instructor / Technical Staff'
}

export function CadreComplianceTab({
  institutionId,
  academicYear,
  units,
  staff,
  scopedUnitId,
  canManageNorms,
  canApproveVacancies,
}: Props) {
  const queryClient = useQueryClient()
  const { session } = useAppStore()

  const [subTab, setSubTab] = useState<'MATRIX' | 'VACANCIES'>('MATRIX')
  const [notice, setNotice] = useState<string | null>(null)
  const [errorMsg, setErrorMsg] = useState<string | null>(null)

  // Norm form state
  const [normUnitId, setNormUnitId] = useState(scopedUnitId ?? units[0]?.id ?? '')
  const [intake, setIntake] = useState('60')
  const [progYears, setProgYears] = useState('4')
  const [sfrDenom, setSfrDenom] = useState('20')
  const [reqProf, setReqProf] = useState('1')
  const [reqAssoc, setReqAssoc] = useState('2')
  const [reqAsst, setReqAsst] = useState('9')
  const [reqTech, setReqTech] = useState('2')
  const [reqPhd, setReqPhd] = useState('2')

  // Vacancy Requisition form
  const [vacUnitId, setVacUnitId] = useState(scopedUnitId ?? units[0]?.id ?? '')
  const [vacDesig, setVacDesig] = useState<CadreDesignation>('Assistant Professor')
  const [vacSpec, setVacSpec] = useState('')
  const [vacCount, setVacCount] = useState('1')
  const [vacJust, setVacJust] = useState('')

  // Quick Onboard Modal for FILLED/OFFERED vacancy
  const [onboardVac, setOnboardVac] = useState<VacancyRow | null>(null)
  const [hireCode, setHireCode] = useState('')
  const [hireName, setHireName] = useState('')
  const [hireEmail, setHireEmail] = useState('')
  const [hirePhone, setHirePhone] = useState('')

  const unitById = useMemo(() => new Map(units.map((u) => [u.id, u])), [units])

  const { data: norms = [], isLoading: loadingNorms } = useQuery<CadreNormRow[]>({
    queryKey: ['cadre_norms', institutionId, academicYear],
    queryFn: async () => {
      const { data, error } = await supabase
        .from('cadre_norms')
        .select('*')
        .eq('institution_id', institutionId)
        .eq('academic_year', academicYear)
      if (error) throw error
      return (data ?? []) as CadreNormRow[]
    },
  })

  const { data: vacancies = [], isLoading: loadingVacancies } = useQuery<VacancyRow[]>({
    queryKey: ['cadre_vacancies', institutionId, academicYear],
    queryFn: async () => {
      const { data, error } = await supabase
        .from('cadre_vacancy_requisitions')
        .select('*')
        .eq('institution_id', institutionId)
        .eq('academic_year', academicYear)
        .order('created_at', { ascending: false })
      if (error) throw error
      return (data ?? []) as VacancyRow[]
    },
  })

  // Live active staff counts per (unit_id, designation)
  const activeCountsByUnit = useMemo(() => {
    const map = new Map<string, Record<CadreDesignation, number>>()
    for (const s of staff) {
      if (!s.is_active || !s.academic_unit_id) continue
      const bucket = map.get(s.academic_unit_id) ?? {
        Professor: 0,
        'Associate Professor': 0,
        'Assistant Professor': 0,
        'Lab Instructor / Technical Staff': 0,
      }
      const cls = classifyDesignation(s.designation)
      bucket[cls] += 1
      map.set(s.academic_unit_id, bucket)
    }
    return map
  }, [staff])

  const applyAicteAutoCalc = (customSfr?: number, customYears?: number) => {
    const i = Math.max(0, Number(intake) || 60)
    const yrs = customYears ?? (Math.max(1, Number(progYears) || 4))
    const sfr = customSfr ?? (Math.max(5, Number(sfrDenom) || 20))
    const totalStudents = i * yrs
    const totalFac = Math.ceil(totalStudents / sfr)
    const profs = totalFac >= 9 ? Math.max(1, Math.floor(totalFac / 9)) : totalFac >= 3 ? 1 : 0
    const assoc = totalFac >= 6 ? Math.max(1, Math.floor((totalFac * 2) / 9)) : 0
    const asst = Math.max(0, totalFac - profs - assoc)
    setProgYears(String(yrs))
    setSfrDenom(String(sfr))
    setReqProf(String(profs))
    setReqAssoc(String(assoc))
    setReqAsst(String(asst))
    setReqPhd(String(profs + assoc))
  }

  const saveNormMutation = useMutation({
    mutationFn: async () => {
      if (!normUnitId) throw new Error('Select a Department / Academic Unit.')
      const { error } = await supabase.from('cadre_norms').upsert(
        {
          institution_id: institutionId,
          academic_year: academicYear,
          academic_unit_id: normUnitId,
          sanctioned_intake: Math.max(0, Number(intake) || 0),
          program_years: Math.max(1, Number(progYears) || 4),
          sfr_denominator: Math.max(5, Number(sfrDenom) || 20),
          required_professors: Math.max(0, Number(reqProf) || 0),
          required_assoc_professors: Math.max(0, Number(reqAssoc) || 0),
          required_asst_professors: Math.max(0, Number(reqAsst) || 0),
          required_technical_staff: Math.max(0, Number(reqTech) || 0),
          required_phd_count: Math.max(0, Number(reqPhd) || 0),
          created_by: session?.user.id ?? null,
          updated_by: session?.user.id ?? null,
        },
        { onConflict: 'institution_id,academic_year,academic_unit_id' }
      )
      if (error) throw error
    },
    onSuccess: () => {
      setErrorMsg(null)
      setNotice(`Saved cadre norm template for ${unitById.get(normUnitId)?.code ?? 'Department'} (${academicYear}).`)
      queryClient.invalidateQueries({ queryKey: ['cadre_norms', institutionId, academicYear] })
    },
    onError: (err) => setErrorMsg(err instanceof Error ? err.message : 'Failed to save cadre norm'),
  })

  const createVacancyMutation = useMutation({
    mutationFn: async () => {
      if (!vacUnitId) throw new Error('Select a Department.')
      const { error } = await supabase.from('cadre_vacancy_requisitions').insert({
        institution_id: institutionId,
        academic_year: academicYear,
        academic_unit_id: vacUnitId,
        designation: vacDesig,
        specialization: vacSpec.trim(),
        positions_count: Math.max(1, Number(vacCount) || 1),
        justification: vacJust.trim() || null,
        status: canApproveVacancies ? 'PRINCIPAL_APPROVED' : 'SUBMITTED',
        requested_by: session?.user.id ?? null,
        approved_by: canApproveVacancies ? (session?.user.id ?? null) : null,
        approved_at: canApproveVacancies ? new Date().toISOString() : null,
      })
      if (error) throw error
    },
    onSuccess: () => {
      setErrorMsg(null)
      setNotice('Vacancy requisition recorded in pipeline.')
      setVacSpec('')
      setVacJust('')
      queryClient.invalidateQueries({ queryKey: ['cadre_vacancies', institutionId, academicYear] })
    },
    onError: (err) => setErrorMsg(err instanceof Error ? err.message : 'Failed to raise requisition'),
  })

  const updateVacancyStatusMutation = useMutation({
    mutationFn: async ({ id, status, hrNotes }: { id: string; status: VacancyStatus; hrNotes?: string }) => {
      const patch: Record<string, unknown> = { status }
      if (status === 'PRINCIPAL_APPROVED') {
        patch.approved_by = session?.user.id ?? null
        patch.approved_at = new Date().toISOString()
      }
      if (hrNotes !== undefined) patch.hr_notes = hrNotes
      const { error } = await supabase.from('cadre_vacancy_requisitions').update(patch).eq('id', id)
      if (error) throw error
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['cadre_vacancies', institutionId, academicYear] })
    },
  })

  const deleteVacancyMutation = useMutation({
    mutationFn: async (id: string) => {
      const { error } = await supabase.from('cadre_vacancy_requisitions').delete().eq('id', id)
      if (error) throw error
    },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['cadre_vacancies', institutionId, academicYear] }),
  })

  const onboardHireMutation = useMutation({
    mutationFn: async () => {
      if (!onboardVac) return
      if (!hireCode.trim() || !hireName.trim()) throw new Error('Employee Code and Full Name are required.')
      const unit = unitById.get(onboardVac.academic_unit_id)
      const { data: staffId, error } = await supabase.rpc('onboard_department_faculty', {
        p_institution_id: institutionId,
        p_employee_code: hireCode.trim().toUpperCase(),
        p_full_name: hireName.trim(),
        p_designation: onboardVac.designation,
        p_email: hireEmail.trim() || null,
        p_phone: hirePhone.trim() || null,
        p_academic_unit_id: onboardVac.academic_unit_id,
        p_department_label: unit?.name ?? null,
        p_branch_label: unit?.code ?? null,
        p_is_evaluator: onboardVac.designation !== 'Lab Instructor / Technical Staff',
      })
      if (error) throw error
      await supabase
        .from('cadre_vacancy_requisitions')
        .update({ status: 'FILLED', filled_staff_profile_id: staffId })
        .eq('id', onboardVac.id)
      return hireName.trim()
    },
    onSuccess: (name) => {
      setOnboardVac(null)
      setHireCode('')
      setHireName('')
      setHireEmail('')
      setHirePhone('')
      setNotice(`Onboarded ${name} into staff directory and closed vacancy! Cadre compliance updated automatically.`)
      queryClient.invalidateQueries({ queryKey: ['cadre_vacancies', institutionId, academicYear] })
      queryClient.invalidateQueries({ queryKey: ['governance_staff', institutionId] })
    },
    onError: (err) => setErrorMsg(err instanceof Error ? err.message : 'Onboarding failed'),
  })

  const visibleNorms = useMemo(
    () => norms.filter((n) => !scopedUnitId || n.academic_unit_id === scopedUnitId),
    [norms, scopedUnitId]
  )
  const visibleVacancies = useMemo(
    () => vacancies.filter((v) => !scopedUnitId || v.academic_unit_id === scopedUnitId),
    [vacancies, scopedUnitId]
  )

  const totalDeficit = visibleNorms.reduce((sum, n) => {
    const act = activeCountsByUnit.get(n.academic_unit_id)
    const gapP = Math.max(0, n.required_professors - (act?.Professor ?? 0))
    const gapA = Math.max(0, n.required_assoc_professors - (act?.['Associate Professor'] ?? 0))
    const gapAs = Math.max(0, n.required_asst_professors - (act?.['Assistant Professor'] ?? 0))
    const gapT = Math.max(0, n.required_technical_staff - (act?.['Lab Instructor / Technical Staff'] ?? 0))
    return sum + gapP + gapA + gapAs + gapT
  }, 0)

  return (
    <div className="space-y-4 text-xs">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="inline-flex rounded-md border border-slate-300 bg-white p-0.5">
          <button
            type="button"
            onClick={() => setSubTab('MATRIX')}
            className={cn(
              'rounded px-3 py-1.5 font-bold transition',
              subTab === 'MATRIX' ? 'bg-indigo-600 text-white' : 'text-slate-600 hover:text-slate-900'
            )}
          >
            AICTE / VTU Cadre Deficit Matrix ({totalDeficit} Open Gaps)
          </button>
          <button
            type="button"
            onClick={() => setSubTab('VACANCIES')}
            className={cn(
              'rounded px-3 py-1.5 font-bold transition',
              subTab === 'VACANCIES' ? 'bg-indigo-600 text-white' : 'text-slate-600 hover:text-slate-900'
            )}
          >
            Principal Approval &amp; HR Vacancy Pipeline ({visibleVacancies.filter((v) => !['FILLED', 'REJECTED'].includes(v.status)).length} Active)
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

      {subTab === 'MATRIX' ? (
        <div className="space-y-4">
          {canManageNorms && (
            <div className="rounded-lg border border-indigo-200 bg-white p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-2">
                <h3 className="text-sm font-bold text-slate-900 flex items-center gap-1.5">
                  <ShieldCheck className="h-4 w-4 text-indigo-600" />
                  Department Cadre Norm Template ({academicYear})
                </h3>
                <div className="flex flex-wrap gap-1.5">
                  <button
                    type="button"
                    onClick={() => applyAicteAutoCalc(20, 4)}
                    className="inline-flex items-center gap-1 rounded border border-indigo-300 bg-indigo-50 px-2.5 py-1 text-[11px] font-bold text-indigo-900 hover:bg-indigo-100"
                  >
                    <Sparkles className="h-3 w-3" /> Auto-Calc AICTE UG (1:20 · 1:2:6)
                  </button>
                  <button
                    type="button"
                    onClick={() => applyAicteAutoCalc(15, 2)}
                    className="inline-flex items-center gap-1 rounded border border-purple-300 bg-purple-50 px-2.5 py-1 text-[11px] font-bold text-purple-900 hover:bg-purple-100"
                  >
                    <Sparkles className="h-3 w-3" /> Auto-Calc AICTE PG (1:15 · 1:2:6)
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-2 md:grid-cols-9 gap-2 items-end">
                <div className="col-span-2">
                  <label className="block font-semibold text-slate-700 mb-1">Department</label>
                  <select
                    value={normUnitId}
                    onChange={(e) => setNormUnitId(e.target.value)}
                    className="w-full rounded border border-slate-300 bg-white px-2 py-1.5"
                  >
                    <option value="">Select department...</option>
                    {units.map((u) => (
                      <option key={u.id} value={u.id}>{u.code} — {u.name}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Intake/Yr</label>
                  <input type="number" value={intake} onChange={(e) => setIntake(e.target.value)} className="w-full rounded border border-slate-300 px-2 py-1.5" />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">SFR 1:N</label>
                  <input type="number" value={sfrDenom} onChange={(e) => setSfrDenom(e.target.value)} className="w-full rounded border border-slate-300 px-2 py-1.5" />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Req. Prof</label>
                  <input type="number" value={reqProf} onChange={(e) => setReqProf(e.target.value)} className="w-full rounded border border-indigo-300 px-2 py-1.5 font-bold" />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Req. Assoc</label>
                  <input type="number" value={reqAssoc} onChange={(e) => setReqAssoc(e.target.value)} className="w-full rounded border border-indigo-300 px-2 py-1.5 font-bold" />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Req. Asst</label>
                  <input type="number" value={reqAsst} onChange={(e) => setReqAsst(e.target.value)} className="w-full rounded border border-indigo-300 px-2 py-1.5 font-bold" />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Req. Tech</label>
                  <input type="number" value={reqTech} onChange={(e) => setReqTech(e.target.value)} className="w-full rounded border border-slate-300 px-2 py-1.5" />
                </div>
                <div>
                  <button
                    type="button"
                    disabled={saveNormMutation.isPending}
                    onClick={() => saveNormMutation.mutate()}
                    className="w-full inline-flex items-center justify-center gap-1 rounded-md bg-indigo-600 px-3 py-1.5 font-bold text-white hover:bg-indigo-700"
                  >
                    <Save className="h-3.5 w-3.5" /> Save
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* Live Cadre Compliance Table */}
          <div className="rounded-lg border border-slate-200 bg-white overflow-hidden">
            <div className="px-4 py-2.5 bg-slate-50 border-b border-slate-200 flex items-center justify-between">
              <span className="font-bold text-slate-800 flex items-center gap-1.5">
                <Users className="h-4 w-4 text-indigo-600" />
                Live Department Cadre Compliance vs. Active Staff Directory ({visibleNorms.length} Departments)
              </span>
              <span className="text-[11px] text-slate-500">Format: Active / Required (Gap)</span>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left">
                <thead className="bg-slate-50/70 border-b border-slate-200 text-slate-600">
                  <tr>
                    <th className="px-3 py-2.5">Department / Intake</th>
                    <th className="px-3 py-2.5 text-center">Professors</th>
                    <th className="px-3 py-2.5 text-center">Assoc. Profs</th>
                    <th className="px-3 py-2.5 text-center">Asst. Profs</th>
                    <th className="px-3 py-2.5 text-center">Tech Staff</th>
                    <th className="px-3 py-2.5 text-right">Quick Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {loadingNorms ? (
                    <tr><td colSpan={6} className="px-4 py-8 text-center text-slate-500">Loading cadre templates...</td></tr>
                  ) : visibleNorms.length === 0 ? (
                    <tr><td colSpan={6} className="px-4 py-8 text-center text-slate-500">No cadre norm templates configured for {academicYear} yet. Use the Auto-Calc form above.</td></tr>
                  ) : (
                    visibleNorms.map((n) => {
                      const unit = unitById.get(n.academic_unit_id)
                      const act = activeCountsByUnit.get(n.academic_unit_id) ?? {
                        Professor: 0,
                        'Associate Professor': 0,
                        'Assistant Professor': 0,
                        'Lab Instructor / Technical Staff': 0,
                      }
                      const cells: Array<{ desig: CadreDesignation; active: number; req: number }> = [
                        { desig: 'Professor', active: act.Professor, req: n.required_professors },
                        { desig: 'Associate Professor', active: act['Associate Professor'], req: n.required_assoc_professors },
                        { desig: 'Assistant Professor', active: act['Assistant Professor'], req: n.required_asst_professors },
                        { desig: 'Lab Instructor / Technical Staff', active: act['Lab Instructor / Technical Staff'], req: n.required_technical_staff },
                      ]
                      const firstGap = cells.find((c) => c.req > c.active)
                      return (
                        <tr key={n.id} className="hover:bg-slate-50">
                          <td className="px-3 py-2.5">
                            <p className="font-bold text-slate-900">{unit?.code ?? 'Dept'} — {unit?.name ?? ''}</p>
                            <p className="text-[10px] text-slate-500">Intake: {n.sanctioned_intake}/yr · SFR 1:{n.sfr_denominator}</p>
                          </td>
                          {cells.map((c) => {
                            const gap = c.req - c.active
                            return (
                              <td key={c.desig} className="px-3 py-2.5 text-center">
                                <span
                                  className={cn(
                                    'inline-block rounded-md px-2 py-0.5 font-mono font-bold',
                                    gap > 0 ? 'bg-red-100 text-red-800' : 'bg-emerald-100 text-emerald-800'
                                  )}
                                >
                                  {c.active} / {c.req} {gap > 0 ? `(-${gap})` : '✓'}
                                </span>
                              </td>
                            )
                          })}
                          <td className="px-3 py-2.5 text-right">
                            {firstGap ? (
                              <button
                                type="button"
                                onClick={() => {
                                  setVacUnitId(n.academic_unit_id)
                                  setVacDesig(firstGap.desig)
                                  setVacCount(String(firstGap.req - firstGap.active))
                                  setVacJust(`AICTE/VTU Cadre Compliance Gap for ${academicYear} (${firstGap.active}/${firstGap.req})`)
                                  setSubTab('VACANCIES')
                                }}
                                className="inline-flex items-center gap-1 rounded bg-red-600 px-2.5 py-1 text-[11px] font-bold text-white hover:bg-red-700"
                              >
                                <Plus className="h-3 w-3" /> Raise Requisition
                              </button>
                            ) : (
                              <span className="text-emerald-700 font-bold">Compliant ✓</span>
                            )}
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
      ) : (
        /* PRINCIPAL APPROVAL & HR VACANCY PIPELINE */
        <div className="space-y-4">
          <div className="rounded-lg border border-slate-200 bg-white p-4 space-y-3">
            <h3 className="text-sm font-bold text-slate-900 flex items-center gap-1.5">
              <Plus className="h-4 w-4 text-indigo-600" />
              Raise Open Faculty / Technical Vacancy Requisition (HOD → Principal → HR)
            </h3>
            <div className="grid grid-cols-1 md:grid-cols-6 gap-2.5 items-end">
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Department</label>
                <select
                  value={vacUnitId}
                  onChange={(e) => setVacUnitId(e.target.value)}
                  className="w-full rounded border border-slate-300 bg-white px-2 py-1.5"
                >
                  {units.map((u) => (
                    <option key={u.id} value={u.id}>{u.code} — {u.name}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Designation</label>
                <select
                  value={vacDesig}
                  onChange={(e) => setVacDesig(e.target.value as CadreDesignation)}
                  className="w-full rounded border border-slate-300 bg-white px-2 py-1.5"
                >
                  <option value="Professor">Professor</option>
                  <option value="Associate Professor">Associate Professor</option>
                  <option value="Assistant Professor">Assistant Professor</option>
                  <option value="Lab Instructor / Technical Staff">Lab Instructor / Technical Staff</option>
                </select>
              </div>
              <div className="md:col-span-2">
                <label className="block font-semibold text-slate-700 mb-1">Specialization / Subject Area</label>
                <input
                  placeholder="e.g. Cyber Security, VLSI, AI/ML, Thermodynamics"
                  value={vacSpec}
                  onChange={(e) => setVacSpec(e.target.value)}
                  className="w-full rounded border border-slate-300 px-2.5 py-1.5"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Open Roles</label>
                <input
                  type="number"
                  min={1}
                  value={vacCount}
                  onChange={(e) => setVacCount(e.target.value)}
                  className="w-full rounded border border-slate-300 px-2 py-1.5 font-bold"
                />
              </div>
              <button
                type="button"
                disabled={createVacancyMutation.isPending}
                onClick={() => createVacancyMutation.mutate()}
                className="rounded-md bg-indigo-600 px-3 py-1.5 font-bold text-white hover:bg-indigo-700"
              >
                {canApproveVacancies ? 'Approve Open Role' : 'Submit to Principal'}
              </button>
            </div>
            <input
              placeholder="Justification (e.g. Faculty resignation / Intake increased from 60 to 120)..."
              value={vacJust}
              onChange={(e) => setVacJust(e.target.value)}
              className="w-full rounded border border-slate-300 px-2.5 py-1.5"
            />
          </div>

          {onboardVac && (
            <div className="rounded-lg border border-emerald-300 bg-emerald-50/70 p-4 space-y-3">
              <h4 className="font-bold text-emerald-950 flex items-center gap-1.5">
                <UserPlus className="h-4 w-4 text-emerald-700" />
                Onboard Hired Candidate Directly to Staff Directory — {unitById.get(onboardVac.academic_unit_id)?.code} ({onboardVac.designation})
              </h4>
              <div className="grid grid-cols-1 md:grid-cols-5 gap-2.5 items-end">
                <input placeholder="Faculty ID (e.g. CS2615) *" value={hireCode} onChange={(e) => setHireCode(e.target.value.toUpperCase())} className="rounded border border-slate-300 bg-white px-2.5 py-1.5 font-mono uppercase" />
                <input placeholder="Full Name *" value={hireName} onChange={(e) => setHireName(e.target.value)} className="rounded border border-slate-300 bg-white px-2.5 py-1.5" />
                <input placeholder="Official Email" value={hireEmail} onChange={(e) => setHireEmail(e.target.value)} className="rounded border border-slate-300 bg-white px-2.5 py-1.5" />
                <input placeholder="Mobile" value={hirePhone} onChange={(e) => setHirePhone(e.target.value)} className="rounded border border-slate-300 bg-white px-2.5 py-1.5" />
                <div className="flex gap-1.5">
                  <button
                    type="button"
                    disabled={onboardHireMutation.isPending}
                    onClick={() => onboardHireMutation.mutate()}
                    className="flex-1 rounded bg-emerald-600 px-3 py-1.5 font-bold text-white hover:bg-emerald-700"
                  >
                    Onboard &amp; Close
                  </button>
                  <button type="button" onClick={() => setOnboardVac(null)} className="rounded border border-slate-300 bg-white px-2.5 py-1.5">
                    Cancel
                  </button>
                </div>
              </div>
            </div>
          )}

          <div className="rounded-lg border border-slate-200 bg-white overflow-hidden">
            <table className="w-full text-left">
              <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                <tr>
                  <th className="px-3 py-2.5">Dept &amp; Role</th>
                  <th className="px-3 py-2.5">Specialization / Reason</th>
                  <th className="px-3 py-2.5 text-center">Qty</th>
                  <th className="px-3 py-2.5">Pipeline Stage</th>
                  <th className="px-3 py-2.5 text-right">Principal / HR Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {loadingVacancies ? (
                  <tr><td colSpan={5} className="px-4 py-8 text-center text-slate-500">Loading vacancies...</td></tr>
                ) : visibleVacancies.length === 0 ? (
                  <tr><td colSpan={5} className="px-4 py-8 text-center text-slate-500">No vacancy requisitions raised yet.</td></tr>
                ) : (
                  visibleVacancies.map((v) => (
                    <tr key={v.id} className="hover:bg-slate-50">
                      <td className="px-3 py-2.5">
                        <span className="font-bold text-indigo-900">{unitById.get(v.academic_unit_id)?.code ?? 'Dept'}</span>
                        <p className="font-semibold text-slate-900">{v.designation}</p>
                      </td>
                      <td className="px-3 py-2.5 text-slate-600">
                        <p className="font-medium text-slate-800">{v.specialization || 'General'}</p>
                        {v.justification && <p className="text-[10px] text-slate-500">{v.justification}</p>}
                      </td>
                      <td className="px-3 py-2.5 text-center font-bold">{v.positions_count}</td>
                      <td className="px-3 py-2.5">
                        <span
                          className={cn(
                            'rounded-full px-2 py-0.5 text-[10px] font-bold',
                            v.status === 'FILLED'
                              ? 'bg-emerald-100 text-emerald-800'
                              : v.status === 'PRINCIPAL_APPROVED'
                                ? 'bg-indigo-100 text-indigo-900'
                                : v.status === 'REJECTED'
                                  ? 'bg-red-100 text-red-700'
                                  : 'bg-amber-100 text-amber-900'
                          )}
                        >
                          {v.status.replace('_', ' ')}
                        </span>
                      </td>
                      <td className="px-3 py-2.5 text-right">
                        <div className="inline-flex items-center gap-1.5 flex-wrap justify-end">
                          {canApproveVacancies && v.status === 'SUBMITTED' && (
                            <button
                              type="button"
                              onClick={() => updateVacancyStatusMutation.mutate({ id: v.id, status: 'PRINCIPAL_APPROVED' })}
                              className="rounded bg-indigo-600 px-2.5 py-1 text-[11px] font-bold text-white hover:bg-indigo-700"
                            >
                              Principal Approve
                            </button>
                          )}
                          {v.status !== 'FILLED' && v.status !== 'REJECTED' && v.status !== 'SUBMITTED' && (
                            <select
                              value={v.status}
                              onChange={(e) =>
                                updateVacancyStatusMutation.mutate({ id: v.id, status: e.target.value as VacancyStatus })
                              }
                              className="rounded border border-slate-300 bg-white px-2 py-1 text-[11px] font-semibold"
                            >
                              <option value="PRINCIPAL_APPROVED">Approved (Ready for HR)</option>
                              <option value="HR_SOURCING">HR Sourcing</option>
                              <option value="INTERVIEWING">Interviewing</option>
                              <option value="OFFERED">Offer Issued</option>
                            </select>
                          )}
                          {['PRINCIPAL_APPROVED', 'HR_SOURCING', 'INTERVIEWING', 'OFFERED'].includes(v.status) && (
                            <button
                              type="button"
                              onClick={() => setOnboardVac(v)}
                              className="inline-flex items-center gap-1 rounded bg-emerald-600 px-2 py-1 text-[11px] font-bold text-white hover:bg-emerald-700"
                            >
                              <UserPlus className="h-3 w-3" /> Onboard Hire
                            </button>
                          )}
                          {v.status !== 'FILLED' && (
                            <button
                              type="button"
                              onClick={() => deleteVacancyMutation.mutate(v.id)}
                              className="p-1 text-slate-400 hover:text-red-600"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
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
      )}
    </div>
  )
}
