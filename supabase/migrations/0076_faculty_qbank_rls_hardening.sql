-- =============================================================================
-- Migration 0076: Phase C.2 — Harden Faculty Question Bank Contribution RLS
-- Ensures faculty can author, bulk-import, edit drafts, and revise REJECTED
-- questions for BOE scrutiny while blocking self-approval or cross-author edits.
-- 100% multi-tenant, zero institution hardcoding.
-- =============================================================================

BEGIN;

DROP POLICY IF EXISTS qp_question_bank_select ON public.qp_question_bank;
CREATE POLICY qp_question_bank_select ON public.qp_question_bank
  FOR SELECT TO authenticated
  USING (
    public.is_platform_staff()
    OR public.is_institution_admin(institution_id)
    OR public.is_lead_team(institution_id)
    OR public.has_institution_role(
      institution_id,
      ARRAY['BOS_CHAIR', 'BOS_MEMBER', 'BOE_CHAIR', 'BOE_MEMBER', 'DEPT_COORDINATOR', 'EXAM_CONTROLLER', 'EXAM_STAFF']
    )
    OR created_by = auth.uid()
  );

DROP POLICY IF EXISTS qp_question_bank_write ON public.qp_question_bank;
CREATE POLICY qp_question_bank_write ON public.qp_question_bank
  FOR ALL TO authenticated
  USING (
    public.is_platform_admin()
    OR public.is_institution_admin(institution_id)
    OR public.is_lead_team(institution_id)
    OR public.has_institution_role(
      institution_id,
      ARRAY['BOS_CHAIR', 'BOS_MEMBER', 'BOE_CHAIR', 'BOE_MEMBER', 'DEPT_COORDINATOR', 'EXAM_CONTROLLER']
    )
    OR (
      created_by = auth.uid()
      AND status IN ('DRAFT', 'SUBMITTED', 'REJECTED')
    )
  )
  WITH CHECK (
    public.is_platform_admin()
    OR public.is_institution_admin(institution_id)
    OR public.is_lead_team(institution_id)
    OR public.has_institution_role(
      institution_id,
      ARRAY['BOS_CHAIR', 'BOS_MEMBER', 'BOE_CHAIR', 'BOE_MEMBER', 'DEPT_COORDINATOR', 'EXAM_CONTROLLER']
    )
    OR (
      created_by = auth.uid()
      AND status IN ('DRAFT', 'SUBMITTED')
      AND source_type IN ('FACULTY_SUBMISSION', 'LEGACY_IMPORT')
      AND boe_approved_by IS NULL
      AND boe_approved_at IS NULL
      AND (
        public.has_institution_role(institution_id, ARRAY['FACULTY'])
        OR EXISTS (
          SELECT 1
          FROM public.staff_profiles sp
          WHERE sp.institution_id = qp_question_bank.institution_id
            AND sp.user_id = auth.uid()
            AND sp.deleted_at IS NULL
        )
      )
    )
  );

COMMIT;
