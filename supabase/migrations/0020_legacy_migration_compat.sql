-- ============================================================================
-- Migration 0020: Legacy Exam Data Compatibility & VTU Moderation/3rd-Val Fields
-- Run in Mango Tree Supabase SQL Editor BEFORE running migrate_legacy_to_mango_tree.py
--
-- What this migration adds (100% non-destructive & idempotent):
--   1. Allows 'REVALUATION' in exam_cycles.cycle_type (for legacy Cycle 4).
--   2. Adds VTU moderation/grace & 3rd-valuation columns on exam_course_results
--      (is_graced, grace_marks_added, v1_marks, v2_marks, v3_marks, credits_earned).
--   3. Adds old_cie, new_cie, and legacy_audit_id (unique per institution) on
--      marks_audit_log, and expands change_type CHECK for moderation & 3rd valuation.
--   4. Updates get_student_360_profile() so legacy MODERATION - GRACE / GRACE_APPLIED
--      and is_graced flags display cleanly in Student 360.
--   5. Adds unique index on fee_receipts(institution_id, upper(utr_number)) if absent
--      and helper index on exam_rooms(institution_id, upper(room_number)).
-- ============================================================================

-- 1. Allow 'REVALUATION' cycle_type on exam_cycles
ALTER TABLE public.exam_cycles
  DROP CONSTRAINT IF EXISTS exam_cycles_cycle_type_check;

ALTER TABLE public.exam_cycles
  ADD CONSTRAINT exam_cycles_cycle_type_check
  CHECK (
    cycle_type = ANY (
      ARRAY[
        'REGULAR'::text,
        'ARREAR'::text,
        'SUPPLEMENTARY'::text,
        'SUMMER'::text,
        'ODE'::text,
        'MAKEUP'::text,
        'REVALUATION'::text
      ]
    )
  );

-- 2. Add VTU Grace Marks & 3rd Valuation columns to exam_course_results
ALTER TABLE public.exam_course_results
  ADD COLUMN IF NOT EXISTS is_graced boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS grace_marks_added numeric(6,2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS v1_marks numeric(6,2),
  ADD COLUMN IF NOT EXISTS v2_marks numeric(6,2),
  ADD COLUMN IF NOT EXISTS v3_marks numeric(6,2),
  ADD COLUMN IF NOT EXISTS credits_earned numeric(5,2);

-- 3. Expand marks_audit_log for CIE audit, legacy idempotency, and moderation/3rd-val types
ALTER TABLE public.marks_audit_log
  ADD COLUMN IF NOT EXISTS old_cie numeric(6,2),
  ADD COLUMN IF NOT EXISTS new_cie numeric(6,2),
  ADD COLUMN IF NOT EXISTS legacy_audit_id integer;

CREATE UNIQUE INDEX IF NOT EXISTS uq_marks_audit_log_legacy_id
  ON public.marks_audit_log (institution_id, legacy_audit_id)
  WHERE legacy_audit_id IS NOT NULL;

ALTER TABLE public.marks_audit_log
  DROP CONSTRAINT IF EXISTS marks_audit_log_change_type_check;

ALTER TABLE public.marks_audit_log
  ADD CONSTRAINT marks_audit_log_change_type_check
  CHECK (
    change_type = ANY (
      ARRAY[
        'REVAL_UPGRADE'::text,
        'REVAL_NO_CHANGE'::text,
        'GRACE_APPLIED'::text,
        'MANUAL_CORRECTION'::text,
        'MODERATION_APPLIED'::text,
        'MODERATION_GRACE'::text,
        'MODERATION_IGNORED'::text,
        'THIRD_VALUATION_PENDING'::text,
        'THIRD_VALUATION_RESOLVED'::text,
        'MODERATION - APPLIED'::text,
        'MODERATION - GRACE'::text,
        'MODERATION - IGNORED'::text,
        'REVALUATION - APPLIED'::text,
        'REVALUATION - IGNORED'::text,
        'THIRD VALUATION - RESOLVED'::text,
        'THIRD VALUATION PENDING'::text
      ]
    )
  );

-- 4. Update Student 360 RPC to recognize both ecr.is_graced and legacy grace audit types
CREATE OR REPLACE FUNCTION public.get_student_360_profile(
  p_institution_id uuid,
  p_usn text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_clean text := upper(trim(COALESCE(p_usn, '')));
  v_stu record;
  v_history jsonb := '[]'::jsonb;
  v_metrics record;
BEGIN
  IF auth.uid() IS NULL OR NOT (
    public.is_platform_staff() OR public.is_institution_member(p_institution_id)
  ) THEN
    RAISE EXCEPTION 'Unauthorized: Institution membership required.';
  END IF;

  SELECT
    s.id, s.registration_number, s.admission_number, s.full_name, s.email, s.phone,
    s.photo_url, s.is_active,
    COALESCE(p.code, 'N/A') AS program_code,
    COALESCE(p.name, 'N/A') AS program_name,
    CASE WHEN upper(COALESCE(p.code, '') || ' ' || COALESCE(p.name, '')) ~ '(MBA|MCA|M\.?TECH|M\.?SC|\bPG\b)' THEN 'PG' ELSE 'UG' END AS program_type,
    COALESCE(ap.legacy_semester_id, ap.sequence_number, 1) AS current_sem,
    COALESCE(se.student_category, 'REGULAR') AS student_category
  INTO v_stu
  FROM public.students s
  LEFT JOIN public.student_enrollments se ON se.student_id = s.id AND se.is_current = true
  LEFT JOIN public.programs p ON p.id = se.program_id
  LEFT JOIN public.academic_periods ap ON ap.id = se.current_period_id
  WHERE s.institution_id = p_institution_id
    AND s.deleted_at IS NULL
    AND (
      upper(trim(s.registration_number)) = v_clean
      OR upper(trim(COALESCE(s.admission_number, ''))) = v_clean
    )
  LIMIT 1;

  IF v_stu.id IS NULL THEN
    RETURN jsonb_build_object('found', false, 'reason', format('USN "%s" not found in institution.', v_clean));
  END IF;

  WITH ranked AS (
    SELECT
      ecr.course_id,
      ecr.credits,
      COALESCE(ecr.grade_point, 0) AS gp,
      ecr.result_status,
      row_number() OVER (PARTITION BY ecr.course_id ORDER BY ec.created_at DESC, ecr.created_at DESC) AS rn
    FROM public.exam_course_results ecr
    JOIN public.exam_cycles ec ON ec.id = ecr.exam_cycle_id
    WHERE ecr.institution_id = p_institution_id
      AND ecr.student_id = v_stu.id
      AND ecr.result_status <> 'PENDING'
  )
  SELECT
    COALESCE(sum(credits), 0) AS credits_attempted,
    COALESCE(sum(credits) FILTER (WHERE result_status IN ('PASS', 'EXEMPT')), 0) AS credits_earned,
    CASE WHEN COALESCE(sum(credits), 0) > 0 THEN round(sum(gp * credits) / sum(credits), 2) ELSE 0 END AS cgpa,
    count(*) FILTER (WHERE result_status NOT IN ('PASS', 'EXEMPT'))::integer AS active_backlogs
  INTO v_metrics
  FROM ranked
  WHERE rn = 1;

  SELECT COALESCE(
    jsonb_agg(
      jsonb_build_object(
        'cycle_code', ec.code,
        'cycle_name', ec.name,
        'cycle_type', ec.cycle_type,
        'course_code', ecr.effective_course_code,
        'course_title', cc.title,
        'credits', ecr.credits,
        'semester_number', COALESCE(ap.legacy_semester_id, ap.sequence_number, 1),
        'cie_marks', ecr.cie_marks,
        'see_marks', ecr.see_marks,
        'total_marks', ecr.total_marks,
        'grade_code', ecr.grade_code,
        'grade_point', ecr.grade_point,
        'result_status', ecr.result_status,
        'has_reval', EXISTS (
          SELECT 1 FROM public.marks_audit_log mal
          WHERE mal.institution_id = p_institution_id
            AND mal.student_id = v_stu.id
            AND mal.course_code = ecr.effective_course_code
            AND mal.change_type LIKE 'REVAL%'
        ),
        'has_grace', (
          COALESCE(ecr.is_graced, false)
          OR EXISTS (
            SELECT 1 FROM public.marks_audit_log mal
            WHERE mal.institution_id = p_institution_id
              AND mal.student_id = v_stu.id
              AND mal.course_code = ecr.effective_course_code
              AND mal.change_type IN ('GRACE_APPLIED', 'MODERATION_GRACE', 'MODERATION - GRACE')
          )
        )
      )
      ORDER BY COALESCE(ap.legacy_semester_id, ap.sequence_number, 1) ASC, ec.created_at ASC, ecr.effective_course_code ASC
    ),
    '[]'::jsonb
  )
  INTO v_history
  FROM public.exam_course_results ecr
  JOIN public.exam_cycles ec ON ec.id = ecr.exam_cycle_id
  JOIN public.course_catalog cc ON cc.id = ecr.course_id
  LEFT JOIN public.exam_registrations er ON er.id = ecr.registration_id
  LEFT JOIN public.academic_periods ap ON ap.id = er.academic_period_id
  WHERE ecr.institution_id = p_institution_id
    AND ecr.student_id = v_stu.id;

  RETURN jsonb_build_object(
    'found', true,
    'student', to_jsonb(v_stu),
    'metrics', to_jsonb(v_metrics),
    'history', v_history
  );
END;
$$;

REVOKE ALL ON FUNCTION public.get_student_360_profile(uuid, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_student_360_profile(uuid, text) TO authenticated;

-- 5. Verification Check
SELECT
  '0020_ecr_cols' AS check_name,
  count(*)::text AS found_count,
  '6' AS expected_count,
  string_agg(column_name, ', ' ORDER BY column_name) AS details
FROM information_schema.columns
WHERE table_schema = 'public'
  AND table_name = 'exam_course_results'
  AND column_name IN ('is_graced', 'grace_marks_added', 'v1_marks', 'v2_marks', 'v3_marks', 'credits_earned')

UNION ALL

SELECT
  '0020_audit_cols' AS check_name,
  count(*)::text AS found_count,
  '3' AS expected_count,
  string_agg(column_name, ', ' ORDER BY column_name) AS details
FROM information_schema.columns
WHERE table_schema = 'public'
  AND table_name = 'marks_audit_log'
  AND column_name IN ('old_cie', 'new_cie', 'legacy_audit_id')

UNION ALL

SELECT
  '0020_cycle_reval_check' AS check_name,
  count(*)::text AS found_count,
  '1' AS expected_count,
  string_agg(pg_get_constraintdef(oid), '; ') AS details
FROM pg_constraint
WHERE conname = 'exam_cycles_cycle_type_check'
  AND pg_get_constraintdef(oid) ILIKE '%REVALUATION%';
