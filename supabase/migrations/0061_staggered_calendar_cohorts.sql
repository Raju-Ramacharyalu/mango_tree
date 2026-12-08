-- =============================================================================
-- Migration 0061: Staggered Semester-Track Academic Calendar Cohorts
-- Supports independent staggered schedules for UG 1st/3rd/5th/7th Sem and
-- PG 1st/2nd Year (e.g. 1-2 month UG/PG gap) while sharing common Holidays
-- and Working Saturdays under cohort_scope = 'ALL'.
-- =============================================================================

BEGIN;

DO $$
DECLARE
  v_rec record;
BEGIN
  FOR v_rec IN
    SELECT conname
    FROM pg_constraint
    WHERE conrelid = 'public.academic_calendar_events'::regclass
      AND contype = 'c'
      AND pg_get_constraintdef(oid) ILIKE '%cohort_scope%'
  LOOP
    EXECUTE format('ALTER TABLE public.academic_calendar_events DROP CONSTRAINT %I', v_rec.conname);
  END LOOP;

  ALTER TABLE public.academic_calendar_events
    ADD CONSTRAINT academic_calendar_events_cohort_scope_check
    CHECK (cohort_scope IN (
      'ALL',
      'UG_FIRST_YEAR',
      'UG_SECOND_YEAR',
      'UG_THIRD_YEAR',
      'UG_FINAL_YEAR',
      'PG_FIRST_YEAR',
      'PG_SECOND_YEAR',
      'UG_HIGHER_SEM',
      'PG'
    ));
END;
$$;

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
    RAISE EXCEPTION 'A schedule already exists for % in AY % (%). Edit existing dates or delete them before regenerating.', p_cohort_scope, p_academic_year, p_term;
  END IF;

  INSERT INTO public.academic_calendar_events (
    institution_id, academic_year, term, cohort_scope, event_type, title,
    planned_start_date, planned_end_date, status, remarks, created_by, updated_by
  )
  VALUES
    (p_institution_id, p_academic_year, p_term, p_cohort_scope, 'TERM_COMMENCEMENT',
     'Commencement of Classes & Week-1 Learning Charter Sign-Off',
     p_commencement_date, p_commencement_date + 4, 'PLANNED',
     'Faculty publish Course Deliverables; students lock personal semester goals.', auth.uid(), auth.uid()),

    (p_institution_id, p_academic_year, p_term, p_cohort_scope, 'IA_1',
     'Internal Assessment Test 1 (IA-1) & Early Checkpoint Publish',
     p_commencement_date + 35, p_commencement_date + 38, 'PLANNED',
     'Publish IA-1 checkpoint (sheet stays unlocked) to trigger Week-6 early uplift.', auth.uid(), auth.uid()),

    (p_institution_id, p_academic_year, p_term, p_cohort_scope, 'MID_SEM_PULSE',
     'Week-6 Expectation–Delivery Alignment Pulse & Mentor Review',
     p_commencement_date + 42, p_commencement_date + 46, 'PLANNED',
     'Private mid-sem alignment diagnostic to faculty + Priority Support mentor assignment.', auth.uid(), auth.uid()),

    (p_institution_id, p_academic_year, p_term, p_cohort_scope, 'REMEDIAL_WINDOW',
     'CO-Targeted Remedial Tutorials & Peer-Mentoring Window',
     p_commencement_date + 49, p_commencement_date + 70, 'PLANNED',
     'Focused remedial classes for IA-1 At-Risk (<40%) students ahead of IA-2.', auth.uid(), auth.uid()),

    (p_institution_id, p_academic_year, p_term, p_cohort_scope, 'IA_2',
     'Internal Assessment Test 2 (IA-2) & Remedial Lift (Δ) Review',
     p_commencement_date + 77, p_commencement_date + 80, 'PLANNED',
     'Publish IA-2 checkpoint to compute Rescue Rate & Mean Class Lift (Δ).', auth.uid(), auth.uid()),

    (p_institution_id, p_academic_year, p_term, p_cohort_scope, 'IA_3',
     'Improvement / Makeup Assessment (IA-3) & CCA Closure',
     p_commencement_date + 95, p_commencement_date + 97, 'PLANNED',
     'Optional makeup/improvement assessment per institutional rubric.', auth.uid(), auth.uid()),

    (p_institution_id, p_academic_year, p_term, p_cohort_scope, 'LAST_WORKING_DAY',
     'Last Working Day (LWD), Final CIE Lock & Course Exit Survey',
     p_commencement_date + 105, p_commencement_date + 105, 'PLANNED',
     'Submit Final CIE to HOD; closes Indirect CO Exit Survey (20%) & Term-End Pulse.', auth.uid(), auth.uid()),

    (p_institution_id, p_academic_year, p_term, p_cohort_scope, 'PRACTICAL_EXAM',
     'Semester-End Lab Practical & Project Viva Examinations',
     p_commencement_date + 108, p_commencement_date + 115, 'PLANNED',
     'Internal & External Lab Examiners conduct batch practicals.', auth.uid(), auth.uid()),

    (p_institution_id, p_academic_year, p_term, p_cohort_scope, 'SEE_EXAM',
     'Semester-End Theory Examinations (SEE)',
     p_commencement_date + 119, p_commencement_date + 135, 'PLANNED',
     'Theory examinations per COE timetable.', auth.uid(), auth.uid()),

    (p_institution_id, p_academic_year, p_term, p_cohort_scope, 'RESULT_PUBLISH',
     'SEE Result Publication & CO–PO Attainment Closure',
     p_commencement_date + 147, p_commencement_date + 150, 'PLANNED',
     'Target result declaration within 15 days of final SEE exam.', auth.uid(), auth.uid());

  GET DIAGNOSTICS v_cnt = ROW_COUNT;
  RETURN jsonb_build_object('created_count', v_cnt);
END;
$$;

GRANT EXECUTE ON FUNCTION public.seed_default_academic_calendar_atomic(uuid, text, text, text, date) TO authenticated;

COMMIT;
