-- =============================================================================
-- Migration 0057: Sprint F — Day-1 Universal Institution Migration & Legacy Results
-- Enables Day-1 go-live via standardized CSV templates for:
--   1. Student Lifecycle (Senior / Lateral / Detained / Graduated) & Sections
--   2. Single-Sheet Historical Exam Cycles & Past Results (with SGPA & Backlog sync)
--   3. Current Term Faculty–Course–Section Allocations
--   4. Current Term Electives & ONLINE Course Registrations
--   5. Exam Rooms & Seating Capacities
--   6. Payee & NEFT Bank Directory
--   7. Student Annual Fee Opening Balances
--   + Live Day-1 Go-Live Readiness Scorecard RPC
-- =============================================================================

BEGIN;

-- Ensure student_enrollments.enrollment_status allows full lifecycle values if a check constraint exists
DO $$
DECLARE
  v_rec record;
  v_vals text;
BEGIN
  FOR v_rec IN
    SELECT conname
    FROM pg_constraint
    WHERE conrelid = 'public.student_enrollments'::regclass
      AND contype = 'c'
      AND pg_get_constraintdef(oid) ILIKE '%enrollment_status%'
  LOOP
    EXECUTE format('ALTER TABLE public.student_enrollments DROP CONSTRAINT %I', v_rec.conname);
  END LOOP;

  SELECT string_agg(quote_literal(val), ', ' ORDER BY val)
  INTO v_vals
  FROM (
    SELECT unnest(ARRAY[
      'ACTIVE', 'DETAINED', 'GRADUATED', 'COMPLETED', 'DROPPED',
      'WITHDRAWN', 'ALUMNI', 'TRANSFERRED', 'SUSPENDED', 'PROMOTED',
      'YEAR_BACK', 'DISCONTINUED', 'INACTIVE', 'PROVISIONAL', 'ON_HOLD',
      'NFT', 'NFTC', 'BACKLOG_ONLY', 'PASSED_OUT'
    ]) AS val
    UNION
    SELECT DISTINCT enrollment_status
    FROM public.student_enrollments
    WHERE enrollment_status IS NOT NULL
  ) s;

  EXECUTE format(
    'ALTER TABLE public.student_enrollments ADD CONSTRAINT student_enrollments_enrollment_status_check CHECK (enrollment_status IN (%s))',
    v_vals
  );
END;
$$;

-- Helper: authorization check for institution migration RPCs
CREATE OR REPLACE FUNCTION public._assert_day1_migration_auth(p_institution_id uuid)
RETURNS void
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF auth.uid() IS NULL OR NOT (
    public.is_platform_admin()
    OR public.is_institution_admin(p_institution_id)
    OR public.has_institution_role(p_institution_id, ARRAY['PRINCIPAL_DIRECTOR', 'VICE_PRINCIPAL', 'EXAM_CONTROLLER'])
  ) THEN
    RAISE EXCEPTION 'Unauthorized: Institution Admin, Principal, or COE privileges required for Day-1 migrations.';
  END IF;
END;
$$;

REVOKE ALL ON FUNCTION public._assert_day1_migration_auth(uuid) FROM PUBLIC, anon, authenticated;

-- =============================================================================
-- RPC 0: Day-1 Go-Live Readiness Scorecard
-- =============================================================================
CREATE OR REPLACE FUNCTION public.get_day1_readiness_snapshot(p_institution_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_programs integer := 0;
  v_courses integer := 0;
  v_staff integer := 0;
  v_stu_total integer := 0;
  v_stu_active integer := 0;
  v_stu_detained integer := 0;
  v_stu_grad integer := 0;
  v_stu_lateral integer := 0;
  v_stu_photos integer := 0;
  v_archived_cycles integer := 0;
  v_hist_results integer := 0;
  v_backlogs integer := 0;
  v_allocs integer := 0;
  v_cregs integer := 0;
  v_rooms integer := 0;
  v_payees integer := 0;
  v_fees integer := 0;
BEGIN
  IF auth.uid() IS NULL OR NOT (public.is_platform_staff() OR public.is_institution_member(p_institution_id)) THEN
    RAISE EXCEPTION 'Unauthorized to view readiness snapshot';
  END IF;

  SELECT COUNT(*) INTO v_programs FROM public.programs WHERE institution_id = p_institution_id AND deleted_at IS NULL AND is_active = true;
  SELECT COUNT(*) INTO v_courses FROM public.course_catalog WHERE institution_id = p_institution_id AND deleted_at IS NULL AND is_active = true;
  SELECT COUNT(*) INTO v_staff FROM public.staff_profiles WHERE institution_id = p_institution_id AND deleted_at IS NULL AND is_active = true;

  SELECT COUNT(*), COUNT(*) FILTER (WHERE photo_url IS NOT NULL)
  INTO v_stu_total, v_stu_photos
  FROM public.students WHERE institution_id = p_institution_id AND deleted_at IS NULL;

  SELECT
    COUNT(*) FILTER (WHERE upper(enrollment_status) = 'ACTIVE'),
    COUNT(*) FILTER (WHERE upper(enrollment_status) = 'DETAINED'),
    COUNT(*) FILTER (WHERE upper(enrollment_status) IN ('GRADUATED', 'COMPLETED', 'ALUMNI')),
    COUNT(*) FILTER (WHERE upper(student_category) = 'LATERAL')
  INTO v_stu_active, v_stu_detained, v_stu_grad, v_stu_lateral
  FROM public.student_enrollments
  WHERE institution_id = p_institution_id AND is_current = true;

  SELECT COUNT(*) INTO v_archived_cycles
  FROM public.exam_cycles
  WHERE institution_id = p_institution_id
    AND deleted_at IS NULL
    AND (status IN ('ARCHIVED', 'COMPLETED') OR COALESCE((metadata->>'imported_legacy')::boolean, false) = true);

  SELECT COUNT(*) INTO v_hist_results
  FROM public.exam_course_results
  WHERE institution_id = p_institution_id AND is_published = true;

  SELECT COUNT(DISTINCT f.student_id) INTO v_backlogs
  FROM public.exam_course_results f
  WHERE f.institution_id = p_institution_id
    AND f.is_published = true
    AND f.result_status IN ('FAIL', 'ABSENT', 'MALPRACTICE')
    AND NOT EXISTS (
      SELECT 1 FROM public.exam_course_results p
      WHERE p.institution_id = p_institution_id
        AND p.student_id = f.student_id
        AND p.course_id = f.course_id
        AND p.is_published = true
        AND p.result_status IN ('PASS', 'EXEMPT')
    );

  SELECT COUNT(*) INTO v_allocs FROM public.course_section_allocations WHERE institution_id = p_institution_id AND is_active = true;
  SELECT COUNT(*) INTO v_cregs FROM public.academic_course_registrations WHERE institution_id = p_institution_id AND status = 'ACTIVE';
  SELECT COUNT(*) INTO v_rooms FROM public.exam_rooms WHERE institution_id = p_institution_id AND deleted_at IS NULL AND is_active = true;

  IF to_regclass('public.exam_remuneration_payees') IS NOT NULL THEN
    SELECT COUNT(*) INTO v_payees FROM public.exam_remuneration_payees WHERE institution_id = p_institution_id AND bank_account_no IS NOT NULL;
  END IF;

  IF to_regclass('public.student_fee_allocations') IS NOT NULL THEN
    SELECT COUNT(*) INTO v_fees FROM public.student_fee_allocations WHERE institution_id = p_institution_id;
  END IF;

  RETURN jsonb_build_object(
    'programs_count', v_programs,
    'courses_count', v_courses,
    'active_staff_count', v_staff,
    'students_total', v_stu_total,
    'students_active', v_stu_active,
    'students_detained', v_stu_detained,
    'students_graduated', v_stu_grad,
    'students_lateral', v_stu_lateral,
    'students_with_photos', v_stu_photos,
    'archived_cycles_count', v_archived_cycles,
    'historical_course_results', v_hist_results,
    'students_with_backlogs', v_backlogs,
    'faculty_allocations_count', v_allocs,
    'current_course_regs_count', v_cregs,
    'exam_rooms_count', v_rooms,
    'payee_bank_count', v_payees,
    'fee_cards_count', v_fees
  );
END;
$$;

-- =============================================================================
-- RPC 1: Student Lifecycle, Current Semester & Section Sync
-- =============================================================================
CREATE OR REPLACE FUNCTION public.import_student_lifecycle_batch_atomic(
  p_institution_id uuid,
  p_import_mode text DEFAULT 'SAFE',
  p_rows jsonb DEFAULT '[]'::jsonb
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_row jsonb;
  v_rnum integer;
  v_usn text;
  v_ay text;
  v_prog_code text;
  v_sem integer;
  v_sec_name text;
  v_cat text;
  v_status text;
  v_quota text;
  v_remarks text;
  v_stu_id uuid;
  v_enr record;
  v_prog_id uuid;
  v_period_id uuid;
  v_sec_id uuid;
  v_imported integer := 0;
  v_updated integer := 0;
  v_skipped integer := 0;
  v_failed integer := 0;
  v_errors jsonb := '[]'::jsonb;
BEGIN
  PERFORM public._assert_day1_migration_auth(p_institution_id);

  FOR v_row IN SELECT * FROM jsonb_array_elements(COALESCE(p_rows, '[]'::jsonb)) LOOP
    v_rnum := COALESCE((v_row->>'_row_number')::integer, 0);
    v_usn := upper(trim(COALESCE(v_row->>'usn', '')));
    v_ay := COALESCE(NULLIF(trim(COALESCE(v_row->>'academic_year', '')), ''), '2026-27');
    v_prog_code := upper(trim(COALESCE(v_row->>'program_code', '')));
    v_sem := NULLIF(trim(COALESCE(v_row->>'semester_no', '')), '')::integer;
    v_sec_name := upper(trim(COALESCE(v_row->>'section_name', '')));
    v_cat := COALESCE(NULLIF(upper(trim(COALESCE(v_row->>'student_category', ''))), ''), 'REGULAR');
    v_status := COALESCE(NULLIF(upper(trim(COALESCE(v_row->>'enrollment_status', ''))), ''), 'ACTIVE');
    v_quota := NULLIF(upper(trim(COALESCE(v_row->>'admission_quota', ''))), '');
    v_remarks := NULLIF(trim(COALESCE(v_row->>'remarks', '')), '');

    SELECT id INTO v_stu_id
    FROM public.students
    WHERE institution_id = p_institution_id
      AND upper(trim(registration_number)) = v_usn
      AND deleted_at IS NULL
    LIMIT 1;

    IF v_stu_id IS NULL THEN
      v_failed := v_failed + 1;
      v_errors := v_errors || jsonb_build_object('row_number', v_rnum, 'reason', format('Student USN "%s" not found in master students table.', v_usn));
      CONTINUE;
    END IF;

    SELECT * INTO v_enr
    FROM public.student_enrollments
    WHERE institution_id = p_institution_id AND student_id = v_stu_id AND is_current = true
    ORDER BY created_at DESC LIMIT 1;

    v_prog_id := v_enr.program_id;
    IF v_prog_code <> '' THEN
      SELECT id INTO v_prog_id
      FROM public.programs
      WHERE institution_id = p_institution_id AND upper(trim(code)) = v_prog_code AND deleted_at IS NULL
      LIMIT 1;
      IF v_prog_id IS NULL THEN
        v_failed := v_failed + 1;
        v_errors := v_errors || jsonb_build_object('row_number', v_rnum, 'reason', format('Program code "%s" not found.', v_prog_code));
        CONTINUE;
      END IF;
    END IF;

    v_period_id := v_enr.current_period_id;
    IF v_sem IS NOT NULL THEN
      SELECT id INTO v_period_id
      FROM public.academic_periods
      WHERE institution_id = p_institution_id AND sequence_number = v_sem
      ORDER BY is_active DESC, created_at ASC LIMIT 1;
    END IF;

    v_sec_id := v_enr.academic_section_id;
    IF v_status IN ('DETAINED', 'DISCONTINUED', 'GRADUATED', 'COMPLETED', 'DROPPED', 'WITHDRAWN', 'ALUMNI', 'TRANSFERRED', 'INACTIVE', 'YEAR_BACK', 'NFT', 'NFTC', 'BACKLOG_ONLY', 'PASSED_OUT') THEN
      v_sec_id := NULL;
    ELSIF v_sec_name <> '' AND v_prog_id IS NOT NULL AND v_period_id IS NOT NULL THEN
      SELECT id INTO v_sec_id
      FROM public.academic_sections
      WHERE institution_id = p_institution_id
        AND academic_year = v_ay
        AND program_id = v_prog_id
        AND academic_period_id = v_period_id
        AND upper(trim(section_name)) = v_sec_name
      LIMIT 1;

      IF v_sec_id IS NULL THEN
        INSERT INTO public.academic_sections (
          institution_id, program_id, academic_period_id, academic_year, section_name, is_active, created_by, updated_by
        ) VALUES (
          p_institution_id, v_prog_id, v_period_id, v_ay, v_sec_name, true, auth.uid(), auth.uid()
        )
        RETURNING id INTO v_sec_id;
      END IF;
    END IF;

    IF v_enr.id IS NULL THEN
      IF v_prog_id IS NULL THEN
        v_failed := v_failed + 1;
        v_errors := v_errors || jsonb_build_object('row_number', v_rnum, 'reason', 'Student has no enrollment yet; provide program_code.');
        CONTINUE;
      END IF;
      INSERT INTO public.student_enrollments (
        institution_id, student_id, program_id, current_period_id, academic_section_id,
        student_category, enrollment_status, admission_quota, is_current,
        completed_at, remarks, created_by, updated_by
      ) VALUES (
        p_institution_id, v_stu_id, v_prog_id, v_period_id, v_sec_id,
        v_cat, v_status, v_quota, true,
        CASE WHEN v_status IN ('GRADUATED', 'COMPLETED', 'ALUMNI') THEN current_date ELSE NULL END,
        v_remarks, auth.uid(), auth.uid()
      );
      v_imported := v_imported + 1;
    ELSE
      UPDATE public.student_enrollments
      SET
        program_id = COALESCE(v_prog_id, program_id),
        current_period_id = COALESCE(v_period_id, current_period_id),
        academic_section_id = v_sec_id,
        student_category = COALESCE(NULLIF(v_cat, ''), student_category),
        enrollment_status = v_status,
        admission_quota = COALESCE(v_quota, admission_quota),
        completed_at = CASE WHEN v_status IN ('GRADUATED', 'COMPLETED', 'ALUMNI') THEN COALESCE(completed_at, current_date) ELSE completed_at END,
        remarks = COALESCE(v_remarks, remarks),
        updated_by = auth.uid(),
        updated_at = timezone('utc'::text, now())
      WHERE id = v_enr.id;
      v_updated := v_updated + 1;
    END IF;
  END LOOP;

  RETURN jsonb_build_object(
    'imported', v_imported, 'updated', v_updated, 'skipped', v_skipped, 'failed', v_failed, 'errors', v_errors
  );
END;
$$;

-- =============================================================================
-- RPC 2: Single-Sheet Historical Exam Cycles & Past Results Sync (SGPA + Backlogs)
-- =============================================================================
CREATE OR REPLACE FUNCTION public.import_historical_results_batch_atomic(
  p_institution_id uuid,
  p_import_mode text DEFAULT 'SAFE',
  p_rows jsonb DEFAULT '[]'::jsonb
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_row jsonb;
  v_rnum integer;
  v_usn text;
  v_cycle_code text;
  v_ay text;
  v_cycle_type text;
  v_sem integer;
  v_course_code text;
  v_course_name text;
  v_credits numeric(4,2);
  v_cie numeric(6,2);
  v_see numeric(6,2);
  v_total numeric(6,2);
  v_grade text;
  v_gp numeric(4,2);
  v_status text;
  v_is_online boolean;
  v_stu_id uuid;
  v_enr record;
  v_cyc record;
  v_cyc_id uuid;
  v_course_id uuid;
  v_period_id uuid;
  v_reg_id uuid;
  v_rc_id uuid;
  v_res_id uuid;
  v_imported integer := 0;
  v_updated integer := 0;
  v_skipped integer := 0;
  v_failed integer := 0;
  v_errors jsonb := '[]'::jsonb;
  v_touched_pairs text[] := ARRAY[]::text[];
  v_touched_students uuid[] := ARRAY[]::uuid[];
  v_pair text;
  v_p_cyc uuid;
  v_p_stu uuid;
  v_rollup record;
  v_sum_credits numeric(6,2);
BEGIN
  PERFORM public._assert_day1_migration_auth(p_institution_id);

  FOR v_row IN SELECT * FROM jsonb_array_elements(COALESCE(p_rows, '[]'::jsonb)) LOOP
    v_rnum := COALESCE((v_row->>'_row_number')::integer, 0);
    v_usn := upper(trim(COALESCE(v_row->>'usn', '')));
    v_cycle_code := upper(trim(COALESCE(v_row->>'cycle_code', '')));
    v_ay := trim(COALESCE(v_row->>'academic_year', ''));
    v_cycle_type := COALESCE(NULLIF(upper(trim(COALESCE(v_row->>'cycle_type', ''))), ''), 'REGULAR');
    v_sem := NULLIF(trim(COALESCE(v_row->>'semester_no', '')), '')::integer;
    v_course_code := upper(regexp_replace(trim(COALESCE(v_row->>'course_code', '')), '\s+', '', 'g'));
    v_course_name := COALESCE(NULLIF(trim(COALESCE(v_row->>'course_name', '')), ''), v_course_code);
    v_credits := GREATEST(0, COALESCE((v_row->>'credits')::numeric, 3.0));
    v_cie := NULLIF(trim(COALESCE(v_row->>'cie_marks', '')), '')::numeric;
    v_see := NULLIF(trim(COALESCE(v_row->>'see_marks', '')), '')::numeric;
    v_total := NULLIF(trim(COALESCE(v_row->>'total_marks', '')), '')::numeric;
    v_grade := upper(trim(COALESCE(v_row->>'grade_code', '')));
    v_gp := COALESCE((v_row->>'grade_point')::numeric, 0);
    v_status := upper(trim(COALESCE(v_row->>'result_status', 'PASS')));
    v_is_online := COALESCE((v_row->>'is_online_exempt')::boolean, false);

    SELECT id INTO v_stu_id
    FROM public.students
    WHERE institution_id = p_institution_id
      AND upper(trim(registration_number)) = v_usn
      AND deleted_at IS NULL
    LIMIT 1;

    IF v_stu_id IS NULL THEN
      v_failed := v_failed + 1;
      v_errors := v_errors || jsonb_build_object('row_number', v_rnum, 'reason', format('Student USN "%s" not found. Import Students first.', v_usn));
      CONTINUE;
    END IF;

    SELECT id, program_id INTO v_enr
    FROM public.student_enrollments
    WHERE institution_id = p_institution_id AND student_id = v_stu_id
    ORDER BY is_current DESC, created_at DESC LIMIT 1;

    IF v_enr.program_id IS NULL THEN
      v_failed := v_failed + 1;
      v_errors := v_errors || jsonb_build_object('row_number', v_rnum, 'reason', format('Student "%s" has no program enrollment.', v_usn));
      CONTINUE;
    END IF;

    -- Resolve or auto-create ARCHIVED historical exam cycle (never overwrite locked live cycles)
    SELECT id, status, metadata INTO v_cyc
    FROM public.exam_cycles
    WHERE institution_id = p_institution_id
      AND upper(trim(code)) = v_cycle_code
      AND deleted_at IS NULL
    LIMIT 1;

    IF v_cyc.id IS NULL THEN
      INSERT INTO public.exam_cycles (
        institution_id, code, name, academic_year, cycle_type, status, is_default_active, metadata, created_by, updated_by
      ) VALUES (
        p_institution_id, v_cycle_code, v_cycle_code || ' (Historical Import)', v_ay, v_cycle_type,
        'ARCHIVED', false, jsonb_build_object('imported_legacy', true), auth.uid(), auth.uid()
      )
      RETURNING id INTO v_cyc_id;
    ELSE
      IF COALESCE((v_cyc.metadata->>'imported_legacy')::boolean, false) = false
         AND v_cyc.status IN ('LOCKED', 'COMPLETED', 'ARCHIVED') THEN
        v_failed := v_failed + 1;
        v_errors := v_errors || jsonb_build_object('row_number', v_rnum, 'reason', format('Cycle "%s" is a locked live exam ledger and cannot be modified via legacy import.', v_cycle_code));
        CONTINUE;
      END IF;
      v_cyc_id := v_cyc.id;
    END IF;

    -- Resolve or auto-stub legacy scheme course in course_catalog
    SELECT id INTO v_course_id
    FROM public.course_catalog
    WHERE institution_id = p_institution_id
      AND upper(regexp_replace(trim(course_code), '\s+', '', 'g')) = v_course_code
      AND deleted_at IS NULL
    LIMIT 1;

    IF v_course_id IS NULL THEN
      INSERT INTO public.course_catalog (
        institution_id, course_code, title, default_credits, is_active, created_by, updated_by
      ) VALUES (
        p_institution_id, v_course_code, v_course_name, v_credits, true, auth.uid(), auth.uid()
      )
      RETURNING id INTO v_course_id;
    END IF;

    SELECT id INTO v_period_id
    FROM public.academic_periods
    WHERE institution_id = p_institution_id AND sequence_number = v_sem
    ORDER BY is_active DESC, created_at ASC LIMIT 1;

    -- Ensure exam_registrations row exists for (cycle, student)
    SELECT id INTO v_reg_id
    FROM public.exam_registrations
    WHERE institution_id = p_institution_id AND exam_cycle_id = v_cyc_id AND student_id = v_stu_id
    LIMIT 1;

    IF v_reg_id IS NULL THEN
      INSERT INTO public.exam_registrations (
        institution_id, exam_cycle_id, student_id, enrollment_id, program_id, academic_period_id,
        registration_type, status, payment_status, remarks, created_by, updated_by
      ) VALUES (
        p_institution_id, v_cyc_id, v_stu_id, v_enr.id, v_enr.program_id, v_period_id,
        v_cycle_type, 'APPROVED', 'PAID', 'Historical migration import', auth.uid(), auth.uid()
      )
      RETURNING id INTO v_reg_id;
    END IF;

    -- Ensure exam_registration_courses row exists
    INSERT INTO public.exam_registration_courses (
      institution_id, exam_cycle_id, registration_id, student_id, course_id, academic_period_id,
      registration_category, is_online_exempt, eligibility_status, created_by, updated_by
    ) VALUES (
      p_institution_id, v_cyc_id, v_reg_id, v_stu_id, v_course_id, v_period_id,
      CASE WHEN v_cycle_type IN ('ARREAR', 'SUPPLEMENTARY') THEN 'ARREAR'
           WHEN v_cycle_type IN ('SUMMER', 'ODE') THEN v_cycle_type
           ELSE 'REGULAR' END,
      v_is_online, 'ELIGIBLE', auth.uid(), auth.uid()
    )
    ON CONFLICT (registration_id, course_id) DO NOTHING;

    SELECT id INTO v_rc_id
    FROM public.exam_registration_courses
    WHERE registration_id = v_reg_id AND course_id = v_course_id
    LIMIT 1;

    -- Upsert exam_course_results respecting SAFE vs OVERWRITE
    SELECT id INTO v_res_id
    FROM public.exam_course_results
    WHERE institution_id = p_institution_id AND exam_cycle_id = v_cyc_id
      AND student_id = v_stu_id AND course_id = v_course_id
    LIMIT 1;

    IF v_res_id IS NOT NULL THEN
      IF upper(COALESCE(p_import_mode, 'SAFE')) = 'SAFE' THEN
        v_skipped := v_skipped + 1;
        CONTINUE;
      END IF;
      UPDATE public.exam_course_results
      SET
        effective_course_code = v_course_code,
        credits = v_credits,
        is_online_exempt = v_is_online,
        cie_marks = v_cie,
        see_marks = v_see,
        total_marks = v_total,
        percentage = CASE WHEN v_total IS NOT NULL THEN LEAST(100, v_total) ELSE percentage END,
        grade_code = NULLIF(v_grade, ''),
        grade_point = v_gp,
        result_status = v_status,
        is_published = true,
        published_at = COALESCE(published_at, timezone('utc'::text, now())),
        updated_by = auth.uid(),
        updated_at = timezone('utc'::text, now())
      WHERE id = v_res_id;
      v_updated := v_updated + 1;
    ELSE
      INSERT INTO public.exam_course_results (
        institution_id, exam_cycle_id, registration_id, registration_course_id,
        student_id, course_id, program_id, effective_course_code, credits, is_online_exempt,
        cie_marks, see_marks, total_marks, percentage, grade_code, grade_point,
        result_status, is_published, published_at, remarks, created_by, updated_by
      ) VALUES (
        p_institution_id, v_cyc_id, v_reg_id, v_rc_id,
        v_stu_id, v_course_id, v_enr.program_id, v_course_code, v_credits, v_is_online,
        v_cie, v_see, v_total, CASE WHEN v_total IS NOT NULL THEN LEAST(100, v_total) ELSE NULL END,
        NULLIF(v_grade, ''), v_gp, v_status, true, timezone('utc'::text, now()),
        'Historical migration import', auth.uid(), auth.uid()
      );
      v_imported := v_imported + 1;
    END IF;

    v_touched_pairs := array_append(v_touched_pairs, v_cyc_id::text || '|' || v_stu_id::text);
    v_touched_students := array_append(v_touched_students, v_stu_id);
  END LOOP;

  -- Roll up exam_semester_results (SGPA & Pass/Fail) for every touched (cycle, student)
  FOR v_pair IN SELECT DISTINCT unnest(v_touched_pairs) LOOP
    v_p_cyc := split_part(v_pair, '|', 1)::uuid;
    v_p_stu := split_part(v_pair, '|', 2)::uuid;

    SELECT
      MAX(registration_id::text)::uuid AS reg_id,
      MAX(program_id::text)::uuid AS prog_id,
      COUNT(*) AS tot_c,
      COUNT(*) FILTER (WHERE result_status IN ('PASS', 'EXEMPT')) AS pass_c,
      COUNT(*) FILTER (WHERE result_status IN ('FAIL', 'ABSENT', 'MALPRACTICE')) AS fail_c,
      COALESCE(SUM(credits), 0) AS cred_reg,
      COALESCE(SUM(CASE WHEN result_status IN ('PASS', 'EXEMPT') THEN credits ELSE 0 END), 0) AS cred_earn,
      COALESCE(SUM(CASE WHEN credits > 0 THEN credits * COALESCE(grade_point, 0) ELSE 0 END), 0) AS tot_gp,
      COALESCE(SUM(CASE WHEN credits > 0 THEN credits ELSE 0 END), 0) AS gp_denom
    INTO v_rollup
    FROM public.exam_course_results
    WHERE institution_id = p_institution_id AND exam_cycle_id = v_p_cyc AND student_id = v_p_stu;

    IF v_rollup.reg_id IS NOT NULL THEN
      SELECT academic_period_id INTO v_period_id FROM public.exam_registrations WHERE id = v_rollup.reg_id;
      INSERT INTO public.exam_semester_results (
        institution_id, exam_cycle_id, registration_id, student_id, program_id, academic_period_id,
        total_courses, passed_courses, failed_courses, credits_registered, credits_earned,
        total_grade_points, sgpa, overall_status, is_published, published_at, created_by, updated_by
      ) VALUES (
        p_institution_id, v_p_cyc, v_rollup.reg_id, v_p_stu, v_rollup.prog_id, v_period_id,
        v_rollup.tot_c, v_rollup.pass_c, v_rollup.fail_c, v_rollup.cred_reg, v_rollup.cred_earn,
        round(v_rollup.tot_gp::numeric, 2),
        CASE WHEN v_rollup.gp_denom > 0 THEN round((v_rollup.tot_gp / v_rollup.gp_denom)::numeric, 2) ELSE 0 END,
        CASE WHEN v_rollup.fail_c > 0 THEN 'FAIL' ELSE 'PASS' END,
        true, timezone('utc'::text, now()), auth.uid(), auth.uid()
      )
      ON CONFLICT (exam_cycle_id, student_id) DO UPDATE SET
        total_courses = EXCLUDED.total_courses,
        passed_courses = EXCLUDED.passed_courses,
        failed_courses = EXCLUDED.failed_courses,
        credits_registered = EXCLUDED.credits_registered,
        credits_earned = EXCLUDED.credits_earned,
        total_grade_points = EXCLUDED.total_grade_points,
        sgpa = EXCLUDED.sgpa,
        overall_status = EXCLUDED.overall_status,
        is_published = true,
        updated_by = auth.uid(),
        updated_at = timezone('utc'::text, now());
    END IF;
  END LOOP;

  -- Sync distinct passed credits onto student_enrollments.total_credits_earned
  FOR v_p_stu IN SELECT DISTINCT unnest(v_touched_students) LOOP
    SELECT COALESCE(SUM(max_cr), 0) INTO v_sum_credits
    FROM (
      SELECT course_id, MAX(credits) AS max_cr
      FROM public.exam_course_results
      WHERE institution_id = p_institution_id
        AND student_id = v_p_stu
        AND is_published = true
        AND result_status IN ('PASS', 'EXEMPT')
      GROUP BY course_id
    ) sub;

    UPDATE public.student_enrollments
    SET total_credits_earned = v_sum_credits, updated_by = auth.uid(), updated_at = timezone('utc'::text, now())
    WHERE institution_id = p_institution_id AND student_id = v_p_stu AND is_current = true;
  END LOOP;

  RETURN jsonb_build_object(
    'imported', v_imported, 'updated', v_updated, 'skipped', v_skipped, 'failed', v_failed, 'errors', v_errors
  );
END;
$$;

-- =============================================================================
-- RPC 3: Current Term Faculty–Course–Section Allocations
-- =============================================================================
CREATE OR REPLACE FUNCTION public.import_faculty_allocations_batch_atomic(
  p_institution_id uuid,
  p_import_mode text DEFAULT 'SAFE',
  p_rows jsonb DEFAULT '[]'::jsonb
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_row jsonb;
  v_rnum integer;
  v_ay text;
  v_term text;
  v_prog_code text;
  v_sem integer;
  v_sec text;
  v_ccode text;
  v_emp text;
  v_prog_id uuid;
  v_course_id uuid;
  v_staff_id uuid;
  v_period_id uuid;
  v_existing_id uuid;
  v_imported integer := 0;
  v_updated integer := 0;
  v_skipped integer := 0;
  v_failed integer := 0;
  v_errors jsonb := '[]'::jsonb;
BEGIN
  PERFORM public._assert_day1_migration_auth(p_institution_id);

  FOR v_row IN SELECT * FROM jsonb_array_elements(COALESCE(p_rows, '[]'::jsonb)) LOOP
    v_rnum := COALESCE((v_row->>'_row_number')::integer, 0);
    v_ay := trim(COALESCE(v_row->>'academic_year', ''));
    v_term := upper(trim(COALESCE(v_row->>'term', 'ODD')));
    v_prog_code := upper(trim(COALESCE(v_row->>'program_code', '')));
    v_sem := (v_row->>'semester_no')::integer;
    v_sec := upper(trim(COALESCE(v_row->>'section_name', 'A')));
    v_ccode := upper(regexp_replace(trim(COALESCE(v_row->>'course_code', '')), '\s+', '', 'g'));
    v_emp := upper(trim(COALESCE(v_row->>'faculty_employee_code', '')));

    SELECT id INTO v_prog_id FROM public.programs WHERE institution_id = p_institution_id AND upper(trim(code)) = v_prog_code AND deleted_at IS NULL LIMIT 1;
    IF v_prog_id IS NULL THEN
      v_failed := v_failed + 1;
      v_errors := v_errors || jsonb_build_object('row_number', v_rnum, 'reason', format('Program "%s" not found.', v_prog_code));
      CONTINUE;
    END IF;

    SELECT id INTO v_course_id FROM public.course_catalog WHERE institution_id = p_institution_id AND upper(regexp_replace(trim(course_code), '\s+', '', 'g')) = v_ccode AND deleted_at IS NULL LIMIT 1;
    IF v_course_id IS NULL THEN
      v_failed := v_failed + 1;
      v_errors := v_errors || jsonb_build_object('row_number', v_rnum, 'reason', format('Course "%s" not found in course_catalog.', v_ccode));
      CONTINUE;
    END IF;

    SELECT id INTO v_staff_id FROM public.staff_profiles WHERE institution_id = p_institution_id AND upper(trim(employee_code)) = v_emp AND deleted_at IS NULL LIMIT 1;
    IF v_staff_id IS NULL THEN
      v_failed := v_failed + 1;
      v_errors := v_errors || jsonb_build_object('row_number', v_rnum, 'reason', format('Faculty employee_code "%s" not found.', v_emp));
      CONTINUE;
    END IF;

    SELECT id INTO v_period_id FROM public.academic_periods WHERE institution_id = p_institution_id AND sequence_number = v_sem ORDER BY is_active DESC LIMIT 1;

    -- Auto-ensure academic_sections exists
    IF v_period_id IS NOT NULL AND NOT EXISTS (
      SELECT 1 FROM public.academic_sections
      WHERE institution_id = p_institution_id AND academic_year = v_ay AND program_id = v_prog_id
        AND academic_period_id = v_period_id AND upper(trim(section_name)) = v_sec
    ) THEN
      INSERT INTO public.academic_sections (
        institution_id, program_id, academic_period_id, academic_year, section_name, is_active, created_by, updated_by
      ) VALUES (
        p_institution_id, v_prog_id, v_period_id, v_ay, v_sec, true, auth.uid(), auth.uid()
      );
    END IF;

    SELECT id INTO v_existing_id
    FROM public.course_section_allocations
    WHERE institution_id = p_institution_id AND academic_year = v_ay AND term = v_term
      AND program_id = v_prog_id AND semester_number = v_sem
      AND upper(trim(section_name)) = v_sec AND course_id = v_course_id
    LIMIT 1;

    IF v_existing_id IS NOT NULL THEN
      IF upper(COALESCE(p_import_mode, 'SAFE')) = 'SAFE' THEN
        v_skipped := v_skipped + 1;
      ELSE
        UPDATE public.course_section_allocations
        SET staff_profile_id = v_staff_id, faculty_code = v_emp, academic_period_id = v_period_id,
            is_active = true, updated_by = auth.uid(), updated_at = timezone('utc'::text, now())
        WHERE id = v_existing_id;
        v_updated := v_updated + 1;
      END IF;
    ELSE
      INSERT INTO public.course_section_allocations (
        institution_id, academic_year, term, program_id, academic_period_id, semester_number,
        section_name, course_id, course_code, staff_profile_id, faculty_code, is_active, created_by, updated_by
      ) VALUES (
        p_institution_id, v_ay, v_term, v_prog_id, v_period_id, v_sem,
        v_sec, v_course_id, v_ccode, v_staff_id, v_emp, true, auth.uid(), auth.uid()
      );
      v_imported := v_imported + 1;
    END IF;
  END LOOP;

  RETURN jsonb_build_object(
    'imported', v_imported, 'updated', v_updated, 'skipped', v_skipped, 'failed', v_failed, 'errors', v_errors
  );
END;
$$;

-- =============================================================================
-- RPC 4: Current Term Student Electives & Course Registrations
-- =============================================================================
CREATE OR REPLACE FUNCTION public.import_course_registrations_batch_atomic(
  p_institution_id uuid,
  p_import_mode text DEFAULT 'SAFE',
  p_rows jsonb DEFAULT '[]'::jsonb
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_row jsonb;
  v_rnum integer;
  v_usn text;
  v_ay text;
  v_term text;
  v_sem integer;
  v_ccode text;
  v_ctype text;
  v_cred numeric(4,2);
  v_stu_id uuid;
  v_prog_id uuid;
  v_course record;
  v_period_id uuid;
  v_existing_id uuid;
  v_imported integer := 0;
  v_updated integer := 0;
  v_skipped integer := 0;
  v_failed integer := 0;
  v_errors jsonb := '[]'::jsonb;
BEGIN
  PERFORM public._assert_day1_migration_auth(p_institution_id);

  FOR v_row IN SELECT * FROM jsonb_array_elements(COALESCE(p_rows, '[]'::jsonb)) LOOP
    v_rnum := COALESCE((v_row->>'_row_number')::integer, 0);
    v_usn := upper(trim(COALESCE(v_row->>'usn', '')));
    v_ay := trim(COALESCE(v_row->>'academic_year', ''));
    v_term := upper(trim(COALESCE(v_row->>'term', 'ODD')));
    v_sem := (v_row->>'semester_no')::integer;
    v_ccode := upper(regexp_replace(trim(COALESCE(v_row->>'course_code', '')), '\s+', '', 'g'));
    v_ctype := COALESCE(NULLIF(upper(trim(COALESCE(v_row->>'course_type', ''))), ''), 'CORE');
    v_cred := NULLIF(trim(COALESCE(v_row->>'credits', '')), '')::numeric;

    SELECT id INTO v_stu_id FROM public.students WHERE institution_id = p_institution_id AND upper(trim(registration_number)) = v_usn AND deleted_at IS NULL LIMIT 1;
    IF v_stu_id IS NULL THEN
      v_failed := v_failed + 1;
      v_errors := v_errors || jsonb_build_object('row_number', v_rnum, 'reason', format('Student USN "%s" not found.', v_usn));
      CONTINUE;
    END IF;

    SELECT program_id INTO v_prog_id FROM public.student_enrollments WHERE institution_id = p_institution_id AND student_id = v_stu_id ORDER BY is_current DESC, created_at DESC LIMIT 1;
    IF v_prog_id IS NULL THEN
      v_failed := v_failed + 1;
      v_errors := v_errors || jsonb_build_object('row_number', v_rnum, 'reason', format('Student "%s" has no program enrollment.', v_usn));
      CONTINUE;
    END IF;

    SELECT id, default_credits INTO v_course FROM public.course_catalog WHERE institution_id = p_institution_id AND upper(regexp_replace(trim(course_code), '\s+', '', 'g')) = v_ccode AND deleted_at IS NULL LIMIT 1;
    IF v_course.id IS NULL THEN
      v_failed := v_failed + 1;
      v_errors := v_errors || jsonb_build_object('row_number', v_rnum, 'reason', format('Course "%s" not found.', v_ccode));
      CONTINUE;
    END IF;

    SELECT id INTO v_period_id FROM public.academic_periods WHERE institution_id = p_institution_id AND sequence_number = v_sem ORDER BY is_active DESC LIMIT 1;

    SELECT id INTO v_existing_id
    FROM public.academic_course_registrations
    WHERE institution_id = p_institution_id AND academic_year = v_ay AND term = v_term
      AND student_id = v_stu_id AND course_id = v_course.id
    LIMIT 1;

    IF v_existing_id IS NOT NULL THEN
      IF upper(COALESCE(p_import_mode, 'SAFE')) = 'SAFE' THEN
        v_skipped := v_skipped + 1;
      ELSE
        UPDATE public.academic_course_registrations
        SET course_type = v_ctype, credits = COALESCE(v_cred, v_course.default_credits),
            semester_number = v_sem, academic_period_id = v_period_id, status = 'ACTIVE',
            updated_by = auth.uid(), updated_at = timezone('utc'::text, now())
        WHERE id = v_existing_id;
        v_updated := v_updated + 1;
      END IF;
    ELSE
      INSERT INTO public.academic_course_registrations (
        institution_id, academic_year, term, student_id, program_id, academic_period_id,
        semester_number, course_id, course_code, course_type, credits, registration_source, status,
        created_by, updated_by
      ) VALUES (
        p_institution_id, v_ay, v_term, v_stu_id, v_prog_id, v_period_id,
        v_sem, v_course.id, v_ccode, v_ctype, COALESCE(v_cred, v_course.default_credits),
        'CSV_ELECTIVE', 'ACTIVE', auth.uid(), auth.uid()
      );
      v_imported := v_imported + 1;
    END IF;
  END LOOP;

  RETURN jsonb_build_object(
    'imported', v_imported, 'updated', v_updated, 'skipped', v_skipped, 'failed', v_failed, 'errors', v_errors
  );
END;
$$;

-- =============================================================================
-- RPC 5: Exam Rooms & Seating Capacities
-- =============================================================================
CREATE OR REPLACE FUNCTION public.import_exam_rooms_batch_atomic(
  p_institution_id uuid,
  p_import_mode text DEFAULT 'SAFE',
  p_rows jsonb DEFAULT '[]'::jsonb
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_row jsonb;
  v_room_no text;
  v_existing_id uuid;
  v_imported integer := 0;
  v_updated integer := 0;
  v_skipped integer := 0;
BEGIN
  PERFORM public._assert_day1_migration_auth(p_institution_id);

  FOR v_row IN SELECT * FROM jsonb_array_elements(COALESCE(p_rows, '[]'::jsonb)) LOOP
    v_room_no := trim(COALESCE(v_row->>'room_number', ''));
    IF v_room_no = '' THEN CONTINUE; END IF;

    SELECT id INTO v_existing_id
    FROM public.exam_rooms
    WHERE institution_id = p_institution_id AND upper(trim(room_number)) = upper(v_room_no) AND deleted_at IS NULL
    LIMIT 1;

    IF v_existing_id IS NOT NULL THEN
      IF upper(COALESCE(p_import_mode, 'SAFE')) = 'SAFE' THEN
        v_skipped := v_skipped + 1;
      ELSE
        UPDATE public.exam_rooms
        SET room_name = COALESCE(NULLIF(trim(COALESCE(v_row->>'room_name', '')), ''), room_name),
            block_name = COALESCE(NULLIF(trim(COALESCE(v_row->>'block_name', '')), ''), block_name),
            floor_label = COALESCE(NULLIF(trim(COALESCE(v_row->>'floor_label', '')), ''), floor_label),
            capacity = GREATEST(1, COALESCE((v_row->>'capacity')::integer, capacity)),
            rows_count = GREATEST(1, COALESCE((v_row->>'rows_count')::integer, rows_count)),
            columns_count = GREATEST(1, COALESCE((v_row->>'columns_count')::integer, columns_count)),
            remarks = COALESCE(NULLIF(trim(COALESCE(v_row->>'remarks', '')), ''), remarks),
            is_active = true, updated_by = auth.uid(), updated_at = timezone('utc'::text, now())
        WHERE id = v_existing_id;
        v_updated := v_updated + 1;
      END IF;
    ELSE
      INSERT INTO public.exam_rooms (
        institution_id, room_number, room_name, block_name, floor_label,
        capacity, rows_count, columns_count, remarks, is_active, created_by, updated_by
      ) VALUES (
        p_institution_id, v_room_no,
        COALESCE(NULLIF(trim(COALESCE(v_row->>'room_name', '')), ''), v_room_no),
        NULLIF(trim(COALESCE(v_row->>'block_name', '')), ''),
        NULLIF(trim(COALESCE(v_row->>'floor_label', '')), ''),
        GREATEST(1, COALESCE((v_row->>'capacity')::integer, 30)),
        GREATEST(1, COALESCE((v_row->>'rows_count')::integer, 6)),
        GREATEST(1, COALESCE((v_row->>'columns_count')::integer, 5)),
        NULLIF(trim(COALESCE(v_row->>'remarks', '')), ''),
        true, auth.uid(), auth.uid()
      );
      v_imported := v_imported + 1;
    END IF;
  END LOOP;

  RETURN jsonb_build_object(
    'imported', v_imported, 'updated', v_updated, 'skipped', v_skipped, 'failed', 0, 'errors', '[]'::jsonb
  );
END;
$$;

-- =============================================================================
-- RPC 6: Payee & NEFT Bank Directory
-- =============================================================================
CREATE OR REPLACE FUNCTION public.import_remuneration_payees_batch_atomic(
  p_institution_id uuid,
  p_import_mode text DEFAULT 'SAFE',
  p_rows jsonb DEFAULT '[]'::jsonb
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_row jsonb;
  v_group text;
  v_emp text;
  v_name text;
  v_phone text;
  v_staff_id uuid;
  v_key text;
  v_existing_id uuid;
  v_imported integer := 0;
  v_updated integer := 0;
  v_skipped integer := 0;
BEGIN
  PERFORM public._assert_day1_migration_auth(p_institution_id);

  FOR v_row IN SELECT * FROM jsonb_array_elements(COALESCE(p_rows, '[]'::jsonb)) LOOP
    v_group := COALESCE(NULLIF(upper(trim(COALESCE(v_row->>'payee_group', ''))), ''), 'EXTERNAL');
    v_emp := NULLIF(upper(trim(COALESCE(v_row->>'employee_code', ''))), '');
    v_name := trim(COALESCE(v_row->>'full_name', ''));
    v_phone := NULLIF(trim(COALESCE(v_row->>'phone', '')), '');
    IF v_name = '' THEN CONTINUE; END IF;

    v_staff_id := NULL;
    IF v_emp IS NOT NULL THEN
      SELECT id INTO v_staff_id FROM public.staff_profiles
      WHERE institution_id = p_institution_id AND upper(trim(employee_code)) = v_emp AND deleted_at IS NULL LIMIT 1;
    END IF;

    v_key := CASE
      WHEN v_staff_id IS NOT NULL THEN 'STAFF:' || v_staff_id::text
      WHEN v_group = 'EXTERNAL' THEN 'EXT:' || upper(v_name) || ':' || regexp_replace(COALESCE(v_phone, ''), '[^0-9]', '', 'g')
      ELSE 'INT_OTHER:' || upper(v_name) || ':' || regexp_replace(COALESCE(v_phone, ''), '[^0-9]', '', 'g')
    END;

    SELECT id INTO v_existing_id FROM public.exam_remuneration_payees
    WHERE institution_id = p_institution_id AND payee_key = v_key LIMIT 1;

    IF v_existing_id IS NOT NULL THEN
      IF upper(COALESCE(p_import_mode, 'SAFE')) = 'SAFE' THEN
        v_skipped := v_skipped + 1;
      ELSE
        UPDATE public.exam_remuneration_payees
        SET payee_group = v_group,
            designation = COALESCE(NULLIF(trim(COALESCE(v_row->>'designation', '')), ''), designation),
            department_or_college = COALESCE(NULLIF(trim(COALESCE(v_row->>'department_or_college', '')), ''), department_or_college),
            phone = COALESCE(v_phone, phone),
            email = COALESCE(NULLIF(trim(COALESCE(v_row->>'email', '')), ''), email),
            bank_name = COALESCE(NULLIF(trim(COALESCE(v_row->>'bank_name', '')), ''), bank_name),
            bank_account_no = COALESCE(NULLIF(trim(COALESCE(v_row->>'bank_account_no', '')), ''), bank_account_no),
            bank_ifsc = COALESCE(NULLIF(upper(trim(COALESCE(v_row->>'bank_ifsc', ''))), ''), bank_ifsc),
            pan_number = COALESCE(NULLIF(upper(trim(COALESCE(v_row->>'pan_number', ''))), ''), pan_number),
            updated_by = auth.uid(), updated_at = timezone('utc'::text, now())
        WHERE id = v_existing_id;
        v_updated := v_updated + 1;
      END IF;
    ELSE
      INSERT INTO public.exam_remuneration_payees (
        institution_id, payee_group, staff_profile_id, payee_key, payee_code, full_name,
        designation, department_or_college, phone, email,
        bank_name, bank_account_no, bank_ifsc, pan_number, is_active, created_by, updated_by
      ) VALUES (
        p_institution_id, v_group, v_staff_id, v_key, v_emp, v_name,
        NULLIF(trim(COALESCE(v_row->>'designation', '')), ''),
        NULLIF(trim(COALESCE(v_row->>'department_or_college', '')), ''),
        v_phone, NULLIF(trim(COALESCE(v_row->>'email', '')), ''),
        NULLIF(trim(COALESCE(v_row->>'bank_name', '')), ''),
        NULLIF(trim(COALESCE(v_row->>'bank_account_no', '')), ''),
        NULLIF(upper(trim(COALESCE(v_row->>'bank_ifsc', ''))), ''),
        NULLIF(upper(trim(COALESCE(v_row->>'pan_number', ''))), ''),
        true, auth.uid(), auth.uid()
      );
      v_imported := v_imported + 1;
    END IF;
  END LOOP;

  RETURN jsonb_build_object(
    'imported', v_imported, 'updated', v_updated, 'skipped', v_skipped, 'failed', 0, 'errors', '[]'::jsonb
  );
END;
$$;

-- =============================================================================
-- RPC 7: Student Annual Fee Opening Balances
-- =============================================================================
CREATE OR REPLACE FUNCTION public.import_fee_opening_balances_batch_atomic(
  p_institution_id uuid,
  p_import_mode text DEFAULT 'SAFE',
  p_rows jsonb DEFAULT '[]'::jsonb
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_row jsonb;
  v_rnum integer;
  v_ay text;
  v_usn text;
  v_stu record;
  v_prog_code text;
  v_existing_id uuid;
  v_imported integer := 0;
  v_updated integer := 0;
  v_skipped integer := 0;
  v_failed integer := 0;
  v_errors jsonb := '[]'::jsonb;
BEGIN
  PERFORM public._assert_day1_migration_auth(p_institution_id);

  FOR v_row IN SELECT * FROM jsonb_array_elements(COALESCE(p_rows, '[]'::jsonb)) LOOP
    v_rnum := COALESCE((v_row->>'_row_number')::integer, 0);
    v_ay := trim(COALESCE(v_row->>'academic_year', '2026-27'));
    v_usn := upper(trim(COALESCE(v_row->>'usn', '')));

    SELECT s.id, s.full_name, COALESCE(p.code, 'GEN') AS pcode
    INTO v_stu
    FROM public.students s
    LEFT JOIN public.student_enrollments se ON se.student_id = s.id AND se.is_current = true
    LEFT JOIN public.programs p ON p.id = se.program_id
    WHERE s.institution_id = p_institution_id
      AND upper(trim(s.registration_number)) = v_usn
      AND s.deleted_at IS NULL
    LIMIT 1;

    IF v_stu.id IS NULL THEN
      v_failed := v_failed + 1;
      v_errors := v_errors || jsonb_build_object('row_number', v_rnum, 'reason', format('Student USN "%s" not found.', v_usn));
      CONTINUE;
    END IF;

    SELECT id INTO v_existing_id
    FROM public.student_fee_allocations
    WHERE institution_id = p_institution_id AND academic_year = v_ay AND student_id = v_stu.id
    LIMIT 1;

    IF v_existing_id IS NOT NULL THEN
      IF upper(COALESCE(p_import_mode, 'SAFE')) = 'SAFE' THEN
        v_skipped := v_skipped + 1;
      ELSE
        UPDATE public.student_fee_allocations
        SET admission_route = COALESCE(NULLIF(upper(trim(COALESCE(v_row->>'admission_route', ''))), ''), admission_route),
            study_year = GREATEST(1, COALESCE((v_row->>'study_year')::integer, study_year)),
            gross_amount = GREATEST(0, COALESCE((v_row->>'gross_amount')::numeric, gross_amount)),
            concession_amount = GREATEST(0, COALESCE((v_row->>'concession_amount')::numeric, concession_amount)),
            concession_reason = COALESCE(NULLIF(trim(COALESCE(v_row->>'concession_reason', '')), ''), concession_reason),
            amount_paid = GREATEST(0, COALESCE((v_row->>'amount_paid')::numeric, amount_paid)),
            remarks = COALESCE(NULLIF(trim(COALESCE(v_row->>'remarks', '')), ''), remarks),
            updated_by = auth.uid(), updated_at = now()
        WHERE id = v_existing_id;
        v_updated := v_updated + 1;
      END IF;
    ELSE
      INSERT INTO public.student_fee_allocations (
        institution_id, academic_year, student_id, usn, student_name, program_code,
        admission_route, study_year, gross_amount, concession_amount, concession_reason,
        amount_paid, remarks, created_by, updated_by
      ) VALUES (
        p_institution_id, v_ay, v_stu.id, v_usn, v_stu.full_name, v_stu.pcode,
        COALESCE(NULLIF(upper(trim(COALESCE(v_row->>'admission_route', ''))), ''), 'KCET'),
        GREATEST(1, COALESCE((v_row->>'study_year')::integer, 1)),
        GREATEST(0, COALESCE((v_row->>'gross_amount')::numeric, 0)),
        GREATEST(0, COALESCE((v_row->>'concession_amount')::numeric, 0)),
        NULLIF(trim(COALESCE(v_row->>'concession_reason', '')), ''),
        GREATEST(0, COALESCE((v_row->>'amount_paid')::numeric, 0)),
        NULLIF(trim(COALESCE(v_row->>'remarks', '')), ''),
        auth.uid(), auth.uid()
      );
      v_imported := v_imported + 1;
    END IF;
  END LOOP;

  RETURN jsonb_build_object(
    'imported', v_imported, 'updated', v_updated, 'skipped', v_skipped, 'failed', v_failed, 'errors', v_errors
  );
END;
$$;

-- Grants for authenticated staff (each RPC enforces strict role checks internally)
GRANT EXECUTE ON FUNCTION public.get_day1_readiness_snapshot(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.import_student_lifecycle_batch_atomic(uuid, text, jsonb) TO authenticated;
GRANT EXECUTE ON FUNCTION public.import_historical_results_batch_atomic(uuid, text, jsonb) TO authenticated;
GRANT EXECUTE ON FUNCTION public.import_faculty_allocations_batch_atomic(uuid, text, jsonb) TO authenticated;
GRANT EXECUTE ON FUNCTION public.import_course_registrations_batch_atomic(uuid, text, jsonb) TO authenticated;
GRANT EXECUTE ON FUNCTION public.import_exam_rooms_batch_atomic(uuid, text, jsonb) TO authenticated;
GRANT EXECUTE ON FUNCTION public.import_remuneration_payees_batch_atomic(uuid, text, jsonb) TO authenticated;
GRANT EXECUTE ON FUNCTION public.import_fee_opening_balances_batch_atomic(uuid, text, jsonb) TO authenticated;

COMMIT;
