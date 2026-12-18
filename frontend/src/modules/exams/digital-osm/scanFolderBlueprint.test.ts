import { describe, expect, it } from 'vitest'
import { buildScanBlueprintPlan, sanitizePathSegment } from './scanFolderBlueprint'

describe('scanFolderBlueprint (Open Book Course-Code folder generator)', () => {
  it('sanitizes Windows and macOS illegal path characters cleanly', () => {
    expect(sanitizePathSegment('1BMATS101 / A:B*')).toBe('1BMATS101_A_B')
    expect(sanitizePathSegment('   ...  ', 'FALLBACK')).toBe('FALLBACK')
  })

  it('groups bundles by Course Code with checklists, CSV manifest, and OS helper scripts', () => {
    const plan = buildScanBlueprintPlan('SEE-2026-ODD', [
      {
        bundle_code: '1BMATS101-CS-1AM-B02',
        effective_course_code: '1BMATS101',
        course_title: 'Calculus and Linear Algebra',
        program_code: 'CS',
        program_level: 'UG',
        usn_series_prefix: '1AM',
        script_count: 18,
      },
      {
        bundle_code: '1BMATS101-CS-1AM-B01',
        effective_course_code: '1BMATS101',
        course_title: 'Calculus and Linear Algebra',
        program_code: 'CS',
        program_level: 'UG',
        usn_series_prefix: '1AM',
        script_count: 20,
        scan_file_name: 'SCAN_001.pdf',
        scan_indexed_at: '2026-12-18T04:00:00Z',
      },
      {
        bundle_code: '1BESC104B-EC-B01',
        effective_course_code: '1BESC104B',
        course_title: 'Intro to Electrical Engg',
        program_code: 'EC',
        program_level: 'UG',
        script_count: 15,
      },
    ])

    expect(plan.cycleFolder).toBe('SEE-2026-ODD')
    expect(plan.totalBundles).toBe(3)
    expect(plan.totalScripts).toBe(53)
    expect(plan.courses.map((c) => c.courseCode)).toEqual(['1BESC104B', '1BMATS101'])

    const mathFolder = plan.courses[1]
    expect(mathFolder.bundles.map((b) => b.targetFileName)).toEqual([
      'SCAN_001.pdf',
      '1BMATS101-CS-1AM-B02.pdf',
    ])
    expect(mathFolder.checklistText).toContain('SCAN_001.pdf')
    expect(mathFolder.checklistText).toContain('[INDEXED]')
    expect(plan.manifestCsv).toContain('Scans/SEE-2026-ODD/1BMATS101')
    expect(plan.windowsBatScript).toContain('mkdir "%~dp01BMATS101" 2>nul')
    expect(plan.macCommandScript).toContain('mkdir -p "1BMATS101"')
  })
})
