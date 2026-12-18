import { describe, expect, it } from 'vitest'
import {
  filterRegistrationsByDeptView,
  inferSlotFromCategoryCode,
  isCrossDepartmentRegistration,
  isSpecialCourseSlot,
} from './studentMappingHelpers'

describe('studentMappingHelpers (Special Courses & Cross-Dept OE Scope)', () => {
  it('classifies AUDIT and EQUIVALENCE as dedicated Special Courses', () => {
    expect(isSpecialCourseSlot('AUDIT')).toBe(true)
    expect(isSpecialCourseSlot('EQUIVALENCE')).toBe(true)
    expect(isSpecialCourseSlot('PE')).toBe(false)
    expect(inferSlotFromCategoryCode('AUDIT')).toBe('AUDIT')
    expect(inferSlotFromCategoryCode('EQUIVALENCE')).toBe('EQUIVALENCE')
    expect(inferSlotFromCategoryCode('OE')).toBe('OE')
  })

  it('separates Home Dept and Offering Dept visibility for cross-department OE students', () => {
    const rows = [
      { id: 'r1', home_academic_unit_id: 'u-cse', offering_academic_unit_id: 'u-me', course_slot_type: 'OE' },
      { id: 'r2', home_academic_unit_id: 'u-cse', offering_academic_unit_id: 'u-cse', course_slot_type: 'PE' },
      { id: 'r3', home_academic_unit_id: 'u-ece', offering_academic_unit_id: 'u-me', course_slot_type: 'AUDIT' },
    ]
    expect(isCrossDepartmentRegistration(rows[0])).toBe(true)
    expect(isCrossDepartmentRegistration(rows[1])).toBe(false)

    // ME Offering Dept sees CSE OE student and ECE Audit student attending ME classes
    expect(filterRegistrationsByDeptView(rows, 'OFFERING_DEPT', ['u-me']).map((r) => r.id)).toEqual(['r1', 'r3'])
    // CSE Home Dept sees both of its own students (including the one taking ME's OE)
    expect(filterRegistrationsByDeptView(rows, 'HOME_DEPT', ['u-cse']).map((r) => r.id)).toEqual(['r1', 'r2'])
  })
})
