-- ============================================================================
-- Migration 0092: Faculty Self-Service Profile Photo Upload (Private Storage)
-- Allows staff to upload/update strictly their own passport photo at
-- tenant-private-assets/{institution_id}/staff/{EMPLOYEE_CODE}.jpg via /faculty
-- without granting broad UPDATE permissions on staff_profiles.
-- ============================================================================

BEGIN;

-- 1. Helper: verify storage object path belongs to caller's own staff_profiles row
CREATE OR REPLACE FUNCTION public.is_own_staff_photo_path(p_object_name text)
RETURNS boolean
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, storage
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_parts text[];
  v_inst_id uuid;
  v_folder text;
  v_file text;
  v_stem text;
BEGIN
  IF v_uid IS NULL OR p_object_name IS NULL THEN
    RETURN false;
  END IF;

  v_parts := storage.foldername(p_object_name);
  v_inst_id := public.try_parse_uuid(v_parts[1]);
  v_folder := lower(COALESCE(v_parts[2], ''));

  IF v_inst_id IS NULL OR v_folder <> 'staff' THEN
    RETURN false;
  END IF;

  v_file := split_part(p_object_name, '/', 3);
  IF v_file = '' OR position('/' in substring(p_object_name from position('/staff/' in p_object_name) + 7)) > 0 THEN
    RETURN false;
  END IF;

  v_stem := upper(regexp_replace(regexp_replace(v_file, '\.[^.]+$', ''), '[^A-Za-z0-9_-]', '', 'g'));
  IF v_stem = '' THEN
    RETURN false;
  END IF;

  RETURN EXISTS (
    SELECT 1
    FROM public.staff_profiles sp
    LEFT JOIN public.user_profiles up ON up.id = v_uid
    WHERE sp.institution_id = v_inst_id
      AND sp.deleted_at IS NULL
      AND upper(regexp_replace(trim(sp.employee_code), '[^A-Za-z0-9_-]', '', 'g')) = v_stem
      AND (
        sp.user_id = v_uid
        OR (
          up.email IS NOT NULL
          AND lower(trim(COALESCE(sp.email, ''))) = lower(trim(up.email))
        )
      )
  );
END;
$$;

REVOKE ALL ON FUNCTION public.is_own_staff_photo_path(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.is_own_staff_photo_path(text) TO authenticated;

-- 2. Scoped Storage RLS policies on tenant-private-assets/{inst}/staff/{code}.*
DROP POLICY IF EXISTS private_assets_staff_self_insert ON storage.objects;
CREATE POLICY private_assets_staff_self_insert ON storage.objects
  FOR INSERT TO authenticated
  WITH CHECK (
    bucket_id = 'tenant-private-assets'
    AND public.is_own_staff_photo_path(name)
  );

DROP POLICY IF EXISTS private_assets_staff_self_update ON storage.objects;
CREATE POLICY private_assets_staff_self_update ON storage.objects
  FOR UPDATE TO authenticated
  USING (
    bucket_id = 'tenant-private-assets'
    AND public.is_own_staff_photo_path(name)
  )
  WITH CHECK (
    bucket_id = 'tenant-private-assets'
    AND public.is_own_staff_photo_path(name)
  );

-- 3. Narrow SECURITY DEFINER RPC to update ONLY photo_url on own staff_profiles row
CREATE OR REPLACE FUNCTION public.update_my_staff_photo(
  p_institution_id uuid,
  p_photo_url text,
  p_staff_profile_id uuid DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_clean_path text := trim(COALESCE(p_photo_url, ''));
  v_staff record;
  v_is_admin boolean := false;
  v_expected_prefix text;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required.';
  END IF;

  v_is_admin := (
    public.is_platform_admin()
    OR public.is_institution_admin(p_institution_id)
    OR public.has_institution_role(
      p_institution_id,
      ARRAY['PRINCIPAL_DIRECTOR', 'VICE_PRINCIPAL', 'EXAM_CONTROLLER', 'HR_COORDINATOR']
    )
  );

  IF p_staff_profile_id IS NOT NULL AND v_is_admin THEN
    SELECT id, employee_code
    INTO v_staff
    FROM public.staff_profiles
    WHERE id = p_staff_profile_id
      AND institution_id = p_institution_id
      AND deleted_at IS NULL
    LIMIT 1;
  ELSE
    SELECT sp.id, sp.employee_code
    INTO v_staff
    FROM public.staff_profiles sp
    LEFT JOIN public.user_profiles up ON up.id = v_uid
    WHERE sp.institution_id = p_institution_id
      AND sp.deleted_at IS NULL
      AND (
        sp.user_id = v_uid
        OR (
          up.email IS NOT NULL
          AND lower(trim(COALESCE(sp.email, ''))) = lower(trim(up.email))
        )
      )
    ORDER BY (sp.user_id = v_uid) DESC, sp.is_active DESC
    LIMIT 1;
  END IF;

  IF v_staff.id IS NULL THEN
    RAISE EXCEPTION 'No linked staff profile found for this account.';
  END IF;

  v_expected_prefix := p_institution_id::text || '/staff/' ||
    upper(regexp_replace(trim(v_staff.employee_code), '[^A-Za-z0-9_-]', '', 'g')) || '.';

  IF left(v_clean_path, length(v_expected_prefix)) <> v_expected_prefix
     OR v_clean_path !~* '\.(jpg|jpeg|png|webp)$' THEN
    RAISE EXCEPTION 'Invalid staff photo storage path.';
  END IF;

  UPDATE public.staff_profiles
  SET
    photo_url = v_clean_path,
    updated_at = timezone('utc'::text, now())
  WHERE id = v_staff.id
    AND institution_id = p_institution_id;

  RETURN jsonb_build_object(
    'ok', true,
    'staff_profile_id', v_staff.id,
    'photo_url', v_clean_path
  );
END;
$$;

REVOKE ALL ON FUNCTION public.update_my_staff_photo(uuid, text, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.update_my_staff_photo(uuid, text, uuid) TO authenticated;

COMMIT;

-- Verification Check
SELECT
  '0092_staff_photo_rpcs' AS check_name,
  count(*)::text AS found_count,
  '2' AS expected_count,
  string_agg(routine_name, ', ' ORDER BY routine_name) AS details
FROM information_schema.routines
WHERE routine_schema = 'public'
  AND routine_name IN ('is_own_staff_photo_path', 'update_my_staff_photo')

UNION ALL

SELECT
  '0092_storage_policies' AS check_name,
  count(*)::text AS found_count,
  '2' AS expected_count,
  string_agg(policyname, ', ' ORDER BY policyname) AS details
FROM pg_policies
WHERE schemaname = 'storage'
  AND tablename = 'objects'
  AND policyname IN ('private_assets_staff_self_insert', 'private_assets_staff_self_update');
