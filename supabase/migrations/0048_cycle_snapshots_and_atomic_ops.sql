-- 0048_cycle_snapshots_and_atomic_ops.sql
ALTER TABLE public.exam_cycles
  ADD COLUMN IF NOT EXISTS rule_snapshot jsonb,
  ADD COLUMN IF NOT EXISTS rule_snapshot_locked_at timestamptz;

CREATE OR REPLACE FUNCTION public.build_institution_rule_snapshot(p_institution_id uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public' AS $function$
DECLARE
  v_defaults jsonb := jsonb_build_object(
    'affiliation_line', 'Autonomous / Affiliated Higher Education Institution',
    'address_lines', '', 'website_domain', '', 'support_email', '',
    'min_attendance_pct', 85, 'condonation_attendance_pct', 75,
    'ug_see_min_marks', 18, 'ug_total_min_marks', 40,
    'pg_see_min_marks', 20, 'pg_total_min_marks', 50,
    'see_scaling_divisor', 2, 'see_scaling_rounding', 'CEIL',
    'non_credit_grades', jsonb_build_array('PP', 'NP', 'EX'),
    'first_year_semesters', jsonb_build_array(1, 2),
    'classification_bands', jsonb_build_array(
      jsonb_build_object('code', 'FCD', 'label', 'First Class with Distinction', 'min_percentage', 70),
      jsonb_build_object('code', 'FC', 'label', 'First Class', 'min_percentage', 60),
      jsonb_build_object('code', 'SC', 'label', 'Second Class', 'min_percentage', 50),
      jsonb_build_object('code', 'PASS', 'label', 'Pass Class', 'min_percentage', 40)
    )
  );
  v_stored jsonb;
  v_scale record;
  v_scale_items jsonb := '[]'::jsonb;
BEGIN
  SELECT setting_value INTO v_stored FROM public.institution_settings
  WHERE institution_id = p_institution_id AND setting_key = 'academic_policy' LIMIT 1;
  IF v_stored IS NULL OR jsonb_typeof(v_stored) <> 'object' THEN v_stored := '{}'::jsonb; END IF;

  SELECT id, code, name INTO v_scale FROM public.grading_scales
  WHERE institution_id = p_institution_id AND is_active = true
  ORDER BY is_default DESC, created_at ASC LIMIT 1;

  IF v_scale.id IS NOT NULL THEN
    SELECT COALESCE(jsonb_agg(jsonb_build_object(
      'grade_code', gsi.grade_code, 'description', gsi.description, 'grade_point', gsi.grade_point,
      'min_percentage', gsi.min_percentage, 'max_percentage', gsi.max_percentage, 'is_pass', gsi.is_pass
    ) ORDER BY gsi.min_percentage DESC NULLS LAST, gsi.grade_point DESC), '[]'::jsonb)
    INTO v_scale_items FROM public.grade_scale_items gsi WHERE gsi.grading_scale_id = v_scale.id;
  END IF;

  RETURN jsonb_build_object(
    'snapshot_version', 1,
    'captured_at', timezone('utc'::text, now()),
    'academic_policy', (v_defaults || v_stored) - 'available_academic_years',
    'grading_scale', CASE WHEN v_scale.id IS NOT NULL THEN jsonb_build_object(
      'id', v_scale.id, 'code', v_scale.code, 'name', v_scale.name, 'items', v_scale_items
    ) ELSE NULL END
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.build_institution_rule_snapshot(uuid) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.enforce_exam_cycle_rule_snapshot()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $function$
DECLARE v_should_lock boolean := false;
BEGIN
  v_should_lock := (
    upper(COALESCE(NEW.status, '')) IN ('LOCKED', 'IN_PROGRESS', 'COMPLETED', 'ARCHIVED')
    OR upper(COALESCE(NEW.result_publish_status, '')) IN ('SUBMITTED', 'APPROVED', 'PUBLISHED')
  );
  IF TG_OP = 'INSERT' THEN
    IF NEW.rule_snapshot IS NULL THEN NEW.rule_snapshot := public.build_institution_rule_snapshot(NEW.institution_id); END IF;
    IF v_should_lock AND NEW.rule_snapshot_locked_at IS NULL THEN NEW.rule_snapshot_locked_at := timezone('utc'::text, now()); END IF;
    RETURN NEW;
  END IF;
  IF OLD.rule_snapshot_locked_at IS NOT NULL THEN
    IF NEW.rule_snapshot IS DISTINCT FROM OLD.rule_snapshot THEN
      RAISE EXCEPTION 'exam_cycles.rule_snapshot is immutable once locked (%).', OLD.code;
    END IF;
    NEW.rule_snapshot_locked_at := OLD.rule_snapshot_locked_at;
    RETURN NEW;
  END IF;
  IF NEW.rule_snapshot IS NULL THEN NEW.rule_snapshot := public.build_institution_rule_snapshot(NEW.institution_id); END IF;
  IF v_should_lock THEN NEW.rule_snapshot_locked_at := timezone('utc'::text, now()); END IF;
  RETURN NEW;
END;
$function$;

DROP TRIGGER IF EXISTS trg_exam_cycles_rule_snapshot ON public.exam_cycles;
CREATE TRIGGER trg_exam_cycles_rule_snapshot
  BEFORE INSERT OR UPDATE ON public.exam_cycles
  FOR EACH ROW EXECUTE FUNCTION public.enforce_exam_cycle_rule_snapshot();

CREATE TABLE IF NOT EXISTS public.operational_indent_sequences (
  institution_id uuid NOT NULL REFERENCES public.institutions(id) ON DELETE CASCADE,
  year_suffix text NOT NULL,
  last_seq integer NOT NULL DEFAULT 0 CHECK (last_seq >= 0),
  PRIMARY KEY (institution_id, year_suffix)
);
ALTER TABLE public.operational_indent_sequences ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.operational_indent_sequences FROM authenticated, anon, PUBLIC;

CREATE TABLE IF NOT EXISTS public.operational_stock_movements (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  institution_id uuid NOT NULL REFERENCES public.institutions(id) ON DELETE CASCADE,
  item_id uuid NOT NULL REFERENCES public.operational_store_items(id) ON DELETE CASCADE,
  item_code text NOT NULL,
  movement_type text NOT NULL CHECK (movement_type IN ('RESTOCK', 'INDENT_ISSUE', 'ADJUSTMENT')),
  qty_delta integer NOT NULL,
  balance_after integer NOT NULL CHECK (balance_after >= 0),
  reference_type text, reference_id uuid, reference_code text, remarks text,
  actor_user_id uuid REFERENCES auth.users(id),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_stock_movements_inst_item ON public.operational_stock_movements (institution_id, item_id, created_at DESC);
ALTER TABLE public.operational_stock_movements ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS stock_movements_select ON public.operational_stock_movements;
CREATE POLICY stock_movements_select ON public.operational_stock_movements FOR SELECT TO authenticated
  USING (public.is_platform_staff() OR public.is_institution_member(institution_id));
REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON public.operational_stock_movements FROM authenticated, anon, PUBLIC;

CREATE OR REPLACE FUNCTION public.prevent_stock_movement_mutation()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
BEGIN
  RAISE EXCEPTION 'operational_stock_movements is an immutable inventory ledger; % is prohibited.', TG_OP;
END;
$$;
DROP TRIGGER IF EXISTS trg_stock_movements_immutable ON public.operational_stock_movements;
CREATE TRIGGER trg_stock_movements_immutable
  BEFORE UPDATE OR DELETE ON public.operational_stock_movements
  FOR EACH ROW EXECUTE FUNCTION public.prevent_stock_movement_mutation();

CREATE OR REPLACE FUNCTION public.create_operational_indent_atomic(
  p_institution_id uuid, p_academic_year text, p_exam_cycle_id uuid DEFAULT NULL,
  p_cycle_code text DEFAULT NULL, p_department_name text DEFAULT 'COE Office',
  p_purpose text DEFAULT '', p_items jsonb DEFAULT '[]'::jsonb
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $function$
DECLARE
  v_actor uuid := auth.uid(); v_requester_name text;
  v_dept text := trim(COALESCE(p_department_name, '')); v_ay text := trim(COALESCE(p_academic_year, ''));
  v_yr text := to_char(timezone('utc'::text, now()), 'YY'); v_seq integer; v_indent_no text;
  v_indent_id uuid; v_est_total numeric(12,2) := 0; v_line_count integer := 0;
  v_elem jsonb; v_item record; v_qty integer; v_line_total numeric(12,2);
BEGIN
  IF v_actor IS NULL OR NOT (
    public.is_platform_admin() OR public.is_institution_admin(p_institution_id) OR public.is_lead_team(p_institution_id)
    OR public.has_institution_role(p_institution_id, ARRAY['FINANCE_CLERK','FINANCE_CONTROLLER','EXAM_STAFF','DEPT_COORDINATOR','ACADEMIC_ADMIN','FACULTY'])
  ) THEN RAISE EXCEPTION 'Unauthorized: Institution staff privileges required to submit indents.'; END IF;
  IF v_dept = '' THEN RAISE EXCEPTION 'Department / Office name is required.'; END IF;
  IF p_items IS NULL OR jsonb_typeof(p_items) <> 'array' OR jsonb_array_length(p_items) = 0 THEN
    RAISE EXCEPTION 'Add at least one item to the operational indent.';
  END IF;
  SELECT COALESCE(NULLIF(trim(full_name), ''), NULLIF(trim(email), ''), 'Staff') INTO v_requester_name FROM public.user_profiles WHERE id = v_actor;
  INSERT INTO public.operational_indent_sequences (institution_id, year_suffix, last_seq) VALUES (p_institution_id, v_yr, 1)
  ON CONFLICT (institution_id, year_suffix) DO UPDATE SET last_seq = public.operational_indent_sequences.last_seq + 1
  RETURNING last_seq INTO v_seq;
  v_indent_no := format('IND-%s-%s', v_yr, lpad(v_seq::text, 4, '0'));
  INSERT INTO public.operational_indents (
    institution_id, indent_number, academic_year, exam_cycle_id, cycle_code,
    department_name, requested_by, requester_name, purpose, status, estimated_total
  ) VALUES (
    p_institution_id, v_indent_no,
    CASE WHEN v_ay <> '' THEN v_ay ELSE to_char(now(), 'YYYY') || '-' || to_char(now() + interval '1 year', 'YY') END,
    p_exam_cycle_id, NULLIF(trim(COALESCE(p_cycle_code, '')), ''), v_dept, v_actor,
    COALESCE(v_requester_name, 'Staff'), COALESCE(NULLIF(trim(COALESCE(p_purpose, '')), ''), 'Operational Requirement'), 'SUBMITTED', 0
  ) RETURNING id INTO v_indent_id;
  FOR v_elem IN SELECT * FROM jsonb_array_elements(p_items) LOOP
    v_qty := COALESCE((v_elem->>'requested_qty')::integer, 0);
    IF v_qty <= 0 THEN RAISE EXCEPTION 'Requested quantity must be greater than zero.'; END IF;
    SELECT * INTO v_item FROM public.operational_store_items
    WHERE id = (v_elem->>'item_id')::uuid AND institution_id = p_institution_id AND is_active = true LIMIT 1;
    IF NOT FOUND THEN RAISE EXCEPTION 'Store item % not found or inactive for this institution.', COALESCE(v_elem->>'item_id', 'NULL'); END IF;
    v_line_total := round((v_qty * v_item.unit_cost)::numeric, 2);
    INSERT INTO public.operational_indent_items (
      institution_id, indent_id, item_id, item_code, item_name, category, ledger_code, requested_qty, issued_qty, unit_cost, line_total
    ) VALUES (
      p_institution_id, v_indent_id, v_item.id, v_item.item_code, v_item.item_name, v_item.category, v_item.ledger_code, v_qty, 0, v_item.unit_cost, v_line_total
    );
    v_est_total := v_est_total + v_line_total;
    v_line_count := v_line_count + 1;
  END LOOP;
  UPDATE public.operational_indents SET estimated_total = v_est_total WHERE id = v_indent_id;
  RETURN jsonb_build_object('indent_id', v_indent_id, 'indent_number', v_indent_no, 'estimated_total', v_est_total, 'line_count', v_line_count);
END;
$function$;

CREATE OR REPLACE FUNCTION public.restock_store_item_atomic(
  p_institution_id uuid, p_item_id uuid, p_add_qty integer, p_remarks text DEFAULT NULL
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $function$
DECLARE v_actor uuid := auth.uid(); v_item record; v_new_qty integer;
BEGIN
  IF v_actor IS NULL OR NOT (
    public.is_platform_admin() OR public.is_institution_admin(p_institution_id) OR public.is_lead_team(p_institution_id)
    OR public.has_institution_role(p_institution_id, ARRAY['FINANCE_CLERK','FINANCE_CONTROLLER','EXAM_STAFF','DEPT_COORDINATOR','ACADEMIC_ADMIN'])
  ) THEN RAISE EXCEPTION 'Unauthorized: Stores or Administrative privileges required to restock items.'; END IF;
  IF p_add_qty IS NULL OR p_add_qty <= 0 THEN RAISE EXCEPTION 'Restock quantity must be a positive integer.'; END IF;
  SELECT id, item_code, stock_quantity INTO v_item FROM public.operational_store_items
  WHERE id = p_item_id AND institution_id = p_institution_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Store item not found for this institution.'; END IF;
  v_new_qty := v_item.stock_quantity + p_add_qty;
  UPDATE public.operational_store_items SET stock_quantity = v_new_qty, updated_by = v_actor, updated_at = now() WHERE id = v_item.id;
  INSERT INTO public.operational_stock_movements (
    institution_id, item_id, item_code, movement_type, qty_delta, balance_after,
    reference_type, reference_id, reference_code, remarks, actor_user_id
  ) VALUES (
    p_institution_id, v_item.id, v_item.item_code, 'RESTOCK', p_add_qty, v_new_qty,
    'MANUAL_RESTOCK', v_item.id, v_item.item_code, COALESCE(NULLIF(trim(COALESCE(p_remarks, '')), ''), 'Store restock'), v_actor
  );
  RETURN jsonb_build_object('item_id', v_item.id, 'item_code', v_item.item_code, 'added_qty', p_add_qty, 'new_stock_quantity', v_new_qty);
END;
$function$;

REVOKE ALL ON FUNCTION public.create_operational_indent_atomic(uuid, text, uuid, text, text, text, jsonb) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.restock_store_item_atomic(uuid, uuid, integer, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.create_operational_indent_atomic(uuid, text, uuid, text, text, text, jsonb) TO authenticated;
GRANT EXECUTE ON FUNCTION public.restock_store_item_atomic(uuid, uuid, integer, text) TO authenticated;
