-- Parameterized Institution Reconciliation Script
-- Set target code once per session:  SET app.institution_code = 'YOUR_INST_CODE';
-- Or leave unset to reconcile the first active institution in the database.

WITH target_inst AS (
  SELECT id, code, name
  FROM public.institutions
  WHERE deleted_at IS NULL
    AND (
      NULLIF(trim(COALESCE(current_setting('app.institution_code', true), '')), '') IS NULL
      OR upper(trim(code)) = upper(trim(current_setting('app.institution_code', true)))
    )
  ORDER BY created_at ASC
  LIMIT 1
)
SELECT t.code AS institution_code, 'academic_units' AS target_table, count(*) AS row_count FROM public.academic_units x, target_inst t WHERE x.institution_id = t.id AND x.deleted_at IS NULL GROUP BY t.code
UNION ALL
SELECT t.code, 'programs', count(*) FROM public.programs x, target_inst t WHERE x.institution_id = t.id AND x.deleted_at IS NULL GROUP BY t.code
UNION ALL
SELECT t.code, 'program_specializations', count(*) FROM public.program_specializations x, target_inst t WHERE x.institution_id = t.id GROUP BY t.code
UNION ALL
SELECT t.code, 'course_catalog', count(*) FROM public.course_catalog x, target_inst t WHERE x.institution_id = t.id AND x.deleted_at IS NULL GROUP BY t.code
UNION ALL
SELECT t.code, 'curricula', count(*) FROM public.curricula x, target_inst t WHERE x.institution_id = t.id AND x.deleted_at IS NULL GROUP BY t.code
UNION ALL
SELECT t.code, 'curriculum_courses', count(*) FROM public.curriculum_courses x, target_inst t WHERE x.institution_id = t.id GROUP BY t.code
UNION ALL
SELECT t.code, 'staff_profiles', count(*) FROM public.staff_profiles x, target_inst t WHERE x.institution_id = t.id AND x.deleted_at IS NULL GROUP BY t.code
UNION ALL
SELECT t.code, 'students', count(*) FROM public.students x, target_inst t WHERE x.institution_id = t.id AND x.deleted_at IS NULL GROUP BY t.code
UNION ALL
SELECT t.code, 'student_enrollments (current)', count(*) FROM public.student_enrollments x, target_inst t WHERE x.institution_id = t.id AND x.is_current = true GROUP BY t.code
UNION ALL
SELECT t.code, 'academic_batches', count(*) FROM public.academic_batches x, target_inst t WHERE x.institution_id = t.id AND x.deleted_at IS NULL GROUP BY t.code
UNION ALL
SELECT t.code, 'academic_sections', count(*) FROM public.academic_sections x, target_inst t WHERE x.institution_id = t.id GROUP BY t.code
UNION ALL
SELECT t.code, 'migration_mappings', count(*) FROM public.migration_mappings x, target_inst t WHERE x.institution_id = t.id GROUP BY t.code
UNION ALL
SELECT t.code, 'open_migration_errors', count(*) FROM public.migration_errors x, target_inst t WHERE x.institution_id = t.id AND x.resolution_status = 'OPEN' GROUP BY t.code;

WITH target_inst AS (
  SELECT id, code
  FROM public.institutions
  WHERE deleted_at IS NULL
    AND (
      NULLIF(trim(COALESCE(current_setting('app.institution_code', true), '')), '') IS NULL
      OR upper(trim(code)) = upper(trim(current_setting('app.institution_code', true)))
    )
  ORDER BY created_at ASC
  LIMIT 1
)
SELECT
  t.code AS institution_code,
  COALESCE(se.enrollment_status, 'MISSING_ENROLLMENT') AS status,
  count(*) AS student_count
FROM public.students s
JOIN target_inst t ON s.institution_id = t.id
LEFT JOIN public.student_enrollments se ON se.student_id = s.id AND se.is_current = true
WHERE s.deleted_at IS NULL
GROUP BY t.code, 2
ORDER BY 3 DESC;
