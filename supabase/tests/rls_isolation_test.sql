-- Self-contained Multi-Tenant RLS & Security Isolation Test Suite
BEGIN;
DO $$
DECLARE
  v_cat_id uuid;
  v_inst_a_id uuid;
  v_inst_b_id uuid;
  v_user_a_id uuid := gen_random_uuid();
  v_user_b_id uuid := gen_random_uuid();
  v_role_a_id uuid;
  v_role_b_id uuid;
  v_mem_a_id uuid;
  v_mem_b_id uuid;
  v_cnt integer;
  v_blocked boolean := false;
BEGIN
  SELECT id INTO v_cat_id FROM public.institution_categories WHERE is_active = true LIMIT 1;
  IF v_cat_id IS NULL THEN
    INSERT INTO public.institution_categories (code, name, is_active, sort_order)
    VALUES ('TEST_CAT', 'Test Higher Education Category', true, 99) RETURNING id INTO v_cat_id;
  END IF;

  INSERT INTO public.institutions (category_id, code, name, status)
  VALUES (v_cat_id, 'TEST_TENANT_A', 'Synthetic Test Institute A', 'ACTIVE') RETURNING id INTO v_inst_a_id;

  INSERT INTO public.institutions (category_id, code, name, status)
  VALUES (v_cat_id, 'TEST_TENANT_B', 'Synthetic Test Institute B', 'ACTIVE') RETURNING id INTO v_inst_b_id;

  INSERT INTO public.institution_roles (institution_id, code, name, is_system)
  VALUES (v_inst_a_id, 'INSTITUTION_ADMIN', 'Institution Administrator', true) RETURNING id INTO v_role_a_id;

  INSERT INTO public.institution_roles (institution_id, code, name, is_system)
  VALUES (v_inst_b_id, 'INSTITUTION_ADMIN', 'Institution Administrator', true) RETURNING id INTO v_role_b_id;

  INSERT INTO auth.users (
    id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
    raw_app_meta_data, raw_user_meta_data, created_at, updated_at
  ) VALUES
    (v_user_a_id, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
     'rls_test_a@example.local', 'unused', now(),
     '{"provider":"email","providers":["email"]}'::jsonb, '{"full_name":"Test Admin A"}'::jsonb, now(), now()),
    (v_user_b_id, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
     'rls_test_b@example.local', 'unused', now(),
     '{"provider":"email","providers":["email"]}'::jsonb, '{"full_name":"Test Admin B"}'::jsonb, now(), now());

  INSERT INTO public.institution_memberships (institution_id, user_id, status, joined_at)
  VALUES (v_inst_a_id, v_user_a_id, 'ACTIVE', now()) RETURNING id INTO v_mem_a_id;
  INSERT INTO public.institution_memberships (institution_id, user_id, status, joined_at)
  VALUES (v_inst_b_id, v_user_b_id, 'ACTIVE', now()) RETURNING id INTO v_mem_b_id;
  INSERT INTO public.membership_roles (membership_id, institution_role_id)
  VALUES (v_mem_a_id, v_role_a_id), (v_mem_b_id, v_role_b_id);

  INSERT INTO public.students (institution_id, registration_number, full_name)
  VALUES (v_inst_a_id, 'TESTA001', 'TEST STUDENT A'), (v_inst_b_id, 'TESTB001', 'TEST STUDENT B');

  INSERT INTO public.operational_store_items (institution_id, item_code, item_name, unit_cost, stock_quantity)
  VALUES (v_inst_a_id, 'ITEM-A1', 'Tenant A Booklet', 15, 100), (v_inst_b_id, 'ITEM-B1', 'Tenant B Booklet', 20, 200);

  INSERT INTO public.exam_evaluation_patterns (institution_id, code, name, rule_type)
  VALUES (v_inst_a_id, 'PAT_A', 'Tenant A Pattern', 'SUM_ALL');

  SET LOCAL ROLE anon;
  SELECT count(*) INTO v_cnt FROM public.students WHERE institution_id IN (v_inst_a_id, v_inst_b_id);
  IF v_cnt <> 0 THEN RAISE EXCEPTION 'FAIL: anon read tenant students'; END IF;
  SELECT count(*) INTO v_cnt FROM public.operational_store_items WHERE institution_id IN (v_inst_a_id, v_inst_b_id);
  IF v_cnt <> 0 THEN RAISE EXCEPTION 'FAIL: anon read tenant store items'; END IF;
  RESET ROLE;

  SET LOCAL ROLE authenticated;
  PERFORM set_config('request.jwt.claim.sub', v_user_b_id::text, true);
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_user_b_id, 'role', 'authenticated')::text, true);

  SELECT count(*) INTO v_cnt FROM public.students WHERE institution_id = v_inst_a_id;
  IF v_cnt <> 0 THEN RAISE EXCEPTION 'FAIL: Tenant B admin read Tenant A students'; END IF;
  SELECT count(*) INTO v_cnt FROM public.students WHERE institution_id = v_inst_b_id;
  IF v_cnt <> 1 THEN RAISE EXCEPTION 'FAIL: Tenant B admin could not read own student'; END IF;
  SELECT count(*) INTO v_cnt FROM public.operational_store_items WHERE institution_id = v_inst_a_id;
  IF v_cnt <> 0 THEN RAISE EXCEPTION 'FAIL: Tenant B admin read Tenant A store items'; END IF;
  SELECT count(*) INTO v_cnt FROM public.exam_evaluation_patterns WHERE institution_id = v_inst_a_id;
  IF v_cnt <> 0 THEN RAISE EXCEPTION 'FAIL: Tenant B admin read Tenant A evaluation patterns'; END IF;

  v_blocked := false;
  BEGIN
    INSERT INTO public.students (institution_id, registration_number, full_name) VALUES (v_inst_a_id, 'HACK001', 'CROSS TENANT');
  EXCEPTION WHEN insufficient_privilege THEN v_blocked := true; END;
  IF NOT v_blocked THEN RAISE EXCEPTION 'FAIL: Tenant B admin inserted student into Tenant A'; END IF;

  v_blocked := false;
  BEGIN
    INSERT INTO public.exam_evaluation_patterns (institution_id, code, name, rule_type) VALUES (v_inst_a_id, 'HACK_PAT', 'Cross Tenant', 'SUM_ALL');
  EXCEPTION WHEN insufficient_privilege THEN v_blocked := true; END;
  IF NOT v_blocked THEN RAISE EXCEPTION 'FAIL: Tenant B admin inserted evaluation pattern into Tenant A'; END IF;

  v_blocked := false;
  BEGIN
    PERFORM public.get_institution_academic_policy(v_inst_a_id);
  EXCEPTION WHEN OTHERS THEN v_blocked := true; END;
  IF NOT v_blocked THEN RAISE EXCEPTION 'FAIL: Tenant B admin read Tenant A academic policy'; END IF;

  IF has_table_privilege('authenticated', 'public.marks_audit_log', 'UPDATE')
     OR has_table_privilege('authenticated', 'public.marks_audit_log', 'DELETE') THEN
    RAISE EXCEPTION 'FAIL: authenticated still has UPDATE/DELETE on marks_audit_log';
  END IF;
  IF has_table_privilege('authenticated', 'public.operational_stock_movements', 'UPDATE')
     OR has_table_privilege('authenticated', 'public.operational_stock_movements', 'DELETE') THEN
    RAISE EXCEPTION 'FAIL: authenticated still has UPDATE/DELETE on operational_stock_movements';
  END IF;

  RESET ROLE;
  RAISE NOTICE 'PASS: All multi-tenant RLS, RPC, and immutability isolation checks passed.';
END $$;
ROLLBACK;
