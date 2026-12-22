-- =============================================================================
-- Migration 0081: Allow NULL actor_user_id in security_pin_audit
-- Required so unauthenticated (anon) failed Student/Faculty PIN login attempts
-- can be audited and rate-limited (5 attempts / 15-min lockout).
-- =============================================================================

BEGIN;

ALTER TABLE public.security_pin_audit
  ALTER COLUMN actor_user_id DROP NOT NULL;

COMMIT;
