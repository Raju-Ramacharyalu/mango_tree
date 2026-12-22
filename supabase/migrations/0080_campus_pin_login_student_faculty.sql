-- =============================================================================
-- Migration 0080: Student USN + PIN & Faculty ID + PIN Mobile Login
-- 100% multi-tenant, zero institution hardcoding, idempotent.
-- =============================================================================

BEGIN;

-- 1. Backfill missing 4-digit PINs for active students (preserves existing PINs)
UPDATE public.students
SET
  photo_pin = lpad((1000 + floor(random() * 9000))::integer::text, 4, '0'),
  updated_at = timezone('utc'::text, now())
WHERE deleted_at IS NULL
  AND (photo_pin IS NULL OR trim(photo_pin) = '');

-- 2. Backfill missing 4-digit PINs for active staff (preserves existing PINs)
UPDATE public.staff_profiles
SET
  staff_pin = lpad((1000 + floor(random() * 9000))::integer::text, 4, '0'),
  updated_at = timezone('utc'::text, now())
WHERE deleted_at IS NULL
  AND (staff_pin IS NULL OR trim(staff_pin) = '');

-- 3. RPC: Campus PIN Login for Student (USN + PIN) & Faculty (Employee Code + PIN)
CREATE OR REPLACE FUNCTION public.campus_pin_login(
  p_portal_type text,
  p_identifier text,
  p_pin text,
  p_institution_code text DEFAULT NULL::text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'auth', 'extensions'
AS $function$
DECLARE
  v_mode text := upper(trim(COALESCE(p_portal_type, '')));
  v_id text := upper(trim(COALESCE(p_identifier, '')));
  v_pin text := trim(COALESCE(p_pin, ''));
  v_inst_code text := NULLIF(upper(trim(COALESCE(p_institution_code, ''))), '');

  v_rec_id uuid;
  v_inst_id uuid;
  v_user_id uuid;
  v_full_name text;
  v_stored_pin text;
  v_match_count integer := 0;

  v_target_key text;
  v_recent_fails integer := 0;
  v_role_code text;
  v_role_id uuid;
  v_membership_id uuid;
  v_has_privileged_role boolean := false;
  v_existing_email text;
  v_login_email text;
  v_secret text;
  v_slug text;
BEGIN
  IF v_mode NOT IN ('STUDENT', 'FACULTY') THEN
    RETURN jsonb_build_object('ok', false, 'error', 'Invalid login portal type.');
  END IF;

  IF v_id = '' OR v_pin = '' THEN
    RETURN jsonb_build_object('ok', false, 'error', 'Please enter both your ID and 4-digit PIN.');
  END IF;

  IF v_pin !~ '^\d{4,8}$' THEN
    RETURN jsonb_build_object('ok', false, 'error', 'PIN must be numeric (4 digits).');
  END IF;

  v_target_key := v_mode || ':' || v_id;

  IF v_mode = 'STUDENT' THEN
    SELECT count(*)
    INTO v_match_count
    FROM public.students s
    JOIN public.institutions i ON i.id = s.institution_id AND i.deleted_at IS NULL
    WHERE s.deleted_at IS NULL
      AND (
        upper(trim(s.registration_number)) = v_id
        OR upper(trim(COALESCE(s.admission_number, ''))) = v_id
      )
      AND (v_inst_code IS NULL OR upper(trim(i.code)) = v_inst_code);

    IF v_match_count = 0 THEN
      RETURN jsonb_build_object('ok', false, 'error', 'USN not found. Please check your USN or contact Front Office.');
    END IF;

    SELECT s.id, s.institution_id, s.user_id, s.full_name, trim(COALESCE(s.photo_pin, ''))
    INTO v_rec_id, v_inst_id, v_user_id, v_full_name, v_stored_pin
    FROM public.students s
    JOIN public.institutions i ON i.id = s.institution_id AND i.deleted_at IS NULL
    WHERE s.deleted_at IS NULL
      AND (
        upper(trim(s.registration_number)) = v_id
        OR upper(trim(COALESCE(s.admission_number, ''))) = v_id
      )
      AND (v_inst_code IS NULL OR upper(trim(i.code)) = v_inst_code)
    ORDER BY (trim(COALESCE(s.photo_pin, '')) = v_pin) DESC, s.is_active DESC, s.created_at DESC
    LIMIT 1;

    v_role_code := 'STUDENT';
  ELSE
    SELECT count(*)
    INTO v_match_count
    FROM public.staff_profiles sp
    JOIN public.institutions i ON i.id = sp.institution_id AND i.deleted_at IS NULL
    WHERE sp.deleted_at IS NULL
      AND upper(trim(COALESCE(sp.employee_code, ''))) = v_id
      AND (v_inst_code IS NULL OR upper(trim(i.code)) = v_inst_code);

    IF v_match_count = 0 THEN
      RETURN jsonb_build_object('ok', false, 'error', 'Faculty ID not found. Please check your Employee Code or contact HR/COE.');
    END IF;

    SELECT sp.id, sp.institution_id, sp.user_id, sp.full_name, trim(COALESCE(sp.staff_pin, ''))
    INTO v_rec_id, v_inst_id, v_user_id, v_full_name, v_stored_pin
    FROM public.staff_profiles sp
    JOIN public.institutions i ON i.id = sp.institution_id AND i.deleted_at IS NULL
    WHERE sp.deleted_at IS NULL
      AND upper(trim(COALESCE(sp.employee_code, ''))) = v_id
      AND (v_inst_code IS NULL OR upper(trim(i.code)) = v_inst_code)
    ORDER BY (trim(COALESCE(sp.staff_pin, '')) = v_pin) DESC, sp.is_active DESC, sp.created_at DESC
    LIMIT 1;

    v_role_code := 'FACULTY';
  END IF;

  SELECT count(*)
  INTO v_recent_fails
  FROM public.security_pin_audit
  WHERE institution_id = v_inst_id
    AND event_type = 'CAMPUS_PIN_LOGIN'
    AND target_key = v_target_key
    AND succeeded = false
    AND created_at >= now() - interval '15 minutes';

  IF v_recent_fails >= 5 THEN
    RETURN jsonb_build_object(
      'ok', false,
      'error', 'Too many failed PIN attempts. Please wait 15 minutes or contact Front Office / COE.'
    );
  END IF;

  IF v_stored_pin = '' THEN
    INSERT INTO public.security_pin_audit (institution_id, actor_user_id, event_type, target_key, succeeded, details)
    VALUES (v_inst_id, NULL, 'CAMPUS_PIN_LOGIN', v_target_key, false, 'PIN not assigned');
    RETURN jsonb_build_object(
      'ok', false,
      'error', 'Your 4-digit PIN has not been issued yet. Please contact Front Office / COE.'
    );
  END IF;

  IF v_stored_pin <> v_pin THEN
    INSERT INTO public.security_pin_audit (institution_id, actor_user_id, event_type, target_key, succeeded, details)
    VALUES (v_inst_id, NULL, 'CAMPUS_PIN_LOGIN', v_target_key, false, 'Invalid PIN');
    RETURN jsonb_build_object(
      'ok', false,
      'error', format('Invalid %s or PIN. (%s attempt(s) remaining before 15-min lock)', CASE WHEN v_mode = 'STUDENT' THEN 'USN' ELSE 'Faculty ID' END, GREATEST(0, 4 - v_recent_fails))
    );
  END IF;

  IF v_user_id IS NOT NULL THEN
    SELECT EXISTS (
      SELECT 1 FROM public.user_platform_roles upr
      WHERE upr.user_id = v_user_id AND upr.is_active = true
    ) OR EXISTS (
      SELECT 1
      FROM public.institution_memberships im
      JOIN public.membership_roles mr ON mr.membership_id = im.id
      JOIN public.institution_roles ir ON ir.id = mr.institution_role_id
      WHERE im.user_id = v_user_id
        AND im.status = 'ACTIVE'
        AND ir.is_active = true
        AND upper(trim(ir.code)) NOT IN ('STUDENT', 'FACULTY', 'EVALUATOR')
    )
    INTO v_has_privileged_role;

    IF v_has_privileged_role THEN
      RETURN jsonb_build_object(
        'ok', false,
        'error', 'This account has HOD / Admin / Office privileges. Please sign in via the Admin / Office tab using Email & Password.'
      );
    END IF;

    SELECT lower(email) INTO v_existing_email FROM auth.users WHERE id = v_user_id;
  END IF;

  v_slug := lower(regexp_replace(v_id, '[^a-zA-Z0-9]+', '', 'g'));
  v_login_email := COALESCE(
    NULLIF(v_existing_email, ''),
    format('%s.%s.%s@campus.local', CASE WHEN v_mode = 'STUDENT' THEN 'stu' ELSE 'fac' END, v_slug, left(replace(v_inst_id::text, '-', ''), 8))
  );

  v_secret := encode(extensions.gen_random_bytes(24), 'hex');

  IF v_user_id IS NULL THEN
    SELECT id INTO v_user_id FROM auth.users WHERE lower(email) = v_login_email LIMIT 1;
  END IF;

  IF v_user_id IS NULL THEN
    v_user_id := gen_random_uuid();

    INSERT INTO auth.users (
      instance_id,
      id,
      aud,
      role,
      email,
      encrypted_password,
      email_confirmed_at,
      confirmation_token,
      recovery_token,
      email_change_token_new,
      email_change,
      raw_app_meta_data,
      raw_user_meta_data,
      created_at,
      updated_at,
      is_sso_user,
      is_anonymous
    )
    VALUES (
      '00000000-0000-0000-0000-000000000000'::uuid,
      v_user_id,
      'authenticated',
      'authenticated',
      v_login_email,
      extensions.crypt(v_secret, extensions.gen_salt('bf')),
      now(),
      '',
      '',
      '',
      '',
      jsonb_build_object('provider', 'email', 'providers', ARRAY['email']),
      jsonb_build_object('full_name', COALESCE(NULLIF(trim(v_full_name), ''), v_id), 'portal_type', v_mode, 'login_code', v_id),
      now(),
      now(),
      false,
      false
    );

    INSERT INTO auth.identities (
      id,
      provider_id,
      user_id,
      identity_data,
      provider,
      last_sign_in_at,
      created_at,
      updated_at
    )
    VALUES (
      gen_random_uuid(),
      v_user_id::text,
      v_user_id,
      jsonb_build_object('sub', v_user_id::text, 'email', v_login_email, 'email_verified', true, 'phone_verified', false),
      'email',
      now(),
      now(),
      now()
    )
    ON CONFLICT DO NOTHING;
  ELSE
    UPDATE auth.users
    SET
      encrypted_password = extensions.crypt(v_secret, extensions.gen_salt('bf')),
      email_confirmed_at = COALESCE(email_confirmed_at, now()),
      confirmation_token = COALESCE(confirmation_token, ''),
      recovery_token = COALESCE(recovery_token, ''),
      email_change_token_new = COALESCE(email_change_token_new, ''),
      email_change = COALESCE(email_change, ''),
      updated_at = now()
    WHERE id = v_user_id;
  END IF;

  IF v_mode = 'STUDENT' THEN
    UPDATE public.students
    SET user_id = v_user_id, updated_at = timezone('utc'::text, now())
    WHERE id = v_rec_id AND (user_id IS NULL OR user_id <> v_user_id);
  ELSE
    UPDATE public.staff_profiles
    SET user_id = v_user_id, updated_at = timezone('utc'::text, now())
    WHERE id = v_rec_id AND (user_id IS NULL OR user_id <> v_user_id);
  END IF;

  INSERT INTO public.user_profiles (id, email, full_name, is_active)
  VALUES (v_user_id, v_login_email, COALESCE(NULLIF(trim(v_full_name), ''), v_id), true)
  ON CONFLICT (id) DO UPDATE
    SET full_name = COALESCE(NULLIF(trim(EXCLUDED.full_name), ''), public.user_profiles.full_name),
        is_active = true,
        last_login_at = now(),
        updated_at = now();

  INSERT INTO public.user_preferences (user_id, default_institution_id, preferred_context, updated_at)
  VALUES (v_user_id, v_inst_id, 'INSTITUTION', now())
  ON CONFLICT (user_id) DO UPDATE
    SET default_institution_id = COALESCE(public.user_preferences.default_institution_id, EXCLUDED.default_institution_id),
        preferred_context = 'INSTITUTION',
        updated_at = now();

  SELECT id INTO v_membership_id
  FROM public.institution_memberships
  WHERE institution_id = v_inst_id AND user_id = v_user_id
  LIMIT 1;

  IF v_membership_id IS NULL THEN
    INSERT INTO public.institution_memberships (institution_id, user_id, status, is_default, joined_at)
    VALUES (v_inst_id, v_user_id, 'ACTIVE', true, now())
    RETURNING id INTO v_membership_id;
  ELSE
    UPDATE public.institution_memberships
    SET status = 'ACTIVE', updated_at = now()
    WHERE id = v_membership_id AND status <> 'ACTIVE';
  END IF;

  SELECT id INTO v_role_id
  FROM public.institution_roles
  WHERE institution_id = v_inst_id
    AND upper(trim(code)) = v_role_code
    AND is_active = true
  LIMIT 1;

  IF v_role_id IS NULL THEN
    INSERT INTO public.institution_roles (institution_id, code, name, is_system, is_active, role_tier, scope_level)
    VALUES (
      v_inst_id,
      v_role_code,
      CASE WHEN v_role_code = 'STUDENT' THEN 'Student' ELSE 'Faculty' END,
      true,
      true,
      'OPERATIONAL',
      'SELF'
    )
    RETURNING id INTO v_role_id;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM public.membership_roles
    WHERE membership_id = v_membership_id AND institution_role_id = v_role_id
  ) THEN
    INSERT INTO public.membership_roles (membership_id, institution_role_id)
    VALUES (v_membership_id, v_role_id);
  END IF;

  INSERT INTO public.security_pin_audit (institution_id, actor_user_id, event_type, target_key, succeeded, details)
  VALUES (v_inst_id, v_user_id, 'CAMPUS_PIN_LOGIN', v_target_key, true, 'Authenticated via Campus PIN');

  RETURN jsonb_build_object(
    'ok', true,
    'email', v_login_email,
    'secret', v_secret,
    'portal_type', v_mode,
    'full_name', v_full_name
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.campus_pin_login(text, text, text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.campus_pin_login(text, text, text, text) TO anon, authenticated;

COMMIT;
