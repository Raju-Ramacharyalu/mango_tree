import { describe, expect, it } from 'vitest'
import {
  buildTenantCohortTracks,
  computeInstructionalCalendarMetrics,
  formatCohortLabel,
  filterEventsForCohort,
  previewWeek1Anchor,
  resolveCohortScope,
  summarizeStaggeredTracks,
  type AcademicCalendarEventRow,
} from '../academics/calendarHelpers'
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

  it('resolves independent UG 1st/3rd/5th/7th and PG staggered cohorts while sharing ALL holidays', () => {
    expect(resolveCohortScope({ programLevel: 'UG', programCode: 'EC', semesterNumber: 1 })).toBe('UG_FIRST_YEAR')
    expect(resolveCohortScope({ programLevel: 'UG', programCode: 'EC', semesterNumber: 3 })).toBe('UG_SECOND_YEAR')
    expect(resolveCohortScope({ programLevel: 'UG', programCode: 'CS', semesterNumber: 5 })).toBe('UG_THIRD_YEAR')
    expect(resolveCohortScope({ programLevel: 'UG', programCode: 'CS', semesterNumber: 7 })).toBe('UG_FINAL_YEAR')
    expect(resolveCohortScope({ programCode: 'SCS', semesterNumber: 1 })).toBe('PG_FIRST_YEAR')
    expect(resolveCohortScope({ programCode: 'MBA', semesterNumber: 3 })).toBe('PG_SECOND_YEAR')

    const allEvents: AcademicCalendarEventRow[] = [
      makeCalEvent({ id: 'h1', cohort_scope: 'ALL', event_type: 'HOLIDAY', title: 'Rajyotsava', planned_start_date: '2026-11-01', planned_end_date: '2026-11-01' }),
      makeCalEvent({ id: 'ug3', cohort_scope: 'UG_SECOND_YEAR', event_type: 'TERM_COMMENCEMENT', planned_start_date: '2026-09-01', planned_end_date: '2026-09-05' }),
      makeCalEvent({ id: 'pg1', cohort_scope: 'PG_FIRST_YEAR', event_type: 'TERM_COMMENCEMENT', planned_start_date: '2026-10-15', planned_end_date: '2026-10-19' }),
    ]
    const ug3Events = filterEventsForCohort(allEvents, 'UG_SECOND_YEAR')
    expect(ug3Events.map((e) => e.id)).toEqual(['ug3', 'h1'])

    const tracks = summarizeStaggeredTracks(allEvents, '2026-09-10')
    const ug3Track = tracks.find((t) => t.cohort === 'UG_SECOND_YEAR')
    const pg1Track = tracks.find((t) => t.cohort === 'PG_FIRST_YEAR')
    expect(ug3Track?.configured).toBe(true)
    expect(ug3Track?.termStart).toBe('2026-09-01')
    expect(pg1Track?.configured).toBe(true)
    expect(pg1Track?.termStart).toBe('2026-10-15')
  })

  it('snaps mid-week and Sunday commencement dates cleanly to Week-1 Monday without dropping actual start day', () => {
    const mon = previewWeek1Anchor('2026-08-10')
    expect(mon.actualStartIso).toBe('2026-08-10')
    expect(mon.week1MondayIso).toBe('2026-08-10')
    expect(mon.isMidWeek).toBe(false)

    const thu = previewWeek1Anchor('2026-08-13')
    expect(thu.actualStartIso).toBe('2026-08-13')
    expect(thu.week1MondayIso).toBe('2026-08-10')
    expect(thu.isMidWeek).toBe(true)
    expect(thu.dayName).toBe('Thu')

    const sun = previewWeek1Anchor('2026-08-09')
    expect(sun.wasSundayShifted).toBe(true)
    expect(sun.actualStartIso).toBe('2026-08-10')
    expect(sun.week1MondayIso).toBe('2026-08-10')
  })

  it('derives dynamic calendar tracks for 3-year degree, 5-year UG/Integrated, Annual, Trimester, and program overrides', () => {
    const degreeTracks = buildTenantCohortTracks(
      [
        { id: '1', code: 'BCOM', name: 'B.Com', program_level: 'UG', duration_years: 3 },
        { id: '2', code: 'BBA', name: 'BBA', program_level: 'UG', duration_years: 3 },
      ],
      [],
      'ODD'
    )
    expect(degreeTracks.map((t) => t.id)).toEqual(['UG_FIRST_YEAR', 'UG_SECOND_YEAR', 'UG_THIRD_YEAR'])

    const fiveYrTracks = buildTenantCohortTracks(
      [
        { id: '1', code: 'BARCH', name: 'B.Arch', program_level: 'UG', duration_years: 5 },
        { id: '2', code: 'DIPCS', name: 'Diploma CS', program_level: 'DIPLOMA', duration_years: 3 },
      ],
      [],
      'ANNUAL'
    )
    expect(fiveYrTracks.map((t) => t.id)).toContain('UG_Y5')
    expect(fiveYrTracks.map((t) => t.id)).toContain('DIPLOMA_Y3')
    expect(formatCohortLabel('UG_Y5', 'ODD', false)).toBe('UG Year 5 (Sem 9 / 10)')
    expect(formatCohortLabel('UG_Y5', 'ANNUAL', false)).toBe('UG Year 5 (Annual)')
    expect(formatCohortLabel('PG_FIRST_YEAR', 'TRIMESTER_1', false)).toBe('PG Year 1 (Trimester 1–3)')

    expect(
      resolveCohortScope({
        programLevel: 'UG',
        programCode: 'BARCH',
        semesterNumber: 9,
        availableScopes: ['UG_Y5', 'PROG:BARCH'],
      })
    ).toBe('PROG:BARCH')
    expect(
      resolveCohortScope({
        programLevel: 'UG',
        programCode: 'BARCH',
        semesterNumber: 9,
      })
    ).toBe('UG_Y5')
  })
})
