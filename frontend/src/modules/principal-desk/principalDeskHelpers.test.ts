import { describe, expect, it } from 'vitest'
import {
  buildNextTapalRegisterNo,
  buildTapalCsv,
  classifyTapalDueStatus,
  computeTotalPendingApprovals,
} from './principalDeskHelpers'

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
})
