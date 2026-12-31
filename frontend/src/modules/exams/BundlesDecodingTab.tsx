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
  planNonShiftingAppend,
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
import { printBundleEvaluatorSheet, printQrBundleCovers } from './bundles-decoding/bundlePrint'
import {
  downloadHybridBundlesZip,
  downloadSingleLockedBundleExcel,
  parseLockedBundleExcelFile,
  type BundleExcelExportBundle,
} from './bundles-decoding/bundleExcel'
import { fetchPriorCieLookupMaps, resolvePriorCieMarks } from './results-proc/cieLookupHelpers'
import { BundleGeneratorPanel } from './bundles-decoding/BundleGeneratorPanel'
import { BundleEvaluationPanel } from './bundles-decoding/BundleEvaluationPanel'
import { CoeScanIndexerModal } from './digital-osm/CoeScanIndexerModal'
import {
  createScanFoldersOnDisk,
  downloadScanBlueprintZip,
  supportsWritableDirectoryPicker,
} from './digital-osm/scanFolderBlueprint'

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
  const excelInputRef = useRef<HTMLInputElement | null>(null)
  const bulkExcelInputRef = useRef<HTMLInputElement | null>(null)

  const [subTab, setSubTab] = useState<'BUNDLES' | 'EVALUATION'>('BUNDLES')
  const [levelFilter, setLevelFilter] = useState<'ALL' | 'UG' | 'PG'>('ALL')
  const [maxBundleSize, setMaxBundleSize] = useState('20')
  const [splitSeriesBranches, setSplitSeriesBranches] = useState('CS, CSE')
  const [splitAllBranches, setSplitAllBranches] = useState(false)
  const [shuffleDummyCodes, setShuffleDummyCodes] = useState(false)
  const [usePocketShortDummy, setUsePocketShortDummy] = useState(true)
  const [autoDecodeOnExcelUpload, setAutoDecodeOnExcelUpload] = useState(true)
  const [isExportingZip, setIsExportingZip] = useState(false)
  const [isCreatingBlueprint, setIsCreatingBlueprint] = useState(false)
  const [isImportingExcel, setIsImportingExcel] = useState(false)
  const [requireLockedFormA, setRequireLockedFormA] = useState(true)
  const [selectedPatternCode, setSelectedPatternCode] = useState('VTU_10Q_5MOD_OR')
  const [includeUnseatedApproved, setIncludeUnseatedApproved] = useState(false)
  const [defaultSeeMax, setDefaultSeeMax] = useState('100')
  const [defaultSeeScale, setDefaultSeeScale] = useState('50')
  const [notice, setNotice] = useState<string | null>(null)

  const [selectedBundleId, setSelectedBundleId] = useState('')
  const [scanIndexBundle, setScanIndexBundle] = useState<ExamScriptBundle | null>(null)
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

  const { data: bundles = [], isLoading: loadingBundles } = useQuery<BundleExcelExportBundle[]>({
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
          scan_file_name: (row.scan_file_name as string | null) ?? null,
          scan_total_pages: row.scan_total_pages != null ? Number(row.scan_total_pages) : null,
          scan_indexed_at: (row.scan_indexed_at as string | null) ?? null,
          remarks: (row.remarks as string | null) ?? null,
          created_at: row.created_at as string,
          evaluation_pattern_code: (row.evaluation_pattern_code as string | undefined) || undefined,
          evaluation_pattern_config: (row.evaluation_pattern_config as BundleExcelExportBundle['evaluation_pattern_config']) || undefined,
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
            .in('attendance_status', ['PRESENT', 'ABSENT', 'MALPRACTICE'])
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
          is_absent: row.attendance_status === 'ABSENT',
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
            is_absent: false,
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

  const { data: existingDummyPrefixes = [] } = useQuery<string[]>({
    queryKey: ['exam_bundle_dummy_prefixes', institutionId, cycle?.id],
    enabled: Boolean(cycle?.id && canDecode),
    queryFn: async () => {
      const rows = await fetchAllRows<{ dummy_code: string }>((from, to) =>
        supabase
          .from('exam_bundle_scripts')
          .select('dummy_code')
          .eq('institution_id', institutionId)
          .eq('exam_cycle_id', cycle!.id)
          .range(from, to)
      )
      const prefixes = new Set<string>()
      for (const r of rows) {
        const m = String(r.dummy_code ?? '').trim().toUpperCase().match(/^([A-Z]{2,3})\d+$/)
        if (m) prefixes.add(m[1])
      }
      return Array.from(prefixes)
    },
  })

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
      dummyCodeStyle: usePocketShortDummy ? 'POCKET_SHORT' : 'FULL_BUNDLE_SEQ',
      usedDummyPrefixes: existingDummyPrefixes,
    })
  }, [filteredSourceScripts, maxBundleSize, splitSeriesBranches, splitAllBranches, shuffleDummyCodes, cycle, usePocketShortDummy, existingDummyPrefixes])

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
      const cap = Math.max(1, Number(maxBundleSize) || 30)
      const existingCodes = new Set(bundles.map((b) => b.bundle_code))

      // Group all incoming scripts by (course, program, series) so late arrivals safely append
      // into an existing bundle with free capacity WITHOUT shifting any existing dummy codes.
      const incomingByGroup = new Map<
        string,
        {
          planSample: (typeof plannedBundles)[number]
          plans: typeof plannedBundles
        }
      >()
      for (const plan of plannedBundles) {
        const gKey = `${plan.effective_course_code}::${plan.program_code}::${plan.usn_series_prefix ?? ''}`
        const entry = incomingByGroup.get(gKey) ?? { planSample: plan, plans: [] }
        entry.plans.push(plan)
        incomingByGroup.set(gKey, entry)
      }

      let bundlesCreated = 0
      let scriptsCreated = 0
      let scriptsAppended = 0

      for (const [, grp] of incomingByGroup.entries()) {
        const sample = grp.planSample
        let remainingScripts = grp.plans.flatMap((p) => p.scripts)

        // Find the last CREATED or DISPATCHED bundle in this exact (course, branch, series) with spare capacity
        const openExisting = bundles
          .filter(
            (b) =>
              b.effective_course_code === sample.effective_course_code &&
              b.program_code === sample.program_code &&
              (b.usn_series_prefix ?? null) === (sample.usn_series_prefix ?? null) &&
              (b.status === 'CREATED' || b.status === 'DISPATCHED') &&
              b.script_count < Math.max(1, b.max_bundle_size || cap)
          )
          .sort((a, b) => b.bundle_sequence - a.bundle_sequence)[0]

        if (openExisting && remainingScripts.length > 0) {
          const { data: exRows, error: exErr } = await supabase
            .from('exam_bundle_scripts')
            .select('script_sequence, dummy_code')
            .eq('institution_id', institutionId)
            .eq('bundle_id', openExisting.id)
            .order('script_sequence', { ascending: true })
          if (exErr) throw exErr

          const { toAppend, overflow } = planNonShiftingAppend({
            bundleCode: openExisting.bundle_code,
            maxBundleSize: Math.max(1, openExisting.max_bundle_size || cap),
            existingScripts: (exRows ?? []).map((r) => ({
              script_sequence: Number(r.script_sequence),
              dummy_code: String(r.dummy_code),
            })),
            incomingScripts: remainingScripts,
            useShortDummy: usePocketShortDummy,
          })

          if (toAppend.length > 0) {
            const appendRows = toAppend.map((s) => ({
              institution_id: institutionId,
              exam_cycle_id: cycle.id,
              bundle_id: openExisting.id,
              seat_allotment_id: s.seat_allotment_id,
              registration_id: s.registration_id,
              registration_course_id: s.registration_course_id,
              student_id: s.student_id,
              course_id: s.course_id,
              program_id: s.program_id,
              script_sequence: s.script_sequence,
              dummy_code: s.dummy_code,
              booklet_number: s.booklet_number,
              is_absent: Boolean(s.is_absent),
              is_malpractice: Boolean(s.is_malpractice),
              evaluation_status: s.is_absent || s.is_malpractice ? 'VERIFIED' : 'PENDING',
              created_by: session?.user.id ?? null,
              updated_by: session?.user.id ?? null,
            }))
            const { error: appErr } = await supabase.from('exam_bundle_scripts').insert(appendRows)
            if (appErr) throw appErr

            const newCount = (exRows?.length ?? 0) + appendRows.length
            const { error: cntErr } = await supabase
              .from('exam_script_bundles')
              .update({ script_count: newCount, updated_by: session?.user.id ?? null })
              .eq('id', openExisting.id)
            if (cntErr) throw cntErr

            scriptsAppended += appendRows.length
            remainingScripts = overflow
          }
        }

        if (remainingScripts.length === 0) continue

        // Create new bundle(s) only for scripts that did not fit into an open existing bundle
        const overflowPlans = buildCourseBranchBundles({
          scripts: remainingScripts,
          maxBundleSize: cap,
          splitSeriesBranches: splitSeriesBranches
            .split(',')
            .map((b) => b.trim())
            .filter(Boolean),
          splitAllBranches,
          shuffleDummyCodes,
          cycleCode: cycle.code,
          dummyCodeStyle: usePocketShortDummy ? 'POCKET_SHORT' : 'FULL_BUNDLE_SEQ',
          usedDummyPrefixes: [
            ...existingDummyPrefixes,
            ...Array.from(existingCodes),
          ],
        })

        for (const plan of overflowPlans) {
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
              max_bundle_size: cap,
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
            dummy_code: usePocketShortDummy ? s.dummy_code : `${code}-${String(s.script_sequence).padStart(3, '0')}`,
            booklet_number: s.booklet_number,
            is_absent: Boolean(s.is_absent),
            is_malpractice: Boolean(s.is_malpractice),
            evaluation_status: s.is_absent || s.is_malpractice ? 'VERIFIED' : 'PENDING',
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
      }

      return { bundlesCreated, scriptsCreated, scriptsAppended }
    },
    onSuccess: (res) => {
      queryClient.invalidateQueries({ queryKey: ['exam_script_bundles', institutionId, cycle?.id] })
      queryClient.invalidateQueries({ queryKey: ['exam_bundle_sources', institutionId, cycle?.id] })
      queryClient.invalidateQueries({ queryKey: ['exam_bundle_dummy_prefixes', institutionId, cycle?.id] })
      queryClient.invalidateQueries({ queryKey: ['exam_bundle_scripts', institutionId] })
      const parts: string[] = []
      if (res.scriptsAppended > 0) {
        parts.push(`safely appended ${res.scriptsAppended} late script(s) into existing open bundle(s) without shifting any dummy codes`)
      }
      if (res.bundlesCreated > 0) {
        parts.push(`created ${res.bundlesCreated} new bundle(s) (${res.scriptsCreated} coded script(s))`)
      }
      setNotice(
        `Bundle update complete: ${parts.join(' and ')}. AB & MPC candidates are recorded with locked dummy numbers.`
      )
    },
    onError: (err) => {
      setNotice(err instanceof Error ? err.message : 'Failed to generate bundles')
    },
  })

  const resequenceBundleMutation = useMutation({
    mutationFn: async (bundleId: string) => {
      const { data, error } = await supabase.rpc('resequence_bundle_scripts_sequential', {
        p_institution_id: institutionId,
        p_bundle_id: bundleId,
      })
      if (error) throw error
      return data as { bundle_code: string; resequenced: number; prefix: string }
    },
    onSuccess: (res) => {
      queryClient.invalidateQueries({ queryKey: ['exam_bundle_scripts', institutionId] })
      queryClient.invalidateQueries({ queryKey: ['exam_script_bundles', institutionId, cycle?.id] })
      setNotice(
        `Re-ordered ${res.resequenced} scripts in ${res.bundle_code} strictly by ascending USN (${res.prefix}1..${res.prefix}${res.resequenced}).`
      )
    },
    onError: (err) => {
      setNotice(err instanceof Error ? err.message : 'Unable to re-sequence bundle')
    },
  })

  const repackCourseBundlesMutation = useMutation({
    mutationFn: async (bundle: ExamScriptBundle) => {
      if (!cycle) throw new Error('Select an exam cycle first.')
      const { data, error } = await supabase.rpc('repack_course_bundles_contiguous', {
        p_institution_id: institutionId,
        p_exam_cycle_id: cycle.id,
        p_effective_course_code: bundle.effective_course_code,
        p_program_code: bundle.program_code,
        p_usn_series_prefix: bundle.usn_series_prefix ?? null,
      })
      if (error) throw error
      return data as {
        course_code: string
        program_code: string
        repacked_scripts: number
        bundles_kept: number
        bundles_removed: number
      }
    },
    onSuccess: (res) => {
      queryClient.invalidateQueries({ queryKey: ['exam_bundle_scripts', institutionId] })
      queryClient.invalidateQueries({ queryKey: ['exam_script_bundles', institutionId, cycle?.id] })
      queryClient.invalidateQueries({ queryKey: ['exam_bundle_dummy_prefixes', institutionId, cycle?.id] })
      setNotice(
        `Repacked ${res.repacked_scripts} scripts for ${res.course_code} (${res.program_code}) into ${res.bundles_kept} contiguous bundle(s) in ascending USN order${res.bundles_removed > 0 ? ` (removed ${res.bundles_removed} empty surplus bundle)` : ''}.`
      )
    },
    onError: (err) => {
      setNotice(err instanceof Error ? err.message : 'Unable to repack course bundles')
    },
  })

  const updateScriptAttendanceMutation = useMutation({
    mutationFn: async ({
      scriptId,
      status,
    }: {
      scriptId: string
      status: 'PRESENT' | 'ABSENT' | 'MALPRACTICE'
    }) => {
      const isAbsent = status === 'ABSENT'
      const isMalpractice = status === 'MALPRACTICE'
      const patch: Record<string, unknown> = {
        is_absent: isAbsent,
        is_malpractice: isMalpractice,
        updated_by: session?.user.id ?? null,
      }
      if (isAbsent || isMalpractice) {
        patch.see_marks_raw = null
        patch.see_marks_scaled = null
        patch.moderation_marks = null
        patch.final_see_marks = null
        patch.evaluation_status = 'VERIFIED'
      } else {
        patch.evaluation_status = 'PENDING'
      }
      const { error } = await supabase.from('exam_bundle_scripts').update(patch).eq('id', scriptId)
      if (error) throw error
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['exam_bundle_scripts', institutionId, activeBundle?.id] })
      queryClient.invalidateQueries({ queryKey: ['blind_eval_scripts', institutionId, activeBundle?.id] })
    },
    onError: (err) => {
      setNotice(err instanceof Error ? err.message : 'Failed to update script attendance status')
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

      const priorCieMaps = await fetchPriorCieLookupMaps({
        institutionId,
        excludeCycleId: cycle.id,
        studentIds: bundleScripts.map((s) => s.student_id),
      })

      for (const s of bundleScripts) {
        const cur = cieMap.get(s.registration_course_id)
        if (!cur || cur.cie === null) {
          const targetMax = cur?.cieMax ?? cieMax
          const pulled = resolvePriorCieMarks({
            studentId: s.student_id,
            courseId: s.course_id,
            courseCode: bundle.effective_course_code,
            targetCieMax: targetMax,
            maps: priorCieMaps,
          })
          if (pulled !== null) {
            cieMap.set(s.registration_course_id, { cie: pulled, cieMax: targetMax })
          }
        }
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
      queryClient.invalidateQueries({ queryKey: ['exam_bundle_dummy_prefixes', institutionId, cycle?.id] })
    },
  })


  const fetchScriptsMapForBundles = async (targetBundles: BundleExcelExportBundle[]) => {
    const ids = targetBundles.map((b) => b.id)
    const map = new Map<string, ExamBundleScriptItem[]>()
    if (ids.length === 0) return map
    const rows = await fetchAllRows<Record<string, unknown>>((from, to) =>
      supabase
        .from('exam_bundle_scripts')
        .select('*, students (registration_number, full_name)')
        .eq('institution_id', institutionId)
        .in('bundle_id', ids)
        .order('script_sequence', { ascending: true })
        .range(from, to)
    )
    for (const row of rows) {
      const stu = unwrap(
        row.students as
          | { registration_number: string; full_name: string }
          | { registration_number: string; full_name: string }[]
          | null
      )
      const bId = row.bundle_id as string
      const arr = map.get(bId) ?? []
      arr.push({
        id: row.id as string,
        bundle_id: bId,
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
      })
      map.set(bId, arr)
    }
    return map
  }

  const handleDownloadHybridZip = async (subset?: ExamScriptBundle[]) => {
    const targets = (subset && subset.length > 0 ? subset : filteredBundles) as BundleExcelExportBundle[]
    if (!cycle || targets.length === 0) return
    setIsExportingZip(true)
    try {
      const scriptsMap = await fetchScriptsMapForBundles(targets)
      await downloadHybridBundlesZip({
        institutionId,
        institutionName,
        cycle,
        bundles: targets,
        scriptsByBundleId: scriptsMap,
      })
      setNotice(
        `Downloaded Course-Folder Hybrid Bundles ZIP (${targets.length} locked Excel workbook(s) + MASTER_SECRET_KEY.xlsx).`
      )
    } catch (err) {
      setNotice(err instanceof Error ? err.message : 'Failed to build Hybrid Bundles ZIP')
    } finally {
      setIsExportingZip(false)
    }
  }

  const handlePrintAllQrCovers = async (subset?: ExamScriptBundle[]) => {
    const targets = (subset && subset.length > 0 ? subset : filteredBundles) as BundleExcelExportBundle[]
    if (!cycle || targets.length === 0) return
    try {
      const scriptsMap = await fetchScriptsMapForBundles(targets)
      await printQrBundleCovers({
        institutionId,
        institutionName,
        cycle,
        bundles: targets,
        scriptsByBundleId: scriptsMap,
      })
    } catch (err) {
      setNotice(err instanceof Error ? err.message : 'Failed to print QR Envelope Covers')
    }
  }

  const importExcelFilesIntoBundles = async (files: File[], autoDecode: boolean) => {
    if (!cycle || files.length === 0) return
    setIsImportingExcel(true)
    try {
      const scriptsMap = await fetchScriptsMapForBundles(bundles)
      const bundleById = new Map(bundles.map((b) => [b.id, b]))
      const scriptByDummy = new Map<string, { bundle: BundleExcelExportBundle; script: ExamBundleScriptItem }>()
      for (const b of bundles) {
        for (const s of scriptsMap.get(b.id) ?? []) {
          scriptByDummy.set(s.dummy_code.trim().toUpperCase(), { bundle: b, script: s })
        }
      }

      let scriptsUpdated = 0
      const touchedBundleIds = new Set<string>()
      const evaluatorByBundle = new Map<string, string>()

      for (const file of files) {
        const buf = await file.arrayBuffer()
        const parsed = await parseLockedBundleExcelFile(buf)
        const fileBundleIds = new Set<string>()

        for (const r of parsed.rows) {
          const hit = scriptByDummy.get(r.dummy_code.trim().toUpperCase())
          if (!hit) continue
          const { bundle, script } = hit
          fileBundleIds.add(bundle.id)
          touchedBundleIds.add(bundle.id)

          if (r.status_text === 'ABSENT' || r.status_text === 'MALPRACTICE') continue
          const effectiveRaw = r.final_see_marks ?? r.see_marks_raw
          if (effectiveRaw === null) continue
          const clampedRaw = Math.min(bundle.see_max_marks, Math.max(0, effectiveRaw))
          const scaled = scaleSeeMarks(clampedRaw, bundle.see_max_marks, bundle.see_scale_to)

          const { error } = await supabase
            .from('exam_bundle_scripts')
            .update({
              see_marks_raw: r.see_marks_raw !== null ? Math.min(bundle.see_max_marks, Math.max(0, r.see_marks_raw)) : clampedRaw,
              moderation_marks: r.moderation_marks,
              final_see_marks: clampedRaw,
              see_marks_scaled: scaled,
              evaluation_status: 'ENTERED',
              updated_by: session?.user.id ?? null,
            })
            .eq('id', script.id)
          if (error) throw error
          script.see_marks_raw = clampedRaw
          script.final_see_marks = clampedRaw
          script.see_marks_scaled = scaled
          scriptsUpdated += 1
        }

        if (parsed.evaluator_name) {
          for (const bid of fileBundleIds) {
            evaluatorByBundle.set(bid, parsed.evaluator_name)
          }
        }
      }

      for (const bid of touchedBundleIds) {
        const b = bundleById.get(bid)
        if (!b) continue
        const patch: Record<string, unknown> = { updated_by: session?.user.id ?? null }
        if (evaluatorByBundle.has(bid)) patch.evaluator_name = evaluatorByBundle.get(bid)
        if (b.status === 'CREATED' || b.status === 'DISPATCHED') {
          patch.status = 'EVALUATED'
          patch.evaluated_at = new Date().toISOString()
        }
        await supabase.from('exam_script_bundles').update(patch).eq('id', bid)
      }

      let decodedScripts = 0
      if (autoDecode && touchedBundleIds.size > 0) {
        const touchedBundles = Array.from(touchedBundleIds)
          .map((id) => bundleById.get(id))
          .filter((b): b is BundleExcelExportBundle => Boolean(b))

        const courseIds = Array.from(new Set(touchedBundles.map((b) => b.course_id)))
        const { data: courseInfos } = await supabase
          .from('course_catalog')
          .select('id, default_credits, course_categories (default_max_cie, default_max_see)')
          .in('id', courseIds)
        const courseMetaMap = new Map<string, { credits: number; cieMax: number; seeMax: number }>()
        for (const ci of courseInfos ?? []) {
          const cat = unwrap(
            ci.course_categories as
              | { default_max_cie: number; default_max_see: number }
              | { default_max_cie: number; default_max_see: number }[]
              | null
          )
          courseMetaMap.set(ci.id as string, {
            credits: Number(ci.default_credits ?? 3),
            cieMax: Number(cat?.default_max_cie ?? 50),
            seeMax: Number(cat?.default_max_see ?? 50),
          })
        }

        const allTouchedScripts = touchedBundles.flatMap((b) => scriptsMap.get(b.id) ?? [])
        const priorMaps = await fetchPriorCieLookupMaps({
          institutionId,
          excludeCycleId: cycle.id,
          studentIds: allTouchedScripts.map((s) => s.student_id),
        })

        for (const b of touchedBundles) {
          const bScripts = scriptsMap.get(b.id) ?? []
          if (bScripts.length === 0) continue
          const meta = courseMetaMap.get(b.course_id) ?? { credits: 3, cieMax: 50, seeMax: 50 }
          const seeScaleMax = Number(b.see_scale_to || meta.seeMax || 50)

          const { data: existingRes } = await supabase
            .from('exam_course_results')
            .select('registration_course_id, cie_marks, cie_max_marks')
            .eq('exam_cycle_id', cycle.id)
            .in('registration_course_id', bScripts.map((s) => s.registration_course_id))

          const cieMap = new Map<string, { cie: number | null; cieMax: number }>()
          for (const er of existingRes ?? []) {
            cieMap.set(er.registration_course_id as string, {
              cie: er.cie_marks !== null ? Number(er.cie_marks) : null,
              cieMax: Number(er.cie_max_marks ?? meta.cieMax),
            })
          }
          for (const s of bScripts) {
            const cur = cieMap.get(s.registration_course_id)
            if (!cur || cur.cie === null) {
              const targetMax = cur?.cieMax ?? meta.cieMax
              const pulled = resolvePriorCieMarks({
                studentId: s.student_id,
                courseId: s.course_id,
                courseCode: b.effective_course_code,
                targetCieMax: targetMax,
                maps: priorMaps,
              })
              if (pulled !== null) cieMap.set(s.registration_course_id, { cie: pulled, cieMax: targetMax })
            }
          }

          const upsertRows = bScripts.map((s) =>
            buildDecodedCourseResultRow({
              institutionId,
              cycleId: cycle.id,
              bundle: b,
              script: s,
              credits: meta.credits,
              defaultCieMax: meta.cieMax,
              seeMaxScaled: seeScaleMax,
              existingCie: cieMap.get(s.registration_course_id),
              updatedBy: session?.user.id ?? null,
            })
          )
          const { error: upErr } = await supabase
            .from('exam_course_results')
            .upsert(upsertRows, { onConflict: 'exam_cycle_id,registration_course_id' })
          if (upErr) throw upErr

          await supabase
            .from('exam_bundle_scripts')
            .update({ evaluation_status: 'DECODED', updated_by: session?.user.id ?? null })
            .eq('bundle_id', b.id)
          await supabase
            .from('exam_script_bundles')
            .update({ status: 'DECODED', decoded_at: new Date().toISOString(), updated_by: session?.user.id ?? null })
            .eq('id', b.id)
          decodedScripts += upsertRows.length
        }
      }

      queryClient.invalidateQueries({ queryKey: ['exam_script_bundles', institutionId, cycle.id] })
      queryClient.invalidateQueries({ queryKey: ['exam_bundle_scripts', institutionId, activeBundle?.id] })
      queryClient.invalidateQueries({ queryKey: ['exam_course_results', institutionId, cycle.id] })
      setNotice(
        autoDecode
          ? `Uploaded ${files.length} Excel file(s): saved ${scriptsUpdated} script marks across ${touchedBundleIds.size} bundle(s) and auto-decoded ${decodedScripts} rows into Marks & Results (with prior DB CIE pulled).`
          : `Uploaded ${files.length} Excel file(s): saved ${scriptsUpdated} script marks across ${touchedBundleIds.size} bundle(s). Click "Decode to Results" when ready.`
      )
    } catch (err) {
      setNotice(err instanceof Error ? err.message : 'Failed to import Excel bundle file(s)')
    } finally {
      setIsImportingExcel(false)
    }
  }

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
          if (!target || target.is_absent || target.is_malpractice || marksStr === '') continue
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

  const handleDownloadScanBlueprintZip = async () => {
    if (!cycle || filteredBundles.length === 0) return
    setIsCreatingBlueprint(true)
    try {
      const res = await downloadScanBlueprintZip(cycle.code, filteredBundles)
      setNotice(
        `Downloaded ${res.zipFileName} (${res.courseCount} Course Code folder(s), ${res.bundleCount} bundle checklist(s), 00_SCAN_MANIFEST.csv & Windows/Mac helper scripts).`
      )
    } catch (err) {
      setNotice(err instanceof Error ? err.message : 'Failed to generate Scan Folder Blueprint ZIP')
    } finally {
      setIsCreatingBlueprint(false)
    }
  }

  const handleCreateScanFoldersOnDisk = async () => {
    if (!cycle || filteredBundles.length === 0) return
    if (!supportsWritableDirectoryPicker()) {
      await handleDownloadScanBlueprintZip()
      return
    }
    setIsCreatingBlueprint(true)
    try {
      const res = await createScanFoldersOnDisk(cycle.code, filteredBundles)
      setNotice(
        `Created ${res.courseCount} Course Code folder(s) & checklists inside "${res.rootName}/Scans/${res.cycleFolder}/" (${res.bundleCount} bundle(s) ready for scanning).`
      )
    } catch (err) {
      if (err instanceof Error && err.name === 'AbortError') return
      setNotice(err instanceof Error ? err.message : 'Failed to create scan folders on disk')
    } finally {
      setIsCreatingBlueprint(false)
    }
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
          usePocketShortDummy={usePocketShortDummy}
          onUsePocketShortDummyChange={setUsePocketShortDummy}
          isExportingZip={isExportingZip}
          onDownloadHybridZip={handleDownloadHybridZip}
          onPrintQrCovers={handlePrintAllQrCovers}
          isCreatingBlueprint={isCreatingBlueprint}
          onCreateScanFoldersOnDisk={() => void handleCreateScanFoldersOnDisk()}
          onDownloadScanBlueprintZip={() => void handleDownloadScanBlueprintZip()}
          bulkExcelInputRef={bulkExcelInputRef}
          autoDecodeOnExcelUpload={autoDecodeOnExcelUpload}
          onAutoDecodeOnExcelUploadChange={setAutoDecodeOnExcelUpload}
          isImportingExcel={isImportingExcel}
          onBulkImportExcelFiles={(fl) => importExcelFilesIntoBundles(Array.from(fl), autoDecodeOnExcelUpload)}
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
          onOpenScanIndexer={(b) => setScanIndexBundle(b)}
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
          onExportLockedExcel={() => {
            if (!activeBundle || !cycle) return
            downloadSingleLockedBundleExcel({
              institutionId,
              institutionName,
              cycle,
              bundle: activeBundle,
              scripts: bundleScripts,
            })
          }}
          onOpenScanIndexer={() => activeBundle && setScanIndexBundle(activeBundle)}
          onPrintQrCover={() => {
            if (!activeBundle || !cycle) return
            const m = new Map([[activeBundle.id, bundleScripts]])
            printQrBundleCovers({
              institutionId,
              institutionName,
              cycle,
              bundles: [activeBundle],
              scriptsByBundleId: m,
            })
          }}
          excelInputRef={excelInputRef}
          onImportExcel={(file) => {
            if (!activeBundle) return
            importExcelFilesIntoBundles([file], false)
          }}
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
          isResequencing={resequenceBundleMutation.isPending}
          onResequenceSequential={(bundleId) => resequenceBundleMutation.mutate(bundleId)}
          loadingScripts={loadingScripts}
          bundleScripts={bundleScripts}
          onUpdateScriptMark={(args) => updateScriptMarkMutation.mutate(args)}
          onUpdateScriptAttendance={(args) => updateScriptAttendanceMutation.mutate(args)}
          isRepackingCourse={repackCourseBundlesMutation.isPending}
          onRepackCourseBundles={(bundle) => repackCourseBundlesMutation.mutate(bundle)}
        />
      )}

      {scanIndexBundle && (
        <CoeScanIndexerModal
          institutionId={institutionId}
          cycleId={cycle.id}
          bundle={scanIndexBundle}
          onClose={() => setScanIndexBundle(null)}
          onIndexed={(msg) => setNotice(msg)}
        />
      )}
    </div>
  )
}
