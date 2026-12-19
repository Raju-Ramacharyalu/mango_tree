import { useMemo, useRef, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import Papa from 'papaparse'
import {
  AlertTriangle,
  BookOpenCheck,
  CheckCircle2,
  Download,
  FileJson,
  Layers,
  Lock,
  Plus,
  Printer,
  Send,
  Shuffle,
  Sliders,
  Trash2,
  Upload,
  XCircle,
} from 'lucide-react'
import { supabase } from '@/services/supabase'
import { useAppStore } from '@/app/useAppStore'
import { OpenBookSelect } from '@/components/OpenBookSelect'
import {
  filterAndBuildContextualCourseOptions,
  type CourseSchemeMapping,
  type GovernanceScopeFilter,
  type SchemeMatrixEntry,
} from '@/services/schemeContext'
import {
  fetchInstitutionBranding,
  openBrandedPrintWindow,
  renderBrandedHeaderHtml,
} from '@/modules/exams/printBranding'
import {
  assemblePaperFromBank,
  BLUEPRINT_PRESETS,
  BOE_REJECTION_PRESETS,
  buildA3BookletDocumentHtml,
  buildA3BookletPages,
  buildBoeStatusUpdatePatch,
  buildOmrAnswerKeyCsv,
  buildOmrMasterKeyTableHtml,
  generateOmrVersionPack,
  OMR_VERSION_CODES,
  type OmrVersionCode,
  buildJitPrintableBodyHtml,
  generateSeedHash,
  normalizeImportRow,
  renderLatexRichHtml,
  type BloomLevel,
  type BlueprintSlot,
  type DifficultyLevel,
  type ExamBlueprintRecord,
  type JitAssemblyPayload,
  type PaperFormat,
  type QuestionBankItem,
  type QuestionStatus,
  type QuestionType,
  type SetLabel,
} from './jitQpEngine'
import type { ExamCycle } from '@/types/exams'
import { buildPublishedOmrKeyPayload, type OmrAssessmentScope } from '@/modules/exams/omrScoringEngine'
import { cn } from '@/utils/cn'

interface CourseOption {
  id: string
  course_code: string
  title: string
  course_type?: string
  academic_unit_id?: string | null
  unit_code?: string | null
  unit_name?: string | null
}

interface SavedAssemblyRow {
  id: string
  course_code: string
  scheme_year: number
  paper_format: PaperFormat
  set_label: SetLabel
  seed_hash: string
  total_marks: number
  status: 'DRAFT' | 'LOCKED' | 'DISPATCHED' | 'ARCHIVED'
  selected_question_ids: string[]
  assembled_payload_json: JitAssemblyPayload
  created_at: string
  locked_at: string | null
}

interface Props {
  institutionId: string
  institutionName: string
  academicYear: string
  term: 'ODD' | 'EVEN'
  cycle: ExamCycle | null
  courses: CourseOption[]
  schemeMatrix?: SchemeMatrixEntry[]
  courseSchemeMappings?: Map<string, CourseSchemeMapping[]>
  governanceScope?: GovernanceScopeFilter | null
  preferredDept?: string | string[] | null
  canAuthor: boolean
  canBoeApprove: boolean
  canGenerateJit: boolean
}

const QTYPE_OPTIONS: Array<{ value: QuestionType; label: string }> = [
  { value: 'DESCRIPTIVE', label: 'Descriptive / Theory' },
  { value: 'NUMERICAL', label: 'Numerical / Problem Solving' },
  { value: 'CASE_STUDY', label: 'Case Study / Scenario' },
  { value: 'MCQ', label: 'Multiple Choice (MCQ)' },
  { value: 'OMR', label: 'OMR Objective (1M)' },
]

const BLOOM_OPTIONS: BloomLevel[] = ['L1', 'L2', 'L3', 'L4', 'L5', 'L6']
const DIFF_OPTIONS: DifficultyLevel[] = ['EASY', 'MEDIUM', 'HARD']

const STATUS_BADGES: Record<QuestionStatus, string> = {
  DRAFT: 'bg-slate-100 text-slate-700 border-slate-200',
  SUBMITTED: 'bg-amber-50 text-amber-800 border-amber-200',
  BOE_APPROVED: 'bg-emerald-50 text-emerald-800 border-emerald-200',
  REJECTED: 'bg-rose-50 text-rose-700 border-rose-200',
  RETIRED: 'bg-slate-200 text-slate-500 border-slate-300',
}

export function QuestionBankJitTab({
  institutionId,
  institutionName,
  academicYear,
  term,
  cycle,
  courses,
  schemeMatrix = [],
  courseSchemeMappings,
  governanceScope = null,
  preferredDept = null,
  canAuthor,
  canBoeApprove,
  canGenerateJit,
}: Props) {
  const queryClient = useQueryClient()
  const { session } = useAppStore()
  const importRef = useRef<HTMLInputElement | null>(null)

  const [subTab, setSubTab] = useState<'BANK' | 'BLUEPRINTS' | 'JIT'>(canGenerateJit ? 'JIT' : 'BANK')
  const [schemeFilter, setSchemeFilter] = useState<'ACTIVE_CONTEXT' | 'ALL' | number>('ACTIVE_CONTEXT')
  const [selectedCourseId, setSelectedCourseId] = useState('')
  const [selectedSchemeYear, setSelectedSchemeYear] = useState<number>(() => {
    const first = schemeMatrix[0]?.scheme_year
    return first ?? 25
  })
  const [notice, setNotice] = useState<string | null>(null)
  const [errorMsg, setErrorMsg] = useState<string | null>(null)

  const [modFilter, setModFilter] = useState<string>('ALL')
  const [statusFilter, setStatusFilter] = useState<string>('ALL')
  const [qModule, setQModule] = useState(1)
  const [qType, setQType] = useState<QuestionType>('DESCRIPTIVE')
  const [qCo, setQCo] = useState('CO1')
  const [qBloom, setQBloom] = useState<BloomLevel>('L2')
  const [qDiff, setQDiff] = useState<DifficultyLevel>('MEDIUM')
  const [qMarks, setQMarks] = useState('10')
  const [qText, setQText] = useState('')
  const [qAnswerScheme, setQAnswerScheme] = useState('')
  const [qOpts, setQOpts] = useState<[string, string, string, string]>(['', '', '', ''])
  const [qCorrectOpt, setQCorrectOpt] = useState('A')
  const [showLatexPreview, setShowLatexPreview] = useState(true)
  const [rejectingId, setRejectingId] = useState<string | null>(null)
  const [rejectionRemarks, setRejectionRemarks] = useState('')

  const [presetKey, setPresetKey] = useState(BLUEPRINT_PRESETS[0].key)
  const [bpName, setBpName] = useState('Standard 100M Blueprint')
  const [bpFormat, setBpFormat] = useState<PaperFormat>('STANDARD')
  const [bpTotalMarks, setBpTotalMarks] = useState('100')
  const [bpDuration, setBpDuration] = useState('180')
  const [bpAntiRepeat, setBpAntiRepeat] = useState('2')
  const [bpInstructions, setBpInstructions] = useState(BLUEPRINT_PRESETS[0].instructions_text)
  const [bpSlots, setBpSlots] = useState<BlueprintSlot[]>(BLUEPRINT_PRESETS[0].slots)

  const [selectedBlueprintId, setSelectedBlueprintId] = useState('')
  const [targetSetLabel, setTargetSetLabel] = useState<SetLabel>('SET_A')
  const [avoidOtherSets, setAvoidOtherSets] = useState(true)
  const [livePreview, setLivePreview] = useState<JitAssemblyPayload | null>(null)
  const [shuffleOmrOptions, setShuffleOmrOptions] = useState(true)
  const [omrPublishScope, setOmrPublishScope] = useState<OmrAssessmentScope>('SEE')

  const distinctSchemes = useMemo(() => {
    const s = new Set<number>([26, 25, 24, 22])
    for (const row of schemeMatrix) if (row.scheme_year) s.add(Number(row.scheme_year))
    return Array.from(s).sort((a, b) => b - a)
  }, [schemeMatrix])

  const coursePickerData = useMemo(
    () =>
      filterAndBuildContextualCourseOptions({
        courses: courses,
        mappingsByCourseId: courseSchemeMappings ?? new Map(),
        matrix: schemeMatrix,
        schemeFilter: schemeFilter,
        matchMode: 'ACTIVE_SCHEMES_ONLY',
        scope: governanceScope,
      }),
    [courses, courseSchemeMappings, schemeMatrix, schemeFilter, governanceScope]
  )

  const selectedCourse = useMemo(
    () => courses.find((c) => c.id === selectedCourseId) ?? null,
    [courses, selectedCourseId]
  )

  const handleSelectCourse = (cid: string) => {
    setSelectedCourseId(cid)
    setLivePreview(null)
    if (!cid) return
    const mapped = courseSchemeMappings?.get(cid)
    if (mapped && mapped.length > 0) {
      setSelectedSchemeYear(mapped[0].scheme_year)
    }
  }

  const { data: questions = [], isLoading: loadingBank } = useQuery<QuestionBankItem[]>({
    queryKey: ['qp_question_bank', institutionId, selectedCourseId, selectedSchemeYear],
    enabled: Boolean(institutionId && selectedCourseId),
    queryFn: async () => {
      const { data, error } = await supabase
        .from('qp_question_bank')
        .select('*')
        .eq('institution_id', institutionId)
        .eq('course_id', selectedCourseId)
        .eq('scheme_year', selectedSchemeYear)
        .order('module_number', { ascending: true })
        .order('created_at', { ascending: false })
      if (error) throw error
      return (data ?? []) as QuestionBankItem[]
    },
  })

  const { data: blueprints = [] } = useQuery<ExamBlueprintRecord[]>({
    queryKey: ['qp_exam_blueprints', institutionId, selectedCourseId, selectedSchemeYear],
    enabled: Boolean(institutionId && selectedCourseId),
    queryFn: async () => {
      const { data, error } = await supabase
        .from('qp_exam_blueprints')
        .select('*')
        .eq('institution_id', institutionId)
        .eq('course_id', selectedCourseId)
        .eq('scheme_year', selectedSchemeYear)
        .eq('is_active', true)
        .order('created_at', { ascending: false })
      if (error) throw error
      return (data ?? []) as ExamBlueprintRecord[]
    },
  })

  const { data: savedAssemblies = [] } = useQuery<SavedAssemblyRow[]>({
    queryKey: ['qp_jit_assemblies', institutionId, selectedCourseId, academicYear, term],
    enabled: Boolean(institutionId && selectedCourseId && canGenerateJit),
    queryFn: async () => {
      const { data, error } = await supabase
        .from('qp_jit_assemblies')
        .select('id, course_code, scheme_year, paper_format, set_label, seed_hash, total_marks, status, selected_question_ids, assembled_payload_json, created_at, locked_at')
        .eq('institution_id', institutionId)
        .eq('course_id', selectedCourseId)
        .eq('academic_year', academicYear)
        .eq('term', term)
        .order('created_at', { ascending: false })
      if (error) throw error
      return (data ?? []) as SavedAssemblyRow[]
    },
  })

  const activeBlueprint = useMemo(
    () => blueprints.find((b) => b.id === selectedBlueprintId) ?? blueprints[0] ?? null,
    [blueprints, selectedBlueprintId]
  )

  const approvedCountByModule = useMemo(() => {
    const map = new Map<number, { count: number; marks: number }>()
    for (const q of questions) {
      if (q.status !== 'BOE_APPROVED') continue
      const cur = map.get(q.module_number) ?? { count: 0, marks: 0 }
      cur.count += 1
      cur.marks += Number(q.max_marks)
      map.set(q.module_number, cur)
    }
    return map
  }, [questions])

  const filteredQuestions = useMemo(() => {
    return questions.filter((q) => {
      if (modFilter !== 'ALL' && String(q.module_number) !== modFilter) return false
      if (statusFilter !== 'ALL' && q.status !== statusFilter) return false
      return true
    })
  }, [questions, modFilter, statusFilter])

  const addQuestionMutation = useMutation({
    mutationFn: async () => {
      if (!selectedCourse) throw new Error('Select a course first.')
      if (!qText.trim()) throw new Error('Question text (or LaTeX) is required.')
      const isObj = qType === 'MCQ' || qType === 'OMR'
      const cleanOpts = isObj ? qOpts.map((o) => o.trim()).filter(Boolean) : []
      if (isObj && cleanOpts.length < 2) throw new Error('Enter at least 2 options for MCQ/OMR questions.')

      const { error } = await supabase.from('qp_question_bank').insert({
        institution_id: institutionId,
        course_id: selectedCourse.id,
        course_code: selectedCourse.course_code,
        academic_unit_id: selectedCourse.academic_unit_id ?? null,
        scheme_year: selectedSchemeYear,
        module_number: qModule,
        question_type: qType,
        co_code: qCo.trim().toUpperCase() || `CO${qModule}`,
        bloom_level: qBloom,
        difficulty: qDiff,
        max_marks: Number(qMarks) || (isObj ? 1 : 10),
        question_text: qText.trim(),
        options_json: cleanOpts,
        correct_option: isObj ? qCorrectOpt : null,
        answer_scheme_text: qAnswerScheme.trim() || null,
        source_type: canBoeApprove ? 'BOE_AUTHORED' : 'FACULTY_SUBMISSION',
        status: canBoeApprove ? 'BOE_APPROVED' : 'SUBMITTED',
        boe_approved_by: canBoeApprove ? (session?.user.id ?? null) : null,
        boe_approved_at: canBoeApprove ? new Date().toISOString() : null,
        created_by: session?.user.id ?? null,
        updated_by: session?.user.id ?? null,
      })
      if (error) {
        if (error.message.includes('qp_question_bank')) {
          throw new Error('Run supabase/migrations/0075_scheme_qbank_and_jit_qp_generator.sql in Supabase SQL Editor first.')
        }
        throw error
      }
    },
    onSuccess: () => {
      setErrorMsg(null)
      setNotice(`Added question to ${selectedCourse?.course_code} (${selectedSchemeYear} Scheme · Module ${qModule}).`)
      setQText('')
      setQAnswerScheme('')
      setQOpts(['', '', '', ''])
      queryClient.invalidateQueries({ queryKey: ['qp_question_bank', institutionId, selectedCourseId, selectedSchemeYear] })
    },
    onError: (err) => setErrorMsg(err instanceof Error ? err.message : 'Failed to add question'),
  })

  const updateStatusMutation = useMutation({
    mutationFn: async ({
      id,
      status,
      remarks,
    }: {
      id: string
      status: QuestionStatus
      remarks?: string | null
    }) => {
      const patch = buildBoeStatusUpdatePatch({
        status,
        userId: session?.user.id ?? null,
        remarks,
      })
      const { error } = await supabase
        .from('qp_question_bank')
        .update(patch)
        .eq('id', id)
        .eq('institution_id', institutionId)
      if (error) throw error
      return { status }
    },
    onSuccess: (res) => {
      setErrorMsg(null)
      setRejectingId(null)
      setRejectionRemarks('')
      setNotice(
        res.status === 'REJECTED'
          ? 'Returned question to faculty with BOE scrutiny remarks for revision.'
          : res.status === 'BOE_APPROVED'
            ? 'Question approved by BOE and unlocked for COE JIT assembly.'
            : null
      )
      queryClient.invalidateQueries({ queryKey: ['qp_question_bank', institutionId, selectedCourseId, selectedSchemeYear] })
    },
    onError: (err) => setErrorMsg(err instanceof Error ? err.message : 'Status update failed'),
  })

  const bulkApproveSubmittedMutation = useMutation({
    mutationFn: async () => {
      const ids = questions.filter((q) => q.status === 'SUBMITTED' || q.status === 'DRAFT').map((q) => q.id)
      if (ids.length === 0) throw new Error('No pending questions to approve.')
      const { error } = await supabase
        .from('qp_question_bank')
        .update({
          status: 'BOE_APPROVED',
          boe_approved_by: session?.user.id ?? null,
          boe_approved_at: new Date().toISOString(),
          boe_remarks: null,
          updated_by: session?.user.id ?? null,
        })
        .eq('institution_id', institutionId)
        .in('id', ids)
      if (error) throw error
      return ids.length
    },
    onSuccess: (count) => {
      setErrorMsg(null)
      setNotice(`BOE Approved ${count} pending question(s) for ${selectedCourse?.course_code} (${selectedSchemeYear} Scheme).`)
      queryClient.invalidateQueries({ queryKey: ['qp_question_bank', institutionId, selectedCourseId, selectedSchemeYear] })
    },
    onError: (err) => setErrorMsg(err instanceof Error ? err.message : 'Bulk approve failed'),
  })

  const deleteQuestionMutation = useMutation({
    mutationFn: async (id: string) => {
      const { error } = await supabase.from('qp_question_bank').delete().eq('id', id).eq('institution_id', institutionId)
      if (error) throw error
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['qp_question_bank', institutionId, selectedCourseId, selectedSchemeYear] })
    },
  })

  const handleImportFile = async (file: File) => {
    setErrorMsg(null)
    setNotice(null)
    if (!selectedCourse) {
      setErrorMsg('Select a course first before importing questions.')
      return
    }
    try {
      let rawRows: Record<string, unknown>[] = []
      if (file.name.toLowerCase().endsWith('.json')) {
        const parsed = JSON.parse(await file.text())
        rawRows = Array.isArray(parsed) ? parsed : (parsed.questions ?? [])
      } else {
        rawRows = await new Promise<Record<string, unknown>[]>((resolve, reject) => {
          Papa.parse<Record<string, unknown>>(file, {
            header: true,
            skipEmptyLines: true,
            complete: (res) => resolve(res.data),
            error: reject,
          })
        })
      }

      const normalized = rawRows.map(normalizeImportRow).filter((r): r is NonNullable<typeof r> => r !== null)
      if (normalized.length === 0) {
        throw new Error('No valid question rows found. Expected column: question_text (plus module_number, max_marks, co_code, bloom_level).')
      }

      const payload = normalized.map((item) => ({
        institution_id: institutionId,
        course_id: selectedCourse.id,
        course_code: selectedCourse.course_code,
        academic_unit_id: selectedCourse.academic_unit_id ?? null,
        scheme_year: selectedSchemeYear,
        ...item,
        source_type: 'LEGACY_IMPORT',
        status: canBoeApprove ? 'BOE_APPROVED' : 'SUBMITTED',
        boe_approved_by: canBoeApprove ? (session?.user.id ?? null) : null,
        boe_approved_at: canBoeApprove ? new Date().toISOString() : null,
        created_by: session?.user.id ?? null,
        updated_by: session?.user.id ?? null,
      }))

      const { error } = await supabase.from('qp_question_bank').insert(payload)
      if (error) throw error
      setNotice(
        `Imported ${payload.length} question(s) into ${selectedCourse.course_code} (${selectedSchemeYear} Scheme)${canBoeApprove ? ' as BOE_APPROVED' : ' for BOE Scrutiny'}.`
      )
      queryClient.invalidateQueries({ queryKey: ['qp_question_bank', institutionId, selectedCourseId, selectedSchemeYear] })
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Import failed')
    }
  }

  const downloadCsvTemplate = () => {
    const header =
      'module_number,question_type,max_marks,co_code,bloom_level,difficulty,question_text,option_a,option_b,option_c,option_d,correct_option,answer_scheme_text,source_reference'
    const sample1 =
      '1,DESCRIPTIVE,10,CO1,L3,MEDIUM,"Derive the Newton-Raphson formula $x_{n+1} = x_n - \\frac{f(x_n)}{f\'(x_n)}$ and state its order of convergence.",,,,,"Start from Taylor series expansion (4M), derive iteration (4M), quadratic convergence (2M)","Legacy 2024"'
    const sample2 =
      '1,OMR,1,CO1,L2,EASY,"The order of convergence of the Bisection method is:",Linear,Quadratic,Cubic,Superlinear,A,"Linear convergence with factor 0.5","Legacy OMR"'
    const blob = new Blob(['\uFEFF' + [header, sample1, sample2].join('\r\n')], { type: 'text/csv;charset=utf-8;' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `Question_Bank_Template_${selectedCourse?.course_code ?? 'COURSE'}_${selectedSchemeYear}S.csv`
    a.click()
    URL.revokeObjectURL(url)
  }

  const applyPreset = (key: string) => {
    setPresetKey(key)
    const p = BLUEPRINT_PRESETS.find((x) => x.key === key)
    if (!p) return
    setBpName(p.label.split('(')[0].trim())
    setBpFormat(p.paper_format)
    setBpTotalMarks(String(p.total_marks))
    setBpDuration(String(p.duration_minutes))
    setBpInstructions(p.instructions_text)
    setBpSlots(p.slots.map((s) => ({ ...s, bloom_levels: [...s.bloom_levels], co_codes: [...s.co_codes] })))
  }

  const saveBlueprintMutation = useMutation({
    mutationFn: async () => {
      if (!selectedCourse) throw new Error('Select a course first.')
      if (bpSlots.length === 0) throw new Error('Add at least one blueprint module slot.')
      const { data, error } = await supabase
        .from('qp_exam_blueprints')
        .insert({
          institution_id: institutionId,
          course_id: selectedCourse.id,
          course_code: selectedCourse.course_code,
          scheme_year: selectedSchemeYear,
          program_level: bpFormat === 'MBA' ? 'PG' : 'UG',
          blueprint_name: bpName.trim() || `${selectedCourse.course_code} ${bpFormat} Blueprint`,
          paper_format: bpFormat,
          total_marks: Number(bpTotalMarks) || 100,
          duration_minutes: Number(bpDuration) || 180,
          anti_repeat_cycles: Number(bpAntiRepeat) || 2,
          instructions_text: bpInstructions.trim(),
          slots_json: bpSlots,
          is_active: true,
          created_by: session?.user.id ?? null,
          updated_by: session?.user.id ?? null,
        })
        .select('id')
        .single()
      if (error) throw error
      return data.id as string
    },
    onSuccess: (newId) => {
      setErrorMsg(null)
      setSelectedBlueprintId(newId)
      setNotice(`Saved Exam Blueprint for ${selectedCourse?.course_code} (${selectedSchemeYear} Scheme).`)
      queryClient.invalidateQueries({ queryKey: ['qp_exam_blueprints', institutionId, selectedCourseId, selectedSchemeYear] })
    },
    onError: (err) => setErrorMsg(err instanceof Error ? err.message : 'Failed to save blueprint'),
  })

  const deleteBlueprintMutation = useMutation({
    mutationFn: async (id: string) => {
      const { error } = await supabase.from('qp_exam_blueprints').delete().eq('id', id).eq('institution_id', institutionId)
      if (error) throw error
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['qp_exam_blueprints', institutionId, selectedCourseId, selectedSchemeYear] })
    },
  })

  const handleGenerateJitPreview = () => {
    setErrorMsg(null)
    setNotice(null)
    if (!selectedCourse) {
      setErrorMsg('Select a course first.')
      return
    }
    const bp = activeBlueprint ?? {
      course_code: selectedCourse.course_code,
      scheme_year: selectedSchemeYear,
      paper_format: bpFormat,
      total_marks: Number(bpTotalMarks) || 100,
      duration_minutes: Number(bpDuration) || 180,
      instructions_text: bpInstructions,
      slots_json: bpSlots,
    }

    const otherSetIds: string[] = []
    if (avoidOtherSets) {
      for (const asm of savedAssemblies) {
        if (asm.set_label !== targetSetLabel) {
          otherSetIds.push(...(asm.selected_question_ids ?? []))
        }
      }
    }

    const assembled = assemblePaperFromBank({
      bank: questions,
      blueprint: bp,
      courseTitle: selectedCourse.title,
      setLabel: targetSetLabel,
      seedHash: generateSeedHash(targetSetLabel),
      excludeQuestionIds: otherSetIds,
      excludeCycleId: cycle?.id ?? null,
    })

    setLivePreview(assembled)
    setNotice(
      `Assembled ${assembled.set_label} (${assembled.seed_hash}): ${assembled.audit.assembled_main_marks}/${assembled.audit.target_marks}M · ${assembled.audit.total_questions_picked} BOE-approved question(s).`
    )
  }

  const saveAssemblyMutation = useMutation({
    mutationFn: async () => {
      if (!livePreview || !selectedCourse) throw new Error('Generate a JIT paper preview first.')
      const { error } = await supabase.from('qp_jit_assemblies').insert({
        institution_id: institutionId,
        exam_cycle_id: cycle?.id ?? null,
        academic_year: academicYear,
        term,
        blueprint_id: activeBlueprint?.id ?? null,
        course_id: selectedCourse.id,
        course_code: selectedCourse.course_code,
        scheme_year: selectedSchemeYear,
        paper_format: livePreview.paper_format,
        set_label: livePreview.set_label,
        seed_hash: livePreview.seed_hash,
        selected_question_ids: livePreview.selected_question_ids,
        assembled_payload_json: livePreview,
        coverage_audit_json: livePreview.audit,
        total_marks: livePreview.total_marks,
        status: 'DRAFT',
        assembled_by: session?.user.id ?? null,
      })
      if (error) throw error
    },
    onSuccess: () => {
      setErrorMsg(null)
      setNotice(`Saved ${livePreview?.set_label} (${livePreview?.seed_hash}) into COE-Only JIT Vault.`)
      queryClient.invalidateQueries({ queryKey: ['qp_jit_assemblies', institutionId, selectedCourseId, academicYear, term] })
    },
    onError: (err) => setErrorMsg(err instanceof Error ? err.message : 'Failed to save JIT assembly'),
  })

  const lockAssemblyMutation = useMutation({
    mutationFn: async (assemblyId: string) => {
      const { data, error } = await supabase.rpc('lock_jit_qp_assembly', {
        p_institution_id: institutionId,
        p_assembly_id: assemblyId,
      })
      if (error) throw error
      return data as { questions_marked_used: number }
    },
    onSuccess: (res) => {
      setErrorMsg(null)
      setNotice(`Locked JIT Question Paper and updated anti-repeat usage counter on ${res.questions_marked_used} question(s).`)
      queryClient.invalidateQueries({ queryKey: ['qp_jit_assemblies', institutionId, selectedCourseId, academicYear, term] })
      queryClient.invalidateQueries({ queryKey: ['qp_question_bank', institutionId, selectedCourseId, selectedSchemeYear] })
    },
    onError: (err) => setErrorMsg(err instanceof Error ? err.message : 'Failed to lock JIT paper'),
  })

  const handlePrintPaper = async (payload: JitAssemblyPayload, includeAnswerKey: boolean) => {
    const branding = await fetchInstitutionBranding(institutionId, institutionName)
    const bodyHtml = buildJitPrintableBodyHtml({
      payload,
      academicYear,
      term,
      cycleCode: cycle?.code ?? null,
      includeAnswerKey,
    })
    const docTitle = `${payload.course_code}_${payload.scheme_year}S_${payload.set_label}${includeAnswerKey ? '_VALUATION_KEY' : '_QP'}`
    openBrandedPrintWindow({
      title: docTitle,
      branding,
      watermarkMode: 'fixed',
      headHtml: '<link rel="stylesheet" href="https://cdn.jsdelivr.net/npm/katex@0.16.11/dist/katex.min.css" />',
      bodyHtml: `
        ${renderBrandedHeaderHtml(
          branding,
          includeAnswerKey
            ? `CONFIDENTIAL — SCHEME OF VALUATION (${payload.set_label})`
            : `SEMESTER END EXAMINATION QUESTION PAPER (${payload.set_label})`,
          `AY ${academicYear} (${term}) · ${payload.scheme_year} Scheme`
        )}
        ${bodyHtml}
      `,
    })
  }

  const handleExportJson = (payload: JitAssemblyPayload) => {
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `${academicYear}_${payload.course_code}_${payload.scheme_year}S_${payload.set_label}_${payload.seed_hash}.json`
    a.click()
    URL.revokeObjectURL(url)
  }

  const liveOmrPack = useMemo(() => {
    if (!livePreview || livePreview.paper_format !== 'OMR') return null
    return generateOmrVersionPack(livePreview, { shuffleOptions: shuffleOmrOptions })
  }, [livePreview, shuffleOmrOptions])

  const { data: publishedOmrSeeds = [] } = useQuery<Array<{ seed_hash: string; assessment_scope: string }>>({
    queryKey: ['omr_published_seeds', institutionId, selectedCourseId],
    enabled: Boolean(institutionId && selectedCourseId && canGenerateJit),
    queryFn: async () => {
      const { data, error } = await supabase
        .from('omr_published_keys')
        .select('seed_hash, assessment_scope')
        .eq('institution_id', institutionId)
        .eq('course_id', selectedCourseId)
        .eq('is_active', true)
      if (error) {
        if (error.message.includes('omr_published_keys')) return []
        throw error
      }
      return (data ?? []) as Array<{ seed_hash: string; assessment_scope: string }>
    },
  })

  const publishedSeedSet = useMemo(
    () => new Set(publishedOmrSeeds.map((r) => `${r.seed_hash}::${r.assessment_scope}`)),
    [publishedOmrSeeds]
  )

  const publishOmrKeyMutation = useMutation({
    mutationFn: async ({
      payload,
      sourceAssemblyId,
      scope,
    }: {
      payload: JitAssemblyPayload
      sourceAssemblyId?: string | null
      scope: OmrAssessmentScope
    }) => {
      const pack = generateOmrVersionPack(payload, { shuffleOptions: shuffleOmrOptions })
      const row = buildPublishedOmrKeyPayload({
        pack,
        institutionId,
        examCycleId: cycle?.id ?? null,
        academicYear,
        term,
        courseId: selectedCourse?.id ?? null,
        assessmentScope: scope,
        scaleToMarks: 50,
        sourceAssemblyId: sourceAssemblyId ?? null,
        publishedBy: session?.user.id ?? null,
      })
      const { error } = await supabase
        .from('omr_published_keys')
        .upsert(row, { onConflict: 'institution_id,seed_hash,assessment_scope' })
      if (error) {
        if (error.message.includes('omr_published_keys')) {
          throw new Error('Run supabase/migrations/0077_omr_published_keys_and_evaluator.sql in Supabase SQL Editor first.')
        }
        throw error
      }
      return { seedHash: payload.seed_hash, scope, totalQ: row.total_questions }
    },
    onSuccess: (res) => {
      setErrorMsg(null)
      setNotice(
        `Published OMR A/B/C/D Master Keys (${res.totalQ} Qs · ${res.scope} · ${res.seedHash}) directly to Evaluation Desk & Results Processing OMR Evaluator.`
      )
      queryClient.invalidateQueries({ queryKey: ['omr_published_seeds', institutionId, selectedCourseId] })
      queryClient.invalidateQueries({ queryKey: ['omr_published_keys', institutionId] })
    },
    onError: (err) => setErrorMsg(err instanceof Error ? err.message : 'Failed to publish OMR keys'),
  })

  const handlePrintA3Booklet = async (
    payload: JitAssemblyPayload,
    omrVersionFilter: OmrVersionCode | 'ALL' = 'ALL'
  ) => {
    const branding = await fetchInstitutionBranding(institutionId, institutionName)
    const booklets: Array<{ courseCode: string; footerTag: string; pages: ReturnType<typeof buildA3BookletPages> }> = []

    if (payload.paper_format === 'OMR') {
      const pack = generateOmrVersionPack(payload, { shuffleOptions: shuffleOmrOptions })
      const targetCodes: OmrVersionCode[] =
        omrVersionFilter === 'ALL' ? [...OMR_VERSION_CODES] : [omrVersionFilter]
      for (const code of targetCodes) {
        const ver = pack.versions[code]
        const headerHtml = renderBrandedHeaderHtml(
          branding,
          `OMR OBJECTIVE EXAMINATION — VERSION ${code}`,
          `AY ${academicYear} (${term}) · ${payload.scheme_year} Scheme · ${payload.set_label}`
        )
        booklets.push({
          courseCode: payload.course_code,
          footerTag: `${payload.set_label} · VERSION ${code}`,
          pages: buildA3BookletPages({
            payload,
            headerHtml,
            academicYear,
            term,
            cycleCode: cycle?.code ?? null,
            omrVersion: ver,
          }),
        })
      }
    } else {
      const headerHtml = renderBrandedHeaderHtml(
        branding,
        `SEMESTER END EXAMINATION QUESTION PAPER (${payload.set_label})`,
        `AY ${academicYear} (${term}) · ${payload.scheme_year} Scheme`
      )
      booklets.push({
        courseCode: payload.course_code,
        footerTag: `${payload.set_label} · ${payload.scheme_year} Scheme`,
        pages: buildA3BookletPages({
          payload,
          headerHtml,
          academicYear,
          term,
          cycleCode: cycle?.code ?? null,
        }),
      })
    }

    const suffix =
      payload.paper_format === 'OMR'
        ? omrVersionFilter === 'ALL'
          ? 'A3_BOOKLET_ALL_ABCD'
          : `A3_BOOKLET_VER_${omrVersionFilter}`
        : 'A3_BOOKLET'
    const docHtml = buildA3BookletDocumentHtml({
      title: `${payload.course_code}_${payload.scheme_year}S_${payload.set_label}_${suffix}`,
      booklets,
    })

    const w = window.open('', '_blank')
    if (!w) {
      setErrorMsg('Popup blocked by browser. Allow popups to open the A3 4-page booklet print preview.')
      return
    }
    w.document.open()
    w.document.write(docHtml)
    w.document.close()
  }

  const handlePrintOmrMasterKey = async (payload: JitAssemblyPayload) => {
    const branding = await fetchInstitutionBranding(institutionId, institutionName)
    const pack = generateOmrVersionPack(payload, { shuffleOptions: shuffleOmrOptions })
    const keyHtml = buildOmrMasterKeyTableHtml({
      pack,
      academicYear,
      term,
      cycleCode: cycle?.code ?? null,
    })
    openBrandedPrintWindow({
      title: `${payload.course_code}_${payload.set_label}_OMR_MASTER_KEYS_ABCD`,
      branding,
      watermarkMode: 'fixed',
      bodyHtml: `
        ${renderBrandedHeaderHtml(
          branding,
          `CONFIDENTIAL — OMR A/B/C/D MASTER ANSWER KEYS (${payload.set_label})`,
          `AY ${academicYear} (${term}) · ${payload.scheme_year} Scheme`
        )}
        ${keyHtml}
      `,
    })
  }

  const handleDownloadOmrKeysCsv = (payload: JitAssemblyPayload) => {
    const pack = generateOmrVersionPack(payload, { shuffleOptions: shuffleOmrOptions })
    const csv = buildOmrAnswerKeyCsv(pack)
    const blob = new Blob(['﻿' + csv], { type: 'text/csv;charset=utf-8;' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `OMR_Keys_${payload.course_code}_${payload.scheme_year}S_${payload.set_label}_${payload.seed_hash}.csv`
    a.click()
    URL.revokeObjectURL(url)
  }

  const handleExportOmrPackJson = (payload: JitAssemblyPayload) => {
    const pack = generateOmrVersionPack(payload, { shuffleOptions: shuffleOmrOptions })
    const blob = new Blob([JSON.stringify(pack, null, 2)], { type: 'application/json' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `OMR_ABCD_Pack_${payload.course_code}_${payload.scheme_year}S_${payload.set_label}_${payload.seed_hash}.json`
    a.click()
    URL.revokeObjectURL(url)
  }

  const approvedCount = questions.filter((q) => q.status === 'BOE_APPROVED').length
  const pendingCount = questions.filter((q) => q.status === 'SUBMITTED' || q.status === 'DRAFT').length

  return (
    <div className="space-y-4 text-xs">
      <div className="rounded-xl border border-indigo-200 bg-indigo-50/40 p-4 space-y-3">
        <div className="grid grid-cols-1 md:grid-cols-12 gap-3">
          <div className="md:col-span-3">
            <label className="block font-semibold text-slate-700 mb-1">Scheme Year Filter</label>
            <OpenBookSelect
              value={String(schemeFilter)}
              onChange={(v) => {
                if (v === 'ACTIVE_CONTEXT' || v === 'ALL') setSchemeFilter(v)
                else if (v) {
                  setSchemeFilter(Number(v))
                  setSelectedSchemeYear(Number(v))
                }
              }}
              options={[
                { value: 'ACTIVE_CONTEXT', label: `Active AY ${academicYear} (${term}) Schemes`, folder: 'Context' },
                { value: 'ALL', label: 'All Schemes in Catalog', folder: 'Context' },
                ...distinctSchemes.map((sy) => ({
                  value: String(sy),
                  label: `${sy} Scheme (20${sy})`,
                  folder: 'Specific Scheme Year',
                })),
              ]}
              allowClear={false}
            />
          </div>

          <div className="md:col-span-6">
            <label className="block font-semibold text-slate-700 mb-1">
              Select Course ({coursePickerData.options.length} shown)
            </label>
            <OpenBookSelect
              value={selectedCourseId}
              onChange={handleSelectCourse}
              options={coursePickerData.options}
              priorityFolder={preferredDept}
              placeholder="-- Open Department Folder & Select Course --"
              searchPlaceholder="Search course code, title, or department..."
            />
          </div>

          <div className="md:col-span-3">
            <label className="block font-semibold text-slate-700 mb-1">Target Bank Scheme Year</label>
            <OpenBookSelect
              value={String(selectedSchemeYear)}
              onChange={(v) => v && setSelectedSchemeYear(Number(v))}
              options={distinctSchemes.map((sy) => ({
                value: String(sy),
                label: `${sy} Scheme (20${sy})`,
                folder: 'Scheme Partition',
              }))}
              allowClear={false}
            />
          </div>
        </div>

        {selectedCourse && (
          <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-indigo-200/70">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-mono font-bold text-indigo-950">{selectedCourse.course_code}</span>
              <span className="text-slate-700">{selectedCourse.title}</span>
              <span className="rounded-full bg-indigo-100 px-2 py-0.5 text-[10px] font-bold text-indigo-900">
                {selectedSchemeYear} Scheme
              </span>
              <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-bold text-emerald-800">
                {approvedCount} BOE Approved
              </span>
              {pendingCount > 0 && (
                <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-bold text-amber-800">
                  {pendingCount} Pending Scrutiny
                </span>
              )}
              <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-semibold text-slate-700">
                {blueprints.length} Blueprint(s)
              </span>
            </div>

            <div className="inline-flex rounded-md border border-slate-300 bg-white p-0.5">
              <button
                type="button"
                onClick={() => setSubTab('BANK')}
                className={cn(
                  'inline-flex items-center gap-1 rounded px-2.5 py-1 font-semibold transition',
                  subTab === 'BANK' ? 'bg-indigo-600 text-white' : 'text-slate-600 hover:text-slate-900'
                )}
              >
                <BookOpenCheck className="h-3.5 w-3.5" /> 1. Question Bank &amp; Scrutiny
              </button>
              <button
                type="button"
                onClick={() => setSubTab('BLUEPRINTS')}
                className={cn(
                  'inline-flex items-center gap-1 rounded px-2.5 py-1 font-semibold transition',
                  subTab === 'BLUEPRINTS' ? 'bg-indigo-600 text-white' : 'text-slate-600 hover:text-slate-900'
                )}
              >
                <Sliders className="h-3.5 w-3.5" /> 2. Exam Blueprints
              </button>
              {canGenerateJit && (
                <button
                  type="button"
                  onClick={() => setSubTab('JIT')}
                  className={cn(
                    'inline-flex items-center gap-1 rounded px-2.5 py-1 font-semibold transition',
                    subTab === 'JIT' ? 'bg-emerald-700 text-white' : 'text-slate-600 hover:text-slate-900'
                  )}
                >
                  <Shuffle className="h-3.5 w-3.5" /> 3. COE JIT QP Generator
                </button>
              )}
            </div>
          </div>
        )}
      </div>

      {notice && (
        <div className="flex items-center gap-2 rounded-md border border-emerald-200 bg-emerald-50 px-3 py-2 text-emerald-800">
          <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
          {notice}
        </div>
      )}
      {errorMsg && (
        <div className="flex items-center gap-2 rounded-md border border-red-200 bg-red-50 px-3 py-2 text-red-700">
          <AlertTriangle className="h-4 w-4 shrink-0 text-red-600" />
          {errorMsg}
        </div>
      )}

      {!selectedCourse ? (
        <div className="rounded-xl border border-dashed border-slate-300 bg-white p-10 text-center text-slate-500 space-y-1">
          <Layers className="h-7 w-7 text-slate-300 mx-auto" />
          <p className="font-semibold text-slate-700">Select a Course &amp; Scheme Year above</p>
          <p>
            Questions are strictly partitioned by <strong>Scheme Year</strong> so legacy schemes never leak into newly
            revised autonomous syllabi.
          </p>
        </div>
      ) : (
        <>
          {subTab === 'BANK' && (
            <div className="space-y-4">
              {canAuthor && (
                <div className="rounded-xl border border-slate-200 bg-white p-4 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-2">
                    <div>
                      <h3 className="font-bold text-slate-900">
                        Author Question ({selectedCourse.course_code} · {selectedSchemeYear} Scheme)
                      </h3>
                      <p className="text-[11px] text-slate-500">
                        Supports inline LaTeX math (<code>$...$</code>) and display equations (<code>$$...$$</code>).
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <input
                        ref={importRef}
                        type="file"
                        accept=".csv,.json"
                        className="hidden"
                        onChange={(e) => {
                          const f = e.target.files?.[0]
                          if (f) void handleImportFile(f)
                          e.target.value = ''
                        }}
                      />
                      <button
                        type="button"
                        onClick={downloadCsvTemplate}
                        className="inline-flex items-center gap-1 rounded border border-slate-300 bg-white px-2.5 py-1.5 font-semibold text-slate-700 hover:bg-slate-50"
                      >
                        <Download className="h-3.5 w-3.5" /> CSV Template
                      </button>
                      <button
                        type="button"
                        onClick={() => importRef.current?.click()}
                        className="inline-flex items-center gap-1 rounded border border-indigo-300 bg-indigo-50 px-2.5 py-1.5 font-semibold text-indigo-900 hover:bg-indigo-100"
                      >
                        <Upload className="h-3.5 w-3.5" /> Bulk Import CSV / JSON
                      </button>
                    </div>
                  </div>

                  <div className="grid grid-cols-2 sm:grid-cols-6 gap-2.5">
                    <div>
                      <label className="block font-semibold text-slate-600 mb-1">Module</label>
                      <select
                        value={qModule}
                        onChange={(e) => {
                          const m = Number(e.target.value)
                          setQModule(m)
                          setQCo(`CO${Math.min(6, m)}`)
                        }}
                        className="w-full rounded border border-slate-300 bg-white px-2 py-1.5"
                      >
                        {[1, 2, 3, 4, 5, 6, 7, 8].map((m) => (
                          <option key={m} value={m}>Module {m}</option>
                        ))}
                      </select>
                    </div>
                    <div className="col-span-2">
                      <label className="block font-semibold text-slate-600 mb-1">Question Type</label>
                      <select
                        value={qType}
                        onChange={(e) => {
                          const next = e.target.value as QuestionType
                          setQType(next)
                          if (next === 'OMR' || next === 'MCQ') setQMarks('1')
                          else if (qMarks === '1') setQMarks('10')
                        }}
                        className="w-full rounded border border-slate-300 bg-white px-2 py-1.5"
                      >
                        {QTYPE_OPTIONS.map((t) => (
                          <option key={t.value} value={t.value}>{t.label}</option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="block font-semibold text-slate-600 mb-1">Marks</label>
                      <input
                        type="number"
                        min={1}
                        max={100}
                        value={qMarks}
                        onChange={(e) => setQMarks(e.target.value)}
                        className="w-full rounded border border-slate-300 px-2 py-1.5"
                      />
                    </div>
                    <div>
                      <label className="block font-semibold text-slate-600 mb-1">CO &amp; Bloom (RBT)</label>
                      <div className="flex gap-1">
                        <input
                          value={qCo}
                          onChange={(e) => setQCo(e.target.value)}
                          className="w-1/2 rounded border border-slate-300 px-1.5 py-1.5 font-mono uppercase"
                        />
                        <select
                          value={qBloom}
                          onChange={(e) => setQBloom(e.target.value as BloomLevel)}
                          className="w-1/2 rounded border border-slate-300 bg-white px-1 py-1.5"
                        >
                          {BLOOM_OPTIONS.map((b) => (
                            <option key={b} value={b}>{b}</option>
                          ))}
                        </select>
                      </div>
                    </div>
                    <div>
                      <label className="block font-semibold text-slate-600 mb-1">Difficulty</label>
                      <select
                        value={qDiff}
                        onChange={(e) => setQDiff(e.target.value as DifficultyLevel)}
                        className="w-full rounded border border-slate-300 bg-white px-2 py-1.5"
                      >
                        {DIFF_OPTIONS.map((d) => (
                          <option key={d} value={d}>{d}</option>
                        ))}
                      </select>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
                    <div className="space-y-1">
                      <div className="flex items-center justify-between">
                        <label className="font-semibold text-slate-600">Question Text / LaTeX *</label>
                        <label className="inline-flex items-center gap-1 text-[11px] text-slate-500">
                          <input
                            type="checkbox"
                            checked={showLatexPreview}
                            onChange={(e) => setShowLatexPreview(e.target.checked)}
                          />
                          Live Math Preview
                        </label>
                      </div>
                      <textarea
                        rows={3}
                        value={qText}
                        onChange={(e) => setQText(e.target.value)}
                        placeholder="e.g. Solve $\int_0^1 x^2 e^x \, dx$ using Simpson's 1/3rd rule..."
                        className="w-full rounded border border-slate-300 px-2.5 py-2 font-mono text-xs"
                      />
                    </div>
                    <div className="space-y-1">
                      <label className="font-semibold text-slate-600">Scheme of Valuation / Key Points (Optional)</label>
                      <textarea
                        rows={3}
                        value={qAnswerScheme}
                        onChange={(e) => setQAnswerScheme(e.target.value)}
                        placeholder="Step-wise mark split or final numerical answer..."
                        className="w-full rounded border border-slate-300 px-2.5 py-2 text-xs"
                      />
                    </div>
                  </div>

                  {showLatexPreview && qText.trim() && (
                    <div className="rounded-md border border-indigo-200 bg-indigo-50/40 p-2.5">
                      <p className="text-[10px] font-bold uppercase text-indigo-700 mb-1">Rendered Preview</p>
                      <div
                        className="text-xs text-slate-900 leading-relaxed"
                        dangerouslySetInnerHTML={{ __html: renderLatexRichHtml(qText) }}
                      />
                    </div>
                  )}

                  {(qType === 'MCQ' || qType === 'OMR') && (
                    <div className="grid grid-cols-1 sm:grid-cols-5 gap-2 bg-slate-50 p-2.5 rounded-md border border-slate-200">
                      {(['A', 'B', 'C', 'D'] as const).map((ltr, idx) => (
                        <input
                          key={ltr}
                          value={qOpts[idx]}
                          onChange={(e) => {
                            const next: [string, string, string, string] = [...qOpts]
                            next[idx] = e.target.value
                            setQOpts(next)
                          }}
                          placeholder={`Option ${ltr}`}
                          className="rounded border border-slate-300 bg-white px-2 py-1.5"
                        />
                      ))}
                      <select
                        value={qCorrectOpt}
                        onChange={(e) => setQCorrectOpt(e.target.value)}
                        className="rounded border border-emerald-300 bg-emerald-50 px-2 py-1.5 font-bold text-emerald-900"
                      >
                        <option value="A">Key: A</option>
                        <option value="B">Key: B</option>
                        <option value="C">Key: C</option>
                        <option value="D">Key: D</option>
                      </select>
                    </div>
                  )}

                  <div className="flex justify-end">
                    <button
                      type="button"
                      disabled={addQuestionMutation.isPending}
                      onClick={() => addQuestionMutation.mutate()}
                      className="inline-flex items-center gap-1.5 rounded-md bg-indigo-600 px-4 py-1.5 font-semibold text-white hover:bg-indigo-700 disabled:opacity-40"
                    >
                      <Plus className="h-3.5 w-3.5" />
                      {addQuestionMutation.isPending ? 'Saving...' : 'Add to Scheme Question Bank'}
                    </button>
                  </div>
                </div>
              )}

              <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
                <div className="p-3 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-semibold text-slate-800">
                      Question Bank ({filteredQuestions.length} / {questions.length})
                    </span>
                    <select
                      value={modFilter}
                      onChange={(e) => setModFilter(e.target.value)}
                      className="rounded border border-slate-300 bg-white px-2 py-1 text-xs"
                    >
                      <option value="ALL">All Modules</option>
                      {[1, 2, 3, 4, 5, 6, 7, 8].map((m) => (
                        <option key={m} value={String(m)}>Module {m}</option>
                      ))}
                    </select>
                    <select
                      value={statusFilter}
                      onChange={(e) => setStatusFilter(e.target.value)}
                      className="rounded border border-slate-300 bg-white px-2 py-1 text-xs"
                    >
                      <option value="ALL">All Statuses</option>
                      <option value="BOE_APPROVED">BOE Approved</option>
                      <option value="SUBMITTED">Pending Scrutiny</option>
                      <option value="REJECTED">Rejected</option>
                      <option value="RETIRED">Retired</option>
                    </select>
                  </div>

                  {canBoeApprove && pendingCount > 0 && (
                    <button
                      type="button"
                      disabled={bulkApproveSubmittedMutation.isPending}
                      onClick={() => bulkApproveSubmittedMutation.mutate()}
                      className="inline-flex items-center gap-1 rounded-md bg-emerald-600 px-3 py-1.5 font-semibold text-white hover:bg-emerald-700 disabled:opacity-40"
                    >
                      <CheckCircle2 className="h-3.5 w-3.5" />
                      BOE Approve All Pending ({pendingCount})
                    </button>
                  )}
                </div>

                <div className="divide-y divide-slate-100 max-h-[460px] overflow-y-auto">
                  {loadingBank ? (
                    <div className="p-8 text-center text-slate-500">Loading scheme question bank...</div>
                  ) : filteredQuestions.length === 0 ? (
                    <div className="p-8 text-center text-slate-500">
                      No questions found for {selectedCourse.course_code} ({selectedSchemeYear} Scheme). Author above or
                      bulk-import a CSV/JSON bank.
                    </div>
                  ) : (
                    filteredQuestions.map((q) => (
                      <div key={q.id} className="p-3.5 hover:bg-slate-50/70 space-y-2.5">
                        <div className="flex flex-wrap items-start justify-between gap-3">
                          <div className="min-w-0 flex-1 space-y-1.5">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="rounded bg-indigo-100 px-1.5 py-0.5 text-[10px] font-bold text-indigo-900">
                                M{q.module_number}
                              </span>
                              <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-bold text-slate-800">
                                {q.max_marks}M
                              </span>
                              <span className="rounded bg-sky-50 border border-sky-200 px-1.5 py-0.5 text-[10px] font-semibold text-sky-800">
                                {q.co_code} · {q.bloom_level}
                              </span>
                              <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] text-slate-600">
                                {q.question_type}
                              </span>
                              <span className={cn('rounded border px-1.5 py-0.5 text-[10px] font-bold', STATUS_BADGES[q.status])}>
                                {q.status.replace('_', ' ')}
                              </span>
                              {q.usage_count > 0 && (
                                <span className="rounded bg-violet-50 border border-violet-200 px-1.5 py-0.5 text-[10px] font-semibold text-violet-800">
                                  Used {q.usage_count}×
                                </span>
                              )}
                            </div>
                            <div
                              className="text-xs text-slate-900 leading-relaxed"
                              dangerouslySetInnerHTML={{ __html: renderLatexRichHtml(q.question_text) }}
                            />
                            {q.options_json && q.options_json.length > 0 && (
                              <div className="grid grid-cols-2 gap-1 text-[11px] text-slate-600 pl-2">
                                {q.options_json.map((opt, idx) => {
                                  const ltr = String.fromCharCode(65 + idx)
                                  return (
                                    <span key={idx} className={q.correct_option === ltr ? 'font-bold text-emerald-700' : ''}>
                                      ({ltr}) {opt}
                                    </span>
                                  )
                                })}
                              </div>
                            )}
                            {q.boe_remarks && (
                              <p
                                className={cn(
                                  'text-[11px] rounded px-2.5 py-1.5 border',
                                  q.status === 'REJECTED'
                                    ? 'bg-rose-50 border-rose-200 text-rose-800'
                                    : 'bg-amber-50 border-amber-200 text-amber-900'
                                )}
                              >
                                <strong>
                                  {q.status === 'REJECTED'
                                    ? 'BOE Rejection Remarks:'
                                    : 'Previous BOE Note (Revised by Faculty):'}
                                </strong>{' '}
                                {q.boe_remarks}
                              </p>
                            )}
                          </div>

                          {canBoeApprove && (
                            <div className="flex items-center gap-1 shrink-0">
                              {q.status !== 'BOE_APPROVED' && (
                                <button
                                  type="button"
                                  disabled={updateStatusMutation.isPending}
                                  onClick={() => updateStatusMutation.mutate({ id: q.id, status: 'BOE_APPROVED' })}
                                  className="rounded border border-emerald-300 bg-emerald-50 px-2 py-1 text-[11px] font-semibold text-emerald-800 hover:bg-emerald-100 disabled:opacity-40"
                                >
                                  Approve
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={() => {
                                  if (rejectingId === q.id) {
                                    setRejectingId(null)
                                    setRejectionRemarks('')
                                  } else {
                                    setRejectingId(q.id)
                                    setRejectionRemarks(q.boe_remarks ?? '')
                                  }
                                }}
                                className={cn(
                                  'inline-flex items-center gap-1 rounded border px-2 py-1 text-[11px] font-semibold transition',
                                  rejectingId === q.id
                                    ? 'border-rose-400 bg-rose-100 text-rose-900'
                                    : 'border-rose-200 bg-white text-rose-700 hover:bg-rose-50'
                                )}
                                title="Return to faculty with BOE scrutiny remarks"
                              >
                                <XCircle className="h-3.5 w-3.5" />
                                {q.status === 'REJECTED' ? 'Edit Remarks' : 'Reject'}
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  if (window.confirm('Delete this question from the bank?')) {
                                    deleteQuestionMutation.mutate(q.id)
                                  }
                                }}
                                className="p-1 rounded text-slate-400 hover:text-red-600"
                                title="Delete"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            </div>
                          )}
                        </div>

                        {canBoeApprove && rejectingId === q.id && (
                          <div className="rounded-lg border border-rose-200 bg-rose-50/70 p-3 space-y-2">
                            <p className="text-[11px] font-bold text-rose-950">
                              BOE Scrutiny Feedback — flows straight into the Faculty Revision Banner
                            </p>
                            <div className="flex flex-wrap gap-1.5">
                              {BOE_REJECTION_PRESETS.map((preset) => (
                                <button
                                  key={preset}
                                  type="button"
                                  onClick={() =>
                                    setRejectionRemarks((prev) =>
                                      prev.trim() ? (prev.includes(preset) ? prev : `${prev.trim()}; ${preset}`) : preset
                                    )
                                  }
                                  className="rounded-full border border-rose-200 bg-white px-2.5 py-0.5 text-[10px] font-semibold text-rose-800 hover:bg-rose-100"
                                >
                                  + {preset}
                                </button>
                              ))}
                            </div>
                            <textarea
                              rows={2}
                              value={rejectionRemarks}
                              onChange={(e) => setRejectionRemarks(e.target.value)}
                              placeholder="Enter specific revision instructions for the faculty author (e.g., adjust sub-part marks to 6M+4M, correct LaTeX formula)..."
                              className="w-full rounded border border-rose-300 bg-white px-2.5 py-1.5 text-xs text-slate-900"
                            />
                            <div className="flex flex-wrap items-center justify-end gap-2">
                              <button
                                type="button"
                                onClick={() => {
                                  setRejectingId(null)
                                  setRejectionRemarks('')
                                }}
                                className="rounded border border-slate-300 bg-white px-3 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-50"
                              >
                                Cancel
                              </button>
                              <button
                                type="button"
                                disabled={updateStatusMutation.isPending}
                                onClick={() =>
                                  updateStatusMutation.mutate({
                                    id: q.id,
                                    status: 'REJECTED',
                                    remarks: rejectionRemarks,
                                  })
                                }
                                className="inline-flex items-center gap-1 rounded bg-rose-600 px-3 py-1 text-[11px] font-bold text-white hover:bg-rose-700 disabled:opacity-40"
                              >
                                <XCircle className="h-3.5 w-3.5" />
                                {updateStatusMutation.isPending ? 'Saving...' : 'Confirm Reject & Send Feedback'}
                              </button>
                            </div>
                          </div>
                        )}
                      </div>
                    ))
                  )}
                </div>
              </div>
            </div>
          )}

          {subTab === 'BLUEPRINTS' && (
            <div className="space-y-4">
              {canBoeApprove && (
                <div className="rounded-xl border border-slate-200 bg-white p-4 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-2">
                    <h3 className="font-bold text-slate-900">
                      Configure Exam Blueprint ({selectedCourse.course_code} · {selectedSchemeYear} Scheme)
                    </h3>
                    <button
                      type="button"
                      disabled={saveBlueprintMutation.isPending}
                      onClick={() => saveBlueprintMutation.mutate()}
                      className="inline-flex items-center gap-1.5 rounded-md bg-indigo-600 px-4 py-1.5 font-semibold text-white hover:bg-indigo-700 disabled:opacity-40"
                    >
                      <Plus className="h-3.5 w-3.5" />
                      {saveBlueprintMutation.isPending ? 'Saving...' : 'Save Blueprint'}
                    </button>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-12 gap-2.5">
                    <div className="md:col-span-5">
                      <label className="block font-semibold text-slate-600 mb-1">Load Standard Preset</label>
                      <select
                        value={presetKey}
                        onChange={(e) => applyPreset(e.target.value)}
                        className="w-full rounded border border-slate-300 bg-white px-2 py-1.5"
                      >
                        {BLUEPRINT_PRESETS.map((p) => (
                          <option key={p.key} value={p.key}>{p.label}</option>
                        ))}
                      </select>
                    </div>
                    <div className="md:col-span-3">
                      <label className="block font-semibold text-slate-600 mb-1">Blueprint Name</label>
                      <input
                        value={bpName}
                        onChange={(e) => setBpName(e.target.value)}
                        className="w-full rounded border border-slate-300 px-2 py-1.5"
                      />
                    </div>
                    <div className="md:col-span-1">
                      <label className="block font-semibold text-slate-600 mb-1">Format</label>
                      <select
                        value={bpFormat}
                        onChange={(e) => setBpFormat(e.target.value as PaperFormat)}
                        className="w-full rounded border border-slate-300 bg-white px-1.5 py-1.5"
                      >
                        <option value="STANDARD">STD</option>
                        <option value="MBA">MBA</option>
                        <option value="OMR">OMR</option>
                      </select>
                    </div>
                    <div className="md:col-span-1">
                      <label className="block font-semibold text-slate-600 mb-1">Marks</label>
                      <input
                        type="number"
                        value={bpTotalMarks}
                        onChange={(e) => setBpTotalMarks(e.target.value)}
                        className="w-full rounded border border-slate-300 px-2 py-1.5"
                      />
                    </div>
                    <div className="md:col-span-1">
                      <label className="block font-semibold text-slate-600 mb-1">Mins</label>
                      <input
                        type="number"
                        value={bpDuration}
                        onChange={(e) => setBpDuration(e.target.value)}
                        className="w-full rounded border border-slate-300 px-2 py-1.5"
                      />
                    </div>
                    <div className="md:col-span-1">
                      <label className="block font-semibold text-slate-600 mb-1">No-Rep</label>
                      <input
                        type="number"
                        min={0}
                        max={10}
                        value={bpAntiRepeat}
                        onChange={(e) => setBpAntiRepeat(e.target.value)}
                        title="Anti-repeat lookback cycles"
                        className="w-full rounded border border-slate-300 px-2 py-1.5"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="block font-semibold text-slate-600 mb-1">Exam Instructions Header</label>
                    <input
                      value={bpInstructions}
                      onChange={(e) => setBpInstructions(e.target.value)}
                      className="w-full rounded border border-slate-300 px-2.5 py-1.5"
                    />
                  </div>

                  <div className="overflow-x-auto rounded-lg border border-slate-200">
                    <table className="w-full text-left text-xs">
                      <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                        <tr>
                          <th className="px-3 py-2">Slot / Section</th>
                          <th className="px-3 py-2">Module</th>
                          <th className="px-3 py-2">Marks Target</th>
                          <th className="px-3 py-2">Internal OR Pair</th>
                          <th className="px-3 py-2">Bank Readiness (BOE Approved)</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {bpSlots.map((slot, idx) => {
                          const avail = approvedCountByModule.get(slot.module_number) ?? { count: 0, marks: 0 }
                          const needed = slot.has_or_pair && bpFormat !== 'OMR' ? slot.marks_target * 2 : slot.marks_target
                          const ready = avail.marks >= needed
                          return (
                            <tr key={idx}>
                              <td className="px-3 py-1.5">
                                <input
                                  value={slot.section_label}
                                  onChange={(e) =>
                                    setBpSlots((prev) =>
                                      prev.map((s, i) => (i === idx ? { ...s, section_label: e.target.value } : s))
                                    )
                                  }
                                  className="rounded border border-slate-300 px-2 py-1 w-44"
                                />
                              </td>
                              <td className="px-3 py-1.5">
                                <input
                                  type="number"
                                  min={1}
                                  max={12}
                                  value={slot.module_number}
                                  onChange={(e) =>
                                    setBpSlots((prev) =>
                                      prev.map((s, i) => (i === idx ? { ...s, module_number: Number(e.target.value) || 1 } : s))
                                    )
                                  }
                                  className="rounded border border-slate-300 px-2 py-1 w-16"
                                />
                              </td>
                              <td className="px-3 py-1.5">
                                <input
                                  type="number"
                                  min={1}
                                  max={100}
                                  value={slot.marks_target}
                                  onChange={(e) =>
                                    setBpSlots((prev) =>
                                      prev.map((s, i) => (i === idx ? { ...s, marks_target: Number(e.target.value) || 10 } : s))
                                    )
                                  }
                                  className="rounded border border-slate-300 px-2 py-1 w-20"
                                />
                              </td>
                              <td className="px-3 py-1.5">
                                <label className="inline-flex items-center gap-1.5">
                                  <input
                                    type="checkbox"
                                    disabled={bpFormat === 'OMR'}
                                    checked={slot.has_or_pair && bpFormat !== 'OMR'}
                                    onChange={(e) =>
                                      setBpSlots((prev) =>
                                        prev.map((s, i) => (i === idx ? { ...s, has_or_pair: e.target.checked } : s))
                                      )
                                    }
                                  />
                                  {slot.has_or_pair && bpFormat !== 'OMR' ? 'Yes (2× Marks)' : 'Single'}
                                </label>
                              </td>
                              <td className="px-3 py-1.5">
                                <span
                                  className={cn(
                                    'rounded px-2 py-0.5 text-[10px] font-bold',
                                    ready ? 'bg-emerald-100 text-emerald-800' : 'bg-amber-100 text-amber-900'
                                  )}
                                >
                                  {avail.count} Qs ({avail.marks}M / {needed}M needed)
                                </span>
                              </td>
                            </tr>
                          )
                        })}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}

              <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
                <div className="px-4 py-2.5 bg-slate-50 border-b border-slate-200 font-semibold text-slate-800">
                  Saved Blueprints for {selectedCourse.course_code} ({selectedSchemeYear} Scheme) · {blueprints.length}
                </div>
                {blueprints.length === 0 ? (
                  <p className="p-6 text-center text-slate-500">
                    No saved blueprint yet. Use the preset configurator above and click Save Blueprint.
                  </p>
                ) : (
                  <ul className="divide-y divide-slate-100">
                    {blueprints.map((bp) => (
                      <li key={bp.id} className="px-4 py-3 flex items-center justify-between gap-2">
                        <div>
                          <p className="font-semibold text-slate-900">{bp.blueprint_name}</p>
                          <p className="text-[11px] text-slate-500">
                            {bp.paper_format} · {bp.total_marks}M · {bp.duration_minutes} mins · {bp.slots_json.length} slots · Anti-repeat: {bp.anti_repeat_cycles} cycles
                          </p>
                        </div>
                        {canBoeApprove && (
                          <button
                            type="button"
                            onClick={() => deleteBlueprintMutation.mutate(bp.id)}
                            className="p-1 text-slate-400 hover:text-red-600"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </div>
          )}

          {subTab === 'JIT' && canGenerateJit && (
            <div className="space-y-4">
              <div className="rounded-xl border border-emerald-200 bg-emerald-50/40 p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-emerald-200/70 pb-2">
                  <div>
                    <h3 className="font-bold text-emerald-950 flex items-center gap-1.5">
                      <Lock className="h-4 w-4 text-emerald-700" />
                      COE-Only Blueprint JIT QP Assembler ({selectedCourse.course_code} · {selectedSchemeYear} Scheme)
                    </h3>
                    <p className="text-[11px] text-emerald-900">
                      Pulls strictly from <strong>BOE_APPROVED</strong> questions matching <strong>{selectedSchemeYear} Scheme</strong>,
                      prioritizing unused questions and eliminating overlap across SET_A / SET_B / SET_C.
                    </p>
                  </div>
                  <button
                    type="button"
                    disabled={approvedCount === 0}
                    onClick={handleGenerateJitPreview}
                    className="inline-flex items-center gap-1.5 rounded-md bg-emerald-700 px-4 py-2 font-bold text-white hover:bg-emerald-800 disabled:opacity-40"
                  >
                    <Shuffle className="h-4 w-4" /> Assemble Randomized {targetSetLabel}
                  </button>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-12 gap-3">
                  <div className="md:col-span-5">
                    <label className="block font-semibold text-slate-700 mb-1">Active Blueprint</label>
                    <select
                      value={activeBlueprint?.id ?? ''}
                      onChange={(e) => setSelectedBlueprintId(e.target.value)}
                      className="w-full rounded border border-slate-300 bg-white px-2.5 py-1.5"
                    >
                      {blueprints.length === 0 ? (
                        <option value="">Default In-Memory Preset ({bpFormat} · {bpTotalMarks}M)</option>
                      ) : (
                        blueprints.map((bp) => (
                          <option key={bp.id} value={bp.id}>
                            {bp.blueprint_name} ({bp.paper_format} · {bp.total_marks}M)
                          </option>
                        ))
                      )}
                    </select>
                  </div>
                  <div className="md:col-span-3">
                    <label className="block font-semibold text-slate-700 mb-1">Target Paper Set</label>
                    <select
                      value={targetSetLabel}
                      onChange={(e) => setTargetSetLabel(e.target.value as SetLabel)}
                      className="w-full rounded border border-slate-300 bg-white px-2.5 py-1.5 font-mono font-bold"
                    >
                      <option value="SET_A">SET_A</option>
                      <option value="SET_B">SET_B</option>
                      <option value="SET_C">SET_C</option>
                      <option value="SET_D">SET_D</option>
                    </select>
                  </div>
                  <div className="md:col-span-4 flex items-end">
                    <label className="inline-flex items-center gap-2 rounded border border-emerald-200 bg-white px-3 py-1.5 w-full">
                      <input
                        type="checkbox"
                        checked={avoidOtherSets}
                        onChange={(e) => setAvoidOtherSets(e.target.checked)}
                      />
                      <span>Zero overlap with saved sibling sets ({savedAssemblies.length})</span>
                    </label>
                  </div>
                </div>
              </div>

              {livePreview && (
                <div className="rounded-xl border border-indigo-200 bg-white p-4 space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 pb-3">
                    <div>
                      <h4 className="text-sm font-bold text-slate-900">
                        {livePreview.course_code} · {livePreview.set_label} ({livePreview.seed_hash})
                      </h4>
                      <p className="text-[11px] text-slate-500">
                        Marks: <strong>{livePreview.audit.assembled_main_marks}/{livePreview.audit.target_marks}M</strong> ·
                        Picked: <strong>{livePreview.audit.total_questions_picked}</strong> Qs ·
                        Reused: <strong>{livePreview.audit.reused_questions_count}</strong> ·
                        Shortfalls: <strong>{livePreview.audit.shortfall_count}</strong>
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() => void handlePrintPaper(livePreview, false)}
                        className="inline-flex items-center gap-1 rounded border border-slate-300 bg-white px-3 py-1.5 font-semibold text-slate-700 hover:bg-slate-50"
                      >
                        <Printer className="h-3.5 w-3.5" /> Print QP PDF
                      </button>
                      <button
                        type="button"
                        onClick={() => void handlePrintA3Booklet(livePreview, 'ALL')}
                        className="inline-flex items-center gap-1 rounded border border-violet-300 bg-violet-50 px-3 py-1.5 font-semibold text-violet-900 hover:bg-violet-100"
                        title="A3 Landscape 4-Page Booklet (Sheet 1: P4|P1, Sheet 2: P2|P3)"
                      >
                        <BookOpenCheck className="h-3.5 w-3.5" />
                        {livePreview.paper_format === 'OMR' ? 'A3 Booklets (A–D)' : 'Print A3 4-Pg Booklet'}
                      </button>
                      <button
                        type="button"
                        onClick={() => void handlePrintPaper(livePreview, true)}
                        className="inline-flex items-center gap-1 rounded border border-emerald-300 bg-emerald-50 px-3 py-1.5 font-semibold text-emerald-800 hover:bg-emerald-100"
                      >
                        <Printer className="h-3.5 w-3.5" /> Print Valuation Key
                      </button>
                      <button
                        type="button"
                        onClick={() => handleExportJson(livePreview)}
                        className="inline-flex items-center gap-1 rounded border border-indigo-300 bg-indigo-50 px-3 py-1.5 font-semibold text-indigo-800 hover:bg-indigo-100"
                      >
                        <FileJson className="h-3.5 w-3.5" /> Export JSON
                      </button>
                      <button
                        type="button"
                        disabled={saveAssemblyMutation.isPending}
                        onClick={() => saveAssemblyMutation.mutate()}
                        className="inline-flex items-center gap-1 rounded bg-indigo-600 px-3.5 py-1.5 font-bold text-white hover:bg-indigo-700 disabled:opacity-40"
                      >
                        {saveAssemblyMutation.isPending ? 'Saving...' : 'Save to COE Vault'}
                      </button>
                    </div>
                  </div>

                  {livePreview.audit.shortfalls.length > 0 && (
                    <div className="rounded-md border border-amber-200 bg-amber-50 p-3 text-amber-900 space-y-1">
                      <p className="font-bold">Blueprint Shortfall Alerts:</p>
                      <ul className="list-disc pl-4 space-y-0.5">
                        {livePreview.audit.shortfalls.map((s, i) => (
                          <li key={i}>{s}</li>
                        ))}
                      </ul>
                    </div>
                  )}

                  {liveOmrPack && (
                    <div className="rounded-lg border border-violet-200 bg-violet-50/60 p-3.5 space-y-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <p className="font-bold text-violet-950 flex items-center gap-1.5">
                            <Shuffle className="h-3.5 w-3.5 text-violet-700" />
                            OMR A/B/C/D Version Shuffling &amp; Per-Version Answer Keys ({liveOmrPack.versions.A.total_questions} Qs)
                          </p>
                          <p className="text-[11px] text-violet-800">
                            Version A = master sequence; Versions B, C, D deterministically permute questions
                            {shuffleOmrOptions ? ' + options with auto-remapped keys.' : ' (options preserved).'}
                          </p>
                        </div>
                        <label className="inline-flex items-center gap-1.5 rounded border border-violet-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-violet-900">
                          <input
                            type="checkbox"
                            checked={shuffleOmrOptions}
                            onChange={(e) => setShuffleOmrOptions(e.target.checked)}
                          />
                          Shuffle Options &amp; Remap Keys
                        </label>
                      </div>

                      <div className="flex flex-wrap items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => void handlePrintA3Booklet(livePreview, 'ALL')}
                          className="inline-flex items-center gap-1 rounded bg-violet-700 px-3 py-1.5 font-bold text-white hover:bg-violet-800"
                        >
                          <BookOpenCheck className="h-3.5 w-3.5" /> Print All 4 Booklets (A–D · 8 A3 Sheets)
                        </button>
                        {OMR_VERSION_CODES.map((code) => (
                          <button
                            key={code}
                            type="button"
                            onClick={() => void handlePrintA3Booklet(livePreview, code)}
                            className="inline-flex items-center gap-1 rounded border border-violet-300 bg-white px-2.5 py-1.5 font-semibold text-violet-900 hover:bg-violet-100"
                          >
                            <Printer className="h-3 w-3" /> Ver {code} A3
                          </button>
                        ))}
                        <button
                          type="button"
                          onClick={() => void handlePrintOmrMasterKey(livePreview)}
                          className="inline-flex items-center gap-1 rounded border border-emerald-300 bg-emerald-50 px-2.5 py-1.5 font-semibold text-emerald-900 hover:bg-emerald-100"
                        >
                          <Printer className="h-3 w-3" /> A–D Master Key PDF
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDownloadOmrKeysCsv(livePreview)}
                          className="inline-flex items-center gap-1 rounded border border-slate-300 bg-white px-2.5 py-1.5 font-semibold text-slate-800 hover:bg-slate-50"
                        >
                          <Download className="h-3 w-3" /> Keys CSV
                        </button>
                        <button
                          type="button"
                          onClick={() => handleExportOmrPackJson(livePreview)}
                          className="inline-flex items-center gap-1 rounded border border-indigo-200 bg-indigo-50 px-2.5 py-1.5 font-semibold text-indigo-900 hover:bg-indigo-100"
                        >
                          <FileJson className="h-3 w-3" /> A–D Pack JSON
                        </button>
                        <div className="inline-flex items-center gap-1 rounded border border-emerald-300 bg-emerald-50/80 p-0.5">
                          <select
                            value={omrPublishScope}
                            onChange={(e) => setOmrPublishScope(e.target.value as OmrAssessmentScope)}
                            className="rounded bg-white border border-emerald-200 px-1.5 py-1 text-[11px] font-bold text-emerald-900"
                          >
                            <option value="SEE">SEE</option>
                            <option value="IA1">IA-1</option>
                            <option value="IA2">IA-2</option>
                            <option value="IA3">IA-3</option>
                          </select>
                          <button
                            type="button"
                            disabled={publishOmrKeyMutation.isPending}
                            onClick={() =>
                              publishOmrKeyMutation.mutate({
                                payload: livePreview,
                                scope: omrPublishScope,
                              })
                            }
                            className="inline-flex items-center gap-1 rounded bg-emerald-700 px-2.5 py-1 text-[11px] font-bold text-white hover:bg-emerald-800 disabled:opacity-40"
                          >
                            <Send className="h-3 w-3" />
                            {publishedSeedSet.has(`${livePreview.seed_hash}::${omrPublishScope}`)
                              ? `Re-Publish ${omrPublishScope} Keys`
                              : `Publish ${omrPublishScope} Keys to Evaluator`}
                          </button>
                        </div>
                      </div>

                      {liveOmrPack.versions.A.total_questions > 0 && (
                        <div className="overflow-x-auto rounded border border-violet-200 bg-white">
                          <table className="w-full text-center text-[11px]">
                            <thead className="bg-violet-50 border-b border-violet-200 text-violet-950">
                              <tr>
                                <th className="px-2 py-1 text-left">Ver / Q#</th>
                                {Array.from(
                                  { length: Math.min(10, liveOmrPack.versions.A.total_questions) },
                                  (_, i) => (
                                    <th key={i} className="px-1.5 py-1 font-mono">Q{i + 1}</th>
                                  )
                                )}
                                {liveOmrPack.versions.A.total_questions > 10 && (
                                  <th className="px-2 py-1 text-slate-400">...</th>
                                )}
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-100 font-mono font-bold">
                              {OMR_VERSION_CODES.map((code) => (
                                <tr key={code}>
                                  <td className="px-2 py-1 text-left text-violet-900">Ver {code}</td>
                                  {Array.from(
                                    { length: Math.min(10, liveOmrPack.versions.A.total_questions) },
                                    (_, i) => (
                                      <td key={i} className="px-1.5 py-1 text-emerald-700">
                                        {liveOmrPack.versions[code].answer_key[i + 1] ?? '-'}
                                      </td>
                                    )
                                  )}
                                  {liveOmrPack.versions.A.total_questions > 10 && (
                                    <td className="px-2 py-1 text-slate-400">+{liveOmrPack.versions.A.total_questions - 10}</td>
                                  )}
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      )}
                    </div>
                  )}

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 text-[11px]">
                    <div className="rounded border border-slate-200 bg-slate-50 p-2.5">
                      <p className="font-bold text-slate-700 mb-1">Module Marks Split</p>
                      <div className="flex flex-wrap gap-1">
                        {Object.entries(livePreview.audit.by_module).map(([k, v]) => (
                          <span key={k} className="rounded bg-white border border-slate-200 px-1.5 py-0.5 font-mono">
                            {k}: {v}M
                          </span>
                        ))}
                      </div>
                    </div>
                    <div className="rounded border border-slate-200 bg-slate-50 p-2.5">
                      <p className="font-bold text-slate-700 mb-1">Course Outcomes (CO)</p>
                      <div className="flex flex-wrap gap-1">
                        {Object.entries(livePreview.audit.by_co).map(([k, v]) => (
                          <span key={k} className="rounded bg-sky-50 border border-sky-200 px-1.5 py-0.5 font-mono text-sky-900">
                            {k}: {v}M
                          </span>
                        ))}
                      </div>
                    </div>
                    <div className="rounded border border-slate-200 bg-slate-50 p-2.5">
                      <p className="font-bold text-slate-700 mb-1">Bloom&apos;s Taxonomy (RBT)</p>
                      <div className="flex flex-wrap gap-1">
                        {Object.entries(livePreview.audit.by_bloom).map(([k, v]) => (
                          <span key={k} className="rounded bg-indigo-50 border border-indigo-200 px-1.5 py-0.5 font-mono text-indigo-900">
                            {k}: {v}M
                          </span>
                        ))}
                      </div>
                    </div>
                  </div>

                  <div
                    className="rounded-lg border border-slate-200 bg-white p-4 overflow-x-auto"
                    dangerouslySetInnerHTML={{
                      __html: buildJitPrintableBodyHtml({
                        payload: livePreview,
                        academicYear,
                        term,
                        cycleCode: cycle?.code ?? null,
                        includeAnswerKey: false,
                      }),
                    }}
                  />
                </div>
              )}

              <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
                <div className="px-4 py-2.5 bg-slate-50 border-b border-slate-200 font-semibold text-slate-800">
                  Saved COE JIT Sets ({academicYear} · {term}) — {savedAssemblies.length}
                </div>
                {savedAssemblies.length === 0 ? (
                  <p className="p-6 text-center text-slate-500">
                    No JIT sets saved for {selectedCourse.course_code} in AY {academicYear} ({term}) yet.
                  </p>
                ) : (
                  <div className="divide-y divide-slate-100">
                    {savedAssemblies.map((asm) => (
                      <div key={asm.id} className="px-4 py-3 flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <div className="flex items-center gap-2">
                            <span className="font-mono font-bold text-indigo-950">{asm.set_label}</span>
                            <span className="font-mono text-[11px] text-slate-500">{asm.seed_hash}</span>
                            <span
                              className={cn(
                                'rounded-full px-2 py-0.5 text-[10px] font-bold',
                                asm.status === 'LOCKED'
                                  ? 'bg-emerald-100 text-emerald-800'
                                  : 'bg-amber-100 text-amber-800'
                              )}
                            >
                              {asm.status}
                            </span>
                          </div>
                          <p className="text-[11px] text-slate-500 mt-0.5">
                            {asm.paper_format} · {asm.total_marks}M · {asm.selected_question_ids.length} questions ·{' '}
                            {new Date(asm.created_at).toLocaleString()}
                          </p>
                        </div>
                        <div className="flex flex-wrap items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => void handlePrintPaper(asm.assembled_payload_json, false)}
                            className="inline-flex items-center gap-1 rounded border border-slate-300 bg-white px-2.5 py-1 font-semibold text-slate-700 hover:bg-slate-50"
                          >
                            <Printer className="h-3 w-3" /> QP PDF
                          </button>
                          <button
                            type="button"
                            onClick={() => void handlePrintA3Booklet(asm.assembled_payload_json, 'ALL')}
                            className="inline-flex items-center gap-1 rounded border border-violet-300 bg-violet-50 px-2.5 py-1 font-semibold text-violet-900 hover:bg-violet-100"
                            title="A3 4-Page Booklet Print (Sheet 1: P4|P1, Sheet 2: P2|P3)"
                          >
                            <BookOpenCheck className="h-3 w-3" />
                            {asm.paper_format === 'OMR' ? 'A3 (A–D)' : 'A3 Booklet'}
                          </button>
                          {asm.paper_format === 'OMR' && (
                            <>
                              <button
                                type="button"
                                onClick={() => void handlePrintOmrMasterKey(asm.assembled_payload_json)}
                                className="inline-flex items-center gap-1 rounded border border-emerald-300 bg-emerald-50 px-2.5 py-1 font-semibold text-emerald-900 hover:bg-emerald-100"
                              >
                                <Printer className="h-3 w-3" /> A–D Keys PDF
                              </button>
                              <button
                                type="button"
                                onClick={() => handleDownloadOmrKeysCsv(asm.assembled_payload_json)}
                                className="inline-flex items-center gap-1 rounded border border-slate-300 bg-white px-2.5 py-1 font-semibold text-slate-700 hover:bg-slate-50"
                              >
                                <Download className="h-3 w-3" /> Keys CSV
                              </button>
                              <button
                                type="button"
                                disabled={publishOmrKeyMutation.isPending}
                                onClick={() =>
                                  publishOmrKeyMutation.mutate({
                                    payload: asm.assembled_payload_json,
                                    sourceAssemblyId: asm.id,
                                    scope: omrPublishScope,
                                  })
                                }
                                className="inline-flex items-center gap-1 rounded bg-emerald-700 px-2.5 py-1 font-bold text-white hover:bg-emerald-800 disabled:opacity-40"
                              >
                                <Send className="h-3 w-3" />
                                {publishedSeedSet.has(`${asm.seed_hash}::${omrPublishScope}`)
                                  ? `Published (${omrPublishScope})`
                                  : `Publish ${omrPublishScope} Keys`}
                              </button>
                            </>
                          )}
                          <button
                            type="button"
                            onClick={() => void handlePrintPaper(asm.assembled_payload_json, true)}
                            className="inline-flex items-center gap-1 rounded border border-emerald-300 bg-emerald-50 px-2.5 py-1 font-semibold text-emerald-800 hover:bg-emerald-100"
                          >
                            <Printer className="h-3 w-3" /> Key PDF
                          </button>
                          <button
                            type="button"
                            onClick={() => handleExportJson(asm.assembled_payload_json)}
                            className="inline-flex items-center gap-1 rounded border border-indigo-200 bg-indigo-50 px-2.5 py-1 font-semibold text-indigo-800 hover:bg-indigo-100"
                          >
                            <FileJson className="h-3 w-3" /> JSON
                          </button>
                          {asm.status === 'DRAFT' && (
                            <button
                              type="button"
                              disabled={lockAssemblyMutation.isPending}
                              onClick={() => {
                                if (
                                  window.confirm(
                                    `Lock ${asm.set_label} (${asm.seed_hash})? This freezes the set and increments anti-repeat usage counters on all ${asm.selected_question_ids.length} questions.`
                                  )
                                ) {
                                  lockAssemblyMutation.mutate(asm.id)
                                }
                              }}
                              className="inline-flex items-center gap-1 rounded bg-emerald-700 px-2.5 py-1 font-bold text-white hover:bg-emerald-800"
                            >
                              <Lock className="h-3 w-3" /> Lock &amp; Mark Used
                            </button>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}
        </>
      )}
    </div>
  )
}
