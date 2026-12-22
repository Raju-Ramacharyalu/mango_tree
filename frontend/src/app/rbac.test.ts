import { describe, expect, it } from 'vitest'
import type { UserMembership } from '@/types/auth'
import { resolveStandaloneMobileApp, resolveUserAccess } from './rbac'

function makeMembership(roles: string[], unitName: string | null = 'Computer Science'): UserMembership {
  return {
    membership_id: 'm1',
    institution_id: 'inst-1',
    is_default: true,
    institution: {
      id: 'inst-1',
      code: 'AMCEC',
      name: 'AMC Engineering College',
      short_name: 'AMCEC',
      status: 'ACTIVE',
    },
    roles,
    roleDetails: [],
    staffScope: unitName
      ? {
          staff_profile_id: 'sp-1',
          employee_code: 'CS01',
          designation: 'Professor',
          academic_unit_id: 'u-1',
          academic_unit_code: 'CSE',
          academic_unit_name: unitName,
          is_evaluator: true,
        }
      : null,
  }
}

describe('resolveUserAccess role-based views & isolation', () => {
  it('scopes general FACULTY to Faculty Portal landing and read-only timetable/appearing exam tabs', () => {
    const a = resolveUserAccess({
      platformRoles: [],
      activeMembership: makeMembership(['FACULTY']),
      context: 'INSTITUTION',
      previewTier: 'ALL',
    })

    expect(a.defaultHomePath).toBe('/faculty-portal')
    expect(a.canAccessRoute('/')).toBe(false)
    expect(a.canAccessRoute('/faculty-portal')).toBe(true)
    expect(a.canAccessRoute('/front-office')).toBe(false)
    expect(a.canAccessRoute('/qp-vault')).toBe(false)
    expect(a.canAccessRoute('/department')).toBe(false)
    expect(a.allowedExamTabs).toEqual(['timetable', 'appearing'])
    expect(a.examCapabilities.canDecodeBundles).toBe(false)
    expect(a.examCapabilities.canPublishResults).toBe(false)
  })

  it('separates EXAM_STAFF from COE confidential decoding, QP Vault, and result publishing', () => {
    const staff = resolveUserAccess({
      platformRoles: [],
      activeMembership: makeMembership(['EXAM_STAFF'], null),
      context: 'INSTITUTION',
      previewTier: 'ALL',
    })
    const coe = resolveUserAccess({
      platformRoles: [],
      activeMembership: makeMembership(['EXAM_CONTROLLER'], null),
      context: 'INSTITUTION',
      previewTier: 'ALL',
    })

    expect(staff.defaultHomePath).toBe('/exams')
    expect(staff.canAccessRoute('/qp-vault')).toBe(false)
    expect(staff.canAccessRoute('/front-office')).toBe(false)
    expect(staff.allowedExamTabs).not.toContain('bundles')
    expect(staff.allowedExamTabs).not.toContain('results')
    expect(staff.allowedExamTabs).toContain('allotments')
    expect(staff.examCapabilities.canDecodeBundles).toBe(false)
    expect(staff.examCapabilities.canPublishResults).toBe(false)

    expect(coe.canAccessRoute('/qp-vault')).toBe(true)
    expect(coe.allowedExamTabs).toContain('bundles')
    expect(coe.allowedExamTabs).toContain('results')
    expect(coe.examCapabilities.canDecodeBundles).toBe(true)
    expect(coe.examCapabilities.canManageCycles).toBe(true)
    expect(coe.remunerationCapabilities.canGenerateBills).toBe(true)
    expect(coe.remunerationCapabilities.canVerifyCoe).toBe(true)
    expect(coe.remunerationCapabilities.canMarkPaid).toBe(false)
    expect(staff.remunerationCapabilities.canGenerateBills).toBe(true)
    expect(staff.remunerationCapabilities.canVerifyCoe).toBe(false)
  })

  it('gives PRINCIPAL_DIRECTOR publish sign-off without bundle decoding, and overlays BOS/BOE strictly for committee members', () => {
    const principal = resolveUserAccess({
      platformRoles: [],
      activeMembership: makeMembership(['PRINCIPAL_DIRECTOR'], null),
      context: 'INSTITUTION',
      previewTier: 'ALL',
    })
    expect(principal.examCapabilities.canPublishResults).toBe(true)
    expect(principal.examCapabilities.canDecodeBundles).toBe(false)
    expect(principal.allowedExamTabs).not.toContain('bundles')

    const hodOnly = resolveUserAccess({
      platformRoles: [],
      activeMembership: makeMembership(['HOD']),
      context: 'INSTITUTION',
      previewTier: 'ALL',
    })
    expect(hodOnly.canAccessRoute('/department')).toBe(true)
    expect(hodOnly.canAccessRoute('/committees')).toBe(false)
    expect(hodOnly.canAccessRoute('/front-office')).toBe(false)
    expect(hodOnly.allowedGovernanceTabs).not.toContain('curriculum')
    expect(hodOnly.allowedGovernanceTabs).not.toContain('boe-nominations')

    const hodWithBos = resolveUserAccess({
      platformRoles: [],
      activeMembership: makeMembership(['HOD', 'BOS_MEMBER']),
      context: 'INSTITUTION',
      previewTier: 'ALL',
    })
    expect(hodWithBos.canAccessRoute('/committees')).toBe(true)
    expect(hodWithBos.allowedGovernanceTabs).toContain('curriculum')
    expect(hodWithBos.allowedGovernanceTabs).not.toContain('boe-nominations')
  })

  it('segregates FRONT_OFFICE, FINANCE_CLERK, HR_COORDINATOR, OPERATIONS_STAFF, and STUDENT cleanly', () => {
    const fo = resolveUserAccess({
      platformRoles: [],
      activeMembership: makeMembership(['FRONT_OFFICE'], null),
      context: 'INSTITUTION',
      previewTier: 'ALL',
    })
    expect(fo.defaultHomePath).toBe('/front-office')
    expect(fo.allowedFrontOfficeTabs).toEqual(['registrations', 'status-roster', 'identity-desk'])
    expect(fo.frontOfficeCapabilities.canManagePayments).toBe(false)
    expect(fo.canAccessRoute('/exams')).toBe(false)

    const fin = resolveUserAccess({
      platformRoles: [],
      activeMembership: makeMembership(['FINANCE_CLERK'], null),
      context: 'INSTITUTION',
      previewTier: 'ALL',
    })
    expect(fin.defaultHomePath).toBe('/front-office')
    expect(fin.allowedFrontOfficeTabs).toEqual(['payments-hub'])
    expect(fin.frontOfficeCapabilities.canReconcilePayments).toBe(true)

    const hr = resolveUserAccess({
      platformRoles: [],
      activeMembership: makeMembership(['HR_COORDINATOR'], null),
      context: 'INSTITUTION',
      previewTier: 'ALL',
    })
    expect(hr.defaultHomePath).toBe('/hr-recruitment')
    expect(hr.canAccessRoute('/hr-recruitment')).toBe(true)
    expect(hr.canAccessRoute('/users')).toBe(true)
    expect(hr.hrCapabilities.canManageCandidates).toBe(true)
    expect(hr.hrCapabilities.canOnboardStaff).toBe(true)
    expect(hr.hrCapabilities.canApproveOffer).toBe(false)
    expect(hr.allowedGovernanceTabs).toEqual(['faculty-360', 'cadre-vacancies'])
    expect(hr.canAccessRoute('/exams')).toBe(false)

    const ops = resolveUserAccess({
      platformRoles: [],
      activeMembership: makeMembership(['OPERATIONS_STAFF'], null),
      context: 'INSTITUTION',
      previewTier: 'ALL',
    })
    expect(ops.defaultHomePath).toBe('/operations')
    expect(ops.allowedOperationsTabs).toEqual(['indents', 'mis'])
    expect(ops.operationsCapabilities.canApproveOrIssueIndents).toBe(true)
    expect(ops.canAccessRoute('/front-office')).toBe(false)

    const stu = resolveUserAccess({
      platformRoles: [],
      activeMembership: makeMembership(['STUDENT'], null),
      context: 'INSTITUTION',
      previewTier: 'ALL',
    })
    expect(stu.defaultHomePath).toBe('/student-portal')
    expect(stu.canAccessRoute('/')).toBe(false)
    expect(stu.canAccessRoute('/student-portal')).toBe(true)

    const counselor = resolveUserAccess({
      platformRoles: [],
      activeMembership: makeMembership(['ADMISSIONS_COUNSELOR'], null),
      context: 'INSTITUTION',
      previewTier: 'ALL',
    })
    expect(counselor.defaultHomePath).toBe('/admissions')
    expect(counselor.canAccessRoute('/admissions')).toBe(true)
    expect(counselor.admissionsCapabilities.canCreateEnquiry).toBe(true)
    expect(counselor.admissionsCapabilities.canApproveSeat).toBe(false)
    expect(counselor.admissionsCapabilities.canAdmitStudent).toBe(false)

    const admHead = resolveUserAccess({
      platformRoles: [],
      activeMembership: makeMembership(['ADMISSIONS_HEAD'], null),
      context: 'INSTITUTION',
      previewTier: 'ALL',
    })
    expect(admHead.canAccessRoute('/admissions')).toBe(true)
    expect(admHead.admissionsCapabilities.canApproveSeat).toBe(true)
    expect(admHead.admissionsCapabilities.canAdmitStudent).toBe(true)
  })
})

describe('resolveStandaloneMobileApp', () => {
  const mkMembership = (roles: string[]) =>
    ({
      institution_id: 'inst-1',
      roles,
      roleDetails: [],
      institution: { id: 'inst-1', code: 'INST', name: 'Demo College' },
    }) as never

  it('routes pure STUDENT and pure FACULTY/EVALUATOR accounts to standalone mobile shells', () => {
    expect(resolveStandaloneMobileApp([], mkMembership(['STUDENT']))).toBe('STUDENT')
    expect(resolveStandaloneMobileApp([], mkMembership(['FACULTY']))).toBe('FACULTY')
    expect(resolveStandaloneMobileApp([], mkMembership(['FACULTY', 'EVALUATOR']))).toBe('FACULTY')
  })

  it('keeps HOD, Admin, COE, and Platform Staff in the desktop ERP shell', () => {
    expect(resolveStandaloneMobileApp([], mkMembership(['FACULTY', 'HOD']))).toBeNull()
    expect(resolveStandaloneMobileApp([], mkMembership(['INSTITUTION_ADMIN']))).toBeNull()
    expect(resolveStandaloneMobileApp(['PLATFORM_ADMIN'], mkMembership(['STUDENT']))).toBeNull()
  })
})
