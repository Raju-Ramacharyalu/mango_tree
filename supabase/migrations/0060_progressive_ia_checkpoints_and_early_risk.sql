-- =============================================================================
-- Migration 0060: Sprint G3 — Progressive IA Checkpoints (IA-1 / IA-2 / IA-3 / Final),
-- Live Student Portal IA Progress, Week-6 Early Risk Sync & IA1->IA2 Rescue Lift
-- =============================================================================

BEGIN;

ALTER TABLE public.cie_submissions
  ADD COLUMN IF NOT EXISTS published_checkpoints text[] NOT NULL DEFAULT '{}'::text[],
  ADD COLUMN IF NOT EXISTS last_checkpoint_published_at timestamp with time zone;

CREATE INDEX IF NOT EXISTS idx_cie_submissions_inst_ay_published
  ON public.cie_submissions (institution_id, academic_year, status);

-- =============================================================================
-- RPC 1: Student Portal — Live Published IA Checkpoints & Lift Delta
-- =============================================================================
CREATE OR REPLACE FUNCTION public.get_student_ia_checkpoints(
  p_institution_id uuid,
  p_preview_usn text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_stu_id uuid;
  v_ay text;
  v_rows jsonb := '[]'::jsonb;
BEGIN
  IF auth.uid() IS NULL OR NOT (public.is_platform_staff() OR public.is_institution_member(p_institution_id)) THEN
    RAISE EXCEPTION 'Unauthorized';
  END IF;

  v_stu_id := public._resolve_student_portal_id(p_institution_id, p_preview_usn);
  IF v_stu_id IS NULL THEN
    RETURN '[]'::jsonb;
  END IF;

  v_ay := COALESCE(
    (SELECT trim(both '"' from setting_value::text) FROM public.institution_settings
     WHERE institution_id = p_institution_id AND setting_key = 'active_academic_year' LIMIT 1),
    '2026-27'
  );

  SELECT COALESCE(jsonb_agg(
    jsonb_build_object(
      'submission_id', sub.id,
      'course_code', sub.course_code,
      'course_title', cc.title,
      'academic_year', sub.academic_year,
      'term', sub.term,
      'semester_number', sub.semester_number,
      'status', sub.status,
      'published_checkpoints', sub.published_checkpoints,
      'is_absent', cm.is_absent,
      'ia_max', COALESCE(NULLIF(cm.component_marks_json->>'__ia_max', '')::numeric, 50),
      'ia1_score', CASE
        WHEN ('IA1' = ANY(sub.published_checkpoints) OR sub.status IN ('SUBMITTED', 'APPROVED'))
        THEN NULLIF(cm.component_marks_json->>'__ia1_score', '')::numeric ELSE NULL END,
      'ia1_pct', CASE
        WHEN ('IA1' = ANY(sub.published_checkpoints) OR sub.status IN ('SUBMITTED', 'APPROVED'))
        THEN NULLIF(cm.component_marks_json->>'__ia1_pct', '')::numeric ELSE NULL END,
      'ia2_score', CASE
        WHEN ('IA2' = ANY(sub.published_checkpoints) OR sub.status IN ('SUBMITTED', 'APPROVED'))
        THEN NULLIF(cm.component_marks_json->>'__ia2_score', '')::numeric ELSE NULL END,
      'ia2_pct', CASE
        WHEN ('IA2' = ANY(sub.published_checkpoints) OR sub.status IN ('SUBMITTED', 'APPROVED'))
        THEN NULLIF(cm.component_marks_json->>'__ia2_pct', '')::numeric ELSE NULL END,
      'ia3_score', CASE
        WHEN ('IA3' = ANY(sub.published_checkpoints) OR sub.status IN ('SUBMITTED', 'APPROVED'))
        THEN NULLIF(cm.component_marks_json->>'__ia3_score', '')::numeric ELSE NULL END,
      'lift_delta', CASE
        WHEN ('IA2' = ANY(sub.published_checkpoints) OR sub.status IN ('SUBMITTED', 'APPROVED'))
        THEN NULLIF(cm.component_marks_json->>'__ia_lift_delta', '')::numeric ELSE NULL END,
      'final_cie', CASE
        WHEN (sub.status IN ('SUBMITTED', 'APPROVED') OR 'FINAL' = ANY(sub.published_checkpoints))
        THEN cm.total_marks ELSE NULL END,
      'max_cie_marks', sub.max_cie_marks
    ) ORDER BY sub.academic_year DESC, sub.course_code ASC
  ), '[]'::jsonb)
  INTO v_rows
  FROM public.cie_marks cm
  JOIN public.cie_submissions sub ON sub.id = cm.submission_id
  JOIN public.course_catalog cc ON cc.id = sub.course_id
  WHERE cm.institution_id = p_institution_id
    AND cm.student_id = v_stu_id
    AND (
      sub.status IN ('SUBMITTED', 'APPROVED')
      OR COALESCE(array_length(sub.published_checkpoints, 1), 0) > 0
    )
    AND (sub.academic_year = v_ay OR sub.status IN ('SUBMITTED', 'APPROVED'));

  RETURN v_rows;
END;
$$;

-- =============================================================================
-- RPC 2 (UPGRADE): Student Stratification Merging SEE Results + Live IA Checkpoints
-- Activates Weak Student Uplift & Outstanding lists immediately at Week 6 (IA-1)
-- and tracks live IA-1 -> IA-2 Rescue Rate & Mean Lift (Delta) at Week 11.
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
  live_ia_raw AS (
    SELECT
      cm.student_id,
      sub.program_id,
      sub.course_code,
      CASE WHEN ('IA1' = ANY(sub.published_checkpoints) OR sub.status IN ('SUBMITTED', 'APPROVED'))
        THEN NULLIF(cm.component_marks_json->>'__ia1_pct', '')::numeric ELSE NULL END AS ia1_pct,
      CASE WHEN ('IA2' = ANY(sub.published_checkpoints) OR sub.status IN ('SUBMITTED', 'APPROVED'))
        THEN NULLIF(cm.component_marks_json->>'__ia2_pct', '')::numeric ELSE NULL END AS ia2_pct,
      CASE WHEN ('IA2' = ANY(sub.published_checkpoints) OR sub.status IN ('SUBMITTED', 'APPROVED'))
        THEN NULLIF(cm.component_marks_json->>'__ia_lift_delta', '')::numeric ELSE NULL END AS lift_delta,
      CASE WHEN (sub.status IN ('SUBMITTED', 'APPROVED') OR 'FINAL' = ANY(sub.published_checkpoints)) AND sub.max_cie_marks > 0
        THEN (cm.total_marks / sub.max_cie_marks) * 100.0 ELSE NULL END AS final_cie_pct
    FROM public.cie_marks cm
    JOIN public.cie_submissions sub ON sub.id = cm.submission_id
    WHERE cm.institution_id = p_institution_id
      AND (sub.exam_cycle_id = p_exam_cycle_id OR (v_cycle_ay IS NOT NULL AND sub.academic_year = v_cycle_ay))
      AND (p_program_id IS NULL OR sub.program_id = p_program_id)
      AND (
        sub.status IN ('SUBMITTED', 'APPROVED')
        OR COALESCE(array_length(sub.published_checkpoints, 1), 0) > 0
      )
      AND cm.is_absent = false
  ),
  live_ia_agg AS (
    SELECT
      student_id,
      MAX(program_id::text)::uuid AS program_id,
      round(AVG(ia1_pct)::numeric, 1) AS ia1_avg_pct,
      round(AVG(ia2_pct)::numeric, 1) AS ia2_avg_pct,
      round(AVG(lift_delta)::numeric, 1) AS ia_lift_delta,
      round(AVG(final_cie_pct)::numeric, 1) AS live_cie_pct,
      COUNT(*) FILTER (WHERE ia1_pct IS NOT NULL AND ia1_pct < 40) AS ia1_at_risk_courses,
      COUNT(*) FILTER (WHERE ia2_pct IS NOT NULL AND ia2_pct < 40) AS ia2_at_risk_courses,
      COUNT(*) FILTER (WHERE ia1_pct IS NOT NULL AND ia1_pct < 40 AND ia2_pct IS NOT NULL AND ia2_pct >= 40) AS rescued_courses,
      COALESCE(
        array_agg(course_code ORDER BY course_code) FILTER (
          WHERE (ia2_pct IS NOT NULL AND ia2_pct < 40)
             OR (ia2_pct IS NULL AND ia1_pct IS NOT NULL AND ia1_pct < 40)
        ),
        ARRAY[]::text[]
      ) AS live_risk_codes
    FROM live_ia_raw
    GROUP BY student_id
  ),
  all_stu_ids AS (
    SELECT student_id, program_id FROM cycle_course_agg
    UNION
    SELECT student_id, program_id FROM live_ia_agg
  ),
  open_backlogs AS (
    SELECT f.student_id, COUNT(DISTINCT f.course_id) AS backlog_count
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
      COALESCE(cca.avg_cie_pct, lia.live_cie_pct, lia.ia2_avg_pct, lia.ia1_avg_pct) AS avg_cie_pct,
      lia.ia1_avg_pct,
      lia.ia2_avg_pct,
      lia.ia_lift_delta,
      COALESCE(lia.ia1_at_risk_courses, 0) AS ia1_at_risk_courses,
      COALESCE(lia.ia2_at_risk_courses, 0) AS ia2_at_risk_courses,
      (COALESCE(lia.rescued_courses, 0) > 0 AND COALESCE(lia.ia2_at_risk_courses, 0) = 0) AS rescued_from_ia1,
      sr.sgpa,
      COALESCE(cca.failed_courses, 0) AS failed_courses,
      COALESCE(ob.backlog_count, 0) AS open_backlogs,
      aa.attendance_pct,
      CASE
        WHEN COALESCE(array_length(cca.failed_codes, 1), 0) > 0 THEN cca.failed_codes
        ELSE COALESCE(lia.live_risk_codes, ARRAY[]::text[])
      END AS failed_course_codes,
      ip.id AS plan_id,
      ip.status AS plan_status,
      ip.mentor_name,
      ip.action_plan,
      ip.baseline_score,
      ip.post_score,
      COALESCE(ip.lift_delta, lia.ia_lift_delta) AS lift_delta,
      COALESCE(ip.remedial_sessions_attended, 0) AS remedial_sessions_attended
    FROM (SELECT DISTINCT ON (student_id) student_id, program_id FROM all_stu_ids) ids
    JOIN public.students s ON s.id = ids.student_id AND s.deleted_at IS NULL
    LEFT JOIN cycle_course_agg cca ON cca.student_id = s.id
    LEFT JOIN live_ia_agg lia ON lia.student_id = s.id
    LEFT JOIN public.student_enrollments se ON se.student_id = s.id AND se.is_current = true
    LEFT JOIN public.programs p ON p.id = COALESCE(ids.program_id, se.program_id)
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
        WHEN (b.ia2_avg_pct IS NOT NULL AND b.ia2_at_risk_courses > 0)
          OR (b.ia2_avg_pct IS NULL AND b.ia1_at_risk_courses > 0)
          OR (b.avg_cie_pct IS NOT NULL AND b.avg_cie_pct < 45 AND b.rescued_from_ia1 = false)
          OR (b.attendance_pct IS NOT NULL AND b.attendance_pct < 75)
          OR b.failed_courses >= 1
          OR b.open_backlogs >= 2
        THEN 'PRIORITY_SUPPORT'
        WHEN (
            (b.sgpa IS NOT NULL AND b.sgpa >= 8.5)
            OR (b.avg_cie_pct IS NOT NULL AND b.avg_cie_pct >= 82)
            OR (b.ia2_avg_pct IS NOT NULL AND b.ia2_avg_pct >= 84)
            OR (b.ia2_avg_pct IS NULL AND b.ia1_avg_pct IS NOT NULL AND b.ia1_avg_pct >= 84)
          )
          AND b.failed_courses = 0
          AND b.open_backlogs = 0
          AND (b.attendance_pct IS NULL OR b.attendance_pct >= 80)
        THEN 'OUTSTANDING'
        ELSE 'CORE_PROGRESSION'
      END AS risk_band,
      array_remove(ARRAY[
        CASE WHEN b.rescued_from_ia1 THEN 'Rescued in IA-2 (' || CASE WHEN b.ia_lift_delta >= 0 THEN '+' ELSE '' END || COALESCE(b.ia_lift_delta::text, '0') || ' Lift)' END,
        CASE WHEN b.ia2_avg_pct IS NULL AND b.ia1_at_risk_courses > 0 THEN 'IA-1 At-Risk (<40%) in ' || b.ia1_at_risk_courses::text || ' course(s)' END,
        CASE WHEN b.ia2_avg_pct IS NOT NULL AND b.ia2_at_risk_courses > 0 THEN 'IA-2 At-Risk (<40%) in ' || b.ia2_at_risk_courses::text || ' course(s)' END,
        CASE WHEN b.avg_cie_pct IS NOT NULL AND b.avg_cie_pct < 45 AND b.ia1_at_risk_courses = 0 THEN 'Low CIE (' || round(b.avg_cie_pct)::text || '%)' END,
        CASE WHEN b.attendance_pct IS NOT NULL AND b.attendance_pct < 75 THEN 'Attendance ' || round(b.attendance_pct)::text || '% (<75%)' END,
        CASE WHEN b.failed_courses >= 1 THEN b.failed_courses::text || ' failed course(s)' END,
        CASE WHEN b.open_backlogs >= 2 THEN b.open_backlogs::text || ' open backlogs' END,
        CASE WHEN b.failed_courses = 0 AND b.open_backlogs = 0 AND b.sgpa >= 8.5 THEN 'SGPA ' || round(b.sgpa, 2)::text END,
        CASE WHEN b.failed_courses = 0 AND b.open_backlogs = 0 AND COALESCE(b.ia2_avg_pct, b.ia1_avg_pct, b.avg_cie_pct) >= 82 THEN 'IA/CIE ' || round(COALESCE(b.ia2_avg_pct, b.ia1_avg_pct, b.avg_cie_pct))::text || '%' END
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
          'ia1_avg_pct', c.ia1_avg_pct,
          'ia2_avg_pct', c.ia2_avg_pct,
          'ia_lift_delta', c.ia_lift_delta,
          'rescued_from_ia1', c.rescued_from_ia1,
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
        ) ORDER BY c.failed_courses DESC, c.ia1_at_risk_courses DESC, c.sgpa DESC NULLS LAST, c.usn ASC
      )
      FROM classified c
    ), '[]'::jsonb),
    jsonb_build_object(
      'total', (SELECT COUNT(*) FROM classified),
      'priority_support', (SELECT COUNT(*) FROM classified WHERE risk_band = 'PRIORITY_SUPPORT'),
      'core_progression', (SELECT COUNT(*) FROM classified WHERE risk_band = 'CORE_PROGRESSION'),
      'outstanding', (SELECT COUNT(*) FROM classified WHERE risk_band = 'OUTSTANDING'),
      'active_plans', (SELECT COUNT(*) FROM classified WHERE plan_id IS NOT NULL),
      'improved_count', (SELECT COUNT(*) FROM classified WHERE plan_status IN ('IMPROVED', 'COMPLETED') OR rescued_from_ia1 = true),
      'ia1_at_risk_count', (SELECT COUNT(*) FROM classified WHERE ia1_at_risk_courses > 0),
      'ia2_rescued_count', (SELECT COUNT(*) FROM classified WHERE rescued_from_ia1 = true),
      'rescue_rate_pct', (
        SELECT CASE
          WHEN COUNT(*) FILTER (WHERE ia1_at_risk_courses > 0 AND ia2_avg_pct IS NOT NULL) > 0
          THEN round((COUNT(*) FILTER (WHERE rescued_from_ia1 = true)::numeric * 100.0)
            / COUNT(*) FILTER (WHERE ia1_at_risk_courses > 0 AND ia2_avg_pct IS NOT NULL), 1)
          ELSE NULL END
        FROM classified
      ),
      'mean_class_lift', (SELECT round(AVG(ia_lift_delta)::numeric, 1) FROM classified WHERE ia_lift_delta IS NOT NULL)
    )
  INTO v_students, v_summary;

  RETURN jsonb_build_object('students', v_students, 'summary', v_summary);
END;
$$;

-- =============================================================================
-- RPC 3 (UPGRADE): Include IA1->IA2 Rescue Rate inside Vision & Mission Pillar 2
-- =============================================================================
CREATE OR REPLACE FUNCTION public.compute_vision_mission_scorecard(
  p_institution_id uuid,
  p_exam_cycle_id uuid DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_inst_name text;
  v_vm record;
  v_cycle record;
  v_ay text;
  v_term text := 'ODD';
  v_obe jsonb;
  v_strat jsonb;
  v_avg_co_pct numeric := 0;
  v_pass_rate numeric := 0;
  v_p1 numeric := 0;
  v_priority_cnt integer := 0;
  v_plans_cnt integer := 0;
  v_improved_cnt integer := 0;
  v_rescue_rate numeric := NULL;
  v_mean_lift numeric := NULL;
  v_p2 numeric := 100;
  v_total_stu integer := 0;
  v_out_cnt integer := 0;
  v_out_rec integer := 0;
  v_p3 numeric := 0;
  v_edas_avg numeric := 0;
  v_pulse_cnt integer := 0;
  v_goals_cnt integer := 0;
  v_active_stu integer := 1;
  v_p4 numeric := 0;
  v_cal_due integer := 0;
  v_cal_ontime integer := 0;
  v_p5 numeric := 100;
  v_growth_rows jsonb := '[]'::jsonb;
BEGIN
  IF auth.uid() IS NULL OR NOT (public.is_platform_staff() OR public.is_institution_member(p_institution_id)) THEN
    RAISE EXCEPTION 'Unauthorized';
  END IF;

  SELECT name INTO v_inst_name FROM public.institutions WHERE id = p_institution_id;

  SELECT vision_statement, mission_statements INTO v_vm
  FROM public.institution_vision_mission
  WHERE institution_id = p_institution_id;

  IF p_exam_cycle_id IS NOT NULL THEN
    SELECT id, code, academic_year INTO v_cycle FROM public.exam_cycles WHERE id = p_exam_cycle_id;
  ELSE
    SELECT id, code, academic_year INTO v_cycle
    FROM public.exam_cycles
    WHERE institution_id = p_institution_id AND deleted_at IS NULL
    ORDER BY is_default_active DESC, created_at DESC LIMIT 1;
  END IF;

  v_ay := COALESCE(
    (SELECT trim(both '"' from setting_value::text) FROM public.institution_settings
     WHERE institution_id = p_institution_id AND setting_key = 'active_academic_year' LIMIT 1),
    v_cycle.academic_year,
    '2026-27'
  );

  IF v_cycle.id IS NOT NULL THEN
    v_obe := public.compute_cycle_obe_copo_analytics(p_institution_id, v_cycle.id, NULL);
    SELECT
      COALESCE(round(AVG(((elem->>'final_level')::numeric / 3.0) * 100.0), 1), 0),
      COALESCE(round(AVG((elem->>'pass_pct')::numeric), 1), 0)
    INTO v_avg_co_pct, v_pass_rate
    FROM jsonb_array_elements(COALESCE(v_obe->'courses', '[]'::jsonb)) elem;
    v_p1 := round((v_avg_co_pct * 0.60 + v_pass_rate * 0.40)::numeric, 1);

    v_strat := public.get_student_stratification_for_cycle(p_institution_id, v_cycle.id, NULL);
    v_total_stu := COALESCE((v_strat->'summary'->>'total')::integer, 0);
    v_priority_cnt := COALESCE((v_strat->'summary'->>'priority_support')::integer, 0);
    v_out_cnt := COALESCE((v_strat->'summary'->>'outstanding')::integer, 0);
    v_plans_cnt := COALESCE((v_strat->'summary'->>'active_plans')::integer, 0);
    v_improved_cnt := COALESCE((v_strat->'summary'->>'improved_count')::integer, 0);
    v_rescue_rate := NULLIF(v_strat->'summary'->>'rescue_rate_pct', '')::numeric;
    v_mean_lift := NULLIF(v_strat->'summary'->>'mean_class_lift', '')::numeric;

    IF v_rescue_rate IS NOT NULL THEN
      v_p2 := LEAST(100, round((v_rescue_rate * 0.60 + CASE WHEN v_priority_cnt > 0 THEN LEAST(100, (v_plans_cnt::numeric / v_priority_cnt) * 100.0) ELSE 100 END * 0.40)::numeric, 1));
    ELSIF v_priority_cnt > 0 THEN
      v_p2 := LEAST(100, round(
        ((v_plans_cnt::numeric / v_priority_cnt) * 50.0 + (v_improved_cnt::numeric / v_priority_cnt) * 50.0)::numeric, 1
      ));
    ELSE
      v_p2 := CASE WHEN v_total_stu > 0 THEN 100 ELSE 0 END;
    END IF;

    SELECT COUNT(*) INTO v_out_rec
    FROM public.student_intervention_plans
    WHERE institution_id = p_institution_id AND exam_cycle_id = v_cycle.id AND plan_type = 'EXCELLENCE_TRACK';

    IF v_total_stu > 0 THEN
      v_p3 := LEAST(100, round(
        (LEAST(1.0, (v_out_cnt::numeric / GREATEST(1, v_total_stu)) / 0.20) * 60.0
        + CASE WHEN v_out_cnt > 0 THEN (v_out_rec::numeric / v_out_cnt) * 40.0 ELSE 0 END)::numeric, 1
      ));
    END IF;
  END IF;

  SELECT COUNT(*), COALESCE(round((AVG(avg_alignment_score) / 4.0 * 100.0)::numeric, 1), 0)
  INTO v_pulse_cnt, v_edas_avg
  FROM public.agreement_pulse_responses
  WHERE institution_id = p_institution_id;

  SELECT COUNT(*) INTO v_goals_cnt
  FROM public.student_semester_goals
  WHERE institution_id = p_institution_id AND academic_year = v_ay;

  SELECT GREATEST(1, COUNT(*)) INTO v_active_stu
  FROM public.student_enrollments
  WHERE institution_id = p_institution_id AND is_current = true AND enrollment_status = 'ACTIVE';

  v_p4 := round(
    (v_edas_avg * 0.70 + LEAST(100, (v_goals_cnt::numeric * 100.0 / v_active_stu)) * 0.30)::numeric, 1
  );

  SELECT
    COUNT(*) FILTER (WHERE planned_end_date <= current_date OR status = 'COMPLETED' OR actual_completed_date IS NOT NULL),
    COUNT(*) FILTER (WHERE (status = 'COMPLETED' OR actual_completed_date IS NOT NULL) AND COALESCE(actual_completed_date, planned_end_date) <= planned_end_date)
  INTO v_cal_due, v_cal_ontime
  FROM public.academic_calendar_events
  WHERE institution_id = p_institution_id
    AND academic_year = v_ay
    AND status <> 'CANCELLED'
    AND event_type NOT IN ('HOLIDAY', 'WORKING_SATURDAY');

  v_p5 := CASE WHEN v_cal_due > 0 THEN round((v_cal_ontime::numeric * 100.0 / v_cal_due), 1) ELSE 100 END;

  SELECT COALESCE(jsonb_agg(
    jsonb_build_object(
      'course_code', ag.course_code,
      'section_name', ag.section_name,
      'program_code', p.code,
      'mid_sem_edas_pct', m.mid_pct,
      'term_end_edas_pct', t.end_pct,
      'growth_delta', CASE WHEN m.mid_pct IS NOT NULL AND t.end_pct IS NOT NULL THEN round((t.end_pct - m.mid_pct)::numeric, 1) ELSE NULL END,
      'mid_sem_course_correction', ag.mid_sem_course_correction,
      'responses_count', COALESCE(m.cnt, 0) + COALESCE(t.cnt, 0)
    ) ORDER BY ag.course_code ASC, ag.section_name ASC
  ), '[]'::jsonb)
  INTO v_growth_rows
  FROM public.course_learning_agreements ag
  JOIN public.programs p ON p.id = ag.program_id
  LEFT JOIN LATERAL (
    SELECT COUNT(*) AS cnt, round((AVG(avg_alignment_score) / 4.0 * 100.0)::numeric, 1) AS mid_pct
    FROM public.agreement_pulse_responses WHERE agreement_id = ag.id AND pulse_phase = 'MID_SEM'
  ) m ON true
  LEFT JOIN LATERAL (
    SELECT COUNT(*) AS cnt, round((AVG(avg_alignment_score) / 4.0 * 100.0)::numeric, 1) AS end_pct
    FROM public.agreement_pulse_responses WHERE agreement_id = ag.id AND pulse_phase = 'TERM_END'
  ) t ON true
  WHERE ag.institution_id = p_institution_id AND ag.status = 'PUBLISHED';

  RETURN jsonb_build_object(
    'vision_statement', COALESCE(
      v_vm.vision_statement,
      format('To empower every learner at %s with outcome-driven technical mastery, ethical leadership, and lifelong growth.', COALESCE(v_inst_name, 'our institution'))
    ),
    'mission_statements', COALESCE(
      v_vm.mission_statements,
      ARRAY[
        'M1: Deliver measurable CO–PO–PSO academic excellence through rigorous teaching and fair assessment.',
        'M2: Ensure no student is left behind via early at-risk detection and CO-targeted mentoring.',
        'M3: Nurture outstanding performers through Honors, research, and peer-mentoring leadership.',
        'M4: Cultivate mutual faculty–student accountability and punctual academic calendar execution.'
      ]
    ),
    'academic_year', v_ay,
    'term', v_term,
    'pillars', jsonb_build_array(
      jsonb_build_object(
        'key', 'academic',
        'title', 'Academic & OBE Excellence',
        'weight', 30,
        'score_pct', v_p1,
        'evidence', format('Avg CO Attainment %s%% · Pass Rate %s%%', v_avg_co_pct, v_pass_rate)
      ),
      jsonb_build_object(
        'key', 'uplift',
        'title', 'Inclusive Student Uplift',
        'weight', 20,
        'score_pct', v_p2,
        'evidence', CASE
          WHEN v_rescue_rate IS NOT NULL THEN format('IA1→IA2 Rescue Rate %s%% (Lift Δ %s) · %s/%s mentored', v_rescue_rate, COALESCE(v_mean_lift::text, '0'), v_plans_cnt, v_priority_cnt)
          ELSE format('%s/%s Priority students mentored · %s improved', v_plans_cnt, v_priority_cnt, v_improved_cnt)
        END
      ),
      jsonb_build_object(
        'key', 'excellence',
        'title', 'High-Performer Culture',
        'weight', 15,
        'score_pct', v_p3,
        'evidence', format('%s Outstanding students (%s on stretch tracks)', v_out_cnt, v_out_rec)
      ),
      jsonb_build_object(
        'key', 'alignment',
        'title', 'Mutual Alignment (EDAS)',
        'weight', 20,
        'score_pct', v_p4,
        'evidence', format('EDAS %s%% (%s pulses) · %s student goals locked', v_edas_avg, v_pulse_cnt, v_goals_cnt)
      ),
      jsonb_build_object(
        'key', 'calendar',
        'title', 'Calendar Discipline',
        'weight', 15,
        'score_pct', v_p5,
        'evidence', format('%s/%s due milestones completed on schedule', v_cal_ontime, v_cal_due)
      )
    ),
    'edas_growth_courses', v_growth_rows
  );
END;
$$;

GRANT EXECUTE ON FUNCTION public.get_student_ia_checkpoints(uuid, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.get_student_stratification_for_cycle(uuid, uuid, uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.compute_vision_mission_scorecard(uuid, uuid) TO authenticated;

COMMIT;
