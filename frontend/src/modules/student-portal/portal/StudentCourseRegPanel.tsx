import { AlertTriangle, CheckCircle2, ClipboardCheck, Printer, Sparkles } from 'lucide-react'
import { getCurrentDefaultAcademicYear } from '@/services/institutionPolicy'
import { printOfficialCourseRegistrationForms } from '@/modules/front-office/courseRegPrint'
import type { StudentCourseRegContext } from './types'

interface Props {
  institutionId: string
  institutionName?: string
  currentSem?: number
  courseRegCtx: StudentCourseRegContext | undefined
  courseRegLoadError: unknown
  regNotice: string | null
  regError: string | null
  selectedSpec1Id: string
  selectedSpec2Id: string
  selectedPeId: string
  selectedOeId: string
  onSelectedSpec1Change: (v: string) => void
  onSelectedSpec2Change: (v: string) => void
  onSelectedPeChange: (v: string) => void
  onSelectedOeChange: (v: string) => void
  isSubmitting: boolean
  onSubmit: () => void
}

export function StudentCourseRegPanel({
  institutionId,
  institutionName,
  currentSem,
  courseRegCtx,
  courseRegLoadError,
  regNotice,
  regError,
  selectedSpec1Id,
  selectedSpec2Id,
  selectedPeId,
  selectedOeId,
  onSelectedSpec1Change,
  onSelectedSpec2Change,
  onSelectedPeChange,
  onSelectedOeChange,
  isSubmitting,
  onSubmit,
}: Props) {
  const win = courseRegCtx?.active_window ?? null
  const regStu = courseRegCtx?.student
  const submitted = Boolean(courseRegCtx?.has_submitted)
  const mandatory = courseRegCtx?.mandatory_courses ?? []
  const lateral = courseRegCtx?.lateral_courses ?? []
  const peList = courseRegCtx?.pe_courses ?? []
  const oeList = courseRegCtx?.oe_courses ?? []
  const submittedList = courseRegCtx?.submitted_courses ?? []

  const handleDownloadCopy = () => {
    if (!institutionId || !regStu || submittedList.length === 0) return
    printOfficialCourseRegistrationForms({
      institutionId,
      institutionName,
      academicYear: courseRegCtx?.target_academic_year || getCurrentDefaultAcademicYear(),
      term: courseRegCtx?.target_term || 'ODD',
      items: [{ student: regStu, courses: submittedList }],
    })
  }

  return (
    <div className="space-y-3">
      {regNotice && (
        <div className="rounded-2xl bg-emerald-50 border border-emerald-200 p-3 text-xs text-emerald-900 font-semibold flex items-start gap-2">
          <CheckCircle2 className="h-4 w-4 text-emerald-600 shrink-0 mt-0.5" />
          <span>{regNotice}</span>
        </div>
      )}
      {(regError || Boolean(courseRegLoadError)) && (
        <div className="rounded-2xl bg-red-50 border border-red-200 p-3 text-xs text-red-700 font-semibold flex items-start gap-2">
          <AlertTriangle className="h-4 w-4 text-red-600 shrink-0 mt-0.5" />
          <span>
            {regError ||
              (courseRegLoadError instanceof Error
                ? courseRegLoadError.message
                : typeof (courseRegLoadError as { message?: unknown })?.message === 'string'
                  ? String((courseRegLoadError as { message: string }).message)
                  : 'Unable to load course registration window')}
          </span>
        </div>
      )}

      {submitted ? (
        <div className="rounded-2xl bg-white border border-emerald-200 p-4 space-y-3 shadow-xs">
          <div className="flex items-start justify-between gap-2">
            <div>
              <p className="text-xs font-extrabold text-emerald-800 flex items-center gap-1.5">
                <CheckCircle2 className="h-4 w-4" />
                Semester {currentSem} Course Registration Completed
              </p>
              <p className="text-[11px] text-slate-500 mt-0.5">
                AY {courseRegCtx?.target_academic_year} ({courseRegCtx?.target_term}) · {submittedList.length} Courses
              </p>
            </div>
            <button
              type="button"
              onClick={handleDownloadCopy}
              className="inline-flex items-center gap-1 rounded-xl bg-amber-500 px-3 py-1.5 text-[11px] font-bold text-white hover:bg-amber-600 shrink-0"
            >
              <Printer className="h-3.5 w-3.5" /> Download Copy
            </button>
          </div>

          <div className="divide-y divide-slate-100 border border-slate-200 rounded-xl text-xs">
            {submittedList.map((c) => (
              <div key={c.course_id} className="px-3 py-2 flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <span className="font-mono font-bold text-slate-900">{c.course_code}</span>
                  <span className="ml-1.5 rounded bg-slate-100 px-1.5 py-0.2 text-[9px] font-semibold text-slate-600">
                    {c.course_type}
                  </span>
                  <p className="text-[10px] text-slate-500 truncate">{c.course_title}</p>
                </div>
                <span className="font-mono font-semibold text-slate-700 shrink-0">{c.credits} Cr</span>
              </div>
            ))}
          </div>
        </div>
      ) : courseRegCtx?.status_block_reason ? (
        <div className="rounded-2xl bg-amber-50 border border-amber-300 p-4 text-xs text-amber-950 flex items-start gap-2.5">
          <AlertTriangle className="h-4 w-4 text-amber-700 shrink-0 mt-0.5" />
          <div>
            <p className="font-bold">Academic Status: {courseRegCtx.enrollment_status}</p>
            <p className="mt-1">{courseRegCtx.status_block_reason}</p>
          </div>
        </div>
      ) : !win ? (
        <div className="rounded-2xl bg-white border border-slate-200 p-6 text-center space-y-1.5">
          <ClipboardCheck className="h-7 w-7 text-slate-300 mx-auto" />
          <p className="text-xs font-bold text-slate-800">No Open Course Registration Window</p>
          <p className="text-[11px] text-slate-500">
            When COE triggers Course Registration for Semester {currentSem}, your mandatory courses and elective
            dropdowns will appear here automatically.
          </p>
        </div>
      ) : (
        <div className="rounded-2xl bg-white border border-amber-300 p-4 space-y-3.5 shadow-xs">
          <div className="rounded-xl bg-red-50 border border-red-200 p-3 text-xs text-red-900">
            <p className="font-extrabold">{win.title}</p>
            {win.closes_at && <p className="text-[11px] font-semibold mt-0.5">Deadline: {win.closes_at.slice(0, 10)}</p>}
            {win.instructions && <p className="text-[11px] mt-1 text-red-800">{win.instructions}</p>}
          </div>

          {(courseRegCtx?.available_specializations ?? []).length > 0 && (
            <div className="space-y-2 rounded-xl border border-indigo-200 bg-indigo-50/40 p-3 text-xs">
              <p className="text-[11px] font-extrabold uppercase text-indigo-900">Choose Your Specialization Track *</p>
              <select
                value={selectedSpec1Id}
                onChange={(e) => onSelectedSpec1Change(e.target.value)}
                className="w-full rounded-xl border border-indigo-300 bg-white px-3 py-2 text-xs font-semibold text-slate-900"
              >
                <option value="">-- Select Primary Specialization --</option>
                {(courseRegCtx?.available_specializations ?? []).map((sp) => (
                  <option key={sp.id} value={sp.id}>
                    {sp.name}
                  </option>
                ))}
              </select>
              {courseRegCtx?.allow_dual_specialization && (
                <select
                  value={selectedSpec2Id}
                  onChange={(e) => onSelectedSpec2Change(e.target.value)}
                  className="w-full rounded-xl border border-indigo-200 bg-white px-3 py-2 text-xs font-semibold text-slate-900"
                >
                  <option value="">-- Optional: 2nd Specialization (Dual Spec) --</option>
                  {(courseRegCtx?.available_specializations ?? [])
                    .filter((sp) => sp.id !== selectedSpec1Id)
                    .map((sp) => (
                      <option key={sp.id} value={sp.id}>
                        {sp.name}
                      </option>
                    ))}
                </select>
              )}
              {selectedSpec1Id && (
                <div className="divide-y divide-indigo-100 border border-indigo-200 rounded-xl bg-white">
                  {(courseRegCtx?.specialization_courses ?? [])
                    .filter(
                      (sc) =>
                        sc.specialization_id === selectedSpec1Id ||
                        (courseRegCtx?.allow_dual_specialization &&
                          selectedSpec2Id &&
                          sc.specialization_id === selectedSpec2Id)
                    )
                    .map((sc) => (
                      <div key={sc.course_id} className="px-3 py-2 flex items-center justify-between gap-2">
                        <div className="min-w-0">
                          <span className="font-mono font-bold text-indigo-950">{sc.course_code}</span>
                          <span className="ml-1.5 rounded bg-indigo-100 px-1.5 py-0.2 text-[9px] font-bold text-indigo-800">
                            {sc.specialization_name}
                          </span>
                          <p className="text-[10px] text-slate-600 truncate">{sc.course_title}</p>
                        </div>
                        <span className="font-mono text-[11px] text-slate-600 shrink-0">{sc.credits} Cr</span>
                      </div>
                    ))}
                </div>
              )}
            </div>
          )}

          <div className="space-y-1.5">
            <p className="text-[11px] font-extrabold uppercase text-slate-700">
              1. Common Mandatory Courses (Auto-Selected · {mandatory.length + lateral.length})
            </p>
            <div className="divide-y divide-slate-100 border border-slate-200 rounded-xl text-xs">
              {[...mandatory, ...lateral].map((c) => (
                <div key={c.course_id} className="px-3 py-2 flex items-center justify-between gap-2 bg-emerald-50/30">
                  <div className="min-w-0">
                    <span className="font-mono font-bold text-slate-900">{c.course_code}</span>
                    <span className="ml-1.5 rounded bg-emerald-100 px-1.5 py-0.2 text-[9px] font-bold text-emerald-800">
                      {c.course_type}
                    </span>
                    <p className="text-[10px] text-slate-600 truncate">{c.course_title}</p>
                  </div>
                  <span className="font-mono text-[11px] text-slate-600 shrink-0">{c.credits} Cr</span>
                </div>
              ))}
            </div>
          </div>

          {peList.length > 0 && (
            <div className="space-y-1 text-xs">
              <label className="block font-extrabold text-slate-800">2. Select Professional Elective (PE) *</label>
              <select
                value={selectedPeId}
                onChange={(e) => onSelectedPeChange(e.target.value)}
                className="w-full rounded-xl border border-amber-300 bg-amber-50/30 px-3 py-2 text-xs font-semibold text-slate-900"
              >
                <option value="">-- Choose Approved Professional Elective --</option>
                {peList.map((p) => (
                  <option key={p.course_id} value={p.course_id}>
                    {p.course_code} — {p.course_title} ({p.credits} Cr)
                  </option>
                ))}
              </select>
            </div>
          )}

          {oeList.length > 0 && (
            <div className="space-y-1 text-xs">
              <label className="block font-extrabold text-slate-800">
                {peList.length > 0 ? '3' : '2'}. Select Open Elective (OE) *
              </label>
              <select
                value={selectedOeId}
                onChange={(e) => onSelectedOeChange(e.target.value)}
                className="w-full rounded-xl border border-amber-300 bg-amber-50/30 px-3 py-2 text-xs font-semibold text-slate-900"
              >
                <option value="">-- Choose Approved Open Elective --</option>
                {oeList.map((o) => (
                  <option key={o.course_id} value={o.course_id}>
                    {o.course_code} [{o.branch_code}] — {o.course_title} ({o.credits} Cr)
                  </option>
                ))}
              </select>
            </div>
          )}

          <button
            type="button"
            disabled={
              isSubmitting ||
              (Boolean(courseRegCtx?.requires_specialization) && !selectedSpec1Id) ||
              (peList.length > 0 && !selectedPeId) ||
              (oeList.length > 0 && !selectedOeId)
            }
            onClick={onSubmit}
            className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-indigo-600 px-4 py-2.5 text-xs font-extrabold text-white hover:bg-indigo-700 disabled:opacity-40"
          >
            <Sparkles className="h-4 w-4" />
            {isSubmitting ? 'Submitting Registration...' : 'Confirm & Submit Course Registration'}
          </button>
        </div>
      )}
    </div>
  )
}
