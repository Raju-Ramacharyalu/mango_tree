import { describe, expect, it } from 'vitest'
import {
  buildScheduleFromTenantPreset,
  FEE_MASTER_PRESETS,
  getStudyYearOptionsForLevel,
  normalizeLedgerCode,
  normalizeRouteCode,
  resolveInstitutionFeeMasters,
} from './feeMasterHelpers'

describe('multi-tenant institution fee master helpers', () => {
  it('normalizes arbitrary route and Tally ledger codes cleanly for any state/institution', () => {
    expect(normalizeRouteCode('mht-cet cap round')).toBe('MHT_CET_CAP_ROUND')
    expect(normalizeRouteCode('  PIO / OCI ')).toBe('PIO_OCI')
    expect(normalizeLedgerCode('fee hostel mess')).toBe('FEE-HOSTEL-MESS')
  })

  it('derives dynamic study years per configured program level (2-yr PG, 5-yr B.Arch, 7-yr School)', () => {
    const engg = resolveInstitutionFeeMasters(FEE_MASTER_PRESETS.KA_VTU_ENGG.config)
    expect(getStudyYearOptionsForLevel(engg, 'PG')).toEqual([1, 2])
    expect(getStudyYearOptionsForLevel(engg, 'UG')).toEqual([1, 2, 3, 4, 5])

    const school = resolveInstitutionFeeMasters(FEE_MASTER_PRESETS.PU_SCHOOL.config)
    expect(getStudyYearOptionsForLevel(school, 'PUC')).toEqual([1, 2])
    expect(getStudyYearOptionsForLevel(school, 'PRIMARY')).toEqual([1, 2, 3, 4, 5, 6, 7])
  })

  it('generates exact tenant-configured split schedules (e.g. quarterly 25% x 4)', () => {
    const sched = buildScheduleFromTenantPreset({
      targetAmount: 100001,
      preset: { id: 'QUARTERLY', label: 'Quarterly', splits_pct: [25, 25, 25, 25], day_offsets: [0, 75, 150, 225] },
      firstDueDateIso: '2026-06-01',
    })
    expect(sched).toHaveLength(4)
    expect(sched.reduce((s, r) => s + r.due_amount, 0)).toBe(100001)
    expect(sched[0].due_date).toBe('2026-06-01')
  })
})
