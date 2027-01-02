-- ============================================================================
-- Migration 0089: Faculty / Staff 360° Directory & Longitudinal Dossier RPCs
-- Covers Teaching Faculty + Non-Teaching / Office Staff across:
--   - HR Profile, Academic Unit, Portal Account & PIN Status
--   - Section Allocations, Attendance Sessions/Hours, Lesson Plan %, CIE Status
--   - Exam Duties (IA QP, BOE/SEE Nominations without secret tokens, Invigilation,
--     FIFO Evaluation, Question Bank Contributions)
--   - Remuneration Bills & Settlements (role-gated for privacy)
--   - Student Mentoring Uplift Plans & Planned Leave History
-- ============================================================================

CREATE OR REPLACE FUNCTION public.get_faculty_staff_directory(
  p_institution_id uuid
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_rows jsonb := '[]'::jsonb;
BEGIN
  IF auth.uid() IS NULL OR NOT (
    public.is_platform_staff() OR public.is_institution_member(p_institution_id)
  ) THEN
    RAISE EXCEPTION 'Unauthorized: Institution membership required.';
  END IF;

  WITH alloc_counts AS (
    SELECT staff_profile_id, count(*)::integer AS cnt
    FROM public.course_section_allocations
    WHERE institution_id = p_institution_id AND is_active = true
    GROUP BY staff_profile_id
  ),
  invig_counts AS (
    SELECT staff_profile_id, count(*)::integer AS cnt
    FROM public.exam_invigilation_duties
    WHERE institution_id = p_institution_id AND status <> 'EXCUSED'
    GROUP BY staff_profile_id
  ),
  eval_counts AS (
    SELECT staff_profile_id, count(*)::integer AS cnt
    FROM public.exam_evaluation_duties
    WHERE institution_id = p_institution_id AND status <> 'DECLINED'
    GROUP BY staff_profile_id
  ),
  payee_groups AS (
    SELECT DISTINCT ON (staff_profile_id)
      staff_profile_id,
      payee_group
    FROM public.exam_remuneration_payees
    WHERE institution_id = p_institution_id
      AND staff_profile_id IS NOT NULL
    ORDER BY staff_profile_id, updated_at DESC
  )
  SELECT COALESCE(
    jsonb_agg(
      jsonb_build_object(
        'id', sp.id,
        'employee_code', sp.employee_code,
        'full_name', sp.full_name,
        'email', sp.email,
        'phone', sp.phone,
        'designation', sp.designation,
        'department_label', COALESCE(au.name, sp.department_label, sp.branch_label, 'General'),
        'branch_label', COALESCE(sp.branch_label, au.code, sp.department_label, 'GEN'),
        'unit_code', au.code,
        'unit_name', au.name,
        'is_evaluator', sp.is_evaluator,
        'is_active', sp.is_active,
        'has_pin', (sp.staff_pin IS NOT NULL AND trim(sp.staff_pin) <> ''),
        'has_portal_user', (sp.user_id IS NOT NULL),
        'payee_group', pg.payee_group,
        'staff_category', CASE
          WHEN pg.payee_group = 'INTERNAL_NON_TEACHING' THEN 'NON_TEACHING'
          WHEN pg.payee_group = 'INTERNAL_FACULTY' THEN 'TEACHING'
          WHEN lower(COALESCE(sp.designation, '')) ~ '(prof|lect|hod|dean|faculty|tutor|principal|director|instructor|teaching)'
            AND NOT (lower(COALESCE(sp.designation, '')) ~ '(lab\s*instructor|lab\s*assistant|technician|clerk|office|admin|attender|account|librar|driver|security|peon|helper|store|programmer|warden|nurse|reception)')
            THEN 'TEACHING'
          WHEN COALESCE(ac.cnt, 0) > 0 THEN 'TEACHING'
          ELSE 'NON_TEACHING'
        END,
        'allocations_count', COALESCE(ac.cnt, 0),
        'exam_duties_count', COALESCE(ic.cnt, 0) + COALESCE(ec.cnt, 0)
      )
      ORDER BY sp.is_active DESC, sp.full_name ASC
    ),
    '[]'::jsonb
  )
  INTO v_rows
  FROM public.staff_profiles sp
  LEFT JOIN public.academic_units au ON au.id = sp.academic_unit_id
  LEFT JOIN alloc_counts ac ON ac.staff_profile_id = sp.id
  LEFT JOIN invig_counts ic ON ic.staff_profile_id = sp.id
  LEFT JOIN eval_counts ec ON ec.staff_profile_id = sp.id
  LEFT JOIN payee_groups pg ON pg.staff_profile_id = sp.id
  WHERE sp.institution_id = p_institution_id
    AND sp.deleted_at IS NULL;

  RETURN v_rows;
END;
$$;

REVOKE ALL ON FUNCTION public.get_faculty_staff_directory(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_faculty_staff_directory(uuid) TO authenticated;


CREATE OR REPLACE FUNCTION public.get_faculty_staff_360_profile(
  p_institution_id uuid,
  p_query text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_clean text := trim(COALESCE(p_query, ''));
  v_staff record;
  v_can_view_finance boolean := false;
  v_can_view_coe boolean := false;
  v_allocations jsonb := '[]'::jsonb;
  v_ia_duties jsonb := '[]'::jsonb;
  v_see_nominations jsonb := '[]'::jsonb;
  v_invig_duties jsonb := '[]'::jsonb;
  v_eval_duties jsonb := '[]'::jsonb;
  v_qbank_summary jsonb := '{}'::jsonb;
  v_remuneration jsonb := '[]'::jsonb;
  v_leaves jsonb := '[]'::jsonb;
  v_mentoring jsonb := '[]'::jsonb;
BEGIN
  IF v_uid IS NULL OR NOT (
    public.is_platform_staff() OR public.is_institution_member(p_institution_id)
  ) THEN
    RAISE EXCEPTION 'Unauthorized: Institution membership required.';
  END IF;

  IF v_clean = '' THEN
    RETURN jsonb_build_object('found', false, 'reason', 'Enter a Faculty / Staff Employee Code, Name, or Email.');
  END IF;

  SELECT
    sp.id,
    sp.user_id,
    sp.employee_code,
    sp.full_name,
    sp.email,
    sp.phone,
    sp.designation,
    sp.academic_unit_id,
    COALESCE(au.name, sp.department_label, sp.branch_label, 'General') AS department_label,
    COALESCE(sp.branch_label, au.code, sp.department_label, 'GEN') AS branch_label,
    au.code AS unit_code,
    au.name AS unit_name,
    sp.is_evaluator,
    sp.is_active,
    (sp.staff_pin IS NOT NULL AND trim(sp.staff_pin) <> '') AS has_pin,
    (sp.user_id IS NOT NULL) AS has_portal_user,
    im.status AS membership_status,
    im.joined_at,
    sp.created_at,
    pg.payee_group,
    CASE
      WHEN pg.payee_group = 'INTERNAL_NON_TEACHING' THEN 'NON_TEACHING'
      WHEN pg.payee_group = 'INTERNAL_FACULTY' THEN 'TEACHING'
      WHEN lower(COALESCE(sp.designation, '')) ~ '(prof|lect|hod|dean|faculty|tutor|principal|director|instructor|teaching)'
        AND NOT (lower(COALESCE(sp.designation, '')) ~ '(lab\s*instructor|lab\s*assistant|technician|clerk|office|admin|attender|account|librar|driver|security|peon|helper|store|programmer|warden|nurse|reception)')
        THEN 'TEACHING'
      WHEN EXISTS (
        SELECT 1 FROM public.course_section_allocations csa
        WHERE csa.institution_id = p_institution_id AND csa.staff_profile_id = sp.id AND csa.is_active = true
      ) THEN 'TEACHING'
      ELSE 'NON_TEACHING'
    END AS staff_category
  INTO v_staff
  FROM public.staff_profiles sp
  LEFT JOIN public.academic_units au ON au.id = sp.academic_unit_id
  LEFT JOIN public.institution_memberships im
    ON im.institution_id = p_institution_id AND im.user_id = sp.user_id
  LEFT JOIN LATERAL (
    SELECT erp.payee_group
    FROM public.exam_remuneration_payees erp
    WHERE erp.institution_id = p_institution_id AND erp.staff_profile_id = sp.id
    ORDER BY erp.updated_at DESC
    LIMIT 1
  ) pg ON true
  WHERE sp.institution_id = p_institution_id
    AND sp.deleted_at IS NULL
    AND (
      sp.id::text = v_clean
      OR upper(trim(sp.employee_code)) = upper(v_clean)
      OR lower(trim(COALESCE(sp.email, ''))) = lower(v_clean)
      OR lower(trim(sp.full_name)) = lower(v_clean)
      OR sp.full_name ILIKE '%' || v_clean || '%'
      OR sp.employee_code ILIKE '%' || v_clean || '%'
    )
  ORDER BY
    (sp.id::text = v_clean) DESC,
    (upper(trim(sp.employee_code)) = upper(v_clean)) DESC,
    (lower(trim(sp.full_name)) = lower(v_clean)) DESC,
    sp.is_active DESC,
    sp.full_name ASC
  LIMIT 1;

  IF v_staff.id IS NULL THEN
    RETURN jsonb_build_object(
      'found', false,
      'reason', format('No Faculty or Staff profile matched "%s" in this institution.', v_clean)
    );
  END IF;

  v_can_view_finance := (
    public.is_platform_admin()
    OR public.is_institution_admin(p_institution_id)
    OR public.has_institution_role(
      p_institution_id,
      ARRAY[
        'PRINCIPAL_DIRECTOR', 'VICE_PRINCIPAL', 'EXAM_CONTROLLER',
        'FINANCE_CONTROLLER', 'FINANCE_CLERK', 'MANAGEMENT_EXEC',
        'TRUST_ADMIN', 'HR_COORDINATOR'
      ]
    )
    OR (v_staff.user_id IS NOT NULL AND v_staff.user_id = v_uid)
  );

  v_can_view_coe := (
    public.is_platform_admin()
    OR public.is_institution_admin(p_institution_id)
    OR public.has_institution_role(
      p_institution_id,
      ARRAY[
        'PRINCIPAL_DIRECTOR', 'VICE_PRINCIPAL', 'EXAM_CONTROLLER',
        'EXAM_STAFF', 'BOE_CHAIR', 'DEAN_ACADEMICS', 'HOD', 'MANAGEMENT_EXEC'
      ]
    )
    OR (v_staff.user_id IS NOT NULL AND v_staff.user_id = v_uid)
  );

  -- 1. Teaching Section Allocations + Attendance Sessions + Lesson Plan % + CIE Status
  SELECT COALESCE(
    jsonb_agg(
      jsonb_build_object(
        'id', csa.id,
        'academic_year', csa.academic_year,
        'term', csa.term,
        'program_code', p.code,
        'program_name', p.name,
        'semester_number', csa.semester_number,
        'section_name', csa.section_name,
        'course_code', csa.course_code,
        'course_title', cc.title,
        'credits', cc.default_credits,
        'is_active', csa.is_active,
        'sessions_logged', COALESCE(att.sessions_logged, 0),
        'hours_logged', COALESCE(att.hours_logged, 0),
        'avg_attendance_pct', att.avg_attendance_pct,
        'last_session_date', att.last_session_date,
        'lesson_topics_total', COALESCE(lp.total_topics, 0),
        'lesson_topics_completed', COALESCE(lp.completed_topics, 0),
        'cie_status', cie.status,
        'cie_submitted_at', cie.submitted_at,
        'cie_approved_at', cie.approved_at
      )
      ORDER BY csa.academic_year DESC, csa.term ASC, csa.semester_number ASC, csa.course_code ASC, csa.section_name ASC
    ),
    '[]'::jsonb
  )
  INTO v_allocations
  FROM public.course_section_allocations csa
  JOIN public.programs p ON p.id = csa.program_id
  JOIN public.course_catalog cc ON cc.id = csa.course_id
  LEFT JOIN LATERAL (
    SELECT
      count(*)::integer AS sessions_logged,
      COALESCE(sum(a.hours_count), 0)::numeric(8,1) AS hours_logged,
      CASE
        WHEN COALESCE(sum(a.total_students), 0) > 0
          THEN round((sum(a.present_count)::numeric / sum(a.total_students)::numeric) * 100, 1)
        ELSE NULL
      END AS avg_attendance_pct,
      max(a.session_date) AS last_session_date
    FROM public.attendance_sessions a
    WHERE a.institution_id = p_institution_id
      AND a.allocation_id = csa.id
  ) att ON true
  LEFT JOIN LATERAL (
    SELECT
      count(*)::integer AS total_topics,
      count(*) FILTER (WHERE l.is_completed)::integer AS completed_topics
    FROM public.course_lesson_plans l
    WHERE l.institution_id = p_institution_id
      AND l.allocation_id = csa.id
  ) lp ON true
  LEFT JOIN LATERAL (
    SELECT c.status, c.submitted_at, c.approved_at
    FROM public.cie_submissions c
    WHERE c.institution_id = p_institution_id
      AND (
        c.allocation_id = csa.id
        OR (
          c.academic_year = csa.academic_year
          AND c.term = csa.term
          AND c.program_id = csa.program_id
          AND c.course_id = csa.course_id
          AND c.semester_number = csa.semester_number
          AND c.section_name = csa.section_name
        )
      )
    ORDER BY c.updated_at DESC
    LIMIT 1
  ) cie ON true
  WHERE csa.institution_id = p_institution_id
    AND csa.staff_profile_id = v_staff.id;

  -- 2. IA QP Setter Allocations (metadata only, never encrypted content)
  IF v_can_view_coe THEN
    SELECT COALESCE(
      jsonb_agg(
        jsonb_build_object(
          'id', iqa.id,
          'cycle_code', ec.code,
          'academic_year', ec.academic_year,
          'course_code', iqa.course_code,
          'course_title', COALESCE(cc.title, iqa.course_code),
          'ia_number', iqa.ia_number,
          'num_sets', iqa.num_sets,
          'qp_pattern', iqa.qp_pattern,
          'status', iqa.status,
          'updated_at', iqa.updated_at
        )
        ORDER BY ec.created_at DESC, iqa.ia_number ASC, iqa.course_code ASC
      ),
      '[]'::jsonb
    )
    INTO v_ia_duties
    FROM public.ia_qp_allocations iqa
    JOIN public.exam_cycles ec ON ec.id = iqa.exam_cycle_id
    LEFT JOIN public.course_catalog cc ON cc.id = iqa.course_id
    WHERE iqa.institution_id = p_institution_id
      AND iqa.staff_profile_id = v_staff.id;

    -- 3. BOE / SEE QP Nominations (never exposes secret access_token)
    SELECT COALESCE(
      jsonb_agg(
        jsonb_build_object(
          'id', bn.id,
          'cycle_code', ec.code,
          'academic_year', ec.academic_year,
          'course_code', bn.course_code,
          'course_title', COALESCE(cc.title, bn.course_code),
          'department_name', bn.department_name,
          'nomination_status', bn.nomination_status,
          'is_selected', bn.is_selected,
          'is_received', bn.is_received,
          'paper_submitted', EXISTS (
            SELECT 1 FROM public.see_submitted_papers ssp WHERE ssp.nomination_id = bn.id
          ),
          'created_at', bn.created_at
        )
        ORDER BY ec.created_at DESC, bn.created_at DESC
      ),
      '[]'::jsonb
    )
    INTO v_see_nominations
    FROM public.boe_nominations bn
    JOIN public.exam_cycles ec ON ec.id = bn.exam_cycle_id
    LEFT JOIN public.course_catalog cc ON cc.id = bn.course_id
    WHERE bn.institution_id = p_institution_id
      AND (
        bn.staff_profile_id = v_staff.id
        OR upper(trim(COALESCE(bn.faculty_code, ''))) = upper(trim(v_staff.employee_code))
        OR (v_staff.email IS NOT NULL AND lower(trim(bn.email)) = lower(trim(v_staff.email)))
      );
  END IF;

  -- 4. Exam Invigilation Duties (all cycles)
  SELECT COALESCE(
    jsonb_agg(
      jsonb_build_object(
        'id', idt.id,
        'cycle_code', ec.code,
        'exam_date', idt.exam_date,
        'session_code', idt.session_code,
        'duty_role', idt.duty_role,
        'room_number', idt.room_number,
        'status', idt.status,
        'remarks', idt.remarks
      )
      ORDER BY idt.exam_date DESC, idt.session_code ASC
    ),
    '[]'::jsonb
  )
  INTO v_invig_duties
  FROM public.exam_invigilation_duties idt
  JOIN public.exam_cycles ec ON ec.id = idt.exam_cycle_id
  WHERE idt.institution_id = p_institution_id
    AND idt.staff_profile_id = v_staff.id;

  -- 5. FIFO Script Evaluation Duties (all cycles)
  SELECT COALESCE(
    jsonb_agg(
      jsonb_build_object(
        'id', edt.id,
        'cycle_code', ec.code,
        'course_code', edt.course_code,
        'course_title', COALESCE(cc.title, edt.course_code),
        'fifo_rank', edt.fifo_rank,
        'assigned_bundles_count', edt.assigned_bundles_count,
        'assigned_scripts_count', edt.assigned_scripts_count,
        'status', edt.status,
        'invited_at', edt.invited_at,
        'completed_at', edt.completed_at
      )
      ORDER BY ec.created_at DESC, edt.invited_at DESC
    ),
    '[]'::jsonb
  )
  INTO v_eval_duties
  FROM public.exam_evaluation_duties edt
  JOIN public.exam_cycles ec ON ec.id = edt.exam_cycle_id
  LEFT JOIN public.course_catalog cc ON cc.id = edt.course_id
  WHERE edt.institution_id = p_institution_id
    AND edt.staff_profile_id = v_staff.id;

  -- 6. Question Bank Contributions (linked via user_id)
  SELECT jsonb_build_object(
    'total', count(*)::integer,
    'approved', count(*) FILTER (WHERE status = 'BOE_APPROVED')::integer,
    'submitted', count(*) FILTER (WHERE status = 'SUBMITTED')::integer,
    'courses_count', count(DISTINCT course_code)::integer
  )
  INTO v_qbank_summary
  FROM public.qp_question_bank
  WHERE institution_id = p_institution_id
    AND v_staff.user_id IS NOT NULL
    AND created_by = v_staff.user_id;

  -- 7. Remuneration Bills & Settlements (role-gated)
  IF v_can_view_finance THEN
    SELECT COALESCE(
      jsonb_agg(
        jsonb_build_object(
          'id', b.id,
          'bill_number', b.bill_number,
          'cycle_code', ec.code,
          'gross_amount', b.gross_amount,
          'allowance_amount', b.allowance_amount,
          'deduction_amount', b.deduction_amount,
          'net_payable', b.net_payable,
          'status', b.status,
          'payment_mode', b.payment_mode,
          'payment_reference', b.payment_reference,
          'paid_at', b.paid_at,
          'settlement_batch_code', b.settlement_batch_code,
          'created_at', b.created_at
        )
        ORDER BY b.created_at DESC
      ),
      '[]'::jsonb
    )
    INTO v_remuneration
    FROM public.exam_remuneration_bills b
    JOIN public.exam_cycles ec ON ec.id = b.exam_cycle_id
    WHERE b.institution_id = p_institution_id
      AND b.status <> 'CANCELLED'
      AND (
        b.staff_profile_id = v_staff.id
        OR upper(trim(COALESCE(b.payee_code, ''))) = upper(trim(v_staff.employee_code))
      );
  END IF;

  -- 8. Planned / Recorded Leave Logs
  SELECT COALESCE(
    jsonb_agg(
      jsonb_build_object(
        'id', l.id,
        'start_date', l.start_date,
        'end_date', l.end_date,
        'leave_type', l.leave_type,
        'reason', l.reason,
        'status', l.status
      )
      ORDER BY l.start_date DESC
    ),
    '[]'::jsonb
  )
  INTO v_leaves
  FROM public.faculty_leave_logs l
  WHERE l.institution_id = p_institution_id
    AND l.staff_profile_id = v_staff.id;

  -- 9. Student Mentoring & Uplift Plans
  SELECT COALESCE(
    jsonb_agg(
      jsonb_build_object(
        'id', sip.id,
        'cycle_code', ec.code,
        'usn', sip.usn,
        'student_name', sip.student_name,
        'program_code', sip.program_code,
        'plan_type', sip.plan_type,
        'risk_band', sip.risk_band,
        'baseline_score', sip.baseline_score,
        'post_score', sip.post_score,
        'lift_delta', sip.lift_delta,
        'remedial_sessions_attended', sip.remedial_sessions_attended,
        'status', sip.status
      )
      ORDER BY ec.created_at DESC, sip.usn ASC
    ),
    '[]'::jsonb
  )
  INTO v_mentoring
  FROM public.student_intervention_plans sip
  JOIN public.exam_cycles ec ON ec.id = sip.exam_cycle_id
  WHERE sip.institution_id = p_institution_id
    AND (
      sip.mentor_staff_id = v_staff.id
      OR (
        sip.mentor_name IS NOT NULL
        AND lower(trim(sip.mentor_name)) = lower(trim(v_staff.full_name))
      )
    );

  RETURN jsonb_build_object(
    'found', true,
    'can_view_finance', v_can_view_finance,
    'can_view_coe', v_can_view_coe,
    'staff', to_jsonb(v_staff),
    'allocations', v_allocations,
    'ia_duties', v_ia_duties,
    'see_nominations', v_see_nominations,
    'invigilation_duties', v_invig_duties,
    'evaluation_duties', v_eval_duties,
    'qbank_summary', v_qbank_summary,
    'remuneration_bills', v_remuneration,
    'leave_logs', v_leaves,
    'mentoring_plans', v_mentoring
  );
END;
$$;

REVOKE ALL ON FUNCTION public.get_faculty_staff_360_profile(uuid, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_faculty_staff_360_profile(uuid, text) TO authenticated;

-- Verification Check
SELECT
  '0089_faculty_staff_360_rpcs' AS check_name,
  count(*)::text AS found_count,
  '2' AS expected_count,
  string_agg(routine_name, ', ' ORDER BY routine_name) AS details
FROM information_schema.routines
WHERE routine_schema = 'public'
  AND routine_name IN ('get_faculty_staff_directory', 'get_faculty_staff_360_profile');
