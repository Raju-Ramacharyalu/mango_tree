import { describe, expect, it } from 'vitest'
import { buildCourseBranchBundles, type BundleSourceScript } from './bundleEngine'

function makeScript(idx: number): BundleSourceScript {
  const num = String(idx).padStart(3, '0')
  return {
    seat_allotment_id: `seat-${idx}`,
    registration_id: `reg-${idx}`,
    registration_course_id: `rc-${idx}`,
    student_id: `stu-${idx}`,
    student_reg_no: `1AM25MC${num}`,
    student_name: `Student ${idx}`,
    course_id: 'course-1',
    course_code: '25MCAE311A',
    course_title: 'Ethical Hacking',
    effective_course_code: '25MCAE311A',
    program_id: 'prog-mca',
    program_code: 'MCA',
    program_level: 'PG',
    booklet_number: null,
    is_malpractice: false,
  }
}

describe('bundleEngine sequential vs optional blind shuffle coding', () => {
  it('preserves strict ascending USN order and sequential prefixes (AA, AB) when shuffleDummyCodes is false', () => {
    // Deliberately pass USNs out of order
    const scripts = [makeScript(5), makeScript(1), makeScript(4), makeScript(2), makeScript(3), makeScript(6)]
    const bundles = buildCourseBranchBundles({
      scripts,
      maxBundleSize: 3,
      splitSeriesBranches: [],
      splitAllBranches: false,
      shuffleDummyCodes: false,
      cycleCode: 'LEGACY-C15',
      dummyCodeStyle: 'POCKET_SHORT',
    })

    expect(bundles).toHaveLength(2)
    expect(bundles[0].scripts.map((s) => s.student_reg_no)).toEqual([
      '1AM25MC001',
      '1AM25MC002',
      '1AM25MC003',
    ])
    expect(bundles[0].scripts.map((s) => s.dummy_code)).toEqual(['AA1', 'AA2', 'AA3'])
    expect(bundles[1].scripts.map((s) => s.student_reg_no)).toEqual([
      '1AM25MC004',
      '1AM25MC005',
      '1AM25MC006',
    ])
    expect(bundles[1].scripts.map((s) => s.dummy_code)).toEqual(['AB1', 'AB2', 'AB3'])
  })

  it('keeps optional blind shuffling available when shuffleDummyCodes is true', () => {
    const scripts = Array.from({ length: 12 }, (_, i) => makeScript(i + 1))
    const bundles = buildCourseBranchBundles({
      scripts,
      maxBundleSize: 12,
      splitSeriesBranches: [],
      splitAllBranches: false,
      shuffleDummyCodes: true,
      cycleCode: 'LEGACY-C15',
      dummyCodeStyle: 'POCKET_SHORT',
    })

    expect(bundles).toHaveLength(1)
    const usns = bundles[0].scripts.map((s) => s.student_reg_no)
    const sortedUsns = [...usns].sort()
    expect(usns).not.toEqual(sortedUsns)
  })
})
