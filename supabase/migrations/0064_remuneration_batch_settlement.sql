-- =============================================================================
-- Migration 0064: Batch Remuneration Approvals & NEFT Settlement
-- Supports multi-bill COE Verify, Finance Approve, and Batch NEFT Mark Paid
-- with a shared Batch UTR Reference, Settlement Date, and Settlement Batch Code.
-- =============================================================================

BEGIN;

ALTER TABLE public.exam_remuneration_bills
  ADD COLUMN IF NOT EXISTS settlement_batch_code text;

CREATE INDEX IF NOT EXISTS idx_remun_bills_settlement_batch
  ON public.exam_remuneration_bills (institution_id, settlement_batch_code)
  WHERE settlement_batch_code IS NOT NULL;

CREATE OR REPLACE FUNCTION public.batch_update_remuneration_bills_atomic(
  p_institution_id uuid,
  p_bill_ids uuid[],
  p_action text,
  p_payment_mode text DEFAULT 'NEFT',
  p_payment_reference text DEFAULT NULL,
  p_settlement_date date DEFAULT NULL,
  p_remarks text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_action text := upper(trim(COALESCE(p_action, '')));
  v_updated integer := 0;
  v_skipped integer := 0;
  v_total_amt numeric(14,2) := 0;
  v_missing_bank integer := 0;
  v_batch_code text := NULL;
  v_paid_ts timestamp with time zone;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Authentication required.';
  END IF;

  IF p_bill_ids IS NULL OR COALESCE(array_length(p_bill_ids, 1), 0) = 0 THEN
    RAISE EXCEPTION 'Select at least one remuneration bill.';
  END IF;

  IF v_action = 'VERIFY' THEN
    IF NOT (
      public.is_platform_admin() OR public.is_institution_admin(p_institution_id)
      OR public.has_institution_role(p_institution_id, ARRAY['EXAM_CONTROLLER','PRINCIPAL_DIRECTOR','VICE_PRINCIPAL'])
    ) THEN
      RAISE EXCEPTION 'Unauthorized: COE or Principal privileges required to batch-verify bills.';
    END IF;

    WITH updated AS (
      UPDATE public.exam_remuneration_bills
      SET
        status = 'COE_VERIFIED',
        verified_by = auth.uid(),
        verified_at = timezone('utc'::text, now()),
        remarks = COALESCE(NULLIF(trim(COALESCE(p_remarks, '')), ''), remarks),
        updated_by = auth.uid(),
        updated_at = timezone('utc'::text, now())
      WHERE institution_id = p_institution_id
        AND id = ANY(p_bill_ids)
        AND status = 'DRAFT'
      RETURNING net_payable
    )
    SELECT COUNT(*), COALESCE(SUM(net_payable), 0)
    INTO v_updated, v_total_amt
    FROM updated;

  ELSIF v_action = 'APPROVE' THEN
    IF NOT (
      public.is_platform_admin() OR public.is_institution_admin(p_institution_id)
      OR public.has_institution_role(p_institution_id, ARRAY['PRINCIPAL_DIRECTOR','VICE_PRINCIPAL','FINANCE_CONTROLLER'])
    ) THEN
      RAISE EXCEPTION 'Unauthorized: Finance Controller or Principal privileges required to batch-approve payout.';
    END IF;

    WITH updated AS (
      UPDATE public.exam_remuneration_bills
      SET
        status = 'FINANCE_APPROVED',
        approved_by = auth.uid(),
        approved_at = timezone('utc'::text, now()),
        remarks = COALESCE(NULLIF(trim(COALESCE(p_remarks, '')), ''), remarks),
        updated_by = auth.uid(),
        updated_at = timezone('utc'::text, now())
      WHERE institution_id = p_institution_id
        AND id = ANY(p_bill_ids)
        AND status IN ('DRAFT', 'COE_VERIFIED')
      RETURNING net_payable, bank_account_no, bank_ifsc
    )
    SELECT
      COUNT(*),
      COALESCE(SUM(net_payable), 0),
      COUNT(*) FILTER (WHERE NULLIF(trim(COALESCE(bank_account_no, '')), '') IS NULL OR NULLIF(trim(COALESCE(bank_ifsc, '')), '') IS NULL)
    INTO v_updated, v_total_amt, v_missing_bank
    FROM updated;

  ELSIF v_action = 'MARK_PAID' THEN
    IF NOT (
      public.is_platform_admin() OR public.is_institution_admin(p_institution_id)
      OR public.has_institution_role(p_institution_id, ARRAY['FINANCE_CONTROLLER','FINANCE_CLERK'])
    ) THEN
      RAISE EXCEPTION 'Unauthorized: Finance / Accounts privileges required to batch-settle bills.';
    END IF;

    IF NULLIF(trim(COALESCE(p_payment_reference, '')), '') IS NULL THEN
      RAISE EXCEPTION 'Batch UTR / Bank Advice Reference is required to mark bills settled.';
    END IF;

    v_batch_code := 'NEFT-' || to_char(timezone('Asia/Kolkata', now()), 'YYYYMMDD-HH24MI');
    v_paid_ts := CASE
      WHEN p_settlement_date IS NOT NULL THEN (p_settlement_date::timestamp AT TIME ZONE 'Asia/Kolkata')
      ELSE timezone('utc'::text, now())
    END;

    WITH updated AS (
      UPDATE public.exam_remuneration_bills
      SET
        status = 'PAID',
        payment_mode = COALESCE(NULLIF(trim(COALESCE(p_payment_mode, '')), ''), 'NEFT'),
        payment_reference = trim(p_payment_reference),
        settlement_batch_code = v_batch_code,
        paid_by = auth.uid(),
        paid_at = v_paid_ts,
        remarks = COALESCE(NULLIF(trim(COALESCE(p_remarks, '')), ''), remarks),
        updated_by = auth.uid(),
        updated_at = timezone('utc'::text, now())
      WHERE institution_id = p_institution_id
        AND id = ANY(p_bill_ids)
        AND status = 'FINANCE_APPROVED'
      RETURNING net_payable
    )
    SELECT COUNT(*), COALESCE(SUM(net_payable), 0)
    INTO v_updated, v_total_amt
    FROM updated;

  ELSE
    RAISE EXCEPTION 'Unsupported batch action: %. Use VERIFY, APPROVE, or MARK_PAID.', v_action;
  END IF;

  v_skipped := GREATEST(0, array_length(p_bill_ids, 1) - v_updated);

  RETURN jsonb_build_object(
    'action', v_action,
    'updated_count', v_updated,
    'skipped_count', v_skipped,
    'total_amount', round(v_total_amt, 2),
    'batch_code', v_batch_code,
    'missing_bank_count', v_missing_bank
  );
END;
$$;

GRANT EXECUTE ON FUNCTION public.batch_update_remuneration_bills_atomic(uuid, uuid[], text, text, text, date, text) TO authenticated;

COMMIT;
