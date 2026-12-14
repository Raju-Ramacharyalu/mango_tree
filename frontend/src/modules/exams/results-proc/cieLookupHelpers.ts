import { supabase, fetchAllRows } from '@/services/supabase'

export interface PriorCieEntry {
  marks: number
  maxMarks: number
  source: 'CIE_SUBMISSION' | 'PRIOR_RESULT'
}

export interface PriorCieLookupMaps {
  byStudentCourse: Map<string, PriorCieEntry>
  byStudentBase: Map<string, PriorCieEntry>
}

export function normalizeBaseCourseKey(code: string): string {
  const clean = String(code ?? '').trim().toUpperCase().replace(/[^A-Z0-9]/g, '')
  const m = clean.match(/^(\d?[A-Z]{2,6}\d{2,4}[A-Z]?)[A-Z]{2,3}$/)
  return m ? m[1] : clean
}

function unwrapSingle<T>(val: T | T[] | null | undefined): T | null {
  if (!val) return null
  return Array.isArray(val) ? (val[0] ?? null) : val
}

export function buildPriorCieMaps(params: {
  priorCourseResults: Array<{
    student_id: string
    course_id: string
    effective_course_code?: string | null
    cie_marks: number | null
    cie_max_marks?: number | null
  }>
  cieMarksRows: Array<{
    student_id: string
    total_marks: number | null
    is_absent?: boolean
    course_id?: string | null
    course_code?: string | null
    max_cie_marks?: number | null
  }>
}): PriorCieLookupMaps {
  const byStudentCourse = new Map<string, PriorCieEntry>()
  const byStudentBase = new Map<string, PriorCieEntry>()

  for (const cm of params.cieMarksRows) {
    if (cm.is_absent || cm.total_marks === null || cm.total_marks === undefined) continue
    const sid = String(cm.student_id ?? '')
    const cid = String(cm.course_id ?? '')
    const ccode = String(cm.course_code ?? '')
    const marks = Number(cm.total_marks)
    const maxMarks = Number(cm.max_cie_marks ?? 50) || 50
    if (!sid || !Number.isFinite(marks)) continue
    if (cid && !byStudentCourse.has(`${sid}::${cid}`)) {
      byStudentCourse.set(`${sid}::${cid}`, { marks, maxMarks, source: 'CIE_SUBMISSION' })
    }
    const baseKey = normalizeBaseCourseKey(ccode)
    if (baseKey && !byStudentBase.has(`${sid}::${baseKey}`)) {
      byStudentBase.set(`${sid}::${baseKey}`, { marks, maxMarks, source: 'CIE_SUBMISSION' })
    }
  }

  for (const pr of params.priorCourseResults) {
    if (pr.cie_marks === null || pr.cie_marks === undefined) continue
    const sid = String(pr.student_id ?? '')
    const cid = String(pr.course_id ?? '')
    const ccode = String(pr.effective_course_code ?? '')
    const marks = Number(pr.cie_marks)
    const maxMarks = Number(pr.cie_max_marks ?? 50) || 50
    if (!sid || !Number.isFinite(marks)) continue
    if (cid && !byStudentCourse.has(`${sid}::${cid}`)) {
      byStudentCourse.set(`${sid}::${cid}`, { marks, maxMarks, source: 'PRIOR_RESULT' })
    }
    const baseKey = normalizeBaseCourseKey(ccode)
    if (baseKey && !byStudentBase.has(`${sid}::${baseKey}`)) {
      byStudentBase.set(`${sid}::${baseKey}`, { marks, maxMarks, source: 'PRIOR_RESULT' })
    }
  }

  return { byStudentCourse, byStudentBase }
}

export function resolvePriorCieMarks(params: {
  studentId: string
  courseId: string
  courseCode: string
  targetCieMax: number
  maps: PriorCieLookupMaps
}): number | null {
  const { studentId, courseId, courseCode, targetCieMax, maps } = params
  if (targetCieMax <= 0) return 0
  const hit =
    maps.byStudentCourse.get(`${studentId}::${courseId}`) ??
    maps.byStudentBase.get(`${studentId}::${normalizeBaseCourseKey(courseCode)}`)
  if (!hit) return null
  const scaled =
    hit.maxMarks > 0 && hit.maxMarks !== targetCieMax
      ? (hit.marks / hit.maxMarks) * targetCieMax
      : hit.marks
  return Number(Math.min(targetCieMax, Math.max(0, scaled)).toFixed(2))
}

export async function fetchPriorCieLookupMaps(params: {
  institutionId: string
  excludeCycleId: string
  studentIds?: string[]
}): Promise<PriorCieLookupMaps> {
  const { institutionId, excludeCycleId, studentIds } = params
  const cleanIds = Array.from(new Set((studentIds ?? []).filter(Boolean)))

  const [priorResultsRaw, cieMarksRaw] = await Promise.all([
    fetchAllRows<Record<string, unknown>>((from, to) => {
      let q = supabase
        .from('exam_course_results')
        .select('student_id, course_id, effective_course_code, cie_marks, cie_max_marks, updated_at')
        .eq('institution_id', institutionId)
        .neq('exam_cycle_id', excludeCycleId)
        .not('cie_marks', 'is', null)
        .order('updated_at', { ascending: false })
        .range(from, to)
      if (cleanIds.length > 0 && cleanIds.length <= 200) {
        q = q.in('student_id', cleanIds)
      }
      return q
    }),
    fetchAllRows<Record<string, unknown>>((from, to) => {
      let q = supabase
        .from('cie_marks')
        .select(`
          student_id, total_marks, is_absent, updated_at,
          cie_submissions!inner (course_id, course_code, max_cie_marks, status)
        `)
        .eq('institution_id', institutionId)
        .eq('is_absent', false)
        .order('updated_at', { ascending: false })
        .range(from, to)
      if (cleanIds.length > 0 && cleanIds.length <= 200) {
        q = q.in('student_id', cleanIds)
      }
      return q
    }),
  ])

  const priorCourseResults = (priorResultsRaw ?? []).map((r) => ({
    student_id: String(r.student_id ?? ''),
    course_id: String(r.course_id ?? ''),
    effective_course_code: (r.effective_course_code as string | null) ?? null,
    cie_marks: r.cie_marks !== null && r.cie_marks !== undefined ? Number(r.cie_marks) : null,
    cie_max_marks: r.cie_max_marks !== null && r.cie_max_marks !== undefined ? Number(r.cie_max_marks) : 50,
  }))

  const cieMarksRows = (cieMarksRaw ?? []).map((cm) => {
    const sub = unwrapSingle(cm.cie_submissions as Record<string, unknown> | Record<string, unknown>[] | null)
    return {
      student_id: String(cm.student_id ?? ''),
      total_marks: cm.total_marks !== null && cm.total_marks !== undefined ? Number(cm.total_marks) : null,
      is_absent: Boolean(cm.is_absent),
      course_id: sub ? String(sub.course_id ?? '') : null,
      course_code: sub ? String(sub.course_code ?? '') : null,
      max_cie_marks: sub && sub.max_cie_marks != null ? Number(sub.max_cie_marks) : 50,
    }
  })

  return buildPriorCieMaps({ priorCourseResults, cieMarksRows })
}
