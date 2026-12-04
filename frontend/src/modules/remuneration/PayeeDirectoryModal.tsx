import { useMemo, useState } from 'react'
import { Plus, Save, Search, Trash2, Users, X } from 'lucide-react'
import { cn } from '@/utils/cn'
import type { PayeeDirectoryGroup, RemunerationPayeeRow } from './types'
import { buildPayeeKey } from './helpers'

export interface UpsertPayeePayload {
  id?: string
  payee_group: PayeeDirectoryGroup
  staff_profile_id?: string | null
  payee_key: string
  payee_code?: string | null
  full_name: string
  designation?: string | null
  department_or_college?: string | null
  phone?: string | null
  email?: string | null
  bank_name?: string | null
  bank_account_no?: string | null
  bank_ifsc?: string | null
  pan_number?: string | null
  remarks?: string | null
}

interface Props {
  payees: RemunerationPayeeRow[]
  canEdit: boolean
  isSaving: boolean
  onSavePayee: (payload: UpsertPayeePayload) => void
  onDeletePayee: (id: string) => void
  onClose: () => void
}

export function PayeeDirectoryModal({ payees, canEdit, isSaving, onSavePayee, onDeletePayee, onClose }: Props) {
  const [groupFilter, setGroupFilter] = useState<'ALL' | PayeeDirectoryGroup>('ALL')
  const [searchQuery, setSearchQuery] = useState('')
  const [editingId, setEditingId] = useState<string | null>(null)
  const [showForm, setShowForm] = useState(false)

  const [group, setGroup] = useState<PayeeDirectoryGroup>('EXTERNAL')
  const [fullName, setFullName] = useState('')
  const [designation, setDesignation] = useState('')
  const [orgLabel, setOrgLabel] = useState('')
  const [phone, setPhone] = useState('')
  const [email, setEmail] = useState('')
  const [bankName, setBankName] = useState('')
  const [bankAcc, setBankAcc] = useState('')
  const [bankIfsc, setBankIfsc] = useState('')
  const [panNo, setPanNo] = useState('')
  const [remarks, setRemarks] = useState('')

  const openNew = () => {
    setEditingId(null)
    setGroup('EXTERNAL')
    setFullName('')
    setDesignation('')
    setOrgLabel('')
    setPhone('')
    setEmail('')
    setBankName('')
    setBankAcc('')
    setBankIfsc('')
    setPanNo('')
    setRemarks('')
    setShowForm(true)
  }

  const openEdit = (p: RemunerationPayeeRow) => {
    setEditingId(p.id)
    setGroup(p.payee_group)
    setFullName(p.full_name)
    setDesignation(p.designation ?? '')
    setOrgLabel(p.department_or_college ?? '')
    setPhone(p.phone ?? '')
    setEmail(p.email ?? '')
    setBankName(p.bank_name ?? '')
    setBankAcc(p.bank_account_no ?? '')
    setBankIfsc(p.bank_ifsc ?? '')
    setPanNo(p.pan_number ?? '')
    setRemarks(p.remarks ?? '')
    setShowForm(true)
  }

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault()
    if (!fullName.trim()) return
    const existing = editingId ? payees.find((p) => p.id === editingId) : null
    const payeeKey =
      existing?.payee_key ??
      buildPayeeKey({
        payeeGroup: group,
        staffProfileId: existing?.staff_profile_id ?? null,
        fullName,
        phone,
      })
    onSavePayee({
      id: editingId ?? undefined,
      payee_group: group,
      staff_profile_id: existing?.staff_profile_id ?? null,
      payee_key: payeeKey,
      payee_code: existing?.payee_code ?? null,
      full_name: fullName.trim(),
      designation: designation.trim() || null,
      department_or_college: orgLabel.trim() || null,
      phone: phone.trim() || null,
      email: email.trim() || null,
      bank_name: bankName.trim() || null,
      bank_account_no: bankAcc.trim() || null,
      bank_ifsc: bankIfsc.trim().toUpperCase() || null,
      pan_number: panNo.trim().toUpperCase() || null,
      remarks: remarks.trim() || null,
    })
    setShowForm(false)
    setEditingId(null)
  }

  const filtered = useMemo(() => {
    const q = searchQuery.trim().toLowerCase()
    return payees.filter((p) => {
      if (groupFilter !== 'ALL' && p.payee_group !== groupFilter) return false
      if (!q) return true
      return `${p.full_name} ${p.payee_code ?? ''} ${p.designation ?? ''} ${p.department_or_college ?? ''} ${p.phone ?? ''} ${p.bank_ifsc ?? ''}`
        .toLowerCase()
        .includes(q)
    })
  }, [payees, groupFilter, searchQuery])

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-3 sm:p-4">
      <div className="w-full max-w-5xl max-h-[90vh] flex flex-col rounded-xl bg-white shadow-2xl border border-slate-200 text-xs overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-200 bg-slate-50 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-base font-bold text-slate-900 flex items-center gap-1.5">
              <Users className="h-4 w-4 text-indigo-600" />
              Payee &amp; NEFT Bank Directory ({payees.length})
            </h3>
            <p className="text-xs text-slate-500">
              Reusable directory for External Examiners, Valuators, Non-Teaching Helpers, and saved Faculty bank details
              — auto-filled on every future exam cycle bill.
            </p>
          </div>
          <div className="flex items-center gap-2">
            {canEdit && (
              <button
                type="button"
                onClick={openNew}
                className="inline-flex items-center gap-1 rounded-md bg-indigo-600 px-3 py-1.5 font-semibold text-white hover:bg-indigo-700"
              >
                <Plus className="h-3.5 w-3.5" /> Add Payee
              </button>
            )}
            <button type="button" onClick={onClose} className="p-1 text-slate-400 hover:text-slate-700">
              <X className="h-5 w-5" />
            </button>
          </div>
        </div>

        <div className="p-4 space-y-3 overflow-y-auto flex-1">
          {showForm && canEdit && (
            <form
              onSubmit={handleSave}
              className="rounded-lg border border-indigo-200 bg-indigo-50/50 p-3.5 space-y-2.5"
            >
              <p className="font-bold text-indigo-950">{editingId ? 'Edit Payee & Bank Details' : 'Add New Payee'}</p>
              <div className="grid grid-cols-1 sm:grid-cols-4 gap-2">
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Payee Group</label>
                  <select
                    value={group}
                    onChange={(e) => setGroup(e.target.value as PayeeDirectoryGroup)}
                    className="w-full rounded border border-slate-300 bg-white px-2 py-1.5"
                  >
                    <option value="EXTERNAL">External Examiner / Setter</option>
                    <option value="INTERNAL_NON_TEACHING">Internal Non-Teaching</option>
                    <option value="INTERNAL_OTHER">Internal Helper / Peon / Other</option>
                    <option value="INTERNAL_FACULTY">Internal Faculty</option>
                  </select>
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Full Name *</label>
                  <input
                    required
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                    className="w-full rounded border border-slate-300 bg-white px-2.5 py-1.5"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Designation / Role</label>
                  <input
                    value={designation}
                    onChange={(e) => setDesignation(e.target.value)}
                    className="w-full rounded border border-slate-300 bg-white px-2.5 py-1.5"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">College / Department</label>
                  <input
                    value={orgLabel}
                    onChange={(e) => setOrgLabel(e.target.value)}
                    className="w-full rounded border border-slate-300 bg-white px-2.5 py-1.5"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Mobile</label>
                  <input
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    className="w-full rounded border border-slate-300 bg-white px-2.5 py-1.5"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Email</label>
                  <input
                    type="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    className="w-full rounded border border-slate-300 bg-white px-2.5 py-1.5"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Bank Name</label>
                  <input
                    value={bankName}
                    onChange={(e) => setBankName(e.target.value)}
                    placeholder="SBI / Canara / HDFC"
                    className="w-full rounded border border-slate-300 bg-white px-2.5 py-1.5"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Account No</label>
                  <input
                    value={bankAcc}
                    onChange={(e) => setBankAcc(e.target.value)}
                    className="w-full rounded border border-slate-300 bg-white px-2.5 py-1.5 font-mono"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">IFSC Code</label>
                  <input
                    value={bankIfsc}
                    onChange={(e) => setBankIfsc(e.target.value.toUpperCase())}
                    className="w-full rounded border border-slate-300 bg-white px-2.5 py-1.5 font-mono uppercase"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">PAN Number</label>
                  <input
                    value={panNo}
                    onChange={(e) => setPanNo(e.target.value.toUpperCase())}
                    className="w-full rounded border border-slate-300 bg-white px-2.5 py-1.5 font-mono uppercase"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="block font-semibold text-slate-700 mb-1">Remarks</label>
                  <input
                    value={remarks}
                    onChange={(e) => setRemarks(e.target.value)}
                    className="w-full rounded border border-slate-300 bg-white px-2.5 py-1.5"
                  />
                </div>
              </div>
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setShowForm(false)}
                  className="rounded border border-slate-300 bg-white px-3 py-1.5 font-medium text-slate-700"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isSaving}
                  className="inline-flex items-center gap-1 rounded bg-indigo-600 px-3.5 py-1.5 font-bold text-white hover:bg-indigo-700 disabled:opacity-40"
                >
                  <Save className="h-3.5 w-3.5" /> Save Payee
                </button>
              </div>
            </form>
          )}

          <div className="flex flex-wrap items-center gap-2">
            <div className="relative flex-1 min-w-[200px]">
              <Search className="h-3.5 w-3.5 text-slate-400 absolute left-2.5 top-2" />
              <input
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search payee name, college, mobile, IFSC..."
                className="w-full rounded-md border border-slate-300 pl-8 pr-3 py-1.5"
              />
            </div>
            {(
              [
                { id: 'ALL', label: 'All' },
                { id: 'EXTERNAL', label: 'Externals' },
                { id: 'INTERNAL_NON_TEACHING', label: 'Non-Teaching' },
                { id: 'INTERNAL_OTHER', label: 'Helpers / Others' },
                { id: 'INTERNAL_FACULTY', label: 'Faculty' },
              ] as const
            ).map((g) => (
              <button
                key={g.id}
                type="button"
                onClick={() => setGroupFilter(g.id)}
                className={cn(
                  'rounded-full px-3 py-1 font-semibold border transition',
                  groupFilter === g.id
                    ? 'bg-indigo-600 text-white border-indigo-600'
                    : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
                )}
              >
                {g.label}
              </button>
            ))}
          </div>

          <div className="overflow-x-auto rounded-lg border border-slate-200">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                <tr>
                  <th className="px-3 py-2">Name &amp; Group</th>
                  <th className="px-3 py-2">Dept / College</th>
                  <th className="px-3 py-2">Contact</th>
                  <th className="px-3 py-2">Bank / Account / IFSC / PAN</th>
                  {canEdit && <th className="px-3 py-2 text-right">Actions</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filtered.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="px-4 py-8 text-center text-slate-500">
                      No saved payees match this filter yet.
                    </td>
                  </tr>
                ) : (
                  filtered.map((p) => (
                    <tr key={p.id} className="hover:bg-slate-50">
                      <td className="px-3 py-2">
                        <p className="font-semibold text-slate-900">
                          {p.full_name} {p.payee_code ? `(${p.payee_code})` : ''}
                        </p>
                        <span className="rounded bg-slate-100 px-1.5 py-0.2 text-[10px] font-bold text-slate-700">
                          {p.payee_group.replace(/_/g, ' ')}
                        </span>
                      </td>
                      <td className="px-3 py-2 text-slate-600">
                        <p>{p.department_or_college || '—'}</p>
                        <p className="text-[10px] text-slate-400">{p.designation || ''}</p>
                      </td>
                      <td className="px-3 py-2 text-slate-600">
                        <p>{p.phone || '—'}</p>
                        <p className="text-[10px] text-slate-400">{p.email || ''}</p>
                      </td>
                      <td className="px-3 py-2 font-mono text-[11px] text-slate-700">
                        {p.bank_account_no ? (
                          <>
                            <p>
                              {p.bank_name || 'Bank'} · {p.bank_account_no}
                            </p>
                            <p className="text-[10px] text-slate-500">
                              {p.bank_ifsc || '—'} {p.pan_number ? `· PAN: ${p.pan_number}` : ''}
                            </p>
                          </>
                        ) : (
                          <span className="text-slate-400 font-sans">Not set</span>
                        )}
                      </td>
                      {canEdit && (
                        <td className="px-3 py-2 text-right space-x-1.5 whitespace-nowrap">
                          <button
                            type="button"
                            onClick={() => openEdit(p)}
                            className="rounded border border-slate-300 bg-white px-2 py-1 font-semibold text-slate-700 hover:bg-slate-100"
                          >
                            Edit
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              if (window.confirm(`Remove "${p.full_name}" from Payee Directory?`)) {
                                onDeletePayee(p.id)
                              }
                            }}
                            className="p-1 rounded border border-red-200 bg-red-50 text-red-700 hover:bg-red-100 inline-flex align-middle"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </td>
                      )}
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </div>
  )
}
