-- =============================================================================
-- Migration 0077: Phase C.4 — Published JIT OMR A/B/C/D Master Key Registry
-- Bridges COE JIT QP Generator (OMR Version Pack A/B/C/D) directly into the
-- Blind Evaluation Desk & Results Processing OMR Evaluator.
-- 100% multi-tenant, zero institution hardcoding, strict COE/Exam Staff RLS.
-- =============================================================================

BEGIN;

CREATE TABLE IF NOT EXISTS public.omr_published_keys (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  institution_id uuid NOT NULL REFERENCES public.institutions(id) ON DELETE CASCADE,
  exam_cycle_id uuid REFERENCES public.exam_cycles(id) ON DELETE SET NULL,
  academic_year text NOT NULL,
  term text NOT NULL CHECK (term IN ('ODD', 'EVEN', 'SUMMER')),
  course_id uuid REFERENCES public.course_catalog(id) ON DELETE CASCADE,
  course_code text NOT NULL,
  course_title text NOT NULL DEFAULT '',
  scheme_year integer NOT NULL DEFAULT 25 CHECK (scheme_year BETWEEN 10 AND 99),
  assessment_scope text NOT NULL DEFAULT 'SEE' CHECK (
    assessment_scope IN ('SEE', 'IA1', 'IA2', 'IA3')
  ),
  set_label text NOT NULL DEFAULT 'SET_A' CHECK (
    set_label IN ('SET_A', 'SET_B', 'SET_C', 'SET_D')
  ),
  seed_hash text NOT NULL,
  source_assembly_id uuid REFERENCES public.qp_jit_assemblies(id) ON DELETE SET NULL,
  shuffle_options boolean NOT NULL DEFAULT true,
  total_questions integer NOT NULL DEFAULT 50 CHECK (total_questions >= 1 AND total_questions <= 200),
  max_raw_marks numeric(6,2) NOT NULL DEFAULT 50 CHECK (max_raw_marks > 0),
  scale_to_marks numeric(6,2) NOT NULL DEFAULT 50 CHECK (scale_to_marks > 0),
  version_keys_json jsonb NOT NULL DEFAULT '{}'::jsonb,
  question_marks_json jsonb NOT NULL DEFAULT '{}'::jsonb,
  is_active boolean NOT NULL DEFAULT true,
  published_by uuid REFERENCES auth.users(id),
  published_at timestamp with time zone NOT NULL DEFAULT timezone('utc'::text, now()),
  created_at timestamp with time zone NOT NULL DEFAULT timezone('utc'::text, now()),
  updated_at timestamp with time zone NOT NULL DEFAULT timezone('utc'::text, now()),
  CONSTRAINT uq_omr_published_keys_seed_scope UNIQUE (institution_id, seed_hash, assessment_scope)
);

CREATE INDEX IF NOT EXISTS idx_omr_published_keys_lookup
  ON public.omr_published_keys (institution_id, exam_cycle_id, course_code, assessment_scope, is_active);

CREATE INDEX IF NOT EXISTS idx_omr_published_keys_ay
  ON public.omr_published_keys (institution_id, academic_year, term, course_code);

DROP TRIGGER IF EXISTS trg_omr_published_keys_updated_at ON public.omr_published_keys;
CREATE TRIGGER trg_omr_published_keys_updated_at
  BEFORE UPDATE ON public.omr_published_keys
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

DROP TRIGGER IF EXISTS trg_omr_published_keys_audit ON public.omr_published_keys;
CREATE TRIGGER trg_omr_published_keys_audit
  AFTER INSERT OR UPDATE OR DELETE ON public.omr_published_keys
  FOR EACH ROW EXECUTE FUNCTION public.log_table_audit();

ALTER TABLE public.omr_published_keys ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS omr_published_keys_select ON public.omr_published_keys;
CREATE POLICY omr_published_keys_select ON public.omr_published_keys
  FOR SELECT TO authenticated
  USING (
    public.is_platform_staff()
    OR public.is_institution_admin(institution_id)
    OR public.has_institution_role(
      institution_id,
      ARRAY['EXAM_CONTROLLER', 'PRINCIPAL_DIRECTOR', 'EXAM_STAFF']
    )
  );

DROP POLICY IF EXISTS omr_published_keys_write ON public.omr_published_keys;
CREATE POLICY omr_published_keys_write ON public.omr_published_keys
  FOR ALL TO authenticated
  USING (
    public.is_platform_admin()
    OR public.is_institution_admin(institution_id)
    OR public.has_institution_role(
      institution_id,
      ARRAY['EXAM_CONTROLLER', 'PRINCIPAL_DIRECTOR']
    )
  )
  WITH CHECK (
    public.is_platform_admin()
    OR public.is_institution_admin(institution_id)
    OR public.has_institution_role(
      institution_id,
      ARRAY['EXAM_CONTROLLER', 'PRINCIPAL_DIRECTOR']
    )
  );

COMMIT;
