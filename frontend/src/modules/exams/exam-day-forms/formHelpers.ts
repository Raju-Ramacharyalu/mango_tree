import type { ExamSeatAllotmentItem } from '@/types/exams'

export type FormBPaginationMode = 'AUTO_ROOM' | 'FIXED_ROWS'

export interface FormARollupRow {
  key: string
  effective_course_code: string
  course_title: string
  program_code: string
  program_name: string
  is_omr_exam: boolean
  total: number
  presentUsns: string[]
  absentUsns: string[]
  malpracticeUsns: string[]
  roomList: string[]
  seats: ExamSeatAllotmentItem[]
}

export interface FormBSheetChunk {
  room_number: string
  block_name: string | null
  effective_course_code: string
  course_title: string
  program_code: string
  program_name: string
  sheetIndex: number
  sheetTotal: number
  roomPartIndex: number
  roomPartTotal: number
  firstUsn: string
  lastUsn: string
  seats: ExamSeatAllotmentItem[]
}

export function pad2(n: number): string {
  return String(Math.max(0, Math.floor(n))).padStart(2, '0')
}

export function formatExamDateDmy(isoDate: string | null | undefined): string {
  const s = String(isoDate ?? '').trim()
  const m = s.match(/^(\d{4})-(\d{2})-(\d{2})/)
  if (!m) return s || '—'
  return `${m[3]}-${m[2]}-${m[1]}`
}

export function formatExamMonthYear(isoDate: string | null | undefined): string {
  const s = String(isoDate ?? '').trim()
  const m = s.match(/^(\d{4})-(\d{2})/)
  if (!m) return s || ''
  return `${m[2]}/${m[1]}`
}

export function defaultExamTimeForSession(sessionCode: string | null | undefined): string {
  const up = String(sessionCode ?? '').trim().toUpperCase()
  if (up === 'FN' || up === 'MORNING' || up === 'AM') return '09:30 AM to 12:30 PM'
  if (up === 'AN' || up === 'AFTERNOON' || up === 'PM') return '02:00 PM to 05:00 PM'
  return '02:00 PM to 05:00 PM'
}

export function inferSemesterFromCourseCode(courseCode: string): string {
  const clean = String(courseCode ?? '').trim().toUpperCase()
  const m = clean.match(/(\d)\d{2}[A-Z]?$/)
  if (m) return pad2(Number(m[1]))
  const m2 = clean.match(/[A-Z]+(\d)\d{2}/)
  if (m2) return pad2(Number(m2[1]))
  return '—'
}

export function inferDegreeLabel(programName: string, programCode: string): string {
  const hay = `${programName} ${programCode}`.toUpperCase()
  if (hay.includes('MBA') || hay.includes('BUSINESS ADMINISTRATION')) return 'MBA'
  if (hay.includes('MCA') || hay.includes('COMPUTER APPLICATION')) return 'MCA'
  if (hay.includes('M.TECH') || hay.includes('MTECH') || hay.startsWith('M.')) return 'M.Tech'
  if (hay.includes('B.ARCH') || hay.includes('ARCHITECTURE')) return 'B.Arch'
  return 'B.E.'
}

export function parseBulkUsnList(raw: string): string[] {
  const tokens = String(raw ?? '')
    .toUpperCase()
    .split(/[\s,;|]+/)
    .map((t) => t.trim())
    .filter(Boolean)
  return Array.from(new Set(tokens))
}

export function reconcileSessionAttendance(params: {
  seats: ExamSeatAllotmentItem[]
  absentText: string
  malpracticeText: string
}): {
  presentIds: string[]
  absentIds: string[]
  malpracticeIds: string[]
  unmatchedAbsent: string[]
  unmatchedMalpractice: string[]
  overlapUsns: string[]
} {
  const absentList = parseBulkUsnList(params.absentText)
  const malpList = parseBulkUsnList(params.malpracticeText)
  const absentSet = new Set(absentList)
  const malpSet = new Set(malpList)

  const sessionUsnSet = new Set(params.seats.map((s) => s.student_reg_no.trim().toUpperCase()))
  const unmatchedAbsent = absentList.filter((u) => !sessionUsnSet.has(u))
  const unmatchedMalpractice = malpList.filter((u) => !sessionUsnSet.has(u))
  const overlapUsns = absentList.filter((u) => malpSet.has(u))

  const presentIds: string[] = []
  const absentIds: string[] = []
  const malpracticeIds: string[] = []

  for (const s of params.seats) {
    if (s.attendance_status === 'EXEMPT') continue
    const usn = s.student_reg_no.trim().toUpperCase()
    if (malpSet.has(usn)) {
      malpracticeIds.push(s.id)
    } else if (absentSet.has(usn)) {
      absentIds.push(s.id)
    } else {
      presentIds.push(s.id)
    }
  }

  return {
    presentIds,
    absentIds,
    malpracticeIds,
    unmatchedAbsent,
    unmatchedMalpractice,
    overlapUsns,
  }
}

export function groupUsnsBySeriesPrefix(usns: string[]): string[][] {
  const sorted = [...usns].sort((a, b) => a.localeCompare(b, undefined, { numeric: true }))
  const groups: string[][] = []
  let currentPrefix: string | null = null
  for (const u of sorted) {
    const pref = u.trim().toUpperCase().slice(0, 3)
    if (currentPrefix === null || pref !== currentPrefix) {
      groups.push([u])
      currentPrefix = pref
    } else {
      groups[groups.length - 1].push(u)
    }
  }
  return groups
}

export function buildFormARollup(seats: ExamSeatAllotmentItem[]): FormARollupRow[] {
  const map = new Map<
    string,
    {
      effective_course_code: string
      course_title: string
      program_code: string
      program_name: string
      is_omr_exam: boolean
      total: number
      presentUsns: string[]
      absentUsns: string[]
      malpracticeUsns: string[]
      rooms: Set<string>
      seats: ExamSeatAllotmentItem[]
    }
  >()

  for (const s of seats) {
    const key = `${s.effective_course_code}::${s.program_code}`
    const row = map.get(key) ?? {
      effective_course_code: s.effective_course_code,
      course_title: s.course_title,
      program_code: s.program_code,
      program_name: s.program_name || s.program_code,
      is_omr_exam: s.is_omr_exam,
      total: 0,
      presentUsns: [],
      absentUsns: [],
      malpracticeUsns: [],
      rooms: new Set<string>(),
      seats: [],
    }
    row.total += 1
    row.rooms.add(s.room_number)
    row.seats.push(s)
    if (s.attendance_status === 'ABSENT') {
      row.absentUsns.push(s.student_reg_no)
    } else if (s.attendance_status === 'MALPRACTICE') {
      row.malpracticeUsns.push(s.student_reg_no)
    } else if (s.attendance_status === 'PRESENT') {
      row.presentUsns.push(s.student_reg_no)
    }
    map.set(key, row)
  }

  return Array.from(map.entries())
    .map(([key, r]) => ({
      key,
      effective_course_code: r.effective_course_code,
      course_title: r.course_title,
      program_code: r.program_code,
      program_name: r.program_name,
      is_omr_exam: r.is_omr_exam,
      total: r.total,
      presentUsns: r.presentUsns.sort((a, b) => a.localeCompare(b, undefined, { numeric: true })),
      absentUsns: r.absentUsns.sort((a, b) => a.localeCompare(b, undefined, { numeric: true })),
      malpracticeUsns: r.malpracticeUsns.sort((a, b) => a.localeCompare(b, undefined, { numeric: true })),
      roomList: Array.from(r.rooms).sort((a, b) => a.localeCompare(b, undefined, { numeric: true })),
      seats: r.seats.sort((a, b) =>
        a.student_reg_no.localeCompare(b.student_reg_no, undefined, { numeric: true })
      ),
    }))
    .sort(
      (a, b) =>
        a.effective_course_code.localeCompare(b.effective_course_code) ||
        a.program_code.localeCompare(b.program_code)
    )
}

/**
 * Builds room-wise Form B sheets completely independent of evaluation bundling.
 * - AUTO_ROOM: keeps each room-course on 1 sheet whenever count <= maxRowsPerPage;
 *   if a large hall exceeds maxRowsPerPage (e.g. 40 OMR seats), splits evenly
 *   across balanced continuation sheets (20 + 20) for that room.
 * - FIXED_ROWS: slices each room-course strictly by maxRowsPerPage (e.g. 20 + 10).
 */
export function buildFormBSheetChunks(
  seats: ExamSeatAllotmentItem[],
  options: {
    mode?: FormBPaginationMode
    maxRowsPerPage?: number
  } = {}
): FormBSheetChunk[] {
  const mode: FormBPaginationMode = options.mode ?? 'AUTO_ROOM'
  const cap = Math.min(35, Math.max(10, Math.floor(options.maxRowsPerPage ?? 20)))

  const courseProgMap = new Map<string, ExamSeatAllotmentItem[]>()
  for (const s of seats) {
    const key = `${s.effective_course_code}::${s.program_code}`
    const arr = courseProgMap.get(key) ?? []
    arr.push(s)
    courseProgMap.set(key, arr)
  }

  const allChunks: FormBSheetChunk[] = []
  const sortedKeys = Array.from(courseProgMap.keys()).sort()

  for (const cpKey of sortedKeys) {
    const cpSeats = courseProgMap.get(cpKey)!
    const roomMap = new Map<string, ExamSeatAllotmentItem[]>()
    for (const s of cpSeats) {
      const arr = roomMap.get(s.room_number) ?? []
      arr.push(s)
      roomMap.set(s.room_number, arr)
    }
    const sortedRooms = Array.from(roomMap.keys()).sort((a, b) =>
      a.localeCompare(b, undefined, { numeric: true })
    )

    const cpChunks: Array<Omit<FormBSheetChunk, 'sheetIndex' | 'sheetTotal'>> = []
    for (const rm of sortedRooms) {
      const rmSeats = roomMap
        .get(rm)!
        .sort((a, b) => a.student_reg_no.localeCompare(b.student_reg_no, undefined, { numeric: true }))

      const roomPartTotal = Math.max(1, Math.ceil(rmSeats.length / cap))
      const sliceSize =
        mode === 'AUTO_ROOM' && rmSeats.length > cap
          ? Math.ceil(rmSeats.length / roomPartTotal)
          : cap

      let roomPartIndex = 1
      for (let i = 0; i < rmSeats.length; i += sliceSize) {
        const slice = rmSeats.slice(i, i + sliceSize)
        const first = slice[0]
        cpChunks.push({
          room_number: first.room_number,
          block_name: first.block_name,
          effective_course_code: first.effective_course_code,
          course_title: first.course_title,
          program_code: first.program_code,
          program_name: first.program_name || first.program_code,
          roomPartIndex,
          roomPartTotal,
          firstUsn: slice[0]?.student_reg_no ?? '—',
          lastUsn: slice[slice.length - 1]?.student_reg_no ?? '—',
          seats: slice,
        })
        roomPartIndex += 1
      }
    }

    const totalSheets = cpChunks.length
    cpChunks.forEach((chunk, idx) => {
      allChunks.push({
        ...chunk,
        sheetIndex: idx + 1,
        sheetTotal: totalSheets,
      })
    })
  }

  return allChunks
}
