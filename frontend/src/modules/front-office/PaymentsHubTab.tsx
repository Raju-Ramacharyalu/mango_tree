import { useState } from 'react'
import { CreditCard, Wallet, Receipt } from 'lucide-react'
import type { ExamCycle } from '@/types/exams'
import type { StudentFrontOfficeRecord } from '@/types/frontOffice'
import { ExamChallansTab } from './ExamChallansTab'
import { FeeStructuresTab } from './FeeStructuresTab'
import { CashBookTab } from './CashBookTab'
import { cn } from '@/utils/cn'

type PaymentDeskMode = 'challans' | 'annual-fees' | 'cash-book'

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

  return (
    <div className="space-y-4">
      <div className="rounded-lg border border-slate-200 bg-slate-50/80 p-2 flex flex-wrap items-center justify-between gap-2">
        <div className="inline-flex flex-wrap gap-1">
          {(
            [
              { id: 'challans', label: 'Exam Challans & Reconcile', icon: CreditCard },
              { id: 'annual-fees', label: 'Annual Fee Cards & Dues', icon: Wallet },
              { id: 'cash-book', label: 'General Cash Book (Misc UTR)', icon: Receipt },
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
            : mode === 'annual-fees'
              ? 'Templates locked by Institution Setup · Assign route cards & post installments'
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
    </div>
  )
}
