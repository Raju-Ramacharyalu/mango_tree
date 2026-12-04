-- =============================================================================
-- Migration 0051: Sprint C — Lightweight HR & Faculty Recruitment + Ops RPC Roles
-- 1. Organization-scoped Faculty & Staff Recruitment pipeline (AMCEC + BU Degree)
--    linked directly to cadre_vacancy_requisitions and staff_profiles onboarding.
-- 2. Adds HR_COORDINATOR RLS on cadre_vacancy_requisitions.
-- 3. Adds OPERATIONS_STAFF to 0048 atomic store/indent RPC role checks.
-- =============================================================================

BEGIN;

-- Ensure HR_COORDINATOR can read/update cadre_vacancy_requisitions directly
DO $$
BEGIN
  IF to_regclass('public.cadre_vacancy_requisitions') IS NOT NULL THEN
    DROP POLICY IF EXISTS sprint_c_hr_cadre_vacancies_rw ON public.cadre_vacancy_requisitions;
    CREATE POLICY sprint_c_hr_cadre_vacancies_rw ON public.cadre_vacancy_requisitions
      FOR ALL TO authenticated
      USING (public.has_institution_role(institution_id, ARRAY['HR_COORDINATOR']))
      WITH CHECK (public.has_institution_role(institution_id, ARRAY['HR_COORDINATOR']));
  END IF;
END;
$$;

CREATE TABLE IF NOT EXISTS public.hr_candidate_sequences (
  institution_id uuid NOT NULL REFERENCES public.institutions(id) ON DELETE CASCADE,
  year_suffix text NOT NULL,
  last_seq integer NOT NULL DEFAULT 0,
  PRIMARY KEY (institution_id, year_suffix)
);

CREATE TABLE IF NOT EXISTS public.hr_candidates (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid REFERENCES public.organizations(id) ON DELETE SET NULL,
  target_institution_id uuid NOT NULL REFERENCES public.institutions(id) ON DELETE RESTRICT,
  academic_unit_id uuid REFERENCES public.academic_units(id) ON DELETE SET NULL,
  vacancy_id uuid REFERENCES public.cadre_vacancy_requisitions(id) ON DELETE SET NULL,
  candidate_code text NOT NULL,
  staff_category text NOT NULL DEFAULT 'TEACHING' CHECK (
    staff_category IN ('TEACHING', 'TECHNICAL_LAB', 'NON_TEACHING_ADMIN')
  ),
  designation_applied text NOT NULL,
  full_name text NOT NULL,
  phone text NOT NULL,
  email text,
  qualification text,
  specialization text,
  experience_years numeric(4,1) NOT NULL DEFAULT 0,
  current_organization text,
  expected_ctc numeric(10,2),
  notice_period_days integer,
  source_channel text NOT NULL DEFAULT 'WALK_IN',
  stage text NOT NULL DEFAULT 'APPLIED' CHECK (
    stage IN (
      'APPLIED',
      'SHORTLISTED',
      'INTERVIEW_ATTENDED',
      'DEMO_LECTURE',
      'PRINCIPAL_ROUND',
      'OFFER_ISSUED',
      'JOINED',
      'ON_HOLD',
      'REJECTED'
    )
  ),
  interview_date date,
  interview_panel text,
  interview_score numeric(4,1),
  demo_topic text,
  demo_score numeric(4,1),
  hod_remarks text,
  principal_remarks text,
  offered_ctc numeric(10,2),
  expected_joining_date date,
  onboarded_staff_id uuid REFERENCES public.staff_profiles(id) ON DELETE SET NULL,
  onboarded_employee_code text,
  joined_at timestamp with time zone,
  remarks text,
  created_by uuid,
  updated_by uuid,
  created_at timestamp with time zone NOT NULL DEFAULT timezone('utc'::text, now()),
  updated_at timestamp with time zone NOT NULL DEFAULT timezone('utc'::text, now()),
  UNIQUE (target_institution_id, candidate_code)
);

CREATE INDEX IF NOT EXISTS idx_hr_candidates_target_stage
  ON public.hr_candidates (target_institution_id, stage, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_hr_candidates_org_created
  ON public.hr_candidates (organization_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_hr_candidates_vacancy
  ON public.hr_candidates (vacancy_id) WHERE vacancy_id IS NOT NULL;

CREATE OR REPLACE FUNCTION public.can_access_group_hr(
  p_organization_id uuid,
  p_target_institution_id uuid,
  p_roles text[] DEFAULT ARRAY[
    'TRUST_ADMIN','MANAGEMENT_EXEC','PRINCIPAL_DIRECTOR','VICE_PRINCIPAL',
    'DEAN_ACADEMICS','DEAN_FIRST_YEAR','ACADEMIC_ADMIN','HOD','DEPT_ADMIN','HR_COORDINATOR'
  ]
)
RETURNS boolean
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF public.is_platform_admin() THEN
    RETURN true;
  END IF;

  IF p_target_institution_id IS NOT NULL AND (
    public.is_institution_admin(p_target_institution_id)
    OR public.has_institution_role(p_target_institution_id, p_roles)
  ) THEN
    RETURN true;
  END IF;

  IF p_organization_id IS NOT NULL THEN
    RETURN EXISTS (
      SELECT 1
      FROM public.institutions i
      WHERE i.organization_id = p_organization_id
        AND i.deleted_at IS NULL
        AND (
          public.is_institution_admin(i.id)
          OR public.has_institution_role(i.id, p_roles)
        )
    );
  END IF;

  RETURN false;
END;
$$;

ALTER TABLE public.hr_candidates ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.hr_candidate_sequences ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS hr_candidates_select ON public.hr_candidates;
CREATE POLICY hr_candidates_select ON public.hr_candidates
  FOR SELECT TO authenticated
  USING (public.can_access_group_hr(organization_id, target_institution_id));

DROP POLICY IF EXISTS hr_candidates_write ON public.hr_candidates;
CREATE POLICY hr_candidates_write ON public.hr_candidates
  FOR ALL TO authenticated
  USING (
    public.can_access_group_hr(
      organization_id,
      target_institution_id,
      ARRAY['PRINCIPAL_DIRECTOR','VICE_PRINCIPAL','DEAN_ACADEMICS','DEAN_FIRST_YEAR','HOD','DEPT_ADMIN','HR_COORDINATOR']
    )
  )
  WITH CHECK (
    public.can_access_group_hr(
      organization_id,
      target_institution_id,
      ARRAY['PRINCIPAL_DIRECTOR','VICE_PRINCIPAL','DEAN_ACADEMICS','DEAN_FIRST_YEAR','HOD','DEPT_ADMIN','HR_COORDINATOR']
    )
  );

-- RPC 1: Group HR Scope (Organization + Sibling Colleges + Departments + Open Cadre Vacancies)
CREATE OR REPLACE FUNCTION public.get_hr_recruitment_group_scope(p_institution_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_org_id uuid;
  v_org jsonb := NULL;
  v_inst_ids uuid[];
  v_institutions jsonb;
  v_units jsonb;
  v_vacancies jsonb;
BEGIN
  SELECT organization_id INTO v_org_id
  FROM public.institutions
  WHERE id = p_institution_id AND deleted_at IS NULL;

  IF NOT public.can_access_group_hr(v_org_id, p_institution_id) THEN
    RAISE EXCEPTION 'Unauthorized to access HR Recruitment workspace';
  END IF;

  IF v_org_id IS NOT NULL THEN
    SELECT jsonb_build_object('id', o.id, 'code', o.code, 'name', o.name)
    INTO v_org
    FROM public.organizations o
    WHERE o.id = v_org_id AND o.deleted_at IS NULL;

    SELECT array_agg(i.id ORDER BY i.code)
    INTO v_inst_ids
    FROM public.institutions i
    WHERE i.organization_id = v_org_id AND i.deleted_at IS NULL AND i.status = 'ACTIVE';
  END IF;

  IF v_inst_ids IS NULL OR array_length(v_inst_ids, 1) IS NULL THEN
    v_inst_ids := ARRAY[p_institution_id];
  END IF;

  SELECT COALESCE(jsonb_agg(
    jsonb_build_object(
      'id', i.id,
      'code', i.code,
      'name', i.name,
      'university_affiliation', i.university_affiliation,
      'institution_type', i.institution_type
    ) ORDER BY i.code
  ), '[]'::jsonb)
  INTO v_institutions
  FROM public.institutions i
  WHERE i.id = ANY(v_inst_ids);

  SELECT COALESCE(jsonb_agg(
    jsonb_build_object(
      'id', u.id,
      'institution_id', u.institution_id,
      'code', u.code,
      'name', u.name
    ) ORDER BY u.code
  ), '[]'::jsonb)
  INTO v_units
  FROM public.academic_units u
  WHERE u.institution_id = ANY(v_inst_ids) AND u.deleted_at IS NULL;

  SELECT COALESCE(jsonb_agg(
    jsonb_build_object(
      'id', v.id,
      'institution_id', v.institution_id,
      'academic_year', v.academic_year,
      'academic_unit_id', v.academic_unit_id,
      'designation', v.designation,
      'specialization', v.specialization,
      'positions_count', v.positions_count,
      'status', v.status
    ) ORDER BY v.created_at DESC
  ), '[]'::jsonb)
  INTO v_vacancies
  FROM public.cadre_vacancy_requisitions v
  WHERE v.institution_id = ANY(v_inst_ids)
    AND v.status NOT IN ('FILLED', 'REJECTED');

  RETURN jsonb_build_object(
    'organization', v_org,
    'institutions', v_institutions,
    'units', v_units,
    'vacancies', v_vacancies
  );
END;
$$;

-- RPC 2: Atomic Candidate Creation
CREATE OR REPLACE FUNCTION public.create_hr_candidate_atomic(
  p_organization_id uuid,
  p_target_institution_id uuid,
  p_academic_unit_id uuid DEFAULT NULL,
  p_vacancy_id uuid DEFAULT NULL,
  p_staff_category text DEFAULT 'TEACHING',
  p_designation_applied text DEFAULT 'Assistant Professor',
  p_full_name text DEFAULT '',
  p_phone text DEFAULT '',
  p_email text DEFAULT NULL,
  p_qualification text DEFAULT NULL,
  p_specialization text DEFAULT NULL,
  p_experience_years numeric DEFAULT 0,
  p_current_organization text DEFAULT NULL,
  p_expected_ctc numeric DEFAULT NULL,
  p_notice_period_days integer DEFAULT NULL,
  p_source_channel text DEFAULT 'WALK_IN',
  p_interview_date date DEFAULT NULL,
  p_remarks text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_org_id uuid;
  v_inst_code text;
  v_yr text := to_char(now(), 'YY');
  v_seq integer;
  v_cand_code text;
  v_new_id uuid;
BEGIN
  SELECT organization_id, upper(regexp_replace(code, '[^A-Za-z0-9]', '', 'g'))
  INTO v_org_id, v_inst_code
  FROM public.institutions
  WHERE id = p_target_institution_id AND deleted_at IS NULL;

  IF v_inst_code IS NULL THEN
    RAISE EXCEPTION 'Target institution not found';
  END IF;

  v_org_id := COALESCE(p_organization_id, v_org_id);

  IF NOT public.can_access_group_hr(
    v_org_id,
    p_target_institution_id,
    ARRAY['PRINCIPAL_DIRECTOR','VICE_PRINCIPAL','DEAN_ACADEMICS','DEAN_FIRST_YEAR','HOD','DEPT_ADMIN','HR_COORDINATOR']
  ) THEN
    RAISE EXCEPTION 'Unauthorized to log recruitment candidates';
  END IF;

  INSERT INTO public.hr_candidate_sequences (institution_id, year_suffix, last_seq)
  VALUES (p_target_institution_id, v_yr, 1)
  ON CONFLICT (institution_id, year_suffix)
  DO UPDATE SET last_seq = public.hr_candidate_sequences.last_seq + 1
  RETURNING last_seq INTO v_seq;

  v_cand_code := format('HR-%s-%s-%s', left(v_inst_code, 6), v_yr, lpad(v_seq::text, 4, '0'));

  INSERT INTO public.hr_candidates (
    organization_id, target_institution_id, academic_unit_id, vacancy_id,
    candidate_code, staff_category, designation_applied, full_name, phone, email,
    qualification, specialization, experience_years, current_organization,
    expected_ctc, notice_period_days, source_channel, stage, interview_date,
    remarks, created_by, updated_by
  )
  VALUES (
    v_org_id, p_target_institution_id, p_academic_unit_id, p_vacancy_id,
    v_cand_code, COALESCE(p_staff_category, 'TEACHING'), trim(p_designation_applied),
    trim(p_full_name), trim(p_phone), NULLIF(trim(COALESCE(p_email, '')), ''),
    NULLIF(trim(COALESCE(p_qualification, '')), ''), NULLIF(trim(COALESCE(p_specialization, '')), ''),
    GREATEST(0, COALESCE(p_experience_years, 0)), NULLIF(trim(COALESCE(p_current_organization, '')), ''),
    p_expected_ctc, p_notice_period_days, COALESCE(p_source_channel, 'WALK_IN'),
    CASE WHEN p_interview_date IS NOT NULL THEN 'SHORTLISTED' ELSE 'APPLIED' END,
    p_interview_date, NULLIF(trim(COALESCE(p_remarks, '')), ''),
    auth.uid(), auth.uid()
  )
  RETURNING id INTO v_new_id;

  IF p_vacancy_id IS NOT NULL THEN
    UPDATE public.cadre_vacancy_requisitions
    SET status = CASE WHEN status IN ('PRINCIPAL_APPROVED', 'HR_SOURCING') THEN 'INTERVIEWING' ELSE status END
    WHERE id = p_vacancy_id AND institution_id = p_target_institution_id;
  END IF;

  RETURN jsonb_build_object('id', v_new_id, 'candidate_code', v_cand_code);
END;
$$;

-- RPC 3: One-Click Onboard Candidate into Target College staff_profiles + Auto-Sync Vacancy Status
CREATE OR REPLACE FUNCTION public.onboard_hr_candidate_to_staff_atomic(
  p_candidate_id uuid,
  p_academic_unit_id uuid DEFAULT NULL,
  p_designation text DEFAULT NULL,
  p_employee_code_prefix text DEFAULT 'STF',
  p_custom_employee_code text DEFAULT NULL,
  p_is_evaluator boolean DEFAULT true
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_cand public.hr_candidates%ROWTYPE;
  v_unit_id uuid;
  v_unit_code text;
  v_unit_name text;
  v_emp_code text;
  v_prefix text;
  v_seq integer;
  v_staff_id uuid;
  v_joined_for_vac integer;
  v_req_positions integer;
  v_vac_status text := NULL;
BEGIN
  SELECT * INTO v_cand
  FROM public.hr_candidates
  WHERE id = p_candidate_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Recruitment candidate not found';
  END IF;

  IF v_cand.onboarded_staff_id IS NOT NULL THEN
    RAISE EXCEPTION 'Candidate is already onboarded (Employee Code: %)', COALESCE(v_cand.onboarded_employee_code, 'created');
  END IF;

  IF NOT public.can_access_group_hr(
    v_cand.organization_id,
    v_cand.target_institution_id,
    ARRAY['PRINCIPAL_DIRECTOR','VICE_PRINCIPAL','HR_COORDINATOR']
  ) THEN
    RAISE EXCEPTION 'Unauthorized: HR Coordinator, Principal, or Admin privileges required to onboard staff';
  END IF;

  v_unit_id := COALESCE(p_academic_unit_id, v_cand.academic_unit_id);
  IF v_unit_id IS NOT NULL THEN
    SELECT code, name INTO v_unit_code, v_unit_name
    FROM public.academic_units
    WHERE id = v_unit_id AND institution_id = v_cand.target_institution_id AND deleted_at IS NULL;
  END IF;

  IF NULLIF(trim(COALESCE(p_custom_employee_code, '')), '') IS NOT NULL THEN
    v_emp_code := upper(trim(p_custom_employee_code));
    IF EXISTS (
      SELECT 1 FROM public.staff_profiles
      WHERE institution_id = v_cand.target_institution_id
        AND upper(employee_code) = v_emp_code
        AND deleted_at IS NULL
    ) THEN
      RAISE EXCEPTION 'Employee code % already exists in this institution', v_emp_code;
    END IF;
  ELSE
    v_prefix := upper(regexp_replace(COALESCE(NULLIF(trim(p_employee_code_prefix), ''), 'STF'), '[^A-Za-z0-9]', '', 'g'));
    SELECT COALESCE(COUNT(*), 0) + 1
    INTO v_seq
    FROM public.staff_profiles
    WHERE institution_id = v_cand.target_institution_id
      AND upper(employee_code) LIKE v_prefix || '%';

    LOOP
      v_emp_code := v_prefix || lpad(v_seq::text, 2, '0');
      EXIT WHEN NOT EXISTS (
        SELECT 1 FROM public.staff_profiles
        WHERE institution_id = v_cand.target_institution_id
          AND upper(employee_code) = upper(v_emp_code)
      );
      v_seq := v_seq + 1;
    END LOOP;
  END IF;

  INSERT INTO public.staff_profiles (
    institution_id,
    academic_unit_id,
    employee_code,
    full_name,
    email,
    phone,
    designation,
    department_label,
    branch_label,
    is_evaluator,
    is_active,
    metadata,
    created_by,
    updated_by
  )
  VALUES (
    v_cand.target_institution_id,
    v_unit_id,
    v_emp_code,
    v_cand.full_name,
    v_cand.email,
    v_cand.phone,
    COALESCE(NULLIF(trim(COALESCE(p_designation, '')), ''), v_cand.designation_applied),
    v_unit_name,
    v_unit_code,
    COALESCE(p_is_evaluator, v_cand.staff_category = 'TEACHING'),
    true,
    jsonb_build_object(
      'hr_candidate_id', v_cand.id,
      'candidate_code', v_cand.candidate_code,
      'staff_category', v_cand.staff_category,
      'qualification', v_cand.qualification,
      'specialization', v_cand.specialization,
      'experience_years', v_cand.experience_years,
      'joined_date', current_date
    ),
    auth.uid(),
    auth.uid()
  )
  RETURNING id INTO v_staff_id;

  UPDATE public.hr_candidates
  SET
    stage = 'JOINED',
    academic_unit_id = v_unit_id,
    designation_applied = COALESCE(NULLIF(trim(COALESCE(p_designation, '')), ''), designation_applied),
    onboarded_staff_id = v_staff_id,
    onboarded_employee_code = v_emp_code,
    joined_at = timezone('utc'::text, now()),
    updated_by = auth.uid(),
    updated_at = timezone('utc'::text, now())
  WHERE id = v_cand.id;

  IF v_cand.vacancy_id IS NOT NULL THEN
    SELECT positions_count INTO v_req_positions
    FROM public.cadre_vacancy_requisitions
    WHERE id = v_cand.vacancy_id;

    SELECT COUNT(*) INTO v_joined_for_vac
    FROM public.hr_candidates
    WHERE vacancy_id = v_cand.vacancy_id AND stage = 'JOINED';

    IF v_req_positions IS NOT NULL AND v_joined_for_vac >= v_req_positions THEN
      v_vac_status := 'FILLED';
      UPDATE public.cadre_vacancy_requisitions
      SET status = 'FILLED',
          hr_notes = COALESCE(hr_notes || ' | ', '') || 'Filled via HR onboarding (' || v_emp_code || ')'
      WHERE id = v_cand.vacancy_id;
    ELSE
      v_vac_status := 'OFFERED';
      UPDATE public.cadre_vacancy_requisitions
      SET status = 'OFFERED',
          hr_notes = COALESCE(hr_notes || ' | ', '') || 'Joined: ' || v_emp_code
      WHERE id = v_cand.vacancy_id AND status NOT IN ('FILLED', 'REJECTED');
    END IF;
  END IF;

  RETURN jsonb_build_object(
    'staff_id', v_staff_id,
    'employee_code', v_emp_code,
    'candidate_code', v_cand.candidate_code,
    'vacancy_status', v_vac_status
  );
END;
$$;

-- =============================================================================
-- Update 0048 Atomic Store/Indent RPCs to recognize OPERATIONS_STAFF (+ FO/HR)
-- =============================================================================
CREATE OR REPLACE FUNCTION public.create_operational_indent_atomic(
  p_institution_id uuid, p_academic_year text, p_exam_cycle_id uuid DEFAULT NULL,
  p_cycle_code text DEFAULT NULL, p_department_name text DEFAULT 'COE Office',
  p_purpose text DEFAULT '', p_items jsonb DEFAULT '[]'::jsonb
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $function$
DECLARE
  v_actor uuid := auth.uid(); v_requester_name text;
  v_dept text := trim(COALESCE(p_department_name, '')); v_ay text := trim(COALESCE(p_academic_year, ''));
  v_yr text := to_char(timezone('utc'::text, now()), 'YY'); v_seq integer; v_indent_no text;
  v_indent_id uuid; v_est_total numeric(12,2) := 0; v_line_count integer := 0;
  v_elem jsonb; v_item record; v_qty integer; v_line_total numeric(12,2);
BEGIN
  IF v_actor IS NULL OR NOT (
    public.is_platform_admin() OR public.is_institution_admin(p_institution_id) OR public.is_lead_team(p_institution_id)
    OR public.has_institution_role(
      p_institution_id,
      ARRAY['FINANCE_CLERK','FINANCE_CONTROLLER','EXAM_STAFF','OPERATIONS_STAFF','DEPT_COORDINATOR','ACADEMIC_ADMIN','FRONT_OFFICE','ADMISSIONS_HEAD','HR_COORDINATOR','FACULTY']
    )
  ) THEN RAISE EXCEPTION 'Unauthorized: Institution staff privileges required to submit indents.'; END IF;
  IF v_dept = '' THEN RAISE EXCEPTION 'Department / Office name is required.'; END IF;
  IF p_items IS NULL OR jsonb_typeof(p_items) <> 'array' OR jsonb_array_length(p_items) = 0 THEN
    RAISE EXCEPTION 'Add at least one item to the operational indent.';
  END IF;
  SELECT COALESCE(NULLIF(trim(full_name), ''), NULLIF(trim(email), ''), 'Staff') INTO v_requester_name FROM public.user_profiles WHERE id = v_actor;
  INSERT INTO public.operational_indent_sequences (institution_id, year_suffix, last_seq) VALUES (p_institution_id, v_yr, 1)
  ON CONFLICT (institution_id, year_suffix) DO UPDATE SET last_seq = public.operational_indent_sequences.last_seq + 1
  RETURNING last_seq INTO v_seq;
  v_indent_no := format('IND-%s-%s', v_yr, lpad(v_seq::text, 4, '0'));
  INSERT INTO public.operational_indents (
    institution_id, indent_number, academic_year, exam_cycle_id, cycle_code,
    department_name, requested_by, requester_name, purpose, status, estimated_total
  ) VALUES (
    p_institution_id, v_indent_no,
    CASE WHEN v_ay <> '' THEN v_ay ELSE to_char(now(), 'YYYY') || '-' || to_char(now() + interval '1 year', 'YY') END,
    p_exam_cycle_id, NULLIF(trim(COALESCE(p_cycle_code, '')), ''), v_dept, v_actor,
    COALESCE(v_requester_name, 'Staff'), COALESCE(NULLIF(trim(COALESCE(p_purpose, '')), ''), 'Operational Requirement'), 'SUBMITTED', 0
  ) RETURNING id INTO v_indent_id;
  FOR v_elem IN SELECT * FROM jsonb_array_elements(p_items) LOOP
    v_qty := COALESCE((v_elem->>'requested_qty')::integer, 0);
    IF v_qty <= 0 THEN RAISE EXCEPTION 'Requested quantity must be greater than zero.'; END IF;
    SELECT * INTO v_item FROM public.operational_store_items
    WHERE id = (v_elem->>'item_id')::uuid AND institution_id = p_institution_id AND is_active = true LIMIT 1;
    IF NOT FOUND THEN RAISE EXCEPTION 'Store item % not found or inactive for this institution.', COALESCE(v_elem->>'item_id', 'NULL'); END IF;
    v_line_total := round((v_qty * v_item.unit_cost)::numeric, 2);
    INSERT INTO public.operational_indent_items (
      institution_id, indent_id, item_id, item_code, item_name, category, ledger_code, requested_qty, issued_qty, unit_cost, line_total
    ) VALUES (
      p_institution_id, v_indent_id, v_item.id, v_item.item_code, v_item.item_name, v_item.category, v_item.ledger_code, v_qty, 0, v_item.unit_cost, v_line_total
    );
    v_est_total := v_est_total + v_line_total;
    v_line_count := v_line_count + 1;
  END LOOP;
  UPDATE public.operational_indents SET estimated_total = v_est_total WHERE id = v_indent_id;
  RETURN jsonb_build_object('indent_id', v_indent_id, 'indent_number', v_indent_no, 'estimated_total', v_est_total, 'line_count', v_line_count);
END;
$function$;

CREATE OR REPLACE FUNCTION public.restock_store_item_atomic(
  p_institution_id uuid, p_item_id uuid, p_add_qty integer, p_remarks text DEFAULT NULL
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $function$
DECLARE v_actor uuid := auth.uid(); v_item record; v_new_qty integer;
BEGIN
  IF v_actor IS NULL OR NOT (
    public.is_platform_admin() OR public.is_institution_admin(p_institution_id) OR public.is_lead_team(p_institution_id)
    OR public.has_institution_role(
      p_institution_id,
      ARRAY['FINANCE_CLERK','FINANCE_CONTROLLER','EXAM_STAFF','OPERATIONS_STAFF','DEPT_COORDINATOR','ACADEMIC_ADMIN']
    )
  ) THEN RAISE EXCEPTION 'Unauthorized: Stores or Administrative privileges required to restock items.'; END IF;
  IF p_add_qty IS NULL OR p_add_qty <= 0 THEN RAISE EXCEPTION 'Restock quantity must be a positive integer.'; END IF;
  SELECT id, item_code, stock_quantity INTO v_item FROM public.operational_store_items
  WHERE id = p_item_id AND institution_id = p_institution_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Store item not found for this institution.'; END IF;
  v_new_qty := v_item.stock_quantity + p_add_qty;
  UPDATE public.operational_store_items SET stock_quantity = v_new_qty, updated_by = v_actor, updated_at = now() WHERE id = v_item.id;
  INSERT INTO public.operational_stock_movements (
    institution_id, item_id, item_code, movement_type, qty_delta, balance_after,
    reference_type, reference_id, reference_code, remarks, actor_user_id
  ) VALUES (
    p_institution_id, v_item.id, v_item.item_code, 'RESTOCK', p_add_qty, v_new_qty,
    'MANUAL_RESTOCK', v_item.id, v_item.item_code, COALESCE(NULLIF(trim(COALESCE(p_remarks, '')), ''), 'Store restock'), v_actor
  );
  RETURN jsonb_build_object('item_id', v_item.id, 'item_code', v_item.item_code, 'added_qty', p_add_qty, 'new_stock_quantity', v_new_qty);
END;
$function$;

COMMIT;
