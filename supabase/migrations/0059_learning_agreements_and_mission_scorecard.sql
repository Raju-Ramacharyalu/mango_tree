-- =============================================================================
-- Migration 0059: Sprint G2 — Bilateral Expectation-Delivery Charters,
-- Student Personal Goals, Anonymous Alignment Pulses, Indirect CO Exit Survey RPC,
-- and Quantifiable Institutional Vision & Mission Scorecard
-- =============================================================================

BEGIN;

-- 1. Course Learning Agreements (Week-1 Faculty Deliverables + Mid-Sem Course Correction)
CREATE TABLE IF NOT EXISTS public.course_learning_agreements (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  institution_id uuid NOT NULL REFERENCES public.institutions(id) ON DELETE CASCADE,
  allocation_id uuid NOT NULL REFERENCES public.course_section_allocations(id) ON DELETE CASCADE,
  academic_year text NOT NULL,
  term text NOT NULL CHECK (term IN ('ODD', 'EVEN', 'SUMMER')),
  program_id uuid NOT NULL REFERENCES public.programs(id) ON DELETE CASCADE,
  course_id uuid NOT NULL REFERENCES public.course_catalog(id) ON DELETE RESTRICT,
  course_code text NOT NULL,
  semester_number integer NOT NULL,
  section_name text NOT NULL,
  staff_profile_id uuid NOT NULL REFERENCES public.staff_profiles(id) ON DELETE CASCADE,
  deliverables jsonb NOT NULL DEFAULT '[]'::jsonb,
  student_expectations_note text,
  mid_sem_course_correction text,
  mid_sem_correction_at timestamp with time zone,
  status text NOT NULL DEFAULT 'PUBLISHED' CHECK (status IN ('DRAFT', 'PUBLISHED', 'CLOSED')),
  created_by uuid REFERENCES auth.users(id),
  updated_by uuid REFERENCES auth.users(id),
  created_at timestamp with time zone NOT NULL DEFAULT timezone('utc'::text, now()),
  updated_at timestamp with time zone NOT NULL DEFAULT timezone('utc'::text, now()),
  UNIQUE (allocation_id)
);

CREATE INDEX IF NOT EXISTS idx_learning_agreements_inst_term
  ON public.course_learning_agreements (institution_id, academic_year, term, program_id, semester_number);

ALTER TABLE public.course_learning_agreements ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS learning_agreements_select ON public.course_learning_agreements;
CREATE POLICY learning_agreements_select ON public.course_learning_agreements
  FOR SELECT TO authenticated
  USING (public.is_platform_staff() OR public.is_institution_member(institution_id));

-- 2. Student Personal Semester Goals & Charter Acceptance
CREATE TABLE IF NOT EXISTS public.student_semester_goals (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  institution_id uuid NOT NULL REFERENCES public.institutions(id) ON DELETE CASCADE,
  student_id uuid NOT NULL REFERENCES public.students(id) ON DELETE CASCADE,
  academic_year text NOT NULL,
  term text NOT NULL CHECK (term IN ('ODD', 'EVEN', 'SUMMER')),
  target_sgpa numeric(4,2) CHECK (target_sgpa IS NULL OR target_sgpa BETWEEN 0 AND 10),
  target_attendance_pct numeric(5,2) CHECK (target_attendance_pct IS NULL OR target_attendance_pct BETWEEN 0 AND 100),
  backlogs_to_clear integer NOT NULL DEFAULT 0 CHECK (backlogs_to_clear >= 0),
  stretch_goal text,
  personal_commitment text,
  accepted_agreement_ids uuid[] NOT NULL DEFAULT '{}'::uuid[],
  created_at timestamp with time zone NOT NULL DEFAULT timezone('utc'::text, now()),
  updated_at timestamp with time zone NOT NULL DEFAULT timezone('utc'::text, now()),
  UNIQUE (institution_id, academic_year, term, student_id)
);

ALTER TABLE public.student_semester_goals ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS stu_sem_goals_select ON public.student_semester_goals;
CREATE POLICY stu_sem_goals_select ON public.student_semester_goals
  FOR SELECT TO authenticated
  USING (public.is_platform_staff() OR public.is_institution_member(institution_id));

-- 3. Anonymous Expectation-Delivery Alignment Pulses (Strictly hashed respondent_hash)
CREATE TABLE IF NOT EXISTS public.agreement_pulse_responses (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  institution_id uuid NOT NULL REFERENCES public.institutions(id) ON DELETE CASCADE,
  agreement_id uuid NOT NULL REFERENCES public.course_learning_agreements(id) ON DELETE CASCADE,
  pulse_phase text NOT NULL CHECK (pulse_phase IN ('MID_SEM', 'TERM_END')),
  respondent_hash text NOT NULL,
  item_ratings jsonb NOT NULL DEFAULT '{}'::jsonb,
  avg_alignment_score numeric(4,2) NOT NULL CHECK (avg_alignment_score BETWEEN 1 AND 4),
  student_self_accountability numeric(4,2) NOT NULL CHECK (student_self_accountability BETWEEN 1 AND 4),
  constructive_note text,
  submitted_at timestamp with time zone NOT NULL DEFAULT timezone('utc'::text, now()),
  UNIQUE (agreement_id, pulse_phase, respondent_hash)
);

CREATE INDEX IF NOT EXISTS idx_agreement_pulses_agreement
  ON public.agreement_pulse_responses (institution_id, agreement_id, pulse_phase);

ALTER TABLE public.agreement_pulse_responses ENABLE ROW LEVEL SECURITY;
-- No direct table SELECT for authenticated users; aggregated strictly through SECURITY DEFINER RPCs
REVOKE ALL ON public.agreement_pulse_responses FROM PUBLIC, anon, authenticated;

-- 4. Institutional Vision & Mission Statements
CREATE TABLE IF NOT EXISTS public.institution_vision_mission (
  institution_id uuid PRIMARY KEY REFERENCES public.institutions(id) ON DELETE CASCADE,
  vision_statement text NOT NULL,
  mission_statements text[] NOT NULL DEFAULT '{}'::text[],
  updated_by uuid REFERENCES auth.users(id),
  updated_at timestamp with time zone NOT NULL DEFAULT timezone('utc'::text, now())
);

ALTER TABLE public.institution_vision_mission ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS inst_vm_select ON public.institution_vision_mission;
CREATE POLICY inst_vm_select ON public.institution_vision_mission
  FOR SELECT TO authenticated
  USING (public.is_platform_staff() OR public.is_institution_member(institution_id));

DROP POLICY IF EXISTS inst_vm_write ON public.institution_vision_mission;
CREATE POLICY inst_vm_write ON public.institution_vision_mission
  FOR ALL TO authenticated
  USING (
    public.is_platform_admin() OR public.is_institution_admin(institution_id)
    OR public.has_institution_role(
      institution_id,
      ARRAY['PRINCIPAL_DIRECTOR', 'VICE_PRINCIPAL', 'EXAM_CONTROLLER', 'DEAN_ACADEMICS', 'MANAGEMENT_EXEC', 'TRUST_ADMIN']
    )
  )
  WITH CHECK (
    public.is_platform_admin() OR public.is_institution_admin(institution_id)
    OR public.has_institution_role(
      institution_id,
      ARRAY['PRINCIPAL_DIRECTOR', 'VICE_PRINCIPAL', 'EXAM_CONTROLLER', 'DEAN_ACADEMICS', 'MANAGEMENT_EXEC', 'TRUST_ADMIN']
    )
  );

-- Internal helper: resolve staff_profile_id for faculty portal (supports admin preview code)
CREATE OR REPLACE FUNCTION public._resolve_faculty_profile_id(
  p_institution_id uuid,
  p_preview_faculty_code text DEFAULT NULL
)
RETURNS uuid
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_staff_id uuid;
  v_can_preview boolean;
BEGIN
  v_can_preview := public.is_platform_admin()
    OR public.is_institution_admin(p_institution_id)
    OR public.has_institution_role(p_institution_id, ARRAY['PRINCIPAL_DIRECTOR', 'VICE_PRINCIPAL', 'EXAM_CONTROLLER', 'DEAN_ACADEMICS', 'HOD']);

  IF v_can_preview AND NULLIF(trim(COALESCE(p_preview_faculty_code, '')), '') IS NOT NULL THEN
    SELECT id INTO v_staff_id
    FROM public.staff_profiles
    WHERE institution_id = p_institution_id
      AND upper(trim(employee_code)) = upper(trim(p_preview_faculty_code))
      AND deleted_at IS NULL
    LIMIT 1;
    RETURN v_staff_id;
  END IF;

  SELECT id INTO v_staff_id
  FROM public.staff_profiles
  WHERE institution_id = p_institution_id
    AND user_id = auth.uid()
    AND deleted_at IS NULL
  LIMIT 1;

  IF v_staff_id IS NULL AND v_can_preview THEN
    SELECT sp.id INTO v_staff_id
    FROM public.staff_profiles sp
    WHERE sp.institution_id = p_institution_id AND sp.deleted_at IS NULL AND sp.is_active = true
      AND EXISTS (SELECT 1 FROM public.course_section_allocations a WHERE a.staff_profile_id = sp.id AND a.is_active = true)
    ORDER BY sp.full_name ASC
    LIMIT 1;
  END IF;

  RETURN v_staff_id;
END;
$$;

REVOKE ALL ON FUNCTION public._resolve_faculty_profile_id(uuid, text) FROM PUBLIC, anon, authenticated;

-- Internal helper: resolve student_id for student portal (supports admin preview USN)
CREATE OR REPLACE FUNCTION public._resolve_student_portal_id(
  p_institution_id uuid,
  p_preview_usn text DEFAULT NULL
)
RETURNS uuid
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_stu_id uuid;
  v_can_preview boolean;
BEGIN
  v_can_preview := public.is_platform_admin()
    OR public.is_institution_admin(p_institution_id)
    OR public.has_institution_role(p_institution_id, ARRAY['PRINCIPAL_DIRECTOR', 'VICE_PRINCIPAL', 'EXAM_CONTROLLER', 'DEAN_ACADEMICS', 'HOD', 'FRONT_OFFICE']);

  IF v_can_preview AND NULLIF(trim(COALESCE(p_preview_usn, '')), '') IS NOT NULL THEN
    SELECT id INTO v_stu_id
    FROM public.students
    WHERE institution_id = p_institution_id
      AND upper(trim(registration_number)) = upper(trim(p_preview_usn))
      AND deleted_at IS NULL
    LIMIT 1;
    RETURN v_stu_id;
  END IF;

  SELECT id INTO v_stu_id
  FROM public.students
  WHERE institution_id = p_institution_id
    AND user_id = auth.uid()
    AND deleted_at IS NULL
  LIMIT 1;

  IF v_stu_id IS NULL AND v_can_preview THEN
    SELECT s.id INTO v_stu_id
    FROM public.students s
    JOIN public.student_enrollments se ON se.student_id = s.id AND se.is_current = true
    WHERE s.institution_id = p_institution_id AND s.deleted_at IS NULL AND se.enrollment_status = 'ACTIVE'
    ORDER BY s.registration_number ASC
    LIMIT 1;
  END IF;

  RETURN v_stu_id;
END;
$$;

REVOKE ALL ON FUNCTION public._resolve_student_portal_id(uuid, text) FROM PUBLIC, anon, authenticated;

-- =============================================================================
-- RPC 1: Faculty Portal — Get Class Charters & Private Alignment Mirror
-- =============================================================================
CREATE OR REPLACE FUNCTION public.get_faculty_learning_agreements(
  p_institution_id uuid,
  p_preview_faculty_code text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_staff_id uuid;
  v_result jsonb;
BEGIN
  IF auth.uid() IS NULL OR NOT (public.is_platform_staff() OR public.is_institution_member(p_institution_id)) THEN
    RAISE EXCEPTION 'Unauthorized';
  END IF;

  v_staff_id := public._resolve_faculty_profile_id(p_institution_id, p_preview_faculty_code);
  IF v_staff_id IS NULL THEN
    RETURN '[]'::jsonb;
  END IF;

  SELECT COALESCE(jsonb_agg(
    jsonb_build_object(
      'allocation_id', a.id,
      'agreement_id', ag.id,
      'academic_year', a.academic_year,
      'term', a.term,
      'course_code', a.course_code,
      'course_title', cc.title,
      'program_code', p.code,
      'semester_number', a.semester_number,
      'section_name', a.section_name,
      'deliverables', COALESCE(ag.deliverables, '[]'::jsonb),
      'student_expectations_note', ag.student_expectations_note,
      'mid_sem_course_correction', ag.mid_sem_course_correction,
      'mid_sem_correction_at', ag.mid_sem_correction_at,
      'status', COALESCE(ag.status, 'DRAFT'),
      'accepted_students_count', COALESCE((
        SELECT COUNT(*) FROM public.student_semester_goals g
        WHERE g.institution_id = p_institution_id
          AND ag.id IS NOT NULL
          AND ag.id = ANY(g.accepted_agreement_ids)
      ), 0),
      'mid_sem_responses', COALESCE((
        SELECT COUNT(*) FROM public.agreement_pulse_responses r
        WHERE r.agreement_id = ag.id AND r.pulse_phase = 'MID_SEM'
      ), 0),
      'mid_sem_edas_pct', (
        SELECT round((AVG(r.avg_alignment_score) / 4.0 * 100.0)::numeric, 1)
        FROM public.agreement_pulse_responses r
        WHERE r.agreement_id = ag.id AND r.pulse_phase = 'MID_SEM'
      ),
      'mid_sem_self_acc_pct', (
        SELECT round((AVG(r.student_self_accountability) / 4.0 * 100.0)::numeric, 1)
        FROM public.agreement_pulse_responses r
        WHERE r.agreement_id = ag.id AND r.pulse_phase = 'MID_SEM'
      ),
      'term_end_responses', COALESCE((
        SELECT COUNT(*) FROM public.agreement_pulse_responses r
        WHERE r.agreement_id = ag.id AND r.pulse_phase = 'TERM_END'
      ), 0),
      'term_end_edas_pct', (
        SELECT round((AVG(r.avg_alignment_score) / 4.0 * 100.0)::numeric, 1)
        FROM public.agreement_pulse_responses r
        WHERE r.agreement_id = ag.id AND r.pulse_phase = 'TERM_END'
      ),
      'term_end_self_acc_pct', (
        SELECT round((AVG(r.student_self_accountability) / 4.0 * 100.0)::numeric, 1)
        FROM public.agreement_pulse_responses r
        WHERE r.agreement_id = ag.id AND r.pulse_phase = 'TERM_END'
      ),
      'item_breakdown', COALESCE((
        SELECT jsonb_agg(
          jsonb_build_object(
            'item_id', elem->>'id',
            'mid_sem_pct', (
              SELECT round((AVG((r.item_ratings->>(elem->>'id'))::numeric) / 4.0 * 100.0)::numeric, 1)
              FROM public.agreement_pulse_responses r
              WHERE r.agreement_id = ag.id AND r.pulse_phase = 'MID_SEM'
                AND (r.item_ratings->>(elem->>'id')) ~ '^[0-9]+(\.[0-9]+)?$'
            ),
            'term_end_pct', (
              SELECT round((AVG((r.item_ratings->>(elem->>'id'))::numeric) / 4.0 * 100.0)::numeric, 1)
              FROM public.agreement_pulse_responses r
              WHERE r.agreement_id = ag.id AND r.pulse_phase = 'TERM_END'
                AND (r.item_ratings->>(elem->>'id')) ~ '^[0-9]+(\.[0-9]+)?$'
            )
          )
        )
        FROM jsonb_array_elements(COALESCE(ag.deliverables, '[]'::jsonb)) elem
      ), '[]'::jsonb)
    ) ORDER BY a.academic_year DESC, a.semester_number ASC, a.course_code ASC
  ), '[]'::jsonb)
  INTO v_result
  FROM public.course_section_allocations a
  JOIN public.course_catalog cc ON cc.id = a.course_id
  JOIN public.programs p ON p.id = a.program_id
  LEFT JOIN public.course_learning_agreements ag ON ag.allocation_id = a.id
  WHERE a.institution_id = p_institution_id
    AND a.staff_profile_id = v_staff_id
    AND a.is_active = true;

  RETURN v_result;
END;
$$;

-- =============================================================================
-- RPC 2: Faculty Portal — Upsert Learning Charter & Course Correction
-- =============================================================================
CREATE OR REPLACE FUNCTION public.upsert_course_learning_agreement_atomic(
  p_institution_id uuid,
  p_allocation_id uuid,
  p_deliverables jsonb,
  p_student_expectations_note text DEFAULT NULL,
  p_mid_sem_course_correction text DEFAULT NULL,
  p_preview_faculty_code text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_staff_id uuid;
  v_alloc record;
  v_id uuid;
BEGIN
  v_staff_id := public._resolve_faculty_profile_id(p_institution_id, p_preview_faculty_code);

  SELECT * INTO v_alloc
  FROM public.course_section_allocations
  WHERE id = p_allocation_id AND institution_id = p_institution_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Course allocation not found.';
  END IF;

  IF v_alloc.staff_profile_id <> v_staff_id AND NOT (
    public.is_platform_admin() OR public.is_institution_admin(p_institution_id)
    OR public.has_institution_role(p_institution_id, ARRAY['PRINCIPAL_DIRECTOR', 'DEAN_ACADEMICS', 'HOD'])
  ) THEN
    RAISE EXCEPTION 'Unauthorized to edit this course learning charter.';
  END IF;

  INSERT INTO public.course_learning_agreements (
    institution_id, allocation_id, academic_year, term, program_id, course_id, course_code,
    semester_number, section_name, staff_profile_id, deliverables, student_expectations_note,
    mid_sem_course_correction, mid_sem_correction_at, status, created_by, updated_by
  ) VALUES (
    p_institution_id, v_alloc.id, v_alloc.academic_year, v_alloc.term, v_alloc.program_id,
    v_alloc.course_id, v_alloc.course_code, v_alloc.semester_number, v_alloc.section_name,
    v_alloc.staff_profile_id, COALESCE(p_deliverables, '[]'::jsonb), p_student_expectations_note,
    p_mid_sem_course_correction,
    CASE WHEN NULLIF(trim(COALESCE(p_mid_sem_course_correction, '')), '') IS NOT NULL THEN timezone('utc'::text, now()) ELSE NULL END,
    'PUBLISHED', auth.uid(), auth.uid()
  )
  ON CONFLICT (allocation_id) DO UPDATE SET
    deliverables = EXCLUDED.deliverables,
    student_expectations_note = EXCLUDED.student_expectations_note,
    mid_sem_course_correction = EXCLUDED.mid_sem_course_correction,
    mid_sem_correction_at = CASE
      WHEN NULLIF(trim(COALESCE(EXCLUDED.mid_sem_course_correction, '')), '') IS NOT NULL
        THEN COALESCE(public.course_learning_agreements.mid_sem_correction_at, timezone('utc'::text, now()))
      ELSE NULL
    END,
    status = 'PUBLISHED',
    updated_by = auth.uid(),
    updated_at = timezone('utc'::text, now())
  RETURNING id INTO v_id;

  RETURN jsonb_build_object('agreement_id', v_id);
END;
$$;

-- =============================================================================
-- RPC 3: Student Portal — Get Personal Goals, Course Charters & Exit Courses
-- =============================================================================
CREATE OR REPLACE FUNCTION public.get_student_growth_context(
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
  v_enr record;
  v_ay text;
  v_term text := 'ODD';
  v_cycle record;
  v_goal jsonb := NULL;
  v_agreements jsonb := '[]'::jsonb;
  v_exit_courses jsonb := '[]'::jsonb;
  v_sem_num integer := 1;
  v_sec_name text := NULL;
BEGIN
  IF auth.uid() IS NULL OR NOT (public.is_platform_staff() OR public.is_institution_member(p_institution_id)) THEN
    RAISE EXCEPTION 'Unauthorized';
  END IF;

  v_stu_id := public._resolve_student_portal_id(p_institution_id, p_preview_usn);
  IF v_stu_id IS NULL THEN
    RETURN NULL;
  END IF;

  SELECT se.program_id, se.current_period_id, se.academic_section_id,
         COALESCE(ap.sequence_number, 1) AS sem_no, sec.section_name
  INTO v_enr
  FROM public.student_enrollments se
  LEFT JOIN public.academic_periods ap ON ap.id = se.current_period_id
  LEFT JOIN public.academic_sections sec ON sec.id = se.academic_section_id
  WHERE se.institution_id = p_institution_id AND se.student_id = v_stu_id
  ORDER BY se.is_current DESC, se.created_at DESC
  LIMIT 1;

  v_sem_num := COALESCE(v_enr.sem_no, 1);
  v_sec_name := v_enr.section_name;

  SELECT id, code, academic_year INTO v_cycle
  FROM public.exam_cycles
  WHERE institution_id = p_institution_id AND deleted_at IS NULL
  ORDER BY is_default_active DESC, created_at DESC
  LIMIT 1;

  v_ay := COALESCE(
    (SELECT trim(both '"' from setting_value::text) FROM public.institution_settings
     WHERE institution_id = p_institution_id AND setting_key = 'active_academic_year' LIMIT 1),
    v_cycle.academic_year,
    '2026-27'
  );
  v_term := CASE WHEN v_sem_num % 2 = 0 THEN 'EVEN' ELSE 'ODD' END;

  SELECT jsonb_build_object(
    'target_sgpa', g.target_sgpa,
    'target_attendance_pct', g.target_attendance_pct,
    'backlogs_to_clear', g.backlogs_to_clear,
    'stretch_goal', g.stretch_goal,
    'personal_commitment', g.personal_commitment,
    'accepted_agreement_ids', g.accepted_agreement_ids
  )
  INTO v_goal
  FROM public.student_semester_goals g
  WHERE g.institution_id = p_institution_id AND g.student_id = v_stu_id
    AND g.academic_year = v_ay AND g.term = v_term
  LIMIT 1;

  SELECT COALESCE(jsonb_agg(
    jsonb_build_object(
      'id', ag.id,
      'course_code', ag.course_code,
      'course_title', cc.title,
      'faculty_name', sp.full_name,
      'section_name', ag.section_name,
      'deliverables', ag.deliverables,
      'student_expectations_note', ag.student_expectations_note,
      'mid_sem_course_correction', ag.mid_sem_course_correction,
      'has_mid_sem_submitted', EXISTS (
        SELECT 1 FROM public.agreement_pulse_responses r
        WHERE r.agreement_id = ag.id AND r.pulse_phase = 'MID_SEM'
          AND r.respondent_hash = md5(v_stu_id::text || ':' || ag.id::text || ':mt_anon_salt')
      ),
      'has_term_end_submitted', EXISTS (
        SELECT 1 FROM public.agreement_pulse_responses r
        WHERE r.agreement_id = ag.id AND r.pulse_phase = 'TERM_END'
          AND r.respondent_hash = md5(v_stu_id::text || ':' || ag.id::text || ':mt_anon_salt')
      )
    ) ORDER BY ag.course_code ASC
  ), '[]'::jsonb)
  INTO v_agreements
  FROM public.course_learning_agreements ag
  JOIN public.course_catalog cc ON cc.id = ag.course_id
  JOIN public.staff_profiles sp ON sp.id = ag.staff_profile_id
  WHERE ag.institution_id = p_institution_id
    AND ag.status = 'PUBLISHED'
    AND (v_enr.program_id IS NULL OR ag.program_id = v_enr.program_id)
    AND ag.semester_number = v_sem_num
    AND (v_sec_name IS NULL OR upper(trim(ag.section_name)) = upper(trim(v_sec_name)));

  IF v_cycle.id IS NOT NULL THEN
    SELECT COALESCE(jsonb_agg(
      jsonb_build_object(
        'course_id', sub.course_id,
        'course_code', sub.course_code,
        'course_title', sub.course_title,
        'submitted_confidence', ces.confidence_level
      ) ORDER BY sub.course_code ASC
    ), '[]'::jsonb)
    INTO v_exit_courses
    FROM (
      SELECT DISTINCT rc.course_id, cc.course_code, cc.title AS course_title
      FROM public.exam_registration_courses rc
      JOIN public.course_catalog cc ON cc.id = rc.course_id
      WHERE rc.institution_id = p_institution_id AND rc.exam_cycle_id = v_cycle.id AND rc.student_id = v_stu_id
      UNION
      SELECT DISTINCT acr.course_id, cc.course_code, cc.title AS course_title
      FROM public.academic_course_registrations acr
      JOIN public.course_catalog cc ON cc.id = acr.course_id
      WHERE acr.institution_id = p_institution_id AND acr.student_id = v_stu_id AND acr.academic_year = v_ay AND acr.status = 'ACTIVE'
    ) sub
    LEFT JOIN public.course_exit_surveys ces
      ON ces.exam_cycle_id = v_cycle.id AND ces.course_id = sub.course_id AND ces.student_id = v_stu_id AND ces.co_code = 'OVERALL';
  END IF;

  RETURN jsonb_build_object(
    'student_id', v_stu_id,
    'academic_year', v_ay,
    'term', v_term,
    'active_cycle_id', v_cycle.id,
    'active_cycle_code', v_cycle.code,
    'goal', v_goal,
    'agreements', v_agreements,
    'exit_courses', v_exit_courses
  );
END;
$$;

-- =============================================================================
-- RPC 4: Student Portal — Upsert Personal Semester Goals & Accept Charters
-- =============================================================================
CREATE OR REPLACE FUNCTION public.upsert_student_semester_goal_atomic(
  p_institution_id uuid,
  p_preview_usn text DEFAULT NULL,
  p_target_sgpa numeric DEFAULT NULL,
  p_target_attendance_pct numeric DEFAULT NULL,
  p_backlogs_to_clear integer DEFAULT 0,
  p_stretch_goal text DEFAULT NULL,
  p_personal_commitment text DEFAULT NULL,
  p_accepted_agreement_ids uuid[] DEFAULT '{}'::uuid[]
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_stu_id uuid;
  v_ay text;
  v_term text := 'ODD';
  v_sem integer := 1;
BEGIN
  v_stu_id := public._resolve_student_portal_id(p_institution_id, p_preview_usn);
  IF v_stu_id IS NULL THEN RAISE EXCEPTION 'Student profile not found.'; END IF;

  SELECT COALESCE(ap.sequence_number, 1) INTO v_sem
  FROM public.student_enrollments se
  LEFT JOIN public.academic_periods ap ON ap.id = se.current_period_id
  WHERE se.institution_id = p_institution_id AND se.student_id = v_stu_id
  ORDER BY se.is_current DESC, se.created_at DESC LIMIT 1;

  v_ay := COALESCE(
    (SELECT trim(both '"' from setting_value::text) FROM public.institution_settings
     WHERE institution_id = p_institution_id AND setting_key = 'active_academic_year' LIMIT 1),
    '2026-27'
  );
  v_term := CASE WHEN COALESCE(v_sem, 1) % 2 = 0 THEN 'EVEN' ELSE 'ODD' END;

  INSERT INTO public.student_semester_goals (
    institution_id, student_id, academic_year, term, target_sgpa, target_attendance_pct,
    backlogs_to_clear, stretch_goal, personal_commitment, accepted_agreement_ids
  ) VALUES (
    p_institution_id, v_stu_id, v_ay, v_term, p_target_sgpa, p_target_attendance_pct,
    GREATEST(0, COALESCE(p_backlogs_to_clear, 0)), p_stretch_goal, p_personal_commitment,
    COALESCE(p_accepted_agreement_ids, '{}'::uuid[])
  )
  ON CONFLICT (institution_id, academic_year, term, student_id) DO UPDATE SET
    target_sgpa = EXCLUDED.target_sgpa,
    target_attendance_pct = EXCLUDED.target_attendance_pct,
    backlogs_to_clear = EXCLUDED.backlogs_to_clear,
    stretch_goal = EXCLUDED.stretch_goal,
    personal_commitment = EXCLUDED.personal_commitment,
    accepted_agreement_ids = EXCLUDED.accepted_agreement_ids,
    updated_at = timezone('utc'::text, now());

  RETURN jsonb_build_object('ok', true);
END;
$$;

-- =============================================================================
-- RPC 5: Student Portal — Submit Anonymous Alignment Pulse
-- =============================================================================
CREATE OR REPLACE FUNCTION public.submit_agreement_alignment_pulse_atomic(
  p_institution_id uuid,
  p_agreement_id uuid,
  p_pulse_phase text,
  p_item_ratings jsonb,
  p_student_self_accountability numeric,
  p_constructive_note text DEFAULT NULL,
  p_preview_usn text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_stu_id uuid;
  v_hash text;
  v_avg numeric(4,2);
BEGIN
  v_stu_id := public._resolve_student_portal_id(p_institution_id, p_preview_usn);
  IF v_stu_id IS NULL THEN RAISE EXCEPTION 'Student profile not found.'; END IF;

  IF p_pulse_phase NOT IN ('MID_SEM', 'TERM_END') THEN
    RAISE EXCEPTION 'Invalid pulse phase.';
  END IF;

  SELECT round(AVG(val::numeric), 2)
  INTO v_avg
  FROM jsonb_each_text(COALESCE(p_item_ratings, '{}'::jsonb)) AS kv(k, val)
  WHERE val ~ '^[0-9]+(\.[0-9]+)?$' AND val::numeric BETWEEN 1 AND 4;

  IF v_avg IS NULL THEN
    RAISE EXCEPTION 'Provide at least one rating between 1 and 4.';
  END IF;

  v_hash := md5(v_stu_id::text || ':' || p_agreement_id::text || ':mt_anon_salt');

  INSERT INTO public.agreement_pulse_responses (
    institution_id, agreement_id, pulse_phase, respondent_hash,
    item_ratings, avg_alignment_score, student_self_accountability, constructive_note
  ) VALUES (
    p_institution_id, p_agreement_id, p_pulse_phase, v_hash,
    p_item_ratings, v_avg,
    LEAST(4, GREATEST(1, COALESCE(p_student_self_accountability, 3))),
    NULLIF(trim(COALESCE(p_constructive_note, '')), '')
  )
  ON CONFLICT (agreement_id, pulse_phase, respondent_hash) DO UPDATE SET
    item_ratings = EXCLUDED.item_ratings,
    avg_alignment_score = EXCLUDED.avg_alignment_score,
    student_self_accountability = EXCLUDED.student_self_accountability,
    constructive_note = EXCLUDED.constructive_note,
    submitted_at = timezone('utc'::text, now());

  RETURN jsonb_build_object('ok', true, 'avg_alignment_score', v_avg);
END;
$$;

-- =============================================================================
-- RPC 6: Student Portal — Submit Indirect CO Course Exit Confidence
-- =============================================================================
CREATE OR REPLACE FUNCTION public.submit_student_course_exit_survey_atomic(
  p_institution_id uuid,
  p_exam_cycle_id uuid,
  p_course_id uuid,
  p_confidence_level numeric,
  p_preview_usn text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_stu_id uuid;
BEGIN
  v_stu_id := public._resolve_student_portal_id(p_institution_id, p_preview_usn);
  IF v_stu_id IS NULL THEN RAISE EXCEPTION 'Student profile not found.'; END IF;

  INSERT INTO public.course_exit_surveys (
    institution_id, exam_cycle_id, course_id, student_id, co_code, confidence_level
  ) VALUES (
    p_institution_id, p_exam_cycle_id, p_course_id, v_stu_id, 'OVERALL',
    LEAST(3, GREATEST(1, COALESCE(p_confidence_level, 2)))
  )
  ON CONFLICT (exam_cycle_id, course_id, student_id, co_code) DO UPDATE SET
    confidence_level = EXCLUDED.confidence_level,
    created_at = timezone('utc'::text, now());

  RETURN jsonb_build_object('ok', true);
END;
$$;

-- =============================================================================
-- RPC 7: Quantifiable Institutional Vision & Mission Scorecard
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

  -- Pillar 1: Academic & Outcome Excellence (OBE CO-PO + First-Attempt Pass %)
  IF v_cycle.id IS NOT NULL THEN
    v_obe := public.compute_cycle_obe_copo_analytics(p_institution_id, v_cycle.id, NULL);
    SELECT
      COALESCE(round(AVG(((elem->>'final_level')::numeric / 3.0) * 100.0), 1), 0),
      COALESCE(round(AVG((elem->>'pass_pct')::numeric), 1), 0)
    INTO v_avg_co_pct, v_pass_rate
    FROM jsonb_array_elements(COALESCE(v_obe->'courses', '[]'::jsonb)) elem;
    v_p1 := round((v_avg_co_pct * 0.60 + v_pass_rate * 0.40)::numeric, 1);

    -- Pillars 2 & 3: Student Uplift & High-Performer Culture
    v_strat := public.get_student_stratification_for_cycle(p_institution_id, v_cycle.id, NULL);
    v_total_stu := COALESCE((v_strat->'summary'->>'total')::integer, 0);
    v_priority_cnt := COALESCE((v_strat->'summary'->>'priority_support')::integer, 0);
    v_out_cnt := COALESCE((v_strat->'summary'->>'outstanding')::integer, 0);
    v_plans_cnt := COALESCE((v_strat->'summary'->>'active_plans')::integer, 0);
    v_improved_cnt := COALESCE((v_strat->'summary'->>'improved_count')::integer, 0);

    IF v_priority_cnt > 0 THEN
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

  -- Pillar 4: Mutual Accountability & Expectation-Delivery Alignment (EDAS + Student Goals)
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

  -- Pillar 5: Academic Calendar Adherence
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

  -- Constructive Expectation-Delivery Growth table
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
        'evidence', format('%s/%s Priority students mentored · %s improved', v_plans_cnt, v_priority_cnt, v_improved_cnt)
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

GRANT EXECUTE ON FUNCTION public.get_faculty_learning_agreements(uuid, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.upsert_course_learning_agreement_atomic(uuid, uuid, jsonb, text, text, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.get_student_growth_context(uuid, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.upsert_student_semester_goal_atomic(uuid, text, numeric, numeric, integer, text, text, uuid[]) TO authenticated;
GRANT EXECUTE ON FUNCTION public.submit_agreement_alignment_pulse_atomic(uuid, uuid, text, jsonb, numeric, text, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.submit_student_course_exit_survey_atomic(uuid, uuid, uuid, numeric, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.compute_vision_mission_scorecard(uuid, uuid) TO authenticated;

COMMIT;
