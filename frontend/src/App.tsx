import { lazy, Suspense, useEffect, type ReactNode, Component } from 'react'
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { supabase } from '@/services/supabase'
import { useAppStore } from '@/app/useAppStore'
import { resolveUserAccess } from '@/app/rbac'
import { AppLayout } from '@/layouts/AppLayout'
import { LoginPage } from '@/modules/auth/LoginPage'
import { MangoTreeSplash } from '@/components/MangoTreeSplash'

const DashboardPage = lazy(() =>
  import('@/modules/dashboard/DashboardPage').then((m) => ({ default: m.DashboardPage }))
)
const InstitutionsPage = lazy(() =>
  import('@/modules/institutions/InstitutionsPage').then((m) => ({ default: m.InstitutionsPage }))
)
const OrganizationsPage = lazy(() =>
  import('@/modules/organizations/OrganizationsPage').then((m) => ({ default: m.OrganizationsPage }))
)
const UsersPage = lazy(() =>
  import('@/modules/users/UsersPage').then((m) => ({ default: m.UsersPage }))
)
const AcademicsPage = lazy(() =>
  import('@/modules/academics/AcademicsPage').then((m) => ({ default: m.AcademicsPage }))
)
const AdmissionsPage = lazy(() =>
  import('@/modules/admissions/AdmissionsPage').then((m) => ({ default: m.AdmissionsPage }))
)
const PlacementsPage = lazy(() =>
  import('@/modules/placements/PlacementsPage').then((m) => ({ default: m.PlacementsPage }))
)
const RecruiterShortlistPage = lazy(() =>
  import('@/modules/placements/RecruiterShortlistPage').then((m) => ({ default: m.RecruiterShortlistPage }))
)
const HrRecruitmentPage = lazy(() =>
  import('@/modules/hr-recruitment/HrRecruitmentPage').then((m) => ({ default: m.HrRecruitmentPage }))
)
const FrontOfficePage = lazy(() =>
  import('@/modules/front-office/FrontOfficePage').then((m) => ({ default: m.FrontOfficePage }))
)
const GovernancePage = lazy(() =>
  import('@/modules/governance/GovernancePage').then((m) => ({ default: m.GovernancePage }))
)
const QpVaultPage = lazy(() =>
  import('@/modules/qp-vault/QpVaultPage').then((m) => ({ default: m.QpVaultPage }))
)
const ExternalSeeDrafterPage = lazy(() =>
  import('@/modules/qp-vault/ExternalSeeDrafterPage').then((m) => ({ default: m.ExternalSeeDrafterPage }))
)
const AdmissionsKioskPage = lazy(() =>
  import('@/modules/admissions/AdmissionsKioskPage').then((m) => ({ default: m.AdmissionsKioskPage }))
)
const KioskTvBoardPage = lazy(() =>
  import('@/modules/admissions/KioskTvBoardPage').then((m) => ({ default: m.KioskTvBoardPage }))
)
const OperationsPage = lazy(() =>
  import('@/modules/operations/OperationsPage').then((m) => ({ default: m.OperationsPage }))
)
const PrincipalDeskPage = lazy(() =>
  import('@/modules/principal-desk/PrincipalDeskPage').then((m) => ({ default: m.PrincipalDeskPage }))
)
const AnalyticsPage = lazy(() =>
  import('@/modules/analytics/AnalyticsPage').then((m) => ({ default: m.AnalyticsPage }))
)
const FacultyPortalPage = lazy(() =>
  import('@/modules/faculty-portal/FacultyPortalPage').then((m) => ({ default: m.FacultyPortalPage }))
)
const StudentPortalPage = lazy(() =>
  import('@/modules/student-portal/StudentPortalPage').then((m) => ({ default: m.StudentPortalPage }))
)
const ExamsPage = lazy(() =>
  import('@/modules/exams/ExamsPage').then((m) => ({ default: m.ExamsPage }))
)
const ConfigurationPage = lazy(() =>
  import('@/modules/configuration/ConfigurationPage').then((m) => ({ default: m.ConfigurationPage }))
)
const DataManagementPage = lazy(() =>
  import('@/modules/migrations/DataManagementPage').then((m) => ({ default: m.DataManagementPage }))
)
const AuditLogsPage = lazy(() =>
  import('@/modules/audit/AuditLogsPage').then((m) => ({ default: m.AuditLogsPage }))
)

const queryClient = new QueryClient({
  defaultOptions: {
    queries: { staleTime: 30_000, retry: 1 },
  },
})

function RouteFallback() {
  return (
    <div className="py-12 text-center text-xs text-slate-500">
      Loading workspace module...
    </div>
  )
}

function TierRouteGuard({ path, children }: { path: string; children: ReactNode }) {
  const { platformRoles, memberships, activeInstitutionId, context, previewTier } = useAppStore()
  const activeMembership = memberships.find((m) => m.institution_id === activeInstitutionId)
  const access = resolveUserAccess({ platformRoles, activeMembership, context, previewTier })

  if (!access.canAccessRoute(path)) {
    return <Navigate to={access.defaultHomePath} replace />
  }
  return <Suspense fallback={<RouteFallback />}>{children}</Suspense>
}

function HomeRoute() {
  const { platformRoles, memberships, activeInstitutionId, context, previewTier } = useAppStore()
  const activeMembership = memberships.find((m) => m.institution_id === activeInstitutionId)
  const access = resolveUserAccess({ platformRoles, activeMembership, context, previewTier })

  if (access.defaultHomePath !== '/' && !access.canAccessRoute('/')) {
    return <Navigate to={access.defaultHomePath} replace />
  }
  return (
    <Suspense fallback={<RouteFallback />}>
      <DashboardPage />
    </Suspense>
  )
}

function AppRoutes() {
  const { session, isLoadingAuth, initializeSession } = useAppStore()

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => {
      initializeSession(data.session)
    })

    const { data: listener } = supabase.auth.onAuthStateChange((_event, newSession) => {
      initializeSession(newSession)
    })

    return () => listener.subscription.unsubscribe()
  }, [initializeSession])

  if (isLoadingAuth) {
    return null
  }

  if (!session) {
    return (
      <Suspense fallback={<RouteFallback />}>
        <Routes>
          <Route path="/setter-drafter" element={<ExternalSeeDrafterPage />} />
          <Route path="/kiosk" element={<AdmissionsKioskPage />} />
          <Route path="/kiosk-tv" element={<KioskTvBoardPage />} />
          <Route path="/recruiter-shortlist" element={<RecruiterShortlistPage />} />
          <Route path="/student" element={<LoginPage mode="STUDENT" />} />
          <Route path="/student-portal" element={<LoginPage mode="STUDENT" />} />
          <Route path="/faculty" element={<LoginPage mode="FACULTY" />} />
          <Route path="/faculty-portal" element={<LoginPage mode="FACULTY" />} />
          <Route path="/admin" element={<LoginPage mode="ADMIN" />} />
          <Route path="/office" element={<LoginPage mode="ADMIN" />} />
          <Route path="/login" element={<LoginPage mode="ADMIN" />} />
          <Route path="*" element={<Navigate to="/student" replace />} />
        </Routes>
      </Suspense>
    )
  }

  return (
    <Routes>
      <Route path="/student" element={<Navigate to="/student-portal" replace />} />
      <Route path="/faculty" element={<Navigate to="/faculty-portal" replace />} />
      <Route path="/admin" element={<Navigate to="/" replace />} />
      <Route path="/office" element={<Navigate to="/" replace />} />
      <Route path="/login" element={<Navigate to="/" replace />} />
      <Route
        path="/setter-drafter"
        element={
          <Suspense fallback={<RouteFallback />}>
            <ExternalSeeDrafterPage />
          </Suspense>
        }
      />
      <Route
        path="/kiosk"
        element={
          <Suspense fallback={<RouteFallback />}>
            <AdmissionsKioskPage />
          </Suspense>
        }
      />
      <Route
        path="/kiosk-tv"
        element={
          <Suspense fallback={<RouteFallback />}>
            <KioskTvBoardPage />
          </Suspense>
        }
      />
      <Route
        path="/recruiter-shortlist"
        element={
          <Suspense fallback={<RouteFallback />}>
            <RecruiterShortlistPage />
          </Suspense>
        }
      />
      <Route element={<AppLayout />}>
        <Route path="/" element={<HomeRoute />} />
        <Route
          path="/institutions"
          element={
            <TierRouteGuard path="/institutions">
              <InstitutionsPage />
            </TierRouteGuard>
          }
        />
        <Route
          path="/organizations"
          element={
            <TierRouteGuard path="/organizations">
              <OrganizationsPage />
            </TierRouteGuard>
          }
        />
        <Route
          path="/users"
          element={
            <TierRouteGuard path="/users">
              <UsersPage />
            </TierRouteGuard>
          }
        />
        <Route
          path="/academics"
          element={
            <TierRouteGuard path="/academics">
              <AcademicsPage />
            </TierRouteGuard>
          }
        />
        <Route
          path="/department"
          element={
            <TierRouteGuard path="/department">
              <GovernancePage key="department" workspaceMode="department" />
            </TierRouteGuard>
          }
        />
        <Route
          path="/committees"
          element={
            <TierRouteGuard path="/committees">
              <GovernancePage key="committees" workspaceMode="committees" />
            </TierRouteGuard>
          }
        />
        <Route
          path="/governance"
          element={
            <TierRouteGuard path="/governance">
              <GovernancePage key="all" workspaceMode="all" />
            </TierRouteGuard>
          }
        />
        <Route
          path="/qp-vault"
          element={
            <TierRouteGuard path="/qp-vault">
              <QpVaultPage />
            </TierRouteGuard>
          }
        />
        <Route
          path="/principal-desk"
          element={
            <TierRouteGuard path="/principal-desk">
              <PrincipalDeskPage />
            </TierRouteGuard>
          }
        />
        <Route
          path="/analytics"
          element={
            <TierRouteGuard path="/analytics">
              <AnalyticsPage />
            </TierRouteGuard>
          }
        />
        <Route
          path="/operations"
          element={
            <TierRouteGuard path="/operations">
              <OperationsPage />
            </TierRouteGuard>
          }
        />
        <Route
          path="/faculty-portal"
          element={
            <TierRouteGuard path="/faculty-portal">
              <FacultyPortalPage />
            </TierRouteGuard>
          }
        />
        <Route
          path="/student-portal"
          element={
            <TierRouteGuard path="/student-portal">
              <StudentPortalPage />
            </TierRouteGuard>
          }
        />
        <Route
          path="/admissions"
          element={
            <TierRouteGuard path="/admissions">
              <AdmissionsPage />
            </TierRouteGuard>
          }
        />
        <Route
          path="/placements"
          element={
            <TierRouteGuard path="/placements">
              <PlacementsPage />
            </TierRouteGuard>
          }
        />
        <Route
          path="/hr-recruitment"
          element={
            <TierRouteGuard path="/hr-recruitment">
              <HrRecruitmentPage />
            </TierRouteGuard>
          }
        />
        <Route
          path="/front-office"
          element={
            <TierRouteGuard path="/front-office">
              <FrontOfficePage />
            </TierRouteGuard>
          }
        />
        <Route
          path="/exams"
          element={
            <TierRouteGuard path="/exams">
              <ExamsPage />
            </TierRouteGuard>
          }
        />
        <Route
          path="/configuration"
          element={
            <TierRouteGuard path="/configuration">
              <ConfigurationPage />
            </TierRouteGuard>
          }
        />
        <Route
          path="/data-management"
          element={
            <TierRouteGuard path="/data-management">
              <DataManagementPage />
            </TierRouteGuard>
          }
        />
        <Route
          path="/audit-logs"
          element={
            <TierRouteGuard path="/audit-logs">
              <AuditLogsPage />
            </TierRouteGuard>
          }
        />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Route>
    </Routes>
  )
}

if (typeof window !== 'undefined') {
  window.addEventListener('vite:preloadError', (event) => {
    event.preventDefault()
    const key = 'mt_chunk_reload_at'
    const last = Number(window.sessionStorage.getItem(key) || '0')
    if (Date.now() - last > 15_000) {
      window.sessionStorage.setItem(key, String(Date.now()))
      window.location.reload()
    }
  })
}

class AppErrorBoundary extends Component<
  { children: ReactNode },
  { hasError: boolean; message: string }
> {
  constructor(props: { children: ReactNode }) {
    super(props)
    this.state = { hasError: false, message: '' }
  }

  static getDerivedStateFromError(error: unknown) {
    const message = error instanceof Error ? error.message : 'Unexpected application error'
    return { hasError: true, message }
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-dvh flex items-center justify-center bg-slate-50 p-6">
          <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 text-center space-y-3 shadow-sm">
            <h1 className="text-base font-extrabold text-slate-900">Something went wrong</h1>
            <p className="text-xs text-slate-500 break-words">{this.state.message}</p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="inline-flex items-center justify-center rounded-xl bg-indigo-600 px-4 py-2 text-xs font-bold text-white hover:bg-indigo-700"
            >
              Reload App
            </button>
          </div>
        </div>
      )
    }
    return this.props.children
  }
}

function BrandedAppShell() {
  const isLoadingAuth = useAppStore((s) => s.isLoadingAuth)
  return (
    <>
      <MangoTreeSplash isReady={!isLoadingAuth} />
      <AppRoutes />
    </>
  )
}

export default function App() {
  return (
    <AppErrorBoundary>
      <QueryClientProvider client={queryClient}>
        <BrowserRouter>
          <BrandedAppShell />
        </BrowserRouter>
      </QueryClientProvider>
    </AppErrorBoundary>
  )
}
