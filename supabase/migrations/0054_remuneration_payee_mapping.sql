-- =============================================================================
-- Migration 0054: Remuneration Payee Mapping, Bulk Duty Assignment & Bank Directory
-- 1. Decouples free-text Rate Card labels from payee mapping (mapping_mode + payee_audience).
-- 2. Creates reusable exam_remuneration_payees (Internal Faculty bank cache,
--    Non-Teaching / Helpers / Peons, and External Examiners/Setters).
-- 3. Auto-fills NEFT Bank/IFSC/PAN on new cycle bills and syncs bank edits back.
-- 4. Adds assign_remuneration_duties_bulk_atomic RPC for single/bulk claims on any head.
-- =============================================================================

BEGIN;

ALTER TABLE public.exam_remuneration_rates
  ADD COLUMN IF NOT EXISTS mapping_mode text NOT NULL DEFAULT 'MANUAL_ASSIGN',
  ADD COLUMN IF NOT EXISTS payee_audience text NOT NULL DEFAULT 'ANY';

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'exam_remuneration_rates_mapping_mode_check') THEN
    ALTER TABLE public.exam_remuneration_rates
      ADD CONSTRAINT exam_remuneration_rates_mapping_mode_check
      CHECK (mapping_mode IN ('AUTO_INVIGILATION', 'AUTO_EVALUATION', 'AUTO_LAB', 'AUTO_BOE_QP', 'MANUAL_ASSIGN'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'exam_remuneration_rates_payee_audience_check') THEN
    ALTER TABLE public.exam_remuneration_rates
      ADD CONSTRAINT exam_remuneration_rates_payee_audience_check
      CHECK (payee_audience IN ('ANY', 'INTERNAL_FACULTY', 'INTERNAL_NON_TEACHING', 'INTERNAL_ALL', 'EXTERNAL'));
  END IF;
END;
$$;

-- Backfill mapping_mode & payee_audience on seeded rate codes
UPDATE public.exam_remuneration_rates
SET mapping_mode = 'AUTO_INVIGILATION', payee_audience = 'INTERNAL_FACULTY'
WHERE rate_code IN ('INVIG_DCS', 'INVIG_RELIEVER', 'INVIG_ROOM');

UPDATE public.exam_remuneration_rates
SET mapping_mode = 'MANUAL_ASSIGN', payee_audience = 'INTERNAL_FACULTY'
WHERE rate_code IN ('INVIG_CS', 'PROJECT_VIVA_INT');

UPDATE public.exam_remuneration_rates
SET mapping_mode = 'AUTO_EVALUATION', payee_audience = 'ANY'
WHERE rate_code IN ('EVAL_SCRIPT_UG', 'EVAL_SCRIPT_PG');

UPDATE public.exam_remuneration_rates
SET mapping_mode = 'MANUAL_ASSIGN', payee_audience = 'ANY'
WHERE rate_code IN ('EVAL_REVAL_SCRIPT', 'QP_SCRUTINY', 'QP_SCHEME', 'MISC_EXAM_DUTY');

UPDATE public.exam_remuneration_rates
SET mapping_mode = 'AUTO_LAB', payee_audience = 'INTERNAL_FACULTY'
WHERE rate_code IN ('LAB_INTERNAL', 'LAB_PG_INTERNAL');

UPDATE public.exam_remuneration_rates
SET mapping_mode = 'AUTO_LAB', payee_audience = 'EXTERNAL'
WHERE rate_code IN ('LAB_EXTERNAL', 'LAB_PG_EXTERNAL');

UPDATE public.exam_remuneration_rates
SET mapping_mode = 'AUTO_LAB', payee_audience = 'INTERNAL_NON_TEACHING'
WHERE rate_code = 'LAB_ATTENDER';

UPDATE public.exam_remuneration_rates
SET mapping_mode = 'AUTO_BOE_QP', payee_audience = 'INTERNAL_FACULTY'
WHERE rate_code IN ('QP_SETTER_INT', 'QP_SETTER_PG_INT');

UPDATE public.exam_remuneration_rates
SET mapping_mode = 'AUTO_BOE_QP', payee_audience = 'EXTERNAL'
WHERE rate_code IN ('QP_SETTER_EXT', 'QP_SETTER_PG_EXT');

UPDATE public.exam_remuneration_rates
SET mapping_mode = 'MANUAL_ASSIGN', payee_audience = 'EXTERNAL'
WHERE rate_code = 'PROJECT_VIVA_EXT';

UPDATE public.exam_remuneration_rates
SET mapping_mode = 'MANUAL_ASSIGN', payee_audience = 'INTERNAL_NON_TEACHING'
WHERE rate_code = 'EXAM_OFFICE_STAFF';

-- Update default seeder so future colleges receive mapping_mode & payee_audience immediately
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
    ta_da_allowance, allowance_basis, mapping_mode, payee_audience, is_system
  )
  VALUES
    (p_institution_id, 'INVIGILATION', 'INVIG_CS', 'Chief Superintendent (CS)', 'per session', 'ALL', 'ALL', 800, 0, NULL, 0, 'PER_DAY', 'MANUAL_ASSIGN', 'INTERNAL_FACULTY', false),
    (p_institution_id, 'INVIGILATION', 'INVIG_DCS', 'Deputy Chief Superintendent (DCS)', 'per session', 'ALL', 'ALL', 600, 0, NULL, 0, 'PER_LINE', 'AUTO_INVIGILATION', 'INTERNAL_FACULTY', true),
    (p_institution_id, 'INVIGILATION', 'INVIG_RELIEVER', 'Reliever Invigilation Duty', 'per session', 'ALL', 'ALL', 400, 0, NULL, 0, 'PER_LINE', 'AUTO_INVIGILATION', 'INTERNAL_FACULTY', true),
    (p_institution_id, 'INVIGILATION', 'INVIG_ROOM', 'Room Invigilator Duty', 'per session', 'ALL', 'ALL', 350, 0, NULL, 0, 'PER_LINE', 'AUTO_INVIGILATION', 'INTERNAL_FACULTY', true),
    (p_institution_id, 'EVALUATION', 'EVAL_SCRIPT_UG', 'UG Answer Script Valuation', 'per script', 'UG', 'ALL', 25, 0, NULL, 0, 'PER_LINE', 'AUTO_EVALUATION', 'ANY', true),
    (p_institution_id, 'EVALUATION', 'EVAL_SCRIPT_PG', 'PG Answer Script Valuation', 'per script', 'PG', 'ALL', 35, 0, NULL, 0, 'PER_LINE', 'AUTO_EVALUATION', 'ANY', true),
    (p_institution_id, 'EVALUATION', 'EVAL_REVAL_SCRIPT', 'Revaluation / Third Valuation Script', 'per script', 'ALL', 'ALL', 30, 0, NULL, 0, 'PER_LINE', 'MANUAL_ASSIGN', 'ANY', false),
    (p_institution_id, 'LAB_EXAM', 'LAB_INTERNAL', 'UG Lab Practical — Internal Examiner', 'per student', 'UG', 'ALL', 25, 400, NULL, 0, 'PER_DAY', 'AUTO_LAB', 'INTERNAL_FACULTY', true),
    (p_institution_id, 'LAB_EXAM', 'LAB_EXTERNAL', 'UG Lab Practical — External Examiner', 'per student', 'UG', 'ALL', 30, 500, NULL, 500, 'PER_DAY', 'AUTO_LAB', 'EXTERNAL', true),
    (p_institution_id, 'LAB_EXAM', 'LAB_PG_INTERNAL', 'PG Lab Practical — Internal Examiner', 'per student', 'PG', 'ALL', 30, 500, NULL, 0, 'PER_DAY', 'AUTO_LAB', 'INTERNAL_FACULTY', false),
    (p_institution_id, 'LAB_EXAM', 'LAB_PG_EXTERNAL', 'PG Lab Practical — External Examiner', 'per student', 'PG', 'ALL', 40, 600, NULL, 500, 'PER_DAY', 'AUTO_LAB', 'EXTERNAL', false),
    (p_institution_id, 'LAB_EXAM', 'LAB_ATTENDER', 'Lab Practical — Lab Attender / Tech Staff', 'per student', 'ALL', 'ALL', 10, 150, NULL, 0, 'PER_DAY', 'AUTO_LAB', 'INTERNAL_NON_TEACHING', true),
    (p_institution_id, 'QP_SETTING', 'QP_SETTER_INT', 'UG SEE Question Paper Setting (Internal)', 'per paper', 'UG', 'ALL', 1000, 0, NULL, 0, 'PER_LINE', 'AUTO_BOE_QP', 'INTERNAL_FACULTY', true),
    (p_institution_id, 'QP_SETTING', 'QP_SETTER_EXT', 'UG SEE Question Paper Setting (External)', 'per paper', 'UG', 'ALL', 1500, 0, NULL, 0, 'PER_LINE', 'AUTO_BOE_QP', 'EXTERNAL', true),
    (p_institution_id, 'QP_SETTING', 'QP_SETTER_PG_INT', 'PG SEE Question Paper Setting (Internal)', 'per paper', 'PG', 'ALL', 1200, 0, NULL, 0, 'PER_LINE', 'AUTO_BOE_QP', 'INTERNAL_FACULTY', false),
    (p_institution_id, 'QP_SETTING', 'QP_SETTER_PG_EXT', 'PG SEE Question Paper Setting (External)', 'per paper', 'PG', 'ALL', 2000, 0, NULL, 0, 'PER_LINE', 'AUTO_BOE_QP', 'EXTERNAL', false),
    (p_institution_id, 'QP_SETTING', 'QP_SCRUTINY', 'BOE Chair / QP Scrutiny & Proofing', 'per paper', 'ALL', 'ALL', 500, 0, NULL, 0, 'PER_LINE', 'MANUAL_ASSIGN', 'ANY', false),
    (p_institution_id, 'QP_SETTING', 'QP_SCHEME', 'Scheme of Valuation Preparation', 'per paper', 'ALL', 'ALL', 500, 0, NULL, 0, 'PER_LINE', 'MANUAL_ASSIGN', 'ANY', false),
    (p_institution_id, 'OTHER', 'PROJECT_VIVA_INT', 'Project / Internship Viva — Internal', 'per student', 'ALL', 'ALL', 100, 500, NULL, 0, 'PER_DAY', 'MANUAL_ASSIGN', 'INTERNAL_FACULTY', false),
    (p_institution_id, 'OTHER', 'PROJECT_VIVA_EXT', 'Project / Internship Viva — External', 'per student', 'ALL', 'ALL', 150, 750, NULL, 500, 'PER_DAY', 'MANUAL_ASSIGN', 'EXTERNAL', false),
    (p_institution_id, 'OTHER', 'EXAM_OFFICE_STAFF', 'Exam Office Staff / Coding / Squad Duty', 'per session', 'ALL', 'ALL', 250, 0, NULL, 0, 'PER_LINE', 'MANUAL_ASSIGN', 'INTERNAL_NON_TEACHING', false),
    (p_institution_id, 'OTHER', 'MISC_EXAM_DUTY', 'Moderation / General Exam Duty', 'per unit', 'ALL', 'ALL', 500, 0, NULL, 0, 'PER_LINE', 'MANUAL_ASSIGN', 'ANY', true)
  ON CONFLICT (institution_id, rate_code) DO NOTHING;
END;
$$;

-- =============================================================================
-- Reusable Payee & NEFT Bank Directory (per Institution)
-- =============================================================================
CREATE TABLE IF NOT EXISTS public.exam_remuneration_payees (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  institution_id uuid NOT NULL REFERENCES public.institutions(id) ON DELETE CASCADE,
  payee_group text NOT NULL DEFAULT 'EXTERNAL' CHECK (
    payee_group IN ('INTERNAL_FACULTY', 'INTERNAL_NON_TEACHING', 'INTERNAL_OTHER', 'EXTERNAL')
  ),
  staff_profile_id uuid REFERENCES public.staff_profiles(id) ON DELETE SET NULL,
  payee_key text NOT NULL,
  payee_code text,
  full_name text NOT NULL,
  designation text,
  department_or_college text,
  phone text,
  email text,
  bank_name text,
  bank_account_no text,
  bank_ifsc text,
  pan_number text,
  is_active boolean NOT NULL DEFAULT true,
  remarks text,
  created_by uuid,
  updated_by uuid,
  created_at timestamp with time zone NOT NULL DEFAULT timezone('utc'::text, now()),
  updated_at timestamp with time zone NOT NULL DEFAULT timezone('utc'::text, now()),
  UNIQUE (institution_id, payee_key)
);

CREATE INDEX IF NOT EXISTS idx_rem_payees_inst_group
  ON public.exam_remuneration_payees (institution_id, payee_group, full_name);

ALTER TABLE public.exam_remuneration_payees ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS rem_payees_select ON public.exam_remuneration_payees;
CREATE POLICY rem_payees_select ON public.exam_remuneration_payees
  FOR SELECT TO authenticated
  USING (
    public.is_platform_staff() OR public.is_institution_admin(institution_id)
    OR public.has_institution_role(
      institution_id,
      ARRAY['EXAM_CONTROLLER','PRINCIPAL_DIRECTOR','VICE_PRINCIPAL','EXAM_STAFF','FINANCE_CONTROLLER','FINANCE_CLERK','MANAGEMENT_EXEC','TRUST_ADMIN']
    )
  );

DROP POLICY IF EXISTS rem_payees_write ON public.exam_remuneration_payees;
CREATE POLICY rem_payees_write ON public.exam_remuneration_payees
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

-- Backfill reusable Payee Directory from existing External BOE Setters, External Lab Examiners, and Bills
INSERT INTO public.exam_remuneration_payees (
  institution_id, payee_group, staff_profile_id, payee_key, payee_code, full_name,
  designation, department_or_college, phone, email
)
SELECT DISTINCT ON (institution_id, 'EXT:' || upper(trim(setter_name)) || ':' || regexp_replace(COALESCE(mobile, ''), '[^0-9]', '', 'g'))
  institution_id,
  'EXTERNAL',
  NULL,
  'EXT:' || upper(trim(setter_name)) || ':' || regexp_replace(COALESCE(mobile, ''), '[^0-9]', '', 'g'),
  NULL,
  trim(setter_name),
  COALESCE(NULLIF(trim(designation), ''), 'External Paper Setter'),
  COALESCE(NULLIF(trim(college_name), ''), department_name),
  NULLIF(trim(COALESCE(mobile, '')), ''),
  NULLIF(trim(COALESCE(email, '')), '')
FROM public.boe_nominations
WHERE faculty_type = 'External'
  AND NULLIF(trim(COALESCE(setter_name, '')), '') IS NOT NULL
ORDER BY institution_id, 'EXT:' || upper(trim(setter_name)) || ':' || regexp_replace(COALESCE(mobile, ''), '[^0-9]', '', 'g'), created_at DESC
ON CONFLICT (institution_id, payee_key) DO NOTHING;

INSERT INTO public.exam_remuneration_payees (
  institution_id, payee_group, staff_profile_id, payee_key, full_name,
  designation, department_or_college, phone
)
SELECT DISTINCT ON (institution_id, 'EXT:' || upper(trim(external_examiner_name)) || ':' || regexp_replace(COALESCE(external_examiner_mobile, ''), '[^0-9]', '', 'g'))
  institution_id,
  'EXTERNAL',
  NULL,
  'EXT:' || upper(trim(external_examiner_name)) || ':' || regexp_replace(COALESCE(external_examiner_mobile, ''), '[^0-9]', '', 'g'),
  trim(external_examiner_name),
  'External Lab Examiner',
  COALESCE(NULLIF(trim(external_examiner_college), ''), 'External College'),
  NULLIF(trim(COALESCE(external_examiner_mobile, '')), '')
FROM public.lab_exam_batches
WHERE NULLIF(trim(COALESCE(external_examiner_name, '')), '') IS NOT NULL
ORDER BY institution_id, 'EXT:' || upper(trim(external_examiner_name)) || ':' || regexp_replace(COALESCE(external_examiner_mobile, ''), '[^0-9]', '', 'g'), created_at DESC
ON CONFLICT (institution_id, payee_key) DO NOTHING;

INSERT INTO public.exam_remuneration_payees (
  institution_id, payee_group, staff_profile_id, payee_key, payee_code, full_name,
  designation, department_or_college, phone, email, bank_name, bank_account_no, bank_ifsc, pan_number
)
SELECT DISTINCT ON (institution_id, payee_key)
  institution_id,
  CASE WHEN payee_type = 'EXTERNAL' THEN 'EXTERNAL'
       WHEN staff_profile_id IS NOT NULL THEN 'INTERNAL_FACULTY'
       ELSE 'INTERNAL_OTHER' END,
  staff_profile_id,
  payee_key,
  payee_code,
  payee_name,
  designation,
  department_or_college,
  phone,
  email,
  bank_name,
  bank_account_no,
  bank_ifsc,
  pan_number
FROM public.exam_remuneration_bills
WHERE bank_account_no IS NOT NULL OR payee_type = 'EXTERNAL' OR staff_profile_id IS NULL
ORDER BY institution_id, payee_key, updated_at DESC
ON CONFLICT (institution_id, payee_key) DO UPDATE SET
  bank_name = COALESCE(EXCLUDED.bank_name, public.exam_remuneration_payees.bank_name),
  bank_account_no = COALESCE(EXCLUDED.bank_account_no, public.exam_remuneration_payees.bank_account_no),
  bank_ifsc = COALESCE(EXCLUDED.bank_ifsc, public.exam_remuneration_payees.bank_ifsc),
  pan_number = COALESCE(EXCLUDED.pan_number, public.exam_remuneration_payees.pan_number);

-- Upgrade _ensure_draft_remuneration_bill to auto-prefill Bank/IFSC/PAN from Payee Directory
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
  v_saved record;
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

  SELECT phone, email, bank_name, bank_account_no, bank_ifsc, pan_number
  INTO v_saved
  FROM public.exam_remuneration_payees
  WHERE institution_id = p_institution_id
    AND (payee_key = p_payee_key OR (p_staff_profile_id IS NOT NULL AND staff_profile_id = p_staff_profile_id))
  ORDER BY (payee_key = p_payee_key) DESC, updated_at DESC
  LIMIT 1;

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
    payee_code, payee_name, designation, department_or_college, phone, email,
    bank_name, bank_account_no, bank_ifsc, pan_number,
    status, created_by, updated_by
  )
  VALUES (
    p_institution_id, p_exam_cycle_id, v_bill_no, p_payee_type, p_staff_profile_id, p_payee_key,
    NULLIF(trim(COALESCE(p_payee_code, '')), ''), trim(p_payee_name),
    NULLIF(trim(COALESCE(p_designation, '')), ''), NULLIF(trim(COALESCE(p_dept_or_college, '')), ''),
    COALESCE(NULLIF(trim(COALESCE(p_phone, '')), ''), v_saved.phone),
    COALESCE(NULLIF(trim(COALESCE(p_email, '')), ''), v_saved.email),
    v_saved.bank_name, v_saved.bank_account_no, v_saved.bank_ifsc, v_saved.pan_number,
    'DRAFT', auth.uid(), auth.uid()
  )
  RETURNING id INTO v_existing_id;

  RETURN QUERY SELECT v_existing_id, true;
END;
$$;

REVOKE ALL ON FUNCTION public._ensure_draft_remuneration_bill(uuid,uuid,text,uuid,text,text,text,text,text,text,text) FROM PUBLIC, anon, authenticated;

-- Auto-sync bank/PAN edits saved on any bill back into exam_remuneration_payees for future cycles
CREATE OR REPLACE FUNCTION public.trg_sync_bill_bank_to_payee_dir_fn()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NEW.bank_account_no IS NOT NULL OR NEW.bank_ifsc IS NOT NULL OR NEW.pan_number IS NOT NULL THEN
    INSERT INTO public.exam_remuneration_payees (
      institution_id, payee_group, staff_profile_id, payee_key, payee_code, full_name,
      designation, department_or_college, phone, email,
      bank_name, bank_account_no, bank_ifsc, pan_number, created_by, updated_by
    )
    VALUES (
      NEW.institution_id,
      CASE WHEN NEW.payee_type = 'EXTERNAL' THEN 'EXTERNAL'
           WHEN NEW.staff_profile_id IS NOT NULL THEN 'INTERNAL_FACULTY'
           ELSE 'INTERNAL_OTHER' END,
      NEW.staff_profile_id,
      NEW.payee_key,
      NEW.payee_code,
      NEW.payee_name,
      NEW.designation,
      NEW.department_or_college,
      NEW.phone,
      NEW.email,
      NEW.bank_name,
      NEW.bank_account_no,
      NEW.bank_ifsc,
      NEW.pan_number,
      auth.uid(),
      auth.uid()
    )
    ON CONFLICT (institution_id, payee_key) DO UPDATE SET
      bank_name = COALESCE(EXCLUDED.bank_name, public.exam_remuneration_payees.bank_name),
      bank_account_no = COALESCE(EXCLUDED.bank_account_no, public.exam_remuneration_payees.bank_account_no),
      bank_ifsc = COALESCE(EXCLUDED.bank_ifsc, public.exam_remuneration_payees.bank_ifsc),
      pan_number = COALESCE(EXCLUDED.pan_number, public.exam_remuneration_payees.pan_number),
      updated_by = auth.uid(),
      updated_at = timezone('utc'::text, now());
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_sync_bill_bank_to_payee_dir ON public.exam_remuneration_bills;
CREATE TRIGGER trg_sync_bill_bank_to_payee_dir
AFTER UPDATE OF bank_name, bank_account_no, bank_ifsc, pan_number ON public.exam_remuneration_bills
FOR EACH ROW
EXECUTE FUNCTION public.trg_sync_bill_bank_to_payee_dir_fn();

-- =============================================================================
-- RPC: Bulk Assign Any Rate Card Head to Faculty, Non-Teaching/Others, or Externals
-- =============================================================================
CREATE OR REPLACE FUNCTION public.assign_remuneration_duties_bulk_atomic(
  p_institution_id uuid,
  p_exam_cycle_id uuid,
  p_rate_id uuid,
  p_duty_date date DEFAULT NULL,
  p_custom_description text DEFAULT NULL,
  p_entries jsonb DEFAULT '[]'::jsonb
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_rate public.exam_remuneration_rates%ROWTYPE;
  v_elem jsonb;
  v_group text;
  v_payee_type text;
  v_staff_id uuid;
  v_key text;
  v_name text;
  v_qty numeric(10,2);
  v_unit_rate numeric(10,2);
  v_tada numeric(10,2);
  v_bill record;
  v_calc record;
  v_desc text;
  v_bills_created integer := 0;
  v_bills_updated integer := 0;
  v_lines_added integer := 0;
  v_total_amount numeric(12,2) := 0;
  v_touched_bills uuid[] := ARRAY[]::uuid[];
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

  SELECT * INTO v_rate
  FROM public.exam_remuneration_rates
  WHERE id = p_rate_id AND institution_id = p_institution_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Selected Rate Card head not found for this institution.';
  END IF;

  IF p_entries IS NULL OR jsonb_typeof(p_entries) <> 'array' OR jsonb_array_length(p_entries) = 0 THEN
    RAISE EXCEPTION 'Select at least one payee to assign duties.';
  END IF;

  FOR v_elem IN SELECT * FROM jsonb_array_elements(p_entries) LOOP
    v_group := COALESCE(NULLIF(trim(v_elem->>'payee_group'), ''), 'INTERNAL_FACULTY');
    v_payee_type := CASE WHEN v_group = 'EXTERNAL' THEN 'EXTERNAL' ELSE 'INTERNAL' END;
    v_staff_id := NULLIF(trim(COALESCE(v_elem->>'staff_profile_id', '')), '')::uuid;
    v_name := trim(COALESCE(v_elem->>'full_name', ''));
    IF v_name = '' THEN CONTINUE; END IF;

    v_key := NULLIF(trim(COALESCE(v_elem->>'payee_key', '')), '');
    IF v_key IS NULL THEN
      v_key := CASE
        WHEN v_staff_id IS NOT NULL THEN 'STAFF:' || v_staff_id::text
        WHEN v_payee_type = 'EXTERNAL' THEN 'EXT:' || upper(v_name) || ':' || regexp_replace(COALESCE(v_elem->>'phone', ''), '[^0-9]', '', 'g')
        ELSE 'INT_OTHER:' || upper(v_name) || ':' || regexp_replace(COALESCE(v_elem->>'phone', ''), '[^0-9]', '', 'g')
      END;
    END IF;

    v_qty := GREATEST(0.01, COALESCE((v_elem->>'quantity')::numeric, 1));
    v_unit_rate := COALESCE((v_elem->>'override_rate')::numeric, v_rate.default_rate);
    v_tada := COALESCE((v_elem->>'override_tada')::numeric, v_rate.ta_da_allowance);

    -- Save external / ad-hoc internal / bank-bearing payee in reusable Payee Directory
    IF v_staff_id IS NULL OR NULLIF(trim(COALESCE(v_elem->>'bank_account_no', '')), '') IS NOT NULL THEN
      INSERT INTO public.exam_remuneration_payees (
        institution_id, payee_group, staff_profile_id, payee_key, payee_code, full_name,
        designation, department_or_college, phone, email,
        bank_name, bank_account_no, bank_ifsc, pan_number, created_by, updated_by
      )
      VALUES (
        p_institution_id, v_group, v_staff_id, v_key,
        NULLIF(trim(COALESCE(v_elem->>'payee_code', '')), ''),
        v_name,
        NULLIF(trim(COALESCE(v_elem->>'designation', '')), ''),
        NULLIF(trim(COALESCE(v_elem->>'department_or_college', '')), ''),
        NULLIF(trim(COALESCE(v_elem->>'phone', '')), ''),
        NULLIF(trim(COALESCE(v_elem->>'email', '')), ''),
        NULLIF(trim(COALESCE(v_elem->>'bank_name', '')), ''),
        NULLIF(trim(COALESCE(v_elem->>'bank_account_no', '')), ''),
        NULLIF(upper(trim(COALESCE(v_elem->>'bank_ifsc', ''))), ''),
        NULLIF(upper(trim(COALESCE(v_elem->>'pan_number', ''))), ''),
        auth.uid(), auth.uid()
      )
      ON CONFLICT (institution_id, payee_key) DO UPDATE SET
        designation = COALESCE(EXCLUDED.designation, public.exam_remuneration_payees.designation),
        department_or_college = COALESCE(EXCLUDED.department_or_college, public.exam_remuneration_payees.department_or_college),
        phone = COALESCE(EXCLUDED.phone, public.exam_remuneration_payees.phone),
        email = COALESCE(EXCLUDED.email, public.exam_remuneration_payees.email),
        bank_name = COALESCE(EXCLUDED.bank_name, public.exam_remuneration_payees.bank_name),
        bank_account_no = COALESCE(EXCLUDED.bank_account_no, public.exam_remuneration_payees.bank_account_no),
        bank_ifsc = COALESCE(EXCLUDED.bank_ifsc, public.exam_remuneration_payees.bank_ifsc),
        pan_number = COALESCE(EXCLUDED.pan_number, public.exam_remuneration_payees.pan_number),
        updated_by = auth.uid(),
        updated_at = timezone('utc'::text, now());
    END IF;

    SELECT * INTO v_bill FROM public._ensure_draft_remuneration_bill(
      p_institution_id, p_exam_cycle_id, v_payee_type, v_staff_id, v_key,
      v_elem->>'payee_code', v_name, v_elem->>'designation',
      v_elem->>'department_or_college', v_elem->>'phone', v_elem->>'email'
    );

    SELECT * INTO v_calc FROM public._compute_remuneration_line(
      v_bill.bill_id, v_rate.duty_category, p_duty_date, v_qty,
      v_unit_rate, v_rate.min_amount, v_rate.max_amount, v_tada, v_rate.allowance_basis
    );

    v_desc := v_rate.label
      || CASE WHEN NULLIF(trim(COALESCE(p_custom_description, '')), '') IS NOT NULL
              THEN ' · ' || trim(p_custom_description) ELSE '' END
      || CASE WHEN v_calc.min_applied THEN ' [Min Guaranteed]' ELSE '' END;

    INSERT INTO public.exam_remuneration_bill_items (
      bill_id, institution_id, exam_cycle_id, duty_category, rate_code, description, duty_date,
      quantity, unit_rate, allowance_amount, line_total
    ) VALUES (
      v_bill.bill_id, p_institution_id, p_exam_cycle_id, v_rate.duty_category, v_rate.rate_code,
      v_desc, p_duty_date, v_qty, v_unit_rate, v_calc.effective_tada, v_calc.line_total
    );

    IF v_bill.created_new THEN v_bills_created := v_bills_created + 1;
    ELSIF NOT (v_bill.bill_id = ANY(v_touched_bills)) THEN v_bills_updated := v_bills_updated + 1; END IF;
    v_touched_bills := array_append(v_touched_bills, v_bill.bill_id);
    v_lines_added := v_lines_added + 1;
    v_total_amount := v_total_amount + v_calc.line_total;
  END LOOP;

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
    'total_amount', v_total_amount
  );
END;
$$;

COMMIT;
