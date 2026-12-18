-- =============================================================================
-- Migration 0073: Phase B — 3-Tier Multi-Tenant RBAC + Seeded Permissions,
-- Special Course Types (AUDIT & EQUIVALENCE) in Scheme Definition, and
-- Student Specialization (Primary/Dual) + PE/OE/Audit/Equivalence Scope Mapping
-- Fully multi-tenant: zero institution-specific hardcoding.
-- =============================================================================

BEGIN;

-- =============================================================================
-- PART 1: 3-TIER RBAC METADATA, LIBRARY & ESTATE ROLES, AND REAL PERMISSIONS
-- =============================================================================

ALTER TABLE public.institution_roles
  ADD COLUMN IF NOT EXISTS org_tier text NOT NULL DEFAULT 'INSTITUTION_OFFICE',
  ADD COLUMN IF NOT EXISTS office_group text NOT NULL DEFAULT 'GENERAL';

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'institution_roles_org_tier_check') THEN
    ALTER TABLE public.institution_roles
      ADD CONSTRAINT institution_roles_org_tier_check
      CHECK (org_tier IN ('ORGANIZATION_TRUST', 'INSTITUTION_OFFICE', 'ACADEMIC_DEPARTMENT'));
  END IF;
END;
$$;

CREATE UNIQUE INDEX IF NOT EXISTS uq_role_permissions_inst_role_perm
  ON public.role_permissions (institution_role_id, permission_code)
  WHERE institution_role_id IS NOT NULL;

CREATE OR REPLACE FUNCTION public.seed_phase_b_roles_and_permissions(p_institution_id uuid)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_seeded_perms integer := 0;
BEGIN
  WITH extra_roles(code, name, description, role_tier, scope_level, org_tier, office_group) AS (
    VALUES
      ('LIBRARIAN',       'Chief Librarian',               'Manages library catalog, circulation, digital resources, and student no-dues clearance', 'LEAD_TEAM',   'INSTITUTION', 'INSTITUTION_OFFICE',  'LIBRARY_OFFICE'),
      ('LIBRARY_STAFF',   'Library Desk Staff',            'Handles book issue/return, fine collection, and no-dues verification',                     'OPERATIONAL', 'INSTITUTION', 'INSTITUTION_OFFICE',  'LIBRARY_OFFICE'),
      ('SECURITY_ESTATE', 'O&M, Estate & Security Officer','Manages campus maintenance, facilities, security roster, and store indents',               'OPERATIONAL', 'INSTITUTION', 'ORGANIZATION_TRUST',  'OPERATIONS_SECURITY')
  )
  INSERT INTO public.institution_roles (
    institution_id, code, name, description, role_tier, scope_level, org_tier, office_group, is_system, is_active
  )
  SELECT
    p_institution_id, er.code, er.name, er.description, er.role_tier, er.scope_level, er.org_tier, er.office_group, true, true
  FROM extra_roles er
  WHERE NOT EXISTS (
    SELECT 1 FROM public.institution_roles ir
    WHERE ir.institution_id = p_institution_id
      AND upper(trim(ir.code)) = er.code
  );

  UPDATE public.institution_roles ir
  SET
    org_tier = m.org_tier,
    office_group = m.office_group
  FROM (
    VALUES
      ('TRUST_ADMIN',          'ORGANIZATION_TRUST',  'TRUST_EXEC'),
      ('MANAGEMENT_EXEC',      'ORGANIZATION_TRUST',  'TRUST_EXEC'),
      ('FINANCE_CONTROLLER',   'ORGANIZATION_TRUST',  'FINANCE_OFFICE'),
      ('FINANCE_CLERK',        'ORGANIZATION_TRUST',  'FINANCE_OFFICE'),
      ('HR_COORDINATOR',       'ORGANIZATION_TRUST',  'HR_OFFICE'),
      ('ADMISSIONS_HEAD',      'ORGANIZATION_TRUST',  'ADMISSIONS_OFFICE'),
      ('ADMISSIONS_COUNSELOR', 'ORGANIZATION_TRUST',  'ADMISSIONS_OFFICE'),
      ('OPERATIONS_STAFF',     'ORGANIZATION_TRUST',  'OPERATIONS_SECURITY'),
      ('SECURITY_ESTATE',      'ORGANIZATION_TRUST',  'OPERATIONS_SECURITY'),

      ('INSTITUTION_ADMIN',    'INSTITUTION_OFFICE',  'PRINCIPAL_OFFICE'),
      ('PRINCIPAL_DIRECTOR',   'INSTITUTION_OFFICE',  'PRINCIPAL_OFFICE'),
      ('VICE_PRINCIPAL',       'INSTITUTION_OFFICE',  'VICE_PRINCIPAL_OFFICE'),
      ('ACADEMIC_ADMIN',       'INSTITUTION_OFFICE',  'PRINCIPAL_OFFICE'),
      ('ACADEMIC_ADVISOR',     'INSTITUTION_OFFICE',  'ACADEMIC_DEANS'),
      ('DEAN_ACADEMICS',       'INSTITUTION_OFFICE',  'ACADEMIC_DEANS'),
      ('DEAN_FIRST_YEAR',      'INSTITUTION_OFFICE',  'ACADEMIC_DEANS'),
      ('EXAM_CONTROLLER',      'INSTITUTION_OFFICE',  'COE_OFFICE'),
      ('EXAM_STAFF',           'INSTITUTION_OFFICE',  'COE_OFFICE'),
      ('FRONT_OFFICE',         'INSTITUTION_OFFICE',  'FRONT_OFFICE'),
      ('LIBRARIAN',            'INSTITUTION_OFFICE',  'LIBRARY_OFFICE'),
      ('LIBRARY_STAFF',        'INSTITUTION_OFFICE',  'LIBRARY_OFFICE'),

      ('HOD',                  'ACADEMIC_DEPARTMENT', 'ACADEMIC_DEPT'),
      ('DEPT_ADMIN',           'ACADEMIC_DEPARTMENT', 'ACADEMIC_DEPT'),
      ('DEPT_COORDINATOR',     'ACADEMIC_DEPARTMENT', 'ACADEMIC_DEPT'),
      ('BOS_CHAIR',            'ACADEMIC_DEPARTMENT', 'STATUTORY_BOARD'),
      ('BOS_MEMBER',           'ACADEMIC_DEPARTMENT', 'STATUTORY_BOARD'),
      ('BOE_CHAIR',            'ACADEMIC_DEPARTMENT', 'STATUTORY_BOARD'),
      ('BOE_MEMBER',           'ACADEMIC_DEPARTMENT', 'STATUTORY_BOARD'),
      ('FACULTY',              'ACADEMIC_DEPARTMENT', 'SELF_PORTAL'),
      ('EVALUATOR',            'ACADEMIC_DEPARTMENT', 'SELF_PORTAL'),
      ('STUDENT',              'ACADEMIC_DEPARTMENT', 'SELF_PORTAL')
  ) AS m(code, org_tier, office_group)
  WHERE ir.institution_id = p_institution_id
    AND upper(trim(ir.code)) = m.code;

  WITH role_perm_seed(role_code, perm_code) AS (
    VALUES
      ('INSTITUTION_ADMIN', 'institution.configure'), ('INSTITUTION_ADMIN', 'users.manage'),
      ('INSTITUTION_ADMIN', 'roles.manage'), ('INSTITUTION_ADMIN', 'staff.manage'),
      ('INSTITUTION_ADMIN', 'academics.manage'), ('INSTITUTION_ADMIN', 'students.manage'),
      ('INSTITUTION_ADMIN', 'config.manage'), ('INSTITUTION_ADMIN', 'migrations.execute'),
      ('INSTITUTION_ADMIN', 'audit.view'), ('INSTITUTION_ADMIN', 'analytics.view'),
      ('INSTITUTION_ADMIN', 'admissions.manage'), ('INSTITUTION_ADMIN', 'hr.manage'),
      ('INSTITUTION_ADMIN', 'finance.manage'), ('INSTITUTION_ADMIN', 'front_office.operate'),
      ('INSTITUTION_ADMIN', 'operations.manage'), ('INSTITUTION_ADMIN', 'library.manage'),
      ('INSTITUTION_ADMIN', 'department.manage'), ('INSTITUTION_ADMIN', 'electives.map'),
      ('INSTITUTION_ADMIN', 'bos.manage'), ('INSTITUTION_ADMIN', 'boe.nominate'),
      ('INSTITUTION_ADMIN', 'exams.manage'), ('INSTITUTION_ADMIN', 'exams.decode_publish'),
      ('INSTITUTION_ADMIN', 'qp_vault.access'), ('INSTITUTION_ADMIN', 'remuneration.approve'),

      ('TRUST_ADMIN', 'analytics.view'), ('TRUST_ADMIN', 'audit.view'),
      ('TRUST_ADMIN', 'admissions.manage'), ('TRUST_ADMIN', 'hr.manage'),
      ('TRUST_ADMIN', 'finance.manage'), ('TRUST_ADMIN', 'operations.manage'),
      ('TRUST_ADMIN', 'remuneration.approve'), ('TRUST_ADMIN', 'staff.manage'),

      ('MANAGEMENT_EXEC', 'analytics.view'), ('MANAGEMENT_EXEC', 'audit.view'),
      ('MANAGEMENT_EXEC', 'finance.view'), ('MANAGEMENT_EXEC', 'admissions.view'),

      ('FINANCE_CONTROLLER', 'finance.manage'), ('FINANCE_CONTROLLER', 'finance.view'),
      ('FINANCE_CONTROLLER', 'remuneration.approve'), ('FINANCE_CONTROLLER', 'analytics.view'),
      ('FINANCE_CONTROLLER', 'audit.view'),

      ('FINANCE_CLERK', 'finance.view'), ('FINANCE_CLERK', 'front_office.operate'),

      ('HR_COORDINATOR', 'hr.manage'), ('HR_COORDINATOR', 'staff.manage'),
      ('HR_COORDINATOR', 'analytics.view'),

      ('ADMISSIONS_HEAD', 'admissions.manage'), ('ADMISSIONS_HEAD', 'admissions.view'),
      ('ADMISSIONS_HEAD', 'front_office.operate'), ('ADMISSIONS_HEAD', 'students.manage'),
      ('ADMISSIONS_HEAD', 'analytics.view'),

      ('ADMISSIONS_COUNSELOR', 'admissions.view'), ('ADMISSIONS_COUNSELOR', 'front_office.operate'),

      ('OPERATIONS_STAFF', 'operations.manage'),
      ('SECURITY_ESTATE', 'operations.manage'),

      ('PRINCIPAL_DIRECTOR', 'institution.configure'), ('PRINCIPAL_DIRECTOR', 'users.manage'),
      ('PRINCIPAL_DIRECTOR', 'staff.manage'), ('PRINCIPAL_DIRECTOR', 'academics.manage'),
      ('PRINCIPAL_DIRECTOR', 'students.manage'), ('PRINCIPAL_DIRECTOR', 'analytics.view'),
      ('PRINCIPAL_DIRECTOR', 'audit.view'), ('PRINCIPAL_DIRECTOR', 'department.manage'),
      ('PRINCIPAL_DIRECTOR', 'bos.manage'), ('PRINCIPAL_DIRECTOR', 'boe.nominate'),
      ('PRINCIPAL_DIRECTOR', 'exams.manage'), ('PRINCIPAL_DIRECTOR', 'exams.decode_publish'),
      ('PRINCIPAL_DIRECTOR', 'hr.manage'), ('PRINCIPAL_DIRECTOR', 'admissions.manage'),
      ('PRINCIPAL_DIRECTOR', 'operations.manage'), ('PRINCIPAL_DIRECTOR', 'remuneration.approve'),

      ('VICE_PRINCIPAL', 'academics.manage'), ('VICE_PRINCIPAL', 'department.manage'),
      ('VICE_PRINCIPAL', 'electives.map'), ('VICE_PRINCIPAL', 'staff.manage'),
      ('VICE_PRINCIPAL', 'analytics.view'), ('VICE_PRINCIPAL', 'bos.manage'),
      ('VICE_PRINCIPAL', 'operations.manage'),

      ('ACADEMIC_ADMIN', 'academics.manage'), ('ACADEMIC_ADMIN', 'students.manage'),
      ('ACADEMIC_ADMIN', 'config.manage'), ('ACADEMIC_ADMIN', 'migrations.execute'),
      ('ACADEMIC_ADMIN', 'electives.map'), ('ACADEMIC_ADMIN', 'users.manage'),

      ('DEAN_ACADEMICS', 'academics.manage'), ('DEAN_ACADEMICS', 'department.manage'),
      ('DEAN_ACADEMICS', 'electives.map'), ('DEAN_ACADEMICS', 'bos.manage'),
      ('DEAN_ACADEMICS', 'analytics.view'),

      ('DEAN_FIRST_YEAR', 'department.manage'), ('DEAN_FIRST_YEAR', 'electives.map'),
      ('DEAN_FIRST_YEAR', 'bos.manage'), ('DEAN_FIRST_YEAR', 'boe.nominate'),

      ('ACADEMIC_ADVISOR', 'academics.manage'), ('ACADEMIC_ADVISOR', 'bos.manage'),
      ('ACADEMIC_ADVISOR', 'analytics.view'),

      ('EXAM_CONTROLLER', 'exams.manage'), ('EXAM_CONTROLLER', 'exams.decode_publish'),
      ('EXAM_CONTROLLER', 'qp_vault.access'), ('EXAM_CONTROLLER', 'boe.nominate'),
      ('EXAM_CONTROLLER', 'remuneration.approve'), ('EXAM_CONTROLLER', 'students.manage'),
      ('EXAM_CONTROLLER', 'config.manage'), ('EXAM_CONTROLLER', 'audit.view'),
      ('EXAM_CONTROLLER', 'analytics.view'),

      ('EXAM_STAFF', 'exams.manage'), ('EXAM_STAFF', 'students.manage'),
      ('EXAM_STAFF', 'operations.manage'),

      ('FRONT_OFFICE', 'front_office.operate'), ('FRONT_OFFICE', 'students.manage'),
      ('FRONT_OFFICE', 'electives.map'),

      ('LIBRARIAN', 'library.manage'), ('LIBRARIAN', 'students.manage'),
      ('LIBRARY_STAFF', 'library.manage'),

      ('HOD', 'department.manage'), ('HOD', 'electives.map'),
      ('HOD', 'bos.manage'), ('HOD', 'boe.nominate'),
      ('HOD', 'faculty.portal'), ('HOD', 'analytics.view'),

      ('DEPT_ADMIN', 'department.manage'), ('DEPT_ADMIN', 'electives.map'),
      ('DEPT_ADMIN', 'students.manage'),

      ('DEPT_COORDINATOR', 'department.manage'), ('DEPT_COORDINATOR', 'electives.map'),
      ('DEPT_COORDINATOR', 'faculty.portal'),

      ('BOS_CHAIR', 'bos.manage'), ('BOS_CHAIR', 'academics.manage'), ('BOS_CHAIR', 'faculty.portal'),
      ('BOS_MEMBER', 'bos.manage'), ('BOS_MEMBER', 'faculty.portal'),

      ('BOE_CHAIR', 'boe.nominate'), ('BOE_CHAIR', 'faculty.portal'),
      ('BOE_MEMBER', 'boe.nominate'), ('BOE_MEMBER', 'faculty.portal'),

      ('FACULTY', 'faculty.portal'),
      ('EVALUATOR', 'faculty.portal'), ('EVALUATOR', 'exams.evaluate'),
      ('STUDENT', 'student.portal')
  ),
  inserted AS (
    INSERT INTO public.role_permissions (institution_role_id, permission_code)
    SELECT ir.id, s.perm_code
    FROM role_perm_seed s
    JOIN public.institution_roles ir
      ON ir.institution_id = p_institution_id
     AND upper(trim(ir.code)) = s.role_code
    WHERE NOT EXISTS (
      SELECT 1 FROM public.role_permissions rp
      WHERE rp.institution_role_id = ir.id
        AND rp.permission_code = s.perm_code
    )
    RETURNING id
  )
  SELECT count(*) INTO v_seeded_perms FROM inserted;

  RETURN v_seeded_perms;
END;
$$;

-- =============================================================================
-- PART 2: SPECIAL COURSE TYPES (AUDIT & EQUIVALENCE) + ELECTIVE SLOTS IN SCHEME
-- =============================================================================

ALTER TABLE public.course_categories
  ADD COLUMN IF NOT EXISTS is_special_course boolean NOT NULL DEFAULT false;

CREATE OR REPLACE FUNCTION public.seed_special_and_elective_course_categories(p_institution_id uuid)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_count integer := 0;
BEGIN
  WITH cat_seed(code, name, is_credit_bearing, is_elective, is_online, is_special_course, cie, see, tot, sort_ord) AS (
    VALUES
      ('PE',            'Professional Elective (PE)',                 true,  true,  false, false, 50, 50, 100, 40),
      ('OE',            'Open Elective (OE — Cross-Dept)',            true,  true,  false, false, 50, 50, 100, 45),
      ('SPEC_ELECTIVE', 'Specialization Elective (PG / Track)',       true,  true,  false, false, 50, 50, 100, 48),
      ('AUDIT',         'Special: Audit Course (Non-Credit)',         false, false, false, true,  50,  0,  50, 85),
      ('EQUIVALENCE',   'Special: Equivalence / Bridge Course',       true,  false, false, true,  50, 50, 100, 90)
  ),
  inserted AS (
    INSERT INTO public.course_categories (
      institution_id, code, name, is_credit_bearing, is_elective, is_online,
      is_special_course, default_max_cie, default_max_see, default_total_marks,
      is_active, sort_order
    )
    SELECT
      p_institution_id, s.code, s.name, s.is_credit_bearing, s.is_elective, s.is_online,
      s.is_special_course, s.cie, s.see, s.tot, true, s.sort_ord
    FROM cat_seed s
    WHERE NOT EXISTS (
      SELECT 1 FROM public.course_categories cc
      WHERE cc.institution_id = p_institution_id
        AND upper(trim(cc.code)) = s.code
    )
    RETURNING id
  )
  SELECT count(*) INTO v_count FROM inserted;

  UPDATE public.course_categories
  SET is_special_course = true
  WHERE institution_id = p_institution_id
    AND upper(trim(code)) IN ('AUDIT', 'EQUIVALENCE', 'BRIDGE', 'TRANSITORY');

  RETURN v_count;
END;
$$;

ALTER TABLE public.curriculum_courses
  ADD COLUMN IF NOT EXISTS course_slot_type text NOT NULL DEFAULT 'CORE',
  ADD COLUMN IF NOT EXISTS is_special_course boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS elective_basket_code text;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'curriculum_courses_slot_type_check') THEN
    ALTER TABLE public.curriculum_courses
      ADD CONSTRAINT curriculum_courses_slot_type_check
      CHECK (
        course_slot_type IN (
          'CORE', 'LAB', 'INTEGRATED', 'PROJECT', 'PE', 'OE', 'SPEC_ELECTIVE', 'AUDIT', 'EQUIVALENCE'
        )
      );
  END IF;
END;
$$;

UPDATE public.curriculum_courses cc
SET
  course_slot_type = CASE
    WHEN upper(COALESCE(cat.code, '')) = 'AUDIT' THEN 'AUDIT'
    WHEN upper(COALESCE(cat.code, '')) IN ('EQUIVALENCE', 'BRIDGE', 'TRANSITORY') THEN 'EQUIVALENCE'
    WHEN upper(COALESCE(cat.code, '')) = 'OE' THEN 'OE'
    WHEN upper(COALESCE(cat.code, '')) = 'PE' THEN 'PE'
    WHEN upper(COALESCE(cat.code, '')) = 'SPEC_ELECTIVE' THEN 'SPEC_ELECTIVE'
    WHEN cc.is_lab OR upper(COALESCE(cat.code, '')) IN ('LAB', 'PRACTICAL') THEN 'LAB'
    WHEN cc.is_integrated OR upper(COALESCE(cat.code, '')) = 'INTEGRATED' THEN 'INTEGRATED'
    WHEN upper(COALESCE(cat.code, '')) IN ('PROJECT', 'INTERNSHIP', 'SEMINAR') THEN 'PROJECT'
    WHEN cc.is_elective THEN 'PE'
    ELSE 'CORE'
  END,
  is_special_course = (
    upper(COALESCE(cat.code, '')) IN ('AUDIT', 'EQUIVALENCE', 'BRIDGE', 'TRANSITORY')
    OR COALESCE(cat.is_special_course, false)
  )
FROM public.course_categories cat
WHERE cc.course_category_id = cat.id
  AND cc.course_slot_type = 'CORE';

-- =============================================================================
-- PART 3: STUDENT DUAL SPECIALIZATION + HOME vs OFFERING DEPT ELECTIVE SCOPE
-- =============================================================================

ALTER TABLE public.student_enrollments
  ADD COLUMN IF NOT EXISTS secondary_specialization_id uuid REFERENCES public.program_specializations(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_student_enrollments_spec
  ON public.student_enrollments (institution_id, program_id, program_specialization_id, secondary_specialization_id)
  WHERE is_current = true;

ALTER TABLE public.academic_course_registrations
  ADD COLUMN IF NOT EXISTS offering_academic_unit_id uuid REFERENCES public.academic_units(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS home_academic_unit_id uuid REFERENCES public.academic_units(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS course_slot_type text NOT NULL DEFAULT 'CORE',
  ADD COLUMN IF NOT EXISTS elective_basket_code text,
  ADD COLUMN IF NOT EXISTS program_specialization_id uuid REFERENCES public.program_specializations(id) ON DELETE SET NULL;

DO $$
DECLARE
  v_rec record;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'acad_course_reg_slot_type_check') THEN
    ALTER TABLE public.academic_course_registrations
      ADD CONSTRAINT acad_course_reg_slot_type_check
      CHECK (
        course_slot_type IN (
          'CORE', 'LAB', 'INTEGRATED', 'PROJECT', 'PE', 'OE', 'SPEC_ELECTIVE', 'AUDIT', 'EQUIVALENCE'
        )
      );
  END IF;

  FOR v_rec IN
    SELECT conname FROM pg_constraint
    WHERE conrelid = 'public.academic_course_registrations'::regclass
      AND contype = 'c' AND pg_get_constraintdef(oid) ILIKE '%registration_source%'
  LOOP
    EXECUTE format('ALTER TABLE public.academic_course_registrations DROP CONSTRAINT %I', v_rec.conname);
  END LOOP;

  ALTER TABLE public.academic_course_registrations
    ADD CONSTRAINT academic_course_registrations_registration_source_check
    CHECK (
      registration_source IN (
        'MANUAL', 'BULK_CORE', 'CSV_ELECTIVE', 'STUDENT_PORTAL', 'BOS_EQUIVALENCE', 'DEPT_ELECTIVE_MAP'
      )
    );
END;
$$;

CREATE OR REPLACE FUNCTION public.sync_acad_reg_dept_scope()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NEW.offering_academic_unit_id IS NULL AND NEW.course_id IS NOT NULL THEN
    SELECT offering_academic_unit_id INTO NEW.offering_academic_unit_id
    FROM public.course_catalog
    WHERE id = NEW.course_id;
  END IF;

  IF NEW.home_academic_unit_id IS NULL AND NEW.program_id IS NOT NULL THEN
    SELECT academic_unit_id INTO NEW.home_academic_unit_id
    FROM public.programs
    WHERE id = NEW.program_id;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_acad_reg_dept_scope ON public.academic_course_registrations;
CREATE TRIGGER trg_acad_reg_dept_scope
  BEFORE INSERT OR UPDATE OF course_id, program_id ON public.academic_course_registrations
  FOR EACH ROW EXECUTE FUNCTION public.sync_acad_reg_dept_scope();

UPDATE public.academic_course_registrations acr
SET
  offering_academic_unit_id = COALESCE(acr.offering_academic_unit_id, cc.offering_academic_unit_id),
  home_academic_unit_id = COALESCE(acr.home_academic_unit_id, p.academic_unit_id)
FROM public.course_catalog cc, public.programs p
WHERE acr.course_id = cc.id
  AND acr.program_id = p.id
  AND (acr.offering_academic_unit_id IS NULL OR acr.home_academic_unit_id IS NULL);

CREATE INDEX IF NOT EXISTS idx_acad_course_reg_offering_scope
  ON public.academic_course_registrations (institution_id, academic_year, term, offering_academic_unit_id, course_slot_type);

CREATE INDEX IF NOT EXISTS idx_acad_course_reg_home_scope
  ON public.academic_course_registrations (institution_id, academic_year, term, home_academic_unit_id, course_slot_type);

ALTER TABLE public.course_section_allocations
  ADD COLUMN IF NOT EXISTS offering_academic_unit_id uuid REFERENCES public.academic_units(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS course_slot_type text NOT NULL DEFAULT 'CORE';

CREATE OR REPLACE FUNCTION public.sync_section_alloc_offering_unit()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NEW.offering_academic_unit_id IS NULL AND NEW.course_id IS NOT NULL THEN
    SELECT offering_academic_unit_id INTO NEW.offering_academic_unit_id
    FROM public.course_catalog
    WHERE id = NEW.course_id;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_section_alloc_offering_unit ON public.course_section_allocations;
CREATE TRIGGER trg_section_alloc_offering_unit
  BEFORE INSERT OR UPDATE OF course_id ON public.course_section_allocations
  FOR EACH ROW EXECUTE FUNCTION public.sync_section_alloc_offering_unit();

UPDATE public.course_section_allocations csa
SET offering_academic_unit_id = cc.offering_academic_unit_id
FROM public.course_catalog cc
WHERE csa.course_id = cc.id
  AND csa.offering_academic_unit_id IS NULL;

-- =============================================================================
-- PART 4: BACKFILL ALL EXISTING TENANTS & AUTO-SEED NEW INSTITUTIONS
-- =============================================================================

DO $$
DECLARE
  r record;
BEGIN
  FOR r IN SELECT id FROM public.institutions WHERE deleted_at IS NULL LOOP
    PERFORM public.seed_phase_b_roles_and_permissions(r.id);
    PERFORM public.seed_special_and_elective_course_categories(r.id);
  END LOOP;
END;
$$;

CREATE OR REPLACE FUNCTION public.trg_seed_phase_b_on_institution_fn()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  PERFORM public.seed_phase_b_roles_and_permissions(NEW.id);
  PERFORM public.seed_special_and_elective_course_categories(NEW.id);
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_seed_phase_b_on_institution ON public.institutions;
CREATE TRIGGER trg_seed_phase_b_on_institution
  AFTER INSERT ON public.institutions
  FOR EACH ROW EXECUTE FUNCTION public.trg_seed_phase_b_on_institution_fn();

COMMIT;
