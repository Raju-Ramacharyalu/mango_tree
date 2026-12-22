import { lazy, Suspense, useState } from 'react'
import { CreditCard, Wallet, Receipt, Banknote, ShieldCheck } from 'lucide-react'
import { useAppStore } from '@/app/useAppStore'
import { resolveUserAccess } from '@/app/rbac'
import type { ExamCycle } from '@/types/exams'
import type { StudentFrontOfficeRecord } from '@/types/frontOffice'
import { ExamChallansTab } from './ExamChallansTab'
import { FeeStructuresTab } from './FeeStructuresTab'
import { CashBookTab } from './CashBookTab'
import { AccountsExamClearanceTab } from './AccountsExamClearanceTab'

const RemunerationBillingTab = lazy(() =>
  import('@/modules/remuneration/RemunerationBillingTab').then((m) => ({ default: m.RemunerationBillingTab }))
)
import { cn } from '@/utils/cn'

type PaymentDeskMode = 'challans' | 'exam-clearance' | 'annual-fees' | 'cash-book' | 'remuneration'

interface Props {
  institutionId: string
  institutionName: string
  cycle: ExamCycle | null
  students: StudentFrontOfficeRecord[]
  programs: Array<{ id: string; code: string; name: string }>
  canManage: boolean
  canReconcile: boolean
}

export function PaymentsHubTab({
  institutionId,
  institutionName,
  cycle,
  students,
  programs,
  canManage,
  canReconcile,
}: Props) {
  const [mode, setMode] = useState<PaymentDeskMode>('challans')
  const { platformRoles, memberships, activeInstitutionId, context, previewTier } = useAppStore()
  const activeMembership = memberships.find((m) => m.institution_id === activeInstitutionId)
  const access = resolveUserAccess({ platformRoles, activeMembership, context, previewTier })

  return (
    <div className="space-y-4">
      <div className="rounded-lg border border-slate-200 bg-slate-50/80 p-2 flex flex-wrap items-center justify-between gap-2">
        <div className="inline-flex flex-wrap gap-1">
          {(
            [
              { id: 'challans', label: 'Exam Challans & Reconcile', icon: CreditCard },
              { id: 'exam-clearance', label: 'Exam Fee Clearance (Accounts)', icon: ShieldCheck },
              { id: 'annual-fees', label: 'Annual Fee Cards & Dues', icon: Wallet },
              { id: 'cash-book', label: 'General Cash Book (Misc UTR)', icon: Receipt },
              { id: 'remuneration', label: 'Exam Remuneration Bills', icon: Banknote },
            ] as const
          ).map(({ id, label, icon: Icon }) => (
            <button
              key={id}
              type="button"
              onClick={() => setMode(id)}
              className={cn(
                'inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-bold transition',
                mode === id
                  ? 'bg-indigo-600 text-white shadow-xs'
                  : 'bg-white border border-slate-200 text-slate-700 hover:bg-slate-100'
              )}
            >
              <Icon className="h-3.5 w-3.5" />
              {label}
            </button>
          ))}
        </div>

        <span className="text-[11px] text-slate-500 px-1">
          {mode === 'challans'
            ? 'Arrear, Summer, ODE & Revaluation Challans · Provisional Unlock on UTR'
            : mode === 'exam-clearance'
              ? 'Accounts-owned tuition clearance thresholds & individual exclusive exam approvals (decoupled from COE)'
            : mode === 'annual-fees'
              ? 'Templates locked by Institution Setup · Assign route cards & post installments'
              : mode === 'remuneration'
                ? 'COE-verified Invigilator, Evaluator, Lab Examiner & QP Setter bills · NEFT CSV & Vouchers'
                : 'Miscellaneous counter receipts (Fines, Convocation, General UTRs)'}
        </span>
      </div>

      {mode === 'challans' && (
        <ExamChallansTab
          institutionId={institutionId}
          institutionName={institutionName}
          cycle={cycle}
          students={students}
          canManage={canManage}
          canReconcile={canReconcile}
        />
      )}
      {mode === 'exam-clearance' && (
        <AccountsExamClearanceTab
          institutionId={institutionId}
          cycle={cycle}
          canManage={canReconcile || canManage}
        />
      )}
      {mode === 'annual-fees' && (
        <FeeStructuresTab
          institutionId={institutionId}
          students={students}
          programs={programs}
          canManage={canManage}
          mode="LEDGER_ONLY"
        />
      )}
      {mode === 'cash-book' && (
        <CashBookTab
          institutionId={institutionId}
          cycle={cycle}
          students={students}
          programs={programs}
          canRecordReceipts={canManage}
        />
      )}
      {mode === 'remuneration' && (
        <Suspense fallback={<div className="py-10 text-center text-xs text-slate-500">Loading remuneration bills...</div>}>
          <RemunerationBillingTab
            institutionId={institutionId}
            institutionName={institutionName}
            cycle={cycle}
            canConfigureRates={access.remunerationCapabilities.canConfigureRates}
            canGenerateBills={access.remunerationCapabilities.canGenerateBills}
            canVerifyCoe={access.remunerationCapabilities.canVerifyCoe}
            canApproveFinance={access.remunerationCapabilities.canApproveFinance}
            canMarkPaid={access.remunerationCapabilities.canMarkPaid}
          />
        </Suspense>
      )}
    </div>
  )
}
