import { useEffect, useMemo, useState } from 'react'
import { AlertCircle, Check, Plus, Search, Trash2, UserPlus, Users, X } from 'lucide-react'
import { cn } from '@/utils/cn'
import type {
  PayeeDirectoryGroup,
  RemunerationPayeeRow,
  RemunerationRateRow,
  StaffDirectoryLiteRow,
} from './types'
import {
  AUDIENCE_LABELS,
  buildPayeeKey,
  classifyStaffGroup,
  computeDutyLineTotal,
  defaultTabForAudience,
} from './helpers'

export interface BulkAssignEntry {
  payee_group: PayeeDirectoryGroup
  staff_profile_id: string | null
  payee_key: string
  payee_code: string | null
  full_name: string
  designation: string | null
  department_or_college: string | null
  phone: string | null
  email: string | null
  bank_name: string | null
  bank_account_no: string | null
  bank_ifsc: string | null
  pan_number: string | null
  quantity: number
  override_rate: number | null
  override_tada: number | null
}

export interface BulkAssignPayload {
  rateId: string
  dutyDate: string
  customDescription: string
  entries: BulkAssignEntry[]
}

interface SelectedRow extends BulkAssignEntry {
  qtyStr: string
  rateStr: string
  tadaStr: string
}

interface Props {
  cycleCode: string
  rates: RemunerationRateRow[]
  staff: StaffDirectoryLiteRow[]
  payees: RemunerationPayeeRow[]
  isSubmitting: boolean
  errorMsg: string | null
  onSubmit: (payload: BulkAssignPayload) => void
  onClose: () => void
}

export function AssignDutyModal({
  cycleCode,
  rates,
  staff,
  payees,
  isSubmitting,
  errorMsg,
  onSubmit,
  onClose,
}: Props) {
  const activeRates = useMemo(() => rates.filter((r) => r.is_active), [rates])
  const [selectedRateId, setSelectedRateId] = useState<string>(
    () => activeRates.find((r) => r.mapping_mode === 'MANUAL_ASSIGN')?.id ?? activeRates[0]?.id ?? ''
  )
  const selectedRate = useMemo(
    () => activeRates.find((r) => r.id === selectedRateId) ?? activeRates[0] ?? null,
    [activeRates, selectedRateId]
  )

  const [dutyDate, setDutyDate] = useState(() => new Date().toISOString().slice(0, 10))
  const [customDesc, setCustomDesc] = useState('')
  const [sourceTab, setSourceTab] = useState<'FACULTY' | 'NON_TEACHING' | 'EXTERNAL'>(() =>
    defaultTabForAudience(selectedRate?.payee_audience)
  )
  const [pickerSearch, setPickerSearch] = useState('')
  const [deptFilter, setDeptFilter] = useState('ALL')
  const [selectedRows, setSelectedRows] = useState<SelectedRow[]>([])
  const [localError, setLocalError] = useState<string | null>(null)

  const [showQuickAdd, setShowQuickAdd] = useState(false)
  const [qaName, setQaName] = useState('')
  const [qaDesig, setQaDesig] = useState('')
  const [qaOrg, setQaOrg] = useState('')
  const [qaPhone, setQaPhone] = useState('')
  const [qaEmail, setQaEmail] = useState('')
  const [qaBank, setQaBank] = useState('')
  const [qaAcc, setQaAcc] = useState('')
  const [qaIfsc, setQaIfsc] = useState('')
  const [qaPan, setQaPan] = useState('')

  useEffect(() => {
    if (selectedRate) {
      setSourceTab(defaultTabForAudience(selectedRate.payee_audience))
    }
  }, [selectedRate?.id])

  const payeeByKey = useMemo(() => new Map(payees.map((p) => [p.payee_key, p])), [payees])

  const departments = useMemo(() => {
    const set = new Set<string>()
    for (const s of staff) {
      const d = (s.branch_label || s.department_label || '').trim()
      if (d) set.add(d)
    }
    return Array.from(set).sort()
  }, [staff])

  const facultyCandidates = useMemo<BulkAssignEntry[]>(() => {
    const q = pickerSearch.trim().toLowerCase()
    return staff
      .filter((s) => classifyStaffGroup(s.designation, s.is_evaluator) === 'INTERNAL_FACULTY')
      .filter((s) => {
        const dept = (s.branch_label || s.department_label || '').trim()
        if (deptFilter !== 'ALL' && dept !== deptFilter) return false
        if (!q) return true
        return `${s.employee_code} ${s.full_name} ${s.designation} ${dept}`.toLowerCase().includes(q)
      })
      .map((s) => {
        const key = `STAFF:${s.id}`
        const saved = payeeByKey.get(key)
        return {
          payee_group: 'INTERNAL_FACULTY',
          staff_profile_id: s.id,
          payee_key: key,
          payee_code: s.employee_code,
          full_name: s.full_name,
          designation: s.designation,
          department_or_college: s.department_label || s.branch_label,
          phone: saved?.phone || s.phone,
          email: saved?.email || s.email,
          bank_name: saved?.bank_name ?? null,
          bank_account_no: saved?.bank_account_no ?? null,
          bank_ifsc: saved?.bank_ifsc ?? null,
          pan_number: saved?.pan_number ?? null,
          quantity: 1,
          override_rate: null,
          override_tada: null,
        }
      })
  }, [staff, pickerSearch, deptFilter, payeeByKey])

  const nonTeachingCandidates = useMemo<BulkAssignEntry[]>(() => {
    const q = pickerSearch.trim().toLowerCase()
    const seen = new Set<string>()
    const list: BulkAssignEntry[] = []

    for (const s of staff) {
      if (classifyStaffGroup(s.designation, s.is_evaluator) !== 'INTERNAL_NON_TEACHING') continue
      const key = `STAFF:${s.id}`
      seen.add(key)
      const saved = payeeByKey.get(key)
      list.push({
        payee_group: 'INTERNAL_NON_TEACHING',
        staff_profile_id: s.id,
        payee_key: key,
        payee_code: s.employee_code,
        full_name: s.full_name,
        designation: s.designation,
        department_or_college: s.department_label || s.branch_label || 'Administration',
        phone: saved?.phone || s.phone,
        email: saved?.email || s.email,
        bank_name: saved?.bank_name ?? null,
        bank_account_no: saved?.bank_account_no ?? null,
        bank_ifsc: saved?.bank_ifsc ?? null,
        pan_number: saved?.pan_number ?? null,
        quantity: 1,
        override_rate: null,
        override_tada: null,
      })
    }

    for (const p of payees) {
      if (p.payee_group !== 'INTERNAL_NON_TEACHING' && p.payee_group !== 'INTERNAL_OTHER') continue
      if (seen.has(p.payee_key) || !p.is_active) continue
      seen.add(p.payee_key)
      list.push({
        payee_group: p.payee_group,
        staff_profile_id: p.staff_profile_id,
        payee_key: p.payee_key,
        payee_code: p.payee_code,
        full_name: p.full_name,
        designation: p.designation || 'Support Staff',
        department_or_college: p.department_or_college || 'Institution',
        phone: p.phone,
        email: p.email,
        bank_name: p.bank_name,
        bank_account_no: p.bank_account_no,
        bank_ifsc: p.bank_ifsc,
        pan_number: p.pan_number,
        quantity: 1,
        override_rate: null,
        override_tada: null,
      })
    }

    return list.filter((item) => {
      if (!q) return true
      return `${item.payee_code ?? ''} ${item.full_name} ${item.designation ?? ''} ${item.department_or_college ?? ''} ${item.phone ?? ''}`
        .toLowerCase()
        .includes(q)
    })
  }, [staff, payees, pickerSearch, payeeByKey])

  const externalCandidates = useMemo<BulkAssignEntry[]>(() => {
    const q = pickerSearch.trim().toLowerCase()
    return payees
      .filter((p) => p.payee_group === 'EXTERNAL' && p.is_active)
      .filter((p) => {
        if (!q) return true
        return `${p.full_name} ${p.designation ?? ''} ${p.department_or_college ?? ''} ${p.phone ?? ''} ${p.email ?? ''}`
          .toLowerCase()
          .includes(q)
      })
      .map((p) => ({
        payee_group: 'EXTERNAL',
        staff_profile_id: null,
        payee_key: p.payee_key,
        payee_code: p.payee_code,
        full_name: p.full_name,
        designation: p.designation || 'External Examiner',
        department_or_college: p.department_or_college || 'External College',
        phone: p.phone,
        email: p.email,
        bank_name: p.bank_name,
        bank_account_no: p.bank_account_no,
        bank_ifsc: p.bank_ifsc,
        pan_number: p.pan_number,
        quantity: 1,
        override_rate: null,
        override_tada: null,
      }))
  }, [payees, pickerSearch])

  const currentList =
    sourceTab === 'FACULTY'
      ? facultyCandidates
      : sourceTab === 'NON_TEACHING'
        ? nonTeachingCandidates
        : externalCandidates

  const selectedKeys = useMemo(() => new Set(selectedRows.map((r) => r.payee_key)), [selectedRows])

  const toggleCandidate = (entry: BulkAssignEntry) => {
    if (selectedKeys.has(entry.payee_key)) {
      setSelectedRows((prev) => prev.filter((r) => r.payee_key !== entry.payee_key))
    } else {
      setSelectedRows((prev) => [
        ...prev,
        {
          ...entry,
          qtyStr: '1',
          rateStr: '',
          tadaStr: '',
        },
      ])
    }
  }

  const handleQuickAddPerson = (e: React.FormEvent) => {
    e.preventDefault()
    if (!qaName.trim()) return
    const group: PayeeDirectoryGroup = sourceTab === 'EXTERNAL' ? 'EXTERNAL' : 'INTERNAL_OTHER'
    const key = buildPayeeKey({ payeeGroup: group, fullName: qaName, phone: qaPhone })
    if (!selectedKeys.has(key)) {
      setSelectedRows((prev) => [
        ...prev,
        {
          payee_group: group,
          staff_profile_id: null,
          payee_key: key,
          payee_code: null,
          full_name: qaName.trim(),
          designation: qaDesig.trim() || (group === 'EXTERNAL' ? 'External Examiner' : 'Exam Support Staff'),
          department_or_college: qaOrg.trim() || (group === 'EXTERNAL' ? 'External Institution' : 'Campus Office'),
          phone: qaPhone.trim() || null,
          email: qaEmail.trim() || null,
          bank_name: qaBank.trim() || null,
          bank_account_no: qaAcc.trim() || null,
          bank_ifsc: qaIfsc.trim().toUpperCase() || null,
          pan_number: qaPan.trim().toUpperCase() || null,
          quantity: 1,
          override_rate: null,
          override_tada: null,
          qtyStr: '1',
          rateStr: '',
          tadaStr: '',
        },
      ])
    }
    setQaName('')
    setQaDesig('')
    setQaOrg('')
    setQaPhone('')
    setQaEmail('')
    setQaBank('')
    setQaAcc('')
    setQaIfsc('')
    setQaPan('')
    setShowQuickAdd(false)
  }

  const grandTotal = useMemo(() => {
    if (!selectedRate) return 0
    return selectedRows.reduce((sum, row) => {
      const calc = computeDutyLineTotal({
        quantity: Number(row.qtyStr) || 0,
        unitRate: row.rateStr.trim() !== '' ? Number(row.rateStr) : selectedRate.default_rate,
        minAmount: selectedRate.min_amount,
        maxAmount: selectedRate.max_amount,
        allowanceAmount: row.tadaStr.trim() !== '' ? Number(row.tadaStr) : selectedRate.ta_da_allowance,
      })
      return sum + calc.lineTotal
    }, 0)
  }, [selectedRows, selectedRate])

  const handleConfirm = () => {
    if (!selectedRate) {
      setLocalError('Select a Rate Card head first.')
      return
    }
    if (selectedRows.length === 0) {
      setLocalError('Select or add at least one faculty, non-teaching staff, or external payee.')
      return
    }
    const invalid = selectedRows.find((r) => !(Number(r.qtyStr) > 0))
    if (invalid) {
      setLocalError(`Enter a valid quantity (> 0) for ${invalid.full_name}.`)
      return
    }
    setLocalError(null)
    onSubmit({
      rateId: selectedRate.id,
      dutyDate,
      customDescription: customDesc.trim(),
      entries: selectedRows.map((r) => ({
        payee_group: r.payee_group,
        staff_profile_id: r.staff_profile_id,
        payee_key: r.payee_key,
        payee_code: r.payee_code,
        full_name: r.full_name,
        designation: r.designation,
        department_or_college: r.department_or_college,
        phone: r.phone,
        email: r.email,
        bank_name: r.bank_name,
        bank_account_no: r.bank_account_no,
        bank_ifsc: r.bank_ifsc,
        pan_number: r.pan_number,
        quantity: Number(r.qtyStr),
        override_rate: r.rateStr.trim() !== '' ? Number(r.rateStr) : null,
        override_tada: r.tadaStr.trim() !== '' ? Number(r.tadaStr) : null,
      })),
    })
  }

  const displayError = localError || errorMsg

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-3 sm:p-4">
      <div className="w-full max-w-6xl max-h-[92vh] flex flex-col rounded-xl bg-white shadow-2xl border border-slate-200 text-xs overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-200 bg-slate-50 flex items-center justify-between gap-2">
          <div>
            <h3 className="text-base font-bold text-slate-900">
              Assign Duty &amp; Bulk Claim — {cycleCode}
            </h3>
            <p className="text-xs text-slate-500">
              Map any Rate Card head (including Revaluation, Chief Supdt, Exam Staff, Peons, or External Viva) directly
              to Internal Faculty, Non-Teaching/Others, or Externals. Merges into one consolidated bill per person.
            </p>
          </div>
          <button type="button" onClick={onClose} className="p-1 text-slate-400 hover:text-slate-700">
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="p-4 space-y-4 overflow-y-auto flex-1">
          {displayError && (
            <div className="flex items-center gap-2 rounded-md bg-red-50 border border-red-200 px-3 py-2 text-red-700">
              <AlertCircle className="h-4 w-4 shrink-0" />
              {displayError}
            </div>
          )}

          <div className="rounded-lg border border-indigo-200 bg-indigo-50/40 p-3 space-y-2">
            <p className="font-bold text-indigo-950">1. Choose Rate Head &amp; Duty Details</p>
            <div className="grid grid-cols-1 md:grid-cols-6 gap-2.5">
              <div className="md:col-span-3">
                <label className="block font-semibold text-slate-700 mb-1">Rate Card Head *</label>
                <select
                  value={selectedRateId}
                  onChange={(e) => setSelectedRateId(e.target.value)}
                  className="w-full rounded border border-indigo-300 bg-white px-2.5 py-1.5 font-semibold text-indigo-950"
                >
                  {activeRates.map((r) => (
                    <option key={r.id} value={r.id}>
                      [{r.duty_category}] {r.label} — ₹{r.default_rate}/{r.unit_label}
                      {r.min_amount > 0 ? ` (Min ₹${r.min_amount})` : ''}
                      {r.ta_da_allowance > 0 ? ` + ₹${r.ta_da_allowance} DA` : ''}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Duty Date</label>
                <input
                  type="date"
                  value={dutyDate}
                  onChange={(e) => setDutyDate(e.target.value)}
                  className="w-full rounded border border-slate-300 bg-white px-2 py-1.5"
                />
              </div>
              <div className="md:col-span-2">
                <label className="block font-semibold text-slate-700 mb-1">Particulars / Course Note (Optional)</label>
                <input
                  value={customDesc}
                  onChange={(e) => setCustomDesc(e.target.value)}
                  placeholder="e.g. 22CS52 Revaluation / Jan 2026 Exam Office"
                  className="w-full rounded border border-slate-300 bg-white px-2.5 py-1.5"
                />
              </div>
            </div>
            {selectedRate && (
              <div className="flex flex-wrap items-center gap-3 text-[11px] text-indigo-900 pt-1">
                <span>
                  Rate: <strong>₹{selectedRate.default_rate}</strong> ({selectedRate.unit_label})
                </span>
                {selectedRate.min_amount > 0 && (
                  <span>
                    Min Floor: <strong>₹{selectedRate.min_amount}</strong>
                  </span>
                )}
                {selectedRate.max_amount != null && selectedRate.max_amount > 0 && (
                  <span>
                    Cap: <strong>₹{selectedRate.max_amount}</strong>
                  </span>
                )}
                {selectedRate.ta_da_allowance > 0 && (
                  <span>
                    TA/DA: <strong>₹{selectedRate.ta_da_allowance}</strong> ({selectedRate.allowance_basis.replace('_', ' ')})
                  </span>
                )}
                <span className="rounded bg-white border border-indigo-200 px-2 py-0.5 font-semibold">
                  Audience: {AUDIENCE_LABELS[selectedRate.payee_audience ?? 'ANY']}
                </span>
              </div>
            )}
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
            <div className="lg:col-span-6 rounded-lg border border-slate-200 bg-white flex flex-col overflow-hidden">
              <div className="p-2.5 bg-slate-50 border-b border-slate-200 space-y-2">
                <div className="grid grid-cols-3 gap-1 bg-slate-200/70 p-0.5 rounded-md font-semibold">
                  {(
                    [
                      { id: 'FACULTY', label: `Internal Faculty (${facultyCandidates.length})` },
                      { id: 'NON_TEACHING', label: `Non-Teaching / Others (${nonTeachingCandidates.length})` },
                      { id: 'EXTERNAL', label: `Externals (${externalCandidates.length})` },
                    ] as const
                  ).map((t) => (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() => {
                        setSourceTab(t.id)
                        setShowQuickAdd(false)
                      }}
                      className={cn(
                        'rounded py-1.5 px-1.5 text-[11px] transition truncate',
                        sourceTab === t.id ? 'bg-indigo-600 text-white shadow-xs' : 'text-slate-700 hover:text-slate-900'
                      )}
                    >
                      {t.label}
                    </button>
                  ))}
                </div>

                <div className="flex flex-wrap items-center gap-1.5">
                  <div className="relative flex-1 min-w-[140px]">
                    <Search className="h-3.5 w-3.5 text-slate-400 absolute left-2.5 top-2" />
                    <input
                      value={pickerSearch}
                      onChange={(e) => setPickerSearch(e.target.value)}
                      placeholder="Search name, code, dept, college, phone..."
                      className="w-full rounded border border-slate-300 bg-white pl-7 pr-2 py-1"
                    />
                  </div>
                  {sourceTab === 'FACULTY' && departments.length > 0 && (
                    <select
                      value={deptFilter}
                      onChange={(e) => setDeptFilter(e.target.value)}
                      className="rounded border border-slate-300 bg-white px-2 py-1"
                    >
                      <option value="ALL">All Depts</option>
                      {departments.map((d) => (
                        <option key={d} value={d}>
                          {d}
                        </option>
                      ))}
                    </select>
                  )}
                  {sourceTab !== 'FACULTY' && (
                    <button
                      type="button"
                      onClick={() => setShowQuickAdd((v) => !v)}
                      className="inline-flex items-center gap-1 rounded bg-indigo-50 border border-indigo-200 px-2.5 py-1 font-semibold text-indigo-800 hover:bg-indigo-100"
                    >
                      <UserPlus className="h-3.5 w-3.5" />
                      {sourceTab === 'EXTERNAL' ? '+ New External' : '+ Add Helper / Peon'}
                    </button>
                  )}
                </div>

                {showQuickAdd && sourceTab !== 'FACULTY' && (
                  <form
                    onSubmit={handleQuickAddPerson}
                    className="rounded-md border border-indigo-200 bg-indigo-50/50 p-2.5 space-y-2"
                  >
                    <p className="font-bold text-indigo-950">
                      {sourceTab === 'EXTERNAL'
                        ? 'Add New External Examiner / Valuator (Saved for Future Cycles)'
                        : 'Add Ad-Hoc Internal Support Staff / Peon / Attender (Saved for Future Cycles)'}
                    </p>
                    <div className="grid grid-cols-2 gap-1.5">
                      <input
                        required
                        value={qaName}
                        onChange={(e) => setQaName(e.target.value)}
                        placeholder="Full Name *"
                        className="rounded border border-slate-300 bg-white px-2 py-1"
                      />
                      <input
                        value={qaDesig}
                        onChange={(e) => setQaDesig(e.target.value)}
                        placeholder={sourceTab === 'EXTERNAL' ? 'Designation (e.g. Prof)' : 'Role (e.g. Peon / Attender)'}
                        className="rounded border border-slate-300 bg-white px-2 py-1"
                      />
                      <input
                        value={qaOrg}
                        onChange={(e) => setQaOrg(e.target.value)}
                        placeholder={sourceTab === 'EXTERNAL' ? 'College / University' : 'Office / Dept'}
                        className="rounded border border-slate-300 bg-white px-2 py-1"
                      />
                      <input
                        value={qaPhone}
                        onChange={(e) => setQaPhone(e.target.value)}
                        placeholder="Mobile Number"
                        className="rounded border border-slate-300 bg-white px-2 py-1"
                      />
                      <input
                        value={qaBank}
                        onChange={(e) => setQaBank(e.target.value)}
                        placeholder="Bank Name (Optional)"
                        className="rounded border border-slate-300 bg-white px-2 py-1"
                      />
                      <input
                        value={qaAcc}
                        onChange={(e) => setQaAcc(e.target.value)}
                        placeholder="Account No (Optional)"
                        className="rounded border border-slate-300 bg-white px-2 py-1 font-mono"
                      />
                      <input
                        value={qaIfsc}
                        onChange={(e) => setQaIfsc(e.target.value.toUpperCase())}
                        placeholder="IFSC Code"
                        className="rounded border border-slate-300 bg-white px-2 py-1 font-mono uppercase"
                      />
                      <input
                        value={qaPan}
                        onChange={(e) => setQaPan(e.target.value.toUpperCase())}
                        placeholder="PAN Number"
                        className="rounded border border-slate-300 bg-white px-2 py-1 font-mono uppercase"
                      />
                    </div>
                    <div className="flex justify-end gap-1.5">
                      <button
                        type="button"
                        onClick={() => setShowQuickAdd(false)}
                        className="rounded border border-slate-300 bg-white px-2.5 py-1 text-slate-600"
                      >
                        Cancel
                      </button>
                      <button
                        type="submit"
                        className="inline-flex items-center gap-1 rounded bg-indigo-600 px-3 py-1 font-bold text-white hover:bg-indigo-700"
                      >
                        <Plus className="h-3 w-3" /> Add to Claim List
                      </button>
                    </div>
                  </form>
                )}
              </div>

              <div className="max-h-72 overflow-y-auto divide-y divide-slate-100">
                {currentList.length === 0 ? (
                  <p className="p-6 text-center text-slate-500">
                    No matching payees found.{' '}
                    {sourceTab !== 'FACULTY' && (
                      <>
                        Use <strong>{sourceTab === 'EXTERNAL' ? '+ New External' : '+ Add Helper / Peon'}</strong> above
                        to add one.
                      </>
                    )}
                  </p>
                ) : (
                  currentList.map((person) => {
                    const checked = selectedKeys.has(person.payee_key)
                    return (
                      <button
                        key={person.payee_key}
                        type="button"
                        onClick={() => toggleCandidate(person)}
                        className={cn(
                          'w-full px-3 py-2 text-left flex items-center justify-between gap-2 transition',
                          checked ? 'bg-indigo-50/70' : 'hover:bg-slate-50'
                        )}
                      >
                        <div className="min-w-0">
                          <p className="font-semibold text-slate-900 truncate">
                            {person.full_name}{' '}
                            {person.payee_code && (
                              <span className="font-mono text-[10px] text-indigo-700">({person.payee_code})</span>
                            )}
                          </p>
                          <p className="text-[11px] text-slate-500 truncate">
                            {person.designation || 'Staff'} · {person.department_or_college || '—'}
                            {person.bank_account_no ? ' · Bank Saved' : ''}
                          </p>
                        </div>
                        <span
                          className={cn(
                            'h-5 w-5 rounded border flex items-center justify-center shrink-0',
                            checked
                              ? 'bg-indigo-600 border-indigo-600 text-white'
                              : 'border-slate-300 bg-white text-transparent'
                          )}
                        >
                          <Check className="h-3.5 w-3.5" />
                        </span>
                      </button>
                    )
                  })
                )}
              </div>
            </div>

            <div className="lg:col-span-6 rounded-lg border border-slate-200 bg-white flex flex-col overflow-hidden">
              <div className="px-3.5 py-2.5 bg-slate-50 border-b border-slate-200 flex items-center justify-between">
                <span className="font-bold text-slate-900 flex items-center gap-1.5">
                  <Users className="h-4 w-4 text-indigo-600" />
                  Selected Payees ({selectedRows.length})
                </span>
                <span className="font-extrabold text-emerald-700">
                  Est. Total: ₹{grandTotal.toLocaleString('en-IN', { minimumFractionDigits: 2 })}
                </span>
              </div>

              {selectedRows.length === 0 ? (
                <div className="p-8 text-center text-slate-500">
                  Select one or more payees from the left panel (Faculty, Non-Teaching/Others, or Externals), then
                  enter their script count, session count, or student count here.
                </div>
              ) : (
                <div className="max-h-80 overflow-y-auto divide-y divide-slate-100">
                  {selectedRows.map((row) => {
                    const calc = selectedRate
                      ? computeDutyLineTotal({
                          quantity: Number(row.qtyStr) || 0,
                          unitRate: row.rateStr.trim() !== '' ? Number(row.rateStr) : selectedRate.default_rate,
                          minAmount: selectedRate.min_amount,
                          maxAmount: selectedRate.max_amount,
                          allowanceAmount:
                            row.tadaStr.trim() !== '' ? Number(row.tadaStr) : selectedRate.ta_da_allowance,
                        })
                      : null

                    return (
                      <div key={row.payee_key} className="p-2.5 space-y-1.5">
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <p className="font-semibold text-slate-900 truncate">
                              {row.full_name}{' '}
                              <span className="rounded bg-slate-100 px-1.5 py-0.2 text-[9px] font-bold text-slate-700">
                                {row.payee_group.replace(/_/g, ' ')}
                              </span>
                            </p>
                            <p className="text-[10px] text-slate-500 truncate">
                              {row.designation || '—'} · {row.department_or_college || '—'}
                            </p>
                          </div>
                          <button
                            type="button"
                            onClick={() =>
                              setSelectedRows((prev) => prev.filter((x) => x.payee_key !== row.payee_key))
                            }
                            className="p-1 text-slate-400 hover:text-red-600"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>

                        <div className="grid grid-cols-4 gap-1.5 items-center">
                          <div>
                            <label className="block text-[10px] text-slate-500">
                              Qty ({selectedRate?.unit_label ?? 'units'})
                            </label>
                            <input
                              type="number"
                              min={0.5}
                              step="0.5"
                              value={row.qtyStr}
                              onChange={(e) =>
                                setSelectedRows((prev) =>
                                  prev.map((x) =>
                                    x.payee_key === row.payee_key ? { ...x, qtyStr: e.target.value } : x
                                  )
                                )
                              }
                              className="w-full rounded border border-indigo-300 px-2 py-1 font-bold"
                            />
                          </div>
                          <div>
                            <label className="block text-[10px] text-slate-500">Rate Override</label>
                            <input
                              type="number"
                              min={0}
                              placeholder={String(selectedRate?.default_rate ?? 0)}
                              value={row.rateStr}
                              onChange={(e) =>
                                setSelectedRows((prev) =>
                                  prev.map((x) =>
                                    x.payee_key === row.payee_key ? { ...x, rateStr: e.target.value } : x
                                  )
                                )
                              }
                              className="w-full rounded border border-slate-200 px-2 py-1"
                            />
                          </div>
                          <div>
                            <label className="block text-[10px] text-slate-500">TA/DA Override</label>
                            <input
                              type="number"
                              min={0}
                              placeholder={String(selectedRate?.ta_da_allowance ?? 0)}
                              value={row.tadaStr}
                              onChange={(e) =>
                                setSelectedRows((prev) =>
                                  prev.map((x) =>
                                    x.payee_key === row.payee_key ? { ...x, tadaStr: e.target.value } : x
                                  )
                                )
                              }
                              className="w-full rounded border border-slate-200 px-2 py-1"
                            />
                          </div>
                          <div className="text-right">
                            <p className="font-mono font-extrabold text-slate-900">
                              ₹{(calc?.lineTotal ?? 0).toFixed(2)}
                            </p>
                            {calc?.minApplied && (
                              <span className="text-[9px] font-bold text-amber-700">Min Floor</span>
                            )}
                            {calc?.maxApplied && (
                              <span className="text-[9px] font-bold text-purple-700">Cap Applied</span>
                            )}
                          </div>
                        </div>
                      </div>
                    )
                  })}
                </div>
              )}
            </div>
          </div>
        </div>

        <div className="px-5 py-3 border-t border-slate-200 bg-slate-50 flex flex-wrap items-center justify-between gap-2">
          <span className="text-[11px] text-slate-500">
            New helpers and external examiners are automatically saved to the institution Payee &amp; Bank Directory.
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="rounded-md border border-slate-300 bg-white px-3 py-1.5 font-medium text-slate-700 hover:bg-slate-100"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={isSubmitting || selectedRows.length === 0 || !selectedRate}
              onClick={handleConfirm}
              className="rounded-md bg-emerald-600 px-4 py-1.5 font-bold text-white hover:bg-emerald-700 disabled:opacity-40"
            >
              {isSubmitting
                ? 'Posting Claims...'
                : `Post ${selectedRows.length} Duty Claim${selectedRows.length === 1 ? '' : 's'} to Cycle Bills`}
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}
