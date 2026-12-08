-- =============================================================================
-- Migration 0058: Sprint G1 — Master Academic Calendar, CO-PO-PSO Engine,
-- CIE-SEE Rigor Diagnostics & Automated Student Stratification / Uplift Plans
-- Builds directly on existing course_outcomes, course_co_po_mappings,
-- exam_course_results, exam_semester_results, and attendance_records.
-- =============================================================================

BEGIN;

-- =============================================================================
-- 1. MASTER COHORT-SCOPED ACADEMIC CALENDAR
-- =============================================================================
CREATE TABLE IF NOT EXISTS public.academic_calendar_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  institution_id uuid NOT NULL REFERENCES public.institutions(id) ON DELETE CASCADE,
  academic_year text NOT NULL,
  term text NOT NULL CHECK (term IN ('ODD', 'EVEN', 'SUMMER')),
  cohort_scope text NOT NULL DEFAULT 'ALL' CHECK (
    cohort_scope IN ('ALL', 'UG_FIRST_YEAR', 'UG_HIGHER_SEM', 'PG')
  ),
  program_id uuid REFERENCES public.programs(id) ON DELETE SET NULL,
  semester_number integer CHECK (semester_number IS NULL OR semester_number BETWEEN 1 AND 12),
  event_type text NOT NULL CHECK (
    event_type IN (
      'TERM_COMMENCEMENT', 'HOLIDAY', 'WORKING_SATURDAY',
      'IA_1', 'IA_2', 'IA_3', 'MID_SEM_PULSE', 'REMEDIAL_WINDOW',
      'PRACTICAL_EXAM', 'LAST_WORKING_DAY', 'SEE_EXAM', 'RESULT_PUBLISH', 'OTHER'
    )
  ),
  title text NOT NULL,
  planned_start_date date NOT NULL,
  planned_end_date date NOT NULL,
  actual_completed_date date,
  status text NOT NULL DEFAULT 'PLANNED' CHECK (
    status IN ('PLANNED', 'ACTIVE', 'COMPLETED', 'DELAYED', 'CANCELLED')
  ),
  remarks text,
  created_by uuid REFERENCES auth.users(id),
  updated_by uuid REFERENCES auth.users(id),
  created_at timestamp with time zone NOT NULL DEFAULT timezone('utc'::text, now()),
  updated_at timestamp with time zone NOT NULL DEFAULT timezone('utc'::text, now()),
  CHECK (planned_end_date >= planned_start_date)
);

CREATE INDEX IF NOT EXISTS idx_acad_cal_inst_term
  ON public.academic_calendar_events (institution_id, academic_year, term, cohort_scope, planned_start_date);

ALTER TABLE public.academic_calendar_events ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS acad_cal_select ON public.academic_calendar_events;
CREATE POLICY acad_cal_select ON public.academic_calendar_events
  FOR SELECT TO authenticated
  USING (public.is_platform_staff() OR public.is_institution_member(institution_id));

DROP POLICY IF EXISTS acad_cal_write ON public.academic_calendar_events;
CREATE POLICY acad_cal_write ON public.academic_calendar_events
  FOR ALL TO authenticated
  USING (
    public.is_platform_admin() OR public.is_institution_admin(institution_id)
    OR public.has_institution_role(
      institution_id,
      ARRAY['PRINCIPAL_DIRECTOR', 'VICE_PRINCIPAL', 'EXAM_CONTROLLER', 'DEAN_ACADEMICS', 'ACADEMIC_ADMIN', 'DEPT_ADMIN']
    )
  )
  WITH CHECK (
    public.is_platform_admin() OR public.is_institution_admin(institution_id)
    OR public.has_institution_role(
      institution_id,
      ARRAY['PRINCIPAL_DIRECTOR', 'VICE_PRINCIPAL', 'EXAM_CONTROLLER', 'DEAN_ACADEMICS', 'ACADEMIC_ADMIN', 'DEPT_ADMIN']
    )
  );

-- 1-click 16-week VTU/BU Academic Calendar generator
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

  INSERT INTO public.academic_calendar_events (
    institution_id, academic_year, term, cohort_scope, event_type, title,
    planned_start_date, planned_end_date, status, remarks, created_by, updated_by
  )
  VALUES
    (p_institution_id, p_academic_year, p_term, p_cohort_scope, 'TERM_COMMENCEMENT',
     'Commencement of Classes & Week-1 Learning Charter Sign-Off',
     p_commencement_date, p_commencement_date + 4, 'PLANNED',
     'Faculty publish Course Deliverables; students set personal semester goals.', auth.uid(), auth.uid()),

    (p_institution_id, p_academic_year, p_term, p_cohort_scope, 'IA_1',
     'Internal Assessment Test 1 (IA-1) & CO1–CO2 Evaluation',
     p_commencement_date + 35, p_commencement_date + 38, 'PLANNED',
     'Return scripts & enter IA-1 marks within 7 days to trigger early at-risk uplift.', auth.uid(), auth.uid()),

    (p_institution_id, p_academic_year, p_term, p_cohort_scope, 'MID_SEM_PULSE',
     'Week-6 Expectation–Delivery Alignment Pulse & Mentor Review',
     p_commencement_date + 42, p_commencement_date + 46, 'PLANNED',
     'Private mid-sem alignment diagnostic to faculty + Priority Support mentor assignment.', auth.uid(), auth.uid()),

    (p_institution_id, p_academic_year, p_term, p_cohort_scope, 'REMEDIAL_WINDOW',
     'CO-Targeted Remedial Tutorials & Peer-Mentoring Window',
     p_commencement_date + 49, p_commencement_date + 70, 'PLANNED',
     'Focused remedial classes for Priority Support students ahead of IA-2.', auth.uid(), auth.uid()),

    (p_institution_id, p_academic_year, p_term, p_cohort_scope, 'IA_2',
     'Internal Assessment Test 2 (IA-2) & CO3–CO5 Evaluation',
     p_commencement_date + 77, p_commencement_date + 80, 'PLANNED',
     'Verify remedial lift (Δ) and finalize CIE eligibility.', auth.uid(), auth.uid()),

    (p_institution_id, p_academic_year, p_term, p_cohort_scope, 'IA_3',
     'Improvement / Makeup Assessment (IA-3) & Assignment Closure',
     p_commencement_date + 95, p_commencement_date + 97, 'PLANNED',
     'Optional makeup/improvement assessment per institutional rubric.', auth.uid(), auth.uid()),

    (p_institution_id, p_academic_year, p_term, p_cohort_scope, 'LAST_WORKING_DAY',
     'Last Working Day (LWD), Attendance Freeze & Course Exit Survey',
     p_commencement_date + 105, p_commencement_date + 105, 'PLANNED',
     'Closes Indirect CO Exit Survey (20% weight) and Term-End Alignment Check.', auth.uid(), auth.uid()),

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

-- =============================================================================
-- 2. OBE ATTAINMENT CONFIGS & INDIRECT COURSE EXIT SURVEYS
-- =============================================================================
CREATE TABLE IF NOT EXISTS public.obe_attainment_configs (
  institution_id uuid PRIMARY KEY REFERENCES public.institutions(id) ON DELETE CASCADE,
  target_marks_pct numeric(5,2) NOT NULL DEFAULT 60.0 CHECK (target_marks_pct BETWEEN 30 AND 95),
  level1_pct numeric(5,2) NOT NULL DEFAULT 50.0,
  level2_pct numeric(5,2) NOT NULL DEFAULT 60.0,
  level3_pct numeric(5,2) NOT NULL DEFAULT 70.0,
  cie_weight numeric(4,2) NOT NULL DEFAULT 0.40 CHECK (cie_weight BETWEEN 0 AND 1),
  see_weight numeric(4,2) NOT NULL DEFAULT 0.60 CHECK (see_weight BETWEEN 0 AND 1),
  direct_weight numeric(4,2) NOT NULL DEFAULT 0.80 CHECK (direct_weight BETWEEN 0 AND 1),
  indirect_weight numeric(4,2) NOT NULL DEFAULT 0.20 CHECK (indirect_weight BETWEEN 0 AND 1),
  updated_by uuid REFERENCES auth.users(id),
  updated_at timestamp with time zone NOT NULL DEFAULT timezone('utc'::text, now())
);

ALTER TABLE public.obe_attainment_configs ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS obe_cfg_select ON public.obe_attainment_configs;
CREATE POLICY obe_cfg_select ON public.obe_attainment_configs
  FOR SELECT TO authenticated
  USING (public.is_platform_staff() OR public.is_institution_member(institution_id));

DROP POLICY IF EXISTS obe_cfg_write ON public.obe_attainment_configs;
CREATE POLICY obe_cfg_write ON public.obe_attainment_configs
  FOR ALL TO authenticated
  USING (
    public.is_platform_admin() OR public.is_institution_admin(institution_id)
    OR public.has_institution_role(
      institution_id,
      ARRAY['PRINCIPAL_DIRECTOR', 'VICE_PRINCIPAL', 'EXAM_CONTROLLER', 'DEAN_ACADEMICS', 'HOD', 'BOS_CHAIR']
    )
  )
  WITH CHECK (
    public.is_platform_admin() OR public.is_institution_admin(institution_id)
    OR public.has_institution_role(
      institution_id,
      ARRAY['PRINCIPAL_DIRECTOR', 'VICE_PRINCIPAL', 'EXAM_CONTROLLER', 'DEAN_ACADEMICS', 'HOD', 'BOS_CHAIR']
    )
  );

CREATE TABLE IF NOT EXISTS public.course_exit_surveys (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  institution_id uuid NOT NULL REFERENCES public.institutions(id) ON DELETE CASCADE,
  exam_cycle_id uuid NOT NULL REFERENCES public.exam_cycles(id) ON DELETE CASCADE,
  course_id uuid NOT NULL REFERENCES public.course_catalog(id) ON DELETE CASCADE,
  student_id uuid NOT NULL REFERENCES public.students(id) ON DELETE CASCADE,
  co_code text NOT NULL DEFAULT 'OVERALL',
  confidence_level numeric(3,2) NOT NULL CHECK (confidence_level BETWEEN 1 AND 3),
  created_at timestamp with time zone NOT NULL DEFAULT timezone('utc'::text, now()),
  UNIQUE (exam_cycle_id, course_id, student_id, co_code)
);

ALTER TABLE public.course_exit_surveys ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS exit_survey_select ON public.course_exit_surveys;
CREATE POLICY exit_survey_select ON public.course_exit_surveys
  FOR SELECT TO authenticated
  USING (public.is_platform_staff() OR public.is_institution_member(institution_id));

DROP POLICY IF EXISTS exit_survey_insert ON public.course_exit_surveys;
CREATE POLICY exit_survey_insert ON public.course_exit_surveys
  FOR INSERT TO authenticated
  WITH CHECK (public.is_institution_member(institution_id));

-- =============================================================================
-- 3. STUDENT INTERVENTION, REMEDIAL UPLIFT & EXCELLENCE TRACK PLANS
-- =============================================================================
CREATE TABLE IF NOT EXISTS public.student_intervention_plans (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  institution_id uuid NOT NULL REFERENCES public.institutions(id) ON DELETE CASCADE,
  exam_cycle_id uuid NOT NULL REFERENCES public.exam_cycles(id) ON DELETE CASCADE,
  student_id uuid NOT NULL REFERENCES public.students(id) ON DELETE CASCADE,
  usn text NOT NULL,
  student_name text NOT NULL,
  program_code text NOT NULL,
  plan_type text NOT NULL DEFAULT 'REMEDIAL_SUPPORT' CHECK (
    plan_type IN ('REMEDIAL_SUPPORT', 'EXCELLENCE_TRACK')
  ),
  risk_band text NOT NULL DEFAULT 'PRIORITY_SUPPORT' CHECK (
    risk_band IN ('PRIORITY_SUPPORT', 'CORE_PROGRESSION', 'OUTSTANDING')
  ),
  trigger_reasons text[] NOT NULL DEFAULT '{}'::text[],
  target_courses text[] NOT NULL DEFAULT '{}'::text[],
  mentor_staff_id uuid REFERENCES public.staff_profiles(id) ON DELETE SET NULL,
  mentor_name text,
  action_plan text,
  baseline_score numeric(5,2),
  post_score numeric(5,2),
  lift_delta numeric(5,2) GENERATED ALWAYS AS (
    CASE WHEN post_score IS NOT NULL AND baseline_score IS NOT NULL
         THEN round((post_score - baseline_score)::numeric, 2)
         ELSE NULL END
  ) STORED,
  remedial_sessions_attended integer NOT NULL DEFAULT 0 CHECK (remedial_sessions_attended >= 0),
  status text NOT NULL DEFAULT 'OPEN' CHECK (
    status IN ('OPEN', 'IN_PROGRESS', 'IMPROVED', 'COMPLETED', 'RECOGNIZED')
  ),
  created_by uuid REFERENCES auth.users(id),
  updated_by uuid REFERENCES auth.users(id),
  created_at timestamp with time zone NOT NULL DEFAULT timezone('utc'::text, now()),
  updated_at timestamp with time zone NOT NULL DEFAULT timezone('utc'::text, now()),
  UNIQUE (institution_id, exam_cycle_id, student_id)
);

CREATE INDEX IF NOT EXISTS idx_stu_interventions_cycle
  ON public.student_intervention_plans (institution_id, exam_cycle_id, risk_band);

ALTER TABLE public.student_intervention_plans ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS stu_interventions_select ON public.student_intervention_plans;
CREATE POLICY stu_interventions_select ON public.student_intervention_plans
  FOR SELECT TO authenticated
  USING (public.is_platform_staff() OR public.is_institution_member(institution_id));

DROP POLICY IF EXISTS stu_interventions_write ON public.student_intervention_plans;
CREATE POLICY stu_interventions_write ON public.student_intervention_plans
  FOR ALL TO authenticated
  USING (
    public.is_platform_admin() OR public.is_institution_admin(institution_id)
    OR public.has_institution_role(
      institution_id,
      ARRAY['PRINCIPAL_DIRECTOR', 'VICE_PRINCIPAL', 'EXAM_CONTROLLER', 'DEAN_ACADEMICS', 'HOD', 'DEPT_ADMIN', 'DEPT_COORDINATOR', 'FACULTY']
    )
  )
  WITH CHECK (
    public.is_platform_admin() OR public.is_institution_admin(institution_id)
    OR public.has_institution_role(
      institution_id,
      ARRAY['PRINCIPAL_DIRECTOR', 'VICE_PRINCIPAL', 'EXAM_CONTROLLER', 'DEAN_ACADEMICS', 'HOD', 'DEPT_ADMIN', 'DEPT_COORDINATOR', 'FACULTY']
    )
  );

-- =============================================================================
-- 4. RPC: COMPUTE CYCLE CO-PO-PSO ATTAINMENT & CIE-SEE RIGOR ANALYTICS
-- =============================================================================
CREATE OR REPLACE FUNCTION public.compute_cycle_obe_copo_analytics(
  p_institution_id uuid,
  p_exam_cycle_id uuid,
  p_program_id uuid DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_cfg record;
  v_courses jsonb;
  v_po_rollup jsonb;
BEGIN
  IF auth.uid() IS NULL OR NOT (public.is_platform_staff() OR public.is_institution_member(p_institution_id)) THEN
    RAISE EXCEPTION 'Unauthorized to view OBE CO-PO analytics';
  END IF;

  SELECT
    COALESCE(c.target_marks_pct, 60.0) AS target_marks_pct,
    COALESCE(c.level1_pct, 50.0) AS level1_pct,
    COALESCE(c.level2_pct, 60.0) AS level2_pct,
    COALESCE(c.level3_pct, 70.0) AS level3_pct,
    COALESCE(c.cie_weight, 0.40) AS cie_weight,
    COALESCE(c.see_weight, 0.60) AS see_weight,
    COALESCE(c.direct_weight, 0.80) AS direct_weight,
    COALESCE(c.indirect_weight, 0.20) AS indirect_weight
  INTO v_cfg
  FROM (SELECT 1) dummy
  LEFT JOIN public.obe_attainment_configs c ON c.institution_id = p_institution_id;

  WITH course_stats AS (
    SELECT
      r.course_id,
      MAX(r.effective_course_code) AS course_code,
      MAX(cc.title) AS course_title,
      MAX(p.code) AS program_code,
      COUNT(*) AS student_count,
      COUNT(*) FILTER (WHERE r.result_status IN ('PASS', 'EXEMPT')) AS pass_count,
      round(
        AVG(CASE WHEN r.cie_marks IS NOT NULL AND r.cie_max_marks > 0 THEN (r.cie_marks / r.cie_max_marks) * 100.0 END)::numeric,
        1
      ) AS avg_cie_pct,
      round(
        AVG(CASE WHEN r.see_marks IS NOT NULL AND r.see_max_marks > 0 THEN (r.see_marks / r.see_max_marks) * 100.0 END)::numeric,
        1
      ) AS avg_see_pct,
      round(
        COALESCE(
          (COUNT(*) FILTER (WHERE r.cie_marks IS NOT NULL AND r.cie_max_marks > 0 AND (r.cie_marks / r.cie_max_marks) * 100.0 >= v_cfg.target_marks_pct)::numeric * 100.0)
          / NULLIF(COUNT(*) FILTER (WHERE r.cie_marks IS NOT NULL AND r.cie_max_marks > 0), 0),
          0
        ),
        1
      ) AS cie_target_pct,
      round(
        COALESCE(
          (COUNT(*) FILTER (WHERE r.see_marks IS NOT NULL AND r.see_max_marks > 0 AND (r.see_marks / r.see_max_marks) * 100.0 >= v_cfg.target_marks_pct)::numeric * 100.0)
          / NULLIF(COUNT(*) FILTER (WHERE r.see_marks IS NOT NULL AND r.see_max_marks > 0), 0),
          (COUNT(*) FILTER (WHERE r.total_marks IS NOT NULL AND r.max_total_marks > 0 AND (r.total_marks / r.max_total_marks) * 100.0 >= v_cfg.target_marks_pct)::numeric * 100.0)
          / NULLIF(COUNT(*) FILTER (WHERE r.total_marks IS NOT NULL AND r.max_total_marks > 0), 0),
          0
        ),
        1
      ) AS see_target_pct
    FROM public.exam_course_results r
    JOIN public.course_catalog cc ON cc.id = r.course_id
    JOIN public.programs p ON p.id = r.program_id
    WHERE r.institution_id = p_institution_id
      AND r.exam_cycle_id = p_exam_cycle_id
      AND (p_program_id IS NULL OR r.program_id = p_program_id)
    GROUP BY r.course_id, r.program_id
  ),
  indirect_stats AS (
    SELECT course_id, round(AVG(confidence_level)::numeric, 2) AS indirect_level
    FROM public.course_exit_surveys
    WHERE institution_id = p_institution_id AND exam_cycle_id = p_exam_cycle_id
    GROUP BY course_id
  ),
  co_counts AS (
    SELECT course_id, COUNT(DISTINCT co_code) AS mapped_co_count
    FROM public.course_outcomes
    WHERE institution_id = p_institution_id
    GROUP BY course_id
  ),
  scored AS (
    SELECT
      cs.*,
      CASE
        WHEN cs.cie_target_pct >= v_cfg.level3_pct THEN 3.0
        WHEN cs.cie_target_pct >= v_cfg.level2_pct THEN 2.0
        WHEN cs.cie_target_pct >= v_cfg.level1_pct THEN 1.0
        ELSE 0.0
      END AS cie_level,
      CASE
        WHEN cs.see_target_pct >= v_cfg.level3_pct THEN 3.0
        WHEN cs.see_target_pct >= v_cfg.level2_pct THEN 2.0
        WHEN cs.see_target_pct >= v_cfg.level1_pct THEN 1.0
        ELSE 0.0
      END AS see_level,
      ind.indirect_level,
      COALESCE(ccnt.mapped_co_count, 0) AS mapped_co_count
    FROM course_stats cs
    LEFT JOIN indirect_stats ind ON ind.course_id = cs.course_id
    LEFT JOIN co_counts ccnt ON ccnt.course_id = cs.course_id
  ),
  finalized AS (
    SELECT
      s.*,
      round((s.cie_level * v_cfg.cie_weight + s.see_level * v_cfg.see_weight)::numeric, 2) AS direct_level,
      CASE
        WHEN s.indirect_level IS NOT NULL THEN
          round(((s.cie_level * v_cfg.cie_weight + s.see_level * v_cfg.see_weight) * v_cfg.direct_weight + s.indirect_level * v_cfg.indirect_weight)::numeric, 2)
        ELSE
          round((s.cie_level * v_cfg.cie_weight + s.see_level * v_cfg.see_weight)::numeric, 2)
      END AS final_level
    FROM scored s
  ),
  po_calc AS (
    SELECT
      m.outcome_code,
      round((SUM(f.final_level * m.correlation_level) / NULLIF(SUM(m.correlation_level), 0))::numeric, 2) AS attained_level,
      COUNT(*) AS mapped_cos
    FROM finalized f
    JOIN public.course_outcomes co ON co.institution_id = p_institution_id AND co.course_id = f.course_id
    JOIN public.course_co_po_mappings m ON m.course_outcome_id = co.id
    GROUP BY m.outcome_code
  )
  SELECT
    COALESCE((
      SELECT jsonb_agg(
        jsonb_build_object(
          'course_id', f.course_id,
          'course_code', f.course_code,
          'course_title', f.course_title,
          'program_code', f.program_code,
          'student_count', f.student_count,
          'pass_count', f.pass_count,
          'pass_pct', round((f.pass_count::numeric * 100.0 / NULLIF(f.student_count, 0)), 1),
          'avg_cie_pct', f.avg_cie_pct,
          'avg_see_pct', f.avg_see_pct,
          'cie_target_pct', f.cie_target_pct,
          'see_target_pct', f.see_target_pct,
          'cie_level', f.cie_level,
          'see_level', f.see_level,
          'direct_level', f.direct_level,
          'indirect_level', f.indirect_level,
          'final_level', f.final_level,
          'mapped_co_count', f.mapped_co_count
        ) ORDER BY f.final_level ASC, f.course_code ASC
      )
      FROM finalized f
    ), '[]'::jsonb),
    COALESCE((
      SELECT jsonb_agg(
        jsonb_build_object(
          'outcome_code', p.outcome_code,
          'attained_level', p.attained_level,
          'attainment_pct', round(((p.attained_level / 3.0) * 100.0)::numeric, 1),
          'mapped_cos', p.mapped_cos
        ) ORDER BY
          (CASE WHEN p.outcome_code LIKE 'PSO%' THEN 1 ELSE 0 END),
          COALESCE(NULLIF(regexp_replace(p.outcome_code, '[^0-9]', '', 'g'), ''), '0')::integer
      )
      FROM po_calc p
    ), '[]'::jsonb)
  INTO v_courses, v_po_rollup;

  RETURN jsonb_build_object(
    'config', jsonb_build_object(
      'target_marks_pct', v_cfg.target_marks_pct,
      'level1_pct', v_cfg.level1_pct,
      'level2_pct', v_cfg.level2_pct,
      'level3_pct', v_cfg.level3_pct,
      'cie_weight', v_cfg.cie_weight,
      'see_weight', v_cfg.see_weight,
      'direct_weight', v_cfg.direct_weight,
      'indirect_weight', v_cfg.indirect_weight
    ),
    'courses', v_courses,
    'po_rollup', v_po_rollup
  );
END;
$$;

-- =============================================================================
-- 5. RPC: AUTOMATED STUDENT STRATIFICATION (PRIORITY SUPPORT vs OUTSTANDING)
-- =============================================================================
CREATE OR REPLACE FUNCTION public.get_student_stratification_for_cycle(
  p_institution_id uuid,
  p_exam_cycle_id uuid,
  p_program_id uuid DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_cycle_ay text;
  v_students jsonb;
  v_summary jsonb;
BEGIN
  IF auth.uid() IS NULL OR NOT (public.is_platform_staff() OR public.is_institution_member(p_institution_id)) THEN
    RAISE EXCEPTION 'Unauthorized to view student stratification';
  END IF;

  SELECT academic_year INTO v_cycle_ay
  FROM public.exam_cycles
  WHERE id = p_exam_cycle_id AND institution_id = p_institution_id;

  WITH cycle_course_agg AS (
    SELECT
      r.student_id,
      MAX(r.program_id::text)::uuid AS program_id,
      round(AVG(CASE WHEN r.cie_marks IS NOT NULL AND r.cie_max_marks > 0 THEN (r.cie_marks / r.cie_max_marks) * 100.0 END)::numeric, 1) AS avg_cie_pct,
      COUNT(*) FILTER (WHERE r.result_status IN ('FAIL', 'ABSENT', 'MALPRACTICE')) AS failed_courses,
      COALESCE(array_agg(r.effective_course_code ORDER BY r.effective_course_code) FILTER (WHERE r.result_status IN ('FAIL', 'ABSENT', 'MALPRACTICE')), ARRAY[]::text[]) AS failed_codes
    FROM public.exam_course_results r
    WHERE r.institution_id = p_institution_id
      AND r.exam_cycle_id = p_exam_cycle_id
      AND (p_program_id IS NULL OR r.program_id = p_program_id)
    GROUP BY r.student_id
  ),
  open_backlogs AS (
    SELECT
      f.student_id,
      COUNT(DISTINCT f.course_id) AS backlog_count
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
      )
    GROUP BY f.student_id
  ),
  att_agg AS (
    SELECT
      ar.student_id,
      round(
        (COUNT(*) FILTER (WHERE ar.status IN ('PRESENT', 'CONDONED', 'MEDICAL_DUTY'))::numeric * 100.0)
        / NULLIF(COUNT(*), 0),
        1
      ) AS attendance_pct
    FROM public.attendance_records ar
    JOIN public.attendance_sessions s ON s.id = ar.session_id
    WHERE ar.institution_id = p_institution_id
      AND (v_cycle_ay IS NULL OR s.academic_year = v_cycle_ay)
    GROUP BY ar.student_id
  ),
  base AS (
    SELECT
      s.id AS student_id,
      s.registration_number AS usn,
      s.full_name,
      COALESCE(p.code, 'GEN') AS program_code,
      COALESCE(se.enrollment_status, 'ACTIVE') AS enrollment_status,
      cca.avg_cie_pct,
      sr.sgpa,
      COALESCE(cca.failed_courses, 0) AS failed_courses,
      COALESCE(ob.backlog_count, 0) AS open_backlogs,
      aa.attendance_pct,
      COALESCE(cca.failed_codes, ARRAY[]::text[]) AS failed_course_codes,
      ip.id AS plan_id,
      ip.status AS plan_status,
      ip.mentor_name,
      ip.action_plan,
      ip.baseline_score,
      ip.post_score,
      ip.lift_delta,
      COALESCE(ip.remedial_sessions_attended, 0) AS remedial_sessions_attended
    FROM cycle_course_agg cca
    JOIN public.students s ON s.id = cca.student_id AND s.deleted_at IS NULL
    LEFT JOIN public.student_enrollments se ON se.student_id = s.id AND se.is_current = true
    LEFT JOIN public.programs p ON p.id = COALESCE(cca.program_id, se.program_id)
    LEFT JOIN public.exam_semester_results sr ON sr.exam_cycle_id = p_exam_cycle_id AND sr.student_id = s.id
    LEFT JOIN open_backlogs ob ON ob.student_id = s.id
    LEFT JOIN att_agg aa ON aa.student_id = s.id
    LEFT JOIN public.student_intervention_plans ip
      ON ip.institution_id = p_institution_id AND ip.exam_cycle_id = p_exam_cycle_id AND ip.student_id = s.id
  ),
  classified AS (
    SELECT
      b.*,
      CASE
        WHEN (b.avg_cie_pct IS NOT NULL AND b.avg_cie_pct < 45)
          OR (b.attendance_pct IS NOT NULL AND b.attendance_pct < 75)
          OR b.failed_courses >= 1
          OR b.open_backlogs >= 2
        THEN 'PRIORITY_SUPPORT'
        WHEN ((b.sgpa IS NOT NULL AND b.sgpa >= 8.5) OR (b.avg_cie_pct IS NOT NULL AND b.avg_cie_pct >= 82))
          AND b.failed_courses = 0
          AND b.open_backlogs = 0
          AND (b.attendance_pct IS NULL OR b.attendance_pct >= 80)
        THEN 'OUTSTANDING'
        ELSE 'CORE_PROGRESSION'
      END AS risk_band,
      array_remove(ARRAY[
        CASE WHEN b.avg_cie_pct IS NOT NULL AND b.avg_cie_pct < 45 THEN 'Low CIE (' || round(b.avg_cie_pct)::text || '%)' END,
        CASE WHEN b.attendance_pct IS NOT NULL AND b.attendance_pct < 75 THEN 'Attendance ' || round(b.attendance_pct)::text || '% (<75%)' END,
        CASE WHEN b.failed_courses >= 1 THEN b.failed_courses::text || ' failed course(s)' END,
        CASE WHEN b.open_backlogs >= 2 THEN b.open_backlogs::text || ' open backlogs' END,
        CASE WHEN b.failed_courses = 0 AND b.open_backlogs = 0 AND b.sgpa >= 8.5 THEN 'SGPA ' || round(b.sgpa, 2)::text END,
        CASE WHEN b.failed_courses = 0 AND b.open_backlogs = 0 AND b.avg_cie_pct >= 82 THEN 'CIE ' || round(b.avg_cie_pct)::text || '%' END
      ], NULL) AS trigger_reasons
    FROM base b
  )
  SELECT
    COALESCE((
      SELECT jsonb_agg(
        jsonb_build_object(
          'student_id', c.student_id,
          'usn', c.usn,
          'full_name', c.full_name,
          'program_code', c.program_code,
          'enrollment_status', c.enrollment_status,
          'avg_cie_pct', c.avg_cie_pct,
          'sgpa', c.sgpa,
          'failed_courses', c.failed_courses,
          'open_backlogs', c.open_backlogs,
          'attendance_pct', c.attendance_pct,
          'risk_band', c.risk_band,
          'trigger_reasons', c.trigger_reasons,
          'failed_course_codes', c.failed_course_codes,
          'plan_id', c.plan_id,
          'plan_status', c.plan_status,
          'mentor_name', c.mentor_name,
          'action_plan', c.action_plan,
          'baseline_score', c.baseline_score,
          'post_score', c.post_score,
          'lift_delta', c.lift_delta,
          'remedial_sessions_attended', c.remedial_sessions_attended
        ) ORDER BY c.failed_courses DESC, c.sgpa DESC NULLS LAST, c.usn ASC
      )
      FROM classified c
    ), '[]'::jsonb),
    jsonb_build_object(
      'total', (SELECT COUNT(*) FROM classified),
      'priority_support', (SELECT COUNT(*) FROM classified WHERE risk_band = 'PRIORITY_SUPPORT'),
      'core_progression', (SELECT COUNT(*) FROM classified WHERE risk_band = 'CORE_PROGRESSION'),
      'outstanding', (SELECT COUNT(*) FROM classified WHERE risk_band = 'OUTSTANDING'),
      'active_plans', (SELECT COUNT(*) FROM classified WHERE plan_id IS NOT NULL),
      'improved_count', (SELECT COUNT(*) FROM classified WHERE plan_status IN ('IMPROVED', 'COMPLETED'))
    )
  INTO v_students, v_summary;

  RETURN jsonb_build_object('students', v_students, 'summary', v_summary);
END;
$$;

GRANT EXECUTE ON FUNCTION public.seed_default_academic_calendar_atomic(uuid, text, text, text, date) TO authenticated;
GRANT EXECUTE ON FUNCTION public.compute_cycle_obe_copo_analytics(uuid, uuid, uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.get_student_stratification_for_cycle(uuid, uuid, uuid) TO authenticated;

COMMIT;
