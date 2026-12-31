-- =============================================================================
-- Migration 0087: Auto-Unlock WITHHELD Arrear Courses on COE Approval
-- =============================================================================

BEGIN;

CREATE OR REPLACE FUNCTION public.trg_unlock_courses_on_coe_approval()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
BEGIN
  IF NEW.status = 'APPROVED' AND (OLD.status IS DISTINCT FROM 'APPROVED') THEN
    UPDATE public.exam_registration_courses
    SET
      eligibility_status = CASE WHEN is_online_exempt THEN 'EXEMPT' ELSE 'ELIGIBLE' END,
      updated_by = COALESCE(NEW.updated_by, auth.uid(), updated_by),
      updated_at = timezone('utc'::text, now())
    WHERE registration_id = NEW.id
      AND institution_id = NEW.institution_id
      AND eligibility_status = 'WITHHELD';

    UPDATE public.hall_tickets ht
    SET
      eligible_course_count = (
        SELECT count(*)::integer
        FROM public.exam_registration_courses erc
        WHERE erc.registration_id = NEW.id
          AND erc.is_online_exempt = false
          AND erc.eligibility_status = 'ELIGIBLE'
      ),
      updated_by = COALESCE(NEW.updated_by, auth.uid(), ht.updated_by),
      updated_at = timezone('utc'::text, now())
    WHERE ht.registration_id = NEW.id
      AND ht.institution_id = NEW.institution_id;
  END IF;

  RETURN NEW;
END;
$function$;

DROP TRIGGER IF EXISTS trg_exam_registrations_unlock_on_approve ON public.exam_registrations;
CREATE TRIGGER trg_exam_registrations_unlock_on_approve
  AFTER UPDATE OF status ON public.exam_registrations
  FOR EACH ROW
  WHEN (NEW.status = 'APPROVED' AND OLD.status IS DISTINCT FROM 'APPROVED')
  EXECUTE FUNCTION public.trg_unlock_courses_on_coe_approval();

COMMIT;
