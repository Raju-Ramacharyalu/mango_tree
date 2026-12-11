import { useEffect, useMemo, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  Wallet,
  Plus,
  Trash2,
  Save,
  CheckCircle2,
  AlertTriangle,
  FileSpreadsheet,
  Users,
  CreditCard,
  CalendarClock,
  Landmark,
  Layers,
  Sliders,
  Search,
} from 'lucide-react'
import { supabase } from '@/services/supabase'
import { useAppStore } from '@/app/useAppStore'
import type { StudentFrontOfficeRecord } from '@/types/frontOffice'
import { cn } from '@/utils/cn'
import { FeeAllocationTenureDrawer } from './FeeAllocationTenureDrawer'
import { generateTenureSchedule, TENURE_PLAN_OPTIONS, type FeeTenurePlanType } from './feeTenureHelpers'
import { FeeMastersConfigPanel } from './FeeMastersConfigPanel'
import {
  FEE_FREQUENCY_OPTIONS,
  getStudyYearOptionsForLevel,
  normalizeRouteCode,
  resolveInstitutionFeeMasters,
  type FeeHeadFrequency,
  type InstitutionFeeMasters,
} from './feeMasterHelpers'

type AdmissionRoute = string

interface FeeHead {
  head_name: string
  amount: number
  ledger_code: string
  frequency: FeeHeadFrequency
}

interface FeeStructureRow {
  id: string
  academic_year: string
  program_id: string | null
  program_level: string
  admission_route: AdmissionRoute
  study_year: number
  template_name: string
  fee_heads_json: FeeHead[]
  total_amount: number
  is_active: boolean
}

interface FeeAllocationRow {
  id: string
  academic_year: string
  student_id: string
  usn: string
  student_name: string
  program_code: string
  admission_route: string
  study_year: number
  gross_amount: number
  concession_amount: number
  concession_reason: string | null
  net_payable: number
  amount_paid: number
  balance_due: number
  last_payment_ref: string | null
  last_payment_mode: string | null
  tenure_plan_type?: FeeTenurePlanType
  status: 'ASSIGNED' | 'PARTIAL' | 'PAID' | 'HOLD'
}

interface Props {
  institutionId: string
  students: StudentFrontOfficeRecord[]
  programs: Array<{ id: string; code: string; name: string }>
  canManage: boolean
  mode?: 'TEMPLATES_ONLY' | 'LEDGER_ONLY' | 'BOTH'
}


function readStuField(s: StudentFrontOfficeRecord, key: string): unknown {
  return (s as unknown as Record<string, unknown>)[key]
}

function inferStudyYearFromStudent(s: StudentFrontOfficeRecord): number {
  const semRaw = Number(readStuField(s, 'current_sem') ?? readStuField(s, 'semester_number') ?? 0)
  if (Number.isFinite(semRaw) && semRaw >= 1) return Math.ceil(semRaw / 2)
  return 1
}

const TENURE_BADGE_LABELS: Record<string, string> = {
  ANNUAL_1: '1-Term Annual',
  TWO_TERM: '2-Term (60/40)',
  THREE_TERM: '3-Term (40/30/30)',
  CUSTOM: 'Custom Tenure',
}

export function FeeStructuresTab({ institutionId, students, programs, canManage, mode = 'BOTH' }: Props) {
  const queryClient = useQueryClient()
  const { session, activeAcademicYear, memberships } = useAppStore()
  const institutionName = memberships.find((m) => m.institution_id === institutionId)?.institution.name ?? 'Institution'

  const [subTab, setSubTab] = useState<'LEDGER' | 'TEMPLATES' | 'MASTERS'>(mode === 'LEDGER_ONLY' ? 'LEDGER' : 'TEMPLATES')
  const [ay, setAy] = useState(activeAcademicYear)
  const [notice, setNotice] = useState<string | null>(null)
  const [errorMsg, setErrorMsg] = useState<string | null>(null)

  // Template Builder state (hydrated dynamically from Institution Fee Masters)
  const [tplName, setTplName] = useState('')
  const [tplLevel, setTplLevel] = useState<string>('UG')
  const [tplProgId, setTplProgId] = useState('')
  const [tplRoute, setTplRoute] = useState<string>('')
  const [customRouteInput, setCustomRouteInput] = useState('')
  const [tplYear, setTplYear] = useState('1')
  const [heads, setHeads] = useState<FeeHead[]>([])
  const [headsDirty, setHeadsDirty] = useState(false)

  // Assign Student / Cohort state
  const [assignTplId, setAssignTplId] = useState('')
  const [assignUsn, setAssignUsn] = useState('')
  const [concessionAmt, setConcessionAmt] = useState('0')
  const [concessionReason, setConcessionReason] = useState('')
  const [ledgerSearch, setLedgerSearch] = useState('')
  const [assignMode, setAssignMode] = useState<'SINGLE' | 'BULK'>('SINGLE')
  const [assignTenurePlan, setAssignTenurePlan] = useState<FeeTenurePlanType>('TWO_TERM')
  const [assignFirstDueDate, setAssignFirstDueDate] = useState(() => new Date().toISOString().slice(0, 10))
  const [bulkBranch, setBulkBranch] = useState('ALL')
  const [bulkStudyYear, setBulkStudyYear] = useState('ALL')
  const [bulkSkipExisting, setBulkSkipExisting] = useState(true)
  const [drawerAlloc, setDrawerAlloc] = useState<FeeAllocationRow | null>(null)

  const { data: rawMasters } = useQuery<Partial<InstitutionFeeMasters> | null>({
    queryKey: ['institution_fee_masters', institutionId],
    enabled: Boolean(institutionId),
    staleTime: 120_000,
    queryFn: async () => {
      const { data, error } = await supabase
        .from('institution_fee_masters')
        .select('*')
        .eq('institution_id', institutionId)
        .maybeSingle()
      if (error) return null
      return (data as Partial<InstitutionFeeMasters> | null) ?? null
    },
  })

  const feeMasters = useMemo(() => resolveInstitutionFeeMasters(rawMasters), [rawMasters])
  const isMastersPersisted = Boolean(rawMasters?.institution_id)
  const studyYearOptions = useMemo(
    () => getStudyYearOptionsForLevel(feeMasters, tplLevel),
    [feeMasters, tplLevel]
  )

  useEffect(() => {
    const routeCodes = feeMasters.admission_routes_json.map((r) => r.code)
    if (routeCodes.length > 0 && (!tplRoute || (tplRoute !== '__CUSTOM__' && !routeCodes.includes(tplRoute)))) {
      setTplRoute(routeCodes[0])
    }
    const levelCodes = feeMasters.program_levels_json.map((l) => l.code)
    if (levelCodes.length > 0 && tplLevel !== 'ALL' && !levelCodes.includes(tplLevel)) {
      setTplLevel(levelCodes[0])
    }
    if (!headsDirty && feeMasters.fee_heads_catalog_json.length > 0) {
      setHeads(
        feeMasters.fee_heads_catalog_json.map((h) => ({
          head_name: h.head_name,
          amount: Number(h.default_amount) || 0,
          ledger_code: h.ledger_code,
          frequency: h.frequency,
        }))
      )
    }
  }, [feeMasters, headsDirty, tplLevel, tplRoute])

  useEffect(() => {
    const maxY = studyYearOptions[studyYearOptions.length - 1] ?? 4
    if (Number(tplYear) > maxY) setTplYear('1')
  }, [studyYearOptions, tplYear])

  const { data: structures = [], isLoading: loadingStructures } = useQuery<FeeStructureRow[]>({
    queryKey: ['student_fee_structures', institutionId, ay],
    queryFn: async () => {
      const { data, error } = await supabase
        .from('student_fee_structures')
        .select('*')
        .eq('institution_id', institutionId)
        .eq('academic_year', ay)
        .eq('is_active', true)
        .order('admission_route')
        .order('study_year')
      if (error) throw error
      return (data ?? []) as FeeStructureRow[]
    },
  })

  const { data: allocations = [], isLoading: loadingAllocs } = useQuery<FeeAllocationRow[]>({
    queryKey: ['student_fee_allocations', institutionId, ay],
    queryFn: async () => {
      const { data, error } = await supabase
        .from('student_fee_allocations')
        .select('*')
        .eq('institution_id', institutionId)
        .eq('academic_year', ay)
        .order('created_at', { ascending: false })
        .limit(3000)
      if (error) throw error
      return (data ?? []) as FeeAllocationRow[]
    },
  })

  const templateTotal = heads.reduce((s, h) => s + (Number(h.amount) || 0), 0)

  const saveStructureMutation = useMutation({
    mutationFn: async () => {
      const cleanHeads = heads.filter((h) => h.head_name.trim() !== '')
      if (cleanHeads.length === 0) throw new Error('Add at least one fee head.')
      const resolvedRoute =
        tplRoute === '__CUSTOM__' ? normalizeRouteCode(customRouteInput) : normalizeRouteCode(tplRoute)
      if (resolvedRoute.length < 2) throw new Error('Select or enter a valid Admission Route / Quota.')
      const name =
        tplName.trim() ||
        `${tplLevel} ${resolvedRoute} — Year ${tplYear} (${ay})`
      const { error } = await supabase.from('student_fee_structures').insert({
        institution_id: institutionId,
        academic_year: ay,
        program_id: tplProgId || null,
        program_level: tplLevel,
        admission_route: resolvedRoute,
        study_year: Math.max(1, Number(tplYear) || 1),
        template_name: name,
        fee_heads_json: cleanHeads,
        total_amount: cleanHeads.reduce((s, h) => s + (Number(h.amount) || 0), 0),
        created_by: session?.user.id ?? null,
        updated_by: session?.user.id ?? null,
      })
      if (error) throw error
      return name
    },
    onSuccess: (name) => {
      setErrorMsg(null)
      setTplName('')
      setNotice(`Saved fee structure template "${name}".`)
      queryClient.invalidateQueries({ queryKey: ['student_fee_structures', institutionId, ay] })
    },
    onError: (err) => setErrorMsg(err instanceof Error ? err.message : 'Failed to save template'),
  })

  const deleteStructureMutation = useMutation({
    mutationFn: async (id: string) => {
      const { error } = await supabase.from('student_fee_structures').update({ is_active: false }).eq('id', id)
      if (error) throw error
    },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['student_fee_structures', institutionId, ay] }),
  })

  const assignStudentMutation = useMutation({
    mutationFn: async () => {
      const tpl = structures.find((s) => s.id === assignTplId)
      if (!tpl) throw new Error('Select a Fee Structure Template first.')
      const q = assignUsn.trim().toUpperCase()
      const stu = students.find(
        (s) => s.registration_number.toUpperCase() === q || (s.admission_number ?? '').toUpperCase() === q
      )
      if (!stu) throw new Error(`No student found for USN / Admission No "${q}".`)

      const concession = Math.max(0, Number(concessionAmt) || 0)
      const { data: savedAlloc, error } = await supabase
        .from('student_fee_allocations')
        .upsert(
          {
            institution_id: institutionId,
            academic_year: ay,
            student_id: stu.id,
            usn: stu.registration_number,
            student_name: stu.full_name,
            program_code: stu.program_code,
            fee_structure_id: tpl.id,
            admission_route: tpl.admission_route,
            study_year: tpl.study_year,
            gross_amount: tpl.total_amount,
            concession_amount: concession,
            concession_reason: concessionReason.trim() || null,
            fee_heads_snapshot_json: tpl.fee_heads_json,
            tenure_plan_type: assignTenurePlan,
            status: 'ASSIGNED',
            created_by: session?.user.id ?? null,
            updated_by: session?.user.id ?? null,
          },
          { onConflict: 'institution_id,academic_year,student_id' }
        )
        .select('id, net_payable')
        .single()
      if (error) throw error

      const schedule = generateTenureSchedule({
        targetAmount: Number(savedAlloc?.net_payable ?? Math.max(0, tpl.total_amount - concession)),
        planType: assignTenurePlan,
        firstDueDateIso: assignFirstDueDate,
      })
      if (savedAlloc?.id && schedule.length > 0) {
        const { error: instErr } = await supabase.rpc('configure_student_fee_installments_atomic', {
          p_institution_id: institutionId,
          p_allocation_id: savedAlloc.id,
          p_plan_type: assignTenurePlan,
          p_installments: schedule,
        })
        if (instErr) throw instErr
      }
      return `${stu.registration_number} → ${tpl.template_name} (${TENURE_BADGE_LABELS[assignTenurePlan] ?? assignTenurePlan})`
    },
    onSuccess: (summary) => {
      setErrorMsg(null)
      setAssignUsn('')
      setConcessionAmt('0')
      setConcessionReason('')
      setNotice(`Assigned fee card: ${summary}.`)
      queryClient.invalidateQueries({ queryKey: ['student_fee_allocations', institutionId, ay] })
      queryClient.invalidateQueries({ queryKey: ['student_tuition_fee_ledger', institutionId] })
    },
    onError: (err) => setErrorMsg(err instanceof Error ? err.message : 'Assignment failed'),
  })

  const existingAllocatedStudentIds = useMemo(() => new Set(allocations.map((a) => a.student_id)), [allocations])

  const bulkCohortTargets = useMemo(() => {
    return students.filter((s) => {
      const st = String(readStuField(s, 'enrollment_status') ?? 'ACTIVE').toUpperCase()
      if (st.includes('DISCONTIN') || st.includes('GRADUAT') || st.includes('WITHDRAW')) return false
      if (bulkBranch !== 'ALL' && s.program_code !== bulkBranch) return false
      if (bulkStudyYear !== 'ALL' && inferStudyYearFromStudent(s) !== Number(bulkStudyYear)) return false
      if (bulkSkipExisting && existingAllocatedStudentIds.has(s.id)) return false
      return true
    })
  }, [students, bulkBranch, bulkStudyYear, bulkSkipExisting, existingAllocatedStudentIds])

  const bulkAssignCohortMutation = useMutation({
    mutationFn: async () => {
      const tpl = structures.find((s) => s.id === assignTplId)
      if (!tpl) throw new Error('Select a Fee Structure Template first.')
      if (bulkCohortTargets.length === 0) throw new Error('No eligible students match the selected branch/year filter.')

      const concession = Math.max(0, Number(concessionAmt) || 0)
      const nowIso = new Date().toISOString()
      let totalAssigned = 0
      let totalInstallments = 0

      for (let i = 0; i < bulkCohortTargets.length; i += 100) {
        const slice = bulkCohortTargets.slice(i, i + 100)
        const allocRows = slice.map((stu) => ({
          institution_id: institutionId,
          academic_year: ay,
          student_id: stu.id,
          usn: stu.registration_number,
          student_name: stu.full_name,
          program_code: stu.program_code,
          fee_structure_id: tpl.id,
          admission_route: tpl.admission_route,
          study_year: tpl.study_year,
          gross_amount: tpl.total_amount,
          concession_amount: concession,
          concession_reason: concessionReason.trim() || null,
          fee_heads_snapshot_json: tpl.fee_heads_json,
          tenure_plan_type: assignTenurePlan,
          status: 'ASSIGNED',
          created_by: session?.user.id ?? null,
          updated_by: session?.user.id ?? null,
          updated_at: nowIso,
        }))

        const { data: savedRows, error: allocErr } = await supabase
          .from('student_fee_allocations')
          .upsert(allocRows, { onConflict: 'institution_id,academic_year,student_id' })
          .select('id, student_id, academic_year, net_payable')
        if (allocErr) throw allocErr

        const saved = (savedRows ?? []) as Array<{ id: string; student_id: string; academic_year: string; net_payable: number }>
        totalAssigned += saved.length

        const instRows: Array<Record<string, unknown>> = []
        for (const row of saved) {
          const sched = generateTenureSchedule({
            targetAmount: Number(row.net_payable ?? Math.max(0, tpl.total_amount - concession)),
            planType: assignTenurePlan,
            firstDueDateIso: assignFirstDueDate,
          })
          for (const d of sched) {
            instRows.push({
              institution_id: institutionId,
              allocation_id: row.id,
              student_id: row.student_id,
              academic_year: row.academic_year,
              installment_no: d.installment_no,
              label: d.label,
              due_date: d.due_date,
              due_amount: d.due_amount,
              paid_amount: 0,
              status: 'UNPAID',
              created_by: session?.user.id ?? null,
              updated_by: session?.user.id ?? null,
            })
          }
        }

        for (let j = 0; j < instRows.length; j += 200) {
          const { error: iErr } = await supabase
            .from('student_fee_installments')
            .upsert(instRows.slice(j, j + 200), { onConflict: 'allocation_id,installment_no' })
          if (iErr) throw iErr
          totalInstallments += Math.min(200, instRows.length - j)
        }
      }

      return { totalAssigned, totalInstallments, tplName: tpl.template_name }
    },
    onSuccess: (res) => {
      setErrorMsg(null)
      setNotice(
        `Bulk assigned "${res.tplName}" (${TENURE_BADGE_LABELS[assignTenurePlan] ?? assignTenurePlan}) to ${res.totalAssigned} student(s) with ${res.totalInstallments} scheduled installment(s).`
      )
      queryClient.invalidateQueries({ queryKey: ['student_fee_allocations', institutionId, ay] })
      queryClient.invalidateQueries({ queryKey: ['student_tuition_fee_ledger', institutionId] })
    },
    onError: (err) => setErrorMsg(err instanceof Error ? err.message : 'Bulk cohort assignment failed'),
  })

  const recordPaymentMutation = useMutation({
    mutationFn: async ({ id, amt, mode, ref }: { id: string; amt: number; mode: string; ref: string }) => {
      const { data, error } = await supabase.rpc('post_student_fee_payment_fifo_atomic', {
        p_institution_id: institutionId,
        p_allocation_id: id,
        p_amount: amt,
        p_payment_mode: mode,
        p_payment_ref: ref || null,
        p_source_type: 'SELF',
        p_source_id: null,
        p_remarks: null,
      })
      if (error) throw error
      return data as { allocation_id: string; amount_paid_total: number; status: string }
    },
    onSuccess: (res) => {
      setErrorMsg(null)
      setNotice(`FIFO payment posted (${res.status} · Total Paid: ₹${Number(res.amount_paid_total).toLocaleString('en-IN')}).`)
      queryClient.invalidateQueries({ queryKey: ['student_fee_allocations', institutionId, ay] })
      queryClient.invalidateQueries({ queryKey: ['student_tuition_fee_ledger', institutionId] })
      queryClient.invalidateQueries({ queryKey: ['student_tuition_fee_ledger_drawer', institutionId] })
    },
    onError: (err) => setErrorMsg(err instanceof Error ? err.message : 'Payment recording failed'),
  })

  const exportFeeLedgerCsv = () => {
    const esc = (v: unknown) => `"${String(v ?? '').replace(/"/g, '""')}"`
    const header =
      'AY,USN,Student_Name,Branch,Admission_Route,Study_Year,Gross_Fee,Concession,Concession_Reason,Net_Payable,Amount_Paid,Balance_Due,Last_Mode,Last_Ref,Status'
    const lines = [
      header,
      ...filteredAllocations.map((a) =>
        [
          a.academic_year,
          a.usn,
          a.student_name,
          a.program_code,
          a.admission_route,
          a.study_year,
          a.gross_amount,
          a.concession_amount,
          a.concession_reason ?? '',
          a.net_payable,
          a.amount_paid,
          a.balance_due,
          a.last_payment_mode ?? '',
          a.last_payment_ref ?? '',
          a.status,
        ]
          .map(esc)
          .join(',')
      ),
    ]
    const blob = new Blob(['\uFEFF' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8;' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `Student_Fee_Ledger_${ay}.csv`
    a.click()
    URL.revokeObjectURL(url)
  }

  const filteredAllocations = useMemo(() => {
    const q = ledgerSearch.trim().toLowerCase()
    if (!q) return allocations
    return allocations.filter((a) =>
      `${a.usn} ${a.student_name} ${a.program_code} ${a.admission_route} ${a.last_payment_ref ?? ''}`
        .toLowerCase()
        .includes(q)
    )
  }, [allocations, ledgerSearch])

  const ledgerSummary = useMemo(() => {
    let totalDemand = 0
    let totalPaid = 0
    let totalBalance = 0
    for (const a of filteredAllocations) {
      totalDemand += Number(a.net_payable || 0)
      totalPaid += Number(a.amount_paid || 0)
      totalBalance += Number(a.balance_due || 0)
    }
    return { totalDemand, totalPaid, totalBalance }
  }, [filteredAllocations])

  return (
    <div className="space-y-4 text-xs">
      <div className="flex flex-wrap items-center justify-between gap-2">
        {mode === 'BOTH' ? (
          <div className="inline-flex flex-wrap rounded-md border border-slate-300 bg-white p-0.5">
            <button
              type="button"
              onClick={() => setSubTab('TEMPLATES')}
              className={cn(
                'rounded px-3 py-1.5 font-bold transition',
                subTab === 'TEMPLATES' ? 'bg-indigo-600 text-white' : 'text-slate-600 hover:text-slate-900'
              )}
            >
              Route-Wise Fee Templates ({structures.length})
            </button>
            <button
              type="button"
              onClick={() => setSubTab('MASTERS')}
              className={cn(
                'inline-flex items-center gap-1 rounded px-3 py-1.5 font-bold transition',
                subTab === 'MASTERS' ? 'bg-indigo-600 text-white' : 'text-slate-600 hover:text-slate-900'
              )}
            >
              <Sliders className="h-3.5 w-3.5" /> Fee Masters ({feeMasters.admission_routes_json.length} Routes)
            </button>
            <button
              type="button"
              onClick={() => setSubTab('LEDGER')}
              className={cn(
                'rounded px-3 py-1.5 font-bold transition',
                subTab === 'LEDGER' ? 'bg-indigo-600 text-white' : 'text-slate-600 hover:text-slate-900'
              )}
            >
              Student Fee Cards &amp; Due Ledger ({allocations.length})
            </button>
          </div>
        ) : mode === 'TEMPLATES_ONLY' ? (
          <div className="space-y-1.5">
            <div className="flex flex-wrap items-center gap-2">
              <div className="inline-flex rounded-md border border-slate-300 bg-white p-0.5">
                <button
                  type="button"
                  onClick={() => setSubTab('TEMPLATES')}
                  className={cn(
                    'rounded px-3 py-1.5 font-bold transition',
                    subTab === 'TEMPLATES' ? 'bg-indigo-600 text-white' : 'text-slate-600 hover:text-slate-900'
                  )}
                >
                  Fee Structure Templates ({structures.length})
                </button>
                <button
                  type="button"
                  onClick={() => setSubTab('MASTERS')}
                  className={cn(
                    'inline-flex items-center gap-1 rounded px-3 py-1.5 font-bold transition',
                    subTab === 'MASTERS' ? 'bg-indigo-600 text-white' : 'text-slate-600 hover:text-slate-900'
                  )}
                >
                  <Sliders className="h-3.5 w-3.5" /> Institution Fee Masters (Routes · Heads · Subsidies)
                </button>
              </div>
              {!isMastersPersisted && (
                <span className="rounded-full bg-amber-100 border border-amber-300 px-2.5 py-0.5 text-[10px] font-bold text-amber-900">
                  Starter Preset Active — Customize in Fee Masters
                </span>
              )}
            </div>
            <p className="text-[11px] text-slate-500">
              Multi-tenant configuration controlled by Institution Head / Principal / Finance Controller. Zero hardcoded quotas or fee heads.
            </p>
          </div>
        ) : (
          <div>
            <h3 className="text-sm font-bold text-slate-900">
              Student Onboarding / Annual Fee Cards &amp; Due Ledger ({allocations.length})
            </h3>
            <p className="text-[11px] text-slate-500">
              Templates &amp; quotas are configured by Institution Setup. Assign an approved route template to students and manage tenures, loans, and subsidies below.
            </p>
          </div>
        )}

        <div className="flex items-center gap-2">
          <label className="font-semibold text-slate-600">AY:</label>
          <input
            value={ay}
            onChange={(e) => setAy(e.target.value)}
            className="w-24 rounded border border-slate-300 bg-white px-2 py-1 font-mono"
          />
          {subTab === 'LEDGER' && (
            <button
              type="button"
              onClick={exportFeeLedgerCsv}
              className="inline-flex items-center gap-1.5 rounded-md bg-emerald-600 px-3 py-1.5 font-bold text-white hover:bg-emerald-700"
            >
              <FileSpreadsheet className="h-3.5 w-3.5" /> Export Finance CSV
            </button>
          )}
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

      {subTab === 'MASTERS' ? (
        <FeeMastersConfigPanel
          institutionId={institutionId}
          masters={feeMasters}
          isPersisted={isMastersPersisted}
          canManage={canManage}
          onSaved={() => setHeadsDirty(false)}
        />
      ) : subTab === 'TEMPLATES' ? (
        <div className="space-y-4">
          {canManage && (
            <div className="rounded-lg border border-indigo-200 bg-white p-4 space-y-3">
              <h3 className="text-sm font-bold text-slate-900 flex items-center gap-1.5 border-b border-slate-100 pb-2">
                <Wallet className="h-4 w-4 text-indigo-600" />
                Configure Route-Wise Onboarding / Annual Expenditure Sheet ({ay})
              </h3>

              <div className="grid grid-cols-1 md:grid-cols-6 gap-2.5">
                <div className="md:col-span-2">
                  <label className="block font-semibold text-slate-700 mb-1">Template Name</label>
                  <input
                    placeholder={`e.g. ${tplLevel} ${tplRoute === '__CUSTOM__' ? customRouteInput || 'QUOTA' : tplRoute || 'MERIT'} Year ${tplYear} (${ay})`}
                    value={tplName}
                    onChange={(e) => setTplName(e.target.value)}
                    className="w-full rounded border border-slate-300 px-2.5 py-1.5"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Admission Route *</label>
                  <select
                    value={tplRoute}
                    onChange={(e) => setTplRoute(e.target.value)}
                    className="w-full rounded border border-slate-300 bg-white px-2 py-1.5 font-semibold"
                  >
                    {feeMasters.admission_routes_json.map((r) => (
                      <option key={r.code} value={r.code}>
                        {r.label} ({r.code})
                      </option>
                    ))}
                    <option value="__CUSTOM__">+ Custom Route...</option>
                  </select>
                  {tplRoute === '__CUSTOM__' && (
                    <input
                      value={customRouteInput}
                      onChange={(e) => setCustomRouteInput(e.target.value.toUpperCase())}
                      placeholder="Enter custom route code..."
                      className="mt-1 w-full rounded border border-indigo-300 px-2 py-1 font-mono uppercase text-[11px]"
                    />
                  )}
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Level</label>
                  <select
                    value={tplLevel}
                    onChange={(e) => setTplLevel(e.target.value)}
                    className="w-full rounded border border-slate-300 bg-white px-2 py-1.5"
                  >
                    {feeMasters.program_levels_json.map((l) => (
                      <option key={l.code} value={l.code}>
                        {l.label}
                      </option>
                    ))}
                    <option value="ALL">All Levels</option>
                  </select>
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Program / Branch (Opt)</label>
                  <select value={tplProgId} onChange={(e) => setTplProgId(e.target.value)} className="w-full rounded border border-slate-300 bg-white px-2 py-1.5">
                    <option value="">All Programs</option>
                    {programs.map((p) => (
                      <option key={p.id} value={p.id}>{p.code}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Study Year</label>
                  <select value={tplYear} onChange={(e) => setTplYear(e.target.value)} className="w-full rounded border border-slate-300 bg-white px-2 py-1.5">
                    {studyYearOptions.map((y) => (
                      <option key={y} value={String(y)}>Year {y}</option>
                    ))}
                  </select>
                </div>
              </div>

              {/* Dynamic Fee Heads Editor */}
              <div className="space-y-1.5 pt-2 border-t border-slate-100">
                <div className="flex items-center justify-between">
                  <span className="font-semibold text-slate-700">Expenditure / Fee Head Breakup (with Tally Ledger Codes)</span>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => {
                        setHeadsDirty(false)
                        setHeads(
                          feeMasters.fee_heads_catalog_json.map((h) => ({
                            head_name: h.head_name,
                            amount: Number(h.default_amount) || 0,
                            ledger_code: h.ledger_code,
                            frequency: h.frequency,
                          }))
                        )
                      }}
                      className="rounded border border-slate-300 bg-slate-50 px-2 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-100"
                    >
                      Load Master Heads
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setHeadsDirty(true)
                        setHeads((prev) => [
                          ...prev,
                          { head_name: '', amount: 0, ledger_code: 'FEE-MISC', frequency: 'ANNUAL' },
                        ])
                      }}
                      className="inline-flex items-center gap-1 rounded bg-emerald-600 px-2.5 py-1 text-[11px] font-bold text-white"
                    >
                      <Plus className="h-3 w-3" /> Add Head
                    </button>
                  </div>
                </div>
                {heads.map((h, idx) => (
                  <div key={idx} className="grid grid-cols-12 gap-2 items-center">
                    <input
                      placeholder="Fee head name..."
                      value={h.head_name}
                      onChange={(e) => {
                        setHeadsDirty(true)
                        setHeads((p) => p.map((x, i) => (i === idx ? { ...x, head_name: e.target.value } : x)))
                      }}
                      className="col-span-5 rounded border border-slate-300 px-2 py-1"
                    />
                    <input
                      type="number"
                      min={0}
                      value={h.amount}
                      onChange={(e) => {
                        setHeadsDirty(true)
                        setHeads((p) => p.map((x, i) => (i === idx ? { ...x, amount: Number(e.target.value) || 0 } : x)))
                      }}
                      className="col-span-2 rounded border border-slate-300 px-2 py-1 font-bold"
                    />
                    <input
                      placeholder="Ledger Code"
                      value={h.ledger_code}
                      onChange={(e) => {
                        setHeadsDirty(true)
                        setHeads((p) => p.map((x, i) => (i === idx ? { ...x, ledger_code: e.target.value.toUpperCase() } : x)))
                      }}
                      className="col-span-2 rounded border border-slate-300 px-2 py-1 font-mono uppercase"
                    />
                    <select
                      value={h.frequency}
                      onChange={(e) => {
                        setHeadsDirty(true)
                        setHeads((p) => p.map((x, i) => (i === idx ? { ...x, frequency: e.target.value as FeeHead['frequency'] } : x)))
                      }}
                      className="col-span-2 rounded border border-slate-300 bg-white px-1.5 py-1"
                    >
                      {FEE_FREQUENCY_OPTIONS.map((f) => (
                        <option key={f.value} value={f.value}>{f.label}</option>
                      ))}
                    </select>
                    <button
                      type="button"
                      onClick={() => { setHeadsDirty(true); setHeads((p) => p.filter((_, i) => i !== idx)) }}
                      className="col-span-1 text-red-500 flex justify-center"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                ))}
              </div>

              <div className="flex items-center justify-between pt-2 border-t border-slate-100">
                <span className="font-bold text-slate-900">
                  Total Annual Template Fee: <strong className="text-indigo-700 text-sm">₹{templateTotal.toLocaleString('en-IN')}</strong>
                </span>
                <button
                  type="button"
                  disabled={saveStructureMutation.isPending}
                  onClick={() => saveStructureMutation.mutate()}
                  className="inline-flex items-center gap-1.5 rounded-md bg-indigo-600 px-4 py-1.5 font-bold text-white hover:bg-indigo-700"
                >
                  <Save className="h-3.5 w-3.5" /> Save Fee Template
                </button>
              </div>
            </div>
          )}

          {/* Configured Templates Grid */}
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
            {loadingStructures ? (
              <p className="col-span-3 py-8 text-center text-slate-500">Loading templates...</p>
            ) : structures.length === 0 ? (
              <p className="col-span-3 py-8 text-center text-slate-500">No route-wise fee structures configured for {ay} yet.</p>
            ) : (
              structures.map((st) => (
                <div key={st.id} className="rounded-xl border border-slate-200 bg-white p-4 space-y-2.5 shadow-xs">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <span className="rounded bg-indigo-100 px-2 py-0.5 text-[10px] font-extrabold text-indigo-900">
                        {st.admission_route} · {st.program_level} · Year {st.study_year}
                      </span>
                      <p className="font-bold text-slate-900 mt-1">{st.template_name}</p>
                    </div>
                    {canManage && (
                      <button type="button" onClick={() => deleteStructureMutation.mutate(st.id)} className="text-slate-400 hover:text-red-600">
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>
                  <div className="divide-y divide-slate-100 text-[11px]">
                    {(st.fee_heads_json ?? []).map((h, i) => (
                      <div key={i} className="py-1 flex justify-between">
                        <span className="text-slate-600">{h.head_name} <span className="font-mono text-[9px] text-slate-400">({h.ledger_code})</span></span>
                        <span className="font-mono font-bold">₹{Number(h.amount).toLocaleString('en-IN')}</span>
                      </div>
                    ))}
                  </div>
                  <div className="pt-2 border-t border-slate-200 flex items-center justify-between">
                    <span className="font-bold text-slate-700">Total</span>
                    <span className="text-sm font-extrabold text-indigo-950">₹{Number(st.total_amount).toLocaleString('en-IN')}</span>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      ) : (
        /* STUDENT FEE CARDS & DUE LEDGER */
        <div className="space-y-4">
          {/* KPI Summary & 0067 Capabilities Ribbon */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5">
            <div className="rounded-xl border border-slate-200 bg-white p-3">
              <p className="text-[11px] text-slate-500">Assigned Fee Cards ({ay})</p>
              <p className="text-lg font-extrabold text-slate-900 mt-0.5">{filteredAllocations.length}</p>
              <p className="text-[10px] text-slate-500">{structures.length} active route template(s)</p>
            </div>
            <div className="rounded-xl border border-slate-200 bg-white p-3">
              <p className="text-[11px] text-slate-500">Total Annual Demand</p>
              <p className="text-lg font-extrabold font-mono text-slate-900 mt-0.5">
                ₹{ledgerSummary.totalDemand.toLocaleString('en-IN')}
              </p>
              <p className="text-[10px] text-slate-500">Net payable across ledger</p>
            </div>
            <div className="rounded-xl border border-emerald-200 bg-emerald-50/40 p-3">
              <p className="text-[11px] text-emerald-800">Collected (FIFO / Loan / SSP)</p>
              <p className="text-lg font-extrabold font-mono text-emerald-900 mt-0.5">
                ₹{ledgerSummary.totalPaid.toLocaleString('en-IN')}
              </p>
              <p className="text-[10px] text-emerald-700">Reconciled receipts</p>
            </div>
            <div className="rounded-xl border border-indigo-200 bg-indigo-50/40 p-3">
              <p className="text-[11px] text-indigo-800">Balance Due</p>
              <p className="text-lg font-extrabold font-mono text-indigo-950 mt-0.5">
                ₹{ledgerSummary.totalBalance.toLocaleString('en-IN')}
              </p>
              <p className="text-[10px] text-indigo-700">Click Tenure / Loans per student</p>
            </div>
          </div>

          <div className="rounded-lg border border-indigo-200 bg-indigo-50/50 px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-[11px] text-indigo-950">
            <span className="inline-flex items-center gap-1.5 font-semibold">
              <Landmark className="h-3.5 w-3.5 text-indigo-600 shrink-0" />
              Active Ledger Capabilities: 1 / 2 / 3-Term &amp; Custom Payment Tenures · FIFO Installment Settlement · Education Loan Grace Shield · SSP / Govt Subsidy Accounting · 1-Click Bank Fee Demand Letter PDF
            </span>
          </div>

          {structures.length === 0 && (
            <div className="rounded-lg border border-amber-300 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-950 flex items-start gap-2">
              <AlertTriangle className="h-4 w-4 text-amber-600 shrink-0 mt-0.5" />
              <div>
                <p className="font-bold">No Fee Structure Templates defined for AY {ay} yet.</p>
                <p className="text-[11px] text-amber-800">
                  Go to <strong>Administration &amp; Setup → Institution Setup → Fees</strong> tab to create route templates
                  (KCET / COMEDK / Management / SNQ / PGCET) for <strong>{ay}</strong>, then assign them individually or in
                  bulk below.
                </p>
              </div>
            </div>
          )}

          {canManage && (
            <div className="rounded-xl border border-slate-200 bg-white p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-2.5">
                <h3 className="text-sm font-bold text-slate-900 flex items-center gap-1.5">
                  <Users className="h-4 w-4 text-indigo-600" />
                  Assign Fee Card &amp; Payment Tenure ({ay})
                </h3>
                <div className="inline-flex rounded-md border border-slate-300 bg-slate-50 p-0.5 text-[11px]">
                  <button
                    type="button"
                    onClick={() => setAssignMode('SINGLE')}
                    className={cn(
                      'rounded px-2.5 py-1 font-bold transition',
                      assignMode === 'SINGLE' ? 'bg-indigo-600 text-white' : 'text-slate-600 hover:text-slate-900'
                    )}
                  >
                    Single Student USN
                  </button>
                  <button
                    type="button"
                    onClick={() => setAssignMode('BULK')}
                    className={cn(
                      'inline-flex items-center gap-1 rounded px-2.5 py-1 font-bold transition',
                      assignMode === 'BULK' ? 'bg-indigo-600 text-white' : 'text-slate-600 hover:text-slate-900'
                    )}
                  >
                    <Layers className="h-3 w-3" /> Bulk Cohort Assign
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-6 gap-2.5 items-end">
                <div className="md:col-span-2">
                  <label className="block font-semibold text-slate-700 mb-1">Fee Template *</label>
                  <select value={assignTplId} onChange={(e) => setAssignTplId(e.target.value)} className="w-full rounded border border-slate-300 bg-white px-2.5 py-1.5">
                    <option value="">Select route template...</option>
                    {structures.map((st) => (
                      <option key={st.id} value={st.id}>
                        {st.template_name} (₹{Number(st.total_amount).toLocaleString('en-IN')})
                      </option>
                    ))}
                  </select>
                </div>
                <div className="md:col-span-2">
                  <label className="block font-semibold text-slate-700 mb-1">Default Payment Tenure *</label>
                  <select
                    value={assignTenurePlan}
                    onChange={(e) => setAssignTenurePlan(e.target.value as FeeTenurePlanType)}
                    className="w-full rounded border border-indigo-300 bg-indigo-50/40 px-2.5 py-1.5 font-semibold text-indigo-950"
                  >
                    {TENURE_PLAN_OPTIONS.map((o) => (
                      <option key={o.id} value={o.id}>
                        {o.label}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Term-1 Due Date</label>
                  <input
                    type="date"
                    value={assignFirstDueDate}
                    onChange={(e) => setAssignFirstDueDate(e.target.value)}
                    className="w-full rounded border border-slate-300 px-2 py-1.5 font-mono"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Concession (₹)</label>
                  <input type="number" min={0} value={concessionAmt} onChange={(e) => setConcessionAmt(e.target.value)} className="w-full rounded border border-slate-300 px-2 py-1.5" />
                </div>
              </div>

              {assignMode === 'SINGLE' ? (
                <div className="grid grid-cols-1 md:grid-cols-6 gap-2.5 items-end">
                  <div className="md:col-span-2">
                    <label className="block font-semibold text-slate-700 mb-1">Student USN / Adm No *</label>
                    <input value={assignUsn} onChange={(e) => setAssignUsn(e.target.value.toUpperCase())} placeholder="1AM26CS001" className="w-full rounded border border-slate-300 px-2.5 py-1.5 font-mono uppercase" />
                  </div>
                  <div className="md:col-span-2">
                    <label className="block font-semibold text-slate-700 mb-1">Scholarship / Note</label>
                    <input value={concessionReason} onChange={(e) => setConcessionReason(e.target.value)} placeholder="SSP / Merit / Loan" className="w-full rounded border border-slate-300 px-2 py-1.5" />
                  </div>
                  <div className="md:col-span-2">
                    <button
                      type="button"
                      disabled={assignStudentMutation.isPending}
                      onClick={() => assignStudentMutation.mutate()}
                      className="w-full rounded-md bg-indigo-600 px-3 py-1.5 font-bold text-white hover:bg-indigo-700 disabled:opacity-50"
                    >
                      {assignStudentMutation.isPending ? 'Assigning...' : 'Assign Fee Card + Tenure'}
                    </button>
                  </div>
                </div>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-6 gap-2.5 items-end rounded-lg bg-slate-50 border border-slate-200 p-3">
                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">Branch</label>
                    <select value={bulkBranch} onChange={(e) => setBulkBranch(e.target.value)} className="w-full rounded border border-slate-300 bg-white px-2 py-1.5">
                      <option value="ALL">All Branches</option>
                      {programs.map((p) => (
                        <option key={p.id} value={p.code}>{p.code}</option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">Study Year</label>
                    <select value={bulkStudyYear} onChange={(e) => setBulkStudyYear(e.target.value)} className="w-full rounded border border-slate-300 bg-white px-2 py-1.5">
                      <option value="ALL">All Years</option>
                      {getStudyYearOptionsForLevel(feeMasters, 'ALL').map((y) => (
                        <option key={y} value={String(y)}>Year {y}</option>
                      ))}
                    </select>
                  </div>
                  <div className="md:col-span-2 flex items-center gap-2 pb-1.5">
                    <input
                      id="bulk-skip-existing"
                      type="checkbox"
                      checked={bulkSkipExisting}
                      onChange={(e) => setBulkSkipExisting(e.target.checked)}
                      className="rounded border-slate-300 text-indigo-600"
                    />
                    <label htmlFor="bulk-skip-existing" className="text-[11px] text-slate-700 font-medium">
                      Skip students already assigned for {ay}
                    </label>
                  </div>
                  <div className="md:col-span-2">
                    <button
                      type="button"
                      disabled={bulkAssignCohortMutation.isPending || bulkCohortTargets.length === 0 || !assignTplId}
                      onClick={() => {
                        if (window.confirm(`Assign selected template & tenure schedule to ${bulkCohortTargets.length} student(s)?`)) {
                          bulkAssignCohortMutation.mutate()
                        }
                      }}
                      className="w-full rounded-md bg-emerald-600 px-3 py-1.5 font-bold text-white hover:bg-emerald-700 disabled:opacity-40"
                    >
                      {bulkAssignCohortMutation.isPending
                        ? 'Assigning Cohort...'
                        : `Bulk Assign (${bulkCohortTargets.length} Students)`}
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}

          <div className="rounded-lg border border-slate-200 bg-white overflow-hidden">
            <div className="p-3 bg-slate-50 border-b border-slate-200 flex items-center justify-between">
              <div className="relative flex-1 max-w-md">
                <Search className="h-3.5 w-3.5 text-slate-400 absolute left-2.5 top-2" />
                <input
                  value={ledgerSearch}
                  onChange={(e) => setLedgerSearch(e.target.value)}
                  placeholder="Search USN, student name, route, or receipt ref..."
                  className="w-full rounded border border-slate-300 bg-white pl-8 pr-2.5 py-1.5"
                />
              </div>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left">
                <thead className="bg-slate-50/70 border-b border-slate-200 text-slate-600">
                  <tr>
                    <th className="px-3 py-2.5">Student &amp; Route</th>
                    <th className="px-3 py-2.5 text-right">Net Payable</th>
                    <th className="px-3 py-2.5 text-right">Paid</th>
                    <th className="px-3 py-2.5 text-right">Balance Due</th>
                    <th className="px-3 py-2.5">Status</th>
                    {canManage && <th className="px-3 py-2.5 text-right">Tenure · Loans · Pay</th>}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {loadingAllocs ? (
                    <tr><td colSpan={6} className="px-4 py-8 text-center text-slate-500">Loading fee ledger...</td></tr>
                  ) : filteredAllocations.length === 0 ? (
                    <tr><td colSpan={6} className="px-4 py-8 text-center text-slate-500">No student fee cards assigned for {ay} yet. Assign a template above (single USN or Bulk Cohort), then click Tenure / Loans on any student row to customize installments, Education Loans, SSP Subsidies, or print a Bank Demand Letter PDF.</td></tr>
                  ) : (
                    filteredAllocations.map((a) => (
                      <tr key={a.id} className="hover:bg-slate-50">
                        <td className="px-3 py-2.5">
                          <span className="font-mono font-bold text-slate-900">{a.usn}</span> · {a.student_name}
                          <p className="text-[10px] text-slate-500">
                            {a.program_code} · <strong>{a.admission_route}</strong> · Year {a.study_year}
                            {a.tenure_plan_type && (
                              <span className="ml-1.5 rounded bg-indigo-50 border border-indigo-200 px-1.5 py-0.2 text-[9px] font-bold text-indigo-800">
                                {TENURE_BADGE_LABELS[a.tenure_plan_type] ?? a.tenure_plan_type}
                              </span>
                            )}
                            {a.concession_amount > 0 ? ` · Concession ₹${a.concession_amount}` : ''}
                          </p>
                        </td>
                        <td className="px-3 py-2.5 text-right font-mono font-semibold">₹{Number(a.net_payable).toLocaleString('en-IN')}</td>
                        <td className="px-3 py-2.5 text-right font-mono font-semibold text-emerald-700">₹{Number(a.amount_paid).toLocaleString('en-IN')}</td>
                        <td className="px-3 py-2.5 text-right font-mono font-extrabold text-red-700">₹{Number(a.balance_due).toLocaleString('en-IN')}</td>
                        <td className="px-3 py-2.5">
                          <span
                            className={cn(
                              'rounded-full px-2 py-0.5 text-[10px] font-bold',
                              a.status === 'PAID'
                                ? 'bg-emerald-100 text-emerald-800'
                                : a.status === 'PARTIAL'
                                  ? 'bg-amber-100 text-amber-900'
                                  : 'bg-slate-100 text-slate-700'
                            )}
                          >
                            {a.status}
                          </span>
                          {a.last_payment_ref && <p className="font-mono text-[10px] text-slate-400 mt-0.5">{a.last_payment_ref}</p>}
                        </td>
                        {canManage && (
                          <td className="px-3 py-2.5 text-right space-x-1.5 whitespace-nowrap">
                            <button
                              type="button"
                              onClick={() => setDrawerAlloc(a)}
                              className="inline-flex items-center gap-1 rounded border border-indigo-300 bg-indigo-50 px-2.5 py-1 text-[11px] font-bold text-indigo-800 hover:bg-indigo-100"
                            >
                              <CalendarClock className="h-3 w-3" /> Tenure / Loans
                            </button>
                            {a.balance_due > 0 && (
                              <button
                                type="button"
                                onClick={() => {
                                  const amtStr = window.prompt(`Enter installment amount received for ${a.usn} (Balance ₹${a.balance_due}):`, String(a.balance_due))
                                  if (!amtStr) return
                                  const ref = window.prompt('Enter UTR / Receipt / DD Reference:', '') ?? ''
                                  recordPaymentMutation.mutate({
                                    id: a.id,
                                    amt: Number(amtStr),
                                    mode: 'UPI_OR_BANK',
                                    ref,
                                  })
                                }}
                                className="inline-flex items-center gap-1 rounded bg-emerald-600 px-2.5 py-1 text-[11px] font-bold text-white hover:bg-emerald-700"
                              >
                                <CreditCard className="h-3 w-3" /> Post Payment
                              </button>
                            )}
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
      )}

      {drawerAlloc && (
        <FeeAllocationTenureDrawer
          institutionId={institutionId}
          institutionName={institutionName}
          allocationId={drawerAlloc.id}
          studentId={drawerAlloc.student_id}
          academicYear={drawerAlloc.academic_year}
          canManage={canManage}
          onClose={() => setDrawerAlloc(null)}
        />
      )}
    </div>
  )
}
