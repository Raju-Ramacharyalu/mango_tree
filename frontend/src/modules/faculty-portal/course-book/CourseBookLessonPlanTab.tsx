import { useRef, useState } from 'react'
import { Plus, Sparkles, Trash2, Upload } from 'lucide-react'
import { cn } from '@/utils/cn'
import type { AddLessonPayload, DeliveryMode, LessonPlanRow } from './types'

interface Props {
  lessonPlans: LessonPlanRow[]
  loadingPlans: boolean
  completedPlans: number
  syllabusPct: number
  hasSyllabus: boolean
  isSeedingFromSyllabus: boolean
  isAddingLesson: boolean
  onSeedFromSyllabus: () => void
  onUploadCsv: (file: File) => void
  onAddLesson: (payload: AddLessonPayload, onDone: () => void) => void
  onToggleDone: (row: LessonPlanRow) => void
  onDeleteLesson: (id: string) => void
}

export function CourseBookLessonPlanTab({
  lessonPlans,
  loadingPlans,
  completedPlans,
  syllabusPct,
  hasSyllabus,
  isSeedingFromSyllabus,
  isAddingLesson,
  onSeedFromSyllabus,
  onUploadCsv,
  onAddLesson,
  onToggleDone,
  onDeleteLesson,
}: Props) {
  const csvRef = useRef<HTMLInputElement | null>(null)
  const [lpModule, setLpModule] = useState('1')
  const [lpSessionNo, setLpSessionNo] = useState('1')
  const [lpTopic, setLpTopic] = useState('')
  const [lpCo, setLpCo] = useState('CO1')
  const [lpDate, setLpDate] = useState('')
  const [lpHours, setLpHours] = useState('1')
  const [lpMode, setLpMode] = useState<DeliveryMode>('LECTURE')

  return (
    <div className="space-y-4">
      <div className="rounded-xl border border-slate-200 bg-white p-4 space-y-3 text-xs">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-bold text-slate-900">
              Lesson Planner &amp; Delivery Progress — {syllabusPct}% Completed ({completedPlans}/{lessonPlans.length})
            </h3>
            <p className="text-[11px] text-slate-500">
              Plan module-wise lectures/labs, link them during attendance taking, and track NBA/NAAC syllabus coverage.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {hasSyllabus && (
              <button
                type="button"
                disabled={isSeedingFromSyllabus}
                onClick={onSeedFromSyllabus}
                className="inline-flex items-center gap-1 rounded-md border border-indigo-300 bg-indigo-50 px-2.5 py-1.5 font-semibold text-indigo-900 hover:bg-indigo-100"
              >
                <Sparkles className="h-3.5 w-3.5" /> Seed from BOS Syllabus
              </button>
            )}
            <input
              ref={csvRef}
              type="file"
              accept=".csv"
              className="hidden"
              onChange={(e) => {
                const f = e.target.files?.[0]
                if (f) onUploadCsv(f)
                e.target.value = ''
              }}
            />
            <button
              type="button"
              onClick={() => csvRef.current?.click()}
              className="inline-flex items-center gap-1 rounded-md border border-slate-300 bg-white px-2.5 py-1.5 font-semibold text-slate-700 hover:bg-slate-50"
            >
              <Upload className="h-3.5 w-3.5" /> Upload CSV
            </button>
          </div>
        </div>

        <div className="h-2.5 w-full rounded-full bg-slate-100 overflow-hidden">
          <div className="h-full rounded-full bg-emerald-500 transition-all" style={{ width: `${syllabusPct}%` }} />
        </div>

        <div className="grid grid-cols-2 md:grid-cols-12 gap-2 pt-2 border-t border-slate-100 items-end">
          <div className="md:col-span-1">
            <label className="block font-semibold text-slate-600 mb-1">Mod</label>
            <select
              value={lpModule}
              onChange={(e) => setLpModule(e.target.value)}
              className="w-full rounded border border-slate-300 bg-white px-1.5 py-1.5"
            >
              {[1, 2, 3, 4, 5].map((m) => (
                <option key={m} value={String(m)}>
                  M{m}
                </option>
              ))}
            </select>
          </div>
          <div className="md:col-span-1">
            <label className="block font-semibold text-slate-600 mb-1">Class #</label>
            <input
              type="number"
              min={1}
              value={lpSessionNo}
              onChange={(e) => setLpSessionNo(e.target.value)}
              className="w-full rounded border border-slate-300 px-2 py-1.5"
            />
          </div>
          <div className="col-span-2 md:col-span-4">
            <label className="block font-semibold text-slate-600 mb-1">Topic Title *</label>
            <input
              type="text"
              placeholder="e.g. Laplace Transforms of Periodic Functions"
              value={lpTopic}
              onChange={(e) => setLpTopic(e.target.value)}
              className="w-full rounded border border-slate-300 px-2.5 py-1.5"
            />
          </div>
          <div className="md:col-span-1">
            <label className="block font-semibold text-slate-600 mb-1">CO</label>
            <input
              type="text"
              value={lpCo}
              onChange={(e) => setLpCo(e.target.value.toUpperCase())}
              className="w-full rounded border border-slate-300 px-2 py-1.5 font-mono uppercase"
            />
          </div>
          <div className="md:col-span-2">
            <label className="block font-semibold text-slate-600 mb-1">Planned Date</label>
            <input
              type="date"
              value={lpDate}
              onChange={(e) => setLpDate(e.target.value)}
              className="w-full rounded border border-slate-300 px-2 py-1.5"
            />
          </div>
          <div className="md:col-span-1">
            <label className="block font-semibold text-slate-600 mb-1">Hrs</label>
            <input
              type="number"
              min={0.5}
              step={0.5}
              value={lpHours}
              onChange={(e) => setLpHours(e.target.value)}
              className="w-full rounded border border-slate-300 px-2 py-1.5"
            />
          </div>
          <div className="md:col-span-1">
            <label className="block font-semibold text-slate-600 mb-1">Mode</label>
            <select
              value={lpMode}
              onChange={(e) => setLpMode(e.target.value as DeliveryMode)}
              className="w-full rounded border border-slate-300 bg-white px-1 py-1.5"
            >
              <option value="LECTURE">Lec</option>
              <option value="LAB">Lab</option>
              <option value="TUTORIAL">Tut</option>
              <option value="SEMINAR">Sem</option>
              <option value="ACTIVITY">Act</option>
            </select>
          </div>
          <div className="col-span-2 md:col-span-1">
            <button
              type="button"
              disabled={isAddingLesson}
              onClick={() =>
                onAddLesson(
                  {
                    moduleNumber: Math.max(1, Math.min(10, Number(lpModule) || 1)),
                    sessionNumber: Math.max(1, Number(lpSessionNo) || lessonPlans.length + 1),
                    topicTitle: lpTopic.trim(),
                    coCode: lpCo.trim().toUpperCase(),
                    plannedDate: lpDate,
                    plannedHours: Number(lpHours) || 1,
                    deliveryMode: lpMode,
                  },
                  () => {
                    setLpTopic('')
                    setLpSessionNo(String(lessonPlans.length + 2))
                  }
                )
              }
              className="w-full inline-flex items-center justify-center gap-1 rounded-md bg-indigo-600 px-2.5 py-1.5 font-bold text-white hover:bg-indigo-700 disabled:opacity-40"
            >
              <Plus className="h-3.5 w-3.5" /> Add
            </button>
          </div>
        </div>
      </div>

      <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
        {loadingPlans ? (
          <p className="p-6 text-xs text-slate-500 text-center">Loading lesson plan...</p>
        ) : lessonPlans.length === 0 ? (
          <p className="p-8 text-xs text-slate-500 text-center">
            No lesson plan sessions created yet. Add topics above, upload a CSV, or click{' '}
            <strong>Seed from BOS Syllabus</strong>.
          </p>
        ) : (
          <div className="divide-y divide-slate-100 text-xs">
            {lessonPlans.map((lp) => (
              <div
                key={lp.id}
                className={cn(
                  'px-4 py-2.5 flex flex-wrap items-center justify-between gap-2',
                  lp.is_completed && 'bg-emerald-50/40'
                )}
              >
                <label className="flex items-start gap-2.5 cursor-pointer flex-1 min-w-[220px]">
                  <input
                    type="checkbox"
                    checked={lp.is_completed}
                    onChange={() => onToggleDone(lp)}
                    className="mt-0.5 rounded border-emerald-400 text-emerald-600"
                  />
                  <div>
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <span className="rounded bg-indigo-100 px-1.5 py-0.2 text-[10px] font-bold text-indigo-900">
                        M{lp.module_number} · #{lp.session_number}
                      </span>
                      {lp.co_code && (
                        <span className="rounded bg-slate-100 px-1.5 py-0.2 text-[10px] font-mono font-bold text-slate-700">
                          {lp.co_code}
                        </span>
                      )}
                      <span
                        className={cn('font-semibold text-slate-900', lp.is_completed && 'line-through text-slate-500')}
                      >
                        {lp.topic_title}
                      </span>
                    </div>
                    <p className="text-[11px] text-slate-500 mt-0.5">
                      {lp.delivery_mode} · {lp.planned_hours} hr · Planned: {lp.planned_date || 'TBA'}
                      {lp.is_completed && lp.actual_date ? ` · Delivered: ${lp.actual_date}` : ''}
                    </p>
                  </div>
                </label>
                <button
                  type="button"
                  onClick={() => onDeleteLesson(lp.id)}
                  className="p-1 rounded text-slate-400 hover:text-red-600 hover:bg-red-50"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  )
}
