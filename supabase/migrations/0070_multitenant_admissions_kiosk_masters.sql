-- =============================================================================
-- Migration 0070: Multi-Tenant Admissions & Public /kiosk Masters
-- Relaxes Karnataka-only exam_type/category_code CHECK constraints on
-- admission_cutoff_bands, creates per-institution institution_admissions_masters,
-- and upgrades public kiosk estimator & seed RPCs to be 100% tenant-driven.
-- =============================================================================

BEGIN;

-- 1. Relax rigid CHECK constraints on admission_cutoff_bands
DO $$
DECLARE
  v_rec record;
BEGIN
  IF to_regclass('public.admission_cutoff_bands') IS NOT NULL THEN
    FOR v_rec IN
      SELECT conname
      FROM pg_constraint
      WHERE conrelid = 'public.admission_cutoff_bands'::regclass
        AND contype = 'c'
        AND (
          pg_get_constraintdef(oid) ILIKE '%exam_type%'
          OR pg_get_constraintdef(oid) ILIKE '%category_code%'
        )
    LOOP
      EXECUTE format('ALTER TABLE public.admission_cutoff_bands DROP CONSTRAINT %I', v_rec.conname);
    END LOOP;

    ALTER TABLE public.admission_cutoff_bands
      ADD CONSTRAINT admission_cutoff_bands_exam_type_check
      CHECK (length(trim(exam_type)) >= 2);

    ALTER TABLE public.admission_cutoff_bands
      ADD CONSTRAINT admission_cutoff_bands_category_code_check
      CHECK (length(trim(category_code)) >= 1);
  END IF;
END;
$$;

-- 2. Per-Institution Configurable Admissions & Kiosk Masters Table
CREATE TABLE IF NOT EXISTS public.institution_admissions_masters (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  institution_id uuid NOT NULL UNIQUE REFERENCES public.institutions(id) ON DELETE CASCADE,
  preset_applied text NOT NULL DEFAULT 'CUSTOM',
  entrance_exams_json jsonb NOT NULL DEFAULT '[]'::jsonb,
  seat_categories_json jsonb NOT NULL DEFAULT '[]'::jsonb,
  counselling_rounds_json jsonb NOT NULL DEFAULT '[]'::jsonb,
  kiosk_branding_json jsonb NOT NULL DEFAULT '{}'::jsonb,
  updated_by uuid REFERENCES auth.users(id),
  created_at timestamp with time zone NOT NULL DEFAULT timezone('utc'::text, now()),
  updated_at timestamp with time zone NOT NULL DEFAULT timezone('utc'::text, now())
);

ALTER TABLE public.institution_admissions_masters ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS inst_adm_masters_select_policy ON public.institution_admissions_masters;
CREATE POLICY inst_adm_masters_select_policy ON public.institution_admissions_masters
  FOR SELECT TO authenticated
  USING (public.is_platform_staff() OR public.is_institution_member(institution_id));

DROP POLICY IF EXISTS inst_adm_masters_write_policy ON public.institution_admissions_masters;
CREATE POLICY inst_adm_masters_write_policy ON public.institution_admissions_masters
  FOR ALL TO authenticated
  USING (
    public.is_platform_admin()
    OR public.is_institution_admin(institution_id)
    OR public.has_institution_role(
      institution_id,
      ARRAY['ADMISSIONS_OFFICER', 'ADMISSIONS_HEAD', 'PRINCIPAL_DIRECTOR', 'VICE_PRINCIPAL', 'FINANCE_CONTROLLER']
    )
  )
  WITH CHECK (
    public.is_platform_admin()
    OR public.is_institution_admin(institution_id)
    OR public.has_institution_role(
      institution_id,
      ARRAY['ADMISSIONS_OFFICER', 'ADMISSIONS_HEAD', 'PRINCIPAL_DIRECTOR', 'VICE_PRINCIPAL', 'FINANCE_CONTROLLER']
    )
  );

-- 3. Atomic Upsert RPC for Institution Admissions & Kiosk Masters
CREATE OR REPLACE FUNCTION public.upsert_institution_admissions_masters_atomic(
  p_institution_id uuid,
  p_payload jsonb
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_row public.institution_admissions_masters%ROWTYPE;
BEGIN
  IF auth.uid() IS NULL OR NOT (
    public.is_platform_admin()
    OR public.is_institution_admin(p_institution_id)
    OR public.has_institution_role(
      p_institution_id,
      ARRAY['ADMISSIONS_OFFICER', 'ADMISSIONS_HEAD', 'PRINCIPAL_DIRECTOR', 'VICE_PRINCIPAL', 'FINANCE_CONTROLLER']
    )
  ) THEN
    RAISE EXCEPTION 'Unauthorized: Admissions / Institution Head privileges required.';
  END IF;

  INSERT INTO public.institution_admissions_masters (
    institution_id,
    preset_applied,
    entrance_exams_json,
    seat_categories_json,
    counselling_rounds_json,
    kiosk_branding_json,
    updated_by,
    updated_at
  ) VALUES (
    p_institution_id,
    COALESCE(NULLIF(trim(COALESCE(p_payload->>'preset_applied', '')), ''), 'CUSTOM'),
    COALESCE(p_payload->'entrance_exams_json', '[]'::jsonb),
    COALESCE(p_payload->'seat_categories_json', '[]'::jsonb),
    COALESCE(p_payload->'counselling_rounds_json', '[]'::jsonb),
    COALESCE(p_payload->'kiosk_branding_json', '{}'::jsonb),
    auth.uid(),
    timezone('utc'::text, now())
  )
  ON CONFLICT (institution_id)
  DO UPDATE SET
    preset_applied = EXCLUDED.preset_applied,
    entrance_exams_json = EXCLUDED.entrance_exams_json,
    seat_categories_json = EXCLUDED.seat_categories_json,
    counselling_rounds_json = EXCLUDED.counselling_rounds_json,
    kiosk_branding_json = EXCLUDED.kiosk_branding_json,
    updated_by = auth.uid(),
    updated_at = timezone('utc'::text, now())
  RETURNING * INTO v_row;

  RETURN to_jsonb(v_row);
END;
$$;

-- 4. Upgrade Public /kiosk Estimator RPC to include tenant admissions_masters
CREATE OR REPLACE FUNCTION public.get_public_kiosk_cutoff_estimator(
  p_institution_id uuid,
  p_academic_year text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_ay text;
  v_cutoffs jsonb;
  v_fees jsonb;
  v_masters jsonb;
BEGIN
  v_ay := COALESCE(
    NULLIF(trim(COALESCE(p_academic_year, '')), ''),
    (SELECT trim(both '"' from setting_value::text)
     FROM public.institution_settings
     WHERE institution_id = p_institution_id AND setting_key = 'active_academic_year'
     LIMIT 1),
    CASE
      WHEN EXTRACT(MONTH FROM CURRENT_DATE) >= 5 THEN
        EXTRACT(YEAR FROM CURRENT_DATE)::int::text || '-' || right((EXTRACT(YEAR FROM CURRENT_DATE)::int + 1)::text, 2)
      ELSE
        (EXTRACT(YEAR FROM CURRENT_DATE)::int - 1)::text || '-' || right(EXTRACT(YEAR FROM CURRENT_DATE)::int::text, 2)
    END
  );

  SELECT COALESCE(jsonb_agg(
    jsonb_build_object(
      'id', cb.id,
      'institution_id', cb.institution_id,
      'academic_year', cb.academic_year,
      'program_id', cb.program_id,
      'program_code', p.code,
      'program_name', p.name,
      'program_level', p.program_level,
      'duration_years', p.duration_years,
      'exam_type', cb.exam_type,
      'category_code', cb.category_code,
      'round_label', cb.round_label,
      'opening_rank', cb.opening_rank,
      'closing_rank', cb.closing_rank,
      'annual_tuition_fee', cb.annual_tuition_fee,
      'annual_other_fee', cb.annual_other_fee,
      'remarks', cb.remarks,
      'is_active', cb.is_active
    ) ORDER BY cb.exam_type, cb.closing_rank ASC, p.code ASC
  ), '[]'::jsonb)
  INTO v_cutoffs
  FROM public.admission_cutoff_bands cb
  JOIN public.programs p ON p.id = cb.program_id AND p.deleted_at IS NULL AND p.is_active = true
  WHERE cb.institution_id = p_institution_id
    AND cb.academic_year = v_ay
    AND cb.is_active = true;

  SELECT COALESCE(jsonb_agg(
    jsonb_build_object(
      'id', fs.id,
      'program_id', fs.program_id,
      'program_level', fs.program_level,
      'admission_route', fs.admission_route,
      'template_name', fs.template_name,
      'total_amount', fs.total_amount,
      'fee_heads_json', fs.fee_heads_json
    ) ORDER BY fs.admission_route, fs.template_name
  ), '[]'::jsonb)
  INTO v_fees
  FROM public.student_fee_structures fs
  WHERE fs.institution_id = p_institution_id
    AND fs.is_active = true
    AND fs.study_year = 1
    AND (fs.academic_year = v_ay OR NOT EXISTS (
      SELECT 1 FROM public.student_fee_structures fs2
      WHERE fs2.institution_id = p_institution_id AND fs2.is_active = true AND fs2.study_year = 1 AND fs2.academic_year = v_ay
    ));

  SELECT to_jsonb(m)
  INTO v_masters
  FROM public.institution_admissions_masters m
  WHERE m.institution_id = p_institution_id
  LIMIT 1;

  RETURN jsonb_build_object(
    'academic_year', v_ay,
    'cutoffs', v_cutoffs,
    'fee_structures', v_fees,
    'admissions_masters', v_masters
  );
END;
$$;

-- 5. Upgrade seed_default_cutoff_bands_atomic to respect tenant's configured exams/categories
CREATE OR REPLACE FUNCTION public.seed_default_cutoff_bands_atomic(
  p_institution_id uuid,
  p_academic_year text DEFAULT '2026-27'
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_prog record;
  v_inserted integer := 0;
  v_kcet_gm integer;
  v_comedk_gm integer;
  v_pgcet_gm integer;
  v_master public.institution_admissions_masters%ROWTYPE;
  v_has_master boolean := false;
  v_ug_exam text;
  v_pg_exam text;
  v_primary_cat text;
  v_second_cat text;
  v_third_cat text;
BEGIN
  IF auth.uid() IS NULL OR NOT (
    public.is_platform_admin()
    OR public.is_institution_admin(p_institution_id)
    OR public.has_institution_role(
      p_institution_id,
      ARRAY['ADMISSIONS_OFFICER', 'ADMISSIONS_HEAD', 'PRINCIPAL_DIRECTOR', 'VICE_PRINCIPAL', 'FINANCE_CONTROLLER']
    )
  ) THEN
    RAISE EXCEPTION 'Unauthorized to seed cutoff bands.';
  END IF;

  SELECT * INTO v_master
  FROM public.institution_admissions_masters
  WHERE institution_id = p_institution_id
  LIMIT 1;
  v_has_master := FOUND;

  -- Non-Karnataka / Custom Tenant Masters Path
  IF v_has_master AND COALESCE(v_master.preset_applied, '') <> 'KA_ENGG_DEGREE' THEN
    SELECT elem->>'code' INTO v_ug_exam
    FROM jsonb_array_elements(v_master.entrance_exams_json) elem
    WHERE COALESCE(elem->>'entry_level', 'UG_PUC') <> 'PG_DEGREE'
    LIMIT 1;

    SELECT elem->>'code' INTO v_pg_exam
    FROM jsonb_array_elements(v_master.entrance_exams_json) elem
    WHERE COALESCE(elem->>'entry_level', '') = 'PG_DEGREE'
    LIMIT 1;

    v_ug_exam := COALESCE(NULLIF(trim(COALESCE(v_ug_exam, '')), ''), v_master.entrance_exams_json->0->>'code', 'JEE_MAIN');
    v_pg_exam := COALESCE(NULLIF(trim(COALESCE(v_pg_exam, '')), ''), v_ug_exam);
    v_primary_cat := COALESCE(NULLIF(trim(COALESCE(v_master.seat_categories_json->0->>'code', '')), ''), 'GEN');
    v_second_cat  := NULLIF(trim(COALESCE(v_master.seat_categories_json->1->>'code', '')), '');
    v_third_cat   := NULLIF(trim(COALESCE(v_master.seat_categories_json->2->>'code', '')), '');

    FOR v_prog IN
      SELECT id, code, name, upper(program_level) AS lvl
      FROM public.programs
      WHERE institution_id = p_institution_id
        AND deleted_at IS NULL
        AND is_active = true
        AND is_admissions_open = true
    LOOP
      IF v_prog.lvl = 'PG' OR upper(v_prog.code) ~ '^(MBA|MCA|MTECH|MSC|MCOM)' THEN
        v_pgcet_gm := 8500;
        INSERT INTO public.admission_cutoff_bands (
          institution_id, academic_year, program_id, exam_type, category_code, round_label, closing_rank, created_by, updated_by
        ) VALUES (
          p_institution_id, p_academic_year, v_prog.id, v_pg_exam, v_primary_cat, 'R2 Closing', v_pgcet_gm, auth.uid(), auth.uid()
        ) ON CONFLICT (institution_id, academic_year, program_id, exam_type, category_code) DO NOTHING;
        v_inserted := v_inserted + 1;
      ELSE
        v_kcet_gm := CASE
          WHEN upper(v_prog.code) ~ '(^CS|^CSE)' THEN 35000
          WHEN upper(v_prog.code) ~ '(AI|ML|DS|CI|CD|IS)' THEN 45000
          WHEN upper(v_prog.code) ~ '(^EC|^ECE)' THEN 62000
          ELSE 80000
        END;
        INSERT INTO public.admission_cutoff_bands (
          institution_id, academic_year, program_id, exam_type, category_code, round_label, closing_rank, created_by, updated_by
        ) VALUES (
          p_institution_id, p_academic_year, v_prog.id, v_ug_exam, v_primary_cat, 'R2 Closing', v_kcet_gm, auth.uid(), auth.uid()
        ) ON CONFLICT (institution_id, academic_year, program_id, exam_type, category_code) DO NOTHING;
        v_inserted := v_inserted + 1;

        IF v_second_cat IS NOT NULL THEN
          INSERT INTO public.admission_cutoff_bands (
            institution_id, academic_year, program_id, exam_type, category_code, round_label, closing_rank, created_by, updated_by
          ) VALUES (
            p_institution_id, p_academic_year, v_prog.id, v_ug_exam, v_second_cat, 'R2 Closing', round(v_kcet_gm * 1.2)::integer, auth.uid(), auth.uid()
          ) ON CONFLICT (institution_id, academic_year, program_id, exam_type, category_code) DO NOTHING;
          v_inserted := v_inserted + 1;
        END IF;

        IF v_third_cat IS NOT NULL THEN
          INSERT INTO public.admission_cutoff_bands (
            institution_id, academic_year, program_id, exam_type, category_code, round_label, closing_rank, created_by, updated_by
          ) VALUES (
            p_institution_id, p_academic_year, v_prog.id, v_ug_exam, v_third_cat, 'R2 Closing', round(v_kcet_gm * 1.45)::integer, auth.uid(), auth.uid()
          ) ON CONFLICT (institution_id, academic_year, program_id, exam_type, category_code) DO NOTHING;
          v_inserted := v_inserted + 1;
        END IF;
      END IF;
    END LOOP;

    RETURN jsonb_build_object('inserted_count', v_inserted, 'preset', COALESCE(v_master.preset_applied, 'CUSTOM'));
  END IF;

  -- Default / Karnataka Engineering & PG Reference Bands
  FOR v_prog IN
    SELECT id, code, name, upper(program_level) AS lvl
    FROM public.programs
    WHERE institution_id = p_institution_id
      AND deleted_at IS NULL
      AND is_active = true
      AND is_admissions_open = true
  LOOP
    IF v_prog.lvl = 'PG' OR upper(v_prog.code) ~ '^(MBA|MCA|MTECH|SCS|SDS)' THEN
      v_pgcet_gm := CASE
        WHEN upper(v_prog.code) LIKE '%MCA%' THEN 6500
        WHEN upper(v_prog.code) LIKE '%MBA%' THEN 12500
        ELSE 4800
      END;

      INSERT INTO public.admission_cutoff_bands (
        institution_id, academic_year, program_id, exam_type, category_code, round_label, closing_rank, created_by, updated_by
      ) VALUES
        (p_institution_id, p_academic_year, v_prog.id, 'PGCET', 'GM',  'R2 Closing', v_pgcet_gm, auth.uid(), auth.uid()),
        (p_institution_id, p_academic_year, v_prog.id, 'PGCET', '2AG', 'R2 Closing', round(v_pgcet_gm * 1.25)::integer, auth.uid(), auth.uid()),
        (p_institution_id, p_academic_year, v_prog.id, 'PGCET', 'SCG', 'R2 Closing', round(v_pgcet_gm * 1.55)::integer, auth.uid(), auth.uid())
      ON CONFLICT (institution_id, academic_year, program_id, exam_type, category_code) DO NOTHING;
      v_inserted := v_inserted + 3;
    ELSE
      v_kcet_gm := CASE
        WHEN upper(v_prog.code) ~ '(^CS|^CSE)' THEN 36000
        WHEN upper(v_prog.code) ~ '(AI|ML|DS|CI|CD|IS)' THEN 45000
        WHEN upper(v_prog.code) ~ '(^EC|^ECE)' THEN 62000
        WHEN upper(v_prog.code) ~ '(^EE|^EEE)' THEN 92000
        WHEN upper(v_prog.code) ~ '(^ME|^CV|^CE)' THEN 135000
        ELSE 78000
      END;
      v_comedk_gm := CASE
        WHEN upper(v_prog.code) ~ '(^CS|^CSE)' THEN 42000
        WHEN upper(v_prog.code) ~ '(AI|ML|DS|CI|CD|IS)' THEN 54000
        WHEN upper(v_prog.code) ~ '(^EC|^ECE)' THEN 72000
        ELSE 88000
      END;

      INSERT INTO public.admission_cutoff_bands (
        institution_id, academic_year, program_id, exam_type, category_code, round_label, closing_rank, created_by, updated_by
      ) VALUES
        (p_institution_id, p_academic_year, v_prog.id, 'KCET',   'GM',  'R2 Closing', v_kcet_gm, auth.uid(), auth.uid()),
        (p_institution_id, p_academic_year, v_prog.id, 'KCET',   '2AG', 'R2 Closing', round(v_kcet_gm * 1.18)::integer, auth.uid(), auth.uid()),
        (p_institution_id, p_academic_year, v_prog.id, 'KCET',   '3BG', 'R2 Closing', round(v_kcet_gm * 1.10)::integer, auth.uid(), auth.uid()),
        (p_institution_id, p_academic_year, v_prog.id, 'KCET',   'SCG', 'R2 Closing', round(v_kcet_gm * 1.75)::integer, auth.uid(), auth.uid()),
        (p_institution_id, p_academic_year, v_prog.id, 'KCET',   'STG', 'R2 Closing', round(v_kcet_gm * 1.85)::integer, auth.uid(), auth.uid()),
        (p_institution_id, p_academic_year, v_prog.id, 'KCET',   'SNQ', 'R2 Closing', round(v_kcet_gm * 0.72)::integer, auth.uid(), auth.uid()),
        (p_institution_id, p_academic_year, v_prog.id, 'COMEDK', 'GM',  'R2 Closing', v_comedk_gm, auth.uid(), auth.uid())
      ON CONFLICT (institution_id, academic_year, program_id, exam_type, category_code) DO NOTHING;
      v_inserted := v_inserted + 7;
    END IF;
  END LOOP;

  RETURN jsonb_build_object('inserted_count', v_inserted, 'preset', 'KA_ENGG_DEGREE');
END;
$$;

GRANT EXECUTE ON FUNCTION public.upsert_institution_admissions_masters_atomic(uuid, jsonb) TO authenticated;
GRANT EXECUTE ON FUNCTION public.get_public_kiosk_cutoff_estimator(uuid, text) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.seed_default_cutoff_bands_atomic(uuid, text) TO authenticated;

COMMIT;
