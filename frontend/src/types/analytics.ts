export interface AnalyticsOverviewData {
  total_students: number
  ug_count: number
  pg_count: number
  active_cycles: number
  closed_cycles: number
  branch_counts: Array<{ branch: string; count: number }>
  cycle_statuses: Array<{ status: string; count: number }>
}

export interface CycleAnalyticsData {
  total_evals: number
  ghost_count: number
  pending_evals: number
  failed_evals: number
  passed_evals: number
  pass_pct: number
  grade_distribution: Array<{ grade: string; count: number }>
  branch_pass_rates: Array<{ branch: string; total: number; passed: number; pass_pct: number }>
}

export interface Student360Response {
  found: boolean
  reason?: string
  student?: {
    id: string
    registration_number: string
    admission_number: string | null
    full_name: string
    email: string | null
    phone: string | null
    photo_url: string | null
    is_active: boolean
    program_code: string
    program_name: string
    program_type: 'UG' | 'PG'
    current_sem: number
    student_category: string
  }
  metrics?: {
    credits_attempted: number
    credits_earned: number
    cgpa: number
    active_backlogs: number
  }
  history?: Array<{
    cycle_code: string
    cycle_name: string
    cycle_type: string
    course_code: string
    course_title: string
    credits: number
    semester_number: number
    cie_marks: number | null
    see_marks: number | null
    total_marks: number | null
    grade_code: string | null
    grade_point: number | null
    result_status: string
    has_reval: boolean
    has_grace: boolean
  }>
}

export interface FacultyPerfSummaryRow {
  faculty_name: string
  faculty_code?: string
  course_code: string
  registered: number
  attended: number
  passed: number
  pass_pct: number
}

export interface FacultyPerfRpcResponse {
  auto_summary: FacultyPerfSummaryRow[]
  raw_results: Array<{
    usn: string
    course_code: string
    grade_code: string
    is_pass: boolean
    is_attended: boolean
  }>
}

export interface MarksAuditLogRow {
  id: string
  usn: string
  course_code: string
  change_type: 'REVAL_UPGRADE' | 'REVAL_NO_CHANGE' | 'GRACE_APPLIED' | 'MANUAL_CORRECTION'
  old_see: number | null
  new_see: number | null
  old_grade: string | null
  new_grade: string | null
  evaluator_id: string | null
  reason: string | null
  changed_by_label: string | null
  created_at: string
}

export type StaffCategoryType = 'TEACHING' | 'NON_TEACHING' | 'TECHNICAL_LAB' | 'ADMINISTRATIVE'

export interface FacultyStaffDirectoryItem {
  id: string
  employee_code: string
  full_name: string
  email: string | null
  phone: string | null
  photo_url?: string | null
  designation: string
  department_label: string
  branch_label: string
  unit_code: string | null
  unit_name: string | null
  is_evaluator: boolean
  is_active: boolean
  has_pin: boolean
  has_portal_user: boolean
  payee_group: string | null
  staff_category: StaffCategoryType
  allocations_count: number
  exam_duties_count: number
  rnd_count?: number
}

export interface Faculty360AllocationItem {
  id: string
  academic_year: string
  term: string
  program_code: string
  program_name: string
  semester_number: number
  section_name: string
  course_code: string
  course_title: string
  credits: number
  is_active: boolean
  sessions_logged: number
  hours_logged: number
  avg_attendance_pct: number | null
  last_session_date: string | null
  lesson_topics_total: number
  lesson_topics_completed: number
  cie_status: 'DRAFT' | 'SUBMITTED' | 'APPROVED' | null
  cie_submitted_at: string | null
  cie_approved_at: string | null
}

export interface Faculty360IaDuty {
  id: string
  cycle_code: string
  academic_year: string
  course_code: string
  course_title: string
  ia_number: number
  num_sets: number
  qp_pattern: string
  status: string
  updated_at: string
}

export interface Faculty360SeeNomination {
  id: string
  cycle_code: string
  academic_year: string
  course_code: string
  course_title: string
  department_name: string
  nomination_status: string
  is_selected: boolean
  is_received: boolean
  paper_submitted: boolean
  created_at: string
}

export interface Faculty360InvigilationDuty {
  id: string
  cycle_code: string
  exam_date: string
  session_code: string
  duty_role: string
  room_number: string | null
  status: string
  remarks: string | null
}

export interface Faculty360EvaluationDuty {
  id: string
  cycle_code: string
  course_code: string
  course_title: string
  fifo_rank: number
  assigned_bundles_count: number
  assigned_scripts_count: number
  status: string
  invited_at: string
  completed_at: string | null
}

export interface Faculty360RemunerationBill {
  id: string
  bill_number: string
  cycle_code: string
  gross_amount: number
  allowance_amount: number
  deduction_amount: number
  net_payable: number
  status: string
  payment_mode: string | null
  payment_reference: string | null
  paid_at: string | null
  settlement_batch_code: string | null
  created_at: string
}

export interface Faculty360LeaveItem {
  id: string
  start_date: string
  end_date: string
  leave_type: string
  reason: string | null
  status: string
}

export interface Faculty360MentoringItem {
  id: string
  cycle_code: string
  usn: string
  student_name: string
  program_code: string
  plan_type: string
  risk_band: string
  baseline_score: number | null
  post_score: number | null
  lift_delta: number | null
  remedial_sessions_attended: number
  status: string
}


export type ResearchRecordType =
  | 'JOURNAL'
  | 'CONFERENCE'
  | 'PATENT'
  | 'FUNDED_GRANT'
  | 'BOOK_CHAPTER'
  | 'FDP_WORKSHOP'
  | 'PHD_GUIDANCE'
  | 'AWARD'

export interface Faculty360ResearchRecord {
  id: string
  record_type: ResearchRecordType
  title: string
  venue_or_agency: string | null
  indexing_or_level: string | null
  academic_year: string | null
  event_date: string | null
  doi_or_ref: string | null
  grant_amount: number | null
  role_label: string | null
  remarks: string | null
  verification_status: 'PENDING' | 'VERIFIED' | 'REJECTED'
  verified_at: string | null
  created_at: string
}

export interface FacultyStaff360Response {
  found: boolean
  reason?: string
  can_view_finance?: boolean
  can_view_coe?: boolean
  can_verify_rnd?: boolean
  staff?: FacultyStaffDirectoryItem & {
    membership_status?: string | null
    joined_at?: string | null
    created_at?: string
  }
  allocations?: Faculty360AllocationItem[]
  ia_duties?: Faculty360IaDuty[]
  see_nominations?: Faculty360SeeNomination[]
  invigilation_duties?: Faculty360InvigilationDuty[]
  evaluation_duties?: Faculty360EvaluationDuty[]
  qbank_summary?: {
    total: number
    approved: number
    submitted: number
    courses_count: number
  }
  remuneration_bills?: Faculty360RemunerationBill[]
  leave_logs?: Faculty360LeaveItem[]
  mentoring_plans?: Faculty360MentoringItem[]
  research_records?: Faculty360ResearchRecord[]
  rnd_summary?: {
    total: number
    verified: number
    pending: number
    grants_total: number
  }
}
