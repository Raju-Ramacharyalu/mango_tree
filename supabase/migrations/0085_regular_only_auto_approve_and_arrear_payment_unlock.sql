-- =============================================================================
-- Migration 0085: Strict Regular-Only Auto-Approval (Never Auto-Approve Arrears),
-- Payment-Gated Arrear Activation, and Auto-Unlock Hall Tickets on UTR / Reconcile
-- =============================================================================

BEGIN;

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
  v_has_non_audit_arrear boolean := false;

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
  v_arrear_needs_payment boolean := false;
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

  IF cardinality(v_clean_arr_ids) > 0 THEN
    SELECT EXISTS (
      SELECT 1
      FROM public.course_catalog cc
      LEFT JOIN public.course_categories cat ON cat.id = cc.course_category_id
      WHERE cc.id = ANY(v_clean_arr_ids)
        AND cc.institution_id = p_institution_id
        AND cc.deleted_at IS NULL
        AND upper(COALESCE(cat.code, '')) <> 'AUDIT'
    ) INTO v_has_non_audit_arrear;

    IF v_has_non_audit_arrear AND (v_arr_fee_rate <= 0 AND v_app_fee <= 0 AND v_gc_fee <= 0) THEN
      RAISE EXCEPTION 'Arrear exam fee rules are not configured for % programs yet. Ask COE / Admin to configure an Arrear Fee Rule under Exams -> Fee Rules before submitting arrear applications.', v_stu.program_level;
    END IF;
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

  v_arrear_needs_payment := (cardinality(v_clean_arr_ids) > 0 AND (v_arr_fee_rate > 0 OR v_app_fee > 0 OR v_gc_fee > 0));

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
      CASE
        WHEN v_course.is_online THEN 'EXEMPT'
        WHEN v_arrear_needs_payment AND NOT v_has_reconciled THEN 'WITHHELD'
        ELSE 'ELIGIBLE'
      END,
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
  v_pay_status := CASE
    WHEN v_total_fee <= 0 THEN 'WAIVED'
    WHEN v_has_reconciled THEN 'PAID'
    ELSE 'PENDING'
  END;

  v_reg_status := CASE
    WHEN v_total_fee <= 0 AND cardinality(v_clean_arr_ids) = 0 THEN 'APPROVED'
    WHEN v_pay_status = 'PAID' THEN 'APPROVED'
    ELSE 'SUBMITTED'
  END;

  UPDATE public.exam_registrations
  SET
    registration_type = v_reg_type,
    status = v_reg_status,
    approved_at = CASE WHEN v_reg_status = 'APPROVED' THEN COALESCE(approved_at, timezone('utc'::text, now())) ELSE NULL END,
    approved_by = CASE WHEN v_reg_status = 'APPROVED' THEN COALESCE(approved_by, v_uid) ELSE NULL END,
    application_fee = v_app_fee,
    grade_card_fee = v_gc_fee,
    subject_fee_total = v_subject_total,
    late_fee = v_late_fee,
    payment_status = v_pay_status,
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
    'requires_payment', (v_total_fee > 0 AND v_pay_status <> 'PAID'),
    'accounts_clearance', v_accounts_eval
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.submit_student_exam_application(uuid, uuid, uuid[], uuid[], text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.submit_student_exam_application(uuid, uuid, uuid[], uuid[], text, text) TO authenticated;

CREATE OR REPLACE FUNCTION public.submit_challan_payment(
  p_institution_id uuid,
  p_challan_id uuid,
  p_channel text,
  p_reference text,
  p_paid_amount numeric DEFAULT NULL::numeric,
  p_remarks text DEFAULT NULL::text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_actor uuid := auth.uid();
  v_user_email text;
  v_is_staff boolean := false;
  v_is_finance boolean := false;
  v_ch record;
  v_cfg record;
  v_clean_ch text := upper(trim(COALESCE(p_channel, 'UPI_QR')));
  v_clean_ref text := upper(trim(COALESCE(p_reference, '')));
  v_next_status text;
  v_auto_unlock boolean := true;
  v_reg_cycle_id uuid;
BEGIN
  IF v_actor IS NULL OR NOT (
    public.is_platform_staff() OR public.is_institution_member(p_institution_id)
  ) THEN
    RAISE EXCEPTION 'Unauthorized: Institution membership required.';
  END IF;

  v_is_finance := (
    public.is_platform_admin()
    OR public.is_institution_admin(p_institution_id)
    OR public.has_institution_role(p_institution_id, ARRAY['FINANCE_CLERK', 'FINANCE_CONTROLLER'])
  );

  v_is_staff := (
    v_is_finance
    OR public.is_lead_team(p_institution_id)
    OR public.has_institution_role(p_institution_id, ARRAY['EXAM_STAFF', 'DEPT_COORDINATOR'])
  );

  SELECT * INTO v_ch
  FROM public.exam_fee_challans
  WHERE id = p_challan_id AND institution_id = p_institution_id
  LIMIT 1;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Challan not found.';
  END IF;

  IF v_ch.status IN ('CANCELLED', 'ACCOUNTS_RECONCILED') THEN
    RAISE EXCEPTION 'This challan is already % and cannot be modified.', v_ch.status;
  END IF;

  IF NOT v_is_staff THEN
    SELECT email INTO v_user_email FROM public.user_profiles WHERE id = v_actor;
    IF NOT EXISTS (
      SELECT 1 FROM public.students s
      WHERE s.id = v_ch.student_id
        AND (
          s.user_id = v_actor
          OR (v_user_email IS NOT NULL AND lower(trim(COALESCE(s.email, ''))) = lower(trim(v_user_email)))
        )
    ) THEN
      RAISE EXCEPTION 'Unauthorized: Students may only submit payment references for their own challans.';
    END IF;
  END IF;

  IF v_clean_ch <> 'COUNTER_CASH_DD' AND length(v_clean_ref) < 6 THEN
    RAISE EXCEPTION 'Enter a valid UTR / Transaction Reference (at least 6 characters).';
  END IF;

  IF v_clean_ref <> '' AND EXISTS (
    SELECT 1 FROM public.exam_fee_challans
    WHERE institution_id = p_institution_id
      AND id <> v_ch.id
      AND status <> 'CANCELLED'
      AND upper(trim(COALESCE(payment_reference, ''))) = v_clean_ref
  ) THEN
    RAISE EXCEPTION 'Duplicate Payment Reference: "%" is already linked to another active challan.', v_clean_ref;
  END IF;

  SELECT * INTO v_cfg
  FROM public.institution_payment_configs
  WHERE institution_id = p_institution_id;

  IF FOUND THEN
    v_auto_unlock := COALESCE(v_cfg.auto_unlock_on_utr, true);
  END IF;

  v_next_status := CASE
    WHEN v_clean_ch = 'COUNTER_CASH_DD' AND v_is_finance THEN 'ACCOUNTS_RECONCILED'
    ELSE 'PAYMENT_SUBMITTED'
  END;

  UPDATE public.exam_fee_challans
  SET
    status = v_next_status,
    payment_channel = v_clean_ch,
    payment_reference = NULLIF(v_clean_ref, ''),
    paid_amount = COALESCE(p_paid_amount, v_ch.total_amount),
    paid_at = now(),
    payment_submitted_by = v_actor,
    reconciled_at = CASE WHEN v_next_status = 'ACCOUNTS_RECONCILED' THEN now() ELSE reconciled_at END,
    reconciled_by = CASE WHEN v_next_status = 'ACCOUNTS_RECONCILED' THEN v_actor ELSE reconciled_by END,
    dispute_reason = CASE WHEN v_ch.status = 'DISPUTED' THEN NULL ELSE dispute_reason END,
    resolved_at = CASE WHEN v_ch.status = 'DISPUTED' THEN now() ELSE resolved_at END,
    remarks = COALESCE(NULLIF(trim(COALESCE(p_remarks, '')), ''), remarks),
    updated_by = v_actor
  WHERE id = v_ch.id;

  IF (v_auto_unlock OR v_next_status = 'ACCOUNTS_RECONCILED') AND v_ch.registration_id IS NOT NULL THEN
    UPDATE public.exam_registrations
    SET
      status = 'APPROVED',
      approved_at = COALESCE(approved_at, now()),
      approved_by = COALESCE(approved_by, v_actor),
      payment_status = 'PAID',
      payment_reference = v_ch.challan_number || CASE WHEN v_clean_ref <> '' THEN ' / ' || v_clean_ref ELSE '' END,
      paid_at = now(),
      updated_by = v_actor
    WHERE id = v_ch.registration_id AND institution_id = p_institution_id
    RETURNING exam_cycle_id INTO v_reg_cycle_id;

    UPDATE public.exam_registration_courses
    SET
      eligibility_status = CASE WHEN is_online_exempt THEN 'EXEMPT' ELSE 'ELIGIBLE' END,
      updated_by = v_actor
    WHERE registration_id = v_ch.registration_id
      AND institution_id = p_institution_id
      AND eligibility_status = 'WITHHELD';

    IF v_reg_cycle_id IS NOT NULL THEN
      PERFORM public._sync_student_hall_ticket_for_registration(
        p_institution_id, v_reg_cycle_id, v_ch.registration_id, v_actor
      );
    END IF;
  END IF;

  RETURN jsonb_build_object(
    'challan_id', v_ch.id,
    'challan_number', v_ch.challan_number,
    'status', v_next_status,
    'provisional_unlocked', (v_auto_unlock OR v_next_status = 'ACCOUNTS_RECONCILED')
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.submit_challan_payment(uuid, uuid, text, text, numeric, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.submit_challan_payment(uuid, uuid, text, text, numeric, text) TO authenticated;

CREATE OR REPLACE FUNCTION public.reconcile_or_dispute_challan(
  p_institution_id uuid,
  p_challan_id uuid,
  p_action text,
  p_reason text DEFAULT NULL::text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_actor uuid := auth.uid();
  v_act text := upper(trim(COALESCE(p_action, '')));
  v_ch record;
  v_hold_ht boolean := true;
  v_reg_cycle_id uuid;
  v_reason text := COALESCE(NULLIF(trim(COALESCE(p_reason, '')), ''), 'Payment verification mismatch / not traced in bank statement');
BEGIN
  IF v_actor IS NULL OR NOT (
    public.is_platform_admin()
    OR public.is_institution_admin(p_institution_id)
    OR public.has_institution_role(
      p_institution_id,
      ARRAY['FINANCE_CLERK', 'FINANCE_CONTROLLER', 'EXAM_CONTROLLER', 'PRINCIPAL_DIRECTOR', 'VICE_PRINCIPAL', 'DEPT_COORDINATOR']
    )
  ) THEN
    RAISE EXCEPTION 'Unauthorized: Accounts, Finance, or COE privileges required.';
  END IF;

  SELECT * INTO v_ch
  FROM public.exam_fee_challans
  WHERE id = p_challan_id AND institution_id = p_institution_id
  LIMIT 1;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Challan not found.';
  END IF;

  SELECT COALESCE(hold_hall_ticket_on_dispute, true) INTO v_hold_ht
  FROM public.institution_payment_configs
  WHERE institution_id = p_institution_id;

  IF v_act = 'RECONCILE' THEN
    UPDATE public.exam_fee_challans
    SET
      status = 'ACCOUNTS_RECONCILED',
      reconciled_at = now(),
      reconciled_by = v_actor,
      resolved_at = CASE WHEN status = 'DISPUTED' THEN now() ELSE resolved_at END,
      dispute_reason = NULL,
      updated_by = v_actor
    WHERE id = v_ch.id;

    IF v_ch.registration_id IS NOT NULL THEN
      UPDATE public.exam_registrations
      SET
        status = 'APPROVED',
        approved_at = COALESCE(approved_at, now()),
        approved_by = COALESCE(approved_by, v_actor),
        payment_status = 'PAID',
        payment_reference = COALESCE(payment_reference, v_ch.challan_number),
        paid_at = COALESCE(paid_at, v_ch.paid_at, now()),
        updated_by = v_actor
      WHERE id = v_ch.registration_id AND institution_id = p_institution_id
      RETURNING exam_cycle_id INTO v_reg_cycle_id;

      UPDATE public.exam_registration_courses
      SET
        eligibility_status = CASE WHEN is_online_exempt THEN 'EXEMPT' ELSE 'ELIGIBLE' END,
        updated_by = v_actor
      WHERE registration_id = v_ch.registration_id
        AND institution_id = p_institution_id
        AND eligibility_status = 'WITHHELD';

      IF v_reg_cycle_id IS NOT NULL THEN
        PERFORM public._sync_student_hall_ticket_for_registration(
          p_institution_id, v_reg_cycle_id, v_ch.registration_id, v_actor
        );
      END IF;
    END IF;

    RETURN jsonb_build_object('challan_number', v_ch.challan_number, 'status', 'ACCOUNTS_RECONCILED');

  ELSIF v_act = 'DISPUTE' THEN
    UPDATE public.exam_fee_challans
    SET
      status = 'DISPUTED',
      dispute_reason = v_reason,
      disputed_at = now(),
      disputed_by = v_actor,
      updated_by = v_actor
    WHERE id = v_ch.id;

    IF v_ch.registration_id IS NOT NULL THEN
      UPDATE public.exam_registrations
      SET status = 'SUBMITTED', payment_status = 'PENDING', updated_by = v_actor
      WHERE id = v_ch.registration_id AND institution_id = p_institution_id;

      UPDATE public.exam_registration_courses
      SET eligibility_status = 'WITHHELD', updated_by = v_actor
      WHERE registration_id = v_ch.registration_id
        AND institution_id = p_institution_id
        AND registration_category <> 'REGULAR'
        AND is_online_exempt = false;

      IF v_hold_ht THEN
        UPDATE public.hall_tickets
        SET
          status = 'WITHHELD',
          withheld_reason = 'Fee Payment Disputed: ' || v_reason,
          updated_by = v_actor
        WHERE registration_id = v_ch.registration_id
          AND institution_id = p_institution_id
          AND status = 'ISSUED';
      END IF;
    END IF;

    RETURN jsonb_build_object('challan_number', v_ch.challan_number, 'status', 'DISPUTED', 'reason', v_reason);

  ELSIF v_act = 'CANCEL' THEN
    IF v_ch.status <> 'GENERATED' THEN
      RAISE EXCEPTION 'Only unpaid GENERATED challans can be cancelled.';
    END IF;
    UPDATE public.exam_fee_challans
    SET status = 'CANCELLED', updated_by = v_actor
    WHERE id = v_ch.id;
    RETURN jsonb_build_object('challan_number', v_ch.challan_number, 'status', 'CANCELLED');

  ELSE
    RAISE EXCEPTION 'Invalid action. Use RECONCILE, DISPUTE, or CANCEL.';
  END IF;
END;
$function$;

REVOKE ALL ON FUNCTION public.reconcile_or_dispute_challan(uuid, uuid, text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.reconcile_or_dispute_challan(uuid, uuid, text, text) TO authenticated;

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

  UPDATE public.exam_registrations er
  SET
    status = 'APPROVED',
    payment_status = CASE WHEN er.payment_status = 'PENDING' AND COALESCE(er.total_fee, 0) <= 0 THEN 'WAIVED' ELSE er.payment_status END,
    approved_at = COALESCE(er.approved_at, timezone('utc'::text, now())),
    approved_by = COALESCE(er.approved_by, v_actor_id),
    updated_by = v_actor_id
  WHERE er.institution_id = p_institution_id
    AND er.exam_cycle_id = p_exam_cycle_id
    AND er.status IN ('SUBMITTED', 'APPROVED')
    AND (p_program_id IS NULL OR er.program_id = p_program_id)
    AND COALESCE(er.total_fee, 0) <= 0
    AND NOT EXISTS (
      SELECT 1 FROM public.exam_registration_courses erc
      WHERE erc.registration_id = er.id
        AND erc.registration_category <> 'REGULAR'
        AND erc.eligibility_status = 'WITHHELD'
    );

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

COMMIT;
