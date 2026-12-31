-- =============================================================================
-- Migration 0086:
--   1. Clean separate REGULAR & ARREAR fee rule resolution helper.
--   2. Atomic RPC `resequence_bundle_scripts_sequential` to re-order an
--      existing CREATED/DISPATCHED bundle into strict ascending USN order.
-- =============================================================================

BEGIN;

CREATE OR REPLACE FUNCTION public._resolve_exam_application_fee_rules(
  p_institution_id uuid,
  p_exam_cycle_id uuid,
  p_cycle_type text,
  p_program_level text
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_lvl text := upper(trim(COALESCE(p_program_level, 'UG')));
  v_ctype text := upper(trim(COALESCE(p_cycle_type, 'REGULAR')));
  v_reg_rule record;
  v_arr_rule record;
  v_has_reg boolean := false;
  v_has_arr boolean := false;
BEGIN
  SELECT *
  INTO v_reg_rule
  FROM public.exam_fee_rules fr
  WHERE fr.institution_id = p_institution_id
    AND fr.is_active = true
    AND (fr.exam_cycle_id = p_exam_cycle_id OR fr.exam_cycle_id IS NULL)
    AND upper(trim(fr.cycle_type)) = v_ctype
    AND (fr.program_level IS NULL OR upper(trim(fr.program_level)) = v_lvl)
  ORDER BY
    (fr.exam_cycle_id = p_exam_cycle_id) DESC,
    (upper(trim(COALESCE(fr.program_level, ''))) = v_lvl) DESC,
    fr.created_at DESC
  LIMIT 1;
  v_has_reg := FOUND;

  SELECT *
  INTO v_arr_rule
  FROM public.exam_fee_rules fr
  WHERE fr.institution_id = p_institution_id
    AND fr.is_active = true
    AND (fr.exam_cycle_id = p_exam_cycle_id OR fr.exam_cycle_id IS NULL)
    AND (fr.program_level IS NULL OR upper(trim(fr.program_level)) = v_lvl)
    AND (
      upper(trim(fr.cycle_type)) IN ('ARREAR', 'SUPPLEMENTARY')
      OR (fr.exam_cycle_id = p_exam_cycle_id AND (fr.subsequent_attempt_subject_fee > 0 OR upper(trim(fr.cycle_type)) IN ('SUMMER', 'ODE', 'MAKEUP')))
    )
  ORDER BY
    (fr.exam_cycle_id = p_exam_cycle_id AND upper(trim(fr.cycle_type)) = 'ARREAR') DESC,
    (fr.exam_cycle_id = p_exam_cycle_id AND upper(trim(fr.cycle_type)) = 'SUPPLEMENTARY') DESC,
    (fr.exam_cycle_id IS NULL AND upper(trim(fr.cycle_type)) = 'ARREAR' AND upper(trim(COALESCE(fr.program_level, ''))) = v_lvl) DESC,
    (fr.exam_cycle_id IS NULL AND upper(trim(fr.cycle_type)) = 'ARREAR') DESC,
    (upper(trim(fr.cycle_type)) = 'SUPPLEMENTARY' AND upper(trim(COALESCE(fr.program_level, ''))) = v_lvl) DESC,
    (fr.exam_cycle_id = p_exam_cycle_id AND fr.subsequent_attempt_subject_fee > 0) DESC,
    (upper(trim(COALESCE(fr.program_level, ''))) = v_lvl) DESC,
    fr.created_at DESC
  LIMIT 1;
  v_has_arr := FOUND;

  RETURN jsonb_build_object(
    'has_reg', v_has_reg,
    'has_arr', v_has_arr,
    'reg', CASE WHEN v_has_reg THEN to_jsonb(v_reg_rule) ELSE NULL END,
    'arr', CASE WHEN v_has_arr THEN to_jsonb(v_arr_rule) ELSE NULL END
  );
END;
$function$;

REVOKE ALL ON FUNCTION public._resolve_exam_application_fee_rules(uuid, uuid, text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public._resolve_exam_application_fee_rules(uuid, uuid, text, text) TO authenticated;

CREATE OR REPLACE FUNCTION public.resequence_bundle_scripts_sequential(
  p_institution_id uuid,
  p_bundle_id uuid
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_uid uuid := auth.uid();
  v_bundle record;
  v_marks_count integer := 0;
  v_sample_dummy text;
  v_prefix text := NULL;
  v_is_short boolean := false;
  v_rec record;
  v_seq integer := 0;
BEGIN
  IF v_uid IS NULL OR NOT (
    public.is_platform_admin()
    OR public.is_institution_admin(p_institution_id)
    OR public.has_institution_role(p_institution_id, ARRAY['EXAM_CONTROLLER', 'PRINCIPAL_DIRECTOR'])
  ) THEN
    RAISE EXCEPTION 'Unauthorized: COE or Institution Admin privileges required.';
  END IF;

  SELECT * INTO v_bundle
  FROM public.exam_script_bundles
  WHERE id = p_bundle_id AND institution_id = p_institution_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Bundle not found.';
  END IF;

  IF v_bundle.status NOT IN ('CREATED', 'DISPATCHED') THEN
    RAISE EXCEPTION 'Cannot re-sequence a bundle that is already %.', v_bundle.status;
  END IF;

  SELECT count(*)::integer INTO v_marks_count
  FROM public.exam_bundle_scripts
  WHERE bundle_id = p_bundle_id
    AND (see_marks_raw IS NOT NULL OR see_marks_scaled IS NOT NULL);

  IF v_marks_count > 0 THEN
    RAISE EXCEPTION 'Cannot re-sequence: % script(s) already have marks entered.', v_marks_count;
  END IF;

  SELECT dummy_code INTO v_sample_dummy
  FROM public.exam_bundle_scripts
  WHERE bundle_id = p_bundle_id
  ORDER BY script_sequence ASC
  LIMIT 1;

  IF v_sample_dummy IS NULL THEN
    RETURN jsonb_build_object('ok', true, 'resequenced', 0);
  END IF;

  IF upper(trim(v_sample_dummy)) ~ '^[A-Z]{2,3}[0-9]+$' THEN
    v_is_short := true;
    v_prefix := (regexp_match(upper(trim(v_sample_dummy)), '^([A-Z]{2,3})[0-9]+$'))[1];
  END IF;

  UPDATE public.exam_bundle_scripts
  SET dummy_code = '__RESEQ__' || id::text
  WHERE bundle_id = p_bundle_id AND institution_id = p_institution_id;

  FOR v_rec IN
    SELECT ebs.id
    FROM public.exam_bundle_scripts ebs
    JOIN public.students s ON s.id = ebs.student_id
    WHERE ebs.bundle_id = p_bundle_id
      AND ebs.institution_id = p_institution_id
    ORDER BY upper(trim(s.registration_number)) ASC, ebs.id ASC
  LOOP
    v_seq := v_seq + 1;
    UPDATE public.exam_bundle_scripts
    SET
      script_sequence = v_seq,
      dummy_code = CASE
        WHEN v_is_short THEN v_prefix || v_seq::text
        ELSE v_bundle.bundle_code || '-' || lpad(v_seq::text, 3, '0')
      END,
      updated_by = v_uid,
      updated_at = timezone('utc'::text, now())
    WHERE id = v_rec.id;
  END LOOP;

  RETURN jsonb_build_object(
    'ok', true,
    'bundle_code', v_bundle.bundle_code,
    'resequenced', v_seq,
    'prefix', COALESCE(v_prefix, v_bundle.bundle_code)
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.resequence_bundle_scripts_sequential(uuid, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.resequence_bundle_scripts_sequential(uuid, uuid) TO authenticated;

COMMIT;
