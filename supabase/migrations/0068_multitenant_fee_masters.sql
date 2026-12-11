-- =============================================================================
-- Migration 0068: Multi-Tenant Institution Fee Masters
-- Removes hardcoded Karnataka/VTU CHECK enums from student_fee_structures and
-- adds per-institution configurable masters for Admission Routes, Program Levels
-- & Max Study Years, Reusable Fee Head Catalogs, Subsidy Schemes & Tenure Splits.
-- =============================================================================

BEGIN;

-- 1. Relax rigid hardcoded CHECK constraints on student_fee_structures
DO $$
DECLARE
  v_rec record;
BEGIN
  FOR v_rec IN
    SELECT conname
    FROM pg_constraint
    WHERE conrelid = 'public.student_fee_structures'::regclass
      AND contype = 'c'
      AND (
        pg_get_constraintdef(oid) ILIKE '%admission_route%'
        OR pg_get_constraintdef(oid) ILIKE '%program_level%'
        OR pg_get_constraintdef(oid) ILIKE '%study_year%'
      )
  LOOP
    EXECUTE format('ALTER TABLE public.student_fee_structures DROP CONSTRAINT %I', v_rec.conname);
  END LOOP;

  ALTER TABLE public.student_fee_structures
    ADD CONSTRAINT student_fee_structures_admission_route_check
    CHECK (length(trim(admission_route)) >= 2);

  ALTER TABLE public.student_fee_structures
    ADD CONSTRAINT student_fee_structures_program_level_check
    CHECK (length(trim(program_level)) >= 2);

  ALTER TABLE public.student_fee_structures
    ADD CONSTRAINT student_fee_structures_study_year_check
    CHECK (study_year >= 1 AND study_year <= 10);
END;
$$;

-- 2. Per-Institution Configurable Fee Masters Table
CREATE TABLE IF NOT EXISTS public.institution_fee_masters (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  institution_id uuid NOT NULL UNIQUE REFERENCES public.institutions(id) ON DELETE CASCADE,
  currency_code text NOT NULL DEFAULT 'INR',
  preset_applied text NOT NULL DEFAULT 'CUSTOM',
  admission_routes_json jsonb NOT NULL DEFAULT '[]'::jsonb,
  program_levels_json jsonb NOT NULL DEFAULT '[]'::jsonb,
  fee_heads_catalog_json jsonb NOT NULL DEFAULT '[]'::jsonb,
  subsidy_schemes_json jsonb NOT NULL DEFAULT '[]'::jsonb,
  tenure_presets_json jsonb NOT NULL DEFAULT '[]'::jsonb,
  updated_by uuid REFERENCES auth.users(id),
  created_at timestamp with time zone NOT NULL DEFAULT timezone('utc'::text, now()),
  updated_at timestamp with time zone NOT NULL DEFAULT timezone('utc'::text, now())
);

ALTER TABLE public.institution_fee_masters ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS inst_fee_masters_select_policy ON public.institution_fee_masters;
CREATE POLICY inst_fee_masters_select_policy ON public.institution_fee_masters
  FOR SELECT TO authenticated
  USING (public.is_platform_staff() OR public.is_institution_member(institution_id));

DROP POLICY IF EXISTS inst_fee_masters_write_policy ON public.institution_fee_masters;
CREATE POLICY inst_fee_masters_write_policy ON public.institution_fee_masters
  FOR ALL TO authenticated
  USING (
    public.is_platform_admin()
    OR public.is_institution_admin(institution_id)
    OR public.has_institution_role(
      institution_id,
      ARRAY['PRINCIPAL_DIRECTOR', 'VICE_PRINCIPAL', 'FINANCE_CONTROLLER']
    )
  )
  WITH CHECK (
    public.is_platform_admin()
    OR public.is_institution_admin(institution_id)
    OR public.has_institution_role(
      institution_id,
      ARRAY['PRINCIPAL_DIRECTOR', 'VICE_PRINCIPAL', 'FINANCE_CONTROLLER']
    )
  );

-- 3. Atomic Upsert RPC for Institution Fee Masters
CREATE OR REPLACE FUNCTION public.upsert_institution_fee_masters_atomic(
  p_institution_id uuid,
  p_payload jsonb
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_row public.institution_fee_masters%ROWTYPE;
BEGIN
  IF auth.uid() IS NULL OR NOT (
    public.is_platform_admin()
    OR public.is_institution_admin(p_institution_id)
    OR public.has_institution_role(
      p_institution_id,
      ARRAY['PRINCIPAL_DIRECTOR', 'VICE_PRINCIPAL', 'FINANCE_CONTROLLER']
    )
  ) THEN
    RAISE EXCEPTION 'Unauthorized: Institution Head / Principal / Finance Controller privileges required.';
  END IF;

  INSERT INTO public.institution_fee_masters (
    institution_id,
    currency_code,
    preset_applied,
    admission_routes_json,
    program_levels_json,
    fee_heads_catalog_json,
    subsidy_schemes_json,
    tenure_presets_json,
    updated_by,
    updated_at
  ) VALUES (
    p_institution_id,
    COALESCE(NULLIF(upper(trim(COALESCE(p_payload->>'currency_code', ''))), ''), 'INR'),
    COALESCE(NULLIF(trim(COALESCE(p_payload->>'preset_applied', '')), ''), 'CUSTOM'),
    COALESCE(p_payload->'admission_routes_json', '[]'::jsonb),
    COALESCE(p_payload->'program_levels_json', '[]'::jsonb),
    COALESCE(p_payload->'fee_heads_catalog_json', '[]'::jsonb),
    COALESCE(p_payload->'subsidy_schemes_json', '[]'::jsonb),
    COALESCE(p_payload->'tenure_presets_json', '[]'::jsonb),
    auth.uid(),
    timezone('utc'::text, now())
  )
  ON CONFLICT (institution_id)
  DO UPDATE SET
    currency_code = EXCLUDED.currency_code,
    preset_applied = EXCLUDED.preset_applied,
    admission_routes_json = EXCLUDED.admission_routes_json,
    program_levels_json = EXCLUDED.program_levels_json,
    fee_heads_catalog_json = EXCLUDED.fee_heads_catalog_json,
    subsidy_schemes_json = EXCLUDED.subsidy_schemes_json,
    tenure_presets_json = EXCLUDED.tenure_presets_json,
    updated_by = auth.uid(),
    updated_at = timezone('utc'::text, now())
  RETURNING * INTO v_row;

  RETURN to_jsonb(v_row);
END;
$$;

GRANT EXECUTE ON FUNCTION public.upsert_institution_fee_masters_atomic(uuid, jsonb) TO authenticated;

COMMIT;
