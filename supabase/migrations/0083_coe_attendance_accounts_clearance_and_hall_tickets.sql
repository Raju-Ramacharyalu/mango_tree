-- =============================================================================
-- Migration 0083: COE Attendance Toggle, ARREAR_ONLY Auto-Approval,
-- Accounts-Owned Tuition Fee Clearance (Thresholds + Exclusive Overrides),
-- and Automatic Hall Ticket Visibility for Submitted/Approved Students
-- =============================================================================

BEGIN;

ALTER TABLE public.exam_cycles
  ADD COLUMN IF NOT EXISTS enforce_attendance boolean NOT NULL DEFAULT false;

CREATE OR REPLACE FUNCTION public.guard_exam_cycle_attendance_toggle()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
BEGIN
  IF TG_OP = 'UPDATE' AND NEW.enforce_attendance IS DISTINCT FROM OLD.enforce_attendance THEN
    IF auth.uid() IS NOT NULL AND NOT (
      public.is_platform_admin()
      OR public.is_institution_admin(NEW.institution_id)
      OR public.has_institution_role(NEW.institution_id, ARRAY['EXAM_CONTROLLER'])
    ) THEN
      RAISE EXCEPTION 'Unauthorized: Only the Controller of Examinations (COE) or Institution Admin can change the Attendance Enforcement toggle.';
    END IF;
  END IF;
  RETURN NEW;
END;
$function$;

DROP TRIGGER IF EXISTS trg_guard_exam_cycle_attendance ON public.exam_cycles;
CREATE TRIGGER trg_guard_exam_cycle_attendance
  BEFORE UPDATE OF enforce_attendance ON public.exam_cycles
  FOR EACH ROW EXECUTE FUNCTION public.guard_exam_cycle_attendance_toggle();

CREATE TABLE IF NOT EXISTS public.accounts_exam_clearance_overrides (
  id uuid DEFAULT gen_random_uuid() NOT NULL PRIMARY KEY,
  institution_id uuid NOT NULL REFERENCES public.institutions(id) ON DELETE CASCADE,
  student_id uuid NOT NULL REFERENCES public.students(id) ON DELETE CASCADE,
  exam_cycle_id uuid REFERENCES public.exam_cycles(id) ON DELETE CASCADE,
  academic_year text,
  decision text NOT NULL CHECK (decision IN ('ALLOW', 'HOLD')),
  reason text,
  approved_by uuid REFERENCES auth.users(id),
  approved_at timestamp with time zone DEFAULT timezone('utc'::text, now()) NOT NULL,
  expires_at timestamp with time zone,
  is_active boolean DEFAULT true NOT NULL,
  created_at timestamp with time zone DEFAULT timezone('utc'::text, now()) NOT NULL,
  updated_at timestamp with time zone DEFAULT timezone('utc'::text, now()) NOT NULL
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_accounts_exam_override_active
  ON public.accounts_exam_clearance_overrides (
    institution_id,
    student_id,
    COALESCE(exam_cycle_id, '00000000-0000-0000-0000-000000000000'::uuid)
  )
  WHERE is_active = true;

CREATE INDEX IF NOT EXISTS idx_accounts_exam_override_inst_student
  ON public.accounts_exam_clearance_overrides (institution_id, student_id, is_active);

ALTER TABLE public.accounts_exam_clearance_overrides ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS accounts_exam_override_select ON public.accounts_exam_clearance_overrides;
CREATE POLICY accounts_exam_override_select ON public.accounts_exam_clearance_overrides
  FOR SELECT TO authenticated
  USING (public.is_platform_staff() OR public.is_institution_member(institution_id));

DROP POLICY IF EXISTS accounts_exam_override_write ON public.accounts_exam_clearance_overrides;
CREATE POLICY accounts_exam_override_write ON public.accounts_exam_clearance_overrides
  FOR ALL TO authenticated
  USING (
    public.is_platform_admin()
    OR public.is_institution_admin(institution_id)
    OR public.has_institution_role(institution_id, ARRAY['FINANCE_CONTROLLER', 'FINANCE_CLERK'])
  )
  WITH CHECK (
    public.is_platform_admin()
    OR public.is_institution_admin(institution_id)
    OR public.has_institution_role(institution_id, ARRAY['FINANCE_CONTROLLER', 'FINANCE_CLERK'])
  );

CREATE OR REPLACE FUNCTION public.get_accounts_exam_clearance_policy(
  p_institution_id uuid
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_defaults jsonb := jsonb_build_object(
    'enforce_tuition_clearance', false,
    'block_scope', 'HALL_TICKET_ONLY',
    'min_paid_percentage', 50,
    'max_allowed_due_amount', 0,
    'threshold_match_mode', 'EITHER',
    'allow_if_no_fee_card', true,
    'hold_message', 'Tuition fee dues pending. Clear dues at Accounts Desk or obtain Accounts Exam Clearance to unlock your Hall Ticket.'
  );
  v_stored jsonb;
BEGIN
  IF auth.uid() IS NULL OR NOT (
    public.is_platform_staff() OR public.is_institution_member(p_institution_id)
  ) THEN
    RAISE EXCEPTION 'Unauthorized: Institution membership required.';
  END IF;

  SELECT setting_value INTO v_stored
  FROM public.institution_settings
  WHERE institution_id = p_institution_id
    AND setting_key = 'accounts_exam_clearance_policy'
  LIMIT 1;

  IF v_stored IS NULL OR jsonb_typeof(v_stored) <> 'object' THEN
    v_stored := '{}'::jsonb;
  END IF;

  RETURN v_defaults || v_stored;
END;
$function$;

REVOKE ALL ON FUNCTION public.get_accounts_exam_clearance_policy(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_accounts_exam_clearance_policy(uuid) TO authenticated;

CREATE OR REPLACE FUNCTION public.save_accounts_exam_clearance_policy(
  p_institution_id uuid,
  p_policy jsonb
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_existing jsonb;
  v_merged jsonb;
BEGIN
  IF auth.uid() IS NULL OR NOT (
    public.is_platform_admin()
    OR public.is_institution_admin(p_institution_id)
    OR public.has_institution_role(p_institution_id, ARRAY['FINANCE_CONTROLLER', 'FINANCE_CLERK'])
  ) THEN
    RAISE EXCEPTION 'Unauthorized: Accounts / Finance Controller or Institution Admin role required.';
  END IF;

  IF p_policy IS NULL OR jsonb_typeof(p_policy) <> 'object' THEN
    RAISE EXCEPTION 'Policy payload must be a JSON object.';
  END IF;

  SELECT setting_value INTO v_existing
  FROM public.institution_settings
  WHERE institution_id = p_institution_id
    AND setting_key = 'accounts_exam_clearance_policy'
  LIMIT 1;

  v_merged := COALESCE(CASE WHEN jsonb_typeof(v_existing) = 'object' THEN v_existing ELSE '{}'::jsonb END, '{}'::jsonb) || p_policy;

  UPDATE public.institution_settings
  SET setting_value = v_merged
  WHERE institution_id = p_institution_id
    AND setting_key = 'accounts_exam_clearance_policy';

  IF NOT FOUND THEN
    INSERT INTO public.institution_settings (institution_id, setting_key, setting_value)
    VALUES (p_institution_id, 'accounts_exam_clearance_policy', v_merged);
  END IF;

  RETURN public.get_accounts_exam_clearance_policy(p_institution_id);
END;
$function$;

REVOKE ALL ON FUNCTION public.save_accounts_exam_clearance_policy(uuid, jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.save_accounts_exam_clearance_policy(uuid, jsonb) TO authenticated;

CREATE OR REPLACE FUNCTION public.evaluate_student_accounts_exam_clearance(
  p_institution_id uuid,
  p_student_id uuid,
  p_exam_cycle_id uuid DEFAULT NULL::uuid
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_policy jsonb;
  v_enforce boolean;
  v_scope text;
  v_min_pct numeric;
  v_max_due numeric;
  v_mode text;
  v_allow_no_card boolean;
  v_hold_msg text;
  v_cycle_ay text := NULL;
  v_override record;
  v_has_override boolean := false;
  v_alloc record;
  v_has_alloc boolean := false;
  v_paid_pct numeric := 100;
  v_balance numeric := 0;
  v_net numeric := 0;
  v_paid numeric := 0;
  v_pct_ok boolean := true;
  v_due_ok boolean := true;
  v_threshold_ok boolean := true;
BEGIN
  SELECT setting_value INTO v_policy
  FROM public.institution_settings
  WHERE institution_id = p_institution_id
    AND setting_key = 'accounts_exam_clearance_policy'
  LIMIT 1;

  v_enforce := COALESCE((v_policy->>'enforce_tuition_clearance')::boolean, false);
  v_scope := COALESCE(NULLIF(trim(v_policy->>'block_scope'), ''), 'HALL_TICKET_ONLY');
  v_min_pct := GREATEST(0, LEAST(100, COALESCE((v_policy->>'min_paid_percentage')::numeric, 50)));
  v_max_due := GREATEST(0, COALESCE((v_policy->>'max_allowed_due_amount')::numeric, 0));
  v_mode := COALESCE(NULLIF(upper(trim(v_policy->>'threshold_match_mode')), ''), 'EITHER');
  v_allow_no_card := COALESCE((v_policy->>'allow_if_no_fee_card')::boolean, true);
  v_hold_msg := COALESCE(
    NULLIF(trim(v_policy->>'hold_message'), ''),
    'Tuition fee dues pending. Clear dues at Accounts Desk or obtain Accounts Exam Clearance to unlock your Hall Ticket.'
  );

  IF p_exam_cycle_id IS NOT NULL THEN
    SELECT academic_year INTO v_cycle_ay
    FROM public.exam_cycles
    WHERE id = p_exam_cycle_id AND institution_id = p_institution_id
    LIMIT 1;
  END IF;

  SELECT *
  INTO v_override
  FROM public.accounts_exam_clearance_overrides o
  WHERE o.institution_id = p_institution_id
    AND o.student_id = p_student_id
    AND o.is_active = true
    AND (o.expires_at IS NULL OR o.expires_at >= now())
    AND (
      (p_exam_cycle_id IS NOT NULL AND o.exam_cycle_id = p_exam_cycle_id)
      OR o.exam_cycle_id IS NULL
    )
  ORDER BY (o.exam_cycle_id IS NOT NULL) DESC, o.approved_at DESC
  LIMIT 1;
  v_has_override := FOUND;

  IF to_regclass('public.student_fee_allocations') IS NOT NULL THEN
    SELECT id, academic_year, net_payable, amount_paid, balance_due, status
    INTO v_alloc
    FROM public.student_fee_allocations
    WHERE institution_id = p_institution_id
      AND student_id = p_student_id
    ORDER BY
      (v_cycle_ay IS NOT NULL AND public.normalize_academic_year(academic_year) = public.normalize_academic_year(v_cycle_ay)) DESC,
      academic_year DESC,
      updated_at DESC
    LIMIT 1;
    v_has_alloc := FOUND;
  END IF;

  IF v_has_alloc THEN
    v_net := GREATEST(0, COALESCE(v_alloc.net_payable, 0));
    v_paid := GREATEST(0, COALESCE(v_alloc.amount_paid, 0));
    v_balance := GREATEST(0, COALESCE(v_alloc.balance_due, GREATEST(0, v_net - v_paid)));
    v_paid_pct := CASE WHEN v_net > 0 THEN round((v_paid / v_net) * 100, 2) ELSE 100 END;
  END IF;

  IF v_has_override THEN
    IF v_override.decision = 'ALLOW' THEN
      RETURN jsonb_build_object(
        'allowed', true,
        'source', 'EXCLUSIVE_ALLOW',
        'enforce_tuition_clearance', v_enforce,
        'block_scope', v_scope,
        'reason', COALESCE(NULLIF(trim(v_override.reason), ''), 'Exclusive exam approval granted by Accounts Dept.'),
        'net_payable', v_net,
        'amount_paid', v_paid,
        'balance_due', v_balance,
        'paid_percentage', v_paid_pct,
        'has_fee_card', v_has_alloc
      );
    ELSE
      RETURN jsonb_build_object(
        'allowed', false,
        'source', 'EXCLUSIVE_HOLD',
        'enforce_tuition_clearance', true,
        'block_scope', v_scope,
        'reason', 'Accounts Hold: ' || COALESCE(NULLIF(trim(v_override.reason), ''), v_hold_msg),
        'net_payable', v_net,
        'amount_paid', v_paid,
        'balance_due', v_balance,
        'paid_percentage', v_paid_pct,
        'has_fee_card', v_has_alloc
      );
    END IF;
  END IF;

  IF NOT v_enforce THEN
    RETURN jsonb_build_object(
      'allowed', true,
      'source', 'POLICY_OFF',
      'enforce_tuition_clearance', false,
      'block_scope', v_scope,
      'reason', NULL,
      'net_payable', v_net,
      'amount_paid', v_paid,
      'balance_due', v_balance,
      'paid_percentage', v_paid_pct,
      'has_fee_card', v_has_alloc
    );
  END IF;

  IF NOT v_has_alloc THEN
    RETURN jsonb_build_object(
      'allowed', v_allow_no_card,
      'source', CASE WHEN v_allow_no_card THEN 'NO_FEE_CARD_ALLOWED' ELSE 'NO_FEE_CARD_BLOCKED' END,
      'enforce_tuition_clearance', true,
      'block_scope', v_scope,
      'reason', CASE WHEN v_allow_no_card THEN NULL ELSE 'Accounts Hold: Annual fee card not initialized. Contact Accounts Desk.' END,
      'net_payable', 0,
      'amount_paid', 0,
      'balance_due', 0,
      'paid_percentage', 0,
      'has_fee_card', false
    );
  END IF;

  IF v_balance <= 0 OR v_net <= 0 THEN
    RETURN jsonb_build_object(
      'allowed', true,
      'source', 'FULLY_PAID',
      'enforce_tuition_clearance', true,
      'block_scope', v_scope,
      'reason', NULL,
      'net_payable', v_net,
      'amount_paid', v_paid,
      'balance_due', v_balance,
      'paid_percentage', v_paid_pct,
      'has_fee_card', true
    );
  END IF;

  v_pct_ok := (v_paid_pct >= v_min_pct);
  v_due_ok := (v_max_due > 0 AND v_balance <= v_max_due);
  IF v_mode = 'BOTH' THEN
    v_threshold_ok := (v_pct_ok AND (v_max_due = 0 OR v_balance <= v_max_due));
  ELSE
    v_threshold_ok := (v_pct_ok OR v_due_ok);
  END IF;

  RETURN jsonb_build_object(
    'allowed', v_threshold_ok,
    'source', CASE WHEN v_threshold_ok THEN 'THRESHOLD_CLEARED' ELSE 'DUES_BLOCKED' END,
    'enforce_tuition_clearance', true,
    'block_scope', v_scope,
    'reason', CASE
      WHEN v_threshold_ok THEN NULL
      ELSE format(
        'Accounts Hold: %s (Paid %s%% / ₹%s; Balance Due: ₹%s).',
        v_hold_msg,
        round(v_paid_pct, 1),
        to_char(v_paid, 'FM999,999,990'),
        to_char(v_balance, 'FM999,999,990')
      )
    END,
    'net_payable', v_net,
    'amount_paid', v_paid,
    'balance_due', v_balance,
    'paid_percentage', v_paid_pct,
    'has_fee_card', true
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.evaluate_student_accounts_exam_clearance(uuid, uuid, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.evaluate_student_accounts_exam_clearance(uuid, uuid, uuid) TO authenticated;

CREATE OR REPLACE FUNCTION public.upsert_accounts_exam_clearance_override(
  p_institution_id uuid,
  p_student_id uuid,
  p_decision text,
  p_reason text DEFAULT NULL::text,
  p_exam_cycle_id uuid DEFAULT NULL::uuid,
  p_academic_year text DEFAULT NULL::text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_uid uuid := auth.uid();
  v_clean text := upper(trim(COALESCE(p_decision, '')));
  v_sentinel uuid := '00000000-0000-0000-0000-000000000000'::uuid;
BEGIN
  IF v_uid IS NULL OR NOT (
    public.is_platform_admin()
    OR public.is_institution_admin(p_institution_id)
    OR public.has_institution_role(p_institution_id, ARRAY['FINANCE_CONTROLLER', 'FINANCE_CLERK'])
  ) THEN
    RAISE EXCEPTION 'Unauthorized: Accounts / Finance role required to manage exclusive exam clearance.';
  END IF;

  IF v_clean NOT IN ('ALLOW', 'HOLD', 'RESET') THEN
    RAISE EXCEPTION 'Decision must be ALLOW, HOLD, or RESET.';
  END IF;

  UPDATE public.accounts_exam_clearance_overrides
  SET is_active = false, updated_at = timezone('utc'::text, now())
  WHERE institution_id = p_institution_id
    AND student_id = p_student_id
    AND COALESCE(exam_cycle_id, v_sentinel) = COALESCE(p_exam_cycle_id, v_sentinel)
    AND is_active = true;

  IF v_clean <> 'RESET' THEN
    INSERT INTO public.accounts_exam_clearance_overrides (
      institution_id, student_id, exam_cycle_id, academic_year,
      decision, reason, approved_by, approved_at, is_active
    )
    VALUES (
      p_institution_id, p_student_id, p_exam_cycle_id, NULLIF(trim(COALESCE(p_academic_year, '')), ''),
      v_clean, NULLIF(trim(COALESCE(p_reason, '')), ''), v_uid, timezone('utc'::text, now()), true
    );
  END IF;

  RETURN public.evaluate_student_accounts_exam_clearance(p_institution_id, p_student_id, p_exam_cycle_id);
END;
$function$;

REVOKE ALL ON FUNCTION public.upsert_accounts_exam_clearance_override(uuid, uuid, text, text, uuid, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.upsert_accounts_exam_clearance_override(uuid, uuid, text, text, uuid, text) TO authenticated;

CREATE OR REPLACE FUNCTION public.get_accounts_exam_clearance_roster(
  p_institution_id uuid,
  p_exam_cycle_id uuid DEFAULT NULL::uuid,
  p_search text DEFAULT NULL::text,
  p_limit integer DEFAULT 200
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_q text := lower(trim(COALESCE(p_search, '')));
  v_rows jsonb := '[]'::jsonb;
BEGIN
  IF auth.uid() IS NULL OR NOT (
    public.is_platform_admin()
    OR public.is_institution_admin(p_institution_id)
    OR public.has_institution_role(p_institution_id, ARRAY['FINANCE_CONTROLLER', 'FINANCE_CLERK', 'PRINCIPAL_DIRECTOR'])
  ) THEN
    RAISE EXCEPTION 'Unauthorized: Accounts / Finance privileges required.';
  END IF;

  WITH base AS (
    SELECT
      s.id AS student_id,
      s.registration_number AS usn,
      s.full_name,
      COALESCE(p.code, 'GEN') AS program_code,
      COALESCE(ap.legacy_semester_id, ap.sequence_number, 1)::integer AS current_sem,
      COALESCE(se.enrollment_status, 'ACTIVE') AS enrollment_status,
      ov.id AS override_id,
      ov.decision AS override_decision,
      ov.reason AS override_reason,
      ov.exam_cycle_id AS override_cycle_id,
      ov.approved_at AS override_approved_at,
      public.evaluate_student_accounts_exam_clearance(p_institution_id, s.id, p_exam_cycle_id) AS eval
    FROM public.students s
    LEFT JOIN public.student_enrollments se ON se.student_id = s.id AND se.is_current = true
    LEFT JOIN public.programs p ON p.id = se.program_id
    LEFT JOIN public.academic_periods ap ON ap.id = se.current_period_id
    LEFT JOIN LATERAL (
      SELECT o.id, o.decision, o.reason, o.exam_cycle_id, o.approved_at
      FROM public.accounts_exam_clearance_overrides o
      WHERE o.institution_id = p_institution_id
        AND o.student_id = s.id
        AND o.is_active = true
        AND (o.expires_at IS NULL OR o.expires_at >= now())
        AND ((p_exam_cycle_id IS NOT NULL AND o.exam_cycle_id = p_exam_cycle_id) OR o.exam_cycle_id IS NULL)
      ORDER BY (o.exam_cycle_id IS NOT NULL) DESC, o.approved_at DESC
      LIMIT 1
    ) ov ON true
    WHERE s.institution_id = p_institution_id
      AND s.deleted_at IS NULL
      AND (
        v_q = ''
        OR lower(s.registration_number) LIKE '%' || v_q || '%'
        OR lower(s.full_name) LIKE '%' || v_q || '%'
        OR lower(COALESCE(p.code, '')) LIKE '%' || v_q || '%'
      )
      AND (
        v_q <> ''
        OR ov.id IS NOT NULL
        OR EXISTS (
          SELECT 1 FROM public.student_fee_allocations fa
          WHERE fa.institution_id = p_institution_id AND fa.student_id = s.id AND COALESCE(fa.balance_due, 0) > 0
        )
        OR (
          p_exam_cycle_id IS NOT NULL AND EXISTS (
            SELECT 1 FROM public.exam_registrations er
            WHERE er.institution_id = p_institution_id AND er.exam_cycle_id = p_exam_cycle_id AND er.student_id = s.id
          )
        )
      )
    LIMIT LEAST(GREATEST(COALESCE(p_limit, 200), 20), 500)
  )
  SELECT COALESCE(
    jsonb_agg(
      jsonb_build_object(
        'student_id', b.student_id,
        'usn', b.usn,
        'full_name', b.full_name,
        'program_code', b.program_code,
        'current_sem', b.current_sem,
        'enrollment_status', b.enrollment_status,
        'override_decision', b.override_decision,
        'override_reason', b.override_reason,
        'override_cycle_id', b.override_cycle_id,
        'override_approved_at', b.override_approved_at,
        'allowed', (b.eval->>'allowed')::boolean,
        'source', b.eval->>'source',
        'reason', b.eval->>'reason',
        'net_payable', COALESCE((b.eval->>'net_payable')::numeric, 0),
        'amount_paid', COALESCE((b.eval->>'amount_paid')::numeric, 0),
        'balance_due', COALESCE((b.eval->>'balance_due')::numeric, 0),
        'paid_percentage', COALESCE((b.eval->>'paid_percentage')::numeric, 0),
        'has_fee_card', COALESCE((b.eval->>'has_fee_card')::boolean, false)
      )
      ORDER BY
        ((b.eval->>'allowed')::boolean) ASC,
        COALESCE((b.eval->>'balance_due')::numeric, 0) DESC,
        b.usn ASC
    ),
    '[]'::jsonb
  )
  INTO v_rows
  FROM base b;

  RETURN v_rows;
END;
$function$;

REVOKE ALL ON FUNCTION public.get_accounts_exam_clearance_roster(uuid, uuid, text, integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_accounts_exam_clearance_roster(uuid, uuid, text, integer) TO authenticated;

CREATE OR REPLACE FUNCTION public._sync_student_hall_ticket_for_registration(
  p_institution_id uuid,
  p_exam_cycle_id uuid,
  p_registration_id uuid,
  p_actor_id uuid
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_reg record;
  v_cycle_code text;
  v_usn text;
  v_eligible_cnt integer := 0;
  v_detained_cnt integer := 0;
  v_accounts_eval jsonb;
  v_acct_allowed boolean := true;
  v_acct_reason text := NULL;
  v_challan_paid boolean := false;
  v_fee_cleared boolean := false;
  v_ht_status text := 'ISSUED';
  v_ht_reason text := NULL;
BEGIN
  SELECT * INTO v_reg
  FROM public.exam_registrations
  WHERE id = p_registration_id
    AND institution_id = p_institution_id
    AND exam_cycle_id = p_exam_cycle_id
  LIMIT 1;

  IF NOT FOUND THEN RETURN; END IF;

  SELECT upper(regexp_replace(code, '[^A-Za-z0-9]+', '', 'g'))
  INTO v_cycle_code
  FROM public.exam_cycles
  WHERE id = p_exam_cycle_id AND institution_id = p_institution_id;

  SELECT upper(trim(registration_number))
  INTO v_usn
  FROM public.students
  WHERE id = v_reg.student_id;

  IF v_cycle_code IS NULL OR v_usn IS NULL THEN RETURN; END IF;

  SELECT
    count(*) FILTER (WHERE is_online_exempt = false AND eligibility_status = 'ELIGIBLE')::integer,
    count(*) FILTER (WHERE eligibility_status = 'DETAINED')::integer
  INTO v_eligible_cnt, v_detained_cnt
  FROM public.exam_registration_courses
  WHERE registration_id = v_reg.id;

  SELECT EXISTS (
    SELECT 1 FROM public.exam_fee_challans
    WHERE institution_id = p_institution_id
      AND registration_id = v_reg.id
      AND status IN ('PAYMENT_SUBMITTED', 'ACCOUNTS_RECONCILED')
  ) INTO v_challan_paid;

  v_fee_cleared := (
    COALESCE(v_reg.total_fee, 0) <= 0
    OR v_reg.payment_status IN ('PAID', 'WAIVED')
    OR v_challan_paid
  );

  v_accounts_eval := public.evaluate_student_accounts_exam_clearance(p_institution_id, v_reg.student_id, p_exam_cycle_id);
  v_acct_allowed := COALESCE((v_accounts_eval->>'allowed')::boolean, true);
  v_acct_reason := v_accounts_eval->>'reason';

  IF NOT v_fee_cleared THEN
    v_ht_status := 'WITHHELD';
    v_ht_reason := format('Exam Fee Challan Pending (₹%s). Pay & submit UTR under Fee Challans to unlock immediately.', to_char(v_reg.total_fee, 'FM999,999,990'));
  ELSIF NOT v_acct_allowed THEN
    v_ht_status := 'WITHHELD';
    v_ht_reason := COALESCE(v_acct_reason, 'Accounts Hold: Clear tuition fee dues at Accounts Desk.');
  ELSIF v_eligible_cnt = 0 THEN
    v_ht_status := 'WITHHELD';
    v_ht_reason := CASE
      WHEN v_detained_cnt > 0 THEN 'Detained due to Attendance Shortage in all registered written courses.'
      ELSE 'No eligible written/lab courses in this exam cycle.'
    END;
  ELSE
    v_ht_status := 'ISSUED';
    v_ht_reason := NULL;
  END IF;

  INSERT INTO public.hall_tickets (
    institution_id, exam_cycle_id, registration_id, student_id,
    ticket_number, verification_code, status, withheld_reason,
    eligible_course_count, issued_by, created_by, updated_by
  )
  VALUES (
    p_institution_id, p_exam_cycle_id, v_reg.id, v_reg.student_id,
    'HT-' || v_cycle_code || '-' || v_usn,
    upper(substr(md5(gen_random_uuid()::text || v_reg.id::text || clock_timestamp()::text), 1, 12)),
    v_ht_status, v_ht_reason,
    v_eligible_cnt, p_actor_id, p_actor_id, p_actor_id
  )
  ON CONFLICT (exam_cycle_id, student_id)
  DO UPDATE SET
    registration_id = EXCLUDED.registration_id,
    eligible_course_count = EXCLUDED.eligible_course_count,
    status = CASE
      WHEN public.hall_tickets.status = 'REVOKED' THEN 'REVOKED'
      ELSE EXCLUDED.status
    END,
    withheld_reason = CASE
      WHEN public.hall_tickets.status = 'REVOKED' THEN public.hall_tickets.withheld_reason
      ELSE EXCLUDED.withheld_reason
    END,
    updated_by = p_actor_id,
    updated_at = timezone('utc'::text, now());
END;
$function$;

REVOKE ALL ON FUNCTION public._sync_student_hall_ticket_for_registration(uuid, uuid, uuid, uuid) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.submit_student_exam_application(
  p_institution_id uuid,
  p_exam_cycle_id uuid,
  p_regular_course_ids uuid[] DEFAULT ARRAY[]::uuid[],
  p_arrear_course_ids uuid[] DEFAULT ARRAY[]::uuid[],
  p_preview_usn text DEFAULT NULL::text,
  p_remarks text DEFAULT NULL::text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_uid uuid := auth.uid();
  v_user_email text;
  v_can_staff_act boolean := false;
  v_stu record;
  v_cycle record;
  v_fee_mode text;
  v_enforce_att boolean := false;
  v_att_cutoff numeric := 75;
  v_policy_json jsonb;
  v_accounts_eval jsonb;
  v_is_late boolean := false;
  v_reg_rule record;
  v_arr_rule record;
  v_has_reg_rule boolean := false;
  v_has_arr_rule boolean := false;
  v_existing_reg record;
  v_has_existing_reg boolean := false;
  v_reg_id uuid;

  v_clean_reg_ids uuid[] := ARRAY[]::uuid[];
  v_clean_arr_ids uuid[] := ARRAY[]::uuid[];
  v_cid uuid;
  v_course record;
  v_attempt integer;
  v_course_fee numeric(10,2);
  v_subject_total numeric(10,2) := 0;
  v_reg_fee_rate numeric(10,2) := 0;
  v_arr_fee_rate numeric(10,2) := 0;
  v_online_fee numeric(10,2) := 0;
  v_app_fee numeric(10,2) := 0;
  v_gc_fee numeric(10,2) := 0;
  v_late_fee numeric(10,2) := 0;
  v_total_fee numeric(10,2) := 0;
  v_should_bill_base boolean := false;

  v_sess_total numeric := 0;
  v_sess_present numeric := 0;
  v_course_att_pct numeric := 100;
  v_elig_status text := 'ELIGIBLE';
  v_detained_courses integer := 0;

  v_course_items jsonb := '[]'::jsonb;
  v_reg_type text;
  v_reg_status text;
  v_fee_cat text;
  v_pay_status text;
  v_challan_id uuid := NULL;
  v_challan_no text := NULL;
  v_prefix text := 'CH';
  v_ledger_code text := 'EXAM-FEE';
  v_pay_cfg record;
  v_has_reconciled boolean := false;
  v_remarks_final text;
BEGIN
  IF v_uid IS NULL OR NOT (
    public.is_platform_staff() OR public.is_institution_member(p_institution_id)
  ) THEN
    RAISE EXCEPTION 'Unauthorized: Institution membership required.';
  END IF;

  v_can_staff_act := (
    public.is_platform_admin()
    OR public.is_institution_admin(p_institution_id)
    OR public.is_lead_team(p_institution_id)
    OR public.has_institution_role(
      p_institution_id,
      ARRAY['EXAM_STAFF', 'FRONT_OFFICE', 'ADMISSIONS_HEAD', 'FINANCE_CLERK', 'FINANCE_CONTROLLER', 'DEPT_COORDINATOR']
    )
  );

  SELECT email INTO v_user_email FROM public.user_profiles WHERE id = v_uid;

  IF p_preview_usn IS NOT NULL AND trim(p_preview_usn) <> '' THEN
    IF NOT v_can_staff_act THEN
      RAISE EXCEPTION 'Unauthorized: Only Front Office / Exam Staff / Admins can submit on behalf of another USN.';
    END IF;
    SELECT
      s.id, s.registration_number, s.full_name,
      se.id AS enrollment_id, se.program_id, p.code AS program_code,
      upper(trim(COALESCE(p.program_level::text, 'UG'))) AS program_level,
      se.current_period_id,
      upper(trim(COALESCE(se.enrollment_status, 'ACTIVE'))) AS enrollment_status
    INTO v_stu
    FROM public.students s
    LEFT JOIN public.student_enrollments se ON se.student_id = s.id AND se.is_current = true
    LEFT JOIN public.programs p ON p.id = se.program_id
    WHERE s.institution_id = p_institution_id
      AND s.deleted_at IS NULL
      AND (
        upper(trim(s.registration_number)) = upper(trim(p_preview_usn))
        OR upper(trim(COALESCE(s.admission_number, ''))) = upper(trim(p_preview_usn))
      )
    LIMIT 1;
  ELSE
    SELECT
      s.id, s.registration_number, s.full_name,
      se.id AS enrollment_id, se.program_id, p.code AS program_code,
      upper(trim(COALESCE(p.program_level::text, 'UG'))) AS program_level,
      se.current_period_id,
      upper(trim(COALESCE(se.enrollment_status, 'ACTIVE'))) AS enrollment_status
    INTO v_stu
    FROM public.students s
    LEFT JOIN public.student_enrollments se ON se.student_id = s.id AND se.is_current = true
    LEFT JOIN public.programs p ON p.id = se.program_id
    WHERE s.institution_id = p_institution_id
      AND s.deleted_at IS NULL
      AND (
        s.user_id = v_uid
        OR (v_user_email IS NOT NULL AND lower(trim(COALESCE(s.email, ''))) = lower(trim(v_user_email)))
      )
    ORDER BY (s.user_id = v_uid) DESC NULLS LAST
    LIMIT 1;
  END IF;

  IF NOT FOUND OR v_stu.program_id IS NULL THEN
    RAISE EXCEPTION 'Student profile or active program enrollment not found.';
  END IF;

  SELECT *
  INTO v_cycle
  FROM public.exam_cycles
  WHERE id = p_exam_cycle_id
    AND institution_id = p_institution_id
    AND deleted_at IS NULL
  LIMIT 1;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Exam cycle not found.';
  END IF;

  IF NOT v_can_staff_act AND v_cycle.status <> 'REGISTRATION_OPEN' THEN
    RAISE EXCEPTION 'Exam registration is currently % for cycle %.', v_cycle.status, v_cycle.code;
  END IF;

  IF NOT v_can_staff_act AND v_cycle.registration_ends_at IS NOT NULL AND now() > v_cycle.registration_ends_at THEN
    RAISE EXCEPTION 'Exam registration deadline has passed for cycle %.', v_cycle.code;
  END IF;

  v_accounts_eval := public.evaluate_student_accounts_exam_clearance(p_institution_id, v_stu.id, v_cycle.id);
  IF NOT v_can_staff_act
     AND COALESCE((v_accounts_eval->>'allowed')::boolean, true) = false
     AND COALESCE(v_accounts_eval->>'block_scope', 'HALL_TICKET_ONLY') = 'BOTH_APPLICATION_AND_HALL_TICKET'
  THEN
    RAISE EXCEPTION '%', COALESCE(v_accounts_eval->>'reason', 'Exam application blocked by Accounts Dept due to pending tuition fee dues.');
  END IF;

  SELECT COALESCE(array_agg(DISTINCT x), ARRAY[]::uuid[])
  INTO v_clean_reg_ids
  FROM unnest(COALESCE(p_regular_course_ids, ARRAY[]::uuid[])) x
  WHERE x IS NOT NULL;

  SELECT COALESCE(array_agg(DISTINCT x), ARRAY[]::uuid[])
  INTO v_clean_arr_ids
  FROM unnest(COALESCE(p_arrear_course_ids, ARRAY[]::uuid[])) x
  WHERE x IS NOT NULL
    AND NOT (x = ANY(v_clean_reg_ids));

  IF cardinality(v_clean_reg_ids) = 0 AND cardinality(v_clean_arr_ids) = 0 THEN
    RAISE EXCEPTION 'Select at least one Regular or Arrear subject to submit your exam application.';
  END IF;

  IF cardinality(v_clean_reg_ids) > 0 AND v_stu.enrollment_status <> 'ACTIVE' AND NOT v_can_staff_act THEN
    RAISE EXCEPTION 'Regular subjects cannot be selected while enrollment status is %. Please select only Arrear / Backlog subjects.', v_stu.enrollment_status;
  END IF;

  SELECT *
  INTO v_existing_reg
  FROM public.exam_registrations
  WHERE institution_id = p_institution_id
    AND exam_cycle_id = v_cycle.id
    AND student_id = v_stu.id
  LIMIT 1;
  v_has_existing_reg := FOUND;

  IF v_has_existing_reg THEN
    SELECT EXISTS (
      SELECT 1 FROM public.exam_fee_challans
      WHERE institution_id = p_institution_id
        AND registration_id = v_existing_reg.id
        AND status IN ('PAYMENT_SUBMITTED', 'ACCOUNTS_RECONCILED')
    ) INTO v_has_reconciled;

    IF (v_existing_reg.payment_status = 'PAID' OR v_has_reconciled) AND NOT v_can_staff_act THEN
      RAISE EXCEPTION 'Your exam fee payment is already submitted/reconciled for %. Contact Front Office / COE to modify subjects.', v_cycle.code;
    END IF;
  END IF;

  v_fee_mode := COALESCE(v_cycle.fee_trigger_mode, 'ARREAR_ONLY');
  v_enforce_att := COALESCE(v_cycle.enforce_attendance, false);
  v_is_late := (v_cycle.late_fee_starts_at IS NOT NULL AND now() >= v_cycle.late_fee_starts_at);

  IF v_enforce_att THEN
    SELECT setting_value INTO v_policy_json
    FROM public.institution_settings
    WHERE institution_id = p_institution_id AND setting_key = 'academic_policy'
    LIMIT 1;
    v_att_cutoff := COALESCE((v_policy_json->>'condonation_attendance_pct')::numeric, 75);
  END IF;

  SELECT *
  INTO v_reg_rule
  FROM public.exam_fee_rules fr
  WHERE fr.institution_id = p_institution_id
    AND fr.is_active = true
    AND (
      fr.exam_cycle_id = v_cycle.id
      OR (fr.exam_cycle_id IS NULL AND fr.cycle_type = v_cycle.cycle_type)
    )
    AND (fr.program_level IS NULL OR upper(trim(fr.program_level)) = v_stu.program_level)
  ORDER BY
    (fr.exam_cycle_id = v_cycle.id) DESC,
    (upper(trim(COALESCE(fr.program_level, ''))) = v_stu.program_level) DESC,
    fr.created_at DESC
  LIMIT 1;
  v_has_reg_rule := FOUND;

  SELECT *
  INTO v_arr_rule
  FROM public.exam_fee_rules fr
  WHERE fr.institution_id = p_institution_id
    AND fr.is_active = true
    AND (
      (fr.exam_cycle_id = v_cycle.id AND (fr.subsequent_attempt_subject_fee > 0 OR fr.cycle_type IN ('ARREAR', 'SUPPLEMENTARY', 'SUMMER', 'ODE', 'MAKEUP')))
      OR (fr.exam_cycle_id IS NULL AND fr.cycle_type IN ('ARREAR', 'SUPPLEMENTARY'))
      OR fr.exam_cycle_id = v_cycle.id
    )
    AND (fr.program_level IS NULL OR upper(trim(fr.program_level)) = v_stu.program_level)
  ORDER BY
    (fr.exam_cycle_id = v_cycle.id AND fr.subsequent_attempt_subject_fee > 0) DESC,
    (fr.cycle_type = 'ARREAR' AND upper(trim(COALESCE(fr.program_level, ''))) = v_stu.program_level) DESC,
    (fr.cycle_type = 'ARREAR') DESC,
    (fr.exam_cycle_id = v_cycle.id) DESC,
    fr.created_at DESC
  LIMIT 1;
  v_has_arr_rule := FOUND;

  v_reg_fee_rate := CASE
    WHEN v_fee_mode = 'ARREAR_ONLY' THEN 0
    ELSE COALESCE(CASE WHEN v_has_reg_rule THEN v_reg_rule.first_attempt_subject_fee END, 0)
  END;

  v_arr_fee_rate := COALESCE(
    NULLIF(CASE WHEN v_has_arr_rule THEN v_arr_rule.subsequent_attempt_subject_fee END, 0),
    NULLIF(CASE WHEN v_has_arr_rule THEN v_arr_rule.first_attempt_subject_fee END, 0),
    NULLIF(CASE WHEN v_has_reg_rule THEN v_reg_rule.subsequent_attempt_subject_fee END, 0),
    NULLIF(CASE WHEN v_has_reg_rule THEN v_reg_rule.first_attempt_subject_fee END, 0),
    0
  );

  v_online_fee := COALESCE(
    CASE WHEN v_has_reg_rule THEN v_reg_rule.online_course_fee END,
    CASE WHEN v_has_arr_rule THEN v_arr_rule.online_course_fee END,
    0
  );

  v_should_bill_base := (
    (v_fee_mode = 'BOTH_REGULAR_AND_ARREAR' AND (cardinality(v_clean_reg_ids) > 0 OR cardinality(v_clean_arr_ids) > 0))
    OR (v_fee_mode = 'ARREAR_ONLY' AND cardinality(v_clean_arr_ids) > 0)
  );

  IF v_should_bill_base THEN
    v_app_fee := CASE
      WHEN v_fee_mode = 'ARREAR_ONLY' THEN COALESCE(CASE WHEN v_has_arr_rule THEN v_arr_rule.application_fee END, CASE WHEN v_has_reg_rule THEN v_reg_rule.application_fee END, 0)
      ELSE COALESCE(CASE WHEN v_has_reg_rule THEN v_reg_rule.application_fee END, CASE WHEN v_has_arr_rule THEN v_arr_rule.application_fee END, 0)
    END;
    v_gc_fee := CASE
      WHEN v_fee_mode = 'ARREAR_ONLY' THEN COALESCE(CASE WHEN v_has_arr_rule THEN v_arr_rule.grade_card_fee END, CASE WHEN v_has_reg_rule THEN v_reg_rule.grade_card_fee END, 0)
      ELSE COALESCE(CASE WHEN v_has_reg_rule THEN v_reg_rule.grade_card_fee END, CASE WHEN v_has_arr_rule THEN v_arr_rule.grade_card_fee END, 0)
    END;
    v_late_fee := CASE
      WHEN v_is_late THEN COALESCE(
        CASE WHEN v_fee_mode = 'ARREAR_ONLY' AND v_has_arr_rule THEN v_arr_rule.late_fee END,
        CASE WHEN v_has_reg_rule THEN v_reg_rule.late_fee END,
        CASE WHEN v_has_arr_rule THEN v_arr_rule.late_fee END,
        0
      )
      ELSE 0
    END;
  END IF;

  v_reg_type := CASE
    WHEN cardinality(v_clean_reg_ids) > 0 THEN 'REGULAR'
    WHEN v_cycle.cycle_type IN ('ARREAR', 'SUPPLEMENTARY', 'SUMMER', 'ODE', 'MAKEUP') THEN v_cycle.cycle_type
    ELSE 'ARREAR'
  END;

  v_remarks_final := COALESCE(
    NULLIF(trim(COALESCE(p_remarks, '')), ''),
    CASE
      WHEN cardinality(v_clean_reg_ids) > 0 AND cardinality(v_clean_arr_ids) > 0 THEN
        format('Combined Application: %s Regular + %s Arrear (%s)', cardinality(v_clean_reg_ids), cardinality(v_clean_arr_ids), v_fee_mode)
      WHEN cardinality(v_clean_arr_ids) > 0 THEN
        format('Arrear Application: %s Arrear subject(s)', cardinality(v_clean_arr_ids))
      ELSE
        format('Regular Application: %s Regular subject(s) (%s)', cardinality(v_clean_reg_ids), v_fee_mode)
    END
  );

  IF v_has_existing_reg THEN
    v_reg_id := v_existing_reg.id;
    DELETE FROM public.exam_registration_courses WHERE registration_id = v_reg_id;
  ELSE
    INSERT INTO public.exam_registrations (
      institution_id, exam_cycle_id, student_id, enrollment_id, program_id, academic_period_id,
      registration_type, status, application_fee, grade_card_fee, subject_fee_total, late_fee,
      payment_status, remarks, created_by, updated_by
    )
    VALUES (
      p_institution_id, v_cycle.id, v_stu.id, v_stu.enrollment_id, v_stu.program_id, v_stu.current_period_id,
      v_reg_type, 'SUBMITTED', 0, 0, 0, 0,
      'PENDING', v_remarks_final, v_uid, v_uid
    )
    RETURNING id INTO v_reg_id;
  END IF;

  FOREACH v_cid IN ARRAY v_clean_reg_ids LOOP
    SELECT
      cc.id, cc.course_code, cc.title,
      COALESCE(cat.is_online, false) AS is_online,
      (upper(COALESCE(cat.code, '')) = 'AUDIT') AS is_audit
    INTO v_course
    FROM public.course_catalog cc
    LEFT JOIN public.course_categories cat ON cat.id = cc.course_category_id
    WHERE cc.id = v_cid AND cc.institution_id = p_institution_id AND cc.deleted_at IS NULL
    LIMIT 1;

    IF NOT FOUND THEN CONTINUE; END IF;

    IF v_fee_mode = 'ARREAR_ONLY' OR v_course.is_audit THEN
      v_course_fee := 0;
    ELSIF v_course.is_online THEN
      v_course_fee := v_online_fee;
    ELSE
      v_course_fee := v_reg_fee_rate;
    END IF;

    v_elig_status := CASE WHEN v_course.is_online THEN 'EXEMPT' ELSE 'ELIGIBLE' END;
    IF v_enforce_att AND NOT v_course.is_online THEN
      SELECT
        COALESCE(sum(COALESCE(s.hours_count, 1)), 0),
        COALESCE(sum(COALESCE(s.hours_count, 1)) FILTER (WHERE upper(trim(COALESCE(r.status, ''))) IN ('PRESENT', 'P', 'OD', 'LATE', 'DUTY', 'MEDICAL_EXCUSED', 'EXCUSED')), 0)
      INTO v_sess_total, v_sess_present
      FROM public.attendance_records r
      JOIN public.attendance_sessions s ON s.id = r.session_id
      WHERE r.institution_id = p_institution_id
        AND r.student_id = v_stu.id
        AND s.course_id = v_course.id
        AND public.normalize_academic_year(s.academic_year) = public.normalize_academic_year(v_cycle.academic_year)
        AND (v_cycle.term NOT IN ('ODD', 'EVEN') OR upper(trim(COALESCE(s.term, ''))) = upper(trim(v_cycle.term)));

      IF v_sess_total > 0 THEN
        v_course_att_pct := round((v_sess_present / v_sess_total) * 100, 2);
        IF v_course_att_pct < v_att_cutoff THEN
          v_elig_status := 'DETAINED';
          v_detained_courses := v_detained_courses + 1;
        END IF;
      END IF;
    END IF;

    v_subject_total := v_subject_total + v_course_fee;

    INSERT INTO public.exam_registration_courses (
      institution_id, exam_cycle_id, registration_id, student_id, course_id, academic_period_id,
      attempt_number, registration_category, is_online_exempt, subject_fee, eligibility_status,
      created_by, updated_by
    )
    VALUES (
      p_institution_id, v_cycle.id, v_reg_id, v_stu.id, v_course.id, v_stu.current_period_id,
      1, 'REGULAR', v_course.is_online, v_course_fee, v_elig_status,
      v_uid, v_uid
    );

    v_course_items := v_course_items || jsonb_build_object(
      'course_code', v_course.course_code,
      'course_title', '[REG] ' || v_course.title,
      'fee', v_course_fee,
      'category', 'REGULAR'
    );
  END LOOP;

  FOREACH v_cid IN ARRAY v_clean_arr_ids LOOP
    SELECT
      cc.id, cc.course_code, cc.title,
      COALESCE(cat.is_online, false) AS is_online,
      (upper(COALESCE(cat.code, '')) = 'AUDIT') AS is_audit
    INTO v_course
    FROM public.course_catalog cc
    LEFT JOIN public.course_categories cat ON cat.id = cc.course_category_id
    WHERE cc.id = v_cid AND cc.institution_id = p_institution_id AND cc.deleted_at IS NULL
    LIMIT 1;

    IF NOT FOUND THEN CONTINUE; END IF;

    SELECT GREATEST(2, count(DISTINCT exam_cycle_id)::integer + 1)
    INTO v_attempt
    FROM public.exam_course_results
    WHERE institution_id = p_institution_id
      AND student_id = v_stu.id
      AND course_id = v_course.id
      AND is_published = true;

    IF v_course.is_audit THEN
      v_course_fee := 0;
    ELSIF v_course.is_online THEN
      v_course_fee := v_online_fee;
    ELSE
      v_course_fee := v_arr_fee_rate;
    END IF;

    v_subject_total := v_subject_total + v_course_fee;

    INSERT INTO public.exam_registration_courses (
      institution_id, exam_cycle_id, registration_id, student_id, course_id, academic_period_id,
      attempt_number, registration_category, is_online_exempt, subject_fee, eligibility_status,
      created_by, updated_by
    )
    VALUES (
      p_institution_id, v_cycle.id, v_reg_id, v_stu.id, v_course.id, v_stu.current_period_id,
      v_attempt,
      CASE WHEN v_cycle.cycle_type IN ('SUMMER', 'ODE') THEN v_cycle.cycle_type ELSE 'ARREAR' END,
      v_course.is_online, v_course_fee,
      CASE WHEN v_course.is_online THEN 'EXEMPT' ELSE 'ELIGIBLE' END,
      v_uid, v_uid
    );

    v_course_items := v_course_items || jsonb_build_object(
      'course_code', v_course.course_code,
      'course_title', '[ARR] ' || v_course.title,
      'fee', v_course_fee,
      'category', 'ARREAR'
    );
  END LOOP;

  v_total_fee := v_app_fee + v_gc_fee + v_subject_total + v_late_fee;
  v_pay_status := CASE WHEN v_total_fee <= 0 THEN 'WAIVED' ELSE 'PENDING' END;
  v_reg_status := CASE
    WHEN v_fee_mode = 'ARREAR_ONLY' OR v_total_fee <= 0 THEN 'APPROVED'
    ELSE 'SUBMITTED'
  END;

  UPDATE public.exam_registrations
  SET
    registration_type = v_reg_type,
    status = v_reg_status,
    approved_at = CASE WHEN v_reg_status = 'APPROVED' THEN COALESCE(approved_at, timezone('utc'::text, now())) ELSE approved_at END,
    approved_by = CASE WHEN v_reg_status = 'APPROVED' THEN COALESCE(approved_by, v_uid) ELSE approved_by END,
    application_fee = v_app_fee,
    grade_card_fee = v_gc_fee,
    subject_fee_total = v_subject_total,
    late_fee = v_late_fee,
    payment_status = CASE WHEN payment_status = 'PAID' THEN 'PAID' ELSE v_pay_status END,
    remarks = v_remarks_final,
    updated_by = v_uid,
    updated_at = timezone('utc'::text, now())
  WHERE id = v_reg_id;

  UPDATE public.exam_fee_challans
  SET status = 'CANCELLED', remarks = COALESCE(remarks || ' | ', '') || 'Superseded by updated exam application', updated_by = v_uid, updated_at = now()
  WHERE institution_id = p_institution_id
    AND registration_id = v_reg_id
    AND status = 'GENERATED';

  IF v_total_fee > 0 THEN
    v_fee_cat := CASE
      WHEN v_cycle.cycle_type IN ('SUMMER', 'ODE') THEN v_cycle.cycle_type
      WHEN v_fee_mode = 'ARREAR_ONLY' OR cardinality(v_clean_reg_ids) = 0 THEN 'ARREAR'
      ELSE 'REGULAR'
    END;

    SELECT challan_prefix, ledger_codes_json
    INTO v_pay_cfg
    FROM public.institution_payment_configs
    WHERE institution_id = p_institution_id
    LIMIT 1;

    IF FOUND THEN
      v_prefix := COALESCE(NULLIF(trim(v_pay_cfg.challan_prefix), ''), 'CH');
      v_ledger_code := COALESCE(NULLIF(v_pay_cfg.ledger_codes_json ->> v_fee_cat, ''), 'EXAM-FEE');
    END IF;

    v_challan_no := format(
      '%s-%s-%s',
      upper(v_prefix),
      to_char(now(), 'YYMMDD'),
      upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 6))
    );

    INSERT INTO public.exam_fee_challans (
      institution_id, challan_number, student_id, usn, student_name, program_code,
      exam_cycle_id, cycle_code, registration_id, fee_category, ledger_code,
      application_fee, grade_card_fee, subject_fee, late_fee, total_amount,
      course_items_json, due_date, status, remarks, created_by, updated_by
    )
    VALUES (
      p_institution_id, v_challan_no, v_stu.id, v_stu.registration_number, v_stu.full_name, COALESCE(v_stu.program_code, 'GEN'),
      v_cycle.id, v_cycle.code, v_reg_id, v_fee_cat, v_ledger_code,
      v_app_fee, v_gc_fee, v_subject_total, v_late_fee, v_total_fee,
      v_course_items, COALESCE(v_cycle.registration_ends_at::date, current_date + 7), 'GENERATED',
      v_remarks_final, v_uid, v_uid
    )
    RETURNING id INTO v_challan_id;
  END IF;

  PERFORM public._sync_student_hall_ticket_for_registration(p_institution_id, v_cycle.id, v_reg_id, v_uid);

  RETURN jsonb_build_object(
    'ok', true,
    'registration_id', v_reg_id,
    'status', v_reg_status,
    'cycle_code', v_cycle.code,
    'fee_trigger_mode', v_fee_mode,
    'enforce_attendance', v_enforce_att,
    'detained_courses', v_detained_courses,
    'regular_count', cardinality(v_clean_reg_ids),
    'arrear_count', cardinality(v_clean_arr_ids),
    'application_fee', v_app_fee,
    'grade_card_fee', v_gc_fee,
    'subject_fee_total', v_subject_total,
    'late_fee', v_late_fee,
    'total_fee', v_total_fee,
    'payment_status', v_pay_status,
    'challan_id', v_challan_id,
    'challan_number', v_challan_no,
    'accounts_clearance', v_accounts_eval
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.submit_student_exam_application(uuid, uuid, uuid[], uuid[], text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.submit_student_exam_application(uuid, uuid, uuid[], uuid[], text, text) TO authenticated;

CREATE OR REPLACE FUNCTION public.issue_hall_tickets_for_cycle(
  p_institution_id uuid,
  p_exam_cycle_id uuid,
  p_require_paid boolean DEFAULT true,
  p_program_id uuid DEFAULT NULL::uuid
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_actor_id uuid := auth.uid();
  v_cycle record;
  v_policy_json jsonb;
  v_att_cutoff numeric := 75;
  v_rec record;
  v_existed boolean;
  v_issued integer := 0;
  v_updated integer := 0;
  v_skipped_ineligible integer := 0;
  v_withheld_accounts integer := 0;
BEGIN
  IF v_actor_id IS NULL OR NOT (
    public.is_platform_admin()
    OR public.is_institution_admin(p_institution_id)
    OR public.has_institution_role(p_institution_id, ARRAY['EXAM_CONTROLLER', 'PRINCIPAL_DIRECTOR'])
  ) THEN
    RAISE EXCEPTION 'Unauthorized: COE or Institution Admin privileges required to issue hall tickets.';
  END IF;

  SELECT * INTO v_cycle
  FROM public.exam_cycles
  WHERE id = p_exam_cycle_id
    AND institution_id = p_institution_id
    AND deleted_at IS NULL;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Exam cycle % not found for institution %.', p_exam_cycle_id, p_institution_id;
  END IF;

  UPDATE public.exam_registrations
  SET
    status = 'APPROVED',
    payment_status = CASE WHEN payment_status = 'PENDING' AND COALESCE(total_fee, 0) <= 0 THEN 'WAIVED' ELSE payment_status END,
    approved_at = COALESCE(approved_at, timezone('utc'::text, now())),
    approved_by = COALESCE(approved_by, v_actor_id),
    updated_by = v_actor_id
  WHERE institution_id = p_institution_id
    AND exam_cycle_id = p_exam_cycle_id
    AND status IN ('SUBMITTED', 'APPROVED')
    AND (p_program_id IS NULL OR program_id = p_program_id)
    AND (COALESCE(total_fee, 0) <= 0 OR COALESCE(v_cycle.fee_trigger_mode, 'ARREAR_ONLY') = 'ARREAR_ONLY');

  IF COALESCE(v_cycle.enforce_attendance, false) THEN
    SELECT setting_value INTO v_policy_json
    FROM public.institution_settings
    WHERE institution_id = p_institution_id AND setting_key = 'academic_policy'
    LIMIT 1;
    v_att_cutoff := COALESCE((v_policy_json->>'condonation_attendance_pct')::numeric, 75);

    WITH att_calc AS (
      SELECT
        r.student_id,
        s.course_id,
        sum(COALESCE(s.hours_count, 1)) AS total_hrs,
        sum(COALESCE(s.hours_count, 1)) FILTER (
          WHERE upper(trim(COALESCE(r.status, ''))) IN ('PRESENT', 'P', 'OD', 'LATE', 'DUTY', 'MEDICAL_EXCUSED', 'EXCUSED')
        ) AS present_hrs
      FROM public.attendance_records r
      JOIN public.attendance_sessions s ON s.id = r.session_id
      WHERE r.institution_id = p_institution_id
        AND public.normalize_academic_year(s.academic_year) = public.normalize_academic_year(v_cycle.academic_year)
        AND (v_cycle.term NOT IN ('ODD', 'EVEN') OR upper(trim(COALESCE(s.term, ''))) = upper(trim(v_cycle.term)))
      GROUP BY r.student_id, s.course_id
    )
    UPDATE public.exam_registration_courses erc
    SET
      eligibility_status = CASE
        WHEN ac.total_hrs > 0 AND round((ac.present_hrs / ac.total_hrs) * 100, 2) < v_att_cutoff THEN 'DETAINED'
        ELSE 'ELIGIBLE'
      END,
      updated_by = v_actor_id
    FROM att_calc ac
    WHERE erc.institution_id = p_institution_id
      AND erc.exam_cycle_id = p_exam_cycle_id
      AND erc.registration_category = 'REGULAR'
      AND erc.is_online_exempt = false
      AND erc.student_id = ac.student_id
      AND erc.course_id = ac.course_id;
  ELSE
    UPDATE public.exam_registration_courses
    SET eligibility_status = 'ELIGIBLE', updated_by = v_actor_id
    WHERE institution_id = p_institution_id
      AND exam_cycle_id = p_exam_cycle_id
      AND registration_category = 'REGULAR'
      AND is_online_exempt = false
      AND eligibility_status = 'DETAINED';
  END IF;

  FOR v_rec IN
    SELECT
      er.id AS registration_id,
      er.student_id,
      (
        SELECT count(*)::integer FROM public.exam_registration_courses erc
        WHERE erc.registration_id = er.id
          AND erc.is_online_exempt = false
          AND erc.eligibility_status = 'ELIGIBLE'
      ) AS eligible_cnt
    FROM public.exam_registrations er
    JOIN public.students s ON s.id = er.student_id AND s.deleted_at IS NULL
    WHERE er.institution_id = p_institution_id
      AND er.exam_cycle_id = p_exam_cycle_id
      AND er.status IN ('SUBMITTED', 'APPROVED')
      AND (p_program_id IS NULL OR er.program_id = p_program_id)
      AND (
        NOT p_require_paid
        OR COALESCE(er.total_fee, 0) <= 0
        OR er.payment_status IN ('PAID', 'WAIVED')
        OR EXISTS (
          SELECT 1 FROM public.exam_fee_challans ch
          WHERE ch.institution_id = p_institution_id
            AND ch.registration_id = er.id
            AND ch.status IN ('PAYMENT_SUBMITTED', 'ACCOUNTS_RECONCILED')
        )
      )
  LOOP
    IF v_rec.eligible_cnt = 0 THEN
      v_skipped_ineligible := v_skipped_ineligible + 1;
    END IF;

    SELECT EXISTS (
      SELECT 1 FROM public.hall_tickets
      WHERE exam_cycle_id = p_exam_cycle_id AND student_id = v_rec.student_id
    ) INTO v_existed;

    PERFORM public._sync_student_hall_ticket_for_registration(
      p_institution_id, p_exam_cycle_id, v_rec.registration_id, v_actor_id
    );

    IF v_existed THEN
      v_updated := v_updated + 1;
    ELSE
      v_issued := v_issued + 1;
    END IF;

    IF EXISTS (
      SELECT 1 FROM public.hall_tickets
      WHERE exam_cycle_id = p_exam_cycle_id
        AND student_id = v_rec.student_id
        AND status = 'WITHHELD'
        AND withheld_reason ILIKE 'Accounts Hold:%'
    ) THEN
      v_withheld_accounts := v_withheld_accounts + 1;
    END IF;
  END LOOP;

  RETURN jsonb_build_object(
    'issued', v_issued,
    'refreshed', v_updated,
    'skipped_no_eligible_courses', v_skipped_ineligible,
    'withheld_accounts', v_withheld_accounts
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.issue_hall_tickets_for_cycle(uuid, uuid, boolean, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.issue_hall_tickets_for_cycle(uuid, uuid, boolean, uuid) TO authenticated;

CREATE OR REPLACE FUNCTION public.get_student_portal_snapshot(
  p_institution_id uuid,
  p_exam_cycle_id uuid DEFAULT NULL::uuid,
  p_preview_usn text DEFAULT NULL::text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_uid uuid := auth.uid();
  v_user_email text;
  v_can_preview boolean := false;
  v_student record;
  v_results_cycle record;
  v_upcoming_cycle record;
  v_reg record;
  v_ht record;
  v_sem_res record;
  v_withheld_rec record;
  v_upcoming_cycle_json jsonb := NULL;
  v_results_cycle_json jsonb := NULL;
  v_reg_json jsonb := NULL;
  v_ht_json jsonb := NULL;
  v_sem_res_json jsonb := NULL;
  v_withheld_json jsonb := NULL;
  v_current_subjects jsonb := '[]'::jsonb;
  v_courses jsonb := '[]'::jsonb;
  v_results jsonb := '[]'::jsonb;
  v_published_cycles jsonb := '[]'::jsonb;
  v_consolidated jsonb := '[]'::jsonb;
  v_consolidated_summary jsonb := '{}'::jsonb;
  v_cycle_reg_sem integer := NULL;
  v_cycle_sem_label text := NULL;
  v_reg_sems integer[];
  v_arr_sems integer[];
  v_acct_eval jsonb := NULL;
  v_acct_allowed boolean := true;
  v_acct_reason text := NULL;
  v_challan_paid boolean := false;
  v_fee_cleared boolean := false;
  v_eligible_cnt integer := 0;
  v_clean_code text;
BEGIN
  IF v_uid IS NULL OR NOT (
    public.is_platform_staff() OR public.is_institution_member(p_institution_id)
  ) THEN
    RAISE EXCEPTION 'Unauthorized: Institution membership required.';
  END IF;

  v_can_preview := (
    public.is_platform_admin()
    OR public.is_institution_admin(p_institution_id)
    OR public.is_lead_team(p_institution_id)
    OR public.has_institution_role(p_institution_id, ARRAY['EXAM_STAFF', 'DEPT_COORDINATOR', 'FACULTY'])
  );

  SELECT email INTO v_user_email FROM public.user_profiles WHERE id = v_uid;

  IF p_preview_usn IS NOT NULL AND trim(p_preview_usn) <> '' THEN
    IF NOT v_can_preview THEN
      RAISE EXCEPTION 'Unauthorized: Students may only view their own portal record.';
    END IF;
    SELECT
      s.id, s.registration_number, s.admission_number, s.full_name, s.email, s.phone,
      s.photo_url, s.photo_pin,
      p.code AS program_code, p.name AS program_name,
      COALESCE(ap.legacy_semester_id, ap.sequence_number, 1) AS current_sem,
      asec.section_name,
      COALESCE(se.student_category, 'REGULAR') AS student_category
    INTO v_student
    FROM public.students s
    LEFT JOIN public.student_enrollments se ON se.student_id = s.id AND se.is_current = true
    LEFT JOIN public.programs p ON p.id = se.program_id
    LEFT JOIN public.academic_periods ap ON ap.id = se.current_period_id
    LEFT JOIN public.academic_sections asec ON asec.id = se.academic_section_id
    WHERE s.institution_id = p_institution_id
      AND s.deleted_at IS NULL
      AND (
        upper(trim(s.registration_number)) = upper(trim(p_preview_usn))
        OR upper(trim(COALESCE(s.admission_number, ''))) = upper(trim(p_preview_usn))
      )
    LIMIT 1;
  ELSE
    SELECT
      s.id, s.registration_number, s.admission_number, s.full_name, s.email, s.phone,
      s.photo_url, s.photo_pin,
      p.code AS program_code, p.name AS program_name,
      COALESCE(ap.legacy_semester_id, ap.sequence_number, 1) AS current_sem,
      asec.section_name,
      COALESCE(se.student_category, 'REGULAR') AS student_category
    INTO v_student
    FROM public.students s
    LEFT JOIN public.student_enrollments se ON se.student_id = s.id AND se.is_current = true
    LEFT JOIN public.programs p ON p.id = se.program_id
    LEFT JOIN public.academic_periods ap ON ap.id = se.current_period_id
    LEFT JOIN public.academic_sections asec ON asec.id = se.academic_section_id
    WHERE s.institution_id = p_institution_id
      AND s.deleted_at IS NULL
      AND (
        s.user_id = v_uid
        OR (v_user_email IS NOT NULL AND lower(trim(COALESCE(s.email, ''))) = lower(trim(v_user_email)))
      )
    ORDER BY (s.user_id = v_uid) DESC NULLS LAST
    LIMIT 1;
  END IF;

  IF NOT FOUND THEN
    RETURN jsonb_build_object(
      'found', false,
      'can_preview', v_can_preview,
      'reason', CASE
        WHEN p_preview_usn IS NOT NULL AND trim(p_preview_usn) <> '' THEN 'No student matched that USN / Admission Number.'
        ELSE 'Your login account is not yet linked to a student USN. Staff can enter a USN above to preview.'
      END
    );
  END IF;

  SELECT COALESCE(
    jsonb_agg(
      jsonb_build_object(
        'course_id', acr.course_id,
        'course_code', acr.course_code,
        'course_title', COALESCE(cc.title, acr.course_code),
        'credits', COALESCE(acr.credits, cc.default_credits, 0),
        'course_type', acr.course_type,
        'academic_year', acr.academic_year,
        'term', acr.term,
        'semester_number', acr.semester_number,
        'status', acr.status
      )
      ORDER BY public.vtu_course_sort_num(acr.course_code) ASC, acr.course_code ASC
    ),
    '[]'::jsonb
  )
  INTO v_current_subjects
  FROM public.academic_course_registrations acr
  LEFT JOIN public.course_catalog cc ON cc.id = acr.course_id
  WHERE acr.institution_id = p_institution_id
    AND acr.student_id = v_student.id
    AND acr.status = 'ACTIVE'
    AND acr.semester_number = v_student.current_sem;

  SELECT ec.id, ec.code, ec.name, ec.cycle_type, ec.academic_year, ec.term, ec.program_level, ec.target_semesters, ec.status
  INTO v_upcoming_cycle
  FROM public.exam_registrations er
  JOIN public.exam_cycles ec ON ec.id = er.exam_cycle_id AND ec.deleted_at IS NULL
  WHERE er.institution_id = p_institution_id
    AND er.student_id = v_student.id
    AND er.status IN ('SUBMITTED', 'APPROVED')
    AND ec.status NOT IN ('COMPLETED', 'ARCHIVED')
    AND NOT EXISTS (
      SELECT 1 FROM public.exam_semester_results esr
      WHERE esr.exam_cycle_id = ec.id
        AND esr.student_id = v_student.id
        AND esr.is_published = true
    )
  ORDER BY ec.is_default_active DESC, COALESCE(ec.exam_starts_on, ec.created_at::date) DESC
  LIMIT 1;

  IF FOUND THEN
    v_upcoming_cycle_json := to_jsonb(v_upcoming_cycle);

    SELECT id, registration_type, status, payment_status, payment_reference, total_fee
    INTO v_reg
    FROM public.exam_registrations
    WHERE institution_id = p_institution_id
      AND exam_cycle_id = v_upcoming_cycle.id
      AND student_id = v_student.id
    LIMIT 1;

    IF FOUND THEN
      v_reg_json := to_jsonb(v_reg);

      SELECT COALESCE(
        jsonb_agg(
          jsonb_build_object(
            'course_id', cc.id,
            'course_code', cc.course_code,
            'course_title', cc.title,
            'credits', cc.default_credits,
            'registration_category', erc.registration_category,
            'eligibility_status', erc.eligibility_status,
            'is_online_exempt', COALESCE(erc.is_online_exempt, false),
            'is_cie_only', (COALESCE(cc.default_credits, 0) = 0 OR COALESCE(cat.default_max_see, 50) = 0),
            'exam_date', ets.exam_date,
            'session_code', ets.session_code,
            'start_time', ets.start_time,
            'end_time', ets.end_time,
            'is_omr_exam', COALESCE(ets.is_omr_exam, false),
            'room_number', er.room_number,
            'block_name', er.block_name,
            'floor_label', er.floor_label,
            'seat_label', esa.seat_label,
            'attendance_status', esa.attendance_status
          )
          ORDER BY
            ets.exam_date ASC NULLS LAST,
            ets.start_time ASC NULLS LAST,
            public.vtu_course_sort_num(cc.course_code) ASC,
            cc.course_code ASC
        ),
        '[]'::jsonb
      )
      INTO v_courses
      FROM public.exam_registration_courses erc
      JOIN public.course_catalog cc ON cc.id = erc.course_id
      LEFT JOIN public.course_categories cat ON cat.id = cc.course_category_id
      LEFT JOIN public.exam_timetable_slots ets ON ets.exam_cycle_id = v_upcoming_cycle.id AND ets.course_id = erc.course_id
      LEFT JOIN public.exam_seat_allotments esa
        ON esa.exam_cycle_id = v_upcoming_cycle.id AND esa.student_id = v_student.id AND esa.course_id = erc.course_id
      LEFT JOIN public.exam_rooms er ON er.id = esa.room_id
      WHERE erc.registration_id = v_reg.id;

      SELECT count(*)::integer
      INTO v_eligible_cnt
      FROM public.exam_registration_courses erc
      WHERE erc.registration_id = v_reg.id
        AND erc.is_online_exempt = false
        AND erc.eligibility_status = 'ELIGIBLE';

      SELECT EXISTS (
        SELECT 1 FROM public.exam_fee_challans ch
        WHERE ch.institution_id = p_institution_id
          AND ch.registration_id = v_reg.id
          AND ch.status IN ('PAYMENT_SUBMITTED', 'ACCOUNTS_RECONCILED')
      ) INTO v_challan_paid;

      v_fee_cleared := (
        COALESCE(v_reg.total_fee, 0) <= 0
        OR v_reg.payment_status IN ('PAID', 'WAIVED')
        OR v_challan_paid
      );
    END IF;

    v_acct_eval := public.evaluate_student_accounts_exam_clearance(p_institution_id, v_student.id, v_upcoming_cycle.id);
    v_acct_allowed := COALESCE((v_acct_eval->>'allowed')::boolean, true);
    v_acct_reason := v_acct_eval->>'reason';

    SELECT id, ticket_number, verification_code, status, withheld_reason, eligible_course_count, issued_at
    INTO v_ht
    FROM public.hall_tickets
    WHERE institution_id = p_institution_id
      AND exam_cycle_id = v_upcoming_cycle.id
      AND student_id = v_student.id
    LIMIT 1;

    IF FOUND THEN
      v_ht_json := to_jsonb(v_ht);
      IF v_ht.status <> 'REVOKED' THEN
        IF NOT v_fee_cleared THEN
          v_ht_json := v_ht_json || jsonb_build_object(
            'status', 'WITHHELD',
            'withheld_reason', format('Exam Fee Challan Pending (₹%s). Pay & submit UTR under Fee Challans to unlock your Hall Ticket.', to_char(COALESCE(v_reg.total_fee, 0), 'FM999,999,990'))
          );
        ELSIF NOT v_acct_allowed THEN
          v_ht_json := v_ht_json || jsonb_build_object(
            'status', 'WITHHELD',
            'withheld_reason', COALESCE(v_acct_reason, 'Accounts Hold: Clear tuition fee dues at Accounts Desk.')
          );
        ELSIF v_ht.status = 'WITHHELD' AND (
          v_ht.withheld_reason ILIKE 'Accounts Hold:%'
          OR v_ht.withheld_reason ILIKE 'Exam Fee Challan Pending%'
        ) AND v_eligible_cnt > 0 THEN
          v_ht_json := v_ht_json || jsonb_build_object(
            'status', 'ISSUED',
            'withheld_reason', NULL,
            'eligible_course_count', v_eligible_cnt
          );
        END IF;
      END IF;
    ELSIF v_reg.id IS NOT NULL THEN
      v_clean_code := upper(regexp_replace(v_upcoming_cycle.code, '[^A-Za-z0-9]+', '', 'g'));
      IF NOT v_fee_cleared THEN
        v_ht_json := jsonb_build_object(
          'id', v_reg.id,
          'ticket_number', 'HT-' || v_clean_code || '-' || upper(trim(v_student.registration_number)),
          'verification_code', upper(substr(md5(v_reg.id::text), 1, 12)),
          'status', 'WITHHELD',
          'withheld_reason', format('Exam Fee Challan Pending (₹%s). Pay & submit UTR under Fee Challans to unlock your Hall Ticket.', to_char(COALESCE(v_reg.total_fee, 0), 'FM999,999,990')),
          'eligible_course_count', v_eligible_cnt,
          'issued_at', now()
        );
      ELSIF NOT v_acct_allowed THEN
        v_ht_json := jsonb_build_object(
          'id', v_reg.id,
          'ticket_number', 'HT-' || v_clean_code || '-' || upper(trim(v_student.registration_number)),
          'verification_code', upper(substr(md5(v_reg.id::text), 1, 12)),
          'status', 'WITHHELD',
          'withheld_reason', COALESCE(v_acct_reason, 'Accounts Hold: Clear tuition fee dues at Accounts Desk.'),
          'eligible_course_count', v_eligible_cnt,
          'issued_at', now()
        );
      ELSIF v_eligible_cnt > 0 THEN
        v_ht_json := jsonb_build_object(
          'id', v_reg.id,
          'ticket_number', 'HT-' || v_clean_code || '-' || upper(trim(v_student.registration_number)),
          'verification_code', upper(substr(md5(v_reg.id::text), 1, 12)),
          'status', 'ISSUED',
          'withheld_reason', NULL,
          'eligible_course_count', v_eligible_cnt,
          'issued_at', now()
        );
      END IF;
    END IF;
  END IF;

  SELECT COALESCE(
    jsonb_agg(
      jsonb_build_object(
        'id', pc.id,
        'code', pc.code,
        'name', pc.name,
        'cycle_type', pc.cycle_type,
        'academic_year', pc.academic_year,
        'exam_ends_on', pc.exam_ends_on,
        'course_count', pc.course_count
      )
      ORDER BY COALESCE(pc.exam_ends_on, pc.exam_starts_on, pc.created_at::date) DESC, public.vtu_cycle_sort_key(pc.code) DESC
    ),
    '[]'::jsonb
  )
  INTO v_published_cycles
  FROM (
    SELECT
      ec.id, ec.code, ec.name, ec.cycle_type, ec.academic_year, ec.exam_starts_on, ec.exam_ends_on, ec.created_at,
      count(ecr.id)::integer AS course_count
    FROM public.exam_course_results ecr
    JOIN public.exam_cycles ec ON ec.id = ecr.exam_cycle_id AND ec.deleted_at IS NULL
    WHERE ecr.institution_id = p_institution_id
      AND ecr.student_id = v_student.id
      AND ecr.is_published = true
    GROUP BY ec.id, ec.code, ec.name, ec.cycle_type, ec.academic_year, ec.exam_starts_on, ec.exam_ends_on, ec.created_at
  ) pc;

  SELECT COALESCE(
    jsonb_agg(
      to_jsonb(r)
      ORDER BY
        COALESCE(public.vtu_course_semester(r.course_code), r.semester_number, 1) ASC,
        public.vtu_course_sort_num(r.course_code) ASC,
        r.course_code ASC
    ),
    '[]'::jsonb
  )
  INTO v_consolidated
  FROM public.get_student_latest_course_status(p_institution_id, v_student.id, true) r;

  SELECT jsonb_build_object(
    'total_courses', count(*)::integer,
    'passed_courses', count(*) FILTER (WHERE result_status IN ('PASS', 'EXEMPT'))::integer,
    'active_backlogs', count(*) FILTER (
      WHERE upper(trim(COALESCE(grade_code, ''))) NOT IN ('PP', 'EX')
        AND (result_status NOT IN ('PASS', 'EXEMPT') OR upper(trim(COALESCE(grade_code, ''))) IN ('F', 'AB', 'NP', 'MP', 'WH', 'NE'))
    )::integer,
    'credits_attempted', COALESCE(sum(credits) FILTER (WHERE upper(trim(COALESCE(grade_code, ''))) NOT IN ('PP', 'NP')), 0),
    'credits_earned', COALESCE(sum(credits) FILTER (WHERE upper(trim(COALESCE(grade_code, ''))) NOT IN ('PP', 'NP') AND result_status IN ('PASS', 'EXEMPT')), 0),
    'cgpa', CASE
      WHEN COALESCE(
        sum(credits) FILTER (
          WHERE result_status = 'PASS'
            AND upper(trim(COALESCE(grade_code, ''))) NOT IN ('', 'PND', 'PENDING', 'PP', 'NP', 'EX')
        ),
        0
      ) > 0
        THEN round(
          (
            sum(COALESCE(grade_point, 0) * credits) FILTER (
              WHERE result_status = 'PASS'
                AND upper(trim(COALESCE(grade_code, ''))) NOT IN ('', 'PND', 'PENDING', 'PP', 'NP', 'EX')
            )
          )::numeric
          /
          (
            sum(credits) FILTER (
              WHERE result_status = 'PASS'
                AND upper(trim(COALESCE(grade_code, ''))) NOT IN ('', 'PND', 'PENDING', 'PP', 'NP', 'EX')
            )
          )::numeric,
          2
        )
      ELSE 0
    END
  )
  INTO v_consolidated_summary
  FROM public.get_student_latest_course_status(p_institution_id, v_student.id, true);

  IF p_exam_cycle_id IS NOT NULL THEN
    SELECT id, code, name, cycle_type, academic_year, term, program_level, target_semesters, status
    INTO v_results_cycle
    FROM public.exam_cycles
    WHERE id = p_exam_cycle_id AND institution_id = p_institution_id AND deleted_at IS NULL;
  ELSE
    SELECT ec.id, ec.code, ec.name, ec.cycle_type, ec.academic_year, ec.term, ec.program_level, ec.target_semesters, ec.status
    INTO v_results_cycle
    FROM public.exam_cycles ec
    WHERE ec.institution_id = p_institution_id
      AND ec.deleted_at IS NULL
      AND EXISTS (
        SELECT 1 FROM public.exam_course_results ecr
        WHERE ecr.exam_cycle_id = ec.id AND ecr.student_id = v_student.id AND ecr.is_published = true
      )
    ORDER BY COALESCE(ec.exam_ends_on, ec.exam_starts_on, ec.created_at::date) DESC, public.vtu_cycle_sort_key(ec.code) DESC
    LIMIT 1;
  END IF;

  IF FOUND THEN
    SELECT is_withheld, withheld_reason
    INTO v_withheld_rec
    FROM public.exam_semester_results
    WHERE institution_id = p_institution_id
      AND exam_cycle_id = v_results_cycle.id
      AND student_id = v_student.id
      AND (is_withheld = true OR overall_status = 'WITHHELD')
    LIMIT 1;

    IF FOUND THEN
      v_withheld_json := jsonb_build_object(
        'is_withheld', true,
        'reason', COALESCE(v_withheld_rec.withheld_reason, 'Withheld by COE Office')
      );
    ELSE
      SELECT total_courses, passed_courses, failed_courses, credits_registered, credits_earned, sgpa, overall_status, published_at
      INTO v_sem_res
      FROM public.exam_semester_results
      WHERE institution_id = p_institution_id
        AND exam_cycle_id = v_results_cycle.id
        AND student_id = v_student.id
        AND is_published = true
        AND is_withheld = false
      LIMIT 1;

      IF FOUND THEN
        v_sem_res_json := to_jsonb(v_sem_res);
      END IF;

      IF upper(COALESCE(v_results_cycle.cycle_type, 'REGULAR')) = 'REGULAR' THEN
        SELECT max(public.infer_course_semester_num(ecr.effective_course_code, 1))
        INTO v_cycle_reg_sem
        FROM public.exam_course_results ecr
        WHERE ecr.institution_id = p_institution_id
          AND ecr.exam_cycle_id = v_results_cycle.id
          AND ecr.student_id = v_student.id
          AND ecr.is_published = true
          AND (
            (v_results_cycle.term = 'EVEN' AND public.infer_course_semester_num(ecr.effective_course_code, 1) % 2 = 0)
            OR (v_results_cycle.term = 'ODD' AND public.infer_course_semester_num(ecr.effective_course_code, 1) % 2 = 1)
            OR v_results_cycle.term NOT IN ('ODD', 'EVEN')
          );
      END IF;

      WITH rows_eval AS (
        SELECT
          ecr.effective_course_code AS course_code,
          cc.title AS course_title,
          ecr.credits,
          public.infer_course_semester_num(ecr.effective_course_code, 1) AS course_semester,
          ecr.cie_marks,
          ecr.see_marks,
          ecr.total_marks,
          ecr.grade_code,
          ecr.grade_point,
          ecr.result_status,
          COALESCE(erc.registration_category, v_results_cycle.cycle_type) AS registration_category,
          COALESCE(erc.attempt_number, 1)::integer AS attempt_number,
          (
            upper(COALESCE(v_results_cycle.cycle_type, 'REGULAR')) <> 'REGULAR'
            OR COALESCE(erc.attempt_number, 1) > 1
            OR upper(COALESCE(erc.registration_category, '')) IN ('ARREAR', 'SUPPLEMENTARY', 'SUMMER', 'ODE', 'MAKEUP', 'IMPROVEMENT')
            OR (v_cycle_reg_sem IS NOT NULL AND public.infer_course_semester_num(ecr.effective_course_code, 1) <> v_cycle_reg_sem)
          ) AS is_arrear,
          COALESCE(ecr.is_graced, false) AS is_graced,
          COALESCE(ecr.grace_marks_added, 0) AS grace_marks_added
        FROM public.exam_course_results ecr
        JOIN public.course_catalog cc ON cc.id = ecr.course_id
        LEFT JOIN public.exam_registration_courses erc ON erc.id = ecr.registration_course_id
        WHERE ecr.institution_id = p_institution_id
          AND ecr.exam_cycle_id = v_results_cycle.id
          AND ecr.student_id = v_student.id
          AND ecr.is_published = true
      )
      SELECT
        COALESCE(
          jsonb_agg(
            to_jsonb(re)
            ORDER BY
              re.is_arrear ASC,
              re.course_semester ASC,
              public.vtu_course_sort_num(re.course_code) ASC,
              re.course_code ASC
          ),
          '[]'::jsonb
        ),
        ARRAY(SELECT DISTINCT re.course_semester FROM rows_eval re WHERE NOT re.is_arrear ORDER BY 1),
        ARRAY(SELECT DISTINCT re.course_semester FROM rows_eval re WHERE re.is_arrear ORDER BY 1)
      INTO v_results, v_reg_sems, v_arr_sems
      FROM rows_eval re;

      IF COALESCE(array_length(v_reg_sems, 1), 0) > 0 AND COALESCE(array_length(v_arr_sems, 1), 0) > 0 THEN
        v_cycle_sem_label := format(
          'Semester %s (Regular) & Semester %s (Arrear)',
          array_to_string(v_reg_sems, ', '),
          array_to_string(v_arr_sems, ', ')
        );
      ELSIF COALESCE(array_length(v_reg_sems, 1), 0) > 0 THEN
        v_cycle_sem_label := format('Semester %s (Regular)', array_to_string(v_reg_sems, ', '));
      ELSIF COALESCE(array_length(v_arr_sems, 1), 0) > 0 THEN
        v_cycle_sem_label := format(
          'Semester %s (%s)',
          array_to_string(v_arr_sems, ', '),
          initcap(lower(COALESCE(v_results_cycle.cycle_type, 'Arrear')))
        );
      END IF;
    END IF;

    v_results_cycle_json := to_jsonb(v_results_cycle) || jsonb_build_object('semester_label', v_cycle_sem_label);
  END IF;

  RETURN jsonb_build_object(
    'found', true,
    'can_preview', v_can_preview,
    'student', to_jsonb(v_student),
    'current_subjects', v_current_subjects,
    'upcoming_cycle', v_upcoming_cycle_json,
    'cycle', v_results_cycle_json,
    'published_cycles', v_published_cycles,
    'consolidated_results', v_consolidated,
    'consolidated_summary', v_consolidated_summary,
    'frozen_semester_sgpas', public.get_student_frozen_regular_sgpas(p_institution_id, v_student.id, true),
    'withheld_notice', v_withheld_json,
    'registration', v_reg_json,
    'hall_ticket', v_ht_json,
    'accounts_clearance', v_acct_eval,
    'registered_courses', v_courses,
    'semester_result', v_sem_res_json,
    'course_results', v_results
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.get_student_portal_snapshot(uuid, uuid, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_student_portal_snapshot(uuid, uuid, text) TO authenticated;

UPDATE public.exam_registrations er
SET
  status = 'APPROVED',
  payment_status = 'WAIVED',
  approved_at = COALESCE(er.approved_at, timezone('utc'::text, now())),
  updated_at = timezone('utc'::text, now())
FROM public.exam_cycles ec
WHERE ec.id = er.exam_cycle_id
  AND ec.deleted_at IS NULL
  AND ec.status NOT IN ('COMPLETED', 'ARCHIVED')
  AND COALESCE(ec.fee_trigger_mode, 'ARREAR_ONLY') = 'ARREAR_ONLY'
  AND COALESCE(er.total_fee, 0) <= 0
  AND er.status IN ('SUBMITTED', 'APPROVED')
  AND (er.status <> 'APPROVED' OR er.payment_status <> 'WAIVED');

COMMIT;
