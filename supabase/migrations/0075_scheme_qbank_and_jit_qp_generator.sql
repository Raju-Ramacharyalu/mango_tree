-- =============================================================================
-- Migration 0075: Phase C — Scheme-Year Question Bank, Configurable Exam
-- Blueprints (STANDARD / MBA / OMR), and COE-Only Blueprint JIT QP Generator
-- 100% multi-tenant, zero institution hardcoding, strict secrecy isolation.
-- =============================================================================

BEGIN;

CREATE TABLE IF NOT EXISTS public.qp_question_bank (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  institution_id uuid NOT NULL REFERENCES public.institutions(id) ON DELETE CASCADE,
  course_id uuid NOT NULL REFERENCES public.course_catalog(id) ON DELETE CASCADE,
  course_code text NOT NULL,
  academic_unit_id uuid REFERENCES public.academic_units(id) ON DELETE SET NULL,
  scheme_year integer NOT NULL CHECK (scheme_year BETWEEN 10 AND 99),
  module_number integer NOT NULL DEFAULT 1 CHECK (module_number BETWEEN 1 AND 12),
  question_type text NOT NULL DEFAULT 'DESCRIPTIVE' CHECK (
    question_type IN ('DESCRIPTIVE', 'MCQ', 'OMR', 'CASE_STUDY', 'NUMERICAL')
  ),
  co_code text NOT NULL DEFAULT 'CO1',
  bloom_level text NOT NULL DEFAULT 'L2' CHECK (
    bloom_level IN ('L1', 'L2', 'L3', 'L4', 'L5', 'L6')
  ),
  difficulty text NOT NULL DEFAULT 'MEDIUM' CHECK (
    difficulty IN ('EASY', 'MEDIUM', 'HARD')
  ),
  max_marks numeric(6,2) NOT NULL DEFAULT 10 CHECK (max_marks > 0 AND max_marks <= 100),
  question_text text NOT NULL,
  options_json jsonb NOT NULL DEFAULT '[]'::jsonb,
  correct_option text,
  answer_scheme_text text,
  source_type text NOT NULL DEFAULT 'FACULTY_SUBMISSION' CHECK (
    source_type IN ('FACULTY_SUBMISSION', 'LEGACY_IMPORT', 'BOE_AUTHORED')
  ),
  source_reference text,
  status text NOT NULL DEFAULT 'SUBMITTED' CHECK (
    status IN ('DRAFT', 'SUBMITTED', 'BOE_APPROVED', 'REJECTED', 'RETIRED')
  ),
  boe_approved_by uuid REFERENCES auth.users(id),
  boe_approved_at timestamp with time zone,
  boe_remarks text,
  usage_count integer NOT NULL DEFAULT 0 CHECK (usage_count >= 0),
  last_used_cycle_id uuid REFERENCES public.exam_cycles(id) ON DELETE SET NULL,
  last_used_at timestamp with time zone,
  created_by uuid REFERENCES auth.users(id),
  updated_by uuid REFERENCES auth.users(id),
  created_at timestamp with time zone NOT NULL DEFAULT timezone('utc'::text, now()),
  updated_at timestamp with time zone NOT NULL DEFAULT timezone('utc'::text, now())
);

CREATE INDEX IF NOT EXISTS idx_qp_qbank_lookup
  ON public.qp_question_bank (institution_id, course_id, scheme_year, status, module_number);

CREATE INDEX IF NOT EXISTS idx_qp_qbank_unit
  ON public.qp_question_bank (institution_id, academic_unit_id, scheme_year, status);

CREATE OR REPLACE FUNCTION public.sync_qp_qbank_unit()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NEW.academic_unit_id IS NULL AND NEW.course_id IS NOT NULL THEN
    SELECT offering_academic_unit_id INTO NEW.academic_unit_id
    FROM public.course_catalog
    WHERE id = NEW.course_id;
  END IF;
  NEW.course_code := upper(trim(NEW.course_code));
  NEW.co_code := upper(trim(COALESCE(NULLIF(NEW.co_code, ''), 'CO1')));
  NEW.bloom_level := upper(trim(COALESCE(NULLIF(NEW.bloom_level, ''), 'L2')));
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_qp_qbank_unit ON public.qp_question_bank;
CREATE TRIGGER trg_qp_qbank_unit
  BEFORE INSERT OR UPDATE OF course_id, course_code, co_code, bloom_level ON public.qp_question_bank
  FOR EACH ROW EXECUTE FUNCTION public.sync_qp_qbank_unit();

CREATE TABLE IF NOT EXISTS public.qp_exam_blueprints (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  institution_id uuid NOT NULL REFERENCES public.institutions(id) ON DELETE CASCADE,
  course_id uuid REFERENCES public.course_catalog(id) ON DELETE CASCADE,
  course_code text NOT NULL DEFAULT 'DEFAULT',
  scheme_year integer NOT NULL CHECK (scheme_year BETWEEN 10 AND 99),
  program_level text NOT NULL DEFAULT 'UG',
  blueprint_name text NOT NULL,
  paper_format text NOT NULL DEFAULT 'STANDARD' CHECK (
    paper_format IN ('STANDARD', 'MBA', 'OMR')
  ),
  total_marks numeric(6,2) NOT NULL DEFAULT 100 CHECK (total_marks > 0),
  duration_minutes integer NOT NULL DEFAULT 180 CHECK (duration_minutes >= 15 AND duration_minutes <= 360),
  anti_repeat_cycles integer NOT NULL DEFAULT 2 CHECK (anti_repeat_cycles >= 0 AND anti_repeat_cycles <= 10),
  instructions_text text NOT NULL DEFAULT 'Answer any FIVE full questions, choosing ONE full question from each module.',
  slots_json jsonb NOT NULL DEFAULT '[]'::jsonb,
  is_active boolean NOT NULL DEFAULT true,
  created_by uuid REFERENCES auth.users(id),
  updated_by uuid REFERENCES auth.users(id),
  created_at timestamp with time zone NOT NULL DEFAULT timezone('utc'::text, now()),
  updated_at timestamp with time zone NOT NULL DEFAULT timezone('utc'::text, now())
);

CREATE INDEX IF NOT EXISTS idx_qp_blueprints_lookup
  ON public.qp_exam_blueprints (institution_id, course_id, scheme_year, is_active);

CREATE TABLE IF NOT EXISTS public.qp_jit_assemblies (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  institution_id uuid NOT NULL REFERENCES public.institutions(id) ON DELETE CASCADE,
  exam_cycle_id uuid REFERENCES public.exam_cycles(id) ON DELETE SET NULL,
  academic_year text NOT NULL,
  term text NOT NULL CHECK (term IN ('ODD', 'EVEN', 'SUMMER')),
  blueprint_id uuid REFERENCES public.qp_exam_blueprints(id) ON DELETE SET NULL,
  course_id uuid NOT NULL REFERENCES public.course_catalog(id) ON DELETE CASCADE,
  course_code text NOT NULL,
  scheme_year integer NOT NULL CHECK (scheme_year BETWEEN 10 AND 99),
  paper_format text NOT NULL DEFAULT 'STANDARD' CHECK (
    paper_format IN ('STANDARD', 'MBA', 'OMR')
  ),
  set_label text NOT NULL DEFAULT 'SET_A' CHECK (
    set_label IN ('SET_A', 'SET_B', 'SET_C', 'SET_D')
  ),
  seed_hash text NOT NULL,
  selected_question_ids uuid[] NOT NULL DEFAULT '{}'::uuid[],
  assembled_payload_json jsonb NOT NULL DEFAULT '{}'::jsonb,
  coverage_audit_json jsonb NOT NULL DEFAULT '{}'::jsonb,
  total_marks numeric(6,2) NOT NULL DEFAULT 100,
  status text NOT NULL DEFAULT 'DRAFT' CHECK (
    status IN ('DRAFT', 'LOCKED', 'DISPATCHED', 'ARCHIVED')
  ),
  assembled_by uuid REFERENCES auth.users(id),
  locked_by uuid REFERENCES auth.users(id),
  locked_at timestamp with time zone,
  created_at timestamp with time zone NOT NULL DEFAULT timezone('utc'::text, now()),
  updated_at timestamp with time zone NOT NULL DEFAULT timezone('utc'::text, now())
);

CREATE INDEX IF NOT EXISTS idx_qp_jit_assemblies_coe
  ON public.qp_jit_assemblies (institution_id, academic_year, term, course_id, set_label);

CREATE OR REPLACE FUNCTION public.lock_jit_qp_assembly(
  p_institution_id uuid,
  p_assembly_id uuid
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_asm record;
  v_updated integer := 0;
BEGIN
  IF v_uid IS NULL OR NOT (
    public.is_platform_admin()
    OR public.is_institution_admin(p_institution_id)
    OR public.has_institution_role(p_institution_id, ARRAY['EXAM_CONTROLLER', 'PRINCIPAL_DIRECTOR'])
  ) THEN
    RAISE EXCEPTION 'Unauthorized: Strictly COE, Principal, or Institution Admin privileges required to lock a JIT Question Paper.';
  END IF;

  SELECT * INTO v_asm
  FROM public.qp_jit_assemblies
  WHERE id = p_assembly_id
    AND institution_id = p_institution_id
  FOR UPDATE;

  IF v_asm.id IS NULL THEN
    RAISE EXCEPTION 'JIT assembly not found.';
  END IF;

  IF v_asm.status = 'LOCKED' OR v_asm.status = 'DISPATCHED' THEN
    RETURN jsonb_build_object(
      'assembly_id', v_asm.id,
      'status', v_asm.status,
      'already_locked', true,
      'questions_marked_used', 0
    );
  END IF;

  UPDATE public.qp_jit_assemblies
  SET
    status = 'LOCKED',
    locked_by = v_uid,
    locked_at = timezone('utc'::text, now()),
    updated_at = timezone('utc'::text, now())
  WHERE id = p_assembly_id;

  IF array_length(v_asm.selected_question_ids, 1) IS NOT NULL THEN
    UPDATE public.qp_question_bank
    SET
      usage_count = usage_count + 1,
      last_used_cycle_id = COALESCE(v_asm.exam_cycle_id, last_used_cycle_id),
      last_used_at = timezone('utc'::text, now()),
      updated_by = v_uid
    WHERE institution_id = p_institution_id
      AND id = ANY(v_asm.selected_question_ids);
    GET DIAGNOSTICS v_updated = ROW_COUNT;
  END IF;

  RETURN jsonb_build_object(
    'assembly_id', v_asm.id,
    'status', 'LOCKED',
    'already_locked', false,
    'questions_marked_used', v_updated
  );
END;
$$;

REVOKE ALL ON FUNCTION public.lock_jit_qp_assembly(uuid, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.lock_jit_qp_assembly(uuid, uuid) TO authenticated;

DO $$
DECLARE
  t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['qp_question_bank', 'qp_exam_blueprints', 'qp_jit_assemblies']
  LOOP
    EXECUTE format('DROP TRIGGER IF EXISTS trg_%s_updated_at ON public.%I', t, t);
    EXECUTE format(
      'CREATE TRIGGER trg_%s_updated_at BEFORE UPDATE ON public.%I FOR EACH ROW EXECUTE FUNCTION public.set_updated_at()',
      t, t
    );
    EXECUTE format('DROP TRIGGER IF EXISTS trg_%s_audit ON public.%I', t, t);
    EXECUTE format(
      'CREATE TRIGGER trg_%s_audit AFTER INSERT OR UPDATE OR DELETE ON public.%I FOR EACH ROW EXECUTE FUNCTION public.log_table_audit()',
      t, t
    );
  END LOOP;
END;
$$;

ALTER TABLE public.qp_question_bank ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.qp_exam_blueprints ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.qp_jit_assemblies ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS qp_question_bank_select ON public.qp_question_bank;
CREATE POLICY qp_question_bank_select ON public.qp_question_bank
  FOR SELECT TO authenticated
  USING (
    public.is_platform_staff()
    OR public.is_institution_admin(institution_id)
    OR public.is_lead_team(institution_id)
    OR public.has_institution_role(institution_id, ARRAY['BOS_CHAIR', 'BOS_MEMBER', 'BOE_CHAIR', 'BOE_MEMBER', 'DEPT_COORDINATOR', 'EXAM_CONTROLLER', 'EXAM_STAFF'])
    OR created_by = auth.uid()
  );

DROP POLICY IF EXISTS qp_question_bank_write ON public.qp_question_bank;
CREATE POLICY qp_question_bank_write ON public.qp_question_bank
  FOR ALL TO authenticated
  USING (
    public.is_platform_admin()
    OR public.is_institution_admin(institution_id)
    OR public.is_lead_team(institution_id)
    OR public.has_institution_role(institution_id, ARRAY['BOS_CHAIR', 'BOS_MEMBER', 'BOE_CHAIR', 'BOE_MEMBER', 'DEPT_COORDINATOR', 'EXAM_CONTROLLER'])
    OR (created_by = auth.uid() AND status IN ('DRAFT', 'SUBMITTED'))
  )
  WITH CHECK (
    public.is_platform_admin()
    OR public.is_institution_admin(institution_id)
    OR public.is_lead_team(institution_id)
    OR public.has_institution_role(institution_id, ARRAY['BOS_CHAIR', 'BOS_MEMBER', 'BOE_CHAIR', 'BOE_MEMBER', 'DEPT_COORDINATOR', 'EXAM_CONTROLLER'])
    OR (public.has_institution_role(institution_id, ARRAY['FACULTY']) AND status IN ('DRAFT', 'SUBMITTED'))
  );

DROP POLICY IF EXISTS qp_exam_blueprints_select ON public.qp_exam_blueprints;
CREATE POLICY qp_exam_blueprints_select ON public.qp_exam_blueprints
  FOR SELECT TO authenticated
  USING (public.is_platform_staff() OR public.is_institution_member(institution_id));

DROP POLICY IF EXISTS qp_exam_blueprints_write ON public.qp_exam_blueprints;
CREATE POLICY qp_exam_blueprints_write ON public.qp_exam_blueprints
  FOR ALL TO authenticated
  USING (
    public.is_platform_admin()
    OR public.is_institution_admin(institution_id)
    OR public.is_lead_team(institution_id)
    OR public.has_institution_role(institution_id, ARRAY['BOS_CHAIR', 'BOE_CHAIR', 'EXAM_CONTROLLER', 'ACADEMIC_ADMIN'])
  )
  WITH CHECK (
    public.is_platform_admin()
    OR public.is_institution_admin(institution_id)
    OR public.is_lead_team(institution_id)
    OR public.has_institution_role(institution_id, ARRAY['BOS_CHAIR', 'BOE_CHAIR', 'EXAM_CONTROLLER', 'ACADEMIC_ADMIN'])
  );

DROP POLICY IF EXISTS qp_jit_assemblies_coe_only ON public.qp_jit_assemblies;
CREATE POLICY qp_jit_assemblies_coe_only ON public.qp_jit_assemblies
  FOR ALL TO authenticated
  USING (
    public.is_platform_admin()
    OR public.is_institution_admin(institution_id)
    OR public.has_institution_role(institution_id, ARRAY['EXAM_CONTROLLER', 'PRINCIPAL_DIRECTOR'])
  )
  WITH CHECK (
    public.is_platform_admin()
    OR public.is_institution_admin(institution_id)
    OR public.has_institution_role(institution_id, ARRAY['EXAM_CONTROLLER', 'PRINCIPAL_DIRECTOR'])
  );

COMMIT;
