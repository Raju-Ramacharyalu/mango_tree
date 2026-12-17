-- =============================================================================
-- Migration 0071: Digital Evaluation (On-Screen Marking / OSM) Scan Indexing
-- Stores COE-verified Page-1 barcode boundaries for 1-PDF-per-bundle scans and
-- exposes strictly blind OSM RPCs that NEVER return Page 1 cover, barcode, or
-- student identity to evaluators.
-- =============================================================================

BEGIN;

ALTER TABLE public.exam_script_bundles
  ADD COLUMN IF NOT EXISTS scan_file_name text,
  ADD COLUMN IF NOT EXISTS scan_total_pages integer CHECK (scan_total_pages IS NULL OR scan_total_pages > 0),
  ADD COLUMN IF NOT EXISTS scan_order_mode text CHECK (scan_order_mode IS NULL OR scan_order_mode IN ('USN_ORDER', 'DUMMY_ORDER', 'MANUAL')),
  ADD COLUMN IF NOT EXISTS scan_indexed_at timestamp with time zone,
  ADD COLUMN IF NOT EXISTS scan_indexed_by uuid REFERENCES auth.users(id);

ALTER TABLE public.exam_bundle_scripts
  ADD COLUMN IF NOT EXISTS scan_cover_page integer CHECK (scan_cover_page IS NULL OR scan_cover_page >= 1),
  ADD COLUMN IF NOT EXISTS scan_page_start integer CHECK (scan_page_start IS NULL OR scan_page_start >= 2),
  ADD COLUMN IF NOT EXISTS scan_page_end integer CHECK (scan_page_end IS NULL OR scan_page_end >= 2),
  ADD COLUMN IF NOT EXISTS booklet_barcode text,
  ADD COLUMN IF NOT EXISTS osm_visited_pages jsonb NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS osm_annotations_json jsonb NOT NULL DEFAULT '[]'::jsonb;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'exam_bundle_scripts_scan_page_order_check'
  ) THEN
    ALTER TABLE public.exam_bundle_scripts
      ADD CONSTRAINT exam_bundle_scripts_scan_page_order_check
      CHECK (
        (scan_page_start IS NULL AND scan_page_end IS NULL)
        OR (
          scan_page_start IS NOT NULL
          AND scan_page_end IS NOT NULL
          AND scan_page_end >= scan_page_start
          AND (scan_cover_page IS NULL OR scan_page_start > scan_cover_page)
        )
      );
  END IF;
END;
$$;

CREATE INDEX IF NOT EXISTS idx_exam_bundle_scripts_scan_pages
  ON public.exam_bundle_scripts (bundle_id, scan_page_start, scan_page_end)
  WHERE scan_page_start IS NOT NULL;

CREATE OR REPLACE FUNCTION public.save_bundle_scan_index(
  p_institution_id uuid,
  p_bundle_id uuid,
  p_scan_file_name text,
  p_scan_total_pages integer,
  p_scan_order_mode text,
  p_script_ranges jsonb
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_bundle record;
  v_item jsonb;
  v_script_id uuid;
  v_cover integer;
  v_start integer;
  v_end integer;
  v_barcode text;
  v_updated integer := 0;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required.';
  END IF;

  IF NOT (
    public.is_platform_admin()
    OR public.is_institution_admin(p_institution_id)
    OR public.has_institution_role(
      p_institution_id,
      ARRAY['PRINCIPAL_DIRECTOR'::text, 'EXAM_CONTROLLER'::text, 'EXAM_STAFF'::text]
    )
  ) THEN
    RAISE EXCEPTION 'Only COE / Exam Admin staff can index scanned answer bundles.';
  END IF;

  SELECT id, status INTO v_bundle
  FROM public.exam_script_bundles
  WHERE id = p_bundle_id AND institution_id = p_institution_id
  FOR UPDATE;

  IF v_bundle.id IS NULL THEN
    RAISE EXCEPTION 'Bundle not found for this institution.';
  END IF;

  IF p_scan_total_pages IS NULL OR p_scan_total_pages < 2 THEN
    RAISE EXCEPTION 'Bundle PDF must contain at least 2 pages.';
  END IF;

  IF p_script_ranges IS NULL OR jsonb_typeof(p_script_ranges) <> 'array' OR jsonb_array_length(p_script_ranges) = 0 THEN
    RAISE EXCEPTION 'At least one script page range is required.';
  END IF;

  FOR v_item IN SELECT * FROM jsonb_array_elements(p_script_ranges)
  LOOP
    v_script_id := (v_item ->> 'script_id')::uuid;
    v_cover := NULLIF(v_item ->> 'scan_cover_page', '')::integer;
    v_start := (v_item ->> 'scan_page_start')::integer;
    v_end := (v_item ->> 'scan_page_end')::integer;
    v_barcode := NULLIF(trim(COALESCE(v_item ->> 'booklet_barcode', '')), '');

    IF v_start IS NULL OR v_end IS NULL OR v_start < 2 OR v_end < v_start OR v_end > p_scan_total_pages THEN
      RAISE EXCEPTION 'Invalid evaluatable page range (%..%) for script %.', v_start, v_end, v_script_id;
    END IF;

    IF v_cover IS NOT NULL AND v_start <= v_cover THEN
      RAISE EXCEPTION 'Blind security violation: scan_page_start (%) must be strictly after Page-1 cover (%).', v_start, v_cover;
    END IF;

    UPDATE public.exam_bundle_scripts
    SET
      scan_cover_page = v_cover,
      scan_page_start = v_start,
      scan_page_end = v_end,
      booklet_barcode = v_barcode,
      booklet_number = COALESCE(NULLIF(trim(booklet_number), ''), v_barcode),
      updated_by = v_uid,
      updated_at = timezone('utc'::text, now())
    WHERE id = v_script_id
      AND bundle_id = p_bundle_id
      AND institution_id = p_institution_id;

    IF FOUND THEN
      v_updated := v_updated + 1;
    END IF;
  END LOOP;

  UPDATE public.exam_script_bundles
  SET
    scan_file_name = NULLIF(trim(COALESCE(p_scan_file_name, '')), ''),
    scan_total_pages = p_scan_total_pages,
    scan_order_mode = CASE
      WHEN upper(COALESCE(p_scan_order_mode, 'USN_ORDER')) IN ('USN_ORDER', 'DUMMY_ORDER', 'MANUAL')
        THEN upper(p_scan_order_mode)
      ELSE 'USN_ORDER'
    END,
    scan_indexed_at = timezone('utc'::text, now()),
    scan_indexed_by = v_uid,
    updated_by = v_uid,
    updated_at = timezone('utc'::text, now())
  WHERE id = p_bundle_id
    AND institution_id = p_institution_id;

  RETURN jsonb_build_object(
    'bundle_id', p_bundle_id,
    'indexed_scripts', v_updated,
    'scan_file_name', p_scan_file_name,
    'scan_total_pages', p_scan_total_pages
  );
END;
$$;

REVOKE ALL ON FUNCTION public.save_bundle_scan_index(uuid, uuid, text, integer, text, jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.save_bundle_scan_index(uuid, uuid, text, integer, text, jsonb) TO authenticated;

CREATE OR REPLACE FUNCTION public.get_blind_osm_bundle_metadata(
  p_institution_id uuid,
  p_bundle_id uuid
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_bundle jsonb;
  v_scripts jsonb;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Authentication required.';
  END IF;

  IF NOT (public.is_platform_staff() OR public.is_institution_member(p_institution_id)) THEN
    RAISE EXCEPTION 'Access denied for this institution.';
  END IF;

  SELECT jsonb_build_object(
    'id', b.id,
    'bundle_code', b.bundle_code,
    'effective_course_code', b.effective_course_code,
    'scan_file_name', b.scan_file_name,
    'scan_total_pages', b.scan_total_pages,
    'scan_indexed_at', b.scan_indexed_at
  )
  INTO v_bundle
  FROM public.exam_script_bundles b
  WHERE b.id = p_bundle_id
    AND b.institution_id = p_institution_id;

  IF v_bundle IS NULL THEN
    RETURN NULL;
  END IF;

  SELECT COALESCE(
    jsonb_agg(
      jsonb_build_object(
        'script_id', s.id,
        'dummy_code', s.dummy_code,
        'scan_page_start', s.scan_page_start,
        'scan_page_end', s.scan_page_end,
        'osm_visited_pages', COALESCE(s.osm_visited_pages, '[]'::jsonb),
        'osm_annotations_json', COALESCE(s.osm_annotations_json, '[]'::jsonb)
      )
      ORDER BY s.script_sequence ASC
    ),
    '[]'::jsonb
  )
  INTO v_scripts
  FROM public.exam_bundle_scripts s
  WHERE s.bundle_id = p_bundle_id
    AND s.institution_id = p_institution_id
    AND s.is_absent = false
    AND s.is_malpractice = false;

  RETURN jsonb_build_object(
    'bundle', v_bundle,
    'scripts', v_scripts
  );
END;
$$;

REVOKE ALL ON FUNCTION public.get_blind_osm_bundle_metadata(uuid, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_blind_osm_bundle_metadata(uuid, uuid) TO authenticated;

CREATE OR REPLACE FUNCTION public.save_blind_osm_script_state(
  p_institution_id uuid,
  p_script_id uuid,
  p_visited_pages jsonb,
  p_annotations_json jsonb
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_bundle_status text;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required.';
  END IF;

  IF NOT (public.is_platform_staff() OR public.is_institution_member(p_institution_id)) THEN
    RAISE EXCEPTION 'Access denied for this institution.';
  END IF;

  SELECT b.status INTO v_bundle_status
  FROM public.exam_bundle_scripts s
  JOIN public.exam_script_bundles b ON b.id = s.bundle_id
  WHERE s.id = p_script_id
    AND s.institution_id = p_institution_id;

  IF v_bundle_status IS NULL THEN
    RAISE EXCEPTION 'Script not found.';
  END IF;

  IF v_bundle_status IN ('DECODED', 'LOCKED') THEN
    RAISE EXCEPTION 'Bundle is %; annotations cannot be modified.', v_bundle_status;
  END IF;

  UPDATE public.exam_bundle_scripts
  SET
    osm_visited_pages = CASE
      WHEN p_visited_pages IS NOT NULL AND jsonb_typeof(p_visited_pages) = 'array' THEN p_visited_pages
      ELSE osm_visited_pages
    END,
    osm_annotations_json = CASE
      WHEN p_annotations_json IS NOT NULL AND jsonb_typeof(p_annotations_json) = 'array' THEN p_annotations_json
      ELSE osm_annotations_json
    END,
    updated_by = v_uid,
    updated_at = timezone('utc'::text, now())
  WHERE id = p_script_id
    AND institution_id = p_institution_id;

  RETURN jsonb_build_object('saved', true, 'script_id', p_script_id);
END;
$$;

REVOKE ALL ON FUNCTION public.save_blind_osm_script_state(uuid, uuid, jsonb, jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.save_blind_osm_script_state(uuid, uuid, jsonb, jsonb) TO authenticated;

COMMIT;
