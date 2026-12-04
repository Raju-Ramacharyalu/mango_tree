import { describe, expect, it } from 'vitest'
import {
  buildAttendanceRegisterCsv,
  computeCumulativeRegister,
  countAttendanceStatuses,
  NEXT_STATUS,
  parseLessonCsvRows,
} from './types'

describe('faculty course-book helpers', () => {
  it('computes cumulative hour-weighted attendance percentages and policy tiers accurately', () => {
    const roster = [
      { student_id: 's1', usn: 'INST25CS001', full_name: 'Alice' },
      { student_id: 's2', usn: 'INST25CS002', full_name: 'Bob' },
      { student_id: 's3', usn: 'INST25CS003', full_name: 'Charlie' },
    ]
    const sessions = [
      { id: 'sess1', hours_count: 1 },
      { id: 'sess2', hours_count: 3 },
    ]
    const records = [
      { session_id: 'sess1', student_id: 's1', usn: 'INST25CS001', status: 'PRESENT' as const },
      { session_id: 'sess2', student_id: 's1', usn: 'INST25CS001', status: 'MEDICAL_DUTY' as const },
      { session_id: 'sess1', student_id: 's2', usn: 'INST25CS002', status: 'ABSENT' as const },
      { session_id: 'sess2', student_id: 's2', usn: 'INST25CS002', status: 'PRESENT' as const },
      { session_id: 'sess1', student_id: 's3', usn: 'INST25CS003', status: 'PRESENT' as const },
      { session_id: 'sess2', student_id: 's3', usn: 'INST25CS003', status: 'ABSENT' as const },
    ]

    const reg = computeCumulativeRegister(roster, sessions, records, 85, 75)
    expect(reg[0]).toMatchObject({ attended: 4, conducted: 4, pct: 100, tier: 'SAFE', absentCount: 0 })
    expect(reg[1]).toMatchObject({ attended: 3, conducted: 4, pct: 75, tier: 'CONDONATION', absentCount: 1 })
    expect(reg[2]).toMatchObject({ attended: 1, conducted: 4, pct: 25, tier: 'SHORTAGE', absentCount: 1 })

    const noSessions = computeCumulativeRegister(roster.slice(0, 1), [], [], 85, 75)
    expect(noSessions[0]).toMatchObject({ conducted: 0, pct: 100, tier: 'SAFE' })
  })

  it('counts attendance buckets and cycles statuses cleanly', () => {
    const roster = [
      { student_id: 's1', usn: 'U1', full_name: 'A' },
      { student_id: 's2', usn: 'U2', full_name: 'B' },
      { student_id: 's3', usn: 'U3', full_name: 'C' },
      { student_id: 's4', usn: 'U4', full_name: 'D' },
    ]
    const counts = countAttendanceStatuses(roster, {
      s1: 'PRESENT',
      s2: 'ABSENT',
      s3: 'CONDONED',
    })
    expect(counts).toEqual({ present: 2, absent: 1, condoned: 1 })
    expect(NEXT_STATUS.PRESENT).toBe('ABSENT')
    expect(NEXT_STATUS.MEDICAL_DUTY).toBe('PRESENT')
  })

  it('parses lesson plan CSV rows with header normalization and generates escaped attendance CSV', () => {
    const parsed = parseLessonCsvRows(
      [
        { ' Module ': '2', Topic: 'Trees & Graphs', CO: 'co2', Hours: '2', Mode: 'lab' },
        { Topic_Title: '   ', Module: '3' },
        { Title: 'Hashing', Module: '99', Mode: 'UNKNOWN_MODE' },
      ],
      5,
      { institutionId: 'i1', allocationId: 'a1', courseId: 'c1', userId: 'u1' }
    )
    expect(parsed).toHaveLength(2)
    expect(parsed[0]).toMatchObject({
      module_number: 2,
      session_number: 5,
      topic_title: 'Trees & Graphs',
      co_code: 'CO2',
      planned_hours: 2,
      delivery_mode: 'LAB',
    })
    expect(parsed[1]).toMatchObject({
      module_number: 10,
      session_number: 6,
      topic_title: 'Hashing',
      delivery_mode: 'LECTURE',
    })

    const csv = buildAttendanceRegisterCsv([
      {
        student_id: 's1',
        usn: 'INST25CS001',
        full_name: 'A. "Kumar" Jr',
        attended: 18,
        conducted: 20,
        absentCount: 2,
        pct: 90,
        tier: 'SAFE',
      },
    ])
    expect(csv).toContain('"INST25CS001","A. ""Kumar"" Jr",18,20,90,2,"SAFE"')
  })
})
