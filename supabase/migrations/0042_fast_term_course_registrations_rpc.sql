-- 0042_fast_term_course_registrations_rpc.sql
CREATE OR REPLACE FUNCTION public.get_term_course_registrations_fast(
  p_institution_id uuid,
  p_academic_year text,
  p_term text,
  p_program_id uuid DEFAULT NULL,
  p_semester_number integer DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  v_ay text := public.normalize_academic_year(p_academic_year);
  v_term text := upper(trim(COALESCE(p_term, 'ODD')));
  v_rows jsonb := '[]'::jsonb;
BEGIN
  IF auth.uid() IS NULL OR NOT (
    public.is_platform_staff() OR public.is_institution_member(p_institution_id)
  ) THEN
    RAISE EXCEPTION 'Unauthorized: Institution membership required.';
  END IF;

  SELECT COALESCE(
    jsonb_agg(
      jsonb_build_object(
        'id', r.id,
        'student_id', r.student_id,
        'course_id', r.course_id,
        'course_code', r.course_code,
        'course_type', r.course_type,
        'credits', r.credits,
        'semester_number', r.semester_number,
        'registration_source', r.registration_source,
        'submitted_by_student', r.submitted_by_student,
        'submitted_at', r.submitted_at
      )
      ORDER BY r.student_id ASC, public.vtu_course_sort_num(r.course_code) ASC, r.course_code ASC
    ),
    '[]'::jsonb
  )
  INTO v_rows
  FROM public.academic_course_registrations r
  WHERE r.institution_id = p_institution_id
    AND r.academic_year = v_ay
    AND r.term = v_term
    AND r.status = 'ACTIVE'
    AND (p_program_id IS NULL OR r.program_id = p_program_id)
    AND (p_semester_number IS NULL OR r.semester_number = p_semester_number);

  RETURN v_rows;
END;
$$;

REVOKE ALL ON FUNCTION public.get_term_course_registrations_fast(uuid, text, text, uuid, integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_term_course_registrations_fast(uuid, text, text, uuid, integer) TO authenticated;
