import { useState } from 'react'
import {
  CalendarCheck2,
  ChevronDown,
  ChevronUp,
  AlertTriangle,
  CheckCircle2,
  Award,
} from 'lucide-react'
import { cn } from '@/utils/cn'

export interface StudentAttendanceLog {
  session_id: string
  session_date: string
  period_label: string
  hours_count: number
  session_type: string
  topic_covered: string | null
  status: 'PRESENT' | 'ABSENT' | 'CONDONED' | 'MEDICAL_DUTY'
}

export interface StudentSubjectAttendance {
  course_id: string
  course_code: string
  course_title: string
  conducted_hours: number
  attended_hours: number
  sessions_count: number
  percentage: number
  eligibility: 'SAFE' | 'CONDONATION' | 'SHORTAGE'
  recent_logs: StudentAttendanceLog[]
}

export interface StudentLiveCieItem {
  course_id: string
  course_code: string
  course_title: string
  academic_year: string
  term: string
  status: string
  max_cie_marks: number
  theory_marks: number
  practical_marks: number
  total_marks: number
  is_absent: boolean
  component_marks: Record<string, string | number> | null
}

export interface StudentLiveAttendanceResponse {
  found: boolean
  semester_number?: number
  overall_conducted_hours: number
  overall_attended_hours: number
  overall_percentage: number | null
  min_attendance_pct?: number
  condonation_attendance_pct?: number
  subjects: StudentSubjectAttendance[]
  cie_marks: StudentLiveCieItem[]
}

function getAttendanceHint(attended: number, conducted: number, minPct: number): string {
  if (conducted <= 0) return 'No classes logged yet.'
  const ratio = Math.min(0.99, Math.max(0.01, minPct / 100))
  const pct = (attended / conducted) * 100
  if (pct < minPct) {
    const needed = Math.max(1, Math.ceil((ratio * conducted - attended - 1e-9) / (1 - ratio)))
    return `Attend next ${needed} consecutive hr${needed === 1 ? '' : 's'} to reach ${minPct}%`
  }
  const margin = Math.floor((attended - ratio * conducted + 1e-9) / ratio)
  if (margin <= 0) return `On the ${minPct}% boundary — do not miss the next class`
  return `Safe margin: can miss up to ${margin} hr${margin === 1 ? '' : 's'} and stay ≥${minPct}%`
}

export function StudentLiveAttendancePanel({
  data,
  isLoading,
  currentSem,
}: {
  data: StudentLiveAttendanceResponse | undefined
  isLoading: boolean
  currentSem: number
}) {
  const [expandedCourseId, setExpandedCourseId] = useState<string | null>(null)
  const [subTab, setSubTab] = useState<'ATTENDANCE' | 'CIE'>('ATTENDANCE')

  if (isLoading) {
    return (
      <div className="rounded-2xl bg-white border border-slate-200 p-6 text-center text-xs text-slate-500">
        Loading live attendance &amp; CIE records...
      </div>
    )
  }

  const subjects = data?.subjects ?? []
  const cieItems = data?.cie_marks ?? []
  const overallPct = data?.overall_percentage ?? null
  const minPct = Number(data?.min_attendance_pct ?? 85)
  const condPct = Number(data?.condonation_attendance_pct ?? 75)

  return (
    <div className="space-y-3">
      {/* Sub-tab Switcher */}
      <div className="grid grid-cols-2 gap-1 rounded-xl bg-amber-50/80 border border-amber-200 p-1 text-xs">
        <button
          type="button"
          onClick={() => setSubTab('ATTENDANCE')}
          className={cn(
            'rounded-lg py-1.5 font-bold transition',
            subTab === 'ATTENDANCE' ? 'bg-amber-500 text-white shadow-xs' : 'text-amber-900'
          )}
        >
          Live Attendance ({subjects.length})
        </button>
        <button
          type="button"
          onClick={() => setSubTab('CIE')}
          className={cn(
            'rounded-lg py-1.5 font-bold transition',
            subTab === 'CIE' ? 'bg-amber-500 text-white shadow-xs' : 'text-amber-900'
          )}
        >
          Internal (CIE) Marks ({cieItems.length})
        </button>
      </div>

      {subTab === 'ATTENDANCE' ? (
        <>
          {/* Overall Attendance KPI Banner */}
          <div
            className={cn(
              'rounded-2xl border p-4 flex items-center justify-between gap-3',
              overallPct === null
                ? 'bg-white border-slate-200'
                : overallPct >= minPct
                  ? 'bg-emerald-50 border-emerald-200'
                  : overallPct >= condPct
                    ? 'bg-amber-50 border-amber-300'
                    : 'bg-red-50 border-red-200'
            )}
          >
            <div>
              <p className="text-[10px] font-bold uppercase tracking-wide text-slate-600">
                Semester {data?.semester_number ?? currentSem} Overall Attendance
              </p>
              <p className="text-2xl font-extrabold text-slate-900 mt-0.5">
                {overallPct !== null ? `${overallPct.toFixed(1)}%` : '—'}
              </p>
              <p className="text-[11px] text-slate-600">
                {data?.overall_attended_hours ?? 0} / {data?.overall_conducted_hours ?? 0} hrs attended
              </p>
            </div>
            <div className="text-right">
              {overallPct === null ? (
                <span className="rounded-full bg-slate-100 px-2.5 py-1 text-[10px] font-bold text-slate-600">
                  No Classes Logged
                </span>
              ) : overallPct >= minPct ? (
                <span className="inline-flex items-center gap-1 rounded-full bg-emerald-600 px-2.5 py-1 text-[10px] font-bold text-white">
                  <CheckCircle2 className="h-3 w-3" /> Safe (≥{minPct}%)
                </span>
              ) : overallPct >= condPct ? (
                <span className="inline-flex items-center gap-1 rounded-full bg-amber-500 px-2.5 py-1 text-[10px] font-bold text-white">
                  <AlertTriangle className="h-3 w-3" /> Condonation Zone
                </span>
              ) : (
                <span className="inline-flex items-center gap-1 rounded-full bg-red-600 px-2.5 py-1 text-[10px] font-bold text-white">
                  <AlertTriangle className="h-3 w-3" /> Shortage Risk (&lt;{condPct}%)
                </span>
              )}
            </div>
          </div>

          {subjects.length === 0 ? (
            <div className="rounded-2xl bg-white border border-slate-200 p-6 text-center space-y-1.5">
              <CalendarCheck2 className="h-7 w-7 text-slate-300 mx-auto" />
              <p className="text-xs font-bold text-slate-800">No Attendance Recorded for Semester {currentSem} Yet</p>
              <p className="text-[11px] text-slate-500">
                Subject-wise live attendance, {minPct}% eligibility tracking, and daily topics will appear here as soon as your
                faculty logs classes in their Course Book.
              </p>
            </div>
          ) : (
            <div className="space-y-2.5">
              {subjects.map((subj) => {
                const isOpen = expandedCourseId === subj.course_id
                const barColor =
                  subj.eligibility === 'SAFE'
                    ? 'bg-emerald-500'
                    : subj.eligibility === 'CONDONATION'
                      ? 'bg-amber-500'
                      : 'bg-red-500'
                return (
                  <div
                    key={subj.course_id}
                    className="rounded-2xl bg-white border border-slate-200 overflow-hidden shadow-xs"
                  >
                    <button
                      type="button"
                      onClick={() => setExpandedCourseId(isOpen ? null : subj.course_id)}
                      className="w-full text-left p-3.5 space-y-2 hover:bg-slate-50/70 transition"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <span className="font-mono text-xs font-extrabold text-indigo-900">{subj.course_code}</span>
                          <p className="text-xs font-semibold text-slate-800 line-clamp-1">{subj.course_title}</p>
                        </div>
                        <div className="text-right shrink-0 flex items-center gap-1.5">
                          <div>
                            <p
                              className={cn(
                                'text-base font-extrabold leading-none',
                                subj.eligibility === 'SAFE'
                                  ? 'text-emerald-700'
                                  : subj.eligibility === 'CONDONATION'
                                    ? 'text-amber-700'
                                    : 'text-red-600'
                              )}
                            >
                              {Number(subj.percentage).toFixed(1)}%
                            </p>
                            <p className="text-[10px] font-mono text-slate-500 mt-0.5">
                              {subj.attended_hours}/{subj.conducted_hours} hr
                            </p>
                          </div>
                          {isOpen ? (
                            <ChevronUp className="h-4 w-4 text-slate-400" />
                          ) : (
                            <ChevronDown className="h-4 w-4 text-slate-400" />
                          )}
                        </div>
                      </div>

                      {/* Progress Bar with 85% Threshold Marker */}
                      <div className="relative h-2 w-full rounded-full bg-slate-100 overflow-hidden">
                        <div
                          className={cn('h-full rounded-full transition-all', barColor)}
                          style={{ width: `${Math.min(100, subj.percentage)}%` }}
                        />
                        <div
                          className="absolute top-0 bottom-0 w-0.5 bg-slate-800/50"
                          style={{ left: `${Math.min(98, Math.max(5, minPct))}%` }}
                          title={`${minPct}% Attendance Eligibility Threshold`}
                        />
                      </div>

                      <p
                        className={cn(
                          'text-[10px] font-semibold',
                          subj.eligibility === 'SAFE'
                            ? 'text-emerald-700'
                            : subj.eligibility === 'CONDONATION'
                              ? 'text-amber-800'
                              : 'text-red-700'
                        )}
                      >
                        {getAttendanceHint(Number(subj.attended_hours), Number(subj.conducted_hours), minPct)}
                      </p>
                    </button>

                    {isOpen && (
                      <div className="border-t border-slate-100 bg-slate-50/70 px-3.5 py-2.5 space-y-1.5">
                        <p className="text-[10px] font-bold uppercase text-slate-500">
                          Class-Wise Log &amp; Topics Covered ({subj.recent_logs.length})
                        </p>
                        <div className="divide-y divide-slate-200/70 max-h-56 overflow-y-auto text-[11px]">
                          {subj.recent_logs.map((log) => (
                            <div key={log.session_id} className="py-1.5 flex items-center justify-between gap-2">
                              <div className="min-w-0">
                                <p className="font-semibold text-slate-800">
                                  {log.session_date} · {log.period_label} ({log.hours_count} hr)
                                </p>
                                <p className="text-[10px] text-slate-500 truncate">
                                  {log.topic_covered || `${log.session_type} class`}
                                </p>
                              </div>
                              <span
                                className={cn(
                                  'rounded-full px-2 py-0.5 text-[10px] font-extrabold shrink-0',
                                  log.status === 'ABSENT'
                                    ? 'bg-red-100 text-red-700'
                                    : log.status === 'PRESENT'
                                      ? 'bg-emerald-100 text-emerald-800'
                                      : 'bg-amber-100 text-amber-900'
                                )}
                              >
                                {log.status === 'MEDICAL_DUTY' ? 'MED/DUTY' : log.status}
                              </span>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                )
              })}
            </div>
          )}
        </>
      ) : (
        /* LIVE INTERNAL (CIE) MARKS PREVIEW */
        <div className="space-y-2.5">
          {cieItems.length === 0 ? (
            <div className="rounded-2xl bg-white border border-slate-200 p-6 text-center space-y-1.5">
              <Award className="h-7 w-7 text-slate-300 mx-auto" />
              <p className="text-xs font-bold text-slate-800">No Internal (CIE) Marks Submitted Yet</p>
              <p className="text-[11px] text-slate-500">
                Your Semester {currentSem} IA-1, IA-2, AAT, and Lab internal marks will appear here once faculty submits
                them for HOD verification.
              </p>
            </div>
          ) : (
            cieItems.map((item) => {
              const scaledEntries = Object.entries(item.component_marks ?? {})
                .filter(([k]) => k.startsWith('__scaled::'))
                .map(([k, v]) => ({ name: k.replace('__scaled::', ''), val: v }))
              const isLow = !item.is_absent && item.max_cie_marks === 50 && Number(item.total_marks) < 20
              return (
                <div
                  key={`${item.course_id}-${item.academic_year}`}
                  className="rounded-2xl bg-white border border-slate-200 p-3.5 space-y-2 shadow-xs"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <span className="font-mono text-xs font-extrabold text-indigo-900">{item.course_code}</span>
                        <span
                          className={cn(
                            'rounded-full px-2 py-0.2 text-[9px] font-bold',
                            item.status === 'APPROVED'
                              ? 'bg-emerald-100 text-emerald-800'
                              : 'bg-blue-100 text-blue-800'
                          )}
                        >
                          {item.status === 'APPROVED' ? 'HOD Verified' : 'Submitted'}
                        </span>
                      </div>
                      <p className="text-xs text-slate-700 font-medium line-clamp-1 mt-0.5">{item.course_title}</p>
                    </div>
                    <div className="text-right shrink-0">
                      <p className={cn('text-lg font-extrabold leading-none', item.is_absent || isLow ? 'text-red-600' : 'text-slate-900')}>
                        {item.is_absent ? 'AB' : item.total_marks}
                        <span className="text-xs font-normal text-slate-400">/{item.max_cie_marks}</span>
                      </p>
                    </div>
                  </div>
                  {scaledEntries.length > 0 && (
                    <div className="flex flex-wrap gap-1.5 pt-1.5 border-t border-slate-100">
                      {scaledEntries.map((c) => (
                        <span
                          key={c.name}
                          className="rounded bg-slate-100 px-2 py-0.5 text-[10px] font-semibold text-slate-700"
                        >
                          {c.name}: <strong>{c.val}</strong>
                        </span>
                      ))}
                    </div>
                  )}
                </div>
              )
            })
          )}
        </div>
      )}
    </div>
  )
}
