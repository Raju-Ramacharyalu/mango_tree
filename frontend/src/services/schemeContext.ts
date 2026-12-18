import { useQuery } from '@tanstack/react-query'
import { supabase, fetchAllRows } from './supabase'
import { inferCourseDepartment, inferCourseSemBadge, type OpenBookOption } from '@/components/OpenBookSelect'

export interface SchemeMatrixEntry {
  id?: string
  program_level: string
  semester_number: number
  scheme_year: number
  cohort_label: string
  is_active?: boolean
}

export interface CourseSchemeMapping {
  course_id: string
  scheme_year: number
  semester_number: number | null
  program_id: string | null
  program_code: string | null
  program_level: string
  academic_unit_id: string | null
}

export interface ContextCourseItem {
  id: string
  course_code: string
  title: string
  default_credits?: number
  course_type?: string
  academic_unit_id?: string | null
  unit_code?: string | null
  unit_name?: string | null
}

export interface GovernanceScopeFilter {
  isInstitutionWide: boolean
  allowedProgramIds?: string[] | null
  allowedCourseIds?: string[] | null
  allowedUnitIds?: string[] | null
  isFirstYear?: boolean
}

export function buildDefaultSchemeMatrix(
  academicYear: string,
  term: 'ODD' | 'EVEN' | 'SUMMER' = 'ODD'
): SchemeMatrixEntry[] {
  const m = academicYear.trim().match(/^(\d{4})/)
  const startYear = m ? Number(m[1]) : new Date().getFullYear()
  const isEven = term === 'EVEN'
  const ugSems = isEven ? [2, 4, 6, 8] : [1, 3, 5, 7]
  const pgSems = isEven ? [2, 4] : [1, 3]

  const mapYearToScheme = (admissionYear: number): number => {
    const yy = admissionYear % 100
    if (yy === 23) return 22
    return yy
  }

  const rows: SchemeMatrixEntry[] = []
  ugSems.forEach((sem, yearIdx) => {
    const admYear = startYear - yearIdx
    rows.push({
      program_level: 'UG',
      semester_number: sem,
      scheme_year: mapYearToScheme(admYear),
      cohort_label: `${admYear} Batch`,
      is_active: true,
    })
  })
  pgSems.forEach((sem, yearIdx) => {
    const admYear = startYear - yearIdx
    rows.push({
      program_level: 'PG',
      semester_number: sem,
      scheme_year: mapYearToScheme(admYear),
      cohort_label: `${admYear} Batch`,
      is_active: true,
    })
  })
  return rows
}

export function normalizeSchemeYear(val: number | string | null | undefined): number | null {
  if (val === null || val === undefined || val === '') return null
  const n = Number(val)
  if (!Number.isFinite(n)) return null
  if (n >= 1900) return n % 100
  if (n >= 10 && n <= 99) return Math.floor(n)
  return null
}

export function inferSchemeYearFromCourseCode(courseCode: string): number | null {
  const code = courseCode.trim().toUpperCase()
  const lead = code.match(/^(1[89]|2[0-9])[A-Z]/)
  if (lead) return Number(lead[1])
  if (/^2B[A-Z]/.test(code)) return 26
  if (/^1B[A-Z]/.test(code)) return 25
  return null
}

export function inferSemesterFromCourseCode(courseCode: string): number | null {
  const badge = inferCourseSemBadge(courseCode)
  if (!badge) return null
  const num = Number(badge.replace(/^S/i, ''))
  return Number.isInteger(num) && num >= 1 && num <= 16 ? num : null
}

export function inferProgramLevelFromCourseCode(courseCode: string): string {
  const code = courseCode.trim().toUpperCase()
  if (/^\d{2}(MBA|MCA|M[A-Z]{2}\d|MT)/.test(code)) return 'PG'
  return 'UG'
}

export interface ResolvedCourseMeta {
  schemeYears: number[]
  semesters: number[]
  programLevels: string[]
  programIds: string[]
  academicUnitIds: string[]
  primaryScheme: number | null
  primarySemester: number | null
  primaryProgramLevel: string
  matchesActiveMatrix: boolean
  matchedMatrixEntries: SchemeMatrixEntry[]
}

export function resolveCourseContextMeta(
  course: ContextCourseItem,
  mappingsByCourseId: Map<string, CourseSchemeMapping[]>,
  matrix: SchemeMatrixEntry[]
): ResolvedCourseMeta {
  const mappings = mappingsByCourseId.get(course.id) ?? []

  const schemeSet = new Set<number>()
  const semSet = new Set<number>()
  const levelSet = new Set<string>()
  const progIdSet = new Set<string>()
  const unitIdSet = new Set<string>()

  if (course.academic_unit_id) unitIdSet.add(course.academic_unit_id)

  if (mappings.length > 0) {
    for (const m of mappings) {
      if (m.scheme_year) schemeSet.add(m.scheme_year)
      if (m.semester_number) semSet.add(m.semester_number)
      if (m.program_level) levelSet.add(m.program_level.toUpperCase())
      if (m.program_id) progIdSet.add(m.program_id)
      if (m.academic_unit_id) unitIdSet.add(m.academic_unit_id)
    }
  } else {
    const infScheme = inferSchemeYearFromCourseCode(course.course_code)
    const infSem = inferSemesterFromCourseCode(course.course_code)
    const infLevel = inferProgramLevelFromCourseCode(course.course_code)
    if (infScheme) schemeSet.add(infScheme)
    if (infSem) semSet.add(infSem)
    levelSet.add(infLevel)
  }

  const activeMatrix = matrix.filter((r) => r.is_active !== false)
  const matchedMatrixEntries: SchemeMatrixEntry[] = []

  if (mappings.length > 0) {
    for (const entry of activeMatrix) {
      const lvl = entry.program_level.toUpperCase()
      const hit = mappings.some(
        (m) =>
          m.scheme_year === entry.scheme_year &&
          (m.semester_number === null || m.semester_number === entry.semester_number) &&
          (m.program_level.toUpperCase() === lvl || lvl === 'ALL')
      )
      if (hit) matchedMatrixEntries.push(entry)
    }
  } else {
    const infScheme = inferSchemeYearFromCourseCode(course.course_code)
    const infSem = inferSemesterFromCourseCode(course.course_code)
    const infLevel = inferProgramLevelFromCourseCode(course.course_code)
    for (const entry of activeMatrix) {
      const lvl = entry.program_level.toUpperCase()
      const schemeOk = infScheme !== null && entry.scheme_year === infScheme
      const semOk = infSem === null || entry.semester_number === infSem
      const lvlOk = lvl === 'ALL' || lvl === infLevel
      if (schemeOk && semOk && lvlOk) matchedMatrixEntries.push(entry)
    }
  }

  const schemeYears = Array.from(schemeSet).sort((a, b) => b - a)
  const semesters = Array.from(semSet).sort((a, b) => a - b)
  const programLevels = Array.from(levelSet)

  return {
    schemeYears,
    semesters,
    programLevels,
    programIds: Array.from(progIdSet),
    academicUnitIds: Array.from(unitIdSet),
    primaryScheme: matchedMatrixEntries[0]?.scheme_year ?? schemeYears[0] ?? null,
    primarySemester: matchedMatrixEntries[0]?.semester_number ?? semesters[0] ?? null,
    primaryProgramLevel: matchedMatrixEntries[0]?.program_level ?? programLevels[0] ?? 'UG',
    matchesActiveMatrix: matchedMatrixEntries.length > 0,
    matchedMatrixEntries,
  }
}

export function courseMatchesGovernanceScope(
  course: ContextCourseItem,
  meta: ResolvedCourseMeta,
  scope?: GovernanceScopeFilter | null
): boolean {
  if (!scope || scope.isInstitutionWide) return true

  const hasCourseScope = Array.isArray(scope.allowedCourseIds) && scope.allowedCourseIds.length > 0
  const hasProgramScope = Array.isArray(scope.allowedProgramIds) && scope.allowedProgramIds.length > 0
  const hasUnitScope = Array.isArray(scope.allowedUnitIds) && scope.allowedUnitIds.length > 0

  if (scope.isFirstYear && meta.semesters.some((s) => s === 1 || s === 2)) return true
  if (hasCourseScope && scope.allowedCourseIds!.includes(course.id)) return true
  if (hasProgramScope && meta.programIds.some((pid) => scope.allowedProgramIds!.includes(pid))) return true
  if (hasUnitScope && meta.academicUnitIds.some((uid) => scope.allowedUnitIds!.includes(uid))) return true

  if (!hasCourseScope && !hasProgramScope && !hasUnitScope && !scope.isFirstYear) return true
  return false
}

export function filterAndBuildContextualCourseOptions<T extends ContextCourseItem>(params: {
  courses: T[]
  mappingsByCourseId: Map<string, CourseSchemeMapping[]>
  matrix: SchemeMatrixEntry[]
  schemeFilter: 'ACTIVE_CONTEXT' | 'ALL' | number
  matchMode?: 'EXACT_SEM_AND_SCHEME' | 'ACTIVE_SCHEMES_ONLY'
  scope?: GovernanceScopeFilter | null
  groupWithSchemePrefix?: boolean
}): {
  filteredCourses: T[]
  metaByCourseId: Map<string, ResolvedCourseMeta>
  options: OpenBookOption[]
  availableSchemes: number[]
} {
  const { courses, mappingsByCourseId, matrix, schemeFilter, matchMode = 'EXACT_SEM_AND_SCHEME', scope, groupWithSchemePrefix = false } = params
  const metaByCourseId = new Map<string, ResolvedCourseMeta>()
  const allSchemesSet = new Set<number>(matrix.map((m) => m.scheme_year))

  const scopedCourses: T[] = []
  for (const c of courses) {
    const meta = resolveCourseContextMeta(c, mappingsByCourseId, matrix)
    metaByCourseId.set(c.id, meta)
    meta.schemeYears.forEach((sy) => allSchemesSet.add(sy))
    if (courseMatchesGovernanceScope(c, meta, scope)) {
      scopedCourses.push(c)
    }
  }

  const activeSchemeSet = new Set(
    matrix.filter((m) => m.is_active !== false).map((m) => normalizeSchemeYear(m.scheme_year)).filter((n): n is number => n !== null)
  )
  const filteredCourses = scopedCourses.filter((c) => {
    const meta = metaByCourseId.get(c.id)!
    if (schemeFilter === 'ALL') return true
    if (schemeFilter === 'ACTIVE_CONTEXT') {
      if (matchMode === 'ACTIVE_SCHEMES_ONLY') {
        return meta.schemeYears.some((sy) => activeSchemeSet.has(sy))
      }
      return meta.matchesActiveMatrix
    }
    return meta.schemeYears.includes(schemeFilter)
  })

  const options: OpenBookOption[] = filteredCourses.map((c) => {
    const meta = metaByCourseId.get(c.id)!
    const deptFolder = inferCourseDepartment(c)
    const schemeTag = meta.primaryScheme ? `${meta.primaryScheme}S` : null
    const semTag = meta.primarySemester ? `S${meta.primarySemester}` : inferCourseSemBadge(c.course_code)
    const folder =
      groupWithSchemePrefix && meta.primaryScheme
        ? `${meta.primaryScheme} Scheme · ${deptFolder}`
        : deptFolder
    const badgeParts = [
      schemeTag,
      semTag,
      c.course_type,
      c.default_credits ? `${c.default_credits}Cr` : null,
    ].filter(Boolean)
    return {
      value: c.id,
      label: `${c.course_code} — ${c.title}`,
      sublabel: deptFolder,
      folder,
      badge: badgeParts.join(' · ') || undefined,
      searchText: `${c.course_code} ${c.title} ${deptFolder} ${schemeTag ?? ''} ${semTag ?? ''} ${c.course_type ?? ''}`.toLowerCase(),
    }
  })

  return {
    filteredCourses,
    metaByCourseId,
    options,
    availableSchemes: Array.from(allSchemesSet).sort((a, b) => b - a),
  }
}

export function useAcademicSchemeMatrix(
  institutionId: string | null | undefined,
  academicYear: string,
  term: 'ODD' | 'EVEN'
) {
  const defaults = buildDefaultSchemeMatrix(academicYear, term)
  return useQuery<{ rows: SchemeMatrixEntry[]; isCustomSaved: boolean }>({
    queryKey: ['academic_scheme_matrix', institutionId, academicYear, term],
    enabled: Boolean(institutionId && academicYear),
    staleTime: 60_000,
    placeholderData: { rows: defaults, isCustomSaved: false },
    queryFn: async () => {
      const { data, error } = await supabase
        .from('academic_scheme_matrix')
        .select('id, program_level, semester_number, scheme_year, cohort_label, is_active')
        .eq('institution_id', institutionId!)
        .eq('academic_year', academicYear)
        .eq('term', term)
        .eq('is_active', true)
        .order('program_level', { ascending: true })
        .order('semester_number', { ascending: true })
      if (error || !data || data.length === 0) {
        return { rows: defaults, isCustomSaved: false }
      }
      return {
        rows: data.map((r) => ({
          id: r.id as string,
          program_level: String(r.program_level),
          semester_number: Number(r.semester_number),
          scheme_year: Number(r.scheme_year),
          cohort_label: String(r.cohort_label ?? ''),
          is_active: Boolean(r.is_active),
        })),
        isCustomSaved: true,
      }
    },
  })
}

export function useCourseSchemeMappings(institutionId: string | null | undefined) {
  return useQuery({
    queryKey: ['course_scheme_mappings', institutionId],
    enabled: Boolean(institutionId),
    staleTime: 120_000,
    queryFn: async () => {
      const rows = await fetchAllRows<Record<string, unknown>>((from, to) =>
        supabase
          .from('curriculum_courses')
          .select(
            'course_id, academic_periods(sequence_number), curricula(scheme_batch, program_id, programs(code, program_level, academic_unit_id))'
          )
          .eq('institution_id', institutionId!)
          .range(from, to)
      )
      const map = new Map<string, CourseSchemeMapping[]>()
      for (const row of rows) {
        const courseId = row.course_id as string | null
        if (!courseId) continue
        const perRaw = row.academic_periods as { sequence_number?: number } | Array<{ sequence_number?: number }> | null
        const per = Array.isArray(perRaw) ? perRaw[0] : perRaw
        const curRaw = row.curricula as
          | {
              scheme_batch?: number | null
              program_id?: string | null
              programs?:
                | { code?: string; program_level?: string; academic_unit_id?: string | null }
                | Array<{ code?: string; program_level?: string; academic_unit_id?: string | null }>
                | null
            }
          | Array<{
              scheme_batch?: number | null
              program_id?: string | null
              programs?:
                | { code?: string; program_level?: string; academic_unit_id?: string | null }
                | Array<{ code?: string; program_level?: string; academic_unit_id?: string | null }>
                | null
            }>
          | null
        const cur = Array.isArray(curRaw) ? curRaw[0] : curRaw
        const normScheme = normalizeSchemeYear(cur?.scheme_batch)
        if (!cur || normScheme === null) continue
        const progRaw = cur.programs
        const prog = Array.isArray(progRaw) ? progRaw[0] : progRaw

        const entry: CourseSchemeMapping = {
          course_id: courseId,
          scheme_year: normScheme,
          semester_number: per?.sequence_number ? Number(per.sequence_number) : null,
          program_id: cur.program_id ?? null,
          program_code: prog?.code ?? null,
          program_level: (prog?.program_level ?? 'UG').toUpperCase(),
          academic_unit_id: prog?.academic_unit_id ?? null,
        }
        const list = map.get(courseId) ?? []
        list.push(entry)
        map.set(courseId, list)
      }
      return map
    },
  })
}
