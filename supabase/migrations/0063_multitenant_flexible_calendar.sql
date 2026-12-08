-- =============================================================================
-- Migration 0063: Multi-Tenant Format-Agnostic Academic Calendar
-- Supports 1–6 yr UG, PG, Diploma, Integrated, PUC & Program-Specific Overrides
-- across Semester (16W/15W), Trimester (12W), Quarter, and Annual (34W) systems
-- while preserving 100% compatibility with existing AMCEC 0058–0062 schedules.
-- =============================================================================

BEGIN;

DO $$
DECLARE
  v_rec record;
BEGIN
  -- 1. Expand term constraint to support Semester, Annual, Trimester & Quarter
  FOR v_rec IN
    SELECT conname
    FROM pg_constraint
    WHERE conrelid = 'public.academic_calendar_events'::regclass
      AND contype = 'c'
      AND pg_get_constraintdef(oid) ILIKE '%term%'
  LOOP
    EXECUTE format('ALTER TABLE public.academic_calendar_events DROP CONSTRAINT %I', v_rec.conname);
  END LOOP;

  ALTER TABLE public.academic_calendar_events
    ADD CONSTRAINT academic_calendar_events_term_check
    CHECK (term IN (
      'ODD', 'EVEN', 'SUMMER',
      'ANNUAL',
      'TRIMESTER_1', 'TRIMESTER_2', 'TRIMESTER_3',
      'QUARTER_1', 'QUARTER_2', 'QUARTER_3', 'QUARTER_4'
    ));

  -- 2. Expand cohort_scope to allow extensible LEVEL_Y1..Y9 and PROG:<CODE> overrides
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
    CHECK (
      cohort_scope IN (
        'ALL',
        'UG_FIRST_YEAR',
        'UG_SECOND_YEAR',
        'UG_THIRD_YEAR',
        'UG_FINAL_YEAR',
        'PG_FIRST_YEAR',
        'PG_SECOND_YEAR',
        'UG_HIGHER_SEM',
        'PG'
      )
      OR cohort_scope ~ '^[A-Z0-9]+_Y[1-9]$'
      OR cohort_scope ~ '^PROG:[A-Z0-9_-]{1,32}$'
    );
END;
$$;

-- Replace 5-arg function with single 6-arg function (defaulted p_template_code) to avoid overload ambiguity
DROP FUNCTION IF EXISTS public.seed_default_academic_calendar_atomic(uuid, text, text, text, date);

CREATE OR REPLACE FUNCTION public.seed_default_academic_calendar_atomic(
  p_institution_id uuid,
  p_academic_year text,
  p_term text,
  p_cohort_scope text,
  p_commencement_date date,
  p_template_code text DEFAULT 'SEMESTER_16W'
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
  v_tpl text := upper(trim(COALESCE(p_template_code, 'SEMESTER_16W')));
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

  IF NOT (
    p_cohort_scope IN (
      'ALL', 'UG_FIRST_YEAR', 'UG_SECOND_YEAR', 'UG_THIRD_YEAR', 'UG_FINAL_YEAR',
      'PG_FIRST_YEAR', 'PG_SECOND_YEAR', 'UG_HIGHER_SEM', 'PG'
    )
    OR p_cohort_scope ~ '^[A-Z0-9]+_Y[1-9]$'
    OR p_cohort_scope ~ '^PROG:[A-Z0-9_-]{1,32}$'
  ) THEN
    RAISE EXCEPTION 'Unsupported cohort_scope: %', p_cohort_scope;
  END IF;

  IF v_tpl NOT IN ('SEMESTER_16W', 'SEMESTER_15W', 'TRIMESTER_12W', 'ANNUAL_34W') THEN
    RAISE EXCEPTION 'Unsupported calendar template: %', v_tpl;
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

  IF v_tpl = 'SEMESTER_15W' THEN
    INSERT INTO public.academic_calendar_events (
      institution_id, academic_year, term, cohort_scope, event_type, title,
      planned_start_date, planned_end_date, status, remarks, created_by, updated_by
    ) VALUES
      (p_institution_id, p_academic_year, p_term, p_cohort_scope, 'TERM_COMMENCEMENT',
       'Commencement of Classes & Week-1 Learning Charter Sign-Off',
       v_actual_start, GREATEST(v_actual_start, v_week1_monday + 4), 'PLANNED',
       'Faculty publish Course Deliverables; students lock personal semester goals.', auth.uid(), auth.uid()),
      (p_institution_id, p_academic_year, p_term, p_cohort_scope, 'IA_1',
       'Internal Assessment 1 (IA-1) & Early Checkpoint Publish',
       v_week1_monday + 35, v_week1_monday + 38, 'PLANNED',
       'Publish IA-1 checkpoint to flag early at-risk learners.', auth.uid(), auth.uid()),
      (p_institution_id, p_academic_year, p_term, p_cohort_scope, 'MID_SEM_PULSE',
       'Mid-Semester Expectation–Delivery Pulse & Mentor Review',
       v_week1_monday + 42, v_week1_monday + 46, 'PLANNED',
       'Private alignment diagnostic to faculty + mentor outreach.', auth.uid(), auth.uid()),
      (p_institution_id, p_academic_year, p_term, p_cohort_scope, 'REMEDIAL_WINDOW',
       'Remedial Coaching & Assignment Review Window',
       v_week1_monday + 49, v_week1_monday + 65, 'PLANNED',
       'Targeted support for IA-1 At-Risk students prior to IA-2.', auth.uid(), auth.uid()),
      (p_institution_id, p_academic_year, p_term, p_cohort_scope, 'IA_2',
       'Internal Assessment 2 (IA-2) & Lift (Δ) Review',
       v_week1_monday + 70, v_week1_monday + 73, 'PLANNED',
       'Publish IA-2 checkpoint to compute Rescue Rate & Mean Lift.', auth.uid(), auth.uid()),
      (p_institution_id, p_academic_year, p_term, p_cohort_scope, 'LAST_WORKING_DAY',
       'Last Working Day (LWD), Final CIE Lock & Exit Survey',
       v_week1_monday + 102, v_week1_monday + 102, 'PLANNED',
       'Submit Final CIE to HOD; close Course Exit Survey.', auth.uid(), auth.uid()),
      (p_institution_id, p_academic_year, p_term, p_cohort_scope, 'PRACTICAL_EXAM',
       'Semester-End Practical / Viva Examinations',
       v_week1_monday + 105, v_week1_monday + 109, 'PLANNED',
       'Practical & project viva assessments.', auth.uid(), auth.uid()),
      (p_institution_id, p_academic_year, p_term, p_cohort_scope, 'SEE_EXAM',
       'Semester-End Theory Examinations (SEE)',
       v_week1_monday + 112, v_week1_monday + 128, 'PLANNED',
       'End-semester theory examinations.', auth.uid(), auth.uid()),
      (p_institution_id, p_academic_year, p_term, p_cohort_scope, 'RESULT_PUBLISH',
       'Result Publication & Outcome Closure',
       v_week1_monday + 140, v_week1_monday + 144, 'PLANNED',
       'Target result declaration window.', auth.uid(), auth.uid());

  ELSIF v_tpl = 'TRIMESTER_12W' THEN
    INSERT INTO public.academic_calendar_events (
      institution_id, academic_year, term, cohort_scope, event_type, title,
      planned_start_date, planned_end_date, status, remarks, created_by, updated_by
    ) VALUES
      (p_institution_id, p_academic_year, p_term, p_cohort_scope, 'TERM_COMMENCEMENT',
       'Trimester Commencement & Course Charter Sign-Off',
       v_actual_start, GREATEST(v_actual_start, v_week1_monday + 4), 'PLANNED',
       'Faculty publish course deliverables & case-study schedule.', auth.uid(), auth.uid()),
      (p_institution_id, p_academic_year, p_term, p_cohort_scope, 'IA_1',
       'Mid-Trimester Assessment (Test-1 / Case Evaluation)',
       v_week1_monday + 35, v_week1_monday + 38, 'PLANNED',
       'Mid-trimester checkpoint publish.', auth.uid(), auth.uid()),
      (p_institution_id, p_academic_year, p_term, p_cohort_scope, 'MID_SEM_PULSE',
       'Mid-Trimester Alignment Pulse & Faculty Course Correction',
       v_week1_monday + 42, v_week1_monday + 45, 'PLANNED',
       'Private alignment diagnostic & mentoring review.', auth.uid(), auth.uid()),
      (p_institution_id, p_academic_year, p_term, p_cohort_scope, 'REMEDIAL_WINDOW',
       'Remedial & Quantitative Clinic Window',
       v_week1_monday + 49, v_week1_monday + 60, 'PLANNED',
       'Focused uplift clinics ahead of final internal assessment.', auth.uid(), auth.uid()),
      (p_institution_id, p_academic_year, p_term, p_cohort_scope, 'IA_2',
       'Pre-Final Internal Assessment & Project Presentation',
       v_week1_monday + 63, v_week1_monday + 66, 'PLANNED',
       'Second checkpoint & lift measurement.', auth.uid(), auth.uid()),
      (p_institution_id, p_academic_year, p_term, p_cohort_scope, 'LAST_WORKING_DAY',
       'Last Instructional Day, Final Internal Lock & Exit Survey',
       v_week1_monday + 81, v_week1_monday + 81, 'PLANNED',
       'Finalize internal assessment & exit survey.', auth.uid(), auth.uid()),
      (p_institution_id, p_academic_year, p_term, p_cohort_scope, 'SEE_EXAM',
       'End-Trimester Examinations',
       v_week1_monday + 84, v_week1_monday + 93, 'PLANNED',
       'End-trimester theory & viva examinations.', auth.uid(), auth.uid()),
      (p_institution_id, p_academic_year, p_term, p_cohort_scope, 'RESULT_PUBLISH',
       'Trimester Result Publication',
       v_week1_monday + 101, v_week1_monday + 104, 'PLANNED',
       'Target trimester result declaration.', auth.uid(), auth.uid());

  ELSIF v_tpl = 'ANNUAL_34W' THEN
    INSERT INTO public.academic_calendar_events (
      institution_id, academic_year, term, cohort_scope, event_type, title,
      planned_start_date, planned_end_date, status, remarks, created_by, updated_by
    ) VALUES
      (p_institution_id, p_academic_year, p_term, p_cohort_scope, 'TERM_COMMENCEMENT',
       'Commencement of Annual Academic Session & Charter Sign-Off',
       v_actual_start, GREATEST(v_actual_start, v_week1_monday + 4), 'PLANNED',
       'Annual syllabus deliverables & student goal setting.', auth.uid(), auth.uid()),
      (p_institution_id, p_academic_year, p_term, p_cohort_scope, 'IA_1',
       'First Term Assessment / Unit Test 1',
       v_week1_monday + 63, v_week1_monday + 67, 'PLANNED',
       'First checkpoint to identify early support needs.', auth.uid(), auth.uid()),
      (p_institution_id, p_academic_year, p_term, p_cohort_scope, 'MID_SEM_PULSE',
       'Mid-Year Alignment Pulse & Parent/Mentor Review',
       v_week1_monday + 105, v_week1_monday + 110, 'PLANNED',
       'Mid-year private feedback & course correction.', auth.uid(), auth.uid()),
      (p_institution_id, p_academic_year, p_term, p_cohort_scope, 'REMEDIAL_WINDOW',
       'Targeted Remedial & Bridge Coaching Window',
       v_week1_monday + 112, v_week1_monday + 145, 'PLANNED',
       'Intensive remedial support prior to Term-2 / Preparatory exams.', auth.uid(), auth.uid()),
      (p_institution_id, p_academic_year, p_term, p_cohort_scope, 'IA_2',
       'Second Term Assessment / Mid-Annual Exam',
       v_week1_monday + 175, v_week1_monday + 180, 'PLANNED',
       'Second checkpoint & remedial lift tracking.', auth.uid(), auth.uid()),
      (p_institution_id, p_academic_year, p_term, p_cohort_scope, 'IA_3',
       'Annual Preparatory / Model Examination',
       v_week1_monday + 210, v_week1_monday + 214, 'PLANNED',
       'Full-syllabus preparatory exam & internal closure.', auth.uid(), auth.uid()),
      (p_institution_id, p_academic_year, p_term, p_cohort_scope, 'LAST_WORKING_DAY',
       'Last Working Day (LWD), Internal Marks Lock & Exit Survey',
       v_week1_monday + 235, v_week1_monday + 235, 'PLANNED',
       'Lock attendance & internal assessment marks.', auth.uid(), auth.uid()),
      (p_institution_id, p_academic_year, p_term, p_cohort_scope, 'PRACTICAL_EXAM',
       'Annual Practical & Viva Examinations',
       v_week1_monday + 238, v_week1_monday + 249, 'PLANNED',
       'Annual lab practicals and viva voce.', auth.uid(), auth.uid()),
      (p_institution_id, p_academic_year, p_term, p_cohort_scope, 'SEE_EXAM',
       'Annual Board / University Theory Examinations',
       v_week1_monday + 252, v_week1_monday + 277, 'PLANNED',
       'Final annual theory examination window.', auth.uid(), auth.uid()),
      (p_institution_id, p_academic_year, p_term, p_cohort_scope, 'RESULT_PUBLISH',
       'Annual Result Publication & Promotion Closure',
       v_week1_monday + 294, v_week1_monday + 298, 'PLANNED',
       'Result declaration & next-year progression.', auth.uid(), auth.uid());

  ELSE
    -- Default: SEMESTER_16W (Engineering / Autonomous)
    INSERT INTO public.academic_calendar_events (
      institution_id, academic_year, term, cohort_scope, event_type, title,
      planned_start_date, planned_end_date, status, remarks, created_by, updated_by
    ) VALUES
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
  END IF;

  GET DIAGNOSTICS v_cnt = ROW_COUNT;
  RETURN jsonb_build_object(
    'created_count', v_cnt,
    'actual_start', v_actual_start,
    'week1_monday', v_week1_monday,
    'template_code', v_tpl
  );
END;
$$;

GRANT EXECUTE ON FUNCTION public.seed_default_academic_calendar_atomic(uuid, text, text, text, date, text) TO authenticated;

COMMIT;
