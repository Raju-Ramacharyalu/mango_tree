-- =============================================================================
-- Migration 0065: KCET / COMEDK / PGCET Cutoff Bands & Public Kiosk Fee Estimator
-- Enables prospective students on /kiosk to check rank eligibility and live
-- Year-1 fee estimates pulled from student_fee_structures before taking a token.
-- =============================================================================

BEGIN;

CREATE TABLE IF NOT EXISTS public.admission_cutoff_bands (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  institution_id uuid NOT NULL REFERENCES public.institutions(id) ON DELETE CASCADE,
  academic_year text NOT NULL DEFAULT '2026-27',
  program_id uuid NOT NULL REFERENCES public.programs(id) ON DELETE CASCADE,
  exam_type text NOT NULL CHECK (exam_type IN ('KCET', 'COMEDK', 'PGCET', 'DCET', 'MANAGEMENT')),
  category_code text NOT NULL DEFAULT 'GM' CHECK (
    category_code IN ('GM', '1G', '2AG', '2BG', '3AG', '3BG', 'SCG', 'STG', 'SNQ', 'ALL')
  ),
  round_label text NOT NULL DEFAULT 'R2 Closing',
  opening_rank integer CHECK (opening_rank IS NULL OR opening_rank > 0),
  closing_rank integer NOT NULL CHECK (closing_rank > 0),
  annual_tuition_fee numeric(12,2) CHECK (annual_tuition_fee IS NULL OR annual_tuition_fee >= 0),
  annual_other_fee numeric(12,2) NOT NULL DEFAULT 0 CHECK (annual_other_fee >= 0),
  remarks text,
  is_active boolean NOT NULL DEFAULT true,
  created_by uuid REFERENCES auth.users(id),
  updated_by uuid REFERENCES auth.users(id),
  created_at timestamp with time zone NOT NULL DEFAULT timezone('utc'::text, now()),
  updated_at timestamp with time zone NOT NULL DEFAULT timezone('utc'::text, now()),
  UNIQUE (institution_id, academic_year, program_id, exam_type, category_code)
);

CREATE INDEX IF NOT EXISTS idx_cutoff_bands_inst_ay_exam
  ON public.admission_cutoff_bands (institution_id, academic_year, exam_type)
  WHERE is_active = true;

ALTER TABLE public.admission_cutoff_bands ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS cutoff_bands_select_policy ON public.admission_cutoff_bands;
CREATE POLICY cutoff_bands_select_policy ON public.admission_cutoff_bands
  FOR SELECT TO authenticated
  USING (public.is_platform_staff() OR public.is_institution_member(institution_id));

DROP POLICY IF EXISTS cutoff_bands_write_policy ON public.admission_cutoff_bands;
CREATE POLICY cutoff_bands_write_policy ON public.admission_cutoff_bands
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

-- Public RPC for /kiosk Cutoff & Fee Estimator (returns active cutoffs + Year-1 fee structures)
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
BEGIN
  v_ay := COALESCE(
    NULLIF(trim(COALESCE(p_academic_year, '')), ''),
    (SELECT trim(both '"' from setting_value::text)
     FROM public.institution_settings
     WHERE institution_id = p_institution_id AND setting_key = 'active_academic_year'
     LIMIT 1),
    '2026-27'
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

  RETURN jsonb_build_object(
    'academic_year', v_ay,
    'cutoffs', v_cutoffs,
    'fee_structures', v_fees
  );
END;
$$;

-- One-click Karnataka Reference Cutoff Seeder for open programs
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

  RETURN jsonb_build_object('inserted_count', v_inserted);
END;
$$;

GRANT EXECUTE ON FUNCTION public.get_public_kiosk_cutoff_estimator(uuid, text) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.seed_default_cutoff_bands_atomic(uuid, text) TO authenticated;

COMMIT;
