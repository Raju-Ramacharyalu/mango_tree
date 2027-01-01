import { describe, expect, it } from 'vitest'
import type { CourseCatalogOption, ExamFeeRule } from '@/types/exams'
import {
  computeCourseFee,
  isAuditCourse,
  computeRegistrationFeeSummary,
  mapCycleToCourseCategory,
  resolveFeeRule,
} from './helpers'
import { shouldAutoApproveCohortRegistration, sortRegistrationsByBranchAndUsn } from './helpers'

function makeRule(overrides: Partial<ExamFeeRule>): ExamFeeRule {
  return {
    id: 'r1',
    institution_id: 'inst1',
    exam_cycle_id: null,
    cycle_type: 'REGULAR',
    program_level: null,
    rule_name: 'Default',
    application_fee: 100,
    grade_card_fee: 600,
    first_attempt_subject_fee: 1500,
    subsequent_attempt_subject_fee: 750,
    online_course_fee: 0,
    late_fee: 500,
    is_active: true,
    ...overrides,
  } as ExamFeeRule
}

function makeCourse(overrides: Partial<CourseCatalogOption>): CourseCatalogOption {
  return {
    id: 'c1',
    course_code: 'CS301',
    title: 'DSA',
    default_credits: 4,
    is_online: false,
    category_code: 'CORE',
    ...overrides,
  }
}

describe('registrations helpers', () => {
  it('resolves fee rules in priority order (cycle+level -> cycle+any -> default+level -> default+any) and ignores inactive rules', () => {
    const rules = [
      makeRule({ id: 'generic', exam_cycle_id: null, cycle_type: 'ODE', program_level: null }),
      makeRule({ id: 'level-default', exam_cycle_id: null, cycle_type: 'ODE', program_level: 'PG' }),
      makeRule({ id: 'cycle-any', exam_cycle_id: 'cyc-14', cycle_type: 'ODE', program_level: null }),
      makeRule({ id: 'cycle-ug-inactive', exam_cycle_id: 'cyc-14', cycle_type: 'ODE', program_level: 'UG', is_active: false }),
      makeRule({ id: 'cycle-pg', exam_cycle_id: 'cyc-14', cycle_type: 'ODE', program_level: 'PG' }),
    ]

    expect(resolveFeeRule(rules, { id: 'cyc-14', cycle_type: 'ODE' }, 'PG')?.id).toBe('cycle-pg')
    expect(resolveFeeRule(rules, { id: 'cyc-14', cycle_type: 'ODE' }, 'UG')?.id).toBe('cycle-any')
    expect(resolveFeeRule(rules, { id: 'cyc-99', cycle_type: 'ODE' }, 'PG')?.id).toBe('level-default')
    expect(resolveFeeRule(rules, { id: 'cyc-99', cycle_type: 'ODE' }, 'UG')?.id).toBe('generic')
    expect(resolveFeeRule(rules, { id: 'cyc-99', cycle_type: 'SUMMER' }, 'UG')).toBeNull()
  })

  it('computes course fees for online, 1st attempt, and subsequent attempts, plus late window and overrides', () => {
    const odeRule = makeRule({
      cycle_type: 'ODE',
      application_fee: 100,
      grade_card_fee: 600,
      first_attempt_subject_fee: 6000,
      subsequent_attempt_subject_fee: 3000,
      online_course_fee: 0,
      late_fee: 500,
    })

    const regularCourse = makeCourse({ id: 'c1', is_online: false })
    const onlineCourse = makeCourse({ id: 'c2', is_online: true })

    expect(computeCourseFee(regularCourse, 1, odeRule)).toBe(6000)
    expect(computeCourseFee(regularCourse, 2, odeRule)).toBe(3000)
    expect(computeCourseFee(onlineCourse, 1, odeRule)).toBe(0)
    expect(computeCourseFee(regularCourse, 1, null)).toBe(0)

    const summary = computeRegistrationFeeSummary({
      selectedCourses: [
        { course: regularCourse, attempt_number: 1, registration_category: 'ODE' },
        { course: regularCourse, attempt_number: 2, registration_category: 'ODE' },
        { course: onlineCourse, attempt_number: 1, registration_category: 'ODE' },
      ],
      matchedRule: odeRule,
      lateFeeStartsAt: '2026-12-01T00:00:00Z',
      appFeeOverride: '',
      gradeCardFeeOverride: '',
      lateFeeOverride: '',
      now: new Date('2026-12-04T00:00:00Z'),
    })
    expect(summary).toEqual({
      appFee: 100,
      gradeFee: 600,
      lateFee: 500,
      subjectTotal: 9000,
      total: 10200,
    })

    const overridden = computeRegistrationFeeSummary({
      selectedCourses: [{ course: regularCourse, attempt_number: 1, registration_category: 'ODE' }],
      matchedRule: odeRule,
      lateFeeStartsAt: '2026-12-01T00:00:00Z',
      appFeeOverride: '0',
      gradeCardFeeOverride: '300',
      lateFeeOverride: '0',
      now: new Date('2026-12-04T00:00:00Z'),
    })
    expect(overridden.total).toBe(6300)
  })

  it('maps cycle types to course registration categories', () => {
    expect(mapCycleToCourseCategory('REGULAR')).toBe('REGULAR')
    expect(mapCycleToCourseCategory('ODE')).toBe('ODE')
    expect(mapCycleToCourseCategory('SUMMER')).toBe('SUMMER')
    expect(mapCycleToCourseCategory('ARREAR')).toBe('ARREAR')
    expect(mapCycleToCourseCategory('SUPPLEMENTARY')).toBe('ARREAR')
    expect(mapCycleToCourseCategory('MAKEUP')).toBe('ARREAR')
  })

  it('exempts AUDIT special courses from exam subject fees while charging standard fees for EQUIVALENCE/OE', () => {
    const rule = {
      id: 'r1',
      institution_id: 'i1',
      exam_cycle_id: null,
      cycle_type: 'REGULAR',
      program_level: 'UG',
      application_fee: 100,
      grade_card_fee: 150,
      first_attempt_subject_fee: 400,
      subsequent_attempt_subject_fee: 500,
      online_course_fee: 0,
      late_fee: 0,
      is_active: true,
    } as never
    expect(isAuditCourse({ category_code: 'AUDIT' })).toBe(true)
    expect(computeCourseFee({ is_online: false, category_code: 'AUDIT', course_slot_type: 'AUDIT' }, 1, rule)).toBe(0)
    expect(computeCourseFee({ is_online: false, category_code: 'EQUIVALENCE', course_slot_type: 'EQUIVALENCE' }, 1, rule)).toBe(400)
  })

  it('sorts registrations uniformly by branch, semester, and ascending numeric USN', () => {
    const sorted = sortRegistrationsByBranchAndUsn([
      { program_code: 'SDS', period_name: 'Semester 3', student_reg_no: '1AM25SDS10' },
      { program_code: 'MCA', period_name: 'Semester 3', student_reg_no: '1AM25MC047' },
      { program_code: 'SDS', period_name: 'Semester 3', student_reg_no: '1AM25SDS02' },
      { program_code: 'LVS', period_name: 'Semester 3', student_reg_no: '1AM25LVS01' },
      { program_code: 'MCA', period_name: 'Semester 3', student_reg_no: '1AM25MC005' },
    ])
    expect(sorted.map((r) => r.student_reg_no)).toEqual([
      '1AM25LVS01',
      '1AM25MC005',
      '1AM25MC047',
      '1AM25SDS02',
      '1AM25SDS10',
    ])
  })

  it('auto-approves only ₹0 REGULAR cohort registrations when toggle is enabled', () => {
    expect(
      shouldAutoApproveCohortRegistration({ autoApproveRegular: true, defaultCategory: 'REGULAR', totalFee: 0 })
    ).toBe(true)
    expect(
      shouldAutoApproveCohortRegistration({ autoApproveRegular: true, defaultCategory: 'REGULAR', totalFee: 600 })
    ).toBe(false)
    expect(
      shouldAutoApproveCohortRegistration({ autoApproveRegular: true, defaultCategory: 'ARREAR', totalFee: 0 })
    ).toBe(false)
    expect(
      shouldAutoApproveCohortRegistration({ autoApproveRegular: false, defaultCategory: 'REGULAR', totalFee: 0 })
    ).toBe(false)
  })
})
