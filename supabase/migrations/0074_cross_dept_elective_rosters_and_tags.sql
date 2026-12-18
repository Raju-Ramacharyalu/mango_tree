-- =============================================================================
-- Migration 0074: Wire Cross-Department Offering-Dept OE / PE / Spec / Audit /
-- Equivalence Rosters into Faculty Attendance, CIE Marks & Academic Roster Tags
-- 100% multi-tenant and backwards-compatible with standard Core/Lab sections.
-- =============================================================================

BEGIN;

CREATE OR REPLACE FUNCTION public.get_faculty_section_roster(
  p_institution_id uuid,
  p_allocation_id uuid
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_alloc record;
  v_sub record;
  v_students jsonb := '[]'::jsonb;
  v_has_elective_regs boolean := false;
  v_is_cross_dept_slot boolean := false;
  v_roster_source text := 'SECTION_ENROLLMENT';
BEGIN
  IF auth.uid() IS NULL OR NOT (
    public.is_platform_staff() OR public.is_institution_member(p_institution_id)
  ) THEN
    RAISE EXCEPTION 'Unauthorized: Institution membership required.';
  END IF;

  SELECT * INTO v_alloc
  FROM public.course_section_allocations
  WHERE id = p_allocation_id
    AND institution_id = p_institution_id;

  IF v_alloc.id IS NULL THEN
    RAISE EXCEPTION 'Section allocation not found.';
  END IF;

  SELECT id, status, max_cie_marks, submitted_at, approved_at
  INTO v_sub
  FROM public.cie_submissions
  WHERE institution_id = p_institution_id
    AND academic_year = v_alloc.academic_year
    AND term = v_alloc.term
    AND program_id = v_alloc.program_id
    AND semester_number = v_alloc.semester_number
    AND upper(trim(section_name)) = upper(trim(v_alloc.section_name))
    AND course_id = v_alloc.course_id
  LIMIT 1;

  SELECT
    EXISTS (
      SELECT 1
      FROM public.academic_course_registrations acr
      WHERE acr.institution_id = p_institution_id
        AND acr.academic_year = v_alloc.academic_year
        AND acr.term = v_alloc.term
        AND acr.course_id = v_alloc.course_id
        AND acr.status <> 'DROPPED'
        AND acr.course_slot_type IN ('PE', 'OE', 'SPEC_ELECTIVE', 'AUDIT', 'EQUIVALENCE')
    ),
    (
      COALESCE(v_alloc.course_slot_type, 'CORE') IN ('OE', 'AUDIT', 'EQUIVALENCE')
      OR EXISTS (
        SELECT 1
        FROM public.academic_course_registrations acr
        WHERE acr.institution_id = p_institution_id
          AND acr.academic_year = v_alloc.academic_year
          AND acr.term = v_alloc.term
          AND acr.course_id = v_alloc.course_id
          AND acr.status <> 'DROPPED'
          AND acr.course_slot_type IN ('OE', 'AUDIT', 'EQUIVALENCE')
      )
    )
  INTO v_has_elective_regs, v_is_cross_dept_slot;

  IF v_has_elective_regs THEN
    v_roster_source := CASE WHEN v_is_cross_dept_slot THEN 'CROSS_DEPT_OFFERING' ELSE 'ELECTIVE_MAP' END;

    SELECT COALESCE(
      jsonb_agg(
        jsonb_build_object(
          'student_id', x.student_id,
          'usn', x.usn,
          'full_name', x.full_name,
          'home_program_code', x.home_program_code,
          'course_slot_type', x.course_slot_type,
          'theory_marks', COALESCE(cm.theory_marks, 0),
          'practical_marks', COALESCE(cm.practical_marks, 0),
          'total_marks', COALESCE(cm.total_marks, 0),
          'is_absent', COALESCE(cm.is_absent, false),
          'has_saved', (cm.id IS NOT NULL)
        )
        ORDER BY x.usn ASC
      ),
      '[]'::jsonb
    )
    INTO v_students
    FROM (
      SELECT DISTINCT ON (s.id)
        s.id AS student_id,
        s.registration_number AS usn,
        s.full_name,
        p.code AS home_program_code,
        acr.course_slot_type
      FROM public.academic_course_registrations acr
      JOIN public.students s ON s.id = acr.student_id AND s.deleted_at IS NULL
      LEFT JOIN public.programs p ON p.id = acr.program_id
      WHERE acr.institution_id = p_institution_id
        AND acr.academic_year = v_alloc.academic_year
        AND acr.term = v_alloc.term
        AND acr.course_id = v_alloc.course_id
        AND acr.status <> 'DROPPED'
        AND (
          v_is_cross_dept_slot
          OR acr.program_id = v_alloc.program_id
        )
      UNION
      SELECT DISTINCT
        cm2.student_id,
        cm2.usn,
        s2.full_name,
        NULL::text AS home_program_code,
        NULL::text AS course_slot_type
      FROM public.cie_marks cm2
      JOIN public.students s2 ON s2.id = cm2.student_id
      WHERE v_sub.id IS NOT NULL
        AND cm2.submission_id = v_sub.id
    ) x
    LEFT JOIN public.cie_marks cm
      ON v_sub.id IS NOT NULL
      AND cm.submission_id = v_sub.id
      AND cm.student_id = x.student_id;
  ELSE
    SELECT COALESCE(
      jsonb_agg(
        jsonb_build_object(
          'student_id', x.student_id,
          'usn', x.usn,
          'full_name', x.full_name,
          'home_program_code', x.home_program_code,
          'course_slot_type', 'CORE',
          'theory_marks', COALESCE(cm.theory_marks, 0),
          'practical_marks', COALESCE(cm.practical_marks, 0),
          'total_marks', COALESCE(cm.total_marks, 0),
          'is_absent', COALESCE(cm.is_absent, false),
          'has_saved', (cm.id IS NOT NULL)
        )
        ORDER BY x.usn ASC
      ),
      '[]'::jsonb
    )
    INTO v_students
    FROM (
      SELECT DISTINCT
        s.id AS student_id,
        s.registration_number AS usn,
        s.full_name,
        p.code AS home_program_code
      FROM public.student_enrollments se
      JOIN public.students s ON s.id = se.student_id AND s.deleted_at IS NULL
      LEFT JOIN public.programs p ON p.id = se.program_id
      LEFT JOIN public.academic_periods ap ON ap.id = se.current_period_id
      LEFT JOIN public.academic_sections asec ON asec.id = se.academic_section_id
      WHERE se.institution_id = p_institution_id
        AND se.program_id = v_alloc.program_id
        AND se.is_current = true
        AND COALESCE(ap.legacy_semester_id, ap.sequence_number, 0) = v_alloc.semester_number
        AND (
          asec.section_name IS NULL
          OR upper(trim(asec.section_name)) = upper(trim(v_alloc.section_name))
        )
      UNION
      SELECT DISTINCT
        cm2.student_id,
        cm2.usn,
        s2.full_name,
        NULL::text AS home_program_code
      FROM public.cie_marks cm2
      JOIN public.students s2 ON s2.id = cm2.student_id
      WHERE v_sub.id IS NOT NULL
        AND cm2.submission_id = v_sub.id
    ) x
    LEFT JOIN public.cie_marks cm
      ON v_sub.id IS NOT NULL
      AND cm.submission_id = v_sub.id
      AND cm.student_id = x.student_id;
  END IF;

  RETURN jsonb_build_object(
    'submission', CASE WHEN v_sub.id IS NOT NULL THEN to_jsonb(v_sub) ELSE NULL END,
    'roster_source', v_roster_source,
    'students', v_students
  );
END;
$function$;

GRANT EXECUTE ON FUNCTION public.get_faculty_section_roster(uuid, uuid) TO authenticated;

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
        WHEN r.course_slot_type = 'AUDIT' THEN 'SPECIAL_AUDIT'
        WHEN r.course_slot_type = 'EQUIVALENCE' THEN 'SPECIAL_EQUIV'
        WHEN r.course_slot_type = 'OE' THEN 'OPEN_ELECTIVE'
        WHEN r.course_slot_type = 'SPEC_ELECTIVE' THEN 'SPEC_TRACK'
        WHEN r.course_slot_type = 'PE' THEN 'PROF_ELECTIVE'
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
      AND r.status <> 'DROPPED'
  ) sub
  WHERE tag_label IS NOT NULL;

  RETURN v_map;
END;
$$;

GRANT EXECUTE ON FUNCTION public.get_course_academic_roster_tags(uuid, uuid, text, text) TO authenticated;

COMMIT;
