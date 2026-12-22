-- =============================================================================
-- Migration 0082: Combined Regular + Arrear Exam Applications & Per-Cycle Fee Trigger Mode
-- 100% multi-tenant, zero institution hardcoding, idempotent.
-- =============================================================================

BEGIN;

ALTER TABLE public.exam_cycles
  ADD COLUMN IF NOT EXISTS fee_trigger_mode text NOT NULL DEFAULT 'ARREAR_ONLY';

ALTER TABLE public.exam_cycles
  DROP CONSTRAINT IF EXISTS exam_cycles_fee_trigger_mode_check;

ALTER TABLE public.exam_cycles
  ADD CONSTRAINT exam_cycles_fee_trigger_mode_check
  CHECK (fee_trigger_mode IN ('ARREAR_ONLY', 'BOTH_REGULAR_AND_ARREAR'));

CREATE OR REPLACE FUNCTION public.get_student_exam_application_context(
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
  v_can_staff_act boolean := false;
  v_stu record;
  v_effective_scheme integer := NULL;
  v_usn_scheme integer := NULL;
  v_open_cycles jsonb := '[]'::jsonb;
  v_cycle record;
  v_cycle_found boolean := false;
  v_regular_courses jsonb := '[]'::jsonb;
  v_regular_ids uuid[] := ARRAY[]::uuid[];
  v_arrear_courses jsonb := '[]'::jsonb;
  v_reg_rule record;
  v_arr_rule record;
  v_has_reg_rule boolean := false;
  v_has_arr_rule boolean := false;
  v_existing_reg record;
  v_has_existing_reg boolean := false;
  v_existing_courses jsonb := '[]'::jsonb;
  v_existing_challan jsonb := NULL;
  v_is_late boolean := false;
  v_fee_mode text := 'ARREAR_ONLY';
  v_reg_sem_eligible boolean := false;
  v_cur_id uuid := NULL;
  v_pending_arrear_count integer := 0;
  v_unapplied_arrear_count integer := 0;
  v_is_high_priority boolean := false;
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
      ARRAY['EXAM_STAFF', 'FRONT_OFFICE', 'ADMISSIONS_HEAD', 'FINANCE_CLERK', 'FINANCE_CONTROLLER', 'DEPT_COORDINATOR', 'FACULTY']
    )
  );

  SELECT email INTO v_user_email FROM public.user_profiles WHERE id = v_uid;

  IF p_preview_usn IS NOT NULL AND trim(p_preview_usn) <> '' THEN
    IF NOT v_can_staff_act THEN
      RAISE EXCEPTION 'Unauthorized: Students may only view their own exam application.';
    END IF;
    SELECT
      s.id, s.registration_number, s.admission_number, s.full_name,
      se.id AS enrollment_id,
      se.program_id, p.code AS program_code, p.name AS program_name,
      upper(trim(COALESCE(p.program_level::text, 'UG'))) AS program_level,
      se.current_period_id,
      COALESCE(ap.legacy_semester_id, ap.sequence_number, 1)::integer AS current_sem,
      upper(trim(COALESCE(se.enrollment_status, CASE WHEN s.is_active THEN 'ACTIVE' ELSE 'DISCONTINUED' END))) AS enrollment_status,
      COALESCE(
        ab.scheme_batch,
        CASE WHEN (to_jsonb(se)->>'scheme_batch') ~ '^\d+$' THEN (to_jsonb(se)->>'scheme_batch')::integer END
      ) AS scheme_batch,
      COALESCE(se.student_category, 'REGULAR') AS student_category,
      asec.section_name
    INTO v_stu
    FROM public.students s
    LEFT JOIN public.student_enrollments se ON se.student_id = s.id AND se.is_current = true
    LEFT JOIN public.programs p ON p.id = se.program_id
    LEFT JOIN public.academic_periods ap ON ap.id = se.current_period_id
    LEFT JOIN public.academic_batches ab ON ab.id = se.academic_batch_id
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
      s.id, s.registration_number, s.admission_number, s.full_name,
      se.id AS enrollment_id,
      se.program_id, p.code AS program_code, p.name AS program_name,
      upper(trim(COALESCE(p.program_level::text, 'UG'))) AS program_level,
      se.current_period_id,
      COALESCE(ap.legacy_semester_id, ap.sequence_number, 1)::integer AS current_sem,
      upper(trim(COALESCE(se.enrollment_status, CASE WHEN s.is_active THEN 'ACTIVE' ELSE 'DISCONTINUED' END))) AS enrollment_status,
      COALESCE(
        ab.scheme_batch,
        CASE WHEN (to_jsonb(se)->>'scheme_batch') ~ '^\d+$' THEN (to_jsonb(se)->>'scheme_batch')::integer END
      ) AS scheme_batch,
      COALESCE(se.student_category, 'REGULAR') AS student_category,
      asec.section_name
    INTO v_stu
    FROM public.students s
    LEFT JOIN public.student_enrollments se ON se.student_id = s.id AND se.is_current = true
    LEFT JOIN public.programs p ON p.id = se.program_id
    LEFT JOIN public.academic_periods ap ON ap.id = se.current_period_id
    LEFT JOIN public.academic_batches ab ON ab.id = se.academic_batch_id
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
    RETURN jsonb_build_object('found', false, 'reason', 'Student profile not found.');
  END IF;

  v_effective_scheme := v_stu.scheme_batch;
  IF v_effective_scheme IS NULL AND upper(trim(COALESCE(v_stu.registration_number, ''))) ~ '^[0-9][A-Z]{2}[0-9]{2}[A-Z]{2,3}[0-9]{3}$' THEN
    v_usn_scheme :=
      (substring(upper(trim(v_stu.registration_number)) FROM '^[0-9][A-Z]{2}([0-9]{2})'))::integer
      - CASE
          WHEN upper(COALESCE(v_stu.student_category, 'REGULAR')) LIKE 'LATERAL%'
            OR (substring(upper(trim(v_stu.registration_number)) FROM '([0-9]{3})$'))::integer >= 400
          THEN 1
          ELSE 0
        END;
    v_effective_scheme := v_usn_scheme;
  END IF;

  WITH failed_courses AS (
    SELECT
      ecr.course_id,
      count(DISTINCT ecr.exam_cycle_id)::integer AS past_attempts
    FROM public.exam_course_results ecr
    WHERE ecr.institution_id = p_institution_id
      AND ecr.student_id = v_stu.id
      AND ecr.is_published = true
      AND ecr.result_status IN ('FAIL', 'ABSENT', 'MALPRACTICE')
      AND NOT EXISTS (
        SELECT 1
        FROM public.exam_course_results pass_r
        WHERE pass_r.institution_id = p_institution_id
          AND pass_r.student_id = v_stu.id
          AND pass_r.course_id = ecr.course_id
          AND pass_r.is_published = true
          AND pass_r.result_status IN ('PASS', 'EXEMPT')
      )
    GROUP BY ecr.course_id
  ),
  latest_fail AS (
    SELECT DISTINCT ON (ecr.course_id)
      ecr.course_id,
      COALESCE(ecr.effective_course_code, cc.course_code) AS course_code,
      cc.title AS course_title,
      COALESCE(ecr.credits, cc.default_credits, 0) AS credits,
      COALESCE(ap_reg.legacy_semester_id, ap_reg.sequence_number, ap_cur.legacy_semester_id, ap_cur.sequence_number, 1)::integer AS semester_number,
      COALESCE(cat.is_online, false) AS is_online,
      (upper(COALESCE(cat.code, '')) = 'AUDIT') AS is_audit,
      COALESCE(cat.code, 'CORE') AS category_code,
      ecr.grade_code AS last_grade_code,
      ecr.result_status AS last_result_status,
      ec.code AS last_cycle_code
    FROM public.exam_course_results ecr
    JOIN failed_courses fc ON fc.course_id = ecr.course_id
    JOIN public.course_catalog cc ON cc.id = ecr.course_id
    LEFT JOIN public.course_categories cat ON cat.id = cc.course_category_id
    LEFT JOIN public.exam_cycles ec ON ec.id = ecr.exam_cycle_id
    LEFT JOIN public.exam_registrations er ON er.id = ecr.registration_id
    LEFT JOIN public.academic_periods ap_reg ON ap_reg.id = er.academic_period_id
    LEFT JOIN LATERAL (
      SELECT curc.academic_period_id
      FROM public.curriculum_courses curc
      JOIN public.curricula cur ON cur.id = curc.curriculum_id
      WHERE cur.institution_id = p_institution_id
        AND cur.program_id = v_stu.program_id
        AND curc.course_id = ecr.course_id
      ORDER BY (cur.scheme_batch = v_effective_scheme) DESC NULLS LAST, cur.is_active DESC
      LIMIT 1
    ) cur_m ON true
    LEFT JOIN public.academic_periods ap_cur ON ap_cur.id = cur_m.academic_period_id
    WHERE ecr.institution_id = p_institution_id
      AND ecr.student_id = v_stu.id
      AND ecr.is_published = true
    ORDER BY ecr.course_id, ec.created_at DESC NULLS LAST, ecr.created_at DESC
  )
  SELECT
    COALESCE(
      jsonb_agg(
        jsonb_build_object(
          'course_id', lf.course_id,
          'course_code', lf.course_code,
          'course_title', lf.course_title,
          'credits', lf.credits,
          'semester_number', lf.semester_number,
          'is_online', lf.is_online,
          'is_audit', lf.is_audit,
          'category_code', lf.category_code,
          'attempt_number', GREATEST(2, fc.past_attempts + 1),
          'last_grade_code', lf.last_grade_code,
          'last_result_status', lf.last_result_status,
          'last_cycle_code', lf.last_cycle_code
        )
        ORDER BY lf.semester_number ASC, lf.course_code ASC
      ),
      '[]'::jsonb
    ),
    count(*)::integer
  INTO v_arrear_courses, v_pending_arrear_count
  FROM latest_fail lf
  JOIN failed_courses fc ON fc.course_id = lf.course_id;

  SELECT COALESCE(
    jsonb_agg(
      jsonb_build_object(
        'id', ec.id,
        'code', ec.code,
        'name', ec.name,
        'academic_year', ec.academic_year,
        'cycle_type', ec.cycle_type,
        'term', ec.term,
        'program_level', ec.program_level,
        'target_semesters', ec.target_semesters,
        'scheme_batch', ec.scheme_batch,
        'status', ec.status,
        'fee_trigger_mode', COALESCE(ec.fee_trigger_mode, 'ARREAR_ONLY'),
        'is_default_active', ec.is_default_active,
        'registration_starts_at', ec.registration_starts_at,
        'registration_ends_at', ec.registration_ends_at,
        'late_fee_starts_at', ec.late_fee_starts_at,
        'exam_starts_on', ec.exam_starts_on,
        'exam_ends_on', ec.exam_ends_on
      )
      ORDER BY
        ec.is_default_active DESC,
        (ec.cycle_type = 'REGULAR' AND (ec.target_semesters IS NULL OR cardinality(ec.target_semesters) = 0 OR v_stu.current_sem = ANY(ec.target_semesters))) DESC,
        ec.created_at DESC
    ),
    '[]'::jsonb
  )
  INTO v_open_cycles
  FROM public.exam_cycles ec
  WHERE ec.institution_id = p_institution_id
    AND ec.deleted_at IS NULL
    AND ec.status = 'REGISTRATION_OPEN'
    AND (ec.registration_ends_at IS NULL OR ec.registration_ends_at >= now())
    AND (ec.program_level IS NULL OR upper(trim(ec.program_level)) IN ('ALL', v_stu.program_level))
    AND (ec.scheme_batch IS NULL OR v_effective_scheme IS NULL OR ec.scheme_batch = v_effective_scheme)
    AND (
      ec.cycle_type <> 'REGULAR'
      OR ec.target_semesters IS NULL
      OR cardinality(ec.target_semesters) = 0
      OR v_stu.current_sem = ANY(ec.target_semesters)
      OR v_pending_arrear_count > 0
    );

  IF p_exam_cycle_id IS NOT NULL THEN
    SELECT *
    INTO v_cycle
    FROM public.exam_cycles
    WHERE id = p_exam_cycle_id
      AND institution_id = p_institution_id
      AND deleted_at IS NULL
    LIMIT 1;
    v_cycle_found := FOUND;
  ELSIF jsonb_array_length(v_open_cycles) > 0 THEN
    SELECT *
    INTO v_cycle
    FROM public.exam_cycles
    WHERE id = (v_open_cycles->0->>'id')::uuid
      AND institution_id = p_institution_id
      AND deleted_at IS NULL
    LIMIT 1;
    v_cycle_found := FOUND;
  END IF;

  IF NOT v_cycle_found THEN
    RETURN jsonb_build_object(
      'found', true,
      'student', to_jsonb(v_stu),
      'open_cycles', v_open_cycles,
      'active_cycle', NULL,
      'regular_courses', '[]'::jsonb,
      'arrear_courses', v_arrear_courses,
      'pending_arrear_count', v_pending_arrear_count,
      'unapplied_arrear_count', 0,
      'existing_registration', NULL,
      'existing_challan', NULL,
      'fee_config', NULL,
      'is_high_priority_pending', false
    );
  END IF;

  v_fee_mode := COALESCE(v_cycle.fee_trigger_mode, 'ARREAR_ONLY');
  v_is_late := (v_cycle.late_fee_starts_at IS NOT NULL AND now() >= v_cycle.late_fee_starts_at);

  v_reg_sem_eligible := (
    v_stu.enrollment_status = 'ACTIVE'
    AND v_cycle.cycle_type = 'REGULAR'
    AND (
      v_cycle.target_semesters IS NULL
      OR cardinality(v_cycle.target_semesters) = 0
      OR v_stu.current_sem = ANY(v_cycle.target_semesters)
    )
  );

  IF v_reg_sem_eligible THEN
    WITH stu_reg AS (
      SELECT DISTINCT ON (acr.course_id)
        acr.course_id,
        COALESCE(cc.course_code, acr.course_code) AS course_code,
        COALESCE(cc.title, acr.course_code) AS course_title,
        COALESCE(acr.credits, cc.default_credits, 0) AS credits,
        acr.semester_number,
        COALESCE(cat.is_online, false) AS is_online,
        (upper(COALESCE(cat.code, acr.course_type, '')) = 'AUDIT') AS is_audit,
        COALESCE(acr.course_type, cat.code, 'CORE') AS category_code
      FROM public.academic_course_registrations acr
      LEFT JOIN public.course_catalog cc ON cc.id = acr.course_id
      LEFT JOIN public.course_categories cat ON cat.id = cc.course_category_id
      WHERE acr.institution_id = p_institution_id
        AND acr.student_id = v_stu.id
        AND acr.semester_number = v_stu.current_sem
        AND acr.status = 'ACTIVE'
      ORDER BY
        acr.course_id,
        (public.normalize_academic_year(acr.academic_year) = public.normalize_academic_year(v_cycle.academic_year)) DESC,
        acr.created_at DESC
    )
    SELECT
      COALESCE(
        jsonb_agg(
          jsonb_build_object(
            'course_id', sr.course_id,
            'course_code', sr.course_code,
            'course_title', sr.course_title,
            'credits', sr.credits,
            'semester_number', sr.semester_number,
            'is_online', sr.is_online,
            'is_audit', sr.is_audit,
            'category_code', sr.category_code,
            'attempt_number', 1
          )
          ORDER BY sr.course_code ASC
        ),
        '[]'::jsonb
      ),
      COALESCE(array_agg(sr.course_id), ARRAY[]::uuid[])
    INTO v_regular_courses, v_regular_ids
    FROM stu_reg sr;

    IF jsonb_array_length(v_regular_courses) = 0 AND v_stu.program_id IS NOT NULL AND v_stu.current_period_id IS NOT NULL THEN
      SELECT c.id INTO v_cur_id
      FROM public.curricula c
      WHERE c.institution_id = p_institution_id
        AND c.program_id = v_stu.program_id
        AND c.is_active = true
        AND c.deleted_at IS NULL
      ORDER BY
        (
          v_effective_scheme IS NOT NULL
          AND c.scheme_batch = v_effective_scheme
          AND EXISTS (
            SELECT 1 FROM public.curriculum_courses curc
            WHERE curc.curriculum_id = c.id AND curc.academic_period_id = v_stu.current_period_id AND curc.is_active = true
          )
        ) DESC,
        (v_effective_scheme IS NOT NULL AND c.scheme_batch = v_effective_scheme) DESC,
        EXISTS (
          SELECT 1 FROM public.curriculum_courses curc
          WHERE curc.curriculum_id = c.id AND curc.academic_period_id = v_stu.current_period_id AND curc.is_active = true
        ) DESC,
        c.scheme_batch DESC NULLS LAST,
        c.version_number DESC
      LIMIT 1;

      IF v_cur_id IS NOT NULL THEN
        WITH cur_rows AS (
          SELECT
            cc.id AS course_id,
            cc.course_code,
            cc.title AS course_title,
            COALESCE(curc.credits, cc.default_credits, 0) AS credits,
            v_stu.current_sem AS semester_number,
            COALESCE(cat.is_online, false) AS is_online,
            (upper(COALESCE(cat.code, '')) = 'AUDIT' OR upper(COALESCE(curc.course_slot_type, '')) = 'AUDIT') AS is_audit,
            COALESCE(cat.code, 'CORE') AS category_code
          FROM public.curriculum_courses curc
          JOIN public.course_catalog cc ON cc.id = curc.course_id AND cc.deleted_at IS NULL AND cc.is_active = true
          LEFT JOIN public.course_categories cat ON cat.id = cc.course_category_id
          WHERE curc.curriculum_id = v_cur_id
            AND curc.academic_period_id = v_stu.current_period_id
            AND curc.is_active = true
            AND COALESCE(curc.is_elective, false) = false
        )
        SELECT
          COALESCE(
            jsonb_agg(
              jsonb_build_object(
                'course_id', cr.course_id,
                'course_code', cr.course_code,
                'course_title', cr.course_title,
                'credits', cr.credits,
                'semester_number', cr.semester_number,
                'is_online', cr.is_online,
                'is_audit', cr.is_audit,
                'category_code', cr.category_code,
                'attempt_number', 1
              )
              ORDER BY cr.course_code ASC
            ),
            '[]'::jsonb
          ),
          COALESCE(array_agg(cr.course_id), ARRAY[]::uuid[])
        INTO v_regular_courses, v_regular_ids
        FROM cur_rows cr;
      END IF;
    END IF;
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

  SELECT *
  INTO v_existing_reg
  FROM public.exam_registrations er
  WHERE er.institution_id = p_institution_id
    AND er.exam_cycle_id = v_cycle.id
    AND er.student_id = v_stu.id
  LIMIT 1;
  v_has_existing_reg := FOUND;

  IF v_has_existing_reg THEN
    SELECT COALESCE(
      jsonb_agg(
        jsonb_build_object(
          'id', erc.id,
          'course_id', erc.course_id,
          'course_code', cc.course_code,
          'course_title', cc.title,
          'attempt_number', erc.attempt_number,
          'registration_category', erc.registration_category,
          'subject_fee', erc.subject_fee,
          'eligibility_status', erc.eligibility_status
        )
        ORDER BY (erc.registration_category = 'REGULAR') DESC, cc.course_code ASC
      ),
      '[]'::jsonb
    )
    INTO v_existing_courses
    FROM public.exam_registration_courses erc
    JOIN public.course_catalog cc ON cc.id = erc.course_id
    WHERE erc.registration_id = v_existing_reg.id;

    SELECT to_jsonb(ch)
    INTO v_existing_challan
    FROM (
      SELECT id, challan_number, fee_category, application_fee, grade_card_fee, subject_fee, late_fee, total_amount, status, payment_reference, payment_channel, created_at
      FROM public.exam_fee_challans
      WHERE institution_id = p_institution_id
        AND registration_id = v_existing_reg.id
        AND status <> 'CANCELLED'
      ORDER BY created_at DESC
      LIMIT 1
    ) ch;
  END IF;

  SELECT count(*)::integer
  INTO v_unapplied_arrear_count
  FROM jsonb_array_elements(v_arrear_courses) a
  WHERE NOT EXISTS (
    SELECT 1
    FROM public.exam_registration_courses erc
    WHERE v_has_existing_reg
      AND erc.registration_id = v_existing_reg.id
      AND erc.course_id = (a->>'course_id')::uuid
  );

  v_is_high_priority := (
    v_cycle.status = 'REGISTRATION_OPEN'
    AND (
      (
        (NOT v_has_existing_reg OR v_existing_reg.status = 'DRAFT')
        AND (
          (jsonb_array_length(v_regular_courses) > 0 AND v_fee_mode = 'BOTH_REGULAR_AND_ARREAR')
          OR v_pending_arrear_count > 0
          OR (jsonb_array_length(v_regular_courses) > 0 AND NOT v_has_existing_reg)
        )
      )
      OR (v_has_existing_reg AND v_unapplied_arrear_count > 0)
    )
  );

  RETURN jsonb_build_object(
    'found', true,
    'student', to_jsonb(v_stu),
    'open_cycles', v_open_cycles,
    'active_cycle', jsonb_build_object(
      'id', v_cycle.id,
      'code', v_cycle.code,
      'name', v_cycle.name,
      'academic_year', v_cycle.academic_year,
      'cycle_type', v_cycle.cycle_type,
      'term', v_cycle.term,
      'program_level', v_cycle.program_level,
      'target_semesters', v_cycle.target_semesters,
      'status', v_cycle.status,
      'fee_trigger_mode', v_fee_mode,
      'registration_starts_at', v_cycle.registration_starts_at,
      'registration_ends_at', v_cycle.registration_ends_at,
      'late_fee_starts_at', v_cycle.late_fee_starts_at,
      'exam_starts_on', v_cycle.exam_starts_on,
      'exam_ends_on', v_cycle.exam_ends_on
    ),
    'regular_courses', v_regular_courses,
    'arrear_courses', v_arrear_courses,
    'pending_arrear_count', v_pending_arrear_count,
    'unapplied_arrear_count', v_unapplied_arrear_count,
    'fee_config', jsonb_build_object(
      'fee_trigger_mode', v_fee_mode,
      'is_late_window', v_is_late,
      'regular_rule_name', CASE WHEN v_has_reg_rule THEN v_reg_rule.rule_name ELSE NULL END,
      'arrear_rule_name', CASE WHEN v_has_arr_rule THEN v_arr_rule.rule_name ELSE NULL END,
      'application_fee', CASE
        WHEN v_fee_mode = 'ARREAR_ONLY' THEN COALESCE(CASE WHEN v_has_arr_rule THEN v_arr_rule.application_fee END, CASE WHEN v_has_reg_rule THEN v_reg_rule.application_fee END, 0)
        ELSE COALESCE(CASE WHEN v_has_reg_rule THEN v_reg_rule.application_fee END, CASE WHEN v_has_arr_rule THEN v_arr_rule.application_fee END, 0)
      END,
      'grade_card_fee', CASE
        WHEN v_fee_mode = 'ARREAR_ONLY' THEN COALESCE(CASE WHEN v_has_arr_rule THEN v_arr_rule.grade_card_fee END, CASE WHEN v_has_reg_rule THEN v_reg_rule.grade_card_fee END, 0)
        ELSE COALESCE(CASE WHEN v_has_reg_rule THEN v_reg_rule.grade_card_fee END, CASE WHEN v_has_arr_rule THEN v_arr_rule.grade_card_fee END, 0)
      END,
      'regular_subject_fee', CASE
        WHEN v_fee_mode = 'ARREAR_ONLY' THEN 0
        ELSE COALESCE(CASE WHEN v_has_reg_rule THEN v_reg_rule.first_attempt_subject_fee END, 0)
      END,
      'arrear_subject_fee', COALESCE(
        NULLIF(CASE WHEN v_has_arr_rule THEN v_arr_rule.subsequent_attempt_subject_fee END, 0),
        NULLIF(CASE WHEN v_has_arr_rule THEN v_arr_rule.first_attempt_subject_fee END, 0),
        NULLIF(CASE WHEN v_has_reg_rule THEN v_reg_rule.subsequent_attempt_subject_fee END, 0),
        NULLIF(CASE WHEN v_has_reg_rule THEN v_reg_rule.first_attempt_subject_fee END, 0),
        0
      ),
      'online_course_fee', COALESCE(CASE WHEN v_has_reg_rule THEN v_reg_rule.online_course_fee END, CASE WHEN v_has_arr_rule THEN v_arr_rule.online_course_fee END, 0),
      'late_fee', CASE
        WHEN v_is_late THEN COALESCE(
          CASE WHEN v_fee_mode = 'ARREAR_ONLY' AND v_has_arr_rule THEN v_arr_rule.late_fee END,
          CASE WHEN v_has_reg_rule THEN v_reg_rule.late_fee END,
          CASE WHEN v_has_arr_rule THEN v_arr_rule.late_fee END,
          0
        )
        ELSE 0
      END
    ),
    'existing_registration', CASE
      WHEN v_has_existing_reg THEN jsonb_build_object(
        'id', v_existing_reg.id,
        'registration_type', v_existing_reg.registration_type,
        'status', v_existing_reg.status,
        'payment_status', v_existing_reg.payment_status,
        'application_fee', v_existing_reg.application_fee,
        'grade_card_fee', v_existing_reg.grade_card_fee,
        'subject_fee_total', v_existing_reg.subject_fee_total,
        'late_fee', v_existing_reg.late_fee,
        'total_fee', v_existing_reg.total_fee,
        'remarks', v_existing_reg.remarks,
        'courses', v_existing_courses
      )
      ELSE NULL
    END,
    'existing_challan', v_existing_challan,
    'is_high_priority_pending', v_is_high_priority
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.get_student_exam_application_context(uuid, uuid, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_student_exam_application_context(uuid, uuid, text) TO authenticated;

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

  v_course_items jsonb := '[]'::jsonb;
  v_reg_type text;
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
  v_is_late := (v_cycle.late_fee_starts_at IS NOT NULL AND now() >= v_cycle.late_fee_starts_at);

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

    v_subject_total := v_subject_total + v_course_fee;

    INSERT INTO public.exam_registration_courses (
      institution_id, exam_cycle_id, registration_id, student_id, course_id, academic_period_id,
      attempt_number, registration_category, is_online_exempt, subject_fee, eligibility_status,
      created_by, updated_by
    )
    VALUES (
      p_institution_id, v_cycle.id, v_reg_id, v_stu.id, v_course.id, v_stu.current_period_id,
      1, 'REGULAR', v_course.is_online, v_course_fee,
      CASE WHEN v_course.is_online THEN 'EXEMPT' ELSE 'ELIGIBLE' END,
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

  UPDATE public.exam_registrations
  SET
    registration_type = v_reg_type,
    status = 'SUBMITTED',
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

  RETURN jsonb_build_object(
    'ok', true,
    'registration_id', v_reg_id,
    'cycle_code', v_cycle.code,
    'fee_trigger_mode', v_fee_mode,
    'regular_count', cardinality(v_clean_reg_ids),
    'arrear_count', cardinality(v_clean_arr_ids),
    'application_fee', v_app_fee,
    'grade_card_fee', v_gc_fee,
    'subject_fee_total', v_subject_total,
    'late_fee', v_late_fee,
    'total_fee', v_total_fee,
    'payment_status', v_pay_status,
    'challan_id', v_challan_id,
    'challan_number', v_challan_no
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.submit_student_exam_application(uuid, uuid, uuid[], uuid[], text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.submit_student_exam_application(uuid, uuid, uuid[], uuid[], text, text) TO authenticated;

COMMIT;
