-- =============================================================================
-- Migration 0072: Running Cohort-to-Scheme Context Matrix & AY-Scoped BOE Panels
-- 1. Adds public.academic_scheme_matrix (AY x Term x Program Level x Sem -> Scheme Year)
-- 2. Decouples boe_nominations from legacy exam cycles by making exam_cycle_id
--    optional and adding academic_year, term, scheme_year, program_level, semester_number.
-- =============================================================================

BEGIN;

CREATE TABLE IF NOT EXISTS public.academic_scheme_matrix (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  institution_id uuid NOT NULL REFERENCES public.institutions(id) ON DELETE CASCADE,
  academic_year text NOT NULL,
  term text NOT NULL CHECK (term IN ('ODD', 'EVEN', 'SUMMER')),
  program_level text NOT NULL DEFAULT 'UG' CHECK (length(trim(program_level)) >= 2),
  semester_number integer NOT NULL CHECK (semester_number >= 1 AND semester_number <= 16),
  scheme_year integer NOT NULL CHECK (scheme_year >= 10 AND scheme_year <= 99),
  cohort_label text NOT NULL DEFAULT '',
  is_active boolean NOT NULL DEFAULT true,
  created_by uuid REFERENCES auth.users(id),
  updated_by uuid REFERENCES auth.users(id),
  created_at timestamp with time zone NOT NULL DEFAULT timezone('utc'::text, now()),
  updated_at timestamp with time zone NOT NULL DEFAULT timezone('utc'::text, now()),
  CONSTRAINT uq_academic_scheme_matrix_scope UNIQUE (
    institution_id, academic_year, term, program_level, semester_number
  )
);

CREATE INDEX IF NOT EXISTS idx_academic_scheme_matrix_lookup
  ON public.academic_scheme_matrix (institution_id, academic_year, term, is_active);

ALTER TABLE public.academic_scheme_matrix ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS academic_scheme_matrix_select ON public.academic_scheme_matrix;
CREATE POLICY academic_scheme_matrix_select ON public.academic_scheme_matrix
  FOR SELECT TO authenticated
  USING (public.is_platform_staff() OR public.is_institution_member(institution_id));

DROP POLICY IF EXISTS academic_scheme_matrix_write ON public.academic_scheme_matrix;
CREATE POLICY academic_scheme_matrix_write ON public.academic_scheme_matrix
  FOR ALL TO authenticated
  USING (
    public.is_platform_admin()
    OR public.is_institution_admin(institution_id)
    OR public.has_institution_role(
      institution_id,
      ARRAY['PRINCIPAL_DIRECTOR'::text, 'VICE_PRINCIPAL'::text, 'EXAM_CONTROLLER'::text, 'DEAN_ACADEMICS'::text, 'ACADEMIC_ADMIN'::text]
    )
  )
  WITH CHECK (
    public.is_platform_admin()
    OR public.is_institution_admin(institution_id)
    OR public.has_institution_role(
      institution_id,
      ARRAY['PRINCIPAL_DIRECTOR'::text, 'VICE_PRINCIPAL'::text, 'EXAM_CONTROLLER'::text, 'DEAN_ACADEMICS'::text, 'ACADEMIC_ADMIN'::text]
    )
  );

ALTER TABLE public.boe_nominations
  ALTER COLUMN exam_cycle_id DROP NOT NULL;

ALTER TABLE public.boe_nominations
  ADD COLUMN IF NOT EXISTS academic_year text,
  ADD COLUMN IF NOT EXISTS term text,
  ADD COLUMN IF NOT EXISTS scheme_year integer,
  ADD COLUMN IF NOT EXISTS program_level text DEFAULT 'UG',
  ADD COLUMN IF NOT EXISTS semester_number integer;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'boe_nominations_term_check') THEN
    ALTER TABLE public.boe_nominations
      ADD CONSTRAINT boe_nominations_term_check
      CHECK (term IS NULL OR term IN ('ODD', 'EVEN', 'SUMMER', 'SPECIAL'));
  END IF;
END;
$$;

UPDATE public.boe_nominations bn
SET
  academic_year = COALESCE(bn.academic_year, ec.academic_year),
  term = COALESCE(bn.term, CASE WHEN ec.term IN ('ODD', 'EVEN', 'SUMMER', 'SPECIAL') THEN ec.term ELSE 'ODD' END)
FROM public.exam_cycles ec
WHERE bn.exam_cycle_id = ec.id
  AND (bn.academic_year IS NULL OR bn.term IS NULL);

CREATE INDEX IF NOT EXISTS idx_boe_nominations_inst_ay_term
  ON public.boe_nominations (institution_id, academic_year, term, academic_unit_id, course_code);

COMMIT;
