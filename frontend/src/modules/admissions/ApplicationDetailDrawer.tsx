import { useEffect, useMemo, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { CheckCircle2, CreditCard, Printer, ShieldCheck, UserPlus, X, XCircle } from 'lucide-react'
import { supabase } from '@/services/supabase'
import { cn } from '@/utils/cn'
import type {
  AdmissionApplicationRow,
  AdmissionDocumentsChecklist,
  AdmissionFeeHead,
  AdmissionFeeReceiptRow,
  AdmissionPaymentMode,
  AdmissionsGroupScope,
  AdmissionStage,
} from './types'
import { ADMISSION_STAGES, countVerifiedDocs, DOCUMENT_ITEMS, getStageStyle } from './helpers'
import { printAdmissionReceiptPdf } from './admissionPrint'

interface Props {
  application: AdmissionApplicationRow
  scope: AdmissionsGroupScope
  canEdit: boolean
  canCollectFee: boolean
  canApproveSeat: boolean
  canAdmitStudent: boolean
  isMutating: boolean
  onClose: () => void
  onUpdateApplication: (patch: Partial<AdmissionApplicationRow>) => void
  onRecordReceipt: (payload: {
    feeHead: AdmissionFeeHead
    amount: number
    paymentMode: AdmissionPaymentMode
    paymentReference: string
    remarks: string
  }) => void
  onAdmitStudent: (payload: { programId: string; periodId: string; tempIdPrefix: string }) => void
}

export function ApplicationDetailDrawer({
  application,
  scope,
  canEdit,
  canCollectFee,
  canApproveSeat,
  canAdmitStudent,
  isMutating,
  onClose,
  onUpdateApplication,
  onRecordReceipt,
  onAdmitStudent,
}: Props) {
  const [feeHead, setFeeHead] = useState<AdmissionFeeHead>('APPLICATION')
  const [feeAmount, setFeeAmount] = useState('500')
  const [payMode, setPayMode] = useState<AdmissionPaymentMode>('UPI')
  const [payRef, setPayRef] = useState('')
  const [payRemarks, setPayRemarks] = useState('')

  const inst = useMemo(
    () => scope.institutions.find((i) => i.id === application.target_institution_id),
    [scope.institutions, application.target_institution_id]
  )
  const instPrograms = useMemo(
    () => scope.programs.filter((p) => p.institution_id === application.target_institution_id),
    [scope.programs, application.target_institution_id]
  )
  const instPeriods = useMemo(
    () => scope.periods.filter((p) => p.institution_id === application.target_institution_id),
    [scope.periods, application.target_institution_id]
  )

  const [admitProgramId, setAdmitProgramId] = useState(application.target_program_id ?? instPrograms[0]?.id ?? '')
  const [admitPeriodId, setAdmitPeriodId] = useState(instPeriods[0]?.id ?? '')
  const [tempPrefix, setTempPrefix] = useState(() => `TMP${application.academic_year.slice(2, 4)}`)

  useEffect(() => {
    setAdmitProgramId(application.target_program_id ?? instPrograms[0]?.id ?? '')
    setAdmitPeriodId(instPeriods[0]?.id ?? '')
  }, [application.id, application.target_program_id, instPrograms, instPeriods])

  const { data: receipts = [] } = useQuery<AdmissionFeeReceiptRow[]>({
    queryKey: ['admission_receipts', application.id],
    queryFn: async () => {
      const { data, error } = await supabase
        .from('admission_fee_receipts')
        .select('*')
        .eq('application_id', application.id)
        .order('received_at', { ascending: false })
      if (error) throw error
      return (data ?? []) as AdmissionFeeReceiptRow[]
    },
  })

  const docStats = countVerifiedDocs(application.documents_checklist)
  const stageMeta = getStageStyle(application.stage)
  const isAdmitted = application.stage === 'ADMITTED' || Boolean(application.admitted_student_id)
  const programLabel =
    instPrograms.find((p) => p.id === application.target_program_id)?.name ??
    application.target_program_code ??
    'Unassigned'

  const toggleDoc = (key: keyof AdmissionDocumentsChecklist) => {
    if (!canEdit || isAdmitted) return
    const next: AdmissionDocumentsChecklist = {
      ...(application.documents_checklist ?? {}),
      [key]: !application.documents_checklist?.[key],
    }
    onUpdateApplication({ documents_checklist: next })
  }

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-slate-900/50">
      <div className="w-full max-w-2xl bg-white h-full overflow-y-auto shadow-2xl border-l border-slate-200 p-5 space-y-5 text-xs">
        <div className="flex items-start justify-between gap-3 border-b border-slate-200 pb-3">
          <div>
            <div className="flex items-center gap-2 flex-wrap">
              <span className="font-mono text-sm font-extrabold text-indigo-900">{application.application_no}</span>
              <span className={cn('rounded-full px-2.5 py-0.5 text-[10px] font-bold', stageMeta.cls)}>
                {stageMeta.label}
              </span>
              {inst && (
                <span className="rounded bg-slate-100 px-2 py-0.5 text-[10px] font-bold text-slate-700">
                  {inst.code} · {inst.university_affiliation ?? inst.institution_type}
                </span>
              )}
            </div>
            <h3 className="text-base font-bold text-slate-900 mt-1">{application.full_name}</h3>
            <p className="text-slate-500">
              {application.phone}
              {application.email ? ` · ${application.email}` : ''} · {programLabel} · {application.admission_quota}
            </p>
          </div>
          <button type="button" onClick={onClose} className="p-1 text-slate-400 hover:text-slate-700">
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 space-y-2.5">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Pipeline Stage</label>
              <select
                disabled={!canEdit || isAdmitted || isMutating}
                value={application.stage}
                onChange={(e) => onUpdateApplication({ stage: e.target.value as AdmissionStage })}
                className="w-full rounded border border-slate-300 bg-white px-2.5 py-1.5 font-semibold"
              >
                {ADMISSION_STAGES.filter((s) => s.id !== 'ADMITTED' || isAdmitted).map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.label}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Routed Approval Authority</label>
              <select
                disabled={!canEdit || isAdmitted || isMutating}
                value={application.routed_to_role}
                onChange={(e) => onUpdateApplication({ routed_to_role: e.target.value })}
                className="w-full rounded border border-slate-300 bg-white px-2.5 py-1.5"
              >
                <option value="ADMISSIONS_HEAD">Admissions Head</option>
                <option value="PRINCIPAL_DIRECTOR">Principal / Director</option>
                <option value="MANAGEMENT_EXEC">Management / Trust</option>
              </select>
            </div>
          </div>

          {canApproveSeat && !isAdmitted && (
            <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-200">
              <span className="text-slate-600">
                Seat Approval Status: <strong className="text-slate-900">{application.approval_status}</strong>
              </span>
              <div className="flex gap-2">
                <button
                  type="button"
                  disabled={isMutating}
                  onClick={() =>
                    onUpdateApplication({
                      approval_status: 'APPROVED',
                      stage: 'SEAT_APPROVED',
                      approved_at: new Date().toISOString(),
                    })
                  }
                  className="inline-flex items-center gap-1 rounded bg-emerald-600 px-3 py-1.5 font-bold text-white hover:bg-emerald-700 disabled:opacity-40"
                >
                  <CheckCircle2 className="h-3.5 w-3.5" /> Approve Seat
                </button>
                <button
                  type="button"
                  disabled={isMutating}
                  onClick={() => {
                    const reason = window.prompt('Reason for rejecting/holding application:', '')
                    if (reason !== null) {
                      onUpdateApplication({
                        approval_status: 'REJECTED',
                        stage: 'REJECTED',
                        approval_remarks: reason.trim() || null,
                      })
                    }
                  }}
                  className="inline-flex items-center gap-1 rounded border border-red-300 bg-white px-3 py-1.5 font-semibold text-red-700 hover:bg-red-50 disabled:opacity-40"
                >
                  <XCircle className="h-3.5 w-3.5" /> Reject
                </button>
              </div>
            </div>
          )}
        </div>

        <div className="rounded-lg border border-slate-200 bg-white p-3.5 space-y-2.5">
          <div className="flex items-center justify-between">
            <h4 className="font-bold text-slate-900 flex items-center gap-1.5">
              <ShieldCheck className="h-4 w-4 text-indigo-600" />
              Document Verification Checklist ({docStats.verified}/{docStats.total})
            </h4>
            {docStats.requiredComplete && (
              <span className="rounded-full bg-emerald-50 border border-emerald-200 px-2 py-0.5 text-[10px] font-bold text-emerald-800">
                Core Docs Ready
              </span>
            )}
          </div>
          <div className="grid grid-cols-2 gap-2">
            {DOCUMENT_ITEMS.map((item) => (
              <label
                key={item.key}
                className={cn(
                  'flex items-center gap-2 rounded border px-2.5 py-1.5 cursor-pointer',
                  application.documents_checklist?.[item.key]
                    ? 'border-emerald-300 bg-emerald-50/50 text-emerald-950 font-semibold'
                    : 'border-slate-200 bg-white text-slate-700'
                )}
              >
                <input
                  type="checkbox"
                  disabled={!canEdit || isAdmitted}
                  checked={Boolean(application.documents_checklist?.[item.key])}
                  onChange={() => toggleDoc(item.key)}
                  className="rounded border-slate-300 text-emerald-600"
                />
                <span>
                  {item.label}
                  {item.required ? ' *' : ''}
                </span>
              </label>
            ))}
          </div>
        </div>

        <div className="rounded-lg border border-slate-200 bg-white p-3.5 space-y-3">
          <div className="flex items-center justify-between">
            <h4 className="font-bold text-slate-900 flex items-center gap-1.5">
              <CreditCard className="h-4 w-4 text-indigo-600" />
              Prospectus &amp; Application Fee Receipts
            </h4>
            <span className="font-bold text-emerald-700">
              Paid: ₹{Number(application.fee_paid_amount || 0).toLocaleString('en-IN')} ({application.fee_payment_status})
            </span>
          </div>

          {canCollectFee && (
            <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 rounded bg-slate-50 p-2.5 border border-slate-200">
              <select
                value={feeHead}
                onChange={(e) => setFeeHead(e.target.value as AdmissionFeeHead)}
                className="rounded border border-slate-300 bg-white px-2 py-1"
              >
                <option value="PROSPECTUS">Prospectus</option>
                <option value="APPLICATION">Application</option>
                <option value="REGISTRATION">Registration</option>
                <option value="SEAT_BLOCKING">Seat Blocking</option>
                <option value="TUITION_ADVANCE">Tuition Adv.</option>
              </select>
              <input
                type="number"
                min={1}
                value={feeAmount}
                onChange={(e) => setFeeAmount(e.target.value)}
                placeholder="₹ Amount"
                className="rounded border border-slate-300 bg-white px-2 py-1 font-bold"
              />
              <select
                value={payMode}
                onChange={(e) => setPayMode(e.target.value as AdmissionPaymentMode)}
                className="rounded border border-slate-300 bg-white px-2 py-1"
              >
                <option value="UPI">UPI</option>
                <option value="CASH">Cash</option>
                <option value="CARD">Card</option>
                <option value="NEFT_RTGS">NEFT/RTGS</option>
                <option value="DD_CHEQUE">DD/Cheque</option>
              </select>
              <input
                value={payRef}
                onChange={(e) => setPayRef(e.target.value)}
                placeholder="UTR / Receipt Ref"
                className="rounded border border-slate-300 bg-white px-2 py-1"
              />
              <button
                type="button"
                disabled={isMutating || !Number(feeAmount)}
                onClick={() => {
                  onRecordReceipt({
                    feeHead,
                    amount: Number(feeAmount),
                    paymentMode: payMode,
                    paymentReference: payRef.trim(),
                    remarks: payRemarks.trim(),
                  })
                  setPayRef('')
                  setPayRemarks('')
                }}
                className="rounded bg-indigo-600 px-2.5 py-1 font-bold text-white hover:bg-indigo-700 disabled:opacity-40"
              >
                + Record Fee
              </button>
            </div>
          )}

          {receipts.length === 0 ? (
            <p className="text-slate-500 text-center py-2">No receipts recorded yet.</p>
          ) : (
            <div className="divide-y divide-slate-100">
              {receipts.map((r) => (
                <div key={r.id} className="py-2 flex items-center justify-between gap-2">
                  <div>
                    <p className="font-mono font-bold text-slate-900">
                      {r.receipt_no} · ₹{Number(r.amount).toLocaleString('en-IN')} ({r.fee_head})
                    </p>
                    <p className="text-[11px] text-slate-500">
                      {r.payment_mode}
                      {r.payment_reference ? ` · Ref: ${r.payment_reference}` : ''} · {r.received_at.slice(0, 10)}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      printAdmissionReceiptPdf({
                        application,
                        receipt: r,
                        institution: inst,
                        programLabel,
                      })
                    }
                    className="inline-flex items-center gap-1 rounded border border-slate-300 bg-white px-2 py-1 font-semibold text-slate-700 hover:bg-slate-50"
                  >
                    <Printer className="h-3 w-3" /> Print
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>

        <div
          className={cn(
            'rounded-xl border p-4 space-y-3',
            isAdmitted ? 'border-emerald-300 bg-emerald-50/70' : 'border-indigo-300 bg-indigo-50/50'
          )}
        >
          <h4 className="text-sm font-bold text-slate-900 flex items-center gap-1.5">
            <UserPlus className="h-4 w-4 text-indigo-700" />
            {isAdmitted ? 'Student Onboarded to Institution ERP' : `One-Click Admit & Onboard to ${inst?.code ?? 'College'}`}
          </h4>

          {isAdmitted ? (
            <div className="space-y-1 text-emerald-950">
              <p>
                Assigned Temporary Registration ID:{' '}
                <strong className="font-mono text-sm">{application.admitted_temp_id ?? 'Created'}</strong>
              </p>
              <p className="text-[11px] text-emerald-800">
                Active student profile &amp; enrollment are live inside <strong>{inst?.name ?? 'target college'}</strong>{' '}
                (ready for Photo Booth, Temp ID A4 sheet, and Course Registration).
              </p>
            </div>
          ) : canAdmitStudent ? (
            <div className="space-y-3">
              <p className="text-[11px] text-slate-600">
                Converts this applicant into an <strong>ACTIVE</strong> student inside{' '}
                <strong>{inst?.name ?? 'the selected college'}</strong> with an auto-generated Temporary ID and initial
                enrollment — zero re-typing for Front Office.
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Confirm Program *</label>
                  <select
                    value={admitProgramId}
                    onChange={(e) => setAdmitProgramId(e.target.value)}
                    className="w-full rounded border border-slate-300 bg-white px-2 py-1.5"
                  >
                    <option value="">Select program...</option>
                    {instPrograms.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.code} — {p.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Entry Semester / Period</label>
                  <select
                    value={admitPeriodId}
                    onChange={(e) => setAdmitPeriodId(e.target.value)}
                    className="w-full rounded border border-slate-300 bg-white px-2 py-1.5"
                  >
                    <option value="">Default / Later</option>
                    {instPeriods.map((per) => (
                      <option key={per.id} value={per.id}>
                        {per.code} — {per.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Temp ID Prefix</label>
                  <input
                    value={tempPrefix}
                    onChange={(e) => setTempPrefix(e.target.value.toUpperCase())}
                    className="w-full rounded border border-slate-300 bg-white px-2 py-1.5 font-mono uppercase"
                  />
                </div>
              </div>
              <button
                type="button"
                disabled={isMutating || !admitProgramId}
                onClick={() => {
                  if (
                    window.confirm(
                      `Admit ${application.full_name} into ${inst?.name ?? 'target college'} and create their live student record?`
                    )
                  ) {
                    onAdmitStudent({
                      programId: admitProgramId,
                      periodId: admitPeriodId,
                      tempIdPrefix: tempPrefix.trim() || 'TMP',
                    })
                  }
                }}
                className="w-full inline-flex items-center justify-center gap-1.5 rounded-lg bg-emerald-600 px-4 py-2 font-bold text-white hover:bg-emerald-700 disabled:opacity-40"
              >
                <UserPlus className="h-4 w-4" /> Admit &amp; Generate Live Student Profile
              </button>
            </div>
          ) : (
            <p className="text-[11px] text-slate-500">
              Final onboarding is restricted to Admissions Head, Front Office, Principal, or Institution Admin.
            </p>
          )}
        </div>
      </div>
    </div>
  )
}
