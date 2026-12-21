-- =============================================================================
-- Migration 0078: Fix CIE-Only / 0-Credit PP Grading (>= 40% = PASS/PP) &
-- Backfill Missing Grade Points on Legacy Passed Course Results
-- 100% multi-tenant, zero institution hardcoding, idempotent.
-- =============================================================================

BEGIN;

-- 1. Promote CIE-only / 0-credit courses where student scored >= 40% in CIE with no SEE
--    from FAIL/PENDING ('F'/'NP') to PASS ('PP').
WITH target_pp AS (
  SELECT
    ecr.id,
    ecr.institution_id,
    ecr.exam_cycle_id,
    ecr.student_id,
    ecr.cie_marks,
    GREATEST(
      CASE
        WHEN COALESCE(ecr.see_max_marks, 0) = 0 AND COALESCE(ecr.cie_max_marks, 0) > 0
          THEN ecr.cie_max_marks
        ELSE GREATEST(COALESCE(ecr.max_total_marks, 100), COALESCE(ecr.cie_max_marks, 0), 100)
      END,
      1
    ) AS eff_max
  FROM public.exam_course_results ecr
  WHERE ecr.see_marks IS NULL
    AND ecr.cie_marks IS NOT NULL
    AND (COALESCE(ecr.credits, 0) = 0 OR COALESCE(ecr.see_max_marks, 0) = 0)
    AND ecr.result_status NOT IN ('ABSENT', 'MALPRACTICE', 'WITHHELD', 'EXEMPT')
    AND COALESCE(upper(trim(ecr.grade_code)), '') NOT IN ('AB', 'MP', 'WH', 'NE', 'W', 'X')
)
UPDATE public.exam_course_results ecr
SET
  total_marks = tp.cie_marks,
  percentage = LEAST(100, round((tp.cie_marks / tp.eff_max) * 100.0, 2)),
  grade_code = CASE WHEN COALESCE(ecr.credits, 0) = 0 THEN 'PP' ELSE ecr.grade_code END,
  grade_point = CASE WHEN COALESCE(ecr.credits, 0) = 0 THEN 0 ELSE ecr.grade_point END,
  result_status = 'PASS',
  updated_at = timezone('utc'::text, now())
FROM target_pp tp
WHERE ecr.id = tp.id
  AND (tp.cie_marks / tp.eff_max) * 100.0 >= 40.0
  AND (
    ecr.result_status <> 'PASS'
    OR (COALESCE(ecr.credits, 0) = 0 AND COALESCE(upper(trim(ecr.grade_code)), '') <> 'PP')
  );

-- 2. Backfill missing grade_point on passed credit-bearing rows (fixes legacy
--    imported rows where grade_code was stored as P/B/B+/A/O with grade_point = 0)
UPDATE public.exam_course_results
SET
  grade_point = CASE upper(trim(grade_code))
    WHEN 'O'  THEN 10
    WHEN 'S'  THEN 10
    WHEN 'A+' THEN 9
    WHEN 'A'  THEN 8
    WHEN 'B+' THEN 7
    WHEN 'B'  THEN 6
    WHEN 'C'  THEN 5
    WHEN 'D'  THEN 4
    WHEN 'P'  THEN 4
    WHEN 'E'  THEN 4
    ELSE grade_point
  END,
  updated_at = timezone('utc'::text, now())
WHERE result_status = 'PASS'
  AND COALESCE(credits, 0) > 0
  AND COALESCE(grade_point, 0) = 0
  AND upper(trim(COALESCE(grade_code, ''))) IN ('O', 'S', 'A+', 'A', 'B+', 'B', 'C', 'D', 'P', 'E');

-- 3. Re-sync exam_semester_results aggregates for any student-cycle affected above
WITH recomputed AS (
  SELECT
    ecr.institution_id,
    ecr.exam_cycle_id,
    ecr.student_id,
    count(*)::integer AS total_courses,
    count(*) FILTER (WHERE ecr.result_status IN ('PASS', 'EXEMPT'))::integer AS passed_courses,
    count(*) FILTER (WHERE ecr.result_status IN ('FAIL', 'ABSENT', 'MALPRACTICE'))::integer AS failed_courses,
    count(*) FILTER (WHERE ecr.result_status = 'WITHHELD')::integer AS withheld_courses,
    count(*) FILTER (WHERE ecr.result_status = 'PENDING')::integer AS pending_courses,
    COALESCE(sum(ecr.credits) FILTER (
      WHERE NOT ecr.is_online_exempt
        AND COALESCE(ecr.credits, 0) > 0
        AND upper(trim(COALESCE(ecr.grade_code, ''))) NOT IN ('PP', 'NP', 'EX')
    ), 0) AS credits_registered,
    COALESCE(sum(ecr.credits) FILTER (
      WHERE ecr.result_status IN ('PASS', 'EXEMPT')
        AND NOT ecr.is_online_exempt
        AND COALESCE(ecr.credits, 0) > 0
        AND upper(trim(COALESCE(ecr.grade_code, ''))) NOT IN ('PP', 'NP', 'EX')
    ), 0) AS credits_earned,
    COALESCE(sum(ecr.credits * COALESCE(ecr.grade_point, 0)) FILTER (
      WHERE ecr.result_status = 'PASS'
        AND NOT ecr.is_online_exempt
        AND COALESCE(ecr.credits, 0) > 0
        AND upper(trim(COALESCE(ecr.grade_code, ''))) NOT IN ('PP', 'NP', 'EX')
    ), 0) AS total_grade_points
  FROM public.exam_course_results ecr
  GROUP BY ecr.institution_id, ecr.exam_cycle_id, ecr.student_id
)
UPDATE public.exam_semester_results esr
SET
  total_courses = r.total_courses,
  passed_courses = r.passed_courses,
  failed_courses = r.failed_courses,
  credits_registered = round(r.credits_registered::numeric, 2),
  credits_earned = round(r.credits_earned::numeric, 2),
  total_grade_points = round(r.total_grade_points::numeric, 2),
  sgpa = CASE
    WHEN r.credits_registered > 0 THEN round((r.total_grade_points / r.credits_registered)::numeric, 2)
    ELSE 0
  END,
  overall_status = CASE
    WHEN r.withheld_courses > 0 THEN 'WITHHELD'
    WHEN r.pending_courses > 0 THEN 'PENDING'
    WHEN r.failed_courses > 0 THEN 'FAIL'
    ELSE 'PASS'
  END,
  updated_at = timezone('utc'::text, now())
FROM recomputed r
WHERE esr.institution_id = r.institution_id
  AND esr.exam_cycle_id = r.exam_cycle_id
  AND esr.student_id = r.student_id
  AND (
    esr.passed_courses <> r.passed_courses
    OR esr.failed_courses <> r.failed_courses
    OR COALESCE(esr.total_grade_points, 0) <> round(r.total_grade_points::numeric, 2)
  );

COMMIT;
