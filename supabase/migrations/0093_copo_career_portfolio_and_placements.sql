-- ============================================================================
-- Migration 0093: Student Living Career Portfolio (Sem 1->8), Verified CO-PO
-- Competency Profile & Recruiter Placement Matcher (NAAC Criterion 5)
-- 100% multi-tenant, idempotent, zero institution hardcoding.
-- ============================================================================

BEGIN;

-- ----------------------------------------------------------------------------
-- 1. Student Career Profiles (Headline, Track, Core Skills & Verified Links)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.student_career_profiles (
  student_id uuid PRIMARY KEY REFERENCES public.students(id) ON DELETE CASCADE,
  institution_id uuid NOT NULL REFERENCES public.institutions(id) ON DELETE CASCADE,
  headline text,
  career_track text NOT NULL DEFAULT 'UNDECIDED' CHECK (
    career_track IN (
      'SOFTWARE',
      'CORE_ENGINEERING',
      'DATA_AI',
      'EMBEDDED_IOT',
      'HIGHER_STUDIES',
      'MANAGEMENT',
      'ENTREPRENEURSHIP',
      'UNDECIDED'
    )
  ),
  skills text[] NOT NULL DEFAULT '{}'::text[],
  github_url text,
  linkedin_url text,
  portfolio_url text,
  coding_profile_url text,
  open_to_internships boolean NOT NULL DEFAULT true,
  open_to_placements boolean NOT NULL DEFAULT true,
  updated_by uuid REFERENCES auth.users(id),
  created_at timestamptz NOT NULL DEFAULT timezone('utc'::text, now()),
  updated_at timestamptz NOT NULL DEFAULT timezone('utc'::text, now())
);

CREATE INDEX IF NOT EXISTS idx_student_career_profiles_inst
  ON public.student_career_profiles (institution_id, career_track);

ALTER TABLE public.student_career_profiles ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS student_career_profiles_select ON public.student_career_profiles;
CREATE POLICY student_career_profiles_select ON public.student_career_profiles
  FOR SELECT TO authenticated
  USING (public.is_platform_staff() OR public.is_institution_member(institution_id));

DROP POLICY IF EXISTS student_career_profiles_lead_write ON public.student_career_profiles;
CREATE POLICY student_career_profiles_lead_write ON public.student_career_profiles
  FOR ALL TO authenticated
  USING (
    public.is_platform_admin()
    OR public.is_institution_admin(institution_id)
    OR public.has_institution_role(
      institution_id,
      ARRAY[
        'PRINCIPAL_DIRECTOR', 'VICE_PRINCIPAL', 'DEAN_ACADEMICS', 'DEAN_FIRST_YEAR',
        'HOD', 'DEPT_ADMIN', 'DEPT_COORDINATOR', 'ACADEMIC_ADMIN', 'HR_COORDINATOR'
      ]
    )
  )
  WITH CHECK (
    public.is_platform_admin()
    OR public.is_institution_admin(institution_id)
    OR public.has_institution_role(
      institution_id,
      ARRAY[
        'PRINCIPAL_DIRECTOR', 'VICE_PRINCIPAL', 'DEAN_ACADEMICS', 'DEAN_FIRST_YEAR',
        'HOD', 'DEPT_ADMIN', 'DEPT_COORDINATOR', 'ACADEMIC_ADMIN', 'HR_COORDINATOR'
      ]
    )
  );

DROP POLICY IF EXISTS student_career_profiles_self_write ON public.student_career_profiles;
CREATE POLICY student_career_profiles_self_write ON public.student_career_profiles
  FOR ALL TO authenticated
  USING (
    EXISTS (
      SELECT 1
      FROM public.students s
      LEFT JOIN public.user_profiles up ON up.id = auth.uid()
      WHERE s.id = student_career_profiles.student_id
        AND s.institution_id = student_career_profiles.institution_id
        AND s.deleted_at IS NULL
        AND (
          s.user_id = auth.uid()
          OR (up.email IS NOT NULL AND lower(trim(COALESCE(s.email, ''))) = lower(trim(up.email)))
        )
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1
      FROM public.students s
      LEFT JOIN public.user_profiles up ON up.id = auth.uid()
      WHERE s.id = student_career_profiles.student_id
        AND s.institution_id = student_career_profiles.institution_id
        AND s.deleted_at IS NULL
        AND (
          s.user_id = auth.uid()
          OR (up.email IS NOT NULL AND lower(trim(COALESCE(s.email, ''))) = lower(trim(up.email)))
        )
    )
  );

-- ----------------------------------------------------------------------------
-- 2. Living Journey Achievements Ledger (Projects, Internships, Certs, Hackathons)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.student_career_achievements (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  institution_id uuid NOT NULL REFERENCES public.institutions(id) ON DELETE CASCADE,
  student_id uuid NOT NULL REFERENCES public.students(id) ON DELETE CASCADE,
  category text NOT NULL CHECK (
    category IN (
      'PROJECT',
      'INTERNSHIP',
      'CERTIFICATION',
      'HACKATHON',
      'PUBLICATION',
      'LEADERSHIP',
      'COMPETITION'
    )
  ),
  semester_number integer NOT NULL DEFAULT 1 CHECK (semester_number BETWEEN 1 AND 12),
  title text NOT NULL,
  organization_or_platform text,
  role_or_outcome text,
  start_date date,
  end_date date,
  skills_used text[] NOT NULL DEFAULT '{}'::text[],
  mapped_outcomes text[] NOT NULL DEFAULT '{}'::text[],
  proof_url text,
  summary text,
  verification_status text NOT NULL DEFAULT 'SELF_DECLARED' CHECK (
    verification_status IN ('SELF_DECLARED', 'VERIFIED', 'NEEDS_INFO')
  ),
  verified_by uuid REFERENCES auth.users(id),
  verified_at timestamptz,
  verifier_note text,
  created_by uuid REFERENCES auth.users(id),
  updated_by uuid REFERENCES auth.users(id),
  created_at timestamptz NOT NULL DEFAULT timezone('utc'::text, now()),
  updated_at timestamptz NOT NULL DEFAULT timezone('utc'::text, now())
);

CREATE INDEX IF NOT EXISTS idx_student_achievements_inst_stu
  ON public.student_career_achievements (institution_id, student_id, semester_number DESC, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_student_achievements_inst_status
  ON public.student_career_achievements (institution_id, verification_status, created_at DESC);

ALTER TABLE public.student_career_achievements ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS student_achievements_select ON public.student_career_achievements;
CREATE POLICY student_achievements_select ON public.student_career_achievements
  FOR SELECT TO authenticated
  USING (public.is_platform_staff() OR public.is_institution_member(institution_id));

DROP POLICY IF EXISTS student_achievements_staff_write ON public.student_career_achievements;
CREATE POLICY student_achievements_staff_write ON public.student_career_achievements
  FOR ALL TO authenticated
  USING (
    public.is_platform_admin()
    OR public.is_institution_admin(institution_id)
    OR public.has_institution_role(
      institution_id,
      ARRAY[
        'PRINCIPAL_DIRECTOR', 'VICE_PRINCIPAL', 'DEAN_ACADEMICS', 'DEAN_FIRST_YEAR',
        'HOD', 'DEPT_ADMIN', 'DEPT_COORDINATOR', 'FACULTY', 'ACADEMIC_ADMIN', 'HR_COORDINATOR'
      ]
    )
  )
  WITH CHECK (
    public.is_platform_admin()
    OR public.is_institution_admin(institution_id)
    OR public.has_institution_role(
      institution_id,
      ARRAY[
        'PRINCIPAL_DIRECTOR', 'VICE_PRINCIPAL', 'DEAN_ACADEMICS', 'DEAN_FIRST_YEAR',
        'HOD', 'DEPT_ADMIN', 'DEPT_COORDINATOR', 'FACULTY', 'ACADEMIC_ADMIN', 'HR_COORDINATOR'
      ]
    )
  );

DROP POLICY IF EXISTS student_achievements_self_insert ON public.student_career_achievements;
CREATE POLICY student_achievements_self_insert ON public.student_career_achievements
  FOR INSERT TO authenticated
  WITH CHECK (
    verification_status = 'SELF_DECLARED'
    AND EXISTS (
      SELECT 1
      FROM public.students s
      LEFT JOIN public.user_profiles up ON up.id = auth.uid()
      WHERE s.id = student_career_achievements.student_id
        AND s.institution_id = student_career_achievements.institution_id
        AND s.deleted_at IS NULL
        AND (
          s.user_id = auth.uid()
          OR (up.email IS NOT NULL AND lower(trim(COALESCE(s.email, ''))) = lower(trim(up.email)))
        )
    )
  );

DROP POLICY IF EXISTS student_achievements_self_update ON public.student_career_achievements;
CREATE POLICY student_achievements_self_update ON public.student_career_achievements
  FOR UPDATE TO authenticated
  USING (
    verification_status <> 'VERIFIED'
    AND EXISTS (
      SELECT 1
      FROM public.students s
      LEFT JOIN public.user_profiles up ON up.id = auth.uid()
      WHERE s.id = student_career_achievements.student_id
        AND s.institution_id = student_career_achievements.institution_id
        AND s.deleted_at IS NULL
        AND (
          s.user_id = auth.uid()
          OR (up.email IS NOT NULL AND lower(trim(COALESCE(s.email, ''))) = lower(trim(up.email)))
        )
    )
  )
  WITH CHECK (
    verification_status = 'SELF_DECLARED'
    AND EXISTS (
      SELECT 1
      FROM public.students s
      LEFT JOIN public.user_profiles up ON up.id = auth.uid()
      WHERE s.id = student_career_achievements.student_id
        AND s.institution_id = student_career_achievements.institution_id
        AND s.deleted_at IS NULL
        AND (
          s.user_id = auth.uid()
          OR (up.email IS NOT NULL AND lower(trim(COALESCE(s.email, ''))) = lower(trim(up.email)))
        )
    )
  );

DROP POLICY IF EXISTS student_achievements_self_delete ON public.student_career_achievements;
CREATE POLICY student_achievements_self_delete ON public.student_career_achievements
  FOR DELETE TO authenticated
  USING (
    verification_status <> 'VERIFIED'
    AND EXISTS (
      SELECT 1
      FROM public.students s
      LEFT JOIN public.user_profiles up ON up.id = auth.uid()
      WHERE s.id = student_career_achievements.student_id
        AND s.institution_id = student_career_achievements.institution_id
        AND s.deleted_at IS NULL
        AND (
          s.user_id = auth.uid()
          OR (up.email IS NOT NULL AND lower(trim(COALESCE(s.email, ''))) = lower(trim(up.email)))
        )
    )
  );

-- ----------------------------------------------------------------------------
-- 3. Placement & Internship Drives (CO-PO Competency Criteria + Share Token)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.placement_drives (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  institution_id uuid NOT NULL REFERENCES public.institutions(id) ON DELETE CASCADE,
  drive_code text NOT NULL,
  academic_year text NOT NULL DEFAULT '2026-27',
  company_name text NOT NULL,
  role_title text NOT NULL,
  drive_type text NOT NULL DEFAULT 'FULL_TIME' CHECK (
    drive_type IN ('FULL_TIME', 'INTERNSHIP', 'INTERNSHIP_PLUS_PPO')
  ),
  ctc_lpa numeric(6,2) CHECK (ctc_lpa IS NULL OR ctc_lpa >= 0),
  stipend_monthly numeric(10,2) CHECK (stipend_monthly IS NULL OR stipend_monthly >= 0),
  location text,
  eligible_branches text[] NOT NULL DEFAULT '{}'::text[],
  eligible_semesters integer[] NOT NULL DEFAULT ARRAY[7, 8],
  min_cgpa numeric(4,2) NOT NULL DEFAULT 6.0 CHECK (min_cgpa BETWEEN 0 AND 10),
  max_active_backlogs integer NOT NULL DEFAULT 0 CHECK (max_active_backlogs >= 0),
  target_outcomes text[] NOT NULL DEFAULT ARRAY['PO1', 'PO2', 'PO3', 'PO5'],
  required_skills text[] NOT NULL DEFAULT '{}'::text[],
  min_verified_projects integer NOT NULL DEFAULT 0 CHECK (min_verified_projects >= 0),
  drive_date date,
  registration_deadline date,
  status text NOT NULL DEFAULT 'OPEN' CHECK (
    status IN ('DRAFT', 'OPEN', 'SHORTLISTING', 'COMPLETED', 'CLOSED')
  ),
  recruiter_share_token text UNIQUE NOT NULL DEFAULT encode(extensions.gen_random_bytes(16), 'hex'),
  share_enabled boolean NOT NULL DEFAULT false,
  description text,
  created_by uuid REFERENCES auth.users(id),
  updated_by uuid REFERENCES auth.users(id),
  created_at timestamptz NOT NULL DEFAULT timezone('utc'::text, now()),
  updated_at timestamptz NOT NULL DEFAULT timezone('utc'::text, now()),
  UNIQUE (institution_id, drive_code)
);

CREATE INDEX IF NOT EXISTS idx_placement_drives_inst_status
  ON public.placement_drives (institution_id, status, drive_date DESC NULLS LAST, created_at DESC);

ALTER TABLE public.placement_drives ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS placement_drives_select ON public.placement_drives;
CREATE POLICY placement_drives_select ON public.placement_drives
  FOR SELECT TO authenticated
  USING (public.is_platform_staff() OR public.is_institution_member(institution_id));

DROP POLICY IF EXISTS placement_drives_write ON public.placement_drives;
CREATE POLICY placement_drives_write ON public.placement_drives
  FOR ALL TO authenticated
  USING (
    public.is_platform_admin()
    OR public.is_institution_admin(institution_id)
    OR public.has_institution_role(
      institution_id,
      ARRAY[
        'PRINCIPAL_DIRECTOR', 'VICE_PRINCIPAL', 'DEAN_ACADEMICS', 'HOD',
        'DEPT_ADMIN', 'DEPT_COORDINATOR', 'ACADEMIC_ADMIN', 'HR_COORDINATOR'
      ]
    )
  )
  WITH CHECK (
    public.is_platform_admin()
    OR public.is_institution_admin(institution_id)
    OR public.has_institution_role(
      institution_id,
      ARRAY[
        'PRINCIPAL_DIRECTOR', 'VICE_PRINCIPAL', 'DEAN_ACADEMICS', 'HOD',
        'DEPT_ADMIN', 'DEPT_COORDINATOR', 'ACADEMIC_ADMIN', 'HR_COORDINATOR'
      ]
    )
  );

-- ----------------------------------------------------------------------------
-- 4. Placement Drive Applications & Offer Tracker (NAAC Criterion 5)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.placement_applications (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  institution_id uuid NOT NULL REFERENCES public.institutions(id) ON DELETE CASCADE,
  drive_id uuid NOT NULL REFERENCES public.placement_drives(id) ON DELETE CASCADE,
  student_id uuid NOT NULL REFERENCES public.students(id) ON DELETE CASCADE,
  stage text NOT NULL DEFAULT 'APPLIED' CHECK (
    stage IN (
      'APPLIED',
      'SHORTLISTED',
      'ASSESSMENT',
      'INTERVIEW',
      'OFFERED',
      'ACCEPTED',
      'JOINED',
      'REJECTED',
      'WITHDRAWN'
    )
  ),
  fit_score_snapshot numeric(5,1),
  offered_ctc_lpa numeric(6,2) CHECK (offered_ctc_lpa IS NULL OR offered_ctc_lpa >= 0),
  offer_letter_ref text,
  remarks text,
  applied_at timestamptz NOT NULL DEFAULT timezone('utc'::text, now()),
  updated_by uuid REFERENCES auth.users(id),
  created_at timestamptz NOT NULL DEFAULT timezone('utc'::text, now()),
  updated_at timestamptz NOT NULL DEFAULT timezone('utc'::text, now()),
  UNIQUE (drive_id, student_id)
);

CREATE INDEX IF NOT EXISTS idx_placement_apps_inst_drive
  ON public.placement_applications (institution_id, drive_id, stage);

CREATE INDEX IF NOT EXISTS idx_placement_apps_student
  ON public.placement_applications (institution_id, student_id);

ALTER TABLE public.placement_applications ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS placement_apps_select ON public.placement_applications;
CREATE POLICY placement_apps_select ON public.placement_applications
  FOR SELECT TO authenticated
  USING (public.is_platform_staff() OR public.is_institution_member(institution_id));

DROP POLICY IF EXISTS placement_apps_staff_write ON public.placement_applications;
CREATE POLICY placement_apps_staff_write ON public.placement_applications
  FOR ALL TO authenticated
  USING (
    public.is_platform_admin()
    OR public.is_institution_admin(institution_id)
    OR public.has_institution_role(
      institution_id,
      ARRAY[
        'PRINCIPAL_DIRECTOR', 'VICE_PRINCIPAL', 'DEAN_ACADEMICS', 'HOD',
        'DEPT_ADMIN', 'DEPT_COORDINATOR', 'ACADEMIC_ADMIN', 'HR_COORDINATOR'
      ]
    )
  )
  WITH CHECK (
    public.is_platform_admin()
    OR public.is_institution_admin(institution_id)
    OR public.has_institution_role(
      institution_id,
      ARRAY[
        'PRINCIPAL_DIRECTOR', 'VICE_PRINCIPAL', 'DEAN_ACADEMICS', 'HOD',
        'DEPT_ADMIN', 'DEPT_COORDINATOR', 'ACADEMIC_ADMIN', 'HR_COORDINATOR'
      ]
    )
  );

DROP POLICY IF EXISTS placement_apps_student_apply ON public.placement_applications;
CREATE POLICY placement_apps_student_apply ON public.placement_applications
  FOR INSERT TO authenticated
  WITH CHECK (
    stage = 'APPLIED'
    AND EXISTS (
      SELECT 1 FROM public.placement_drives d
      WHERE d.id = placement_applications.drive_id
        AND d.institution_id = placement_applications.institution_id
        AND d.status = 'OPEN'
    )
    AND EXISTS (
      SELECT 1
      FROM public.students s
      LEFT JOIN public.user_profiles up ON up.id = auth.uid()
      WHERE s.id = placement_applications.student_id
        AND s.institution_id = placement_applications.institution_id
        AND s.deleted_at IS NULL
        AND (
          s.user_id = auth.uid()
          OR (up.email IS NOT NULL AND lower(trim(COALESCE(s.email, ''))) = lower(trim(up.email)))
        )
    )
  );

DROP POLICY IF EXISTS placement_apps_student_withdraw ON public.placement_applications;
CREATE POLICY placement_apps_student_withdraw ON public.placement_applications
  FOR UPDATE TO authenticated
  USING (
    stage = 'APPLIED'
    AND EXISTS (
      SELECT 1
      FROM public.students s
      LEFT JOIN public.user_profiles up ON up.id = auth.uid()
      WHERE s.id = placement_applications.student_id
        AND s.institution_id = placement_applications.institution_id
        AND s.deleted_at IS NULL
        AND (
          s.user_id = auth.uid()
          OR (up.email IS NOT NULL AND lower(trim(COALESCE(s.email, ''))) = lower(trim(up.email)))
        )
    )
  )
  WITH CHECK (
    stage IN ('APPLIED', 'WITHDRAWN')
    AND EXISTS (
      SELECT 1
      FROM public.students s
      LEFT JOIN public.user_profiles up ON up.id = auth.uid()
      WHERE s.id = placement_applications.student_id
        AND s.institution_id = placement_applications.institution_id
        AND s.deleted_at IS NULL
        AND (
          s.user_id = auth.uid()
          OR (up.email IS NOT NULL AND lower(trim(COALESCE(s.email, ''))) = lower(trim(up.email)))
        )
    )
  );

-- ----------------------------------------------------------------------------
-- 5. RPC: Individual Student CO-PO Competency & Living Career Portfolio
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.get_student_career_copo_profile(
  p_institution_id uuid,
  p_student_id uuid DEFAULT NULL,
  p_preview_usn text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_user_email text;
  v_can_preview boolean := false;
  v_student record;
  v_profile jsonb := NULL;
  v_achievements jsonb := '[]'::jsonb;
  v_po_competencies jsonb := '[]'::jsonb;
  v_sem_trajectory jsonb := '[]'::jsonb;
  v_applications jsonb := '[]'::jsonb;
  v_open_drives jsonb := '[]'::jsonb;
  v_cgpa numeric(4,2) := 0;
  v_active_backlogs integer := 0;
  v_passed_courses integer := 0;
  v_courses_mapped integer := 0;
BEGIN
  IF v_uid IS NULL OR NOT (
    public.is_platform_staff() OR public.is_institution_member(p_institution_id)
  ) THEN
    RAISE EXCEPTION 'Unauthorized: Institution membership required.';
  END IF;

  v_can_preview := (
    public.is_platform_admin()
    OR public.is_institution_admin(p_institution_id)
    OR public.is_lead_team(p_institution_id)
    OR public.has_institution_role(
      p_institution_id,
      ARRAY['EXAM_STAFF', 'DEPT_COORDINATOR', 'FACULTY', 'HR_COORDINATOR']
    )
  );

  SELECT email INTO v_user_email FROM public.user_profiles WHERE id = v_uid;

  IF p_student_id IS NOT NULL THEN
    IF NOT v_can_preview THEN
      SELECT id INTO v_student FROM public.students
      WHERE id = p_student_id AND institution_id = p_institution_id AND deleted_at IS NULL
        AND (user_id = v_uid OR (v_user_email IS NOT NULL AND lower(trim(COALESCE(email, ''))) = lower(trim(v_user_email))))
      LIMIT 1;
      IF NOT FOUND THEN
        RAISE EXCEPTION 'Unauthorized: Students may only inspect their own portfolio.';
      END IF;
    END IF;
    SELECT
      s.id, s.registration_number, s.admission_number, s.full_name, s.email, s.phone, s.photo_url,
      COALESCE(p.code, 'GEN') AS program_code, COALESCE(p.name, 'Program') AS program_name,
      COALESCE(ap.legacy_semester_id, ap.sequence_number, 1) AS current_sem,
      asec.section_name
    INTO v_student
    FROM public.students s
    LEFT JOIN public.student_enrollments se ON se.student_id = s.id AND se.is_current = true
    LEFT JOIN public.programs p ON p.id = se.program_id
    LEFT JOIN public.academic_periods ap ON ap.id = se.current_period_id
    LEFT JOIN public.academic_sections asec ON asec.id = se.academic_section_id
    WHERE s.institution_id = p_institution_id AND s.id = p_student_id AND s.deleted_at IS NULL
    LIMIT 1;
  ELSIF p_preview_usn IS NOT NULL AND trim(p_preview_usn) <> '' THEN
    IF NOT v_can_preview THEN
      RAISE EXCEPTION 'Unauthorized: Preview requires staff privileges.';
    END IF;
    SELECT
      s.id, s.registration_number, s.admission_number, s.full_name, s.email, s.phone, s.photo_url,
      COALESCE(p.code, 'GEN') AS program_code, COALESCE(p.name, 'Program') AS program_name,
      COALESCE(ap.legacy_semester_id, ap.sequence_number, 1) AS current_sem,
      asec.section_name
    INTO v_student
    FROM public.students s
    LEFT JOIN public.student_enrollments se ON se.student_id = s.id AND se.is_current = true
    LEFT JOIN public.programs p ON p.id = se.program_id
    LEFT JOIN public.academic_periods ap ON ap.id = se.current_period_id
    LEFT JOIN public.academic_sections asec ON asec.id = se.academic_section_id
    WHERE s.institution_id = p_institution_id AND s.deleted_at IS NULL
      AND (
        upper(trim(s.registration_number)) = upper(trim(p_preview_usn))
        OR upper(trim(COALESCE(s.admission_number, ''))) = upper(trim(p_preview_usn))
      )
    LIMIT 1;
  ELSE
    SELECT
      s.id, s.registration_number, s.admission_number, s.full_name, s.email, s.phone, s.photo_url,
      COALESCE(p.code, 'GEN') AS program_code, COALESCE(p.name, 'Program') AS program_name,
      COALESCE(ap.legacy_semester_id, ap.sequence_number, 1) AS current_sem,
      asec.section_name
    INTO v_student
    FROM public.students s
    LEFT JOIN public.student_enrollments se ON se.student_id = s.id AND se.is_current = true
    LEFT JOIN public.programs p ON p.id = se.program_id
    LEFT JOIN public.academic_periods ap ON ap.id = se.current_period_id
    LEFT JOIN public.academic_sections asec ON asec.id = se.academic_section_id
    WHERE s.institution_id = p_institution_id AND s.deleted_at IS NULL
      AND (
        s.user_id = v_uid
        OR (v_user_email IS NOT NULL AND lower(trim(COALESCE(s.email, ''))) = lower(trim(v_user_email)))
      )
    ORDER BY (s.user_id = v_uid) DESC NULLS LAST
    LIMIT 1;
  END IF;

  IF v_student.id IS NULL THEN
    RETURN jsonb_build_object('found', false, 'reason', 'No student profile found.');
  END IF;

  -- Career Profile
  SELECT to_jsonb(cp) INTO v_profile
  FROM public.student_career_profiles cp
  WHERE cp.student_id = v_student.id AND cp.institution_id = p_institution_id;

  -- Achievements Ledger
  SELECT COALESCE(
    jsonb_agg(
      jsonb_build_object(
        'id', a.id,
        'category', a.category,
        'semester_number', a.semester_number,
        'title', a.title,
        'organization_or_platform', a.organization_or_platform,
        'role_or_outcome', a.role_or_outcome,
        'start_date', a.start_date,
        'end_date', a.end_date,
        'skills_used', a.skills_used,
        'mapped_outcomes', a.mapped_outcomes,
        'proof_url', a.proof_url,
        'summary', a.summary,
        'verification_status', a.verification_status,
        'verified_at', a.verified_at,
        'verifier_note', a.verifier_note,
        'created_at', a.created_at
      )
      ORDER BY a.semester_number DESC, a.created_at DESC
    ),
    '[]'::jsonb
  )
  INTO v_achievements
  FROM public.student_career_achievements a
  WHERE a.institution_id = p_institution_id AND a.student_id = v_student.id;

  -- Academic Summary (CGPA, Passed Courses, Active Backlogs) from published exam_course_results
  WITH best_course AS (
    SELECT
      ecr.course_id,
      max(ecr.credits) AS credits,
      bool_or(ecr.result_status IN ('PASS', 'EXEMPT')) AS ever_passed,
      bool_or(ecr.result_status IN ('FAIL', 'ABSENT')) AS ever_failed,
      max(ecr.grade_point) FILTER (WHERE ecr.result_status = 'PASS') AS best_gp
    FROM public.exam_course_results ecr
    WHERE ecr.institution_id = p_institution_id
      AND ecr.student_id = v_student.id
      AND ecr.is_published = true
    GROUP BY ecr.course_id
  )
  SELECT
    COALESCE(
      round(
        sum(credits * best_gp) FILTER (WHERE ever_passed AND credits > 0 AND best_gp IS NOT NULL)
        / NULLIF(sum(credits) FILTER (WHERE ever_passed AND credits > 0 AND best_gp IS NOT NULL), 0),
        2
      ),
      0
    ),
    count(*) FILTER (WHERE ever_passed)::integer,
    count(*) FILTER (WHERE NOT ever_passed AND ever_failed)::integer
  INTO v_cgpa, v_passed_courses, v_active_backlogs
  FROM best_course;

  -- Fallback CGPA from exam_semester_results if exam_course_results has no grade points yet
  IF COALESCE(v_cgpa, 0) = 0 THEN
    SELECT COALESCE(round(avg(esr.sgpa) FILTER (WHERE esr.sgpa > 0), 2), 0)
    INTO v_cgpa
    FROM public.exam_semester_results esr
    WHERE esr.institution_id = p_institution_id
      AND esr.student_id = v_student.id
      AND esr.is_published = true;
  END IF;

  -- Semester SGPA Trajectory
  SELECT COALESCE(
    jsonb_agg(
      jsonb_build_object(
        'cycle_code', ec.code,
        'academic_year', ec.academic_year,
        'semester_number', COALESCE(ap.legacy_semester_id, ap.sequence_number, 0),
        'sgpa', esr.sgpa,
        'credits_earned', esr.credits_earned,
        'overall_status', esr.overall_status
      )
      ORDER BY COALESCE(ap.legacy_semester_id, ap.sequence_number, 0) ASC, ec.created_at ASC
    ),
    '[]'::jsonb
  )
  INTO v_sem_trajectory
  FROM public.exam_semester_results esr
  JOIN public.exam_cycles ec ON ec.id = esr.exam_cycle_id
  LEFT JOIN public.academic_periods ap ON ap.id = esr.academic_period_id
  WHERE esr.institution_id = p_institution_id
    AND esr.student_id = v_student.id
    AND esr.is_published = true;

  -- Individual CO-PO-PSO Competency Profile (Coursework Exam Results + Live CIE + Verified Achievements)
  WITH exam_scores AS (
    SELECT
      ecr.course_id,
      max(
        COALESCE(
          ecr.percentage,
          CASE WHEN ecr.max_total_marks > 0 AND ecr.total_marks IS NOT NULL
            THEN round((ecr.total_marks / ecr.max_total_marks) * 100, 2)
          END
        )
      ) AS pct
    FROM public.exam_course_results ecr
    WHERE ecr.institution_id = p_institution_id
      AND ecr.student_id = v_student.id
      AND ecr.is_published = true
    GROUP BY ecr.course_id
  ),
  cie_fallback AS (
    SELECT
      cs.course_id,
      max(
        CASE WHEN cs.max_cie_marks > 0 AND NOT cm.is_absent
          THEN LEAST(100, round((cm.total_marks / cs.max_cie_marks) * 100, 2))
        END
      ) AS pct
    FROM public.cie_marks cm
    JOIN public.cie_submissions cs ON cs.id = cm.submission_id
    WHERE cm.institution_id = p_institution_id
      AND cm.student_id = v_student.id
      AND cs.status IN ('SUBMITTED', 'APPROVED')
    GROUP BY cs.course_id
  ),
  student_course_pct AS (
    SELECT course_id, pct FROM exam_scores WHERE pct IS NOT NULL
    UNION ALL
    SELECT cf.course_id, cf.pct FROM cie_fallback cf
    WHERE cf.pct IS NOT NULL
      AND NOT EXISTS (SELECT 1 FROM exam_scores es WHERE es.course_id = cf.course_id AND es.pct IS NOT NULL)
  ),
  course_po_weights AS (
    SELECT
      co.course_id,
      upper(trim(cpm.outcome_code)) AS outcome_code,
      avg(cpm.correlation_level)::numeric(6,3) AS weight
    FROM public.course_outcomes co
    JOIN public.course_co_po_mappings cpm ON cpm.course_outcome_id = co.id
    WHERE co.institution_id = p_institution_id
      AND cpm.correlation_level > 0
    GROUP BY co.course_id, upper(trim(cpm.outcome_code))
  ),
  acad_po AS (
    SELECT
      cpw.outcome_code,
      round(sum(scp.pct * cpw.weight) / NULLIF(sum(cpw.weight), 0), 1) AS academic_pct,
      count(DISTINCT scp.course_id)::integer AS courses_count
    FROM student_course_pct scp
    JOIN course_po_weights cpw ON cpw.course_id = scp.course_id
    GROUP BY cpw.outcome_code
  ),
  ach_po AS (
    SELECT
      upper(trim(oc)) AS outcome_code,
      count(*) FILTER (WHERE a.verification_status = 'VERIFIED')::integer AS verified_evidence_count,
      count(*)::integer AS total_evidence_count
    FROM public.student_career_achievements a,
      LATERAL unnest(a.mapped_outcomes) AS oc
    WHERE a.institution_id = p_institution_id
      AND a.student_id = v_student.id
      AND trim(oc) <> ''
    GROUP BY upper(trim(oc))
  ),
  all_outcomes AS (
    SELECT outcome_code FROM acad_po
    UNION
    SELECT outcome_code FROM ach_po
  )
  SELECT
    COALESCE(
      jsonb_agg(
        jsonb_build_object(
          'outcome_code', ao.outcome_code,
          'academic_pct', COALESCE(ap.academic_pct, 0),
          'courses_count', COALESCE(ap.courses_count, 0),
          'verified_evidence_count', COALESCE(ep.verified_evidence_count, 0),
          'total_evidence_count', COALESCE(ep.total_evidence_count, 0),
          'score_pct', LEAST(
            100,
            round(
              CASE
                WHEN ap.academic_pct IS NOT NULL
                  THEN ap.academic_pct + LEAST(12, COALESCE(ep.verified_evidence_count, 0) * 4)
                ELSE LEAST(85, COALESCE(ep.verified_evidence_count, 0) * 35 + COALESCE(ep.total_evidence_count, 0) * 15)
              END,
              1
            )
          )
        )
        ORDER BY
          (ao.outcome_code LIKE 'PSO%') ASC,
          COALESCE(NULLIF(regexp_replace(ao.outcome_code, '\D', '', 'g'), '')::integer, 99) ASC
      ),
      '[]'::jsonb
    ),
    (SELECT count(DISTINCT scp.course_id)::integer FROM student_course_pct scp JOIN course_po_weights cpw ON cpw.course_id = scp.course_id)
  INTO v_po_competencies, v_courses_mapped
  FROM all_outcomes ao
  LEFT JOIN acad_po ap ON ap.outcome_code = ao.outcome_code
  LEFT JOIN ach_po ep ON ep.outcome_code = ao.outcome_code;

  -- Student's Placement Applications
  SELECT COALESCE(
    jsonb_agg(
      jsonb_build_object(
        'id', pa.id,
        'drive_id', pa.drive_id,
        'drive_code', pd.drive_code,
        'company_name', pd.company_name,
        'role_title', pd.role_title,
        'drive_type', pd.drive_type,
        'ctc_lpa', COALESCE(pa.offered_ctc_lpa, pd.ctc_lpa),
        'stipend_monthly', pd.stipend_monthly,
        'stage', pa.stage,
        'fit_score_snapshot', pa.fit_score_snapshot,
        'applied_at', pa.applied_at
      )
      ORDER BY pa.applied_at DESC
    ),
    '[]'::jsonb
  )
  INTO v_applications
  FROM public.placement_applications pa
  JOIN public.placement_drives pd ON pd.id = pa.drive_id
  WHERE pa.institution_id = p_institution_id
    AND pa.student_id = v_student.id;

  -- Open Drives Matching Student's Branch & Semester (plus eligibility flags)
  SELECT COALESCE(
    jsonb_agg(
      jsonb_build_object(
        'id', d.id,
        'drive_code', d.drive_code,
        'company_name', d.company_name,
        'role_title', d.role_title,
        'drive_type', d.drive_type,
        'ctc_lpa', d.ctc_lpa,
        'stipend_monthly', d.stipend_monthly,
        'location', d.location,
        'min_cgpa', d.min_cgpa,
        'max_active_backlogs', d.max_active_backlogs,
        'target_outcomes', d.target_outcomes,
        'required_skills', d.required_skills,
        'min_verified_projects', d.min_verified_projects,
        'drive_date', d.drive_date,
        'registration_deadline', d.registration_deadline,
        'description', d.description,
        'eligible_by_cgpa', (COALESCE(v_cgpa, 0) >= d.min_cgpa OR d.min_cgpa = 0),
        'eligible_by_backlogs', (v_active_backlogs <= d.max_active_backlogs),
        'application_id', pa.id,
        'application_stage', pa.stage
      )
      ORDER BY d.drive_date ASC NULLS LAST, d.created_at DESC
    ),
    '[]'::jsonb
  )
  INTO v_open_drives
  FROM public.placement_drives d
  LEFT JOIN public.placement_applications pa
    ON pa.drive_id = d.id AND pa.student_id = v_student.id
  WHERE d.institution_id = p_institution_id
    AND d.status = 'OPEN'
    AND (
      array_length(d.eligible_branches, 1) IS NULL
      OR upper(v_student.program_code) = ANY (d.eligible_branches)
    )
    AND (
      array_length(d.eligible_semesters, 1) IS NULL
      OR v_student.current_sem = ANY (d.eligible_semesters)
    );

  RETURN jsonb_build_object(
    'found', true,
    'can_preview', v_can_preview,
    'student', to_jsonb(v_student),
    'academic_summary', jsonb_build_object(
      'cgpa', COALESCE(v_cgpa, 0),
      'passed_courses', COALESCE(v_passed_courses, 0),
      'active_backlogs', COALESCE(v_active_backlogs, 0),
      'courses_mapped_to_po', COALESCE(v_courses_mapped, 0)
    ),
    'career_profile', v_profile,
    'po_competencies', v_po_competencies,
    'semester_trajectory', v_sem_trajectory,
    'achievements', v_achievements,
    'applications', v_applications,
    'open_drives', v_open_drives
  );
END;
$$;

REVOKE ALL ON FUNCTION public.get_student_career_copo_profile(uuid, uuid, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_student_career_copo_profile(uuid, uuid, text) TO authenticated;

-- ----------------------------------------------------------------------------
-- 6. RPC: Placement Cohort CO-PO Competency Matrix (for /placements Matcher)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.get_placement_cohort_copo_matrix(
  p_institution_id uuid,
  p_branch_codes text[] DEFAULT NULL,
  p_semesters integer[] DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_rows jsonb := '[]'::jsonb;
BEGIN
  IF auth.uid() IS NULL OR NOT (
    public.is_platform_admin()
    OR public.is_institution_admin(p_institution_id)
    OR public.has_institution_role(
      p_institution_id,
      ARRAY[
        'PRINCIPAL_DIRECTOR', 'VICE_PRINCIPAL', 'DEAN_ACADEMICS', 'DEAN_FIRST_YEAR',
        'HOD', 'DEPT_ADMIN', 'DEPT_COORDINATOR', 'ACADEMIC_ADMIN', 'HR_COORDINATOR',
        'MANAGEMENT_EXEC', 'TRUST_ADMIN', 'EXAM_CONTROLLER'
      ]
    )
  ) THEN
    RAISE EXCEPTION 'Unauthorized: Placement / Academic leadership privileges required.';
  END IF;

  WITH target_students AS (
    SELECT
      s.id,
      s.registration_number,
      s.full_name,
      s.email,
      s.phone,
      s.photo_url,
      COALESCE(p.code, 'GEN') AS program_code,
      COALESCE(p.name, 'Program') AS program_name,
      COALESCE(ap.legacy_semester_id, ap.sequence_number, 1) AS current_sem,
      asec.section_name
    FROM public.students s
    LEFT JOIN public.student_enrollments se ON se.student_id = s.id AND se.is_current = true
    LEFT JOIN public.programs p ON p.id = se.program_id
    LEFT JOIN public.academic_periods ap ON ap.id = se.current_period_id
    LEFT JOIN public.academic_sections asec ON asec.id = se.academic_section_id
    WHERE s.institution_id = p_institution_id
      AND s.deleted_at IS NULL
      AND s.is_active = true
      AND (p_branch_codes IS NULL OR array_length(p_branch_codes, 1) IS NULL OR upper(COALESCE(p.code, 'GEN')) = ANY (p_branch_codes))
      AND (p_semesters IS NULL OR array_length(p_semesters, 1) IS NULL OR COALESCE(ap.legacy_semester_id, ap.sequence_number, 1) = ANY (p_semesters))
  ),
  best_exam AS (
    SELECT
      ecr.student_id,
      ecr.course_id,
      max(ecr.credits) AS credits,
      bool_or(ecr.result_status IN ('PASS', 'EXEMPT')) AS ever_passed,
      bool_or(ecr.result_status IN ('FAIL', 'ABSENT')) AS ever_failed,
      max(ecr.grade_point) FILTER (WHERE ecr.result_status = 'PASS') AS best_gp,
      max(
        COALESCE(
          ecr.percentage,
          CASE WHEN ecr.max_total_marks > 0 AND ecr.total_marks IS NOT NULL
            THEN round((ecr.total_marks / ecr.max_total_marks) * 100, 2)
          END
        )
      ) AS pct
    FROM public.exam_course_results ecr
    JOIN target_students ts ON ts.id = ecr.student_id
    WHERE ecr.institution_id = p_institution_id
      AND ecr.is_published = true
    GROUP BY ecr.student_id, ecr.course_id
  ),
  acad_summary AS (
    SELECT
      student_id,
      COALESCE(
        round(
          sum(credits * best_gp) FILTER (WHERE ever_passed AND credits > 0 AND best_gp IS NOT NULL)
          / NULLIF(sum(credits) FILTER (WHERE ever_passed AND credits > 0 AND best_gp IS NOT NULL), 0),
          2
        ),
        0
      ) AS cgpa,
      count(*) FILTER (WHERE ever_passed)::integer AS passed_courses,
      count(*) FILTER (WHERE NOT ever_passed AND ever_failed)::integer AS active_backlogs
    FROM best_exam
    GROUP BY student_id
  ),
  course_po_weights AS (
    SELECT
      co.course_id,
      upper(trim(cpm.outcome_code)) AS outcome_code,
      avg(cpm.correlation_level)::numeric(6,3) AS weight
    FROM public.course_outcomes co
    JOIN public.course_co_po_mappings cpm ON cpm.course_outcome_id = co.id
    WHERE co.institution_id = p_institution_id
      AND cpm.correlation_level > 0
    GROUP BY co.course_id, upper(trim(cpm.outcome_code))
  ),
  student_po AS (
    SELECT
      be.student_id,
      cpw.outcome_code,
      round(sum(be.pct * cpw.weight) / NULLIF(sum(cpw.weight), 0), 1) AS score_pct
    FROM best_exam be
    JOIN course_po_weights cpw ON cpw.course_id = be.course_id
    WHERE be.pct IS NOT NULL
    GROUP BY be.student_id, cpw.outcome_code
  ),
  student_po_map AS (
    SELECT
      student_id,
      jsonb_object_agg(outcome_code, score_pct) AS po_scores
    FROM student_po
    GROUP BY student_id
  ),
  ach_summary AS (
    SELECT
      a.student_id,
      count(*)::integer AS total_achievements,
      count(*) FILTER (WHERE a.verification_status = 'VERIFIED')::integer AS verified_achievements,
      count(*) FILTER (WHERE a.verification_status = 'VERIFIED' AND a.category = 'PROJECT')::integer AS verified_projects,
      count(*) FILTER (WHERE a.verification_status = 'VERIFIED' AND a.category = 'INTERNSHIP')::integer AS verified_internships,
      count(*) FILTER (WHERE a.verification_status = 'VERIFIED' AND a.category = 'CERTIFICATION')::integer AS verified_certs
    FROM public.student_career_achievements a
    JOIN target_students ts ON ts.id = a.student_id
    WHERE a.institution_id = p_institution_id
    GROUP BY a.student_id
  )
  SELECT COALESCE(
    jsonb_agg(
      jsonb_build_object(
        'student_id', ts.id,
        'registration_number', ts.registration_number,
        'full_name', ts.full_name,
        'email', ts.email,
        'phone', ts.phone,
        'photo_url', ts.photo_url,
        'program_code', ts.program_code,
        'program_name', ts.program_name,
        'current_sem', ts.current_sem,
        'section_name', ts.section_name,
        'cgpa', COALESCE(ac.cgpa, 0),
        'passed_courses', COALESCE(ac.passed_courses, 0),
        'active_backlogs', COALESCE(ac.active_backlogs, 0),
        'po_scores', COALESCE(spm.po_scores, '{}'::jsonb),
        'headline', cp.headline,
        'career_track', COALESCE(cp.career_track, 'UNDECIDED'),
        'skills', COALESCE(cp.skills, '{}'::text[]),
        'github_url', cp.github_url,
        'linkedin_url', cp.linkedin_url,
        'portfolio_url', cp.portfolio_url,
        'open_to_internships', COALESCE(cp.open_to_internships, true),
        'open_to_placements', COALESCE(cp.open_to_placements, true),
        'total_achievements', COALESCE(ach.total_achievements, 0),
        'verified_achievements', COALESCE(ach.verified_achievements, 0),
        'verified_projects', COALESCE(ach.verified_projects, 0),
        'verified_internships', COALESCE(ach.verified_internships, 0),
        'verified_certs', COALESCE(ach.verified_certs, 0)
      )
      ORDER BY COALESCE(ac.cgpa, 0) DESC, ts.registration_number ASC
    ),
    '[]'::jsonb
  )
  INTO v_rows
  FROM target_students ts
  LEFT JOIN acad_summary ac ON ac.student_id = ts.id
  LEFT JOIN student_po_map spm ON spm.student_id = ts.id
  LEFT JOIN public.student_career_profiles cp ON cp.student_id = ts.id
  LEFT JOIN ach_summary ach ON ach.student_id = ts.id;

  RETURN v_rows;
END;
$$;

REVOKE ALL ON FUNCTION public.get_placement_cohort_copo_matrix(uuid, text[], integer[]) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_placement_cohort_copo_matrix(uuid, text[], integer[]) TO authenticated;

-- ----------------------------------------------------------------------------
-- 7. RPC: Public Read-Only Recruiter Shortlist View (Zero-Login Share Link)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.get_public_recruiter_drive_shortlist(
  p_share_token text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_drive record;
  v_inst record;
  v_candidates jsonb := '[]'::jsonb;
BEGIN
  IF p_share_token IS NULL OR length(trim(p_share_token)) < 16 THEN
    RETURN jsonb_build_object('found', false, 'reason', 'Invalid recruiter shortlist link.');
  END IF;

  SELECT * INTO v_drive
  FROM public.placement_drives
  WHERE recruiter_share_token = trim(p_share_token)
    AND share_enabled = true
  LIMIT 1;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('found', false, 'reason', 'This recruiter shortlist link is disabled or expired.');
  END IF;

  SELECT id, name, short_name, university_affiliation, logo_url
  INTO v_inst
  FROM public.institutions
  WHERE id = v_drive.institution_id;

  WITH shortlisted AS (
    SELECT
      pa.id AS application_id,
      pa.student_id,
      pa.stage,
      pa.fit_score_snapshot,
      s.registration_number,
      s.full_name,
      COALESCE(p.code, 'GEN') AS program_code,
      COALESCE(p.name, 'Program') AS program_name,
      COALESCE(ap.legacy_semester_id, ap.sequence_number, 1) AS current_sem
    FROM public.placement_applications pa
    JOIN public.students s ON s.id = pa.student_id AND s.deleted_at IS NULL
    LEFT JOIN public.student_enrollments se ON se.student_id = s.id AND se.is_current = true
    LEFT JOIN public.programs p ON p.id = se.program_id
    LEFT JOIN public.academic_periods ap ON ap.id = se.current_period_id
    WHERE pa.drive_id = v_drive.id
      AND pa.stage IN ('SHORTLISTED', 'ASSESSMENT', 'INTERVIEW', 'OFFERED', 'ACCEPTED', 'JOINED')
  ),
  best_exam AS (
    SELECT
      ecr.student_id,
      ecr.course_id,
      max(ecr.credits) AS credits,
      bool_or(ecr.result_status IN ('PASS', 'EXEMPT')) AS ever_passed,
      bool_or(ecr.result_status IN ('FAIL', 'ABSENT')) AS ever_failed,
      max(ecr.grade_point) FILTER (WHERE ecr.result_status = 'PASS') AS best_gp,
      max(COALESCE(ecr.percentage, CASE WHEN ecr.max_total_marks > 0 THEN round((ecr.total_marks / ecr.max_total_marks) * 100, 2) END)) AS pct
    FROM public.exam_course_results ecr
    JOIN shortlisted sl ON sl.student_id = ecr.student_id
    WHERE ecr.institution_id = v_drive.institution_id
      AND ecr.is_published = true
    GROUP BY ecr.student_id, ecr.course_id
  ),
  acad_summary AS (
    SELECT
      student_id,
      COALESCE(round(sum(credits * best_gp) FILTER (WHERE ever_passed AND credits > 0 AND best_gp IS NOT NULL) / NULLIF(sum(credits) FILTER (WHERE ever_passed AND credits > 0 AND best_gp IS NOT NULL), 0), 2), 0) AS cgpa,
      count(*) FILTER (WHERE NOT ever_passed AND ever_failed)::integer AS active_backlogs
    FROM best_exam
    GROUP BY student_id
  ),
  course_po_weights AS (
    SELECT co.course_id, upper(trim(cpm.outcome_code)) AS outcome_code, avg(cpm.correlation_level)::numeric(6,3) AS weight
    FROM public.course_outcomes co
    JOIN public.course_co_po_mappings cpm ON cpm.course_outcome_id = co.id
    WHERE co.institution_id = v_drive.institution_id AND cpm.correlation_level > 0
    GROUP BY co.course_id, upper(trim(cpm.outcome_code))
  ),
  student_po_map AS (
    SELECT
      sub.student_id,
      jsonb_object_agg(sub.outcome_code, sub.score_pct) AS po_scores
    FROM (
      SELECT be.student_id, cpw.outcome_code, round(sum(be.pct * cpw.weight) / NULLIF(sum(cpw.weight), 0), 1) AS score_pct
      FROM best_exam be
      JOIN course_po_weights cpw ON cpw.course_id = be.course_id
      WHERE be.pct IS NOT NULL
      GROUP BY be.student_id, cpw.outcome_code
    ) sub
    GROUP BY sub.student_id
  )
  SELECT COALESCE(
    jsonb_agg(
      jsonb_build_object(
        'application_id', sl.application_id,
        'usn', sl.registration_number,
        'full_name', sl.full_name,
        'program_code', sl.program_code,
        'program_name', sl.program_name,
        'current_sem', sl.current_sem,
        'stage', sl.stage,
        'fit_score', sl.fit_score_snapshot,
        'cgpa', COALESCE(ac.cgpa, 0),
        'active_backlogs', COALESCE(ac.active_backlogs, 0),
        'po_scores', COALESCE(spm.po_scores, '{}'::jsonb),
        'headline', cp.headline,
        'career_track', COALESCE(cp.career_track, 'UNDECIDED'),
        'skills', COALESCE(cp.skills, '{}'::text[]),
        'github_url', cp.github_url,
        'linkedin_url', cp.linkedin_url,
        'portfolio_url', cp.portfolio_url,
        'verified_achievements', COALESCE(
          (
            SELECT jsonb_agg(
              jsonb_build_object(
                'category', a.category,
                'semester_number', a.semester_number,
                'title', a.title,
                'organization_or_platform', a.organization_or_platform,
                'role_or_outcome', a.role_or_outcome,
                'skills_used', a.skills_used,
                'mapped_outcomes', a.mapped_outcomes,
                'proof_url', a.proof_url,
                'summary', a.summary
              )
              ORDER BY a.semester_number DESC, a.created_at DESC
            )
            FROM public.student_career_achievements a
            WHERE a.student_id = sl.student_id
              AND a.institution_id = v_drive.institution_id
              AND a.verification_status = 'VERIFIED'
          ),
          '[]'::jsonb
        )
      )
      ORDER BY COALESCE(sl.fit_score_snapshot, 0) DESC, COALESCE(ac.cgpa, 0) DESC
    ),
    '[]'::jsonb
  )
  INTO v_candidates
  FROM shortlisted sl
  LEFT JOIN acad_summary ac ON ac.student_id = sl.student_id
  LEFT JOIN student_po_map spm ON spm.student_id = sl.student_id
  LEFT JOIN public.student_career_profiles cp ON cp.student_id = sl.student_id;

  RETURN jsonb_build_object(
    'found', true,
    'institution', to_jsonb(v_inst),
    'drive', jsonb_build_object(
      'drive_code', v_drive.drive_code,
      'company_name', v_drive.company_name,
      'role_title', v_drive.role_title,
      'drive_type', v_drive.drive_type,
      'ctc_lpa', v_drive.ctc_lpa,
      'stipend_monthly', v_drive.stipend_monthly,
      'location', v_drive.location,
      'target_outcomes', v_drive.target_outcomes,
      'required_skills', v_drive.required_skills,
      'drive_date', v_drive.drive_date
    ),
    'candidates', v_candidates
  );
END;
$$;

REVOKE ALL ON FUNCTION public.get_public_recruiter_drive_shortlist(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_public_recruiter_drive_shortlist(text) TO anon, authenticated;

COMMIT;

-- Verification Check
SELECT
  '0093_tables' AS check_name,
  count(*)::text AS found_count,
  '4' AS expected_count,
  string_agg(table_name, ', ' ORDER BY table_name) AS details
FROM information_schema.tables
WHERE table_schema = 'public'
  AND table_name IN (
    'student_career_profiles',
    'student_career_achievements',
    'placement_drives',
    'placement_applications'
  )

UNION ALL

SELECT
  '0093_rpcs' AS check_name,
  count(*)::text AS found_count,
  '3' AS expected_count,
  string_agg(routine_name, ', ' ORDER BY routine_name) AS details
FROM information_schema.routines
WHERE routine_schema = 'public'
  AND routine_name IN (
    'get_student_career_copo_profile',
    'get_placement_cohort_copo_matrix',
    'get_public_recruiter_drive_shortlist'
  );
