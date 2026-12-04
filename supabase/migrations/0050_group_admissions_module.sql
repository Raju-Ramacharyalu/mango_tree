-- =============================================================================
-- Migration 0050: Sprint B — Group Student Admissions (Multi-College Intake)
-- Supports a shared Organization Admissions & Front Office team handling
-- sibling colleges (e.g. AMCEC VTU Autonomous + BU Degree College) in one queue
-- while isolating fee receipts, students, and enrollments per target college.
-- =============================================================================

BEGIN;

CREATE TABLE IF NOT EXISTS public.admission_application_sequences (
  institution_id uuid NOT NULL REFERENCES public.institutions(id) ON DELETE CASCADE,
  year_suffix text NOT NULL,
  last_app_seq integer NOT NULL DEFAULT 0,
  last_receipt_seq integer NOT NULL DEFAULT 0,
  PRIMARY KEY (institution_id, year_suffix)
);

CREATE TABLE IF NOT EXISTS public.admission_applications (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid REFERENCES public.organizations(id) ON DELETE SET NULL,
  target_institution_id uuid NOT NULL REFERENCES public.institutions(id) ON DELETE RESTRICT,
  academic_year text NOT NULL,
  application_no text NOT NULL,
  stage text NOT NULL DEFAULT 'ENQUIRY' CHECK (
    stage IN (
      'ENQUIRY',
      'PROSPECTUS_ISSUED',
      'APPLICATION_SUBMITTED',
      'DOCUMENTS_VERIFIED',
      'SEAT_APPROVED',
      'ADMITTED',
      'WAITLISTED',
      'REJECTED',
      'DROPPED'
    )
  ),
  full_name text NOT NULL,
  phone text NOT NULL,
  email text,
  dob date,
  gender text,
  parent_name text,
  parent_phone text,
  city text,
  state text DEFAULT 'Karnataka',
  source_channel text NOT NULL DEFAULT 'WALK_IN',
  counselor_name text,
  target_program_id uuid REFERENCES public.programs(id) ON DELETE SET NULL,
  target_program_code text,
  entry_type text NOT NULL DEFAULT 'REGULAR' CHECK (entry_type IN ('REGULAR', 'LATERAL', 'TRANSFER', 'PG')),
  admission_quota text NOT NULL DEFAULT 'MANAGEMENT',
  qualifying_exam text,
  qualifying_percentage numeric(5,2),
  entrance_rank text,
  routed_to_role text NOT NULL DEFAULT 'ADMISSIONS_HEAD',
  approval_status text NOT NULL DEFAULT 'PENDING' CHECK (approval_status IN ('PENDING', 'APPROVED', 'REJECTED')),
  approved_by uuid,
  approved_at timestamp with time zone,
  approval_remarks text,
  prospectus_fee_amount numeric(10,2) NOT NULL DEFAULT 0,
  application_fee_amount numeric(10,2) NOT NULL DEFAULT 0,
  fee_paid_amount numeric(10,2) NOT NULL DEFAULT 0,
  fee_payment_status text NOT NULL DEFAULT 'PENDING' CHECK (fee_payment_status IN ('PENDING', 'PARTIAL', 'PAID', 'WAIVED')),
  documents_checklist jsonb NOT NULL DEFAULT '{}'::jsonb,
  admitted_student_id uuid REFERENCES public.students(id) ON DELETE SET NULL,
  admitted_enrollment_id uuid REFERENCES public.student_enrollments(id) ON DELETE SET NULL,
  admitted_temp_id text,
  admitted_at timestamp with time zone,
  remarks text,
  created_by uuid,
  updated_by uuid,
  created_at timestamp with time zone NOT NULL DEFAULT timezone('utc'::text, now()),
  updated_at timestamp with time zone NOT NULL DEFAULT timezone('utc'::text, now()),
  UNIQUE (target_institution_id, application_no)
);

CREATE INDEX IF NOT EXISTS idx_adm_apps_target_stage
  ON public.admission_applications (target_institution_id, academic_year, stage);
CREATE INDEX IF NOT EXISTS idx_adm_apps_org_created
  ON public.admission_applications (organization_id, created_at DESC);

CREATE TABLE IF NOT EXISTS public.admission_fee_receipts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  application_id uuid NOT NULL REFERENCES public.admission_applications(id) ON DELETE CASCADE,
  organization_id uuid REFERENCES public.organizations(id) ON DELETE SET NULL,
  target_institution_id uuid NOT NULL REFERENCES public.institutions(id) ON DELETE RESTRICT,
  receipt_no text NOT NULL,
  fee_head text NOT NULL CHECK (
    fee_head IN ('PROSPECTUS', 'APPLICATION', 'REGISTRATION', 'SEAT_BLOCKING', 'TUITION_ADVANCE')
  ),
  amount numeric(10,2) NOT NULL CHECK (amount > 0),
  payment_mode text NOT NULL DEFAULT 'UPI' CHECK (
    payment_mode IN ('CASH', 'UPI', 'NEFT_RTGS', 'CARD', 'DD_CHEQUE', 'ONLINE_GATEWAY')
  ),
  payment_reference text,
  collected_by_name text,
  received_at timestamp with time zone NOT NULL DEFAULT timezone('utc'::text, now()),
  remarks text,
  created_by uuid,
  created_at timestamp with time zone NOT NULL DEFAULT timezone('utc'::text, now()),
  UNIQUE (target_institution_id, receipt_no)
);

CREATE INDEX IF NOT EXISTS idx_adm_receipts_app
  ON public.admission_fee_receipts (application_id, received_at DESC);

-- Helper: verifies caller can view/work on Group Admissions across sibling colleges in the same Organization
CREATE OR REPLACE FUNCTION public.can_access_group_admissions(
  p_organization_id uuid,
  p_target_institution_id uuid,
  p_roles text[] DEFAULT ARRAY[
    'TRUST_ADMIN','MANAGEMENT_EXEC','PRINCIPAL_DIRECTOR','VICE_PRINCIPAL',
    'ADMISSIONS_HEAD','ADMISSIONS_COUNSELOR','FRONT_OFFICE',
    'FINANCE_CONTROLLER','FINANCE_CLERK'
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

ALTER TABLE public.admission_applications ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.admission_fee_receipts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.admission_application_sequences ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS adm_apps_select ON public.admission_applications;
CREATE POLICY adm_apps_select ON public.admission_applications
  FOR SELECT TO authenticated
  USING (public.can_access_group_admissions(organization_id, target_institution_id));

DROP POLICY IF EXISTS adm_apps_write ON public.admission_applications;
CREATE POLICY adm_apps_write ON public.admission_applications
  FOR ALL TO authenticated
  USING (
    public.can_access_group_admissions(
      organization_id,
      target_institution_id,
      ARRAY['PRINCIPAL_DIRECTOR','VICE_PRINCIPAL','ADMISSIONS_HEAD','ADMISSIONS_COUNSELOR','FRONT_OFFICE','FINANCE_CONTROLLER','FINANCE_CLERK']
    )
  )
  WITH CHECK (
    public.can_access_group_admissions(
      organization_id,
      target_institution_id,
      ARRAY['PRINCIPAL_DIRECTOR','VICE_PRINCIPAL','ADMISSIONS_HEAD','ADMISSIONS_COUNSELOR','FRONT_OFFICE','FINANCE_CONTROLLER','FINANCE_CLERK']
    )
  );

DROP POLICY IF EXISTS adm_receipts_select ON public.admission_fee_receipts;
CREATE POLICY adm_receipts_select ON public.admission_fee_receipts
  FOR SELECT TO authenticated
  USING (public.can_access_group_admissions(organization_id, target_institution_id));

DROP POLICY IF EXISTS adm_receipts_insert ON public.admission_fee_receipts;
CREATE POLICY adm_receipts_insert ON public.admission_fee_receipts
  FOR INSERT TO authenticated
  WITH CHECK (
    public.can_access_group_admissions(
      organization_id,
      target_institution_id,
      ARRAY['PRINCIPAL_DIRECTOR','VICE_PRINCIPAL','ADMISSIONS_HEAD','ADMISSIONS_COUNSELOR','FRONT_OFFICE','FINANCE_CONTROLLER','FINANCE_CLERK']
    )
  );

-- RPC 1: Resolve Group Organization + Sibling Institutions + Programs + Periods
CREATE OR REPLACE FUNCTION public.get_admissions_group_scope(p_institution_id uuid)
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
  v_programs jsonb;
  v_periods jsonb;
BEGIN
  SELECT organization_id INTO v_org_id
  FROM public.institutions
  WHERE id = p_institution_id AND deleted_at IS NULL;

  IF NOT public.can_access_group_admissions(v_org_id, p_institution_id) THEN
    RAISE EXCEPTION 'Unauthorized to access Group Admissions workspace';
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
      'short_name', i.short_name,
      'university_affiliation', i.university_affiliation,
      'institution_type', i.institution_type
    ) ORDER BY i.code
  ), '[]'::jsonb)
  INTO v_institutions
  FROM public.institutions i
  WHERE i.id = ANY(v_inst_ids);

  SELECT COALESCE(jsonb_agg(
    jsonb_build_object(
      'id', p.id,
      'institution_id', p.institution_id,
      'code', p.code,
      'name', p.name,
      'program_level', p.program_level
    ) ORDER BY p.code
  ), '[]'::jsonb)
  INTO v_programs
  FROM public.programs p
  WHERE p.institution_id = ANY(v_inst_ids) AND p.deleted_at IS NULL AND p.is_active = true;

  SELECT COALESCE(jsonb_agg(
    jsonb_build_object(
      'id', ap.id,
      'institution_id', ap.institution_id,
      'code', ap.code,
      'name', ap.name,
      'sequence_number', ap.sequence_number
    ) ORDER BY ap.sequence_number
  ), '[]'::jsonb)
  INTO v_periods
  FROM public.academic_periods ap
  WHERE ap.institution_id = ANY(v_inst_ids) AND ap.is_active = true;

  RETURN jsonb_build_object(
    'organization', v_org,
    'institutions', v_institutions,
    'programs', v_programs,
    'periods', v_periods
  );
END;
$$;

-- RPC 2: Atomic Enquiry / Application Creation with Collision-Free Numbering
CREATE OR REPLACE FUNCTION public.create_admission_application_atomic(
  p_organization_id uuid,
  p_target_institution_id uuid,
  p_academic_year text,
  p_full_name text,
  p_phone text,
  p_email text DEFAULT NULL,
  p_dob date DEFAULT NULL,
  p_gender text DEFAULT NULL,
  p_parent_name text DEFAULT NULL,
  p_parent_phone text DEFAULT NULL,
  p_city text DEFAULT NULL,
  p_source_channel text DEFAULT 'WALK_IN',
  p_counselor_name text DEFAULT NULL,
  p_target_program_id uuid DEFAULT NULL,
  p_target_program_code text DEFAULT NULL,
  p_entry_type text DEFAULT 'REGULAR',
  p_admission_quota text DEFAULT 'MANAGEMENT',
  p_qualifying_exam text DEFAULT NULL,
  p_qualifying_percentage numeric DEFAULT NULL,
  p_entrance_rank text DEFAULT NULL,
  p_routed_to_role text DEFAULT 'ADMISSIONS_HEAD',
  p_prospectus_fee_amount numeric DEFAULT 0,
  p_application_fee_amount numeric DEFAULT 0,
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
  v_yr text;
  v_seq integer;
  v_app_no text;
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

  IF NOT public.can_access_group_admissions(
    v_org_id,
    p_target_institution_id,
    ARRAY['PRINCIPAL_DIRECTOR','VICE_PRINCIPAL','ADMISSIONS_HEAD','ADMISSIONS_COUNSELOR','FRONT_OFFICE']
  ) THEN
    RAISE EXCEPTION 'Unauthorized to create admission applications';
  END IF;

  v_yr := right(regexp_replace(COALESCE(p_academic_year, to_char(now(), 'YYYY')), '[^0-9]', '', 'g'), 2);
  IF length(v_yr) < 2 THEN
    v_yr := to_char(now(), 'YY');
  END IF;

  INSERT INTO public.admission_application_sequences (institution_id, year_suffix, last_app_seq, last_receipt_seq)
  VALUES (p_target_institution_id, v_yr, 1, 0)
  ON CONFLICT (institution_id, year_suffix)
  DO UPDATE SET last_app_seq = public.admission_application_sequences.last_app_seq + 1
  RETURNING last_app_seq INTO v_seq;

  v_app_no := format('ADM-%s-%s-%s', left(v_inst_code, 6), v_yr, lpad(v_seq::text, 4, '0'));

  INSERT INTO public.admission_applications (
    organization_id, target_institution_id, academic_year, application_no, stage,
    full_name, phone, email, dob, gender, parent_name, parent_phone, city,
    source_channel, counselor_name, target_program_id, target_program_code,
    entry_type, admission_quota, qualifying_exam, qualifying_percentage, entrance_rank,
    routed_to_role, prospectus_fee_amount, application_fee_amount, remarks,
    created_by, updated_by
  )
  VALUES (
    v_org_id, p_target_institution_id, p_academic_year, v_app_no, 'ENQUIRY',
    trim(p_full_name), trim(p_phone), NULLIF(trim(COALESCE(p_email, '')), ''), p_dob, p_gender,
    NULLIF(trim(COALESCE(p_parent_name, '')), ''), NULLIF(trim(COALESCE(p_parent_phone, '')), ''),
    NULLIF(trim(COALESCE(p_city, '')), ''), COALESCE(p_source_channel, 'WALK_IN'),
    NULLIF(trim(COALESCE(p_counselor_name, '')), ''), p_target_program_id,
    NULLIF(trim(COALESCE(p_target_program_code, '')), ''), COALESCE(p_entry_type, 'REGULAR'),
    COALESCE(p_admission_quota, 'MANAGEMENT'), NULLIF(trim(COALESCE(p_qualifying_exam, '')), ''),
    p_qualifying_percentage, NULLIF(trim(COALESCE(p_entrance_rank, '')), ''),
    COALESCE(p_routed_to_role, 'ADMISSIONS_HEAD'),
    GREATEST(0, COALESCE(p_prospectus_fee_amount, 0)),
    GREATEST(0, COALESCE(p_application_fee_amount, 0)),
    NULLIF(trim(COALESCE(p_remarks, '')), ''),
    auth.uid(), auth.uid()
  )
  RETURNING id INTO v_new_id;

  RETURN jsonb_build_object('id', v_new_id, 'application_no', v_app_no);
END;
$$;

-- RPC 3: Atomic Prospectus / Application Fee Receipt Recording
CREATE OR REPLACE FUNCTION public.record_admission_fee_receipt_atomic(
  p_application_id uuid,
  p_fee_head text,
  p_amount numeric,
  p_payment_mode text DEFAULT 'UPI',
  p_payment_reference text DEFAULT NULL,
  p_collected_by_name text DEFAULT NULL,
  p_remarks text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_app public.admission_applications%ROWTYPE;
  v_inst_code text;
  v_yr text;
  v_seq integer;
  v_receipt_no text;
  v_total_paid numeric(10,2);
  v_expected numeric(10,2);
  v_pay_status text;
  v_next_stage text;
BEGIN
  IF p_amount IS NULL OR p_amount <= 0 THEN
    RAISE EXCEPTION 'Receipt amount must be positive';
  END IF;

  SELECT * INTO v_app
  FROM public.admission_applications
  WHERE id = p_application_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Admission application not found';
  END IF;

  IF NOT public.can_access_group_admissions(
    v_app.organization_id,
    v_app.target_institution_id,
    ARRAY['PRINCIPAL_DIRECTOR','VICE_PRINCIPAL','ADMISSIONS_HEAD','ADMISSIONS_COUNSELOR','FRONT_OFFICE','FINANCE_CONTROLLER','FINANCE_CLERK']
  ) THEN
    RAISE EXCEPTION 'Unauthorized to record admission receipts';
  END IF;

  SELECT upper(regexp_replace(code, '[^A-Za-z0-9]', '', 'g')) INTO v_inst_code
  FROM public.institutions WHERE id = v_app.target_institution_id;

  v_yr := to_char(now(), 'YY');
  INSERT INTO public.admission_application_sequences (institution_id, year_suffix, last_app_seq, last_receipt_seq)
  VALUES (v_app.target_institution_id, v_yr, 0, 1)
  ON CONFLICT (institution_id, year_suffix)
  DO UPDATE SET last_receipt_seq = public.admission_application_sequences.last_receipt_seq + 1
  RETURNING last_receipt_seq INTO v_seq;

  v_receipt_no := format('RCP-%s-%s-%s', left(COALESCE(v_inst_code, 'INST'), 6), v_yr, lpad(v_seq::text, 4, '0'));

  INSERT INTO public.admission_fee_receipts (
    application_id, organization_id, target_institution_id, receipt_no,
    fee_head, amount, payment_mode, payment_reference, collected_by_name, remarks, created_by
  )
  VALUES (
    v_app.id, v_app.organization_id, v_app.target_institution_id, v_receipt_no,
    p_fee_head, p_amount, COALESCE(p_payment_mode, 'UPI'),
    NULLIF(trim(COALESCE(p_payment_reference, '')), ''),
    NULLIF(trim(COALESCE(p_collected_by_name, '')), ''),
    NULLIF(trim(COALESCE(p_remarks, '')), ''),
    auth.uid()
  );

  SELECT COALESCE(SUM(amount), 0) INTO v_total_paid
  FROM public.admission_fee_receipts
  WHERE application_id = v_app.id;

  v_expected := GREATEST(0, COALESCE(v_app.prospectus_fee_amount, 0) + COALESCE(v_app.application_fee_amount, 0));
  v_pay_status := CASE
    WHEN v_expected > 0 AND v_total_paid >= v_expected THEN 'PAID'
    WHEN v_total_paid > 0 THEN 'PARTIAL'
    ELSE 'PENDING'
  END;

  v_next_stage := v_app.stage;
  IF v_app.stage = 'ENQUIRY' THEN
    v_next_stage := CASE WHEN p_fee_head = 'PROSPECTUS' THEN 'PROSPECTUS_ISSUED' ELSE 'APPLICATION_SUBMITTED' END;
  ELSIF v_app.stage = 'PROSPECTUS_ISSUED' AND p_fee_head IN ('APPLICATION', 'REGISTRATION', 'SEAT_BLOCKING', 'TUITION_ADVANCE') THEN
    v_next_stage := 'APPLICATION_SUBMITTED';
  END IF;

  UPDATE public.admission_applications
  SET
    fee_paid_amount = v_total_paid,
    fee_payment_status = v_pay_status,
    stage = v_next_stage,
    updated_by = auth.uid(),
    updated_at = timezone('utc'::text, now())
  WHERE id = v_app.id;

  RETURN jsonb_build_object(
    'receipt_no', v_receipt_no,
    'fee_paid_amount', v_total_paid,
    'fee_payment_status', v_pay_status,
    'stage', v_next_stage
  );
END;
$$;

-- RPC 4: One-Click Admit & Onboard Applicant into Target College (students + student_enrollments)
CREATE OR REPLACE FUNCTION public.admit_applicant_to_student_atomic(
  p_application_id uuid,
  p_program_id uuid,
  p_period_id uuid DEFAULT NULL,
  p_temp_id_prefix text DEFAULT 'TMP'
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_app public.admission_applications%ROWTYPE;
  v_prog_code text;
  v_prefix text;
  v_seq integer;
  v_temp_id text;
  v_student_id uuid;
  v_enrollment_id uuid;
BEGIN
  SELECT * INTO v_app
  FROM public.admission_applications
  WHERE id = p_application_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Admission application not found';
  END IF;

  IF v_app.admitted_student_id IS NOT NULL THEN
    RAISE EXCEPTION 'Applicant is already admitted (Temp ID: %)', COALESCE(v_app.admitted_temp_id, 'created');
  END IF;

  IF NOT public.can_access_group_admissions(
    v_app.organization_id,
    v_app.target_institution_id,
    ARRAY['PRINCIPAL_DIRECTOR','VICE_PRINCIPAL','ADMISSIONS_HEAD','FRONT_OFFICE']
  ) THEN
    RAISE EXCEPTION 'Unauthorized to onboard admitted students';
  END IF;

  SELECT upper(regexp_replace(code, '[^A-Za-z0-9]', '', 'g'))
  INTO v_prog_code
  FROM public.programs
  WHERE id = p_program_id AND institution_id = v_app.target_institution_id AND deleted_at IS NULL;

  IF v_prog_code IS NULL THEN
    RAISE EXCEPTION 'Selected program does not belong to the target institution';
  END IF;

  v_prefix := upper(regexp_replace(COALESCE(NULLIF(trim(p_temp_id_prefix), ''), 'TMP'), '[^A-Za-z0-9]', '', 'g'))
    || left(v_prog_code, 4);

  -- Generate collision-free temporary registration ID inside target college
  SELECT COALESCE(COUNT(*), 0) + 1
  INTO v_seq
  FROM public.students
  WHERE institution_id = v_app.target_institution_id
    AND registration_number LIKE v_prefix || '%';

  LOOP
    v_temp_id := v_prefix || lpad(v_seq::text, 3, '0');
    EXIT WHEN NOT EXISTS (
      SELECT 1 FROM public.students
      WHERE institution_id = v_app.target_institution_id
        AND upper(registration_number) = upper(v_temp_id)
    );
    v_seq := v_seq + 1;
  END LOOP;

  INSERT INTO public.students (
    institution_id,
    registration_number,
    is_temporary_registration,
    admission_number,
    full_name,
    dob,
    gender,
    email,
    phone,
    metadata,
    is_active,
    created_by,
    updated_by
  )
  VALUES (
    v_app.target_institution_id,
    v_temp_id,
    true,
    v_app.application_no,
    v_app.full_name,
    v_app.dob,
    v_app.gender,
    v_app.email,
    v_app.phone,
    jsonb_build_object(
      'admission_application_id', v_app.id,
      'parent_name', v_app.parent_name,
      'parent_phone', v_app.parent_phone,
      'source_channel', v_app.source_channel,
      'entrance_rank', v_app.entrance_rank,
      'qualifying_exam', v_app.qualifying_exam,
      'qualifying_percentage', v_app.qualifying_percentage
    ),
    true,
    auth.uid(),
    auth.uid()
  )
  RETURNING id INTO v_student_id;

  INSERT INTO public.student_enrollments (
    institution_id,
    student_id,
    program_id,
    current_period_id,
    student_category,
    enrollment_status,
    admission_quota,
    is_current,
    enrolled_at,
    remarks,
    created_by,
    updated_by
  )
  VALUES (
    v_app.target_institution_id,
    v_student_id,
    p_program_id,
    p_period_id,
    CASE WHEN v_app.entry_type = 'LATERAL' THEN 'LATERAL' ELSE 'REGULAR' END,
    'ACTIVE',
    v_app.admission_quota,
    true,
    current_date,
    'Onboarded from Group Admissions ' || v_app.application_no,
    auth.uid(),
    auth.uid()
  )
  RETURNING id INTO v_enrollment_id;

  UPDATE public.admission_applications
  SET
    stage = 'ADMITTED',
    approval_status = 'APPROVED',
    approved_by = COALESCE(approved_by, auth.uid()),
    approved_at = COALESCE(approved_at, timezone('utc'::text, now())),
    target_program_id = p_program_id,
    target_program_code = v_prog_code,
    admitted_student_id = v_student_id,
    admitted_enrollment_id = v_enrollment_id,
    admitted_temp_id = v_temp_id,
    admitted_at = timezone('utc'::text, now()),
    updated_by = auth.uid(),
    updated_at = timezone('utc'::text, now())
  WHERE id = v_app.id;

  RETURN jsonb_build_object(
    'student_id', v_student_id,
    'enrollment_id', v_enrollment_id,
    'temp_id', v_temp_id,
    'target_institution_id', v_app.target_institution_id,
    'application_no', v_app.application_no
  );
END;
$$;

COMMIT;
