-- ============================================================================
-- Migration 0091: Faculty Self-Service Leave Request & R&D Verification Guard
-- Allows staff to submit their own leave requests (strictly status = RECORDED)
-- and R&D/FDP entries (strictly verification_status = PENDING) from /faculty
-- while preventing self-approval.
-- ============================================================================

BEGIN;

-- 1. Self-service INSERT into faculty_leave_logs (status strictly RECORDED)
DROP POLICY IF EXISTS faculty_leave_self_insert ON public.faculty_leave_logs;
CREATE POLICY faculty_leave_self_insert ON public.faculty_leave_logs
  FOR INSERT TO authenticated
  WITH CHECK (
    status = 'RECORDED'
    AND EXISTS (
      SELECT 1
      FROM public.staff_profiles sp
      LEFT JOIN public.user_profiles up ON up.id = auth.uid()
      WHERE sp.id = faculty_leave_logs.staff_profile_id
        AND sp.institution_id = faculty_leave_logs.institution_id
        AND sp.deleted_at IS NULL
        AND (
          sp.user_id = auth.uid()
          OR (
            up.email IS NOT NULL
            AND lower(trim(COALESCE(sp.email, ''))) = lower(trim(up.email))
          )
        )
    )
  );

-- 2. Self-service cancel (UPDATE RECORDED -> CANCELLED only)
DROP POLICY IF EXISTS faculty_leave_self_cancel ON public.faculty_leave_logs;
CREATE POLICY faculty_leave_self_cancel ON public.faculty_leave_logs
  FOR UPDATE TO authenticated
  USING (
    status = 'RECORDED'
    AND EXISTS (
      SELECT 1
      FROM public.staff_profiles sp
      LEFT JOIN public.user_profiles up ON up.id = auth.uid()
      WHERE sp.id = faculty_leave_logs.staff_profile_id
        AND sp.institution_id = faculty_leave_logs.institution_id
        AND sp.deleted_at IS NULL
        AND (
          sp.user_id = auth.uid()
          OR (
            up.email IS NOT NULL
            AND lower(trim(COALESCE(sp.email, ''))) = lower(trim(up.email))
          )
        )
    )
  )
  WITH CHECK (
    status IN ('RECORDED', 'CANCELLED')
    AND EXISTS (
      SELECT 1
      FROM public.staff_profiles sp
      LEFT JOIN public.user_profiles up ON up.id = auth.uid()
      WHERE sp.id = faculty_leave_logs.staff_profile_id
        AND sp.institution_id = faculty_leave_logs.institution_id
        AND sp.deleted_at IS NULL
        AND (
          sp.user_id = auth.uid()
          OR (
            up.email IS NOT NULL
            AND lower(trim(COALESCE(sp.email, ''))) = lower(trim(up.email))
          )
        )
    )
  );

-- 3. Harden faculty_research_records so self-service writes stay PENDING (lead roles still verify)
DROP POLICY IF EXISTS faculty_rnd_write ON public.faculty_research_records;
CREATE POLICY faculty_rnd_lead_write ON public.faculty_research_records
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
  );

DROP POLICY IF EXISTS faculty_rnd_self_insert ON public.faculty_research_records;
CREATE POLICY faculty_rnd_self_insert ON public.faculty_research_records
  FOR INSERT TO authenticated
  WITH CHECK (
    verification_status = 'PENDING'
    AND EXISTS (
      SELECT 1
      FROM public.staff_profiles sp
      LEFT JOIN public.user_profiles up ON up.id = auth.uid()
      WHERE sp.id = faculty_research_records.staff_profile_id
        AND sp.institution_id = faculty_research_records.institution_id
        AND sp.deleted_at IS NULL
        AND (
          sp.user_id = auth.uid()
          OR (
            up.email IS NOT NULL
            AND lower(trim(COALESCE(sp.email, ''))) = lower(trim(up.email))
          )
        )
    )
  );

DROP POLICY IF EXISTS faculty_rnd_self_delete_pending ON public.faculty_research_records;
CREATE POLICY faculty_rnd_self_delete_pending ON public.faculty_research_records
  FOR DELETE TO authenticated
  USING (
    verification_status = 'PENDING'
    AND EXISTS (
      SELECT 1
      FROM public.staff_profiles sp
      LEFT JOIN public.user_profiles up ON up.id = auth.uid()
      WHERE sp.id = faculty_research_records.staff_profile_id
        AND sp.institution_id = faculty_research_records.institution_id
        AND sp.deleted_at IS NULL
        AND (
          sp.user_id = auth.uid()
          OR (
            up.email IS NOT NULL
            AND lower(trim(COALESCE(sp.email, ''))) = lower(trim(up.email))
          )
        )
    )
  );

COMMIT;

-- Verification Check
SELECT
  '0091_self_service_policies' AS check_name,
  count(*)::text AS found_count,
  '5' AS expected_count,
  string_agg(policyname, ', ' ORDER BY policyname) AS details
FROM pg_policies
WHERE schemaname = 'public'
  AND policyname IN (
    'faculty_leave_self_insert',
    'faculty_leave_self_cancel',
    'faculty_rnd_lead_write',
    'faculty_rnd_self_insert',
    'faculty_rnd_self_delete_pending'
  );
