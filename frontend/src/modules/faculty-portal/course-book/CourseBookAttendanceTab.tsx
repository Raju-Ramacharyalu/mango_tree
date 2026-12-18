import { CalendarCheck2, Clock, Download, Edit2, Search, Trash2, Users } from 'lucide-react'
import { cn } from '@/utils/cn'
import {
  NEXT_STATUS,
  PERIOD_SLOTS,
  STATUS_STYLE,
  type AttendanceSessionRow,
  type AttStatus,
  type CumulativeAttendanceRow,
  type LessonPlanRow,
  type RosterStudent,
  type SessionType,
} from './types'

interface Props {
  sectionName: string
  attView: 'TAKE' | 'REGISTER'
  onAttViewChange: (v: 'TAKE' | 'REGISTER') => void
  minAttPct: number
  condAttPct: number
  shortageCount: number
  condonationCount: number
  cumulativeRegister: CumulativeAttendanceRow[]
  onExportRegisterCsv: () => void
  editingSessionId: string | null
  onCancelEdit: () => void
  sessionDate: string
  onSessionDateChange: (v: string) => void
  periodLabel: string
  onPeriodLabelChange: (v: string) => void
  hoursCount: string
  onHoursCountChange: (v: string) => void
  sessionType: SessionType
  onSessionTypeChange: (v: SessionType) => void
  lessonPlans: LessonPlanRow[]
  linkedLessonId: string
  onSelectLinkedLesson: (id: string) => void
  topicCovered: string
  onTopicCoveredChange: (v: string) => void
  markLessonCompleted: boolean
  onMarkLessonCompletedChange: (v: boolean) => void
  roster: RosterStudent[]
  visibleRoster: RosterStudent[]
  loadingRoster: boolean
  rosterSearch: string
  onRosterSearchChange: (v: string) => void
  statusMap: Record<string, AttStatus>
  onToggleStudentStatus: (studentId: string) => void
  onMarkAll: (status: AttStatus) => void
  liveCounts: { present: number; absent: number; condoned: number }
  isSavingAttendance: boolean
  onSaveAttendance: () => void
  sessions: AttendanceSessionRow[]
  loadingSessions: boolean
  onEditSession: (sess: AttendanceSessionRow) => void
  onDeleteSession: (sessionId: string) => void
}

export function CourseBookAttendanceTab({
  sectionName,
  attView,
  onAttViewChange,
  minAttPct,
  condAttPct,
  shortageCount,
  condonationCount,
  cumulativeRegister,
  onExportRegisterCsv,
  editingSessionId,
  onCancelEdit,
  sessionDate,
  onSessionDateChange,
  periodLabel,
  onPeriodLabelChange,
  hoursCount,
  onHoursCountChange,
  sessionType,
  onSessionTypeChange,
  lessonPlans,
  linkedLessonId,
  onSelectLinkedLesson,
  topicCovered,
  onTopicCoveredChange,
  markLessonCompleted,
  onMarkLessonCompletedChange,
  roster,
  visibleRoster,
  loadingRoster,
  rosterSearch,
  onRosterSearchChange,
  statusMap,
  onToggleStudentStatus,
  onMarkAll,
  liveCounts,
  isSavingAttendance,
  onSaveAttendance,
  sessions,
  loadingSessions,
  onEditSession,
  onDeleteSession,
}: Props) {
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="inline-flex rounded-lg border border-slate-300 bg-white p-0.5 text-xs">
          <button
            type="button"
            onClick={() => onAttViewChange('TAKE')}
            className={cn(
              'rounded-md px-3 py-1.5 font-bold transition',
              attView === 'TAKE' ? 'bg-indigo-600 text-white' : 'text-slate-600 hover:text-slate-900'
            )}
          >
            {editingSessionId ? 'Editing Session' : '1-Tap Take Attendance'}
          </button>
          <button
            type="button"
            onClick={() => onAttViewChange('REGISTER')}
            className={cn(
              'rounded-md px-3 py-1.5 font-bold transition',
              attView === 'REGISTER' ? 'bg-indigo-600 text-white' : 'text-slate-600 hover:text-slate-900'
            )}
          >
            Register &amp; Shortage ({shortageCount} &lt;{condAttPct}%)
          </button>
        </div>

        {attView === 'REGISTER' && cumulativeRegister.length > 0 && (
          <button
            type="button"
            onClick={onExportRegisterCsv}
            className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
          >
            <Download className="h-3.5 w-3.5" /> Export Register / Shortage CSV
          </button>
        )}
      </div>

      {attView === 'TAKE' ? (
        <div className="space-y-3">
          <div className="rounded-xl border border-slate-200 bg-white p-4 space-y-3 text-xs">
            <div className="grid grid-cols-2 md:grid-cols-5 gap-2.5">
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Date</label>
                <input
                  type="date"
                  value={sessionDate}
                  onChange={(e) => onSessionDateChange(e.target.value)}
                  className="w-full rounded border border-slate-300 px-2 py-1.5"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Period / Slot</label>
                <select
                  value={periodLabel}
                  onChange={(e) => onPeriodLabelChange(e.target.value)}
                  className="w-full rounded border border-slate-300 bg-white px-2 py-1.5"
                >
                  {PERIOD_SLOTS.map((p) => (
                    <option key={p} value={p}>
                      {p}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Hours</label>
                <select
                  value={hoursCount}
                  onChange={(e) => onHoursCountChange(e.target.value)}
                  className="w-full rounded border border-slate-300 bg-white px-2 py-1.5"
                >
                  <option value="1">1 Hour</option>
                  <option value="2">2 Hours</option>
                  <option value="3">3 Hours (Lab)</option>
                  <option value="4">4 Hours</option>
                </select>
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Class Type</label>
                <select
                  value={sessionType}
                  onChange={(e) => onSessionTypeChange(e.target.value as SessionType)}
                  className="w-full rounded border border-slate-300 bg-white px-2 py-1.5"
                >
                  <option value="THEORY">Theory</option>
                  <option value="LAB">Laboratory</option>
                  <option value="TUTORIAL">Tutorial</option>
                  <option value="EXTRA">Extra Class</option>
                </select>
              </div>
              <div className="col-span-2 md:col-span-1">
                <label className="block font-semibold text-slate-700 mb-1">Lesson Plan Topic</label>
                <select
                  value={linkedLessonId}
                  onChange={(e) => onSelectLinkedLesson(e.target.value)}
                  className="w-full rounded border border-slate-300 bg-white px-2 py-1.5"
                >
                  <option value="">-- Optional link --</option>
                  {lessonPlans.map((lp) => (
                    <option key={lp.id} value={lp.id}>
                      {lp.is_completed ? '✓ ' : ''}M{lp.module_number}·S{lp.session_number}: {lp.topic_title.slice(0, 32)}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-3">
              <input
                type="text"
                placeholder="Topic taught in this class (shown to students in their Live Attendance log)..."
                value={topicCovered}
                onChange={(e) => onTopicCoveredChange(e.target.value)}
                className="flex-1 min-w-[220px] rounded border border-slate-300 px-2.5 py-1.5"
              />
              {linkedLessonId && (
                <label className="inline-flex items-center gap-1.5 font-semibold text-emerald-800">
                  <input
                    type="checkbox"
                    checked={markLessonCompleted}
                    onChange={(e) => onMarkLessonCompletedChange(e.target.checked)}
                    className="rounded border-emerald-400 text-emerald-600"
                  />
                  Mark topic completed
                </label>
              )}
            </div>
          </div>

          <div className="rounded-xl border border-slate-200 bg-white p-3 flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="flex flex-wrap items-center gap-2">
              <span className="rounded-full bg-emerald-100 text-emerald-800 px-2.5 py-0.5 font-extrabold">
                Present: {liveCounts.present}
              </span>
              <span className="rounded-full bg-red-100 text-red-800 px-2.5 py-0.5 font-extrabold">
                Absent: {liveCounts.absent}
              </span>
              {liveCounts.condoned > 0 && (
                <span className="rounded-full bg-amber-100 text-amber-900 px-2.5 py-0.5 font-extrabold">
                  Condoned/Med: {liveCounts.condoned}
                </span>
              )}
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <div className="relative">
                <Search className="h-3.5 w-3.5 text-slate-400 absolute left-2 top-2" />
                <input
                  type="text"
                  placeholder="Filter USN/name..."
                  value={rosterSearch}
                  onChange={(e) => onRosterSearchChange(e.target.value)}
                  className="rounded border border-slate-300 pl-7 pr-2 py-1 text-xs w-40"
                />
              </div>
              <button
                type="button"
                onClick={() => onMarkAll('PRESENT')}
                className="rounded border border-emerald-300 bg-emerald-50 px-2.5 py-1 font-semibold text-emerald-800 hover:bg-emerald-100"
              >
                All Present
              </button>
              <button
                type="button"
                onClick={() => onMarkAll('ABSENT')}
                className="rounded border border-red-300 bg-red-50 px-2.5 py-1 font-semibold text-red-700 hover:bg-red-100"
              >
                All Absent
              </button>
            </div>
          </div>

          {loadingRoster ? (
            <div className="py-8 text-center text-xs text-slate-500">Loading section student roster...</div>
          ) : roster.length === 0 ? (
            <div className="rounded-xl border border-dashed border-slate-300 bg-white p-8 text-center text-xs text-slate-500 space-y-1">
              <Users className="h-7 w-7 text-slate-300 mx-auto" />
              <p className="font-bold text-slate-700">No Students Allotted to Section {sectionName}</p>
              <p>
                Ask your HOD to allot students under{' '}
                <strong>Department Desk (HOD) → Section &amp; Faculty Allocations → Student → Section Allotment</strong>.
              </p>
            </div>
          ) : (
            <>
              <p className="text-[11px] text-slate-500 px-1">
                Tap any student card to cycle: <strong>Present (P)</strong> → <strong>Absent (A)</strong> →{' '}
                <strong>Condoned (C)</strong> → <strong>Medical/Duty (M)</strong>.
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
                {visibleRoster.map((s) => {
                  const st = statusMap[s.student_id] ?? 'PRESENT'
                  const meta = STATUS_STYLE[st]
                  return (
                    <button
                      key={s.student_id}
                      type="button"
                      title={`Next: ${STATUS_STYLE[NEXT_STATUS[st]].label}`}
                      onClick={() => onToggleStudentStatus(s.student_id)}
                      className={cn(
                        'text-left rounded-xl border p-3 flex items-center justify-between gap-2 transition select-none',
                        st === 'ABSENT'
                          ? 'border-red-300 bg-red-50/70'
                          : st === 'PRESENT'
                            ? 'border-slate-200 bg-white hover:border-indigo-300'
                            : 'border-amber-300 bg-amber-50/50'
                      )}
                    >
                      <div className="min-w-0">
                        <p className="font-mono text-xs font-extrabold text-slate-900 flex flex-wrap items-center gap-1">
                          <span>{s.usn}</span>
                          {s.home_program_code && (
                            <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[9px] font-bold text-slate-700">
                              {s.home_program_code}
                            </span>
                          )}
                          {s.course_slot_type && s.course_slot_type !== 'CORE' && (
                            <span className="rounded bg-violet-100 px-1.5 py-0.5 text-[9px] font-bold text-violet-800">
                              {s.course_slot_type.replace('_', ' ')}
                            </span>
                          )}
                        </p>
                        <p className="text-[11px] text-slate-600 truncate">{s.full_name}</p>
                      </div>
                      <span className={cn('rounded-lg border px-2.5 py-1 text-xs font-extrabold shrink-0', meta.cls)}>
                        {meta.short} · {meta.label}
                      </span>
                    </button>
                  )
                })}
              </div>

              <div className="sticky bottom-3 z-20 rounded-xl border border-indigo-200 bg-white/95 backdrop-blur px-4 py-3 shadow-md flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-semibold text-slate-700">
                  {sessionDate} · {periodLabel} ({hoursCount} hr) ·{' '}
                  <strong className="text-emerald-700">{liveCounts.present}P</strong> /{' '}
                  <strong className="text-red-700">{liveCounts.absent}A</strong>
                </span>
                <div className="flex items-center gap-2">
                  {editingSessionId && (
                    <button
                      type="button"
                      onClick={onCancelEdit}
                      className="rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700"
                    >
                      Cancel Edit
                    </button>
                  )}
                  <button
                    type="button"
                    disabled={isSavingAttendance}
                    onClick={onSaveAttendance}
                    className="inline-flex items-center gap-1.5 rounded-md bg-indigo-600 px-4 py-2 text-xs font-bold text-white hover:bg-indigo-700 disabled:opacity-40"
                  >
                    <CalendarCheck2 className="h-4 w-4" />
                    {isSavingAttendance
                      ? 'Saving Attendance...'
                      : editingSessionId
                        ? 'Update Attendance Session'
                        : 'Save Attendance Session'}
                  </button>
                </div>
              </div>
            </>
          )}
        </div>
      ) : (
        <div className="space-y-4">
          <div className="grid grid-cols-3 gap-2.5 text-xs">
            <div className="rounded-xl border border-emerald-200 bg-emerald-50/60 p-3">
              <p className="text-[10px] font-bold uppercase text-emerald-700">Safe (≥{minAttPct}%)</p>
              <p className="text-xl font-extrabold text-emerald-900">
                {cumulativeRegister.filter((r) => r.tier === 'SAFE').length}
              </p>
            </div>
            <div className="rounded-xl border border-amber-200 bg-amber-50/70 p-3">
              <p className="text-[10px] font-bold uppercase text-amber-800">
                Condonation ({condAttPct}–{Math.max(condAttPct, minAttPct - 1)}%)
              </p>
              <p className="text-xl font-extrabold text-amber-900">{condonationCount}</p>
            </div>
            <div className="rounded-xl border border-red-200 bg-red-50/70 p-3">
              <p className="text-[10px] font-bold uppercase text-red-700">Shortage (&lt;{condAttPct}%)</p>
              <p className="text-xl font-extrabold text-red-700">{shortageCount}</p>
            </div>
          </div>

          <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
            <div className="px-4 py-2.5 bg-slate-50 border-b border-slate-200 text-xs font-bold text-slate-800">
              Cumulative Attendance Register ({cumulativeRegister.length} Students)
            </div>
            <div className="overflow-x-auto max-h-80">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50/80 border-b border-slate-200 text-slate-600 sticky top-0">
                  <tr>
                    <th className="px-3 py-2">USN</th>
                    <th className="px-3 py-2">Student Name</th>
                    <th className="px-3 py-2 text-center">Attended / Cond.</th>
                    <th className="px-3 py-2 text-center">%</th>
                    <th className="px-3 py-2 text-right">SEE Eligibility</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {cumulativeRegister.map((r) => (
                    <tr key={r.student_id} className={r.tier === 'SHORTAGE' ? 'bg-red-50/40' : ''}>
                      <td className="px-3 py-2 font-mono font-bold text-slate-900">{r.usn}</td>
                      <td className="px-3 py-2 text-slate-700">{r.full_name}</td>
                      <td className="px-3 py-2 text-center font-mono">
                        {r.attended} / {r.conducted} hr
                      </td>
                      <td className="px-3 py-2 text-center font-extrabold">{r.pct.toFixed(1)}%</td>
                      <td className="px-3 py-2 text-right">
                        <span
                          className={cn(
                            'rounded-full px-2 py-0.5 text-[10px] font-bold',
                            r.tier === 'SAFE'
                              ? 'bg-emerald-100 text-emerald-800'
                              : r.tier === 'CONDONATION'
                                ? 'bg-amber-100 text-amber-900'
                                : 'bg-red-100 text-red-800'
                          )}
                        >
                          {r.tier === 'SAFE' ? 'ELIGIBLE' : r.tier}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
            <div className="px-4 py-2.5 bg-slate-50 border-b border-slate-200 text-xs font-bold text-slate-800">
              Conducted Class Sessions ({sessions.length})
            </div>
            {loadingSessions ? (
              <p className="p-4 text-xs text-slate-500 text-center">Loading sessions...</p>
            ) : sessions.length === 0 ? (
              <p className="p-6 text-xs text-slate-500 text-center">No attendance sessions recorded yet.</p>
            ) : (
              <div className="divide-y divide-slate-100 text-xs">
                {sessions.map((s) => (
                  <div key={s.id} className="px-4 py-2.5 flex flex-wrap items-center justify-between gap-2">
                    <div className="min-w-0">
                      <p className="font-bold text-slate-900 flex items-center gap-1.5">
                        <Clock className="h-3.5 w-3.5 text-indigo-500" />
                        {s.session_date} · {s.period_label} ({s.hours_count} hr · {s.session_type})
                      </p>
                      <p className="text-[11px] text-slate-600 truncate">
                        {s.topic_covered || 'No topic recorded'} —{' '}
                        <strong className="text-emerald-700">{s.present_count}P</strong> /{' '}
                        <strong className="text-red-700">{s.absent_count}A</strong>
                      </p>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => onEditSession(s)}
                        className="inline-flex items-center gap-1 rounded border border-slate-300 bg-white px-2 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-50"
                      >
                        <Edit2 className="h-3 w-3" /> Edit
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          if (window.confirm(`Delete attendance session ${s.session_date} (${s.period_label})?`)) {
                            onDeleteSession(s.id)
                          }
                        }}
                        className="p-1 rounded text-slate-400 hover:text-red-600 hover:bg-red-50"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  )
}
