import { Fragment, useEffect, useMemo, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  ClipboardCheck,
  Download,
  FileSpreadsheet,
  FileText,
  LayoutGrid,
  Lock,
  Printer,
  Save,
  Unlock,
} from 'lucide-react'
import { supabase, fetchAllRows } from '@/services/supabase'
import { OpenBookSelect, type OpenBookOption } from '@/components/OpenBookSelect'
import { useAppStore } from '@/app/useAppStore'
import type {
  AttendanceStatus,
  ExamCycle,
  ExamRoomAllotmentRun,
  ExamSeatAllotmentItem,
  ExamSessionCode,
} from '@/types/exams'
import { cleanRoomNumber } from './allocationEngine'
import {
  fetchInstitutionBranding,
  openBrandedPrintWindow,
  renderBrandedHeaderHtml,
  renderSignatureBlockHtml,
  renderWatermarkHtml,
  signPrivateAssets,
} from './printBranding'
import {
  buildFormARollup,
  buildFormBSheetChunks,
  defaultExamTimeForSession,
  pad2,
  reconcileSessionAttendance,
  type FormBPaginationMode,
} from './exam-day-forms/formHelpers'
import { printOfficialFormA, printOfficialFormB } from './exam-day-forms/formPrint'
import { cn } from '@/utils/cn'

interface Props {
  institutionId: string
  institutionName: string
  cycle: ExamCycle | null
  canManage: boolean
}

type DocSubTab = 'FORM_B' | 'FORM_A' | 'QPDS' | 'POSTERS'

function unwrap<T>(val: T | T[] | null | undefined): T | null {
  if (!val) return null
  return Array.isArray(val) ? (val[0] ?? null) : val
}

function escapeHtml(val: string | number | null | undefined): string {
  return String(val ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

function escapeCsvCell(val: string | number | null | undefined): string {
  const s = String(val ?? '').trim()
  if (/[",\n\r]/.test(s)) return `"${s.replace(/"/g, '""')}"`
  return s
}

function downloadCsv(filename: string, headers: string[], rows: Array<Array<string | number>>) {
  const csvBody = [headers, ...rows].map((line) => line.map(escapeCsvCell).join(',')).join('\r\n')
  const blob = new Blob(['\uFEFF' + csvBody], { type: 'text/csv;charset=utf-8;' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  a.click()
  URL.revokeObjectURL(url)
}

const ATTENDANCE_STYLES: Record<AttendanceStatus, string> = {
  PRESENT: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  ABSENT: 'bg-red-50 text-red-700 border-red-200',
  MALPRACTICE: 'bg-amber-50 text-amber-800 border-amber-300',
  EXEMPT: 'bg-slate-100 text-slate-600 border-slate-200',
}

interface SavedFormBPrefs {
  mode: FormBPaginationMode
  maxRows: number
  padBlankRows: boolean
}

function loadFormBPrefs(institutionId: string): SavedFormBPrefs {
  try {
    const raw = window.localStorage.getItem(`mt_formb_prefs_${institutionId}`)
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<SavedFormBPrefs>
      return {
        mode: parsed.mode === 'FIXED_ROWS' ? 'FIXED_ROWS' : 'AUTO_ROOM',
        maxRows: Math.min(35, Math.max(10, Number(parsed.maxRows) || 20)),
        padBlankRows: parsed.padBlankRows !== undefined ? Boolean(parsed.padBlankRows) : true,
      }
    }
  } catch {
    // ignore storage errors
  }
  return { mode: 'AUTO_ROOM', maxRows: 20, padBlankRows: true }
}

export function ExamDayFormsTab({ institutionId, institutionName, cycle, canManage }: Props) {
  const queryClient = useQueryClient()
  const { session } = useAppStore()

  const initialPrefs = useMemo(() => loadFormBPrefs(institutionId), [institutionId])

  const [subTab, setSubTab] = useState<DocSubTab>('FORM_B')
  const [selectedRunId, setSelectedRunId] = useState('')
  const [roomFilter, setRoomFilter] = useState('ALL')
  const [qpExtraPerRoom, setQpExtraPerRoom] = useState('1')
  const [examTimeLabel, setExamTimeLabel] = useState('02:00 PM to 05:00 PM')
  const [formBMode, setFormBMode] = useState<FormBPaginationMode>(initialPrefs.mode)
  const [formBMaxRows, setFormBMaxRows] = useState(String(initialPrefs.maxRows))
  const [formBPadBlankRows, setFormBPadBlankRows] = useState(initialPrefs.padBlankRows)
  const [printFormADuplicate, setPrintFormADuplicate] = useState(false)
  const [absentBulkText, setAbsentBulkText] = useState('')
  const [malpBulkText, setMalpBulkText] = useState('')
  const [expandedFormAKey, setExpandedFormAKey] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)

  useEffect(() => {
    try {
      const maxRows = Math.min(35, Math.max(10, Number(formBMaxRows) || 20))
      window.localStorage.setItem(
        `mt_formb_prefs_${institutionId}`,
        JSON.stringify({ mode: formBMode, maxRows, padBlankRows: formBPadBlankRows })
      )
    } catch {
      // ignore storage errors
    }
  }, [institutionId, formBMode, formBMaxRows, formBPadBlankRows])

  const { data: runs = [] } = useQuery<ExamRoomAllotmentRun[]>({
    queryKey: ['exam_allotment_runs', institutionId, cycle?.id],
    enabled: Boolean(cycle?.id),
    queryFn: async () => {
      const { data, error } = await supabase
        .from('exam_room_allotment_runs')
        .select('*')
        .eq('institution_id', institutionId)
        .eq('exam_cycle_id', cycle!.id)
        .order('exam_date', { ascending: true })
        .order('session_code', { ascending: true })
      if (error) throw error
      return (data ?? []) as ExamRoomAllotmentRun[]
    },
  })

  const activeRun = useMemo(() => {
    if (selectedRunId) return runs.find((r) => r.id === selectedRunId) ?? runs[0] ?? null
    return runs[0] ?? null
  }, [runs, selectedRunId])

  useEffect(() => {
    if (activeRun) {
      setExamTimeLabel(defaultExamTimeForSession(activeRun.session_code))
      setExpandedFormAKey(null)
    }
  }, [activeRun?.id, activeRun?.session_code])

  const { data: seats = [], isLoading } = useQuery<ExamSeatAllotmentItem[]>({
    queryKey: ['exam_seat_allotments', institutionId, cycle?.id, activeRun?.id],
    enabled: Boolean(activeRun?.id),
    queryFn: async () => {
      const data = await fetchAllRows<Record<string, unknown>>((from, to) =>
        supabase
          .from('exam_seat_allotments')
          .select(`
            id, institution_id, exam_cycle_id, allotment_run_id, room_id, exam_date, session_code,
            seat_number, seat_label, student_id, registration_id, registration_course_id,
            course_id, program_id, effective_course_code, is_omr_exam,
            attendance_status, booklet_number, remarks,
            exam_rooms (room_number, room_name, block_name, floor_label, remarks),
            students (registration_number, full_name),
            course_catalog (course_code, title),
            programs (code, name)
          `)
          .eq('institution_id', institutionId)
          .eq('allotment_run_id', activeRun!.id)
          .order('seat_number', { ascending: true })
          .order('id', { ascending: true })
          .range(from, to)
      )

      return (data ?? [])
        .map((row) => {
          const rm = unwrap(
            row.exam_rooms as
              | { room_number: string; room_name: string | null; block_name: string | null; floor_label: string | null; remarks: string | null }
              | Array<{ room_number: string; room_name: string | null; block_name: string | null; floor_label: string | null; remarks: string | null }>
              | null
          )
          const stu = unwrap(
            row.students as
              | { registration_number: string; full_name: string }
              | Array<{ registration_number: string; full_name: string }>
              | null
          )
          const cc = unwrap(
            row.course_catalog as
              | { course_code: string; title: string }
              | Array<{ course_code: string; title: string }>
              | null
          )
          const prog = unwrap(
            row.programs as { code: string; name: string } | Array<{ code: string; name: string }> | null
          )
          return {
            id: row.id as string,
            institution_id: row.institution_id as string,
            exam_cycle_id: row.exam_cycle_id as string,
            allotment_run_id: row.allotment_run_id as string,
            room_id: row.room_id as string,
            room_number: cleanRoomNumber(rm?.room_number ?? '—'),
            room_name: rm?.room_name ?? null,
            block_name: rm?.block_name ?? null,
            floor_label: rm?.floor_label ?? null,
            room_remarks: rm?.remarks ?? null,
            exam_date: row.exam_date as string,
            session_code: row.session_code as ExamSessionCode,
            seat_number: Number(row.seat_number),
            seat_label: row.seat_label as string,
            student_id: row.student_id as string,
            student_reg_no: stu?.registration_number ?? '—',
            student_name: stu?.full_name ?? '—',
            registration_id: row.registration_id as string,
            registration_course_id: row.registration_course_id as string,
            course_id: row.course_id as string,
            course_code: cc?.course_code ?? '—',
            course_title: cc?.title ?? '—',
            effective_course_code: row.effective_course_code as string,
            program_id: row.program_id as string,
            program_code: prog?.code ?? '—',
            program_name: prog?.name ?? '—',
            is_omr_exam: Boolean(row.is_omr_exam),
            attendance_status: row.attendance_status as AttendanceStatus,
            booklet_number: (row.booklet_number as string | null) ?? null,
            remarks: (row.remarks as string | null) ?? null,
          }
        })
        .sort((a, b) => {
          const rCmp = a.room_number.localeCompare(b.room_number, undefined, { numeric: true })
          if (rCmp !== 0) return rCmp
          return a.seat_number - b.seat_number
        })
    },
  })

  const dbAbsentStr = useMemo(
    () =>
      seats
        .filter((s) => s.attendance_status === 'ABSENT')
        .map((s) => s.student_reg_no)
        .sort((a, b) => a.localeCompare(b, undefined, { numeric: true }))
        .join(', '),
    [seats]
  )
  const dbMalpStr = useMemo(
    () =>
      seats
        .filter((s) => s.attendance_status === 'MALPRACTICE')
        .map((s) => s.student_reg_no)
        .sort((a, b) => a.localeCompare(b, undefined, { numeric: true }))
        .join(', '),
    [seats]
  )

  useEffect(() => {
    setAbsentBulkText(dbAbsentStr)
    setMalpBulkText(dbMalpStr)
  }, [activeRun?.id, dbAbsentStr, dbMalpStr])

  const bulkPreview = useMemo(
    () =>
      reconcileSessionAttendance({
        seats,
        absentText: absentBulkText,
        malpracticeText: malpBulkText,
      }),
    [seats, absentBulkText, malpBulkText]
  )

  const updateSeatMutation = useMutation({
    mutationFn: async (patch: { id: string; attendance_status?: AttendanceStatus; booklet_number?: string | null }) => {
      const updateObj: Record<string, unknown> = {
        marked_by: session?.user.id ?? null,
        marked_at: new Date().toISOString(),
        updated_by: session?.user.id ?? null,
      }
      if (patch.attendance_status !== undefined) updateObj.attendance_status = patch.attendance_status
      if (patch.booklet_number !== undefined) updateObj.booklet_number = patch.booklet_number

      const { error } = await supabase.from('exam_seat_allotments').update(updateObj).eq('id', patch.id)
      if (error) throw error
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['exam_seat_allotments', institutionId, cycle?.id, activeRun?.id] })
    },
  })

  const saveBulkAttendanceMutation = useMutation({
    mutationFn: async () => {
      if (!activeRun) throw new Error('Select a session first.')
      const rec = reconcileSessionAttendance({
        seats,
        absentText: absentBulkText,
        malpracticeText: malpBulkText,
      })

      const stamp = {
        marked_by: session?.user.id ?? null,
        marked_at: new Date().toISOString(),
        updated_by: session?.user.id ?? null,
      }

      const updateChunked = async (ids: string[], status: AttendanceStatus) => {
        const chunkSize = 200
        for (let i = 0; i < ids.length; i += chunkSize) {
          const { error } = await supabase
            .from('exam_seat_allotments')
            .update({ ...stamp, attendance_status: status })
            .in('id', ids.slice(i, i + chunkSize))
          if (error) throw error
        }
      }

      await updateChunked(rec.presentIds, 'PRESENT')
      await updateChunked(rec.absentIds, 'ABSENT')
      await updateChunked(rec.malpracticeIds, 'MALPRACTICE')
      return rec
    },
    onSuccess: (rec) => {
      queryClient.invalidateQueries({ queryKey: ['exam_seat_allotments', institutionId, cycle?.id, activeRun?.id] })
      const warnParts: string[] = []
      if (rec.unmatchedAbsent.length > 0) {
        warnParts.push(`Ignored ${rec.unmatchedAbsent.length} unknown Absent USN(s): ${rec.unmatchedAbsent.join(', ')}`)
      }
      if (rec.unmatchedMalpractice.length > 0) {
        warnParts.push(
          `Ignored ${rec.unmatchedMalpractice.length} unknown MPC USN(s): ${rec.unmatchedMalpractice.join(', ')}`
        )
      }
      setNotice(
        `Saved Form A attendance: ${rec.presentIds.length} Present, ${rec.absentIds.length} Absent (AB), ${rec.malpracticeIds.length} Malpractice (MPC).` +
          (warnParts.length > 0 ? ` ${warnParts.join(' · ')}` : '')
      )
    },
    onError: (err) => {
      setNotice(err instanceof Error ? err.message : 'Failed to save AB / MPC attendance')
    },
  })

  const isRunLocked = activeRun?.status === 'LOCKED'

  const toggleFormALockMutation = useMutation({
    mutationFn: async (nextLocked: boolean) => {
      if (!activeRun) return
      const { error } = await supabase
        .from('exam_room_allotment_runs')
        .update({
          status: nextLocked ? 'LOCKED' : 'PUBLISHED',
          updated_by: session?.user.id ?? null,
        })
        .eq('id', activeRun.id)
      if (error) throw error
    },
    onSuccess: (_data, nextLocked) => {
      queryClient.invalidateQueries({ queryKey: ['exam_allotment_runs', institutionId, cycle?.id] })
      queryClient.invalidateQueries({ queryKey: ['exam_bundle_sources', institutionId, cycle?.id] })
      setNotice(
        nextLocked
          ? 'Form A locked — AB & MPC counts are frozen. Bundle coding in Bundles & Decoding runs independently by Course & Branch.'
          : 'Form A unlocked — you can now revise Absent (AB) and Malpractice (MPC) entries.'
      )
    },
  })

  const runOptions = useMemo<OpenBookOption[]>(
    () =>
      runs.map((r) => ({
        value: r.id,
        label: `${r.exam_date} · ${r.session_code} (${r.total_students} seats / ${r.total_rooms_used} rooms)`,
        folder: r.status === 'LOCKED' ? 'Locked Form A Sessions' : 'Active / Published Sessions',
        badge: r.status,
        searchText: `${r.exam_date} ${r.session_code} ${r.status}`.toLowerCase(),
      })),
    [runs]
  )

  const roomNumbers = useMemo(() => {
    return Array.from(new Set(seats.map((s) => s.room_number))).sort((a, b) =>
      a.localeCompare(b, undefined, { numeric: true })
    )
  }, [seats])

  const roomFilterOptions = useMemo<OpenBookOption[]>(() => {
    const blockByRoom = new Map<string, string>()
    for (const s of seats) {
      if (!blockByRoom.has(s.room_number)) {
        blockByRoom.set(s.room_number, s.block_name ? `Block: ${s.block_name}` : 'Examination Halls')
      }
    }
    return [
      {
        value: 'ALL',
        label: `All Rooms (${roomNumbers.length})`,
        folder: 'All Examination Halls',
        searchText: 'all rooms',
      },
      ...roomNumbers.map((rm) => ({
        value: rm,
        label: `Room ${rm}`,
        folder: blockByRoom.get(rm) ?? 'Examination Halls',
        searchText: `room ${rm} ${blockByRoom.get(rm) ?? ''}`.toLowerCase(),
      })),
    ]
  }, [roomNumbers, seats])

  const sheetModeOptions = useMemo<OpenBookOption[]>(
    () => [
      {
        value: 'AUTO_ROOM',
        label: 'Auto-Fit Room (Balanced Overflow)',
        folder: 'Form B Sheet Pagination',
      },
      {
        value: 'FIXED_ROWS',
        label: 'Fixed Rows / Sheet',
        folder: 'Form B Sheet Pagination',
      },
    ],
    []
  )

  const effectiveCourses = useMemo(() => {
    const map = new Map<string, { code: string; title: string; isOmr: boolean }>()
    for (const s of seats) {
      if (!map.has(s.effective_course_code)) {
        map.set(s.effective_course_code, {
          code: s.effective_course_code,
          title: s.course_title,
          isOmr: s.is_omr_exam,
        })
      }
    }
    return Array.from(map.values()).sort((a, b) => a.code.localeCompare(b.code))
  }, [seats])

  const formBSeats = useMemo(() => {
    return seats.filter((s) => roomFilter === 'ALL' || s.room_number === roomFilter)
  }, [seats, roomFilter])

  const resolvedFormBMaxRows = useMemo(
    () => Math.min(35, Math.max(10, Number(formBMaxRows) || 20)),
    [formBMaxRows]
  )

  const formBChunks = useMemo(
    () =>
      buildFormBSheetChunks(formBSeats, {
        mode: formBMode,
        maxRowsPerPage: resolvedFormBMaxRows,
      }),
    [formBSeats, formBMode, resolvedFormBMaxRows]
  )
  const formARows = useMemo(() => buildFormARollup(seats), [seats])

  const qpdsData = useMemo(() => {
    const extra = Math.max(0, Number(qpExtraPerRoom) || 0)
    const rows = roomNumbers.map((rm) => {
      const roomSeats = seats.filter((s) => s.room_number === rm)
      const meta = roomSeats[0]
      const counts: Record<string, number> = {}
      let roomTotal = 0
      let roomIndentTotal = 0
      for (const c of effectiveCourses) {
        const cnt = roomSeats.filter((s) => s.effective_course_code === c.code).length
        counts[c.code] = cnt
        roomTotal += cnt
        if (cnt > 0) roomIndentTotal += cnt + extra
      }
      return {
        room_number: rm,
        block_floor: [meta?.block_name, meta?.floor_label].filter(Boolean).join(' · '),
        remarks: meta?.room_remarks ?? '',
        counts,
        roomTotal,
        roomIndentTotal,
      }
    })

    const colTotals: Record<string, { appearing: number; indent: number }> = {}
    for (const c of effectiveCourses) {
      let appearing = 0
      let indent = 0
      for (const r of rows) {
        const cnt = r.counts[c.code] ?? 0
        appearing += cnt
        if (cnt > 0) indent += cnt + extra
      }
      colTotals[c.code] = { appearing, indent }
    }

    return { extra, rows, colTotals }
  }, [roomNumbers, seats, effectiveCourses, qpExtraPerRoom])

  const posterRooms = useMemo(() => {
    return roomNumbers
      .filter((rm) => roomFilter === 'ALL' || rm === roomFilter)
      .map((rm) => {
        const roomSeats = seats.filter((s) => s.room_number === rm)
        const meta = roomSeats[0]
        const blockMap = new Map<
          string,
          { course: string; title: string; program: string; isOmr: boolean; usns: string[] }
        >()
        for (const s of roomSeats) {
          const key = `${s.effective_course_code}::${s.program_code}`
          const entry = blockMap.get(key) ?? {
            course: s.effective_course_code,
            title: s.course_title,
            program: s.program_code,
            isOmr: s.is_omr_exam,
            usns: [],
          }
          entry.usns.push(s.student_reg_no)
          blockMap.set(key, entry)
        }
        const blocks = Array.from(blockMap.values()).map((b) => {
          const sorted = [...b.usns].sort((x, y) => x.localeCompare(y, undefined, { numeric: true }))
          return {
            ...b,
            count: sorted.length,
            firstUsn: sorted[0] ?? '—',
            lastUsn: sorted[sorted.length - 1] ?? '—',
          }
        })
        return {
          room_number: rm,
          block_floor: [meta?.block_name, meta?.floor_label].filter(Boolean).join(' · '),
          remarks: meta?.room_remarks ?? '',
          total: roomSeats.length,
          blocks,
          seats: roomSeats,
        }
      })
  }, [roomNumbers, seats, roomFilter])

  const handlePrintFormB = async () => {
    if (!cycle || !activeRun || formBChunks.length === 0) return
    await printOfficialFormB({
      institutionId,
      institutionName,
      cycle,
      run: activeRun,
      chunks: formBChunks,
      examTimeLabel,
      targetRowsPerSheet: resolvedFormBMaxRows,
      padBlankRows: formBPadBlankRows,
    })
  }

  const handlePrintFormA = async () => {
    if (!cycle || !activeRun || formARows.length === 0) return
    await printOfficialFormA({
      institutionId,
      institutionName,
      cycle,
      run: activeRun,
      rows: formARows,
      examTimeLabel,
      inDuplicate: printFormADuplicate,
    })
  }

  const printQpds = async () => {
    if (!cycle || !activeRun) return
    const branding = await fetchInstitutionBranding(institutionId, institutionName)
    const sigs = await signPrivateAssets([branding.coe_signature_path])
    const coeSigUrl = branding.coe_signature_path ? sigs.get(branding.coe_signature_path) : null

    const extra = qpdsData.extra
    const html = `
      ${renderBrandedHeaderHtml(
        branding,
        'ROOM-WISE QUESTION PAPER DISTRIBUTION STATEMENT (QPDS)',
        `${cycle.name} (${cycle.code}) · Date: ${activeRun.exam_date} (${activeRun.session_code}) · Buffer: +${extra} copy/course/room`
      )}
      <table>
        <thead>
          <tr>
            <th>Room</th>
            <th>Block / Floor</th>
            ${effectiveCourses.map((c) => `<th style="text-align:center">${escapeHtml(c.code)}${c.isOmr ? '<br/>(OMR)' : ''}</th>`).join('')}
            <th style="text-align:center">Appearing</th>
            <th style="text-align:center">QP Indent</th>
            <th style="width:110px">Invigilator Sign</th>
          </tr>
        </thead>
        <tbody>
          ${qpdsData.rows
            .map(
              (r) => `<tr>
                <td><strong>${escapeHtml(r.room_number)}</strong></td>
                <td>${escapeHtml(r.block_floor || '—')}</td>
                ${effectiveCourses
                  .map((c) => {
                    const cnt = r.counts[c.code] ?? 0
                    return `<td style="text-align:center">${cnt > 0 ? (extra > 0 ? `${cnt} (+${extra})` : `${cnt}`) : '—'}</td>`
                  })
                  .join('')}
                <td style="text-align:center;font-weight:700">${r.roomTotal}</td>
                <td style="text-align:center;font-weight:700">${r.roomIndentTotal}</td>
                <td></td>
              </tr>`
            )
            .join('')}
          <tr style="font-weight:700;background:#f8fafc">
            <td colspan="2" style="text-align:right">Total Appearing / Total QP Indent</td>
            ${effectiveCourses
              .map(
                (c) =>
                  `<td style="text-align:center">${qpdsData.colTotals[c.code].appearing} / ${qpdsData.colTotals[c.code].indent}</td>`
              )
              .join('')}
            <td style="text-align:center">${qpdsData.rows.reduce((s, r) => s + r.roomTotal, 0)}</td>
            <td style="text-align:center">${qpdsData.rows.reduce((s, r) => s + r.roomIndentTotal, 0)}</td>
            <td></td>
          </tr>
        </tbody>
      </table>
      <div class="signatures">
        ${renderSignatureBlockHtml('QP Custodian', null)}
        ${renderSignatureBlockHtml('Deputy Chief Superintendent', null)}
        ${renderSignatureBlockHtml('Controller of Examinations (COE)', coeSigUrl)}
      </div>`

    openBrandedPrintWindow({
      title: `${cycle.code}_${activeRun.exam_date}_QPDS`,
      landscape: true,
      branding,
      watermarkMode: 'fixed',
      bodyHtml: html,
    })
  }

  const printRoomPosters = async () => {
    if (!cycle || !activeRun) return
    const branding = await fetchInstitutionBranding(institutionId, institutionName)

    const pages = posterRooms
      .map(
        (rm) => `<section class="page">
          ${renderWatermarkHtml(branding, 'per-page')}
          <div class="poster-box doc-body">
            ${renderBrandedHeaderHtml(
              branding,
              `EXAMINATION SEATING CHART — ${cycle.name} (${cycle.code})`,
              `Date: ${activeRun.exam_date} · Session: ${activeRun.session_code}`
            )}
            <div class="poster-room">ROOM NO: ${escapeHtml(rm.room_number)}</div>
            <div class="poster-sub">${escapeHtml(rm.block_floor || 'Examination Hall')}${rm.remarks ? ` · ${escapeHtml(rm.remarks)}` : ''}</div>
            <table>
              <thead>
                <tr>
                  <th>Course Code</th>
                  <th>Course Title</th>
                  <th style="width:70px;text-align:center">Branch</th>
                  <th style="width:120px;text-align:center">From USN</th>
                  <th style="width:120px;text-align:center">To USN</th>
                  <th style="width:65px;text-align:center">Count</th>
                </tr>
              </thead>
              <tbody>
                ${rm.blocks
                  .map(
                    (b) => `<tr>
                      <td><strong>${escapeHtml(b.course)}</strong>${b.isOmr ? ' (OMR)' : ''}</td>
                      <td>${escapeHtml(b.title)}</td>
                      <td style="text-align:center;font-weight:600">${escapeHtml(b.program)}</td>
                      <td style="text-align:center;font-family:monospace;font-weight:700">${escapeHtml(b.firstUsn)}</td>
                      <td style="text-align:center;font-family:monospace;font-weight:700">${escapeHtml(b.lastUsn)}</td>
                      <td style="text-align:center;font-weight:700">${b.count}</td>
                    </tr>`
                  )
                  .join('')}
                <tr style="background:#f8fafc;font-weight:700">
                  <td colspan="5" style="text-align:right">Total Candidates in Room ${escapeHtml(rm.room_number)}</td>
                  <td style="text-align:center">${rm.total}</td>
                </tr>
              </tbody>
            </table>
            <p style="font-size:10px;color:#475569;margin-top:12px">
              Candidates must occupy their allotted seat numbers 15 minutes before the commencement of examination.
            </p>
          </div>
        </section>`
      )
      .join('')

    openBrandedPrintWindow({
      title: `${cycle.code}_${activeRun.exam_date}_RoomPosters`,
      landscape: false,
      branding,
      watermarkMode: 'per-page',
      extraCss: `
        .poster-box { border: 2px solid #1e293b; padding: 14px; }
        .poster-room { font-size: 28px; font-weight: 800; text-align: center; margin: 10px 0 4px; letter-spacing: 0.5px; }
        .poster-sub { text-align: center; font-size: 13px; color: #334155; margin-bottom: 14px; }
      `,
      bodyHtml: pages,
    })
  }

  if (!cycle) {
    return (
      <div className="rounded-lg border border-amber-200 bg-amber-50 p-6 text-center text-sm text-amber-800">
        Select an Exam Cycle to manage Form B, Form A, QPDS, and Room Posters.
      </div>
    )
  }

  if (runs.length === 0) {
    return (
      <div className="rounded-lg border border-amber-200 bg-amber-50 p-6 text-center text-sm text-amber-800">
        No saved Room Allotments found for <strong>{cycle.code}</strong> yet. Generate and save a session in the{' '}
        <strong>Room Allotments</strong> tab first.
      </div>
    )
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold text-slate-900">Exam-Day Forms &amp; Room-Wise QPDS</h2>
          <p className="text-xs text-slate-500">
            Print blank <strong>Form B</strong> room sheets before the exam; record <strong>AB / MPC</strong> in{' '}
            <strong>Form A</strong> after collecting signed Form B sheets. Answer-script bundling is handled independently in{' '}
            <strong>Bundles &amp; Decoding</strong>.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <OpenBookSelect
            value={activeRun?.id ?? ''}
            onChange={(val) => {
              if (!val) return
              setSelectedRunId(val)
              setRoomFilter('ALL')
            }}
            options={runOptions}
            allowClear={false}
            className="min-w-[260px]"
            searchPlaceholder="Search exam date or session..."
          />

          <div className="inline-flex rounded-md border border-slate-300 bg-white p-0.5 text-xs">
            {(
              [
                { id: 'FORM_B', label: 'Form B (Hall Sheets)', icon: ClipboardCheck },
                { id: 'FORM_A', label: 'Form A (AB / MPC)', icon: FileText },
                { id: 'QPDS', label: 'Room QPDS', icon: FileSpreadsheet },
                { id: 'POSTERS', label: 'Room Posters', icon: LayoutGrid },
              ] as const
            ).map(({ id, label, icon: Icon }) => (
              <button
                key={id}
                type="button"
                onClick={() => setSubTab(id)}
                className={cn(
                  'inline-flex items-center gap-1 rounded px-2.5 py-1 font-medium transition',
                  subTab === id ? 'bg-indigo-600 text-white' : 'text-slate-600 hover:text-slate-900'
                )}
              >
                <Icon className="h-3.5 w-3.5" />
                {label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {notice && (
        <div className="flex items-center justify-between gap-2 rounded-md border border-indigo-200 bg-indigo-50 px-3 py-2 text-xs text-indigo-900">
          <span className="inline-flex items-center gap-1.5">
            <CheckCircle2 className="h-4 w-4 shrink-0 text-indigo-600" />
            {notice}
          </span>
          <button
            type="button"
            onClick={() => setNotice(null)}
            className="text-[11px] font-semibold text-indigo-700 hover:underline"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* FORM B: PRE-EXAM HALL SHEETS (CONFIGURABLE FOR ANY ROOM CAPACITY) */}
      {subTab === 'FORM_B' && (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 bg-white p-3">
            <div className="flex flex-wrap items-center gap-3 text-xs">
              <div className="flex items-center gap-1.5">
                <label className="font-medium text-slate-600">Room:</label>
                <OpenBookSelect
                  value={roomFilter}
                  onChange={(val) => setRoomFilter(val || 'ALL')}
                  options={roomFilterOptions}
                  allowClear={false}
                  className="min-w-[165px]"
                  searchPlaceholder="Search room or block..."
                />
              </div>

              <div className="flex items-center gap-1.5">
                <label className="font-medium text-slate-600">Sheet Mode:</label>
                <OpenBookSelect
                  value={formBMode}
                  onChange={(val) => setFormBMode((val || 'AUTO_ROOM') as FormBPaginationMode)}
                  options={sheetModeOptions}
                  allowClear={false}
                  className="min-w-[220px]"
                  searchPlaceholder="Select sheet mode..."
                />
              </div>

              <div className="flex items-center gap-1.5">
                <label className="font-medium text-slate-600">Max Rows/Sheet:</label>
                <input
                  type="number"
                  min={10}
                  max={35}
                  value={formBMaxRows}
                  onChange={(e) => setFormBMaxRows(e.target.value)}
                  className="w-16 rounded-md border border-slate-300 px-2 py-1 text-xs font-mono"
                  title="Standard 40-seat hall (20+20) = 20; 60-seat hall (30+30) = 30"
                />
              </div>

              <label className="inline-flex items-center gap-1.5 text-xs text-slate-700">
                <input
                  type="checkbox"
                  checked={formBPadBlankRows}
                  onChange={(e) => setFormBPadBlankRows(e.target.checked)}
                  className="rounded border-slate-300"
                />
                Pad Blank Rows
              </label>

              <div className="flex items-center gap-1.5">
                <label className="font-medium text-slate-600">Time:</label>
                <input
                  type="text"
                  value={examTimeLabel}
                  onChange={(e) => setExamTimeLabel(e.target.value)}
                  className="w-36 rounded-md border border-slate-300 px-2 py-1 text-xs"
                  placeholder="02:00 PM to 05:00 PM"
                />
              </div>
            </div>

            <button
              type="button"
              disabled={formBChunks.length === 0}
              onClick={handlePrintFormB}
              className="inline-flex items-center gap-1.5 rounded-md bg-indigo-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-indigo-700 disabled:opacity-40"
            >
              <Printer className="h-3.5 w-3.5" />
              Print Form B (A4 · {formBChunks.length} sheet{formBChunks.length === 1 ? '' : 's'})
            </button>
          </div>

          <div className="rounded-lg border border-slate-200 bg-white overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
                  <tr>
                    <th className="px-3 py-2.5 font-semibold">Room / Seat</th>
                    <th className="px-3 py-2.5 font-semibold">USN &amp; Candidate</th>
                    <th className="px-3 py-2.5 font-semibold">Course / Branch</th>
                    <th className="px-3 py-2.5 font-semibold">Answer Book Sl. No. (Optional)</th>
                    <th className="px-3 py-2.5 font-semibold">Current Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {isLoading ? (
                    <tr>
                      <td colSpan={5} className="px-4 py-8 text-center text-slate-500">
                        Loading room attendance sheets...
                      </td>
                    </tr>
                  ) : (
                    formBSeats.map((s) => (
                      <tr key={s.id} className={cn('hover:bg-slate-50', s.attendance_status === 'ABSENT' && 'bg-red-50/40')}>
                        <td className="px-3 py-2">
                          <span className="font-semibold text-slate-900">Rm {s.room_number}</span>
                          <span className="ml-1.5 text-slate-500">
                            #{s.seat_number} ({s.seat_label})
                          </span>
                        </td>
                        <td className="px-3 py-2">
                          <span className="font-mono font-semibold text-slate-900">{s.student_reg_no}</span>
                          <p className="text-slate-600">{s.student_name}</p>
                        </td>
                        <td className="px-3 py-2">
                          <span className="font-mono font-semibold text-slate-800">{s.effective_course_code}</span>
                          <span className="ml-1.5 rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-medium text-slate-700">
                            {s.program_code}
                          </span>
                          {s.is_omr_exam && (
                            <span className="ml-1 rounded bg-purple-100 px-1.5 py-0.5 text-[10px] font-semibold text-purple-800">
                              OMR
                            </span>
                          )}
                        </td>
                        <td className="px-3 py-2">
                          <input
                            key={`${s.id}-bk-${s.booklet_number ?? ''}`}
                            type="text"
                            disabled={!canManage || isRunLocked}
                            defaultValue={s.booklet_number ?? ''}
                            placeholder="Optional Sl.No"
                            onBlur={(e) => {
                              const next = e.target.value.trim() || null
                              if (next !== s.booklet_number) {
                                updateSeatMutation.mutate({ id: s.id, booklet_number: next })
                              }
                            }}
                            className="w-28 rounded border border-slate-300 px-2 py-1 text-xs font-mono disabled:bg-slate-100"
                          />
                        </td>
                        <td className="px-3 py-2">
                          <span
                            className={cn(
                              'inline-block rounded-full border px-2 py-0.5 text-[10px] font-semibold',
                              ATTENDANCE_STYLES[s.attendance_status]
                            )}
                          >
                            {s.attendance_status}
                          </span>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* FORM A: POST-EXAM AB & MPC ENTRY + CONSOLIDATED PACKING STATEMENT */}
      {subTab === 'FORM_A' && (
        <div className="space-y-3">
          {canManage && (
            <div className="rounded-lg border border-indigo-200 bg-white p-3.5 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="text-xs font-bold text-slate-900">
                    Record Absentees (AB) &amp; Malpractice (MPC) from Collected Form B Sheets
                  </h3>
                  <p className="text-[11px] text-slate-500">
                    Paste comma/newline-separated USNs below (or click <strong>Mark AB / MPC</strong> on any course row) before locking and printing Form A.
                  </p>
                </div>
                {isRunLocked && (
                  <span className="inline-flex items-center gap-1 rounded bg-emerald-50 border border-emerald-200 px-2 py-0.5 text-[11px] font-semibold text-emerald-800">
                    <Lock className="h-3 w-3" /> Locked — Unlock Form A below to edit
                  </span>
                )}
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-semibold text-red-700 mb-1">
                    Absentee USNs (AB) — {bulkPreview.absentIds.length} matched
                  </label>
                  <textarea
                    rows={2}
                    disabled={isRunLocked}
                    value={absentBulkText}
                    onChange={(e) => setAbsentBulkText(e.target.value)}
                    placeholder="e.g. 1AM25AE014, 1AX25CS032 (comma, space, or newline separated)"
                    className="w-full rounded-md border border-slate-300 px-2.5 py-1.5 text-xs font-mono disabled:bg-slate-100"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-amber-800 mb-1">
                    Malpractice USNs (MPC) — {bulkPreview.malpracticeIds.length} matched
                  </label>
                  <textarea
                    rows={2}
                    disabled={isRunLocked}
                    value={malpBulkText}
                    onChange={(e) => setMalpBulkText(e.target.value)}
                    placeholder="e.g. 1AM25CS099 (leave blank if Nil)"
                    className="w-full rounded-md border border-slate-300 px-2.5 py-1.5 text-xs font-mono disabled:bg-slate-100"
                  />
                </div>
              </div>

              {(bulkPreview.unmatchedAbsent.length > 0 ||
                bulkPreview.unmatchedMalpractice.length > 0 ||
                bulkPreview.overlapUsns.length > 0) && (
                <div className="flex flex-wrap items-center gap-2 rounded-md border border-amber-200 bg-amber-50 px-2.5 py-1.5 text-[11px] text-amber-900">
                  <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-amber-700" />
                  {bulkPreview.unmatchedAbsent.length > 0 && (
                    <span>
                      Not in this session (AB): <strong>{bulkPreview.unmatchedAbsent.join(', ')}</strong>
                    </span>
                  )}
                  {bulkPreview.unmatchedMalpractice.length > 0 && (
                    <span>
                      Not in this session (MPC): <strong>{bulkPreview.unmatchedMalpractice.join(', ')}</strong>
                    </span>
                  )}
                  {bulkPreview.overlapUsns.length > 0 && (
                    <span>
                      In both boxes (saved as MPC): <strong>{bulkPreview.overlapUsns.join(', ')}</strong>
                    </span>
                  )}
                </div>
              )}

              <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                <span className="text-[11px] text-slate-600">
                  Preview: <strong className="text-emerald-700">{bulkPreview.presentIds.length} Present</strong> ·{' '}
                  <strong className="text-red-700">{bulkPreview.absentIds.length} AB</strong> ·{' '}
                  <strong className="text-amber-800">{bulkPreview.malpracticeIds.length} MPC</strong> (Total {seats.length})
                </span>
                <button
                  type="button"
                  disabled={isRunLocked || saveBulkAttendanceMutation.isPending}
                  onClick={() => saveBulkAttendanceMutation.mutate()}
                  className="inline-flex items-center gap-1.5 rounded-md bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-40"
                >
                  <Save className="h-3.5 w-3.5" />
                  {saveBulkAttendanceMutation.isPending ? 'Saving...' : 'Save AB & MPC Attendance'}
                </button>
              </div>
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 bg-white p-3">
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <span
                className={cn(
                  'inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 font-semibold',
                  isRunLocked
                    ? 'bg-emerald-100 text-emerald-800 border border-emerald-200'
                    : 'bg-amber-100 text-amber-800 border border-amber-200'
                )}
              >
                {isRunLocked ? <Lock className="h-3 w-3" /> : <Unlock className="h-3 w-3" />}
                Form A: {isRunLocked ? 'LOCKED' : activeRun?.status}
              </span>
              {canManage && (
                <button
                  type="button"
                  disabled={toggleFormALockMutation.isPending}
                  onClick={() => {
                    const msg = isRunLocked
                      ? 'Unlock Form A? This re-opens Absent (AB) and Malpractice (MPC) editing for this session.'
                      : 'Lock Form A now? Absent (AB) and Malpractice (MPC) counts will freeze for official packing & downstream evaluation.'
                    if (window.confirm(msg)) toggleFormALockMutation.mutate(!isRunLocked)
                  }}
                  className={cn(
                    'inline-flex items-center gap-1 rounded-md px-3 py-1 text-xs font-semibold',
                    isRunLocked
                      ? 'border border-amber-300 bg-amber-50 text-amber-900 hover:bg-amber-100'
                      : 'bg-emerald-600 text-white hover:bg-emerald-700'
                  )}
                >
                  {isRunLocked ? <Unlock className="h-3.5 w-3.5" /> : <Lock className="h-3.5 w-3.5" />}
                  {isRunLocked ? 'Unlock Form A' : 'Lock Form A (Freeze AB & MPC)'}
                </button>
              )}
              <div className="flex items-center gap-1.5 ml-1">
                <label className="text-[11px] font-medium text-slate-600">Time:</label>
                <input
                  type="text"
                  value={examTimeLabel}
                  onChange={(e) => setExamTimeLabel(e.target.value)}
                  className="w-36 rounded border border-slate-300 px-2 py-1 text-xs"
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <label className="inline-flex items-center gap-1.5 text-xs text-slate-700">
                <input
                  type="checkbox"
                  checked={printFormADuplicate}
                  onChange={(e) => setPrintFormADuplicate(e.target.checked)}
                  className="rounded border-slate-300"
                />
                In Duplicate (2×)
              </label>
              <button
                type="button"
                onClick={() =>
                  downloadCsv(
                    `${cycle.code}_${activeRun?.exam_date}_${activeRun?.session_code}_FormA.csv`,
                    [
                      'Course_Code',
                      'Course_Title',
                      'Branch',
                      'Program_Name',
                      'Rooms',
                      'Registered',
                      'Present',
                      'Absent_Count',
                      'MPC_Count',
                      'Absentee_USNs',
                      'Malpractice_USNs',
                    ],
                    formARows.map((r) => [
                      r.effective_course_code,
                      r.course_title,
                      r.program_code,
                      r.program_name,
                      r.roomList.join(' | '),
                      r.total,
                      r.presentUsns.length,
                      r.absentUsns.length,
                      r.malpracticeUsns.length,
                      r.absentUsns.join(' '),
                      r.malpracticeUsns.join(' '),
                    ])
                  )
                }
                className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
              >
                <Download className="h-3.5 w-3.5" />
                Export CSV
              </button>
              <button
                type="button"
                disabled={formARows.length === 0}
                onClick={handlePrintFormA}
                className="inline-flex items-center gap-1.5 rounded-md bg-indigo-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-indigo-700 disabled:opacity-40"
              >
                <Printer className="h-3.5 w-3.5" />
                Print Form A (A4 · {formARows.length} course{formARows.length === 1 ? '' : 's'})
              </button>
            </div>
          </div>

          <div className="rounded-lg border border-slate-200 bg-white overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
                  <tr>
                    <th className="px-4 py-2.5 font-semibold">Course</th>
                    <th className="px-4 py-2.5 font-semibold">Branch / Program</th>
                    <th className="px-4 py-2.5 font-semibold">Rooms</th>
                    <th className="px-3 py-2.5 font-semibold text-center">Reg.</th>
                    <th className="px-3 py-2.5 font-semibold text-center">Present</th>
                    <th className="px-3 py-2.5 font-semibold text-center">AB</th>
                    <th className="px-3 py-2.5 font-semibold text-center">MPC</th>
                    <th className="px-4 py-2.5 font-semibold">Absentee / MPC USNs</th>
                    <th className="px-3 py-2.5 font-semibold text-right">Candidates</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {formARows.map((r) => {
                    const isOpen = expandedFormAKey === r.key
                    return (
                      <Fragment key={r.key}>
                        <tr className="hover:bg-slate-50">
                          <td className="px-4 py-2.5">
                            <span className="font-mono font-semibold text-slate-900">{r.effective_course_code}</span>
                            <p className="text-slate-500">{r.course_title}</p>
                          </td>
                          <td className="px-4 py-2.5">
                            <span className="font-semibold text-slate-800">{r.program_code}</span>
                            <p className="text-[11px] text-slate-500">{r.program_name}</p>
                          </td>
                          <td className="px-4 py-2.5 text-slate-600">{r.roomList.join(', ')}</td>
                          <td className="px-3 py-2.5 text-center font-mono font-medium">{pad2(r.total)}</td>
                          <td className="px-3 py-2.5 text-center font-mono font-semibold text-emerald-700">
                            {pad2(r.presentUsns.length)}
                          </td>
                          <td className="px-3 py-2.5 text-center font-mono font-semibold text-red-600">
                            {pad2(r.absentUsns.length)}
                          </td>
                          <td className="px-3 py-2.5 text-center font-mono font-semibold text-amber-800">
                            {pad2(r.malpracticeUsns.length)}
                          </td>
                          <td className="px-4 py-2.5 font-mono text-[11px] text-slate-700">
                            {r.absentUsns.length === 0 && r.malpracticeUsns.length === 0 ? (
                              <span className="text-slate-400">Nil</span>
                            ) : (
                              <div className="space-y-0.5">
                                {r.absentUsns.length > 0 && <p className="text-red-700">AB: {r.absentUsns.join(', ')}</p>}
                                {r.malpracticeUsns.length > 0 && (
                                  <p className="text-amber-800">MPC: {r.malpracticeUsns.join(', ')}</p>
                                )}
                              </div>
                            )}
                          </td>
                          <td className="px-3 py-2.5 text-right">
                            <button
                              type="button"
                              onClick={() => setExpandedFormAKey(isOpen ? null : r.key)}
                              className="inline-flex items-center gap-1 rounded border border-indigo-200 bg-indigo-50 px-2 py-1 text-[11px] font-semibold text-indigo-800 hover:bg-indigo-100"
                            >
                              {isOpen ? <ChevronDown className="h-3 w-3" /> : <ChevronRight className="h-3 w-3" />}
                              Mark AB / MPC
                            </button>
                          </td>
                        </tr>
                        {isOpen && (
                          <tr className="bg-slate-50/70">
                            <td colSpan={9} className="px-4 py-3">
                              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
                                {r.seats.map((s) => (
                                  <div
                                    key={s.id}
                                    className="flex items-center justify-between gap-2 rounded border border-slate-200 bg-white px-2.5 py-1.5"
                                  >
                                    <div className="min-w-0">
                                      <p className="font-mono text-xs font-bold text-slate-900 truncate">
                                        {s.student_reg_no}
                                      </p>
                                      <p className="text-[10px] text-slate-500 truncate">
                                        Rm {s.room_number} · {s.student_name}
                                      </p>
                                    </div>
                                    <div className="inline-flex rounded border border-slate-200 overflow-hidden shrink-0">
                                      {(
                                        [
                                          { status: 'PRESENT', label: 'P', active: 'bg-emerald-600 text-white' },
                                          { status: 'ABSENT', label: 'AB', active: 'bg-red-600 text-white' },
                                          { status: 'MALPRACTICE', label: 'MPC', active: 'bg-amber-600 text-white' },
                                        ] as const
                                      ).map((opt) => (
                                        <button
                                          key={opt.status}
                                          type="button"
                                          disabled={!canManage || isRunLocked || updateSeatMutation.isPending}
                                          onClick={() => {
                                            if (s.attendance_status !== opt.status) {
                                              updateSeatMutation.mutate({ id: s.id, attendance_status: opt.status })
                                            }
                                          }}
                                          className={cn(
                                            'px-2 py-1 text-[10px] font-bold transition disabled:opacity-50',
                                            s.attendance_status === opt.status
                                              ? opt.active
                                              : 'bg-white text-slate-600 hover:bg-slate-100'
                                          )}
                                        >
                                          {opt.label}
                                        </button>
                                      ))}
                                    </div>
                                  </div>
                                ))}
                              </div>
                            </td>
                          </tr>
                        )}
                      </Fragment>
                    )
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* ROOM-WISE QPDS */}
      {subTab === 'QPDS' && (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 bg-white p-3">
            <div className="flex items-center gap-2 text-xs">
              <label className="font-medium text-slate-700">Buffer / Extra QP Copies per Course per Room:</label>
              <input
                type="number"
                min={0}
                max={10}
                value={qpExtraPerRoom}
                onChange={(e) => setQpExtraPerRoom(e.target.value)}
                className="w-16 rounded-md border border-slate-300 px-2 py-1 text-xs"
              />
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() =>
                  downloadCsv(
                    `${cycle.code}_${activeRun?.exam_date}_${activeRun?.session_code}_QPDS.csv`,
                    ['Room', 'Block_Floor', ...effectiveCourses.map((c) => c.code), 'Total_Appearing', 'Total_QP_Indent'],
                    qpdsData.rows.map((r) => [
                      r.room_number,
                      r.block_floor,
                      ...effectiveCourses.map((c) => {
                        const cnt = r.counts[c.code] ?? 0
                        return cnt > 0 ? cnt + qpdsData.extra : 0
                      }),
                      r.roomTotal,
                      r.roomIndentTotal,
                    ])
                  )
                }
                className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
              >
                <Download className="h-3.5 w-3.5" />
                Export QPDS CSV
              </button>
              <button
                type="button"
                onClick={printQpds}
                className="inline-flex items-center gap-1.5 rounded-md bg-indigo-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-indigo-700"
              >
                <Printer className="h-3.5 w-3.5" />
                Print Room-Wise QPDS (A4)
              </button>
            </div>
          </div>

          <div className="rounded-lg border border-slate-200 bg-white overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
                  <tr>
                    <th className="px-3 py-2.5 font-semibold">Room</th>
                    {effectiveCourses.map((c) => (
                      <th key={c.code} className="px-3 py-2.5 font-semibold text-center font-mono">
                        {c.code}
                        {c.isOmr && <span className="block text-[9px] text-purple-700">OMR</span>}
                      </th>
                    ))}
                    <th className="px-3 py-2.5 font-semibold text-center">Appearing</th>
                    <th className="px-3 py-2.5 font-semibold text-center">QP Indent</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {qpdsData.rows.map((r) => (
                    <tr key={r.room_number} className="hover:bg-slate-50">
                      <td className="px-3 py-2.5 font-semibold text-slate-900">
                        Rm {r.room_number}
                        {r.block_floor && <span className="block text-[10px] font-normal text-slate-500">{r.block_floor}</span>}
                      </td>
                      {effectiveCourses.map((c) => {
                        const cnt = r.counts[c.code] ?? 0
                        return (
                          <td key={c.code} className="px-3 py-2.5 text-center">
                            {cnt > 0 ? (
                              <span className="font-medium text-slate-900">
                                {cnt}
                                {qpdsData.extra > 0 && (
                                  <span className="text-[10px] text-indigo-600"> (+{qpdsData.extra})</span>
                                )}
                              </span>
                            ) : (
                              <span className="text-slate-300">—</span>
                            )}
                          </td>
                        )
                      })}
                      <td className="px-3 py-2.5 text-center font-bold text-slate-800">{r.roomTotal}</td>
                      <td className="px-3 py-2.5 text-center font-bold text-indigo-700">{r.roomIndentTotal}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* ROOM POSTERS (DOOR CHARTS) */}
      {subTab === 'POSTERS' && (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 bg-white p-3">
            <div className="flex items-center gap-2">
              <label className="text-xs font-medium text-slate-600">Room:</label>
              <OpenBookSelect
                  value={roomFilter}
                  onChange={(val) => setRoomFilter(val || 'ALL')}
                  options={roomFilterOptions}
                  allowClear={false}
                  className="min-w-[165px]"
                  searchPlaceholder="Search room or block..."
                />
            </div>
            <button
              type="button"
              disabled={posterRooms.length === 0}
              onClick={printRoomPosters}
              className="inline-flex items-center gap-1.5 rounded-md bg-indigo-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-indigo-700 disabled:opacity-40"
            >
              <Printer className="h-3.5 w-3.5" />
              Print Room Posters (1 per A4 Page)
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {posterRooms.map((rm) => (
              <div key={rm.room_number} className="rounded-lg border border-slate-200 bg-white p-4 space-y-2.5">
                <div className="flex items-center justify-between border-b border-slate-100 pb-2">
                  <div>
                    <h3 className="text-base font-bold text-slate-900">Room {rm.room_number}</h3>
                    <p className="text-[11px] text-slate-500">
                      {rm.block_floor || 'Examination Hall'}
                      {rm.remarks ? ` · ${rm.remarks}` : ''}
                    </p>
                  </div>
                  <span className="rounded-full bg-indigo-50 px-2.5 py-1 text-xs font-semibold text-indigo-700">
                    {rm.total} seats
                  </span>
                </div>
                <div className="space-y-1.5">
                  {rm.blocks.map((b) => (
                    <div
                      key={`${b.course}-${b.program}`}
                      className="flex items-center justify-between text-xs bg-slate-50 rounded px-2.5 py-1.5"
                    >
                      <div>
                        <span className="font-mono font-semibold text-slate-900">{b.course}</span>
                        <span className="ml-1.5 rounded bg-white border border-slate-200 px-1.5 py-0.5 text-[10px] font-medium text-slate-700">
                          {b.program}
                        </span>
                      </div>
                      <div className="text-right font-mono text-[11px] text-slate-600">
                        {b.firstUsn} → {b.lastUsn} <strong className="text-slate-900">({b.count})</strong>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  )
}
