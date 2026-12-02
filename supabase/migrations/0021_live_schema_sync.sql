-- 0021_live_schema_sync.sql
-- Consolidated idempotent DDL for all 21 post-0020 live public tables (with RLS & indexes).

-- 1. cadre_norms
CREATE TABLE IF NOT EXISTS public.cadre_norms (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  institution_id uuid NOT NULL,
  academic_year text NOT NULL DEFAULT '2026-27'::text,
  academic_unit_id uuid NOT NULL,
  sanctioned_intake integer NOT NULL DEFAULT 60,
  program_years integer NOT NULL DEFAULT 4,
  sfr_denominator integer NOT NULL DEFAULT 20,
  required_professors integer NOT NULL DEFAULT 1,
  required_assoc_professors integer NOT NULL DEFAULT 2,
  required_asst_professors integer NOT NULL DEFAULT 9,
  required_technical_staff integer NOT NULL DEFAULT 2,
  required_phd_count integer NOT NULL DEFAULT 2,
  notes text,
  created_by uuid,
  updated_by uuid,
  created_at timestamp with time zone NOT NULL DEFAULT now(),
  updated_at timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT cadre_norms_pkey PRIMARY KEY (id),
  CONSTRAINT uq_cadre_norm_unit_ay UNIQUE (institution_id, academic_year, academic_unit_id),
  CONSTRAINT cadre_norms_program_years_check CHECK (((program_years >= 1) AND (program_years <= 6))),
  CONSTRAINT cadre_norms_required_assoc_professors_check CHECK ((required_assoc_professors >= 0)),
  CONSTRAINT cadre_norms_required_asst_professors_check CHECK ((required_asst_professors >= 0)),
  CONSTRAINT cadre_norms_required_phd_count_check CHECK ((required_phd_count >= 0)),
  CONSTRAINT cadre_norms_required_professors_check CHECK ((required_professors >= 0)),
  CONSTRAINT cadre_norms_required_technical_staff_check CHECK ((required_technical_staff >= 0)),
  CONSTRAINT cadre_norms_sanctioned_intake_check CHECK ((sanctioned_intake >= 0)),
  CONSTRAINT cadre_norms_sfr_denominator_check CHECK (((sfr_denominator >= 5) AND (sfr_denominator <= 50))),
  CONSTRAINT cadre_norms_academic_unit_id_fkey FOREIGN KEY (academic_unit_id) REFERENCES public.academic_units(id) ON DELETE CASCADE,
  CONSTRAINT cadre_norms_created_by_fkey FOREIGN KEY (created_by) REFERENCES auth.users(id),
  CONSTRAINT cadre_norms_institution_id_fkey FOREIGN KEY (institution_id) REFERENCES public.institutions(id) ON DELETE CASCADE,
  CONSTRAINT cadre_norms_updated_by_fkey FOREIGN KEY (updated_by) REFERENCES auth.users(id)
);
ALTER TABLE public.cadre_norms ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS cadre_norms_select ON public.cadre_norms;
CREATE POLICY cadre_norms_select ON public.cadre_norms FOR SELECT TO authenticated
  USING ((public.is_platform_staff() OR public.is_institution_member(institution_id)));
DROP POLICY IF EXISTS cadre_norms_write ON public.cadre_norms;
CREATE POLICY cadre_norms_write ON public.cadre_norms FOR ALL TO authenticated
  USING ((public.is_platform_admin() OR public.is_institution_admin(institution_id) OR public.is_lead_team(institution_id) OR public.has_institution_role(institution_id, ARRAY['FINANCE_CLERK'::text, 'FINANCE_CONTROLLER'::text, 'EXAM_STAFF'::text, 'DEPT_COORDINATOR'::text, 'ACADEMIC_ADMIN'::text])))
  WITH CHECK ((public.is_platform_admin() OR public.is_institution_admin(institution_id) OR public.is_lead_team(institution_id) OR public.has_institution_role(institution_id, ARRAY['FINANCE_CLERK'::text, 'FINANCE_CONTROLLER'::text, 'EXAM_STAFF'::text, 'DEPT_COORDINATOR'::text, 'ACADEMIC_ADMIN'::text])));

-- 2. cadre_vacancy_requisitions
CREATE TABLE IF NOT EXISTS public.cadre_vacancy_requisitions (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  institution_id uuid NOT NULL,
  academic_year text NOT NULL DEFAULT '2026-27'::text,
  academic_unit_id uuid NOT NULL,
  designation text NOT NULL,
  specialization text NOT NULL DEFAULT ''::text,
  positions_count integer NOT NULL DEFAULT 1,
  justification text,
  status text NOT NULL DEFAULT 'SUBMITTED'::text,
  requested_by uuid,
  approved_by uuid,
  approved_at timestamp with time zone,
  hr_notes text,
  filled_staff_profile_id uuid,
  created_at timestamp with time zone NOT NULL DEFAULT now(),
  updated_at timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT cadre_vacancy_requisitions_pkey PRIMARY KEY (id),
  CONSTRAINT cadre_vacancy_requisitions_designation_check CHECK ((designation = ANY (ARRAY['Professor'::text, 'Associate Professor'::text, 'Assistant Professor'::text, 'Lab Instructor / Technical Staff'::text]))),
  CONSTRAINT cadre_vacancy_requisitions_positions_count_check CHECK ((positions_count >= 1)),
  CONSTRAINT cadre_vacancy_requisitions_status_check CHECK ((status = ANY (ARRAY['DRAFT'::text, 'SUBMITTED'::text, 'PRINCIPAL_APPROVED'::text, 'HR_SOURCING'::text, 'INTERVIEWING'::text, 'OFFERED'::text, 'FILLED'::text, 'REJECTED'::text]))),
  CONSTRAINT cadre_vacancy_requisitions_academic_unit_id_fkey FOREIGN KEY (academic_unit_id) REFERENCES public.academic_units(id) ON DELETE CASCADE,
  CONSTRAINT cadre_vacancy_requisitions_approved_by_fkey FOREIGN KEY (approved_by) REFERENCES auth.users(id),
  CONSTRAINT cadre_vacancy_requisitions_filled_staff_profile_id_fkey FOREIGN KEY (filled_staff_profile_id) REFERENCES public.staff_profiles(id) ON DELETE SET NULL,
  CONSTRAINT cadre_vacancy_requisitions_institution_id_fkey FOREIGN KEY (institution_id) REFERENCES public.institutions(id) ON DELETE CASCADE,
  CONSTRAINT cadre_vacancy_requisitions_requested_by_fkey FOREIGN KEY (requested_by) REFERENCES auth.users(id)
);
CREATE INDEX IF NOT EXISTS idx_cadre_vacancies_inst_status ON public.cadre_vacancy_requisitions USING btree (institution_id, status, created_at DESC);
ALTER TABLE public.cadre_vacancy_requisitions ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS cadre_vacancy_requisitions_select ON public.cadre_vacancy_requisitions;
CREATE POLICY cadre_vacancy_requisitions_select ON public.cadre_vacancy_requisitions FOR SELECT TO authenticated
  USING ((public.is_platform_staff() OR public.is_institution_member(institution_id)));
DROP POLICY IF EXISTS cadre_vacancy_requisitions_write ON public.cadre_vacancy_requisitions;
CREATE POLICY cadre_vacancy_requisitions_write ON public.cadre_vacancy_requisitions FOR ALL TO authenticated
  USING ((public.is_platform_admin() OR public.is_institution_admin(institution_id) OR public.is_lead_team(institution_id) OR public.has_institution_role(institution_id, ARRAY['FINANCE_CLERK'::text, 'FINANCE_CONTROLLER'::text, 'EXAM_STAFF'::text, 'DEPT_COORDINATOR'::text, 'ACADEMIC_ADMIN'::text])))
  WITH CHECK ((public.is_platform_admin() OR public.is_institution_admin(institution_id) OR public.is_lead_team(institution_id) OR public.has_institution_role(institution_id, ARRAY['FINANCE_CLERK'::text, 'FINANCE_CONTROLLER'::text, 'EXAM_STAFF'::text, 'DEPT_COORDINATOR'::text, 'ACADEMIC_ADMIN'::text])));

-- 3. course_lesson_plans
CREATE TABLE IF NOT EXISTS public.course_lesson_plans (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  institution_id uuid NOT NULL,
  allocation_id uuid NOT NULL,
  course_id uuid NOT NULL,
  module_number integer NOT NULL DEFAULT 1,
  session_number integer NOT NULL DEFAULT 1,
  topic_title text NOT NULL,
  co_code text,
  planned_date date,
  planned_hours numeric(4,1) NOT NULL DEFAULT 1.0,
  is_completed boolean NOT NULL DEFAULT false,
  actual_date date,
  delivered_hours numeric(4,1),
  delivery_mode text NOT NULL DEFAULT 'LECTURE'::text,
  remarks text,
  created_by uuid,
  updated_by uuid,
  created_at timestamp with time zone NOT NULL DEFAULT now(),
  updated_at timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT course_lesson_plans_pkey PRIMARY KEY (id),
  CONSTRAINT course_lesson_plans_delivery_mode_check CHECK ((delivery_mode = ANY (ARRAY['LECTURE'::text, 'LAB'::text, 'TUTORIAL'::text, 'SEMINAR'::text, 'ACTIVITY'::text]))),
  CONSTRAINT course_lesson_plans_module_number_check CHECK (((module_number >= 1) AND (module_number <= 10))),
  CONSTRAINT course_lesson_plans_planned_hours_check CHECK ((planned_hours > (0)::numeric)),
  CONSTRAINT course_lesson_plans_allocation_id_fkey FOREIGN KEY (allocation_id) REFERENCES public.course_section_allocations(id) ON DELETE CASCADE,
  CONSTRAINT course_lesson_plans_course_id_fkey FOREIGN KEY (course_id) REFERENCES public.course_catalog(id) ON DELETE CASCADE,
  CONSTRAINT course_lesson_plans_created_by_fkey FOREIGN KEY (created_by) REFERENCES auth.users(id),
  CONSTRAINT course_lesson_plans_institution_id_fkey FOREIGN KEY (institution_id) REFERENCES public.institutions(id) ON DELETE CASCADE,
  CONSTRAINT course_lesson_plans_updated_by_fkey FOREIGN KEY (updated_by) REFERENCES auth.users(id)
);
CREATE INDEX IF NOT EXISTS idx_course_lesson_plans_alloc ON public.course_lesson_plans USING btree (institution_id, allocation_id, module_number, session_number);
ALTER TABLE public.course_lesson_plans ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS course_lesson_plans_select ON public.course_lesson_plans;
CREATE POLICY course_lesson_plans_select ON public.course_lesson_plans FOR SELECT TO authenticated
  USING ((public.is_platform_staff() OR public.is_institution_member(institution_id)));
DROP POLICY IF EXISTS course_lesson_plans_write ON public.course_lesson_plans;
CREATE POLICY course_lesson_plans_write ON public.course_lesson_plans FOR ALL TO authenticated
  USING ((public.is_platform_admin() OR public.is_lead_team(institution_id) OR public.has_institution_role(institution_id, ARRAY['FACULTY'::text, 'DEPT_COORDINATOR'::text, 'EXAM_STAFF'::text])))
  WITH CHECK ((public.is_platform_admin() OR public.is_lead_team(institution_id) OR public.has_institution_role(institution_id, ARRAY['FACULTY'::text, 'DEPT_COORDINATOR'::text, 'EXAM_STAFF'::text])));

-- 4. course_registration_windows
CREATE TABLE IF NOT EXISTS public.course_registration_windows (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  institution_id uuid NOT NULL,
  title text NOT NULL,
  academic_year text NOT NULL,
  term text NOT NULL,
  program_level text NOT NULL DEFAULT 'UG'::text,
  scheme_batch integer,
  target_semesters integer[] NOT NULL DEFAULT ARRAY[1, 3, 5, 7],
  status text NOT NULL DEFAULT 'OPEN'::text,
  opens_at timestamp with time zone NOT NULL DEFAULT now(),
  closes_at timestamp with time zone,
  allow_student_self_reg boolean NOT NULL DEFAULT true,
  instructions text,
  created_by uuid,
  updated_by uuid,
  created_at timestamp with time zone NOT NULL DEFAULT now(),
  updated_at timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT course_registration_windows_pkey PRIMARY KEY (id),
  CONSTRAINT course_registration_windows_program_level_check CHECK ((program_level = ANY (ARRAY['UG'::text, 'PG'::text, 'ALL'::text, 'DIPLOMA'::text, 'INTEGRATED'::text, 'DOCTORAL'::text]))),
  CONSTRAINT course_registration_windows_status_check CHECK ((status = ANY (ARRAY['OPEN'::text, 'CLOSED'::text]))),
  CONSTRAINT course_registration_windows_term_check CHECK ((term = ANY (ARRAY['ODD'::text, 'EVEN'::text]))),
  CONSTRAINT course_registration_windows_created_by_fkey FOREIGN KEY (created_by) REFERENCES auth.users(id),
  CONSTRAINT course_registration_windows_institution_id_fkey FOREIGN KEY (institution_id) REFERENCES public.institutions(id) ON DELETE CASCADE,
  CONSTRAINT course_registration_windows_updated_by_fkey FOREIGN KEY (updated_by) REFERENCES auth.users(id)
);
CREATE INDEX IF NOT EXISTS idx_course_reg_windows_inst_status ON public.course_registration_windows USING btree (institution_id, status, academic_year, term);
ALTER TABLE public.course_registration_windows ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS course_reg_windows_select ON public.course_registration_windows;
CREATE POLICY course_reg_windows_select ON public.course_registration_windows FOR SELECT TO authenticated
  USING ((public.is_platform_staff() OR public.is_institution_member(institution_id)));
DROP POLICY IF EXISTS course_reg_windows_write ON public.course_registration_windows;
CREATE POLICY course_reg_windows_write ON public.course_registration_windows FOR ALL TO authenticated
  USING ((public.is_platform_admin() OR public.is_institution_admin(institution_id) OR public.has_institution_role(institution_id, ARRAY['EXAM_CONTROLLER'::text, 'PRINCIPAL_DIRECTOR'::text, 'ACADEMIC_ADMIN'::text])))
  WITH CHECK ((public.is_platform_admin() OR public.is_institution_admin(institution_id) OR public.has_institution_role(institution_id, ARRAY['EXAM_CONTROLLER'::text, 'PRINCIPAL_DIRECTOR'::text, 'ACADEMIC_ADMIN'::text])));

-- 5. exam_evaluation_patterns
CREATE TABLE IF NOT EXISTS public.exam_evaluation_patterns (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  institution_id uuid NOT NULL,
  code text NOT NULL,
  name text NOT NULL,
  rule_type text NOT NULL,
  total_questions integer NOT NULL DEFAULT 10,
  subparts text[] NOT NULL DEFAULT ARRAY['a'::text, 'b'::text, 'c'::text],
  or_pairs jsonb NOT NULL DEFAULT '[[1, 2], [3, 4], [5, 6], [7, 8], [9, 10]]'::jsonb,
  optional_questions integer[] NOT NULL DEFAULT '{}'::integer[],
  pick_best_n integer NOT NULL DEFAULT 0,
  mandatory_questions integer[] NOT NULL DEFAULT '{}'::integer[],
  per_question_max numeric(6,2) NOT NULL DEFAULT 20,
  question_max_overrides jsonb NOT NULL DEFAULT '{}'::jsonb,
  max_raw_marks numeric(6,2) NOT NULL DEFAULT 100,
  scale_to_marks numeric(6,2) NOT NULL DEFAULT 50,
  is_system boolean NOT NULL DEFAULT false,
  is_active boolean NOT NULL DEFAULT true,
  created_by uuid,
  updated_by uuid,
  created_at timestamp with time zone NOT NULL DEFAULT now(),
  updated_at timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT exam_evaluation_patterns_pkey PRIMARY KEY (id),
  CONSTRAINT uq_exam_eval_patterns_inst_code UNIQUE (institution_id, code),
  CONSTRAINT exam_evaluation_patterns_rule_type_check CHECK ((rule_type = ANY (ARRAY['PAIRED_OR'::text, 'BEST_N_PLUS_MANDATORY'::text, 'SUM_ALL'::text, 'DIRECT_OMR'::text]))),
  CONSTRAINT exam_evaluation_patterns_total_questions_check CHECK (((total_questions >= 0) AND (total_questions <= 20))),
  CONSTRAINT exam_evaluation_patterns_created_by_fkey FOREIGN KEY (created_by) REFERENCES auth.users(id),
  CONSTRAINT exam_evaluation_patterns_institution_id_fkey FOREIGN KEY (institution_id) REFERENCES public.institutions(id) ON DELETE CASCADE,
  CONSTRAINT exam_evaluation_patterns_updated_by_fkey FOREIGN KEY (updated_by) REFERENCES auth.users(id)
);
ALTER TABLE public.exam_evaluation_patterns ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS exam_eval_patterns_select ON public.exam_evaluation_patterns;
CREATE POLICY exam_eval_patterns_select ON public.exam_evaluation_patterns FOR SELECT TO authenticated
  USING ((public.is_platform_staff() OR public.is_institution_member(institution_id)));
DROP POLICY IF EXISTS exam_eval_patterns_write ON public.exam_evaluation_patterns;
CREATE POLICY exam_eval_patterns_write ON public.exam_evaluation_patterns FOR ALL TO authenticated
  USING ((public.is_platform_admin() OR public.is_institution_admin(institution_id) OR public.has_institution_role(institution_id, ARRAY['PRINCIPAL_DIRECTOR'::text, 'EXAM_CONTROLLER'::text])))
  WITH CHECK ((public.is_platform_admin() OR public.is_institution_admin(institution_id) OR public.has_institution_role(institution_id, ARRAY['PRINCIPAL_DIRECTOR'::text, 'EXAM_CONTROLLER'::text])));

-- 6. exam_fee_challans
CREATE TABLE IF NOT EXISTS public.exam_fee_challans (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  institution_id uuid NOT NULL,
  challan_number text NOT NULL,
  student_id uuid NOT NULL,
  usn text NOT NULL,
  student_name text NOT NULL,
  program_code text NOT NULL DEFAULT 'GEN'::text,
  exam_cycle_id uuid,
  cycle_code text,
  registration_id uuid,
  fee_category text NOT NULL DEFAULT 'ARREAR'::text,
  ledger_code text NOT NULL DEFAULT 'EXAM-FEE'::text,
  application_fee numeric(10,2) NOT NULL DEFAULT 0,
  grade_card_fee numeric(10,2) NOT NULL DEFAULT 0,
  subject_fee numeric(10,2) NOT NULL DEFAULT 0,
  late_fee numeric(10,2) NOT NULL DEFAULT 0,
  total_amount numeric(10,2) NOT NULL DEFAULT 0,
  course_items_json jsonb NOT NULL DEFAULT '[]'::jsonb,
  due_date date,
  status text NOT NULL DEFAULT 'GENERATED'::text,
  payment_channel text,
  payment_reference text,
  paid_amount numeric(10,2),
  paid_at timestamp with time zone,
  payment_submitted_by uuid,
  reconciled_at timestamp with time zone,
  reconciled_by uuid,
  dispute_reason text,
  disputed_at timestamp with time zone,
  disputed_by uuid,
  resolved_at timestamp with time zone,
  remarks text,
  created_by uuid,
  updated_by uuid,
  created_at timestamp with time zone NOT NULL DEFAULT now(),
  updated_at timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT exam_fee_challans_pkey PRIMARY KEY (id),
  CONSTRAINT uq_exam_fee_challan_no UNIQUE (institution_id, challan_number),
  CONSTRAINT exam_fee_challans_application_fee_check CHECK ((application_fee >= (0)::numeric)),
  CONSTRAINT exam_fee_challans_fee_category_check CHECK ((fee_category = ANY (ARRAY['REGULAR'::text, 'ARREAR'::text, 'SUMMER'::text, 'ODE'::text, 'REVALUATION'::text, 'PHOTOCOPY'::text, 'GRADE_CARD'::text, 'OTHER'::text]))),
  CONSTRAINT exam_fee_challans_grade_card_fee_check CHECK ((grade_card_fee >= (0)::numeric)),
  CONSTRAINT exam_fee_challans_late_fee_check CHECK ((late_fee >= (0)::numeric)),
  CONSTRAINT exam_fee_challans_payment_channel_check CHECK (((payment_channel IS NULL) OR (payment_channel = ANY (ARRAY['UPI_QR'::text, 'BANK_TRANSFER'::text, 'GATEWAY_RAZORPAY'::text, 'GATEWAY_EASEBUZZ'::text, 'GATEWAY_BILLDESK'::text, 'GATEWAY_OTHER'::text, 'COUNTER_CASH_DD'::text])))),
  CONSTRAINT exam_fee_challans_status_check CHECK ((status = ANY (ARRAY['GENERATED'::text, 'PAYMENT_SUBMITTED'::text, 'ACCOUNTS_RECONCILED'::text, 'DISPUTED'::text, 'CANCELLED'::text]))),
  CONSTRAINT exam_fee_challans_subject_fee_check CHECK ((subject_fee >= (0)::numeric)),
  CONSTRAINT exam_fee_challans_total_amount_check CHECK ((total_amount >= (0)::numeric)),
  CONSTRAINT exam_fee_challans_created_by_fkey FOREIGN KEY (created_by) REFERENCES auth.users(id),
  CONSTRAINT exam_fee_challans_disputed_by_fkey FOREIGN KEY (disputed_by) REFERENCES auth.users(id),
  CONSTRAINT exam_fee_challans_exam_cycle_id_fkey FOREIGN KEY (exam_cycle_id) REFERENCES public.exam_cycles(id) ON DELETE SET NULL,
  CONSTRAINT exam_fee_challans_institution_id_fkey FOREIGN KEY (institution_id) REFERENCES public.institutions(id) ON DELETE CASCADE,
  CONSTRAINT exam_fee_challans_payment_submitted_by_fkey FOREIGN KEY (payment_submitted_by) REFERENCES auth.users(id),
  CONSTRAINT exam_fee_challans_reconciled_by_fkey FOREIGN KEY (reconciled_by) REFERENCES auth.users(id),
  CONSTRAINT exam_fee_challans_registration_id_fkey FOREIGN KEY (registration_id) REFERENCES public.exam_registrations(id) ON DELETE SET NULL,
  CONSTRAINT exam_fee_challans_student_id_fkey FOREIGN KEY (student_id) REFERENCES public.students(id) ON DELETE CASCADE,
  CONSTRAINT exam_fee_challans_updated_by_fkey FOREIGN KEY (updated_by) REFERENCES auth.users(id)
);
CREATE INDEX IF NOT EXISTS idx_exam_fee_challans_inst_status ON public.exam_fee_challans USING btree (institution_id, status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_exam_fee_challans_student ON public.exam_fee_challans USING btree (institution_id, student_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_exam_fee_challans_utr ON public.exam_fee_challans USING btree (institution_id, upper(TRIM(BOTH FROM payment_reference))) WHERE ((payment_reference IS NOT NULL) AND (status <> 'CANCELLED'::text));
ALTER TABLE public.exam_fee_challans ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS exam_fee_challans_select ON public.exam_fee_challans;
CREATE POLICY exam_fee_challans_select ON public.exam_fee_challans FOR SELECT TO authenticated
  USING ((public.is_platform_staff() OR public.is_institution_admin(institution_id) OR public.is_lead_team(institution_id) OR public.has_institution_role(institution_id, ARRAY['FINANCE_CLERK'::text, 'FINANCE_CONTROLLER'::text, 'EXAM_STAFF'::text, 'DEPT_COORDINATOR'::text, 'MANAGEMENT_EXEC'::text, 'TRUST_ADMIN'::text]) OR (EXISTS (SELECT 1 FROM (public.students s LEFT JOIN public.user_profiles up ON ((up.id = auth.uid()))) WHERE ((s.id = exam_fee_challans.student_id) AND ((s.user_id = auth.uid()) OR ((up.email IS NOT NULL) AND (lower(TRIM(BOTH FROM COALESCE(s.email, ''::text))) = lower(TRIM(BOTH FROM up.email))))))))));
DROP POLICY IF EXISTS exam_fee_challans_write ON public.exam_fee_challans;
CREATE POLICY exam_fee_challans_write ON public.exam_fee_challans FOR ALL TO authenticated
  USING ((public.is_platform_admin() OR public.is_institution_admin(institution_id) OR public.is_lead_team(institution_id) OR public.has_institution_role(institution_id, ARRAY['FINANCE_CLERK'::text, 'FINANCE_CONTROLLER'::text, 'EXAM_STAFF'::text, 'DEPT_COORDINATOR'::text])))
  WITH CHECK ((public.is_platform_admin() OR public.is_institution_admin(institution_id) OR public.is_lead_team(institution_id) OR public.has_institution_role(institution_id, ARRAY['FINANCE_CLERK'::text, 'FINANCE_CONTROLLER'::text, 'EXAM_STAFF'::text, 'DEPT_COORDINATOR'::text])));

-- 7. governance_role_assignments
CREATE TABLE IF NOT EXISTS public.governance_role_assignments (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  institution_id uuid NOT NULL,
  staff_profile_id uuid NOT NULL,
  role_code text NOT NULL,
  scope_type text NOT NULL DEFAULT 'ACADEMIC_UNIT'::text,
  academic_unit_ids uuid[] NOT NULL DEFAULT ARRAY[]::uuid[],
  program_ids uuid[] NOT NULL DEFAULT ARRAY[]::uuid[],
  course_ids uuid[] NOT NULL DEFAULT ARRAY[]::uuid[],
  academic_year text NOT NULL DEFAULT '2026-27'::text,
  resolution_ref text,
  effective_from date NOT NULL DEFAULT CURRENT_DATE,
  effective_to date,
  is_active boolean NOT NULL DEFAULT true,
  remarks text,
  created_by uuid,
  updated_by uuid,
  created_at timestamp with time zone NOT NULL DEFAULT now(),
  updated_at timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT governance_role_assignments_pkey PRIMARY KEY (id),
  CONSTRAINT governance_role_assignments_role_code_check CHECK ((role_code = ANY (ARRAY['PRINCIPAL_DIRECTOR'::text, 'VICE_PRINCIPAL'::text, 'ACADEMIC_ADVISOR'::text, 'EXAM_CONTROLLER'::text, 'DEAN_ACADEMICS'::text, 'DEAN_FIRST_YEAR'::text, 'HOD'::text, 'BOS_CHAIR'::text, 'BOS_MEMBER'::text, 'BOE_CHAIR'::text, 'BOE_MEMBER'::text, 'DEPT_COORDINATOR'::text]))),
  CONSTRAINT governance_role_assignments_scope_type_check CHECK ((scope_type = ANY (ARRAY['INSTITUTION'::text, 'FIRST_YEAR'::text, 'ACADEMIC_UNIT'::text, 'PROGRAM_CLUSTER'::text, 'COURSE_SET'::text]))),
  CONSTRAINT governance_role_assignments_created_by_fkey FOREIGN KEY (created_by) REFERENCES auth.users(id),
  CONSTRAINT governance_role_assignments_institution_id_fkey FOREIGN KEY (institution_id) REFERENCES public.institutions(id) ON DELETE CASCADE,
  CONSTRAINT governance_role_assignments_staff_profile_id_fkey FOREIGN KEY (staff_profile_id) REFERENCES public.staff_profiles(id) ON DELETE CASCADE,
  CONSTRAINT governance_role_assignments_updated_by_fkey FOREIGN KEY (updated_by) REFERENCES auth.users(id)
);
CREATE INDEX IF NOT EXISTS idx_gov_role_assign_inst_active ON public.governance_role_assignments USING btree (institution_id, is_active, role_code);
CREATE INDEX IF NOT EXISTS idx_gov_role_assign_staff ON public.governance_role_assignments USING btree (institution_id, staff_profile_id);
ALTER TABLE public.governance_role_assignments ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS gov_role_assign_select ON public.governance_role_assignments;
CREATE POLICY gov_role_assign_select ON public.governance_role_assignments FOR SELECT TO authenticated
  USING ((public.is_platform_staff() OR public.is_institution_member(institution_id)));
DROP POLICY IF EXISTS gov_role_assign_write ON public.governance_role_assignments;
CREATE POLICY gov_role_assign_write ON public.governance_role_assignments FOR ALL TO authenticated
  USING ((public.is_platform_admin() OR public.is_institution_admin(institution_id) OR public.has_institution_role(institution_id, ARRAY['PRINCIPAL_DIRECTOR'::text, 'VICE_PRINCIPAL'::text, 'EXAM_CONTROLLER'::text, 'ACADEMIC_ADMIN'::text])))
  WITH CHECK ((public.is_platform_admin() OR public.is_institution_admin(institution_id) OR public.has_institution_role(institution_id, ARRAY['PRINCIPAL_DIRECTOR'::text, 'VICE_PRINCIPAL'::text, 'EXAM_CONTROLLER'::text, 'ACADEMIC_ADMIN'::text])));

-- 8. institution_payment_configs
CREATE TABLE IF NOT EXISTS public.institution_payment_configs (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  institution_id uuid NOT NULL,
  challan_prefix text NOT NULL DEFAULT 'CH'::text,
  beneficiary_name text NOT NULL DEFAULT ''::text,
  bank_name text NOT NULL DEFAULT ''::text,
  bank_branch text NOT NULL DEFAULT ''::text,
  account_number text NOT NULL DEFAULT ''::text,
  ifsc_code text NOT NULL DEFAULT ''::text,
  upi_vpa text NOT NULL DEFAULT ''::text,
  upi_payee_name text NOT NULL DEFAULT ''::text,
  enabled_channels text[] NOT NULL DEFAULT ARRAY['UPI_QR'::text, 'BANK_TRANSFER'::text, 'COUNTER_CASH_DD'::text],
  gateway_provider text NOT NULL DEFAULT 'NONE'::text,
  gateway_key_id text NOT NULL DEFAULT ''::text,
  gateway_payment_link text NOT NULL DEFAULT ''::text,
  auto_unlock_on_utr boolean NOT NULL DEFAULT true,
  hold_hall_ticket_on_dispute boolean NOT NULL DEFAULT true,
  ledger_codes_json jsonb NOT NULL DEFAULT '{"ODE": "EXAM-ODE-FEE", "OTHER": "EXAM-MISC-FEE", "ARREAR": "EXAM-ARREAR-FEE", "SUMMER": "EXAM-SUMMER-FEE", "REGULAR": "EXAM-REG-FEE", "PHOTOCOPY": "EXAM-PHOTOCOPY-FEE", "GRADE_CARD": "EXAM-GC-FEE", "REVALUATION": "EXAM-REVAL-FEE"}'::jsonb,
  instructions_note text NOT NULL DEFAULT 'Quote the exact Challan Number in UPI/NEFT remarks and submit the 12-digit UTR immediately to unlock your registration.'::text,
  updated_by uuid,
  created_at timestamp with time zone NOT NULL DEFAULT now(),
  updated_at timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT institution_payment_configs_pkey PRIMARY KEY (id),
  CONSTRAINT institution_payment_configs_institution_id_key UNIQUE (institution_id),
  CONSTRAINT institution_payment_configs_gateway_provider_check CHECK ((gateway_provider = ANY (ARRAY['NONE'::text, 'RAZORPAY'::text, 'EASEBUZZ'::text, 'BILLDESK'::text, 'CASHFREE'::text, 'SBI_EPAY'::text]))),
  CONSTRAINT institution_payment_configs_institution_id_fkey FOREIGN KEY (institution_id) REFERENCES public.institutions(id) ON DELETE CASCADE,
  CONSTRAINT institution_payment_configs_updated_by_fkey FOREIGN KEY (updated_by) REFERENCES auth.users(id)
);
ALTER TABLE public.institution_payment_configs ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS inst_pay_cfg_select ON public.institution_payment_configs;
CREATE POLICY inst_pay_cfg_select ON public.institution_payment_configs FOR SELECT TO authenticated
  USING ((public.is_platform_staff() OR public.is_institution_member(institution_id)));
DROP POLICY IF EXISTS inst_pay_cfg_write ON public.institution_payment_configs;
CREATE POLICY inst_pay_cfg_write ON public.institution_payment_configs FOR ALL TO authenticated
  USING ((public.is_platform_admin() OR public.is_institution_admin(institution_id) OR public.has_institution_role(institution_id, ARRAY['PRINCIPAL_DIRECTOR'::text, 'VICE_PRINCIPAL'::text, 'EXAM_CONTROLLER'::text, 'FINANCE_CONTROLLER'::text])))
  WITH CHECK ((public.is_platform_admin() OR public.is_institution_admin(institution_id) OR public.has_institution_role(institution_id, ARRAY['PRINCIPAL_DIRECTOR'::text, 'VICE_PRINCIPAL'::text, 'EXAM_CONTROLLER'::text, 'FINANCE_CONTROLLER'::text])));

-- 9. lab_facilities
CREATE TABLE IF NOT EXISTS public.lab_facilities (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  institution_id uuid NOT NULL,
  academic_unit_id uuid,
  lab_code text NOT NULL,
  lab_name text NOT NULL,
  lab_type text NOT NULL DEFAULT 'COMPUTER'::text,
  block_name text,
  floor_label text,
  room_number text,
  total_stations integer NOT NULL DEFAULT 30,
  working_stations integer NOT NULL DEFAULT 30,
  exam_usable_capacity integer NOT NULL DEFAULT 25,
  software_equipment_tags text,
  incharge_staff_id uuid,
  is_active boolean NOT NULL DEFAULT true,
  remarks text,
  created_by uuid,
  updated_by uuid,
  created_at timestamp with time zone NOT NULL DEFAULT now(),
  updated_at timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT lab_facilities_pkey PRIMARY KEY (id),
  CONSTRAINT uq_lab_facilities_code UNIQUE (institution_id, lab_code),
  CONSTRAINT lab_facilities_exam_usable_capacity_check CHECK ((exam_usable_capacity > 0)),
  CONSTRAINT lab_facilities_lab_type_check CHECK ((lab_type = ANY (ARRAY['COMPUTER'::text, 'ELECTRONICS'::text, 'CAD'::text, 'WORKSHOP'::text, 'PHYSICS'::text, 'CHEMISTRY'::text, 'CIVIL'::text, 'OTHER'::text]))),
  CONSTRAINT lab_facilities_total_stations_check CHECK ((total_stations > 0)),
  CONSTRAINT lab_facilities_working_stations_check CHECK ((working_stations >= 0)),
  CONSTRAINT lab_facilities_academic_unit_id_fkey FOREIGN KEY (academic_unit_id) REFERENCES public.academic_units(id) ON DELETE SET NULL,
  CONSTRAINT lab_facilities_created_by_fkey FOREIGN KEY (created_by) REFERENCES auth.users(id),
  CONSTRAINT lab_facilities_incharge_staff_id_fkey FOREIGN KEY (incharge_staff_id) REFERENCES public.staff_profiles(id) ON DELETE SET NULL,
  CONSTRAINT lab_facilities_institution_id_fkey FOREIGN KEY (institution_id) REFERENCES public.institutions(id) ON DELETE CASCADE,
  CONSTRAINT lab_facilities_updated_by_fkey FOREIGN KEY (updated_by) REFERENCES auth.users(id)
);
CREATE INDEX IF NOT EXISTS idx_lab_facilities_inst_active ON public.lab_facilities USING btree (institution_id, is_active, lab_code);
ALTER TABLE public.lab_facilities ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS lab_facilities_select ON public.lab_facilities;
CREATE POLICY lab_facilities_select ON public.lab_facilities FOR SELECT TO authenticated
  USING ((public.is_platform_staff() OR public.is_institution_member(institution_id)));
DROP POLICY IF EXISTS lab_facilities_write ON public.lab_facilities;
CREATE POLICY lab_facilities_write ON public.lab_facilities FOR ALL TO authenticated
  USING ((public.is_platform_admin() OR public.is_institution_admin(institution_id) OR public.is_lead_team(institution_id) OR public.has_institution_role(institution_id, ARRAY['EXAM_STAFF'::text, 'DEPT_COORDINATOR'::text, 'ACADEMIC_ADMIN'::text])))
  WITH CHECK ((public.is_platform_admin() OR public.is_institution_admin(institution_id) OR public.is_lead_team(institution_id) OR public.has_institution_role(institution_id, ARRAY['EXAM_STAFF'::text, 'DEPT_COORDINATOR'::text, 'ACADEMIC_ADMIN'::text])));

-- 10. lab_exam_batches
CREATE TABLE IF NOT EXISTS public.lab_exam_batches (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  institution_id uuid NOT NULL,
  exam_cycle_id uuid NOT NULL,
  course_id uuid NOT NULL,
  course_code text NOT NULL,
  lab_facility_id uuid NOT NULL,
  batch_code text NOT NULL,
  batch_number integer NOT NULL DEFAULT 1,
  exam_date date NOT NULL,
  session_code text NOT NULL DEFAULT 'FN'::text,
  start_time time without time zone NOT NULL DEFAULT '09:00:00'::time without time zone,
  end_time time without time zone NOT NULL DEFAULT '12:00:00'::time without time zone,
  internal_examiner_id uuid,
  internal_examiner_name text,
  external_examiner_name text,
  external_examiner_college text,
  external_examiner_mobile text,
  lab_attender_name text,
  max_batch_size integer NOT NULL DEFAULT 25,
  student_count integer NOT NULL DEFAULT 0,
  status text NOT NULL DEFAULT 'DRAFT'::text,
  remarks text,
  created_by uuid,
  updated_by uuid,
  created_at timestamp with time zone NOT NULL DEFAULT now(),
  updated_at timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT lab_exam_batches_pkey PRIMARY KEY (id),
  CONSTRAINT uq_lab_exam_batch_code UNIQUE (institution_id, exam_cycle_id, course_id, batch_code),
  CONSTRAINT lab_exam_batches_max_batch_size_check CHECK ((max_batch_size > 0)),
  CONSTRAINT lab_exam_batches_session_code_check CHECK ((session_code = ANY (ARRAY['FN'::text, 'AN'::text, 'CUSTOM'::text]))),
  CONSTRAINT lab_exam_batches_status_check CHECK ((status = ANY (ARRAY['DRAFT'::text, 'PUBLISHED'::text, 'MARKS_ENTERED'::text, 'LOCKED'::text]))),
  CONSTRAINT lab_exam_batches_course_id_fkey FOREIGN KEY (course_id) REFERENCES public.course_catalog(id) ON DELETE RESTRICT,
  CONSTRAINT lab_exam_batches_created_by_fkey FOREIGN KEY (created_by) REFERENCES auth.users(id),
  CONSTRAINT lab_exam_batches_exam_cycle_id_fkey FOREIGN KEY (exam_cycle_id) REFERENCES public.exam_cycles(id) ON DELETE CASCADE,
  CONSTRAINT lab_exam_batches_institution_id_fkey FOREIGN KEY (institution_id) REFERENCES public.institutions(id) ON DELETE CASCADE,
  CONSTRAINT lab_exam_batches_internal_examiner_id_fkey FOREIGN KEY (internal_examiner_id) REFERENCES public.staff_profiles(id) ON DELETE SET NULL,
  CONSTRAINT lab_exam_batches_lab_facility_id_fkey FOREIGN KEY (lab_facility_id) REFERENCES public.lab_facilities(id) ON DELETE RESTRICT,
  CONSTRAINT lab_exam_batches_updated_by_fkey FOREIGN KEY (updated_by) REFERENCES auth.users(id)
);
CREATE INDEX IF NOT EXISTS idx_lab_exam_batches_cycle_course ON public.lab_exam_batches USING btree (institution_id, exam_cycle_id, course_id, exam_date, session_code);
ALTER TABLE public.lab_exam_batches ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS lab_exam_batches_select ON public.lab_exam_batches;
CREATE POLICY lab_exam_batches_select ON public.lab_exam_batches FOR SELECT TO authenticated
  USING ((public.is_platform_staff() OR public.is_institution_member(institution_id)));
DROP POLICY IF EXISTS lab_exam_batches_write ON public.lab_exam_batches;
CREATE POLICY lab_exam_batches_write ON public.lab_exam_batches FOR ALL TO authenticated
  USING ((public.is_platform_admin() OR public.is_institution_admin(institution_id) OR public.is_lead_team(institution_id) OR public.has_institution_role(institution_id, ARRAY['EXAM_STAFF'::text, 'DEPT_COORDINATOR'::text, 'ACADEMIC_ADMIN'::text])))
  WITH CHECK ((public.is_platform_admin() OR public.is_institution_admin(institution_id) OR public.is_lead_team(institution_id) OR public.has_institution_role(institution_id, ARRAY['EXAM_STAFF'::text, 'DEPT_COORDINATOR'::text, 'ACADEMIC_ADMIN'::text])));

-- 11. lab_exam_batch_students
CREATE TABLE IF NOT EXISTS public.lab_exam_batch_students (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  institution_id uuid NOT NULL,
  exam_cycle_id uuid NOT NULL,
  batch_id uuid NOT NULL,
  student_id uuid NOT NULL,
  registration_id uuid,
  registration_course_id uuid,
  usn text NOT NULL,
  student_name text NOT NULL,
  program_code text NOT NULL DEFAULT 'GEN'::text,
  section_name text,
  registration_category text NOT NULL DEFAULT 'REGULAR'::text,
  station_number integer NOT NULL DEFAULT 1,
  attendance_status text NOT NULL DEFAULT 'PRESENT'::text,
  writeup_marks numeric(5,2),
  execution_marks numeric(5,2),
  viva_marks numeric(5,2),
  total_see_marks numeric(5,2),
  remarks text,
  updated_by uuid,
  created_at timestamp with time zone NOT NULL DEFAULT now(),
  updated_at timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT lab_exam_batch_students_pkey PRIMARY KEY (id),
  CONSTRAINT uq_lab_batch_student UNIQUE (batch_id, student_id),
  CONSTRAINT lab_exam_batch_students_attendance_status_check CHECK ((attendance_status = ANY (ARRAY['PRESENT'::text, 'ABSENT'::text, 'MALPRACTICE'::text]))),
  CONSTRAINT lab_exam_batch_students_batch_id_fkey FOREIGN KEY (batch_id) REFERENCES public.lab_exam_batches(id) ON DELETE CASCADE,
  CONSTRAINT lab_exam_batch_students_exam_cycle_id_fkey FOREIGN KEY (exam_cycle_id) REFERENCES public.exam_cycles(id) ON DELETE CASCADE,
  CONSTRAINT lab_exam_batch_students_institution_id_fkey FOREIGN KEY (institution_id) REFERENCES public.institutions(id) ON DELETE CASCADE,
  CONSTRAINT lab_exam_batch_students_registration_course_id_fkey FOREIGN KEY (registration_course_id) REFERENCES public.exam_registration_courses(id) ON DELETE SET NULL,
  CONSTRAINT lab_exam_batch_students_registration_id_fkey FOREIGN KEY (registration_id) REFERENCES public.exam_registrations(id) ON DELETE SET NULL,
  CONSTRAINT lab_exam_batch_students_student_id_fkey FOREIGN KEY (student_id) REFERENCES public.students(id) ON DELETE CASCADE,
  CONSTRAINT lab_exam_batch_students_updated_by_fkey FOREIGN KEY (updated_by) REFERENCES auth.users(id)
);
CREATE INDEX IF NOT EXISTS idx_lab_batch_students_student_cycle ON public.lab_exam_batch_students USING btree (institution_id, exam_cycle_id, student_id);
ALTER TABLE public.lab_exam_batch_students ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS lab_exam_batch_students_select ON public.lab_exam_batch_students;
CREATE POLICY lab_exam_batch_students_select ON public.lab_exam_batch_students FOR SELECT TO authenticated
  USING ((public.is_platform_staff() OR public.is_institution_member(institution_id)));
DROP POLICY IF EXISTS lab_exam_batch_students_write ON public.lab_exam_batch_students;
CREATE POLICY lab_exam_batch_students_write ON public.lab_exam_batch_students FOR ALL TO authenticated
  USING ((public.is_platform_admin() OR public.is_institution_admin(institution_id) OR public.is_lead_team(institution_id) OR public.has_institution_role(institution_id, ARRAY['EXAM_STAFF'::text, 'DEPT_COORDINATOR'::text, 'ACADEMIC_ADMIN'::text])))
  WITH CHECK ((public.is_platform_admin() OR public.is_institution_admin(institution_id) OR public.is_lead_team(institution_id) OR public.has_institution_role(institution_id, ARRAY['EXAM_STAFF'::text, 'DEPT_COORDINATOR'::text, 'ACADEMIC_ADMIN'::text])));

-- 12. operational_store_items
CREATE TABLE IF NOT EXISTS public.operational_store_items (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  institution_id uuid NOT NULL,
  item_code text NOT NULL,
  item_name text NOT NULL,
  category text NOT NULL DEFAULT 'ACADEMIC_STATIONERY'::text,
  unit_label text NOT NULL DEFAULT 'Nos'::text,
  unit_cost numeric(10,2) NOT NULL DEFAULT 0,
  stock_quantity integer NOT NULL DEFAULT 0,
  reorder_level integer NOT NULL DEFAULT 50,
  ledger_code text NOT NULL DEFAULT 'OPEX-STATIONERY'::text,
  is_active boolean NOT NULL DEFAULT true,
  created_by uuid,
  updated_by uuid,
  created_at timestamp with time zone NOT NULL DEFAULT now(),
  updated_at timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT operational_store_items_pkey PRIMARY KEY (id),
  CONSTRAINT uq_store_item_code UNIQUE (institution_id, item_code),
  CONSTRAINT operational_store_items_category_check CHECK ((category = ANY (ARRAY['EXAM_STORES'::text, 'ACADEMIC_STATIONERY'::text, 'LAB_CONSUMABLES'::text, 'PRINTING_FORMS'::text]))),
  CONSTRAINT operational_store_items_reorder_level_check CHECK ((reorder_level >= 0)),
  CONSTRAINT operational_store_items_stock_quantity_check CHECK ((stock_quantity >= 0)),
  CONSTRAINT operational_store_items_unit_cost_check CHECK ((unit_cost >= (0)::numeric)),
  CONSTRAINT operational_store_items_created_by_fkey FOREIGN KEY (created_by) REFERENCES auth.users(id),
  CONSTRAINT operational_store_items_institution_id_fkey FOREIGN KEY (institution_id) REFERENCES public.institutions(id) ON DELETE CASCADE,
  CONSTRAINT operational_store_items_updated_by_fkey FOREIGN KEY (updated_by) REFERENCES auth.users(id)
);
ALTER TABLE public.operational_store_items ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS operational_store_items_select ON public.operational_store_items;
CREATE POLICY operational_store_items_select ON public.operational_store_items FOR SELECT TO authenticated
  USING ((public.is_platform_staff() OR public.is_institution_member(institution_id)));
DROP POLICY IF EXISTS operational_store_items_write ON public.operational_store_items;
CREATE POLICY operational_store_items_write ON public.operational_store_items FOR ALL TO authenticated
  USING ((public.is_platform_admin() OR public.is_institution_admin(institution_id) OR public.is_lead_team(institution_id) OR public.has_institution_role(institution_id, ARRAY['FINANCE_CLERK'::text, 'FINANCE_CONTROLLER'::text, 'EXAM_STAFF'::text, 'DEPT_COORDINATOR'::text, 'ACADEMIC_ADMIN'::text])))
  WITH CHECK ((public.is_platform_admin() OR public.is_institution_admin(institution_id) OR public.is_lead_team(institution_id) OR public.has_institution_role(institution_id, ARRAY['FINANCE_CLERK'::text, 'FINANCE_CONTROLLER'::text, 'EXAM_STAFF'::text, 'DEPT_COORDINATOR'::text, 'ACADEMIC_ADMIN'::text])));

-- 13. operational_indents
CREATE TABLE IF NOT EXISTS public.operational_indents (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  institution_id uuid NOT NULL,
  indent_number text NOT NULL,
  academic_year text NOT NULL DEFAULT '2026-27'::text,
  exam_cycle_id uuid,
  cycle_code text,
  academic_unit_id uuid,
  department_name text NOT NULL,
  requested_by uuid,
  requester_name text NOT NULL DEFAULT 'HOD / COE'::text,
  purpose text NOT NULL DEFAULT ''::text,
  status text NOT NULL DEFAULT 'SUBMITTED'::text,
  estimated_total numeric(12,2) NOT NULL DEFAULT 0,
  approved_by uuid,
  approved_at timestamp with time zone,
  issued_by uuid,
  issued_at timestamp with time zone,
  remarks text,
  created_at timestamp with time zone NOT NULL DEFAULT now(),
  updated_at timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT operational_indents_pkey PRIMARY KEY (id),
  CONSTRAINT uq_operational_indent_no UNIQUE (institution_id, indent_number),
  CONSTRAINT operational_indents_status_check CHECK ((status = ANY (ARRAY['SUBMITTED'::text, 'APPROVED'::text, 'ISSUED'::text, 'PROCUREMENT_REQUIRED'::text, 'REJECTED'::text]))),
  CONSTRAINT operational_indents_academic_unit_id_fkey FOREIGN KEY (academic_unit_id) REFERENCES public.academic_units(id) ON DELETE SET NULL,
  CONSTRAINT operational_indents_approved_by_fkey FOREIGN KEY (approved_by) REFERENCES auth.users(id),
  CONSTRAINT operational_indents_exam_cycle_id_fkey FOREIGN KEY (exam_cycle_id) REFERENCES public.exam_cycles(id) ON DELETE SET NULL,
  CONSTRAINT operational_indents_institution_id_fkey FOREIGN KEY (institution_id) REFERENCES public.institutions(id) ON DELETE CASCADE,
  CONSTRAINT operational_indents_issued_by_fkey FOREIGN KEY (issued_by) REFERENCES auth.users(id),
  CONSTRAINT operational_indents_requested_by_fkey FOREIGN KEY (requested_by) REFERENCES auth.users(id)
);
CREATE INDEX IF NOT EXISTS idx_operational_indents_inst ON public.operational_indents USING btree (institution_id, status, created_at DESC);
ALTER TABLE public.operational_indents ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS operational_indents_select ON public.operational_indents;
CREATE POLICY operational_indents_select ON public.operational_indents FOR SELECT TO authenticated
  USING ((public.is_platform_staff() OR public.is_institution_member(institution_id)));
DROP POLICY IF EXISTS operational_indents_write ON public.operational_indents;
CREATE POLICY operational_indents_write ON public.operational_indents FOR ALL TO authenticated
  USING ((public.is_platform_admin() OR public.is_institution_admin(institution_id) OR public.is_lead_team(institution_id) OR public.has_institution_role(institution_id, ARRAY['FINANCE_CLERK'::text, 'FINANCE_CONTROLLER'::text, 'EXAM_STAFF'::text, 'DEPT_COORDINATOR'::text, 'ACADEMIC_ADMIN'::text])))
  WITH CHECK ((public.is_platform_admin() OR public.is_institution_admin(institution_id) OR public.is_lead_team(institution_id) OR public.has_institution_role(institution_id, ARRAY['FINANCE_CLERK'::text, 'FINANCE_CONTROLLER'::text, 'EXAM_STAFF'::text, 'DEPT_COORDINATOR'::text, 'ACADEMIC_ADMIN'::text])));

-- 14. operational_indent_items
CREATE TABLE IF NOT EXISTS public.operational_indent_items (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  institution_id uuid NOT NULL,
  indent_id uuid NOT NULL,
  item_id uuid,
  item_code text NOT NULL,
  item_name text NOT NULL,
  category text NOT NULL DEFAULT 'ACADEMIC_STATIONERY'::text,
  ledger_code text NOT NULL DEFAULT 'OPEX-STATIONERY'::text,
  requested_qty integer NOT NULL,
  issued_qty integer NOT NULL DEFAULT 0,
  unit_cost numeric(10,2) NOT NULL DEFAULT 0,
  line_total numeric(12,2) NOT NULL DEFAULT 0,
  created_at timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT operational_indent_items_pkey PRIMARY KEY (id),
  CONSTRAINT operational_indent_items_issued_qty_check CHECK ((issued_qty >= 0)),
  CONSTRAINT operational_indent_items_requested_qty_check CHECK ((requested_qty > 0)),
  CONSTRAINT operational_indent_items_indent_id_fkey FOREIGN KEY (indent_id) REFERENCES public.operational_indents(id) ON DELETE CASCADE,
  CONSTRAINT operational_indent_items_institution_id_fkey FOREIGN KEY (institution_id) REFERENCES public.institutions(id) ON DELETE CASCADE,
  CONSTRAINT operational_indent_items_item_id_fkey FOREIGN KEY (item_id) REFERENCES public.operational_store_items(id) ON DELETE SET NULL
);
ALTER TABLE public.operational_indent_items ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS operational_indent_items_select ON public.operational_indent_items;
CREATE POLICY operational_indent_items_select ON public.operational_indent_items FOR SELECT TO authenticated
  USING ((public.is_platform_staff() OR public.is_institution_member(institution_id)));
DROP POLICY IF EXISTS operational_indent_items_write ON public.operational_indent_items;
CREATE POLICY operational_indent_items_write ON public.operational_indent_items FOR ALL TO authenticated
  USING ((public.is_platform_admin() OR public.is_institution_admin(institution_id) OR public.is_lead_team(institution_id) OR public.has_institution_role(institution_id, ARRAY['FINANCE_CLERK'::text, 'FINANCE_CONTROLLER'::text, 'EXAM_STAFF'::text, 'DEPT_COORDINATOR'::text, 'ACADEMIC_ADMIN'::text])))
  WITH CHECK ((public.is_platform_admin() OR public.is_institution_admin(institution_id) OR public.is_lead_team(institution_id) OR public.has_institution_role(institution_id, ARRAY['FINANCE_CLERK'::text, 'FINANCE_CONTROLLER'::text, 'EXAM_STAFF'::text, 'DEPT_COORDINATOR'::text, 'ACADEMIC_ADMIN'::text])));

-- 15. promotion_rules
CREATE TABLE IF NOT EXISTS public.promotion_rules (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  institution_id uuid NOT NULL,
  rule_name text NOT NULL,
  program_level text NOT NULL DEFAULT 'UG'::text,
  scheme_batch integer,
  from_sem integer NOT NULL,
  to_sem integer NOT NULL,
  is_automatic boolean NOT NULL DEFAULT false,
  max_active_backlogs integer,
  max_failed_credits numeric(6,2),
  min_credits_earned numeric(6,2),
  min_credits_percent numeric(5,2),
  require_clear_upto_sem integer,
  allow_executive_override boolean NOT NULL DEFAULT true,
  is_active boolean NOT NULL DEFAULT true,
  remarks text,
  created_by uuid,
  updated_by uuid,
  created_at timestamp with time zone NOT NULL DEFAULT now(),
  updated_at timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT promotion_rules_pkey PRIMARY KEY (id),
  CONSTRAINT promotion_rules_from_sem_check CHECK (((from_sem >= 1) AND (from_sem <= 8))),
  CONSTRAINT promotion_rules_program_level_check CHECK ((program_level = ANY (ARRAY['ALL'::text, 'UG'::text, 'PG'::text, 'DIPLOMA'::text, 'INTEGRATED'::text, 'DOCTORAL'::text]))),
  CONSTRAINT promotion_rules_to_sem_check CHECK (((to_sem >= 2) AND (to_sem <= 9))),
  CONSTRAINT promotion_rules_created_by_fkey FOREIGN KEY (created_by) REFERENCES auth.users(id),
  CONSTRAINT promotion_rules_institution_id_fkey FOREIGN KEY (institution_id) REFERENCES public.institutions(id) ON DELETE CASCADE,
  CONSTRAINT promotion_rules_updated_by_fkey FOREIGN KEY (updated_by) REFERENCES auth.users(id)
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_promotion_rules_scope ON public.promotion_rules USING btree (institution_id, program_level, COALESCE(scheme_batch, '-1'::integer), from_sem, to_sem) WHERE (is_active = true);
ALTER TABLE public.promotion_rules ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS promotion_rules_select ON public.promotion_rules;
CREATE POLICY promotion_rules_select ON public.promotion_rules FOR SELECT TO authenticated
  USING ((public.is_platform_staff() OR public.is_institution_member(institution_id)));
DROP POLICY IF EXISTS promotion_rules_write ON public.promotion_rules;
CREATE POLICY promotion_rules_write ON public.promotion_rules FOR ALL TO authenticated
  USING ((public.is_platform_admin() OR public.is_institution_admin(institution_id) OR public.has_institution_role(institution_id, ARRAY['EXAM_CONTROLLER'::text, 'PRINCIPAL_DIRECTOR'::text])))
  WITH CHECK ((public.is_platform_admin() OR public.is_institution_admin(institution_id) OR public.has_institution_role(institution_id, ARRAY['EXAM_CONTROLLER'::text, 'PRINCIPAL_DIRECTOR'::text])));

-- 16. student_fee_structures
CREATE TABLE IF NOT EXISTS public.student_fee_structures (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  institution_id uuid NOT NULL,
  academic_year text NOT NULL DEFAULT '2026-27'::text,
  program_id uuid,
  program_level text NOT NULL DEFAULT 'UG'::text,
  admission_route text NOT NULL,
  study_year integer NOT NULL DEFAULT 1,
  template_name text NOT NULL,
  fee_heads_json jsonb NOT NULL DEFAULT '[]'::jsonb,
  total_amount numeric(12,2) NOT NULL DEFAULT 0,
  is_active boolean NOT NULL DEFAULT true,
  created_by uuid,
  updated_by uuid,
  created_at timestamp with time zone NOT NULL DEFAULT now(),
  updated_at timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT student_fee_structures_pkey PRIMARY KEY (id),
  CONSTRAINT student_fee_structures_admission_route_check CHECK ((admission_route = ANY (ARRAY['KCET'::text, 'COMEDK'::text, 'MANAGEMENT'::text, 'SNQ'::text, 'PGCET'::text, 'LATERAL'::text, 'NRI'::text, 'REPEATER'::text, 'DETAINED_READMISSION'::text]))),
  CONSTRAINT student_fee_structures_program_level_check CHECK ((program_level = ANY (ARRAY['UG'::text, 'PG'::text, 'DIPLOMA'::text, 'ALL'::text]))),
  CONSTRAINT student_fee_structures_study_year_check CHECK (((study_year >= 1) AND (study_year <= 6))),
  CONSTRAINT student_fee_structures_total_amount_check CHECK ((total_amount >= (0)::numeric)),
  CONSTRAINT student_fee_structures_created_by_fkey FOREIGN KEY (created_by) REFERENCES auth.users(id),
  CONSTRAINT student_fee_structures_institution_id_fkey FOREIGN KEY (institution_id) REFERENCES public.institutions(id) ON DELETE CASCADE,
  CONSTRAINT student_fee_structures_program_id_fkey FOREIGN KEY (program_id) REFERENCES public.programs(id) ON DELETE CASCADE,
  CONSTRAINT student_fee_structures_updated_by_fkey FOREIGN KEY (updated_by) REFERENCES auth.users(id)
);
CREATE INDEX IF NOT EXISTS idx_student_fee_structures_inst ON public.student_fee_structures USING btree (institution_id, academic_year, admission_route);
ALTER TABLE public.student_fee_structures ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS student_fee_structures_select ON public.student_fee_structures;
CREATE POLICY student_fee_structures_select ON public.student_fee_structures FOR SELECT TO authenticated
  USING ((public.is_platform_staff() OR public.is_institution_member(institution_id)));
DROP POLICY IF EXISTS student_fee_structures_write ON public.student_fee_structures;
CREATE POLICY student_fee_structures_write ON public.student_fee_structures FOR ALL TO authenticated
  USING ((public.is_platform_admin() OR public.is_institution_admin(institution_id) OR public.has_institution_role(institution_id, ARRAY['PRINCIPAL_DIRECTOR'::text, 'VICE_PRINCIPAL'::text, 'EXAM_CONTROLLER'::text, 'FINANCE_CONTROLLER'::text])))
  WITH CHECK ((public.is_platform_admin() OR public.is_institution_admin(institution_id) OR public.has_institution_role(institution_id, ARRAY['PRINCIPAL_DIRECTOR'::text, 'VICE_PRINCIPAL'::text, 'EXAM_CONTROLLER'::text, 'FINANCE_CONTROLLER'::text])));

-- 17. student_fee_allocations
CREATE TABLE IF NOT EXISTS public.student_fee_allocations (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  institution_id uuid NOT NULL,
  academic_year text NOT NULL DEFAULT '2026-27'::text,
  student_id uuid NOT NULL,
  usn text NOT NULL,
  student_name text NOT NULL,
  program_code text NOT NULL DEFAULT 'GEN'::text,
  fee_structure_id uuid,
  admission_route text NOT NULL DEFAULT 'KCET'::text,
  study_year integer NOT NULL DEFAULT 1,
  gross_amount numeric(12,2) NOT NULL DEFAULT 0,
  concession_amount numeric(12,2) NOT NULL DEFAULT 0,
  concession_reason text,
  net_payable numeric(12,2) GENERATED ALWAYS AS (GREATEST((0)::numeric, (gross_amount - concession_amount))) STORED,
  amount_paid numeric(12,2) NOT NULL DEFAULT 0,
  balance_due numeric(12,2) GENERATED ALWAYS AS (GREATEST((0)::numeric, (GREATEST((0)::numeric, (gross_amount - concession_amount)) - amount_paid))) STORED,
  last_payment_ref text,
  last_payment_mode text,
  last_paid_at timestamp with time zone,
  fee_heads_snapshot_json jsonb NOT NULL DEFAULT '[]'::jsonb,
  status text NOT NULL DEFAULT 'ASSIGNED'::text,
  remarks text,
  created_by uuid,
  updated_by uuid,
  created_at timestamp with time zone NOT NULL DEFAULT now(),
  updated_at timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT student_fee_allocations_pkey PRIMARY KEY (id),
  CONSTRAINT uq_student_fee_alloc_ay UNIQUE (institution_id, academic_year, student_id),
  CONSTRAINT student_fee_allocations_amount_paid_check CHECK ((amount_paid >= (0)::numeric)),
  CONSTRAINT student_fee_allocations_concession_amount_check CHECK ((concession_amount >= (0)::numeric)),
  CONSTRAINT student_fee_allocations_gross_amount_check CHECK ((gross_amount >= (0)::numeric)),
  CONSTRAINT student_fee_allocations_status_check CHECK ((status = ANY (ARRAY['ASSIGNED'::text, 'PARTIAL'::text, 'PAID'::text, 'HOLD'::text]))),
  CONSTRAINT student_fee_allocations_created_by_fkey FOREIGN KEY (created_by) REFERENCES auth.users(id),
  CONSTRAINT student_fee_allocations_fee_structure_id_fkey FOREIGN KEY (fee_structure_id) REFERENCES public.student_fee_structures(id) ON DELETE SET NULL,
  CONSTRAINT student_fee_allocations_institution_id_fkey FOREIGN KEY (institution_id) REFERENCES public.institutions(id) ON DELETE CASCADE,
  CONSTRAINT student_fee_allocations_student_id_fkey FOREIGN KEY (student_id) REFERENCES public.students(id) ON DELETE CASCADE,
  CONSTRAINT student_fee_allocations_updated_by_fkey FOREIGN KEY (updated_by) REFERENCES auth.users(id)
);
CREATE INDEX IF NOT EXISTS idx_student_fee_allocations_inst ON public.student_fee_allocations USING btree (institution_id, academic_year, status);
ALTER TABLE public.student_fee_allocations ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS student_fee_allocations_select ON public.student_fee_allocations;
CREATE POLICY student_fee_allocations_select ON public.student_fee_allocations FOR SELECT TO authenticated
  USING ((public.is_platform_staff() OR public.is_institution_member(institution_id)));
DROP POLICY IF EXISTS student_fee_allocations_write ON public.student_fee_allocations;
CREATE POLICY student_fee_allocations_write ON public.student_fee_allocations FOR ALL TO authenticated
  USING ((public.is_platform_admin() OR public.is_institution_admin(institution_id) OR public.is_lead_team(institution_id) OR public.has_institution_role(institution_id, ARRAY['FINANCE_CLERK'::text, 'FINANCE_CONTROLLER'::text, 'EXAM_STAFF'::text, 'DEPT_COORDINATOR'::text, 'ACADEMIC_ADMIN'::text])))
  WITH CHECK ((public.is_platform_admin() OR public.is_institution_admin(institution_id) OR public.is_lead_team(institution_id) OR public.has_institution_role(institution_id, ARRAY['FINANCE_CLERK'::text, 'FINANCE_CONTROLLER'::text, 'EXAM_STAFF'::text, 'DEPT_COORDINATOR'::text, 'ACADEMIC_ADMIN'::text])));

-- 18. student_promotion_logs
CREATE TABLE IF NOT EXISTS public.student_promotion_logs (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  institution_id uuid NOT NULL,
  academic_year text NOT NULL,
  program_id uuid NOT NULL,
  from_period_id uuid NOT NULL,
  to_period_id uuid NOT NULL,
  student_id uuid NOT NULL,
  usn text NOT NULL,
  action text NOT NULL,
  active_backlogs integer NOT NULL DEFAULT 0,
  credits_earned numeric(6,2) NOT NULL DEFAULT 0,
  reason text,
  promoted_by uuid,
  promoted_by_label text,
  created_at timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT student_promotion_logs_pkey PRIMARY KEY (id),
  CONSTRAINT student_promotion_logs_action_check CHECK ((action = ANY (ARRAY['PROMOTED'::text, 'OVERRIDE_PROMOTED'::text, 'DETAINED'::text]))),
  CONSTRAINT student_promotion_logs_from_period_id_fkey FOREIGN KEY (from_period_id) REFERENCES public.academic_periods(id) ON DELETE RESTRICT,
  CONSTRAINT student_promotion_logs_institution_id_fkey FOREIGN KEY (institution_id) REFERENCES public.institutions(id) ON DELETE CASCADE,
  CONSTRAINT student_promotion_logs_program_id_fkey FOREIGN KEY (program_id) REFERENCES public.programs(id) ON DELETE RESTRICT,
  CONSTRAINT student_promotion_logs_promoted_by_fkey FOREIGN KEY (promoted_by) REFERENCES auth.users(id),
  CONSTRAINT student_promotion_logs_student_id_fkey FOREIGN KEY (student_id) REFERENCES public.students(id) ON DELETE CASCADE,
  CONSTRAINT student_promotion_logs_to_period_id_fkey FOREIGN KEY (to_period_id) REFERENCES public.academic_periods(id) ON DELETE RESTRICT
);
CREATE INDEX IF NOT EXISTS idx_student_promotion_logs_inst ON public.student_promotion_logs USING btree (institution_id, created_at DESC);
ALTER TABLE public.student_promotion_logs ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS student_promotion_logs_select ON public.student_promotion_logs;
CREATE POLICY student_promotion_logs_select ON public.student_promotion_logs FOR SELECT TO authenticated
  USING ((public.is_platform_staff() OR public.is_institution_member(institution_id)));
DROP POLICY IF EXISTS student_promotion_logs_write ON public.student_promotion_logs;
CREATE POLICY student_promotion_logs_write ON public.student_promotion_logs FOR ALL TO authenticated
  USING ((public.is_platform_admin() OR public.is_institution_admin(institution_id) OR public.has_institution_role(institution_id, ARRAY['EXAM_CONTROLLER'::text, 'PRINCIPAL_DIRECTOR'::text, 'ACADEMIC_ADMIN'::text])))
  WITH CHECK ((public.is_platform_admin() OR public.is_institution_admin(institution_id) OR public.has_institution_role(institution_id, ARRAY['EXAM_CONTROLLER'::text, 'PRINCIPAL_DIRECTOR'::text, 'ACADEMIC_ADMIN'::text])));

-- 19. student_status_logs
CREATE TABLE IF NOT EXISTS public.student_status_logs (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  institution_id uuid NOT NULL,
  student_id uuid NOT NULL,
  usn text NOT NULL,
  old_status text,
  new_status text NOT NULL,
  reason text,
  changed_by uuid,
  changed_by_label text,
  created_at timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT student_status_logs_pkey PRIMARY KEY (id),
  CONSTRAINT student_status_logs_changed_by_fkey FOREIGN KEY (changed_by) REFERENCES auth.users(id),
  CONSTRAINT student_status_logs_institution_id_fkey FOREIGN KEY (institution_id) REFERENCES public.institutions(id) ON DELETE CASCADE,
  CONSTRAINT student_status_logs_student_id_fkey FOREIGN KEY (student_id) REFERENCES public.students(id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_student_status_logs_inst ON public.student_status_logs USING btree (institution_id, created_at DESC);
ALTER TABLE public.student_status_logs ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS student_status_logs_select ON public.student_status_logs;
CREATE POLICY student_status_logs_select ON public.student_status_logs FOR SELECT TO authenticated
  USING ((public.is_platform_staff() OR public.is_institution_member(institution_id)));
DROP POLICY IF EXISTS student_status_logs_write ON public.student_status_logs;
CREATE POLICY student_status_logs_write ON public.student_status_logs FOR ALL TO authenticated
  USING ((public.is_platform_admin() OR public.is_institution_admin(institution_id) OR public.is_lead_team(institution_id) OR public.has_institution_role(institution_id, ARRAY['EXAM_STAFF'::text, 'ACADEMIC_ADMIN'::text, 'DEPT_COORDINATOR'::text])))
  WITH CHECK ((public.is_platform_admin() OR public.is_institution_admin(institution_id) OR public.is_lead_team(institution_id) OR public.has_institution_role(institution_id, ARRAY['EXAM_STAFF'::text, 'ACADEMIC_ADMIN'::text, 'DEPT_COORDINATOR'::text])));

-- 20. attendance_sessions
CREATE TABLE IF NOT EXISTS public.attendance_sessions (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  institution_id uuid NOT NULL,
  allocation_id uuid NOT NULL,
  academic_year text NOT NULL,
  term text NOT NULL,
  program_id uuid NOT NULL,
  course_id uuid NOT NULL,
  course_code text NOT NULL,
  semester_number integer NOT NULL,
  section_name text NOT NULL,
  staff_profile_id uuid NOT NULL,
  lesson_plan_id uuid,
  session_date date NOT NULL DEFAULT CURRENT_DATE,
  period_label text NOT NULL DEFAULT 'Hour 1'::text,
  hours_count numeric(4,1) NOT NULL DEFAULT 1.0,
  session_type text NOT NULL DEFAULT 'THEORY'::text,
  topic_covered text,
  total_students integer NOT NULL DEFAULT 0,
  present_count integer NOT NULL DEFAULT 0,
  absent_count integer NOT NULL DEFAULT 0,
  created_by uuid,
  updated_by uuid,
  created_at timestamp with time zone NOT NULL DEFAULT now(),
  updated_at timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT attendance_sessions_pkey PRIMARY KEY (id),
  CONSTRAINT attendance_sessions_hours_count_check CHECK (((hours_count > (0)::numeric) AND (hours_count <= (8)::numeric))),
  CONSTRAINT attendance_sessions_session_type_check CHECK ((session_type = ANY (ARRAY['THEORY'::text, 'LAB'::text, 'TUTORIAL'::text, 'EXTRA'::text]))),
  CONSTRAINT attendance_sessions_term_check CHECK ((term = ANY (ARRAY['ODD'::text, 'EVEN'::text, 'SUMMER'::text]))),
  CONSTRAINT attendance_sessions_allocation_id_fkey FOREIGN KEY (allocation_id) REFERENCES public.course_section_allocations(id) ON DELETE CASCADE,
  CONSTRAINT attendance_sessions_course_id_fkey FOREIGN KEY (course_id) REFERENCES public.course_catalog(id) ON DELETE CASCADE,
  CONSTRAINT attendance_sessions_created_by_fkey FOREIGN KEY (created_by) REFERENCES auth.users(id),
  CONSTRAINT attendance_sessions_institution_id_fkey FOREIGN KEY (institution_id) REFERENCES public.institutions(id) ON DELETE CASCADE,
  CONSTRAINT attendance_sessions_lesson_plan_id_fkey FOREIGN KEY (lesson_plan_id) REFERENCES public.course_lesson_plans(id) ON DELETE SET NULL,
  CONSTRAINT attendance_sessions_program_id_fkey FOREIGN KEY (program_id) REFERENCES public.programs(id) ON DELETE CASCADE,
  CONSTRAINT attendance_sessions_staff_profile_id_fkey FOREIGN KEY (staff_profile_id) REFERENCES public.staff_profiles(id) ON DELETE RESTRICT,
  CONSTRAINT attendance_sessions_updated_by_fkey FOREIGN KEY (updated_by) REFERENCES auth.users(id)
);
CREATE INDEX IF NOT EXISTS idx_attendance_sessions_alloc_date ON public.attendance_sessions USING btree (institution_id, allocation_id, session_date DESC);
CREATE INDEX IF NOT EXISTS idx_attendance_sessions_course ON public.attendance_sessions USING btree (institution_id, academic_year, term, course_id);
ALTER TABLE public.attendance_sessions ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS attendance_sessions_select ON public.attendance_sessions;
CREATE POLICY attendance_sessions_select ON public.attendance_sessions FOR SELECT TO authenticated
  USING ((public.is_platform_staff() OR public.is_institution_member(institution_id)));
DROP POLICY IF EXISTS attendance_sessions_write ON public.attendance_sessions;
CREATE POLICY attendance_sessions_write ON public.attendance_sessions FOR ALL TO authenticated
  USING ((public.is_platform_admin() OR public.is_lead_team(institution_id) OR public.has_institution_role(institution_id, ARRAY['FACULTY'::text, 'DEPT_COORDINATOR'::text, 'EXAM_STAFF'::text])))
  WITH CHECK ((public.is_platform_admin() OR public.is_lead_team(institution_id) OR public.has_institution_role(institution_id, ARRAY['FACULTY'::text, 'DEPT_COORDINATOR'::text, 'EXAM_STAFF'::text])));

-- 21. attendance_records
CREATE TABLE IF NOT EXISTS public.attendance_records (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  institution_id uuid NOT NULL,
  session_id uuid NOT NULL,
  student_id uuid NOT NULL,
  usn text NOT NULL,
  status text NOT NULL DEFAULT 'PRESENT'::text,
  remarks text,
  created_at timestamp with time zone NOT NULL DEFAULT now(),
  updated_at timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT attendance_records_pkey PRIMARY KEY (id),
  CONSTRAINT uq_attendance_session_student UNIQUE (session_id, student_id),
  CONSTRAINT attendance_records_status_check CHECK ((status = ANY (ARRAY['PRESENT'::text, 'ABSENT'::text, 'CONDONED'::text, 'MEDICAL_DUTY'::text]))),
  CONSTRAINT attendance_records_institution_id_fkey FOREIGN KEY (institution_id) REFERENCES public.institutions(id) ON DELETE CASCADE,
  CONSTRAINT attendance_records_session_id_fkey FOREIGN KEY (session_id) REFERENCES public.attendance_sessions(id) ON DELETE CASCADE,
  CONSTRAINT attendance_records_student_id_fkey FOREIGN KEY (student_id) REFERENCES public.students(id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_attendance_records_student ON public.attendance_records USING btree (institution_id, student_id, session_id);
ALTER TABLE public.attendance_records ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS attendance_records_select ON public.attendance_records;
CREATE POLICY attendance_records_select ON public.attendance_records FOR SELECT TO authenticated
  USING ((public.is_platform_staff() OR public.is_institution_member(institution_id)));
DROP POLICY IF EXISTS attendance_records_write ON public.attendance_records;
CREATE POLICY attendance_records_write ON public.attendance_records FOR ALL TO authenticated
  USING ((public.is_platform_admin() OR public.is_lead_team(institution_id) OR public.has_institution_role(institution_id, ARRAY['FACULTY'::text, 'DEPT_COORDINATOR'::text, 'EXAM_STAFF'::text])))
  WITH CHECK ((public.is_platform_admin() OR public.is_lead_team(institution_id) OR public.has_institution_role(institution_id, ARRAY['FACULTY'::text, 'DEPT_COORDINATOR'::text, 'EXAM_STAFF'::text])));

-- PG Dual Specialization column (no 2nd FK to keep PostgREST embed unambiguous)
ALTER TABLE public.student_enrollments
  ADD COLUMN IF NOT EXISTS secondary_specialization_id uuid;
CREATE INDEX IF NOT EXISTS idx_student_enrollments_secondary_spec
  ON public.student_enrollments (secondary_specialization_id)
  WHERE secondary_specialization_id IS NOT NULL;
