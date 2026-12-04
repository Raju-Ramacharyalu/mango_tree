import type { FacultySyllabusItem } from '@/types/facultyPortal'

export function CourseBookSyllabusTab({
  courseCode,
  syllabus,
}: {
  courseCode: string
  syllabus: FacultySyllabusItem | null
}) {
  return (
    <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-3 text-xs">
      {!syllabus ? (
        <p className="text-slate-500 text-center py-6">
          BOS Syllabus has not been published for <strong>{courseCode}</strong> yet.
        </p>
      ) : (
        <>
          <div className="flex items-center justify-between border-b border-slate-100 pb-2">
            <h3 className="text-sm font-bold text-indigo-950">
              {syllabus.course_code} — {syllabus.course_title}
            </h3>
            <span className="rounded-full bg-emerald-100 text-emerald-800 px-2.5 py-0.5 text-[10px] font-bold">
              {syllabus.approval_status}
            </span>
          </div>
          {Array.isArray(syllabus.modules_json) &&
            syllabus.modules_json.map((m) => (
              <div key={m.module_number} className="rounded-lg bg-slate-50 border border-slate-200 p-3">
                <p className="font-bold text-slate-900">
                  Module {m.module_number}: {m.title}
                </p>
                <p className="text-slate-600 mt-1 whitespace-pre-line">{m.content}</p>
              </div>
            ))}
          {syllabus.outcomes.length > 0 && (
            <div className="pt-2 border-t border-slate-100 space-y-1">
              <p className="font-bold text-slate-800">Course Outcomes:</p>
              {syllabus.outcomes.map((o) => (
                <p key={o.co_code} className="text-slate-600">
                  <strong>{o.co_code}:</strong> {o.description}{' '}
                  {o.target_bloom_level && <span className="text-indigo-700">({o.target_bloom_level})</span>}
                </p>
              ))}
            </div>
          )}
        </>
      )}
    </div>
  )
}
