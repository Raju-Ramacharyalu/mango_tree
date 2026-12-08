import { Link } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { BarChart, Bar, XAxis, YAxis, Tooltip, ResponsiveContainer } from 'recharts'
import {
  Users,
  Receipt,
  Ticket,
  Award,
  Camera,
  ClipboardCheck,
  ArrowRight,
  Building2,
} from 'lucide-react'
import { supabase, fetchAllRows } from '@/services/supabase'
import { useAppStore } from '@/app/useAppStore'
import { resolveUserAccess } from '@/app/rbac'
import { cn } from '@/utils/cn'
import {
  buildRoleActionItems,
  buildRoleQuickLinks,
  getPersonaBannerMeta,
  resolveDashboardPersona,
  type DashboardActionMetrics,
} from './dashboardWidgets'
import { RoleActionCenter } from './RoleActionCenter'
import { AcademicCalendarBanner } from '@/modules/academics/AcademicCalendarBanner'

interface InstitutionRow {
  id: string
  status: string
  institution_categories: { name: string } | { name: string }[] | null
}

interface MigrationJobRow {
  id: string
  entity_type: string
  status: string
  file_name: string | null
  imported_rows: number
  error_rows: number
  created_at: string
}

interface AuditLogRow {
  id: string
  table_name: string
  action: string
  created_at: string
}

async function safeCount(queryPromise: PromiseLike<{ count: number | null; error: unknown }>): Promise<number> {
  try {
    const res = await queryPromise
    if (res.error) return 0
    return res.count ?? 0
  } catch {
    return 0
  }
}

export function DashboardPage() {
  const {
    profile,
    platformRoles,
    memberships,
    context,
    activeInstitutionId,
    activeExamCycleId,
    previewTier,
  } = useAppStore()

  const activeMembership = memberships.find((m) => m.institution_id === activeInstitutionId)
  const access = resolveUserAccess({ platformRoles, activeMembership, context, previewTier })
  const instRoles = activeMembership?.roles ?? []
  const persona = resolveDashboardPersona(access, instRoles)
  const banner = getPersonaBannerMeta(persona)

  const { data: platformData, isLoading: loadingPlatform } = useQuery({
    queryKey: ['dashboard-platform', context],
    enabled: context === 'PLATFORM',
    queryFn: async () => {
      const [instRes, usersRes, jobsRes, auditRes] = await Promise.all([
        supabase.from('institutions').select('id, status, institution_categories(name)').is('deleted_at', null),
        supabase.from('user_profiles').select('id', { count: 'exact', head: true }),
        supabase
          .from('migration_jobs')
          .select('id, entity_type, status, file_name, imported_rows, error_rows, created_at')
          .order('created_at', { ascending: false })
          .limit(5),
        supabase
          .from('audit_logs')
          .select('id, table_name, action, created_at')
          .order('created_at', { ascending: false })
          .limit(6),
      ])

      const institutions = (instRes.data ?? []) as unknown as InstitutionRow[]
      const categoryCounts: Record<string, number> = {}
      for (const inst of institutions) {
        const cat = Array.isArray(inst.institution_categories)
          ? inst.institution_categories[0]?.name
          : inst.institution_categories?.name
        const label = cat ?? 'Uncategorized'
        categoryCounts[label] = (categoryCounts[label] ?? 0) + 1
      }

      return {
        totalInstitutions: institutions.length,
        activeInstitutions: institutions.filter((i) => i.status === 'ACTIVE').length,
        inactiveInstitutions: institutions.filter((i) => i.status !== 'ACTIVE').length,
        totalUsers: usersRes.count ?? 0,
        categoryDistribution: Object.entries(categoryCounts).map(([name, count]) => ({ name, count })),
        recentJobs: (jobsRes.data ?? []) as MigrationJobRow[],
        recentAudit: (auditRes.data ?? []) as AuditLogRow[],
      }
    },
  })

  const { data: instData, isLoading: loadingInst } = useQuery({
    queryKey: ['dashboard-institution', activeInstitutionId, activeExamCycleId],
    enabled: context === 'INSTITUTION' && Boolean(activeInstitutionId),
    queryFn: async () => {
      const [
        totalStudentsRes,
        photosLinkedRes,
        staffCountRes,
        programsRes,
        cyclesRes,
        regsRes,
        ticketsRes,
        semResultsRes,
        auditRes,
      ] = await Promise.all([
        supabase
          .from('students')
          .select('id', { count: 'exact', head: true })
          .eq('institution_id', activeInstitutionId!)
          .is('deleted_at', null),
        supabase
          .from('students')
          .select('id', { count: 'exact', head: true })
          .eq('institution_id', activeInstitutionId!)
          .is('deleted_at', null)
          .not('photo_url', 'is', null),
        supabase
          .from('staff_profiles')
          .select('id', { count: 'exact', head: true })
          .eq('institution_id', activeInstitutionId!)
          .is('deleted_at', null)
          .eq('is_active', true),
        supabase
          .from('programs')
          .select('id, code, name')
          .eq('institution_id', activeInstitutionId!)
          .is('deleted_at', null)
          .order('code'),
        supabase
          .from('exam_cycles')
          .select('id, code, name, cycle_type, status, result_publish_status, is_default_active')
          .eq('institution_id', activeInstitutionId!)
          .is('deleted_at', null)
          .order('is_default_active', { ascending: false })
          .order('created_at', { ascending: false }),
        activeExamCycleId
          ? fetchAllRows<{
              status: string
              payment_status: string
              total_fee: number | null
              program_id: string
            }>((from, to) =>
              supabase
                .from('exam_registrations')
                .select('status, payment_status, total_fee, program_id')
                .eq('institution_id', activeInstitutionId!)
                .eq('exam_cycle_id', activeExamCycleId)
                .order('id', { ascending: true })
                .range(from, to)
            ).then((data) => ({ data, error: null as Error | null }))
          : Promise.resolve({
              data: [] as Array<{
                status: string
                payment_status: string
                total_fee: number | null
                program_id: string
              }>,
              error: null as Error | null,
            }),
        activeExamCycleId
          ? fetchAllRows<{ status: string }>((from, to) =>
              supabase
                .from('hall_tickets')
                .select('status')
                .eq('institution_id', activeInstitutionId!)
                .eq('exam_cycle_id', activeExamCycleId)
                .order('id', { ascending: true })
                .range(from, to)
            ).then((data) => ({ data, error: null as Error | null }))
          : Promise.resolve({ data: [] as Array<{ status: string }>, error: null as Error | null }),
        activeExamCycleId
          ? fetchAllRows<{
              overall_status: string
              sgpa: number | null
              is_published: boolean
            }>((from, to) =>
              supabase
                .from('exam_semester_results')
                .select('overall_status, sgpa, is_published')
                .eq('institution_id', activeInstitutionId!)
                .eq('exam_cycle_id', activeExamCycleId)
                .order('id', { ascending: true })
                .range(from, to)
            ).then((data) => ({ data, error: null as Error | null }))
          : Promise.resolve({
              data: [] as Array<{ overall_status: string; sgpa: number | null; is_published: boolean }>,
              error: null as Error | null,
            }),
        supabase
          .from('audit_logs')
          .select('id, table_name, action, created_at')
          .eq('institution_id', activeInstitutionId!)
          .order('created_at', { ascending: false })
          .limit(6),
      ])

      const totalStudents = totalStudentsRes.count ?? 0
      const photosLinked = photosLinkedRes.count ?? 0
      const regs = regsRes.data ?? []
      const tickets = ticketsRes.data ?? []
      const semResults = semResultsRes.data ?? []
      const programs = programsRes.data ?? []
      const cycles = cyclesRes.data ?? []

      const programLookup = new Map(programs.map((p) => [p.id as string, p.code as string]))
      const regsByProgram: Record<string, number> = {}
      for (const r of regs) {
        const code = programLookup.get(r.program_id as string) ?? 'Other'
        regsByProgram[code] = (regsByProgram[code] ?? 0) + 1
      }

      const feeCollected = regs
        .filter((r) => r.payment_status === 'PAID')
        .reduce((sum, r) => sum + Number(r.total_fee ?? 0), 0)

      const passedSem = semResults.filter((r) => r.overall_status === 'PASS').length
      const avgSgpa =
        semResults.length > 0
          ? semResults.reduce((s, r) => s + Number(r.sgpa ?? 0), 0) / semResults.length
          : 0

      return {
        totalStudents,
        photosLinked,
        photoPct: totalStudents > 0 ? Math.round((photosLinked / totalStudents) * 100) : 0,
        staffCount: staffCountRes.count ?? 0,
        programCount: programs.length,
        cycles,
        pendingResultCycles: cycles.filter((c) => c.result_publish_status === 'SUBMITTED').length,
        totalRegs: regs.length,
        pendingRegs: regs.filter((r) => r.status !== 'APPROVED').length,
        approvedRegs: regs.filter((r) => r.status === 'APPROVED').length,
        paidRegs: regs.filter((r) => r.payment_status === 'PAID').length,
        feeCollected,
        ticketsIssued: tickets.filter((t) => t.status === 'ISSUED').length,
        ticketsWithheld: tickets.filter((t) => t.status === 'WITHHELD').length,
        semResultsCount: semResults.length,
        passRatePct: semResults.length > 0 ? Math.round((passedSem / semResults.length) * 100) : 0,
        avgSgpa: Number(avgSgpa.toFixed(2)),
        publishedResultsCount: semResults.filter((r) => r.is_published).length,
        regsChart: Object.entries(regsByProgram).map(([branch, count]) => ({ branch, count })),
        recentAudit: (auditRes.data ?? []) as AuditLogRow[],
      }
    },
  })

  const activeCycle = instData?.cycles.find((c) => c.id === activeExamCycleId) ?? instData?.cycles[0] ?? null

  const { data: queueMetrics, isLoading: loadingQueues } = useQuery<DashboardActionMetrics>({
    queryKey: ['dashboard-role-queues', activeInstitutionId, activeCycle?.id, persona],
    enabled: context === 'INSTITUTION' && Boolean(activeInstitutionId),
    staleTime: 60_000,
    queryFn: async () => {
      const [
        pendingSeatApprovals,
        admFeeRows,
        pendingHrPrincipalRound,
        openCadreVacancies,
        pendingStoreIndents,
        pendingSeePapers,
        undecodedBundles,
      ] = await Promise.all([
        access.canAccessRoute('/admissions')
          ? safeCount(
              supabase
                .from('admission_applications')
                .select('id', { count: 'exact', head: true })
                .eq('approval_status', 'PENDING')
                .in('stage', ['APPLICATION_SUBMITTED', 'DOCUMENTS_VERIFIED'])
            )
          : Promise.resolve(0),
        access.canAccessRoute('/admissions')
          ? (async () => {
              try {
                const { data, error } = await supabase
                  .from('admission_applications')
                  .select('fee_paid_amount')
                  .limit(500)
                if (error) return 0
                return (data ?? []).reduce((sum, r) => sum + Number(r.fee_paid_amount ?? 0), 0)
              } catch {
                return 0
              }
            })()
          : Promise.resolve(0),
        access.canAccessRoute('/hr-recruitment')
          ? safeCount(
              supabase
                .from('hr_candidates')
                .select('id', { count: 'exact', head: true })
                .in('stage', ['PRINCIPAL_ROUND', 'OFFER_ISSUED'])
            )
          : Promise.resolve(0),
        access.canAccessRoute('/department') || access.canAccessRoute('/hr-recruitment')
          ? safeCount(
              supabase
                .from('cadre_vacancy_requisitions')
                .select('id', { count: 'exact', head: true })
                .eq('institution_id', activeInstitutionId!)
                .not('status', 'in', '("FILLED","REJECTED")')
            )
          : Promise.resolve(0),
        access.canAccessRoute('/operations')
          ? safeCount(
              supabase
                .from('operational_indents')
                .select('id', { count: 'exact', head: true })
                .eq('institution_id', activeInstitutionId!)
                .eq('status', 'SUBMITTED')
            )
          : Promise.resolve(0),
        access.canAccessRoute('/qp-vault') && activeCycle?.id
          ? safeCount(
              supabase
                .from('boe_nominations')
                .select('id', { count: 'exact', head: true })
                .eq('institution_id', activeInstitutionId!)
                .eq('exam_cycle_id', activeCycle.id)
                .eq('is_selected', true)
                .eq('is_received', false)
            )
          : Promise.resolve(0),
        access.examCapabilities.canDecodeBundles && activeCycle?.id
          ? safeCount(
              supabase
                .from('exam_script_bundles')
                .select('id', { count: 'exact', head: true })
                .eq('institution_id', activeInstitutionId!)
                .eq('exam_cycle_id', activeCycle.id)
                .in('status', ['CREATED', 'DISPATCHED', 'EVALUATED'])
            )
          : Promise.resolve(0),
      ])

      return {
        pendingResultCycles: instData?.pendingResultCycles ?? 0,
        pendingSeatApprovals,
        admissionsCollected: admFeeRows,
        pendingHrPrincipalRound,
        openCadreVacancies,
        pendingStoreIndents,
        pendingSeePapers,
        undecodedBundles,
        pendingExamRegs: instData?.pendingRegs ?? 0,
        withheldHallTickets: instData?.ticketsWithheld ?? 0,
      }
    },
  })

  if (context === 'PLATFORM') {
    if (loadingPlatform) {
      return <div className="text-sm text-slate-500">Loading platform telemetry...</div>
    }
    return (
      <div className="space-y-6">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Platform Command Center</h1>
          <p className="text-sm text-slate-500">Centralized overview across all registered institutions.</p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {[
            { label: 'Total Institutions', value: platformData?.totalInstitutions ?? 0 },
            { label: 'Active Institutions', value: platformData?.activeInstitutions ?? 0 },
            { label: 'Inactive / Suspended', value: platformData?.inactiveInstitutions ?? 0 },
            { label: 'Visible Users', value: platformData?.totalUsers ?? 0 },
          ].map((kpi) => (
            <div key={kpi.label} className="bg-white rounded-lg border border-slate-200 p-4 shadow-xs">
              <p className="text-xs font-medium text-slate-500 uppercase tracking-wider">{kpi.label}</p>
              <p className="text-3xl font-bold text-slate-900 mt-1">{kpi.value}</p>
            </div>
          ))}
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <div className="bg-white rounded-lg border border-slate-200 p-5 shadow-xs">
            <h2 className="text-sm font-semibold text-slate-900 mb-4">Institution Category Distribution</h2>
            <div className="h-60">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={platformData?.categoryDistribution ?? []}>
                  <XAxis dataKey="name" tick={{ fontSize: 11 }} />
                  <YAxis allowDecimals={false} tick={{ fontSize: 11 }} />
                  <Tooltip />
                  <Bar dataKey="count" fill="#4f46e5" radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>

          <div className="bg-white rounded-lg border border-slate-200 p-5 shadow-xs space-y-4">
            <h2 className="text-sm font-semibold text-slate-900">Recent Administrative Activity</h2>
            {platformData?.recentAudit.length === 0 ? (
              <p className="text-xs text-slate-500">No administrative audit entries recorded yet.</p>
            ) : (
              <ul className="divide-y divide-slate-100 text-xs">
                {platformData?.recentAudit.map((log) => (
                  <li key={log.id} className="py-2 flex items-center justify-between">
                    <span className="font-medium text-slate-800">
                      {log.action} · <span className="font-mono text-slate-600">{log.table_name}</span>
                    </span>
                    <span className="text-slate-400">{new Date(log.created_at).toLocaleString()}</span>
                  </li>
                ))}
              </ul>
            )}

            <h2 className="text-sm font-semibold text-slate-900 pt-2 border-t border-slate-100">
              Recent Imports &amp; Migration Jobs
            </h2>
            {platformData?.recentJobs.length === 0 ? (
              <p className="text-xs text-slate-500">No migration jobs executed yet.</p>
            ) : (
              <ul className="divide-y divide-slate-100 text-xs">
                {platformData?.recentJobs.map((job) => (
                  <li key={job.id} className="py-2 flex items-center justify-between">
                    <span className="font-medium text-slate-800">
                      {job.entity_type} ({job.imported_rows} imported / {job.error_rows} errors)
                    </span>
                    <span className="px-2 py-0.5 rounded bg-slate-100 text-slate-700">{job.status}</span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      </div>
    )
  }

  if (loadingInst) {
    return <div className="text-sm text-slate-500">Loading institution workspace...</div>
  }

  const instName = activeMembership?.institution.name ?? 'Institution'
  const mergedMetrics: DashboardActionMetrics = {
    pendingResultCycles: instData?.pendingResultCycles ?? 0,
    pendingSeatApprovals: queueMetrics?.pendingSeatApprovals ?? 0,
    admissionsCollected: queueMetrics?.admissionsCollected ?? 0,
    pendingHrPrincipalRound: queueMetrics?.pendingHrPrincipalRound ?? 0,
    openCadreVacancies: queueMetrics?.openCadreVacancies ?? 0,
    pendingStoreIndents: queueMetrics?.pendingStoreIndents ?? 0,
    pendingSeePapers: queueMetrics?.pendingSeePapers ?? 0,
    undecodedBundles: queueMetrics?.undecodedBundles ?? 0,
    pendingExamRegs: instData?.pendingRegs ?? 0,
    withheldHallTickets: instData?.ticketsWithheld ?? 0,
  }

  const actionItems = buildRoleActionItems(persona, mergedMetrics, access.canAccessRoute)
  const quickLinks = buildRoleQuickLinks(persona, access)

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <span className={cn('inline-block rounded-full px-2.5 py-0.5 text-[11px] font-semibold', banner.badgeCls)}>
            {banner.badge} · {access.scopeBadge}
          </span>
          <h1 className="text-2xl font-bold text-slate-900 mt-1">
            {persona === 'OPERATIONAL' ? `Welcome, ${profile?.full_name ?? 'User'}` : `${instName} — ${banner.headingSuffix}`}
          </h1>
          <p className="text-sm text-slate-500">
            {activeCycle
              ? `Working Cycle: ${activeCycle.code} (${activeCycle.cycle_type}) · ${banner.subtitle}`
              : banner.subtitle}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {access.canAccessRoute('/admissions') && (
            <Link
              to="/admissions"
              className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
            >
              Group Admissions
            </Link>
          )}
          {access.canAccessRoute('/hr-recruitment') && (
            <Link
              to="/hr-recruitment"
              className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
            >
              HR &amp; Recruitment
            </Link>
          )}
          {access.canAccessRoute('/exams') && (
            <Link
              to="/exams"
              className="inline-flex items-center gap-1.5 rounded-md bg-indigo-600 px-3.5 py-2 text-xs font-medium text-white hover:bg-indigo-700"
            >
              Examinations <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          )}
        </div>
      </div>
      {activeInstitutionId && <AcademicCalendarBanner institutionId={activeInstitutionId} variant="dashboard" />}

      <RoleActionCenter items={actionItems} isLoading={loadingQueues} />

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white rounded-lg border border-slate-200 p-4">
          <div className="flex items-center justify-between text-xs text-slate-500">
            <span>Students &amp; Photos</span>
            <Users className="h-4 w-4 text-indigo-500" />
          </div>
          <p className="text-3xl font-bold text-slate-900 mt-2">
            {(instData?.totalStudents ?? 0).toLocaleString('en-IN')}
          </p>
          <p className="text-xs text-slate-500 mt-1">
            {instData?.photosLinked ?? 0} photos ({instData?.photoPct ?? 0}%) · {instData?.staffCount ?? 0} active staff
          </p>
        </div>

        <div className="bg-white rounded-lg border border-slate-200 p-4">
          <div className="flex items-center justify-between text-xs text-slate-500">
            <span>Cycle Registrations</span>
            <ClipboardCheck className="h-4 w-4 text-emerald-500" />
          </div>
          <p className="text-3xl font-bold text-slate-900 mt-2">{instData?.approvedRegs ?? 0}</p>
          <p className="text-xs text-slate-500 mt-1">
            {instData?.pendingRegs ? `${instData.pendingRegs} pending approval` : 'All registrations verified'}
          </p>
        </div>

        {persona === 'MANAGEMENT' || persona === 'PRINCIPAL' ? (
          <div className="bg-white rounded-lg border border-slate-200 p-4">
            <div className="flex items-center justify-between text-xs text-slate-500">
              <span>Pass Rate &amp; Avg SGPA</span>
              <Award className="h-4 w-4 text-emerald-500" />
            </div>
            <p className="text-3xl font-bold text-slate-900 mt-2">
              {instData?.semResultsCount ? `${instData.passRatePct}%` : '—'}
            </p>
            <p className="text-xs text-slate-500 mt-1">
              {instData?.semResultsCount
                ? `Avg SGPA ${instData.avgSgpa.toFixed(2)} (${instData.publishedResultsCount} published)`
                : 'Awaiting cycle result processing'}
            </p>
          </div>
        ) : (
          <div className="bg-white rounded-lg border border-slate-200 p-4">
            <div className="flex items-center justify-between text-xs text-slate-500">
              <span>Hall Tickets</span>
              <Ticket className="h-4 w-4 text-purple-500" />
            </div>
            <p className="text-3xl font-bold text-slate-900 mt-2">{instData?.ticketsIssued ?? 0}</p>
            <p className="text-xs text-slate-500 mt-1">
              {instData?.ticketsWithheld ? `${instData.ticketsWithheld} withheld by COE` : 'Issued & printable'}
            </p>
          </div>
        )}

        <div className="bg-white rounded-lg border border-slate-200 p-4">
          <div className="flex items-center justify-between text-xs text-slate-500">
            <span>Exam Fees Collected</span>
            {persona === 'MANAGEMENT' ? (
              <Camera className="h-4 w-4 text-amber-500" />
            ) : (
              <Receipt className="h-4 w-4 text-amber-500" />
            )}
          </div>
          <p className="text-3xl font-bold text-slate-900 mt-2">
            ₹{(instData?.feeCollected ?? 0).toLocaleString('en-IN')}
          </p>
          <p className="text-xs text-slate-500 mt-1">
            {instData?.paidRegs ?? 0} paid / {instData?.totalRegs ?? 0} cycle registrations
          </p>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="bg-white rounded-lg border border-slate-200 p-5 space-y-3">
          <h2 className="text-sm font-semibold text-slate-900">Authorized Workspaces for Your Role</h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {quickLinks.map((tile) => (
              <Link
                key={tile.to}
                to={tile.to}
                className="rounded-md border border-slate-200 p-3 hover:border-indigo-300 hover:bg-indigo-50/40 transition group"
              >
                <div className="flex items-center justify-between gap-2">
                  <p className="text-xs font-semibold text-slate-900">{tile.title}</p>
                  <ArrowRight className="h-3.5 w-3.5 text-slate-400 group-hover:text-indigo-600 shrink-0" />
                </div>
                <p className="text-[11px] text-slate-500 mt-1 leading-snug">{tile.description}</p>
              </Link>
            ))}
          </div>
        </div>

        <div className="space-y-6">
          {(instData?.regsChart.length ?? 0) > 0 && (
            <div className="bg-white rounded-lg border border-slate-200 p-5">
              <h2 className="text-sm font-semibold text-slate-900 mb-3">
                Registrations by Branch {activeCycle ? `(${activeCycle.code})` : ''}
              </h2>
              <div className="h-44">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={instData?.regsChart ?? []}>
                    <XAxis dataKey="branch" tick={{ fontSize: 11 }} />
                    <YAxis allowDecimals={false} tick={{ fontSize: 11 }} />
                    <Tooltip />
                    <Bar dataKey="count" fill="#4f46e5" radius={[4, 4, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>
          )}

          <div className="bg-white rounded-lg border border-slate-200 p-5 space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-semibold text-slate-900 flex items-center gap-1.5">
                <Building2 className="h-4 w-4 text-slate-400" />
                Recent Institution Activity
              </h2>
              {access.canAccessRoute('/audit-logs') && (
                <Link to="/audit-logs" className="text-xs text-indigo-600 font-medium hover:underline">
                  View All
                </Link>
              )}
            </div>
            {instData?.recentAudit.length === 0 ? (
              <p className="text-xs text-slate-500">No recent audit records for this institution.</p>
            ) : (
              <ul className="divide-y divide-slate-100 text-xs">
                {instData?.recentAudit.map((log) => (
                  <li key={log.id} className="py-2 flex items-center justify-between">
                    <span className="font-medium text-slate-800">
                      {log.action} · <span className="font-mono text-slate-600">{log.table_name}</span>
                    </span>
                    <span className="text-slate-400">{new Date(log.created_at).toLocaleString()}</span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      </div>
    </div>
  )
}
