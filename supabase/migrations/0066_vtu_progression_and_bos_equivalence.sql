-- =============================================================================
-- Migration 0066: VTU Vertical Progression, Cross-Scheme Readmission & BOS
-- Course Equivalence Engine
-- Handles 2022 VTU -> 2025 Autonomous scheme migrations (e.g. excluding
-- duplicate 3rd-Sem Python & assigning BOS substitute), per-student prior
-- cleared course guards, credit-based 16-credit VTU progression rules, and
-- Student Portal Progression + Scheme Transition visibility.
-- =============================================================================

BEGIN;

-- 1. Extend student_enrollments for cross-scheme tracking (original USN stays permanent)
ALTER TABLE public.student_enrollments
  ADD COLUMN IF NOT EXISTS original_scheme_batch integer,
  ADD COLUMN IF NOT EXISTS active_scheme_batch integer,
  ADD COLUMN IF NOT EXISTS prior_scheme_credits_earned numeric(6,2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS prior_scheme_grade_points numeric(8,2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS prior_cleared_course_codes text[] NOT NULL DEFAULT '{}'::text[],
  ADD COLUMN IF NOT EXISTS scheme_migration_notes text;

-- 2. Expand CHECK constraints on student_promotion_logs & academic_course_registrations
DO $$
DECLARE
  v_rec record;
BEGIN
  FOR v_rec IN
    SELECT conname FROM pg_constraint
    WHERE conrelid = 'public.student_promotion_logs'::regclass
      AND contype = 'c' AND pg_get_constraintdef(oid) ILIKE '%action%'
  LOOP
    EXECUTE format('ALTER TABLE public.student_promotion_logs DROP CONSTRAINT %I', v_rec.conname);
  END LOOP;

  ALTER TABLE public.student_promotion_logs
    ADD CONSTRAINT student_promotion_logs_action_check
    CHECK (action IN ('PROMOTED', 'OVERRIDE_PROMOTED', 'DETAINED', 'READMITTED_CROSS_SCHEME'));

  FOR v_rec IN
    SELECT conname FROM pg_constraint
    WHERE conrelid = 'public.academic_course_registrations'::regclass
      AND contype = 'c' AND pg_get_constraintdef(oid) ILIKE '%registration_source%'
  LOOP
    EXECUTE format('ALTER TABLE public.academic_course_registrations DROP CONSTRAINT %I', v_rec.conname);
  END LOOP;

  ALTER TABLE public.academic_course_registrations
    ADD CONSTRAINT academic_course_registrations_registration_source_check
    CHECK (registration_source IN ('MANUAL', 'BULK_CORE', 'CSV_ELECTIVE', 'STUDENT_PORTAL', 'BOS_EQUIVALENCE'));
END;
$$;

-- 3. BOS Transitory & Scheme Equivalence Rules Registry
CREATE TABLE IF NOT EXISTS public.bos_scheme_equivalence_rules (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  institution_id uuid NOT NULL REFERENCES public.institutions(id) ON DELETE CASCADE,
  program_id uuid REFERENCES public.programs(id) ON DELETE CASCADE,
  from_scheme_batch integer NOT NULL,
  to_scheme_batch integer NOT NULL,
  target_semester integer NOT NULL CHECK (target_semester BETWEEN 1 AND 12),
  rule_type text NOT NULL CHECK (
    rule_type IN ('EXCLUDE_AND_SUBSTITUTE', 'EXEMPT_ONLY', 'BRIDGE_ADDITION', 'BACKLOG_EQUIVALENCE')
  ),
  prior_course_code text,
  prior_course_title text,
  excluded_course_id uuid REFERENCES public.course_catalog(id) ON DELETE RESTRICT,
  substitute_course_id uuid REFERENCES public.course_catalog(id) ON DELETE RESTRICT,
  bos_resolution_no text NOT NULL,
  approved_at date DEFAULT CURRENT_DATE,
  remarks text,
  is_active boolean NOT NULL DEFAULT true,
  created_by uuid REFERENCES auth.users(id),
  updated_by uuid REFERENCES auth.users(id),
  created_at timestamp with time zone NOT NULL DEFAULT timezone('utc'::text, now()),
  updated_at timestamp with time zone NOT NULL DEFAULT timezone('utc'::text, now())
);

CREATE INDEX IF NOT EXISTS idx_bos_equiv_rules_lookup
  ON public.bos_scheme_equivalence_rules (institution_id, from_scheme_batch, to_scheme_batch, target_semester)
  WHERE is_active = true;

ALTER TABLE public.bos_scheme_equivalence_rules ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS bos_equiv_rules_select_policy ON public.bos_scheme_equivalence_rules;
CREATE POLICY bos_equiv_rules_select_policy ON public.bos_scheme_equivalence_rules
  FOR SELECT TO authenticated
  USING (public.is_platform_staff() OR public.is_institution_member(institution_id));

DROP POLICY IF EXISTS bos_equiv_rules_write_policy ON public.bos_scheme_equivalence_rules;
CREATE POLICY bos_equiv_rules_write_policy ON public.bos_scheme_equivalence_rules
  FOR ALL TO authenticated
  USING (
    public.is_platform_admin() OR public.is_institution_admin(institution_id)
    OR public.has_institution_role(
      institution_id,
      ARRAY['PRINCIPAL_DIRECTOR', 'VICE_PRINCIPAL', 'EXAM_CONTROLLER', 'DEAN_ACADEMICS', 'ACADEMIC_ADMIN', 'HOD']
    )
  )
  WITH CHECK (
    public.is_platform_admin() OR public.is_institution_admin(institution_id)
    OR public.has_institution_role(
      institution_id,
      ARRAY['PRINCIPAL_DIRECTOR', 'VICE_PRINCIPAL', 'EXAM_CONTROLLER', 'DEAN_ACADEMICS', 'ACADEMIC_ADMIN', 'HOD']
    )
  );

-- 4. Student-Level Transition Override Ledger
CREATE TABLE IF NOT EXISTS public.student_course_equivalences (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  institution_id uuid NOT NULL REFERENCES public.institutions(id) ON DELETE CASCADE,
  student_id uuid NOT NULL REFERENCES public.students(id) ON DELETE CASCADE,
  enrollment_id uuid REFERENCES public.student_enrollments(id) ON DELETE SET NULL,
  rule_id uuid REFERENCES public.bos_scheme_equivalence_rules(id) ON DELETE SET NULL,
  academic_year text NOT NULL,
  target_semester integer NOT NULL CHECK (target_semester BETWEEN 1 AND 12),
  rule_type text NOT NULL CHECK (
    rule_type IN ('EXCLUDE_AND_SUBSTITUTE', 'EXEMPT_ONLY', 'BRIDGE_ADDITION', 'BACKLOG_EQUIVALENCE')
  ),
  prior_course_code text,
  prior_course_title text,
  excluded_course_id uuid REFERENCES public.course_catalog(id) ON DELETE RESTRICT,
  substitute_course_id uuid REFERENCES public.course_catalog(id) ON DELETE RESTRICT,
  bos_resolution_no text,
  status text NOT NULL DEFAULT 'BOS_APPROVED' CHECK (
    status IN ('BOS_APPROVED', 'APPLIED_TO_REG', 'COMPLETED', 'REVOKED')
  ),
  remarks text,
  approved_by uuid REFERENCES auth.users(id),
  approved_at timestamp with time zone NOT NULL DEFAULT timezone('utc'::text, now()),
  created_at timestamp with time zone NOT NULL DEFAULT timezone('utc'::text, now()),
  updated_at timestamp with time zone NOT NULL DEFAULT timezone('utc'::text, now())
);

CREATE INDEX IF NOT EXISTS idx_student_course_equiv_lookup
  ON public.student_course_equivalences (institution_id, student_id, target_semester)
  WHERE status <> 'REVOKED';

ALTER TABLE public.student_course_equivalences ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS stu_course_equiv_select_policy ON public.student_course_equivalences;
CREATE POLICY stu_course_equiv_select_policy ON public.student_course_equivalences
  FOR SELECT TO authenticated
  USING (public.is_platform_staff() OR public.is_institution_member(institution_id));

DROP POLICY IF EXISTS stu_course_equiv_write_policy ON public.student_course_equivalences;
CREATE POLICY stu_course_equiv_write_policy ON public.student_course_equivalences
  FOR ALL TO authenticated
  USING (
    public.is_platform_admin() OR public.is_institution_admin(institution_id)
    OR public.has_institution_role(
      institution_id,
      ARRAY['PRINCIPAL_DIRECTOR', 'VICE_PRINCIPAL', 'EXAM_CONTROLLER', 'DEAN_ACADEMICS', 'ACADEMIC_ADMIN', 'HOD']
    )
  )
  WITH CHECK (
    public.is_platform_admin() OR public.is_institution_admin(institution_id)
    OR public.has_institution_role(
      institution_id,
      ARRAY['PRINCIPAL_DIRECTOR', 'VICE_PRINCIPAL', 'EXAM_CONTROLLER', 'DEAN_ACADEMICS', 'ACADEMIC_ADMIN', 'HOD']
    )
  );

-- 5. Seed Standard VTU 2022/2025 Autonomous 16-Credit Vertical Progression Rules
CREATE OR REPLACE FUNCTION public.seed_vtu_progression_rules_atomic(
  p_institution_id uuid,
  p_scheme_batch integer DEFAULT 2025
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_added integer := 0;
BEGIN
  IF auth.uid() IS NULL OR NOT (
    public.is_platform_admin() OR public.is_institution_admin(p_institution_id)
    OR public.has_institution_role(
      p_institution_id,
      ARRAY['PRINCIPAL_DIRECTOR', 'VICE_PRINCIPAL', 'EXAM_CONTROLLER', 'DEAN_ACADEMICS', 'ACADEMIC_ADMIN']
    )
  ) THEN
    RAISE EXCEPTION 'Unauthorized to seed vertical progression rules.';
  END IF;

  INSERT INTO public.promotion_rules (
    institution_id, rule_name, program_level, scheme_batch, from_sem, to_sem,
    is_automatic, max_active_backlogs, max_failed_credits, require_clear_upto_sem,
    allow_executive_override, is_active, remarks, created_by, updated_by
  )
  SELECT
    p_institution_id, v.rule_name, v.program_level, v.scheme_batch, v.from_sem, v.to_sem,
    v.is_automatic, v.max_active_backlogs, v.max_failed_credits, v.require_clear_upto_sem,
    true, true, v.remarks, auth.uid(), auth.uid()
  FROM (
    VALUES
      ('VTU Auto Odd→Even (Sem 1→2)', 'UG', p_scheme_batch, 1, 2, true,  NULL::integer, NULL::numeric, NULL::integer, 'Automatic intra-year movement'),
      ('VTU Year-1→2 (Sem 2→3 · ≤16 Cr Backlogs)', 'UG', p_scheme_batch, 2, 3, false, NULL::integer, 16.0::numeric, NULL::integer, 'VTU 2022/2025 Autonomous vertical progression ceiling (16 failed credits)'),
      ('VTU Auto Odd→Even (Sem 3→4)', 'UG', p_scheme_batch, 3, 4, true,  NULL::integer, NULL::numeric, NULL::integer, 'Automatic intra-year movement'),
      ('VTU Year-2→3 (Sem 4→5 · ≤16 Cr Backlogs)', 'UG', p_scheme_batch, 4, 5, false, NULL::integer, 16.0::numeric, NULL::integer, 'VTU 2022/2025 Autonomous cumulative backlog ceiling (16 failed credits)'),
      ('VTU Auto Odd→Even (Sem 5→6)', 'UG', p_scheme_batch, 5, 6, true,  NULL::integer, NULL::numeric, NULL::integer, 'Automatic intra-year movement'),
      ('VTU Year-3→4 (Sem 6→7 · Year-1 Clear + ≤16 Cr)', 'UG', p_scheme_batch, 6, 7, false, NULL::integer, 16.0::numeric, 2::integer, 'Must clear all Sem 1–2 courses (Regular) + ≤16 cumulative failed credits'),
      ('VTU Auto Odd→Even (Sem 7→8)', 'UG', p_scheme_batch, 7, 8, true,  NULL::integer, NULL::numeric, NULL::integer, 'Automatic intra-year movement'),
      ('VTU PG Year-1→2 (Sem 2→3 · ≤4 Backlogs)', 'PG', p_scheme_batch, 2, 3, false, 4::integer, NULL::numeric, NULL::integer, 'Standard PG vertical progression ceiling')
  ) AS v(rule_name, program_level, scheme_batch, from_sem, to_sem, is_automatic, max_active_backlogs, max_failed_credits, require_clear_upto_sem, remarks)
  WHERE NOT EXISTS (
    SELECT 1 FROM public.promotion_rules pr
    WHERE pr.institution_id = p_institution_id
      AND pr.program_level = v.program_level
      AND COALESCE(pr.scheme_batch, -1) = COALESCE(v.scheme_batch, -1)
      AND pr.from_sem = v.from_sem
      AND pr.to_sem = v.to_sem
      AND pr.is_active = true
  );

  GET DIAGNOSTICS v_added = ROW_COUNT;
  RETURN jsonb_build_object('inserted_count', v_added, 'scheme_batch', p_scheme_batch);
END;
$$;

-- 6. List Detained / Searchable Students for Cross-Scheme Readmission
CREATE OR REPLACE FUNCTION public.list_cross_scheme_readmission_candidates(
  p_institution_id uuid,
  p_search text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_q text := NULLIF(trim(COALESCE(p_search, '')), '');
  v_rows jsonb;
BEGIN
  IF auth.uid() IS NULL OR NOT (
    public.is_platform_staff() OR public.is_institution_member(p_institution_id)
  ) THEN
    RAISE EXCEPTION 'Unauthorized';
  END IF;

  SELECT COALESCE(jsonb_agg(row_obj ORDER BY is_detained DESC, usn ASC), '[]'::jsonb)
  INTO v_rows
  FROM (
    SELECT
      jsonb_build_object(
        'enrollment_id', se.id,
        'student_id', s.id,
        'usn', s.registration_number,
        'full_name', s.full_name,
        'program_id', se.program_id,
        'program_code', p.code,
        'current_period_id', se.current_period_id,
        'current_sem', ap.sequence_number,
        'enrollment_status', se.enrollment_status,
        'original_scheme_batch', COALESCE(se.original_scheme_batch, ab.scheme_batch),
        'active_scheme_batch', COALESCE(se.active_scheme_batch, ab.scheme_batch),
        'prior_scheme_credits_earned', se.prior_scheme_credits_earned,
        'prior_scheme_grade_points', se.prior_scheme_grade_points,
        'prior_cleared_course_codes', se.prior_cleared_course_codes
      ) AS row_obj,
      (se.enrollment_status ILIKE '%DETAIN%') AS is_detained,
      s.registration_number AS usn
    FROM public.student_enrollments se
    JOIN public.students s ON s.id = se.student_id AND s.deleted_at IS NULL
    JOIN public.programs p ON p.id = se.program_id
    LEFT JOIN public.academic_periods ap ON ap.id = se.current_period_id
    LEFT JOIN public.academic_batches ab ON ab.id = se.academic_batch_id
    WHERE se.institution_id = p_institution_id
      AND se.is_current = true
      AND (
        (v_q IS NULL AND (
          se.enrollment_status ILIKE '%DETAIN%'
          OR se.original_scheme_batch IS DISTINCT FROM se.active_scheme_batch
        ))
        OR (v_q IS NOT NULL AND (
          s.registration_number ILIKE '%' || v_q || '%'
          OR s.full_name ILIKE '%' || v_q || '%'
        ))
      )
    LIMIT 60
  ) t;

  RETURN v_rows;
END;
$$;

-- 7. Commit Cross-Scheme Readmission & Auto-Sync BOS Exclusions / Substitutions
CREATE OR REPLACE FUNCTION public.readmit_student_across_scheme_atomic(
  p_institution_id uuid,
  p_student_id uuid,
  p_target_period_id uuid,
  p_target_batch_id uuid DEFAULT NULL,
  p_academic_year text DEFAULT '2026-27',
  p_term text DEFAULT 'ODD',
  p_original_scheme_batch integer DEFAULT 2022,
  p_active_scheme_batch integer DEFAULT 2025,
  p_prior_credits_earned numeric DEFAULT 0,
  p_prior_grade_points numeric DEFAULT 0,
  p_prior_cleared_codes text[] DEFAULT '{}'::text[],
  p_rule_ids uuid[] DEFAULT '{}'::uuid[],
  p_remarks text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_enr public.student_enrollments%ROWTYPE;
  v_usn text;
  v_target_sem integer;
  v_ay text := trim(COALESCE(p_academic_year, '2026-27'));
  v_term text := upper(trim(COALESCE(p_term, 'ODD')));
  v_rule public.bos_scheme_equivalence_rules%ROWTYPE;
  v_sub_course record;
  v_equiv_cnt integer := 0;
  v_excl_cnt integer := 0;
  v_sub_cnt integer := 0;
  v_from_period_id uuid;
BEGIN
  IF auth.uid() IS NULL OR NOT (
    public.is_platform_admin() OR public.is_institution_admin(p_institution_id)
    OR public.has_institution_role(
      p_institution_id,
      ARRAY['PRINCIPAL_DIRECTOR', 'VICE_PRINCIPAL', 'EXAM_CONTROLLER', 'DEAN_ACADEMICS', 'ACADEMIC_ADMIN', 'HOD']
    )
  ) THEN
    RAISE EXCEPTION 'Unauthorized to commit cross-scheme readmission.';
  END IF;

  SELECT * INTO v_enr
  FROM public.student_enrollments
  WHERE institution_id = p_institution_id
    AND student_id = p_student_id
    AND is_current = true
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Current student enrollment not found.';
  END IF;

  SELECT registration_number INTO v_usn FROM public.students WHERE id = p_student_id;
  SELECT sequence_number INTO v_target_sem FROM public.academic_periods WHERE id = p_target_period_id;
  IF v_target_sem IS NULL THEN
    RAISE EXCEPTION 'Target academic period not found.';
  END IF;

  v_from_period_id := COALESCE(v_enr.current_period_id, p_target_period_id);

  -- Update student enrollment cleanly while preserving original USN & exam history
  UPDATE public.student_enrollments
  SET
    enrollment_status = 'ACTIVE',
    current_period_id = p_target_period_id,
    academic_batch_id = COALESCE(p_target_batch_id, academic_batch_id),
    academic_section_id = NULL,
    original_scheme_batch = p_original_scheme_batch,
    active_scheme_batch = p_active_scheme_batch,
    prior_scheme_credits_earned = GREATEST(0, COALESCE(p_prior_credits_earned, 0)),
    prior_scheme_grade_points = GREATEST(0, COALESCE(p_prior_grade_points, 0)),
    prior_cleared_course_codes = COALESCE(p_prior_cleared_codes, '{}'::text[]),
    scheme_migration_notes = COALESCE(NULLIF(trim(COALESCE(p_remarks, '')), ''), scheme_migration_notes),
    updated_by = auth.uid(),
    updated_at = timezone('utc'::text, now())
  WHERE id = v_enr.id;

  -- Apply each selected BOS equivalence rule
  IF p_rule_ids IS NOT NULL AND COALESCE(array_length(p_rule_ids, 1), 0) > 0 THEN
    FOR v_rule IN
      SELECT *
      FROM public.bos_scheme_equivalence_rules
      WHERE institution_id = p_institution_id
        AND id = ANY(p_rule_ids)
        AND is_active = true
    LOOP
      INSERT INTO public.student_course_equivalences (
        institution_id, student_id, enrollment_id, rule_id, academic_year,
        target_semester, rule_type, prior_course_code, prior_course_title,
        excluded_course_id, substitute_course_id, bos_resolution_no,
        status, remarks, approved_by, approved_at
      )
      SELECT
        p_institution_id, p_student_id, v_enr.id, v_rule.id, v_ay,
        v_rule.target_semester, v_rule.rule_type, v_rule.prior_course_code, v_rule.prior_course_title,
        v_rule.excluded_course_id, v_rule.substitute_course_id, v_rule.bos_resolution_no,
        'APPLIED_TO_REG', COALESCE(p_remarks, v_rule.remarks), auth.uid(), timezone('utc'::text, now())
      WHERE NOT EXISTS (
        SELECT 1 FROM public.student_course_equivalences sce
        WHERE sce.institution_id = p_institution_id
          AND sce.student_id = p_student_id
          AND sce.rule_id = v_rule.id
          AND sce.academic_year = v_ay
          AND sce.status <> 'REVOKED'
      );
      v_equiv_cnt := v_equiv_cnt + 1;

      -- Suppress duplicate course in active term registrations if already present
      IF v_rule.excluded_course_id IS NOT NULL THEN
        UPDATE public.academic_course_registrations
        SET status = 'DROPPED', updated_by = auth.uid(), updated_at = timezone('utc'::text, now())
        WHERE institution_id = p_institution_id
          AND academic_year = v_ay
          AND term = v_term
          AND student_id = p_student_id
          AND course_id = v_rule.excluded_course_id
          AND status <> 'DROPPED';
        v_excl_cnt := v_excl_cnt + 1;
      END IF;

      -- Auto-register BOS substitute / bridge course
      IF v_rule.substitute_course_id IS NOT NULL THEN
        SELECT id, course_code, default_credits INTO v_sub_course
        FROM public.course_catalog
        WHERE id = v_rule.substitute_course_id;

        IF v_sub_course.id IS NOT NULL THEN
          INSERT INTO public.academic_course_registrations (
            institution_id, academic_year, term, student_id, program_id,
            academic_period_id, semester_number, course_id, course_code,
            course_type, credits, registration_source, status, created_by, updated_by
          ) VALUES (
            p_institution_id, v_ay, v_term, p_student_id, v_enr.program_id,
            p_target_period_id, v_target_sem, v_sub_course.id, v_sub_course.course_code,
            CASE WHEN v_rule.rule_type = 'BRIDGE_ADDITION' THEN 'BRIDGE' ELSE 'BOS_SUBSTITUTE' END,
            v_sub_course.default_credits, 'BOS_EQUIVALENCE', 'ACTIVE', auth.uid(), auth.uid()
          )
          ON CONFLICT (institution_id, academic_year, term, student_id, course_id)
          DO UPDATE SET
            status = 'ACTIVE',
            course_type = EXCLUDED.course_type,
            registration_source = 'BOS_EQUIVALENCE',
            semester_number = EXCLUDED.semester_number,
            academic_period_id = EXCLUDED.academic_period_id,
            updated_by = auth.uid(),
            updated_at = timezone('utc'::text, now());
          v_sub_cnt := v_sub_cnt + 1;
        END IF;
      END IF;
    END LOOP;
  END IF;

  -- Audit trail in student_promotion_logs
  INSERT INTO public.student_promotion_logs (
    institution_id, academic_year, program_id, from_period_id, to_period_id,
    student_id, usn, action, active_backlogs, credits_earned, reason,
    promoted_by, promoted_by_label
  ) VALUES (
    p_institution_id, v_ay, v_enr.program_id, v_from_period_id, p_target_period_id,
    p_student_id, COALESCE(v_usn, ''), 'READMITTED_CROSS_SCHEME', 0,
    GREATEST(0, COALESCE(p_prior_credits_earned, 0)) + COALESCE(v_enr.total_credits_earned, 0),
    format('Scheme %s→%s Readmission · %s BOS rule(s) applied%s',
      p_original_scheme_batch, p_active_scheme_batch, v_equiv_cnt,
      CASE WHEN NULLIF(trim(COALESCE(p_remarks, '')), '') IS NOT NULL THEN ' · ' || trim(p_remarks) ELSE '' END
    ),
    auth.uid(), 'BOS / COE Readmission'
  );

  RETURN jsonb_build_object(
    'student_id', p_student_id,
    'usn', v_usn,
    'target_semester', v_target_sem,
    'equivalences_applied', v_equiv_cnt,
    'courses_excluded', v_excl_cnt,
    'substitutes_registered', v_sub_cnt
  );
END;
$$;

-- 8. Student Progression Credit Standing & BOS Transition Plan RPC
CREATE OR REPLACE FUNCTION public.get_student_progression_and_equivalences(
  p_institution_id uuid,
  p_student_id uuid
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_enr record;
  v_auto_earned numeric(6,2) := 0;
  v_backlog_cnt integer := 0;
  v_failed_cr numeric(6,2) := 0;
  v_yr1_pending integer := 0;
  v_cap numeric(6,2) := 16.0;
  v_equivs jsonb := '[]'::jsonb;
BEGIN
  IF auth.uid() IS NULL OR NOT (
    public.is_platform_staff() OR public.is_institution_member(p_institution_id)
  ) THEN
    RAISE EXCEPTION 'Unauthorized';
  END IF;

  SELECT
    se.id, se.student_id, s.registration_number AS usn,
    se.enrollment_status, se.student_category,
    COALESCE(ap.sequence_number, 1) AS current_sem,
    p.program_level,
    COALESCE(se.original_scheme_batch, ab.scheme_batch) AS original_scheme_batch,
    COALESCE(se.active_scheme_batch, ab.scheme_batch) AS active_scheme_batch,
    COALESCE(se.prior_scheme_credits_earned, 0) AS prior_scheme_credits_earned
  INTO v_enr
  FROM public.student_enrollments se
  JOIN public.students s ON s.id = se.student_id
  JOIN public.programs p ON p.id = se.program_id
  LEFT JOIN public.academic_periods ap ON ap.id = se.current_period_id
  LEFT JOIN public.academic_batches ab ON ab.id = se.academic_batch_id
  WHERE se.institution_id = p_institution_id
    AND se.student_id = p_student_id
    AND se.is_current = true
  LIMIT 1;

  IF NOT FOUND THEN
    RETURN NULL;
  END IF;

  -- Compute earned credits & distinct uncleared backlog credits (excluding 0-credit NCMC)
  WITH per_course AS (
    SELECT
      ecr.course_id,
      MAX(ecr.credits) AS credits,
      BOOL_OR(ecr.result_status IN ('PASS', 'EXEMPT')) AS is_cleared,
      BOOL_OR(ecr.result_status IN ('FAIL', 'ABSENT', 'MALPRACTICE')) AS has_fail,
      MIN(COALESCE(ap.sequence_number, 99)) AS earliest_sem
    FROM public.exam_course_results ecr
    LEFT JOIN public.exam_semester_results esr
      ON esr.exam_cycle_id = ecr.exam_cycle_id AND esr.student_id = ecr.student_id
    LEFT JOIN public.academic_periods ap ON ap.id = esr.academic_period_id
    WHERE ecr.institution_id = p_institution_id
      AND ecr.student_id = p_student_id
      AND ecr.is_published = true
    GROUP BY ecr.course_id
  )
  SELECT
    COALESCE(SUM(credits) FILTER (WHERE is_cleared), 0),
    COUNT(*) FILTER (WHERE NOT is_cleared AND has_fail AND credits > 0),
    COALESCE(SUM(credits) FILTER (WHERE NOT is_cleared AND has_fail AND credits > 0), 0),
    COUNT(*) FILTER (WHERE NOT is_cleared AND has_fail AND credits > 0 AND earliest_sem <= 2)
  INTO v_auto_earned, v_backlog_cnt, v_failed_cr, v_yr1_pending
  FROM per_course;

  -- Read configured cap from promotion_rules if available
  SELECT COALESCE(MAX(pr.max_failed_credits), 16.0)
  INTO v_cap
  FROM public.promotion_rules pr
  WHERE pr.institution_id = p_institution_id
    AND pr.is_active = true
    AND pr.max_failed_credits IS NOT NULL
    AND (pr.program_level = v_enr.program_level OR pr.program_level = 'ALL');

  SELECT COALESCE(jsonb_agg(
    jsonb_build_object(
      'id', sce.id,
      'rule_id', sce.rule_id,
      'academic_year', sce.academic_year,
      'target_semester', sce.target_semester,
      'rule_type', sce.rule_type,
      'prior_course_code', sce.prior_course_code,
      'prior_course_title', sce.prior_course_title,
      'excluded_course_id', sce.excluded_course_id,
      'excluded_course_code', exc.course_code,
      'excluded_course_title', exc.title,
      'substitute_course_id', sce.substitute_course_id,
      'substitute_course_code', sub.course_code,
      'substitute_course_title', sub.title,
      'substitute_credits', sub.default_credits,
      'bos_resolution_no', sce.bos_resolution_no,
      'status', sce.status,
      'remarks', sce.remarks
    ) ORDER BY sce.target_semester ASC, sce.created_at ASC
  ), '[]'::jsonb)
  INTO v_equivs
  FROM public.student_course_equivalences sce
  LEFT JOIN public.course_catalog exc ON exc.id = sce.excluded_course_id
  LEFT JOIN public.course_catalog sub ON sub.id = sce.substitute_course_id
  WHERE sce.institution_id = p_institution_id
    AND sce.student_id = p_student_id
    AND sce.status <> 'REVOKED';

  RETURN jsonb_build_object(
    'student_id', v_enr.student_id,
    'usn', v_enr.usn,
    'enrollment_status', v_enr.enrollment_status,
    'student_category', v_enr.student_category,
    'current_sem', v_enr.current_sem,
    'original_scheme_batch', v_enr.original_scheme_batch,
    'active_scheme_batch', v_enr.active_scheme_batch,
    'prior_scheme_credits_earned', v_enr.prior_scheme_credits_earned,
    'autonomous_credits_earned', v_auto_earned,
    'total_credits_earned', v_enr.prior_scheme_credits_earned + v_auto_earned,
    'active_backlog_count', v_backlog_cnt,
    'active_failed_credits', v_failed_cr,
    'year1_pending_backlogs', v_yr1_pending,
    'max_failed_credits_cap', v_cap,
    'equivalences', v_equivs
  );
END;
$$;

GRANT EXECUTE ON FUNCTION public.seed_vtu_progression_rules_atomic(uuid, integer) TO authenticated;
GRANT EXECUTE ON FUNCTION public.list_cross_scheme_readmission_candidates(uuid, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.readmit_student_across_scheme_atomic(uuid, uuid, uuid, uuid, text, text, integer, integer, numeric, numeric, text[], uuid[], text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.get_student_progression_and_equivalences(uuid, uuid) TO authenticated;

COMMIT;
