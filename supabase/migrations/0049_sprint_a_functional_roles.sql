-- =============================================================================
-- Migration 0049: Sprint A — Functional Role Seeds & Additive RLS Policies
-- Adds ADMISSIONS_HEAD, FRONT_OFFICE, ADMISSIONS_COUNSELOR, HR_COORDINATOR,
-- and OPERATIONS_STAFF to public.institution_roles for all existing & future
-- institutions, plus scoped permissive RLS policies for their workspaces.
-- =============================================================================

BEGIN;

CREATE OR REPLACE FUNCTION public.seed_sprint_a_functional_roles(p_institution_id uuid)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_inserted integer := 0;
BEGIN
  WITH role_catalog(code, name, description, role_tier, scope_level) AS (
    VALUES
      (
        'ADMISSIONS_HEAD',
        'Admissions & Front Office Head',
        'Leads student intake, admissions approvals, credit overrides, and front office operations',
        'LEAD_TEAM',
        'INSTITUTION'
      ),
      (
        'FRONT_OFFICE',
        'Front Office Desk Staff',
        'Handles course registrations, student lifecycle status updates, photo booth, and temp IDs',
        'OPERATIONAL',
        'INSTITUTION'
      ),
      (
        'ADMISSIONS_COUNSELOR',
        'Admissions Counselor',
        'Manages student enquiries, applications, document verification, and onboarding handoff',
        'OPERATIONAL',
        'INSTITUTION'
      ),
      (
        'HR_COORDINATOR',
        'HR & Faculty Recruitment Coordinator',
        'Tracks faculty vacancies, cadre compliance gaps, interview stages, and staff onboarding',
        'OPERATIONAL',
        'INSTITUTION'
      ),
      (
        'OPERATIONS_STAFF',
        'Operations & Stores Staff',
        'Manages stationery, exam booklets, store stock restocking, and operational indents',
        'OPERATIONAL',
        'INSTITUTION'
      )
  ),
  inserted AS (
    INSERT INTO public.institution_roles (
      institution_id, code, name, description, role_tier, scope_level, is_system, is_active
    )
    SELECT
      p_institution_id, rc.code, rc.name, rc.description, rc.role_tier, rc.scope_level, true, true
    FROM role_catalog rc
    WHERE NOT EXISTS (
      SELECT 1
      FROM public.institution_roles ir
      WHERE ir.institution_id = p_institution_id
        AND upper(trim(ir.code)) = rc.code
    )
    RETURNING id
  )
  SELECT count(*) INTO v_inserted FROM inserted;

  RETURN v_inserted;
END;
$$;

-- Backfill all existing active institutions (AMCEC, BU Degree College, etc.)
DO $$
DECLARE
  r record;
BEGIN
  FOR r IN SELECT id FROM public.institutions WHERE deleted_at IS NULL LOOP
    PERFORM public.seed_sprint_a_functional_roles(r.id);
  END LOOP;
END;
$$;

-- Auto-seed functional roles whenever a new institution is created
CREATE OR REPLACE FUNCTION public.trg_seed_sprint_a_roles_fn()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  PERFORM public.seed_sprint_a_functional_roles(NEW.id);
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_seed_sprint_a_roles_on_institution ON public.institutions;
CREATE TRIGGER trg_seed_sprint_a_roles_on_institution
AFTER INSERT ON public.institutions
FOR EACH ROW
EXECUTE FUNCTION public.trg_seed_sprint_a_roles_fn();

-- =============================================================================
-- Additive Permissive RLS Policies (safe: OR'd with existing policies)
-- =============================================================================
DO $$
DECLARE
  t text;
BEGIN
  -- 1. Front Office & Admissions write scope (Student desk, Course Reg, Status)
  FOREACH t IN ARRAY ARRAY[
    'students',
    'student_enrollments',
    'academic_course_registrations',
    'exam_registrations',
    'exam_registration_courses'
  ]
  LOOP
    IF to_regclass('public.' || t) IS NOT NULL THEN
      EXECUTE format('DROP POLICY IF EXISTS sprint_a_front_office_rw ON public.%I', t);
      EXECUTE format(
        'CREATE POLICY sprint_a_front_office_rw ON public.%I FOR ALL TO authenticated
         USING (public.has_institution_role(institution_id, ARRAY[''FRONT_OFFICE'',''ADMISSIONS_HEAD'',''ADMISSIONS_COUNSELOR'']))
         WITH CHECK (public.has_institution_role(institution_id, ARRAY[''FRONT_OFFICE'',''ADMISSIONS_HEAD'',''ADMISSIONS_COUNSELOR'']))',
        t
      );
    END IF;
  END LOOP;

  -- 2. HR Coordinator scope (Staff Directory, Cadre/Vacancies, Leaves)
  FOREACH t IN ARRAY ARRAY[
    'staff_profiles',
    'faculty_leave_logs',
    'cadre_norms',
    'faculty_vacancies',
    'department_cadre_norms',
    'faculty_vacancy_requisitions'
  ]
  LOOP
    IF to_regclass('public.' || t) IS NOT NULL THEN
      EXECUTE format('DROP POLICY IF EXISTS sprint_a_hr_rw ON public.%I', t);
      EXECUTE format(
        'CREATE POLICY sprint_a_hr_rw ON public.%I FOR ALL TO authenticated
         USING (public.has_institution_role(institution_id, ARRAY[''HR_COORDINATOR'']))
         WITH CHECK (public.has_institution_role(institution_id, ARRAY[''HR_COORDINATOR'']))',
        t
      );
    END IF;
  END LOOP;

  -- 3. Operations & Stores scope (Indents, Stationery Stock, Lab Facilities)
  FOREACH t IN ARRAY ARRAY[
    'operational_store_items',
    'operational_indents',
    'operational_indent_items',
    'operational_stock_movements',
    'lab_facilities'
  ]
  LOOP
    IF to_regclass('public.' || t) IS NOT NULL THEN
      EXECUTE format('DROP POLICY IF EXISTS sprint_a_operations_rw ON public.%I', t);
      EXECUTE format(
        'CREATE POLICY sprint_a_operations_rw ON public.%I FOR ALL TO authenticated
         USING (public.has_institution_role(institution_id, ARRAY[''OPERATIONS_STAFF'']))
         WITH CHECK (public.has_institution_role(institution_id, ARRAY[''OPERATIONS_STAFF'']))',
        t
      );
    END IF;
  END LOOP;
END;
$$;

COMMIT;
