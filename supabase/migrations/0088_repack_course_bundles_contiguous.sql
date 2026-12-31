-- =============================================================================
-- Migration 0088: Protected Course Bundle Repack RPC (Close Gaps Safely)
-- Strictly refuses if any bundle is DISPATCHED/EVALUATED/DECODED/LOCKED or has marks.
-- =============================================================================

BEGIN;

CREATE OR REPLACE FUNCTION public.repack_course_bundles_contiguous(
  p_institution_id uuid,
  p_exam_cycle_id uuid,
  p_effective_course_code text,
  p_program_code text,
  p_usn_series_prefix text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_uid uuid := auth.uid();
  v_course_code text := upper(trim(COALESCE(p_effective_course_code, '')));
  v_prog_code text := upper(trim(COALESCE(p_program_code, '')));
  v_series text := NULLIF(upper(trim(COALESCE(p_usn_series_prefix, ''))), '');
  v_locked_cnt integer := 0;
  v_marks_cnt integer := 0;
  v_max_size integer := 20;
  v_total_scripts integer := 0;
  v_needed_bundles integer := 0;
  v_bundle_ids uuid[];
  v_prefixes text[];
  v_sample_dummy text;
  v_is_short boolean := true;
  v_used_prefixes text[];
  v_letters text := 'ABCDEFGHJKLMNPQRSTUVWXYZ';
  v_cand_idx integer := 0;
  v_cand_prefix text;
  v_rec record;
  v_idx integer := 0;
  v_b_slot integer;
  v_seq integer;
  v_target_bundle_id uuid;
  v_target_prefix text;
  v_target_bcode text;
BEGIN
  IF v_uid IS NULL OR NOT (
    public.is_platform_admin()
    OR public.is_institution_admin(p_institution_id)
    OR public.has_institution_role(p_institution_id, ARRAY['EXAM_CONTROLLER', 'PRINCIPAL_DIRECTOR'])
  ) THEN
    RAISE EXCEPTION 'Unauthorized: COE or Institution Admin privileges required.';
  END IF;

  SELECT count(*)::integer INTO v_locked_cnt
  FROM public.exam_script_bundles b
  WHERE b.institution_id = p_institution_id
    AND b.exam_cycle_id = p_exam_cycle_id
    AND upper(trim(b.effective_course_code)) = v_course_code
    AND upper(trim(b.program_code)) = v_prog_code
    AND COALESCE(upper(trim(b.usn_series_prefix)), '') = COALESCE(v_series, '')
    AND b.status <> 'CREATED';

  IF v_locked_cnt > 0 THEN
    RAISE EXCEPTION 'Protected: % bundle(s) for % (%) are already DISPATCHED/EVALUATED/DECODED/LOCKED. Existing dummy codes cannot be shifted once dispatched.', v_locked_cnt, v_course_code, v_prog_code;
  END IF;

  SELECT count(*)::integer INTO v_marks_cnt
  FROM public.exam_bundle_scripts ebs
  JOIN public.exam_script_bundles b ON b.id = ebs.bundle_id
  WHERE b.institution_id = p_institution_id
    AND b.exam_cycle_id = p_exam_cycle_id
    AND upper(trim(b.effective_course_code)) = v_course_code
    AND upper(trim(b.program_code)) = v_prog_code
    AND COALESCE(upper(trim(b.usn_series_prefix)), '') = COALESCE(v_series, '')
    AND (ebs.see_marks_raw IS NOT NULL OR ebs.see_marks_scaled IS NOT NULL);

  IF v_marks_cnt > 0 THEN
    RAISE EXCEPTION 'Protected: % script(s) already have marks entered. Cannot repack.', v_marks_cnt;
  END IF;

  SELECT
    COALESCE(min(b.max_bundle_size), 20),
    array_agg(b.id ORDER BY b.bundle_sequence ASC, b.created_at ASC)
  INTO v_max_size, v_bundle_ids
  FROM public.exam_script_bundles b
  WHERE b.institution_id = p_institution_id
    AND b.exam_cycle_id = p_exam_cycle_id
    AND upper(trim(b.effective_course_code)) = v_course_code
    AND upper(trim(b.program_code)) = v_prog_code
    AND COALESCE(upper(trim(b.usn_series_prefix)), '') = COALESCE(v_series, '');

  IF v_bundle_ids IS NULL OR array_length(v_bundle_ids, 1) IS NULL THEN
    RETURN jsonb_build_object('ok', true, 'repacked_scripts', 0, 'bundles_kept', 0, 'bundles_removed', 0);
  END IF;

  v_max_size := GREATEST(1, COALESCE(v_max_size, 20));

  SELECT count(*)::integer INTO v_total_scripts
  FROM public.exam_bundle_scripts
  WHERE institution_id = p_institution_id
    AND bundle_id = ANY(v_bundle_ids);

  IF v_total_scripts = 0 THEN
    RETURN jsonb_build_object('ok', true, 'repacked_scripts', 0, 'bundles_kept', 0, 'bundles_removed', 0);
  END IF;

  v_needed_bundles := LEAST(array_length(v_bundle_ids, 1), ceil(v_total_scripts::numeric / v_max_size::numeric)::integer);

  SELECT ebs.dummy_code INTO v_sample_dummy
  FROM public.exam_bundle_scripts ebs
  WHERE ebs.bundle_id = v_bundle_ids[1]
  ORDER BY ebs.script_sequence ASC
  LIMIT 1;

  v_is_short := (v_sample_dummy IS NOT NULL AND upper(trim(v_sample_dummy)) ~ '^[A-Z]{2,3}[0-9]+$');

  SELECT COALESCE(
    array_agg(DISTINCT (regexp_match(upper(trim(ebs.dummy_code)), '^([A-Z]{2,3})[0-9]+$'))[1]),
    ARRAY[]::text[]
  )
  INTO v_used_prefixes
  FROM public.exam_bundle_scripts ebs
  WHERE ebs.institution_id = p_institution_id
    AND ebs.exam_cycle_id = p_exam_cycle_id
    AND NOT (ebs.bundle_id = ANY(v_bundle_ids))
    AND upper(trim(ebs.dummy_code)) ~ '^[A-Z]{2,3}[0-9]+$';

  v_prefixes := ARRAY[]::text[];
  FOR v_b_slot IN 1..v_needed_bundles LOOP
    SELECT (regexp_match(upper(trim(ebs.dummy_code)), '^([A-Z]{2,3})[0-9]+$'))[1]
    INTO v_cand_prefix
    FROM public.exam_bundle_scripts ebs
    WHERE ebs.bundle_id = v_bundle_ids[v_b_slot]
      AND upper(trim(ebs.dummy_code)) ~ '^[A-Z]{2,3}[0-9]+$'
    ORDER BY ebs.script_sequence ASC
    LIMIT 1;

    IF v_cand_prefix IS NULL OR v_cand_prefix = ANY(v_used_prefixes) THEN
      LOOP
        v_cand_prefix :=
          substr(v_letters, (v_cand_idx / length(v_letters)) + 1, 1) ||
          substr(v_letters, (v_cand_idx % length(v_letters)) + 1, 1);
        v_cand_idx := v_cand_idx + 1;
        EXIT WHEN NOT (v_cand_prefix = ANY(v_used_prefixes)) OR v_cand_idx >= 576;
      END LOOP;
    END IF;

    v_used_prefixes := array_append(v_used_prefixes, v_cand_prefix);
    v_prefixes := array_append(v_prefixes, v_cand_prefix);
  END LOOP;

  UPDATE public.exam_bundle_scripts
  SET dummy_code = '__REPACK__' || id::text
  WHERE institution_id = p_institution_id
    AND bundle_id = ANY(v_bundle_ids);

  v_idx := 0;
  FOR v_rec IN
    SELECT ebs.id
    FROM public.exam_bundle_scripts ebs
    JOIN public.students s ON s.id = ebs.student_id
    WHERE ebs.institution_id = p_institution_id
      AND ebs.bundle_id = ANY(v_bundle_ids)
    ORDER BY upper(trim(s.registration_number)) ASC, ebs.id ASC
  LOOP
    v_idx := v_idx + 1;
    v_b_slot := LEAST(v_needed_bundles, ((v_idx - 1) / v_max_size) + 1);
    v_seq := v_idx - ((v_b_slot - 1) * v_max_size);
    v_target_bundle_id := v_bundle_ids[v_b_slot];
    v_target_prefix := v_prefixes[v_b_slot];

    SELECT bundle_code INTO v_target_bcode
    FROM public.exam_script_bundles
    WHERE id = v_target_bundle_id;

    UPDATE public.exam_bundle_scripts
    SET
      bundle_id = v_target_bundle_id,
      script_sequence = v_seq,
      dummy_code = CASE
        WHEN v_is_short THEN v_target_prefix || v_seq::text
        ELSE v_target_bcode || '-' || lpad(v_seq::text, 3, '0')
      END,
      updated_by = v_uid,
      updated_at = timezone('utc'::text, now())
    WHERE id = v_rec.id;
  END LOOP;

  UPDATE public.exam_script_bundles b
  SET
    script_count = (SELECT count(*)::integer FROM public.exam_bundle_scripts s WHERE s.bundle_id = b.id),
    updated_by = v_uid,
    updated_at = timezone('utc'::text, now())
  WHERE b.id = ANY(v_bundle_ids);

  DELETE FROM public.exam_script_bundles b
  WHERE b.id = ANY(v_bundle_ids)
    AND NOT EXISTS (
      SELECT 1 FROM public.exam_bundle_scripts s WHERE s.bundle_id = b.id
    );

  RETURN jsonb_build_object(
    'ok', true,
    'course_code', v_course_code,
    'program_code', v_prog_code,
    'repacked_scripts', v_total_scripts,
    'bundles_kept', v_needed_bundles,
    'bundles_removed', GREATEST(0, array_length(v_bundle_ids, 1) - v_needed_bundles)
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.repack_course_bundles_contiguous(uuid, uuid, text, text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.repack_course_bundles_contiguous(uuid, uuid, text, text, text) TO authenticated;

COMMIT;
