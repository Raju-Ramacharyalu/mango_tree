-- ============================================================================
-- Migration 0090: Staff Categories & Photos, Faculty R&D / Publications / FDPs,
-- and Principal Office Desk (Executive Brief, Signed Circulars & Tapal Register)
-- 100% multi-tenant, idempotent, zero institution hardcoding.
-- ============================================================================

BEGIN;

-- ----------------------------------------------------------------------------
-- 1. Staff Profiles: Explicit staff_category & photo_url
-- ----------------------------------------------------------------------------
ALTER TABLE public.staff_profiles
  ADD COLUMN IF NOT EXISTS staff_category text NOT NULL DEFAULT 'TEACHING',
  ADD COLUMN IF NOT EXISTS photo_url text;

ALTER TABLE public.staff_profiles
  DROP CONSTRAINT IF EXISTS staff_profiles_staff_category_check;

ALTER TABLE public.staff_profiles
  ADD CONSTRAINT staff_profiles_staff_category_check
  CHECK (staff_category IN ('TEACHING', 'NON_TEACHING', 'TECHNICAL_LAB', 'ADMINISTRATIVE'));

-- Smart one-time backfill for existing rows that still have default TEACHING
UPDATE public.staff_profiles sp
SET staff_category = CASE
  WHEN lower(COALESCE(sp.designation, '')) ~ '(lab\s*instructor|lab\s*assistant|technician|programmer|system\s*admin|workshop\s*instructor|foreman|mechanic)'
    THEN 'TECHNICAL_LAB'
  WHEN lower(COALESCE(sp.designation, '')) ~ '(registrar|superintendent|admin|office|account|clerk|librar|counselor|coordinator|warden|reception|placement|hr\b|p\.?a\.?\s*to|secretary)'
    AND NOT (lower(COALESCE(sp.designation, '')) ~ '(prof|dean|hod|principal|director|lect)')
    THEN 'ADMINISTRATIVE'
  WHEN lower(COALESCE(sp.designation, '')) ~ '(attender|peon|driver|security|helper|housekeeping|gardener|watchman|nurse|store\s*keeper)'
    THEN 'NON_TEACHING'
  WHEN EXISTS (
    SELECT 1 FROM public.exam_remuneration_payees erp
    WHERE erp.institution_id = sp.institution_id
      AND erp.staff_profile_id = sp.id
      AND erp.payee_group = 'INTERNAL_NON_TEACHING'
  ) AND NOT EXISTS (
    SELECT 1 FROM public.course_section_allocations csa
    WHERE csa.institution_id = sp.institution_id
      AND csa.staff_profile_id = sp.id
      AND csa.is_active = true
  )
    THEN 'NON_TEACHING'
  ELSE sp.staff_category
END
WHERE sp.deleted_at IS NULL
  AND sp.staff_category = 'TEACHING';

CREATE INDEX IF NOT EXISTS idx_staff_profiles_inst_cat
  ON public.staff_profiles (institution_id, staff_category, is_active)
  WHERE deleted_at IS NULL;

-- ----------------------------------------------------------------------------
-- 2. Faculty R&D, Publications, Patents, Grants, Books, FDPs & PhD Guidance
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.faculty_research_records (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  institution_id uuid NOT NULL REFERENCES public.institutions(id) ON DELETE CASCADE,
  staff_profile_id uuid NOT NULL REFERENCES public.staff_profiles(id) ON DELETE CASCADE,
  record_type text NOT NULL CHECK (
    record_type IN (
      'JOURNAL',
      'CONFERENCE',
      'PATENT',
      'FUNDED_GRANT',
      'BOOK_CHAPTER',
      'FDP_WORKSHOP',
      'PHD_GUIDANCE',
      'AWARD'
    )
  ),
  title text NOT NULL,
  venue_or_agency text,
  indexing_or_level text,
  academic_year text,
  event_date date,
  doi_or_ref text,
  grant_amount numeric(14,2) CHECK (grant_amount IS NULL OR grant_amount >= 0),
  role_label text,
  remarks text,
  verification_status text NOT NULL DEFAULT 'PENDING' CHECK (
    verification_status IN ('PENDING', 'VERIFIED', 'REJECTED')
  ),
  verified_by uuid REFERENCES auth.users(id),
  verified_at timestamptz,
  created_by uuid REFERENCES auth.users(id),
  updated_by uuid REFERENCES auth.users(id),
  created_at timestamptz NOT NULL DEFAULT timezone('utc'::text, now()),
  updated_at timestamptz NOT NULL DEFAULT timezone('utc'::text, now())
);

CREATE INDEX IF NOT EXISTS idx_faculty_rnd_inst_staff
  ON public.faculty_research_records (institution_id, staff_profile_id, event_date DESC NULLS LAST, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_faculty_rnd_inst_status
  ON public.faculty_research_records (institution_id, verification_status, created_at DESC);

ALTER TABLE public.faculty_research_records ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS faculty_rnd_select ON public.faculty_research_records;
CREATE POLICY faculty_rnd_select ON public.faculty_research_records
  FOR SELECT TO authenticated
  USING (public.is_platform_staff() OR public.is_institution_member(institution_id));

DROP POLICY IF EXISTS faculty_rnd_write ON public.faculty_research_records;
CREATE POLICY faculty_rnd_write ON public.faculty_research_records
  FOR ALL TO authenticated
  USING (
    public.is_platform_admin()
    OR public.is_institution_admin(institution_id)
    OR public.has_institution_role(
      institution_id,
      ARRAY[
        'PRINCIPAL_DIRECTOR', 'VICE_PRINCIPAL', 'DEAN_ACADEMICS', 'DEAN_FIRST_YEAR',
        'HOD', 'DEPT_ADMIN', 'ACADEMIC_ADMIN', 'HR_COORDINATOR', 'EXAM_CONTROLLER'
      ]
    )
    OR EXISTS (
      SELECT 1 FROM public.staff_profiles sp
      WHERE sp.id = faculty_research_records.staff_profile_id
        AND sp.institution_id = faculty_research_records.institution_id
        AND sp.user_id = auth.uid()
        AND sp.deleted_at IS NULL
    )
  )
  WITH CHECK (
    public.is_platform_admin()
    OR public.is_institution_admin(institution_id)
    OR public.has_institution_role(
      institution_id,
      ARRAY[
        'PRINCIPAL_DIRECTOR', 'VICE_PRINCIPAL', 'DEAN_ACADEMICS', 'DEAN_FIRST_YEAR',
        'HOD', 'DEPT_ADMIN', 'ACADEMIC_ADMIN', 'HR_COORDINATOR', 'EXAM_CONTROLLER'
      ]
    )
    OR EXISTS (
      SELECT 1 FROM public.staff_profiles sp
      WHERE sp.id = faculty_research_records.staff_profile_id
        AND sp.institution_id = faculty_research_records.institution_id
        AND sp.user_id = auth.uid()
        AND sp.deleted_at IS NULL
    )
  );

-- ----------------------------------------------------------------------------
-- 3. Principal Office Desk: Signed Circulars & Office Orders
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.principal_circular_sequences (
  institution_id uuid NOT NULL REFERENCES public.institutions(id) ON DELETE CASCADE,
  doc_type text NOT NULL,
  year_suffix text NOT NULL,
  last_seq integer NOT NULL DEFAULT 0 CHECK (last_seq >= 0),
  PRIMARY KEY (institution_id, doc_type, year_suffix)
);

ALTER TABLE public.principal_circular_sequences ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.principal_circular_sequences FROM authenticated, anon, PUBLIC;

CREATE TABLE IF NOT EXISTS public.principal_circulars (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  institution_id uuid NOT NULL REFERENCES public.institutions(id) ON DELETE CASCADE,
  ref_number text NOT NULL,
  doc_type text NOT NULL DEFAULT 'CIRCULAR' CHECK (
    doc_type IN ('CIRCULAR', 'OFFICE_ORDER', 'MEMO', 'NOTICE')
  ),
  academic_year text NOT NULL,
  issue_date date NOT NULL DEFAULT CURRENT_DATE,
  subject text NOT NULL,
  body_text text NOT NULL,
  target_audience text NOT NULL DEFAULT 'ALL' CHECK (
    target_audience IN ('ALL', 'FACULTY', 'NON_TEACHING', 'HODS', 'STUDENTS')
  ),
  priority text NOT NULL DEFAULT 'NORMAL' CHECK (
    priority IN ('NORMAL', 'IMPORTANT', 'URGENT')
  ),
  status text NOT NULL DEFAULT 'PUBLISHED' CHECK (
    status IN ('DRAFT', 'PUBLISHED', 'ARCHIVED')
  ),
  copy_to_list text,
  signatory_label text NOT NULL DEFAULT 'Principal',
  include_signature boolean NOT NULL DEFAULT true,
  published_at timestamptz,
  created_by uuid REFERENCES auth.users(id),
  updated_by uuid REFERENCES auth.users(id),
  created_at timestamptz NOT NULL DEFAULT timezone('utc'::text, now()),
  updated_at timestamptz NOT NULL DEFAULT timezone('utc'::text, now()),
  UNIQUE (institution_id, ref_number)
);

CREATE INDEX IF NOT EXISTS idx_principal_circulars_inst
  ON public.principal_circulars (institution_id, status, issue_date DESC, created_at DESC);

ALTER TABLE public.principal_circulars ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS principal_circulars_select ON public.principal_circulars;
CREATE POLICY principal_circulars_select ON public.principal_circulars
  FOR SELECT TO authenticated
  USING (public.is_platform_staff() OR public.is_institution_member(institution_id));

DROP POLICY IF EXISTS principal_circulars_write ON public.principal_circulars;
CREATE POLICY principal_circulars_write ON public.principal_circulars
  FOR ALL TO authenticated
  USING (
    public.is_platform_admin()
    OR public.is_institution_admin(institution_id)
    OR public.has_institution_role(
      institution_id,
      ARRAY['PRINCIPAL_DIRECTOR', 'VICE_PRINCIPAL', 'ACADEMIC_ADMIN']
    )
  )
  WITH CHECK (
    public.is_platform_admin()
    OR public.is_institution_admin(institution_id)
    OR public.has_institution_role(
      institution_id,
      ARRAY['PRINCIPAL_DIRECTOR', 'VICE_PRINCIPAL', 'ACADEMIC_ADMIN']
    )
  );

CREATE OR REPLACE FUNCTION public.create_principal_circular_atomic(
  p_institution_id uuid,
  p_doc_type text DEFAULT 'CIRCULAR',
  p_academic_year text DEFAULT '2026-27',
  p_issue_date date DEFAULT CURRENT_DATE,
  p_subject text DEFAULT '',
  p_body_text text DEFAULT '',
  p_target_audience text DEFAULT 'ALL',
  p_priority text DEFAULT 'NORMAL',
  p_status text DEFAULT 'PUBLISHED',
  p_copy_to_list text DEFAULT NULL,
  p_signatory_label text DEFAULT 'Principal',
  p_include_signature boolean DEFAULT true
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_actor uuid := auth.uid();
  v_doc_type text := upper(trim(COALESCE(p_doc_type, 'CIRCULAR')));
  v_prefix text;
  v_inst_code text;
  v_yr text := to_char(COALESCE(p_issue_date, CURRENT_DATE), 'YY');
  v_seq integer;
  v_ref text;
  v_id uuid;
BEGIN
  IF v_actor IS NULL OR NOT (
    public.is_platform_admin()
    OR public.is_institution_admin(p_institution_id)
    OR public.has_institution_role(
      p_institution_id,
      ARRAY['PRINCIPAL_DIRECTOR', 'VICE_PRINCIPAL', 'ACADEMIC_ADMIN']
    )
  ) THEN
    RAISE EXCEPTION 'Unauthorized: Principal Office privileges required.';
  END IF;

  IF trim(COALESCE(p_subject, '')) = '' OR trim(COALESCE(p_body_text, '')) = '' THEN
    RAISE EXCEPTION 'Subject and body text are required.';
  END IF;

  SELECT upper(regexp_replace(COALESCE(short_name, code, 'INST'), '[^A-Za-z0-9]', '', 'g'))
  INTO v_inst_code
  FROM public.institutions
  WHERE id = p_institution_id AND deleted_at IS NULL;

  v_prefix := CASE v_doc_type
    WHEN 'OFFICE_ORDER' THEN 'OO'
    WHEN 'MEMO' THEN 'MEM'
    WHEN 'NOTICE' THEN 'NTC'
    ELSE 'CIR'
  END;

  INSERT INTO public.principal_circular_sequences (institution_id, doc_type, year_suffix, last_seq)
  VALUES (p_institution_id, v_doc_type, v_yr, 1)
  ON CONFLICT (institution_id, doc_type, year_suffix)
  DO UPDATE SET last_seq = public.principal_circular_sequences.last_seq + 1
  RETURNING last_seq INTO v_seq;

  v_ref := format('%s/PO/%s/%s/%s', COALESCE(NULLIF(left(v_inst_code, 8), ''), 'INST'), v_prefix, v_yr, lpad(v_seq::text, 4, '0'));

  INSERT INTO public.principal_circulars (
    institution_id, ref_number, doc_type, academic_year, issue_date,
    subject, body_text, target_audience, priority, status,
    copy_to_list, signatory_label, include_signature,
    published_at, created_by, updated_by
  )
  VALUES (
    p_institution_id, v_ref, v_doc_type,
    COALESCE(NULLIF(trim(p_academic_year), ''), to_char(now(), 'YYYY') || '-' || to_char(now() + interval '1 year', 'YY')),
    COALESCE(p_issue_date, CURRENT_DATE),
    trim(p_subject), trim(p_body_text),
    upper(trim(COALESCE(p_target_audience, 'ALL'))),
    upper(trim(COALESCE(p_priority, 'NORMAL'))),
    upper(trim(COALESCE(p_status, 'PUBLISHED'))),
    NULLIF(trim(COALESCE(p_copy_to_list, '')), ''),
    COALESCE(NULLIF(trim(COALESCE(p_signatory_label, '')), ''), 'Principal'),
    COALESCE(p_include_signature, true),
    CASE WHEN upper(trim(COALESCE(p_status, 'PUBLISHED'))) = 'PUBLISHED' THEN timezone('utc'::text, now()) ELSE NULL END,
    v_actor, v_actor
  )
  RETURNING id INTO v_id;

  RETURN jsonb_build_object('id', v_id, 'ref_number', v_ref);
END;
$$;

REVOKE ALL ON FUNCTION public.create_principal_circular_atomic(uuid, text, text, date, text, text, text, text, text, text, text, boolean) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.create_principal_circular_atomic(uuid, text, text, date, text, text, text, text, text, text, text, boolean) TO authenticated;

-- ----------------------------------------------------------------------------
-- 4. Principal Office Desk: Inward / Outward Correspondence (Tapal) Register
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.principal_correspondence_register (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  institution_id uuid NOT NULL REFERENCES public.institutions(id) ON DELETE CASCADE,
  entry_type text NOT NULL DEFAULT 'INWARD' CHECK (entry_type IN ('INWARD', 'OUTWARD')),
  register_number text NOT NULL,
  entry_date date NOT NULL DEFAULT CURRENT_DATE,
  source_body text NOT NULL DEFAULT 'VTU',
  counterparty_name text NOT NULL,
  letter_ref_no text,
  subject text NOT NULL,
  assigned_to_label text,
  due_date date,
  priority text NOT NULL DEFAULT 'NORMAL' CHECK (priority IN ('NORMAL', 'HIGH', 'URGENT')),
  status text NOT NULL DEFAULT 'OPEN' CHECK (status IN ('OPEN', 'IN_PROGRESS', 'CLOSED')),
  action_notes text,
  closed_at timestamptz,
  created_by uuid REFERENCES auth.users(id),
  updated_by uuid REFERENCES auth.users(id),
  created_at timestamptz NOT NULL DEFAULT timezone('utc'::text, now()),
  updated_at timestamptz NOT NULL DEFAULT timezone('utc'::text, now()),
  UNIQUE (institution_id, register_number)
);

CREATE INDEX IF NOT EXISTS idx_principal_tapal_inst
  ON public.principal_correspondence_register (institution_id, status, entry_date DESC, created_at DESC);

ALTER TABLE public.principal_correspondence_register ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS principal_tapal_select ON public.principal_correspondence_register;
CREATE POLICY principal_tapal_select ON public.principal_correspondence_register
  FOR SELECT TO authenticated
  USING (
    public.is_platform_admin()
    OR public.is_institution_admin(institution_id)
    OR public.has_institution_role(
      institution_id,
      ARRAY[
        'PRINCIPAL_DIRECTOR', 'VICE_PRINCIPAL', 'MANAGEMENT_EXEC', 'TRUST_ADMIN',
        'EXAM_CONTROLLER', 'DEAN_ACADEMICS', 'ACADEMIC_ADMIN', 'HR_COORDINATOR'
      ]
    )
  );

DROP POLICY IF EXISTS principal_tapal_write ON public.principal_correspondence_register;
CREATE POLICY principal_tapal_write ON public.principal_correspondence_register
  FOR ALL TO authenticated
  USING (
    public.is_platform_admin()
    OR public.is_institution_admin(institution_id)
    OR public.has_institution_role(
      institution_id,
      ARRAY['PRINCIPAL_DIRECTOR', 'VICE_PRINCIPAL', 'ACADEMIC_ADMIN']
    )
  )
  WITH CHECK (
    public.is_platform_admin()
    OR public.is_institution_admin(institution_id)
    OR public.has_institution_role(
      institution_id,
      ARRAY['PRINCIPAL_DIRECTOR', 'VICE_PRINCIPAL', 'ACADEMIC_ADMIN']
    )
  );

-- ----------------------------------------------------------------------------
-- 5. Upgrade Faculty / Staff 360° Directory & Profile RPCs (Photos, Categories, R&D)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.get_faculty_staff_directory(
  p_institution_id uuid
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
    public.is_platform_staff() OR public.is_institution_member(p_institution_id)
  ) THEN
    RAISE EXCEPTION 'Unauthorized: Institution membership required.';
  END IF;

  WITH alloc_counts AS (
    SELECT staff_profile_id, count(*)::integer AS cnt
    FROM public.course_section_allocations
    WHERE institution_id = p_institution_id AND is_active = true
    GROUP BY staff_profile_id
  ),
  invig_counts AS (
    SELECT staff_profile_id, count(*)::integer AS cnt
    FROM public.exam_invigilation_duties
    WHERE institution_id = p_institution_id AND status <> 'EXCUSED'
    GROUP BY staff_profile_id
  ),
  eval_counts AS (
    SELECT staff_profile_id, count(*)::integer AS cnt
    FROM public.exam_evaluation_duties
    WHERE institution_id = p_institution_id AND status <> 'DECLINED'
    GROUP BY staff_profile_id
  ),
  rnd_counts AS (
    SELECT staff_profile_id, count(*)::integer AS cnt
    FROM public.faculty_research_records
    WHERE institution_id = p_institution_id AND verification_status <> 'REJECTED'
    GROUP BY staff_profile_id
  ),
  payee_groups AS (
    SELECT DISTINCT ON (staff_profile_id)
      staff_profile_id,
      payee_group
    FROM public.exam_remuneration_payees
    WHERE institution_id = p_institution_id
      AND staff_profile_id IS NOT NULL
    ORDER BY staff_profile_id, updated_at DESC
  )
  SELECT COALESCE(
    jsonb_agg(
      jsonb_build_object(
        'id', sp.id,
        'employee_code', sp.employee_code,
        'full_name', sp.full_name,
        'email', sp.email,
        'phone', sp.phone,
        'photo_url', sp.photo_url,
        'designation', sp.designation,
        'department_label', COALESCE(au.name, sp.department_label, sp.branch_label, 'General'),
        'branch_label', COALESCE(sp.branch_label, au.code, sp.department_label, 'GEN'),
        'unit_code', au.code,
        'unit_name', au.name,
        'is_evaluator', sp.is_evaluator,
        'is_active', sp.is_active,
        'has_pin', (sp.staff_pin IS NOT NULL AND trim(sp.staff_pin) <> ''),
        'has_portal_user', (sp.user_id IS NOT NULL),
        'payee_group', pg.payee_group,
        'staff_category', sp.staff_category,
        'allocations_count', COALESCE(ac.cnt, 0),
        'exam_duties_count', COALESCE(ic.cnt, 0) + COALESCE(ec.cnt, 0),
        'rnd_count', COALESCE(rc.cnt, 0)
      )
      ORDER BY sp.is_active DESC, sp.full_name ASC
    ),
    '[]'::jsonb
  )
  INTO v_rows
  FROM public.staff_profiles sp
  LEFT JOIN public.academic_units au ON au.id = sp.academic_unit_id
  LEFT JOIN alloc_counts ac ON ac.staff_profile_id = sp.id
  LEFT JOIN invig_counts ic ON ic.staff_profile_id = sp.id
  LEFT JOIN eval_counts ec ON ec.staff_profile_id = sp.id
  LEFT JOIN rnd_counts rc ON rc.staff_profile_id = sp.id
  LEFT JOIN payee_groups pg ON pg.staff_profile_id = sp.id
  WHERE sp.institution_id = p_institution_id
    AND sp.deleted_at IS NULL;

  RETURN v_rows;
END;
$$;

REVOKE ALL ON FUNCTION public.get_faculty_staff_directory(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_faculty_staff_directory(uuid) TO authenticated;


CREATE OR REPLACE FUNCTION public.get_faculty_staff_360_profile(
  p_institution_id uuid,
  p_query text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_clean text := trim(COALESCE(p_query, ''));
  v_staff record;
  v_can_view_finance boolean := false;
  v_can_view_coe boolean := false;
  v_can_verify_rnd boolean := false;
  v_allocations jsonb := '[]'::jsonb;
  v_ia_duties jsonb := '[]'::jsonb;
  v_see_nominations jsonb := '[]'::jsonb;
  v_invig_duties jsonb := '[]'::jsonb;
  v_eval_duties jsonb := '[]'::jsonb;
  v_qbank_summary jsonb := '{}'::jsonb;
  v_remuneration jsonb := '[]'::jsonb;
  v_leaves jsonb := '[]'::jsonb;
  v_mentoring jsonb := '[]'::jsonb;
  v_research jsonb := '[]'::jsonb;
  v_rnd_summary jsonb := '{}'::jsonb;
BEGIN
  IF v_uid IS NULL OR NOT (
    public.is_platform_staff() OR public.is_institution_member(p_institution_id)
  ) THEN
    RAISE EXCEPTION 'Unauthorized: Institution membership required.';
  END IF;

  IF v_clean = '' THEN
    RETURN jsonb_build_object('found', false, 'reason', 'Enter a Faculty / Staff Employee Code, Name, or Email.');
  END IF;

  SELECT
    sp.id,
    sp.user_id,
    sp.employee_code,
    sp.full_name,
    sp.email,
    sp.phone,
    sp.photo_url,
    sp.designation,
    sp.academic_unit_id,
    COALESCE(au.name, sp.department_label, sp.branch_label, 'General') AS department_label,
    COALESCE(sp.branch_label, au.code, sp.department_label, 'GEN') AS branch_label,
    au.code AS unit_code,
    au.name AS unit_name,
    sp.is_evaluator,
    sp.is_active,
    (sp.staff_pin IS NOT NULL AND trim(sp.staff_pin) <> '') AS has_pin,
    (sp.user_id IS NOT NULL) AS has_portal_user,
    im.status AS membership_status,
    im.joined_at,
    sp.created_at,
    pg.payee_group,
    sp.staff_category
  INTO v_staff
  FROM public.staff_profiles sp
  LEFT JOIN public.academic_units au ON au.id = sp.academic_unit_id
  LEFT JOIN public.institution_memberships im
    ON im.institution_id = p_institution_id AND im.user_id = sp.user_id
  LEFT JOIN LATERAL (
    SELECT erp.payee_group
    FROM public.exam_remuneration_payees erp
    WHERE erp.institution_id = p_institution_id AND erp.staff_profile_id = sp.id
    ORDER BY erp.updated_at DESC
    LIMIT 1
  ) pg ON true
  WHERE sp.institution_id = p_institution_id
    AND sp.deleted_at IS NULL
    AND (
      sp.id::text = v_clean
      OR upper(trim(sp.employee_code)) = upper(v_clean)
      OR lower(trim(COALESCE(sp.email, ''))) = lower(v_clean)
      OR lower(trim(sp.full_name)) = lower(v_clean)
      OR sp.full_name ILIKE '%' || v_clean || '%'
      OR sp.employee_code ILIKE '%' || v_clean || '%'
    )
  ORDER BY
    (sp.id::text = v_clean) DESC,
    (upper(trim(sp.employee_code)) = upper(v_clean)) DESC,
    (lower(trim(sp.full_name)) = lower(v_clean)) DESC,
    sp.is_active DESC,
    sp.full_name ASC
  LIMIT 1;

  IF v_staff.id IS NULL THEN
    RETURN jsonb_build_object(
      'found', false,
      'reason', format('No Faculty or Staff profile matched "%s" in this institution.', v_clean)
    );
  END IF;

  v_can_view_finance := (
    public.is_platform_admin()
    OR public.is_institution_admin(p_institution_id)
    OR public.has_institution_role(
      p_institution_id,
      ARRAY[
        'PRINCIPAL_DIRECTOR', 'VICE_PRINCIPAL', 'EXAM_CONTROLLER',
        'FINANCE_CONTROLLER', 'FINANCE_CLERK', 'MANAGEMENT_EXEC',
        'TRUST_ADMIN', 'HR_COORDINATOR'
      ]
    )
    OR (v_staff.user_id IS NOT NULL AND v_staff.user_id = v_uid)
  );

  v_can_view_coe := (
    public.is_platform_admin()
    OR public.is_institution_admin(p_institution_id)
    OR public.has_institution_role(
      p_institution_id,
      ARRAY[
        'PRINCIPAL_DIRECTOR', 'VICE_PRINCIPAL', 'EXAM_CONTROLLER',
        'EXAM_STAFF', 'BOE_CHAIR', 'DEAN_ACADEMICS', 'HOD', 'MANAGEMENT_EXEC'
      ]
    )
    OR (v_staff.user_id IS NOT NULL AND v_staff.user_id = v_uid)
  );

  v_can_verify_rnd := (
    public.is_platform_admin()
    OR public.is_institution_admin(p_institution_id)
    OR public.has_institution_role(
      p_institution_id,
      ARRAY['PRINCIPAL_DIRECTOR', 'VICE_PRINCIPAL', 'DEAN_ACADEMICS', 'HOD', 'DEPT_ADMIN', 'ACADEMIC_ADMIN']
    )
  );

  -- 1. Teaching Section Allocations + Attendance Sessions + Lesson Plan % + CIE Status
  SELECT COALESCE(
    jsonb_agg(
      jsonb_build_object(
        'id', csa.id,
        'academic_year', csa.academic_year,
        'term', csa.term,
        'program_code', p.code,
        'program_name', p.name,
        'semester_number', csa.semester_number,
        'section_name', csa.section_name,
        'course_code', csa.course_code,
        'course_title', cc.title,
        'credits', cc.default_credits,
        'is_active', csa.is_active,
        'sessions_logged', COALESCE(att.sessions_logged, 0),
        'hours_logged', COALESCE(att.hours_logged, 0),
        'avg_attendance_pct', att.avg_attendance_pct,
        'last_session_date', att.last_session_date,
        'lesson_topics_total', COALESCE(lp.total_topics, 0),
        'lesson_topics_completed', COALESCE(lp.completed_topics, 0),
        'cie_status', cie.status,
        'cie_submitted_at', cie.submitted_at,
        'cie_approved_at', cie.approved_at
      )
      ORDER BY csa.academic_year DESC, csa.term ASC, csa.semester_number ASC, csa.course_code ASC, csa.section_name ASC
    ),
    '[]'::jsonb
  )
  INTO v_allocations
  FROM public.course_section_allocations csa
  JOIN public.programs p ON p.id = csa.program_id
  JOIN public.course_catalog cc ON cc.id = csa.course_id
  LEFT JOIN LATERAL (
    SELECT
      count(*)::integer AS sessions_logged,
      COALESCE(sum(a.hours_count), 0)::numeric(8,1) AS hours_logged,
      CASE
        WHEN COALESCE(sum(a.total_students), 0) > 0
          THEN round((sum(a.present_count)::numeric / sum(a.total_students)::numeric) * 100, 1)
        ELSE NULL
      END AS avg_attendance_pct,
      max(a.session_date) AS last_session_date
    FROM public.attendance_sessions a
    WHERE a.institution_id = p_institution_id
      AND a.allocation_id = csa.id
  ) att ON true
  LEFT JOIN LATERAL (
    SELECT
      count(*)::integer AS total_topics,
      count(*) FILTER (WHERE l.is_completed)::integer AS completed_topics
    FROM public.course_lesson_plans l
    WHERE l.institution_id = p_institution_id
      AND l.allocation_id = csa.id
  ) lp ON true
  LEFT JOIN LATERAL (
    SELECT c.status, c.submitted_at, c.approved_at
    FROM public.cie_submissions c
    WHERE c.institution_id = p_institution_id
      AND (
        c.allocation_id = csa.id
        OR (
          c.academic_year = csa.academic_year
          AND c.term = csa.term
          AND c.program_id = csa.program_id
          AND c.course_id = csa.course_id
          AND c.semester_number = csa.semester_number
          AND c.section_name = csa.section_name
        )
      )
    ORDER BY c.updated_at DESC
    LIMIT 1
  ) cie ON true
  WHERE csa.institution_id = p_institution_id
    AND csa.staff_profile_id = v_staff.id;

  -- 2. IA QP & BOE / SEE Nominations
  IF v_can_view_coe THEN
    SELECT COALESCE(
      jsonb_agg(
        jsonb_build_object(
          'id', iqa.id,
          'cycle_code', ec.code,
          'academic_year', ec.academic_year,
          'course_code', iqa.course_code,
          'course_title', COALESCE(cc.title, iqa.course_code),
          'ia_number', iqa.ia_number,
          'num_sets', iqa.num_sets,
          'qp_pattern', iqa.qp_pattern,
          'status', iqa.status,
          'updated_at', iqa.updated_at
        )
        ORDER BY ec.created_at DESC, iqa.ia_number ASC, iqa.course_code ASC
      ),
      '[]'::jsonb
    )
    INTO v_ia_duties
    FROM public.ia_qp_allocations iqa
    JOIN public.exam_cycles ec ON ec.id = iqa.exam_cycle_id
    LEFT JOIN public.course_catalog cc ON cc.id = iqa.course_id
    WHERE iqa.institution_id = p_institution_id
      AND iqa.staff_profile_id = v_staff.id;

    SELECT COALESCE(
      jsonb_agg(
        jsonb_build_object(
          'id', bn.id,
          'cycle_code', ec.code,
          'academic_year', ec.academic_year,
          'course_code', bn.course_code,
          'course_title', COALESCE(cc.title, bn.course_code),
          'department_name', bn.department_name,
          'nomination_status', bn.nomination_status,
          'is_selected', bn.is_selected,
          'is_received', bn.is_received,
          'paper_submitted', EXISTS (
            SELECT 1 FROM public.see_submitted_papers ssp WHERE ssp.nomination_id = bn.id
          ),
          'created_at', bn.created_at
        )
        ORDER BY ec.created_at DESC, bn.created_at DESC
      ),
      '[]'::jsonb
    )
    INTO v_see_nominations
    FROM public.boe_nominations bn
    JOIN public.exam_cycles ec ON ec.id = bn.exam_cycle_id
    LEFT JOIN public.course_catalog cc ON cc.id = bn.course_id
    WHERE bn.institution_id = p_institution_id
      AND (
        bn.staff_profile_id = v_staff.id
        OR upper(trim(COALESCE(bn.faculty_code, ''))) = upper(trim(v_staff.employee_code))
        OR (v_staff.email IS NOT NULL AND lower(trim(bn.email)) = lower(trim(v_staff.email)))
      );
  END IF;

  -- 3. Exam Invigilation Duties
  SELECT COALESCE(
    jsonb_agg(
      jsonb_build_object(
        'id', idt.id,
        'cycle_code', ec.code,
        'exam_date', idt.exam_date,
        'session_code', idt.session_code,
        'duty_role', idt.duty_role,
        'room_number', idt.room_number,
        'status', idt.status,
        'remarks', idt.remarks
      )
      ORDER BY idt.exam_date DESC, idt.session_code ASC
    ),
    '[]'::jsonb
  )
  INTO v_invig_duties
  FROM public.exam_invigilation_duties idt
  JOIN public.exam_cycles ec ON ec.id = idt.exam_cycle_id
  WHERE idt.institution_id = p_institution_id
    AND idt.staff_profile_id = v_staff.id;

  -- 4. FIFO Evaluation Duties
  SELECT COALESCE(
    jsonb_agg(
      jsonb_build_object(
        'id', edt.id,
        'cycle_code', ec.code,
        'course_code', edt.course_code,
        'course_title', COALESCE(cc.title, edt.course_code),
        'fifo_rank', edt.fifo_rank,
        'assigned_bundles_count', edt.assigned_bundles_count,
        'assigned_scripts_count', edt.assigned_scripts_count,
        'status', edt.status,
        'invited_at', edt.invited_at,
        'completed_at', edt.completed_at
      )
      ORDER BY ec.created_at DESC, edt.invited_at DESC
    ),
    '[]'::jsonb
  )
  INTO v_eval_duties
  FROM public.exam_evaluation_duties edt
  JOIN public.exam_cycles ec ON ec.id = edt.exam_cycle_id
  LEFT JOIN public.course_catalog cc ON cc.id = edt.course_id
  WHERE edt.institution_id = p_institution_id
    AND edt.staff_profile_id = v_staff.id;

  -- 5. Question Bank Contributions
  SELECT jsonb_build_object(
    'total', count(*)::integer,
    'approved', count(*) FILTER (WHERE status = 'BOE_APPROVED')::integer,
    'submitted', count(*) FILTER (WHERE status = 'SUBMITTED')::integer,
    'courses_count', count(DISTINCT course_code)::integer
  )
  INTO v_qbank_summary
  FROM public.qp_question_bank
  WHERE institution_id = p_institution_id
    AND v_staff.user_id IS NOT NULL
    AND created_by = v_staff.user_id;

  -- 6. Remuneration Bills (role-gated)
  IF v_can_view_finance THEN
    SELECT COALESCE(
      jsonb_agg(
        jsonb_build_object(
          'id', b.id,
          'bill_number', b.bill_number,
          'cycle_code', ec.code,
          'gross_amount', b.gross_amount,
          'allowance_amount', b.allowance_amount,
          'deduction_amount', b.deduction_amount,
          'net_payable', b.net_payable,
          'status', b.status,
          'payment_mode', b.payment_mode,
          'payment_reference', b.payment_reference,
          'paid_at', b.paid_at,
          'settlement_batch_code', b.settlement_batch_code,
          'created_at', b.created_at
        )
        ORDER BY b.created_at DESC
      ),
      '[]'::jsonb
    )
    INTO v_remuneration
    FROM public.exam_remuneration_bills b
    JOIN public.exam_cycles ec ON ec.id = b.exam_cycle_id
    WHERE b.institution_id = p_institution_id
      AND b.status <> 'CANCELLED'
      AND (
        b.staff_profile_id = v_staff.id
        OR upper(trim(COALESCE(b.payee_code, ''))) = upper(trim(v_staff.employee_code))
      );
  END IF;

  -- 7. Leave Logs
  SELECT COALESCE(
    jsonb_agg(
      jsonb_build_object(
        'id', l.id,
        'start_date', l.start_date,
        'end_date', l.end_date,
        'leave_type', l.leave_type,
        'reason', l.reason,
        'status', l.status
      )
      ORDER BY l.start_date DESC
    ),
    '[]'::jsonb
  )
  INTO v_leaves
  FROM public.faculty_leave_logs l
  WHERE l.institution_id = p_institution_id
    AND l.staff_profile_id = v_staff.id;

  -- 8. Student Mentoring Plans
  SELECT COALESCE(
    jsonb_agg(
      jsonb_build_object(
        'id', sip.id,
        'cycle_code', ec.code,
        'usn', sip.usn,
        'student_name', sip.student_name,
        'program_code', sip.program_code,
        'plan_type', sip.plan_type,
        'risk_band', sip.risk_band,
        'baseline_score', sip.baseline_score,
        'post_score', sip.post_score,
        'lift_delta', sip.lift_delta,
        'remedial_sessions_attended', sip.remedial_sessions_attended,
        'status', sip.status
      )
      ORDER BY ec.created_at DESC, sip.usn ASC
    ),
    '[]'::jsonb
  )
  INTO v_mentoring
  FROM public.student_intervention_plans sip
  JOIN public.exam_cycles ec ON ec.id = sip.exam_cycle_id
  WHERE sip.institution_id = p_institution_id
    AND (
      sip.mentor_staff_id = v_staff.id
      OR (
        sip.mentor_name IS NOT NULL
        AND lower(trim(sip.mentor_name)) = lower(trim(v_staff.full_name))
      )
    );

  -- 9. R&D, Publications, Patents, Grants & FDPs
  SELECT COALESCE(
    jsonb_agg(
      jsonb_build_object(
        'id', r.id,
        'record_type', r.record_type,
        'title', r.title,
        'venue_or_agency', r.venue_or_agency,
        'indexing_or_level', r.indexing_or_level,
        'academic_year', r.academic_year,
        'event_date', r.event_date,
        'doi_or_ref', r.doi_or_ref,
        'grant_amount', r.grant_amount,
        'role_label', r.role_label,
        'remarks', r.remarks,
        'verification_status', r.verification_status,
        'verified_at', r.verified_at,
        'created_at', r.created_at
      )
      ORDER BY r.event_date DESC NULLS LAST, r.created_at DESC
    ),
    '[]'::jsonb
  )
  INTO v_research
  FROM public.faculty_research_records r
  WHERE r.institution_id = p_institution_id
    AND r.staff_profile_id = v_staff.id;

  SELECT jsonb_build_object(
    'total', count(*)::integer,
    'verified', count(*) FILTER (WHERE verification_status = 'VERIFIED')::integer,
    'pending', count(*) FILTER (WHERE verification_status = 'PENDING')::integer,
    'grants_total', COALESCE(sum(grant_amount) FILTER (WHERE verification_status <> 'REJECTED'), 0)::numeric(14,2)
  )
  INTO v_rnd_summary
  FROM public.faculty_research_records
  WHERE institution_id = p_institution_id
    AND staff_profile_id = v_staff.id;

  RETURN jsonb_build_object(
    'found', true,
    'can_view_finance', v_can_view_finance,
    'can_view_coe', v_can_view_coe,
    'can_verify_rnd', v_can_verify_rnd,
    'staff', to_jsonb(v_staff),
    'allocations', v_allocations,
    'ia_duties', v_ia_duties,
    'see_nominations', v_see_nominations,
    'invigilation_duties', v_invig_duties,
    'evaluation_duties', v_eval_duties,
    'qbank_summary', v_qbank_summary,
    'remuneration_bills', v_remuneration,
    'leave_logs', v_leaves,
    'mentoring_plans', v_mentoring,
    'research_records', v_research,
    'rnd_summary', v_rnd_summary
  );
END;
$$;

REVOKE ALL ON FUNCTION public.get_faculty_staff_360_profile(uuid, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_faculty_staff_360_profile(uuid, text) TO authenticated;

-- ----------------------------------------------------------------------------
-- 6. Principal Office Desk: Executive Brief & Unified Approvals Inbox RPC
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.get_principal_office_brief(
  p_institution_id uuid
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_active_students integer := 0;
  v_teaching integer := 0;
  v_non_teaching integer := 0;
  v_tech_lab integer := 0;
  v_admin_staff integer := 0;
  v_total_staff integer := 0;
  v_pending_results integer := 0;
  v_published_circulars integer := 0;
  v_open_tapal integer := 0;
  v_overdue_tapal integer := 0;

  v_on_leave_today jsonb := '[]'::jsonb;
  v_pending_leaves jsonb := '[]'::jsonb;
  v_pending_rnd jsonb := '[]'::jsonb;
  v_pending_vacancies jsonb := '[]'::jsonb;
  v_pending_hr_round jsonb := '[]'::jsonb;
  v_pending_indents jsonb := '[]'::jsonb;
BEGIN
  IF auth.uid() IS NULL OR NOT (
    public.is_platform_admin()
    OR public.is_institution_admin(p_institution_id)
    OR public.has_institution_role(
      p_institution_id,
      ARRAY[
        'PRINCIPAL_DIRECTOR', 'VICE_PRINCIPAL', 'MANAGEMENT_EXEC',
        'TRUST_ADMIN', 'ACADEMIC_ADMIN', 'DEAN_ACADEMICS'
      ]
    )
  ) THEN
    RAISE EXCEPTION 'Unauthorized: Principal / Executive privileges required.';
  END IF;

  SELECT count(*)::integer INTO v_active_students
  FROM public.students
  WHERE institution_id = p_institution_id AND deleted_at IS NULL AND is_active = true;

  SELECT
    count(*)::integer,
    count(*) FILTER (WHERE staff_category = 'TEACHING')::integer,
    count(*) FILTER (WHERE staff_category = 'NON_TEACHING')::integer,
    count(*) FILTER (WHERE staff_category = 'TECHNICAL_LAB')::integer,
    count(*) FILTER (WHERE staff_category = 'ADMINISTRATIVE')::integer
  INTO v_total_staff, v_teaching, v_non_teaching, v_tech_lab, v_admin_staff
  FROM public.staff_profiles
  WHERE institution_id = p_institution_id AND deleted_at IS NULL AND is_active = true;

  SELECT count(*)::integer INTO v_pending_results
  FROM public.exam_cycles
  WHERE institution_id = p_institution_id
    AND deleted_at IS NULL
    AND result_publish_status = 'SUBMITTED';

  SELECT count(*)::integer INTO v_published_circulars
  FROM public.principal_circulars
  WHERE institution_id = p_institution_id AND status = 'PUBLISHED';

  SELECT
    count(*) FILTER (WHERE status <> 'CLOSED')::integer,
    count(*) FILTER (WHERE status <> 'CLOSED' AND due_date IS NOT NULL AND due_date < CURRENT_DATE)::integer
  INTO v_open_tapal, v_overdue_tapal
  FROM public.principal_correspondence_register
  WHERE institution_id = p_institution_id;

  SELECT COALESCE(
    jsonb_agg(
      jsonb_build_object(
        'id', l.id,
        'staff_profile_id', sp.id,
        'employee_code', sp.employee_code,
        'full_name', sp.full_name,
        'designation', sp.designation,
        'department', COALESCE(sp.branch_label, sp.department_label, 'GEN'),
        'start_date', l.start_date,
        'end_date', l.end_date,
        'leave_type', l.leave_type,
        'status', l.status
      )
      ORDER BY sp.full_name ASC
    ),
    '[]'::jsonb
  )
  INTO v_on_leave_today
  FROM public.faculty_leave_logs l
  JOIN public.staff_profiles sp ON sp.id = l.staff_profile_id
  WHERE l.institution_id = p_institution_id
    AND l.status <> 'CANCELLED'
    AND CURRENT_DATE BETWEEN l.start_date AND l.end_date;

  SELECT COALESCE(
    jsonb_agg(
      jsonb_build_object(
        'id', l.id,
        'staff_profile_id', sp.id,
        'employee_code', sp.employee_code,
        'full_name', sp.full_name,
        'designation', sp.designation,
        'department', COALESCE(sp.branch_label, sp.department_label, 'GEN'),
        'start_date', l.start_date,
        'end_date', l.end_date,
        'leave_type', l.leave_type,
        'reason', l.reason,
        'status', l.status,
        'created_at', l.created_at
      )
      ORDER BY l.start_date ASC
    ),
    '[]'::jsonb
  )
  INTO v_pending_leaves
  FROM public.faculty_leave_logs l
  JOIN public.staff_profiles sp ON sp.id = l.staff_profile_id
  WHERE l.institution_id = p_institution_id
    AND l.status = 'RECORDED';

  SELECT COALESCE(
    jsonb_agg(
      jsonb_build_object(
        'id', r.id,
        'staff_profile_id', sp.id,
        'employee_code', sp.employee_code,
        'full_name', sp.full_name,
        'department', COALESCE(sp.branch_label, sp.department_label, 'GEN'),
        'record_type', r.record_type,
        'title', r.title,
        'venue_or_agency', r.venue_or_agency,
        'indexing_or_level', r.indexing_or_level,
        'event_date', r.event_date,
        'grant_amount', r.grant_amount,
        'created_at', r.created_at
      )
      ORDER BY r.created_at DESC
    ),
    '[]'::jsonb
  )
  INTO v_pending_rnd
  FROM public.faculty_research_records r
  JOIN public.staff_profiles sp ON sp.id = r.staff_profile_id
  WHERE r.institution_id = p_institution_id
    AND r.verification_status = 'PENDING';

  SELECT COALESCE(
    jsonb_agg(
      jsonb_build_object(
        'id', v.id,
        'academic_year', v.academic_year,
        'unit_code', COALESCE(au.code, 'GEN'),
        'unit_name', COALESCE(au.name, 'Department'),
        'designation', v.designation,
        'specialization', v.specialization,
        'positions_count', v.positions_count,
        'justification', v.justification,
        'status', v.status,
        'created_at', v.created_at
      )
      ORDER BY v.created_at DESC
    ),
    '[]'::jsonb
  )
  INTO v_pending_vacancies
  FROM public.cadre_vacancy_requisitions v
  LEFT JOIN public.academic_units au ON au.id = v.academic_unit_id
  WHERE v.institution_id = p_institution_id
    AND v.status = 'SUBMITTED';

  SELECT COALESCE(
    jsonb_agg(
      jsonb_build_object(
        'id', c.id,
        'candidate_code', c.candidate_code,
        'full_name', c.full_name,
        'designation_applied', c.designation_applied,
        'staff_category', c.staff_category,
        'unit_code', COALESCE(au.code, 'GEN'),
        'qualification', c.qualification,
        'experience_years', c.experience_years,
        'expected_ctc', c.expected_ctc,
        'demo_score', c.demo_score,
        'interview_score', c.interview_score,
        'hod_remarks', c.hod_remarks,
        'stage', c.stage
      )
      ORDER BY c.created_at DESC
    ),
    '[]'::jsonb
  )
  INTO v_pending_hr_round
  FROM public.hr_candidates c
  LEFT JOIN public.academic_units au ON au.id = c.academic_unit_id
  WHERE c.target_institution_id = p_institution_id
    AND c.stage = 'PRINCIPAL_ROUND';

  SELECT COALESCE(
    jsonb_agg(
      jsonb_build_object(
        'id', ind.id,
        'indent_number', ind.indent_number,
        'department_name', ind.department_name,
        'requester_name', ind.requester_name,
        'purpose', ind.purpose,
        'estimated_total', ind.estimated_total,
        'status', ind.status,
        'created_at', ind.created_at
      )
      ORDER BY ind.created_at DESC
    ),
    '[]'::jsonb
  )
  INTO v_pending_indents
  FROM public.operational_indents ind
  WHERE ind.institution_id = p_institution_id
    AND ind.status = 'SUBMITTED';

  RETURN jsonb_build_object(
    'metrics', jsonb_build_object(
      'active_students', v_active_students,
      'total_active_staff', v_total_staff,
      'teaching_count', v_teaching,
      'technical_lab_count', v_tech_lab,
      'admin_staff_count', v_admin_staff,
      'non_teaching_count', v_non_teaching,
      'fsr_ratio', CASE WHEN v_teaching > 0 THEN round(v_active_students::numeric / v_teaching::numeric, 1) ELSE NULL END,
      'staff_on_leave_today', jsonb_array_length(v_on_leave_today),
      'pending_leaves_count', jsonb_array_length(v_pending_leaves),
      'pending_rnd_count', jsonb_array_length(v_pending_rnd),
      'pending_vacancies_count', jsonb_array_length(v_pending_vacancies),
      'pending_hr_offers_count', jsonb_array_length(v_pending_hr_round),
      'pending_indents_count', jsonb_array_length(v_pending_indents),
      'pending_results_publish_count', v_pending_results,
      'published_circulars_count', v_published_circulars,
      'open_tapal_count', v_open_tapal,
      'overdue_tapal_count', v_overdue_tapal
    ),
    'on_leave_today', v_on_leave_today,
    'pending_leaves', v_pending_leaves,
    'pending_rnd', v_pending_rnd,
    'pending_vacancies', v_pending_vacancies,
    'pending_hr_round', v_pending_hr_round,
    'pending_indents', v_pending_indents
  );
END;
$$;

REVOKE ALL ON FUNCTION public.get_principal_office_brief(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_principal_office_brief(uuid) TO authenticated;

COMMIT;

-- Verification Check
SELECT
  '0090_tables' AS check_name,
  count(*)::text AS found_count,
  '4' AS expected_count,
  string_agg(table_name, ', ' ORDER BY table_name) AS details
FROM information_schema.tables
WHERE table_schema = 'public'
  AND table_name IN (
    'faculty_research_records',
    'principal_circular_sequences',
    'principal_circulars',
    'principal_correspondence_register'
  )

UNION ALL

SELECT
  '0090_staff_cols' AS check_name,
  count(*)::text AS found_count,
  '2' AS expected_count,
  string_agg(column_name, ', ' ORDER BY column_name) AS details
FROM information_schema.columns
WHERE table_schema = 'public'
  AND table_name = 'staff_profiles'
  AND column_name IN ('staff_category', 'photo_url')

UNION ALL

SELECT
  '0090_rpcs' AS check_name,
  count(*)::text AS found_count,
  '4' AS expected_count,
  string_agg(routine_name, ', ' ORDER BY routine_name) AS details
FROM information_schema.routines
WHERE routine_schema = 'public'
  AND routine_name IN (
    'get_faculty_staff_directory',
    'get_faculty_staff_360_profile',
    'get_principal_office_brief',
    'create_principal_circular_atomic'
  );
