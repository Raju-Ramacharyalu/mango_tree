import { useMemo, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { AlertCircle, X } from 'lucide-react'
import { supabase } from '@/services/supabase'
import { OpenBookSelect, buildCourseFolderOptions } from '@/components/OpenBookSelect'
import type { CourseCatalogOption, ExamCycle, ExamFeeRule, ProgramLevel, RegistrationCourseCategory } from '@/types/exams'
import {
  computeCourseFee,
  computeRegistrationFeeSummary,
  mapCycleToCourseCategory,
  resolveFeeRule,
  unwrap,
  type CreateRegistrationPayload,
  type DraftCourseSelection,
  type StudentCandidate,
} from './helpers'

interface Props {
  institutionId: string
  cycle: ExamCycle
  feeRules: ExamFeeRule[]
  coursesCatalog: CourseCatalogOption[]
  isSubmitting: boolean
  modalError: string | null
  onClose: () => void
  onSubmit: (payload: CreateRegistrationPayload) => void
}

export function NewRegistrationModal({
  institutionId,
  cycle,
  feeRules,
  coursesCatalog,
  isSubmitting,
  modalError,
  onClose,
  onSubmit,
}: Props) {
  const [studentTerm, setStudentTerm] = useState('')
  const [selectedStudent, setSelectedStudent] = useState<StudentCandidate | null>(null)
  const [courseSearch, setCourseSearch] = useState('')
  const [selectedCourses, setSelectedCourses] = useState<DraftCourseSelection[]>([])
  const [appFeeOverride, setAppFeeOverride] = useState('')
  const [gradeCardFeeOverride, setGradeCardFeeOverride] = useState('')
  const [lateFeeOverride, setLateFeeOverride] = useState('')
  const [remarks, setRemarks] = useState('')
  const [localError, setLocalError] = useState<string | null>(null)

  const { data: studentCandidates = [], isFetching: isSearchingStudents } = useQuery<StudentCandidate[]>({
    queryKey: ['exam_student_search', institutionId, studentTerm],
    enabled: studentTerm.trim().length >= 2,
    queryFn: async () => {
      const term = studentTerm.trim()
      const { data, error } = await supabase
        .from('students')
        .select(`
          id, registration_number, full_name,
          student_enrollments (
            id, program_id, current_period_id, is_current,
            programs (code, program_level),
            academic_periods (name)
          )
        `)
        .eq('institution_id', institutionId)
        .is('deleted_at', null)
        .or(`registration_number.ilike.%${term}%,full_name.ilike.%${term}%`)
        .limit(20)
      if (error) throw error

      return (data ?? []).map((s) => {
        const enrollments = (s.student_enrollments ?? []) as Array<Record<string, unknown>>
        const current = enrollments.find((e) => e.is_current === true) ?? enrollments[0] ?? null
        const prog = current
          ? unwrap(
              current.programs as
                | { code: string; program_level: ProgramLevel }
                | { code: string; program_level: ProgramLevel }[]
                | null
            )
          : null
        const per = current
          ? unwrap(current.academic_periods as { name: string } | { name: string }[] | null)
          : null
        return {
          id: s.id as string,
          registration_number: s.registration_number as string,
          full_name: s.full_name as string,
          enrollment_id: (current?.id as string | null) ?? null,
          program_id: (current?.program_id as string | null) ?? null,
          program_code: prog?.code ?? null,
          program_level: prog?.program_level ?? null,
          current_period_id: (current?.current_period_id as string | null) ?? null,
          period_name: per?.name ?? null,
        }
      })
    },
  })

  const { data: studentAppCtx } = useQuery<{
    found?: boolean
    regular_courses?: Array<{ course_id: string; course_code: string; course_title: string; credits: number; is_online: boolean; category_code: string | null }>
    arrear_courses?: Array<{ course_id: string; course_code: string; course_title: string; credits: number; is_online: boolean; category_code: string | null; attempt_number: number; semester_number: number; last_grade_code?: string | null }>
  } | null>({
    queryKey: ['modal_student_exam_app_ctx', institutionId, cycle.id, selectedStudent?.registration_number ?? ''],
    enabled: Boolean(selectedStudent?.registration_number),
    queryFn: async () => {
      const { data, error } = await supabase.rpc('get_student_exam_application_context', {
        p_institution_id: institutionId,
        p_exam_cycle_id: cycle.id,
        p_preview_usn: selectedStudent!.registration_number,
      })
      if (error) return null
      return (data as Record<string, unknown>) ?? null
    },
  })

  const matchedRule = useMemo(
    () => resolveFeeRule(feeRules, cycle, selectedStudent?.program_level ?? null),
    [feeRules, cycle, selectedStudent]
  )

  const arrearRule = useMemo(
    () =>
      resolveFeeRule(feeRules, { id: cycle.id, cycle_type: 'ARREAR' }, selectedStudent?.program_level ?? null) ??
      matchedRule,
    [feeRules, cycle.id, selectedStudent, matchedRule]
  )

  const feeTriggerMode = cycle.fee_trigger_mode ?? 'ARREAR_ONLY'

  const feeSummary = useMemo(
    () =>
      computeRegistrationFeeSummary({
        selectedCourses,
        matchedRule,
        arrearRule,
        feeTriggerMode,
        lateFeeStartsAt: cycle.late_fee_starts_at,
        appFeeOverride,
        gradeCardFeeOverride,
        lateFeeOverride,
      }),
    [selectedCourses, matchedRule, arrearRule, feeTriggerMode, cycle.late_fee_starts_at, appFeeOverride, gradeCardFeeOverride, lateFeeOverride]
  )

  const filteredCatalog = useMemo(() => {
    const q = courseSearch.trim().toLowerCase()
    const pickedIds = new Set(selectedCourses.map((c) => c.course.id))
    return coursesCatalog
      .filter((c) => !pickedIds.has(c.id))
      .filter((c) => !q || c.course_code.toLowerCase().includes(q) || c.title.toLowerCase().includes(q))
      .slice(0, 12)
  }, [coursesCatalog, courseSearch, selectedCourses])

  const addCourse = (
    course: CourseCatalogOption,
    categoryOverride?: RegistrationCourseCategory,
    attemptOverride?: number
  ) => {
    if (selectedCourses.some((x) => x.course.id === course.id)) return
    const cat = categoryOverride ?? mapCycleToCourseCategory(cycle.cycle_type)
    const att = attemptOverride ?? (cat === 'ARREAR' ? 2 : 1)
    setSelectedCourses((prev) => [
      ...prev,
      {
        course,
        attempt_number: att,
        registration_category: cat,
      },
    ])
  }

  const loadDetectedCourses = (mode: 'REGULAR' | 'ARREAR' | 'BOTH') => {
    const regList = studentAppCtx?.regular_courses ?? []
    const arrList = studentAppCtx?.arrear_courses ?? []
    const toAdd: DraftCourseSelection[] = []
    if (mode === 'REGULAR' || mode === 'BOTH') {
      for (const rc of regList) {
        const found = coursesCatalog.find((c) => c.id === rc.course_id) ?? {
          id: rc.course_id,
          course_code: rc.course_code,
          title: rc.course_title,
          default_credits: rc.credits,
          is_online: rc.is_online,
          category_code: rc.category_code,
        }
        toAdd.push({ course: found, attempt_number: 1, registration_category: 'REGULAR' })
      }
    }
    if (mode === 'ARREAR' || mode === 'BOTH') {
      for (const ac of arrList) {
        const found = coursesCatalog.find((c) => c.id === ac.course_id) ?? {
          id: ac.course_id,
          course_code: ac.course_code,
          title: ac.course_title,
          default_credits: ac.credits,
          is_online: ac.is_online,
          category_code: ac.category_code,
        }
        toAdd.push({
          course: found,
          attempt_number: Math.max(2, Number(ac.attempt_number || 2)),
          registration_category: 'ARREAR',
        })
      }
    }
    setSelectedCourses((prev) => {
      const existing = new Set(prev.map((p) => p.course.id))
      const merged = [...prev]
      for (const item of toAdd) {
        if (!existing.has(item.course.id)) {
          existing.add(item.course.id)
          merged.push(item)
        }
      }
      return merged
    })
  }

  const handleConfirm = () => {
    if (!selectedStudent) {
      setLocalError('Select a student to register.')
      return
    }
    if (!selectedStudent.program_id) {
      setLocalError('Selected student has no active program enrollment.')
      return
    }
    if (selectedCourses.length === 0) {
      setLocalError('Add at least one course to register.')
      return
    }
    setLocalError(null)
    onSubmit({
      student: selectedStudent,
      selectedCourses,
      matchedRule,
      feeSummary,
      remarks,
    })
  }

  const displayError = localError || modalError

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
      <div className="w-full max-w-3xl max-h-[90vh] overflow-y-auto rounded-xl bg-white shadow-xl border border-slate-200 p-5 space-y-4">
        <div className="flex items-center justify-between border-b border-slate-200 pb-3">
          <div>
            <h3 className="text-base font-semibold text-slate-900">
              Register Student — {cycle.code} ({cycle.cycle_type})
            </h3>
            <p className="text-xs text-slate-500">
              {matchedRule
                ? `Active fee rule: ${matchedRule.rule_name}`
                : 'No matching fee rule found — fees default to ₹0 (editable below).'}
            </p>
          </div>
          <button type="button" onClick={onClose} className="p-1 text-slate-400 hover:text-slate-600">
            <X className="h-5 w-5" />
          </button>
        </div>

        {displayError && (
          <div className="flex items-center gap-2 rounded-md bg-red-50 border border-red-200 px-3 py-2 text-xs text-red-700">
            <AlertCircle className="h-4 w-4 shrink-0" />
            {displayError}
          </div>
        )}

        <div className="space-y-2">
          <label className="block text-xs font-semibold text-slate-700">1. Select Student (Search USN or Name)</label>
          {selectedStudent ? (
            <div className="flex items-center justify-between rounded-md border border-indigo-200 bg-indigo-50/50 px-3 py-2 text-xs">
              <div>
                <span className="font-mono font-semibold text-slate-900">{selectedStudent.registration_number}</span>
                <span className="ml-2 font-medium text-slate-800">{selectedStudent.full_name}</span>
                <span className="ml-2 text-slate-500">
                  ({selectedStudent.program_code ?? 'No Program'} · {selectedStudent.period_name ?? 'No Period'})
                </span>
              </div>
              <button
                type="button"
                onClick={() => setSelectedStudent(null)}
                className="text-indigo-600 hover:underline font-medium"
              >
                Change
              </button>
            </div>
          ) : (
            <div className="space-y-1.5">
              <input
                type="text"
                placeholder="Type at least 2 characters (e.g. USN or student name)..."
                value={studentTerm}
                onChange={(e) => setStudentTerm(e.target.value)}
                className="w-full rounded-md border border-slate-300 px-3 py-1.5 text-sm"
              />
              {isSearchingStudents && <p className="text-xs text-slate-500">Searching students...</p>}
              {studentCandidates.length > 0 && (
                <div className="max-h-40 overflow-y-auto rounded-md border border-slate-200 divide-y divide-slate-100">
                  {studentCandidates.map((stu) => (
                    <button
                      key={stu.id}
                      type="button"
                      onClick={() => setSelectedStudent(stu)}
                      className="w-full px-3 py-2 text-left text-xs hover:bg-indigo-50 flex items-center justify-between"
                    >
                      <span>
                        <strong className="font-mono">{stu.registration_number}</strong> — {stu.full_name}
                      </span>
                      <span className="text-slate-500">
                        {stu.program_code ?? 'Unenrolled'} {stu.period_name ? `· ${stu.period_name}` : ''}
                      </span>
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>

        {selectedStudent && studentAppCtx?.found && (
          <div className="rounded-lg border border-amber-200 bg-amber-50/70 p-3 space-y-2 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="font-bold text-amber-950">
                Auto-Detected Subjects for {selectedStudent.registration_number}:{' '}
                {(studentAppCtx.regular_courses ?? []).length} Regular ·{' '}
                {(studentAppCtx.arrear_courses ?? []).length} Pending Arrear(s)
              </p>
              <span className="rounded-full bg-white border border-amber-300 px-2 py-0.5 text-[10px] font-bold text-amber-900">
                {feeTriggerMode === 'ARREAR_ONLY' ? 'Fee Mode: Arrear Only (Reg ₹0)' : 'Fee Mode: Regular + Arrear'}
              </span>
            </div>
            <div className="flex flex-wrap gap-1.5">
              <button
                type="button"
                onClick={() => loadDetectedCourses('BOTH')}
                className="rounded-md bg-indigo-600 px-2.5 py-1 text-[11px] font-bold text-white hover:bg-indigo-700"
              >
                + Load Combined (Regular + Arrears)
              </button>
              <button
                type="button"
                onClick={() => loadDetectedCourses('REGULAR')}
                disabled={(studentAppCtx.regular_courses ?? []).length === 0}
                className="rounded-md border border-indigo-300 bg-white px-2.5 py-1 text-[11px] font-semibold text-indigo-800 hover:bg-indigo-50 disabled:opacity-40"
              >
                + Regular ({(studentAppCtx.regular_courses ?? []).length})
              </button>
              <button
                type="button"
                onClick={() => loadDetectedCourses('ARREAR')}
                disabled={(studentAppCtx.arrear_courses ?? []).length === 0}
                className="rounded-md border border-amber-400 bg-white px-2.5 py-1 text-[11px] font-semibold text-amber-900 hover:bg-amber-100 disabled:opacity-40"
              >
                + Pending Arrears ({(studentAppCtx.arrear_courses ?? []).length})
              </button>
            </div>
          </div>
        )}

        <div className="space-y-2">
          <label className="block text-xs font-semibold text-slate-700">
            2. Add Subjects (Regular + Arrear Combined) &amp; Attempt Numbers
          </label>
          <OpenBookSelect
            value=""
            onChange={(cid) => {
              const found = coursesCatalog.find((c) => c.id === cid)
              if (found) addCourse(found)
            }}
            options={buildCourseFolderOptions(
              coursesCatalog.filter((c) => !selectedCourses.some((s) => s.course.id === c.id))
            )}
            priorityFolder={selectedStudent?.program_code ?? null}
            placeholder="Open department folder & click a course to add..."
            searchPlaceholder="Search course code, title, sem, or dept..."
          />
          <input
            type="text"
            placeholder="Filter courses by code or title..."
            value={courseSearch}
            onChange={(e) => setCourseSearch(e.target.value)}
            className="w-full rounded-md border border-slate-300 px-3 py-1.5 text-xs"
          />
          <div className="max-h-36 overflow-y-auto rounded-md border border-slate-200 divide-y divide-slate-100">
            {filteredCatalog.map((c) => (
              <div key={c.id} className="flex items-center justify-between px-3 py-1.5 text-xs hover:bg-slate-50">
                <div className="min-w-0 pr-2">
                  <span className="font-mono font-semibold text-slate-800">{c.course_code}</span>
                  <span className="ml-2 text-slate-600">{c.title}</span>
                  {c.is_online && (
                    <span className="ml-2 rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-semibold text-amber-800">
                      ONLINE · Exempt
                    </span>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => addCourse(c)}
                  className="shrink-0 rounded bg-indigo-50 px-2 py-1 text-[11px] font-medium text-indigo-700 hover:bg-indigo-100"
                >
                  + Add
                </button>
              </div>
            ))}
          </div>

          {selectedCourses.length > 0 && (
            <div className="space-y-1.5 pt-1">
              {selectedCourses.map((item, idx) => {
                const isArr = item.registration_category !== 'REGULAR' || item.attempt_number > 1
                const fee = computeCourseFee(item.course, item.attempt_number, isArr ? arrearRule : matchedRule, {
                  registrationCategory: item.registration_category,
                  feeTriggerMode,
                })
                return (
                  <div
                    key={item.course.id}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-slate-200 bg-slate-50 px-3 py-2 text-xs"
                  >
                    <div className="min-w-0">
                      <span className="font-mono font-semibold text-slate-900">{item.course.course_code}</span>
                      <span className="ml-2 text-slate-600">{item.course.title}</span>
                      {item.course.is_online && (
                        <span className="ml-2 rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-semibold text-amber-800">
                          ONLINE Exempt
                        </span>
                      )}
                    </div>
                    <div className="flex items-center gap-2">
                      <div className="w-36">
                        <OpenBookSelect
                          value={item.registration_category}
                          onChange={(val) => {
                            if (!val) return
                            const cat = val as RegistrationCourseCategory
                            setSelectedCourses((prev) =>
                              prev.map((row, i) =>
                                i === idx
                                  ? {
                                      ...row,
                                      registration_category: cat,
                                      attempt_number:
                                        cat === 'REGULAR' ? 1 : Math.max(2, row.attempt_number),
                                    }
                                  : row
                              )
                            )
                          }}
                          options={[
                            { value: 'REGULAR', label: 'REGULAR', folder: 'Registration Category' },
                            { value: 'ARREAR', label: 'ARREAR', folder: 'Registration Category' },
                            { value: 'IMPROVEMENT', label: 'IMPROVEMENT', folder: 'Registration Category' },
                            { value: 'SUMMER', label: 'SUMMER', folder: 'Registration Category' },
                            { value: 'ODE', label: 'ODE', folder: 'Registration Category' },
                          ]}
                          allowClear={false}
                          searchPlaceholder="Category..."
                        />
                      </div>
                      <label className="text-[11px] text-slate-500">
                        Attempt:
                        <input
                          type="number"
                          min={1}
                          max={10}
                          value={item.attempt_number}
                          onChange={(e) => {
                            const val = Math.max(1, Number(e.target.value) || 1)
                            setSelectedCourses((prev) =>
                              prev.map((row, i) => (i === idx ? { ...row, attempt_number: val } : row))
                            )
                          }}
                          className="ml-1 w-14 rounded border border-slate-300 bg-white px-1.5 py-0.5 text-xs"
                        />
                      </label>
                      <span className="font-semibold text-slate-800 w-16 text-right">₹{fee}</span>
                      <button
                        type="button"
                        onClick={() => setSelectedCourses((prev) => prev.filter((_, i) => i !== idx))}
                        className="p-1 text-slate-400 hover:text-red-600"
                      >
                        <X className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                )
              })}
            </div>
          )}
        </div>

        <div className="grid grid-cols-2 md:grid-cols-4 gap-3 rounded-lg bg-slate-50 border border-slate-200 p-3">
          <div>
            <label className="block text-[11px] font-medium text-slate-600 mb-1">Application Fee</label>
            <input
              type="number"
              min={0}
              value={appFeeOverride !== '' ? appFeeOverride : String(feeSummary.appFee)}
              onChange={(e) => setAppFeeOverride(e.target.value)}
              className="w-full rounded border border-slate-300 bg-white px-2 py-1 text-xs"
            />
          </div>
          <div>
            <label className="block text-[11px] font-medium text-slate-600 mb-1">Grade Card Fee</label>
            <input
              type="number"
              min={0}
              value={gradeCardFeeOverride !== '' ? gradeCardFeeOverride : String(feeSummary.gradeFee)}
              onChange={(e) => setGradeCardFeeOverride(e.target.value)}
              className="w-full rounded border border-slate-300 bg-white px-2 py-1 text-xs"
            />
          </div>
          <div>
            <label className="block text-[11px] font-medium text-slate-600 mb-1">Late Fee</label>
            <input
              type="number"
              min={0}
              value={lateFeeOverride !== '' ? lateFeeOverride : String(feeSummary.lateFee)}
              onChange={(e) => setLateFeeOverride(e.target.value)}
              className="w-full rounded border border-slate-300 bg-white px-2 py-1 text-xs"
            />
          </div>
          <div className="flex flex-col justify-center text-right">
            <span className="text-[11px] text-slate-500">Total Payable</span>
            <span className="text-lg font-bold text-indigo-700">₹{feeSummary.total.toLocaleString('en-IN')}</span>
          </div>
        </div>

        <div>
          <label className="block text-xs font-medium text-slate-700 mb-1">Remarks (Optional)</label>
          <input
            type="text"
            placeholder="e.g. Approved by HOD / ODE Batch 1"
            value={remarks}
            onChange={(e) => setRemarks(e.target.value)}
            className="w-full rounded-md border border-slate-300 px-2.5 py-1.5 text-xs"
          />
        </div>

        <div className="flex justify-end gap-2 pt-2 border-t border-slate-200">
          <button
            type="button"
            onClick={onClose}
            className="rounded-md border border-slate-300 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={isSubmitting}
            onClick={handleConfirm}
            className="rounded-md bg-indigo-600 px-4 py-1.5 text-xs font-medium text-white hover:bg-indigo-700 disabled:opacity-50"
          >
            {isSubmitting ? 'Saving Registration...' : 'Confirm Registration'}
          </button>
        </div>
      </div>
    </div>
  )
}
