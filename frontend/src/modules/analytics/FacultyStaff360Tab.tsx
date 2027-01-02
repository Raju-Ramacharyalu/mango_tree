import { useEffect, useMemo, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  Award,
  BarChart3,
  BookOpen,
  Briefcase,
  CalendarClock,
  Check,
  CheckCircle2,
  ClipboardCheck,
  Download,
  FileCheck2,
  GraduationCap,
  HeartHandshake,
  Layers,
  Lock,
  Mail,
  Phone,
  Plus,
  Printer,
  Search,
  ShieldCheck,
  Trash2,
  User,
  Users,
  Wallet,
  X,
} from 'lucide-react'
import { supabase } from '@/services/supabase'
import { useAppStore } from '@/app/useAppStore'
import type { ExamCycle } from '@/types/exams'
import type {
  FacultyStaff360Response,
  FacultyStaffDirectoryItem,
  ResearchRecordType,
  StaffCategoryType,
} from '@/types/analytics'
import {
  escapeHtml,
  fetchInstitutionBranding,
  openBrandedPrintWindow,
  renderBrandedHeaderHtml,
  signPrivateAssets,
} from '@/modules/exams/printBranding'
import { cn } from '@/utils/cn'
import { FacultyPerformanceTab } from './FacultyPerformanceTab'
import {
  RND_TYPE_META,
  STAFF_CATEGORY_BADGES,
  buildResearchNaacCsv,
  computeLeaveDaysInclusive,
  filterStaffDirectory,
  summarizeLeaveLogs,
  summarizeRemunerationBills,
  summarizeResearchRecords,
  summarizeTeachingDelivery,
} from './faculty360Helpers'

type Faculty360Mode = 'DOSSIER' | 'PASS_RATES'
type DossierSection = 'TEACHING' | 'RND' | 'EXAMS' | 'REMUNERATION' | 'MENTORING_LEAVES'

export function FacultyStaff360Tab({
  institutionId,
  institutionName,
  cycle,
}: {
  institutionId: string
  institutionName: string
  cycle: ExamCycle | null
}) {
  const queryClient = useQueryClient()
  const { activeAcademicYear, session } = useAppStore()

  const [mode, setMode] = useState<Faculty360Mode>('DOSSIER')
  const [dossierSection, setDossierSection] = useState<DossierSection>('TEACHING')

  const [searchInput, setSearchInput] = useState('')
  const [deptFilter, setDeptFilter] = useState('ALL')
  const [catFilter, setCatFilter] = useState<'ALL' | StaffCategoryType>('ALL')
  const [statusFilter, setStatusFilter] = useState<'ALL' | 'ACTIVE' | 'INACTIVE'>('ACTIVE')
  const [activeQuery, setActiveQuery] = useState('')
  const [signedStaffPhoto, setSignedStaffPhoto] = useState<string | null>(null)

  // R&D Inline Entry State
  const [rndFormOpen, setRndFormOpen] = useState(false)
  const [rndType, setRndType] = useState<ResearchRecordType>('JOURNAL')
  const [rndTitle, setRndTitle] = useState('')
  const [rndVenue, setRndVenue] = useState('')
  const [rndIndex, setRndIndex] = useState('')
  const [rndAy, setRndAy] = useState(activeAcademicYear || '2026-27')
  const [rndDate, setRndDate] = useState('')
  const [rndDoi, setRndDoi] = useState('')
  const [rndGrant, setRndGrant] = useState('')
  const [rndRole, setRndRole] = useState('')
  const [rndNotice, setRndNotice] = useState<string | null>(null)
  const [rndError, setRndError] = useState<string | null>(null)

  const { data: directory = [], isLoading: loadingDir } = useQuery<FacultyStaffDirectoryItem[]>({
    queryKey: ['faculty_staff_directory', institutionId],
    enabled: Boolean(institutionId),
    staleTime: 60_000,
    queryFn: async () => {
      const { data, error } = await supabase.rpc('get_faculty_staff_directory', {
        p_institution_id: institutionId,
      })
      if (error) throw error
      return (data ?? []) as FacultyStaffDirectoryItem[]
    },
  })

  const {
    data: dossier,
    isLoading: loadingDossier,
    error: dossierError,
  } = useQuery<FacultyStaff360Response>({
    queryKey: ['faculty_staff_360_profile', institutionId, activeQuery],
    enabled: Boolean(institutionId && activeQuery),
    queryFn: async () => {
      const { data, error } = await supabase.rpc('get_faculty_staff_360_profile', {
        p_institution_id: institutionId,
        p_query: activeQuery,
      })
      if (error) throw error
      return data as FacultyStaff360Response
    },
  })

  useEffect(() => {
    const path = dossier?.staff?.photo_url?.trim()
    if (!path) {
      setSignedStaffPhoto(null)
      return
    }
    let cancelled = false
    signPrivateAssets([path], 600).then((map) => {
      if (!cancelled) setSignedStaffPhoto(map.get(path) ?? null)
    })
    return () => {
      cancelled = true
    }
  }, [dossier?.staff?.photo_url])

  const departments = useMemo(() => {
    const set = new Set<string>()
    for (const s of directory) {
      set.add((s.branch_label || s.unit_code || s.department_label || 'GEN').toUpperCase())
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b))
  }, [directory])

  const filteredDirectory = useMemo(
    () =>
      filterStaffDirectory(directory, {
        search: searchInput,
        department: deptFilter,
        category: catFilter,
        status: statusFilter,
      }),
    [directory, searchInput, deptFilter, catFilter, statusFilter]
  )

  const catCounts = useMemo(() => {
    const counts: Record<StaffCategoryType, number> = {
      TEACHING: 0,
      TECHNICAL_LAB: 0,
      ADMINISTRATIVE: 0,
      NON_TEACHING: 0,
    }
    for (const d of directory) {
      if (!d.is_active) continue
      const key = (d.staff_category in counts ? d.staff_category : 'TEACHING') as StaffCategoryType
      counts[key] += 1
    }
    return counts
  }, [directory])

  const openDossierFor = (query: string) => {
    setActiveQuery(query)
    setMode('DOSSIER')
  }

  const staff = dossier?.staff
  const allocations = dossier?.allocations ?? []
  const iaDuties = dossier?.ia_duties ?? []
  const seeNominations = dossier?.see_nominations ?? []
  const invigDuties = dossier?.invigilation_duties ?? []
  const evalDuties = dossier?.evaluation_duties ?? []
  const remBills = dossier?.remuneration_bills ?? []
  const leaves = dossier?.leave_logs ?? []
  const mentoring = dossier?.mentoring_plans ?? []
  const researchRecords = dossier?.research_records ?? []
  const qbank = dossier?.qbank_summary ?? { total: 0, approved: 0, submitted: 0, courses_count: 0 }

  const teachMetrics = useMemo(() => summarizeTeachingDelivery(allocations), [allocations])
  const remMetrics = useMemo(() => summarizeRemunerationBills(remBills), [remBills])
  const leaveMetrics = useMemo(() => summarizeLeaveLogs(leaves), [leaves])
  const rndMetrics = useMemo(() => summarizeResearchRecords(researchRecords), [researchRecords])
  const totalExamDuties =
    iaDuties.length + seeNominations.length + invigDuties.length + evalDuties.length
  const totalScriptsEvaluated = evalDuties.reduce((s, d) => s + Number(d.assigned_scripts_count || 0), 0)

  const addRndMutation = useMutation({
    mutationFn: async () => {
      if (!staff) throw new Error('Select a staff profile first.')
      if (!rndTitle.trim()) throw new Error('Title is required.')
      const parsedGrant = rndGrant.trim() ? Number(rndGrant) : null
      if (parsedGrant !== null && (Number.isNaN(parsedGrant) || parsedGrant < 0)) {
        throw new Error('Grant amount must be a valid positive number.')
      }
      const autoVerified = Boolean(dossier?.can_verify_rnd)
      const { error } = await supabase.from('faculty_research_records').insert({
        institution_id: institutionId,
        staff_profile_id: staff.id,
        record_type: rndType,
        title: rndTitle.trim(),
        venue_or_agency: rndVenue.trim() || null,
        indexing_or_level: rndIndex.trim() || null,
        academic_year: rndAy.trim() || activeAcademicYear || '2026-27',
        event_date: rndDate || null,
        doi_or_ref: rndDoi.trim() || null,
        grant_amount: parsedGrant,
        role_label: rndRole.trim() || null,
        verification_status: autoVerified ? 'VERIFIED' : 'PENDING',
        verified_by: autoVerified ? (session?.user.id ?? null) : null,
        verified_at: autoVerified ? new Date().toISOString() : null,
        created_by: session?.user.id ?? null,
        updated_by: session?.user.id ?? null,
      })
      if (error) throw error
    },
    onSuccess: () => {
      setRndError(null)
      setRndNotice('R&D / Achievement record added.')
      setRndFormOpen(false)
      setRndTitle('')
      setRndVenue('')
      setRndIndex('')
      setRndDate('')
      setRndDoi('')
      setRndGrant('')
      setRndRole('')
      queryClient.invalidateQueries({ queryKey: ['faculty_staff_360_profile', institutionId, activeQuery] })
      queryClient.invalidateQueries({ queryKey: ['faculty_staff_directory', institutionId] })
      queryClient.invalidateQueries({ queryKey: ['principal_office_brief', institutionId] })
    },
    onError: (err) => setRndError(err instanceof Error ? err.message : 'Failed to save R&D record'),
  })

  const verifyRndMutation = useMutation({
    mutationFn: async ({ id, status }: { id: string; status: 'VERIFIED' | 'REJECTED' }) => {
      const { error } = await supabase
        .from('faculty_research_records')
        .update({
          verification_status: status,
          verified_by: session?.user.id ?? null,
          verified_at: new Date().toISOString(),
          updated_by: session?.user.id ?? null,
        })
        .eq('id', id)
        .eq('institution_id', institutionId)
      if (error) throw error
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['faculty_staff_360_profile', institutionId, activeQuery] })
      queryClient.invalidateQueries({ queryKey: ['principal_office_brief', institutionId] })
    },
  })

  const deleteRndMutation = useMutation({
    mutationFn: async (id: string) => {
      const { error } = await supabase
        .from('faculty_research_records')
        .delete()
        .eq('id', id)
        .eq('institution_id', institutionId)
      if (error) throw error
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['faculty_staff_360_profile', institutionId, activeQuery] })
      queryClient.invalidateQueries({ queryKey: ['faculty_staff_directory', institutionId] })
    },
  })

  const exportRndCsv = () => {
    if (!staff || researchRecords.length === 0) return
    const csv = buildResearchNaacCsv(staff, researchRecords)
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `RnD_NAAC_${staff.employee_code}.csv`
    a.click()
    URL.revokeObjectURL(url)
  }

  const handlePrintDossier = async () => {
    if (!dossier?.found || !staff) return
    const branding = await fetchInstitutionBranding(institutionId, institutionName)
    const catMeta = STAFF_CATEGORY_BADGES[staff.staff_category] ?? STAFF_CATEGORY_BADGES.TEACHING

    const allocRows = allocations
      .map(
        (a) => `<tr>
          <td>${escapeHtml(a.academic_year)} (${escapeHtml(a.term)})</td>
          <td><strong>${escapeHtml(a.course_code)}</strong> — ${escapeHtml(a.course_title)}</td>
          <td>${escapeHtml(a.program_code)} · S${a.semester_number} · ${escapeHtml(a.section_name)}</td>
          <td style="text-align:center">${a.sessions_logged} (${a.hours_logged}h)</td>
          <td style="text-align:center">${a.lesson_topics_total > 0 ? `${a.lesson_topics_completed}/${a.lesson_topics_total}` : '—'}</td>
          <td style="text-align:center">${escapeHtml(a.cie_status ?? '—')}</td>
        </tr>`
      )
      .join('')

    const rndRows = researchRecords
      .filter((r) => r.verification_status !== 'REJECTED')
      .map(
        (r) => `<tr>
          <td>${escapeHtml(RND_TYPE_META[r.record_type]?.label ?? r.record_type)}</td>
          <td><strong>${escapeHtml(r.title)}</strong>${r.doi_or_ref ? `<br/><span style="color:#475569;font-size:9px">Ref: ${escapeHtml(r.doi_or_ref)}</span>` : ''}</td>
          <td>${escapeHtml(r.venue_or_agency ?? '—')}</td>
          <td style="text-align:center">${escapeHtml(r.indexing_or_level ?? '—')}</td>
          <td style="text-align:center">${escapeHtml(r.academic_year ?? r.event_date ?? '—')}</td>
          <td style="text-align:center">${escapeHtml(r.verification_status)}</td>
        </tr>`
      )
      .join('')

    const examSummaryHtml = `
      <table style="width:100%;border-collapse:collapse;font-size:10px;margin-top:6px">
        <thead>
          <tr style="background:#f1f5f9">
            <th style="border:1px solid #cbd5e1;padding:5px">IA QP Sets</th>
            <th style="border:1px solid #cbd5e1;padding:5px">BOE / SEE Nominations</th>
            <th style="border:1px solid #cbd5e1;padding:5px">Invigilation Duties</th>
            <th style="border:1px solid #cbd5e1;padding:5px">Evaluation Duties</th>
            <th style="border:1px solid #cbd5e1;padding:5px">Scripts Evaluated</th>
            <th style="border:1px solid #cbd5e1;padding:5px">QBank Approved / Total</th>
          </tr>
        </thead>
        <tbody>
          <tr>
            <td style="border:1px solid #cbd5e1;padding:6px;text-align:center;font-weight:700">${iaDuties.length}</td>
            <td style="border:1px solid #cbd5e1;padding:6px;text-align:center;font-weight:700">${seeNominations.length}</td>
            <td style="border:1px solid #cbd5e1;padding:6px;text-align:center;font-weight:700">${invigDuties.length}</td>
            <td style="border:1px solid #cbd5e1;padding:6px;text-align:center;font-weight:700">${evalDuties.length}</td>
            <td style="border:1px solid #cbd5e1;padding:6px;text-align:center;font-weight:700">${totalScriptsEvaluated}</td>
            <td style="border:1px solid #cbd5e1;padding:6px;text-align:center;font-weight:700">${qbank.approved} / ${qbank.total}</td>
          </tr>
        </tbody>
      </table>`

    const remSectionHtml = dossier.can_view_finance
      ? `<h3 style="margin:14px 0 4px;font-size:11px;text-transform:uppercase;color:#1e1b4b">Remuneration &amp; Settlements</h3>
         <p style="font-size:10px;margin:0 0 6px;color:#334155">
           Total Bills: <strong>${remMetrics.totalBills}</strong> · Net Payable: <strong>₹${remMetrics.totalNet.toLocaleString('en-IN')}</strong> · Paid: <strong>₹${remMetrics.paidNet.toLocaleString('en-IN')}</strong> · Pending: <strong>₹${remMetrics.pendingNet.toLocaleString('en-IN')}</strong>
         </p>`
      : ''

    openBrandedPrintWindow({
      title: `Faculty_Staff_360_${staff.employee_code}`,
      landscape: false,
      branding,
      bodyHtml: `
        ${renderBrandedHeaderHtml(
          branding,
          'FACULTY / STAFF 360° LONGITUDINAL DOSSIER',
          `${staff.employee_code} · ${staff.designation} · ${staff.department_label}`
        )}
        <div style="margin:10px 0;padding:10px;border:1px solid #cbd5e1;border-radius:8px;background:#f8fafc;display:flex;align-items:center;justify-content:space-between;gap:12px;font-size:10.5px">
          <div style="display:flex;align-items:center;gap:12px">
            ${
              signedStaffPhoto
                ? `<img src="${escapeHtml(signedStaffPhoto)}" style="width:56px;height:68px;object-fit:cover;object-position:top;border-radius:6px;border:1px solid #cbd5e1" alt="" />`
                : ''
            }
            <div>
              <div style="font-size:14px;font-weight:800;color:#0f172a">${escapeHtml(staff.full_name)}</div>
              <div style="margin-top:2px;color:#334155">
                <strong>Employee ID:</strong> ${escapeHtml(staff.employee_code)} &nbsp;|&nbsp;
                <strong>Category:</strong> ${escapeHtml(catMeta.label)} &nbsp;|&nbsp;
                <strong>Status:</strong> ${staff.is_active ? 'ACTIVE' : 'INACTIVE'}
              </div>
              <div style="margin-top:2px;color:#475569">
                <strong>Department:</strong> ${escapeHtml(staff.department_label)} &nbsp;|&nbsp;
                <strong>Email:</strong> ${escapeHtml(staff.email || 'N/A')} &nbsp;|&nbsp;
                <strong>Phone:</strong> ${escapeHtml(staff.phone || 'N/A')}
              </div>
            </div>
          </div>
          <div style="text-align:right;white-space:nowrap">
            <div><strong>Sections Handled:</strong> ${teachMetrics.totalSections}</div>
            <div><strong>R&amp;D / FDPs:</strong> ${rndMetrics.total} (${rndMetrics.verified} verified)</div>
            <div><strong>Mentored Students:</strong> ${mentoring.length}</div>
            <div><strong>Leave Days Recorded:</strong> ${leaveMetrics.totalDays}d (${leaveMetrics.entries})</div>
          </div>
        </div>

        <h3 style="margin:12px 0 4px;font-size:11px;text-transform:uppercase;color:#1e1b4b">Teaching Load &amp; Academic Delivery (${allocations.length})</h3>
        ${
          allocations.length === 0
            ? '<p style="font-size:10px;color:#64748b">No classroom section allocations recorded.</p>'
            : `<table style="width:100%;border-collapse:collapse;font-size:10px">
                <thead>
                  <tr style="background:#f1f5f9">
                    <th style="border:1px solid #cbd5e1;padding:5px;text-align:left">AY / Term</th>
                    <th style="border:1px solid #cbd5e1;padding:5px;text-align:left">Course</th>
                    <th style="border:1px solid #cbd5e1;padding:5px;text-align:left">Class</th>
                    <th style="border:1px solid #cbd5e1;padding:5px">Sessions (Hrs)</th>
                    <th style="border:1px solid #cbd5e1;padding:5px">Lesson Plan</th>
                    <th style="border:1px solid #cbd5e1;padding:5px">CIE</th>
                  </tr>
                </thead>
                <tbody>${allocRows}</tbody>
              </table>`
        }

        <h3 style="margin:14px 0 4px;font-size:11px;text-transform:uppercase;color:#1e1b4b">R&amp;D, Publications, Patents, Grants &amp; FDPs (${rndMetrics.total})</h3>
        ${
          rndMetrics.total === 0
            ? '<p style="font-size:10px;color:#64748b">No R&amp;D or FDP records logged yet.</p>'
            : `<table style="width:100%;border-collapse:collapse;font-size:10px">
                <thead>
                  <tr style="background:#f1f5f9">
                    <th style="border:1px solid #cbd5e1;padding:5px;text-align:left">Type</th>
                    <th style="border:1px solid #cbd5e1;padding:5px;text-align:left">Title &amp; Reference</th>
                    <th style="border:1px solid #cbd5e1;padding:5px;text-align:left">Venue / Agency</th>
                    <th style="border:1px solid #cbd5e1;padding:5px">Index / Level</th>
                    <th style="border:1px solid #cbd5e1;padding:5px">AY / Date</th>
                    <th style="border:1px solid #cbd5e1;padding:5px">Status</th>
                  </tr>
                </thead>
                <tbody>${rndRows}</tbody>
              </table>`
        }

        <h3 style="margin:14px 0 4px;font-size:11px;text-transform:uppercase;color:#1e1b4b">Examination &amp; COE Track Record</h3>
        ${examSummaryHtml}
        ${remSectionHtml}
      `,
    })
  }

  return (
    <div className="space-y-5">
      {/* Mode Switcher */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex rounded-xl border border-slate-200 bg-white p-1 text-xs shadow-xs">
          <button
            type="button"
            onClick={() => setMode('DOSSIER')}
            className={cn(
              'inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 font-semibold transition',
              mode === 'DOSSIER'
                ? 'bg-[#1A1C4B] text-white shadow-xs'
                : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900'
            )}
          >
            <Users className="h-3.5 w-3.5" />
            Faculty / Staff 360° Dossier
          </button>
          <button
            type="button"
            onClick={() => setMode('PASS_RATES')}
            className={cn(
              'inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 font-semibold transition',
              mode === 'PASS_RATES'
                ? 'bg-[#1A1C4B] text-white shadow-xs'
                : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900'
            )}
          >
            <BarChart3 className="h-3.5 w-3.5" />
            Course Pass Rates ({cycle?.code ?? 'Cycle'})
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
          <span className="rounded-full bg-indigo-50 border border-indigo-200 px-2.5 py-1 font-semibold text-indigo-900">
            Teaching: {catCounts.TEACHING}
          </span>
          <span className="rounded-full bg-teal-50 border border-teal-200 px-2.5 py-1 font-semibold text-teal-900">
            Tech / Lab: {catCounts.TECHNICAL_LAB}
          </span>
          <span className="rounded-full bg-amber-50 border border-amber-200 px-2.5 py-1 font-semibold text-amber-900">
            Office / Admin: {catCounts.ADMINISTRATIVE}
          </span>
          <span className="rounded-full bg-slate-100 border border-slate-300 px-2.5 py-1 font-semibold text-slate-700">
            Non-Teaching: {catCounts.NON_TEACHING}
          </span>
        </div>
      </div>

      {mode === 'PASS_RATES' ? (
        <FacultyPerformanceTab
          institutionId={institutionId}
          cycle={cycle}
          onSelectFaculty={(query) => openDossierFor(query)}
        />
      ) : (
        <div className="space-y-5">
          {/* Search Bar + Directory Filter Strip */}
          <div className="rounded-xl border border-slate-200 bg-white p-4 space-y-3 shadow-xs">
            <form
              onSubmit={(e) => {
                e.preventDefault()
                if (searchInput.trim()) setActiveQuery(searchInput.trim())
              }}
              className="grid grid-cols-1 md:grid-cols-12 gap-2"
            >
              <div className="relative md:col-span-5">
                <Search className="h-4 w-4 text-slate-400 absolute left-3 top-2.5" />
                <input
                  type="text"
                  placeholder="Search by Name, Employee ID (e.g. EC2619), Designation, or Email..."
                  value={searchInput}
                  onChange={(e) => setSearchInput(e.target.value)}
                  className="w-full rounded-md border border-slate-300 pl-9 pr-3 py-2 text-xs"
                />
              </div>
              <select
                aria-label="Filter by Staff Category"
                value={catFilter}
                onChange={(e) => setCatFilter(e.target.value as 'ALL' | StaffCategoryType)}
                className="md:col-span-2 rounded-md border border-slate-300 px-2.5 py-2 text-xs bg-white"
              >
                <option value="ALL">All Staff ({directory.length})</option>
                <option value="TEACHING">Teaching Faculty</option>
                <option value="TECHNICAL_LAB">Technical / Lab</option>
                <option value="ADMINISTRATIVE">Office / Admin</option>
                <option value="NON_TEACHING">Non-Teaching / Support</option>
              </select>
              <select
                aria-label="Filter by Department"
                value={deptFilter}
                onChange={(e) => setDeptFilter(e.target.value)}
                className="md:col-span-2 rounded-md border border-slate-300 px-2.5 py-2 text-xs bg-white"
              >
                <option value="ALL">All Departments</option>
                {departments.map((d) => (
                  <option key={d} value={d}>
                    {d}
                  </option>
                ))}
              </select>
              <select
                aria-label="Filter by Status"
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value as 'ALL' | 'ACTIVE' | 'INACTIVE')}
                className="md:col-span-1 rounded-md border border-slate-300 px-2 py-2 text-xs bg-white"
              >
                <option value="ACTIVE">Active</option>
                <option value="ALL">All</option>
                <option value="INACTIVE">Inactive</option>
              </select>
              <button
                type="submit"
                disabled={!searchInput.trim()}
                className="md:col-span-2 rounded-md bg-indigo-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-indigo-700 disabled:opacity-40"
              >
                Load 360° Dossier
              </button>
            </form>

            {/* Quick-Pick Staff Directory Chips */}
            <div className="pt-2 border-t border-slate-100 space-y-1.5">
              <div className="flex items-center justify-between text-[11px] text-slate-500">
                <span>Select any staff member below ({filteredDirectory.length} matching):</span>
                {activeQuery && (
                  <button
                    type="button"
                    onClick={() => setActiveQuery('')}
                    className="font-semibold text-indigo-600 hover:underline"
                  >
                    Clear selected profile
                  </button>
                )}
              </div>

              {loadingDir ? (
                <p className="text-xs text-slate-400 py-2">Loading faculty &amp; staff directory...</p>
              ) : filteredDirectory.length === 0 ? (
                <p className="text-xs text-slate-400 py-2">No faculty or staff match the current filter.</p>
              ) : (
                <div className="flex flex-wrap gap-1.5 max-h-32 overflow-y-auto py-0.5">
                  {filteredDirectory.slice(0, 80).map((s) => {
                    const selected = staff?.id === s.id
                    const dotCls = (STAFF_CATEGORY_BADGES[s.staff_category] ?? STAFF_CATEGORY_BADGES.TEACHING).dot
                    return (
                      <button
                        key={s.id}
                        type="button"
                        onClick={() => {
                          setActiveQuery(s.id)
                          setSearchInput(s.employee_code)
                        }}
                        className={cn(
                          'inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-medium transition',
                          selected
                            ? 'bg-[#1A1C4B] text-white border-[#1A1C4B] shadow-xs'
                            : 'bg-slate-50 text-slate-700 border-slate-200 hover:border-amber-400 hover:bg-amber-50/50'
                        )}
                      >
                        <span className={cn('h-1.5 w-1.5 rounded-full', dotCls)} />
                        <span className="font-mono font-bold">{s.employee_code}</span>
                        <span className="truncate max-w-[150px]">{s.full_name}</span>
                        <span className={cn('text-[10px]', selected ? 'text-amber-200' : 'text-slate-400')}>
                          · {s.branch_label}
                        </span>
                      </button>
                    )
                  })}
                  {filteredDirectory.length > 80 && (
                    <span className="self-center text-[11px] text-slate-400 px-2">
                      +{filteredDirectory.length - 80} more — narrow with search or department filter
                    </span>
                  )}
                </div>
              )}
            </div>
          </div>

          {dossierError && (
            <div className="rounded-md bg-red-50 border border-red-200 p-3 text-xs text-red-700">
              {(dossierError as Error).message}
            </div>
          )}

          {loadingDossier && (
            <div className="rounded-xl border border-slate-200 bg-white p-8 text-center text-xs text-slate-500">
              Compiling Faculty / Staff 360° longitudinal dossier...
            </div>
          )}

          {dossier && !dossier.found && (
            <div className="rounded-lg border border-amber-200 bg-amber-50 p-4 text-xs text-amber-900">
              {dossier.reason}
            </div>
          )}

          {!activeQuery && !loadingDossier && (
            <div className="rounded-xl border border-dashed border-slate-300 bg-white p-10 text-center space-y-2">
              <GraduationCap className="h-8 w-8 text-indigo-400 mx-auto" />
              <p className="text-sm font-semibold text-slate-800">Select a Faculty or Staff Member</p>
              <p className="text-xs text-slate-500 max-w-md mx-auto">
                Click any chip above or enter an Employee ID to inspect teaching load, R&amp;D publications &amp; FDPs,
                attendance compliance, CIE status, COE duties, remuneration settlements, mentoring uplift, and leaves.
              </p>
            </div>
          )}

          {dossier?.found && staff && (
            <div className="space-y-4">
              {/* Identity Hero Card */}
              <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs space-y-4">
                <div className="flex flex-wrap items-start justify-between gap-4">
                  <div className="flex items-start gap-4 min-w-0">
                    <div className="h-20 w-16 rounded-2xl bg-gradient-to-br from-[#1A1C4B] to-indigo-700 text-amber-300 flex items-center justify-center font-extrabold text-2xl shrink-0 shadow-sm overflow-hidden border border-slate-200">
                      {signedStaffPhoto ? (
                        <img
                          src={signedStaffPhoto}
                          alt={staff.full_name}
                          className="h-full w-full object-cover object-top"
                        />
                      ) : (
                        staff.full_name.trim().replace(/^(dr|prof|mr|mrs|ms)\.?\s+/i, '').charAt(0).toUpperCase() || (
                          <User className="h-7 w-7" />
                        )
                      )}
                    </div>
                    <div className="min-w-0 space-y-1 text-xs">
                      <div className="flex flex-wrap items-center gap-2">
                        <h2 className="text-lg font-extrabold text-[#1A1C4B]">{staff.full_name}</h2>
                        <span
                          className={cn(
                            'rounded-full px-2.5 py-0.5 text-[10px] font-bold',
                            staff.is_active ? 'bg-emerald-100 text-emerald-800' : 'bg-rose-100 text-rose-800'
                          )}
                        >
                          {staff.is_active ? 'ACTIVE' : 'INACTIVE'}
                        </span>
                        <span
                          className={cn(
                            'rounded-full px-2.5 py-0.5 text-[10px] font-bold',
                            (STAFF_CATEGORY_BADGES[staff.staff_category] ?? STAFF_CATEGORY_BADGES.TEACHING).cls
                          )}
                        >
                          {(STAFF_CATEGORY_BADGES[staff.staff_category] ?? STAFF_CATEGORY_BADGES.TEACHING).label}
                        </span>
                        {staff.is_evaluator && (
                          <span className="rounded-full bg-purple-100 text-purple-800 px-2.5 py-0.5 text-[10px] font-bold">
                            Approved Evaluator
                          </span>
                        )}
                      </div>
                      <p className="text-slate-700 font-medium">
                        <span className="font-mono font-bold text-indigo-900">{staff.employee_code}</span> ·{' '}
                        {staff.designation} · <strong>{staff.department_label}</strong>
                      </p>
                      <div className="flex flex-wrap items-center gap-3 text-slate-500 pt-0.5">
                        <span className="inline-flex items-center gap-1">
                          <Mail className="h-3.5 w-3.5" /> {staff.email || 'No email'}
                        </span>
                        <span className="inline-flex items-center gap-1">
                          <Phone className="h-3.5 w-3.5" /> {staff.phone || 'No phone'}
                        </span>
                        <span className="inline-flex items-center gap-1">
                          <ShieldCheck className="h-3.5 w-3.5 text-emerald-600" />
                          Portal:{' '}
                          {staff.has_portal_user
                            ? 'Active (Linked)'
                            : staff.has_pin
                              ? 'Ready for 1st PIN Login'
                              : 'PIN Missing'}{' '}
                          · Vault PIN: {staff.has_pin ? 'Configured' : 'Not Set'}
                        </span>
                      </div>
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={() => void handlePrintDossier()}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-[#1A1C4B] px-3.5 py-2 text-xs font-semibold text-white hover:bg-indigo-900 shrink-0"
                  >
                    <Printer className="h-3.5 w-3.5 text-amber-300" />
                    Print 360° Dossier (A4 PDF)
                  </button>
                </div>

                {/* 6-Tile KPI Strip */}
                <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5 pt-2 border-t border-slate-100 text-xs">
                  <div className="rounded-xl bg-indigo-50/70 border border-indigo-200/80 p-3">
                    <p className="text-[10px] font-bold uppercase text-indigo-700">Sections Handled</p>
                    <p className="text-xl font-extrabold text-indigo-950 mt-0.5">{teachMetrics.totalSections}</p>
                    <p className="text-[10px] text-indigo-700">{teachMetrics.cieApprovedCount} CIE approved</p>
                  </div>
                  <div className="rounded-xl bg-emerald-50/70 border border-emerald-200/80 p-3">
                    <p className="text-[10px] font-bold uppercase text-emerald-700">Classes Logged</p>
                    <p className="text-xl font-extrabold text-emerald-950 mt-0.5">
                      {teachMetrics.totalSessions}{' '}
                      <span className="text-xs font-semibold text-emerald-700">({teachMetrics.totalHours}h)</span>
                    </p>
                    <p className="text-[10px] text-emerald-700">
                      Lesson Plan: {teachMetrics.lessonCompletionPct != null ? `${teachMetrics.lessonCompletionPct}%` : '—'}
                    </p>
                  </div>
                  <div className="rounded-xl bg-purple-50/70 border border-purple-200/80 p-3">
                    <p className="text-[10px] font-bold uppercase text-purple-800">R&amp;D &amp; FDPs</p>
                    <p className="text-xl font-extrabold text-purple-950 mt-0.5">
                      {rndMetrics.total}{' '}
                      <span className="text-xs font-semibold text-purple-700">({rndMetrics.verified} ✓)</span>
                    </p>
                    <p className="text-[10px] text-purple-700">
                      {rndMetrics.publications} Pub · {rndMetrics.patents} Pat · {rndMetrics.fdps} FDP
                    </p>
                  </div>
                  <div className="rounded-xl bg-amber-50/70 border border-amber-200/80 p-3">
                    <p className="text-[10px] font-bold uppercase text-amber-800">COE Exam Duties</p>
                    <p className="text-xl font-extrabold text-amber-950 mt-0.5">{totalExamDuties}</p>
                    <p className="text-[10px] text-amber-800">
                      {invigDuties.length} Invig · {evalDuties.length} Eval ({totalScriptsEvaluated} scr)
                    </p>
                  </div>
                  <div className="rounded-xl bg-sky-50/70 border border-sky-200/80 p-3">
                    <p className="text-[10px] font-bold uppercase text-sky-800">Remuneration</p>
                    {dossier.can_view_finance ? (
                      <>
                        <p className="text-xl font-extrabold text-sky-950 mt-0.5">
                          ₹{remMetrics.totalNet.toLocaleString('en-IN')}
                        </p>
                        <p className="text-[10px] text-sky-700">
                          Paid ₹{remMetrics.paidNet.toLocaleString('en-IN')} · {remMetrics.totalBills} bill(s)
                        </p>
                      </>
                    ) : (
                      <p className="text-[11px] font-semibold text-slate-500 mt-1 inline-flex items-center gap-1">
                        <Lock className="h-3 w-3" /> Restricted
                      </p>
                    )}
                  </div>
                  <div className="rounded-xl bg-slate-50 border border-slate-200 p-3">
                    <p className="text-[10px] font-bold uppercase text-slate-600">Mentoring &amp; Leaves</p>
                    <p className="text-xl font-extrabold text-slate-900 mt-0.5">{mentoring.length} Mentees</p>
                    <p className="text-[10px] text-slate-500">
                      {leaveMetrics.totalDays} leave day(s) ({leaveMetrics.entries})
                    </p>
                  </div>
                </div>
              </div>

              {/* Dossier Sub-Tabs */}
              <div className="flex flex-wrap gap-2 text-xs">
                {(
                  [
                    { id: 'TEACHING', label: `Teaching & Delivery (${allocations.length})`, icon: BookOpen },
                    { id: 'RND', label: `R&D, Publications & FDPs (${researchRecords.length})`, icon: Award },
                    { id: 'EXAMS', label: `COE & Exam Duties (${totalExamDuties})`, icon: ClipboardCheck },
                    {
                      id: 'REMUNERATION',
                      label: dossier.can_view_finance
                        ? `Remuneration & Payouts (${remBills.length})`
                        : 'Remuneration (Restricted)',
                      icon: Wallet,
                    },
                    {
                      id: 'MENTORING_LEAVES',
                      label: `Mentoring & Leaves (${mentoring.length + leaves.length})`,
                      icon: HeartHandshake,
                    },
                  ] as const
                ).map(({ id, label, icon: Icon }) => (
                  <button
                    key={id}
                    type="button"
                    onClick={() => setDossierSection(id)}
                    className={cn(
                      'inline-flex items-center gap-1.5 rounded-full border px-3.5 py-1.5 font-semibold transition',
                      dossierSection === id
                        ? 'bg-indigo-600 text-white border-indigo-600'
                        : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
                    )}
                  >
                    <Icon className="h-3.5 w-3.5" />
                    {label}
                  </button>
                ))}
              </div>

              {/* SECTION 1: TEACHING & DELIVERY */}
              {dossierSection === 'TEACHING' && (
                <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
                  <div className="px-4 py-3 bg-slate-50 border-b border-slate-200 flex items-center justify-between text-xs">
                    <span className="font-bold text-slate-900">
                      Multi-Term Section Allocations, Attendance &amp; CIE Compliance
                    </span>
                    <span className="text-slate-500">{allocations.length} allocation(s)</span>
                  </div>
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-xs">
                      <thead className="bg-slate-50/70 text-slate-600 border-b border-slate-200">
                        <tr>
                          <th className="px-3.5 py-2.5">AY / Term</th>
                          <th className="px-3.5 py-2.5">Course</th>
                          <th className="px-3.5 py-2.5">Class</th>
                          <th className="px-3.5 py-2.5 text-center">Sessions / Hrs</th>
                          <th className="px-3.5 py-2.5 text-center">Avg Class Att %</th>
                          <th className="px-3.5 py-2.5 text-center">Lesson Plan</th>
                          <th className="px-3.5 py-2.5 text-center">CIE Status</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {allocations.length === 0 ? (
                          <tr>
                            <td colSpan={7} className="px-4 py-8 text-center text-slate-500">
                              No classroom teaching allocations recorded for this staff member.
                            </td>
                          </tr>
                        ) : (
                          allocations.map((a) => {
                            const lpPct =
                              a.lesson_topics_total > 0
                                ? Math.round((a.lesson_topics_completed / a.lesson_topics_total) * 100)
                                : null
                            return (
                              <tr key={a.id} className="hover:bg-slate-50">
                                <td className="px-3.5 py-2.5 whitespace-nowrap font-medium text-slate-700">
                                  {a.academic_year} · <span className="font-bold">{a.term}</span>
                                </td>
                                <td className="px-3.5 py-2.5">
                                  <span className="font-mono font-bold text-indigo-900">{a.course_code}</span>
                                  <p className="text-[11px] text-slate-500 truncate max-w-xs">{a.course_title}</p>
                                </td>
                                <td className="px-3.5 py-2.5 whitespace-nowrap text-slate-700">
                                  {a.program_code} · Sem {a.semester_number} · Sec {a.section_name}
                                </td>
                                <td className="px-3.5 py-2.5 text-center font-mono">
                                  {a.sessions_logged} <span className="text-slate-400">({a.hours_logged}h)</span>
                                </td>
                                <td className="px-3.5 py-2.5 text-center font-mono font-semibold">
                                  {a.avg_attendance_pct != null ? `${a.avg_attendance_pct}%` : '—'}
                                </td>
                                <td className="px-3.5 py-2.5 text-center font-mono">
                                  {lpPct != null
                                    ? `${a.lesson_topics_completed}/${a.lesson_topics_total} (${lpPct}%)`
                                    : '—'}
                                </td>
                                <td className="px-3.5 py-2.5 text-center">
                                  {a.cie_status ? (
                                    <span
                                      className={cn(
                                        'rounded-full px-2 py-0.5 text-[10px] font-bold',
                                        a.cie_status === 'APPROVED'
                                          ? 'bg-emerald-100 text-emerald-800'
                                          : a.cie_status === 'SUBMITTED'
                                            ? 'bg-sky-100 text-sky-800'
                                            : 'bg-amber-100 text-amber-800'
                                      )}
                                    >
                                      {a.cie_status}
                                    </span>
                                  ) : (
                                    <span className="text-slate-400">—</span>
                                  )}
                                </td>
                              </tr>
                            )
                          })
                        )}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}

              {/* SECTION 2: R&D, PUBLICATIONS, PATENTS, GRANTS & FDPs */}
              {dossierSection === 'RND' && (
                <div className="space-y-3 text-xs">
                  <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
                    <div className="px-4 py-3 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <p className="font-bold text-slate-900">
                          R&amp;D, Publications, Patents, Grants &amp; FDPs ({researchRecords.length})
                        </p>
                        <p className="text-[11px] text-slate-500">
                          NAAC / NBA Criterion 3 &amp; 6 evidence · Funded Grants Total:{' '}
                          <strong>₹{rndMetrics.grantsTotal.toLocaleString('en-IN')}</strong>
                        </p>
                      </div>
                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          disabled={researchRecords.length === 0}
                          onClick={exportRndCsv}
                          className="inline-flex items-center gap-1 rounded-md border border-emerald-300 bg-emerald-50 px-2.5 py-1.5 font-semibold text-emerald-800 hover:bg-emerald-100 disabled:opacity-40"
                        >
                          <Download className="h-3.5 w-3.5" /> Export NAAC CSV
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setRndError(null)
                            setRndNotice(null)
                            setRndFormOpen((v) => !v)
                          }}
                          className="inline-flex items-center gap-1 rounded-md bg-indigo-600 px-3 py-1.5 font-semibold text-white hover:bg-indigo-700"
                        >
                          <Plus className="h-3.5 w-3.5" /> Add R&amp;D / FDP Entry
                        </button>
                      </div>
                    </div>

                    {rndNotice && (
                      <div className="mx-4 mt-3 rounded-md bg-emerald-50 border border-emerald-200 px-3 py-2 text-emerald-800">
                        {rndNotice}
                      </div>
                    )}
                    {rndError && (
                      <div className="mx-4 mt-3 rounded-md bg-red-50 border border-red-200 px-3 py-2 text-red-700">
                        {rndError}
                      </div>
                    )}

                    {rndFormOpen && (
                      <div className="p-4 bg-indigo-50/40 border-b border-indigo-200 space-y-3">
                        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                          <div>
                            <label className="block font-semibold text-slate-700 mb-1">Category *</label>
                            <select
                              value={rndType}
                              onChange={(e) => setRndType(e.target.value as ResearchRecordType)}
                              className="w-full rounded border border-slate-300 bg-white px-2.5 py-1.5"
                            >
                              {(Object.keys(RND_TYPE_META) as ResearchRecordType[]).map((k) => (
                                <option key={k} value={k}>
                                  {RND_TYPE_META[k].label}
                                </option>
                              ))}
                            </select>
                          </div>
                          <div className="sm:col-span-2">
                            <label className="block font-semibold text-slate-700 mb-1">Title / Topic *</label>
                            <input
                              value={rndTitle}
                              onChange={(e) => setRndTitle(e.target.value)}
                              placeholder="Paper title, patent title, grant title, or FDP name..."
                              className="w-full rounded border border-slate-300 bg-white px-2.5 py-1.5"
                            />
                          </div>
                          <div>
                            <label className="block font-semibold text-slate-700 mb-1">Journal / Agency / Organizer</label>
                            <input
                              value={rndVenue}
                              onChange={(e) => setRndVenue(e.target.value)}
                              placeholder="e.g., IEEE Access, VGST, AICTE ATAL"
                              className="w-full rounded border border-slate-300 bg-white px-2.5 py-1.5"
                            />
                          </div>
                          <div>
                            <label className="block font-semibold text-slate-700 mb-1">Indexing / Level</label>
                            <input
                              value={rndIndex}
                              onChange={(e) => setRndIndex(e.target.value)}
                              placeholder="e.g., SCIE, Scopus, UGC-CARE, Granted"
                              className="w-full rounded border border-slate-300 bg-white px-2.5 py-1.5"
                            />
                          </div>
                          <div>
                            <label className="block font-semibold text-slate-700 mb-1">Role</label>
                            <input
                              value={rndRole}
                              onChange={(e) => setRndRole(e.target.value)}
                              placeholder="First Author / PI / Participant / Guide"
                              className="w-full rounded border border-slate-300 bg-white px-2.5 py-1.5"
                            />
                          </div>
                          <div>
                            <label className="block font-semibold text-slate-700 mb-1">Academic Year</label>
                            <input
                              value={rndAy}
                              onChange={(e) => setRndAy(e.target.value)}
                              placeholder="2026-27"
                              className="w-full rounded border border-slate-300 bg-white px-2.5 py-1.5"
                            />
                          </div>
                          <div>
                            <label className="block font-semibold text-slate-700 mb-1">Date</label>
                            <input
                              type="date"
                              value={rndDate}
                              onChange={(e) => setRndDate(e.target.value)}
                              className="w-full rounded border border-slate-300 bg-white px-2.5 py-1.5"
                            />
                          </div>
                          <div>
                            <label className="block font-semibold text-slate-700 mb-1">DOI / Patent / Sanction No.</label>
                            <input
                              value={rndDoi}
                              onChange={(e) => setRndDoi(e.target.value)}
                              placeholder="DOI / ISBN / Patent App No."
                              className="w-full rounded border border-slate-300 bg-white px-2.5 py-1.5"
                            />
                          </div>
                          <div>
                            <label className="block font-semibold text-slate-700 mb-1">Grant Amount (₹, optional)</label>
                            <input
                              type="number"
                              min={0}
                              value={rndGrant}
                              onChange={(e) => setRndGrant(e.target.value)}
                              placeholder="e.g., 500000"
                              className="w-full rounded border border-slate-300 bg-white px-2.5 py-1.5"
                            />
                          </div>
                        </div>
                        <div className="flex justify-end gap-2">
                          <button
                            type="button"
                            onClick={() => setRndFormOpen(false)}
                            className="rounded border border-slate-300 bg-white px-3 py-1.5 text-slate-700"
                          >
                            Cancel
                          </button>
                          <button
                            type="button"
                            disabled={addRndMutation.isPending || !rndTitle.trim()}
                            onClick={() => addRndMutation.mutate()}
                            className="rounded bg-indigo-600 px-3.5 py-1.5 font-semibold text-white hover:bg-indigo-700 disabled:opacity-40"
                          >
                            {addRndMutation.isPending ? 'Saving...' : 'Save Record'}
                          </button>
                        </div>
                      </div>
                    )}

                    <div className="overflow-x-auto">
                      <table className="w-full text-left text-xs">
                        <thead className="bg-slate-50/70 text-slate-600 border-b border-slate-200">
                          <tr>
                            <th className="px-3.5 py-2.5">Category</th>
                            <th className="px-3.5 py-2.5">Title &amp; Reference</th>
                            <th className="px-3.5 py-2.5">Venue / Agency</th>
                            <th className="px-3.5 py-2.5 text-center">AY / Date</th>
                            <th className="px-3.5 py-2.5 text-center">Verification</th>
                            {dossier.can_verify_rnd && <th className="px-3.5 py-2.5 text-right">Actions</th>}
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {researchRecords.length === 0 ? (
                            <tr>
                              <td colSpan={dossier.can_verify_rnd ? 6 : 5} className="px-4 py-8 text-center text-slate-500">
                                No publications, patents, grants, or FDPs recorded yet. Click <strong>Add R&amp;D / FDP Entry</strong> above.
                              </td>
                            </tr>
                          ) : (
                            researchRecords.map((r) => {
                              const meta = RND_TYPE_META[r.record_type] ?? {
                                label: r.record_type,
                                badgeCls: 'bg-slate-100 text-slate-700',
                              }
                              return (
                                <tr key={r.id} className="hover:bg-slate-50">
                                  <td className="px-3.5 py-2.5 whitespace-nowrap">
                                    <span className={cn('rounded-full px-2 py-0.5 text-[10px] font-bold', meta.badgeCls)}>
                                      {meta.label}
                                    </span>
                                    {r.indexing_or_level && (
                                      <p className="text-[10px] text-slate-500 mt-1">{r.indexing_or_level}</p>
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
                                  {dossier.can_verify_rnd && (
                                    <td className="px-3.5 py-2.5 text-right whitespace-nowrap space-x-1">
                                      {r.verification_status !== 'VERIFIED' && (
                                        <button
                                          type="button"
                                          onClick={() => verifyRndMutation.mutate({ id: r.id, status: 'VERIFIED' })}
                                          className="p-1 rounded bg-emerald-50 text-emerald-700 hover:bg-emerald-100"
                                          title="Verify R&D Record"
                                        >
                                          <Check className="h-3.5 w-3.5" />
                                        </button>
                                      )}
                                      {r.verification_status !== 'REJECTED' && (
                                        <button
                                          type="button"
                                          onClick={() => verifyRndMutation.mutate({ id: r.id, status: 'REJECTED' })}
                                          className="p-1 rounded bg-amber-50 text-amber-700 hover:bg-amber-100"
                                          title="Reject / Flag"
                                        >
                                          <X className="h-3.5 w-3.5" />
                                        </button>
                                      )}
                                      <button
                                        type="button"
                                        onClick={() => {
                                          if (window.confirm('Delete this R&D record?')) deleteRndMutation.mutate(r.id)
                                        }}
                                        className="p-1 rounded text-slate-400 hover:bg-red-50 hover:text-red-600"
                                        title="Delete"
                                      >
                                        <Trash2 className="h-3.5 w-3.5" />
                                      </button>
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
              )}

              {/* SECTION 3: COE & EXAM DUTIES */}
              {dossierSection === 'EXAMS' && (
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 text-xs">
                  <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
                    <div className="px-4 py-2.5 bg-slate-50 border-b border-slate-200 font-bold text-slate-900 flex items-center gap-1.5">
                      <Briefcase className="h-3.5 w-3.5 text-amber-600" />
                      Invigilation Duties ({invigDuties.length})
                    </div>
                    <div className="divide-y divide-slate-100 max-h-64 overflow-y-auto">
                      {invigDuties.length === 0 ? (
                        <p className="p-5 text-center text-slate-400">No invigilation duties recorded.</p>
                      ) : (
                        invigDuties.map((d) => (
                          <div key={d.id} className="px-4 py-2.5 flex items-center justify-between gap-2">
                            <div>
                              <p className="font-bold text-slate-800">
                                {d.exam_date} · {d.session_code} · <span className="text-indigo-800">{d.duty_role}</span>
                              </p>
                              <p className="text-[11px] text-slate-500">
                                {d.cycle_code} · {d.room_number ? `Room ${d.room_number}` : 'Floor / Squad'}
                              </p>
                            </div>
                            <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-bold text-slate-700">
                              {d.status}
                            </span>
                          </div>
                        ))
                      )}
                    </div>
                  </div>

                  <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
                    <div className="px-4 py-2.5 bg-slate-50 border-b border-slate-200 font-bold text-slate-900 flex items-center gap-1.5">
                      <ClipboardCheck className="h-3.5 w-3.5 text-indigo-600" />
                      Script Evaluation Duties ({evalDuties.length})
                    </div>
                    <div className="divide-y divide-slate-100 max-h-64 overflow-y-auto">
                      {evalDuties.length === 0 ? (
                        <p className="p-5 text-center text-slate-400">No script evaluation duties recorded.</p>
                      ) : (
                        evalDuties.map((d) => (
                          <div key={d.id} className="px-4 py-2.5 flex items-center justify-between gap-2">
                            <div className="min-w-0">
                              <p className="font-mono font-bold text-indigo-900 truncate">
                                {d.course_code} — {d.course_title}
                              </p>
                              <p className="text-[11px] text-slate-500">
                                {d.cycle_code} · Rank #{d.fifo_rank} · {d.assigned_bundles_count} bundle(s) /{' '}
                                {d.assigned_scripts_count} scripts
                              </p>
                            </div>
                            <span className="rounded-full bg-indigo-50 px-2 py-0.5 text-[10px] font-bold text-indigo-800 shrink-0">
                              {d.status}
                            </span>
                          </div>
                        ))
                      )}
                    </div>
                  </div>

                  <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
                    <div className="px-4 py-2.5 bg-slate-50 border-b border-slate-200 font-bold text-slate-900 flex items-center gap-1.5">
                      <FileCheck2 className="h-3.5 w-3.5 text-emerald-600" />
                      IA Question Paper Setting ({iaDuties.length})
                    </div>
                    <div className="divide-y divide-slate-100 max-h-64 overflow-y-auto">
                      {!dossier.can_view_coe ? (
                        <p className="p-5 text-center text-slate-400">Restricted to COE / Academic Leadership.</p>
                      ) : iaDuties.length === 0 ? (
                        <p className="p-5 text-center text-slate-400">No IA QP allocations recorded.</p>
                      ) : (
                        iaDuties.map((d) => (
                          <div key={d.id} className="px-4 py-2.5 flex items-center justify-between gap-2">
                            <div className="min-w-0">
                              <p className="font-mono font-bold text-slate-900 truncate">
                                {d.course_code} · IA-{d.ia_number} ({d.num_sets} Set · {d.qp_pattern})
                              </p>
                              <p className="text-[11px] text-slate-500 truncate">
                                {d.cycle_code} · {d.course_title}
                              </p>
                            </div>
                            <span
                              className={cn(
                                'rounded-full px-2 py-0.5 text-[10px] font-bold shrink-0',
                                d.status === 'SUBMITTED'
                                  ? 'bg-emerald-100 text-emerald-800'
                                  : 'bg-amber-100 text-amber-800'
                              )}
                            >
                              {d.status}
                            </span>
                          </div>
                        ))
                      )}
                    </div>
                  </div>

                  <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
                    <div className="px-4 py-2.5 bg-slate-50 border-b border-slate-200 font-bold text-slate-900 flex items-center justify-between">
                      <span className="inline-flex items-center gap-1.5">
                        <Layers className="h-3.5 w-3.5 text-purple-600" />
                        BOE / SEE Setter Nominations ({seeNominations.length})
                      </span>
                      <span className="text-[11px] font-normal text-slate-500">
                        QBank: {qbank.approved}/{qbank.total} approved
                      </span>
                    </div>
                    <div className="divide-y divide-slate-100 max-h-64 overflow-y-auto">
                      {!dossier.can_view_coe ? (
                        <p className="p-5 text-center text-slate-400">Restricted to COE / BOE Leadership.</p>
                      ) : seeNominations.length === 0 ? (
                        <p className="p-5 text-center text-slate-400">No BOE / SEE nominations recorded.</p>
                      ) : (
                        seeNominations.map((n) => (
                          <div key={n.id} className="px-4 py-2.5 flex items-center justify-between gap-2">
                            <div className="min-w-0">
                              <p className="font-mono font-bold text-indigo-900 truncate">
                                {n.course_code} — {n.course_title}
                              </p>
                              <p className="text-[11px] text-slate-500">
                                {n.cycle_code} · {n.department_name}
                              </p>
                            </div>
                            <span
                              className={cn(
                                'rounded-full px-2 py-0.5 text-[10px] font-bold shrink-0',
                                n.paper_submitted || n.is_received
                                  ? 'bg-emerald-100 text-emerald-800'
                                  : n.is_selected
                                    ? 'bg-sky-100 text-sky-800'
                                    : 'bg-slate-100 text-slate-700'
                              )}
                            >
                              {n.paper_submitted || n.is_received
                                ? 'Sealed'
                                : n.is_selected
                                  ? 'Appointed'
                                  : n.nomination_status}
                            </span>
                          </div>
                        ))
                      )}
                    </div>
                  </div>
                </div>
              )}

              {/* SECTION 4: REMUNERATION & PAYOUTS */}
              {dossierSection === 'REMUNERATION' && (
                <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
                  {!dossier.can_view_finance ? (
                    <div className="p-8 text-center text-xs text-slate-500 space-y-1.5">
                      <Lock className="h-6 w-6 text-slate-400 mx-auto" />
                      <p className="font-semibold text-slate-700">Financial Confidentiality Guard</p>
                      <p>
                        Remuneration bills and bank settlement records are visible only to Principal, COE, Finance,
                        HR/Admin, or the staff member themselves.
                      </p>
                    </div>
                  ) : (
                    <>
                      <div className="px-4 py-3 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2 text-xs">
                        <span className="font-bold text-slate-900">
                          Exam &amp; Duty Remuneration Bills ({remBills.length})
                        </span>
                        <span className="text-slate-600">
                          Total: <strong>₹{remMetrics.totalNet.toLocaleString('en-IN')}</strong> · Paid:{' '}
                          <strong className="text-emerald-700">₹{remMetrics.paidNet.toLocaleString('en-IN')}</strong> ·
                          Pending:{' '}
                          <strong className="text-amber-700">₹{remMetrics.pendingNet.toLocaleString('en-IN')}</strong>
                        </span>
                      </div>
                      <div className="overflow-x-auto">
                        <table className="w-full text-left text-xs">
                          <thead className="bg-slate-50/70 text-slate-600 border-b border-slate-200">
                            <tr>
                              <th className="px-3.5 py-2.5">Bill #</th>
                              <th className="px-3.5 py-2.5">Cycle</th>
                              <th className="px-3.5 py-2.5 text-right">Gross</th>
                              <th className="px-3.5 py-2.5 text-right">TA/DA</th>
                              <th className="px-3.5 py-2.5 text-right">Net Payable</th>
                              <th className="px-3.5 py-2.5 text-center">Status</th>
                              <th className="px-3.5 py-2.5">Settlement Ref</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-100">
                            {remBills.length === 0 ? (
                              <tr>
                                <td colSpan={7} className="px-4 py-8 text-center text-slate-500">
                                  No remuneration bills generated for this staff member yet.
                                </td>
                              </tr>
                            ) : (
                              remBills.map((b) => (
                                <tr key={b.id} className="hover:bg-slate-50">
                                  <td className="px-3.5 py-2.5 font-mono font-bold text-indigo-900">{b.bill_number}</td>
                                  <td className="px-3.5 py-2.5 text-slate-700">{b.cycle_code}</td>
                                  <td className="px-3.5 py-2.5 text-right font-mono">
                                    ₹{Number(b.gross_amount).toLocaleString('en-IN')}
                                  </td>
                                  <td className="px-3.5 py-2.5 text-right font-mono">
                                    ₹{Number(b.allowance_amount).toLocaleString('en-IN')}
                                  </td>
                                  <td className="px-3.5 py-2.5 text-right font-mono font-bold text-slate-900">
                                    ₹{Number(b.net_payable).toLocaleString('en-IN')}
                                  </td>
                                  <td className="px-3.5 py-2.5 text-center">
                                    <span
                                      className={cn(
                                        'rounded-full px-2 py-0.5 text-[10px] font-bold',
                                        b.status === 'PAID'
                                          ? 'bg-emerald-100 text-emerald-800'
                                          : b.status === 'FINANCE_APPROVED'
                                            ? 'bg-sky-100 text-sky-800'
                                            : 'bg-amber-100 text-amber-800'
                                      )}
                                    >
                                      {b.status}
                                    </span>
                                  </td>
                                  <td className="px-3.5 py-2.5 text-slate-500">
                                    {b.payment_reference || b.settlement_batch_code || '—'}
                                    {b.paid_at ? ` · ${b.paid_at.slice(0, 10)}` : ''}
                                  </td>
                                </tr>
                              ))
                            )}
                          </tbody>
                        </table>
                      </div>
                    </>
                  )}
                </div>
              )}

              {/* SECTION 5: MENTORING & LEAVES */}
              {dossierSection === 'MENTORING_LEAVES' && (
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 text-xs">
                  <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
                    <div className="px-4 py-2.5 bg-slate-50 border-b border-slate-200 font-bold text-slate-900 flex items-center gap-1.5">
                      <HeartHandshake className="h-3.5 w-3.5 text-emerald-600" />
                      Student Mentoring &amp; Uplift ({mentoring.length})
                    </div>
                    <div className="divide-y divide-slate-100 max-h-72 overflow-y-auto">
                      {mentoring.length === 0 ? (
                        <p className="p-6 text-center text-slate-400">No mentoring / uplift plans linked yet.</p>
                      ) : (
                        mentoring.map((m) => (
                          <div key={m.id} className="px-4 py-2.5 flex items-center justify-between gap-2">
                            <div className="min-w-0">
                              <p className="font-bold text-slate-900 truncate">
                                <span className="font-mono text-indigo-900">{m.usn}</span> · {m.student_name}
                              </p>
                              <p className="text-[11px] text-slate-500">
                                {m.cycle_code} · {m.program_code} · Sessions: {m.remedial_sessions_attended}
                                {m.lift_delta != null
                                  ? ` · Lift Δ ${m.lift_delta >= 0 ? '+' : ''}${m.lift_delta}`
                                  : ''}
                              </p>
                            </div>
                            <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-bold text-emerald-800 shrink-0">
                              {m.status}
                            </span>
                          </div>
                        ))
                      )}
                    </div>
                  </div>

                  <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
                    <div className="px-4 py-2.5 bg-slate-50 border-b border-slate-200 font-bold text-slate-900 flex items-center justify-between">
                      <span className="inline-flex items-center gap-1.5">
                        <CalendarClock className="h-3.5 w-3.5 text-amber-600" />
                        Leave &amp; Unavailability Log ({leaves.length})
                      </span>
                      <span className="text-[11px] font-normal text-slate-500">
                        {leaveMetrics.totalDays} total day(s)
                      </span>
                    </div>
                    <div className="divide-y divide-slate-100 max-h-72 overflow-y-auto">
                      {leaves.length === 0 ? (
                        <p className="p-6 text-center text-slate-400 inline-flex items-center justify-center w-full gap-1.5">
                          <CheckCircle2 className="h-3.5 w-3.5 text-emerald-500" /> No leave entries logged.
                        </p>
                      ) : (
                        leaves.map((l) => {
                          const days = computeLeaveDaysInclusive(l.start_date, l.end_date)
                          return (
                            <div key={l.id} className="px-4 py-2.5 flex items-center justify-between gap-2">
                              <div>
                                <p className="font-bold text-slate-900">
                                  {l.start_date} → {l.end_date}{' '}
                                  <span className="text-indigo-700">({days}d)</span>
                                </p>
                                <p className="text-[11px] text-slate-500">
                                  {l.leave_type}
                                  {l.reason ? ` · ${l.reason}` : ''}
                                </p>
                              </div>
                              <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-bold text-slate-700">
                                {l.status}
                              </span>
                            </div>
                          )
                        })
                      )}
                    </div>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  )
}
