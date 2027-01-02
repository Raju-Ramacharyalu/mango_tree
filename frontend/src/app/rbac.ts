import type {
  AdminPreviewTier,
  RoleDescriptor,
  RoleScopeLevel,
  UserMembership,
  WorkspaceContext,
  WorkspaceTier,
} from '@/types/auth'

export type ExamTabId =
  | 'cycles'
  | 'fees'
  | 'registrations'
  | 'timetable'
  | 'appearing'
  | 'hall-tickets'
  | 'allotments'
  | 'lab-exams'
  | 'forms-qpds'
  | 'bundles'
  | 'eval-desk'
  | 'results'
  | 'revaluation'
  | 'promotion'

export type FrontOfficeTabId = 'payments-hub' | 'registrations' | 'status-roster' | 'identity-desk'

export type OperationsTabId = 'nominations' | 'invigilation' | 'evaluation' | 'remuneration' | 'indents' | 'mis'

export type GovernanceTabId =
  | 'curriculum'
  | 'allocations'
  | 'ia-allocations'
  | 'boe-nominations'
  | 'qbank'
  | 'faculty-360'
  | 'cadre-vacancies'
  | 'cie'
  | 'roles-committees'

export const ROLE_FALLBACK_META: Record<string, { tier: WorkspaceTier; scope: RoleScopeLevel }> = {
  INSTITUTION_ADMIN: { tier: 'LEAD_TEAM', scope: 'INSTITUTION' },
  TRUST_ADMIN: { tier: 'MANAGEMENT', scope: 'INSTITUTION' },
  MANAGEMENT_EXEC: { tier: 'MANAGEMENT', scope: 'INSTITUTION' },
  FINANCE_CONTROLLER: { tier: 'MANAGEMENT', scope: 'INSTITUTION' },
  PRINCIPAL_DIRECTOR: { tier: 'LEAD_TEAM', scope: 'INSTITUTION' },
  VICE_PRINCIPAL: { tier: 'LEAD_TEAM', scope: 'INSTITUTION' },
  EXAM_CONTROLLER: { tier: 'LEAD_TEAM', scope: 'INSTITUTION' },
  DEAN_ACADEMICS: { tier: 'LEAD_TEAM', scope: 'INSTITUTION' },
  DEAN_FIRST_YEAR: { tier: 'LEAD_TEAM', scope: 'FIRST_YEAR' },
  ACADEMIC_ADVISOR: { tier: 'LEAD_TEAM', scope: 'INSTITUTION' },
  HOD: { tier: 'LEAD_TEAM', scope: 'ACADEMIC_UNIT' },
  BOS_CHAIR: { tier: 'LEAD_TEAM', scope: 'ACADEMIC_UNIT' },
  BOS_MEMBER: { tier: 'LEAD_TEAM', scope: 'ACADEMIC_UNIT' },
  BOE_CHAIR: { tier: 'LEAD_TEAM', scope: 'ACADEMIC_UNIT' },
  BOE_MEMBER: { tier: 'LEAD_TEAM', scope: 'ACADEMIC_UNIT' },
  ACADEMIC_ADMIN: { tier: 'LEAD_TEAM', scope: 'INSTITUTION' },
  DEPT_ADMIN: { tier: 'LEAD_TEAM', scope: 'ACADEMIC_UNIT' },
  ADMISSIONS_HEAD: { tier: 'LEAD_TEAM', scope: 'INSTITUTION' },
  FRONT_OFFICE: { tier: 'OPERATIONAL', scope: 'INSTITUTION' },
  ADMISSIONS_COUNSELOR: { tier: 'OPERATIONAL', scope: 'INSTITUTION' },
  HR_COORDINATOR: { tier: 'OPERATIONAL', scope: 'INSTITUTION' },
  OPERATIONS_STAFF: { tier: 'OPERATIONAL', scope: 'INSTITUTION' },
  SECURITY_ESTATE: { tier: 'OPERATIONAL', scope: 'INSTITUTION' },
  LIBRARIAN: { tier: 'LEAD_TEAM', scope: 'INSTITUTION' },
  LIBRARY_STAFF: { tier: 'OPERATIONAL', scope: 'INSTITUTION' },
  FINANCE_CLERK: { tier: 'OPERATIONAL', scope: 'INSTITUTION' },
  DEPT_COORDINATOR: { tier: 'OPERATIONAL', scope: 'ACADEMIC_UNIT' },
  EXAM_STAFF: { tier: 'OPERATIONAL', scope: 'INSTITUTION' },
  FACULTY: { tier: 'OPERATIONAL', scope: 'SELF' },
  EVALUATOR: { tier: 'OPERATIONAL', scope: 'SELF' },
  STUDENT: { tier: 'OPERATIONAL', scope: 'SELF' },
}

export const TIER_LABELS: Record<AdminPreviewTier, string> = {
  ALL: 'Full Command Access',
  MANAGEMENT: 'Management Team',
  LEAD_TEAM: 'Lead Team',
  OPERATIONAL: 'Operational User',
}

export const ALL_EXAM_TABS: ExamTabId[] = [
  'cycles',
  'fees',
  'registrations',
  'timetable',
  'appearing',
  'hall-tickets',
  'allotments',
  'lab-exams',
  'forms-qpds',
  'bundles',
  'eval-desk',
  'results',
  'revaluation',
  'promotion',
]

export const ALL_FRONT_OFFICE_TABS: FrontOfficeTabId[] = [
  'payments-hub',
  'registrations',
  'status-roster',
  'identity-desk',
]

export const ALL_OPERATIONS_TABS: OperationsTabId[] = [
  'nominations',
  'invigilation',
  'evaluation',
  'remuneration',
  'indents',
  'mis',
]

export const ALL_GOVERNANCE_TABS: GovernanceTabId[] = [
  'allocations',
  'cie',
  'ia-allocations',
  'faculty-360',
  'cadre-vacancies',
  'curriculum',
  'boe-nominations',
  'qbank',
  'roles-committees',
]

export interface ResolvedWorkspaceAccess {
  isPlatformAdmin: boolean
  isFullAdmin: boolean
  isCoe: boolean
  isPrincipalOrExecutive: boolean
  isCoeOrExecutiveLead: boolean
  actualTiers: WorkspaceTier[]
  effectiveTier: AdminPreviewTier
  isPreviewMode: boolean
  scopeBadge: string
  defaultHomePath: string
  canAccessRoute: (path: string) => boolean
  allowedExamTabs: ExamTabId[]
  allowedFrontOfficeTabs: FrontOfficeTabId[]
  allowedOperationsTabs: OperationsTabId[]
  allowedGovernanceTabs: GovernanceTabId[]
  examCapabilities: {
    canManageCycles: boolean
    canManageFees: boolean
    canManageRegistrations: boolean
    canManageBranding: boolean
    canDecodeBundles: boolean
    canPublishResults: boolean
  }
  frontOfficeCapabilities: {
    canManagePayments: boolean
    canReconcilePayments: boolean
    canManageRegistrations: boolean
    canApproveCreditOverride: boolean
    canManageStudentStatus: boolean
    canManageIdentityDesk: boolean
  }
  operationsCapabilities: {
    canNominateDuties: boolean
    canManageExamDuties: boolean
    canCreateIndents: boolean
    canApproveOrIssueIndents: boolean
  }
  admissionsCapabilities: {
    canCreateEnquiry: boolean
    canCollectFee: boolean
    canApproveSeat: boolean
    canAdmitStudent: boolean
  }
  hrCapabilities: {
    canManageCandidates: boolean
    canScoreDemo: boolean
    canApproveOffer: boolean
    canOnboardStaff: boolean
  }
  remunerationCapabilities: {
    canConfigureRates: boolean
    canGenerateBills: boolean
    canVerifyCoe: boolean
    canApproveFinance: boolean
    canMarkPaid: boolean
  }
}

function getTierForRole(role: RoleDescriptor): WorkspaceTier {
  if (role.role_tier === 'MANAGEMENT' || role.role_tier === 'LEAD_TEAM' || role.role_tier === 'OPERATIONAL') {
    return role.role_tier
  }
  return ROLE_FALLBACK_META[role.code.toUpperCase()]?.tier ?? 'OPERATIONAL'
}

export function resolveUserAccess(params: {
  platformRoles: string[]
  activeMembership: UserMembership | undefined
  context: WorkspaceContext
  previewTier: AdminPreviewTier
}): ResolvedWorkspaceAccess {
  const { platformRoles, activeMembership, context, previewTier } = params

  const isPlatformAdmin = platformRoles.some((r) => r === 'SUPER_ADMIN' || r === 'PLATFORM_ADMIN')
  const instRoles = (activeMembership?.roles ?? []).map((r) => r.toUpperCase())
  const roleDetails = activeMembership?.roleDetails ?? []

  const hasRole = (...codes: string[]) => codes.some((c) => instRoles.includes(c))

  const isInstAdmin = hasRole('INSTITUTION_ADMIN')
  const isFullAdmin = isPlatformAdmin || isInstAdmin

  const tierSet = new Set<WorkspaceTier>()
  for (const rd of roleDetails) {
    tierSet.add(getTierForRole(rd))
  }
  for (const code of instRoles) {
    const fb = ROLE_FALLBACK_META[code]
    if (fb) tierSet.add(fb.tier)
  }

  const actualTiers = Array.from(tierSet)

  let naturalTier: AdminPreviewTier = 'OPERATIONAL'
  if (isFullAdmin) {
    naturalTier = 'ALL'
  } else if (tierSet.has('LEAD_TEAM')) {
    naturalTier = 'LEAD_TEAM'
  } else if (tierSet.has('MANAGEMENT')) {
    naturalTier = 'MANAGEMENT'
  } else {
    naturalTier = 'OPERATIONAL'
  }

  const isPreviewMode = isFullAdmin && context === 'INSTITUTION' && previewTier !== 'ALL'
  const effectiveTier: AdminPreviewTier = isPreviewMode ? previewTier : naturalTier

  const isCoe = isFullAdmin || hasRole('EXAM_CONTROLLER')
  const isPrincipalOrExecutive = isFullAdmin || hasRole('PRINCIPAL_DIRECTOR', 'VICE_PRINCIPAL')
  const isCoeOrExecutiveLead = isCoe || isPrincipalOrExecutive
  const isFirstYearDean = hasRole('DEAN_FIRST_YEAR')
  const isAcademicLead = hasRole('DEAN_ACADEMICS', 'DEAN_FIRST_YEAR', 'ACADEMIC_ADVISOR', 'ACADEMIC_ADMIN')
  const isHod = hasRole('HOD', 'DEPT_ADMIN')
  const isBosMember = hasRole('BOS_CHAIR', 'BOS_MEMBER')
  const isBoeMember = hasRole('BOE_CHAIR', 'BOE_MEMBER')
  const isManagementOnly = !isFullAdmin && hasRole('MANAGEMENT_EXEC', 'TRUST_ADMIN')
  const isFinanceController = hasRole('FINANCE_CONTROLLER')
  const isFinanceClerk = hasRole('FINANCE_CLERK')
  const isFrontOffice = hasRole('FRONT_OFFICE', 'ADMISSIONS_COUNSELOR', 'ADMISSIONS_HEAD')
  const isAdmissionsHead = hasRole('ADMISSIONS_HEAD')
  const isExamStaff = hasRole('EXAM_STAFF')
  const isDeptCoordinator = hasRole('DEPT_COORDINATOR')
  const isHrCoordinator = hasRole('HR_COORDINATOR')
  const isOperationsStaff = hasRole('OPERATIONS_STAFF', 'SECURITY_ESTATE')
  const isFaculty = hasRole('FACULTY')
  const isEvaluator = hasRole('EVALUATOR')
  const isStudent = hasRole('STUDENT')

  const staffUnit = activeMembership?.staffScope?.academic_unit_name

  let scopeBadge = 'Institution-Wide'
  if (context === 'PLATFORM') {
    scopeBadge = 'Cross-Tenant Platform'
  } else if (isPreviewMode) {
    scopeBadge =
      effectiveTier === 'MANAGEMENT'
        ? 'Executive Read & Oversight'
        : effectiveTier === 'LEAD_TEAM'
          ? 'Lead Team Governance'
          : 'Operational Preview'
  } else if (isFullAdmin) {
    scopeBadge = 'Institution Command'
  } else if (isPrincipalOrExecutive) {
    scopeBadge = 'Principal / Executive Governance'
  } else if (isCoe) {
    scopeBadge = 'COE · Examination Office'
  } else if (isFinanceController) {
    scopeBadge = 'Finance Controller'
  } else if (isManagementOnly) {
    scopeBadge = 'Executive Read & Oversight'
  } else if (isFirstYearDean) {
    scopeBadge = '1st Year (Sem 1 & 2)'
  } else if (isAcademicLead) {
    scopeBadge = 'Academic Leadership'
  } else if (isHod) {
    const committeeSuffix =
      isBosMember && isBoeMember ? ' · BOS/BOE' : isBosMember ? ' · BOS' : isBoeMember ? ' · BOE' : ''
    scopeBadge = (staffUnit ? `HOD · ${staffUnit}` : 'Department HOD') + committeeSuffix
  } else if (isBosMember || isBoeMember) {
    scopeBadge = isBosMember && isBoeMember ? 'BOS & BOE Member' : isBosMember ? 'BOS Member' : 'BOE Member'
  } else if (isHrCoordinator) {
    scopeBadge = 'HR & Recruitment'
  } else if (isFrontOffice) {
    scopeBadge = isAdmissionsHead ? 'Admissions & Front Office Lead' : 'Front Office & Admissions'
  } else if (isFinanceClerk) {
    scopeBadge = 'Accounts Desk'
  } else if (isExamStaff) {
    scopeBadge = 'Exam Section Operations'
  } else if (isOperationsStaff) {
    scopeBadge = 'Operations & Stores'
  } else if (isDeptCoordinator) {
    scopeBadge = staffUnit ? `Coord · ${staffUnit}` : 'Dept Operations'
  } else if (isFaculty) {
    scopeBadge = staffUnit ? `Faculty · ${staffUnit}` : 'Faculty Workspace'
  } else if (isEvaluator) {
    scopeBadge = 'Blind Evaluation'
  } else if (isStudent) {
    scopeBadge = 'Student Self-Service'
  } else {
    scopeBadge = 'Operational User'
  }

  const routes = new Set<string>()
  const examTabs = new Set<ExamTabId>()
  const frontOfficeTabs = new Set<FrontOfficeTabId>()
  const operationsTabs = new Set<OperationsTabId>()
  const governanceTabs = new Set<GovernanceTabId>()

  let canManageCycles = false
  let canManageFees = false
  let canManageRegistrations = false
  let canManageBranding = false
  let canDecodeBundles = false
  let canPublishResults = false

  let canManagePayments = false
  let canReconcilePayments = false
  let canManageFoRegistrations = false
  let canApproveCreditOverride = false
  let canManageStudentStatus = false
  let canManageIdentityDesk = false

  let canNominateDuties = false
  let canManageExamDuties = false
  let canCreateIndents = false
  let canApproveOrIssueIndents = false

  let canCreateEnquiry = false
  let canCollectAdmissionFee = false
  let canApproveSeat = false
  let canAdmitStudent = false

  let canManageCandidates = false
  let canScoreDemo = false
  let canApproveOffer = false
  let canOnboardStaff = false

  let canConfigureRemRates = false
  let canGenerateRemBills = false
  let canVerifyRemCoe = false
  let canApproveRemFinance = false
  let canMarkRemPaid = false

  let defaultHomePath = '/'

  if (context === 'PLATFORM') {
    if (isPlatformAdmin || platformRoles.length > 0) {
      for (const r of ['/', '/institutions', '/organizations', '/users', '/configuration', '/audit-logs']) {
        routes.add(r)
      }
    }
  } else if (effectiveTier === 'ALL') {
    for (const r of [
      '/',
      '/principal-desk',
      '/placements',
      '/analytics',
      '/department',
      '/committees',
      '/governance',
      '/academics',
      '/exams',
      '/qp-vault',
      '/operations',
      '/admissions',
      '/hr-recruitment',
      '/front-office',
      '/faculty-portal',
      '/student-portal',
      '/institutions',
      '/users',
      '/configuration',
      '/data-management',
      '/audit-logs',
    ]) {
      routes.add(r)
    }
    ALL_EXAM_TABS.forEach((t) => examTabs.add(t))
    ALL_FRONT_OFFICE_TABS.forEach((t) => frontOfficeTabs.add(t))
    ALL_OPERATIONS_TABS.forEach((t) => operationsTabs.add(t))
    ALL_GOVERNANCE_TABS.forEach((t) => governanceTabs.add(t))
    canManageCycles = true
    canManageFees = true
    canManageRegistrations = true
    canManageBranding = true
    canDecodeBundles = true
    canPublishResults = true
    canManagePayments = true
    canReconcilePayments = true
    canManageFoRegistrations = true
    canApproveCreditOverride = true
    canManageStudentStatus = true
    canManageIdentityDesk = true
    canNominateDuties = true
    canManageExamDuties = true
    canCreateIndents = true
    canApproveOrIssueIndents = true
    canCreateEnquiry = true
    canCollectAdmissionFee = true
    canApproveSeat = true
    canAdmitStudent = true
    canManageCandidates = true
    canScoreDemo = true
    canApproveOffer = true
    canOnboardStaff = true
    canConfigureRemRates = true
    canGenerateRemBills = true
    canVerifyRemCoe = true
    canApproveRemFinance = true
    canMarkRemPaid = true
  } else if (isPreviewMode) {
    if (effectiveTier === 'MANAGEMENT') {
      for (const r of ['/', '/principal-desk', '/placements', '/admissions', '/hr-recruitment', '/front-office', '/department', '/committees', '/governance', '/operations', '/analytics', '/academics', '/exams', '/audit-logs']) {
        routes.add(r)
      }
      ;(['cycles', 'appearing', 'results'] as ExamTabId[]).forEach((t) => examTabs.add(t))
      ;(['payments-hub', 'status-roster'] as FrontOfficeTabId[]).forEach((t) => frontOfficeTabs.add(t))
      operationsTabs.add('mis')
      ALL_GOVERNANCE_TABS.forEach((t) => governanceTabs.add(t))
    } else if (effectiveTier === 'LEAD_TEAM') {
      for (const r of ['/', '/principal-desk', '/placements', '/admissions', '/hr-recruitment', '/faculty-portal', '/front-office', '/department', '/committees', '/governance', '/operations', '/analytics', '/student-portal', '/academics', '/exams']) {
        routes.add(r)
      }
      ;(['cycles', 'registrations', 'timetable', 'appearing', 'lab-exams', 'forms-qpds', 'results'] as ExamTabId[]).forEach((t) => examTabs.add(t))
      ;(['registrations', 'status-roster'] as FrontOfficeTabId[]).forEach((t) => frontOfficeTabs.add(t))
      ;(['nominations', 'indents', 'mis'] as OperationsTabId[]).forEach((t) => operationsTabs.add(t))
      ALL_GOVERNANCE_TABS.forEach((t) => governanceTabs.add(t))
      canManageRegistrations = true
      canManageFoRegistrations = true
      canApproveCreditOverride = true
      canNominateDuties = true
      canCreateIndents = true
    } else {
      for (const r of ['/', '/admissions', '/faculty-portal', '/front-office', '/operations', '/student-portal', '/exams']) {
        routes.add(r)
      }
      ;(['registrations', 'timetable', 'appearing', 'hall-tickets', 'allotments', 'lab-exams', 'forms-qpds', 'eval-desk'] as ExamTabId[]).forEach((t) => examTabs.add(t))
      ;(['registrations', 'status-roster', 'identity-desk'] as FrontOfficeTabId[]).forEach((t) => frontOfficeTabs.add(t))
      ;(['nominations', 'invigilation', 'evaluation', 'indents', 'mis'] as OperationsTabId[]).forEach((t) => operationsTabs.add(t))
      canManageRegistrations = true
      canManageFoRegistrations = true
      canManageStudentStatus = true
      canManageIdentityDesk = true
      canNominateDuties = true
      canManageExamDuties = true
      canCreateIndents = true
    }
  } else {
    if (isManagementOnly) {
      for (const r of ['/', '/principal-desk', '/placements', '/analytics', '/governance', '/department', '/committees', '/academics', '/exams', '/operations', '/admissions', '/hr-recruitment', '/front-office', '/audit-logs']) {
        routes.add(r)
      }
      ;(['cycles', 'appearing', 'results'] as ExamTabId[]).forEach((t) => examTabs.add(t))
      ;(['payments-hub', 'status-roster'] as FrontOfficeTabId[]).forEach((t) => frontOfficeTabs.add(t))
      operationsTabs.add('mis')
      ALL_GOVERNANCE_TABS.forEach((t) => governanceTabs.add(t))
    }

    if (isPrincipalOrExecutive) {
      for (const r of [
        '/',
        '/principal-desk',
        '/placements',
        '/analytics',
        '/governance',
        '/department',
        '/committees',
        '/academics',
        '/exams',
        '/qp-vault',
        '/operations',
        '/admissions',
        '/hr-recruitment',
        '/front-office',
        '/faculty-portal',
        '/student-portal',
        '/users',
        '/configuration',
        '/audit-logs',
      ]) {
        routes.add(r)
      }
      ;(['cycles', 'fees', 'registrations', 'timetable', 'appearing', 'hall-tickets', 'allotments', 'lab-exams', 'forms-qpds', 'results', 'revaluation', 'promotion'] as ExamTabId[]).forEach((t) =>
        examTabs.add(t)
      )
      ALL_FRONT_OFFICE_TABS.forEach((t) => frontOfficeTabs.add(t))
      ALL_OPERATIONS_TABS.forEach((t) => operationsTabs.add(t))
      ALL_GOVERNANCE_TABS.forEach((t) => governanceTabs.add(t))
      canPublishResults = true
      canManageBranding = true
      canApproveCreditOverride = true
      canManageExamDuties = true
      canApproveOrIssueIndents = true
      canApproveSeat = true
      canAdmitStudent = true
      canManageCandidates = true
      canScoreDemo = true
      canApproveOffer = true
      canOnboardStaff = true
      canVerifyRemCoe = true
      canApproveRemFinance = true
    }

    if (isCoe) {
      for (const r of [
        '/',
        '/exams',
        '/qp-vault',
        '/operations',
        '/analytics',
        '/committees',
        '/academics',
        '/student-portal',
        '/configuration',
        '/data-management',
        '/audit-logs',
      ]) {
        routes.add(r)
      }
      ALL_EXAM_TABS.forEach((t) => examTabs.add(t))
      ALL_OPERATIONS_TABS.forEach((t) => operationsTabs.add(t))
      ;(['boe-nominations', 'qbank', 'roles-committees', 'curriculum'] as GovernanceTabId[]).forEach((t) => governanceTabs.add(t))
      canManageCycles = true
      canManageFees = true
      canManageRegistrations = true
      canManageBranding = true
      canDecodeBundles = true
      canPublishResults = true
      canNominateDuties = true
      canManageExamDuties = true
      canCreateIndents = true
      canApproveOrIssueIndents = true
      canConfigureRemRates = true
      canGenerateRemBills = true
      canVerifyRemCoe = true
    }

    if (isAcademicLead) {
      for (const r of ['/', '/principal-desk', '/placements', '/department', '/committees', '/governance', '/academics', '/analytics', '/faculty-portal', '/exams', '/operations', '/hr-recruitment', '/front-office', '/student-portal']) {
        routes.add(r)
      }
      ;(['cycles', 'registrations', 'timetable', 'appearing', 'lab-exams', 'forms-qpds', 'results'] as ExamTabId[]).forEach((t) => examTabs.add(t))
      ;(['registrations', 'status-roster'] as FrontOfficeTabId[]).forEach((t) => frontOfficeTabs.add(t))
      ;(['nominations', 'indents', 'mis'] as OperationsTabId[]).forEach((t) => operationsTabs.add(t))
      ALL_GOVERNANCE_TABS.forEach((t) => governanceTabs.add(t))
      canManageRegistrations = true
      canManageFoRegistrations = true
      canApproveCreditOverride = true
      canNominateDuties = true
      canCreateIndents = true
    }

    if (isHod) {
      for (const r of ['/', '/department', '/placements', '/hr-recruitment', '/faculty-portal', '/analytics', '/exams', '/operations', '/student-portal']) {
        routes.add(r)
      }
      canScoreDemo = true
      ;(['timetable', 'appearing', 'lab-exams', 'results'] as ExamTabId[]).forEach((t) => examTabs.add(t))
      ;(['nominations', 'indents', 'mis'] as OperationsTabId[]).forEach((t) => operationsTabs.add(t))
      ;(['allocations', 'cie', 'ia-allocations', 'faculty-360', 'cadre-vacancies'] as GovernanceTabId[]).forEach((t) =>
        governanceTabs.add(t)
      )
      canNominateDuties = true
      canCreateIndents = true
    }

    if (isBosMember) {
      routes.add('/committees')
      routes.add('/academics')
      routes.add('/faculty-portal')
      governanceTabs.add('curriculum')
    }

    if (isBoeMember) {
      routes.add('/committees')
      routes.add('/faculty-portal')
      governanceTabs.add('boe-nominations')
      governanceTabs.add('qbank')
    }

    if (isFinanceController) {
      for (const r of ['/', '/admissions', '/front-office', '/exams', '/analytics', '/operations', '/audit-logs']) {
        routes.add(r)
      }
      ;(['payments-hub', 'status-roster'] as FrontOfficeTabId[]).forEach((t) => frontOfficeTabs.add(t))
      ;(['cycles', 'fees', 'registrations', 'results'] as ExamTabId[]).forEach((t) => examTabs.add(t))
      ;(['remuneration', 'indents', 'mis'] as OperationsTabId[]).forEach((t) => operationsTabs.add(t))
      canManageFees = true
      canManagePayments = true
      canReconcilePayments = true
      canApproveOrIssueIndents = true
      canCollectAdmissionFee = true
      canConfigureRemRates = true
      canApproveRemFinance = true
      canMarkRemPaid = true
    }

    if (isFinanceClerk) {
      routes.add('/admissions')
      routes.add('/front-office')
      routes.add('/exams')
      canCollectAdmissionFee = true
      frontOfficeTabs.add('payments-hub')
      ;(['fees', 'registrations'] as ExamTabId[]).forEach((t) => examTabs.add(t))
      canManagePayments = true
      canReconcilePayments = true
      canManageRegistrations = true
      canMarkRemPaid = true
    }

    if (isFrontOffice) {
      routes.add('/admissions')
      routes.add('/front-office')
      routes.add('/student-portal')
      ;(['registrations', 'status-roster', 'identity-desk'] as FrontOfficeTabId[]).forEach((t) =>
        frontOfficeTabs.add(t)
      )
      canCreateEnquiry = true
      canCollectAdmissionFee = true
      if (hasRole('FRONT_OFFICE', 'ADMISSIONS_HEAD')) {
        canAdmitStudent = true
      }
      if (isAdmissionsHead) {
        routes.add('/')
        frontOfficeTabs.add('payments-hub')
        canApproveCreditOverride = true
        canApproveSeat = true
      }
      canManageFoRegistrations = true
      canManageStudentStatus = true
      canManageIdentityDesk = true
    }

    if (isExamStaff) {
      routes.add('/exams')
      routes.add('/operations')
      routes.add('/student-portal')
      ;(['registrations', 'timetable', 'appearing', 'hall-tickets', 'allotments', 'lab-exams', 'forms-qpds', 'eval-desk'] as ExamTabId[]).forEach((t) =>
        examTabs.add(t)
      )
      ;(['nominations', 'invigilation', 'evaluation', 'remuneration', 'indents', 'mis'] as OperationsTabId[]).forEach((t) =>
        operationsTabs.add(t)
      )
      canManageRegistrations = true
      canNominateDuties = true
      canManageExamDuties = true
      canCreateIndents = true
      canGenerateRemBills = true
    }

    if (isDeptCoordinator) {
      for (const r of ['/department', '/placements', '/front-office', '/operations', '/exams', '/faculty-portal', '/student-portal']) {
        routes.add(r)
      }
      ;(['registrations', 'status-roster', 'identity-desk'] as FrontOfficeTabId[]).forEach((t) =>
        frontOfficeTabs.add(t)
      )
      ;(['registrations', 'timetable', 'appearing', 'hall-tickets', 'lab-exams', 'forms-qpds'] as ExamTabId[]).forEach((t) =>
        examTabs.add(t)
      )
      ;(['nominations', 'indents'] as OperationsTabId[]).forEach((t) => operationsTabs.add(t))
      ;(['allocations', 'cie', 'faculty-360'] as GovernanceTabId[]).forEach((t) => governanceTabs.add(t))
      canManageRegistrations = true
      canManageFoRegistrations = true
      canManageStudentStatus = true
      canManageIdentityDesk = true
      canNominateDuties = true
      canCreateIndents = true
    }

    if (isHrCoordinator) {
      routes.add('/hr-recruitment')
      routes.add('/placements')
      routes.add('/department')
      routes.add('/users')
      ;(['cadre-vacancies', 'faculty-360'] as GovernanceTabId[]).forEach((t) => governanceTabs.add(t))
      canManageCandidates = true
      canScoreDemo = true
      canOnboardStaff = true
    }

    if (isOperationsStaff) {
      routes.add('/operations')
      ;(['indents', 'mis'] as OperationsTabId[]).forEach((t) => operationsTabs.add(t))
      canCreateIndents = true
      canApproveOrIssueIndents = true
    }

    if (isFaculty) {
      routes.add('/faculty-portal')
      routes.add('/exams')
      ;(['timetable', 'appearing'] as ExamTabId[]).forEach((t) => examTabs.add(t))
    }

    if (isEvaluator) {
      routes.add('/faculty-portal')
      routes.add('/exams')
      examTabs.add('eval-desk')
    }

    if (isStudent && routes.size === 0) {
      routes.add('/student-portal')
    }

    if (routes.size === 0) {
      routes.add('/student-portal')
    }

    if (routes.has('/')) {
      defaultHomePath = '/'
    } else if (isExamStaff) {
      defaultHomePath = '/exams'
    } else if (hasRole('ADMISSIONS_COUNSELOR', 'ADMISSIONS_HEAD')) {
      defaultHomePath = '/admissions'
    } else if (isFrontOffice || isFinanceClerk) {
      defaultHomePath = '/front-office'
    } else if (isOperationsStaff) {
      defaultHomePath = '/operations'
    } else if (isHrCoordinator) {
      defaultHomePath = '/hr-recruitment'
    } else if (isDeptCoordinator) {
      defaultHomePath = '/department'
    } else if (isFaculty || isEvaluator || isBosMember || isBoeMember) {
      defaultHomePath = '/faculty-portal'
    } else {
      defaultHomePath = '/student-portal'
    }
  }

  const canAccessRoute = (path: string): boolean => routes.has(path)

  return {
    isPlatformAdmin,
    isFullAdmin,
    isCoe,
    isPrincipalOrExecutive,
    isCoeOrExecutiveLead,
    actualTiers,
    effectiveTier,
    isPreviewMode,
    scopeBadge,
    defaultHomePath,
    canAccessRoute,
    allowedExamTabs: ALL_EXAM_TABS.filter((t) => examTabs.has(t)),
    allowedFrontOfficeTabs: ALL_FRONT_OFFICE_TABS.filter((t) => frontOfficeTabs.has(t)),
    allowedOperationsTabs: ALL_OPERATIONS_TABS.filter((t) => operationsTabs.has(t)),
    allowedGovernanceTabs: ALL_GOVERNANCE_TABS.filter((t) => governanceTabs.has(t)),
    examCapabilities: {
      canManageCycles,
      canManageFees,
      canManageRegistrations,
      canManageBranding,
      canDecodeBundles,
      canPublishResults,
    },
    frontOfficeCapabilities: {
      canManagePayments,
      canReconcilePayments,
      canManageRegistrations: canManageFoRegistrations,
      canApproveCreditOverride,
      canManageStudentStatus,
      canManageIdentityDesk,
    },
    operationsCapabilities: {
      canNominateDuties,
      canManageExamDuties,
      canCreateIndents,
      canApproveOrIssueIndents,
    },
    admissionsCapabilities: {
      canCreateEnquiry,
      canCollectFee: canCollectAdmissionFee,
      canApproveSeat,
      canAdmitStudent,
    },
    hrCapabilities: {
      canManageCandidates,
      canScoreDemo,
      canApproveOffer,
      canOnboardStaff,
    },
    remunerationCapabilities: {
      canConfigureRates: canConfigureRemRates,
      canGenerateBills: canGenerateRemBills,
      canVerifyCoe: canVerifyRemCoe,
      canApproveFinance: canApproveRemFinance,
      canMarkPaid: canMarkRemPaid,
    },
  }
}

export type StandaloneMobileRole = 'STUDENT' | 'FACULTY' | null

/**
 * Determines whether a logged-in user should bypass the desktop ERP sidebar
 * and open directly into a standalone full-screen mobile app shell.
 * Only pure STUDENT or pure FACULTY/EVALUATOR accounts enter standalone mode;
 * HODs, BOS/BOE, COE, Coordinators, Front Office, and Admins stay in the ERP shell.
 */
export function resolveStandaloneMobileApp(
  platformRoles: string[],
  activeMembership: UserMembership | undefined
): StandaloneMobileRole {
  if (platformRoles.length > 0) return null
  const roles = (activeMembership?.roles ?? []).map((r) => r.trim().toUpperCase()).filter(Boolean)
  if (roles.length === 0) return null
  if (roles.every((r) => r === 'STUDENT')) return 'STUDENT'
  if (roles.every((r) => r === 'FACULTY' || r === 'EVALUATOR')) return 'FACULTY'
  return null
}
