-- 0047_institution_policy_engine.sql
-- Tenant-scoped Academic, Attendance, Examination & Print Policy Engine

CREATE OR REPLACE FUNCTION public.get_institution_academic_policy(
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
    'affiliation_line', 'Autonomous / Affiliated Higher Education Institution',
    'address_lines', '',
    'website_domain', '',
    'support_email', '',
    'min_attendance_pct', 85,
    'condonation_attendance_pct', 75,
    'ug_see_min_marks', 18,
    'ug_total_min_marks', 40,
    'pg_see_min_marks', 20,
    'pg_total_min_marks', 50,
    'see_scaling_divisor', 2,
    'see_scaling_rounding', 'CEIL',
    'non_credit_grades', jsonb_build_array('PP', 'NP', 'EX'),
    'first_year_semesters', jsonb_build_array(1, 2),
    'classification_bands', jsonb_build_array(
      jsonb_build_object('code', 'FCD', 'label', 'First Class with Distinction', 'min_percentage', 70),
      jsonb_build_object('code', 'FC', 'label', 'First Class', 'min_percentage', 60),
      jsonb_build_object('code', 'SC', 'label', 'Second Class', 'min_percentage', 50),
      jsonb_build_object('code', 'PASS', 'label', 'Pass Class', 'min_percentage', 40)
    ),
    'course_reg_undertaking_clauses', jsonb_build_array(
      'I will strictly follow the academic and examination regulations of {{institution_name}}.',
      'I have paid the prescribed tuition fees and examination fees for the current semester.',
      'I am aware that I must maintain a minimum of {{min_attendance_pct}}% attendance to appear for SEE.',
      'I have verified that my selected credits align with the applicable academic regulations.'
    )
  );
  v_stored jsonb;
  v_years jsonb;
BEGIN
  IF auth.uid() IS NULL OR NOT (
    public.is_platform_staff() OR public.is_institution_member(p_institution_id)
  ) THEN
    RAISE EXCEPTION 'Unauthorized: Institution membership required.';
  END IF;

  SELECT setting_value INTO v_stored
  FROM public.institution_settings
  WHERE institution_id = p_institution_id
    AND setting_key = 'academic_policy'
  LIMIT 1;

  IF v_stored IS NULL OR jsonb_typeof(v_stored) <> 'object' THEN
    v_stored := '{}'::jsonb;
  END IF;

  SELECT COALESCE(jsonb_agg(ay ORDER BY ay DESC), '[]'::jsonb)
  INTO v_years
  FROM (
    SELECT DISTINCT trim(academic_year) AS ay
    FROM public.exam_cycles
    WHERE institution_id = p_institution_id
      AND deleted_at IS NULL
      AND NULLIF(trim(academic_year), '') IS NOT NULL
  ) y;

  RETURN (v_defaults || v_stored) || jsonb_build_object('available_academic_years', v_years);
END;
$function$;

CREATE OR REPLACE FUNCTION public.save_institution_academic_policy(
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
    OR public.has_institution_role(p_institution_id, ARRAY['PRINCIPAL_DIRECTOR', 'EXAM_CONTROLLER', 'ACADEMIC_ADMIN'])
  ) THEN
    RAISE EXCEPTION 'Unauthorized: Institution Admin, Principal, COE, or Academic Admin role required.';
  END IF;

  IF p_policy IS NULL OR jsonb_typeof(p_policy) <> 'object' THEN
    RAISE EXCEPTION 'Policy payload must be a JSON object.';
  END IF;

  SELECT setting_value INTO v_existing
  FROM public.institution_settings
  WHERE institution_id = p_institution_id
    AND setting_key = 'academic_policy'
  LIMIT 1;

  v_merged := COALESCE(CASE WHEN jsonb_typeof(v_existing) = 'object' THEN v_existing ELSE '{}'::jsonb END, '{}'::jsonb)
              || (p_policy - 'available_academic_years');

  UPDATE public.institution_settings
  SET setting_value = v_merged
  WHERE institution_id = p_institution_id
    AND setting_key = 'academic_policy';

  IF NOT FOUND THEN
    INSERT INTO public.institution_settings (institution_id, setting_key, setting_value)
    VALUES (p_institution_id, 'academic_policy', v_merged);
  END IF;

  RETURN public.get_institution_academic_policy(p_institution_id);
END;
$function$;

REVOKE ALL ON FUNCTION public.get_institution_academic_policy(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.save_institution_academic_policy(uuid, jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_institution_academic_policy(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.save_institution_academic_policy(uuid, jsonb) TO authenticated;
