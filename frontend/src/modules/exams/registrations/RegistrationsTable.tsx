import { OpenBookSelect } from '@/components/OpenBookSelect'
import { Fragment } from 'react'
import { BookOpen, CheckCircle2, CreditCard, Eye, Search, Trash2 } from 'lucide-react'
import type { ExamCycle, ExamRegistrationItem } from '@/types/exams'
import { cn } from '@/utils/cn'
import { PAY_STATUS_STYLES, REG_STATUS_STYLES } from './helpers'

interface Props {
  cycle: ExamCycle
  searchQuery: string
  onSearchQueryChange: (v: string) => void
  statusFilter: string
  onStatusFilterChange: (v: string) => void
  paymentFilter: string
  onPaymentFilterChange: (v: string) => void
  isLoadingRegs: boolean
  filteredRegistrations: ExamRegistrationItem[]
  expandedId: string | null
  onToggleExpand: (id: string) => void
  canManage: boolean
  canDelete: boolean
  onMarkPaid: (id: string, reference: string) => void
  onApprove: (id: string) => void
  onDelete: (id: string) => void
}

export function RegistrationsTable({
  cycle,
  searchQuery,
  onSearchQueryChange,
  statusFilter,
  onStatusFilterChange,
  paymentFilter,
  onPaymentFilterChange,
  isLoadingRegs,
  filteredRegistrations,
  expandedId,
  onToggleExpand,
  canManage,
  canDelete,
  onMarkPaid,
  onApprove,
  onDelete,
}: Props) {
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2 rounded-lg border border-slate-200 bg-white p-3">
        <div className="relative flex-1 min-w-[220px]">
          <Search className="h-4 w-4 text-slate-400 absolute left-2.5 top-2" />
          <input
            type="text"
            placeholder="Search by USN, student name, program, or receipt ref..."
            value={searchQuery}
            onChange={(e) => onSearchQueryChange(e.target.value)}
            className="w-full rounded-md border border-slate-300 pl-8 pr-3 py-1.5 text-xs"
          />
        </div>
        <OpenBookSelect
          value={statusFilter}
          onChange={(v) => onStatusFilterChange(v || 'ALL')}
          options={[
            { value: 'ALL', label: 'All Statuses', folder: 'All Statuses' },
            { value: 'DRAFT', label: 'Draft', folder: 'Registration Status' },
            { value: 'SUBMITTED', label: 'Submitted', folder: 'Registration Status' },
            { value: 'APPROVED', label: 'Approved', folder: 'Registration Status' },
            { value: 'REJECTED', label: 'Rejected', folder: 'Registration Status' },
            { value: 'CANCELLED', label: 'Cancelled', folder: 'Registration Status' },
          ]}
          allowClear={false}
          className="min-w-[155px]"
          searchPlaceholder="Filter status..."
        />
        <OpenBookSelect
          value={paymentFilter}
          onChange={(v) => onPaymentFilterChange(v || 'ALL')}
          options={[
            { value: 'ALL', label: 'All Payments', folder: 'All Payments' },
            { value: 'PENDING', label: 'Pending', folder: 'Payment Status' },
            { value: 'PAID', label: 'Paid', folder: 'Payment Status' },
            { value: 'WAIVED', label: 'Waived', folder: 'Payment Status' },
            { value: 'REFUNDED', label: 'Refunded', folder: 'Payment Status' },
          ]}
          allowClear={false}
          className="min-w-[155px]"
          searchPlaceholder="Filter payment..."
        />
      </div>

      <div className="rounded-lg border border-slate-200 bg-white overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
              <tr>
                <th className="px-4 py-2.5 font-semibold">Student</th>
                <th className="px-4 py-2.5 font-semibold">Program / Period</th>
                <th className="px-4 py-2.5 font-semibold">Courses</th>
                <th className="px-4 py-2.5 font-semibold">Total Fee</th>
                <th className="px-4 py-2.5 font-semibold">Payment</th>
                <th className="px-4 py-2.5 font-semibold">Status</th>
                <th className="px-4 py-2.5 font-semibold text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {isLoadingRegs ? (
                <tr>
                  <td colSpan={7} className="px-4 py-8 text-center text-slate-500">
                    Loading registrations...
                  </td>
                </tr>
              ) : filteredRegistrations.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-4 py-8 text-center text-slate-500">
                    No student registrations recorded for {cycle.code} yet.
                  </td>
                </tr>
              ) : (
                filteredRegistrations.map((reg) => {
                  const onlineCount = reg.courses.filter((c) => c.is_online_exempt).length
                  const isExpanded = expandedId === reg.id
                  return (
                    <Fragment key={reg.id}>
                      <tr className="hover:bg-slate-50">
                        <td className="px-4 py-3">
                          <p className="font-mono font-semibold text-slate-900">{reg.student_reg_no}</p>
                          <p className="text-slate-600">{reg.student_name}</p>
                        </td>
                        <td className="px-4 py-3">
                          <span className="font-medium text-slate-800">{reg.program_code}</span>
                          <p className="text-slate-500">{reg.period_name ?? '—'}</p>
                        </td>
                        <td className="px-4 py-3">
                          <button
                            type="button"
                            onClick={() => onToggleExpand(reg.id)}
                            className="inline-flex items-center gap-1 font-medium text-indigo-600 hover:underline"
                          >
                            <BookOpen className="h-3.5 w-3.5" />
                            {reg.courses.length} subject{reg.courses.length === 1 ? '' : 's'}
                          </button>
                          {onlineCount > 0 && (
                            <span className="ml-1.5 rounded bg-amber-50 border border-amber-200 px-1.5 py-0.5 text-[10px] font-medium text-amber-800">
                              {onlineCount} ONLINE Exempt
                            </span>
                          )}
                        </td>
                        <td className="px-4 py-3">
                          <p className="font-semibold text-slate-900">₹{reg.total_fee.toLocaleString('en-IN')}</p>
                          <p className="text-[10px] text-slate-500">
                            App ₹{reg.application_fee} + GC ₹{reg.grade_card_fee} + Sub ₹{reg.subject_fee_total}
                          </p>
                        </td>
                        <td className="px-4 py-3">
                          <span
                            className={cn(
                              'inline-block rounded-full px-2 py-0.5 text-[10px] font-semibold',
                              PAY_STATUS_STYLES[reg.payment_status]
                            )}
                          >
                            {reg.payment_status}
                          </span>
                          {reg.payment_reference && (
                            <p className="text-[10px] font-mono text-slate-500 mt-0.5">{reg.payment_reference}</p>
                          )}
                        </td>
                        <td className="px-4 py-3">
                          <span
                            className={cn(
                              'inline-block rounded-full px-2 py-0.5 text-[10px] font-semibold',
                              REG_STATUS_STYLES[reg.status]
                            )}
                          >
                            {reg.status}
                          </span>
                        </td>
                        <td className="px-4 py-3 text-right">
                          <div className="inline-flex items-center gap-1">
                            <button
                              type="button"
                              title="Inspect courses"
                              onClick={() => onToggleExpand(reg.id)}
                              className="p-1.5 rounded text-slate-400 hover:text-indigo-600 hover:bg-indigo-50"
                            >
                              <Eye className="h-3.5 w-3.5" />
                            </button>
                            {canManage && reg.payment_status === 'PENDING' && (
                              <button
                                type="button"
                                title="Record Payment"
                                onClick={() => {
                                  const ref = window.prompt(
                                    `Enter receipt / UTR reference for ${reg.student_reg_no} (₹${reg.total_fee}):`,
                                    ''
                                  )
                                  if (ref !== null) onMarkPaid(reg.id, ref)
                                }}
                                className="p-1.5 rounded text-slate-400 hover:text-emerald-600 hover:bg-emerald-50"
                              >
                                <CreditCard className="h-3.5 w-3.5" />
                              </button>
                            )}
                            {canManage && reg.status !== 'APPROVED' && (
                              <button
                                type="button"
                                title="Approve Registration"
                                onClick={() => onApprove(reg.id)}
                                className="p-1.5 rounded text-slate-400 hover:text-emerald-600 hover:bg-emerald-50"
                              >
                                <CheckCircle2 className="h-3.5 w-3.5" />
                              </button>
                            )}
                            {canDelete && (
                              <button
                                type="button"
                                title="Delete Registration"
                                onClick={() => {
                                  if (window.confirm(`Delete registration for ${reg.student_reg_no}?`)) {
                                    onDelete(reg.id)
                                  }
                                }}
                                className="p-1.5 rounded text-slate-400 hover:text-red-600 hover:bg-red-50"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                      {isExpanded && (
                        <tr className="bg-slate-50/70">
                          <td colSpan={7} className="px-6 py-3">
                            <div className="space-y-2">
                              <p className="text-[11px] font-semibold text-slate-700">
                                Registered Courses ({reg.courses.length})
                              </p>
                              {reg.courses.length === 0 ? (
                                <p className="text-xs text-slate-500">No individual courses linked yet.</p>
                              ) : (
                                <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                                  {reg.courses.map((c) => (
                                    <div
                                      key={c.id}
                                      className="flex items-center justify-between rounded border border-slate-200 bg-white px-3 py-2"
                                    >
                                      <div>
                                        <span className="font-mono font-semibold text-slate-900">{c.course_code}</span>
                                        <span className="ml-2 text-slate-600">{c.course_title}</span>
                                        <div className="flex items-center gap-1.5 mt-0.5 text-[10px] text-slate-500">
                                          <span>Attempt #{c.attempt_number}</span>
                                          <span>·</span>
                                          <span>{c.registration_category}</span>
                                          {c.is_online_exempt && (
                                            <span className="rounded bg-amber-100 px-1.5 py-0.2 font-semibold text-amber-800">
                                              ONLINE — CIE/SEE Exempt
                                            </span>
                                          )}
                                        </div>
                                      </div>
                                      <div className="text-right">
                                        <p className="font-semibold text-slate-800">₹{c.subject_fee}</p>
                                        <p className="text-[10px] text-slate-500">{c.eligibility_status}</p>
                                      </div>
                                    </div>
                                  ))}
                                </div>
                              )}
                            </div>
                          </td>
                        </tr>
                      )}
                    </Fragment>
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
