import { useMemo, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  Award,
  Building2,
  Check,
  CheckCircle2,
  Download,
  Printer,
  Search,
  X,
} from 'lucide-react'
import { supabase, fetchAllRows } from '@/services/supabase'
import { useAppStore } from '@/app/useAppStore'
import type {
  Faculty360ResearchRecord,
  FacultyStaffDirectoryItem,
  ResearchRecordType,
} from '@/types/analytics'
import {
  escapeHtml,
  fetchInstitutionBranding,
  openBrandedPrintWindow,
  renderBrandedHeaderHtml,
} from '@/modules/exams/printBranding'
import { cn } from '@/utils/cn'
import { RND_TYPE_META } from './faculty360Helpers'
import {
  aggregateCampusRndByDepartment,
  buildNaacCriterion3MasterCsv,
  filterCampusRndRows,
  type EnrichedCampusRndRow,
} from './campusRndHelpers'

interface RawRndRow extends Faculty360ResearchRecord {
  staff_profile_id: string
}

export function CampusRndRollupTab({
  institutionId,
  institutionName,
  directory,
  onSelectFaculty,
}: {
  institutionId: string
  institutionName: string
  directory: FacultyStaffDirectoryItem[]
  onSelectFaculty: (query: string) => void
}) {
  const queryClient = useQueryClient()
  const { platformRoles, memberships, session } = useAppStore()
  const activeMembership = memberships.find((m) => m.institution_id === institutionId)
  const instRoles = (activeMembership?.roles ?? []).map((r) => r.toUpperCase())
  const canVerify =
    platformRoles.some((r) => r === 'SUPER_ADMIN' || r === 'PLATFORM_ADMIN') ||
    instRoles.some((r) =>
      [
        'INSTITUTION_ADMIN',
        'PRINCIPAL_DIRECTOR',
        'VICE_PRINCIPAL',
        'DEAN_ACADEMICS',
        'HOD',
        'DEPT_ADMIN',
        'ACADEMIC_ADMIN',
      ].includes(r)
    )

  const [ayFilter, setAyFilter] = useState('ALL')
  const [branchFilter, setBranchFilter] = useState('ALL')
  const [typeFilter, setTypeFilter] = useState<'ALL' | ResearchRecordType>('ALL')
  const [statusFilter, setStatusFilter] = useState<'NON_REJECTED' | 'VERIFIED' | 'PENDING' | 'ALL'>('NON_REJECTED')
  const [search, setSearch] = useState('')
  const [notice, setNotice] = useState<string | null>(null)

  const { data: rawRows = [], isLoading } = useQuery<RawRndRow[]>({
    queryKey: ['campus_rnd_rollup', institutionId],
    enabled: Boolean(institutionId),
    queryFn: async () =>
      fetchAllRows<RawRndRow>((from, to) =>
        supabase
          .from('faculty_research_records')
          .select(
            'id, staff_profile_id, record_type, title, venue_or_agency, indexing_or_level, academic_year, event_date, doi_or_ref, grant_amount, role_label, remarks, verification_status, verified_at, created_at'
          )
          .eq('institution_id', institutionId)
          .order('event_date', { ascending: false, nullsFirst: false })
          .order('created_at', { ascending: false })
          .order('id', { ascending: true })
          .range(from, to)
      ),
  })

  const staffLookup = useMemo(() => {
    const map = new Map<string, FacultyStaffDirectoryItem>()
    for (const s of directory) map.set(s.id, s)
    return map
  }, [directory])

  const enrichedRows = useMemo<EnrichedCampusRndRow[]>(() => {
    return rawRows.map((r) => {
      const sp = staffLookup.get(r.staff_profile_id)
      const branch = (sp?.branch_label || sp?.unit_code || sp?.department_label || 'GEN').toUpperCase()
      return {
        ...r,
        employee_code: sp?.employee_code ?? 'STAFF',
        full_name: sp?.full_name ?? 'Staff Member',
        designation: sp?.designation ?? 'Faculty',
        department_label: sp?.department_label ?? branch,
        branch_code: branch,
        staff_category: sp?.staff_category ?? 'TEACHING',
      }
    })
  }, [rawRows, staffLookup])

  const academicYears = useMemo(() => {
    const set = new Set<string>()
    for (const r of enrichedRows) set.add(r.academic_year || 'Unspecified')
    return Array.from(set).sort((a, b) => b.localeCompare(a))
  }, [enrichedRows])

  const branches = useMemo(() => {
    const set = new Set<string>()
    for (const r of enrichedRows) set.add(r.branch_code)
    return Array.from(set).sort((a, b) => a.localeCompare(b))
  }, [enrichedRows])

  const filteredRows = useMemo(
    () =>
      filterCampusRndRows(enrichedRows, {
        academicYear: ayFilter,
        branch: branchFilter,
        recordType: typeFilter,
        status: statusFilter,
        search,
      }),
    [enrichedRows, ayFilter, branchFilter, typeFilter, statusFilter, search]
  )

  const { departments, totals } = useMemo(
    () => aggregateCampusRndByDepartment(filteredRows),
    [filteredRows]
  )

  const verifyMutation = useMutation({
    mutationFn: async ({ id, status }: { id: string; status: 'VERIFIED' | 'REJECTED' }) => {
      const { error } = await supabase
        .from('faculty_research_records')
        .update({
          verification_status: status,
          verified_by: session?.user.id ?? null,
          verified_at: new Date().toISOString(),
        })
        .eq('id', id)
        .eq('institution_id', institutionId)
      if (error) throw error
    },
    onSuccess: (_, vars) => {
      setNotice(`Record marked ${vars.status}.`)
      queryClient.invalidateQueries({ queryKey: ['campus_rnd_rollup', institutionId] })
      queryClient.invalidateQueries({ queryKey: ['principal_office_brief', institutionId] })
      queryClient.invalidateQueries({ queryKey: ['faculty_staff_360_profile', institutionId] })
    },
  })

  const handleExportMasterCsv = () => {
    if (filteredRows.length === 0) return
    const csv = buildNaacCriterion3MasterCsv(filteredRows)
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `NAAC_Criterion3_Master_RnD_${ayFilter}_${branchFilter}.csv`
    a.click()
    URL.revokeObjectURL(url)
  }

  const handlePrintIqacPdf = async () => {
    const branding = await fetchInstitutionBranding(institutionId, institutionName)

    const deptRowsHtml = departments
      .map(
        (d) => `<tr>
          <td style="border:1px solid #cbd5e1;padding:5px"><strong>${escapeHtml(d.branch_code)}</strong> — ${escapeHtml(d.department_label)}</td>
          <td style="border:1px solid #cbd5e1;padding:5px;text-align:center">${d.faculty_count}</td>
          <td style="border:1px solid #cbd5e1;padding:5px;text-align:center">${d.journals}</td>
          <td style="border:1px solid #cbd5e1;padding:5px;text-align:center">${d.conferences}</td>
          <td style="border:1px solid #cbd5e1;padding:5px;text-align:center">${d.patents}</td>
          <td style="border:1px solid #cbd5e1;padding:5px;text-align:right">${d.grants_count} (₹${d.grants_amount.toLocaleString('en-IN')})</td>
          <td style="border:1px solid #cbd5e1;padding:5px;text-align:center">${d.books}</td>
          <td style="border:1px solid #cbd5e1;padding:5px;text-align:center">${d.fdps}</td>
          <td style="border:1px solid #cbd5e1;padding:5px;text-align:center">${d.phd_awards}</td>
          <td style="border:1px solid #cbd5e1;padding:5px;text-align:center;font-weight:700">${d.total}</td>
        </tr>`
      )
      .join('')

    const ledgerHtml = filteredRows
      .slice(0, 120)
      .map(
        (r, i) => `<tr>
          <td style="border:1px solid #cbd5e1;padding:4px;text-align:center">${i + 1}</td>
          <td style="border:1px solid #cbd5e1;padding:4px">${escapeHtml(r.branch_code)}</td>
          <td style="border:1px solid #cbd5e1;padding:4px"><strong>${escapeHtml(r.full_name)}</strong> (${escapeHtml(r.employee_code)})</td>
          <td style="border:1px solid #cbd5e1;padding:4px">${escapeHtml(RND_TYPE_META[r.record_type]?.label ?? r.record_type)}</td>
          <td style="border:1px solid #cbd5e1;padding:4px">${escapeHtml(r.title)}${r.doi_or_ref ? `<br/><span style="color:#475569;font-size:8.5px">Ref: ${escapeHtml(r.doi_or_ref)}</span>` : ''}</td>
          <td style="border:1px solid #cbd5e1;padding:4px">${escapeHtml(r.venue_or_agency ?? '—')} ${r.indexing_or_level ? `(${escapeHtml(r.indexing_or_level)})` : ''}</td>
          <td style="border:1px solid #cbd5e1;padding:4px;text-align:center">${escapeHtml(r.academic_year ?? r.event_date ?? '—')}</td>
          <td style="border:1px solid #cbd5e1;padding:4px;text-align:center">${escapeHtml(r.verification_status)}</td>
        </tr>`
      )
      .join('')

    openBrandedPrintWindow({
      title: `IQAC_NAAC_RnD_Rollup_${ayFilter}`,
      landscape: true,
      branding,
      bodyHtml: `
        ${renderBrandedHeaderHtml(
          branding,
          'INSTITUTIONAL R&D, PUBLICATIONS, GRANTS & FDP SUMMARY (IQAC / NAAC CRITERION 3)',
          `Scope: AY ${ayFilter} · Department: ${branchFilter} · Filter: ${statusFilter}`
        )}
        <div style="display:grid;grid-template-columns:repeat(6,1fr);gap:8px;margin:10px 0;font-size:10px">
          <div style="border:1px solid #cbd5e1;border-radius:6px;padding:6px;background:#f8fafc"><strong>Total Records</strong><div style="font-size:15px;font-weight:800">${totals.total} (${totals.verified} ✓)</div></div>
          <div style="border:1px solid #cbd5e1;border-radius:6px;padding:6px;background:#f8fafc"><strong>Journals / Conf</strong><div style="font-size:15px;font-weight:800">${totals.journals} / ${totals.conferences}</div></div>
          <div style="border:1px solid #cbd5e1;border-radius:6px;padding:6px;background:#f8fafc"><strong>Patents</strong><div style="font-size:15px;font-weight:800">${totals.patents}</div></div>
          <div style="border:1px solid #cbd5e1;border-radius:6px;padding:6px;background:#f8fafc"><strong>Funded Grants</strong><div style="font-size:15px;font-weight:800">₹${totals.grantsAmount.toLocaleString('en-IN')}</div></div>
          <div style="border:1px solid #cbd5e1;border-radius:6px;padding:6px;background:#f8fafc"><strong>FDPs &amp; Books</strong><div style="font-size:15px;font-weight:800">${totals.fdps} / ${totals.books}</div></div>
          <div style="border:1px solid #cbd5e1;border-radius:6px;padding:6px;background:#f8fafc"><strong>Faculty Active</strong><div style="font-size:15px;font-weight:800">${totals.contributingFaculty}</div></div>
        </div>
        <h3 style="margin:12px 0 4px;font-size:11px;text-transform:uppercase;color:#1e1b4b">Department-Wise R&amp;D Matrix</h3>
        <table style="width:100%;border-collapse:collapse;font-size:9.5px">
          <thead>
            <tr style="background:#f1f5f9">
              <th style="border:1px solid #cbd5e1;padding:5px;text-align:left">Department</th>
              <th style="border:1px solid #cbd5e1;padding:5px">Faculty</th>
              <th style="border:1px solid #cbd5e1;padding:5px">Journals</th>
              <th style="border:1px solid #cbd5e1;padding:5px">Conf.</th>
              <th style="border:1px solid #cbd5e1;padding:5px">Patents</th>
              <th style="border:1px solid #cbd5e1;padding:5px;text-align:right">Grants (₹)</th>
              <th style="border:1px solid #cbd5e1;padding:5px">Books</th>
              <th style="border:1px solid #cbd5e1;padding:5px">FDPs</th>
              <th style="border:1px solid #cbd5e1;padding:5px">PhD/Awds</th>
              <th style="border:1px solid #cbd5e1;padding:5px">Total</th>
            </tr>
          </thead>
          <tbody>${deptRowsHtml || '<tr><td colspan="10" style="padding:8px;text-align:center">No records</td></tr>'}</tbody>
        </table>
        <h3 style="margin:14px 0 4px;font-size:11px;text-transform:uppercase;color:#1e1b4b">Detailed R&amp;D / FDP Annexure (${Math.min(filteredRows.length, 120)} of ${filteredRows.length})</h3>
        <table style="width:100%;border-collapse:collapse;font-size:9px">
          <thead>
            <tr style="background:#f1f5f9">
              <th style="border:1px solid #cbd5e1;padding:4px">#</th>
              <th style="border:1px solid #cbd5e1;padding:4px;text-align:left">Dept</th>
              <th style="border:1px solid #cbd5e1;padding:4px;text-align:left">Faculty</th>
              <th style="border:1px solid #cbd5e1;padding:4px;text-align:left">Category</th>
              <th style="border:1px solid #cbd5e1;padding:4px;text-align:left">Title &amp; Ref</th>
              <th style="border:1px solid #cbd5e1;padding:4px;text-align:left">Venue / Agency</th>
              <th style="border:1px solid #cbd5e1;padding:4px">AY</th>
              <th style="border:1px solid #cbd5e1;padding:4px">Status</th>
            </tr>
          </thead>
          <tbody>${ledgerHtml || '<tr><td colspan="8" style="padding:8px;text-align:center">No records</td></tr>'}</tbody>
        </table>
      `,
    })
  }

  return (
    <div className="space-y-5 text-xs">
      {notice && (
        <div className="flex items-center justify-between gap-2 rounded-lg bg-emerald-50 border border-emerald-200 px-3.5 py-2 text-emerald-800">
          <span className="inline-flex items-center gap-1.5">
            <CheckCircle2 className="h-4 w-4 text-emerald-600 shrink-0" /> {notice}
          </span>
          <button type="button" onClick={() => setNotice(null)}>
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {/* Filter & Export Toolbar */}
      <div className="rounded-xl border border-slate-200 bg-white p-4 space-y-3 shadow-xs">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-extrabold text-[#1A1C4B] flex items-center gap-1.5">
              <Award className="h-4 w-4 text-purple-600" />
              Institution-Wide R&amp;D, Publications, Patents, Grants &amp; FDPs (IQAC / NAAC Criterion 3)
            </h2>
            <p className="text-[11px] text-slate-500">
              Aggregated across all departments with 1-click NAAC Criterion 3 Master CSV and Landscape IQAC PDF export.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={filteredRows.length === 0}
              onClick={handleExportMasterCsv}
              className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-300 bg-emerald-50 px-3 py-1.5 font-semibold text-emerald-900 hover:bg-emerald-100 disabled:opacity-40"
            >
              <Download className="h-3.5 w-3.5" /> NAAC Criterion 3 CSV
            </button>
            <button
              type="button"
              disabled={filteredRows.length === 0}
              onClick={() => void handlePrintIqacPdf()}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#1A1C4B] px-3.5 py-1.5 font-semibold text-white hover:bg-indigo-900 disabled:opacity-40"
            >
              <Printer className="h-3.5 w-3.5 text-amber-300" /> Print IQAC PDF
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2">
          <div className="relative">
            <Search className="h-3.5 w-3.5 text-slate-400 absolute left-2.5 top-2.5" />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search title, faculty, IEEE, DOI..."
              className="w-full rounded-md border border-slate-300 pl-8 pr-2.5 py-1.5"
            />
          </div>
          <select
            aria-label="Filter by Academic Year"
            value={ayFilter}
            onChange={(e) => setAyFilter(e.target.value)}
            className="rounded-md border border-slate-300 bg-white px-2.5 py-1.5"
          >
            <option value="ALL">All Academic Years</option>
            {academicYears.map((ay) => (
              <option key={ay} value={ay}>
                AY {ay}
              </option>
            ))}
          </select>
          <select
            aria-label="Filter by Department"
            value={branchFilter}
            onChange={(e) => setBranchFilter(e.target.value)}
            className="rounded-md border border-slate-300 bg-white px-2.5 py-1.5"
          >
            <option value="ALL">All Departments</option>
            {branches.map((b) => (
              <option key={b} value={b}>
                {b}
              </option>
            ))}
          </select>
          <select
            aria-label="Filter by R&D Category"
            value={typeFilter}
            onChange={(e) => setTypeFilter(e.target.value as 'ALL' | ResearchRecordType)}
            className="rounded-md border border-slate-300 bg-white px-2.5 py-1.5"
          >
            <option value="ALL">All Categories</option>
            {(Object.keys(RND_TYPE_META) as ResearchRecordType[]).map((k) => (
              <option key={k} value={k}>
                {RND_TYPE_META[k].label}
              </option>
            ))}
          </select>
          <select
            aria-label="Filter by Verification Status"
            value={statusFilter}
            onChange={(e) =>
              setStatusFilter(e.target.value as 'NON_REJECTED' | 'VERIFIED' | 'PENDING' | 'ALL')
            }
            className="rounded-md border border-slate-300 bg-white px-2.5 py-1.5"
          >
            <option value="NON_REJECTED">Verified + Pending</option>
            <option value="VERIFIED">Verified Only (NAAC Final)</option>
            <option value="PENDING">Pending Verification</option>
            <option value="ALL">All (incl. Rejected)</option>
          </select>
        </div>
      </div>

      {/* 6-Tile Campus KPI Strip */}
      <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-2.5">
        <div className="rounded-xl border border-indigo-200 bg-indigo-50/60 p-3">
          <p className="text-[10px] font-bold uppercase text-indigo-700">Total Records</p>
          <p className="text-xl font-extrabold text-indigo-950 mt-0.5">{totals.total}</p>
          <p className="text-[10px] text-indigo-700">
            {totals.verified} verified · {totals.pending} pending
          </p>
        </div>
        <div className="rounded-xl border border-sky-200 bg-sky-50/60 p-3">
          <p className="text-[10px] font-bold uppercase text-sky-800">Papers Published</p>
          <p className="text-xl font-extrabold text-sky-950 mt-0.5">{totals.journals + totals.conferences}</p>
          <p className="text-[10px] text-sky-800">
            {totals.journals} Journals · {totals.conferences} Conf.
          </p>
        </div>
        <div className="rounded-xl border border-purple-200 bg-purple-50/60 p-3">
          <p className="text-[10px] font-bold uppercase text-purple-800">Patents</p>
          <p className="text-xl font-extrabold text-purple-950 mt-0.5">{totals.patents}</p>
          <p className="text-[10px] text-purple-700">{totals.books} Book / Chapter(s)</p>
        </div>
        <div className="rounded-xl border border-emerald-200 bg-emerald-50/60 p-3">
          <p className="text-[10px] font-bold uppercase text-emerald-800">Funded Grants</p>
          <p className="text-xl font-extrabold text-emerald-950 mt-0.5">
            ₹{totals.grantsAmount.toLocaleString('en-IN')}
          </p>
          <p className="text-[10px] text-emerald-700">{totals.grantsCount} sanctioned grant(s)</p>
        </div>
        <div className="rounded-xl border border-teal-200 bg-teal-50/60 p-3">
          <p className="text-[10px] font-bold uppercase text-teal-800">FDPs / Workshops</p>
          <p className="text-xl font-extrabold text-teal-950 mt-0.5">{totals.fdps}</p>
          <p className="text-[10px] text-teal-700">{totals.phdAwards} PhD / Award(s)</p>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-3">
          <p className="text-[10px] font-bold uppercase text-slate-600">Contributing Staff</p>
          <p className="text-xl font-extrabold text-slate-900 mt-0.5">{totals.contributingFaculty}</p>
          <p className="text-[10px] text-slate-500">across {departments.length} dept(s)</p>
        </div>
      </div>

      {/* Department-Wise Rollup Matrix */}
      <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
        <div className="px-4 py-3 bg-slate-50 border-b border-slate-200 flex items-center justify-between">
          <span className="font-bold text-slate-900 inline-flex items-center gap-1.5">
            <Building2 className="h-4 w-4 text-indigo-600" />
            Department-Wise R&amp;D &amp; FDP Matrix (Click a row to filter)
          </span>
          {branchFilter !== 'ALL' && (
            <button
              type="button"
              onClick={() => setBranchFilter('ALL')}
              className="text-indigo-600 font-semibold hover:underline"
            >
              Show all departments
            </button>
          )}
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50/70 text-slate-600 border-b border-slate-200">
              <tr>
                <th className="px-3.5 py-2.5">Department</th>
                <th className="px-3 py-2.5 text-center">Faculty</th>
                <th className="px-3 py-2.5 text-center">Journals</th>
                <th className="px-3 py-2.5 text-center">Conf.</th>
                <th className="px-3 py-2.5 text-center">Patents</th>
                <th className="px-3 py-2.5 text-right">Grants (₹)</th>
                <th className="px-3 py-2.5 text-center">Books</th>
                <th className="px-3 py-2.5 text-center">FDPs</th>
                <th className="px-3 py-2.5 text-center">PhD/Awds</th>
                <th className="px-3 py-2.5 text-center">Total</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {isLoading ? (
                <tr>
                  <td colSpan={10} className="px-4 py-8 text-center text-slate-500">
                    Loading campus R&amp;D rollup...
                  </td>
                </tr>
              ) : departments.length === 0 ? (
                <tr>
                  <td colSpan={10} className="px-4 py-8 text-center text-slate-500">
                    No R&amp;D or FDP records match the current filter. Faculty can submit entries from <strong>/faculty</strong> or admins can add them in any 360° Dossier.
                  </td>
                </tr>
              ) : (
                <>
                  {departments.map((d) => (
                    <tr
                      key={d.branch_code}
                      onClick={() => setBranchFilter(branchFilter === d.branch_code ? 'ALL' : d.branch_code)}
                      className={cn(
                        'cursor-pointer transition',
                        branchFilter === d.branch_code ? 'bg-indigo-50/80' : 'hover:bg-slate-50'
                      )}
                    >
                      <td className="px-3.5 py-2.5">
                        <span className="font-mono font-bold text-indigo-900">{d.branch_code}</span>{' '}
                        <span className="text-slate-600">— {d.department_label}</span>
                      </td>
                      <td className="px-3 py-2.5 text-center font-mono">{d.faculty_count}</td>
                      <td className="px-3 py-2.5 text-center font-mono">{d.journals}</td>
                      <td className="px-3 py-2.5 text-center font-mono">{d.conferences}</td>
                      <td className="px-3 py-2.5 text-center font-mono">{d.patents}</td>
                      <td className="px-3 py-2.5 text-right font-mono">
                        {d.grants_amount > 0 ? `₹${d.grants_amount.toLocaleString('en-IN')}` : '—'}
                      </td>
                      <td className="px-3 py-2.5 text-center font-mono">{d.books}</td>
                      <td className="px-3 py-2.5 text-center font-mono">{d.fdps}</td>
                      <td className="px-3 py-2.5 text-center font-mono">{d.phd_awards}</td>
                      <td className="px-3 py-2.5 text-center font-mono font-extrabold text-[#1A1C4B]">{d.total}</td>
                    </tr>
                  ))}
                  <tr className="bg-slate-100/90 font-extrabold text-slate-900">
                    <td className="px-3.5 py-2.5">CAMPUS TOTAL</td>
                    <td className="px-3 py-2.5 text-center font-mono">{totals.contributingFaculty}</td>
                    <td className="px-3 py-2.5 text-center font-mono">{totals.journals}</td>
                    <td className="px-3 py-2.5 text-center font-mono">{totals.conferences}</td>
                    <td className="px-3 py-2.5 text-center font-mono">{totals.patents}</td>
                    <td className="px-3 py-2.5 text-right font-mono">
                      ₹{totals.grantsAmount.toLocaleString('en-IN')}
                    </td>
                    <td className="px-3 py-2.5 text-center font-mono">{totals.books}</td>
                    <td className="px-3 py-2.5 text-center font-mono">{totals.fdps}</td>
                    <td className="px-3 py-2.5 text-center font-mono">{totals.phdAwards}</td>
                    <td className="px-3 py-2.5 text-center font-mono">{totals.total}</td>
                  </tr>
                </>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Master Campus Ledger */}
      <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
        <div className="px-4 py-3 bg-slate-50 border-b border-slate-200 flex items-center justify-between">
          <span className="font-bold text-slate-900">
            Campus R&amp;D &amp; FDP Master Ledger ({filteredRows.length})
          </span>
          <span className="text-[11px] text-slate-500">Click any faculty name to open their 360° Dossier</span>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50/70 text-slate-600 border-b border-slate-200">
              <tr>
                <th className="px-3.5 py-2.5">Faculty &amp; Dept</th>
                <th className="px-3.5 py-2.5">Category</th>
                <th className="px-3.5 py-2.5">Title &amp; Reference</th>
                <th className="px-3.5 py-2.5">Venue / Agency</th>
                <th className="px-3.5 py-2.5 text-center">AY / Date</th>
                <th className="px-3.5 py-2.5 text-center">Status</th>
                {canVerify && <th className="px-3.5 py-2.5 text-right">Verify</th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filteredRows.length === 0 ? (
                <tr>
                  <td colSpan={canVerify ? 7 : 6} className="px-4 py-8 text-center text-slate-500">
                    No matching records.
                  </td>
                </tr>
              ) : (
                filteredRows.slice(0, 150).map((r) => {
                  const meta = RND_TYPE_META[r.record_type] ?? {
                    label: r.record_type,
                    badgeCls: 'bg-slate-100 text-slate-700',
                  }
                  return (
                    <tr key={r.id} className="hover:bg-slate-50">
                      <td className="px-3.5 py-2.5 whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => onSelectFaculty(r.staff_profile_id)}
                          className="font-bold text-indigo-700 hover:underline text-left"
                        >
                          {r.full_name}
                        </button>
                        <p className="text-[10px] text-slate-500 font-mono">
                          {r.employee_code} · {r.branch_code}
                        </p>
                      </td>
                      <td className="px-3.5 py-2.5 whitespace-nowrap">
                        <span className={cn('rounded-full px-2 py-0.5 text-[10px] font-bold', meta.badgeCls)}>
                          {meta.label}
                        </span>
                        {r.indexing_or_level && (
                          <p className="text-[10px] text-slate-500 mt-0.5">{r.indexing_or_level}</p>
                        )}
                      </td>
                      <td className="px-3.5 py-2.5">
                        <p className="font-semibold text-slate-900">{r.title}</p>
                        <p className="text-[10px] text-slate-500">
                          {[
                            r.role_label,
                            r.doi_or_ref ? `Ref: ${r.doi_or_ref}` : null,
                            r.grant_amount ? `₹${Number(r.grant_amount).toLocaleString('en-IN')}` : null,
                          ]
                            .filter(Boolean)
                            .join(' · ') || '—'}
                        </p>
                      </td>
                      <td className="px-3.5 py-2.5 text-slate-600">{r.venue_or_agency || '—'}</td>
                      <td className="px-3.5 py-2.5 text-center whitespace-nowrap text-slate-600">
                        {r.academic_year || '—'}
                        {r.event_date ? <p className="text-[10px] text-slate-400">{r.event_date}</p> : null}
                      </td>
                      <td className="px-3.5 py-2.5 text-center">
                        <span
                          className={cn(
                            'rounded-full px-2 py-0.5 text-[10px] font-bold',
                            r.verification_status === 'VERIFIED'
                              ? 'bg-emerald-100 text-emerald-800'
                              : r.verification_status === 'REJECTED'
                                ? 'bg-rose-100 text-rose-800'
                                : 'bg-amber-100 text-amber-800'
                          )}
                        >
                          {r.verification_status}
                        </span>
                      </td>
                      {canVerify && (
                        <td className="px-3.5 py-2.5 text-right whitespace-nowrap space-x-1">
                          {r.verification_status !== 'VERIFIED' && (
                            <button
                              type="button"
                              onClick={() => verifyMutation.mutate({ id: r.id, status: 'VERIFIED' })}
                              className="p-1 rounded bg-emerald-50 text-emerald-700 hover:bg-emerald-100"
                              title="Verify Record"
                            >
                              <Check className="h-3.5 w-3.5" />
                            </button>
                          )}
                          {r.verification_status !== 'REJECTED' && (
                            <button
                              type="button"
                              onClick={() => verifyMutation.mutate({ id: r.id, status: 'REJECTED' })}
                              className="p-1 rounded bg-rose-50 text-rose-700 hover:bg-rose-100"
                              title="Reject Record"
                            >
                              <X className="h-3.5 w-3.5" />
                            </button>
                          )}
                        </td>
                      )}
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
