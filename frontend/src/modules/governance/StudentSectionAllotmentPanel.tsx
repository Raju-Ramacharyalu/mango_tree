import { useMemo, useRef, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import Papa from 'papaparse'
import { Users, Upload, Save, CheckCircle2, AlertTriangle, Sparkles } from 'lucide-react'
import { supabase, fetchAllRows } from '@/services/supabase'
import type { GovernanceProgramRow } from '@/types/governance'

interface StudentSectionRow {
  enrollment_id: string
  student_id: string
  usn: string
  full_name: string
  current_section: string
}

function unwrap<T>(val: T | T[] | null | undefined): T | null {
  if (!val) return null
  return Array.isArray(val) ? (val[0] ?? null) : val
}

export function StudentSectionAllotmentPanel({
  institutionId,
  academicYear,
  programs,
  allowedSemesters,
  canManage,
}: {
  institutionId: string
  academicYear: string
  programs: GovernanceProgramRow[]
  allowedSemesters: number[]
  canManage: boolean
}) {
  const queryClient = useQueryClient()
  const csvRef = useRef<HTMLInputElement | null>(null)

  const [programId, setProgramId] = useState(programs[0]?.id ?? '')
  const [semesterNumber, setSemesterNumber] = useState(allowedSemesters[0] ?? 3)
  const [sectionLabels, setSectionLabels] = useState('A, B')
  const [sortBy, setSortBy] = useState<'USN' | 'NAME'>('USN')
  const [draftMap, setDraftMap] = useState<Record<string, string>>({})
  const [notice, setNotice] = useState<string | null>(null)
  const [errorMsg, setErrorMsg] = useState<string | null>(null)

  const { data: periods = [] } = useQuery<Array<{ id: string; sem: number }>>({
    queryKey: ['sec_allot_periods', institutionId],
    queryFn: async () => {
      const { data, error } = await supabase
        .from('academic_periods')
        .select('id, sequence_number, legacy_semester_id')
        .eq('institution_id', institutionId)
      if (error) throw error
      return (data ?? []).map((p) => ({
        id: p.id as string,
        sem: Number(p.legacy_semester_id ?? p.sequence_number ?? 1),
      }))
    },
  })

  const matchedPeriodIds = useMemo(
    () => periods.filter((p) => p.sem === semesterNumber).map((p) => p.id),
    [periods, semesterNumber]
  )

  const { data: cohort = [], isLoading } = useQuery<StudentSectionRow[]>({
    queryKey: ['hod_student_sections', institutionId, programId, semesterNumber, matchedPeriodIds.join(',')],
    enabled: Boolean(programId && matchedPeriodIds.length > 0),
    queryFn: async () => {
      const raw = await fetchAllRows<Record<string, unknown>>((from, to) =>
        supabase
          .from('student_enrollments')
          .select('id, student_id, enrollment_status, students(registration_number, full_name), academic_sections(section_name)')
          .eq('institution_id', institutionId)
          .eq('program_id', programId)
          .in('current_period_id', matchedPeriodIds)
          .eq('is_current', true)
          .eq('enrollment_status', 'ACTIVE')
          .order('id', { ascending: true })
          .range(from, to)
      )
      return raw
        .map((r) => {
          const stu = unwrap(
            r.students as { registration_number: string; full_name: string } | { registration_number: string; full_name: string }[] | null
          )
          const sec = unwrap(r.academic_sections as { section_name: string } | { section_name: string }[] | null)
          return {
            enrollment_id: r.id as string,
            student_id: r.student_id as string,
            usn: stu?.registration_number ?? '—',
            full_name: stu?.full_name ?? '—',
            current_section: sec?.section_name ? sec.section_name.trim().toUpperCase() : 'UNASSIGNED',
          }
        })
        .sort((a, b) => a.usn.localeCompare(b.usn, undefined, { numeric: true }))
    },
  })

  const availableSections = useMemo(() => {
    const set = new Set<string>(['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H', 'I', 'J', 'K', 'L', 'M', 'N', 'O', 'P'])
    for (const s of cohort) {
      if (s.current_section && s.current_section !== 'UNASSIGNED') set.add(s.current_section)
    }
    for (const lbl of sectionLabels.split(',')) {
      const clean = lbl.trim().toUpperCase()
      if (clean && clean !== 'UNASSIGNED') set.add(clean)
    }
    for (const v of Object.values(draftMap)) {
      if (v && v !== 'UNASSIGNED') set.add(v.trim().toUpperCase())
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b, undefined, { numeric: true }))
  }, [cohort, sectionLabels, draftMap])

  const sectionSummary = useMemo(() => {
    const counts = new Map<string, number>()
    for (const s of cohort) {
      const sec = draftMap[s.enrollment_id] ?? s.current_section
      counts.set(sec, (counts.get(sec) ?? 0) + 1)
    }
    return Array.from(counts.entries()).sort(([a], [b]) => a.localeCompare(b))
  }, [cohort, draftMap])

  const handleAutoSplit = () => {
    const labels = sectionLabels
      .split(',')
      .map((x) => x.trim().toUpperCase())
      .filter(Boolean)
    if (labels.length === 0 || cohort.length === 0) return

    const sorted = [...cohort].sort((a, b) =>
      sortBy === 'NAME'
        ? a.full_name.localeCompare(b.full_name)
        : a.usn.localeCompare(b.usn, undefined, { numeric: true })
    )
    const perSec = Math.ceil(sorted.length / labels.length)
    const nextDraft: Record<string, string> = {}
    sorted.forEach((stu, idx) => {
      const bucket = Math.min(labels.length - 1, Math.floor(idx / perSec))
      nextDraft[stu.enrollment_id] = labels[bucket]
    })
    setDraftMap(nextDraft)
    setNotice(`Preview ready: auto-split ${sorted.length} ACTIVE students across sections ${labels.join(', ')}. Click "Save Section Allotments" to apply.`)
  }

  const handleCsvUpload = (file: File) => {
    const byUsn = new Map(cohort.map((c) => [c.usn.trim().toUpperCase(), c.enrollment_id]))
    Papa.parse<Record<string, string>>(file, {
      header: true,
      skipEmptyLines: true,
      complete: (parsed) => {
        const next: Record<string, string> = { ...draftMap }
        let matched = 0
        for (const raw of parsed.data) {
          const norm: Record<string, string> = {}
          for (const [k, v] of Object.entries(raw)) norm[k.trim().toLowerCase()] = String(v ?? '').trim()
          const usn = (norm.usn || norm.registration_number || '').toUpperCase()
          const sec = (norm.section || norm.section_name || '').toUpperCase()
          const enrId = byUsn.get(usn)
          if (enrId && sec) {
            next[enrId] = sec
            matched += 1
          }
        }
        setDraftMap(next)
        setNotice(`Loaded ${matched} student section mappings from CSV. Click "Save Section Allotments" to commit.`)
      },
    })
  }

  const saveMutation = useMutation({
    mutationFn: async () => {
      if (!programId) throw new Error('Select a Branch.')
      const changed = cohort
        .filter((s) => draftMap[s.enrollment_id] && draftMap[s.enrollment_id] !== s.current_section)
        .map((s) => ({
          enrollment_id: s.enrollment_id,
          section_name: draftMap[s.enrollment_id],
        }))
      if (changed.length === 0) throw new Error('No pending section changes to save.')

      const { data, error } = await supabase.rpc('assign_students_to_sections', {
        p_institution_id: institutionId,
        p_program_id: programId,
        p_semester_number: semesterNumber,
        p_academic_year: academicYear,
        p_assignments: changed,
      })
      if (error) throw error
      return data as { updated: number }
    },
    onSuccess: (res) => {
      setErrorMsg(null)
      setDraftMap({})
      setNotice(`Saved section allotments for ${res.updated} student(s). Faculty Course Book rosters updated immediately.`)
      queryClient.invalidateQueries({ queryKey: ['hod_student_sections', institutionId] })
      queryClient.invalidateQueries({ queryKey: ['course_book_roster', institutionId] })
      queryClient.invalidateQueries({ queryKey: ['front_office_students', institutionId] })
    },
    onError: (err) => {
      const e = err as { message?: string; details?: string; hint?: string } | null
      const msg = [e?.message, e?.details, e?.hint].filter(Boolean).join(' — ')
      setErrorMsg(msg || 'Failed to save student sections')
    },
  })

  const pendingChangesCount = cohort.filter(
    (s) => draftMap[s.enrollment_id] && draftMap[s.enrollment_id] !== s.current_section
  ).length

  return (
    <div className="space-y-4">
      {notice && (
        <div className="flex items-center gap-2 rounded-md bg-emerald-50 border border-emerald-200 px-3 py-2 text-xs text-emerald-800">
          <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" /> {notice}
        </div>
      )}
      {errorMsg && (
        <div className="flex items-center gap-2 rounded-md bg-red-50 border border-red-200 px-3 py-2 text-xs text-red-700">
          <AlertTriangle className="h-4 w-4 shrink-0 text-red-600" /> {errorMsg}
        </div>
      )}

      <div className="rounded-lg border border-indigo-200 bg-indigo-50/40 p-4 space-y-3 text-xs">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-sm font-bold text-indigo-950 flex items-center gap-1.5">
            <Users className="h-4 w-4 text-indigo-600" />
            HOD Student-to-Section Allotment ({cohort.length} Active Students)
          </h3>
          <div className="flex flex-wrap gap-1.5">
            {sectionSummary.map(([sec, cnt]) => (
              <span key={sec} className="rounded-full bg-white border border-indigo-200 px-2.5 py-0.5 text-[11px] font-bold text-indigo-900">
                {sec}: {cnt}
              </span>
            ))}
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-6 gap-2.5 items-end">
          <div className="md:col-span-2">
            <label className="block font-semibold text-slate-700 mb-1">Branch</label>
            <select
              value={programId}
              onChange={(e) => {
                setProgramId(e.target.value)
                setDraftMap({})
              }}
              className="w-full rounded border border-slate-300 bg-white px-2.5 py-1.5"
            >
              <option value="">Select branch...</option>
              {programs.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.code} — {p.name}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block font-semibold text-slate-700 mb-1">Semester</label>
            <select
              value={semesterNumber}
              onChange={(e) => {
                setSemesterNumber(Number(e.target.value))
                setDraftMap({})
              }}
              className="w-full rounded border border-slate-300 bg-white px-2.5 py-1.5"
            >
              {allowedSemesters.map((s) => (
                <option key={s} value={s}>Sem {s}</option>
              ))}
            </select>
          </div>
          <div>
            <label className="block font-semibold text-slate-700 mb-1">Sections to Split</label>
            <input
              type="text"
              value={sectionLabels}
              onChange={(e) => setSectionLabels(e.target.value.toUpperCase())}
              placeholder="A, B, C"
              className="w-full rounded border border-slate-300 bg-white px-2.5 py-1.5 font-mono uppercase"
            />
          </div>
          <div>
            <label className="block font-semibold text-slate-700 mb-1">Sort Order</label>
            <select
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value as 'USN' | 'NAME')}
              className="w-full rounded border border-slate-300 bg-white px-2.5 py-1.5"
            >
              <option value="USN">By USN</option>
              <option value="NAME">Alphabetical (Name)</option>
            </select>
          </div>
          {canManage && (
            <button
              type="button"
              disabled={cohort.length === 0}
              onClick={handleAutoSplit}
              className="inline-flex items-center justify-center gap-1 rounded-md bg-indigo-600 px-3 py-1.5 font-semibold text-white hover:bg-indigo-700 disabled:opacity-40"
            >
              <Sparkles className="h-3.5 w-3.5" /> Auto-Split
            </button>
          )}
        </div>

        {canManage && (
          <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-indigo-200/70">
            <div>
              <input
                ref={csvRef}
                type="file"
                accept=".csv"
                className="hidden"
                onChange={(e) => {
                  const f = e.target.files?.[0]
                  if (f) handleCsvUpload(f)
                  e.target.value = ''
                }}
              />
              <button
                type="button"
                onClick={() => csvRef.current?.click()}
                className="inline-flex items-center gap-1.5 rounded-md border border-indigo-300 bg-white px-3 py-1.5 font-semibold text-indigo-900 hover:bg-indigo-50"
              >
                <Upload className="h-3.5 w-3.5" /> Upload CSV (usn, section)
              </button>
            </div>
            <button
              type="button"
              disabled={pendingChangesCount === 0 || saveMutation.isPending}
              onClick={() => saveMutation.mutate()}
              className="inline-flex items-center gap-1.5 rounded-md bg-emerald-600 px-4 py-1.5 font-semibold text-white hover:bg-emerald-700 disabled:opacity-40"
            >
              <Save className="h-3.5 w-3.5" />
              {saveMutation.isPending
                ? 'Saving...'
                : `Save Section Allotments (${pendingChangesCount} changed)`}
            </button>
          </div>
        )}
      </div>

      <div className="rounded-lg border border-slate-200 bg-white overflow-hidden">
        <div className="overflow-x-auto max-h-96">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50 border-b border-slate-200 text-slate-600 sticky top-0">
              <tr>
                <th className="px-3 py-2">#</th>
                <th className="px-3 py-2">USN</th>
                <th className="px-3 py-2">Student Name</th>
                <th className="px-3 py-2">Current Section</th>
                <th className="px-3 py-2 text-right">Assign Section</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {isLoading ? (
                <tr><td colSpan={5} className="px-4 py-8 text-center text-slate-500">Loading active students...</td></tr>
              ) : cohort.length === 0 ? (
                <tr><td colSpan={5} className="px-4 py-8 text-center text-slate-500">No active students found in this branch &amp; semester.</td></tr>
              ) : (
                cohort.map((s, idx) => {
                  const eff = draftMap[s.enrollment_id] ?? s.current_section
                  const dirty = Boolean(draftMap[s.enrollment_id] && draftMap[s.enrollment_id] !== s.current_section)
                  return (
                    <tr key={s.enrollment_id} className={dirty ? 'bg-amber-50/50' : 'hover:bg-slate-50'}>
                      <td className="px-3 py-1.5 text-slate-400">{idx + 1}</td>
                      <td className="px-3 py-1.5 font-mono font-bold text-slate-900">{s.usn}</td>
                      <td className="px-3 py-1.5 text-slate-700">{s.full_name}</td>
                      <td className="px-3 py-1.5">
                        <span className="rounded bg-slate-100 px-2 py-0.5 text-[10px] font-bold text-slate-700">
                          {s.current_section}
                        </span>
                      </td>
                      <td className="px-3 py-1.5 text-right">
                        <select
                          disabled={!canManage}
                          value={eff}
                          onChange={(e) =>
                            setDraftMap((prev) => ({ ...prev, [s.enrollment_id]: e.target.value }))
                          }
                          className="rounded border border-slate-300 bg-white px-2 py-1 text-xs font-semibold"
                        >
                          <option value="UNASSIGNED">Unassigned</option>
                          {availableSections.map((sec) => (
                            <option key={sec} value={sec}>Sec {sec}</option>
                          ))}
                        </select>
                      </td>
                    </tr>
                  )
                })
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  )
}
