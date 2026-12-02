-- 0044_fast_front_office_students_rpc.sql
CREATE OR REPLACE FUNCTION public.get_front_office_students_fast(
  p_institution_id uuid
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  v_rows jsonb := '[]'::jsonb;
BEGIN
  IF auth.uid() IS NULL OR NOT (
    public.is_platform_staff() OR public.is_institution_member(p_institution_id)
  ) THEN
    RAISE EXCEPTION 'Unauthorized: Institution membership required.';
  END IF;

  WITH latest_enr AS (
    SELECT DISTINCT ON (se.student_id)
      se.id, se.student_id, se.program_id, se.current_period_id,
      se.student_category, se.enrollment_status, se.academic_section_id,
      se.program_specialization_id, se.academic_batch_id
    FROM public.student_enrollments se
    WHERE se.institution_id = p_institution_id
    ORDER BY se.student_id, se.is_current DESC, se.updated_at DESC NULLS LAST, se.created_at DESC
  )
  SELECT COALESCE(
    jsonb_agg(
      jsonb_build_object(
        'id', s.id,
        'registration_number', s.registration_number,
        'admission_number', s.admission_number,
        'full_name', s.full_name,
        'photo_url', s.photo_url,
        'photo_pin', s.photo_pin,
        'photo_upload_count', COALESCE(s.photo_upload_count, 0),
        'last_photo_upload', s.last_photo_upload,
        'program_id', le.program_id,
        'program_code', COALESCE(p.code, 'GEN'),
        'program_name', COALESCE(p.name, 'General'),
        'program_level', COALESCE(p.program_level::text, 'UG'),
        'current_period_id', le.current_period_id,
        'current_sem', COALESCE(ap.legacy_semester_id, ap.sequence_number, 1)::integer,
        'section_name', asec.section_name,
        'student_category', COALESCE(le.student_category, 'REGULAR'),
        'specialization_code', COALESCE(ps.code, 'GENERAL'),
        'scheme_batch', ab.scheme_batch,
        'enrollment_id', le.id,
        'enrollment_status', COALESCE(
          NULLIF(upper(trim(le.enrollment_status)), ''),
          CASE WHEN s.is_active = false THEN 'DISCONTINUED' ELSE 'ACTIVE' END
        ),
        'is_active', COALESCE(s.is_active, true)
      )
      ORDER BY s.registration_number ASC
    ),
    '[]'::jsonb
  )
  INTO v_rows
  FROM public.students s
  LEFT JOIN latest_enr le ON le.student_id = s.id
  LEFT JOIN public.programs p ON p.id = le.program_id
  LEFT JOIN public.academic_periods ap ON ap.id = le.current_period_id
  LEFT JOIN public.academic_sections asec ON asec.id = le.academic_section_id
  LEFT JOIN public.program_specializations ps ON ps.id = le.program_specialization_id
  LEFT JOIN public.academic_batches ab ON ab.id = le.academic_batch_id
  WHERE s.institution_id = p_institution_id
    AND s.deleted_at IS NULL;

  RETURN v_rows;
END;
$$;

REVOKE ALL ON FUNCTION public.get_front_office_students_fast(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_front_office_students_fast(uuid) TO authenticated;
