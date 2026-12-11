-- =============================================================================
-- Migration 0069: Global Multi-Tenant SQL Constraint Hardening
-- Relaxes hardcoded UG/PG/DIPLOMA, Indian-only gateway, and SBI-only receipt
-- CHECK constraints across core academic, exam, remuneration & finance tables.
-- =============================================================================

BEGIN;

-- Helper: safely drop CHECK constraints on a table whose definition matches a keyword
CREATE OR REPLACE FUNCTION pg_temp.drop_matching_checks(p_table regclass, p_keyword text)
RETURNS void
LANGUAGE plpgsql
AS $$
DECLARE
  v_rec record;
BEGIN
  FOR v_rec IN
    SELECT conname
    FROM pg_constraint
    WHERE conrelid = p_table
      AND contype = 'c'
      AND pg_get_constraintdef(oid) ILIKE '%' || p_keyword || '%'
  LOOP
    EXECUTE format('ALTER TABLE %s DROP CONSTRAINT %I', p_table, v_rec.conname);
  END LOOP;
END;
$$;

-- 1. programs.program_level (allow PUC, HIGH_SCHOOL, PRIMARY, FOUNDATION, etc.)
DO $$
BEGIN
  IF to_regclass('public.programs') IS NOT NULL THEN
    PERFORM pg_temp.drop_matching_checks('public.programs'::regclass, 'program_level');
    ALTER TABLE public.programs
      ADD CONSTRAINT programs_program_level_check
      CHECK (length(trim(program_level)) >= 2);
  END IF;
END;
$$;

-- 2. exam_fee_rules.program_level
DO $$
BEGIN
  IF to_regclass('public.exam_fee_rules') IS NOT NULL THEN
    PERFORM pg_temp.drop_matching_checks('public.exam_fee_rules'::regclass, 'program_level');
    ALTER TABLE public.exam_fee_rules
      ADD CONSTRAINT exam_fee_rules_program_level_check
      CHECK (program_level IS NULL OR length(trim(program_level)) >= 2);
  END IF;
END;
$$;

-- 3. course_registration_windows.program_level
DO $$
BEGIN
  IF to_regclass('public.course_registration_windows') IS NOT NULL THEN
    PERFORM pg_temp.drop_matching_checks('public.course_registration_windows'::regclass, 'program_level');
    ALTER TABLE public.course_registration_windows
      ADD CONSTRAINT course_registration_windows_program_level_check
      CHECK (length(trim(program_level)) >= 2);
  END IF;
END;
$$;

-- 4. promotion_rules (program_level + widen to_sem from 2..9 to 2..16)
DO $$
BEGIN
  IF to_regclass('public.promotion_rules') IS NOT NULL THEN
    PERFORM pg_temp.drop_matching_checks('public.promotion_rules'::regclass, 'program_level');
    PERFORM pg_temp.drop_matching_checks('public.promotion_rules'::regclass, 'to_sem');
    ALTER TABLE public.promotion_rules
      ADD CONSTRAINT promotion_rules_program_level_check
      CHECK (length(trim(program_level)) >= 2);
    ALTER TABLE public.promotion_rules
      ADD CONSTRAINT promotion_rules_to_sem_check
      CHECK (to_sem >= 2 AND to_sem <= 16);
  END IF;
END;
$$;

-- 5. exam_remuneration_rates (relax program_level & cycle_type)
DO $$
BEGIN
  IF to_regclass('public.exam_remuneration_rates') IS NOT NULL THEN
    PERFORM pg_temp.drop_matching_checks('public.exam_remuneration_rates'::regclass, 'program_level');
    PERFORM pg_temp.drop_matching_checks('public.exam_remuneration_rates'::regclass, 'cycle_type');
    ALTER TABLE public.exam_remuneration_rates
      ADD CONSTRAINT exam_remuneration_rates_program_level_check
      CHECK (length(trim(program_level)) >= 2);
    ALTER TABLE public.exam_remuneration_rates
      ADD CONSTRAINT exam_remuneration_rates_cycle_type_check
      CHECK (length(trim(cycle_type)) >= 2);
  END IF;
END;
$$;

-- 6. cadre_norms.program_years (widen 1..6 to 1..10)
DO $$
BEGIN
  IF to_regclass('public.cadre_norms') IS NOT NULL THEN
    PERFORM pg_temp.drop_matching_checks('public.cadre_norms'::regclass, 'program_years');
    ALTER TABLE public.cadre_norms
      ADD CONSTRAINT cadre_norms_program_years_check
      CHECK (program_years >= 1 AND program_years <= 10);
  END IF;
END;
$$;

-- 7. institution_payment_configs.gateway_provider (allow any gateway adapter)
DO $$
BEGIN
  IF to_regclass('public.institution_payment_configs') IS NOT NULL THEN
    PERFORM pg_temp.drop_matching_checks('public.institution_payment_configs'::regclass, 'gateway_provider');
    ALTER TABLE public.institution_payment_configs
      ADD CONSTRAINT institution_payment_configs_gateway_provider_check
      CHECK (length(trim(gateway_provider)) >= 2);
  END IF;
END;
$$;

-- 8. fee_receipts (bank-neutral payment modes + flexible reference check)
DO $$
BEGIN
  IF to_regclass('public.fee_receipts') IS NOT NULL THEN
    PERFORM pg_temp.drop_matching_checks('public.fee_receipts'::regclass, 'payment_mode');
    PERFORM pg_temp.drop_matching_checks('public.fee_receipts'::regclass, 'utr_number');
    ALTER TABLE public.fee_receipts
      ADD CONSTRAINT fee_receipts_payment_mode_check
      CHECK (length(trim(payment_mode)) >= 2);
    ALTER TABLE public.fee_receipts
      ADD CONSTRAINT chk_fee_receipts_utr_format
      CHECK (length(trim(utr_number)) >= 3);
  END IF;
END;
$$;

COMMIT;
