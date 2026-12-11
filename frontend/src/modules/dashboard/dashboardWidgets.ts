import type { ResolvedWorkspaceAccess } from '@/app/rbac'

export type DashboardPersona =
  | 'ADMIN'
  | 'PRINCIPAL'
  | 'COE'
  | 'FINANCE'
  | 'HOD'
  | 'ADMISSIONS_HEAD'
  | 'MANAGEMENT'
  | 'OPERATIONAL'

export interface DashboardActionMetrics {
  pendingResultCycles: number
  pendingSeatApprovals: number
  admissionsCollected: number
  pendingHrPrincipalRound: number
  openCadreVacancies: number
  pendingStoreIndents: number
  pendingSeePapers: number
  undecodedBundles: number
  pendingExamRegs: number
  withheldHallTickets: number
}

export interface RoleActionItem {
  id: string
  title: string
  count: number
  subtitle: string
  to: string
  tone: 'urgent' | 'amber' | 'indigo' | 'emerald'
}

export interface RoleQuickLink {
  to: string
  title: string
  description: string
  badge?: string
}

export function resolveDashboardPersona(
  access: Pick<
    ResolvedWorkspaceAccess,
    'isFullAdmin' | 'isPreviewMode' | 'effectiveTier' | 'isPrincipalOrExecutive' | 'isCoe'
  >,
  instRoles: string[]
): DashboardPersona {
  const upper = instRoles.map((r) => r.toUpperCase())
  const has = (...codes: string[]) => codes.some((c) => upper.includes(c))

  if (access.isPreviewMode) {
    if (access.effectiveTier === 'MANAGEMENT') return 'MANAGEMENT'
    if (access.effectiveTier === 'OPERATIONAL') return 'OPERATIONAL'
    return 'HOD'
  }
  if (access.isFullAdmin) return 'ADMIN'
  if (access.isPrincipalOrExecutive) return 'PRINCIPAL'
  if (access.isCoe) return 'COE'
  if (has('FINANCE_CONTROLLER', 'FINANCE_CLERK')) return 'FINANCE'
  if (has('ADMISSIONS_HEAD')) return 'ADMISSIONS_HEAD'
  if (has('HOD', 'DEPT_ADMIN', 'DEAN_ACADEMICS', 'DEAN_FIRST_YEAR', 'ACADEMIC_ADVISOR', 'ACADEMIC_ADMIN')) return 'HOD'
  if (access.effectiveTier === 'MANAGEMENT') return 'MANAGEMENT'
  return 'OPERATIONAL'
}

export function getPersonaBannerMeta(persona: DashboardPersona): {
  badge: string
  badgeCls: string
  headingSuffix: string
  subtitle: string
} {
  switch (persona) {
    case 'ADMIN':
      return {
        badge: 'Full Command Access',
        badgeCls: 'bg-indigo-100 text-indigo-800',
        headingSuffix: 'Command Center',
        subtitle: 'Cross-functional visibility across Examinations, Admissions, HR Recruitment, Finance, and Governance.',
      }
    case 'PRINCIPAL':
      return {
        badge: 'Principal / Executive Governance',
        badgeCls: 'bg-blue-100 text-blue-900',
        headingSuffix: 'Principal Approval Desk',
        subtitle: 'Pending sign-offs across Exam Result Publishing, Admissions Seat Approvals, Faculty Hiring, and Stores.',
      }
    case 'COE':
      return {
        badge: 'COE · Examination Office',
        badgeCls: 'bg-purple-100 text-purple-900',
        headingSuffix: 'COE Operations Center',
        subtitle: 'Active exam cycle readiness, SEE paper vault receipt tracking, bundle decoding, and evaluation progress.',
      }
    case 'FINANCE':
      return {
        badge: 'Finance & Accounts Control',
        badgeCls: 'bg-emerald-100 text-emerald-900',
        headingSuffix: 'Finance & Collections Desk',
        subtitle: 'Consolidated fee collections across Exam Cycles, Admissions, Cash Book, and store indent approvals.',
      }
    case 'ADMISSIONS_HEAD':
      return {
        badge: 'Admissions & Front Office Lead',
        badgeCls: 'bg-sky-100 text-sky-900',
        headingSuffix: 'Group Admissions Hub',
        subtitle: 'Multi-college intake approvals, prospectus/application receipts, and student onboarding readiness.',
      }
    case 'HOD':
      return {
        badge: 'Department Leadership (HOD / Dean)',
        badgeCls: 'bg-blue-100 text-blue-800',
        headingSuffix: 'Department Governance Hub',
        subtitle: 'Section & faculty allocations, CIE verification, cadre vacancies, and demo lecture evaluations.',
      }
    case 'MANAGEMENT':
      return {
        badge: 'Tier 1 · Management Oversight',
        badgeCls: 'bg-amber-100 text-amber-900',
        headingSuffix: 'Executive Snapshot',
        subtitle: 'Read-only institutional KPIs across enrollments, fee collections, admissions, hiring, and exam outcomes.',
      }
    default:
      return {
        badge: 'Operational Workspace',
        badgeCls: 'bg-emerald-100 text-emerald-800',
        headingSuffix: 'Operations Desk',
        subtitle: 'Quick access to your authorized daily workflows.',
      }
  }
}

export function buildRoleActionItems(
  persona: DashboardPersona,
  metrics: DashboardActionMetrics,
  canAccessRoute: (path: string) => boolean
): RoleActionItem[] {
  const items: RoleActionItem[] = []

  const pushIfAllowed = (item: RoleActionItem) => {
    if (canAccessRoute(item.to)) items.push(item)
  }

  if (persona === 'ADMIN' || persona === 'PRINCIPAL') {
    pushIfAllowed({
      id: 'result-approvals',
      title: 'Result Publish Sign-Offs',
      count: metrics.pendingResultCycles,
      subtitle:
        metrics.pendingResultCycles > 0
          ? 'Cycle(s) submitted by COE awaiting Principal publish'
          : 'No cycles awaiting publish approval',
      to: '/exams',
      tone: metrics.pendingResultCycles > 0 ? 'urgent' : 'emerald',
    })
    pushIfAllowed({
      id: 'seat-approvals',
      title: 'Admissions Seat Approvals',
      count: metrics.pendingSeatApprovals,
      subtitle:
        metrics.pendingSeatApprovals > 0
          ? 'Applications verified & routed for seat approval'
          : 'Admissions approval queue clear',
      to: '/admissions',
      tone: metrics.pendingSeatApprovals > 0 ? 'amber' : 'emerald',
    })
    pushIfAllowed({
      id: 'hr-principal',
      title: 'Faculty Hiring Sign-Offs',
      count: metrics.pendingHrPrincipalRound,
      subtitle:
        metrics.pendingHrPrincipalRound > 0
          ? 'Candidates in Principal Round / Offer stage'
          : 'No pending faculty hiring decisions',
      to: '/hr-recruitment',
      tone: metrics.pendingHrPrincipalRound > 0 ? 'indigo' : 'emerald',
    })
    pushIfAllowed({
      id: 'store-indents',
      title: 'Pending Store Indents',
      count: metrics.pendingStoreIndents,
      subtitle:
        metrics.pendingStoreIndents > 0
          ? 'Stationery & exam supply indents awaiting approval'
          : 'All submitted indents cleared',
      to: '/operations',
      tone: metrics.pendingStoreIndents > 0 ? 'amber' : 'emerald',
    })
  } else if (persona === 'COE') {
    pushIfAllowed({
      id: 'coe-pending-regs',
      title: 'Registrations to Approve',
      count: metrics.pendingExamRegs,
      subtitle:
        metrics.pendingExamRegs > 0 ? 'Draft/Submitted cycle registrations pending COE check' : 'All registrations verified',
      to: '/exams',
      tone: metrics.pendingExamRegs > 0 ? 'amber' : 'emerald',
    })
    pushIfAllowed({
      id: 'coe-see-papers',
      title: 'Pending SEE QP Receipts',
      count: metrics.pendingSeePapers,
      subtitle:
        metrics.pendingSeePapers > 0
          ? 'Selected BOE setters yet to seal paper in QP Vault'
          : 'All selected SEE papers sealed',
      to: '/qp-vault',
      tone: metrics.pendingSeePapers > 0 ? 'urgent' : 'emerald',
    })
    pushIfAllowed({
      id: 'coe-bundles',
      title: 'Bundles Pending Decode',
      count: metrics.undecodedBundles,
      subtitle:
        metrics.undecodedBundles > 0
          ? 'Active cycle bundles not yet decoded/locked'
          : 'All cycle bundles decoded',
      to: '/exams',
      tone: metrics.undecodedBundles > 0 ? 'indigo' : 'emerald',
    })
    pushIfAllowed({
      id: 'coe-indents',
      title: 'Exam Store Indents',
      count: metrics.pendingStoreIndents,
      subtitle:
        metrics.pendingStoreIndents > 0 ? 'Submitted booklet/stationery indents pending issue' : 'Store indents up to date',
      to: '/operations',
      tone: metrics.pendingStoreIndents > 0 ? 'amber' : 'emerald',
    })
  } else if (persona === 'FINANCE') {
    pushIfAllowed({
      id: 'fin-adm-fees',
      title: 'Group Admissions Collected',
      count: metrics.admissionsCollected,
      subtitle: 'Prospectus, application & seat-blocking receipts',
      to: '/admissions',
      tone: 'emerald',
    })
    pushIfAllowed({
      id: 'fin-store-indents',
      title: 'Indents for Budget Check',
      count: metrics.pendingStoreIndents,
      subtitle:
        metrics.pendingStoreIndents > 0 ? 'Operational store indents awaiting approval' : 'No pending store indents',
      to: '/operations',
      tone: metrics.pendingStoreIndents > 0 ? 'amber' : 'emerald',
    })
    pushIfAllowed({
      id: 'fin-exam-regs',
      title: 'Unapproved / Pending Regs',
      count: metrics.pendingExamRegs,
      subtitle: 'Check exam fee reconciliation & challans',
      to: '/front-office',
      tone: metrics.pendingExamRegs > 0 ? 'indigo' : 'emerald',
    })
  } else if (persona === 'HOD') {
    pushIfAllowed({
      id: 'hod-vacancies',
      title: 'Open Cadre Vacancies',
      count: metrics.openCadreVacancies,
      subtitle:
        metrics.openCadreVacancies > 0
          ? 'Active faculty gap requisitions in progress'
          : 'No open cadre requisitions',
      to: '/department',
      tone: metrics.openCadreVacancies > 0 ? 'amber' : 'emerald',
    })
    pushIfAllowed({
      id: 'hod-hr-demos',
      title: 'Candidates in Pipeline',
      count: metrics.pendingHrPrincipalRound,
      subtitle: 'Review interview & demo lecture scorecards',
      to: '/hr-recruitment',
      tone: 'indigo',
    })
    pushIfAllowed({
      id: 'hod-indents',
      title: 'Department Indents',
      count: metrics.pendingStoreIndents,
      subtitle: 'Track submitted lab & stationery indents',
      to: '/operations',
      tone: 'indigo',
    })
  } else if (persona === 'ADMISSIONS_HEAD') {
    pushIfAllowed({
      id: 'adm-approvals',
      title: 'Seats Awaiting Approval',
      count: metrics.pendingSeatApprovals,
      subtitle: 'Group enquiries verified & ready for seat confirmation',
      to: '/admissions',
      tone: metrics.pendingSeatApprovals > 0 ? 'urgent' : 'emerald',
    })
    pushIfAllowed({
      id: 'adm-collected',
      title: 'Admissions Fees (₹)',
      count: metrics.admissionsCollected,
      subtitle: 'Total prospectus & application fees collected',
      to: '/admissions',
      tone: 'emerald',
    })
  } else if (persona === 'MANAGEMENT') {
    pushIfAllowed({
      id: 'mgmt-seat-approvals',
      title: 'Pending Admissions Approvals',
      count: metrics.pendingSeatApprovals,
      subtitle: 'Group applicants awaiting seat confirmation',
      to: '/admissions',
      tone: metrics.pendingSeatApprovals > 0 ? 'amber' : 'emerald',
    })
    pushIfAllowed({
      id: 'mgmt-vacancies',
      title: 'Open Faculty Vacancies',
      count: metrics.openCadreVacancies,
      subtitle: 'Approved cadre gaps across departments',
      to: '/hr-recruitment',
      tone: metrics.openCadreVacancies > 0 ? 'indigo' : 'emerald',
    })
    pushIfAllowed({
      id: 'mgmt-indents',
      title: 'Pending Store Indents',
      count: metrics.pendingStoreIndents,
      subtitle: 'Operational requests awaiting clearance',
      to: '/operations',
      tone: metrics.pendingStoreIndents > 0 ? 'amber' : 'emerald',
    })
  }

  return items
}

export function buildRoleQuickLinks(
  persona: DashboardPersona,
  access: Pick<ResolvedWorkspaceAccess, 'canAccessRoute' | 'examCapabilities'>
): RoleQuickLink[] {
  const catalog: Record<DashboardPersona, RoleQuickLink[]> = {
    ADMIN: [
      { to: '/exams', title: 'Examinations (COE)', description: 'Cycles, Registrations, Seating, Decoding, Results & Promotion' },
      { to: '/admissions', title: 'Group Admissions', description: 'Institution & sibling campus enquiries, receipts & student onboarding' },
      { to: '/hr-recruitment', title: 'HR & Faculty Recruitment', description: 'Cadre vacancies, interview/demo scorecards & staff onboarding' },
      { to: '/front-office', title: 'Front Office & Fee Desk', description: 'Payments Hub, Cash Book, Photo Booth & Temp ID Engine' },
      { to: '/qp-vault', title: 'QP Security Vault', description: 'Zero-trust RSA-2048 SEE & PIN-encrypted IA question papers' },
      { to: '/users', title: 'Users & 3-Tier Roles', description: 'Assign Principal, COE, HOD, Front Office, HR, Finance & Ops roles' },
    ],
    PRINCIPAL: [
      { to: '/exams', title: 'Result Approval & Exams', description: 'Review COE submissions and approve final result publishing' },
      { to: '/admissions', title: 'Group Admissions Queue', description: 'Approve routed seats across group institutions & sibling campuses' },
      { to: '/hr-recruitment', title: 'Faculty Hiring & Offers', description: 'Review demo scores and approve Principal round offers' },
      { to: '/analytics', title: 'Institutional Analytics', description: 'Pass rates, SGPA distribution, attendance & faculty insights' },
      { to: '/department', title: 'Department & Cadre Desk', description: 'Audit cadre compliance norms, CIE verification & allocations' },
      { to: '/audit-logs', title: 'Audit & Compliance Logs', description: 'Inspect security events, result locks & approval trails' },
    ],
    COE: [
      { to: '/exams', title: 'Examinations Command Center', description: 'Cycles, Hall Tickets, Room Allotments, Bundle Decoding & Results' },
      { to: '/qp-vault', title: 'QP Security Vault', description: 'Manage RSA keys, BOE setter dispatch links & encrypted papers' },
      { to: '/operations', title: 'Invigilation, FIFO & Stores', description: 'Schedule room duties, valuation quotas & exam booklet stock' },
      { to: '/committees', title: 'BOE Setter Nominations', description: 'Select final internal/external paper setters per subject' },
      { to: '/analytics', title: 'Exam Cycle Analytics', description: 'Branch pass rates, subject difficulty & revaluation impact' },
      { to: '/data-management', title: 'Bulk CSV Imports', description: 'Import student rosters, registrations & legacy marks cleanly' },
    ],
    FINANCE: [
      { to: '/front-office', title: 'Payments, Challans & Cash Book', description: 'Reconcile exam challans, annual fee cards & UTR receipts' },
      { to: '/admissions', title: 'Admissions Fee Receipts', description: 'Track prospectus, application & seat-blocking collections' },
      { to: '/exams', title: 'Exam Fee Rules & Registrations', description: 'Manage Regular, Arrear, Summer & ODE fee structures' },
      { to: '/operations', title: 'Stores & Indent Budgets', description: 'Review operational supply indents and stock valuations' },
    ],
    ADMISSIONS_HEAD: [
      { to: '/admissions', title: 'Group Admissions Desk', description: 'Manage enquiries, receipts, seat approvals & student onboarding' },
      { to: '/front-office', title: 'Front Office & ID Desk', description: 'Course registrations, student status, Photo Booth & Temp IDs' },
      { to: '/student-portal', title: 'Student Helpdesk Lookup', description: 'Preview student portal status & fee/registration visibility' },
    ],
    HOD: [
      { to: '/department', title: 'Department Desk (HOD)', description: 'Section & faculty allocations, verified CIE, IA QPs & cadre gaps' },
      { to: '/faculty-portal', title: 'My Faculty Course Book', description: '1-tap attendance, lesson planner, CIE marks & IA QP drafter' },
      { to: '/committees', title: 'BOS & BOE Committees', description: 'Syllabus rubrics & BOE nominations (unlocked for members)' },
      { to: '/hr-recruitment', title: 'Faculty Demo & Hiring', description: 'Evaluate department candidates and track open vacancies' },
      { to: '/operations', title: 'Duty Nominations & Indents', description: 'Nominate invigilators/evaluators and raise lab supply indents' },
      { to: '/analytics', title: 'Department Analytics', description: 'Track semester pass rates, SGPA trends & student 360 views' },
    ],
    MANAGEMENT: [
      { to: '/analytics', title: 'Executive Analytics', description: 'Institution-wide pass rates, branch trends & faculty metrics' },
      { to: '/admissions', title: 'Group Admissions Funnel', description: 'Monitor enquiry-to-admission conversion across group colleges' },
      { to: '/hr-recruitment', title: 'Faculty Recruitment Pipeline', description: 'Track open cadre vacancies, offers & joining status' },
      { to: '/front-office', title: 'Fee Collections & Roster', description: 'Read-only visibility into challans, cash book & active roster' },
      { to: '/exams', title: 'Exam Results Overview', description: 'Inspect cycle completion, appearing counts & published ledgers' },
      { to: '/audit-logs', title: 'Audit Trail', description: 'Review institutional governance & security event history' },
    ],
    OPERATIONAL: [
      { to: '/front-office', title: 'Front Office Desk', description: 'Registrations, student status, Photo Booth & Temp IDs' },
      { to: '/admissions', title: 'Group Admissions', description: 'Student enquiries, prospectus receipts & document verification' },
      { to: '/exams', title: 'Examination Operations', description: access.examCapabilities.canDecodeBundles ? 'Exam operations & decoding' : 'Assigned operational examination tabs' },
      { to: '/operations', title: 'Exam Duties & Stores', description: 'Invigilation, evaluation duties & operational stationery stores' },
      { to: '/faculty-portal', title: 'Faculty Portal', description: '1-tap attendance, lesson plans, CIE marks & IA QP drafter' },
    ],
  }

  return (catalog[persona] ?? []).filter((item) => access.canAccessRoute(item.to))
}
