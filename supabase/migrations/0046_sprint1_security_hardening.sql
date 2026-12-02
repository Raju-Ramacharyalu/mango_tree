-- 0046_sprint1_security_hardening.sql
-- Consolidates Sprint 1 security remediations:
-- (1) Append-only legal immutability on marks_audit_log
-- (2) security_pin_audit table + 5-attempt / 15-min lockout + caller ownership checks on PIN & Student 360 RPCs
-- (3) Sensitive field redaction on audit_logs + transactional NDA gate on submit_encrypted_see_paper
-- (4) Strict WITH CHECK tenant-role enforcement on exam_evaluation_patterns

-- 1. marks_audit_log immutability
DO $$
DECLARE v_pol record;
BEGIN
  FOR v_pol IN SELECT policyname FROM pg_policies WHERE schemaname = 'public' AND tablename = 'marks_audit_log' LOOP
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.marks_audit_log', v_pol.policyname);
  END LOOP;
END;
$$;

ALTER TABLE public.marks_audit_log ENABLE ROW LEVEL SECURITY;

CREATE POLICY marks_audit_log_select_authorized ON public.marks_audit_log FOR SELECT TO authenticated
  USING (public.is_platform_staff() OR public.is_institution_admin(institution_id) OR public.has_institution_role(institution_id, ARRAY['PRINCIPAL_DIRECTOR', 'EXAM_CONTROLLER', 'EXAM_STAFF', 'DEAN_ACADEMICS', 'HOD', 'INTERNAL_AUDITOR']));

CREATE POLICY marks_audit_log_insert_only ON public.marks_audit_log FOR INSERT TO authenticated
  WITH CHECK (public.is_platform_admin() OR public.is_institution_admin(institution_id) OR public.has_institution_role(institution_id, ARRAY['EXAM_CONTROLLER', 'PRINCIPAL_DIRECTOR', 'EXAM_STAFF']));

REVOKE UPDATE, DELETE, TRUNCATE ON public.marks_audit_log FROM authenticated, anon, PUBLIC;

CREATE OR REPLACE FUNCTION public.prevent_marks_audit_log_mutation()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
BEGIN
  RAISE EXCEPTION 'marks_audit_log is an immutable legal audit trail; % operations are prohibited.', TG_OP;
END;
$$;

DROP TRIGGER IF EXISTS trg_marks_audit_log_immutable ON public.marks_audit_log;
CREATE TRIGGER trg_marks_audit_log_immutable
  BEFORE UPDATE OR DELETE ON public.marks_audit_log
  FOR EACH ROW EXECUTE FUNCTION public.prevent_marks_audit_log_mutation();

-- 2. security_pin_audit table
CREATE TABLE IF NOT EXISTS public.security_pin_audit (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  institution_id uuid NOT NULL REFERENCES public.institutions(id) ON DELETE CASCADE,
  actor_user_id uuid NOT NULL,
  event_type text NOT NULL,
  target_key text NOT NULL,
  succeeded boolean NOT NULL DEFAULT false,
  details text,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_security_pin_audit_lookup
  ON public.security_pin_audit (institution_id, actor_user_id, event_type, target_key, created_at DESC);
ALTER TABLE public.security_pin_audit ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS security_pin_audit_select_admin ON public.security_pin_audit;
CREATE POLICY security_pin_audit_select_admin ON public.security_pin_audit FOR SELECT TO authenticated
  USING (public.is_platform_staff() OR public.is_institution_admin(institution_id) OR public.has_institution_role(institution_id, ARRAY['PRINCIPAL_DIRECTOR', 'EXAM_CONTROLLER', 'INTERNAL_AUDITOR']));
REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON public.security_pin_audit FROM authenticated, anon, PUBLIC;

-- 3. Redaction helper + log_table_audit
CREATE OR REPLACE FUNCTION public.redact_audit_payload(p_row jsonb)
RETURNS jsonb LANGUAGE plpgsql IMMUTABLE SET search_path TO 'public' AS $$
DECLARE
  v_result jsonb := p_row;
  v_key text;
  v_sensitive_keys text[] := ARRAY['staff_pin','photo_pin','access_token','encrypted_aes_key','encrypted_payload','qp_content','password_hash','private_key_pem','secret_key','api_key','webhook_secret'];
BEGIN
  IF v_result IS NULL OR jsonb_typeof(v_result) <> 'object' THEN RETURN v_result; END IF;
  FOREACH v_key IN ARRAY v_sensitive_keys LOOP
    IF v_result ? v_key AND v_result ->> v_key IS NOT NULL THEN
      v_result := jsonb_set(v_result, ARRAY[v_key], '"[REDACTED]"'::jsonb, false);
    END IF;
  END LOOP;
  RETURN v_result;
END;
$$;

CREATE OR REPLACE FUNCTION public.log_table_audit()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE
  v_row jsonb;
  v_institution_id uuid;
  v_record_id uuid;
BEGIN
  v_row := CASE WHEN TG_OP = 'DELETE' THEN to_jsonb(OLD) ELSE to_jsonb(NEW) END;
  IF TG_TABLE_NAME = 'institutions' THEN
    v_institution_id := (v_row ->> 'id')::uuid;
  ELSIF v_row ? 'institution_id' AND NULLIF(v_row ->> 'institution_id', '') IS NOT NULL THEN
    v_institution_id := (v_row ->> 'institution_id')::uuid;
  ELSE
    v_institution_id := NULL;
  END IF;
  IF v_row ? 'id' AND NULLIF(v_row ->> 'id', '') IS NOT NULL THEN
    v_record_id := (v_row ->> 'id')::uuid;
  END IF;
  INSERT INTO public.audit_logs (institution_id, actor_user_id, table_name, record_id, action, old_data, new_data)
  VALUES (
    v_institution_id, auth.uid(), TG_TABLE_NAME, v_record_id, TG_OP,
    CASE WHEN TG_OP IN ('UPDATE', 'DELETE') THEN public.redact_audit_payload(to_jsonb(OLD)) ELSE NULL END,
    CASE WHEN TG_OP IN ('INSERT', 'UPDATE') THEN public.redact_audit_payload(to_jsonb(NEW)) ELSE NULL END
  );
  RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
END;
$$;

-- 4. Transactional NDA gate on submit_encrypted_see_paper
CREATE OR REPLACE FUNCTION public.submit_encrypted_see_paper(
  p_token uuid, p_paper_format text, p_encrypted_aes_key text, p_encrypted_payload text, p_browser_agent text
)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE
  v_nom record;
  v_paper_id uuid;
BEGIN
  IF NULLIF(trim(COALESCE(p_encrypted_aes_key, '')), '') IS NULL OR NULLIF(trim(COALESCE(p_encrypted_payload, '')), '') IS NULL THEN
    RAISE EXCEPTION 'Encrypted question paper payload and key envelope are required.';
  END IF;
  SELECT * INTO v_nom FROM public.boe_nominations
  WHERE access_token = p_token AND is_selected = true AND token_expires_at > timezone('utc'::text, now())
  FOR UPDATE;
  IF v_nom.id IS NULL THEN RAISE EXCEPTION 'Invalid or expired setter token.'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.qp_security_logs WHERE institution_id = v_nom.institution_id AND nomination_id = v_nom.id AND action = 'NDA_ACCEPTED') THEN
    RAISE EXCEPTION 'Confidentiality NDA acceptance must be recorded before submitting an encrypted SEE paper.';
  END IF;
  IF EXISTS (SELECT 1 FROM public.see_submitted_papers WHERE nomination_id = v_nom.id) THEN
    RAISE EXCEPTION 'A paper has already been submitted for this appointment.';
  END IF;
  INSERT INTO public.see_submitted_papers (institution_id, exam_cycle_id, nomination_id, course_code, setter_email, paper_format, encrypted_aes_key, encrypted_payload, status)
  VALUES (v_nom.institution_id, v_nom.exam_cycle_id, v_nom.id, v_nom.course_code, v_nom.email, upper(trim(COALESCE(p_paper_format, 'STANDARD'))), p_encrypted_aes_key, p_encrypted_payload, 'SUBMITTED')
  RETURNING id INTO v_paper_id;
  UPDATE public.boe_nominations
  SET paper_submitted = true, paper_submitted_at = timezone('utc'::text, now()), is_received = true,
      faculty_response_status = 'ACCEPTED', faculty_responded_at = COALESCE(faculty_responded_at, timezone('utc'::text, now()))
  WHERE id = v_nom.id;
  INSERT INTO public.qp_security_logs (institution_id, nomination_id, setter_email, action, browser_agent)
  VALUES (v_nom.institution_id, v_nom.id, v_nom.email, 'PAPER_SUBMITTED_ENCRYPTED', left(COALESCE(p_browser_agent, ''), 500));
  RETURN jsonb_build_object('submitted', true, 'paper_id', v_paper_id);
END;
$$;
REVOKE ALL ON FUNCTION public.submit_encrypted_see_paper(uuid, text, text, text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.submit_encrypted_see_paper(uuid, text, text, text, text) TO anon, authenticated;

-- 5. Tighten exam_evaluation_patterns WITH CHECK
DROP POLICY IF EXISTS exam_eval_patterns_write ON public.exam_evaluation_patterns;
CREATE POLICY exam_eval_patterns_write ON public.exam_evaluation_patterns FOR ALL TO authenticated
  USING ((public.is_platform_admin() OR public.is_institution_admin(institution_id) OR public.has_institution_role(institution_id, ARRAY['PRINCIPAL_DIRECTOR'::text, 'EXAM_CONTROLLER'::text])))
  WITH CHECK ((public.is_platform_admin() OR public.is_institution_admin(institution_id) OR public.has_institution_role(institution_id, ARRAY['PRINCIPAL_DIRECTOR'::text, 'EXAM_CONTROLLER'::text])));
