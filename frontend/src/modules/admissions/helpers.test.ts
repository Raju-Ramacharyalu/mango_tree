import { describe, expect, it } from 'vitest'
import type { AdmissionApplicationRow } from './types'
import {
  computeFeeStatus,
  countVerifiedDocs,
  getQuotasForInstitution,
  summarizeAdmissionsPipeline,
} from './helpers'

describe('group admissions helpers', () => {
  it('returns tailored admission quotas for VTU Engineering vs Bangalore University Degree colleges', () => {
    const vtu = getQuotasForInstitution({
      name: 'AMC Engineering College',
      university_affiliation: 'VTU Belagavi',
      institution_type: 'AUTONOMOUS',
    })
    expect(vtu).toContain('CET')
    expect(vtu).toContain('COMEDK')
    expect(vtu).toContain('MANAGEMENT')

    const bu = getQuotasForInstitution({
      name: 'AMC Degree College',
      university_affiliation: 'Bangalore University',
      institution_type: 'AFFILIATED',
    })
    expect(bu).toContain('MERIT_BU')
    expect(bu).toContain('MANAGEMENT')
    expect(bu).not.toContain('COMEDK')
  })

  it('computes payment statuses and document checklist readiness cleanly', () => {
    expect(computeFeeStatus(1000, 0)).toBe('PENDING')
    expect(computeFeeStatus(1000, 500)).toBe('PARTIAL')
    expect(computeFeeStatus(1000, 1000)).toBe('PAID')
    expect(computeFeeStatus(1000, 1500)).toBe('PAID')

    const partialDocs = countVerifiedDocs({ sslc: true, puc_or_diploma: true, photos: false, id_proof: true })
    expect(partialDocs).toEqual({ verified: 3, total: 8, requiredComplete: false })

    const readyDocs = countVerifiedDocs({ sslc: true, puc_or_diploma: true, photos: true, id_proof: true, tc: true })
    expect(readyDocs).toEqual({ verified: 5, total: 8, requiredComplete: true })
  })

  it('summarizes multi-college funnel metrics accurately', () => {
    const base = {
      id: 'a1',
      organization_id: 'org1',
      target_institution_id: 'inst1',
      academic_year: '2026-27',
      application_no: 'ADM-26-0001',
      stage: 'ENQUIRY',
      full_name: 'Candidate',
      phone: '9999999999',
      email: null,
      dob: null,
      gender: null,
      parent_name: null,
      parent_phone: null,
      city: null,
      state: 'Karnataka',
      source_channel: 'WALK_IN',
      counselor_name: null,
      target_program_id: null,
      target_program_code: 'CS',
      entry_type: 'REGULAR',
      admission_quota: 'MANAGEMENT',
      qualifying_exam: null,
      qualifying_percentage: null,
      entrance_rank: null,
      routed_to_role: 'ADMISSIONS_HEAD',
      approval_status: 'PENDING',
      approved_by: null,
      approved_at: null,
      approval_remarks: null,
      prospectus_fee_amount: 500,
      application_fee_amount: 500,
      fee_paid_amount: 0,
      fee_payment_status: 'PENDING',
      documents_checklist: {},
      admitted_student_id: null,
      admitted_enrollment_id: null,
      admitted_temp_id: null,
      admitted_at: null,
      remarks: null,
      created_at: '2026-12-04T00:00:00Z',
      updated_at: '2026-12-04T00:00:00Z',
    } as AdmissionApplicationRow

    const summary = summarizeAdmissionsPipeline([
      { ...base, id: '1', stage: 'ENQUIRY', fee_paid_amount: 0 },
      { ...base, id: '2', stage: 'DOCUMENTS_VERIFIED', approval_status: 'PENDING', fee_paid_amount: 1000 },
      { ...base, id: '3', stage: 'ADMITTED', approval_status: 'APPROVED', fee_paid_amount: 25000 },
    ])

    expect(summary).toEqual({
      total: 3,
      enquiries: 1,
      inProgress: 1,
      pendingApproval: 1,
      admitted: 1,
      totalCollected: 26000,
    })
  })
})
