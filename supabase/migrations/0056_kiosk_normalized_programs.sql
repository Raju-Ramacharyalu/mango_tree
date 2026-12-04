-- =============================================================================
-- Migration 0056: Exclude Non-Admitting Service/Common Programs from Admissions
-- Adds programs.is_admissions_open (default true), marks COMMON/BS/HM/BSH/MAT/
-- PHY/CHE/GEN/ONLINE placeholders false, and filters them in kiosk & admissions RPCs.
-- =============================================================================

BEGIN;

ALTER TABLE public.programs
  ADD COLUMN IF NOT EXISTS is_admissions_open boolean NOT NULL DEFAULT true;

UPDATE public.programs
SET is_admissions_open = false
WHERE upper(regexp_replace(trim(code), '\s+', '_', 'g')) IN (
    'COMMON', 'COMM', 'BS', 'BSH', 'BS&H', 'HM', 'HSS', 'HUM',
    'MAT', 'MATH', 'MATHS', 'PHY', 'PHYS', 'CHE', 'CHEM',
    'GEN', 'GENERAL', 'FY', 'FE', 'FIRSTYEAR', 'FIRST_YEAR',
    'OE', 'OPEN_ELECTIVE', 'NPTEL', 'ONLINE', 'ALL', 'MISC', 'OTH', 'OTHER'
  )
  OR name ~* '\m(basic\s+sciences?|humanities|common\s*(cycle|course|first\s*year|program)?|open\s*elective)\M';

-- Update Group Admissions scope RPC to return only admitting programs
CREATE OR REPLACE FUNCTION public.get_admissions_group_scope(p_institution_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_org_id uuid;
  v_org jsonb := NULL;
  v_inst_ids uuid[];
  v_institutions jsonb;
  v_programs jsonb;
  v_periods jsonb;
BEGIN
  SELECT organization_id INTO v_org_id
  FROM public.institutions
  WHERE id = p_institution_id AND deleted_at IS NULL;

  IF NOT public.can_access_group_admissions(v_org_id, p_institution_id) THEN
    RAISE EXCEPTION 'Unauthorized to access Group Admissions workspace';
  END IF;

  IF v_org_id IS NOT NULL THEN
    SELECT jsonb_build_object('id', o.id, 'code', o.code, 'name', o.name)
    INTO v_org
    FROM public.organizations o
    WHERE o.id = v_org_id AND o.deleted_at IS NULL;

    SELECT array_agg(i.id ORDER BY i.code)
    INTO v_inst_ids
    FROM public.institutions i
    WHERE i.organization_id = v_org_id AND i.deleted_at IS NULL AND i.status = 'ACTIVE';
  END IF;

  IF v_inst_ids IS NULL OR array_length(v_inst_ids, 1) IS NULL THEN
    v_inst_ids := ARRAY[p_institution_id];
  END IF;

  SELECT COALESCE(jsonb_agg(
    jsonb_build_object(
      'id', i.id,
      'code', i.code,
      'name', i.name,
      'short_name', i.short_name,
      'university_affiliation', i.university_affiliation,
      'institution_type', i.institution_type
    ) ORDER BY i.code
  ), '[]'::jsonb)
  INTO v_institutions
  FROM public.institutions i
  WHERE i.id = ANY(v_inst_ids);

  SELECT COALESCE(jsonb_agg(
    jsonb_build_object(
      'id', p.id,
      'institution_id', p.institution_id,
      'code', p.code,
      'name', p.name,
      'program_level', p.program_level
    ) ORDER BY p.program_level, p.name, p.code
  ), '[]'::jsonb)
  INTO v_programs
  FROM public.programs p
  WHERE p.institution_id = ANY(v_inst_ids)
    AND p.deleted_at IS NULL
    AND p.is_active = true
    AND p.is_admissions_open = true;

  SELECT COALESCE(jsonb_agg(
    jsonb_build_object(
      'id', ap.id,
      'institution_id', ap.institution_id,
      'code', ap.code,
      'name', ap.name,
      'sequence_number', ap.sequence_number
    ) ORDER BY ap.sequence_number
  ), '[]'::jsonb)
  INTO v_periods
  FROM public.academic_periods ap
  WHERE ap.institution_id = ANY(v_inst_ids) AND ap.is_active = true;

  RETURN jsonb_build_object(
    'organization', v_org,
    'institutions', v_institutions,
    'programs', v_programs,
    'periods', v_periods
  );
END;
$$;

-- Update Public Kiosk Context RPC to return only admitting programs
CREATE OR REPLACE FUNCTION public.get_public_kiosk_context(
  p_org_code text DEFAULT NULL,
  p_inst_code text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_org_id uuid := NULL;
  v_org jsonb := NULL;
  v_inst_ids uuid[];
  v_institutions jsonb;
  v_programs jsonb;
  v_default_ay text;
BEGIN
  IF NULLIF(trim(COALESCE(p_inst_code, '')), '') IS NOT NULL THEN
    SELECT array_agg(i.id ORDER BY i.code), max(i.organization_id::text)::uuid
    INTO v_inst_ids, v_org_id
    FROM public.institutions i
    WHERE upper(trim(i.code)) = upper(trim(p_inst_code))
      AND i.deleted_at IS NULL
      AND i.status = 'ACTIVE';
  ELSIF NULLIF(trim(COALESCE(p_org_code, '')), '') IS NOT NULL THEN
    SELECT o.id INTO v_org_id
    FROM public.organizations o
    WHERE upper(trim(o.code)) = upper(trim(p_org_code))
      AND o.deleted_at IS NULL
      AND o.is_active = true
    LIMIT 1;

    IF v_org_id IS NOT NULL THEN
      SELECT array_agg(i.id ORDER BY i.code)
      INTO v_inst_ids
      FROM public.institutions i
      WHERE i.organization_id = v_org_id
        AND i.deleted_at IS NULL
        AND i.status = 'ACTIVE';
    END IF;
  END IF;

  IF v_inst_ids IS NULL OR array_length(v_inst_ids, 1) IS NULL THEN
    SELECT array_agg(i.id ORDER BY i.code)
    INTO v_inst_ids
    FROM public.institutions i
    WHERE i.deleted_at IS NULL AND i.status = 'ACTIVE';

    SELECT i.organization_id INTO v_org_id
    FROM public.institutions i
    WHERE i.id = v_inst_ids[1];
  END IF;

  IF v_org_id IS NOT NULL THEN
    SELECT jsonb_build_object('id', o.id, 'code', o.code, 'name', o.name)
    INTO v_org
    FROM public.organizations o
    WHERE o.id = v_org_id AND o.deleted_at IS NULL;
  END IF;

  SELECT COALESCE(jsonb_agg(
    jsonb_build_object(
      'id', i.id,
      'code', i.code,
      'name', i.name,
      'short_name', i.short_name,
      'university_affiliation', i.university_affiliation,
      'institution_type', i.institution_type,
      'logo_url', i.logo_url,
      'city', i.city
    ) ORDER BY i.code
  ), '[]'::jsonb)
  INTO v_institutions
  FROM public.institutions i
  WHERE i.id = ANY(COALESCE(v_inst_ids, ARRAY[]::uuid[]));

  SELECT COALESCE(jsonb_agg(
    jsonb_build_object(
      'id', p.id,
      'institution_id', p.institution_id,
      'code', p.code,
      'name', p.name,
      'program_level', p.program_level
    ) ORDER BY p.program_level, p.name, p.code
  ), '[]'::jsonb)
  INTO v_programs
  FROM public.programs p
  WHERE p.institution_id = ANY(COALESCE(v_inst_ids, ARRAY[]::uuid[]))
    AND p.deleted_at IS NULL
    AND p.is_active = true
    AND p.is_admissions_open = true;

  SELECT COALESCE(
    (
      SELECT trim(both '"' from setting_value::text)
      FROM public.institution_settings
      WHERE institution_id = v_inst_ids[1]
        AND setting_key = 'active_academic_year'
      LIMIT 1
    ),
    to_char(timezone('Asia/Kolkata', now()), 'YYYY') || '-' || to_char(timezone('Asia/Kolkata', now()) + interval '1 year', 'YY')
  )
  INTO v_default_ay;

  RETURN jsonb_build_object(
    'organization', v_org,
    'institutions', v_institutions,
    'programs', v_programs,
    'default_academic_year', v_default_ay
  );
END;
$$;

COMMIT;
