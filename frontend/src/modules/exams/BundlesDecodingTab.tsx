import { useMemo, useRef, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import Papa from 'papaparse'
import { CheckCircle2, KeyRound, Package } from 'lucide-react'
import { supabase, fetchAllRows } from '@/services/supabase'
import { useAppStore } from '@/app/useAppStore'
import type {
  BundleStatus,
  EvaluatorStaffOption,
  ExamBundleScriptItem,
  ExamCycle,
  ExamScriptBundle,
  ProgramLevel,
  ScriptEvalStatus,
} from '@/types/exams'
import {
  buildCourseBranchBundles,
  normalizeCourseCode,
  type BundleSourceScript,
} from './bundleEngine'
import { BUILTIN_EVALUATION_PATTERNS } from './evaluationPatterns'
import { cn } from '@/utils/cn'
import {
  buildDecodedCourseResultRow,
  downloadCsv,
  resolveUniqueBundleCode,
  scaleSeeMarks,
  unwrap,
} from './bundles-decoding/helpers'
import { printBundleEvaluatorSheet } from './bundles-decoding/bundlePrint'
import { BundleGeneratorPanel } from './bundles-decoding/BundleGeneratorPanel'
import { BundleEvaluationPanel } from './bundles-decoding/BundleEvaluationPanel'

interface Props {
  institutionId: string
  institutionName: string
  cycle: ExamCycle | null
  canDecode: boolean
}

export function BundlesDecodingTab({ institutionId, institutionName, cycle, canDecode }: Props) {
  const queryClient = useQueryClient()
  const { session } = useAppStore()
  const csvInputRef = useRef<HTMLInputElement | null>(null)

  const [subTab, setSubTab] = useState<'BUNDLES' | 'EVALUATION'>('BUNDLES')
  const [levelFilter, setLevelFilter] = useState<'ALL' | 'UG' | 'PG'>('ALL')
  const [maxBundleSize, setMaxBundleSize] = useState('30')
  const [splitSeriesBranches, setSplitSeriesBranches] = useState('CS, CSE')
  const [splitAllBranches, setSplitAllBranches] = useState(false)
  const [shuffleDummyCodes, setShuffleDummyCodes] = useState(true)
  const [requireLockedFormA, setRequireLockedFormA] = useState(true)
  const [selectedPatternCode, setSelectedPatternCode] = useState('VTU_10Q_5MOD_OR')
  const [includeUnseatedApproved, setIncludeUnseatedApproved] = useState(false)
  const [defaultSeeMax, setDefaultSeeMax] = useState('100')
  const [defaultSeeScale, setDefaultSeeScale] = useState('50')
  const [notice, setNotice] = useState<string | null>(null)

  const [selectedBundleId, setSelectedBundleId] = useState('')
  const [revealUsn, setRevealUsn] = useState(false)
  const [evaluatorDraftName, setEvaluatorDraftName] = useState('')
  const [evaluatorStaffId, setEvaluatorStaffId] = useState('')

  const { data: staffOptions = [] } = useQuery<EvaluatorStaffOption[]>({
    queryKey: ['exam_evaluators', institutionId],
    queryFn: async () => {
      const { data, error } = await supabase
        .from('staff_profiles')
        .select('id, employee_code, full_name, department_label, is_evaluator')
        .eq('institution_id', institutionId)
        .is('deleted_at', null)
        .eq('is_active', true)
        .order('is_evaluator', { ascending: false })
        .order('full_name', { ascending: true })
      if (error) throw error
      return (data ?? []) as EvaluatorStaffOption[]
    },
  })

  const { data: bundles = [], isLoading: loadingBundles } = useQuery<ExamScriptBundle[]>({
    queryKey: ['exam_script_bundles', institutionId, cycle?.id],
    enabled: Boolean(cycle?.id),
    queryFn: async () => {
      const { data, error } = await supabase
        .from('exam_script_bundles')
        .select('*, course_catalog (title)')
        .eq('institution_id', institutionId)
        .eq('exam_cycle_id', cycle!.id)
        .order('effective_course_code', { ascending: true })
        .order('program_code', { ascending: true })
        .order('usn_series_prefix', { ascending: true })
        .order('bundle_sequence', { ascending: true })
      if (error) throw error
      return (data ?? []).map((row) => {
        const cc = unwrap(row.course_catalog as { title: string } | { title: string }[] | null)
        return {
          id: row.id as string,
          institution_id: row.institution_id as string,
          exam_cycle_id: row.exam_cycle_id as string,
          course_id: row.course_id as string,
          effective_course_code: row.effective_course_code as string,
          course_title: cc?.title ?? '—',
          program_id: row.program_id as string,
          program_code: row.program_code as string,
          program_level: (row.program_level as ProgramLevel) ?? 'UG',
          usn_series_prefix: (row.usn_series_prefix as string | null) ?? null,
          bundle_code: row.bundle_code as string,
          bundle_sequence: Number(row.bundle_sequence ?? 1),
          max_bundle_size: Number(row.max_bundle_size ?? 30),
          script_count: Number(row.script_count ?? 0),
          see_max_marks: Number(row.see_max_marks ?? 100),
          see_scale_to: Number(row.see_scale_to ?? 50),
          evaluator_staff_id: (row.evaluator_staff_id as string | null) ?? null,
          evaluator_name: (row.evaluator_name as string | null) ?? null,
          status: row.status as BundleStatus,
          dispatched_at: (row.dispatched_at as string | null) ?? null,
          evaluated_at: (row.evaluated_at as string | null) ?? null,
          decoded_at: (row.decoded_at as string | null) ?? null,
          remarks: (row.remarks as string | null) ?? null,
          created_at: row.created_at as string,
        }
      })
    },
  })

  const { data: sourceScripts = [] } = useQuery<BundleSourceScript[]>({
    queryKey: ['exam_bundle_sources', institutionId, cycle?.id, includeUnseatedApproved, requireLockedFormA],
    enabled: Boolean(cycle?.id && canDecode),
    queryFn: async () => {
      const [seatsData, existingScriptsData] = await Promise.all([
        fetchAllRows<Record<string, unknown>>((from, to) =>
          supabase
            .from('exam_seat_allotments')
            .select(`
              id, registration_id, registration_course_id, student_id, course_id, program_id,
              effective_course_code, attendance_status, booklet_number,
              students (registration_number, full_name),
              course_catalog (course_code, title),
              programs (code, program_level),
              exam_room_allotment_runs!inner (status)
            `)
            .eq('institution_id', institutionId)
            .eq('exam_cycle_id', cycle!.id)
            .in('attendance_status', ['PRESENT', 'MALPRACTICE'])
            .order('id', { ascending: true })
            .range(from, to)
        ),
        fetchAllRows<Record<string, unknown>>((from, to) =>
          supabase
            .from('exam_bundle_scripts')
            .select('registration_course_id')
            .eq('institution_id', institutionId)
            .eq('exam_cycle_id', cycle!.id)
            .order('id', { ascending: true })
            .range(from, to)
        ),
      ])

      const alreadyBundled = new Set((existingScriptsData ?? []).map((r) => r.registration_course_id as string))
      const results: BundleSourceScript[] = []
      const seenRegCourse = new Set<string>()

      for (const row of seatsData ?? []) {
        const runInfo = unwrap(row.exam_room_allotment_runs as { status: string } | { status: string }[] | null)
        if (requireLockedFormA && runInfo?.status !== 'LOCKED') continue
        const rcId = row.registration_course_id as string
        if (alreadyBundled.has(rcId) || seenRegCourse.has(rcId)) continue
        seenRegCourse.add(rcId)

        const stu = unwrap(
          row.students as
            | { registration_number: string; full_name: string }
            | { registration_number: string; full_name: string }[]
            | null
        )
        const cc = unwrap(
          row.course_catalog as
            | { course_code: string; title: string }
            | { course_code: string; title: string }[]
            | null
        )
        const prog = unwrap(
          row.programs as
            | { code: string; program_level: ProgramLevel }
            | { code: string; program_level: ProgramLevel }[]
            | null
        )
        results.push({
          seat_allotment_id: row.id as string,
          registration_id: row.registration_id as string,
          registration_course_id: rcId,
          student_id: row.student_id as string,
          student_reg_no: stu?.registration_number ?? '—',
          student_name: stu?.full_name ?? '—',
          course_id: row.course_id as string,
          course_code: normalizeCourseCode(cc?.course_code ?? ''),
          course_title: cc?.title ?? '—',
          effective_course_code: normalizeCourseCode(row.effective_course_code as string),
          program_id: row.program_id as string,
          program_code: prog?.code ?? '—',
          program_level: prog?.program_level ?? 'UG',
          booklet_number: (row.booklet_number as string | null) ?? null,
          is_malpractice: row.attendance_status === 'MALPRACTICE',
        })
      }

      if (includeUnseatedApproved) {
        const regCourses = await fetchAllRows<Record<string, unknown>>((from, to) =>
          supabase
            .from('exam_registration_courses')
            .select(`
              id, registration_id, student_id, course_id,
              course_catalog (course_code, title),
              exam_registrations!inner (
                status, program_id,
                students (registration_number, full_name),
                programs (code, program_level)
              )
            `)
            .eq('institution_id', institutionId)
            .eq('exam_cycle_id', cycle!.id)
            .eq('is_online_exempt', false)
            .eq('eligibility_status', 'ELIGIBLE')
            .order('id', { ascending: true })
            .range(from, to)
        )

        for (const rc of regCourses ?? []) {
          const rcId = rc.id as string
          if (alreadyBundled.has(rcId) || seenRegCourse.has(rcId)) continue
          const er = unwrap(rc.exam_registrations as Record<string, unknown> | Record<string, unknown>[] | null)
          if (!er || er.status !== 'APPROVED') continue
          seenRegCourse.add(rcId)

          const stu = unwrap(
            er.students as
              | { registration_number: string; full_name: string }
              | { registration_number: string; full_name: string }[]
              | null
          )
          const cc = unwrap(
            rc.course_catalog as
              | { course_code: string; title: string }
              | { course_code: string; title: string }[]
              | null
          )
          const prog = unwrap(
            er.programs as
              | { code: string; program_level: ProgramLevel }
              | { code: string; program_level: ProgramLevel }[]
              | null
          )
          const code = normalizeCourseCode(cc?.course_code ?? '')
          results.push({
            seat_allotment_id: null,
            registration_id: rc.registration_id as string,
            registration_course_id: rcId,
            student_id: rc.student_id as string,
            student_reg_no: stu?.registration_number ?? '—',
            student_name: stu?.full_name ?? '—',
            course_id: rc.course_id as string,
            course_code: code,
            course_title: cc?.title ?? '—',
            effective_course_code: code,
            program_id: er.program_id as string,
            program_code: prog?.code ?? '—',
            program_level: prog?.program_level ?? 'UG',
            booklet_number: null,
            is_malpractice: false,
          })
        }
      }

      return results
    },
  })

  const filteredSourceScripts = useMemo(() => {
    if (levelFilter === 'ALL') return sourceScripts
    return sourceScripts.filter((s) => s.program_level === levelFilter)
  }, [sourceScripts, levelFilter])

  const plannedBundles = useMemo(() => {
    if (!cycle) return []
    const branches = splitSeriesBranches
      .split(',')
      .map((b) => b.trim())
      .filter(Boolean)
    return buildCourseBranchBundles({
      scripts: filteredSourceScripts,
      maxBundleSize: Math.max(1, Number(maxBundleSize) || 30),
      splitSeriesBranches: branches,
      splitAllBranches,
      shuffleDummyCodes,
      cycleCode: cycle.code,
    })
  }, [filteredSourceScripts, maxBundleSize, splitSeriesBranches, splitAllBranches, shuffleDummyCodes, cycle])

  const filteredBundles = useMemo(() => {
    if (levelFilter === 'ALL') return bundles
    return bundles.filter((b) => b.program_level === levelFilter)
  }, [bundles, levelFilter])

  const activeBundle = useMemo(() => {
    if (selectedBundleId) return bundles.find((b) => b.id === selectedBundleId) ?? bundles[0] ?? null
    return bundles[0] ?? null
  }, [bundles, selectedBundleId])

  const { data: bundleScripts = [], isLoading: loadingScripts } = useQuery<ExamBundleScriptItem[]>({
    queryKey: ['exam_bundle_scripts', institutionId, activeBundle?.id],
    enabled: Boolean(activeBundle?.id && canDecode),
    queryFn: async () => {
      const { data, error } = await supabase
        .from('exam_bundle_scripts')
        .select('*, students (registration_number, full_name)')
        .eq('institution_id', institutionId)
        .eq('bundle_id', activeBundle!.id)
        .order('script_sequence', { ascending: true })
      if (error) throw error
      return (data ?? []).map((row) => {
        const stu = unwrap(
          row.students as
            | { registration_number: string; full_name: string }
            | { registration_number: string; full_name: string }[]
            | null
        )
        return {
          id: row.id as string,
          bundle_id: row.bundle_id as string,
          seat_allotment_id: (row.seat_allotment_id as string | null) ?? null,
          registration_id: row.registration_id as string,
          registration_course_id: row.registration_course_id as string,
          student_id: row.student_id as string,
          student_reg_no: stu?.registration_number ?? '—',
          student_name: stu?.full_name ?? '—',
          course_id: row.course_id as string,
          program_id: row.program_id as string,
          script_sequence: Number(row.script_sequence),
          dummy_code: row.dummy_code as string,
          booklet_number: (row.booklet_number as string | null) ?? null,
          see_marks_raw: row.see_marks_raw !== null ? Number(row.see_marks_raw) : null,
          see_marks_scaled: row.see_marks_scaled !== null ? Number(row.see_marks_scaled) : null,
          moderation_marks: row.moderation_marks != null ? Number(row.moderation_marks) : null,
          final_see_marks: row.final_see_marks != null ? Number(row.final_see_marks) : null,
          is_absent: Boolean(row.is_absent),
          is_malpractice: Boolean(row.is_malpractice),
          evaluation_status: row.evaluation_status as ScriptEvalStatus,
          evaluator_remarks: (row.evaluator_remarks as string | null) ?? null,
        }
      })
    },
  })

  const generateBundlesMutation = useMutation({
    mutationFn: async () => {
      if (!cycle) throw new Error('Select an exam cycle first.')
      if (plannedBundles.length === 0) throw new Error('No unbundled scripts found to generate.')

      const seeMax = Math.max(1, Number(defaultSeeMax) || 100)
      const seeScale = Math.max(1, Number(defaultSeeScale) || 50)
      const existingCodes = new Set(bundles.map((b) => b.bundle_code))

      let bundlesCreated = 0
      let scriptsCreated = 0

      for (const plan of plannedBundles) {
        const { code, sequence } = resolveUniqueBundleCode(plan, existingCodes)
        existingCodes.add(code)

        const { data: insertedBundle, error: bErr } = await supabase
          .from('exam_script_bundles')
          .insert({
            institution_id: institutionId,
            exam_cycle_id: cycle.id,
            course_id: plan.course_id,
            effective_course_code: plan.effective_course_code,
            program_id: plan.program_id,
            program_code: plan.program_code,
            program_level: plan.program_level,
            usn_series_prefix: plan.usn_series_prefix,
            bundle_code: code,
            bundle_sequence: sequence,
            max_bundle_size: Math.max(1, Number(maxBundleSize) || 30),
            script_count: plan.scripts.length,
            see_max_marks: seeMax,
            see_scale_to: seeScale,
            evaluation_pattern_code: selectedPatternCode,
            evaluation_pattern_config:
              BUILTIN_EVALUATION_PATTERNS.find((p) => p.code === selectedPatternCode) ?? BUILTIN_EVALUATION_PATTERNS[0],
            locked_from_form_a: requireLockedFormA,
            status: 'CREATED',
            created_by: session?.user.id ?? null,
            updated_by: session?.user.id ?? null,
          })
          .select('id')
          .single()
        if (bErr) throw bErr
        bundlesCreated += 1

        const scriptRows = plan.scripts.map((s) => ({
          institution_id: institutionId,
          exam_cycle_id: cycle.id,
          bundle_id: insertedBundle.id as string,
          seat_allotment_id: s.seat_allotment_id,
          registration_id: s.registration_id,
          registration_course_id: s.registration_course_id,
          student_id: s.student_id,
          course_id: s.course_id,
          program_id: s.program_id,
          script_sequence: s.script_sequence,
          dummy_code: `${code}-${String(s.script_sequence).padStart(3, '0')}`,
          booklet_number: s.booklet_number,
          is_absent: false,
          is_malpractice: s.is_malpractice,
          evaluation_status: 'PENDING',
          created_by: session?.user.id ?? null,
          updated_by: session?.user.id ?? null,
        }))

        const chunkSize = 400
        for (let i = 0; i < scriptRows.length; i += chunkSize) {
          const { error: sErr } = await supabase
            .from('exam_bundle_scripts')
            .insert(scriptRows.slice(i, i + chunkSize))
          if (sErr) throw sErr
          scriptsCreated += Math.min(chunkSize, scriptRows.length - i)
        }
      }

      return { bundlesCreated, scriptsCreated }
    },
    onSuccess: (res) => {
      queryClient.invalidateQueries({ queryKey: ['exam_script_bundles', institutionId, cycle?.id] })
      queryClient.invalidateQueries({ queryKey: ['exam_bundle_sources', institutionId, cycle?.id] })
      setNotice(
        `Generated ${res.bundlesCreated} Course-Branch bundles (${res.scriptsCreated} coded answer scripts). Open "Evaluator Marks & Decoding" to assign evaluators, enter/import SEE marks, and decode.`
      )
    },
    onError: (err) => {
      setNotice(err instanceof Error ? err.message : 'Failed to generate bundles')
    },
  })

  const updateBundleEvaluatorMutation = useMutation({
    mutationFn: async ({
      bundleId,
      staffId,
      evaluatorName,
      status,
    }: {
      bundleId: string
      staffId: string | null
      evaluatorName: string | null
      status?: BundleStatus
    }) => {
      const patch: Record<string, unknown> = {
        evaluator_staff_id: staffId,
        evaluator_name: evaluatorName?.trim() || null,
        updated_by: session?.user.id ?? null,
      }
      if (status) {
        patch.status = status
        if (status === 'DISPATCHED') patch.dispatched_at = new Date().toISOString()
        if (status === 'EVALUATED') patch.evaluated_at = new Date().toISOString()
      }
      const { error } = await supabase.from('exam_script_bundles').update(patch).eq('id', bundleId)
      if (error) throw error
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['exam_script_bundles', institutionId, cycle?.id] })
      setNotice('Evaluator assignment saved — printable marks sheets and CSV exports now reflect this evaluator.')
    },
  })

  const updateScriptMarkMutation = useMutation({
    mutationFn: async ({
      scriptId,
      rawMarks,
      seeMax,
      seeScaleTo,
    }: {
      scriptId: string
      rawMarks: number | null
      seeMax: number
      seeScaleTo: number
    }) => {
      if (rawMarks !== null && (rawMarks < 0 || rawMarks > seeMax)) {
        throw new Error(`Marks must be between 0 and ${seeMax}.`)
      }
      const scaled = scaleSeeMarks(rawMarks, seeMax, seeScaleTo)
      const { error } = await supabase
        .from('exam_bundle_scripts')
        .update({
          see_marks_raw: rawMarks,
          see_marks_scaled: scaled,
          evaluation_status: rawMarks !== null ? 'ENTERED' : 'PENDING',
          updated_by: session?.user.id ?? null,
        })
        .eq('id', scriptId)
      if (error) throw error
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['exam_bundle_scripts', institutionId, activeBundle?.id] })
    },
  })

  const decodeBundleMutation = useMutation({
    mutationFn: async (bundle: ExamScriptBundle) => {
      if (!cycle) throw new Error('No active cycle.')
      if (bundleScripts.length === 0) throw new Error('No scripts found in this bundle.')

      const { data: courseInfo } = await supabase
        .from('course_catalog')
        .select('default_credits, course_categories (default_max_cie, default_max_see)')
        .eq('id', bundle.course_id)
        .single()

      const cat = unwrap(
        courseInfo?.course_categories as
          | { default_max_cie: number; default_max_see: number }
          | { default_max_cie: number; default_max_see: number }[]
          | null
      )
      const credits = Number(courseInfo?.default_credits ?? 3)
      const cieMax = Number(cat?.default_max_cie ?? 50)
      const seeMaxScaled = Number(bundle.see_scale_to || cat?.default_max_see || 50)

      const rcIds = bundleScripts.map((s) => s.registration_course_id)
      const { data: existingRows } = await supabase
        .from('exam_course_results')
        .select('registration_course_id, cie_marks, cie_max_marks')
        .eq('exam_cycle_id', cycle.id)
        .in('registration_course_id', rcIds)

      const cieMap = new Map<string, { cie: number | null; cieMax: number }>()
      for (const r of existingRows ?? []) {
        cieMap.set(r.registration_course_id as string, {
          cie: r.cie_marks !== null ? Number(r.cie_marks) : null,
          cieMax: Number(r.cie_max_marks ?? cieMax),
        })
      }

      const upsertRows = bundleScripts.map((s) =>
        buildDecodedCourseResultRow({
          institutionId,
          cycleId: cycle.id,
          bundle,
          script: s,
          credits,
          defaultCieMax: cieMax,
          seeMaxScaled,
          existingCie: cieMap.get(s.registration_course_id),
          updatedBy: session?.user.id ?? null,
        })
      )

      const chunkSize = 400
      for (let i = 0; i < upsertRows.length; i += chunkSize) {
        const { error: upErr } = await supabase
          .from('exam_course_results')
          .upsert(upsertRows.slice(i, i + chunkSize), { onConflict: 'exam_cycle_id,registration_course_id' })
        if (upErr) throw upErr
      }

      const { error: scriptUpdErr } = await supabase
        .from('exam_bundle_scripts')
        .update({ evaluation_status: 'DECODED', updated_by: session?.user.id ?? null })
        .eq('bundle_id', bundle.id)
      if (scriptUpdErr) throw scriptUpdErr

      const { error: bUpdErr } = await supabase
        .from('exam_script_bundles')
        .update({
          status: 'DECODED',
          decoded_at: new Date().toISOString(),
          updated_by: session?.user.id ?? null,
        })
        .eq('id', bundle.id)
      if (bUpdErr) throw bUpdErr

      return upsertRows.length
    },
    onSuccess: (count) => {
      queryClient.invalidateQueries({ queryKey: ['exam_script_bundles', institutionId, cycle?.id] })
      queryClient.invalidateQueries({ queryKey: ['exam_bundle_scripts', institutionId, activeBundle?.id] })
      queryClient.invalidateQueries({ queryKey: ['exam_course_results', institutionId, cycle?.id] })
      setNotice(
        `Decoded ${count} scripts from bundle ${activeBundle?.bundle_code} directly into the Marks & Results ledger.`
      )
    },
    onError: (err) => {
      setNotice(err instanceof Error ? err.message : 'Failed to decode bundle')
    },
  })

  const deleteBundleMutation = useMutation({
    mutationFn: async (bundleId: string) => {
      const { error } = await supabase.from('exam_script_bundles').delete().eq('id', bundleId)
      if (error) throw error
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['exam_script_bundles', institutionId, cycle?.id] })
      queryClient.invalidateQueries({ queryKey: ['exam_bundle_sources', institutionId, cycle?.id] })
    },
  })

  const handleImportMarksCsv = (file: File) => {
    if (!activeBundle) return
    Papa.parse<Record<string, string>>(file, {
      header: true,
      skipEmptyLines: true,
      complete: async (parsed) => {
        const scriptByDummy = new Map(bundleScripts.map((s) => [s.dummy_code.trim().toUpperCase(), s]))
        let updated = 0
        let evaluatorFromCsv: string | null = null

        for (const row of parsed.data) {
          const dummy = (row.Dummy_Code || row.dummy_code || row.CODE || '').trim().toUpperCase()
          const marksStr = (row.SEE_Raw_Marks || row.SEE_Marks || row.Marks || row.SEE || '').trim()
          const evalName = (row.Evaluator_Name || row.evaluator_name || '').trim()
          if (evalName && !evaluatorFromCsv) evaluatorFromCsv = evalName

          const target = scriptByDummy.get(dummy)
          if (!target || marksStr === '') continue
          const num = Number(marksStr)
          if (Number.isNaN(num) || num < 0 || num > activeBundle.see_max_marks) continue

          const scaled = scaleSeeMarks(num, activeBundle.see_max_marks, activeBundle.see_scale_to)
          const { error } = await supabase
            .from('exam_bundle_scripts')
            .update({
              see_marks_raw: num,
              see_marks_scaled: scaled,
              evaluation_status: 'ENTERED',
              updated_by: session?.user.id ?? null,
            })
            .eq('id', target.id)
          if (!error) updated += 1
        }

        if (evaluatorFromCsv && evaluatorFromCsv !== activeBundle.evaluator_name) {
          await supabase
            .from('exam_script_bundles')
            .update({ evaluator_name: evaluatorFromCsv, updated_by: session?.user.id ?? null })
            .eq('id', activeBundle.id)
        }

        queryClient.invalidateQueries({ queryKey: ['exam_bundle_scripts', institutionId, activeBundle.id] })
        queryClient.invalidateQueries({ queryKey: ['exam_script_bundles', institutionId, cycle?.id] })
        setNotice(
          `Imported SEE marks for ${updated} scripts into ${activeBundle.bundle_code}${
            evaluatorFromCsv ? ` (Evaluator: ${evaluatorFromCsv})` : ''
          }.`
        )
      },
    })
  }

  if (!cycle) {
    return (
      <div className="rounded-lg border border-amber-200 bg-amber-50 p-6 text-center text-sm text-amber-800">
        Select an Exam Cycle to generate Course-Branch Answer Script Bundles.
      </div>
    )
  }

  if (!canDecode) {
    return (
      <div className="rounded-lg border border-amber-200 bg-amber-50 p-6 text-center text-sm text-amber-800">
        Confidential Script Coding &amp; Decoding is restricted to <strong>Controller of Examinations (COE)</strong>,{' '}
        <strong>Principal</strong>, and <strong>Institution Admins</strong>.
      </div>
    )
  }

  const openBundleInEvaluation = (b: ExamScriptBundle) => {
    setSelectedBundleId(b.id)
    setEvaluatorDraftName(b.evaluator_name ?? '')
    setEvaluatorStaffId(b.evaluator_staff_id ?? '')
    setSubTab('EVALUATION')
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold text-slate-900">
            Course-Branch Bundles &amp; Confidential Decoding — {cycle.code}
          </h2>
          <p className="text-xs text-slate-500">
            Bundles are grouped by Course Code + Branch (zero room names), support UG &amp; PG courses, and optionally
            split high-volume branches by USN prefix series.
          </p>
        </div>

        <div className="inline-flex rounded-md border border-slate-300 bg-white p-0.5 text-xs">
          <button
            type="button"
            onClick={() => setSubTab('BUNDLES')}
            className={cn(
              'inline-flex items-center gap-1 rounded px-3 py-1.5 font-medium',
              subTab === 'BUNDLES' ? 'bg-indigo-600 text-white' : 'text-slate-600 hover:text-slate-900'
            )}
          >
            <Package className="h-3.5 w-3.5" />
            Bundle Generator ({bundles.length})
          </button>
          <button
            type="button"
            onClick={() => setSubTab('EVALUATION')}
            className={cn(
              'inline-flex items-center gap-1 rounded px-3 py-1.5 font-medium',
              subTab === 'EVALUATION' ? 'bg-indigo-600 text-white' : 'text-slate-600 hover:text-slate-900'
            )}
          >
            <KeyRound className="h-3.5 w-3.5" />
            Evaluator Marks &amp; Decoding
          </button>
        </div>
      </div>

      {notice && (
        <div className="flex items-center gap-2 rounded-md bg-indigo-50 border border-indigo-200 px-3 py-2 text-xs text-indigo-800">
          <CheckCircle2 className="h-4 w-4 shrink-0 text-indigo-600" />
          {notice}
        </div>
      )}

      {subTab === 'BUNDLES' && (
        <BundleGeneratorPanel
          cycle={cycle}
          levelFilter={levelFilter}
          onLevelFilterChange={setLevelFilter}
          maxBundleSize={maxBundleSize}
          onMaxBundleSizeChange={setMaxBundleSize}
          splitSeriesBranches={splitSeriesBranches}
          onSplitSeriesBranchesChange={setSplitSeriesBranches}
          selectedPatternCode={selectedPatternCode}
          onSelectPattern={(code) => {
            setSelectedPatternCode(code)
            const pat = BUILTIN_EVALUATION_PATTERNS.find((x) => x.code === code)
            if (pat) {
              setDefaultSeeMax(String(pat.max_raw_marks))
              setDefaultSeeScale(String(pat.scale_to_marks))
            }
          }}
          defaultSeeMax={defaultSeeMax}
          onDefaultSeeMaxChange={setDefaultSeeMax}
          defaultSeeScale={defaultSeeScale}
          onDefaultSeeScaleChange={setDefaultSeeScale}
          requireLockedFormA={requireLockedFormA}
          onRequireLockedFormAChange={setRequireLockedFormA}
          shuffleDummyCodes={shuffleDummyCodes}
          onShuffleDummyCodesChange={setShuffleDummyCodes}
          splitAllBranches={splitAllBranches}
          onSplitAllBranchesChange={setSplitAllBranches}
          includeUnseatedApproved={includeUnseatedApproved}
          onIncludeUnseatedApprovedChange={setIncludeUnseatedApproved}
          plannedBundles={plannedBundles}
          sourceScriptsCount={filteredSourceScripts.length}
          isGenerating={generateBundlesMutation.isPending}
          onGenerateBundles={() => generateBundlesMutation.mutate()}
          loadingBundles={loadingBundles}
          filteredBundles={filteredBundles}
          onOpenBundle={openBundleInEvaluation}
          onDeleteBundle={(bundleId) => deleteBundleMutation.mutate(bundleId)}
        />
      )}

      {subTab === 'EVALUATION' && (
        <BundleEvaluationPanel
          bundles={bundles}
          activeBundle={activeBundle}
          onSelectBundle={(found) => {
            setSelectedBundleId(found.id)
            setEvaluatorDraftName(found.evaluator_name ?? '')
            setEvaluatorStaffId(found.evaluator_staff_id ?? '')
          }}
          staffOptions={staffOptions}
          evaluatorStaffId={evaluatorStaffId}
          evaluatorDraftName={evaluatorDraftName}
          onSelectEvaluatorStaff={(id) => {
            setEvaluatorStaffId(id)
            const staff = staffOptions.find((s) => s.id === id)
            if (staff) setEvaluatorDraftName(staff.full_name)
          }}
          onEvaluatorDraftNameChange={setEvaluatorDraftName}
          onSaveEvaluator={() => {
            if (!activeBundle) return
            updateBundleEvaluatorMutation.mutate({
              bundleId: activeBundle.id,
              staffId: evaluatorStaffId || null,
              evaluatorName: evaluatorDraftName,
              status: activeBundle.status === 'CREATED' ? 'DISPATCHED' : undefined,
            })
          }}
          revealUsn={revealUsn}
          onToggleRevealUsn={() => setRevealUsn((v) => !v)}
          onExportCsv={() => {
            if (!activeBundle) return
            downloadCsv(
              `${activeBundle.bundle_code}_Evaluator_Marks_Sheet.csv`,
              ['Bundle_Code', 'Evaluator_Name', 'Sl_No', 'Dummy_Code', 'SEE_Max', 'SEE_Raw_Marks', 'Remarks'],
              bundleScripts.map((s) => [
                activeBundle.bundle_code,
                evaluatorDraftName.trim() || activeBundle.evaluator_name || '',
                s.script_sequence,
                s.dummy_code,
                activeBundle.see_max_marks,
                s.see_marks_raw ?? '',
                s.evaluator_remarks ?? '',
              ])
            )
          }}
          csvInputRef={csvInputRef}
          onImportCsv={handleImportMarksCsv}
          onPrintSheet={(includeDecodingKey) => {
            if (!activeBundle) return
            printBundleEvaluatorSheet({
              institutionId,
              institutionName,
              cycle,
              bundle: activeBundle,
              bundleScripts,
              evaluatorNameInput: evaluatorDraftName,
              includeDecodingKey,
            })
          }}
          isDecoding={decodeBundleMutation.isPending}
          onDecodeBundle={(bundle) => decodeBundleMutation.mutate(bundle)}
          loadingScripts={loadingScripts}
          bundleScripts={bundleScripts}
          onUpdateScriptMark={(args) => updateScriptMarkMutation.mutate(args)}
        />
      )}
    </div>
  )
}
