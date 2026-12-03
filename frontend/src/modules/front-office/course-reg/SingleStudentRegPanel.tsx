import { AlertTriangle, CheckCircle2, Printer, Sparkles } from 'lucide-react'
import type { StudentFrontOfficeRecord } from '@/types/frontOffice'
import { cn } from '@/utils/cn'
import type { StudentRegContextResponse } from './types'

interface Props {
  targetId: string
  onTargetIdChange: (v: string) => void
  activeStudent: StudentFrontOfficeRecord | null
  singleCtx: StudentRegContextResponse | undefined
  activeAcademicYear: string
  activeTerm: 'ODD' | 'EVEN'
  canManage: boolean
  editDeskOverride: boolean
  onSetEditDeskOverride: (v: boolean) => void
  pickedSpec1Id: string
  pickedSpec2Id: string
  pickedPeId: string
  pickedOeId: string
  onPickedSpec1Change: (v: string) => void
  onPickedSpec2Change: (v: string) => void
  onPickedPeChange: (v: string) => void
  onPickedOeChange: (v: string) => void
  isSaving: boolean
  onSave: () => void
  onPrintSubmitted: () => void
}

export function SingleStudentRegPanel({
  targetId,
  onTargetIdChange,
  activeStudent,
  singleCtx,
  activeAcademicYear,
  activeTerm,
  canManage,
  editDeskOverride,
  onSetEditDeskOverride,
  pickedSpec1Id,
  pickedSpec2Id,
  pickedPeId,
  pickedOeId,
  onPickedSpec1Change,
  onPickedSpec2Change,
  onPickedPeChange,
  onPickedOeChange,
  isSaving,
  onSave,
  onPrintSubmitted,
}: Props) {
  return (
    <div className="space-y-4">
      <div className="rounded-lg border border-slate-200 bg-white p-4 space-y-3">
        <label className="block text-xs font-semibold text-slate-700">Enter Student USN or Admission Number</label>
        <input
          type="text"
          placeholder="e.g. INST25CS001"
          value={targetId}
          onChange={(e) => onTargetIdChange(e.target.value.toUpperCase())}
          className="w-full max-w-md rounded-md border border-slate-300 px-3 py-2 text-xs font-mono uppercase"
        />

        {activeStudent && (
          <div className="rounded-md bg-indigo-50 border border-indigo-200 px-3 py-2 text-xs text-indigo-900 flex flex-wrap items-center gap-3">
            <strong>{activeStudent.full_name}</strong>
            <span className="font-mono">{activeStudent.registration_number}</span>
            <span>
              {activeStudent.program_code} ({activeStudent.program_level})
            </span>
            <span>Sem {activeStudent.current_sem}</span>
            {activeStudent.scheme_batch != null && (
              <span className="rounded bg-indigo-600 px-2 py-0.5 text-[10px] font-bold text-white">
                {activeStudent.scheme_batch} Scheme
              </span>
            )}
            <span>Category: {activeStudent.student_category}</span>
            <span
              className={cn(
                'rounded-full px-2 py-0.5 text-[10px] font-bold',
                activeStudent.enrollment_status === 'ACTIVE'
                  ? 'bg-emerald-100 text-emerald-800'
                  : activeStudent.enrollment_status === 'DETAINED'
                    ? 'bg-amber-100 text-amber-900'
                    : 'bg-red-100 text-red-800'
              )}
            >
              Status: {activeStudent.enrollment_status}
            </span>
            {activeStudent.specialization_code !== 'GENERAL' && <span>Track: {activeStudent.specialization_code}</span>}
          </div>
        )}
      </div>

      {activeStudent && activeStudent.enrollment_status !== 'ACTIVE' && (
        <div className="rounded-lg border border-amber-300 bg-amber-50 p-4 text-xs text-amber-950 flex items-start gap-2.5">
          <AlertTriangle className="h-4 w-4 text-amber-700 shrink-0 mt-0.5" />
          <div>
            <p className="font-bold">
              Phase 1 Regular Course Registration Blocked — Student Status: {activeStudent.enrollment_status}
            </p>
            <p className="mt-1">
              {activeStudent.enrollment_status === 'DETAINED'
                ? 'DETAINED (NFT) students cannot register for regular semester classes. Switch to the Summer Rules 1–3 or On-Demand (ODE) tab to register backlogs, or reactivate the student under Student Status & Roster.'
                : `${activeStudent.enrollment_status} students are blocked from all course and exam registrations.`}
            </p>
          </div>
        </div>
      )}

      {activeStudent &&
        activeStudent.enrollment_status === 'ACTIVE' &&
        singleCtx?.found &&
        (singleCtx.has_submitted && !editDeskOverride ? (
          <div className="rounded-lg border border-emerald-200 bg-white p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <p className="text-sm font-bold text-emerald-800 flex items-center gap-1.5">
                  <CheckCircle2 className="h-4 w-4" />
                  Already Registered for {activeAcademicYear} {activeTerm} (Sem {activeStudent.current_sem})
                </p>
                <p className="text-xs text-slate-500">
                  Source:{' '}
                  {singleCtx.submitted_by_student ? 'Submitted by Student via Student Portal' : 'Front Office Desk'}
                  {singleCtx.submitted_at ? ` · ${new Date(singleCtx.submitted_at).toLocaleString('en-IN')}` : ''}
                </p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={onPrintSubmitted}
                  className="inline-flex items-center gap-1.5 rounded-md bg-emerald-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700"
                >
                  <Printer className="h-3.5 w-3.5" /> Re-Download Official A4 PDF
                </button>
                {canManage && (
                  <button
                    type="button"
                    onClick={() => onSetEditDeskOverride(true)}
                    className="rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                  >
                    Modify / Override
                  </button>
                )}
              </div>
            </div>

            <div className="divide-y divide-slate-100 border border-slate-200 rounded-md text-xs">
              {singleCtx.submitted_courses.map((c) => (
                <div key={c.course_id} className="px-3 py-2 flex items-center justify-between">
                  <div>
                    <span className="font-mono font-bold text-slate-900">{c.course_code}</span>
                    <span className="ml-2 text-slate-700">{c.course_title}</span>
                    <span className="ml-2 rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-semibold text-slate-600">
                      {c.course_type}
                    </span>
                  </div>
                  <span className="font-mono text-slate-600">{c.credits} Cr</span>
                </div>
              ))}
            </div>
          </div>
        ) : (
          <div className="rounded-lg border border-slate-200 bg-white p-4 space-y-4 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-2">
              <div>
                <h3 className="text-sm font-bold text-slate-900">
                  1. Auto-Selected Mandatory Courses ({singleCtx.curriculum?.code ?? 'Curriculum'})
                </h3>
                <p className="text-[11px] text-slate-500">
                  Core, Lab, Project, OMR, Online &amp; Non-Credit courses are auto-assigned by Scheme &amp; Semester.
                </p>
              </div>
              {canManage && (
                <button
                  type="button"
                  disabled={isSaving}
                  onClick={onSave}
                  className="inline-flex items-center gap-1.5 rounded-md bg-indigo-600 px-4 py-1.5 font-semibold text-white hover:bg-indigo-700 disabled:opacity-40"
                >
                  <Sparkles className="h-3.5 w-3.5" />
                  {isSaving ? 'Saving...' : 'Submit Registration & Enable PDF'}
                </button>
              )}
            </div>

            {(singleCtx.available_specializations ?? []).length > 0 && (
              <div className="rounded-lg border border-indigo-200 bg-indigo-50/40 p-3 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="font-bold text-indigo-950">
                    PG Specialization Track ({activeStudent.program_code} Sem {activeStudent.current_sem})
                  </p>
                  <span className="text-[11px] text-indigo-700">
                    Saved to student enrollment &amp; automatically inherited in Semester 4
                  </span>
                </div>
                <div className={cn('grid grid-cols-1 gap-3', singleCtx.allow_dual_specialization && 'md:grid-cols-2')}>
                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">
                      {singleCtx.allow_dual_specialization ? 'Primary Specialization *' : 'Specialization Track *'}
                    </label>
                    <select
                      value={pickedSpec1Id}
                      onChange={(e) => onPickedSpec1Change(e.target.value)}
                      className="w-full rounded border border-indigo-300 bg-white px-2.5 py-1.5 font-semibold text-slate-900"
                    >
                      <option value="">-- Choose Specialization Track --</option>
                      {(singleCtx.available_specializations ?? []).map((sp) => (
                        <option key={sp.id} value={sp.id}>
                          {sp.name}
                        </option>
                      ))}
                    </select>
                  </div>
                  {singleCtx.allow_dual_specialization && (
                    <div>
                      <label className="block font-semibold text-slate-700 mb-1">
                        Secondary Specialization (Optional — Dual Spec)
                      </label>
                      <select
                        value={pickedSpec2Id}
                        onChange={(e) => onPickedSpec2Change(e.target.value)}
                        className="w-full rounded border border-indigo-300 bg-white px-2.5 py-1.5 font-semibold text-slate-900"
                      >
                        <option value="">-- Single Specialization Only --</option>
                        {(singleCtx.available_specializations ?? [])
                          .filter((sp) => sp.id !== pickedSpec1Id)
                          .map((sp) => (
                            <option key={sp.id} value={sp.id}>
                              {sp.name}
                            </option>
                          ))}
                      </select>
                    </div>
                  )}
                </div>

                {pickedSpec1Id ? (
                  <div className="divide-y divide-indigo-100 border border-indigo-200 rounded-md bg-white">
                    {(singleCtx.specialization_courses ?? [])
                      .filter(
                        (sc) =>
                          sc.specialization_id === pickedSpec1Id ||
                          (singleCtx.allow_dual_specialization &&
                            pickedSpec2Id &&
                            sc.specialization_id === pickedSpec2Id)
                      )
                      .map((sc) => (
                        <div key={sc.course_id} className="px-3 py-2 flex items-center justify-between">
                          <div>
                            <span className="font-mono font-bold text-indigo-950">{sc.course_code}</span>
                            <span className="ml-2 text-slate-700">{sc.course_title}</span>
                            <span className="ml-2 rounded bg-indigo-100 px-1.5 py-0.5 text-[10px] font-semibold text-indigo-800">
                              {sc.specialization_name}
                            </span>
                          </div>
                          <span className="font-mono text-slate-600">{sc.credits} Cr</span>
                        </div>
                      ))}
                  </div>
                ) : (
                  <p className="text-[11px] text-amber-800 font-medium">
                    Select a specialization above to preview and lock the student&apos;s track subjects.
                  </p>
                )}
              </div>
            )}

            {singleCtx.mandatory_courses.length === 0 && (singleCtx.available_specializations ?? []).length === 0 ? (
              <p className="text-amber-800 bg-amber-50 border border-amber-200 rounded p-2.5">
                No curriculum courses mapped yet for {activeStudent.program_code} Sem {activeStudent.current_sem} (
                {activeStudent.scheme_batch ?? ''} Scheme). Map courses in <strong>Academics → Curricula</strong> first.
              </p>
            ) : singleCtx.mandatory_courses.length === 0 ? null : (
              <div className="divide-y divide-slate-100 border border-slate-200 rounded-md">
                {singleCtx.mandatory_courses.map((c) => (
                  <div key={c.course_id} className="px-3 py-2 flex items-center justify-between bg-emerald-50/30">
                    <div>
                      <span className="font-mono font-bold text-slate-900">{c.course_code}</span>
                      <span className="ml-2 text-slate-700">{c.course_title}</span>
                      <span className="ml-2 rounded bg-emerald-100 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-800">
                        Auto · {c.course_type}
                      </span>
                    </div>
                    <span className="font-mono text-slate-600">{c.credits} Cr</span>
                  </div>
                ))}
              </div>
            )}

            {singleCtx.lateral_courses.length > 0 && (
              <div className="space-y-1.5">
                <h4 className="font-bold text-indigo-900">Additional Lateral Entry Subjects (Auto-Assigned)</h4>
                <div className="divide-y divide-slate-100 border border-indigo-200 rounded-md">
                  {singleCtx.lateral_courses.map((c) => (
                    <div key={c.course_id} className="px-3 py-2 flex items-center justify-between bg-indigo-50/40">
                      <span>
                        <strong className="font-mono">{c.course_code}</strong> — {c.course_title}
                      </span>
                      <span className="font-mono text-slate-600">{c.credits} Cr</span>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {(singleCtx.pe_courses.length > 0 || singleCtx.oe_courses.length > 0) && (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3 pt-1">
                {singleCtx.pe_courses.length > 0 && (
                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">2A. Professional Elective (PE)</label>
                    <select
                      value={pickedPeId}
                      onChange={(e) => onPickedPeChange(e.target.value)}
                      className="w-full rounded border border-slate-300 bg-white px-2.5 py-1.5"
                    >
                      <option value="">-- Select Approved PE --</option>
                      {singleCtx.pe_courses.map((p) => (
                        <option key={p.course_id} value={p.course_id}>
                          {p.course_code} — {p.course_title} ({p.credits} Cr)
                        </option>
                      ))}
                    </select>
                  </div>
                )}
                {singleCtx.oe_courses.length > 0 && (
                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">2B. Open Elective (OE)</label>
                    <select
                      value={pickedOeId}
                      onChange={(e) => onPickedOeChange(e.target.value)}
                      className="w-full rounded border border-slate-300 bg-white px-2.5 py-1.5"
                    >
                      <option value="">-- Select Approved OE --</option>
                      {singleCtx.oe_courses.map((o) => (
                        <option key={o.course_id} value={o.course_id}>
                          {o.course_code} [{o.branch_code}] — {o.course_title} ({o.credits} Cr)
                        </option>
                      ))}
                    </select>
                  </div>
                )}
              </div>
            )}
          </div>
        ))}
    </div>
  )
}
