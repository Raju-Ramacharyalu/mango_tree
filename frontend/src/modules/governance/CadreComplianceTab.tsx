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
  Edit2,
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

const BSH_UNIT_CODES = new Set(['MAT', 'PHY', 'CHE', 'HM', 'BSH'])

// VTU 2022/2025 First-Year Basic Sciences credit-share weights (~55% of 1st-year load across 40 credits)
const BSH_SHARE_WEIGHTS: Record<string, { share: number; label: string }> = {
  MAT: { share: 0.22, label: 'Sem 1 & 2 Maths (8 cr)' },
  PHY: { share: 0.13, label: 'Physics Cycle (4 cr + Lab)' },
  CHE: { share: 0.13, label: 'Chemistry Cycle (4 cr + Lab)' },
  HM: { share: 0.07, label: 'Humanities / Eng / Kannada / Ethics' },
  BSH: { share: 0.55, label: 'Combined 1st-Year Basic Sciences & Humanities' },
}

function classifyDesignation(raw: string): CadreDesignation {
  const d = (raw || '').toLowerCase()
  if (d.includes('associate') || d.includes('assoc')) return 'Associate Professor'
  if (d.includes('assistant') || d.includes('asst')) return 'Assistant Professor'
  if (d.includes('prof') || d.includes('hod') || d.includes('dean') || d.includes('principal')) return 'Professor'
  return 'Lab Instructor / Technical Staff'
}

function splitCadre126(totalFac: number): { profs: number; assoc: number; asst: number } {
  if (totalFac <= 0) return { profs: 0, assoc: 0, asst: 0 }
  const profs = totalFac >= 9 ? Math.max(1, Math.floor(totalFac / 9)) : totalFac >= 6 ? 1 : 0
  const assoc = totalFac >= 5 ? Math.max(1, Math.floor((totalFac * 2) / 9)) : 0
  const asst = Math.max(0, totalFac - profs - assoc)
  return { profs, assoc, asst }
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
  const [progYears, setProgYears] = useState('3')
  const [sfrDenom, setSfrDenom] = useState('20')
  const [reqProf, setReqProf] = useState('1')
  const [reqAssoc, setReqAssoc] = useState('2')
  const [reqAsst, setReqAsst] = useState('6')
  const [reqTech, setReqTech] = useState('0')
  const [reqPhd, setReqPhd] = useState('3')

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

  // Live active staff counts per (unit_id, designation) + full directory reconciliation
  const { activeCountsByUnit, totalActiveStaff, unassignedStaffCount } = useMemo(() => {
    const map = new Map<string, Record<CadreDesignation, number>>()
    let total = 0
    let unassigned = 0
    for (const s of staff) {
      if (!s.is_active) continue
      total += 1
      if (!s.academic_unit_id) {
        unassigned += 1
        continue
      }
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
    return { activeCountsByUnit: map, totalActiveStaff: total, unassignedStaffCount: unassigned }
  }, [staff])

  const normByUnitId = useMemo(() => new Map(norms.map((n) => [n.academic_unit_id, n])), [norms])

  const visibleNorms = useMemo(
    () =>
      norms
        .filter((n) => !scopedUnitId || n.academic_unit_id === scopedUnitId)
        .sort((a, b) => {
          const ua = unitById.get(a.academic_unit_id)?.code ?? ''
          const ub = unitById.get(b.academic_unit_id)?.code ?? ''
          const aBsh = BSH_UNIT_CODES.has(ua) ? 1 : 0
          const bBsh = BSH_UNIT_CODES.has(ub) ? 1 : 0
          return aBsh - bBsh || ua.localeCompare(ub)
        }),
    [norms, scopedUnitId, unitById]
  )

  const visibleVacancies = useMemo(
    () => vacancies.filter((v) => !scopedUnitId || v.academic_unit_id === scopedUnitId),
    [vacancies, scopedUnitId]
  )

  // Departments that have active faculty in staff_profiles but no cadre_norms row yet (e.g. MAT, PHY, CHE, HM)
  const unconfiguredUnitsWithStaff = useMemo(() => {
    const rows: Array<{ unit: GovernanceUnitRow; count: number }> = []
    for (const [uid, counts] of activeCountsByUnit.entries()) {
      if (scopedUnitId && uid !== scopedUnitId) continue
      if (normByUnitId.has(uid)) continue
      const u = unitById.get(uid)
      const count =
        counts.Professor +
        counts['Associate Professor'] +
        counts['Assistant Professor'] +
        counts['Lab Instructor / Technical Staff']
      if (u && count > 0) rows.push({ unit: u, count })
    }
    return rows.sort((a, b) => b.count - a.count || a.unit.code.localeCompare(b.unit.code))
  }, [activeCountsByUnit, normByUnitId, scopedUnitId, unitById])

  // Total annual UG intake across configured UG branch norms (used to auto-size 1st-year BSH departments)
  const totalUgAnnualIntake = useMemo(() => {
    let sum = 0
    for (const n of norms) {
      const code = unitById.get(n.academic_unit_id)?.code ?? ''
      if (BSH_UNIT_CODES.has(code) || ['MBA', 'MCA', 'PGC', 'BS'].includes(code)) continue
      if (n.sfr_denominator === 20) sum += Number(n.sanctioned_intake || 0)
    }
    return sum > 0 ? sum : 1350
  }, [norms, unitById])

  const loadUnitIntoForm = (uid: string) => {
    setNormUnitId(uid)
    const existing = normByUnitId.get(uid)
    if (existing) {
      setIntake(String(existing.sanctioned_intake))
      setProgYears(String(existing.program_years))
      setSfrDenom(String(existing.sfr_denominator))
      setReqProf(String(existing.required_professors))
      setReqAssoc(String(existing.required_assoc_professors))
      setReqAsst(String(existing.required_asst_professors))
      setReqTech(String(existing.required_technical_staff))
      setReqPhd(String(existing.required_phd_count))
      return
    }
    const code = unitById.get(uid)?.code ?? ''
    if (BSH_UNIT_CODES.has(code)) {
      const weight = BSH_SHARE_WEIGHTS[code]?.share ?? 0.13
      const totalFac = Math.max(1, Math.round((totalUgAnnualIntake / 20) * weight))
      const { profs, assoc, asst } = splitCadre126(totalFac)
      setIntake(String(totalUgAnnualIntake))
      setProgYears('1')
      setSfrDenom('20')
      setReqProf(String(profs))
      setReqAssoc(String(assoc))
      setReqAsst(String(asst))
      setReqTech('0')
      setReqPhd(String(profs + assoc))
    } else if (code === 'MBA' || code === 'MCA') {
      const defIntake = code === 'MCA' ? 180 : 120
      const totalFac = Math.ceil((defIntake * 2) / 20)
      const { profs, assoc, asst } = splitCadre126(totalFac)
      setIntake(String(defIntake))
      setProgYears('2')
      setSfrDenom('20')
      setReqProf(String(profs))
      setReqAssoc(String(assoc))
      setReqAsst(String(asst))
      setReqTech('0')
      setReqPhd(String(profs + assoc))
    }
  }

  const applyAicteAutoCalc = (customSfr: number, customYears: number, isBshPreset = false) => {
    if (isBshPreset) {
      const code = unitById.get(normUnitId)?.code ?? 'PHY'
      const ugTotal = Math.max(60, Number(intake) || totalUgAnnualIntake)
      const weight = BSH_SHARE_WEIGHTS[code]?.share ?? 0.13
      const totalFac = Math.max(1, Math.round((ugTotal / 20) * weight))
      const { profs, assoc, asst } = splitCadre126(totalFac)
      setIntake(String(ugTotal))
      setProgYears('1')
      setSfrDenom('20')
      setReqProf(String(profs))
      setReqAssoc(String(assoc))
      setReqAsst(String(asst))
      setReqPhd(String(profs + assoc))
      return
    }
    const i = Math.max(0, Number(intake) || 60)
    const totalStudents = i * customYears
    const totalFac = Math.ceil(totalStudents / customSfr)
    const { profs, assoc, asst } = splitCadre126(totalFac)
    setProgYears(String(customYears))
    setSfrDenom(String(customSfr))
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
          program_years: Math.max(1, Number(progYears) || 3),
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

  const deleteNormMutation = useMutation({
    mutationFn: async (id: string) => {
      const { error } = await supabase.from('cadre_norms').delete().eq('id', id)
      if (error) throw error
    },
    onSuccess: () => {
      setErrorMsg(null)
      setNotice('Removed department cadre norm template.')
      queryClient.invalidateQueries({ queryKey: ['cadre_norms', institutionId, academicYear] })
    },
    onError: (err) => setErrorMsg(err instanceof Error ? err.message : 'Failed to delete norm'),
  })

  const seedBshNormsMutation = useMutation({
    mutationFn: async () => {
      const bshUnits = units.filter((u) => ['MAT', 'PHY', 'CHE', 'HM'].includes(u.code))
      if (bshUnits.length === 0) throw new Error('No MAT / PHY / CHE / HM departments found.')
      const payloads = bshUnits.map((u) => {
        const share = BSH_SHARE_WEIGHTS[u.code]?.share ?? 0.13
        const totalFac = Math.max(1, Math.round((totalUgAnnualIntake / 20) * share))
        const { profs, assoc, asst } = splitCadre126(totalFac)
        return {
          institution_id: institutionId,
          academic_year: academicYear,
          academic_unit_id: u.id,
          sanctioned_intake: totalUgAnnualIntake,
          program_years: 1,
          sfr_denominator: 20,
          required_professors: profs,
          required_assoc_professors: assoc,
          required_asst_professors: asst,
          required_technical_staff: 0,
          required_phd_count: profs + assoc,
          notes: `1st-Year BSH share (${Math.round(share * 100)}% of ${totalUgAnnualIntake} UG intake)`,
          created_by: session?.user.id ?? null,
          updated_by: session?.user.id ?? null,
        }
      })
      const { error } = await supabase
        .from('cadre_norms')
        .upsert(payloads, { onConflict: 'institution_id,academic_year,academic_unit_id' })
      if (error) throw error
      return payloads.length
    },
    onSuccess: (count) => {
      setErrorMsg(null)
      setNotice(
        `Configured ${count} 1st-Year Basic Science & Humanities norms (MAT, PHY, CHE, HM) based on ${totalUgAnnualIntake} UG annual intake.`
      )
      queryClient.invalidateQueries({ queryKey: ['cadre_norms', institutionId, academicYear] })
    },
    onError: (err) => setErrorMsg(err instanceof Error ? err.message : 'Failed to seed BSH norms'),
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

  const totals = useMemo(() => {
    let actP = 0
    let actA = 0
    let actAs = 0
    let actT = 0
    let reqP = 0
    let reqA = 0
    let reqAs = 0
    let reqT = 0
    let facultyGap = 0
    let techGap = 0

    for (const n of visibleNorms) {
      const act = activeCountsByUnit.get(n.academic_unit_id)
      const p = act?.Professor ?? 0
      const a = act?.['Associate Professor'] ?? 0
      const asst = act?.['Assistant Professor'] ?? 0
      const t = act?.['Lab Instructor / Technical Staff'] ?? 0

      actP += p
      actA += a
      actAs += asst
      actT += t
      reqP += n.required_professors
      reqA += n.required_assoc_professors
      reqAs += n.required_asst_professors
      reqT += n.required_technical_staff

      facultyGap +=
        Math.max(0, n.required_professors - p) +
        Math.max(0, n.required_assoc_professors - a) +
        Math.max(0, n.required_asst_professors - asst)
      techGap += Math.max(0, n.required_technical_staff - t)
    }

    return {
      actP,
      actA,
      actAs,
      actT,
      actAll: actP + actA + actAs + actT,
      reqP,
      reqA,
      reqAs,
      reqT,
      facultyGap,
      techGap,
    }
  }, [visibleNorms, activeCountsByUnit])

  const unconfiguredStaffTotal = unconfiguredUnitsWithStaff.reduce((s, r) => s + r.count, 0)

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
            Regulatory / Institutional Cadre Deficit Matrix ({totals.facultyGap} Faculty Gaps
            {totals.techGap > 0 ? ` · ${totals.techGap} Tech` : ''})
          </button>
          <button
            type="button"
            onClick={() => setSubTab('VACANCIES')}
            className={cn(
              'rounded px-3 py-1.5 font-bold transition',
              subTab === 'VACANCIES' ? 'bg-indigo-600 text-white' : 'text-slate-600 hover:text-slate-900'
            )}
          >
            Principal Approval &amp; HR Vacancy Pipeline (
            {visibleVacancies.filter((v) => !['FILLED', 'REJECTED'].includes(v.status)).length} Active)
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
          {/* Live Directory Reconciliation Banner */}
          <div className="rounded-lg border border-slate-200 bg-slate-50/80 p-3 flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-3">
              <span className="font-bold text-slate-900">
                Active Staff Directory: <span className="text-indigo-700">{totalActiveStaff}</span>
              </span>
              <span className="text-slate-600">
                Tracked in Matrix: <strong className="text-emerald-700">{totals.actAll}</strong>
              </span>
              {unconfiguredStaffTotal > 0 && (
                <span className="text-amber-800">
                  In Unconfigured Depts: <strong>{unconfiguredStaffTotal}</strong> (
                  {unconfiguredUnitsWithStaff.map((x) => `${x.unit.code}: ${x.count}`).join(', ')})
                </span>
              )}
              {unassignedStaffCount > 0 && (
                <span className="text-red-700">
                  Missing Dept Unit: <strong>{unassignedStaffCount}</strong>
                </span>
              )}
            </div>

            {canManageNorms && unconfiguredUnitsWithStaff.some((x) => BSH_UNIT_CODES.has(x.unit.code)) && (
              <button
                type="button"
                disabled={seedBshNormsMutation.isPending}
                onClick={() => seedBshNormsMutation.mutate()}
                className="inline-flex items-center gap-1 rounded-md bg-emerald-600 px-2.5 py-1.5 text-[11px] font-bold text-white hover:bg-emerald-700"
              >
                <Sparkles className="h-3.5 w-3.5" />
                Auto-Configure 1st-Year BSH (MAT / PHY / CHE / HM)
              </button>
            )}
          </div>

          {canManageNorms && (
            <div className="rounded-lg border border-indigo-200 bg-white p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-2">
                <div>
                  <h3 className="text-sm font-bold text-slate-900 flex items-center gap-1.5">
                    <ShieldCheck className="h-4 w-4 text-indigo-600" />
                    Department Cadre Norm Template ({academicYear})
                  </h3>
                  <p className="text-[11px] text-slate-500">
                    AICTE APH: Core UG branches cover Years 2–4 (3 yrs · 1:20) while 1st-Year BSH (MAT/PHY/CHE/HM) covers Year 1. MBA/MCA use 2 yrs (1:20); M.Tech uses 2 yrs (1:15).
                  </p>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  <button
                    type="button"
                    onClick={() => applyAicteAutoCalc(20, 3)}
                    className="inline-flex items-center gap-1 rounded border border-indigo-300 bg-indigo-50 px-2 py-1 text-[11px] font-bold text-indigo-900 hover:bg-indigo-100"
                  >
                    <Sparkles className="h-3 w-3" /> UG Core (Y2–4 · 1:20)
                  </button>
                  <button
                    type="button"
                    onClick={() => applyAicteAutoCalc(20, 1, true)}
                    className="inline-flex items-center gap-1 rounded border border-emerald-300 bg-emerald-50 px-2 py-1 text-[11px] font-bold text-emerald-900 hover:bg-emerald-100"
                  >
                    <Sparkles className="h-3 w-3" /> 1st-Yr BSH (MAT/PHY/CHE/HM)
                  </button>
                  <button
                    type="button"
                    onClick={() => applyAicteAutoCalc(20, 2)}
                    className="inline-flex items-center gap-1 rounded border border-sky-300 bg-sky-50 px-2 py-1 text-[11px] font-bold text-sky-900 hover:bg-sky-100"
                  >
                    <Sparkles className="h-3 w-3" /> MBA / MCA (2 Yr · 1:20)
                  </button>
                  <button
                    type="button"
                    onClick={() => applyAicteAutoCalc(15, 2)}
                    className="inline-flex items-center gap-1 rounded border border-purple-300 bg-purple-50 px-2 py-1 text-[11px] font-bold text-purple-900 hover:bg-purple-100"
                  >
                    <Sparkles className="h-3 w-3" /> M.Tech (2 Yr · 1:15)
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-2 md:grid-cols-10 gap-2 items-end">
                <div className="col-span-2">
                  <label className="block font-semibold text-slate-700 mb-1">Department</label>
                  <select
                    value={normUnitId}
                    onChange={(e) => loadUnitIntoForm(e.target.value)}
                    className="w-full rounded border border-slate-300 bg-white px-2 py-1.5"
                  >
                    <option value="">Select department...</option>
                    {units.map((u) => (
                      <option key={u.id} value={u.id}>
                        {u.code} — {u.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Intake/Yr</label>
                  <input
                    type="number"
                    value={intake}
                    onChange={(e) => setIntake(e.target.value)}
                    className="w-full rounded border border-slate-300 px-2 py-1.5"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Years</label>
                  <input
                    type="number"
                    min={1}
                    max={5}
                    value={progYears}
                    onChange={(e) => setProgYears(e.target.value)}
                    className="w-full rounded border border-slate-300 px-2 py-1.5"
                    title="Active program years taught by this department (3 for UG Y2-Y4, 1 for 1st-Yr BSH, 2 for PG)"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">SFR 1:N</label>
                  <input
                    type="number"
                    value={sfrDenom}
                    onChange={(e) => setSfrDenom(e.target.value)}
                    className="w-full rounded border border-slate-300 px-2 py-1.5"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Req. Prof</label>
                  <input
                    type="number"
                    value={reqProf}
                    onChange={(e) => setReqProf(e.target.value)}
                    className="w-full rounded border border-indigo-300 px-2 py-1.5 font-bold"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Req. Assoc</label>
                  <input
                    type="number"
                    value={reqAssoc}
                    onChange={(e) => setReqAssoc(e.target.value)}
                    className="w-full rounded border border-indigo-300 px-2 py-1.5 font-bold"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Req. Asst</label>
                  <input
                    type="number"
                    value={reqAsst}
                    onChange={(e) => setReqAsst(e.target.value)}
                    className="w-full rounded border border-indigo-300 px-2 py-1.5 font-bold"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Req. Tech</label>
                  <input
                    type="number"
                    value={reqTech}
                    onChange={(e) => setReqTech(e.target.value)}
                    className="w-full rounded border border-slate-300 px-2 py-1.5"
                  />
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
                    <th className="px-3 py-2.5 text-center">Total</th>
                    <th className="px-3 py-2.5 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {loadingNorms ? (
                    <tr>
                      <td colSpan={7} className="px-4 py-8 text-center text-slate-500">
                        Loading cadre templates...
                      </td>
                    </tr>
                  ) : visibleNorms.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="px-4 py-8 text-center text-slate-500">
                        No cadre norm templates configured for {academicYear} yet. Use the Auto-Calc form above.
                      </td>
                    </tr>
                  ) : (
                    visibleNorms.map((n) => {
                      const unit = unitById.get(n.academic_unit_id)
                      const isBsh = BSH_UNIT_CODES.has(unit?.code ?? '')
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
                      const rowAct = act.Professor + act['Associate Professor'] + act['Assistant Professor']
                      const rowReq = n.required_professors + n.required_assoc_professors + n.required_asst_professors
                      const firstGap = cells.find((c) => c.req > c.active)
                      return (
                        <tr key={n.id} className="hover:bg-slate-50">
                          <td className="px-3 py-2.5">
                            <div className="flex items-center gap-1.5">
                              <p className="font-bold text-slate-900">
                                {unit?.code ?? 'Dept'} — {unit?.name ?? ''}
                              </p>
                              {isBsh && (
                                <span className="rounded bg-emerald-100 px-1.5 py-0.2 text-[9px] font-bold text-emerald-800">
                                  1ST-YR BSH
                                </span>
                              )}
                            </div>
                            <p className="text-[10px] text-slate-500">
                              {isBsh
                                ? `1st-Yr UG Pool: ${n.sanctioned_intake}/yr · SFR 1:${n.sfr_denominator}`
                                : `Intake: ${n.sanctioned_intake}/yr × ${n.program_years} yr · SFR 1:${n.sfr_denominator}`}
                            </p>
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
                          <td className="px-3 py-2.5 text-center font-mono font-bold text-slate-800">
                            {rowAct} / {rowReq}
                          </td>
                          <td className="px-3 py-2.5 text-right">
                            <div className="inline-flex items-center gap-1 justify-end">
                              {canManageNorms && (
                                <>
                                  <button
                                    type="button"
                                    title="Edit norm template"
                                    onClick={() => loadUnitIntoForm(n.academic_unit_id)}
                                    className="p-1.5 rounded border border-slate-200 bg-white text-slate-600 hover:text-indigo-700 hover:bg-indigo-50"
                                  >
                                    <Edit2 className="h-3.5 w-3.5" />
                                  </button>
                                  <button
                                    type="button"
                                    title="Remove norm row"
                                    onClick={() => {
                                      if (window.confirm(`Remove cadre norm for ${unit?.code ?? 'Department'}?`)) {
                                        deleteNormMutation.mutate(n.id)
                                      }
                                    }}
                                    className="p-1.5 rounded border border-slate-200 bg-white text-slate-400 hover:text-red-600 hover:bg-red-50"
                                  >
                                    <Trash2 className="h-3.5 w-3.5" />
                                  </button>
                                </>
                              )}
                              {firstGap ? (
                                <button
                                  type="button"
                                  onClick={() => {
                                    setVacUnitId(n.academic_unit_id)
                                    setVacDesig(firstGap.desig)
                                    setVacCount(String(firstGap.req - firstGap.active))
                                    setVacJust(
                                      `Regulatory Cadre Compliance Gap for ${academicYear} (${firstGap.active}/${firstGap.req})`
                                    )
                                    setSubTab('VACANCIES')
                                  }}
                                  className="inline-flex items-center gap-1 rounded bg-red-600 px-2.5 py-1 text-[11px] font-bold text-white hover:bg-red-700"
                                >
                                  <Plus className="h-3 w-3" /> Raise Requisition
                                </button>
                              ) : (
                                <span className="text-emerald-700 font-bold px-1">Compliant ✓</span>
                              )}
                            </div>
                          </td>
                        </tr>
                      )
                    })
                  )}
                </tbody>
                {visibleNorms.length > 0 && (
                  <tfoot className="bg-slate-100 border-t-2 border-slate-300 font-mono font-extrabold text-slate-900">
                    <tr>
                      <td className="px-3 py-2.5 font-sans">TOTAL ({visibleNorms.length} Departments)</td>
                      <td className="px-3 py-2.5 text-center">{totals.actP} / {totals.reqP}</td>
                      <td className="px-3 py-2.5 text-center">{totals.actA} / {totals.reqA}</td>
                      <td className="px-3 py-2.5 text-center">{totals.actAs} / {totals.reqAs}</td>
                      <td className="px-3 py-2.5 text-center">{totals.actT} / {totals.reqT}</td>
                      <td className="px-3 py-2.5 text-center text-indigo-800">
                        {totals.actP + totals.actA + totals.actAs} / {totals.reqP + totals.reqA + totals.reqAs}
                      </td>
                      <td className="px-3 py-2.5 text-right font-sans text-[11px] text-slate-600">
                        Faculty Gaps: {totals.facultyGap}
                      </td>
                    </tr>
                  </tfoot>
                )}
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
                    <option key={u.id} value={u.id}>
                      {u.code} — {u.name}
                    </option>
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
                <input
                  placeholder="Faculty ID (e.g. CS2615) *"
                  value={hireCode}
                  onChange={(e) => setHireCode(e.target.value.toUpperCase())}
                  className="rounded border border-slate-300 bg-white px-2.5 py-1.5 font-mono uppercase"
                />
                <input
                  placeholder="Full Name *"
                  value={hireName}
                  onChange={(e) => setHireName(e.target.value)}
                  className="rounded border border-slate-300 bg-white px-2.5 py-1.5"
                />
                <input
                  placeholder="Official Email"
                  value={hireEmail}
                  onChange={(e) => setHireEmail(e.target.value)}
                  className="rounded border border-slate-300 bg-white px-2.5 py-1.5"
                />
                <input
                  placeholder="Mobile"
                  value={hirePhone}
                  onChange={(e) => setHirePhone(e.target.value)}
                  className="rounded border border-slate-300 bg-white px-2.5 py-1.5"
                />
                <div className="flex gap-1.5">
                  <button
                    type="button"
                    disabled={onboardHireMutation.isPending}
                    onClick={() => onboardHireMutation.mutate()}
                    className="flex-1 rounded bg-emerald-600 px-3 py-1.5 font-bold text-white hover:bg-emerald-700"
                  >
                    Onboard &amp; Close
                  </button>
                  <button
                    type="button"
                    onClick={() => setOnboardVac(null)}
                    className="rounded border border-slate-300 bg-white px-2.5 py-1.5"
                  >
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
                  <tr>
                    <td colSpan={5} className="px-4 py-8 text-center text-slate-500">
                      Loading vacancies...
                    </td>
                  </tr>
                ) : visibleVacancies.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="px-4 py-8 text-center text-slate-500">
                      No vacancy requisitions raised yet.
                    </td>
                  </tr>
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
