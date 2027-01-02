import { useMemo, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  CheckCircle2,
  Copy,
  Download,
  Eye,
  EyeOff,
  KeyRound,
  Pencil,
  Plus,
  Power,
  RefreshCw,
  Search,
  X,
} from 'lucide-react'
import { supabase } from '@/services/supabase'
import type { StaffProfileRecord } from '@/types/users'
import {
  buildStaffPinCsv,
  formatStaffPortalReadiness,
  generateFourDigitPin,
  sanitizeStaffPinInput,
} from './staffPinHelpers'

interface StaffDirectoryTabProps {
  institutionId: string
  canManage: boolean
}

export function StaffDirectoryTab({ institutionId, canManage }: StaffDirectoryTabProps) {
  const queryClient = useQueryClient()
  const [search, setSearch] = useState('')
  const [deptFilter, setDeptFilter] = useState('ALL')
  const [revealAllPins, setRevealAllPins] = useState(false)
  const [revealedIds, setRevealedIds] = useState<Record<string, boolean>>({})
  const [copiedId, setCopiedId] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)

  const [modalOpen, setModalOpen] = useState(false)
  const [editing, setEditing] = useState<StaffProfileRecord | null>(null)
  const [employeeCode, setEmployeeCode] = useState('')
  const [fullName, setFullName] = useState('')
  const [designation, setDesignation] = useState('Assistant Professor')
  const [email, setEmail] = useState('')
  const [phone, setPhone] = useState('')
  const [deptLabel, setDeptLabel] = useState('')
  const [branchLabel, setBranchLabel] = useState('')
  const [staffPin, setStaffPin] = useState('')
  const [isEvaluator, setIsEvaluator] = useState(false)
  const [formError, setFormError] = useState<string | null>(null)

  const { data: staff = [], isLoading } = useQuery({
    queryKey: ['staff-profiles', institutionId],
    queryFn: async () => {
      const { data, error } = await supabase
        .from('staff_profiles')
        .select('*')
        .eq('institution_id', institutionId)
        .is('deleted_at', null)
        .order('full_name')
      if (error) throw error
      return (data ?? []) as StaffProfileRecord[]
    },
  })

  const invalidateStaffCaches = () => {
    queryClient.invalidateQueries({ queryKey: ['staff-profiles', institutionId] })
    queryClient.invalidateQueries({ queryKey: ['faculty_staff_directory', institutionId] })
    queryClient.invalidateQueries({ queryKey: ['faculty_staff_360_profile', institutionId] })
  }

  const branchOptions = useMemo(() => {
    const set = new Set<string>()
    for (const s of staff) {
      const key = (s.branch_label || s.department_label || '').trim().toUpperCase()
      if (key) set.add(key)
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b))
  }, [staff])

  const missingPinCount = useMemo(
    () => staff.filter((s) => s.is_active && !(s.staff_pin ?? '').trim()).length,
    [staff]
  )

  const openCreate = () => {
    setEditing(null)
    setFormError(null)
    setEmployeeCode('')
    setFullName('')
    setDesignation('Assistant Professor')
    setEmail('')
    setPhone('')
    setDeptLabel('')
    setBranchLabel('')
    setStaffPin(generateFourDigitPin())
    setIsEvaluator(false)
    setModalOpen(true)
  }

  const openEdit = (row: StaffProfileRecord) => {
    setEditing(row)
    setFormError(null)
    setEmployeeCode(row.employee_code)
    setFullName(row.full_name)
    setDesignation(row.designation)
    setEmail(row.email ?? '')
    setPhone(row.phone ?? '')
    setDeptLabel(row.department_label ?? '')
    setBranchLabel(row.branch_label ?? '')
    setStaffPin((row.staff_pin ?? '').trim())
    setIsEvaluator(row.is_evaluator)
    setModalOpen(true)
  }

  const saveMutation = useMutation({
    mutationFn: async () => {
      setFormError(null)
      if (!employeeCode.trim() || !fullName.trim() || !designation.trim()) {
        throw new Error('Employee code, full name, and designation are required.')
      }
      const cleanPin = sanitizeStaffPinInput(staffPin)
      if (cleanPin && cleanPin.length < 4) {
        throw new Error('Portal / Vault PIN must be at least 4 digits (or leave blank).')
      }
      const payload = {
        institution_id: institutionId,
        employee_code: employeeCode.trim().toUpperCase(),
        full_name: fullName.trim(),
        designation: designation.trim(),
        email: email.trim().toLowerCase() || null,
        phone: phone.trim() || null,
        department_label: deptLabel.trim().toUpperCase() || null,
        branch_label: branchLabel.trim().toUpperCase() || null,
        staff_pin: cleanPin || null,
        is_evaluator: isEvaluator,
      }
      if (editing) {
        const { error } = await supabase.from('staff_profiles').update(payload).eq('id', editing.id)
        if (error) throw error
      } else {
        const { error } = await supabase.from('staff_profiles').insert(payload)
        if (error) throw error
      }
    },
    onSuccess: () => {
      invalidateStaffCaches()
      setModalOpen(false)
      setNotice('Staff profile saved.')
    },
    onError: (err) => setFormError(err instanceof Error ? err.message : 'Failed to save staff profile'),
  })

  const regeneratePinMutation = useMutation({
    mutationFn: async (row: StaffProfileRecord) => {
      const nextPin = generateFourDigitPin()
      const { error } = await supabase
        .from('staff_profiles')
        .update({ staff_pin: nextPin })
        .eq('id', row.id)
        .eq('institution_id', institutionId)
      if (error) throw error
      return { row, nextPin }
    },
    onSuccess: ({ row, nextPin }) => {
      invalidateStaffCaches()
      setRevealedIds((prev) => ({ ...prev, [row.id]: true }))
      setNotice(`Issued new 4-digit PIN (${nextPin}) for ${row.employee_code} — ${row.full_name}.`)
    },
  })

  const generateMissingPinsMutation = useMutation({
    mutationFn: async () => {
      const { data, error } = await supabase.rpc('generate_missing_staff_pins', {
        p_institution_id: institutionId,
      })
      if (error) throw error
      return Number(data ?? 0)
    },
    onSuccess: (count) => {
      invalidateStaffCaches()
      setNotice(
        count > 0
          ? `Generated 4-digit Portal / Vault PINs for ${count} staff profile(s).`
          : 'All active staff profiles already have a 4-digit PIN.'
      )
    },
  })

  const toggleActiveMutation = useMutation({
    mutationFn: async (row: StaffProfileRecord) => {
      const { error } = await supabase
        .from('staff_profiles')
        .update({ is_active: !row.is_active })
        .eq('id', row.id)
      if (error) throw error
    },
    onSuccess: () => invalidateStaffCaches(),
  })

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase()
    return staff.filter((s) => {
      if (deptFilter !== 'ALL') {
        const key = (s.branch_label || s.department_label || '').trim().toUpperCase()
        if (key !== deptFilter) return false
      }
      if (!q) return true
      return (
        s.full_name.toLowerCase().includes(q) ||
        s.employee_code.toLowerCase().includes(q) ||
        s.designation.toLowerCase().includes(q) ||
        (s.department_label ?? '').toLowerCase().includes(q) ||
        (s.branch_label ?? '').toLowerCase().includes(q) ||
        (s.email ?? '').toLowerCase().includes(q)
      )
    })
  }, [staff, deptFilter, search])

  const handleCopyPin = (row: StaffProfileRecord) => {
    const pin = (row.staff_pin ?? '').trim()
    if (!pin) return
    navigator.clipboard?.writeText(`${row.employee_code} / PIN: ${pin}`)
    setCopiedId(row.id)
    window.setTimeout(() => setCopiedId((cur) => (cur === row.id ? null : cur)), 1500)
  }

  const handleExportPinsCsv = () => {
    if (filtered.length === 0) return
    const csv = buildStaffPinCsv(filtered)
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `Staff_Portal_PINs_${deptFilter === 'ALL' ? 'ALL' : deptFilter}.csv`
    a.click()
    URL.revokeObjectURL(url)
  }

  return (
    <div className="space-y-4">
      {notice && (
        <div className="flex items-center justify-between gap-2 rounded-lg bg-emerald-50 border border-emerald-200 px-3.5 py-2 text-xs text-emerald-800">
          <span className="inline-flex items-center gap-1.5">
            <CheckCircle2 className="h-4 w-4 text-emerald-600 shrink-0" />
            {notice}
          </span>
          <button type="button" onClick={() => setNotice(null)} className="text-emerald-700 hover:text-emerald-950">
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      <div className="bg-white rounded-lg border border-slate-200 shadow-xs">
        <div className="p-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2 flex-1 min-w-[260px]">
            <div className="relative flex-1 min-w-[200px] max-w-sm">
              <Search className="h-4 w-4 text-slate-400 absolute left-3 top-2.5" />
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search staff by ID, name, designation, or dept..."
                className="w-full pl-9 pr-3 py-2 text-sm border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-indigo-500"
              />
            </div>
            <select
              aria-label="Filter by Department or Branch"
              value={deptFilter}
              onChange={(e) => setDeptFilter(e.target.value)}
              className="rounded-md border border-slate-300 bg-white px-2.5 py-2 text-xs font-medium text-slate-700"
            >
              <option value="ALL">All Branches ({staff.length})</option>
              {branchOptions.map((b) => (
                <option key={b} value={b}>
                  {b}
                </option>
              ))}
            </select>
          </div>

          {canManage && (
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => setRevealAllPins((v) => !v)}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-md border border-slate-300 bg-white hover:bg-slate-50 text-xs font-medium text-slate-700"
              >
                {revealAllPins ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                {revealAllPins ? 'Hide All PINs' : 'Show All PINs'}
              </button>
              {missingPinCount > 0 && (
                <button
                  type="button"
                  disabled={generateMissingPinsMutation.isPending}
                  onClick={() => generateMissingPinsMutation.mutate()}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-md border border-amber-300 bg-amber-50 hover:bg-amber-100 text-xs font-semibold text-amber-900 disabled:opacity-50"
                >
                  <KeyRound className="h-3.5 w-3.5" />
                  Issue Missing PINs ({missingPinCount})
                </button>
              )}
              <button
                type="button"
                disabled={filtered.length === 0}
                onClick={handleExportPinsCsv}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-md border border-slate-300 bg-white hover:bg-slate-50 text-xs font-medium text-slate-700 disabled:opacity-40"
                title="Download Faculty ID & 4-Digit PIN sheet for distribution"
              >
                <Download className="h-3.5 w-3.5" />
                Export PIN CSV
              </button>
              <button
                type="button"
                onClick={openCreate}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-md bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold"
              >
                <Plus className="h-4 w-4" />
                Add Staff Profile
              </button>
            </div>
          )}
        </div>

        {isLoading ? (
          <div className="p-6 text-sm text-slate-500">Loading staff directory...</div>
        ) : filtered.length === 0 ? (
          <div className="p-8 text-center text-sm text-slate-500">
            No staff profiles match the current filter.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm text-left">
              <thead className="bg-slate-50 text-xs uppercase text-slate-500 border-b border-slate-200">
                <tr>
                  <th className="px-4 py-3">Staff Code</th>
                  <th className="px-4 py-3">Name &amp; Contact</th>
                  <th className="px-4 py-3">Designation</th>
                  <th className="px-4 py-3">Dept / Branch</th>
                  {canManage && <th className="px-4 py-3">Portal &amp; 4-Digit PIN</th>}
                  <th className="px-4 py-3">Evaluator</th>
                  <th className="px-4 py-3">Status</th>
                  {canManage && <th className="px-4 py-3 text-right">Actions</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filtered.map((s) => {
                  const pinVal = (s.staff_pin ?? '').trim()
                  const isVisible = revealAllPins || Boolean(revealedIds[s.id])
                  const readiness = formatStaffPortalReadiness(Boolean(s.user_id), Boolean(pinVal))
                  return (
                    <tr key={s.id} className="hover:bg-slate-50">
                      <td className="px-4 py-3 font-mono text-xs font-semibold text-slate-700">{s.employee_code}</td>
                      <td className="px-4 py-3">
                        <p className="font-medium text-slate-900">{s.full_name}</p>
                        <p className="text-xs text-slate-500">
                          {s.email ?? 'No email'}
                          {s.phone ? ` · ${s.phone}` : ''}
                        </p>
                      </td>
                      <td className="px-4 py-3 text-xs text-slate-700">{s.designation}</td>
                      <td className="px-4 py-3 text-xs text-slate-600">
                        {[s.department_label, s.branch_label].filter(Boolean).join(' / ') || '—'}
                      </td>
                      {canManage && (
                        <td className="px-4 py-3 text-xs">
                          <div className="flex items-center gap-1.5">
                            {pinVal ? (
                              <>
                                <span className="font-mono font-bold text-indigo-950 bg-indigo-50 border border-indigo-200 rounded px-2 py-0.5 tracking-widest">
                                  {isVisible ? pinVal : '••••'}
                                </span>
                                <button
                                  type="button"
                                  onClick={() =>
                                    setRevealedIds((prev) => ({ ...prev, [s.id]: !prev[s.id] }))
                                  }
                                  className="p-1 rounded text-slate-500 hover:bg-slate-200 hover:text-slate-900"
                                  title={isVisible ? 'Hide PIN' : 'Reveal PIN'}
                                >
                                  {isVisible ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleCopyPin(s)}
                                  className="p-1 rounded text-slate-500 hover:bg-slate-200 hover:text-slate-900"
                                  title="Copy Employee ID & PIN"
                                >
                                  <Copy className="h-3.5 w-3.5" />
                                </button>
                                {copiedId === s.id && (
                                  <span className="text-[10px] font-semibold text-emerald-700">Copied</span>
                                )}
                              </>
                            ) : (
                              <span className="text-[11px] font-medium text-rose-700">No PIN</span>
                            )}
                            <button
                              type="button"
                              disabled={regeneratePinMutation.isPending}
                              onClick={() => {
                                if (
                                  !pinVal ||
                                  window.confirm(`Generate a new 4-digit PIN for ${s.employee_code} (${s.full_name})?`)
                                ) {
                                  regeneratePinMutation.mutate(s)
                                }
                              }}
                              className="p-1 rounded text-slate-500 hover:bg-amber-100 hover:text-amber-900"
                              title={pinVal ? 'Regenerate 4-digit PIN' : 'Generate 4-digit PIN'}
                            >
                              <RefreshCw className="h-3.5 w-3.5" />
                            </button>
                          </div>
                          <p
                            className={`text-[10px] font-semibold mt-1 ${
                              readiness.tone === 'emerald'
                                ? 'text-emerald-700'
                                : readiness.tone === 'amber'
                                  ? 'text-amber-700'
                                  : 'text-rose-700'
                            }`}
                          >
                            Portal: {readiness.label}
                          </p>
                        </td>
                      )}
                      <td className="px-4 py-3 text-xs">
                        {s.is_evaluator ? (
                          <span className="px-2 py-0.5 rounded bg-indigo-50 text-indigo-700 font-medium">Yes</span>
                        ) : (
                          <span className="text-slate-400">No</span>
                        )}
                      </td>
                      <td className="px-4 py-3">
                        <span
                          className={`inline-flex px-2 py-0.5 rounded-full text-xs font-medium ${
                            s.is_active ? 'bg-emerald-50 text-emerald-700' : 'bg-slate-100 text-slate-600'
                          }`}
                        >
                          {s.is_active ? 'Active' : 'Inactive'}
                        </span>
                      </td>
                      {canManage && (
                        <td className="px-4 py-3 text-right space-x-1 whitespace-nowrap">
                          <button
                            type="button"
                            onClick={() => openEdit(s)}
                            className="p-1.5 rounded text-slate-600 hover:bg-slate-100"
                            title="Edit Staff Profile"
                          >
                            <Pencil className="h-4 w-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => toggleActiveMutation.mutate(s)}
                            className="p-1.5 rounded text-slate-600 hover:bg-slate-100"
                            title={s.is_active ? 'Deactivate' : 'Activate'}
                          >
                            <Power className="h-4 w-4" />
                          </button>
                        </td>
                      )}
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {modalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-xl border border-slate-200 shadow-lg w-full max-w-lg">
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
              <h2 className="text-base font-semibold text-slate-900">
                {editing ? 'Edit Staff Profile' : 'Add Staff Profile'}
              </h2>
              <button type="button" onClick={() => setModalOpen(false)} className="text-slate-400 hover:text-slate-600">
                <X className="h-5 w-5" />
              </button>
            </div>
            <div className="p-5 space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Staff / Faculty Code *</label>
                  <input
                    value={employeeCode}
                    onChange={(e) => setEmployeeCode(e.target.value)}
                    placeholder="e.g., CS2601"
                    className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm uppercase font-mono"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Designation *</label>
                  <input
                    value={designation}
                    onChange={(e) => setDesignation(e.target.value)}
                    placeholder="e.g., Assistant Professor"
                    className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Full Name *</label>
                <input
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Email</label>
                  <input
                    type="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="faculty@institution.edu"
                    className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Phone</label>
                  <input
                    type="tel"
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    placeholder="10-digit mobile"
                    className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
                  />
                </div>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Department Label</label>
                  <input
                    value={deptLabel}
                    onChange={(e) => setDeptLabel(e.target.value)}
                    placeholder="e.g., CSE"
                    className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm uppercase"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Branch Code</label>
                  <input
                    value={branchLabel}
                    onChange={(e) => setBranchLabel(e.target.value)}
                    placeholder="e.g., CS"
                    className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm uppercase"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">4-Digit Portal PIN</label>
                  <div className="flex gap-1">
                    <input
                      value={staffPin}
                      onChange={(e) => setStaffPin(sanitizeStaffPinInput(e.target.value))}
                      placeholder="4 digits"
                      inputMode="numeric"
                      maxLength={6}
                      className="w-full rounded-md border border-slate-300 px-2.5 py-2 text-sm font-mono tracking-widest"
                    />
                    <button
                      type="button"
                      onClick={() => setStaffPin(generateFourDigitPin())}
                      className="px-2 rounded-md border border-slate-300 bg-slate-50 hover:bg-slate-100 text-slate-700"
                      title="Generate random 4-digit PIN"
                    >
                      <RefreshCw className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              </div>
              <label className="inline-flex items-center gap-2 text-xs text-slate-700">
                <input
                  type="checkbox"
                  checked={isEvaluator}
                  onChange={(e) => setIsEvaluator(e.target.checked)}
                  className="rounded border-slate-300"
                />
                Eligible as Valuation / Exam Evaluator
              </label>

              {formError && <div className="p-3 rounded bg-red-50 text-xs text-red-700">{formError}</div>}

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="px-4 py-2 rounded-md border border-slate-300 text-sm text-slate-700 hover:bg-slate-50"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={() => saveMutation.mutate()}
                  disabled={saveMutation.isPending}
                  className="px-4 py-2 rounded-md bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-medium disabled:opacity-50"
                >
                  {saveMutation.isPending ? 'Saving...' : 'Save Staff Profile'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
