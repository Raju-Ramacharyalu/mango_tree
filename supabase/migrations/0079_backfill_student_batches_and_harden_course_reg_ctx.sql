-- =============================================================================
-- Migration 0079: Backfill Missing Student Academic Batch Mappings & Harden
-- get_student_course_reg_context Curriculum Resolution
-- 100% multi-tenant, zero institution hardcoding, idempotent.
-- =============================================================================

BEGIN;

-- 1. Backfill missing student_enrollments.academic_batch_id for current enrollments
WITH missing_enr AS (
  SELECT
    se.id AS enrollment_id,
    se.institution_id,
    se.program_id,
    se.current_period_id,
    se.student_category,
    upper(trim(s.registration_number)) AS usn,
    CASE
      WHEN upper(trim(s.registration_number)) ~ '^[0-9][A-Z]{2}[0-9]{2}[A-Z]{2,3}[0-9]{3}$' THEN
        (substring(upper(trim(s.registration_number)) FROM '^[0-9][A-Z]{2}([0-9]{2})'))::integer
        - CASE
            WHEN upper(COALESCE(se.student_category, 'REGULAR')) LIKE 'LATERAL%'
              OR (substring(upper(trim(s.registration_number)) FROM '([0-9]{3})$'))::integer >= 400
            THEN 1
            ELSE 0
          END
      ELSE NULL
    END AS usn_scheme_year
  FROM public.student_enrollments se
  JOIN public.students s ON s.id = se.student_id
  WHERE se.is_current = true
    AND se.academic_batch_id IS NULL
    AND se.program_id IS NOT NULL
    AND s.deleted_at IS NULL
),
peer_batch_mode AS (
  SELECT DISTINCT ON (se.institution_id, se.program_id, se.current_period_id)
    se.institution_id,
    se.program_id,
    se.current_period_id,
    se.academic_batch_id AS mode_batch_id
  FROM public.student_enrollments se
  JOIN public.academic_batches ab ON ab.id = se.academic_batch_id AND ab.deleted_at IS NULL
  WHERE se.is_current = true
    AND se.enrollment_status = 'ACTIVE'
    AND se.academic_batch_id IS NOT NULL
    AND se.program_id IS NOT NULL
    AND se.current_period_id IS NOT NULL
  GROUP BY se.institution_id, se.program_id, se.current_period_id, se.academic_batch_id
  ORDER BY se.institution_id, se.program_id, se.current_period_id, count(*) DESC
),
resolved AS (
  SELECT
    m.enrollment_id,
    COALESCE(
      (
        SELECT ab.id
        FROM public.academic_batches ab
        WHERE ab.institution_id = m.institution_id
          AND ab.program_id = m.program_id
          AND ab.deleted_at IS NULL
          AND m.usn_scheme_year IS NOT NULL
          AND (
            ab.scheme_batch = m.usn_scheme_year
            OR ab.admission_year = (2000 + m.usn_scheme_year)
          )
        ORDER BY ab.is_active DESC, (ab.scheme_batch = m.usn_scheme_year) DESC, ab.created_at DESC
        LIMIT 1
      ),
      pbm.mode_batch_id
    ) AS target_batch_id
  FROM missing_enr m
  LEFT JOIN peer_batch_mode pbm
    ON pbm.institution_id = m.institution_id
   AND pbm.program_id = m.program_id
   AND pbm.current_period_id = m.current_period_id
)
UPDATE public.student_enrollments se
SET
  academic_batch_id = r.target_batch_id,
  updated_at = timezone('utc'::text, now())
FROM resolved r
WHERE se.id = r.enrollment_id
  AND r.target_batch_id IS NOT NULL;

-- 2. Harden get_student_course_reg_context:
--    Infer scheme_batch if academic_batch_id is ever NULL, and prefer curricula
--    that actually have courses mapped for the student's current_period_id.
CREATE OR REPLACE FUNCTION public.get_student_course_reg_context(
  p_institution_id uuid,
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
  v_stu record;
  v_effective_scheme integer := NULL;
  v_usn_scheme integer := NULL;
  v_win record;
  v_cur record;
  v_win_json jsonb := NULL;
  v_cur_json jsonb := NULL;
  v_mandatory jsonb := '[]'::jsonb;
  v_spec_courses jsonb := '[]'::jsonb;
  v_avail_specs jsonb := '[]'::jsonb;
  v_lateral jsonb := '[]'::jsonb;
  v_pe jsonb := '[]'::jsonb;
  v_oe jsonb := '[]'::jsonb;
  v_submitted jsonb := '[]'::jsonb;
  v_submitted_at timestamptz := NULL;
  v_submitted_by_student boolean := false;
  v_has_submitted boolean := false;
  v_target_ay text;
  v_target_term text;
  v_status_block text := NULL;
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
      RAISE EXCEPTION 'Unauthorized: Students may only view their own registration.';
    END IF;
    SELECT
      s.id, s.registration_number, s.admission_number, s.full_name, s.photo_url, s.photo_pin,
      se.id AS enrollment_id,
      se.program_id, p.code AS program_code, p.name AS program_name,
      upper(trim(COALESCE(p.program_level::text, 'UG'))) AS program_level,
      se.current_period_id,
      COALESCE(ap.legacy_semester_id, ap.sequence_number, 1)::integer AS current_sem,
      upper(trim(COALESCE(se.enrollment_status, CASE WHEN s.is_active THEN 'ACTIVE' ELSE 'DISCONTINUED' END))) AS enrollment_status,
      COALESCE(
        ab.scheme_batch,
        CASE WHEN (to_jsonb(se)->>'scheme_batch') ~ '^\d+$' THEN (to_jsonb(se)->>'scheme_batch')::integer END,
        CASE WHEN (to_jsonb(s)->>'scheme_batch') ~ '^\d+$' THEN (to_jsonb(s)->>'scheme_batch')::integer END
      ) AS scheme_batch,
      COALESCE(se.student_category, 'REGULAR') AS student_category,
      CASE WHEN upper(COALESCE(ps1.code, 'GENERAL')) = 'GENERAL' THEN NULL ELSE se.program_specialization_id END AS primary_specialization_id,
      CASE WHEN upper(COALESCE(ps2.code, 'GENERAL')) = 'GENERAL' THEN NULL ELSE se.secondary_specialization_id END AS secondary_specialization_id,
      COALESCE(ps1.code, 'GENERAL') AS specialization_code,
      COALESCE(ps2.code, NULL) AS secondary_specialization_code,
      asec.section_name
    INTO v_stu
    FROM public.students s
    LEFT JOIN public.student_enrollments se ON se.student_id = s.id AND se.is_current = true
    LEFT JOIN public.programs p ON p.id = se.program_id
    LEFT JOIN public.academic_periods ap ON ap.id = se.current_period_id
    LEFT JOIN public.academic_batches ab ON ab.id = COALESCE(
      NULLIF(to_jsonb(se)->>'academic_batch_id', '')::uuid,
      NULLIF(to_jsonb(se)->>'batch_id', '')::uuid
    )
    LEFT JOIN public.program_specializations ps1 ON ps1.id = se.program_specialization_id
    LEFT JOIN public.program_specializations ps2 ON ps2.id = se.secondary_specialization_id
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
      s.id, s.registration_number, s.admission_number, s.full_name, s.photo_url, s.photo_pin,
      se.id AS enrollment_id,
      se.program_id, p.code AS program_code, p.name AS program_name,
      upper(trim(COALESCE(p.program_level::text, 'UG'))) AS program_level,
      se.current_period_id,
      COALESCE(ap.legacy_semester_id, ap.sequence_number, 1)::integer AS current_sem,
      upper(trim(COALESCE(se.enrollment_status, CASE WHEN s.is_active THEN 'ACTIVE' ELSE 'DISCONTINUED' END))) AS enrollment_status,
      COALESCE(
        ab.scheme_batch,
        CASE WHEN (to_jsonb(se)->>'scheme_batch') ~ '^\d+$' THEN (to_jsonb(se)->>'scheme_batch')::integer END,
        CASE WHEN (to_jsonb(s)->>'scheme_batch') ~ '^\d+$' THEN (to_jsonb(s)->>'scheme_batch')::integer END
      ) AS scheme_batch,
      COALESCE(se.student_category, 'REGULAR') AS student_category,
      CASE WHEN upper(COALESCE(ps1.code, 'GENERAL')) = 'GENERAL' THEN NULL ELSE se.program_specialization_id END AS primary_specialization_id,
      CASE WHEN upper(COALESCE(ps2.code, 'GENERAL')) = 'GENERAL' THEN NULL ELSE se.secondary_specialization_id END AS secondary_specialization_id,
      COALESCE(ps1.code, 'GENERAL') AS specialization_code,
      COALESCE(ps2.code, NULL) AS secondary_specialization_code,
      asec.section_name
    INTO v_stu
    FROM public.students s
    LEFT JOIN public.student_enrollments se ON se.student_id = s.id AND se.is_current = true
    LEFT JOIN public.programs p ON p.id = se.program_id
    LEFT JOIN public.academic_periods ap ON ap.id = se.current_period_id
    LEFT JOIN public.academic_batches ab ON ab.id = COALESCE(
      NULLIF(to_jsonb(se)->>'academic_batch_id', '')::uuid,
      NULLIF(to_jsonb(se)->>'batch_id', '')::uuid
    )
    LEFT JOIN public.program_specializations ps1 ON ps1.id = se.program_specialization_id
    LEFT JOIN public.program_specializations ps2 ON ps2.id = se.secondary_specialization_id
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
    RETURN jsonb_build_object('found', false);
  END IF;

  -- Fallback scheme_batch resolution when student_enrollments.academic_batch_id is NULL
  v_effective_scheme := v_stu.scheme_batch;
  IF v_effective_scheme IS NULL AND v_stu.program_id IS NOT NULL THEN
    IF upper(trim(COALESCE(v_stu.registration_number, ''))) ~ '^[0-9][A-Z]{2}[0-9]{2}[A-Z]{2,3}[0-9]{3}$' THEN
      v_usn_scheme :=
        (substring(upper(trim(v_stu.registration_number)) FROM '^[0-9][A-Z]{2}([0-9]{2})'))::integer
        - CASE
            WHEN upper(COALESCE(v_stu.student_category, 'REGULAR')) LIKE 'LATERAL%'
              OR (substring(upper(trim(v_stu.registration_number)) FROM '([0-9]{3})$'))::integer >= 400
            THEN 1
            ELSE 0
          END;

      IF EXISTS (
        SELECT 1 FROM public.curricula c
        WHERE c.institution_id = p_institution_id
          AND c.program_id = v_stu.program_id
          AND c.is_active = true
          AND c.deleted_at IS NULL
          AND c.scheme_batch = v_usn_scheme
      ) THEN
        v_effective_scheme := v_usn_scheme;
      END IF;
    END IF;

    IF v_effective_scheme IS NULL AND v_stu.current_period_id IS NOT NULL THEN
      SELECT ab2.scheme_batch
      INTO v_effective_scheme
      FROM public.student_enrollments se2
      JOIN public.academic_batches ab2 ON ab2.id = se2.academic_batch_id AND ab2.deleted_at IS NULL
      WHERE se2.institution_id = p_institution_id
        AND se2.program_id = v_stu.program_id
        AND se2.current_period_id = v_stu.current_period_id
        AND se2.is_current = true
        AND se2.enrollment_status = 'ACTIVE'
        AND ab2.scheme_batch IS NOT NULL
      GROUP BY ab2.scheme_batch
      ORDER BY count(*) DESC
      LIMIT 1;
    END IF;
  END IF;

  IF v_stu.enrollment_status = 'DETAINED' THEN
    v_status_block := 'Your academic status is DETAINED (Not Fit for Term). Regular semester course registration is blocked; contact Front Office / COE for Arrear, Summer, or On-Demand (ODE) backlog clearance.';
  ELSIF v_stu.enrollment_status <> 'ACTIVE' THEN
    v_status_block := format('Regular course registration is blocked because student status is %s.', v_stu.enrollment_status);
  END IF;

  IF v_stu.enrollment_status = 'ACTIVE' THEN
    SELECT *
    INTO v_win
    FROM public.course_registration_windows w
    WHERE w.institution_id = p_institution_id
      AND w.status = 'OPEN'
      AND w.allow_student_self_reg = true
      AND upper(trim(w.program_level)) IN (v_stu.program_level, 'ALL')
      AND (w.scheme_batch IS NULL OR v_effective_scheme IS NULL OR w.scheme_batch = v_effective_scheme)
      AND v_stu.current_sem = ANY(w.target_semesters)
      AND (w.closes_at IS NULL OR w.closes_at >= now())
    ORDER BY (w.scheme_batch IS NOT NULL) DESC, (upper(trim(w.program_level)) = v_stu.program_level) DESC, w.created_at DESC
    LIMIT 1;

    IF FOUND THEN
      v_win_json := to_jsonb(v_win);
      v_target_ay := public.normalize_academic_year(v_win.academic_year);
      v_target_term := upper(trim(v_win.term));
    END IF;
  END IF;

  IF v_target_ay IS NULL THEN
    SELECT
      public.normalize_academic_year(COALESCE((SELECT setting_value #>> '{}' FROM public.institution_settings WHERE institution_id = p_institution_id AND setting_key = 'active_academic_year' LIMIT 1), '2026-27')),
      COALESCE((SELECT setting_value #>> '{}' FROM public.institution_settings WHERE institution_id = p_institution_id AND setting_key = 'active_term' LIMIT 1), CASE WHEN v_stu.current_sem % 2 = 1 THEN 'ODD' ELSE 'EVEN' END)
    INTO v_target_ay, v_target_term;
  END IF;

  SELECT
    COALESCE(
      jsonb_agg(
        jsonb_build_object(
          'course_id', acr.course_id,
          'course_code', acr.course_code,
          'course_title', COALESCE(cc.title, acr.course_code),
          'credits', COALESCE(acr.credits, cc.default_credits, 0),
          'course_type', acr.course_type,
          'registration_source', acr.registration_source
        )
        ORDER BY public.vtu_course_sort_num(acr.course_code) ASC, acr.course_code ASC
      ),
      '[]'::jsonb
    ),
    max(COALESCE(acr.submitted_at, acr.updated_at, acr.created_at)),
    bool_or(COALESCE(acr.submitted_by_student, false)),
    (count(*) > 0)
  INTO v_submitted, v_submitted_at, v_submitted_by_student, v_has_submitted
  FROM public.academic_course_registrations acr
  LEFT JOIN public.course_catalog cc ON cc.id = acr.course_id
  WHERE acr.institution_id = p_institution_id
    AND acr.student_id = v_stu.id
    AND public.normalize_academic_year(acr.academic_year) = v_target_ay
    AND upper(trim(acr.term)) = v_target_term
    AND acr.semester_number = v_stu.current_sem
    AND acr.status = 'ACTIVE';

  IF v_stu.enrollment_status = 'ACTIVE' AND v_stu.program_id IS NOT NULL AND v_stu.current_period_id IS NOT NULL THEN
    SELECT c.id, c.code, c.name, c.scheme_batch
    INTO v_cur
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
          WHERE curc.curriculum_id = c.id
            AND curc.academic_period_id = v_stu.current_period_id
            AND curc.is_active = true
        )
      ) DESC,
      (v_effective_scheme IS NOT NULL AND c.scheme_batch = v_effective_scheme) DESC,
      EXISTS (
        SELECT 1 FROM public.curriculum_courses curc
        WHERE curc.curriculum_id = c.id
          AND curc.academic_period_id = v_stu.current_period_id
          AND curc.is_active = true
      ) DESC,
      c.scheme_batch DESC NULLS LAST,
      c.version_number DESC
    LIMIT 1;

    IF FOUND THEN
      v_cur_json := to_jsonb(v_cur);

      -- 1. Common Mandatory Courses ONLY (program_specialization_id IS NULL or GENERAL)
      SELECT COALESCE(
        jsonb_agg(
          jsonb_build_object(
            'course_id', cc.id,
            'course_code', cc.course_code,
            'course_title', cc.title,
            'credits', COALESCE(curc.credits, cc.default_credits, 0),
            'course_type', COALESCE(cat.code, 'CORE'),
            'is_online', COALESCE(cat.is_online, false)
          )
          ORDER BY public.vtu_course_sort_num(cc.course_code) ASC, cc.course_code ASC
        ),
        '[]'::jsonb
      )
      INTO v_mandatory
      FROM public.curriculum_courses curc
      JOIN public.course_catalog cc ON cc.id = curc.course_id AND cc.deleted_at IS NULL AND cc.is_active = true
      LEFT JOIN public.course_categories cat ON cat.id = COALESCE(curc.course_category_id, cc.course_category_id)
      LEFT JOIN public.program_specializations ps ON ps.id = curc.program_specialization_id
      WHERE curc.curriculum_id = v_cur.id
        AND curc.academic_period_id = v_stu.current_period_id
        AND curc.is_active = true
        AND COALESCE(curc.is_elective, false) = false
        AND upper(COALESCE(cat.code, 'CORE')) NOT IN ('PE', 'OE', 'LATERAL')
        AND (curc.program_specialization_id IS NULL OR upper(COALESCE(ps.code, 'GENERAL')) = 'GENERAL');

      -- 2. Specialization-Tagged Courses for this Semester
      SELECT COALESCE(
        jsonb_agg(
          jsonb_build_object(
            'course_id', cc.id,
            'course_code', cc.course_code,
            'course_title', cc.title,
            'credits', COALESCE(curc.credits, cc.default_credits, 3),
            'course_type', 'SPEC',
            'is_online', COALESCE(cat.is_online, false),
            'specialization_id', ps.id,
            'specialization_code', ps.code,
            'specialization_name', ps.name
          )
          ORDER BY ps.name ASC, public.vtu_course_sort_num(cc.course_code) ASC, cc.course_code ASC
        ),
        '[]'::jsonb
      )
      INTO v_spec_courses
      FROM public.curriculum_courses curc
      JOIN public.course_catalog cc ON cc.id = curc.course_id AND cc.deleted_at IS NULL AND cc.is_active = true
      JOIN public.program_specializations ps ON ps.id = curc.program_specialization_id AND ps.is_active = true
      LEFT JOIN public.course_categories cat ON cat.id = COALESCE(curc.course_category_id, cc.course_category_id)
      WHERE curc.curriculum_id = v_cur.id
        AND curc.academic_period_id = v_stu.current_period_id
        AND curc.is_active = true
        AND upper(COALESCE(ps.code, 'GENERAL')) <> 'GENERAL';

      -- Available Specializations for dropdown (only when specialization courses exist in this sem)
      IF jsonb_array_length(v_spec_courses) > 0 THEN
        SELECT COALESCE(
          jsonb_agg(
            jsonb_build_object(
              'id', ps.id,
              'code', ps.code,
              'name', ps.name
            )
            ORDER BY ps.name ASC
          ),
          '[]'::jsonb
        )
        INTO v_avail_specs
        FROM public.program_specializations ps
        WHERE ps.program_id = v_stu.program_id
          AND ps.is_active = true
          AND upper(COALESCE(ps.code, 'GENERAL')) <> 'GENERAL'
          AND EXISTS (
            SELECT 1 FROM public.curriculum_courses c2
            WHERE c2.curriculum_id = v_cur.id
              AND c2.academic_period_id = v_stu.current_period_id
              AND c2.is_active = true
              AND c2.program_specialization_id = ps.id
          );
      END IF;

      -- 3. Lateral Courses
      IF upper(COALESCE(v_stu.student_category, 'REGULAR')) LIKE 'LATERAL%' THEN
        SELECT COALESCE(
          jsonb_agg(
            jsonb_build_object(
              'course_id', cc.id,
              'course_code', cc.course_code,
              'course_title', cc.title,
              'credits', COALESCE(curc.credits, cc.default_credits, 0),
              'course_type', 'LATERAL',
              'is_online', COALESCE(cat.is_online, false)
            )
            ORDER BY public.vtu_course_sort_num(cc.course_code) ASC, cc.course_code ASC
          ),
          '[]'::jsonb
        )
        INTO v_lateral
        FROM public.curriculum_courses curc
        JOIN public.course_catalog cc ON cc.id = curc.course_id AND cc.deleted_at IS NULL AND cc.is_active = true
        LEFT JOIN public.course_categories cat ON cat.id = COALESCE(curc.course_category_id, cc.course_category_id)
        WHERE curc.curriculum_id = v_cur.id
          AND curc.academic_period_id = v_stu.current_period_id
          AND curc.is_active = true
          AND upper(COALESCE(cat.code, '')) = 'LATERAL';
      END IF;

      -- 4. Professional Electives (PE)
      SELECT COALESCE(
        jsonb_agg(
          jsonb_build_object(
            'course_id', cc.id,
            'course_code', cc.course_code,
            'course_title', cc.title,
            'credits', COALESCE(curc.credits, cc.default_credits, 3),
            'course_type', 'PE',
            'branch_code', v_stu.program_code
          )
          ORDER BY public.vtu_course_sort_num(cc.course_code) ASC, cc.course_code ASC
        ),
        '[]'::jsonb
      )
      INTO v_pe
      FROM public.curriculum_courses curc
      JOIN public.course_catalog cc ON cc.id = curc.course_id AND cc.deleted_at IS NULL AND cc.is_active = true
      LEFT JOIN public.course_categories cat ON cat.id = COALESCE(curc.course_category_id, cc.course_category_id)
      WHERE curc.curriculum_id = v_cur.id
        AND curc.academic_period_id = v_stu.current_period_id
        AND curc.is_active = true
        AND (upper(COALESCE(cat.code, '')) = 'PE' OR (COALESCE(curc.is_elective, false) = true AND upper(COALESCE(cat.code, '')) <> 'OE'));

      -- 5. Open Electives (OE)
      SELECT COALESCE(
        jsonb_agg(
          jsonb_build_object(
            'course_id', oe.course_id,
            'course_code', oe.course_code,
            'course_title', oe.course_title,
            'credits', oe.credits,
            'course_type', 'OE',
            'branch_code', oe.offering_branch
          )
          ORDER BY public.vtu_course_sort_num(oe.course_code) ASC, oe.course_code ASC
        ),
        '[]'::jsonb
      )
      INTO v_oe
      FROM (
        SELECT DISTINCT ON (cc.id)
          cc.id AS course_id,
          cc.course_code,
          cc.title AS course_title,
          COALESCE(curc.credits, cc.default_credits, 3) AS credits,
          COALESCE(p.code, 'OPEN') AS offering_branch
        FROM public.curriculum_courses curc
        JOIN public.curricula cur2 ON cur2.id = curc.curriculum_id AND cur2.institution_id = p_institution_id AND cur2.is_active = true AND cur2.deleted_at IS NULL
        JOIN public.programs p ON p.id = cur2.program_id
        JOIN public.course_catalog cc ON cc.id = curc.course_id AND cc.deleted_at IS NULL AND cc.is_active = true
        LEFT JOIN public.course_categories cat ON cat.id = COALESCE(curc.course_category_id, cc.course_category_id)
        WHERE curc.academic_period_id = v_stu.current_period_id
          AND curc.is_active = true
          AND upper(COALESCE(cat.code, '')) = 'OE'
          AND cur2.program_id <> v_stu.program_id
          AND (v_cur.scheme_batch IS NULL OR cur2.scheme_batch IS NULL OR cur2.scheme_batch = v_cur.scheme_batch)
        ORDER BY cc.id, cc.course_code
      ) oe;
    END IF;
  END IF;

  RETURN jsonb_build_object(
    'found', true,
    'student', to_jsonb(v_stu) || jsonb_build_object('scheme_batch', COALESCE(v_stu.scheme_batch, v_effective_scheme)),
    'enrollment_status', v_stu.enrollment_status,
    'status_block_reason', v_status_block,
    'active_window', v_win_json,
    'curriculum', v_cur_json,
    'target_academic_year', v_target_ay,
    'target_term', v_target_term,
    'has_submitted', v_has_submitted,
    'submitted_at', v_submitted_at,
    'submitted_by_student', v_submitted_by_student,
    'is_high_priority_pending', (v_stu.enrollment_status = 'ACTIVE' AND v_win_json IS NOT NULL AND NOT v_has_submitted),
    'requires_specialization', (jsonb_array_length(v_avail_specs) > 0),
    'allow_dual_specialization', (upper(COALESCE(v_stu.program_code, '')) = 'MBA' AND jsonb_array_length(v_avail_specs) > 1),
    'selected_primary_specialization_id', v_stu.primary_specialization_id,
    'selected_secondary_specialization_id', v_stu.secondary_specialization_id,
    'available_specializations', v_avail_specs,
    'specialization_courses', v_spec_courses,
    'mandatory_courses', v_mandatory,
    'lateral_courses', v_lateral,
    'pe_courses', v_pe,
    'oe_courses', v_oe,
    'submitted_courses', v_submitted
  );
END;
$function$;

COMMIT;
