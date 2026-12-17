import { describe, expect, it } from 'vitest'
import {
  buildFixedPageSegments,
  buildSegmentsFromCoverPages,
  mergeSegmentWithPrevious,
  orderScriptsForScanning,
  resolveBlindPageList,
  splitSegmentAtPage,
  validateSegmentsAgainstScripts,
} from './osmHelpers'

describe('digital-osm helpers (Page-1 barcode indexing & blind page isolation)', () => {
  it('orders scripts cleanly in Form A USN order vs Dummy order while excluding AB/MPC', () => {
    const scripts = [
      { id: 's1', script_sequence: 2, dummy_code: 'AB2', student_reg_no: '1AM25CS010', student_name: 'B', is_absent: false, is_malpractice: false },
      { id: 's2', script_sequence: 1, dummy_code: 'AB1', student_reg_no: '1AM25CS002', student_name: 'A', is_absent: false, is_malpractice: false },
      { id: 's3', script_sequence: 3, dummy_code: 'AB3', student_reg_no: '1AM25CS001', student_name: 'Abs', is_absent: true, is_malpractice: false },
      { id: 's4', script_sequence: 4, dummy_code: 'AB4', student_reg_no: '1AM25CS003', student_name: 'Mpc', is_absent: false, is_malpractice: true },
    ]
    expect(orderScriptsForScanning(scripts, 'USN_ORDER').map((s) => s.student_reg_no)).toEqual([
      '1AM25CS002',
      '1AM25CS010',
    ])
    expect(orderScriptsForScanning(scripts, 'DUMMY_ORDER').map((s) => s.dummy_code)).toEqual(['AB1', 'AB2'])
  })

  it('excludes Page 1 covers, filters stray extra-sheet hits, and supports split/merge recovery', () => {
    const segs = buildSegmentsFromCoverPages(
      [
        { page: 1, barcode: 'BK001' },
        { page: 2, barcode: 'STRAY' },
        { page: 25, barcode: 'BK002' },
        { page: 73, barcode: 'BK004' },
      ],
      96,
      4
    )
    expect(segs.map((s) => [s.coverPage, s.pageStart, s.pageEnd])).toEqual([
      [1, 2, 24],
      [25, 26, 72],
      [73, 74, 96],
    ])

    // Detect 48-page missed-barcode anomaly on index 1
    const check = validateSegmentsAgainstScripts(segs, 4)
    expect(check.status).toBe('TOO_FEW')
    expect(check.suspiciousIndices).toContain(1)

    // Split missed booklet at cover page 49 -> now matches 4 booklets!
    const split = splitSegmentAtPage(segs, 1, 49)
    expect(split.map((s) => [s.coverPage, s.pageStart, s.pageEnd])).toEqual([
      [1, 2, 24],
      [25, 26, 48],
      [49, 50, 72],
      [73, 74, 96],
    ])
    expect(validateSegmentsAgainstScripts(split, 4).status).toBe('MATCH')

    // Merge reverses cleanly
    const merged = mergeSegmentWithPrevious(split, 2)
    expect(merged).toHaveLength(3)
    expect(merged[1].pageEnd).toBe(72)
  })

  it('builds fixed-page segments and strictly isolates blind page lists without Page 1', () => {
    const fixed = buildFixedPageSegments(48, 24)
    expect(fixed.map((s) => [s.coverPage, s.pageStart, s.pageEnd])).toEqual([
      [1, 2, 24],
      [25, 26, 48],
    ])
    const blind = resolveBlindPageList(2, 24)
    expect(blind[0]).toBe(2)
    expect(blind[blind.length - 1]).toBe(24)
    expect(blind.includes(1)).toBe(false)
    expect(resolveBlindPageList(1, 24)).toEqual([])
  })
})
