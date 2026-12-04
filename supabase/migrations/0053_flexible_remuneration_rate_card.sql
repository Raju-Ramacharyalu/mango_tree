-- =============================================================================
-- Migration 0053: Flexible Examination Remuneration Rate Card Engine
-- Adds UG/PG & cycle-type scoping, minimum guarantee floors, optional caps,
-- per-day / per-visit TA/DA deduplication, custom institutional rate heads,
-- and rate-card-aware manual bill line additions.
-- =============================================================================

BEGIN;

ALTER TABLE public.exam_remuneration_rates
  ADD COLUMN IF NOT EXISTS program_level text NOT NULL DEFAULT 'ALL',
  ADD COLUMN IF NOT EXISTS cycle_type text NOT NULL DEFAULT 'ALL',
  ADD COLUMN IF NOT EXISTS min_amount numeric(10,2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS max_amount numeric(10,2),
  ADD COLUMN IF NOT EXISTS allowance_basis text NOT NULL DEFAULT 'PER_LINE',
  ADD COLUMN IF NOT EXISTS is_system boolean NOT NULL DEFAULT false;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'exam_remuneration_rates_program_level_check') THEN
    ALTER TABLE public.exam_remuneration_rates
      ADD CONSTRAINT exam_remuneration_rates_program_level_check
      CHECK (program_level IN ('ALL', 'UG', 'PG'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'exam_remuneration_rates_cycle_type_check') THEN
    ALTER TABLE public.exam_remuneration_rates
      ADD CONSTRAINT exam_remuneration_rates_cycle_type_check
      CHECK (cycle_type IN ('ALL', 'REGULAR', 'SUPPLEMENTARY', 'SUMMER', 'ODE'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'exam_remuneration_rates_min_amount_check') THEN
    ALTER TABLE public.exam_remuneration_rates
      ADD CONSTRAINT exam_remuneration_rates_min_amount_check
      CHECK (min_amount >= 0);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'exam_remuneration_rates_max_amount_check') THEN
    ALTER TABLE public.exam_remuneration_rates
      ADD CONSTRAINT exam_remuneration_rates_max_amount_check
      CHECK (max_amount IS NULL OR max_amount >= 0);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'exam_remuneration_rates_allowance_basis_check') THEN
    ALTER TABLE public.exam_remuneration_rates
      ADD CONSTRAINT exam_remuneration_rates_allowance_basis_check
      CHECK (allowance_basis IN ('PER_LINE', 'PER_DAY', 'PER_VISIT'));
  END IF;
END;
$$;

ALTER TABLE public.exam_remuneration_bill_items
  ADD COLUMN IF NOT EXISTS duty_date date;

CREATE INDEX IF NOT EXISTS idx_rem_items_bill_date
  ON public.exam_remuneration_bill_items (bill_id, duty_date)
  WHERE duty_date IS NOT NULL;

-- Backfill system flags, program levels, sensible min floors & PER_DAY DA on existing 0052 rows
UPDATE public.exam_remuneration_rates
SET is_system = true
WHERE rate_code IN (
  'INVIG_DCS','INVIG_RELIEVER','INVIG_ROOM',
  'EVAL_SCRIPT_UG','EVAL_SCRIPT_PG',
  'LAB_INTERNAL','LAB_EXTERNAL','LAB_ATTENDER',
  'QP_SETTER_INT','QP_SETTER_EXT','MISC_EXAM_DUTY'
);

UPDATE public.exam_remuneration_rates
SET program_level = 'UG'
WHERE rate_code IN ('EVAL_SCRIPT_UG', 'LAB_INTERNAL', 'LAB_EXTERNAL', 'QP_SETTER_INT', 'QP_SETTER_EXT')
  AND program_level = 'ALL';

UPDATE public.exam_remuneration_rates
SET program_level = 'PG'
WHERE rate_code = 'EVAL_SCRIPT_PG' AND program_level = 'ALL';

UPDATE public.exam_remuneration_rates
SET allowance_basis = 'PER_DAY',
    min_amount = CASE WHEN min_amount = 0 THEN 500 ELSE min_amount END
WHERE rate_code = 'LAB_EXTERNAL' AND allowance_basis = 'PER_LINE';

UPDATE public.exam_remuneration_rates
SET min_amount = CASE WHEN min_amount = 0 THEN 400 ELSE min_amount END
WHERE rate_code = 'LAB_INTERNAL' AND min_amount = 0;

-- Expand default rate seeder with common autonomous/degree college heads
CREATE OR REPLACE FUNCTION public.seed_default_remuneration_rates(p_institution_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  INSERT INTO public.exam_remuneration_rates (
    institution_id, duty_category, rate_code, label, unit_label,
    program_level, cycle_type, default_rate, min_amount, max_amount,
    ta_da_allowance, allowance_basis, is_system
  )
  VALUES
    (p_institution_id, 'INVIGILATION', 'INVIG_CS', 'Chief Superintendent (CS)', 'per session', 'ALL', 'ALL', 800, 0, NULL, 0, 'PER_DAY', false),
    (p_institution_id, 'INVIGILATION', 'INVIG_DCS', 'Deputy Chief Superintendent (DCS)', 'per session', 'ALL', 'ALL', 600, 0, NULL, 0, 'PER_LINE', true),
    (p_institution_id, 'INVIGILATION', 'INVIG_RELIEVER', 'Reliever Invigilation Duty', 'per session', 'ALL', 'ALL', 400, 0, NULL, 0, 'PER_LINE', true),
    (p_institution_id, 'INVIGILATION', 'INVIG_ROOM', 'Room Invigilator Duty', 'per session', 'ALL', 'ALL', 350, 0, NULL, 0, 'PER_LINE', true),
    (p_institution_id, 'EVALUATION', 'EVAL_SCRIPT_UG', 'UG Answer Script Valuation', 'per script', 'UG', 'ALL', 25, 0, NULL, 0, 'PER_LINE', true),
    (p_institution_id, 'EVALUATION', 'EVAL_SCRIPT_PG', 'PG Answer Script Valuation', 'per script', 'PG', 'ALL', 35, 0, NULL, 0, 'PER_LINE', true),
    (p_institution_id, 'EVALUATION', 'EVAL_REVAL_SCRIPT', 'Revaluation / Third Valuation Script', 'per script', 'ALL', 'ALL', 30, 0, NULL, 0, 'PER_LINE', false),
    (p_institution_id, 'LAB_EXAM', 'LAB_INTERNAL', 'UG Lab Practical — Internal Examiner', 'per student', 'UG', 'ALL', 25, 400, NULL, 0, 'PER_DAY', true),
    (p_institution_id, 'LAB_EXAM', 'LAB_EXTERNAL', 'UG Lab Practical — External Examiner', 'per student', 'UG', 'ALL', 30, 500, NULL, 500, 'PER_DAY', true),
    (p_institution_id, 'LAB_EXAM', 'LAB_PG_INTERNAL', 'PG Lab Practical — Internal Examiner', 'per student', 'PG', 'ALL', 30, 500, NULL, 0, 'PER_DAY', false),
    (p_institution_id, 'LAB_EXAM', 'LAB_PG_EXTERNAL', 'PG Lab Practical — External Examiner', 'per student', 'PG', 'ALL', 40, 600, NULL, 500, 'PER_DAY', false),
    (p_institution_id, 'LAB_EXAM', 'LAB_ATTENDER', 'Lab Practical — Lab Attender / Tech Staff', 'per student', 'ALL', 'ALL', 10, 150, NULL, 0, 'PER_DAY', true),
    (p_institution_id, 'QP_SETTING', 'QP_SETTER_INT', 'UG SEE Question Paper Setting (Internal)', 'per paper', 'UG', 'ALL', 1000, 0, NULL, 0, 'PER_LINE', true),
    (p_institution_id, 'QP_SETTING', 'QP_SETTER_EXT', 'UG SEE Question Paper Setting (External)', 'per paper', 'UG', 'ALL', 1500, 0, NULL, 0, 'PER_LINE', true),
    (p_institution_id, 'QP_SETTING', 'QP_SETTER_PG_INT', 'PG SEE Question Paper Setting (Internal)', 'per paper', 'PG', 'ALL', 1200, 0, NULL, 0, 'PER_LINE', false),
    (p_institution_id, 'QP_SETTING', 'QP_SETTER_PG_EXT', 'PG SEE Question Paper Setting (External)', 'per paper', 'PG', 'ALL', 2000, 0, NULL, 0, 'PER_LINE', false),
    (p_institution_id, 'QP_SETTING', 'QP_SCRUTINY', 'BOE Chair / QP Scrutiny & Proofing', 'per paper', 'ALL', 'ALL', 500, 0, NULL, 0, 'PER_LINE', false),
    (p_institution_id, 'QP_SETTING', 'QP_SCHEME', 'Scheme of Valuation Preparation', 'per paper', 'ALL', 'ALL', 500, 0, NULL, 0, 'PER_LINE', false),
    (p_institution_id, 'OTHER', 'PROJECT_VIVA_INT', 'Project / Internship Viva — Internal', 'per student', 'ALL', 'ALL', 100, 500, NULL, 0, 'PER_DAY', false),
    (p_institution_id, 'OTHER', 'PROJECT_VIVA_EXT', 'Project / Internship Viva — External', 'per student', 'ALL', 'ALL', 150, 750, NULL, 500, 'PER_DAY', false),
    (p_institution_id, 'OTHER', 'EXAM_OFFICE_STAFF', 'Exam Office Staff / Coding / Squad Duty', 'per session', 'ALL', 'ALL', 250, 0, NULL, 0, 'PER_LINE', false),
    (p_institution_id, 'OTHER', 'MISC_EXAM_DUTY', 'Moderation / General Exam Duty', 'per unit', 'ALL', 'ALL', 500, 0, NULL, 0, 'PER_LINE', true)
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

-- Helper: resolve active rate row preferring exact level/code + cycle_type override
CREATE OR REPLACE FUNCTION public._resolve_remuneration_rate(
  p_institution_id uuid,
  p_preferred_code text,
  p_fallback_code text,
  p_cycle_type text DEFAULT 'ALL'
)
RETURNS TABLE(
  rate_code text,
  default_rate numeric,
  min_amount numeric,
  max_amount numeric,
  ta_da_allowance numeric,
  allowance_basis text
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT r.rate_code, r.default_rate, r.min_amount, r.max_amount, r.ta_da_allowance, r.allowance_basis
  FROM public.exam_remuneration_rates r
  WHERE r.institution_id = p_institution_id
    AND r.is_active = true
    AND r.rate_code IN (p_preferred_code, p_fallback_code)
    AND r.cycle_type IN (p_cycle_type, 'ALL')
  ORDER BY
    (r.rate_code = p_preferred_code) DESC,
    (r.cycle_type = p_cycle_type) DESC,
    r.updated_at DESC
  LIMIT 1;
$$;

REVOKE ALL ON FUNCTION public._resolve_remuneration_rate(uuid,text,text,text) FROM PUBLIC, anon, authenticated;

-- Helper: compute line pay honoring min_amount floor, max_amount cap, and PER_DAY / PER_VISIT TA/DA deduplication
CREATE OR REPLACE FUNCTION public._compute_remuneration_line(
  p_bill_id uuid,
  p_duty_category text,
  p_duty_date date,
  p_qty numeric,
  p_unit_rate numeric,
  p_min_amount numeric,
  p_max_amount numeric,
  p_ta_da numeric,
  p_allowance_basis text
)
RETURNS TABLE(effective_pay numeric, effective_tada numeric, line_total numeric, min_applied boolean)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_base numeric(12,2);
  v_pay numeric(12,2);
  v_tada numeric(10,2) := GREATEST(0, COALESCE(p_ta_da, 0));
  v_min_hit boolean := false;
BEGIN
  v_base := round((GREATEST(0, COALESCE(p_qty, 0)) * GREATEST(0, COALESCE(p_unit_rate, 0)))::numeric, 2);
  v_pay := v_base;

  IF COALESCE(p_min_amount, 0) > 0 AND v_pay < p_min_amount THEN
    v_pay := round(p_min_amount::numeric, 2);
    v_min_hit := true;
  END IF;

  IF p_max_amount IS NOT NULL AND p_max_amount > 0 AND v_pay > p_max_amount THEN
    v_pay := round(p_max_amount::numeric, 2);
  END IF;

  IF v_tada > 0 THEN
    IF p_allowance_basis = 'PER_DAY' AND p_duty_date IS NOT NULL THEN
      IF EXISTS (
        SELECT 1 FROM public.exam_remuneration_bill_items
        WHERE bill_id = p_bill_id
          AND duty_date = p_duty_date
          AND allowance_amount > 0
      ) THEN
        v_tada := 0;
      END IF;
    ELSIF p_allowance_basis = 'PER_VISIT' THEN
      IF EXISTS (
        SELECT 1 FROM public.exam_remuneration_bill_items
        WHERE bill_id = p_bill_id
          AND duty_category = p_duty_category
          AND allowance_amount > 0
      ) THEN
        v_tada := 0;
      END IF;
    END IF;
  END IF;

  RETURN QUERY SELECT v_pay, v_tada, round((v_pay + v_tada)::numeric, 2), v_min_hit;
END;
$$;

REVOKE ALL ON FUNCTION public._compute_remuneration_line(uuid,text,date,numeric,numeric,numeric,numeric,numeric,text) FROM PUBLIC, anon, authenticated;

-- Upgrade Auto-Generator RPC to enforce floors/caps, UG/PG & cycle matching, and PER_DAY TA/DA dedup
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
  v_cycle record;
  v_cycle_type text := 'REGULAR';
  v_cycle_level text := 'UG';
  v_rate record;
  v_calc record;
  v_bill record;
  v_rec record;
  v_pref_code text;
  v_fall_code text;
  v_eval_bundle_count integer := 0;
  v_bid uuid;
  v_desc text;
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

  SELECT cycle_type, program_level INTO v_cycle
  FROM public.exam_cycles
  WHERE id = p_exam_cycle_id AND institution_id = p_institution_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Exam cycle not found for this institution.';
  END IF;

  v_cycle_type := CASE
    WHEN upper(COALESCE(v_cycle.cycle_type, '')) LIKE '%ODE%' OR upper(COALESCE(v_cycle.cycle_type, '')) LIKE '%DEMAND%' THEN 'ODE'
    WHEN upper(COALESCE(v_cycle.cycle_type, '')) LIKE '%SUPP%' THEN 'SUPPLEMENTARY'
    WHEN upper(COALESCE(v_cycle.cycle_type, '')) LIKE '%SUMMER%' THEN 'SUMMER'
    ELSE 'REGULAR'
  END;
  v_cycle_level := CASE WHEN upper(COALESCE(v_cycle.program_level, 'UG')) = 'PG' THEN 'PG' ELSE 'UG' END;

  PERFORM public.seed_default_remuneration_rates(p_institution_id);

  -- 1. INVIGILATION DUTIES (exclude EXCUSED)
  FOR v_rec IN
    SELECT d.*, sp.phone AS sp_phone, sp.email AS sp_email
    FROM public.exam_invigilation_duties d
    LEFT JOIN public.staff_profiles sp ON sp.id = d.staff_profile_id
    WHERE d.institution_id = p_institution_id
      AND d.exam_cycle_id = p_exam_cycle_id
      AND d.status <> 'EXCUSED'
    ORDER BY d.exam_date, d.session_code
  LOOP
    v_fall_code := CASE v_rec.duty_role
      WHEN 'DCS' THEN 'INVIG_DCS'
      WHEN 'RELIEVER' THEN 'INVIG_RELIEVER'
      ELSE 'INVIG_ROOM'
    END;

    IF NOT EXISTS (
      SELECT 1 FROM public.exam_remuneration_bill_items
      WHERE exam_cycle_id = p_exam_cycle_id
        AND source_table = 'exam_invigilation_duties'
        AND source_ref_id = v_rec.id
    ) THEN
      SELECT * INTO v_rate FROM public._resolve_remuneration_rate(p_institution_id, v_fall_code, v_fall_code, v_cycle_type);
      IF NOT FOUND THEN CONTINUE; END IF;

      SELECT * INTO v_bill FROM public._ensure_draft_remuneration_bill(
        p_institution_id, p_exam_cycle_id, 'INTERNAL', v_rec.staff_profile_id,
        'STAFF:' || v_rec.staff_profile_id::text, v_rec.faculty_code, v_rec.faculty_name,
        v_rec.designation, v_rec.department_name, v_rec.sp_phone, v_rec.sp_email
      );

      SELECT * INTO v_calc FROM public._compute_remuneration_line(
        v_bill.bill_id, 'INVIGILATION', v_rec.exam_date, 1,
        v_rate.default_rate, v_rate.min_amount, v_rate.max_amount, v_rate.ta_da_allowance, v_rate.allowance_basis
      );

      INSERT INTO public.exam_remuneration_bill_items (
        bill_id, institution_id, exam_cycle_id, duty_category, rate_code, description, duty_date,
        quantity, unit_rate, allowance_amount, line_total, source_table, source_ref_id
      ) VALUES (
        v_bill.bill_id, p_institution_id, p_exam_cycle_id, 'INVIGILATION', v_rate.rate_code,
        format('%s duty on %s (%s)%s', v_rec.duty_role, v_rec.exam_date, v_rec.session_code,
          CASE WHEN v_rec.room_number IS NOT NULL THEN ' · Room ' || v_rec.room_number ELSE '' END),
        v_rec.exam_date, 1, v_rate.default_rate, v_calc.effective_tada, v_calc.line_total,
        'exam_invigilation_duties', v_rec.id
      );

      IF v_bill.created_new THEN v_bills_created := v_bills_created + 1;
      ELSIF NOT (v_bill.bill_id = ANY(v_touched_bills)) THEN v_bills_updated := v_bills_updated + 1; END IF;
      v_touched_bills := array_append(v_touched_bills, v_bill.bill_id);
      v_lines_added := v_lines_added + 1;
      v_new_total := v_new_total + v_calc.line_total;
    END IF;
  END LOOP;

  -- 2. SCRIPT EVALUATION (evaluated bundles or fallback to completed FIFO evaluation duties)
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
      v_pref_code := CASE WHEN upper(COALESCE(v_rec.program_level, v_cycle_level)) = 'PG' THEN 'EVAL_SCRIPT_PG' ELSE 'EVAL_SCRIPT_UG' END;
      IF NOT EXISTS (
        SELECT 1 FROM public.exam_remuneration_bill_items
        WHERE exam_cycle_id = p_exam_cycle_id
          AND source_table = 'exam_script_bundles'
          AND source_ref_id = v_rec.id
      ) THEN
        SELECT * INTO v_rate FROM public._resolve_remuneration_rate(p_institution_id, v_pref_code, 'EVAL_SCRIPT_UG', v_cycle_type);
        IF NOT FOUND THEN CONTINUE; END IF;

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

        SELECT * INTO v_calc FROM public._compute_remuneration_line(
          v_bill.bill_id, 'EVALUATION', (v_rec.evaluated_at AT TIME ZONE 'Asia/Kolkata')::date,
          v_rec.script_count, v_rate.default_rate, v_rate.min_amount, v_rate.max_amount,
          v_rate.ta_da_allowance, v_rate.allowance_basis
        );

        v_desc := format('Script Valuation · %s · Bundle %s (%s scripts)%s',
          v_rec.effective_course_code, v_rec.bundle_code, v_rec.script_count,
          CASE WHEN v_calc.min_applied THEN ' [Min Guaranteed]' ELSE '' END);

        INSERT INTO public.exam_remuneration_bill_items (
          bill_id, institution_id, exam_cycle_id, duty_category, rate_code, description, duty_date,
          quantity, unit_rate, allowance_amount, line_total, source_table, source_ref_id
        ) VALUES (
          v_bill.bill_id, p_institution_id, p_exam_cycle_id, 'EVALUATION', v_rate.rate_code,
          v_desc, (v_rec.evaluated_at AT TIME ZONE 'Asia/Kolkata')::date,
          v_rec.script_count, v_rate.default_rate, v_calc.effective_tada, v_calc.line_total,
          'exam_script_bundles', v_rec.id
        );

        IF v_bill.created_new THEN v_bills_created := v_bills_created + 1;
        ELSIF NOT (v_bill.bill_id = ANY(v_touched_bills)) THEN v_bills_updated := v_bills_updated + 1; END IF;
        v_touched_bills := array_append(v_touched_bills, v_bill.bill_id);
        v_lines_added := v_lines_added + 1;
        v_new_total := v_new_total + v_calc.line_total;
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
      v_pref_code := CASE WHEN v_cycle_level = 'PG' THEN 'EVAL_SCRIPT_PG' ELSE 'EVAL_SCRIPT_UG' END;
      IF NOT EXISTS (
        SELECT 1 FROM public.exam_remuneration_bill_items
        WHERE exam_cycle_id = p_exam_cycle_id
          AND source_table = 'exam_evaluation_duties'
          AND source_ref_id = v_rec.id
      ) THEN
        SELECT * INTO v_rate FROM public._resolve_remuneration_rate(p_institution_id, v_pref_code, 'EVAL_SCRIPT_UG', v_cycle_type);
        IF NOT FOUND THEN CONTINUE; END IF;

        SELECT * INTO v_bill FROM public._ensure_draft_remuneration_bill(
          p_institution_id, p_exam_cycle_id, 'INTERNAL', v_rec.staff_profile_id,
          'STAFF:' || v_rec.staff_profile_id::text, v_rec.faculty_code, v_rec.faculty_name,
          v_rec.designation, v_rec.department_name, v_rec.sp_phone, v_rec.sp_email
        );

        SELECT * INTO v_calc FROM public._compute_remuneration_line(
          v_bill.bill_id, 'EVALUATION', (v_rec.completed_at AT TIME ZONE 'Asia/Kolkata')::date,
          v_rec.assigned_scripts_count, v_rate.default_rate, v_rate.min_amount, v_rate.max_amount,
          v_rate.ta_da_allowance, v_rate.allowance_basis
        );

        INSERT INTO public.exam_remuneration_bill_items (
          bill_id, institution_id, exam_cycle_id, duty_category, rate_code, description, duty_date,
          quantity, unit_rate, allowance_amount, line_total, source_table, source_ref_id
        ) VALUES (
          v_bill.bill_id, p_institution_id, p_exam_cycle_id, 'EVALUATION', v_rate.rate_code,
          format('FIFO Valuation · %s (%s scripts / %s bundles)%s',
            v_rec.course_code, v_rec.assigned_scripts_count, v_rec.assigned_bundles_count,
            CASE WHEN v_calc.min_applied THEN ' [Min Guaranteed]' ELSE '' END),
          (v_rec.completed_at AT TIME ZONE 'Asia/Kolkata')::date,
          v_rec.assigned_scripts_count, v_rate.default_rate, v_calc.effective_tada, v_calc.line_total,
          'exam_evaluation_duties', v_rec.id
        );

        IF v_bill.created_new THEN v_bills_created := v_bills_created + 1;
        ELSIF NOT (v_bill.bill_id = ANY(v_touched_bills)) THEN v_bills_updated := v_bills_updated + 1; END IF;
        v_touched_bills := array_append(v_touched_bills, v_bill.bill_id);
        v_lines_added := v_lines_added + 1;
        v_new_total := v_new_total + v_calc.line_total;
      END IF;
    END LOOP;
  END IF;

  -- 3. LAB PRACTICAL EXAMINERS & ATTENDERS (ordered by exam_date so PER_DAY DA dedup is deterministic)
  FOR v_rec IN
    SELECT lb.*, sp.employee_code AS sp_code, sp.designation AS sp_desig,
           COALESCE(sp.department_label, sp.branch_label) AS sp_dept, sp.phone AS sp_phone, sp.email AS sp_email
    FROM public.lab_exam_batches lb
    LEFT JOIN public.staff_profiles sp ON sp.id = lb.internal_examiner_id
    WHERE lb.institution_id = p_institution_id
      AND lb.exam_cycle_id = p_exam_cycle_id
      AND lb.status IN ('PUBLISHED', 'MARKS_ENTERED', 'LOCKED')
      AND lb.student_count > 0
    ORDER BY lb.exam_date, lb.session_code, lb.batch_number
  LOOP
    -- 3a. Internal Lab Examiner
    v_pref_code := CASE WHEN v_cycle_level = 'PG' THEN 'LAB_PG_INTERNAL' ELSE 'LAB_INTERNAL' END;
    IF (v_rec.internal_examiner_id IS NOT NULL OR NULLIF(trim(COALESCE(v_rec.internal_examiner_name, '')), '') IS NOT NULL)
       AND NOT EXISTS (
         SELECT 1 FROM public.exam_remuneration_bill_items
         WHERE exam_cycle_id = p_exam_cycle_id AND source_table = 'lab_exam_batches'
           AND source_ref_id = v_rec.id AND rate_code IN ('LAB_INTERNAL', 'LAB_PG_INTERNAL')
       ) THEN
      SELECT * INTO v_rate FROM public._resolve_remuneration_rate(p_institution_id, v_pref_code, 'LAB_INTERNAL', v_cycle_type);
      IF FOUND THEN
        SELECT * INTO v_bill FROM public._ensure_draft_remuneration_bill(
          p_institution_id, p_exam_cycle_id, 'INTERNAL', v_rec.internal_examiner_id,
          CASE WHEN v_rec.internal_examiner_id IS NOT NULL THEN 'STAFF:' || v_rec.internal_examiner_id::text
               ELSE 'INTLAB:' || upper(trim(v_rec.internal_examiner_name)) END,
          v_rec.sp_code, COALESCE(v_rec.internal_examiner_name, 'Internal Examiner'),
          COALESCE(v_rec.sp_desig, 'Internal Examiner'), v_rec.sp_dept, v_rec.sp_phone, v_rec.sp_email
        );

        SELECT * INTO v_calc FROM public._compute_remuneration_line(
          v_bill.bill_id, 'LAB_EXAM', v_rec.exam_date, v_rec.student_count,
          v_rate.default_rate, v_rate.min_amount, v_rate.max_amount, v_rate.ta_da_allowance, v_rate.allowance_basis
        );

        INSERT INTO public.exam_remuneration_bill_items (
          bill_id, institution_id, exam_cycle_id, duty_category, rate_code, description, duty_date,
          quantity, unit_rate, allowance_amount, line_total, source_table, source_ref_id
        ) VALUES (
          v_bill.bill_id, p_institution_id, p_exam_cycle_id, 'LAB_EXAM', v_rate.rate_code,
          format('Lab Internal Examiner · %s Batch %s on %s (%s students)%s',
            v_rec.course_code, v_rec.batch_code, v_rec.exam_date, v_rec.student_count,
            CASE WHEN v_calc.min_applied THEN ' [Min Guaranteed]' ELSE '' END),
          v_rec.exam_date, v_rec.student_count, v_rate.default_rate, v_calc.effective_tada, v_calc.line_total,
          'lab_exam_batches', v_rec.id
        );

        IF v_bill.created_new THEN v_bills_created := v_bills_created + 1;
        ELSIF NOT (v_bill.bill_id = ANY(v_touched_bills)) THEN v_bills_updated := v_bills_updated + 1; END IF;
        v_touched_bills := array_append(v_touched_bills, v_bill.bill_id);
        v_lines_added := v_lines_added + 1;
        v_new_total := v_new_total + v_calc.line_total;
      END IF;
    END IF;

    -- 3b. External Lab Examiner
    v_pref_code := CASE WHEN v_cycle_level = 'PG' THEN 'LAB_PG_EXTERNAL' ELSE 'LAB_EXTERNAL' END;
    IF NULLIF(trim(COALESCE(v_rec.external_examiner_name, '')), '') IS NOT NULL
       AND NOT EXISTS (
         SELECT 1 FROM public.exam_remuneration_bill_items
         WHERE exam_cycle_id = p_exam_cycle_id AND source_table = 'lab_exam_batches'
           AND source_ref_id = v_rec.id AND rate_code IN ('LAB_EXTERNAL', 'LAB_PG_EXTERNAL')
       ) THEN
      SELECT * INTO v_rate FROM public._resolve_remuneration_rate(p_institution_id, v_pref_code, 'LAB_EXTERNAL', v_cycle_type);
      IF FOUND THEN
        SELECT * INTO v_bill FROM public._ensure_draft_remuneration_bill(
          p_institution_id, p_exam_cycle_id, 'EXTERNAL', NULL,
          'EXT:' || upper(trim(v_rec.external_examiner_name)) || ':' || COALESCE(trim(v_rec.external_examiner_mobile), ''),
          NULL, v_rec.external_examiner_name, 'External Examiner',
          COALESCE(v_rec.external_examiner_college, 'External College'), v_rec.external_examiner_mobile, NULL
        );

        SELECT * INTO v_calc FROM public._compute_remuneration_line(
          v_bill.bill_id, 'LAB_EXAM', v_rec.exam_date, v_rec.student_count,
          v_rate.default_rate, v_rate.min_amount, v_rate.max_amount, v_rate.ta_da_allowance, v_rate.allowance_basis
        );

        INSERT INTO public.exam_remuneration_bill_items (
          bill_id, institution_id, exam_cycle_id, duty_category, rate_code, description, duty_date,
          quantity, unit_rate, allowance_amount, line_total, source_table, source_ref_id
        ) VALUES (
          v_bill.bill_id, p_institution_id, p_exam_cycle_id, 'LAB_EXAM', v_rate.rate_code,
          format('Lab External Examiner · %s Batch %s on %s (%s students)%s',
            v_rec.course_code, v_rec.batch_code, v_rec.exam_date, v_rec.student_count,
            CASE WHEN v_calc.min_applied THEN ' [Min Guaranteed]' ELSE '' END),
          v_rec.exam_date, v_rec.student_count, v_rate.default_rate, v_calc.effective_tada, v_calc.line_total,
          'lab_exam_batches', v_rec.id
        );

        IF v_bill.created_new THEN v_bills_created := v_bills_created + 1;
        ELSIF NOT (v_bill.bill_id = ANY(v_touched_bills)) THEN v_bills_updated := v_bills_updated + 1; END IF;
        v_touched_bills := array_append(v_touched_bills, v_bill.bill_id);
        v_lines_added := v_lines_added + 1;
        v_new_total := v_new_total + v_calc.line_total;
      END IF;
    END IF;

    -- 3c. Lab Attender
    IF NULLIF(trim(COALESCE(v_rec.lab_attender_name, '')), '') IS NOT NULL
       AND NOT EXISTS (
         SELECT 1 FROM public.exam_remuneration_bill_items
         WHERE exam_cycle_id = p_exam_cycle_id AND source_table = 'lab_exam_batches'
           AND source_ref_id = v_rec.id AND rate_code = 'LAB_ATTENDER'
       ) THEN
      SELECT * INTO v_rate FROM public._resolve_remuneration_rate(p_institution_id, 'LAB_ATTENDER', 'LAB_ATTENDER', v_cycle_type);
      IF FOUND THEN
        SELECT * INTO v_bill FROM public._ensure_draft_remuneration_bill(
          p_institution_id, p_exam_cycle_id, 'INTERNAL', NULL,
          'ATTENDER:' || upper(trim(v_rec.lab_attender_name)),
          NULL, v_rec.lab_attender_name, 'Lab Attender', v_rec.course_code, NULL, NULL
        );

        SELECT * INTO v_calc FROM public._compute_remuneration_line(
          v_bill.bill_id, 'LAB_EXAM', v_rec.exam_date, v_rec.student_count,
          v_rate.default_rate, v_rate.min_amount, v_rate.max_amount, v_rate.ta_da_allowance, v_rate.allowance_basis
        );

        INSERT INTO public.exam_remuneration_bill_items (
          bill_id, institution_id, exam_cycle_id, duty_category, rate_code, description, duty_date,
          quantity, unit_rate, allowance_amount, line_total, source_table, source_ref_id
        ) VALUES (
          v_bill.bill_id, p_institution_id, p_exam_cycle_id, 'LAB_EXAM', v_rate.rate_code,
          format('Lab Attender · %s Batch %s on %s (%s students)%s',
            v_rec.course_code, v_rec.batch_code, v_rec.exam_date, v_rec.student_count,
            CASE WHEN v_calc.min_applied THEN ' [Min Guaranteed]' ELSE '' END),
          v_rec.exam_date, v_rec.student_count, v_rate.default_rate, v_calc.effective_tada, v_calc.line_total,
          'lab_exam_batches', v_rec.id
        );

        IF v_bill.created_new THEN v_bills_created := v_bills_created + 1;
        ELSIF NOT (v_bill.bill_id = ANY(v_touched_bills)) THEN v_bills_updated := v_bills_updated + 1; END IF;
        v_touched_bills := array_append(v_touched_bills, v_bill.bill_id);
        v_lines_added := v_lines_added + 1;
        v_new_total := v_new_total + v_calc.line_total;
      END IF;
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
    IF v_rec.faculty_type = 'External' THEN
      v_pref_code := CASE WHEN v_cycle_level = 'PG' THEN 'QP_SETTER_PG_EXT' ELSE 'QP_SETTER_EXT' END;
      v_fall_code := 'QP_SETTER_EXT';
    ELSE
      v_pref_code := CASE WHEN v_cycle_level = 'PG' THEN 'QP_SETTER_PG_INT' ELSE 'QP_SETTER_INT' END;
      v_fall_code := 'QP_SETTER_INT';
    END IF;

    IF NOT EXISTS (
      SELECT 1 FROM public.exam_remuneration_bill_items
      WHERE exam_cycle_id = p_exam_cycle_id
        AND source_table = 'boe_nominations'
        AND source_ref_id = v_rec.id
    ) THEN
      SELECT * INTO v_rate FROM public._resolve_remuneration_rate(p_institution_id, v_pref_code, v_fall_code, v_cycle_type);
      IF NOT FOUND THEN CONTINUE; END IF;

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

      SELECT * INTO v_calc FROM public._compute_remuneration_line(
        v_bill.bill_id, 'QP_SETTING', (v_rec.updated_at AT TIME ZONE 'Asia/Kolkata')::date, 1,
        v_rate.default_rate, v_rate.min_amount, v_rate.max_amount, v_rate.ta_da_allowance, v_rate.allowance_basis
      );

      INSERT INTO public.exam_remuneration_bill_items (
        bill_id, institution_id, exam_cycle_id, duty_category, rate_code, description, duty_date,
        quantity, unit_rate, allowance_amount, line_total, source_table, source_ref_id
      ) VALUES (
        v_bill.bill_id, p_institution_id, p_exam_cycle_id, 'QP_SETTING', v_rate.rate_code,
        format('SEE Question Paper Setting (%s) · %s', v_rec.faculty_type, v_rec.course_code),
        (v_rec.updated_at AT TIME ZONE 'Asia/Kolkata')::date,
        1, v_rate.default_rate, v_calc.effective_tada, v_calc.line_total, 'boe_nominations', v_rec.id
      );

      IF v_bill.created_new THEN v_bills_created := v_bills_created + 1;
      ELSIF NOT (v_bill.bill_id = ANY(v_touched_bills)) THEN v_bills_updated := v_bills_updated + 1; END IF;
      v_touched_bills := array_append(v_touched_bills, v_bill.bill_id);
      v_lines_added := v_lines_added + 1;
      v_new_total := v_new_total + v_calc.line_total;
    END IF;
  END LOOP;

  -- Recompute totals on all touched bills using effective pay (line_total - allowance_amount)
  FOR v_bid IN SELECT DISTINCT unnest(v_touched_bills) LOOP
    UPDATE public.exam_remuneration_bills b
    SET
      gross_amount = COALESCE((SELECT SUM(GREATEST(0, line_total - allowance_amount)) FROM public.exam_remuneration_bill_items WHERE bill_id = b.id), 0),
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

-- Replace 6-arg add_manual_remuneration_line_atomic cleanly with rate-card-aware 10-arg version
DROP FUNCTION IF EXISTS public.add_manual_remuneration_line_atomic(uuid, text, text, numeric, numeric, numeric);

CREATE OR REPLACE FUNCTION public.add_manual_remuneration_line_atomic(
  p_bill_id uuid,
  p_duty_category text,
  p_description text,
  p_quantity numeric,
  p_unit_rate numeric,
  p_allowance_amount numeric DEFAULT 0,
  p_rate_code text DEFAULT 'MISC_EXAM_DUTY',
  p_duty_date date DEFAULT NULL,
  p_min_amount numeric DEFAULT 0,
  p_max_amount numeric DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_bill public.exam_remuneration_bills%ROWTYPE;
  v_pay numeric(12,2);
  v_tada numeric(10,2);
  v_line_total numeric(12,2);
  v_desc text;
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

  v_pay := round((GREATEST(0.01, p_quantity) * GREATEST(0, p_unit_rate))::numeric, 2);
  v_desc := trim(p_description);

  IF COALESCE(p_min_amount, 0) > 0 AND v_pay < p_min_amount THEN
    v_pay := round(p_min_amount::numeric, 2);
    v_desc := v_desc || ' [Min Guaranteed]';
  END IF;
  IF p_max_amount IS NOT NULL AND p_max_amount > 0 AND v_pay > p_max_amount THEN
    v_pay := round(p_max_amount::numeric, 2);
  END IF;

  v_tada := GREATEST(0, COALESCE(p_allowance_amount, 0));
  v_line_total := round((v_pay + v_tada)::numeric, 2);

  INSERT INTO public.exam_remuneration_bill_items (
    bill_id, institution_id, exam_cycle_id, duty_category, rate_code, description, duty_date,
    quantity, unit_rate, allowance_amount, line_total
  ) VALUES (
    v_bill.id, v_bill.institution_id, v_bill.exam_cycle_id,
    COALESCE(p_duty_category, 'OTHER'), COALESCE(NULLIF(trim(p_rate_code), ''), 'MISC_EXAM_DUTY'),
    v_desc, p_duty_date,
    GREATEST(0.01, p_quantity), GREATEST(0, p_unit_rate), v_tada, v_line_total
  );

  UPDATE public.exam_remuneration_bills b
  SET
    gross_amount = COALESCE((SELECT SUM(GREATEST(0, line_total - allowance_amount)) FROM public.exam_remuneration_bill_items WHERE bill_id = b.id), 0),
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

COMMIT;
