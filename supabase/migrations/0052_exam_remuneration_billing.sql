-- =============================================================================
-- Migration 0052: Sprint D2 — Exam Remuneration & Honorarium Billing
-- Auto-computes invigilation, script valuation, lab examiner, and SEE QP setter
-- bills per exam cycle with idempotent deduplication, COE -> Finance approval
-- workflow, NEFT bank fields, and printable honorarium vouchers.
-- =============================================================================

BEGIN;

CREATE TABLE IF NOT EXISTS public.exam_remuneration_rates (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  institution_id uuid NOT NULL REFERENCES public.institutions(id) ON DELETE CASCADE,
  duty_category text NOT NULL CHECK (
    duty_category IN ('INVIGILATION', 'EVALUATION', 'LAB_EXAM', 'QP_SETTING', 'OTHER')
  ),
  rate_code text NOT NULL,
  label text NOT NULL,
  unit_label text NOT NULL DEFAULT 'per duty',
  default_rate numeric(10,2) NOT NULL DEFAULT 0 CHECK (default_rate >= 0),
  ta_da_allowance numeric(10,2) NOT NULL DEFAULT 0 CHECK (ta_da_allowance >= 0),
  is_active boolean NOT NULL DEFAULT true,
  updated_by uuid,
  created_at timestamp with time zone NOT NULL DEFAULT timezone('utc'::text, now()),
  updated_at timestamp with time zone NOT NULL DEFAULT timezone('utc'::text, now()),
  UNIQUE (institution_id, rate_code)
);

CREATE TABLE IF NOT EXISTS public.exam_remuneration_sequences (
  institution_id uuid NOT NULL REFERENCES public.institutions(id) ON DELETE CASCADE,
  year_suffix text NOT NULL,
  last_seq integer NOT NULL DEFAULT 0,
  PRIMARY KEY (institution_id, year_suffix)
);

CREATE TABLE IF NOT EXISTS public.exam_remuneration_bills (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  institution_id uuid NOT NULL REFERENCES public.institutions(id) ON DELETE CASCADE,
  exam_cycle_id uuid NOT NULL REFERENCES public.exam_cycles(id) ON DELETE CASCADE,
  bill_number text NOT NULL,
  payee_type text NOT NULL DEFAULT 'INTERNAL' CHECK (payee_type IN ('INTERNAL', 'EXTERNAL')),
  staff_profile_id uuid REFERENCES public.staff_profiles(id) ON DELETE SET NULL,
  payee_key text NOT NULL,
  payee_code text,
  payee_name text NOT NULL,
  designation text,
  department_or_college text,
  phone text,
  email text,
  bank_name text,
  bank_account_no text,
  bank_ifsc text,
  pan_number text,
  gross_amount numeric(12,2) NOT NULL DEFAULT 0,
  allowance_amount numeric(12,2) NOT NULL DEFAULT 0,
  deduction_amount numeric(12,2) NOT NULL DEFAULT 0,
  net_payable numeric(12,2) NOT NULL DEFAULT 0,
  status text NOT NULL DEFAULT 'DRAFT' CHECK (
    status IN ('DRAFT', 'COE_VERIFIED', 'FINANCE_APPROVED', 'PAID', 'ON_HOLD', 'CANCELLED')
  ),
  verified_by uuid,
  verified_at timestamp with time zone,
  approved_by uuid,
  approved_at timestamp with time zone,
  paid_by uuid,
  paid_at timestamp with time zone,
  payment_mode text,
  payment_reference text,
  remarks text,
  created_by uuid,
  updated_by uuid,
  created_at timestamp with time zone NOT NULL DEFAULT timezone('utc'::text, now()),
  updated_at timestamp with time zone NOT NULL DEFAULT timezone('utc'::text, now()),
  UNIQUE (institution_id, bill_number)
);

CREATE INDEX IF NOT EXISTS idx_rem_bills_cycle_status
  ON public.exam_remuneration_bills (institution_id, exam_cycle_id, status);
CREATE INDEX IF NOT EXISTS idx_rem_bills_cycle_payee
  ON public.exam_remuneration_bills (exam_cycle_id, payee_key);

CREATE TABLE IF NOT EXISTS public.exam_remuneration_bill_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  bill_id uuid NOT NULL REFERENCES public.exam_remuneration_bills(id) ON DELETE CASCADE,
  institution_id uuid NOT NULL REFERENCES public.institutions(id) ON DELETE CASCADE,
  exam_cycle_id uuid NOT NULL REFERENCES public.exam_cycles(id) ON DELETE CASCADE,
  duty_category text NOT NULL CHECK (
    duty_category IN ('INVIGILATION', 'EVALUATION', 'LAB_EXAM', 'QP_SETTING', 'OTHER')
  ),
  rate_code text NOT NULL,
  description text NOT NULL,
  quantity numeric(10,2) NOT NULL DEFAULT 1 CHECK (quantity > 0),
  unit_rate numeric(10,2) NOT NULL DEFAULT 0 CHECK (unit_rate >= 0),
  allowance_amount numeric(10,2) NOT NULL DEFAULT 0 CHECK (allowance_amount >= 0),
  line_total numeric(12,2) NOT NULL DEFAULT 0 CHECK (line_total >= 0),
  source_table text,
  source_ref_id uuid,
  created_at timestamp with time zone NOT NULL DEFAULT timezone('utc'::text, now())
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_rem_item_source_dedup
  ON public.exam_remuneration_bill_items (exam_cycle_id, source_table, source_ref_id, rate_code)
  WHERE source_ref_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_rem_items_bill
  ON public.exam_remuneration_bill_items (bill_id);

-- Seed default rate card for an institution
CREATE OR REPLACE FUNCTION public.seed_default_remuneration_rates(p_institution_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  INSERT INTO public.exam_remuneration_rates (
    institution_id, duty_category, rate_code, label, unit_label, default_rate, ta_da_allowance
  )
  VALUES
    (p_institution_id, 'INVIGILATION', 'INVIG_DCS', 'Chief / Deputy Chief Superintendent (DCS)', 'per session', 600, 0),
    (p_institution_id, 'INVIGILATION', 'INVIG_RELIEVER', 'Reliever Invigilation Duty', 'per session', 400, 0),
    (p_institution_id, 'INVIGILATION', 'INVIG_ROOM', 'Room Invigilator Duty', 'per session', 350, 0),
    (p_institution_id, 'EVALUATION', 'EVAL_SCRIPT_UG', 'UG Answer Script Valuation', 'per script', 25, 0),
    (p_institution_id, 'EVALUATION', 'EVAL_SCRIPT_PG', 'PG Answer Script Valuation', 'per script', 35, 0),
    (p_institution_id, 'LAB_EXAM', 'LAB_INTERNAL', 'Lab Practical — Internal Examiner', 'per student', 25, 0),
    (p_institution_id, 'LAB_EXAM', 'LAB_EXTERNAL', 'Lab Practical — External Examiner', 'per student', 30, 500),
    (p_institution_id, 'LAB_EXAM', 'LAB_ATTENDER', 'Lab Practical — Lab Attender / Tech Staff', 'per student', 10, 0),
    (p_institution_id, 'QP_SETTING', 'QP_SETTER_INT', 'SEE Question Paper Setting (Internal)', 'per paper', 1000, 0),
    (p_institution_id, 'QP_SETTING', 'QP_SETTER_EXT', 'SEE Question Paper Setting (External)', 'per paper', 1500, 0),
    (p_institution_id, 'OTHER', 'MISC_EXAM_DUTY', 'Moderation / Scrutiny / Squad Duty', 'per unit', 500, 0)
  ON CONFLICT (institution_id, rate_code) DO NOTHING;
END;
$$;

DO $$
DECLARE
  r record;
BEGIN
  FOR r IN SELECT id FROM public.institutions WHERE deleted_at IS NULL LOOP
    PERFORM public.seed_default_remuneration_rates(r.id);
  END LOOP;
END;
$$;

CREATE OR REPLACE FUNCTION public.trg_seed_remuneration_rates_fn()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  PERFORM public.seed_default_remuneration_rates(NEW.id);
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_seed_remuneration_rates_on_inst ON public.institutions;
CREATE TRIGGER trg_seed_remuneration_rates_on_inst
AFTER INSERT ON public.institutions
FOR EACH ROW
EXECUTE FUNCTION public.trg_seed_remuneration_rates_fn();

-- RLS Policies
ALTER TABLE public.exam_remuneration_rates ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.exam_remuneration_sequences ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.exam_remuneration_bills ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.exam_remuneration_bill_items ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS rem_rates_select ON public.exam_remuneration_rates;
CREATE POLICY rem_rates_select ON public.exam_remuneration_rates
  FOR SELECT TO authenticated
  USING (public.is_platform_staff() OR public.is_institution_member(institution_id));

DROP POLICY IF EXISTS rem_rates_write ON public.exam_remuneration_rates;
CREATE POLICY rem_rates_write ON public.exam_remuneration_rates
  FOR ALL TO authenticated
  USING (
    public.is_platform_admin() OR public.is_institution_admin(institution_id)
    OR public.has_institution_role(institution_id, ARRAY['EXAM_CONTROLLER','PRINCIPAL_DIRECTOR','VICE_PRINCIPAL','FINANCE_CONTROLLER'])
  )
  WITH CHECK (
    public.is_platform_admin() OR public.is_institution_admin(institution_id)
    OR public.has_institution_role(institution_id, ARRAY['EXAM_CONTROLLER','PRINCIPAL_DIRECTOR','VICE_PRINCIPAL','FINANCE_CONTROLLER'])
  );

DROP POLICY IF EXISTS rem_bills_select ON public.exam_remuneration_bills;
CREATE POLICY rem_bills_select ON public.exam_remuneration_bills
  FOR SELECT TO authenticated
  USING (
    public.is_platform_staff() OR public.is_institution_admin(institution_id)
    OR public.has_institution_role(
      institution_id,
      ARRAY['EXAM_CONTROLLER','PRINCIPAL_DIRECTOR','VICE_PRINCIPAL','EXAM_STAFF','FINANCE_CONTROLLER','FINANCE_CLERK','MANAGEMENT_EXEC','TRUST_ADMIN']
    )
  );

DROP POLICY IF EXISTS rem_bills_write ON public.exam_remuneration_bills;
CREATE POLICY rem_bills_write ON public.exam_remuneration_bills
  FOR ALL TO authenticated
  USING (
    public.is_platform_admin() OR public.is_institution_admin(institution_id)
    OR public.has_institution_role(
      institution_id,
      ARRAY['EXAM_CONTROLLER','PRINCIPAL_DIRECTOR','VICE_PRINCIPAL','EXAM_STAFF','FINANCE_CONTROLLER','FINANCE_CLERK']
    )
  )
  WITH CHECK (
    public.is_platform_admin() OR public.is_institution_admin(institution_id)
    OR public.has_institution_role(
      institution_id,
      ARRAY['EXAM_CONTROLLER','PRINCIPAL_DIRECTOR','VICE_PRINCIPAL','EXAM_STAFF','FINANCE_CONTROLLER','FINANCE_CLERK']
    )
  );

DROP POLICY IF EXISTS rem_items_select ON public.exam_remuneration_bill_items;
CREATE POLICY rem_items_select ON public.exam_remuneration_bill_items
  FOR SELECT TO authenticated
  USING (
    public.is_platform_staff() OR public.is_institution_admin(institution_id)
    OR public.has_institution_role(
      institution_id,
      ARRAY['EXAM_CONTROLLER','PRINCIPAL_DIRECTOR','VICE_PRINCIPAL','EXAM_STAFF','FINANCE_CONTROLLER','FINANCE_CLERK','MANAGEMENT_EXEC','TRUST_ADMIN']
    )
  );

-- Helper to ensure or fetch DRAFT bill for a payee in a cycle
CREATE OR REPLACE FUNCTION public._ensure_draft_remuneration_bill(
  p_institution_id uuid,
  p_exam_cycle_id uuid,
  p_payee_type text,
  p_staff_profile_id uuid,
  p_payee_key text,
  p_payee_code text,
  p_payee_name text,
  p_designation text,
  p_dept_or_college text,
  p_phone text,
  p_email text
)
RETURNS TABLE(bill_id uuid, created_new boolean)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_existing_id uuid;
  v_inst_code text;
  v_yr text := to_char(now(), 'YY');
  v_seq integer;
  v_bill_no text;
BEGIN
  SELECT id INTO v_existing_id
  FROM public.exam_remuneration_bills
  WHERE institution_id = p_institution_id
    AND exam_cycle_id = p_exam_cycle_id
    AND payee_key = p_payee_key
    AND status = 'DRAFT'
  ORDER BY created_at DESC
  LIMIT 1;

  IF v_existing_id IS NOT NULL THEN
    RETURN QUERY SELECT v_existing_id, false;
    RETURN;
  END IF;

  SELECT upper(regexp_replace(code, '[^A-Za-z0-9]', '', 'g'))
  INTO v_inst_code
  FROM public.institutions
  WHERE id = p_institution_id;

  INSERT INTO public.exam_remuneration_sequences (institution_id, year_suffix, last_seq)
  VALUES (p_institution_id, v_yr, 1)
  ON CONFLICT (institution_id, year_suffix)
  DO UPDATE SET last_seq = public.exam_remuneration_sequences.last_seq + 1
  RETURNING last_seq INTO v_seq;

  v_bill_no := format('REM-%s-%s-%s', left(COALESCE(v_inst_code, 'INST'), 6), v_yr, lpad(v_seq::text, 4, '0'));

  INSERT INTO public.exam_remuneration_bills (
    institution_id, exam_cycle_id, bill_number, payee_type, staff_profile_id, payee_key,
    payee_code, payee_name, designation, department_or_college, phone, email, status, created_by, updated_by
  )
  VALUES (
    p_institution_id, p_exam_cycle_id, v_bill_no, p_payee_type, p_staff_profile_id, p_payee_key,
    NULLIF(trim(COALESCE(p_payee_code, '')), ''), trim(p_payee_name),
    NULLIF(trim(COALESCE(p_designation, '')), ''), NULLIF(trim(COALESCE(p_dept_or_college, '')), ''),
    NULLIF(trim(COALESCE(p_phone, '')), ''), NULLIF(trim(COALESCE(p_email, '')), ''),
    'DRAFT', auth.uid(), auth.uid()
  )
  RETURNING id INTO v_existing_id;

  RETURN QUERY SELECT v_existing_id, true;
END;
$$;

REVOKE ALL ON FUNCTION public._ensure_draft_remuneration_bill(uuid,uuid,text,uuid,text,text,text,text,text,text,text) FROM PUBLIC, anon, authenticated;

-- RPC 1: Auto-Generate Remuneration Bills from Cycle Duties (Idempotent)
CREATE OR REPLACE FUNCTION public.generate_cycle_remuneration_bills_atomic(
  p_institution_id uuid,
  p_exam_cycle_id uuid
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_bills_created integer := 0;
  v_bills_updated integer := 0;
  v_lines_added integer := 0;
  v_new_total numeric(12,2) := 0;
  v_touched_bills uuid[] := ARRAY[]::uuid[];
  v_rate record;
  v_bill record;
  v_rec record;
  v_rate_code text;
  v_line_amt numeric(12,2);
  v_tada numeric(10,2);
  v_unit_rate numeric(10,2);
  v_eval_bundle_count integer := 0;
  v_bid uuid;
BEGIN
  IF auth.uid() IS NULL OR NOT (
    public.is_platform_admin() OR public.is_institution_admin(p_institution_id)
    OR public.has_institution_role(
      p_institution_id,
      ARRAY['EXAM_CONTROLLER','PRINCIPAL_DIRECTOR','VICE_PRINCIPAL','EXAM_STAFF','FINANCE_CONTROLLER']
    )
  ) THEN
    RAISE EXCEPTION 'Unauthorized: COE, Exam Staff, Principal, or Finance privileges required.';
  END IF;

  PERFORM public.seed_default_remuneration_rates(p_institution_id);

  -- 1. INVIGILATION DUTIES (exclude EXCUSED)
  FOR v_rec IN
    SELECT d.*, sp.phone AS sp_phone, sp.email AS sp_email
    FROM public.exam_invigilation_duties d
    LEFT JOIN public.staff_profiles sp ON sp.id = d.staff_profile_id
    WHERE d.institution_id = p_institution_id
      AND d.exam_cycle_id = p_exam_cycle_id
      AND d.status <> 'EXCUSED'
  LOOP
    v_rate_code := CASE v_rec.duty_role
      WHEN 'DCS' THEN 'INVIG_DCS'
      WHEN 'RELIEVER' THEN 'INVIG_RELIEVER'
      ELSE 'INVIG_ROOM'
    END;

    IF NOT EXISTS (
      SELECT 1 FROM public.exam_remuneration_bill_items
      WHERE exam_cycle_id = p_exam_cycle_id
        AND source_table = 'exam_invigilation_duties'
        AND source_ref_id = v_rec.id
        AND rate_code = v_rate_code
    ) THEN
      SELECT default_rate, ta_da_allowance INTO v_unit_rate, v_tada
      FROM public.exam_remuneration_rates
      WHERE institution_id = p_institution_id AND rate_code = v_rate_code;
      v_unit_rate := COALESCE(v_unit_rate, 350);
      v_tada := COALESCE(v_tada, 0);
      v_line_amt := round((v_unit_rate + v_tada)::numeric, 2);

      SELECT * INTO v_bill FROM public._ensure_draft_remuneration_bill(
        p_institution_id, p_exam_cycle_id, 'INTERNAL', v_rec.staff_profile_id,
        'STAFF:' || v_rec.staff_profile_id::text, v_rec.faculty_code, v_rec.faculty_name,
        v_rec.designation, v_rec.department_name, v_rec.sp_phone, v_rec.sp_email
      );

      INSERT INTO public.exam_remuneration_bill_items (
        bill_id, institution_id, exam_cycle_id, duty_category, rate_code, description,
        quantity, unit_rate, allowance_amount, line_total, source_table, source_ref_id
      ) VALUES (
        v_bill.bill_id, p_institution_id, p_exam_cycle_id, 'INVIGILATION', v_rate_code,
        format('%s duty on %s (%s)%s', v_rec.duty_role, v_rec.exam_date, v_rec.session_code,
          CASE WHEN v_rec.room_number IS NOT NULL THEN ' · Room ' || v_rec.room_number ELSE '' END),
        1, v_unit_rate, v_tada, v_line_amt, 'exam_invigilation_duties', v_rec.id
      );

      IF v_bill.created_new THEN v_bills_created := v_bills_created + 1;
      ELSIF NOT (v_bill.bill_id = ANY(v_touched_bills)) THEN v_bills_updated := v_bills_updated + 1; END IF;
      v_touched_bills := array_append(v_touched_bills, v_bill.bill_id);
      v_lines_added := v_lines_added + 1;
      v_new_total := v_new_total + v_line_amt;
    END IF;
  END LOOP;

  -- 2. SCRIPT EVALUATION (prefer actual evaluated exam_script_bundles; fallback to completed exam_evaluation_duties)
  SELECT COUNT(*) INTO v_eval_bundle_count
  FROM public.exam_script_bundles
  WHERE institution_id = p_institution_id
    AND exam_cycle_id = p_exam_cycle_id
    AND status IN ('EVALUATED', 'DECODED', 'LOCKED')
    AND script_count > 0
    AND (evaluator_staff_id IS NOT NULL OR NULLIF(trim(COALESCE(evaluator_name, '')), '') IS NOT NULL);

  IF v_eval_bundle_count > 0 THEN
    FOR v_rec IN
      SELECT b.*, sp.employee_code AS sp_code, sp.full_name AS sp_name, sp.designation AS sp_desig,
             COALESCE(sp.department_label, sp.branch_label) AS sp_dept, sp.phone AS sp_phone, sp.email AS sp_email
      FROM public.exam_script_bundles b
      LEFT JOIN public.staff_profiles sp ON sp.id = b.evaluator_staff_id
      WHERE b.institution_id = p_institution_id
        AND b.exam_cycle_id = p_exam_cycle_id
        AND b.status IN ('EVALUATED', 'DECODED', 'LOCKED')
        AND b.script_count > 0
        AND (b.evaluator_staff_id IS NOT NULL OR NULLIF(trim(COALESCE(b.evaluator_name, '')), '') IS NOT NULL)
    LOOP
      v_rate_code := CASE WHEN upper(COALESCE(v_rec.program_level, 'UG')) = 'PG' THEN 'EVAL_SCRIPT_PG' ELSE 'EVAL_SCRIPT_UG' END;

      IF NOT EXISTS (
        SELECT 1 FROM public.exam_remuneration_bill_items
        WHERE exam_cycle_id = p_exam_cycle_id
          AND source_table = 'exam_script_bundles'
          AND source_ref_id = v_rec.id
          AND rate_code = v_rate_code
      ) THEN
        SELECT default_rate, ta_da_allowance INTO v_unit_rate, v_tada
        FROM public.exam_remuneration_rates
        WHERE institution_id = p_institution_id AND rate_code = v_rate_code;
        v_unit_rate := COALESCE(v_unit_rate, 25);
        v_tada := COALESCE(v_tada, 0);
        v_line_amt := round((v_rec.script_count * v_unit_rate + v_tada)::numeric, 2);

        SELECT * INTO v_bill FROM public._ensure_draft_remuneration_bill(
          p_institution_id, p_exam_cycle_id,
          CASE WHEN v_rec.evaluator_staff_id IS NOT NULL THEN 'INTERNAL' ELSE 'EXTERNAL' END,
          v_rec.evaluator_staff_id,
          CASE WHEN v_rec.evaluator_staff_id IS NOT NULL THEN 'STAFF:' || v_rec.evaluator_staff_id::text
               ELSE 'EXT:' || upper(trim(v_rec.evaluator_name)) END,
          v_rec.sp_code, COALESCE(v_rec.sp_name, v_rec.evaluator_name),
          COALESCE(v_rec.sp_desig, 'Evaluator'), COALESCE(v_rec.sp_dept, v_rec.program_code),
          v_rec.sp_phone, v_rec.sp_email
        );

        INSERT INTO public.exam_remuneration_bill_items (
          bill_id, institution_id, exam_cycle_id, duty_category, rate_code, description,
          quantity, unit_rate, allowance_amount, line_total, source_table, source_ref_id
        ) VALUES (
          v_bill.bill_id, p_institution_id, p_exam_cycle_id, 'EVALUATION', v_rate_code,
          format('Script Valuation · %s · Bundle %s (%s scripts)', v_rec.effective_course_code, v_rec.bundle_code, v_rec.script_count),
          v_rec.script_count, v_unit_rate, v_tada, v_line_amt, 'exam_script_bundles', v_rec.id
        );

        IF v_bill.created_new THEN v_bills_created := v_bills_created + 1;
        ELSIF NOT (v_bill.bill_id = ANY(v_touched_bills)) THEN v_bills_updated := v_bills_updated + 1; END IF;
        v_touched_bills := array_append(v_touched_bills, v_bill.bill_id);
        v_lines_added := v_lines_added + 1;
        v_new_total := v_new_total + v_line_amt;
      END IF;
    END LOOP;
  ELSE
    FOR v_rec IN
      SELECT e.*, sp.phone AS sp_phone, sp.email AS sp_email
      FROM public.exam_evaluation_duties e
      LEFT JOIN public.staff_profiles sp ON sp.id = e.staff_profile_id
      WHERE e.institution_id = p_institution_id
        AND e.exam_cycle_id = p_exam_cycle_id
        AND e.status = 'COMPLETED'
        AND e.assigned_scripts_count > 0
    LOOP
      v_rate_code := 'EVAL_SCRIPT_UG';
      IF NOT EXISTS (
        SELECT 1 FROM public.exam_remuneration_bill_items
        WHERE exam_cycle_id = p_exam_cycle_id
          AND source_table = 'exam_evaluation_duties'
          AND source_ref_id = v_rec.id
          AND rate_code = v_rate_code
      ) THEN
        SELECT default_rate, ta_da_allowance INTO v_unit_rate, v_tada
        FROM public.exam_remuneration_rates
        WHERE institution_id = p_institution_id AND rate_code = v_rate_code;
        v_unit_rate := COALESCE(v_unit_rate, 25);
        v_tada := COALESCE(v_tada, 0);
        v_line_amt := round((v_rec.assigned_scripts_count * v_unit_rate + v_tada)::numeric, 2);

        SELECT * INTO v_bill FROM public._ensure_draft_remuneration_bill(
          p_institution_id, p_exam_cycle_id, 'INTERNAL', v_rec.staff_profile_id,
          'STAFF:' || v_rec.staff_profile_id::text, v_rec.faculty_code, v_rec.faculty_name,
          v_rec.designation, v_rec.department_name, v_rec.sp_phone, v_rec.sp_email
        );

        INSERT INTO public.exam_remuneration_bill_items (
          bill_id, institution_id, exam_cycle_id, duty_category, rate_code, description,
          quantity, unit_rate, allowance_amount, line_total, source_table, source_ref_id
        ) VALUES (
          v_bill.bill_id, p_institution_id, p_exam_cycle_id, 'EVALUATION', v_rate_code,
          format('FIFO Valuation · %s (%s scripts / %s bundles)', v_rec.course_code, v_rec.assigned_scripts_count, v_rec.assigned_bundles_count),
          v_rec.assigned_scripts_count, v_unit_rate, v_tada, v_line_amt, 'exam_evaluation_duties', v_rec.id
        );

        IF v_bill.created_new THEN v_bills_created := v_bills_created + 1;
        ELSIF NOT (v_bill.bill_id = ANY(v_touched_bills)) THEN v_bills_updated := v_bills_updated + 1; END IF;
        v_touched_bills := array_append(v_touched_bills, v_bill.bill_id);
        v_lines_added := v_lines_added + 1;
        v_new_total := v_new_total + v_line_amt;
      END IF;
    END LOOP;
  END IF;

  -- 3. LAB PRACTICAL EXAMINERS & ATTENDERS
  FOR v_rec IN
    SELECT lb.*, sp.employee_code AS sp_code, sp.designation AS sp_desig,
           COALESCE(sp.department_label, sp.branch_label) AS sp_dept, sp.phone AS sp_phone, sp.email AS sp_email
    FROM public.lab_exam_batches lb
    LEFT JOIN public.staff_profiles sp ON sp.id = lb.internal_examiner_id
    WHERE lb.institution_id = p_institution_id
      AND lb.exam_cycle_id = p_exam_cycle_id
      AND lb.status IN ('PUBLISHED', 'MARKS_ENTERED', 'LOCKED')
      AND lb.student_count > 0
  LOOP
    -- 3a. Internal Lab Examiner
    IF (v_rec.internal_examiner_id IS NOT NULL OR NULLIF(trim(COALESCE(v_rec.internal_examiner_name, '')), '') IS NOT NULL)
       AND NOT EXISTS (
         SELECT 1 FROM public.exam_remuneration_bill_items
         WHERE exam_cycle_id = p_exam_cycle_id AND source_table = 'lab_exam_batches'
           AND source_ref_id = v_rec.id AND rate_code = 'LAB_INTERNAL'
       ) THEN
      SELECT default_rate, ta_da_allowance INTO v_unit_rate, v_tada
      FROM public.exam_remuneration_rates WHERE institution_id = p_institution_id AND rate_code = 'LAB_INTERNAL';
      v_unit_rate := COALESCE(v_unit_rate, 25); v_tada := COALESCE(v_tada, 0);
      v_line_amt := round((v_rec.student_count * v_unit_rate + v_tada)::numeric, 2);

      SELECT * INTO v_bill FROM public._ensure_draft_remuneration_bill(
        p_institution_id, p_exam_cycle_id, 'INTERNAL', v_rec.internal_examiner_id,
        CASE WHEN v_rec.internal_examiner_id IS NOT NULL THEN 'STAFF:' || v_rec.internal_examiner_id::text
             ELSE 'INTLAB:' || upper(trim(v_rec.internal_examiner_name)) END,
        v_rec.sp_code, COALESCE(v_rec.internal_examiner_name, 'Internal Examiner'),
        COALESCE(v_rec.sp_desig, 'Internal Examiner'), v_rec.sp_dept, v_rec.sp_phone, v_rec.sp_email
      );

      INSERT INTO public.exam_remuneration_bill_items (
        bill_id, institution_id, exam_cycle_id, duty_category, rate_code, description,
        quantity, unit_rate, allowance_amount, line_total, source_table, source_ref_id
      ) VALUES (
        v_bill.bill_id, p_institution_id, p_exam_cycle_id, 'LAB_EXAM', 'LAB_INTERNAL',
        format('Lab Internal Examiner · %s Batch %s on %s (%s students)', v_rec.course_code, v_rec.batch_code, v_rec.exam_date, v_rec.student_count),
        v_rec.student_count, v_unit_rate, v_tada, v_line_amt, 'lab_exam_batches', v_rec.id
      );

      IF v_bill.created_new THEN v_bills_created := v_bills_created + 1;
      ELSIF NOT (v_bill.bill_id = ANY(v_touched_bills)) THEN v_bills_updated := v_bills_updated + 1; END IF;
      v_touched_bills := array_append(v_touched_bills, v_bill.bill_id);
      v_lines_added := v_lines_added + 1;
      v_new_total := v_new_total + v_line_amt;
    END IF;

    -- 3b. External Lab Examiner
    IF NULLIF(trim(COALESCE(v_rec.external_examiner_name, '')), '') IS NOT NULL
       AND NOT EXISTS (
         SELECT 1 FROM public.exam_remuneration_bill_items
         WHERE exam_cycle_id = p_exam_cycle_id AND source_table = 'lab_exam_batches'
           AND source_ref_id = v_rec.id AND rate_code = 'LAB_EXTERNAL'
       ) THEN
      SELECT default_rate, ta_da_allowance INTO v_unit_rate, v_tada
      FROM public.exam_remuneration_rates WHERE institution_id = p_institution_id AND rate_code = 'LAB_EXTERNAL';
      v_unit_rate := COALESCE(v_unit_rate, 30); v_tada := COALESCE(v_tada, 500);
      v_line_amt := round((v_rec.student_count * v_unit_rate + v_tada)::numeric, 2);

      SELECT * INTO v_bill FROM public._ensure_draft_remuneration_bill(
        p_institution_id, p_exam_cycle_id, 'EXTERNAL', NULL,
        'EXT:' || upper(trim(v_rec.external_examiner_name)) || ':' || COALESCE(trim(v_rec.external_examiner_mobile), ''),
        NULL, v_rec.external_examiner_name, 'External Examiner',
        COALESCE(v_rec.external_examiner_college, 'External College'), v_rec.external_examiner_mobile, NULL
      );

      INSERT INTO public.exam_remuneration_bill_items (
        bill_id, institution_id, exam_cycle_id, duty_category, rate_code, description,
        quantity, unit_rate, allowance_amount, line_total, source_table, source_ref_id
      ) VALUES (
        v_bill.bill_id, p_institution_id, p_exam_cycle_id, 'LAB_EXAM', 'LAB_EXTERNAL',
        format('Lab External Examiner · %s Batch %s on %s (%s students)', v_rec.course_code, v_rec.batch_code, v_rec.exam_date, v_rec.student_count),
        v_rec.student_count, v_unit_rate, v_tada, v_line_amt, 'lab_exam_batches', v_rec.id
      );

      IF v_bill.created_new THEN v_bills_created := v_bills_created + 1;
      ELSIF NOT (v_bill.bill_id = ANY(v_touched_bills)) THEN v_bills_updated := v_bills_updated + 1; END IF;
      v_touched_bills := array_append(v_touched_bills, v_bill.bill_id);
      v_lines_added := v_lines_added + 1;
      v_new_total := v_new_total + v_line_amt;
    END IF;

    -- 3c. Lab Attender
    IF NULLIF(trim(COALESCE(v_rec.lab_attender_name, '')), '') IS NOT NULL
       AND NOT EXISTS (
         SELECT 1 FROM public.exam_remuneration_bill_items
         WHERE exam_cycle_id = p_exam_cycle_id AND source_table = 'lab_exam_batches'
           AND source_ref_id = v_rec.id AND rate_code = 'LAB_ATTENDER'
       ) THEN
      SELECT default_rate, ta_da_allowance INTO v_unit_rate, v_tada
      FROM public.exam_remuneration_rates WHERE institution_id = p_institution_id AND rate_code = 'LAB_ATTENDER';
      v_unit_rate := COALESCE(v_unit_rate, 10); v_tada := COALESCE(v_tada, 0);
      v_line_amt := round((v_rec.student_count * v_unit_rate + v_tada)::numeric, 2);

      SELECT * INTO v_bill FROM public._ensure_draft_remuneration_bill(
        p_institution_id, p_exam_cycle_id, 'INTERNAL', NULL,
        'ATTENDER:' || upper(trim(v_rec.lab_attender_name)),
        NULL, v_rec.lab_attender_name, 'Lab Attender', v_rec.course_code, NULL, NULL
      );

      INSERT INTO public.exam_remuneration_bill_items (
        bill_id, institution_id, exam_cycle_id, duty_category, rate_code, description,
        quantity, unit_rate, allowance_amount, line_total, source_table, source_ref_id
      ) VALUES (
        v_bill.bill_id, p_institution_id, p_exam_cycle_id, 'LAB_EXAM', 'LAB_ATTENDER',
        format('Lab Attender · %s Batch %s on %s (%s students)', v_rec.course_code, v_rec.batch_code, v_rec.exam_date, v_rec.student_count),
        v_rec.student_count, v_unit_rate, v_tada, v_line_amt, 'lab_exam_batches', v_rec.id
      );

      IF v_bill.created_new THEN v_bills_created := v_bills_created + 1;
      ELSIF NOT (v_bill.bill_id = ANY(v_touched_bills)) THEN v_bills_updated := v_bills_updated + 1; END IF;
      v_touched_bills := array_append(v_touched_bills, v_bill.bill_id);
      v_lines_added := v_lines_added + 1;
      v_new_total := v_new_total + v_line_amt;
    END IF;
  END LOOP;

  -- 4. BOE SEE QUESTION PAPER SETTERS (received papers)
  FOR v_rec IN
    SELECT *
    FROM public.boe_nominations
    WHERE institution_id = p_institution_id
      AND exam_cycle_id = p_exam_cycle_id
      AND is_selected = true
      AND is_received = true
  LOOP
    v_rate_code := CASE WHEN v_rec.faculty_type = 'External' THEN 'QP_SETTER_EXT' ELSE 'QP_SETTER_INT' END;
    IF NOT EXISTS (
      SELECT 1 FROM public.exam_remuneration_bill_items
      WHERE exam_cycle_id = p_exam_cycle_id
        AND source_table = 'boe_nominations'
        AND source_ref_id = v_rec.id
        AND rate_code = v_rate_code
    ) THEN
      SELECT default_rate, ta_da_allowance INTO v_unit_rate, v_tada
      FROM public.exam_remuneration_rates WHERE institution_id = p_institution_id AND rate_code = v_rate_code;
      v_unit_rate := COALESCE(v_unit_rate, 1000); v_tada := COALESCE(v_tada, 0);
      v_line_amt := round((v_unit_rate + v_tada)::numeric, 2);

      SELECT * INTO v_bill FROM public._ensure_draft_remuneration_bill(
        p_institution_id, p_exam_cycle_id,
        CASE WHEN v_rec.faculty_type = 'External' THEN 'EXTERNAL' ELSE 'INTERNAL' END,
        v_rec.staff_profile_id,
        CASE WHEN v_rec.staff_profile_id IS NOT NULL THEN 'STAFF:' || v_rec.staff_profile_id::text
             ELSE 'EXT:' || upper(trim(v_rec.setter_name)) || ':' || COALESCE(trim(v_rec.mobile), '') END,
        v_rec.faculty_code, v_rec.setter_name, v_rec.designation,
        COALESCE(NULLIF(trim(v_rec.college_name), ''), v_rec.department_name),
        v_rec.mobile, v_rec.email
      );

      INSERT INTO public.exam_remuneration_bill_items (
        bill_id, institution_id, exam_cycle_id, duty_category, rate_code, description,
        quantity, unit_rate, allowance_amount, line_total, source_table, source_ref_id
      ) VALUES (
        v_bill.bill_id, p_institution_id, p_exam_cycle_id, 'QP_SETTING', v_rate_code,
        format('SEE Question Paper Setting (%s) · %s', v_rec.faculty_type, v_rec.course_code),
        1, v_unit_rate, v_tada, v_line_amt, 'boe_nominations', v_rec.id
      );

      IF v_bill.created_new THEN v_bills_created := v_bills_created + 1;
      ELSIF NOT (v_bill.bill_id = ANY(v_touched_bills)) THEN v_bills_updated := v_bills_updated + 1; END IF;
      v_touched_bills := array_append(v_touched_bills, v_bill.bill_id);
      v_lines_added := v_lines_added + 1;
      v_new_total := v_new_total + v_line_amt;
    END IF;
  END LOOP;

  -- Recompute totals on all touched bills
  FOR v_bid IN SELECT DISTINCT unnest(v_touched_bills) LOOP
    UPDATE public.exam_remuneration_bills b
    SET
      gross_amount = COALESCE((SELECT SUM(quantity * unit_rate) FROM public.exam_remuneration_bill_items WHERE bill_id = b.id), 0),
      allowance_amount = COALESCE((SELECT SUM(allowance_amount) FROM public.exam_remuneration_bill_items WHERE bill_id = b.id), 0),
      net_payable = GREATEST(
        0,
        COALESCE((SELECT SUM(line_total) FROM public.exam_remuneration_bill_items WHERE bill_id = b.id), 0) - COALESCE(b.deduction_amount, 0)
      ),
      updated_by = auth.uid(),
      updated_at = timezone('utc'::text, now())
    WHERE b.id = v_bid;
  END LOOP;

  RETURN jsonb_build_object(
    'bills_created', v_bills_created,
    'bills_updated', v_bills_updated,
    'lines_added', v_lines_added,
    'total_new_amount', v_new_total
  );
END;
$$;

-- RPC 2: Add Ad-Hoc Manual Line to a DRAFT Bill
CREATE OR REPLACE FUNCTION public.add_manual_remuneration_line_atomic(
  p_bill_id uuid,
  p_duty_category text,
  p_description text,
  p_quantity numeric,
  p_unit_rate numeric,
  p_allowance_amount numeric DEFAULT 0
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_bill public.exam_remuneration_bills%ROWTYPE;
  v_line_total numeric(12,2);
BEGIN
  SELECT * INTO v_bill FROM public.exam_remuneration_bills WHERE id = p_bill_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Remuneration bill not found'; END IF;
  IF v_bill.status <> 'DRAFT' THEN RAISE EXCEPTION 'Manual lines can only be added to DRAFT bills'; END IF;

  IF NOT (
    public.is_platform_admin() OR public.is_institution_admin(v_bill.institution_id)
    OR public.has_institution_role(v_bill.institution_id, ARRAY['EXAM_CONTROLLER','PRINCIPAL_DIRECTOR','EXAM_STAFF','FINANCE_CONTROLLER'])
  ) THEN
    RAISE EXCEPTION 'Unauthorized to edit remuneration bill items';
  END IF;

  v_line_total := round((GREATEST(0.01, p_quantity) * GREATEST(0, p_unit_rate) + GREATEST(0, COALESCE(p_allowance_amount, 0)))::numeric, 2);

  INSERT INTO public.exam_remuneration_bill_items (
    bill_id, institution_id, exam_cycle_id, duty_category, rate_code, description,
    quantity, unit_rate, allowance_amount, line_total
  ) VALUES (
    v_bill.id, v_bill.institution_id, v_bill.exam_cycle_id,
    COALESCE(p_duty_category, 'OTHER'), 'MISC_EXAM_DUTY', trim(p_description),
    GREATEST(0.01, p_quantity), GREATEST(0, p_unit_rate), GREATEST(0, COALESCE(p_allowance_amount, 0)), v_line_total
  );

  UPDATE public.exam_remuneration_bills b
  SET
    gross_amount = COALESCE((SELECT SUM(quantity * unit_rate) FROM public.exam_remuneration_bill_items WHERE bill_id = b.id), 0),
    allowance_amount = COALESCE((SELECT SUM(allowance_amount) FROM public.exam_remuneration_bill_items WHERE bill_id = b.id), 0),
    net_payable = GREATEST(
      0,
      COALESCE((SELECT SUM(line_total) FROM public.exam_remuneration_bill_items WHERE bill_id = b.id), 0) - COALESCE(b.deduction_amount, 0)
    ),
    updated_by = auth.uid(),
    updated_at = timezone('utc'::text, now())
  WHERE b.id = v_bill.id;

  RETURN jsonb_build_object('bill_id', v_bill.id, 'line_total', v_line_total);
END;
$$;

-- RPC 3: Governance Status Transition (COE Verify -> Finance Approve -> Mark Paid)
CREATE OR REPLACE FUNCTION public.update_remuneration_bill_status_atomic(
  p_bill_id uuid,
  p_action text,
  p_payment_mode text DEFAULT NULL,
  p_payment_reference text DEFAULT NULL,
  p_deduction_amount numeric DEFAULT NULL,
  p_remarks text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_bill public.exam_remuneration_bills%ROWTYPE;
  v_ded numeric(12,2);
  v_next_status text;
  v_net numeric(12,2);
BEGIN
  SELECT * INTO v_bill FROM public.exam_remuneration_bills WHERE id = p_bill_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Remuneration bill not found'; END IF;

  v_ded := GREATEST(0, COALESCE(p_deduction_amount, v_bill.deduction_amount, 0));
  v_net := GREATEST(0, round((v_bill.gross_amount + v_bill.allowance_amount - v_ded)::numeric, 2));

  IF upper(p_action) = 'VERIFY' THEN
    IF NOT (
      public.is_platform_admin() OR public.is_institution_admin(v_bill.institution_id)
      OR public.has_institution_role(v_bill.institution_id, ARRAY['EXAM_CONTROLLER','PRINCIPAL_DIRECTOR','VICE_PRINCIPAL'])
    ) THEN RAISE EXCEPTION 'Unauthorized: COE or Principal privileges required to verify bills.'; END IF;
    v_next_status := 'COE_VERIFIED';
    UPDATE public.exam_remuneration_bills
    SET status = v_next_status, deduction_amount = v_ded, net_payable = v_net,
        verified_by = auth.uid(), verified_at = timezone('utc'::text, now()),
        remarks = COALESCE(NULLIF(trim(COALESCE(p_remarks, '')), ''), remarks),
        updated_by = auth.uid(), updated_at = timezone('utc'::text, now())
    WHERE id = v_bill.id;

  ELSIF upper(p_action) = 'APPROVE' THEN
    IF NOT (
      public.is_platform_admin() OR public.is_institution_admin(v_bill.institution_id)
      OR public.has_institution_role(v_bill.institution_id, ARRAY['PRINCIPAL_DIRECTOR','VICE_PRINCIPAL','FINANCE_CONTROLLER'])
    ) THEN RAISE EXCEPTION 'Unauthorized: Finance Controller or Principal privileges required to approve payout.'; END IF;
    v_next_status := 'FINANCE_APPROVED';
    UPDATE public.exam_remuneration_bills
    SET status = v_next_status, deduction_amount = v_ded, net_payable = v_net,
        approved_by = auth.uid(), approved_at = timezone('utc'::text, now()),
        remarks = COALESCE(NULLIF(trim(COALESCE(p_remarks, '')), ''), remarks),
        updated_by = auth.uid(), updated_at = timezone('utc'::text, now())
    WHERE id = v_bill.id;

  ELSIF upper(p_action) = 'MARK_PAID' THEN
    IF NOT (
      public.is_platform_admin() OR public.is_institution_admin(v_bill.institution_id)
      OR public.has_institution_role(v_bill.institution_id, ARRAY['FINANCE_CONTROLLER','FINANCE_CLERK'])
    ) THEN RAISE EXCEPTION 'Unauthorized: Finance / Accounts privileges required to mark bills paid.'; END IF;
    IF v_bill.status <> 'FINANCE_APPROVED' THEN
      RAISE EXCEPTION 'Bill must be FINANCE_APPROVED before marking PAID.';
    END IF;
    IF NULLIF(trim(COALESCE(p_payment_reference, '')), '') IS NULL THEN
      RAISE EXCEPTION 'Payment reference / UTR is required to settle a bill.';
    END IF;
    v_next_status := 'PAID';
    UPDATE public.exam_remuneration_bills
    SET status = v_next_status,
        payment_mode = COALESCE(NULLIF(trim(COALESCE(p_payment_mode, '')), ''), 'NEFT'),
        payment_reference = trim(p_payment_reference),
        paid_by = auth.uid(), paid_at = timezone('utc'::text, now()),
        updated_by = auth.uid(), updated_at = timezone('utc'::text, now())
    WHERE id = v_bill.id;

  ELSIF upper(p_action) = 'REOPEN' THEN
    IF NOT (
      public.is_platform_admin() OR public.is_institution_admin(v_bill.institution_id)
      OR public.has_institution_role(v_bill.institution_id, ARRAY['EXAM_CONTROLLER','PRINCIPAL_DIRECTOR','FINANCE_CONTROLLER'])
    ) THEN RAISE EXCEPTION 'Unauthorized to reopen bill.'; END IF;
    IF v_bill.status = 'PAID' THEN RAISE EXCEPTION 'Cannot reopen a PAID bill.'; END IF;
    v_next_status := 'DRAFT';
    UPDATE public.exam_remuneration_bills
    SET status = v_next_status, updated_by = auth.uid(), updated_at = timezone('utc'::text, now())
    WHERE id = v_bill.id;

  ELSE
    RAISE EXCEPTION 'Unsupported action: %', p_action;
  END IF;

  RETURN jsonb_build_object('bill_id', v_bill.id, 'status', v_next_status, 'net_payable', v_net);
END;
$$;

COMMIT;
