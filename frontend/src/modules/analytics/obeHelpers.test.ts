import { describe, expect, it } from 'vitest'
import { computeInstructionalCalendarMetrics, type AcademicCalendarEventRow } from '../academics/calendarHelpers'
import {
  classifyCieSeeVariance,
  classifyStudentBand,
  computeBlendedCoAttainment,
  computePoRollup,
  mapPctToAttainmentLevel,
} from './obeHelpers'

function makeCalEvent(overrides: Partial<AcademicCalendarEventRow>): AcademicCalendarEventRow {
  return {
    id: 'e1',
    institution_id: 'inst-1',
    academic_year: '2026-27',
    term: 'ODD',
    cohort_scope: 'UG_HIGHER_SEM',
    program_id: null,
    semester_number: null,
    event_type: 'OTHER',
    title: 'Event',
    planned_start_date: '2026-08-03',
    planned_end_date: '2026-08-03',
    actual_completed_date: null,
    status: 'PLANNED',
    remarks: null,
    created_at: '2026-08-01T00:00:00Z',
    updated_at: '2026-08-01T00:00:00Z',
    ...overrides,
  }
}

describe('academic calendar & OBE CO-PO attainment helpers', () => {
  it('calculates planned instructional days excluding holidays and including working Saturdays', () => {
    const events: AcademicCalendarEventRow[] = [
      makeCalEvent({ id: '1', event_type: 'TERM_COMMENCEMENT', planned_start_date: '2026-08-03', planned_end_date: '2026-08-03', status: 'COMPLETED', actual_completed_date: '2026-08-03' }),
      makeCalEvent({ id: '2', event_type: 'HOLIDAY', planned_start_date: '2026-08-05', planned_end_date: '2026-08-05' }),
      makeCalEvent({ id: '3', event_type: 'WORKING_SATURDAY', planned_start_date: '2026-08-08', planned_end_date: '2026-08-08' }),
      makeCalEvent({ id: '4', event_type: 'IA_1', planned_start_date: '2026-08-10', planned_end_date: '2026-08-12', status: 'PLANNED' }),
      makeCalEvent({ id: '5', event_type: 'LAST_WORKING_DAY', planned_start_date: '2026-08-14', planned_end_date: '2026-08-14' }),
    ]
    const m = computeInstructionalCalendarMetrics(events, '2026-08-09')
    expect(m.plannedInstructionalDays).toBe(10)
    expect(m.elapsedInstructionalDays).toBe(5)
    expect(m.holidaysCount).toBe(1)
    expect(m.workingSaturdaysCount).toBe(1)
    expect(m.adherencePct).toBe(100)
    expect(m.nextMilestone?.event_type).toBe('IA_1')
  })

  it('computes Direct/Indirect CO attainment, weighted PO rollup, and CIE-SEE variance', () => {
    expect(mapPctToAttainmentLevel(74)).toBe(3)
    expect(mapPctToAttainmentLevel(62)).toBe(2)
    expect(mapPctToAttainmentLevel(51)).toBe(1)
    expect(mapPctToAttainmentLevel(42)).toBe(0)

    const co = computeBlendedCoAttainment({ cieLevel: 3, seeLevel: 2, indirectLevel: 2.5 })
    expect(co.directLevel).toBe(2.4)
    expect(co.finalLevel).toBe(2.42)

    const pos = computePoRollup(
      { CO1: 2.4, CO2: 3.0 },
      [
        { co_code: 'CO1', outcome_code: 'PO1', correlation_level: 3 },
        { co_code: 'CO2', outcome_code: 'PO1', correlation_level: 2 },
        { co_code: 'CO2', outcome_code: 'PSO1', correlation_level: 3 },
      ]
    )
    expect(pos[0].outcome_code).toBe('PO1')
    expect(pos[0].attained_level).toBe(2.64)
    expect(pos[1].outcome_code).toBe('PSO1')
    expect(pos[1].attained_level).toBe(3)

    expect(classifyCieSeeVariance(86, 44).label).toBe('CIE_INFLATED')
    expect(classifyCieSeeVariance(72, 66).label).toBe('BALANCED')
  })

  it('stratifies students accurately into Priority Support, Core Progression, and Outstanding', () => {
    const weak = classifyStudentBand({ avgCiePct: 38, sgpa: 5.4, failedCourses: 2, openBacklogs: 2, attendancePct: 68 })
    expect(weak.band).toBe('PRIORITY_SUPPORT')
    expect(weak.reasons.length).toBeGreaterThanOrEqual(3)

    const top = classifyStudentBand({ avgCiePct: 88, sgpa: 9.15, failedCourses: 0, openBacklogs: 0, attendancePct: 92 })
    expect(top.band).toBe('OUTSTANDING')

    const mid = classifyStudentBand({ avgCiePct: 68, sgpa: 7.4, failedCourses: 0, openBacklogs: 0, attendancePct: 82 })
    expect(mid.band).toBe('CORE_PROGRESSION')
  })
})
