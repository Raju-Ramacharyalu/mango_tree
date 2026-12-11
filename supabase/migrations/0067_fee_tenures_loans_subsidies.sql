-- =============================================================================
-- Migration 0067: Configurable Fee Tenures (1/2/3-Term & Custom Amounts),
-- Education Loans, Govt Subsidies (SSP/SNQ/DBT), Strict Faculty Privacy RLS,
-- and Academic Roster Tags (BOS_SUBSTITUTE / BRIDGE)
-- =============================================================================

BEGIN;

ALTER TABLE public.student_fee_allocations
  ADD COLUMN IF NOT EXISTS tenure_plan_type text NOT NULL DEFAULT 'ANNUAL_1'
  CHECK (tenure_plan_type IN ('ANNUAL_1', 'TWO_TERM', 'THREE_TERM', 'CUSTOM'));

-- 1. Configurable Installments / Tenures per Student Fee Allocation
CREATE TABLE IF NOT EXISTS public.student_fee_installments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  institution_id uuid NOT NULL REFERENCES public.institutions(id) ON DELETE CASCADE,
  allocation_id uuid NOT NULL REFERENCES public.student_fee_allocations(id) ON DELETE CASCADE,
  student_id uuid NOT NULL REFERENCES public.students(id) ON DELETE CASCADE,
  academic_year text NOT NULL,
  installment_no integer NOT NULL CHECK (installment_no >= 1),
  label text NOT NULL,
  due_date date NOT NULL,
  due_amount numeric(12,2) NOT NULL CHECK (due_amount >= 0),
  paid_amount numeric(12,2) NOT NULL DEFAULT 0 CHECK (paid_amount >= 0),
  late_fee_amount numeric(12,2) NOT NULL DEFAULT 0 CHECK (late_fee_amount >= 0),
  grace_days integer NOT NULL DEFAULT 7 CHECK (grace_days >= 0),
  status text NOT NULL DEFAULT 'UNPAID' CHECK (status IN ('UNPAID', 'PARTIAL', 'PAID', 'DEFERRED', 'WAIVED')),
  payment_channel text,
  payment_reference text,
  paid_at timestamp with time zone,
  submitted_by_student boolean NOT NULL DEFAULT false,
  remarks text,
  created_by uuid REFERENCES auth.users(id),
  updated_by uuid REFERENCES auth.users(id),
  created_at timestamp with time zone NOT NULL DEFAULT timezone('utc'::text, now()),
  updated_at timestamp with time zone NOT NULL DEFAULT timezone('utc'::text, now()),
  UNIQUE (allocation_id, installment_no)
);

CREATE INDEX IF NOT EXISTS idx_fee_installments_alloc
  ON public.student_fee_installments (institution_id, allocation_id, installment_no);

-- 2. Government Subsidies & Scholarships (SSP / Vidyasiri / SNQ / NSP)
CREATE TABLE IF NOT EXISTS public.student_fee_subsidies (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  institution_id uuid NOT NULL REFERENCES public.institutions(id) ON DELETE CASCADE,
  allocation_id uuid NOT NULL REFERENCES public.student_fee_allocations(id) ON DELETE CASCADE,
  student_id uuid NOT NULL REFERENCES public.students(id) ON DELETE CASCADE,
  academic_year text NOT NULL,
  scheme_name text NOT NULL,
  accounting_mode text NOT NULL DEFAULT 'COLLEGE_OFFSET' CHECK (accounting_mode IN ('COLLEGE_OFFSET', 'STUDENT_DBT')),
  application_ref text,
  claimed_amount numeric(12,2) NOT NULL DEFAULT 0 CHECK (claimed_amount >= 0),
  sanctioned_amount numeric(12,2) NOT NULL DEFAULT 0 CHECK (sanctioned_amount >= 0),
  disbursed_amount numeric(12,2) NOT NULL DEFAULT 0 CHECK (disbursed_amount >= 0),
  status text NOT NULL DEFAULT 'APPLIED' CHECK (status IN ('APPLIED', 'VERIFIED_BY_COLLEGE', 'SANCTIONED', 'CREDITED', 'REJECTED')),
  deferred_until date,
  utr_reference text,
  submitted_by_student boolean NOT NULL DEFAULT false,
  remarks text,
  created_by uuid REFERENCES auth.users(id),
  updated_by uuid REFERENCES auth.users(id),
  created_at timestamp with time zone NOT NULL DEFAULT timezone('utc'::text, now()),
  updated_at timestamp with time zone NOT NULL DEFAULT timezone('utc'::text, now())
);

CREATE INDEX IF NOT EXISTS idx_fee_subsidies_alloc
  ON public.student_fee_subsidies (institution_id, allocation_id);

-- 3. Student Education Loans (Bank Sanction & NEFT Disbursement Shield)
CREATE TABLE IF NOT EXISTS public.student_education_loans (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  institution_id uuid NOT NULL REFERENCES public.institutions(id) ON DELETE CASCADE,
  allocation_id uuid NOT NULL REFERENCES public.student_fee_allocations(id) ON DELETE CASCADE,
  student_id uuid NOT NULL REFERENCES public.students(id) ON DELETE CASCADE,
  academic_year text NOT NULL,
  bank_name text NOT NULL,
  branch_name text,
  loan_account_ref text,
  sanctioned_amount numeric(12,2) NOT NULL DEFAULT 0 CHECK (sanctioned_amount >= 0),
  disbursed_amount numeric(12,2) NOT NULL DEFAULT 0 CHECK (disbursed_amount >= 0),
  expected_disbursement_date date,
  status text NOT NULL DEFAULT 'APPLIED' CHECK (
    status IN ('APPLIED', 'SANCTIONED_AWAITING_DISBURSEMENT', 'PARTIALLY_DISBURSED', 'DISBURSED', 'REJECTED')
  ),
  utr_reference text,
  disbursed_at timestamp with time zone,
  submitted_by_student boolean NOT NULL DEFAULT false,
  remarks text,
  created_by uuid REFERENCES auth.users(id),
  updated_by uuid REFERENCES auth.users(id),
  created_at timestamp with time zone NOT NULL DEFAULT timezone('utc'::text, now()),
  updated_at timestamp with time zone NOT NULL DEFAULT timezone('utc'::text, now())
);

CREATE INDEX IF NOT EXISTS idx_edu_loans_alloc
  ON public.student_education_loans (institution_id, allocation_id);

-- 4. STRICT PRIVACY RLS: Finance/Accounts/Admin OR the student themselves ONLY (NEVER Faculty)
ALTER TABLE public.student_fee_installments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.student_fee_subsidies ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.student_education_loans ENABLE ROW LEVEL SECURITY;

CREATE OR REPLACE FUNCTION public._can_manage_student_fees(p_institution_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT (
    public.is_platform_admin()
    OR public.is_institution_admin(p_institution_id)
    OR public.has_institution_role(
      p_institution_id,
      ARRAY['FINANCE_CONTROLLER', 'FINANCE_CLERK', 'PRINCIPAL_DIRECTOR', 'VICE_PRINCIPAL', 'FRONT_OFFICE', 'ADMISSIONS_OFFICER', 'ADMISSIONS_HEAD']
    )
  );
$$;

CREATE OR REPLACE FUNCTION public._is_own_student_record(p_student_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.students s
    LEFT JOIN public.user_profiles up ON up.id = auth.uid()
    WHERE s.id = p_student_id
      AND s.deleted_at IS NULL
      AND (
        s.user_id = auth.uid()
        OR (up.email IS NOT NULL AND lower(trim(COALESCE(s.email, ''))) = lower(trim(up.email)))
      )
  );
$$;

DROP POLICY IF EXISTS fee_inst_select_policy ON public.student_fee_installments;
CREATE POLICY fee_inst_select_policy ON public.student_fee_installments
  FOR SELECT TO authenticated
  USING (public._can_manage_student_fees(institution_id) OR public._is_own_student_record(student_id));

DROP POLICY IF EXISTS fee_inst_write_policy ON public.student_fee_installments;
CREATE POLICY fee_inst_write_policy ON public.student_fee_installments
  FOR ALL TO authenticated
  USING (public._can_manage_student_fees(institution_id))
  WITH CHECK (public._can_manage_student_fees(institution_id));

DROP POLICY IF EXISTS fee_sub_select_policy ON public.student_fee_subsidies;
CREATE POLICY fee_sub_select_policy ON public.student_fee_subsidies
  FOR SELECT TO authenticated
  USING (public._can_manage_student_fees(institution_id) OR public._is_own_student_record(student_id));

DROP POLICY IF EXISTS fee_sub_write_policy ON public.student_fee_subsidies;
CREATE POLICY fee_sub_write_policy ON public.student_fee_subsidies
  FOR ALL TO authenticated
  USING (public._can_manage_student_fees(institution_id))
  WITH CHECK (public._can_manage_student_fees(institution_id));

DROP POLICY IF EXISTS fee_loan_select_policy ON public.student_education_loans;
CREATE POLICY fee_loan_select_policy ON public.student_education_loans
  FOR SELECT TO authenticated
  USING (public._can_manage_student_fees(institution_id) OR public._is_own_student_record(student_id));

DROP POLICY IF EXISTS fee_loan_write_policy ON public.student_education_loans;
CREATE POLICY fee_loan_write_policy ON public.student_education_loans
  FOR ALL TO authenticated
  USING (public._can_manage_student_fees(institution_id))
  WITH CHECK (public._can_manage_student_fees(institution_id));

-- 5. Configure Student Fee Installment Schedule (Auto-preserves prior paid amount FIFO)
CREATE OR REPLACE FUNCTION public.configure_student_fee_installments_atomic(
  p_institution_id uuid,
  p_allocation_id uuid,
  p_plan_type text,
  p_installments jsonb
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_alloc public.student_fee_allocations%ROWTYPE;
  v_item jsonb;
  v_idx integer := 0;
  v_rem_paid numeric(12,2);
  v_due numeric(12,2);
  v_apply numeric(12,2);
  v_status text;
BEGIN
  IF auth.uid() IS NULL OR NOT public._can_manage_student_fees(p_institution_id) THEN
    RAISE EXCEPTION 'Unauthorized: Accounts/Finance privileges required to configure fee tenures.';
  END IF;

  SELECT * INTO v_alloc
  FROM public.student_fee_allocations
  WHERE id = p_allocation_id AND institution_id = p_institution_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Student fee allocation not found.';
  END IF;

  UPDATE public.student_fee_allocations
  SET tenure_plan_type = upper(trim(COALESCE(p_plan_type, 'CUSTOM'))),
      updated_by = auth.uid(),
      updated_at = timezone('utc'::text, now())
  WHERE id = v_alloc.id;

  DELETE FROM public.student_fee_installments WHERE allocation_id = v_alloc.id;

  v_rem_paid := GREATEST(0, COALESCE(v_alloc.amount_paid, 0));

  FOR v_item IN SELECT * FROM jsonb_array_elements(COALESCE(p_installments, '[]'::jsonb)) LOOP
    v_idx := v_idx + 1;
    v_due := GREATEST(0, COALESCE((v_item->>'due_amount')::numeric, 0));
    v_apply := LEAST(v_due, v_rem_paid);
    v_rem_paid := GREATEST(0, v_rem_paid - v_apply);
    v_status := CASE
      WHEN v_due = 0 OR v_apply >= v_due THEN 'PAID'
      WHEN v_apply > 0 THEN 'PARTIAL'
      ELSE 'UNPAID'
    END;

    INSERT INTO public.student_fee_installments (
      institution_id, allocation_id, student_id, academic_year,
      installment_no, label, due_date, due_amount, paid_amount, status,
      created_by, updated_by
    ) VALUES (
      p_institution_id, v_alloc.id, v_alloc.student_id, v_alloc.academic_year,
      v_idx,
      COALESCE(NULLIF(trim(COALESCE(v_item->>'label', '')), ''), 'Installment ' || v_idx),
      COALESCE((v_item->>'due_date')::date, CURRENT_DATE),
      v_due, v_apply, v_status,
      auth.uid(), auth.uid()
    );
  END LOOP;

  RETURN jsonb_build_object('allocation_id', v_alloc.id, 'installments_created', v_idx);
END;
$$;

-- 6. Post Payment Receipt FIFO (Self Payment / Bank Loan NEFT / Govt Subsidy Credit)
CREATE OR REPLACE FUNCTION public.post_student_fee_payment_fifo_atomic(
  p_institution_id uuid,
  p_allocation_id uuid,
  p_amount numeric,
  p_payment_mode text DEFAULT 'UPI_QR',
  p_payment_ref text DEFAULT NULL,
  p_source_type text DEFAULT 'SELF',
  p_source_id uuid DEFAULT NULL,
  p_remarks text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_alloc public.student_fee_allocations%ROWTYPE;
  v_amt numeric(12,2) := round(GREATEST(0, COALESCE(p_amount, 0))::numeric, 2);
  v_new_paid numeric(12,2);
  v_new_status text;
  v_rem numeric(12,2);
  v_inst record;
  v_need numeric(12,2);
  v_apply numeric(12,2);
  v_src text := upper(trim(COALESCE(p_source_type, 'SELF')));
  v_ref text := NULLIF(trim(COALESCE(p_payment_ref, '')), '');
BEGIN
  IF auth.uid() IS NULL OR NOT public._can_manage_student_fees(p_institution_id) THEN
    RAISE EXCEPTION 'Unauthorized: Accounts/Finance privileges required to post payments.';
  END IF;

  IF v_amt <= 0 THEN
    RAISE EXCEPTION 'Payment amount must be greater than zero.';
  END IF;

  SELECT * INTO v_alloc
  FROM public.student_fee_allocations
  WHERE id = p_allocation_id AND institution_id = p_institution_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Fee allocation not found.';
  END IF;

  v_new_paid := round((v_alloc.amount_paid + v_amt)::numeric, 2);
  v_new_status := CASE
    WHEN v_new_paid >= v_alloc.net_payable THEN 'PAID'
    WHEN v_new_paid > 0 THEN 'PARTIAL'
    ELSE v_alloc.status
  END;

  UPDATE public.student_fee_allocations
  SET
    amount_paid = v_new_paid,
    status = v_new_status,
    last_payment_mode = COALESCE(NULLIF(trim(COALESCE(p_payment_mode, '')), ''), 'UPI_QR'),
    last_payment_ref = COALESCE(v_ref, last_payment_ref),
    last_paid_at = timezone('utc'::text, now()),
    updated_by = auth.uid(),
    updated_at = timezone('utc'::text, now())
  WHERE id = v_alloc.id;

  IF v_src = 'LOAN' AND p_source_id IS NOT NULL THEN
    UPDATE public.student_education_loans
    SET
      disbursed_amount = round((disbursed_amount + v_amt)::numeric, 2),
      utr_reference = COALESCE(v_ref, utr_reference),
      disbursed_at = timezone('utc'::text, now()),
      status = CASE
        WHEN (disbursed_amount + v_amt) >= sanctioned_amount THEN 'DISBURSED'
        ELSE 'PARTIALLY_DISBURSED'
      END,
      updated_by = auth.uid(),
      updated_at = timezone('utc'::text, now())
    WHERE id = p_source_id AND institution_id = p_institution_id;

  ELSIF v_src = 'SUBSIDY' AND p_source_id IS NOT NULL THEN
    UPDATE public.student_fee_subsidies
    SET
      disbursed_amount = round((disbursed_amount + v_amt)::numeric, 2),
      utr_reference = COALESCE(v_ref, utr_reference),
      status = CASE
        WHEN (disbursed_amount + v_amt) >= GREATEST(sanctioned_amount, 1) THEN 'CREDITED'
        ELSE 'SANCTIONED'
      END,
      updated_by = auth.uid(),
      updated_at = timezone('utc'::text, now())
    WHERE id = p_source_id AND institution_id = p_institution_id;

  ELSE
    -- FIFO allocation across open student installments
    v_rem := v_amt;
    FOR v_inst IN
      SELECT *
      FROM public.student_fee_installments
      WHERE allocation_id = v_alloc.id
        AND status IN ('UNPAID', 'PARTIAL', 'DEFERRED')
      ORDER BY installment_no ASC
      FOR UPDATE
    LOOP
      EXIT WHEN v_rem <= 0;
      v_need := GREATEST(0, v_inst.due_amount - v_inst.paid_amount);
      IF v_need <= 0 THEN CONTINUE; END IF;
      v_apply := LEAST(v_need, v_rem);
      v_rem := round((v_rem - v_apply)::numeric, 2);

      UPDATE public.student_fee_installments
      SET
        paid_amount = round((paid_amount + v_apply)::numeric, 2),
        status = CASE WHEN (paid_amount + v_apply) >= due_amount THEN 'PAID' ELSE 'PARTIAL' END,
        payment_channel = COALESCE(NULLIF(trim(COALESCE(p_payment_mode, '')), ''), payment_channel),
        payment_reference = COALESCE(v_ref, payment_reference),
        paid_at = timezone('utc'::text, now()),
        updated_by = auth.uid(),
        updated_at = timezone('utc'::text, now())
      WHERE id = v_inst.id;
    END LOOP;
  END IF;

  RETURN jsonb_build_object(
    'allocation_id', v_alloc.id,
    'amount_paid_total', v_new_paid,
    'status', v_new_status
  );
END;
$$;

-- 7. Get Student Tuition Fee Ledger (Self-Service Student Portal + Accounts Drawer; blocks Faculty)
CREATE OR REPLACE FUNCTION public.get_student_tuition_fee_ledger(
  p_institution_id uuid,
  p_student_id uuid DEFAULT NULL,
  p_preview_usn text DEFAULT NULL,
  p_academic_year text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_is_finance boolean := public._can_manage_student_fees(p_institution_id);
  v_user_email text;
  v_target_student_id uuid := p_student_id;
  v_alloc public.student_fee_allocations%ROWTYPE;
  v_insts jsonb := '[]'::jsonb;
  v_subs jsonb := '[]'::jsonb;
  v_loans jsonb := '[]'::jsonb;
  v_pay_cfg jsonb := NULL;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required.';
  END IF;

  SELECT email INTO v_user_email FROM public.user_profiles WHERE id = v_uid;

  IF v_target_student_id IS NULL THEN
    IF NULLIF(trim(COALESCE(p_preview_usn, '')), '') IS NOT NULL THEN
      IF NOT v_is_finance THEN
        RETURN jsonb_build_object('found', false, 'allocation', NULL, 'installments', '[]'::jsonb, 'subsidies', '[]'::jsonb, 'loans', '[]'::jsonb, 'payment_config', NULL);
      END IF;
      SELECT id INTO v_target_student_id
      FROM public.students
      WHERE institution_id = p_institution_id AND deleted_at IS NULL
        AND (upper(trim(registration_number)) = upper(trim(p_preview_usn)) OR upper(trim(COALESCE(admission_number, ''))) = upper(trim(p_preview_usn)))
      LIMIT 1;
    ELSE
      SELECT id INTO v_target_student_id
      FROM public.students
      WHERE institution_id = p_institution_id AND deleted_at IS NULL
        AND (user_id = v_uid OR (v_user_email IS NOT NULL AND lower(trim(COALESCE(email, ''))) = lower(trim(v_user_email))))
      ORDER BY (user_id = v_uid) DESC NULLS LAST
      LIMIT 1;
    END IF;
  END IF;

  IF v_target_student_id IS NULL THEN
    RETURN jsonb_build_object('found', false, 'allocation', NULL, 'installments', '[]'::jsonb, 'subsidies', '[]'::jsonb, 'loans', '[]'::jsonb, 'payment_config', NULL);
  END IF;

  -- Strict privacy guard: only Finance/Accounts/Admin or the student themselves
  IF NOT v_is_finance AND NOT public._is_own_student_record(v_target_student_id) THEN
    RETURN jsonb_build_object('found', false, 'allocation', NULL, 'installments', '[]'::jsonb, 'subsidies', '[]'::jsonb, 'loans', '[]'::jsonb, 'payment_config', NULL);
  END IF;

  SELECT * INTO v_alloc
  FROM public.student_fee_allocations
  WHERE institution_id = p_institution_id
    AND student_id = v_target_student_id
    AND (p_academic_year IS NULL OR trim(p_academic_year) = '' OR academic_year = trim(p_academic_year))
  ORDER BY academic_year DESC, created_at DESC
  LIMIT 1;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('found', false, 'allocation', NULL, 'installments', '[]'::jsonb, 'subsidies', '[]'::jsonb, 'loans', '[]'::jsonb, 'payment_config', NULL);
  END IF;

  SELECT COALESCE(jsonb_agg(to_jsonb(i) ORDER BY i.installment_no ASC), '[]'::jsonb)
  INTO v_insts
  FROM public.student_fee_installments i
  WHERE i.allocation_id = v_alloc.id;

  SELECT COALESCE(jsonb_agg(to_jsonb(s) ORDER BY s.created_at DESC), '[]'::jsonb)
  INTO v_subs
  FROM public.student_fee_subsidies s
  WHERE s.allocation_id = v_alloc.id;

  SELECT COALESCE(jsonb_agg(to_jsonb(l) ORDER BY l.created_at DESC), '[]'::jsonb)
  INTO v_loans
  FROM public.student_education_loans l
  WHERE l.allocation_id = v_alloc.id;

  SELECT jsonb_build_object(
    'beneficiary_name', pc.beneficiary_name,
    'bank_name', pc.bank_name,
    'bank_branch', pc.bank_branch,
    'account_number', pc.account_number,
    'ifsc_code', pc.ifsc_code,
    'upi_vpa', pc.upi_vpa,
    'upi_payee_name', pc.upi_payee_name,
    'gateway_payment_link', pc.gateway_payment_link,
    'instructions_note', pc.instructions_note
  )
  INTO v_pay_cfg
  FROM public.institution_payment_configs pc
  WHERE pc.institution_id = p_institution_id
  LIMIT 1;

  RETURN jsonb_build_object(
    'found', true,
    'allocation', to_jsonb(v_alloc),
    'installments', v_insts,
    'subsidies', v_subs,
    'loans', v_loans,
    'payment_config', v_pay_cfg
  );
END;
$$;

-- 8. Student Self-Service: Submit Installment Payment UTR
CREATE OR REPLACE FUNCTION public.submit_student_installment_utr_atomic(
  p_institution_id uuid,
  p_installment_id uuid,
  p_channel text,
  p_reference text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_inst public.student_fee_installments%ROWTYPE;
  v_ref text := upper(trim(COALESCE(p_reference, '')));
BEGIN
  IF length(v_ref) < 6 THEN
    RAISE EXCEPTION 'Enter a valid UTR / Transaction Reference (minimum 6 characters).';
  END IF;

  SELECT * INTO v_inst
  FROM public.student_fee_installments
  WHERE id = p_installment_id AND institution_id = p_institution_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Installment not found.';
  END IF;

  IF NOT public._can_manage_student_fees(p_institution_id) AND NOT public._is_own_student_record(v_inst.student_id) THEN
    RAISE EXCEPTION 'Unauthorized to submit UTR for this installment.';
  END IF;

  UPDATE public.student_fee_installments
  SET
    payment_channel = COALESCE(NULLIF(trim(COALESCE(p_channel, '')), ''), 'UPI_QR'),
    payment_reference = v_ref,
    submitted_by_student = true,
    updated_by = auth.uid(),
    updated_at = timezone('utc'::text, now())
  WHERE id = v_inst.id;

  RETURN jsonb_build_object('installment_id', v_inst.id, 'payment_reference', v_ref);
END;
$$;

-- 9. Student Self-Service: Submit Education Loan Sanction or Govt SSP Subsidy Claim
CREATE OR REPLACE FUNCTION public.submit_student_fee_support_claim_atomic(
  p_institution_id uuid,
  p_allocation_id uuid,
  p_claim_type text,
  p_provider_name text,
  p_reference_no text DEFAULT NULL,
  p_amount numeric DEFAULT 0,
  p_expected_date date DEFAULT NULL,
  p_accounting_mode text DEFAULT 'COLLEGE_OFFSET',
  p_remarks text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_alloc public.student_fee_allocations%ROWTYPE;
  v_type text := upper(trim(COALESCE(p_claim_type, '')));
  v_amt numeric(12,2) := round(GREATEST(0, COALESCE(p_amount, 0))::numeric, 2);
  v_new_id uuid;
BEGIN
  SELECT * INTO v_alloc
  FROM public.student_fee_allocations
  WHERE id = p_allocation_id AND institution_id = p_institution_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Fee allocation not found.';
  END IF;

  IF NOT public._can_manage_student_fees(p_institution_id) AND NOT public._is_own_student_record(v_alloc.student_id) THEN
    RAISE EXCEPTION 'Unauthorized to submit loan or subsidy claim for this student.';
  END IF;

  IF v_amt <= 0 THEN
    RAISE EXCEPTION 'Amount must be greater than zero.';
  END IF;

  IF v_type = 'LOAN' THEN
    INSERT INTO public.student_education_loans (
      institution_id, allocation_id, student_id, academic_year,
      bank_name, loan_account_ref, sanctioned_amount, expected_disbursement_date,
      status, submitted_by_student, remarks, created_by, updated_by
    ) VALUES (
      p_institution_id, v_alloc.id, v_alloc.student_id, v_alloc.academic_year,
      trim(p_provider_name), NULLIF(trim(COALESCE(p_reference_no, '')), ''),
      v_amt, p_expected_date, 'APPLIED', true, NULLIF(trim(COALESCE(p_remarks, '')), ''),
      auth.uid(), auth.uid()
    ) RETURNING id INTO v_new_id;
  ELSIF v_type = 'SUBSIDY' THEN
    INSERT INTO public.student_fee_subsidies (
      institution_id, allocation_id, student_id, academic_year,
      scheme_name, accounting_mode, application_ref, claimed_amount, sanctioned_amount,
      status, deferred_until, submitted_by_student, remarks, created_by, updated_by
    ) VALUES (
      p_institution_id, v_alloc.id, v_alloc.student_id, v_alloc.academic_year,
      trim(p_provider_name),
      CASE WHEN upper(COALESCE(p_accounting_mode, '')) = 'STUDENT_DBT' THEN 'STUDENT_DBT' ELSE 'COLLEGE_OFFSET' END,
      NULLIF(trim(COALESCE(p_reference_no, '')), ''),
      v_amt, 0, 'APPLIED', p_expected_date, true, NULLIF(trim(COALESCE(p_remarks, '')), ''),
      auth.uid(), auth.uid()
    ) RETURNING id INTO v_new_id;
  ELSE
    RAISE EXCEPTION 'Unsupported claim type: %. Use LOAN or SUBSIDY.', p_claim_type;
  END IF;

  RETURN jsonb_build_object('id', v_new_id, 'claim_type', v_type);
END;
$$;

-- 10. Faculty Roster Academic Tags ONLY (BOS_SUBSTITUTE / BRIDGE / DETAINED — ZERO financial data)
CREATE OR REPLACE FUNCTION public.get_course_academic_roster_tags(
  p_institution_id uuid,
  p_course_id uuid,
  p_academic_year text,
  p_term text
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_map jsonb;
BEGIN
  IF auth.uid() IS NULL OR NOT (
    public.is_platform_staff() OR public.is_institution_member(p_institution_id)
  ) THEN
    RAISE EXCEPTION 'Unauthorized';
  END IF;

  SELECT COALESCE(jsonb_object_agg(student_id::text, tag_label), '{}'::jsonb)
  INTO v_map
  FROM (
    SELECT
      r.student_id,
      CASE
        WHEN r.registration_source = 'BOS_EQUIVALENCE' AND r.course_type = 'BRIDGE' THEN 'BRIDGE'
        WHEN r.registration_source = 'BOS_EQUIVALENCE' THEN 'BOS_EQUIV'
        WHEN se.enrollment_status ILIKE '%DETAIN%' THEN 'REPEAT_DX'
        ELSE NULL
      END AS tag_label
    FROM public.academic_course_registrations r
    LEFT JOIN public.student_enrollments se
      ON se.student_id = r.student_id AND se.institution_id = r.institution_id AND se.is_current = true
    WHERE r.institution_id = p_institution_id
      AND r.course_id = p_course_id
      AND r.academic_year = trim(p_academic_year)
      AND r.term = upper(trim(p_term))
      AND r.status = 'ACTIVE'
  ) sub
  WHERE tag_label IS NOT NULL;

  RETURN v_map;
END;
$$;

GRANT EXECUTE ON FUNCTION public.configure_student_fee_installments_atomic(uuid, uuid, text, jsonb) TO authenticated;
GRANT EXECUTE ON FUNCTION public.post_student_fee_payment_fifo_atomic(uuid, uuid, numeric, text, text, text, uuid, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.get_student_tuition_fee_ledger(uuid, uuid, text, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.submit_student_installment_utr_atomic(uuid, uuid, text, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.submit_student_fee_support_claim_atomic(uuid, uuid, text, text, text, numeric, date, text, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.get_course_academic_roster_tags(uuid, uuid, text, text) TO authenticated;

COMMIT;
