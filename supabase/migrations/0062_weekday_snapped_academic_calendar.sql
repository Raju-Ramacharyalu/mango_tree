-- =============================================================================
-- Migration 0062: Weekday-Snapped Academic Calendar Generator
-- Keeps First Monday of Week 1 as the anchor for all downstream milestones
-- (IA-1/2/3, Pulse, Remedial, LWD, Practicals, SEE) while preserving exact
-- mid-week commencement dates so working-day counts stay exact and no
-- milestone window spills onto Sunday.
-- =============================================================================

BEGIN;

CREATE OR REPLACE FUNCTION public.seed_default_academic_calendar_atomic(
  p_institution_id uuid,
  p_academic_year text,
  p_term text,
  p_cohort_scope text,
  p_commencement_date date
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_cnt integer := 0;
  v_existing integer := 0;
  v_isodow integer;
  v_actual_start date;
  v_week1_monday date;
BEGIN
  IF auth.uid() IS NULL OR NOT (
    public.is_platform_admin() OR public.is_institution_admin(p_institution_id)
    OR public.has_institution_role(
      p_institution_id,
      ARRAY['PRINCIPAL_DIRECTOR', 'VICE_PRINCIPAL', 'EXAM_CONTROLLER', 'DEAN_ACADEMICS', 'ACADEMIC_ADMIN', 'DEPT_ADMIN']
    )
  ) THEN
    RAISE EXCEPTION 'Unauthorized to generate academic calendar';
  END IF;

  IF p_cohort_scope NOT IN (
    'ALL', 'UG_FIRST_YEAR', 'UG_SECOND_YEAR', 'UG_THIRD_YEAR', 'UG_FINAL_YEAR',
    'PG_FIRST_YEAR', 'PG_SECOND_YEAR', 'UG_HIGHER_SEM', 'PG'
  ) THEN
    RAISE EXCEPTION 'Unsupported cohort_scope: %', p_cohort_scope;
  END IF;

  SELECT COUNT(*) INTO v_existing
  FROM public.academic_calendar_events
  WHERE institution_id = p_institution_id
    AND academic_year = p_academic_year
    AND term = p_term
    AND cohort_scope = p_cohort_scope
    AND event_type = 'TERM_COMMENCEMENT'
    AND status <> 'CANCELLED';

  IF v_existing > 0 THEN
    RAISE EXCEPTION 'A schedule already exists for % in AY % (%). Edit existing dates inline or delete them before regenerating.', p_cohort_scope, p_academic_year, p_term;
  END IF;

  -- ISODOW: 1=Mon .. 6=Sat, 7=Sun
  v_isodow := EXTRACT(ISODOW FROM p_commencement_date)::integer;
  IF v_isodow = 7 THEN
    v_actual_start := p_commencement_date + 1;
    v_week1_monday := p_commencement_date + 1;
  ELSE
    v_actual_start := p_commencement_date;
    v_week1_monday := date_trunc('week', p_commencement_date)::date;
  END IF;

  INSERT INTO public.academic_calendar_events (
    institution_id, academic_year, term, cohort_scope, event_type, title,
    planned_start_date, planned_end_date, status, remarks, created_by, updated_by
  )
  VALUES
    (p_institution_id, p_academic_year, p_term, p_cohort_scope, 'TERM_COMMENCEMENT',
     'Commencement of Classes & Week-1 Learning Charter Sign-Off',
     v_actual_start, GREATEST(v_actual_start, v_week1_monday + 4), 'PLANNED',
     'Faculty publish Course Deliverables; students lock personal semester goals.', auth.uid(), auth.uid()),

    (p_institution_id, p_academic_year, p_term, p_cohort_scope, 'IA_1',
     'Internal Assessment Test 1 (IA-1) & Early Checkpoint Publish',
     v_week1_monday + 35, v_week1_monday + 38, 'PLANNED',
     'Publish IA-1 checkpoint (sheet stays unlocked) to trigger Week-6 early uplift.', auth.uid(), auth.uid()),

    (p_institution_id, p_academic_year, p_term, p_cohort_scope, 'MID_SEM_PULSE',
     'Week-6 Expectation–Delivery Alignment Pulse & Mentor Review',
     v_week1_monday + 42, v_week1_monday + 46, 'PLANNED',
     'Private mid-sem alignment diagnostic to faculty + Priority Support mentor assignment.', auth.uid(), auth.uid()),

    (p_institution_id, p_academic_year, p_term, p_cohort_scope, 'REMEDIAL_WINDOW',
     'CO-Targeted Remedial Tutorials & Peer-Mentoring Window',
     v_week1_monday + 49, v_week1_monday + 68, 'PLANNED',
     'Focused remedial classes for IA-1 At-Risk (<40%) students ahead of IA-2.', auth.uid(), auth.uid()),

    (p_institution_id, p_academic_year, p_term, p_cohort_scope, 'IA_2',
     'Internal Assessment Test 2 (IA-2) & Remedial Lift (Δ) Review',
     v_week1_monday + 77, v_week1_monday + 80, 'PLANNED',
     'Publish IA-2 checkpoint to compute Rescue Rate & Mean Class Lift (Δ).', auth.uid(), auth.uid()),

    (p_institution_id, p_academic_year, p_term, p_cohort_scope, 'IA_3',
     'Improvement / Makeup Assessment (IA-3) & CCA Closure',
     v_week1_monday + 91, v_week1_monday + 93, 'PLANNED',
     'Optional makeup/improvement assessment per institutional rubric.', auth.uid(), auth.uid()),

    (p_institution_id, p_academic_year, p_term, p_cohort_scope, 'LAST_WORKING_DAY',
     'Last Working Day (LWD), Final CIE Lock & Course Exit Survey',
     v_week1_monday + 109, v_week1_monday + 109, 'PLANNED',
     'Submit Final CIE to HOD; closes Indirect CO Exit Survey (20%) & Term-End Pulse.', auth.uid(), auth.uid()),

    (p_institution_id, p_academic_year, p_term, p_cohort_scope, 'PRACTICAL_EXAM',
     'Semester-End Lab Practical & Project Viva Examinations',
     v_week1_monday + 112, v_week1_monday + 117, 'PLANNED',
     'Internal & External Lab Examiners conduct batch practicals.', auth.uid(), auth.uid()),

    (p_institution_id, p_academic_year, p_term, p_cohort_scope, 'SEE_EXAM',
     'Semester-End Theory Examinations (SEE)',
     v_week1_monday + 119, v_week1_monday + 137, 'PLANNED',
     'Theory examinations per COE timetable.', auth.uid(), auth.uid()),

    (p_institution_id, p_academic_year, p_term, p_cohort_scope, 'RESULT_PUBLISH',
     'SEE Result Publication & CO–PO Attainment Closure',
     v_week1_monday + 147, v_week1_monday + 151, 'PLANNED',
     'Target result declaration within 15 days of final SEE exam.', auth.uid(), auth.uid());

  GET DIAGNOSTICS v_cnt = ROW_COUNT;
  RETURN jsonb_build_object(
    'created_count', v_cnt,
    'actual_start', v_actual_start,
    'week1_monday', v_week1_monday
  );
END;
$$;

GRANT EXECUTE ON FUNCTION public.seed_default_academic_calendar_atomic(uuid, text, text, text, date) TO authenticated;

COMMIT;
