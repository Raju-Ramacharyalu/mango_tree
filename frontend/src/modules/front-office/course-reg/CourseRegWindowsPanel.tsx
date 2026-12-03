import { useEffect, useState } from 'react'
import { CalendarClock, Lock, Plus, Unlock } from 'lucide-react'
import { cn } from '@/utils/cn'
import type { CourseRegWindowRow, NewWindowPayload } from './types'

interface Props {
  windows: CourseRegWindowRow[]
  activeAcademicYear: string
  activeTerm: 'ODD' | 'EVEN'
  canTriggerWindows: boolean
  isCreating: boolean
  onCreateWindow: (payload: NewWindowPayload, onDone: () => void) => void
  onToggleWindow: (id: string, nextStatus: 'OPEN' | 'CLOSED') => void
}

export function CourseRegWindowsPanel({
  windows,
  activeAcademicYear,
  activeTerm,
  canTriggerWindows,
  isCreating,
  onCreateWindow,
  onToggleWindow,
}: Props) {
  const [showWindowForm, setShowWindowForm] = useState(false)
  const [winTitle, setWinTitle] = useState('')
  const [winLevel, setWinLevel] = useState<'UG' | 'PG' | 'ALL'>('UG')
  const [winScheme, setWinScheme] = useState('')
  const [winSems, setWinSems] = useState(activeTerm === 'ODD' ? '1, 3, 5, 7' : '2, 4, 6, 8')
  const [winClosesAt, setWinClosesAt] = useState('')
  const [winInstructions, setWinInstructions] = useState(
    'Verify your auto-selected Core courses, choose your approved Professional/Open Electives if applicable, and submit to avoid Exam Application delays.'
  )

  useEffect(() => {
    setWinSems(activeTerm === 'ODD' ? '1, 3, 5, 7' : '2, 4, 6, 8')
  }, [activeTerm])

  return (
    <div className="rounded-lg border border-indigo-200 bg-white p-4 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="text-sm font-bold text-slate-900 flex items-center gap-1.5">
            <CalendarClock className="h-4 w-4 text-indigo-600" />
            COE-Triggered Course Registration Windows ({windows.filter((w) => w.status === 'OPEN').length} Open)
          </h3>
          <p className="text-xs text-slate-500">
            Opening a window pins a <strong>High-Priority Course Registration Banner</strong> inside the Student
            Portal for matching UG/PG, Scheme Year, and Semester students. Core courses auto-select; PE/OE appear as
            dropdowns.
          </p>
        </div>
        {canTriggerWindows && (
          <button
            type="button"
            onClick={() => setShowWindowForm((v) => !v)}
            className="inline-flex items-center gap-1.5 rounded-md bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-indigo-700"
          >
            <Plus className="h-3.5 w-3.5" />
            Trigger Registration Window
          </button>
        )}
      </div>

      {showWindowForm && canTriggerWindows && (
        <div className="rounded-lg border border-indigo-200 bg-indigo-50/40 p-3.5 space-y-3 text-xs">
          <div className="grid grid-cols-1 md:grid-cols-6 gap-2.5">
            <div className="md:col-span-2">
              <label className="block font-semibold text-slate-700 mb-1">Window Title (Optional)</label>
              <input
                placeholder={`e.g. ${activeTerm} ${activeAcademicYear} UG Sem 3 Reg`}
                value={winTitle}
                onChange={(e) => setWinTitle(e.target.value)}
                className="w-full rounded border border-slate-300 bg-white px-2.5 py-1.5"
              />
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Program Level</label>
              <select
                value={winLevel}
                onChange={(e) => setWinLevel(e.target.value as 'UG' | 'PG' | 'ALL')}
                className="w-full rounded border border-slate-300 bg-white px-2 py-1.5"
              >
                <option value="UG">UG</option>
                <option value="PG">PG</option>
                <option value="ALL">UG &amp; PG (ALL)</option>
              </select>
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Scheme Year</label>
              <input
                type="number"
                placeholder="All (or 25 / 26)"
                value={winScheme}
                onChange={(e) => setWinScheme(e.target.value)}
                className="w-full rounded border border-slate-300 bg-white px-2 py-1.5"
              />
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Target Semesters *</label>
              <input
                value={winSems}
                onChange={(e) => setWinSems(e.target.value)}
                placeholder="1, 3, 5, 7"
                className="w-full rounded border border-slate-300 bg-white px-2 py-1.5 font-mono"
              />
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Closes On</label>
              <input
                type="date"
                value={winClosesAt}
                onChange={(e) => setWinClosesAt(e.target.value)}
                className="w-full rounded border border-slate-300 bg-white px-2 py-1.5"
              />
            </div>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <input
              value={winInstructions}
              onChange={(e) => setWinInstructions(e.target.value)}
              placeholder="Instructions shown to students..."
              className="flex-1 min-w-[260px] rounded border border-slate-300 bg-white px-2.5 py-1.5"
            />
            <button
              type="button"
              disabled={isCreating}
              onClick={() =>
                onCreateWindow(
                  {
                    title: winTitle,
                    programLevel: winLevel,
                    schemeBatch: winScheme,
                    semestersCsv: winSems,
                    closesAt: winClosesAt,
                    instructions: winInstructions,
                  },
                  () => {
                    setShowWindowForm(false)
                    setWinTitle('')
                  }
                )
              }
              className="rounded-md bg-emerald-600 px-4 py-1.5 font-semibold text-white hover:bg-emerald-700 disabled:opacity-40"
            >
              {isCreating ? 'Opening...' : 'Open Window Now'}
            </button>
          </div>
        </div>
      )}

      {windows.length === 0 ? (
        <p className="text-xs text-slate-500 bg-slate-50 rounded-md px-3 py-2">
          No Course Registration Windows triggered yet. COE / Admin can click <strong>Trigger Registration Window</strong>{' '}
          above to broadcast to Student Portals.
        </p>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
          {windows.slice(0, 6).map((w) => (
            <div
              key={w.id}
              className={cn(
                'rounded-lg border p-3 flex items-center justify-between gap-3 text-xs',
                w.status === 'OPEN' ? 'border-emerald-200 bg-emerald-50/40' : 'border-slate-200 bg-slate-50/70'
              )}
            >
              <div className="min-w-0">
                <div className="flex items-center gap-1.5 flex-wrap">
                  <span
                    className={cn(
                      'rounded-full px-2 py-0.5 text-[10px] font-bold',
                      w.status === 'OPEN' ? 'bg-emerald-100 text-emerald-800' : 'bg-slate-200 text-slate-600'
                    )}
                  >
                    {w.status}
                  </span>
                  <span className="font-bold text-slate-900 truncate">{w.title}</span>
                </div>
                <p className="text-[11px] text-slate-600 mt-1">
                  AY {w.academic_year} ({w.term}) · {w.program_level} ·{' '}
                  {w.scheme_batch ? `${w.scheme_batch} Scheme` : 'All Schemes'} · Sem {w.target_semesters.join(', ')}
                  {w.closes_at ? ` · Closes ${w.closes_at.slice(0, 10)}` : ''}
                </p>
              </div>
              {canTriggerWindows && (
                <button
                  type="button"
                  onClick={() => onToggleWindow(w.id, w.status === 'OPEN' ? 'CLOSED' : 'OPEN')}
                  className={cn(
                    'shrink-0 inline-flex items-center gap-1 rounded border px-2.5 py-1 text-[11px] font-semibold',
                    w.status === 'OPEN'
                      ? 'border-amber-300 bg-amber-50 text-amber-900 hover:bg-amber-100'
                      : 'border-emerald-300 bg-emerald-50 text-emerald-800 hover:bg-emerald-100'
                  )}
                >
                  {w.status === 'OPEN' ? <Lock className="h-3 w-3" /> : <Unlock className="h-3 w-3" />}
                  {w.status === 'OPEN' ? 'Close' : 'Reopen'}
                </button>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
