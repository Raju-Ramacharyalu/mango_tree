export type OrgTierCode = 'ORGANIZATION_TRUST' | 'INSTITUTION_OFFICE' | 'ACADEMIC_DEPARTMENT'

export interface PermissionDef {
  code: string
  label: string
  group: string
}

export const ORG_TIER_META: Record<
  OrgTierCode,
  { label: string; shortLabel: string; description: string; badgeCls: string }
> = {
  ORGANIZATION_TRUST: {
    label: 'Tier 1 · Organization / Trust Shared Services',
    shortLabel: 'Organization / Trust',
    description: 'Group-level governance across institutions: Trust Exec, HR, Finance, Admissions, O&M & Security.',
    badgeCls: 'bg-amber-50 text-amber-800 border-amber-200',
  },
  INSTITUTION_OFFICE: {
    label: 'Tier 2 · Institution Command & Functional Offices',
    shortLabel: 'Institution Offices',
    description: 'Campus-level offices: Principal, Vice Principal, COE, Academic Deans, Front Office, and Library.',
    badgeCls: 'bg-indigo-50 text-indigo-800 border-indigo-200',
  },
  ACADEMIC_DEPARTMENT: {
    label: 'Tier 3 · Academic Departments, Boards & Portals',
    shortLabel: 'Departments & Boards',
    description: 'Unit/program-scoped operations: HOD, Dept Admin/Coordinator, BOS, BOE, Faculty, Evaluator & Student.',
    badgeCls: 'bg-emerald-50 text-emerald-800 border-emerald-200',
  },
}

export const OFFICE_GROUP_LABELS: Record<string, string> = {
  TRUST_EXEC: 'Trust / Executive Board',
  HR_OFFICE: 'Central HR & Recruitment',
  FINANCE_OFFICE: 'Finance & Accounts',
  ADMISSIONS_OFFICE: 'Admissions Office',
  OPERATIONS_SECURITY: 'O&M, Stores & Security',
  PRINCIPAL_OFFICE: 'Principal / Director Office',
  VICE_PRINCIPAL_OFFICE: 'Vice Principal Office',
  ACADEMIC_DEANS: 'Academic Deans & Advisors',
  COE_OFFICE: 'COE / Examination Office',
  FRONT_OFFICE: 'Institution Front Office',
  LIBRARY_OFFICE: 'Library & Learning Resource',
  ACADEMIC_DEPT: 'Academic Department',
  STATUTORY_BOARD: 'Statutory Board (BOS / BOE)',
  SELF_PORTAL: 'Self-Service Portal',
  GENERAL: 'Custom / General Office',
}

export const ROLE_ORG_TIER_FALLBACK: Record<string, { org_tier: OrgTierCode; office_group: string }> = {
  TRUST_ADMIN: { org_tier: 'ORGANIZATION_TRUST', office_group: 'TRUST_EXEC' },
  MANAGEMENT_EXEC: { org_tier: 'ORGANIZATION_TRUST', office_group: 'TRUST_EXEC' },
  FINANCE_CONTROLLER: { org_tier: 'ORGANIZATION_TRUST', office_group: 'FINANCE_OFFICE' },
  FINANCE_CLERK: { org_tier: 'ORGANIZATION_TRUST', office_group: 'FINANCE_OFFICE' },
  HR_COORDINATOR: { org_tier: 'ORGANIZATION_TRUST', office_group: 'HR_OFFICE' },
  ADMISSIONS_HEAD: { org_tier: 'ORGANIZATION_TRUST', office_group: 'ADMISSIONS_OFFICE' },
  ADMISSIONS_COUNSELOR: { org_tier: 'ORGANIZATION_TRUST', office_group: 'ADMISSIONS_OFFICE' },
  OPERATIONS_STAFF: { org_tier: 'ORGANIZATION_TRUST', office_group: 'OPERATIONS_SECURITY' },
  SECURITY_ESTATE: { org_tier: 'ORGANIZATION_TRUST', office_group: 'OPERATIONS_SECURITY' },

  INSTITUTION_ADMIN: { org_tier: 'INSTITUTION_OFFICE', office_group: 'PRINCIPAL_OFFICE' },
  PRINCIPAL_DIRECTOR: { org_tier: 'INSTITUTION_OFFICE', office_group: 'PRINCIPAL_OFFICE' },
  VICE_PRINCIPAL: { org_tier: 'INSTITUTION_OFFICE', office_group: 'VICE_PRINCIPAL_OFFICE' },
  ACADEMIC_ADMIN: { org_tier: 'INSTITUTION_OFFICE', office_group: 'PRINCIPAL_OFFICE' },
  ACADEMIC_ADVISOR: { org_tier: 'INSTITUTION_OFFICE', office_group: 'ACADEMIC_DEANS' },
  DEAN_ACADEMICS: { org_tier: 'INSTITUTION_OFFICE', office_group: 'ACADEMIC_DEANS' },
  DEAN_FIRST_YEAR: { org_tier: 'INSTITUTION_OFFICE', office_group: 'ACADEMIC_DEANS' },
  EXAM_CONTROLLER: { org_tier: 'INSTITUTION_OFFICE', office_group: 'COE_OFFICE' },
  EXAM_STAFF: { org_tier: 'INSTITUTION_OFFICE', office_group: 'COE_OFFICE' },
  FRONT_OFFICE: { org_tier: 'INSTITUTION_OFFICE', office_group: 'FRONT_OFFICE' },
  LIBRARIAN: { org_tier: 'INSTITUTION_OFFICE', office_group: 'LIBRARY_OFFICE' },
  LIBRARY_STAFF: { org_tier: 'INSTITUTION_OFFICE', office_group: 'LIBRARY_OFFICE' },

  HOD: { org_tier: 'ACADEMIC_DEPARTMENT', office_group: 'ACADEMIC_DEPT' },
  DEPT_ADMIN: { org_tier: 'ACADEMIC_DEPARTMENT', office_group: 'ACADEMIC_DEPT' },
  DEPT_COORDINATOR: { org_tier: 'ACADEMIC_DEPARTMENT', office_group: 'ACADEMIC_DEPT' },
  BOS_CHAIR: { org_tier: 'ACADEMIC_DEPARTMENT', office_group: 'STATUTORY_BOARD' },
  BOS_MEMBER: { org_tier: 'ACADEMIC_DEPARTMENT', office_group: 'STATUTORY_BOARD' },
  BOE_CHAIR: { org_tier: 'ACADEMIC_DEPARTMENT', office_group: 'STATUTORY_BOARD' },
  BOE_MEMBER: { org_tier: 'ACADEMIC_DEPARTMENT', office_group: 'STATUTORY_BOARD' },
  FACULTY: { org_tier: 'ACADEMIC_DEPARTMENT', office_group: 'SELF_PORTAL' },
  EVALUATOR: { org_tier: 'ACADEMIC_DEPARTMENT', office_group: 'SELF_PORTAL' },
  STUDENT: { org_tier: 'ACADEMIC_DEPARTMENT', office_group: 'SELF_PORTAL' },
}

export function resolveRoleOrgMeta(role: {
  code: string
  org_tier?: string | null
  office_group?: string | null
}): { org_tier: OrgTierCode; office_group: string } {
  const fb = ROLE_ORG_TIER_FALLBACK[role.code.trim().toUpperCase()]
  const tier =
    role.org_tier === 'ORGANIZATION_TRUST' ||
    role.org_tier === 'INSTITUTION_OFFICE' ||
    role.org_tier === 'ACADEMIC_DEPARTMENT'
      ? (role.org_tier as OrgTierCode)
      : (fb?.org_tier ?? 'INSTITUTION_OFFICE')
  const office =
    role.office_group && role.office_group !== 'GENERAL'
      ? role.office_group
      : (fb?.office_group ?? 'GENERAL')
  return { org_tier: tier, office_group: office }
}

export const PERMISSION_CATALOG: PermissionDef[] = [
  { code: 'admissions.manage', label: 'Admissions Approvals & Seat Intake', group: 'Organization / Trust' },
  { code: 'admissions.view', label: 'Admissions Enquiries & Counseling', group: 'Organization / Trust' },
  { code: 'hr.manage', label: 'HR Recruitment, Vacancies & Onboarding', group: 'Organization / Trust' },
  { code: 'finance.manage', label: 'Finance Control, Fee Structures & Reconciliation', group: 'Organization / Trust' },
  { code: 'finance.view', label: 'Fee Collection & Receipts Desk', group: 'Organization / Trust' },
  { code: 'operations.manage', label: 'O&M, Stores Indents & Campus Security', group: 'Organization / Trust' },
  { code: 'remuneration.approve', label: 'Exam Remuneration Billing & Payout Approval', group: 'Organization / Trust' },

  { code: 'institution.configure', label: 'Institution Settings, Policy & Campuses', group: 'Institution Offices' },
  { code: 'users.manage', label: 'Users & Institution Memberships', group: 'Institution Offices' },
  { code: 'roles.manage', label: 'Roles & Permission Templates', group: 'Institution Offices' },
  { code: 'staff.manage', label: 'Staff Directory & Profiles', group: 'Institution Offices' },
  { code: 'academics.manage', label: 'Academic Master (Units, Programs, Schemes, Specializations)', group: 'Institution Offices' },
  { code: 'students.manage', label: 'Student Identity, Status & Enrollments', group: 'Institution Offices' },
  { code: 'front_office.operate', label: 'Front Office Desk (Temp IDs, Photo Booth, Challans)', group: 'Institution Offices' },
  { code: 'library.manage', label: 'Library Catalog, Circulation & No-Dues Clearance', group: 'Institution Offices' },
  { code: 'config.manage', label: 'System Config (IDs, Categories, Grading, Scheme Matrix)', group: 'Institution Offices' },
  { code: 'migrations.execute', label: 'CSV Imports & Data Migration', group: 'Institution Offices' },
  { code: 'analytics.view', label: 'Executive Dashboards & OBE Analytics', group: 'Institution Offices' },
  { code: 'audit.view', label: 'Immutable Audit Logs Viewer', group: 'Institution Offices' },

  { code: 'exams.manage', label: 'Exam Cycles, Registrations, Hall Tickets & Allotments', group: 'COE & Examinations' },
  { code: 'exams.decode_publish', label: 'Confidential Bundle Decoding, Digital OSM & Results Publish', group: 'COE & Examinations' },
  { code: 'qp_vault.access', label: 'Zero-Trust QP Security Vault & Setter Appointments', group: 'COE & Examinations' },
  { code: 'exams.evaluate', label: 'Blind Answer Script Evaluation (Digital OSM / Marks Desk)', group: 'COE & Examinations' },

  { code: 'department.manage', label: 'Department Desk (Faculty Sections, CIE Verify, Cadre)', group: 'Departments & Boards' },
  { code: 'electives.map', label: 'Student Specialization, PE, Cross-Dept OE, Audit & Equivalence Mapping', group: 'Departments & Boards' },
  { code: 'bos.manage', label: 'BOS Syllabus, CO-PO Matrices & CIE Rubrics', group: 'Departments & Boards' },
  { code: 'boe.nominate', label: 'BOE Setter Panel Nominations & Moderation', group: 'Departments & Boards' },
  { code: 'faculty.portal', label: 'Faculty Self-Service Portal (Attendance, CIE, IA Drafter)', group: 'Self-Service Portals' },
  { code: 'student.portal', label: 'Student Self-Service Portal (Timetable, Hall Ticket, Results)', group: 'Self-Service Portals' },
]
