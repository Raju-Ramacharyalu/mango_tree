import { useEffect, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Store, Receipt, BookOpen, Camera, CreditCard, UserCheck } from 'lucide-react'
import { supabase } from '@/services/supabase'
import { useAppStore } from '@/app/useAppStore'
import { resolveUserAccess, type FrontOfficeTabId } from '@/app/rbac'
import type { ExamCycle } from '@/types/exams'
import type { StudentFrontOfficeRecord } from '@/types/frontOffice'
import { PaymentsHubTab } from './PaymentsHubTab'
import { CourseRegistrationTab } from './CourseRegistrationTab'
import { StudentStatusTab } from './StudentStatusTab'
import { PhotoBoothTab } from './PhotoBoothTab'
import { TempIdEngineTab } from './TempIdEngineTab'
import { cn } from '@/utils/cn'

const FRONT_OFFICE_TABS: Array<{ id: FrontOfficeTabId; label: string; icon: typeof Receipt }> = [
  { id: 'payments-hub', label: 'Payments, Challans & Ledger', icon: Receipt },
  { id: 'registrations', label: 'Course / Summer / ODE', icon: BookOpen },
  { id: 'status-roster', label: 'Student Status & Roster', icon: UserCheck },
  { id: 'identity-desk', label: 'Student ID & Photo Booth', icon: Camera },
]

export function FrontOfficePage() {
  const [activeTab, setActiveTab] = useState<FrontOfficeTabId>('payments-hub')
  const [identityMode, setIdentityMode] = useState<'photo' | 'temp-id'>('photo')

  const {
    context,
    activeInstitutionId,
    activeExamCycleId,
    platformRoles,
    memberships,
    previewTier,
  } = useAppStore()

  const activeMembership = memberships.find((m) => m.institution_id === activeInstitutionId)
  const access = resolveUserAccess({ platformRoles, activeMembership, context, previewTier })
  const visibleTabs = FRONT_OFFICE_TABS.filter((t) => access.allowedFrontOfficeTabs.includes(t.id))

  useEffect(() => {
    if (visibleTabs.length > 0 && !visibleTabs.some((t) => t.id === activeTab)) {
      setActiveTab(visibleTabs[0].id)
    }
  }, [visibleTabs, activeTab])

  const { data: programs = [] } = useQuery<Array<{ id: string; code: string; name: string }>>({
    queryKey: ['front_office_programs', activeInstitutionId],
    enabled: Boolean(activeInstitutionId),
    queryFn: async () => {
      const { data, error } = await supabase
        .from('programs')
        .select('id, code, name')
        .eq('institution_id', activeInstitutionId!)
        .is('deleted_at', null)
        .order('code')
      if (error) throw error
      return (data ?? []) as Array<{ id: string; code: string; name: string }>
    },
  })

  const { data: cycles = [] } = useQuery<ExamCycle[]>({
    queryKey: ['exam_cycles', activeInstitutionId],
    enabled: Boolean(activeInstitutionId),
    queryFn: async () => {
      const { data, error } = await supabase
        .from('exam_cycles')
        .select('*')
        .eq('institution_id', activeInstitutionId!)
        .is('deleted_at', null)
        .order('is_default_active', { ascending: false })
        .order('created_at', { ascending: false })
      if (error) throw error
      return (data ?? []) as ExamCycle[]
    },
  })

  // Single-call indexed RPC for full institutional student roster
  const {
    data: students = [],
    isLoading: loadingStudents,
    error: studentsError,
  } = useQuery<StudentFrontOfficeRecord[]>({
    queryKey: ['front_office_students', activeInstitutionId],
    enabled: Boolean(activeInstitutionId),
    staleTime: 60_000,
    queryFn: async () => {
      const { data, error } = await supabase.rpc('get_front_office_students_fast', {
        p_institution_id: activeInstitutionId!,
      })
      if (error) throw error
      return (data ?? []) as StudentFrontOfficeRecord[]
    },
  })

  if (!activeInstitutionId || context === 'PLATFORM') {
    return (
      <div className="rounded-lg border border-slate-200 bg-white p-8 text-center space-y-2">
        <Store className="h-8 w-8 text-indigo-500 mx-auto" />
        <h1 className="text-lg font-semibold text-slate-900">Select an Institution Workspace</h1>
        <p className="text-sm text-slate-500">
          Switch to <strong>Institution</strong> mode to access Payments &amp; Challans, Course Registrations, Student
          Status, and Student ID Desk.
        </p>
      </div>
    )
  }

  const activeCycle = cycles.find((c) => c.id === activeExamCycleId) ?? cycles[0] ?? null
  const {
    canManagePayments,
    canReconcilePayments,
    canManageRegistrations: canManageFoRegistrations,
    canApproveCreditOverride,
    canManageStudentStatus,
    canManageIdentityDesk,
  } = access.frontOfficeCapabilities

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-slate-900">Front Office &amp; Student Desk</h1>
          <p className="text-sm text-slate-500">
            Unified Payments, Challans &amp; Fee Cards, Course/Summer/ODE Intake, Student Lifecycle Status, and ID /
            Photo Desk.
          </p>
        </div>
        <span className="text-xs text-slate-500">
          {loadingStudents
            ? 'Indexing student roster...'
            : `${students.filter((s) => s.enrollment_status === 'ACTIVE').length.toLocaleString('en-IN')} active · ${students.filter((s) => s.enrollment_status === 'DETAINED').length} detained · ${students.filter((s) => s.enrollment_status === 'DISCONTINUED').length} discontinued`}
        </span>
      </div>

      {studentsError && (
        <div className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700 font-medium">
          Failed to load student roster:{' '}
          {studentsError instanceof Error
            ? studentsError.message
            : String((studentsError as { message?: string })?.message ?? 'Unknown RPC error')}
        </div>
      )}

      <div className="border-b border-slate-200 flex gap-6 text-sm overflow-x-auto">
        {visibleTabs.map(({ id, label, icon: Icon }) => (
          <button
            key={id}
            type="button"
            onClick={() => setActiveTab(id)}
            className={cn(
              'pb-2.5 font-medium border-b-2 transition whitespace-nowrap inline-flex items-center gap-1.5',
              activeTab === id
                ? 'border-indigo-600 text-indigo-600'
                : 'border-transparent text-slate-500 hover:text-slate-800'
            )}
          >
            <Icon className="h-4 w-4" />
            {label}
          </button>
        ))}
      </div>

      {activeTab === 'payments-hub' && access.allowedFrontOfficeTabs.includes('payments-hub') && (
        <PaymentsHubTab
          institutionId={activeInstitutionId}
          institutionName={activeMembership?.institution.name ?? 'Institution'}
          cycle={activeCycle}
          students={students}
          programs={programs}
          canManage={canManagePayments}
          canReconcile={canReconcilePayments}
        />
      )}

      {activeTab === 'registrations' && access.allowedFrontOfficeTabs.includes('registrations') && (
        <CourseRegistrationTab
          institutionId={activeInstitutionId}
          cycle={activeCycle}
          students={students}
          canManage={canManageFoRegistrations}
          canApproveCreditOverride={canApproveCreditOverride}
        />
      )}

      {activeTab === 'status-roster' && access.allowedFrontOfficeTabs.includes('status-roster') && (
        <StudentStatusTab
          institutionId={activeInstitutionId}
          students={students}
          canManage={canManageStudentStatus}
        />
      )}

      {activeTab === 'identity-desk' && access.allowedFrontOfficeTabs.includes('identity-desk') && (
        <div className="space-y-4">
          <div className="inline-flex rounded-md border border-slate-300 bg-white p-0.5 text-xs">
            <button
              type="button"
              onClick={() => setIdentityMode('photo')}
              className={cn(
                'inline-flex items-center gap-1.5 rounded px-3 py-1.5 font-bold transition',
                identityMode === 'photo' ? 'bg-indigo-600 text-white' : 'text-slate-600 hover:text-slate-900'
              )}
            >
              <Camera className="h-3.5 w-3.5" /> Student Photo Booth
            </button>
            <button
              type="button"
              onClick={() => setIdentityMode('temp-id')}
              className={cn(
                'inline-flex items-center gap-1.5 rounded px-3 py-1.5 font-bold transition',
                identityMode === 'temp-id' ? 'bg-indigo-600 text-white' : 'text-slate-600 hover:text-slate-900'
              )}
            >
              <CreditCard className="h-3.5 w-3.5" /> Temp ID Engine (A4 3×4)
            </button>
          </div>

          {identityMode === 'photo' ? (
            <PhotoBoothTab
              institutionId={activeInstitutionId}
              students={students}
              canManagePhotos={canManageIdentityDesk}
            />
          ) : (
            <TempIdEngineTab
              institutionId={activeInstitutionId}
              students={students}
              programs={programs}
            />
          )}
        </div>
      )}
    </div>
  )
}
