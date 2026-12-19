import { useEffect, useMemo, useRef, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import Papa from 'papaparse'
import {
  AlertTriangle,
  BookOpenCheck,
  CheckCircle2,
  ChevronLeft,
  Download,
  Edit3,
  Layers,
  Plus,
  Save,
  Send,
  Trash2,
  Upload,
} from 'lucide-react'
import { supabase } from '@/services/supabase'
import { useAppStore } from '@/app/useAppStore'
import { useAcademicSchemeMatrix, useCourseSchemeMappings } from '@/services/schemeContext'
import type {
  FacultyProfileSummary,
  FacultySectionAllocationItem,
  FacultySyllabusItem,
} from '@/types/facultyPortal'
import {
  normalizeImportRow,
  renderLatexRichHtml,
  type BloomLevel,
  type DifficultyLevel,
  type QuestionBankItem,
  type QuestionStatus,
  type QuestionType,
} from '@/modules/qp-vault/jitQpEngine'
import {
  canFacultyEditQuestion,
  dedupeFacultyCourses,
  resolveFacultyCourseSchemeYear,
  summarizeFacultyContributions,
} from './facultyQbankHelpers'
import { cn } from '@/utils/cn'

interface Props {
  institutionId: string
  academicYear: string
  term: 'ODD' | 'EVEN'
  faculty: FacultyProfileSummary
  allocations: FacultySectionAllocationItem[]
  syllabi: FacultySyllabusItem[]
  isPreviewMode?: boolean
  onBack: () => void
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

const STATUS_BADGE: Record<QuestionStatus, { label: string; cls: string }> = {
  DRAFT: { label: 'Draft', cls: 'bg-slate-100 text-slate-700 border-slate-200' },
  SUBMITTED: { label: 'Pending BOE Scrutiny', cls: 'bg-amber-50 text-amber-800 border-amber-200' },
  BOE_APPROVED: { label: 'BOE Approved (Locked)', cls: 'bg-emerald-50 text-emerald-800 border-emerald-200' },
  REJECTED: { label: 'Needs Revision', cls: 'bg-rose-50 text-rose-700 border-rose-200' },
  RETIRED: { label: 'Retired', cls: 'bg-slate-200 text-slate-500 border-slate-300' },
}

export function FacultyQuestionBankPanel({
  institutionId,
  academicYear,
  term,
  faculty,
  allocations,
  syllabi,
  isPreviewMode = false,
  onBack,
}: Props) {
  const queryClient = useQueryClient()
  const { session } = useAppStore()
  const userId = session?.user.id ?? null
  const importRef = useRef<HTMLInputElement | null>(null)

  const { data: schemeMatrixData } = useAcademicSchemeMatrix(institutionId, academicYear, term)
  const { data: courseSchemeMappings } = useCourseSchemeMappings(institutionId)

  const myCourses = useMemo(() => dedupeFacultyCourses(allocations), [allocations])
  const [selectedCourseId, setSelectedCourseId] = useState<string>(() => myCourses[0]?.course_id ?? '')

  useEffect(() => {
    if (myCourses.length > 0 && !myCourses.some((c) => c.course_id === selectedCourseId)) {
      setSelectedCourseId(myCourses[0].course_id)
    }
  }, [myCourses, selectedCourseId])

  const selectedCourse = useMemo(
    () => myCourses.find((c) => c.course_id === selectedCourseId) ?? null,
    [myCourses, selectedCourseId]
  )

  const resolvedSchemeYear = useMemo(() => {
    if (!selectedCourse) return 25
    return resolveFacultyCourseSchemeYear({
      courseId: selectedCourse.course_id,
      semesterNumber: selectedCourse.semester_number,
      courseSchemeMappings,
      schemeMatrix: schemeMatrixData?.rows,
    })
  }, [selectedCourse, courseSchemeMappings, schemeMatrixData?.rows])

  const [schemeYear, setSchemeYear] = useState<number>(resolvedSchemeYear)
  useEffect(() => {
    setSchemeYear(resolvedSchemeYear)
  }, [resolvedSchemeYear])

  const distinctSchemes = useMemo(() => {
    const s = new Set<number>([26, 25, 24, 22, resolvedSchemeYear])
    for (const r of schemeMatrixData?.rows ?? []) if (r.scheme_year) s.add(Number(r.scheme_year))
    return Array.from(s).sort((a, b) => b - a)
  }, [schemeMatrixData?.rows, resolvedSchemeYear])

  const matchedSyllabus = useMemo(() => {
    if (!selectedCourse) return null
    return syllabi.find((s) => s.course_id === selectedCourse.course_id) ?? null
  }, [syllabi, selectedCourse])

  const [editingId, setEditingId] = useState<string | null>(null)
  const [editingRemarks, setEditingRemarks] = useState<string | null>(null)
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
  const [importAsDraft, setImportAsDraft] = useState(false)

  const [modFilter, setModFilter] = useState('ALL')
  const [statusFilter, setStatusFilter] = useState('ALL')
  const [notice, setNotice] = useState<string | null>(null)
  const [errorMsg, setErrorMsg] = useState<string | null>(null)

  const resetForm = () => {
    setEditingId(null)
    setEditingRemarks(null)
    setQText('')
    setQAnswerScheme('')
    setQOpts(['', '', '', ''])
  }

  const { data: myQuestions = [], isLoading: loadingMine } = useQuery<QuestionBankItem[]>({
    queryKey: ['faculty_my_qbank', institutionId, selectedCourseId, schemeYear, userId],
    enabled: Boolean(institutionId && selectedCourseId && userId),
    queryFn: async () => {
      const { data, error } = await supabase
        .from('qp_question_bank')
        .select('*')
        .eq('institution_id', institutionId)
        .eq('course_id', selectedCourseId)
        .eq('scheme_year', schemeYear)
        .eq('created_by', userId!)
        .order('module_number', { ascending: true })
        .order('created_at', { ascending: false })
      if (error) throw error
      return (data ?? []) as QuestionBankItem[]
    },
  })

  const stats = useMemo(() => summarizeFacultyContributions(myQuestions), [myQuestions])
  const firstRejectedQuestion = useMemo(() => myQuestions.find((q) => q.status === 'REJECTED') ?? null, [myQuestions])

  const filteredQuestions = useMemo(() => {
    return myQuestions.filter((q) => {
      if (modFilter !== 'ALL' && String(q.module_number) !== modFilter) return false
      if (statusFilter !== 'ALL' && q.status !== statusFilter) return false
      return true
    })
  }, [myQuestions, modFilter, statusFilter])

  const saveQuestionMutation = useMutation({
    mutationFn: async (targetStatus: 'DRAFT' | 'SUBMITTED') => {
      if (!selectedCourse) throw new Error('Select an allocated course first.')
      if (!userId) throw new Error('Authenticated user session required.')
      if (!qText.trim()) throw new Error('Question text (or LaTeX) is required.')
      const isObj = qType === 'MCQ' || qType === 'OMR'
      const cleanOpts = isObj ? qOpts.map((o) => o.trim()).filter(Boolean) : []
      if (isObj && cleanOpts.length < 2) throw new Error('Enter at least 2 options for MCQ/OMR questions.')

      const basePayload = {
        module_number: qModule,
        question_type: qType,
        co_code: qCo.trim().toUpperCase() || `CO${Math.min(6, qModule)}`,
        bloom_level: qBloom,
        difficulty: qDiff,
        max_marks: Number(qMarks) || (isObj ? 1 : 10),
        question_text: qText.trim(),
        options_json: cleanOpts,
        correct_option: isObj ? qCorrectOpt : null,
        answer_scheme_text: qAnswerScheme.trim() || null,
        status: targetStatus,
        boe_approved_by: null,
        boe_approved_at: null,
        updated_by: userId,
      }

      if (editingId) {
        const { error } = await supabase
          .from('qp_question_bank')
          .update(basePayload)
          .eq('id', editingId)
          .eq('institution_id', institutionId)
          .eq('created_by', userId)
        if (error) throw error
        return { mode: 'UPDATED' as const, targetStatus }
      }

      const { error } = await supabase.from('qp_question_bank').insert({
        institution_id: institutionId,
        course_id: selectedCourse.course_id,
        course_code: selectedCourse.course_code,
        academic_unit_id: selectedCourse.academic_unit_id,
        scheme_year: schemeYear,
        ...basePayload,
        source_type: 'FACULTY_SUBMISSION',
        source_reference: `${faculty.employee_code} (${academicYear} ${term})`,
        created_by: userId,
      })
      if (error) throw error
      return { mode: 'CREATED' as const, targetStatus }
    },
    onSuccess: (res) => {
      setErrorMsg(null)
      setNotice(
        res.targetStatus === 'SUBMITTED'
          ? `${res.mode === 'UPDATED' ? 'Revised & re-submitted' : 'Submitted'} question to BOE for scrutiny (${selectedCourse?.course_code} · ${schemeYear} Scheme).`
          : `${res.mode === 'UPDATED' ? 'Updated' : 'Saved'} draft question (${selectedCourse?.course_code} · ${schemeYear} Scheme).`
      )
      resetForm()
      queryClient.invalidateQueries({ queryKey: ['faculty_my_qbank', institutionId, selectedCourseId, schemeYear, userId] })
    },
    onError: (err) => setErrorMsg(err instanceof Error ? err.message : 'Failed to save question'),
  })

  const submitDraftMutation = useMutation({
    mutationFn: async (id: string) => {
      if (!userId) throw new Error('Login required.')
      const { error } = await supabase
        .from('qp_question_bank')
        .update({ status: 'SUBMITTED', boe_approved_by: null, boe_approved_at: null, updated_by: userId })
        .eq('id', id)
        .eq('institution_id', institutionId)
        .eq('created_by', userId)
      if (error) throw error
    },
    onSuccess: () => {
      setErrorMsg(null)
      setNotice('Draft submitted to BOE for scrutiny.')
      queryClient.invalidateQueries({ queryKey: ['faculty_my_qbank', institutionId, selectedCourseId, schemeYear, userId] })
    },
    onError: (err) => setErrorMsg(err instanceof Error ? err.message : 'Submission failed'),
  })

  const deleteQuestionMutation = useMutation({
    mutationFn: async (id: string) => {
      if (!userId) throw new Error('Login required.')
      const { error } = await supabase
        .from('qp_question_bank')
        .delete()
        .eq('id', id)
        .eq('institution_id', institutionId)
        .eq('created_by', userId)
      if (error) throw error
    },
    onSuccess: () => {
      if (editingId) resetForm()
      queryClient.invalidateQueries({ queryKey: ['faculty_my_qbank', institutionId, selectedCourseId, schemeYear, userId] })
    },
    onError: (err) => setErrorMsg(err instanceof Error ? err.message : 'Delete failed'),
  })

  const handleEditQuestion = (q: QuestionBankItem) => {
    setEditingId(q.id)
    setEditingRemarks(q.boe_remarks)
    setQModule(q.module_number)
    setQType(q.question_type)
    setQCo(q.co_code)
    setQBloom(q.bloom_level)
    setQDiff(q.difficulty)
    setQMarks(String(q.max_marks))
    setQText(q.question_text)
    setQAnswerScheme(q.answer_scheme_text ?? '')
    const opts = q.options_json ?? []
    setQOpts([opts[0] ?? '', opts[1] ?? '', opts[2] ?? '', opts[3] ?? ''])
    setQCorrectOpt(q.correct_option ?? 'A')
    setNotice(null)
    setErrorMsg(null)
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }

  const handleBulkImport = async (file: File) => {
    setErrorMsg(null)
    setNotice(null)
    if (!selectedCourse || !userId) {
      setErrorMsg('Select a course first.')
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
        throw new Error('No valid questions found. Required column: question_text (plus module_number, max_marks, co_code, bloom_level).')
      }

      const targetStatus: 'DRAFT' | 'SUBMITTED' = importAsDraft ? 'DRAFT' : 'SUBMITTED'
      const payload = normalized.map((item) => ({
        institution_id: institutionId,
        course_id: selectedCourse.course_id,
        course_code: selectedCourse.course_code,
        academic_unit_id: selectedCourse.academic_unit_id,
        scheme_year: schemeYear,
        ...item,
        source_type: 'FACULTY_SUBMISSION',
        source_reference: item.source_reference || `${faculty.employee_code} Bulk (${academicYear})`,
        status: targetStatus,
        boe_approved_by: null,
        boe_approved_at: null,
        created_by: userId,
        updated_by: userId,
      }))

      const { error } = await supabase.from('qp_question_bank').insert(payload)
      if (error) throw error
      setNotice(
        `Uploaded ${payload.length} question(s) for ${selectedCourse.course_code} (${schemeYear} Scheme) as ${targetStatus === 'DRAFT' ? 'Drafts' : 'Pending BOE Scrutiny'}.`
      )
      queryClient.invalidateQueries({ queryKey: ['faculty_my_qbank', institutionId, selectedCourseId, schemeYear, userId] })
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Bulk import failed')
    }
  }

  const downloadTemplateCsv = () => {
    const header =
      'module_number,question_type,max_marks,co_code,bloom_level,difficulty,question_text,option_a,option_b,option_c,option_d,correct_option,answer_scheme_text'
    const row1 =
      '1,DESCRIPTIVE,10,CO1,L3,MEDIUM,"Explain the architecture with neat diagram and compute $T(n) = 2T(n/2) + n$.",,,,,"Diagram (4M), Recurrence derivation (6M)"'
    const row2 =
      '1,OMR,1,CO1,L2,EASY,"Which data structure uses LIFO ordering?",Queue,Stack,Tree,Graph,B,"Stack follows Last-In First-Out"'
    const blob = new Blob(['\uFEFF' + [header, row1, row2].join('\r\n')], { type: 'text/csv;charset=utf-8;' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `Faculty_QBank_${selectedCourse?.course_code ?? 'COURSE'}_${schemeYear}S.csv`
    a.click()
    URL.revokeObjectURL(url)
  }

  return (
    <div className="space-y-4 text-xs">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <button
          type="button"
          onClick={onBack}
          className="inline-flex items-center gap-1 text-xs font-bold text-indigo-600 hover:underline"
        >
          <ChevronLeft className="h-4 w-4" /> Back to Faculty Portal
        </button>
        <span className="rounded-full bg-indigo-50 border border-indigo-200 px-3 py-1 text-[11px] font-semibold text-indigo-900">
          Confidential Author Workspace · Only your own contributions are visible here
        </span>
      </div>

      {isPreviewMode && (
        <div className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-amber-900">
          <strong>Admin Preview Note:</strong> Questions authored here are recorded under your logged-in user account (
          <code>auth.uid()</code>) per row-level security.
        </div>
      )}

      {myCourses.length === 0 ? (
        <div className="rounded-xl border border-dashed border-slate-300 bg-white p-10 text-center space-y-2">
          <Layers className="h-8 w-8 text-slate-300 mx-auto" />
          <p className="text-sm font-semibold text-slate-800">No Courses Allocated Yet</p>
          <p className="text-xs text-slate-500 max-w-md mx-auto">
            Once your HOD assigns your classes under <strong>Department Desk (HOD) → Section &amp; Faculty Allocations</strong>,
            your subjects will appear here for Scheme-Year Question Bank contributions.
          </p>
        </div>
      ) : (
        <>
          <div className="rounded-xl border border-indigo-200 bg-indigo-50/40 p-4 space-y-3">
            <div className="grid grid-cols-1 md:grid-cols-12 gap-3">
              <div className="md:col-span-8">
                <label className="block font-semibold text-slate-700 mb-1">My Allocated Course</label>
                <select
                  value={selectedCourseId}
                  onChange={(e) => {
                    setSelectedCourseId(e.target.value)
                    resetForm()
                  }}
                  className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 font-semibold text-slate-900"
                >
                  {myCourses.map((c) => (
                    <option key={c.course_id} value={c.course_id}>
                      {c.course_code} — {c.course_title} ({c.section_labels.join(', ')})
                    </option>
                  ))}
                </select>
              </div>
              <div className="md:col-span-4">
                <label className="block font-semibold text-slate-700 mb-1">Target Scheme Year</label>
                <select
                  value={schemeYear}
                  onChange={(e) => {
                    setSchemeYear(Number(e.target.value))
                    resetForm()
                  }}
                  className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 font-semibold text-indigo-900"
                >
                  {distinctSchemes.map((sy) => (
                    <option key={sy} value={sy}>
                      {sy} Scheme (20{sy}){sy === resolvedSchemeYear ? ' ★ Auto-Matched' : ''}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 pt-1">
              <div className="rounded-lg border border-slate-200 bg-white px-3 py-2">
                <p className="text-[10px] font-bold uppercase text-slate-500">My Total</p>
                <p className="text-base font-extrabold text-slate-900">{stats.total}</p>
              </div>
              <div className="rounded-lg border border-slate-200 bg-white px-3 py-2">
                <p className="text-[10px] font-bold uppercase text-slate-500">Drafts</p>
                <p className="text-base font-extrabold text-slate-700">{stats.draft}</p>
              </div>
              <div className="rounded-lg border border-amber-200 bg-amber-50/60 px-3 py-2">
                <p className="text-[10px] font-bold uppercase text-amber-700">Pending BOE</p>
                <p className="text-base font-extrabold text-amber-900">{stats.submitted}</p>
              </div>
              <div className="rounded-lg border border-emerald-200 bg-emerald-50/60 px-3 py-2">
                <p className="text-[10px] font-bold uppercase text-emerald-700">BOE Approved</p>
                <p className="text-base font-extrabold text-emerald-800">{stats.approved}</p>
              </div>
              <div className="rounded-lg border border-rose-200 bg-rose-50/60 px-3 py-2">
                <p className="text-[10px] font-bold uppercase text-rose-700">Needs Revision</p>
                <p className="text-base font-extrabold text-rose-800">{stats.rejected}</p>
              </div>
            </div>
          </div>

          {stats.rejected > 0 && !editingId && (
            <div className="rounded-xl border border-rose-300 bg-rose-50 px-4 py-3 flex flex-wrap items-center justify-between gap-2 text-rose-950">
              <div className="flex items-start gap-2">
                <AlertTriangle className="h-4 w-4 shrink-0 text-rose-600 mt-0.5" />
                <div>
                  <p className="font-bold">
                    BOE Action Required: {stats.rejected} question{stats.rejected === 1 ? '' : 's'} returned for revision
                  </p>
                  <p className="text-[11px] text-rose-800">
                    Review the BOE scrutiny remarks, update the question, and re-submit for approval.
                  </p>
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => setStatusFilter('REJECTED')}
                  className="rounded-md border border-rose-300 bg-white px-2.5 py-1 font-semibold text-rose-800 hover:bg-rose-100"
                >
                  Filter Needs Revision ({stats.rejected})
                </button>
                {firstRejectedQuestion && (
                  <button
                    type="button"
                    onClick={() => handleEditQuestion(firstRejectedQuestion)}
                    className="inline-flex items-center gap-1 rounded-md bg-rose-600 px-3 py-1 font-bold text-white hover:bg-rose-700"
                  >
                    <Edit3 className="h-3.5 w-3.5" /> Revise Returned Question
                  </button>
                )}
              </div>
            </div>
          )}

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

          <div className="rounded-xl border border-slate-200 bg-white p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-2">
              <div>
                <h3 className="text-sm font-bold text-slate-900 flex items-center gap-1.5">
                  <BookOpenCheck className="h-4 w-4 text-indigo-600" />
                  {editingId
                    ? `Revise Question (${selectedCourse?.course_code} · ${schemeYear} Scheme)`
                    : `Contribute Question (${selectedCourse?.course_code} · ${schemeYear} Scheme)`}
                </h3>
                <p className="text-[11px] text-slate-500">
                  Use <code>$...$</code> for inline LaTeX math and <code>$$...$$</code> for display equations. Approved
                  questions are locked for BOE / COE JIT assembly.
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
                    if (f) void handleBulkImport(f)
                    e.target.value = ''
                  }}
                />
                <label className="inline-flex items-center gap-1 text-[11px] text-slate-600">
                  <input
                    type="checkbox"
                    checked={importAsDraft}
                    onChange={(e) => setImportAsDraft(e.target.checked)}
                  />
                  Import as Draft
                </label>
                <button
                  type="button"
                  onClick={downloadTemplateCsv}
                  className="inline-flex items-center gap-1 rounded border border-slate-300 bg-white px-2.5 py-1.5 font-semibold text-slate-700 hover:bg-slate-50"
                >
                  <Download className="h-3.5 w-3.5" /> CSV Template
                </button>
                <button
                  type="button"
                  onClick={() => importRef.current?.click()}
                  className="inline-flex items-center gap-1 rounded border border-indigo-300 bg-indigo-50 px-2.5 py-1.5 font-semibold text-indigo-900 hover:bg-indigo-100"
                >
                  <Upload className="h-3.5 w-3.5" /> Bulk Upload CSV / JSON
                </button>
              </div>
            </div>

            {editingRemarks && (
              <div className="rounded-md border border-rose-200 bg-rose-50 px-3 py-2 text-rose-800">
                <strong>BOE Scrutiny Remarks:</strong> {editingRemarks}
              </div>
            )}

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
                  {[1, 2, 3, 4, 5, 6, 7, 8].map((m) => {
                    const sylMod = matchedSyllabus?.modules_json?.find((x) => Number(x.module_number) === m)
                    return (
                      <option key={m} value={m}>
                        M{m}{sylMod?.title ? `: ${sylMod.title.slice(0, 22)}` : ''}
                      </option>
                    )
                  })}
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
                <label className="block font-semibold text-slate-600 mb-1">CO &amp; Bloom</label>
                <div className="flex gap-1">
                  {matchedSyllabus && matchedSyllabus.outcomes.length > 0 ? (
                    <select
                      value={qCo}
                      onChange={(e) => setQCo(e.target.value)}
                      className="w-1/2 rounded border border-slate-300 bg-white px-1 py-1.5 font-mono"
                    >
                      {matchedSyllabus.outcomes.map((o) => (
                        <option key={o.co_code} value={o.co_code}>{o.co_code}</option>
                      ))}
                    </select>
                  ) : (
                    <input
                      value={qCo}
                      onChange={(e) => setQCo(e.target.value)}
                      className="w-1/2 rounded border border-slate-300 px-1.5 py-1.5 font-mono uppercase"
                    />
                  )}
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
                  placeholder="Enter question text. Inline math: $E = mc^2$, block equation: $$\sum_{i=1}^{n} i = \frac{n(n+1)}{2}$$"
                  className="w-full rounded border border-slate-300 px-2.5 py-2 font-mono text-xs"
                />
              </div>
              <div className="space-y-1">
                <label className="font-semibold text-slate-600">Scheme of Valuation / Key Points (Optional)</label>
                <textarea
                  rows={3}
                  value={qAnswerScheme}
                  onChange={(e) => setQAnswerScheme(e.target.value)}
                  placeholder="Key derivation steps, mark distribution, or expected numerical result..."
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

            <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
              {editingId && (
                <button
                  type="button"
                  onClick={resetForm}
                  className="rounded-md border border-slate-300 bg-white px-3 py-1.5 font-semibold text-slate-700 hover:bg-slate-50"
                >
                  Cancel Edit
                </button>
              )}
              <button
                type="button"
                disabled={saveQuestionMutation.isPending}
                onClick={() => saveQuestionMutation.mutate('DRAFT')}
                className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-slate-100 px-3.5 py-1.5 font-semibold text-slate-800 hover:bg-slate-200 disabled:opacity-40"
              >
                <Save className="h-3.5 w-3.5" /> Save Draft
              </button>
              <button
                type="button"
                disabled={saveQuestionMutation.isPending}
                onClick={() => saveQuestionMutation.mutate('SUBMITTED')}
                className="inline-flex items-center gap-1.5 rounded-md bg-indigo-600 px-4 py-1.5 font-bold text-white hover:bg-indigo-700 disabled:opacity-40"
              >
                {editingId ? <Send className="h-3.5 w-3.5" /> : <Plus className="h-3.5 w-3.5" />}
                {saveQuestionMutation.isPending
                  ? 'Submitting...'
                  : editingId
                    ? 'Update & Submit to BOE'
                    : 'Submit to BOE for Scrutiny'}
              </button>
            </div>
          </div>

          <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
            <div className="p-3 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
              <span className="font-bold text-slate-800">
                My Contributions for {selectedCourse?.course_code} ({schemeYear} Scheme) — {filteredQuestions.length}
              </span>
              <div className="flex flex-wrap items-center gap-2">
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
                  <option value="DRAFT">Draft</option>
                  <option value="SUBMITTED">Pending BOE Scrutiny</option>
                  <option value="BOE_APPROVED">BOE Approved</option>
                  <option value="REJECTED">Needs Revision</option>
                </select>
              </div>
            </div>

            <div className="divide-y divide-slate-100 max-h-[460px] overflow-y-auto">
              {loadingMine ? (
                <div className="p-8 text-center text-slate-500">Loading your questions...</div>
              ) : filteredQuestions.length === 0 ? (
                <div className="p-8 text-center text-slate-500">
                  No contributed questions yet for {selectedCourse?.course_code} ({schemeYear} Scheme). Author above or
                  upload a CSV/JSON batch.
                </div>
              ) : (
                filteredQuestions.map((q) => {
                  const badge = STATUS_BADGE[q.status]
                  const editable = canFacultyEditQuestion(q.status)
                  return (
                    <div
                      key={q.id}
                      className={cn(
                        'p-3.5 hover:bg-slate-50/70 flex flex-wrap items-start justify-between gap-3',
                        q.status === 'REJECTED' && 'bg-rose-50/40 border-l-4 border-l-rose-400'
                      )}
                    >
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
                          <span className={cn('rounded border px-1.5 py-0.5 text-[10px] font-bold', badge.cls)}>
                            {badge.label}
                          </span>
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
                          <p className="text-[11px] text-rose-700 bg-rose-50 rounded px-2 py-1">
                            <strong>BOE Remarks:</strong> {q.boe_remarks}
                          </p>
                        )}
                      </div>

                      {editable && (
                        <div className="flex items-center gap-1 shrink-0">
                          {q.status === 'DRAFT' && (
                            <button
                              type="button"
                              onClick={() => submitDraftMutation.mutate(q.id)}
                              className="rounded border border-indigo-300 bg-indigo-50 px-2 py-1 text-[11px] font-semibold text-indigo-800 hover:bg-indigo-100"
                            >
                              Submit
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => handleEditQuestion(q)}
                            className="inline-flex items-center gap-1 rounded border border-slate-300 bg-white px-2 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-50"
                            title="Edit / Revise"
                          >
                            <Edit3 className="h-3 w-3" /> {q.status === 'REJECTED' ? 'Revise' : 'Edit'}
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              if (window.confirm('Delete this unapproved question?')) {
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
                  )
                })
              )}
            </div>
          </div>
        </>
      )}
    </div>
  )
}
