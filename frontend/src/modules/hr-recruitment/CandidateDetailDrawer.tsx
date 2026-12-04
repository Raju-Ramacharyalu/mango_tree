import { useEffect, useMemo, useState } from 'react'
import { CheckCircle2, ClipboardCheck, Save, UserCheck, X } from 'lucide-react'
import { cn } from '@/utils/cn'
import type { CandidateStage, HrCandidateRow, HrGroupScope } from './types'
import {
  CANDIDATE_STAGES,
  clampEvaluationScore,
  getCandidateStageStyle,
  suggestEmployeeCodePrefix,
} from './helpers'

interface Props {
  candidate: HrCandidateRow
  scope: HrGroupScope
  academicYear: string
  canManageCandidates: boolean
  canScoreDemo: boolean
  canApproveOffer: boolean
  canOnboardStaff: boolean
  isMutating: boolean
  onClose: () => void
  onUpdateCandidate: (patch: Partial<HrCandidateRow>) => void
  onOnboardStaff: (payload: {
    academicUnitId: string
    designation: string
    employeeCodePrefix: string
    customEmployeeCode: string
    isEvaluator: boolean
  }) => void
}

export function CandidateDetailDrawer({
  candidate,
  scope,
  academicYear,
  canManageCandidates,
  canScoreDemo,
  canApproveOffer,
  canOnboardStaff,
  isMutating,
  onClose,
  onUpdateCandidate,
  onOnboardStaff,
}: Props) {
  const [stage, setStage] = useState<CandidateStage>(candidate.stage)
  const [interviewDate, setInterviewDate] = useState(candidate.interview_date ?? '')
  const [interviewPanel, setInterviewPanel] = useState(candidate.interview_panel ?? '')
  const [interviewScore, setInterviewScore] = useState(
    candidate.interview_score != null ? String(candidate.interview_score) : ''
  )
  const [demoTopic, setDemoTopic] = useState(candidate.demo_topic ?? '')
  const [demoScore, setDemoScore] = useState(candidate.demo_score != null ? String(candidate.demo_score) : '')
  const [hodRemarks, setHodRemarks] = useState(candidate.hod_remarks ?? '')
  const [principalRemarks, setPrincipalRemarks] = useState(candidate.principal_remarks ?? '')
  const [offeredCtc, setOfferedCtc] = useState(candidate.offered_ctc != null ? String(candidate.offered_ctc) : '')
  const [expectedJoiningDate, setExpectedJoiningDate] = useState(candidate.expected_joining_date ?? '')

  const inst = useMemo(
    () => scope.institutions.find((i) => i.id === candidate.target_institution_id),
    [scope.institutions, candidate.target_institution_id]
  )
  const instUnits = useMemo(
    () => scope.units.filter((u) => u.institution_id === candidate.target_institution_id),
    [scope.units, candidate.target_institution_id]
  )
  const currentUnit = instUnits.find((u) => u.id === candidate.academic_unit_id)

  const [onboardUnitId, setOnboardUnitId] = useState(candidate.academic_unit_id ?? '')
  const [onboardDesignation, setOnboardDesignation] = useState(candidate.designation_applied)
  const [empPrefix, setEmpPrefix] = useState(() => suggestEmployeeCodePrefix(currentUnit?.code, academicYear))
  const [customEmpCode, setCustomEmpCode] = useState('')
  const [isEvaluator, setIsEvaluator] = useState(candidate.staff_category === 'TEACHING')

  useEffect(() => {
    setStage(candidate.stage)
    setInterviewDate(candidate.interview_date ?? '')
    setInterviewPanel(candidate.interview_panel ?? '')
    setInterviewScore(candidate.interview_score != null ? String(candidate.interview_score) : '')
    setDemoTopic(candidate.demo_topic ?? '')
    setDemoScore(candidate.demo_score != null ? String(candidate.demo_score) : '')
    setHodRemarks(candidate.hod_remarks ?? '')
    setPrincipalRemarks(candidate.principal_remarks ?? '')
    setOfferedCtc(candidate.offered_ctc != null ? String(candidate.offered_ctc) : '')
    setExpectedJoiningDate(candidate.expected_joining_date ?? '')
    setOnboardUnitId(candidate.academic_unit_id ?? '')
    setOnboardDesignation(candidate.designation_applied)
    setEmpPrefix(suggestEmployeeCodePrefix(currentUnit?.code, academicYear))
    setIsEvaluator(candidate.staff_category === 'TEACHING')
  }, [candidate, currentUnit?.code, academicYear])

  const isJoined = candidate.stage === 'JOINED' || Boolean(candidate.onboarded_staff_id)
  const stageMeta = getCandidateStageStyle(candidate.stage)

  const handleSaveEvaluation = () => {
    onUpdateCandidate({
      stage,
      interview_date: interviewDate || null,
      interview_panel: interviewPanel.trim() || null,
      interview_score: clampEvaluationScore(interviewScore),
      demo_topic: demoTopic.trim() || null,
      demo_score: clampEvaluationScore(demoScore),
      hod_remarks: hodRemarks.trim() || null,
      principal_remarks: principalRemarks.trim() || null,
      offered_ctc: offeredCtc ? Number(offeredCtc) : null,
      expected_joining_date: expectedJoiningDate || null,
    })
  }

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-slate-900/50">
      <div className="w-full max-w-2xl bg-white h-full overflow-y-auto shadow-2xl border-l border-slate-200 p-5 space-y-5 text-xs">
        <div className="flex items-start justify-between gap-3 border-b border-slate-200 pb-3">
          <div>
            <div className="flex items-center gap-2 flex-wrap">
              <span className="font-mono text-sm font-extrabold text-indigo-900">{candidate.candidate_code}</span>
              <span className={cn('rounded-full px-2.5 py-0.5 text-[10px] font-bold', stageMeta.cls)}>
                {stageMeta.label}
              </span>
              {inst && (
                <span className="rounded bg-slate-100 px-2 py-0.5 text-[10px] font-bold text-slate-700">
                  {inst.code} · {currentUnit?.code ?? 'General'}
                </span>
              )}
            </div>
            <h3 className="text-base font-bold text-slate-900 mt-1">{candidate.full_name}</h3>
            <p className="text-slate-500">
              {candidate.designation_applied} ({candidate.staff_category.replace(/_/g, ' ')}) ·{' '}
              {candidate.qualification ?? '—'} · {candidate.experience_years} yrs exp
            </p>
            <p className="text-slate-500">
              {candidate.phone}
              {candidate.email ? ` · ${candidate.email}` : ''}
              {candidate.specialization ? ` · Spec: ${candidate.specialization}` : ''}
            </p>
          </div>
          <button type="button" onClick={onClose} className="p-1 text-slate-400 hover:text-slate-700">
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="rounded-lg border border-slate-200 bg-slate-50 p-4 space-y-3">
          <div className="flex items-center justify-between">
            <h4 className="font-bold text-slate-900 flex items-center gap-1.5">
              <ClipboardCheck className="h-4 w-4 text-indigo-600" />
              Interview, Demo Lecture &amp; Selection Stages
            </h4>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Current Stage</label>
              <select
                disabled={isJoined || (!canManageCandidates && !canScoreDemo && !canApproveOffer)}
                value={stage}
                onChange={(e) => setStage(e.target.value as CandidateStage)}
                className="w-full rounded border border-slate-300 bg-white px-2 py-1.5 font-semibold"
              >
                {CANDIDATE_STAGES.filter((s) => s.id !== 'JOINED' || isJoined).map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.label}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Interview Attended Date</label>
              <input
                type="date"
                disabled={isJoined || !canManageCandidates}
                value={interviewDate}
                onChange={(e) => setInterviewDate(e.target.value)}
                className="w-full rounded border border-slate-300 bg-white px-2 py-1.5"
              />
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Interview Score (/10)</label>
              <input
                type="number"
                step="0.5"
                min={0}
                max={10}
                disabled={isJoined || (!canManageCandidates && !canScoreDemo)}
                value={interviewScore}
                onChange={(e) => setInterviewScore(e.target.value)}
                placeholder="0 – 10"
                className="w-full rounded border border-slate-300 bg-white px-2 py-1.5 font-bold"
              />
            </div>
            <div className="sm:col-span-2">
              <label className="block font-semibold text-slate-700 mb-1">Demo Lecture Topic</label>
              <input
                disabled={isJoined || (!canManageCandidates && !canScoreDemo)}
                value={demoTopic}
                onChange={(e) => setDemoTopic(e.target.value)}
                placeholder="Topic taught during faculty demo class"
                className="w-full rounded border border-slate-300 bg-white px-2.5 py-1.5"
              />
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Demo Score (/10)</label>
              <input
                type="number"
                step="0.5"
                min={0}
                max={10}
                disabled={isJoined || (!canManageCandidates && !canScoreDemo)}
                value={demoScore}
                onChange={(e) => setDemoScore(e.target.value)}
                placeholder="0 – 10"
                className="w-full rounded border border-slate-300 bg-white px-2 py-1.5 font-bold"
              />
            </div>
            <div className="sm:col-span-3">
              <label className="block font-semibold text-slate-700 mb-1">Interview Panel &amp; HOD Feedback</label>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <input
                  disabled={isJoined || (!canManageCandidates && !canScoreDemo)}
                  value={interviewPanel}
                  onChange={(e) => setInterviewPanel(e.target.value)}
                  placeholder="Panel members (e.g. HOD, Senior Prof)"
                  className="rounded border border-slate-300 bg-white px-2.5 py-1.5"
                />
                <input
                  disabled={isJoined || (!canManageCandidates && !canScoreDemo)}
                  value={hodRemarks}
                  onChange={(e) => setHodRemarks(e.target.value)}
                  placeholder="HOD recommendation & subject fit..."
                  className="rounded border border-slate-300 bg-white px-2.5 py-1.5"
                />
              </div>
            </div>
            <div className="sm:col-span-3">
              <label className="block font-semibold text-slate-700 mb-1">Principal / Management Round Remarks</label>
              <input
                disabled={isJoined || !canApproveOffer}
                value={principalRemarks}
                onChange={(e) => setPrincipalRemarks(e.target.value)}
                placeholder="Principal / Management approval remarks"
                className="w-full rounded border border-slate-300 bg-white px-2.5 py-1.5"
              />
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Offered Monthly Salary (₹)</label>
              <input
                type="number"
                min={0}
                disabled={isJoined || !canApproveOffer}
                value={offeredCtc}
                onChange={(e) => setOfferedCtc(e.target.value)}
                className="w-full rounded border border-slate-300 bg-white px-2 py-1.5 font-semibold"
              />
            </div>
            <div className="sm:col-span-2">
              <label className="block font-semibold text-slate-700 mb-1">Expected Joining Date</label>
              <input
                type="date"
                disabled={isJoined || (!canManageCandidates && !canApproveOffer)}
                value={expectedJoiningDate}
                onChange={(e) => setExpectedJoiningDate(e.target.value)}
                className="w-full rounded border border-slate-300 bg-white px-2 py-1.5"
              />
            </div>
          </div>

          {!isJoined && (canManageCandidates || canScoreDemo || canApproveOffer) && (
            <div className="flex flex-wrap justify-between gap-2 pt-2 border-t border-slate-200">
              {canApproveOffer && stage !== 'OFFER_ISSUED' && (
                <button
                  type="button"
                  disabled={isMutating}
                  onClick={() =>
                    onUpdateCandidate({
                      stage: 'OFFER_ISSUED',
                      principal_remarks: principalRemarks.trim() || 'Approved for offer',
                      offered_ctc: offeredCtc ? Number(offeredCtc) : candidate.offered_ctc,
                      expected_joining_date: expectedJoiningDate || candidate.expected_joining_date,
                    })
                  }
                  className="inline-flex items-center gap-1 rounded bg-purple-600 px-3 py-1.5 font-bold text-white hover:bg-purple-700 disabled:opacity-40"
                >
                  <CheckCircle2 className="h-3.5 w-3.5" /> Approve &amp; Mark Offer Issued
                </button>
              )}
              <button
                type="button"
                disabled={isMutating}
                onClick={handleSaveEvaluation}
                className="ml-auto inline-flex items-center gap-1.5 rounded bg-indigo-600 px-3.5 py-1.5 font-bold text-white hover:bg-indigo-700 disabled:opacity-40"
              >
                <Save className="h-3.5 w-3.5" /> Save Stage &amp; Scorecard
              </button>
            </div>
          )}
        </div>

        <div
          className={cn(
            'rounded-xl border p-4 space-y-3',
            isJoined ? 'border-emerald-300 bg-emerald-50/70' : 'border-indigo-300 bg-indigo-50/50'
          )}
        >
          <h4 className="text-sm font-bold text-slate-900 flex items-center gap-1.5">
            <UserCheck className="h-4 w-4 text-indigo-700" />
            {isJoined
              ? 'Onboarded into Institution Staff Directory'
              : `One-Click Onboard Staff into ${inst?.code ?? 'Target College'}`}
          </h4>

          {isJoined ? (
            <div className="space-y-1 text-emerald-950">
              <p>
                Assigned Employee Code:{' '}
                <strong className="font-mono text-sm">{candidate.onboarded_employee_code ?? 'Created'}</strong>
              </p>
              <p className="text-[11px] text-emerald-800">
                Active staff profile is live inside <strong>{inst?.name ?? 'target college'}</strong> (visible in Staff
                Directory, Cadre Compliance, and ready for Section Allocation / Login invite).
              </p>
            </div>
          ) : canOnboardStaff ? (
            <div className="space-y-3">
              <p className="text-[11px] text-slate-600">
                Creates an active <strong>staff_profiles</strong> record inside{' '}
                <strong>{inst?.name ?? 'the selected college'}</strong>, updates Cadre Compliance headcount, and marks
                any linked vacancy <strong>FILLED</strong> once all seats join.
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Confirm Department</label>
                  <select
                    value={onboardUnitId}
                    onChange={(e) => {
                      const nextId = e.target.value
                      setOnboardUnitId(nextId)
                      const u = instUnits.find((x) => x.id === nextId)
                      setEmpPrefix(suggestEmployeeCodePrefix(u?.code, academicYear))
                    }}
                    className="w-full rounded border border-slate-300 bg-white px-2 py-1.5"
                  >
                    <option value="">General / Non-Academic</option>
                    {instUnits.map((u) => (
                      <option key={u.id} value={u.id}>
                        {u.code} — {u.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Confirmed Designation *</label>
                  <input
                    value={onboardDesignation}
                    onChange={(e) => setOnboardDesignation(e.target.value)}
                    className="w-full rounded border border-slate-300 bg-white px-2.5 py-1.5"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Auto Code Prefix</label>
                  <input
                    value={empPrefix}
                    onChange={(e) => setEmpPrefix(e.target.value.toUpperCase())}
                    className="w-full rounded border border-slate-300 bg-white px-2.5 py-1.5 font-mono uppercase"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Custom Employee Code (Optional)</label>
                  <input
                    value={customEmpCode}
                    onChange={(e) => setCustomEmpCode(e.target.value.toUpperCase())}
                    placeholder="Leave blank to auto-generate"
                    className="w-full rounded border border-slate-300 bg-white px-2.5 py-1.5 font-mono uppercase"
                  />
                </div>
              </div>
              <label className="inline-flex items-center gap-2 text-slate-700 font-medium">
                <input
                  type="checkbox"
                  checked={isEvaluator}
                  onChange={(e) => setIsEvaluator(e.target.checked)}
                  className="rounded border-slate-300 text-indigo-600"
                />
                Eligible as SEE Script Evaluator (Teaching Faculty)
              </label>
              <button
                type="button"
                disabled={isMutating || !onboardDesignation.trim()}
                onClick={() => {
                  if (
                    window.confirm(
                      `Onboard ${candidate.full_name} into ${inst?.name ?? 'target college'} Staff Directory now?`
                    )
                  ) {
                    onOnboardStaff({
                      academicUnitId: onboardUnitId,
                      designation: onboardDesignation.trim(),
                      employeeCodePrefix: empPrefix.trim() || 'STF',
                      customEmployeeCode: customEmpCode.trim(),
                      isEvaluator,
                    })
                  }
                }}
                className="w-full inline-flex items-center justify-center gap-1.5 rounded-lg bg-emerald-600 px-4 py-2 font-bold text-white hover:bg-emerald-700 disabled:opacity-40"
              >
                <UserCheck className="h-4 w-4" /> Mark Joined &amp; Create Live Staff Profile
              </button>
            </div>
          ) : (
            <p className="text-[11px] text-slate-500">
              Final staff onboarding is restricted to HR Coordinator, Principal, or Institution Admin.
            </p>
          )}
        </div>
      </div>
    </div>
  )
}
