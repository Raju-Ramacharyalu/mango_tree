import { describe, expect, it } from 'vitest'
import {
  buildNextTapalRegisterNo,
  buildTapalCsv,
  classifyTapalDueStatus,
  computeTotalPendingApprovals,
} from './principalDeskHelpers'
import { filterCircularsForAudience } from './PortalCircularsFeed'

describe('principalDeskHelpers', () => {
  it('sums all five principal approval queues accurately', () => {
    expect(
      computeTotalPendingApprovals({
        pending_leaves_count: 3,
        pending_rnd_count: 2,
        pending_vacancies_count: 1,
        pending_hr_offers_count: 4,
        pending_indents_count: 2,
      })
    ).toBe(12)
    expect(computeTotalPendingApprovals(null)).toBe(0)
  })

  it('generates sequential inward/outward Tapal register numbers per year', () => {
    expect(buildNextTapalRegisterNo('INWARD', ['INW-27-0001', 'INW-27-0004', 'OUT-27-0009'], '27')).toBe(
      'INW-27-0005'
    )
    expect(buildNextTapalRegisterNo('OUTWARD', ['INW-27-0001'], '27')).toBe('OUT-27-0001')
  })

  it('classifies Tapal due dates and exports BOM-prefixed CSV', () => {
    expect(classifyTapalDueStatus('2027-01-01', 'OPEN', '2027-01-02')).toBe('OVERDUE')
    expect(classifyTapalDueStatus('2027-01-04', 'IN_PROGRESS', '2027-01-02')).toBe('DUE_SOON')
    expect(classifyTapalDueStatus('2027-01-15', 'OPEN', '2027-01-02')).toBe('ON_TRACK')
    expect(classifyTapalDueStatus('2026-12-01', 'CLOSED', '2027-01-02')).toBe('CLOSED')

    const csv = buildTapalCsv([
      {
        id: 't1',
        entry_type: 'INWARD',
        register_number: 'INW-27-0001',
        entry_date: '2027-01-02',
        source_body: 'VTU',
        counterparty_name: 'Registrar VTU Belagavi',
        letter_ref_no: 'VTU/ACA/2027/11',
        subject: 'Autonomous LIC Inspection Schedule',
        assigned_to_label: 'Dean Academics',
        due_date: '2027-01-10',
        priority: 'HIGH',
        status: 'OPEN',
        action_notes: 'Prepare SSR folder',
        closed_at: null,
        created_at: '2027-01-02T09:00:00Z',
      },
    ])
    expect(csv.startsWith('\uFEFFRegister_No,')).toBe(true)
    expect(csv).toContain('"INW-27-0001","INWARD","2027-01-02","VTU"')
  })

  it('filters published circulars strictly by target audience for Student and Faculty portals', () => {
    const sample = [
      { id: '1', ref_number: 'R1', doc_type: 'CIRCULAR' as const, academic_year: '2026-27', issue_date: '2027-01-02', subject: 'Campus Holiday', body_text: 'Body', target_audience: 'ALL' as const, priority: 'NORMAL' as const, status: 'PUBLISHED' as const, copy_to_list: null, signatory_label: 'Principal', include_signature: true, published_at: null, created_at: '' },
      { id: '2', ref_number: 'R2', doc_type: 'OFFICE_ORDER' as const, academic_year: '2026-27', issue_date: '2027-01-02', subject: 'Faculty Appraisal', body_text: 'Body', target_audience: 'FACULTY' as const, priority: 'IMPORTANT' as const, status: 'PUBLISHED' as const, copy_to_list: null, signatory_label: 'Principal', include_signature: true, published_at: null, created_at: '' },
      { id: '3', ref_number: 'R3', doc_type: 'NOTICE' as const, academic_year: '2026-27', issue_date: '2027-01-02', subject: 'Draft Notice', body_text: 'Body', target_audience: 'STUDENTS' as const, priority: 'NORMAL' as const, status: 'DRAFT' as const, copy_to_list: null, signatory_label: 'Principal', include_signature: true, published_at: null, created_at: '' },
    ]
    expect(filterCircularsForAudience(sample, ['ALL', 'STUDENTS']).map((c) => c.id)).toEqual(['1'])
    expect(filterCircularsForAudience(sample, ['ALL', 'FACULTY', 'NON_TEACHING', 'HODS']).map((c) => c.id)).toEqual(['1', '2'])
  })
})
