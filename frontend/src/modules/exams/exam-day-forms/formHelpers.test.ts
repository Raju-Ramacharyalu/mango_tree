import { describe, expect, it } from 'vitest'
import type { ExamSeatAllotmentItem } from '@/types/exams'
import {
  buildFormARollup,
  buildFormBSheetChunks,
  formatExamDateDmy,
  groupUsnsBySeriesPrefix,
  reconcileSessionAttendance,
} from './formHelpers'

function makeSeat(
  id: string,
  usn: string,
  room: string,
  status: ExamSeatAllotmentItem['attendance_status'] = 'PRESENT'
): ExamSeatAllotmentItem {
  return {
    id,
    institution_id: 'i1',
    exam_cycle_id: 'c1',
    allotment_run_id: 'r1',
    room_id: `rm-${room}`,
    room_number: room,
    room_name: null,
    block_name: 'Main',
    floor_label: 'G',
    room_remarks: null,
    exam_date: '2026-11-20',
    session_code: 'AN',
    seat_number: 1,
    seat_label: 'R1-C1',
    student_id: `st-${id}`,
    student_reg_no: usn,
    student_name: `Student ${id}`,
    registration_id: `reg-${id}`,
    registration_course_id: `rc-${id}`,
    course_id: 'crs1',
    course_code: '1BMATS101',
    course_title: 'Calculus and Numerical Methods',
    effective_course_code: '1BMATS101',
    program_id: 'p1',
    program_code: 'CS',
    program_name: 'Computer Science and Engineering',
    is_omr_exam: false,
    attendance_status: status,
    booklet_number: null,
    remarks: null,
  }
}

describe('exam-day formHelpers (configurable Form B & Form A)', () => {
  it('reconciles bulk AB and MPC USNs cleanly with typo detection and MPC precedence', () => {
    const seats = [
      makeSeat('1', '1AM25CS001', '503'),
      makeSeat('2', '1AM25CS002', '503'),
      makeSeat('3', '1AX25CS032', '504'),
    ]
    const out = reconcileSessionAttendance({
      seats,
      absentText: '1ax25cs032, 1AM25CS999',
      malpracticeText: '1AM25CS002',
    })
    expect(out.presentIds).toEqual(['1'])
    expect(out.absentIds).toEqual(['3'])
    expect(out.malpracticeIds).toEqual(['2'])
    expect(out.unmatchedAbsent).toEqual(['1AM25CS999'])
    expect(out.unmatchedMalpractice).toEqual([])
  })

  it('keeps Present, Absent, and Malpractice mutually exclusive in Form A packing counts', () => {
    const seats = [
      makeSeat('1', '1AM25CS001', '503', 'PRESENT'),
      makeSeat('2', '1AM25CS002', '503', 'ABSENT'),
      makeSeat('3', '1AX25CS001', '504', 'MALPRACTICE'),
    ]
    const rows = buildFormARollup(seats)
    expect(rows).toHaveLength(1)
    expect(rows[0].total).toBe(3)
    expect(rows[0].presentUsns).toEqual(['1AM25CS001'])
    expect(rows[0].absentUsns).toEqual(['1AM25CS002'])
    expect(rows[0].malpracticeUsns).toEqual(['1AX25CS001'])
    expect(groupUsnsBySeriesPrefix(['1AX25CS001', '1AM25CS001', '1AM25CS002'])).toEqual([
      ['1AM25CS001', '1AM25CS002'],
      ['1AX25CS001'],
    ])
    expect(formatExamDateDmy('2026-02-02')).toBe('02-02-2026')
  })

  it('handles small (12), standard (20), and large (30 / 40 OMR) halls cleanly via configurable modes', () => {
    // 12 in Rm 101, 30 in Rm 301
    const mixedSeats = [
      ...Array.from({ length: 12 }, (_, i) => makeSeat(`a${i}`, `1AM25CS${String(i + 1).padStart(3, '0')}`, '101')),
      ...Array.from({ length: 30 }, (_, i) => makeSeat(`b${i}`, `1AM25CS${String(i + 13).padStart(3, '0')}`, '301')),
    ]

    // Fixed 20 rows/sheet: Rm 101 -> 1 sheet (12); Rm 301 -> 2 sheets (20 + 10)
    const fixedChunks = buildFormBSheetChunks(mixedSeats, { mode: 'FIXED_ROWS', maxRowsPerPage: 20 })
    expect(fixedChunks).toHaveLength(3)
    expect(fixedChunks.map((c) => [c.room_number, c.seats.length, c.roomPartIndex, c.roomPartTotal])).toEqual([
      ['101', 12, 1, 1],
      ['301', 20, 1, 2],
      ['301', 10, 2, 2],
    ])

    // Auto-Fit Room up to 30: Rm 101 -> 1 sheet (12); Rm 301 -> 1 single sheet (30)
    const auto30 = buildFormBSheetChunks(mixedSeats, { mode: 'AUTO_ROOM', maxRowsPerPage: 30 })
    expect(auto30).toHaveLength(2)
    expect(auto30.map((c) => [c.room_number, c.seats.length])).toEqual([
      ['101', 12],
      ['301', 30],
    ])

    // 40-seat single-course OMR hall with AUTO_ROOM(30) splits evenly into 20 + 20 instead of 30 + 10
    const omr40 = Array.from({ length: 40 }, (_, i) =>
      makeSeat(`o${i}`, `1AM25CS${String(i + 1).padStart(3, '0')}`, '401')
    )
    const autoOmr = buildFormBSheetChunks(omr40, { mode: 'AUTO_ROOM', maxRowsPerPage: 30 })
    expect(autoOmr.map((c) => c.seats.length)).toEqual([20, 20])
  })
})
