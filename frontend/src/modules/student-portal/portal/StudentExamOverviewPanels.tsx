import { AlertTriangle, Calendar, CheckCircle2, MapPin, Printer } from 'lucide-react'
import type { StudentPortalSnapshot } from '@/types/operations'
import { cn } from '@/utils/cn'
import { fmtPortalSession, type ExamApplyCourseItem } from './types'

export function StudentExamsPanel({ snapshot }: { snapshot: StudentPortalSnapshot }) {
  const stu = snapshot.student
  const upcomingCycle = snapshot.upcoming_cycle ?? null
  const courses = snapshot.registered_courses ?? []

  return (
    <div className="space-y-2.5">
      {!upcomingCycle || courses.length === 0 ? (
        <div className="rounded-2xl bg-white border border-slate-200 p-6 text-center space-y-1.5">
          <Calendar className="h-7 w-7 text-slate-300 mx-auto" />
          <p className="text-xs font-bold text-slate-800">
            No Upcoming Exams Scheduled for Semester {stu?.current_sem ?? ''}
          </p>
          <p className="text-[11px] text-slate-500">
            Your upcoming timetable and hall seat will appear here once COE opens your Semester{' '}
            {stu?.current_sem ?? ''} exam registration and publishes seating. View past exam records under{' '}
            <strong>Results</strong>.
          </p>
        </div>
      ) : (
        <>
          <div className="rounded-xl bg-[#1a1c4b] text-white px-3.5 py-2 text-xs flex items-center justify-between">
            <span className="font-bold truncate">{upcomingCycle.name}</span>
            <span className="font-mono text-[10px] text-amber-300 shrink-0 ml-2">{upcomingCycle.code}</span>
          </div>
          {courses.map((c) => {
            const noHallSeat = Boolean(c.is_online_exempt || c.is_cie_only)
            return (
              <div key={c.course_id} className="rounded-2xl bg-white border border-slate-200 p-3.5 space-y-1.5 shadow-xs">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <span className="font-mono text-xs font-bold text-indigo-800">{c.course_code}</span>
                    <p className="text-xs font-semibold text-slate-900">{c.course_title}</p>
                  </div>
                  {c.is_omr_exam && (
                    <span className="rounded-full bg-purple-100 text-purple-800 px-2 py-0.5 text-[9px] font-bold">
                      OMR
                    </span>
                  )}
                  {c.is_online_exempt && (
                    <span className="rounded-full bg-amber-100 text-amber-900 px-2 py-0.5 text-[9px] font-bold">
                      ONLINE
                    </span>
                  )}
                  {!c.is_online_exempt && c.is_cie_only && (
                    <span className="rounded-full bg-slate-100 text-slate-700 px-2 py-0.5 text-[9px] font-bold">
                      CIE-ONLY
                    </span>
                  )}
                </div>
                <div className="flex flex-wrap items-center justify-between gap-2 pt-1.5 border-t border-slate-100 text-[11px]">
                  <span className="inline-flex items-center gap-1 text-slate-600">
                    <Calendar className="h-3.5 w-3.5 text-amber-500" />
                    {noHallSeat
                      ? 'No Written SEE Exam'
                      : c.exam_date
                        ? `${c.exam_date} · ${fmtPortalSession(c.session_code, c.start_time, c.end_time)}`
                        : 'Date TBA'}
                  </span>
                  <span
                    className={cn(
                      'inline-flex items-center gap-1 font-bold',
                      noHallSeat ? 'text-slate-500' : 'text-emerald-700'
                    )}
                  >
                    <MapPin className="h-3.5 w-3.5" />
                    {noHallSeat
                      ? 'Exempt from Seating'
                      : c.room_number
                        ? `Rm ${c.room_number} · Seat ${c.seat_label ?? ''}`
                        : 'Seat Pending'}
                  </span>
                </div>
              </div>
            )
          })}
        </>
      )}
    </div>
  )
}

export function StudentHallTicketPanel({
  snapshot,
  onPrintHallTicket,
  unappliedArrears = [],
  openCycleCode,
  onOpenExamApply,
  onOpenChallans,
}: {
  snapshot: StudentPortalSnapshot
  onPrintHallTicket: () => void
  unappliedArrears?: ExamApplyCourseItem[]
  openCycleCode?: string | null
  onOpenExamApply?: () => void
  onOpenChallans?: () => void
}) {
  const stu = snapshot.student
  const upcomingCycle = snapshot.upcoming_cycle ?? null
  const isChallanPendingHold = Boolean(
    snapshot.hall_ticket?.status === 'WITHHELD' &&
      (snapshot.hall_ticket.withheld_reason ?? '').toLowerCase().includes('challan')
  )

  return (
    <div className="space-y-3">
      {unappliedArrears.length > 0 && (
        <div className="rounded-2xl border-2 border-amber-300 bg-amber-50 p-4 text-xs text-amber-950 space-y-2.5 shadow-xs">
          <div className="flex items-start gap-2">
            <AlertTriangle className="h-4 w-4 text-amber-700 shrink-0 mt-0.5" />
            <div className="space-y-1 flex-1">
              <p className="font-extrabold">
                {unappliedArrears.length} Pending Arrear Subject{unappliedArrears.length > 1 ? 's' : ''} Not Included on
                Your Hall Ticket
              </p>
              <p className="text-[11px] text-amber-900">
                Regular subjects are auto-approved, but Arrear subjects are <strong>not</strong> auto-approved. Apply
                and pay the Arrear Exam Fee to add them to your {openCycleCode || upcomingCycle?.code || 'exam'} Hall
                Ticket:
              </p>
              <div className="flex flex-wrap gap-1.5 pt-1">
                {unappliedArrears.map((a) => (
                  <span
                    key={a.course_id}
                    className="rounded-md border border-amber-300 bg-white px-2 py-0.5 font-mono text-[10px] font-bold text-amber-950"
                  >
                    {a.course_code} · S{a.semester_number} (Att #{a.attempt_number})
                  </span>
                ))}
              </div>
            </div>
          </div>
          {onOpenExamApply && openCycleCode && (
            <button
              type="button"
              onClick={onOpenExamApply}
              className="w-full inline-flex items-center justify-center gap-1.5 rounded-xl bg-[#1a1c4b] px-4 py-2 text-xs font-extrabold text-white hover:bg-slate-900"
            >
              Apply &amp; Pay Arrear Exam Fees ({openCycleCode}) →
            </button>
          )}
        </div>
      )}

      <div className="rounded-2xl bg-white border border-slate-200 p-4 space-y-3">
        {!snapshot.hall_ticket ? (
          <p className="text-xs text-slate-500 text-center py-6">
            No active exam Hall Ticket issued for Semester {stu?.current_sem ?? ''} yet.
          </p>
        ) : snapshot.hall_ticket.status === 'ISSUED' ? (
          <>
            <div className="flex items-center gap-2 text-emerald-700 text-xs font-bold">
              <CheckCircle2 className="h-4 w-4" />
              Hall Ticket Issued &amp; Ready ({upcomingCycle?.code ?? snapshot.cycle?.code})
            </div>
            <div className="rounded-xl bg-amber-50/60 border border-amber-200 p-3 text-xs space-y-1">
              <p>
                <strong>Ticket No:</strong> <span className="font-mono">{snapshot.hall_ticket.ticket_number}</span>
              </p>
              <p>
                <strong>Verify Code:</strong>{' '}
                <span className="font-mono">{snapshot.hall_ticket.verification_code}</span>
              </p>
              <p>
                <strong>Eligible Subjects:</strong> {snapshot.hall_ticket.eligible_course_count}
              </p>
            </div>
            <button
              type="button"
              onClick={onPrintHallTicket}
              className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-amber-500 px-4 py-2.5 text-xs font-bold text-white hover:bg-amber-600"
            >
              <Printer className="h-4 w-4" /> Download / Print A4 Hall Ticket
            </button>
          </>
        ) : (
          <div className="rounded-xl bg-amber-50 border border-amber-200 p-4 text-xs text-amber-900 space-y-3">
            <div className="flex items-start gap-2">
              <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
              <div>
                <p className="font-bold">Hall Ticket {snapshot.hall_ticket.status}</p>
                <p className="mt-1">{snapshot.hall_ticket.withheld_reason || 'Contact COE / Accounts Desk.'}</p>
              </div>
            </div>
            {isChallanPendingHold && onOpenChallans && (
              <button
                type="button"
                onClick={onOpenChallans}
                className="w-full inline-flex items-center justify-center gap-1.5 rounded-xl bg-indigo-600 px-4 py-2 text-xs font-extrabold text-white hover:bg-indigo-700"
              >
                Open Fee Challans &amp; Submit UTR Now →
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  )
}

export function StudentSubjectsPanel({ snapshot }: { snapshot: StudentPortalSnapshot }) {
  const stu = snapshot.student
  const currentSubjects = snapshot.current_subjects ?? []

  return (
    <div className="rounded-2xl bg-white border border-slate-200 p-4 space-y-2.5">
      <div className="flex items-center justify-between">
        <h3 className="text-xs font-extrabold uppercase tracking-wide text-slate-700">
          Semester {stu?.current_sem ?? ''} Registered Subjects ({currentSubjects.length})
        </h3>
        {currentSubjects[0] && (
          <span className="rounded bg-indigo-50 px-2 py-0.5 text-[10px] font-bold text-indigo-800">
            AY {currentSubjects[0].academic_year} · {currentSubjects[0].term}
          </span>
        )}
      </div>
      {currentSubjects.length === 0 ? (
        <div className="text-center py-5 space-y-1">
          <p className="text-xs font-semibold text-slate-700">
            Semester {stu?.current_sem ?? ''} Course Registration Pending
          </p>
          <p className="text-[11px] text-slate-500">
            Register your Semester {stu?.current_sem ?? ''} courses at{' '}
            <strong>Front Office → Course Registration (Phase 1)</strong>.
          </p>
        </div>
      ) : (
        <ul className="divide-y divide-slate-100 text-xs">
          {currentSubjects.map((c) => (
            <li key={c.course_id} className="py-2 flex items-center justify-between gap-2">
              <div className="min-w-0">
                <div className="flex items-center gap-1.5">
                  <span className="font-mono font-bold text-indigo-900">{c.course_code}</span>
                  <span className="rounded bg-slate-100 px-1.5 py-0.2 text-[9px] font-semibold text-slate-600">
                    {c.course_type}
                  </span>
                </div>
                <p className="text-slate-600 truncate">{c.course_title}</p>
              </div>
              <span className="shrink-0 rounded-full bg-indigo-50 px-2 py-0.5 text-[10px] font-bold text-indigo-700">
                {c.credits} Cr
              </span>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

export function StudentProfilePanel({
  snapshot,
  signedPhotoUrl,
  firstInitial,
}: {
  snapshot: StudentPortalSnapshot
  signedPhotoUrl: string | null
  firstInitial: string
}) {
  const stu = snapshot.student
  if (!stu) return null
  const publishedCycles = snapshot.published_cycles ?? []

  return (
    <div className="rounded-2xl bg-white border border-slate-200 p-5 text-center space-y-3">
      <div className="mx-auto h-20 w-20 rounded-full bg-amber-200 border-2 border-amber-400 overflow-hidden flex items-center justify-center text-2xl font-extrabold text-amber-800">
        {signedPhotoUrl ? (
          <img src={signedPhotoUrl} alt={stu.full_name} className="h-full w-full object-cover" />
        ) : (
          firstInitial
        )}
      </div>
      <div>
        <h3 className="text-base font-extrabold text-slate-900">{stu.full_name}</h3>
        <p className="text-xs font-mono font-bold text-amber-700">{stu.registration_number}</p>
        <p className="text-xs text-slate-500 mt-1">
          {stu.program_name || stu.program_code} · Current Sem {stu.current_sem}
          {stu.section_name ? ` · Sec ${stu.section_name}` : ''}
        </p>
      </div>
      <div className="grid grid-cols-2 gap-2 text-left text-xs pt-2 border-t border-slate-100">
        <div className="rounded-xl bg-slate-50 p-2.5">
          <p className="text-[10px] text-slate-400 uppercase font-semibold">Category</p>
          <p className="font-bold text-slate-800">{stu.student_category}</p>
        </div>
        <div className="rounded-xl bg-slate-50 p-2.5">
          <p className="text-[10px] text-slate-400 uppercase font-semibold">Published Cycles</p>
          <p className="font-bold text-slate-800">{publishedCycles.length}</p>
        </div>
      </div>
    </div>
  )
}
