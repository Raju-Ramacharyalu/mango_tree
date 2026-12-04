-- =============================================================================
-- Migration 0055: Sprint E — Zero-Wait Self-Service QR Admissions Kiosk & TV Queue
-- 1. Adds visit_lane, counselling_round, preferred_branches, and daily queue token
--    tracking to public.admission_applications.
-- 2. Exposes narrow, PII-safe SECURITY DEFINER RPCs for public /kiosk & /kiosk-tv
--    (no anonymous table access, duplicate-mobile protection, masked TV names).
-- 3. Adds row-locked counter queue RPCs for /admissions counselors.
-- =============================================================================

BEGIN;

ALTER TABLE public.admission_applications
  ADD COLUMN IF NOT EXISTS visit_lane text DEFAULT 'BLUE_EXPLORE',
  ADD COLUMN IF NOT EXISTS counselling_round text DEFAULT 'DIRECT',
  ADD COLUMN IF NOT EXISTS preferred_branches text[] NOT NULL DEFAULT '{}'::text[],
  ADD COLUMN IF NOT EXISTS queue_token text,
  ADD COLUMN IF NOT EXISTS token_date date,
  ADD COLUMN IF NOT EXISTS token_status text,
  ADD COLUMN IF NOT EXISTS assigned_counter text,
  ADD COLUMN IF NOT EXISTS token_issued_at timestamp with time zone,
  ADD COLUMN IF NOT EXISTS token_called_at timestamp with time zone,
  ADD COLUMN IF NOT EXISTS token_served_at timestamp with time zone;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'admission_applications_visit_lane_check') THEN
    ALTER TABLE public.admission_applications
      ADD CONSTRAINT admission_applications_visit_lane_check
      CHECK (visit_lane IS NULL OR visit_lane IN ('GREEN_ALLOTTED', 'BLUE_EXPLORE', 'AMBER_MANAGEMENT'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'admission_applications_counselling_round_check') THEN
    ALTER TABLE public.admission_applications
      ADD CONSTRAINT admission_applications_counselling_round_check
      CHECK (counselling_round IS NULL OR counselling_round IN ('ROUND_1', 'ROUND_2', 'ROUND_3_EXTENDED', 'DIRECT', 'WALK_IN'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'admission_applications_token_status_check') THEN
    ALTER TABLE public.admission_applications
      ADD CONSTRAINT admission_applications_token_status_check
      CHECK (token_status IS NULL OR token_status IN ('WAITING', 'CALLED', 'SERVED', 'NO_SHOW'));
  END IF;
END;
$$;

CREATE TABLE IF NOT EXISTS public.admission_kiosk_token_sequences (
  institution_id uuid NOT NULL REFERENCES public.institutions(id) ON DELETE CASCADE,
  token_date date NOT NULL,
  lane_prefix text NOT NULL,
  last_seq integer NOT NULL DEFAULT 0,
  PRIMARY KEY (institution_id, token_date, lane_prefix)
);

ALTER TABLE public.admission_kiosk_token_sequences ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.admission_kiosk_token_sequences FROM PUBLIC, anon, authenticated;

CREATE INDEX IF NOT EXISTS idx_adm_apps_kiosk_queue
  ON public.admission_applications (target_institution_id, token_date, token_status, token_issued_at)
  WHERE queue_token IS NOT NULL;

-- Helper: mask full name to "FirstName L." for public lobby TV display
CREATE OR REPLACE FUNCTION public._mask_visitor_name(p_name text)
RETURNS text
LANGUAGE plpgsql
IMMUTABLE
AS $$
DECLARE
  v_parts text[];
  v_cnt integer;
BEGIN
  v_parts := regexp_split_to_array(trim(COALESCE(p_name, '')), '\s+');
  v_cnt := COALESCE(array_length(v_parts, 1), 0);
  IF v_cnt = 0 OR v_parts[1] = '' THEN
    RETURN 'Visitor';
  ELSIF v_cnt = 1 THEN
    RETURN v_parts[1];
  ELSE
    RETURN v_parts[1] || ' ' || upper(left(v_parts[v_cnt], 1)) || '.';
  END IF;
END;
$$;

-- =============================================================================
-- PUBLIC RPC 1: Kiosk Context (Institutions + Programs, Zero PII)
-- =============================================================================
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
    ) ORDER BY p.code
  ), '[]'::jsonb)
  INTO v_programs
  FROM public.programs p
  WHERE p.institution_id = ANY(COALESCE(v_inst_ids, ARRAY[]::uuid[]))
    AND p.deleted_at IS NULL
    AND p.is_active = true;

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

-- =============================================================================
-- PUBLIC RPC 2: Zero-Wait Self-Service Enquiry + Instant Queue Token
-- =============================================================================
CREATE OR REPLACE FUNCTION public.submit_kiosk_enquiry_atomic(
  p_target_institution_id uuid,
  p_academic_year text,
  p_visit_lane text,
  p_counselling_round text,
  p_full_name text,
  p_phone text,
  p_email text DEFAULT NULL,
  p_parent_phone text DEFAULT NULL,
  p_city text DEFAULT NULL,
  p_target_program_id uuid DEFAULT NULL,
  p_target_program_code text DEFAULT NULL,
  p_preferred_branches text[] DEFAULT '{}'::text[],
  p_admission_quota text DEFAULT 'CET',
  p_qualifying_exam text DEFAULT NULL,
  p_qualifying_percentage numeric DEFAULT NULL,
  p_entrance_rank text DEFAULT NULL,
  p_documents_checklist jsonb DEFAULT '{}'::jsonb
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_inst record;
  v_today date := (timezone('Asia/Kolkata', now()))::date;
  v_digits text := right(regexp_replace(COALESCE(p_phone, ''), '[^0-9]', '', 'g'), 10);
  v_lane text := CASE
    WHEN upper(COALESCE(p_visit_lane, '')) IN ('GREEN_ALLOTTED', 'BLUE_EXPLORE', 'AMBER_MANAGEMENT')
      THEN upper(p_visit_lane)
    ELSE 'BLUE_EXPLORE'
  END;
  v_round text := CASE
    WHEN upper(COALESCE(p_counselling_round, '')) IN ('ROUND_1', 'ROUND_2', 'ROUND_3_EXTENDED', 'DIRECT', 'WALK_IN')
      THEN upper(p_counselling_round)
    ELSE 'WALK_IN'
  END;
  v_lane_prefix text;
  v_existing record;
  v_yr text;
  v_app_seq integer;
  v_tok_seq integer;
  v_app_no text;
  v_token text;
  v_new_id uuid;
  v_ahead integer := 0;
BEGIN
  IF length(trim(COALESCE(p_full_name, ''))) < 2 THEN
    RAISE EXCEPTION 'Please enter your full name.';
  END IF;
  IF length(v_digits) < 10 THEN
    RAISE EXCEPTION 'Please enter a valid 10-digit mobile number.';
  END IF;

  SELECT id, organization_id, code, name
  INTO v_inst
  FROM public.institutions
  WHERE id = p_target_institution_id AND deleted_at IS NULL AND status = 'ACTIVE';

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Selected college is not available for kiosk intake.';
  END IF;

  -- Duplicate-mobile protection: reuse active same-day token instead of creating spam rows
  SELECT id, application_no, queue_token, visit_lane, token_status, assigned_counter, full_name, token_issued_at
  INTO v_existing
  FROM public.admission_applications
  WHERE target_institution_id = p_target_institution_id
    AND token_date = v_today
    AND token_status IN ('WAITING', 'CALLED')
    AND right(regexp_replace(phone, '[^0-9]', '', 'g'), 10) = v_digits
  ORDER BY created_at DESC
  LIMIT 1;

  IF FOUND THEN
    SELECT COUNT(*) INTO v_ahead
    FROM public.admission_applications
    WHERE target_institution_id = p_target_institution_id
      AND token_date = v_today
      AND token_status = 'WAITING'
      AND token_issued_at < v_existing.token_issued_at;

    RETURN jsonb_build_object(
      'application_id', v_existing.id,
      'application_no', v_existing.application_no,
      'queue_token', v_existing.queue_token,
      'visit_lane', v_existing.visit_lane,
      'token_status', v_existing.token_status,
      'assigned_counter', v_existing.assigned_counter,
      'waiting_ahead', v_ahead,
      'estimated_wait_mins', GREATEST(3, (v_ahead + 1) * 4),
      'target_institution_name', v_inst.name,
      'target_institution_code', v_inst.code,
      'full_name', v_existing.full_name,
      'existing_reused', true
    );
  END IF;

  v_yr := right(regexp_replace(COALESCE(p_academic_year, to_char(now(), 'YYYY')), '[^0-9]', '', 'g'), 2);
  IF length(v_yr) < 2 THEN v_yr := to_char(now(), 'YY'); END IF;

  INSERT INTO public.admission_application_sequences (institution_id, year_suffix, last_app_seq, last_receipt_seq)
  VALUES (p_target_institution_id, v_yr, 1, 0)
  ON CONFLICT (institution_id, year_suffix)
  DO UPDATE SET last_app_seq = public.admission_application_sequences.last_app_seq + 1
  RETURNING last_app_seq INTO v_app_seq;

  v_app_no := format(
    'ADM-%s-%s-%s',
    left(upper(regexp_replace(v_inst.code, '[^A-Za-z0-9]', '', 'g')), 6),
    v_yr,
    lpad(v_app_seq::text, 4, '0')
  );

  v_lane_prefix := CASE v_lane
    WHEN 'GREEN_ALLOTTED' THEN 'G'
    WHEN 'AMBER_MANAGEMENT' THEN 'A'
    ELSE 'B'
  END;

  INSERT INTO public.admission_kiosk_token_sequences (institution_id, token_date, lane_prefix, last_seq)
  VALUES (p_target_institution_id, v_today, v_lane_prefix, 1)
  ON CONFLICT (institution_id, token_date, lane_prefix)
  DO UPDATE SET last_seq = public.admission_kiosk_token_sequences.last_seq + 1
  RETURNING last_seq INTO v_tok_seq;

  v_token := v_lane_prefix || '-' || lpad(v_tok_seq::text, 3, '0');

  INSERT INTO public.admission_applications (
    organization_id, target_institution_id, academic_year, application_no, stage,
    full_name, phone, email, parent_phone, city,
    source_channel, target_program_id, target_program_code,
    entry_type, admission_quota, qualifying_exam, qualifying_percentage, entrance_rank,
    routed_to_role, documents_checklist,
    visit_lane, counselling_round, preferred_branches,
    queue_token, token_date, token_status, token_issued_at
  )
  VALUES (
    v_inst.organization_id, p_target_institution_id, COALESCE(NULLIF(trim(p_academic_year), ''), '2026-27'),
    v_app_no, 'ENQUIRY',
    trim(p_full_name), trim(p_phone), NULLIF(trim(COALESCE(p_email, '')), ''),
    NULLIF(trim(COALESCE(p_parent_phone, '')), ''), NULLIF(trim(COALESCE(p_city, '')), ''),
    'QR_KIOSK', p_target_program_id, NULLIF(trim(COALESCE(p_target_program_code, '')), ''),
    'REGULAR', COALESCE(NULLIF(trim(p_admission_quota), ''), 'CET'),
    NULLIF(trim(COALESCE(p_qualifying_exam, '')), ''), p_qualifying_percentage,
    NULLIF(trim(COALESCE(p_entrance_rank, '')), ''),
    CASE WHEN v_lane = 'AMBER_MANAGEMENT' THEN 'ADMISSIONS_HEAD' ELSE 'ADMISSIONS_HEAD' END,
    COALESCE(p_documents_checklist, '{}'::jsonb),
    v_lane, v_round, COALESCE(p_preferred_branches, '{}'::text[]),
    v_token, v_today, 'WAITING', timezone('utc'::text, now())
  )
  RETURNING id INTO v_new_id;

  SELECT COUNT(*) INTO v_ahead
  FROM public.admission_applications
  WHERE target_institution_id = p_target_institution_id
    AND token_date = v_today
    AND token_status = 'WAITING'
    AND id <> v_new_id;

  RETURN jsonb_build_object(
    'application_id', v_new_id,
    'application_no', v_app_no,
    'queue_token', v_token,
    'visit_lane', v_lane,
    'token_status', 'WAITING',
    'assigned_counter', NULL,
    'waiting_ahead', v_ahead,
    'estimated_wait_mins', GREATEST(3, (v_ahead + 1) * 4),
    'target_institution_name', v_inst.name,
    'target_institution_code', v_inst.code,
    'full_name', trim(p_full_name),
    'existing_reused', false
  );
END;
$$;

-- =============================================================================
-- PUBLIC RPC 3: Live Token Status Poll (Requires Exact Application UUID + Token)
-- =============================================================================
CREATE OR REPLACE FUNCTION public.get_public_kiosk_token_status(
  p_application_id uuid,
  p_queue_token text
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_row record;
  v_ahead integer := 0;
BEGIN
  SELECT a.id, a.target_institution_id, a.application_no, a.queue_token, a.visit_lane,
         a.token_status, a.assigned_counter, a.token_date, a.token_issued_at, i.name AS inst_name
  INTO v_row
  FROM public.admission_applications a
  JOIN public.institutions i ON i.id = a.target_institution_id
  WHERE a.id = p_application_id
    AND upper(trim(a.queue_token)) = upper(trim(p_queue_token));

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Token not found';
  END IF;

  IF v_row.token_status = 'WAITING' THEN
    SELECT COUNT(*) INTO v_ahead
    FROM public.admission_applications
    WHERE target_institution_id = v_row.target_institution_id
      AND token_date = v_row.token_date
      AND token_status = 'WAITING'
      AND token_issued_at < v_row.token_issued_at;
  END IF;

  RETURN jsonb_build_object(
    'queue_token', v_row.queue_token,
    'application_no', v_row.application_no,
    'visit_lane', v_row.visit_lane,
    'token_status', v_row.token_status,
    'assigned_counter', v_row.assigned_counter,
    'waiting_ahead', v_ahead,
    'estimated_wait_mins', CASE WHEN v_row.token_status = 'WAITING' THEN GREATEST(3, (v_ahead + 1) * 4) ELSE 0 END,
    'institution_name', v_row.inst_name
  );
END;
$$;

-- =============================================================================
-- PUBLIC RPC 4: Lobby TV Live Queue Board (Masked Names Only, Zero PII)
-- =============================================================================
CREATE OR REPLACE FUNCTION public.get_public_kiosk_queue_board(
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
  v_ctx jsonb;
  v_inst_ids uuid[];
  v_inst_names text[];
  v_org_name text;
  v_today date := (timezone('Asia/Kolkata', now()))::date;
  v_now_serving jsonb;
  v_waiting jsonb;
  v_served_count integer := 0;
BEGIN
  v_ctx := public.get_public_kiosk_context(p_org_code, p_inst_code);
  v_org_name := v_ctx->'organization'->>'name';

  SELECT array_agg((elem->>'id')::uuid), array_agg(elem->>'name')
  INTO v_inst_ids, v_inst_names
  FROM jsonb_array_elements(COALESCE(v_ctx->'institutions', '[]'::jsonb)) elem;

  SELECT COALESCE(jsonb_agg(
    jsonb_build_object(
      'queue_token', a.queue_token,
      'visit_lane', a.visit_lane,
      'token_status', a.token_status,
      'assigned_counter', a.assigned_counter,
      'institution_code', i.code,
      'display_name', public._mask_visitor_name(a.full_name),
      'token_called_at', a.token_called_at,
      'token_issued_at', a.token_issued_at
    ) ORDER BY a.token_called_at DESC NULLS LAST
  ), '[]'::jsonb)
  INTO v_now_serving
  FROM public.admission_applications a
  JOIN public.institutions i ON i.id = a.target_institution_id
  WHERE a.target_institution_id = ANY(COALESCE(v_inst_ids, ARRAY[]::uuid[]))
    AND a.token_date = v_today
    AND a.token_status = 'CALLED'
    AND a.queue_token IS NOT NULL;

  SELECT COALESCE(jsonb_agg(
    jsonb_build_object(
      'queue_token', a.queue_token,
      'visit_lane', a.visit_lane,
      'token_status', a.token_status,
      'assigned_counter', a.assigned_counter,
      'institution_code', i.code,
      'display_name', public._mask_visitor_name(a.full_name),
      'token_called_at', a.token_called_at,
      'token_issued_at', a.token_issued_at
    ) ORDER BY
      (CASE WHEN a.visit_lane = 'GREEN_ALLOTTED' THEN 0 WHEN a.visit_lane = 'AMBER_MANAGEMENT' THEN 1 ELSE 2 END),
      a.token_issued_at ASC
  ), '[]'::jsonb)
  INTO v_waiting
  FROM public.admission_applications a
  JOIN public.institutions i ON i.id = a.target_institution_id
  WHERE a.target_institution_id = ANY(COALESCE(v_inst_ids, ARRAY[]::uuid[]))
    AND a.token_date = v_today
    AND a.token_status = 'WAITING'
    AND a.queue_token IS NOT NULL;

  SELECT COUNT(*) INTO v_served_count
  FROM public.admission_applications a
  WHERE a.target_institution_id = ANY(COALESCE(v_inst_ids, ARRAY[]::uuid[]))
    AND a.token_date = v_today
    AND a.token_status = 'SERVED';

  RETURN jsonb_build_object(
    'organization_name', v_org_name,
    'institution_names', COALESCE(v_inst_names, ARRAY[]::text[]),
    'now_serving', v_now_serving,
    'waiting_queue', v_waiting,
    'served_today', v_served_count,
    'refreshed_at', timezone('utc'::text, now())
  );
END;
$$;

-- =============================================================================
-- AUTHENTICATED RPC 5: Counselor Call Next Waiting Token (Row-Locked, Green Priority)
-- =============================================================================
CREATE OR REPLACE FUNCTION public.call_next_kiosk_token_atomic(
  p_institution_id uuid,
  p_lane text DEFAULT 'AUTO',
  p_counter text DEFAULT 'Counter 1'
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_org_id uuid;
  v_inst_ids uuid[];
  v_today date := (timezone('Asia/Kolkata', now()))::date;
  v_next record;
BEGIN
  SELECT organization_id INTO v_org_id
  FROM public.institutions WHERE id = p_institution_id AND deleted_at IS NULL;

  IF NOT public.can_access_group_admissions(
    v_org_id, p_institution_id,
    ARRAY['PRINCIPAL_DIRECTOR','VICE_PRINCIPAL','ADMISSIONS_HEAD','ADMISSIONS_COUNSELOR','FRONT_OFFICE']
  ) THEN
    RAISE EXCEPTION 'Unauthorized to call kiosk queue tokens.';
  END IF;

  IF v_org_id IS NOT NULL THEN
    SELECT array_agg(id) INTO v_inst_ids FROM public.institutions WHERE organization_id = v_org_id AND deleted_at IS NULL;
  ELSE
    v_inst_ids := ARRAY[p_institution_id];
  END IF;

  SELECT a.id, a.queue_token, a.full_name, a.visit_lane
  INTO v_next
  FROM public.admission_applications a
  WHERE a.target_institution_id = ANY(v_inst_ids)
    AND a.token_date = v_today
    AND a.token_status = 'WAITING'
    AND a.queue_token IS NOT NULL
    AND (upper(COALESCE(p_lane, 'AUTO')) = 'AUTO' OR a.visit_lane = upper(p_lane))
  ORDER BY
    (CASE WHEN a.visit_lane = 'GREEN_ALLOTTED' THEN 0 WHEN a.visit_lane = 'AMBER_MANAGEMENT' THEN 1 ELSE 2 END),
    a.token_issued_at ASC
  FOR UPDATE SKIP LOCKED
  LIMIT 1;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('found', false);
  END IF;

  UPDATE public.admission_applications
  SET
    token_status = 'CALLED',
    assigned_counter = COALESCE(NULLIF(trim(p_counter), ''), 'Counter 1'),
    token_called_at = timezone('utc'::text, now()),
    updated_by = auth.uid(),
    updated_at = timezone('utc'::text, now())
  WHERE id = v_next.id;

  RETURN jsonb_build_object(
    'found', true,
    'application_id', v_next.id,
    'queue_token', v_next.queue_token,
    'full_name', v_next.full_name,
    'visit_lane', v_next.visit_lane,
    'counter', COALESCE(NULLIF(trim(p_counter), ''), 'Counter 1')
  );
END;
$$;

-- =============================================================================
-- AUTHENTICATED RPC 6: Update Individual Kiosk Token Status (CALL / SERVE / REQUEUE)
-- =============================================================================
CREATE OR REPLACE FUNCTION public.update_kiosk_token_status_atomic(
  p_application_id uuid,
  p_action text,
  p_counter text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_app public.admission_applications%ROWTYPE;
  v_next text;
BEGIN
  SELECT * INTO v_app FROM public.admission_applications WHERE id = p_application_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Application not found'; END IF;

  IF NOT public.can_access_group_admissions(
    v_app.organization_id, v_app.target_institution_id,
    ARRAY['PRINCIPAL_DIRECTOR','VICE_PRINCIPAL','ADMISSIONS_HEAD','ADMISSIONS_COUNSELOR','FRONT_OFFICE']
  ) THEN
    RAISE EXCEPTION 'Unauthorized to update queue token status.';
  END IF;

  v_next := CASE upper(COALESCE(p_action, ''))
    WHEN 'CALL' THEN 'CALLED'
    WHEN 'SERVE' THEN 'SERVED'
    WHEN 'REQUEUE' THEN 'WAITING'
    WHEN 'NO_SHOW' THEN 'NO_SHOW'
    ELSE NULL
  END;

  IF v_next IS NULL THEN
    RAISE EXCEPTION 'Unsupported token action: %', p_action;
  END IF;

  UPDATE public.admission_applications
  SET
    token_status = v_next,
    assigned_counter = CASE
      WHEN v_next = 'CALLED' THEN COALESCE(NULLIF(trim(p_counter), ''), assigned_counter, 'Counter 1')
      WHEN v_next = 'WAITING' THEN NULL
      ELSE assigned_counter
    END,
    token_called_at = CASE WHEN v_next = 'CALLED' THEN timezone('utc'::text, now()) ELSE token_called_at END,
    token_served_at = CASE WHEN v_next = 'SERVED' THEN timezone('utc'::text, now()) ELSE token_served_at END,
    updated_by = auth.uid(),
    updated_at = timezone('utc'::text, now())
  WHERE id = v_app.id;

  RETURN jsonb_build_object('application_id', v_app.id, 'token_status', v_next);
END;
$$;

-- Explicit RPC Execute Grants
REVOKE ALL ON FUNCTION public.get_public_kiosk_context(text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_public_kiosk_context(text, text) TO anon, authenticated;

REVOKE ALL ON FUNCTION public.submit_kiosk_enquiry_atomic(uuid,text,text,text,text,text,text,text,text,uuid,text,text[],text,text,numeric,text,jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.submit_kiosk_enquiry_atomic(uuid,text,text,text,text,text,text,text,text,uuid,text,text[],text,text,numeric,text,jsonb) TO anon, authenticated;

REVOKE ALL ON FUNCTION public.get_public_kiosk_token_status(uuid, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_public_kiosk_token_status(uuid, text) TO anon, authenticated;

REVOKE ALL ON FUNCTION public.get_public_kiosk_queue_board(text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_public_kiosk_queue_board(text, text) TO anon, authenticated;

REVOKE ALL ON FUNCTION public.call_next_kiosk_token_atomic(uuid, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.call_next_kiosk_token_atomic(uuid, text, text) TO authenticated;

REVOKE ALL ON FUNCTION public.update_kiosk_token_status_atomic(uuid, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.update_kiosk_token_status_atomic(uuid, text, text) TO authenticated;

COMMIT;
