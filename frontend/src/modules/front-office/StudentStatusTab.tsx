import { useMemo, useRef, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import Papa from 'papaparse'
import {
  UserCheck,
  Search,
  Upload,
  Download,
  CheckCircle2,
  AlertTriangle,
  History,
} from 'lucide-react'
import { supabase } from '@/services/supabase'
import type { StudentFrontOfficeRecord, StudentLifecycleStatus } from '@/types/frontOffice'
import { cn } from '@/utils/cn'

interface StatusLogRow {
  id: string
  usn: string
  old_status: string | null
  new_status: string
  reason: string | null
  changed_by_label: string | null
  created_at: string
}

const STATUS_BADGE: Record<string, string> = {
  ACTIVE: 'bg-emerald-100 text-emerald-800 border border-emerald-200',
  DETAINED: 'bg-amber-100 text-amber-900 border border-amber-300',
  DISCONTINUED: 'bg-red-100 text-red-800 border border-red-200',
  GRADUATED: 'bg-indigo-100 text-indigo-800 border border-indigo-200',
  TRANSFERRED: 'bg-slate-200 text-slate-700',
  SUSPENDED: 'bg-red-100 text-red-900',
}

function extractErr(err: unknown, fallback: string): string {
  if (err instanceof Error && err.message) return err.message
  if (err && typeof err === 'object' && 'message' in err && typeof (err as { message?: unknown }).message === 'string') {
    return String((err as { message: string }).message)
  }
  return fallback
}

export function StudentStatusTab({
  institutionId,
  students,
  canManage,
}: {
  institutionId: string
  students: StudentFrontOfficeRecord[]
  canManage: boolean
}) {
  const queryClient = useQueryClient()
  const csvRef = useRef<HTMLInputElement | null>(null)

  const [search, setSearch] = useState('')
  const [statusFilter, setStatusFilter] = useState<'ALL' | StudentLifecycleStatus>('ALL')
  const [branchFilter, setBranchFilter] = useState('ALL')
  const [semFilter, setSemFilter] = useState('ALL')
  const [bulkBusy, setBulkBusy] = useState(false)
  const [notice, setNotice] = useState<string | null>(null)
  const [errorMsg, setErrorMsg] = useState<string | null>(null)

  const { data: logs = [] } = useQuery<StatusLogRow[]>({
    queryKey: ['student_status_logs', institutionId],
    queryFn: async () => {
      const { data, error } = await supabase
        .from('student_status_logs')
        .select('id, usn, old_status, new_status, reason, changed_by_label, created_at')
        .eq('institution_id', institutionId)
        .order('created_at', { ascending: false })
        .limit(40)
      if (error) throw error
      return (data ?? []) as StatusLogRow[]
    },
  })

  const branches = useMemo(
    () => Array.from(new Set(students.map((s) => s.program_code).filter(Boolean))).sort(),
    [students]
  )

  const counts = useMemo(() => {
    const out = { total: students.length, ACTIVE: 0, DETAINED: 0, DISCONTINUED: 0, GRADUATED: 0, OTHER: 0 }
    for (const s of students) {
      if (s.enrollment_status === 'ACTIVE') out.ACTIVE += 1
      else if (s.enrollment_status === 'DETAINED') out.DETAINED += 1
      else if (s.enrollment_status === 'DISCONTINUED') out.DISCONTINUED += 1
      else if (s.enrollment_status === 'GRADUATED') out.GRADUATED += 1
      else out.OTHER += 1
    }
    return out
  }, [students])

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase()
    return students.filter((s) => {
      if (statusFilter !== 'ALL' && s.enrollment_status !== statusFilter) return false
      if (branchFilter !== 'ALL' && s.program_code !== branchFilter) return false
      if (semFilter !== 'ALL' && String(s.current_sem) !== semFilter) return false
      if (q) {
        const hay = `${s.registration_number} ${s.admission_number ?? ''} ${s.full_name} ${s.program_code}`.toLowerCase()
        if (!hay.includes(q)) return false
      }
      return true
    })
  }, [students, statusFilter, branchFilter, semFilter, search])

  const updateStatusMutation = useMutation({
    mutationFn: async (params: { student: StudentFrontOfficeRecord; nextStatus: StudentLifecycleStatus; reason: string }) => {
      const { data, error } = await supabase.rpc('update_student_enrollment_status', {
        p_institution_id: institutionId,
        p_student_id: params.student.id,
        p_new_status: params.nextStatus,
        p_reason: params.reason,
      })
      if (error) throw error
      return data as { usn: string; old_status: string; new_status: string }
    },
    onSuccess: (res) => {
      setErrorMsg(null)
      setNotice(`Updated ${res.usn}: ${res.old_status} → ${res.new_status}.`)
      queryClient.invalidateQueries({ queryKey: ['front_office_students', institutionId] })
      queryClient.invalidateQueries({ queryKey: ['student_status_logs', institutionId] })
    },
    onError: (err) => setErrorMsg(extractErr(err, 'Status update failed')),
  })

  const handleBulkCsv = (file: File) => {
    setBulkBusy(true)
    setErrorMsg(null)
    setNotice(null)
    const byUsn = new Map<string, StudentFrontOfficeRecord>()
    for (const s of students) {
      byUsn.set(s.registration_number.trim().toUpperCase(), s)
      if (s.admission_number) byUsn.set(s.admission_number.trim().toUpperCase(), s)
    }

    Papa.parse<Record<string, string>>(file, {
      header: true,
      skipEmptyLines: true,
      complete: async (parsed) => {
        let updated = 0
        let skipped = 0
        let failed = 0
        for (const row of parsed.data) {
          const norm: Record<string, string> = {}
          for (const [k, v] of Object.entries(row)) norm[k.trim().toLowerCase()] = String(v ?? '').trim()
          const usn = (norm.usn || norm.registration_number || '').toUpperCase()
          const nextStatus = (norm.status || norm.enrollment_status || '').toUpperCase()
          const reason = norm.reason || 'Bulk CSV status sync'
          const stu = byUsn.get(usn)
          if (!stu || !['ACTIVE', 'DETAINED', 'DISCONTINUED', 'GRADUATED', 'TRANSFERRED', 'SUSPENDED'].includes(nextStatus)) {
            skipped += 1
            continue
          }
          const { error } = await supabase.rpc('update_student_enrollment_status', {
            p_institution_id: institutionId,
            p_student_id: stu.id,
            p_new_status: nextStatus,
            p_reason: reason,
          })
          if (error) failed += 1
          else updated += 1
        }
        setBulkBusy(false)
        setNotice(`Bulk Status Sync complete: ${updated} updated, ${skipped} unmatched/invalid skipped, ${failed} errors.`)
        queryClient.invalidateQueries({ queryKey: ['front_office_students', institutionId] })
        queryClient.invalidateQueries({ queryKey: ['student_status_logs', institutionId] })
      },
    })
  }

  const exportStatusCsv = () => {
    const lines = [
      'USN,Student_Name,Branch,Level,Semester,Scheme,Category,Status',
      ...filtered.map(
        (s) =>
          `"${s.registration_number}","${s.full_name.replace(/"/g, '""')}","${s.program_code}","${s.program_level}",${s.current_sem},"${s.scheme_batch ?? ''}","${s.student_category}","${s.enrollment_status}"`
      ),
    ]
    const blob = new Blob(['\uFEFF' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8;' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `Student_Status_Roster_${statusFilter}_${branchFilter}.csv`
    a.click()
    URL.revokeObjectURL(url)
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-base font-semibold text-slate-900 flex items-center gap-1.5">
            <UserCheck className="h-4 w-4 text-indigo-600" />
            Student Lifecycle Status (ACTIVE / DETAINED / DISCONTINUED / GRADUATED)
          </h2>
          <p className="text-xs text-slate-500">
            <strong>ACTIVE</strong>: full Regular + Exam registration · <strong>DETAINED (NFT)</strong>: blocked from
            Regular classes, eligible for Arrear / Summer / ODE clearance · <strong>DISCONTINUED / GRADUATED</strong>:
            blocked from all registrations.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs">
          {canManage && (
            <>
              <input
                ref={csvRef}
                type="file"
                accept=".csv"
                className="hidden"
                onChange={(e) => {
                  const f = e.target.files?.[0]
                  if (f) handleBulkCsv(f)
                  e.target.value = ''
                }}
              />
              <button
                type="button"
                disabled={bulkBusy}
                onClick={() => csvRef.current?.click()}
                className="inline-flex items-center gap-1.5 rounded-md bg-indigo-600 px-3 py-1.5 font-semibold text-white hover:bg-indigo-700 disabled:opacity-40"
              >
                <Upload className="h-3.5 w-3.5" />
                {bulkBusy ? 'Updating CSV...' : 'Bulk Status CSV (usn, status, reason)'}
              </button>
            </>
          )}
          <button
            type="button"
            disabled={filtered.length === 0}
            onClick={exportStatusCsv}
            className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-2.5 py-1.5 font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-40"
          >
            <Download className="h-3.5 w-3.5" />
            Export Filtered CSV ({filtered.length})
          </button>
        </div>
      </div>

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

      {/* KPI Strip */}
      <div className="grid grid-cols-2 md:grid-cols-5 gap-2.5 text-xs">
        {(
          [
            { id: 'ALL', label: 'Total Roster', val: counts.total, cls: 'border-slate-200 bg-white text-slate-900' },
            { id: 'ACTIVE', label: 'Active', val: counts.ACTIVE, cls: 'border-emerald-200 bg-emerald-50/60 text-emerald-900' },
            { id: 'DETAINED', label: 'Detained (NFT)', val: counts.DETAINED, cls: 'border-amber-200 bg-amber-50/70 text-amber-900' },
            { id: 'DISCONTINUED', label: 'Discontinued', val: counts.DISCONTINUED, cls: 'border-red-200 bg-red-50/70 text-red-800' },
            { id: 'GRADUATED', label: 'Graduated', val: counts.GRADUATED, cls: 'border-indigo-200 bg-indigo-50/60 text-indigo-900' },
          ] as const
        ).map((card) => (
          <button
            key={card.id}
            type="button"
            onClick={() => setStatusFilter(card.id)}
            className={cn(
              'text-left rounded-lg border p-3 transition',
              card.cls,
              statusFilter === card.id && 'ring-2 ring-indigo-500'
            )}
          >
            <p className="text-[10px] font-bold uppercase opacity-75">{card.label}</p>
            <p className="text-xl font-extrabold mt-0.5">{card.val.toLocaleString('en-IN')}</p>
          </button>
        ))}
      </div>

      {/* Filters */}
      <div className="rounded-lg border border-slate-200 bg-white p-3 flex flex-wrap items-center gap-2 text-xs">
        <div className="relative flex-1 min-w-[210px]">
          <Search className="h-3.5 w-3.5 text-slate-400 absolute left-2.5 top-2.5" />
          <input
            type="text"
            placeholder="Search USN, Admission No., or Student Name..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="w-full rounded-md border border-slate-300 pl-8 pr-3 py-1.5"
          />
        </div>
        <select
          value={branchFilter}
          onChange={(e) => setBranchFilter(e.target.value)}
          className="rounded-md border border-slate-300 bg-white px-2.5 py-1.5"
        >
          <option value="ALL">All Branches ({branches.length})</option>
          {branches.map((b) => (
            <option key={b} value={b}>{b}</option>
          ))}
        </select>
        <select
          value={semFilter}
          onChange={(e) => setSemFilter(e.target.value)}
          className="rounded-md border border-slate-300 bg-white px-2.5 py-1.5"
        >
          <option value="ALL">All Semesters</option>
          {[1, 2, 3, 4, 5, 6, 7, 8].map((s) => (
            <option key={s} value={String(s)}>Semester {s}</option>
          ))}
        </select>
      </div>

      {/* Student Roster Table */}
      <div className="rounded-lg border border-slate-200 bg-white overflow-hidden">
        <div className="overflow-x-auto max-h-96">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50 border-b border-slate-200 text-slate-600 sticky top-0">
              <tr>
                <th className="px-3 py-2">USN &amp; Student</th>
                <th className="px-3 py-2">Branch / Sem / Scheme</th>
                <th className="px-3 py-2">Category</th>
                <th className="px-3 py-2">Lifecycle Status</th>
                {canManage && <th className="px-3 py-2 text-right">Change Status</th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filtered.length === 0 ? (
                <tr><td colSpan={5} className="px-4 py-8 text-center text-slate-500">No students match the current filter.</td></tr>
              ) : (
                filtered.slice(0, 250).map((s) => (
                  <tr key={s.id} className="hover:bg-slate-50">
                    <td className="px-3 py-2">
                      <span className="font-mono font-bold text-slate-900">{s.registration_number}</span>
                      <p className="text-slate-600">{s.full_name}</p>
                    </td>
                    <td className="px-3 py-2 text-slate-700">
                      <span className="font-semibold">{s.program_code}</span> ({s.program_level}) · Sem {s.current_sem}
                      {s.scheme_batch != null && <span className="ml-1 text-indigo-700 font-semibold">· {s.scheme_batch}S</span>}
                    </td>
                    <td className="px-3 py-2 text-slate-600">{s.student_category}</td>
                    <td className="px-3 py-2">
                      <span className={cn('rounded-full px-2 py-0.5 text-[10px] font-bold', STATUS_BADGE[s.enrollment_status] ?? 'bg-slate-100 text-slate-700')}>
                        {s.enrollment_status}
                      </span>
                    </td>
                    {canManage && (
                      <td className="px-3 py-2 text-right">
                        <select
                          value={s.enrollment_status}
                          disabled={updateStatusMutation.isPending}
                          onChange={(e) => {
                            const nextStatus = e.target.value as StudentLifecycleStatus
                            if (nextStatus === s.enrollment_status) return
                            const reason = window.prompt(
                              `Enter reason for changing ${s.registration_number} (${s.full_name}) from ${s.enrollment_status} → ${nextStatus}:`,
                              nextStatus === 'DETAINED'
                                ? 'Year-back / Vertical Progression (NFT)'
                                : nextStatus === 'DISCONTINUED'
                                  ? 'TC Issued / Discontinued'
                                  : nextStatus === 'ACTIVE'
                                    ? 'Re-admitted / Backlogs Cleared'
                                    : 'Course Completed'
                            )
                            if (reason !== null) {
                              updateStatusMutation.mutate({ student: s, nextStatus, reason })
                            }
                          }}
                          className="rounded border border-slate-300 bg-white px-2 py-1 text-[11px] font-medium"
                        >
                          <option value="ACTIVE">ACTIVE</option>
                          <option value="DETAINED">DETAINED (NFT)</option>
                          <option value="DISCONTINUED">DISCONTINUED</option>
                          <option value="GRADUATED">GRADUATED</option>
                          <option value="TRANSFERRED">TRANSFERRED</option>
                          <option value="SUSPENDED">SUSPENDED</option>
                        </select>
                      </td>
                    )}
                  </tr>
                ))
              )}
            </tbody>
          </table>
          {filtered.length > 250 && (
            <div className="px-3 py-2 bg-slate-50 border-t border-slate-200 text-[11px] text-slate-500 text-center">
              Showing first 250 of {filtered.length} students. Use search or filters above to locate specific USNs.
            </div>
          )}
        </div>
      </div>

      {/* Recent Status Audit Log */}
      <div className="rounded-lg border border-slate-200 bg-white overflow-hidden">
        <div className="px-4 py-2.5 bg-slate-50 border-b border-slate-200 flex items-center gap-1.5 text-xs font-semibold text-slate-800">
          <History className="h-3.5 w-3.5 text-indigo-600" />
          Recent Student Status Changes ({logs.length})
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50/70 text-slate-600 border-b border-slate-200">
              <tr>
                <th className="px-3 py-2">Timestamp</th>
                <th className="px-3 py-2">USN</th>
                <th className="px-3 py-2">Transition</th>
                <th className="px-3 py-2">Reason &amp; By</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {logs.length === 0 ? (
                <tr><td colSpan={4} className="px-4 py-6 text-center text-slate-500">No student status changes recorded yet.</td></tr>
              ) : (
                logs.map((l) => (
                  <tr key={l.id}>
                    <td className="px-3 py-2 text-slate-500 whitespace-nowrap">{new Date(l.created_at).toLocaleString('en-IN')}</td>
                    <td className="px-3 py-2 font-mono font-bold text-slate-900">{l.usn}</td>
                    <td className="px-3 py-2 whitespace-nowrap">
                      <span className="font-mono text-slate-500">{l.old_status ?? '—'}</span> →{' '}
                      <span className={cn('rounded-full px-2 py-0.5 text-[10px] font-bold', STATUS_BADGE[l.new_status] ?? 'bg-slate-100')}>
                        {l.new_status}
                      </span>
                    </td>
                    <td className="px-3 py-2 text-slate-600">
                      {l.reason ?? '—'} {l.changed_by_label ? `(${l.changed_by_label})` : ''}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  )
}
