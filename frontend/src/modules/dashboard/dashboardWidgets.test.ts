import { describe, expect, it } from 'vitest'
import type { UserMembership } from '@/types/auth'
import { resolveUserAccess } from '@/app/rbac'
import {
  buildRoleActionItems,
  buildRoleQuickLinks,
  resolveDashboardPersona,
  type DashboardActionMetrics,
} from './dashboardWidgets'

function makeMembership(roles: string[]): UserMembership {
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
    staffScope: null,
  }
}

const SAMPLE_METRICS: DashboardActionMetrics = {
  pendingResultCycles: 1,
  pendingSeatApprovals: 4,
  admissionsCollected: 18500,
  pendingHrPrincipalRound: 2,
  openCadreVacancies: 3,
  pendingStoreIndents: 2,
  pendingSeePapers: 5,
  undecodedBundles: 6,
  pendingExamRegs: 12,
  withheldHallTickets: 1,
}

describe('dashboardWidgets role-tailored personas & queues', () => {
  it('routes Principal to Principal Approval Desk with result, seat, HR, and store sign-off items', () => {
    const access = resolveUserAccess({
      platformRoles: [],
      activeMembership: makeMembership(['PRINCIPAL_DIRECTOR']),
      context: 'INSTITUTION',
      previewTier: 'ALL',
    })
    const persona = resolveDashboardPersona(access, ['PRINCIPAL_DIRECTOR'])
    expect(persona).toBe('PRINCIPAL')

    const items = buildRoleActionItems(persona, SAMPLE_METRICS, access.canAccessRoute)
    expect(items.map((i) => i.id)).toEqual(['result-approvals', 'seat-approvals', 'hr-principal', 'store-indents'])
    expect(items[0].tone).toBe('urgent')
  })

  it('routes COE to COE Operations Center and hides unauthorized links from HOD without BOS/BOE', () => {
    const coeAccess = resolveUserAccess({
      platformRoles: [],
      activeMembership: makeMembership(['EXAM_CONTROLLER']),
      context: 'INSTITUTION',
      previewTier: 'ALL',
    })
    const coePersona = resolveDashboardPersona(coeAccess, ['EXAM_CONTROLLER'])
    expect(coePersona).toBe('COE')
    const coeItems = buildRoleActionItems(coePersona, SAMPLE_METRICS, coeAccess.canAccessRoute)
    expect(coeItems.map((i) => i.id)).toEqual(['coe-pending-regs', 'coe-see-papers', 'coe-bundles', 'coe-indents'])

    const hodAccess = resolveUserAccess({
      platformRoles: [],
      activeMembership: makeMembership(['HOD']),
      context: 'INSTITUTION',
      previewTier: 'ALL',
    })
    const hodPersona = resolveDashboardPersona(hodAccess, ['HOD'])
    expect(hodPersona).toBe('HOD')
    const hodLinks = buildRoleQuickLinks(hodPersona, hodAccess)
    expect(hodLinks.some((l) => l.to === '/committees')).toBe(false)
    expect(hodLinks.some((l) => l.to === '/front-office')).toBe(false)
    expect(hodLinks.some((l) => l.to === '/department')).toBe(true)
    expect(hodLinks.some((l) => l.to === '/hr-recruitment')).toBe(true)
  })

  it('routes Finance Controller to Finance Desk with only authorized financial routes', () => {
    const finAccess = resolveUserAccess({
      platformRoles: [],
      activeMembership: makeMembership(['FINANCE_CONTROLLER']),
      context: 'INSTITUTION',
      previewTier: 'ALL',
    })
    const finPersona = resolveDashboardPersona(finAccess, ['FINANCE_CONTROLLER'])
    expect(finPersona).toBe('FINANCE')
    const finLinks = buildRoleQuickLinks(finPersona, finAccess)
    expect(finLinks.map((l) => l.to)).toEqual(['/front-office', '/admissions', '/exams', '/operations'])
  })
})
