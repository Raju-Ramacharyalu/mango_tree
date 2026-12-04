import { useEffect, useMemo, useState } from 'react'
import { Plus, Power, Save, Trash2, X } from 'lucide-react'
import { cn } from '@/utils/cn'
import type {
  AllowanceBasis,
  RemunerationCategory,
  RemunerationCycleType,
  RemunerationMappingMode,
  RemunerationPayeeAudience,
  RemunerationProgramLevel,
  RemunerationRateRow,
} from './types'
import { buildCustomRateCode } from './helpers'

export interface RateDraftUpdate {
  id: string
  label: string
  unit_label: string
  program_level: RemunerationProgramLevel
  cycle_type: RemunerationCycleType
  payee_audience: RemunerationPayeeAudience
  default_rate: number
  min_amount: number
  max_amount: number | null
  ta_da_allowance: number
  allowance_basis: AllowanceBasis
}

export interface CreateRatePayload {
  duty_category: RemunerationCategory
  rate_code: string
  label: string
  unit_label: string
  program_level: RemunerationProgramLevel
  cycle_type: RemunerationCycleType
  payee_audience: RemunerationPayeeAudience
  default_rate: number
  min_amount: number
  max_amount: number | null
  ta_da_allowance: number
  allowance_basis: AllowanceBasis
}

interface DraftRow {
  label: string
  unit_label: string
  program_level: RemunerationProgramLevel
  cycle_type: RemunerationCycleType
  payee_audience: RemunerationPayeeAudience
  rate: string
  minAmt: string
  maxAmt: string
  tada: string
  basis: AllowanceBasis
}

interface Props {
  rates: RemunerationRateRow[]
  canEdit: boolean
  isSaving: boolean
  onSaveBulk: (updates: RateDraftUpdate[]) => void
  onCreateRate: (payload: CreateRatePayload) => void
  onToggleActive: (id: string, isActive: boolean) => void
  onDeleteRate: (id: string) => void
  onClose: () => void
}

const CATEGORIES: ReadonlyArray<{ id: 'ALL' | RemunerationCategory; label: string }> = [
  { id: 'ALL', label: 'All' },
  { id: 'INVIGILATION', label: 'Invigilation' },
  { id: 'EVALUATION', label: 'Evaluation' },
  { id: 'LAB_EXAM', label: 'Lab Practical' },
  { id: 'QP_SETTING', label: 'QP Setting & BOE' },
  { id: 'OTHER', label: 'Project / Misc' },
]

const MAPPING_BADGES: Record<RemunerationMappingMode, { label: string; cls: string }> = {
  AUTO_INVIGILATION: { label: 'Auto: Invigilation', cls: 'bg-sky-50 text-sky-800 border border-sky-200' },
  AUTO_EVALUATION: { label: 'Auto: Valuation', cls: 'bg-blue-50 text-blue-800 border border-blue-200' },
  AUTO_LAB: { label: 'Auto: Lab Batch', cls: 'bg-emerald-50 text-emerald-800 border border-emerald-200' },
  AUTO_BOE_QP: { label: 'Auto: BOE QP', cls: 'bg-purple-50 text-purple-800 border border-purple-200' },
  MANUAL_ASSIGN: { label: 'Manual Assign', cls: 'bg-amber-50 text-amber-800 border border-amber-200' },
}

function toDraft(r: RemunerationRateRow): DraftRow {
  return {
    label: r.label,
    unit_label: r.unit_label,
    program_level: r.program_level ?? 'ALL',
    cycle_type: r.cycle_type ?? 'ALL',
    payee_audience: r.payee_audience ?? 'ANY',
    rate: String(r.default_rate ?? 0),
    minAmt: String(r.min_amount ?? 0),
    maxAmt: r.max_amount != null ? String(r.max_amount) : '',
    tada: String(r.ta_da_allowance ?? 0),
    basis: r.allowance_basis ?? 'PER_LINE',
  }
}

export function RateCardModal({
  rates,
  canEdit,
  isSaving,
  onSaveBulk,
  onCreateRate,
  onToggleActive,
  onDeleteRate,
  onClose,
}: Props) {
  const [catFilter, setCatFilter] = useState<'ALL' | RemunerationCategory>('ALL')
  const [showAddForm, setShowAddForm] = useState(false)
  const [drafts, setDrafts] = useState<Record<string, DraftRow>>(() => {
    const map: Record<string, DraftRow> = {}
    for (const r of rates) map[r.id] = toDraft(r)
    return map
  })

  useEffect(() => {
    setDrafts((prev) => {
      const next = { ...prev }
      for (const r of rates) {
        if (!next[r.id]) next[r.id] = toDraft(r)
      }
      return next
    })
  }, [rates])

  const [newCat, setNewCat] = useState<RemunerationCategory>('OTHER')
  const [newLabel, setNewLabel] = useState('')
  const [newUnit, setNewUnit] = useState('per session')
  const [newLevel, setNewLevel] = useState<RemunerationProgramLevel>('ALL')
  const [newCycle, setNewCycle] = useState<RemunerationCycleType>('ALL')
  const [newAudience, setNewAudience] = useState<RemunerationPayeeAudience>('ANY')
  const [newRate, setNewRate] = useState('500')
  const [newMin, setNewMin] = useState('0')
  const [newMax, setNewMax] = useState('')
  const [newTada, setNewTada] = useState('0')
  const [newBasis, setNewBasis] = useState<AllowanceBasis>('PER_DAY')

  const isRowDirty = (r: RemunerationRateRow): boolean => {
    const d = drafts[r.id]
    if (!d) return false
    const origMax = r.max_amount != null ? String(r.max_amount) : ''
    return (
      d.label.trim() !== r.label ||
      d.unit_label.trim() !== r.unit_label ||
      d.program_level !== (r.program_level ?? 'ALL') ||
      d.cycle_type !== (r.cycle_type ?? 'ALL') ||
      d.payee_audience !== (r.payee_audience ?? 'ANY') ||
      Number(d.rate || 0) !== Number(r.default_rate || 0) ||
      Number(d.minAmt || 0) !== Number(r.min_amount || 0) ||
      d.maxAmt.trim() !== origMax ||
      Number(d.tada || 0) !== Number(r.ta_da_allowance || 0) ||
      d.basis !== (r.allowance_basis ?? 'PER_LINE')
    )
  }

  const dirtyUpdates = useMemo<RateDraftUpdate[]>(() => {
    const list: RateDraftUpdate[] = []
    for (const r of rates) {
      if (!isRowDirty(r)) continue
      const d = drafts[r.id]
      if (!d) continue
      list.push({
        id: r.id,
        label: d.label.trim() || r.label,
        unit_label: d.unit_label.trim() || r.unit_label,
        program_level: d.program_level,
        cycle_type: d.cycle_type,
        payee_audience: d.payee_audience,
        default_rate: Math.max(0, Number(d.rate) || 0),
        min_amount: Math.max(0, Number(d.minAmt) || 0),
        max_amount: d.maxAmt.trim() !== '' ? Math.max(0, Number(d.maxAmt) || 0) : null,
        ta_da_allowance: Math.max(0, Number(d.tada) || 0),
        allowance_basis: d.basis,
      })
    }
    return list
  }, [rates, drafts])

  const visibleRates = useMemo(
    () => rates.filter((r) => catFilter === 'ALL' || r.duty_category === catFilter),
    [rates, catFilter]
  )

  const handleAddSubmit = (e: React.FormEvent) => {
    e.preventDefault()
    if (!newLabel.trim()) return
    const baseCode = buildCustomRateCode(newCat, newLabel)
    const uniqueSuffix = rates.some((r) => r.rate_code === baseCode) ? `_${Date.now().toString().slice(-3)}` : ''
    onCreateRate({
      duty_category: newCat,
      rate_code: `${baseCode}${uniqueSuffix}`,
      label: newLabel.trim(),
      unit_label: newUnit.trim() || 'per unit',
      program_level: newLevel,
      cycle_type: newCycle,
      payee_audience: newAudience,
      default_rate: Math.max(0, Number(newRate) || 0),
      min_amount: Math.max(0, Number(newMin) || 0),
      max_amount: newMax.trim() !== '' ? Math.max(0, Number(newMax) || 0) : null,
      ta_da_allowance: Math.max(0, Number(newTada) || 0),
      allowance_basis: newBasis,
    })
    setNewLabel('')
    setNewRate('500')
    setNewMin('0')
    setNewMax('')
    setNewTada('0')
    setShowAddForm(false)
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-3 sm:p-4">
      <div className="w-full max-w-6xl max-h-[92vh] flex flex-col rounded-xl bg-white shadow-2xl border border-slate-200 text-xs overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2 bg-slate-50">
          <div>
            <h3 className="text-base font-bold text-slate-900">
              Flexible Examination Remuneration Rate Card ({rates.length})
            </h3>
            <p className="text-xs text-slate-500">
              Rename any head freely, target Internal Faculty / Non-Teaching / Externals, set min floors &amp; once/day
              TA/DA, and assign custom heads via Assign Duty / Claim.
            </p>
          </div>
          <div className="flex items-center gap-2">
            {canEdit && (
              <button
                type="button"
                onClick={() => setShowAddForm((v) => !v)}
                className="inline-flex items-center gap-1 rounded-md border border-indigo-300 bg-indigo-50 px-3 py-1.5 font-semibold text-indigo-800 hover:bg-indigo-100"
              >
                <Plus className="h-3.5 w-3.5" /> Add Custom Rate Head
              </button>
            )}
            {canEdit && dirtyUpdates.length > 0 && (
              <button
                type="button"
                disabled={isSaving}
                onClick={() => onSaveBulk(dirtyUpdates)}
                className="inline-flex items-center gap-1.5 rounded-md bg-emerald-600 px-3.5 py-1.5 font-bold text-white hover:bg-emerald-700 disabled:opacity-50"
              >
                <Save className="h-3.5 w-3.5" /> Save All Modified ({dirtyUpdates.length})
              </button>
            )}
            <button type="button" onClick={onClose} className="p-1 text-slate-400 hover:text-slate-700">
              <X className="h-5 w-5" />
            </button>
          </div>
        </div>

        <div className="p-4 space-y-3 overflow-y-auto flex-1">
          {showAddForm && canEdit && (
            <form
              onSubmit={handleAddSubmit}
              className="rounded-lg border border-indigo-200 bg-indigo-50/50 p-3.5 space-y-2.5"
            >
              <p className="font-bold text-indigo-950">Create New Custom Remuneration Head (Manual Assign)</p>
              <div className="grid grid-cols-2 sm:grid-cols-6 gap-2">
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Category</label>
                  <select
                    value={newCat}
                    onChange={(e) => setNewCat(e.target.value as RemunerationCategory)}
                    className="w-full rounded border border-slate-300 bg-white px-2 py-1.5"
                  >
                    <option value="INVIGILATION">Invigilation</option>
                    <option value="EVALUATION">Evaluation</option>
                    <option value="LAB_EXAM">Lab Practical</option>
                    <option value="QP_SETTING">QP Setting / BOE</option>
                    <option value="OTHER">Project / Misc</option>
                  </select>
                </div>
                <div className="col-span-2">
                  <label className="block font-semibold text-slate-700 mb-1">Duty / Voucher Term *</label>
                  <input
                    required
                    value={newLabel}
                    onChange={(e) => setNewLabel(e.target.value)}
                    placeholder="e.g. Peon / Water Helper / Flying Squad / Challenge Eval"
                    className="w-full rounded border border-slate-300 bg-white px-2.5 py-1.5"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Payee Audience</label>
                  <select
                    value={newAudience}
                    onChange={(e) => setNewAudience(e.target.value as RemunerationPayeeAudience)}
                    className="w-full rounded border border-slate-300 bg-white px-2 py-1.5"
                  >
                    <option value="ANY">Any</option>
                    <option value="INTERNAL_FACULTY">Internal Faculty</option>
                    <option value="INTERNAL_NON_TEACHING">Non-Teaching / Others</option>
                    <option value="INTERNAL_ALL">All Internal</option>
                    <option value="EXTERNAL">Externals</option>
                  </select>
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Unit</label>
                  <input
                    value={newUnit}
                    onChange={(e) => setNewUnit(e.target.value)}
                    placeholder="per session / script"
                    className="w-full rounded border border-slate-300 bg-white px-2 py-1.5"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Level &amp; Cycle</label>
                  <div className="flex gap-1">
                    <select
                      value={newLevel}
                      onChange={(e) => setNewLevel(e.target.value as RemunerationProgramLevel)}
                      className="w-1/2 rounded border border-slate-300 bg-white px-1 py-1.5"
                    >
                      <option value="ALL">ALL</option>
                      <option value="UG">UG</option>
                      <option value="PG">PG</option>
                    </select>
                    <select
                      value={newCycle}
                      onChange={(e) => setNewCycle(e.target.value as RemunerationCycleType)}
                      className="w-1/2 rounded border border-slate-300 bg-white px-1 py-1.5"
                    >
                      <option value="ALL">ALL</option>
                      <option value="REGULAR">REG</option>
                      <option value="ODE">ODE</option>
                      <option value="SUPPLEMENTARY">SUP</option>
                      <option value="SUMMER">SUM</option>
                    </select>
                  </div>
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Rate (₹)</label>
                  <input
                    type="number"
                    min={0}
                    value={newRate}
                    onChange={(e) => setNewRate(e.target.value)}
                    className="w-full rounded border border-slate-300 bg-white px-2 py-1.5 font-bold"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Min Floor (₹)</label>
                  <input
                    type="number"
                    min={0}
                    value={newMin}
                    onChange={(e) => setNewMin(e.target.value)}
                    className="w-full rounded border border-slate-300 bg-white px-2 py-1.5"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Max Cap (₹)</label>
                  <input
                    type="number"
                    min={0}
                    value={newMax}
                    onChange={(e) => setNewMax(e.target.value)}
                    placeholder="Optional"
                    className="w-full rounded border border-slate-300 bg-white px-2 py-1.5"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">TA/DA (₹)</label>
                  <input
                    type="number"
                    min={0}
                    value={newTada}
                    onChange={(e) => setNewTada(e.target.value)}
                    className="w-full rounded border border-slate-300 bg-white px-2 py-1.5"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">TA/DA Basis</label>
                  <select
                    value={newBasis}
                    onChange={(e) => setNewBasis(e.target.value as AllowanceBasis)}
                    className="w-full rounded border border-slate-300 bg-white px-1.5 py-1.5"
                  >
                    <option value="PER_DAY">Once / Day</option>
                    <option value="PER_LINE">Per Line</option>
                    <option value="PER_VISIT">Once / Cycle</option>
                  </select>
                </div>
                <div className="flex items-end">
                  <button
                    type="submit"
                    disabled={isSaving || !newLabel.trim()}
                    className="w-full rounded-md bg-indigo-600 px-3 py-1.5 font-bold text-white hover:bg-indigo-700 disabled:opacity-50"
                  >
                    + Create Head
                  </button>
                </div>
              </div>
            </form>
          )}

          <div className="flex flex-wrap items-center gap-1.5">
            {CATEGORIES.map((c) => {
              const count = c.id === 'ALL' ? rates.length : rates.filter((r) => r.duty_category === c.id).length
              return (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => setCatFilter(c.id)}
                  className={cn(
                    'rounded-full px-3 py-1 font-semibold border transition',
                    catFilter === c.id
                      ? 'bg-indigo-600 text-white border-indigo-600'
                      : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
                  )}
                >
                  {c.label} ({count})
                </button>
              )
            })}
          </div>

          <div className="overflow-x-auto rounded-lg border border-slate-200">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                <tr>
                  <th className="px-2.5 py-2">Category, Mapping &amp; Label</th>
                  <th className="px-2 py-2 w-24">Unit</th>
                  <th className="px-2 py-2 w-32">Audience &amp; Scope</th>
                  <th className="px-2 py-2 w-20">Rate (₹)</th>
                  <th className="px-2 py-2 w-20">Min (₹)</th>
                  <th className="px-2 py-2 w-20">Cap (₹)</th>
                  <th className="px-2 py-2 w-32">TA/DA &amp; Basis</th>
                  {canEdit && <th className="px-2 py-2 text-right w-20">Status</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {visibleRates.map((r) => {
                  const d = drafts[r.id] ?? toDraft(r)
                  const dirty = isRowDirty(r)
                  const mapMeta = MAPPING_BADGES[r.mapping_mode ?? 'MANUAL_ASSIGN']
                  const patch = (next: Partial<DraftRow>) =>
                    setDrafts((prev) => ({ ...prev, [r.id]: { ...d, ...next } }))
                  return (
                    <tr
                      key={r.id}
                      className={cn(!r.is_active && 'opacity-55 bg-slate-50/80', dirty && 'bg-amber-50/50')}
                    >
                      <td className="px-2.5 py-2">
                        <div className="flex flex-wrap items-center gap-1 mb-1">
                          <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[9px] font-bold text-slate-700">
                            {r.duty_category}
                          </span>
                          <span className={cn('rounded px-1.5 py-0.5 text-[9px] font-bold', mapMeta.cls)}>
                            {mapMeta.label}
                          </span>
                          {dirty && (
                            <span className="rounded bg-amber-200 px-1.5 py-0.2 text-[9px] font-bold text-amber-900">
                              Unsaved
                            </span>
                          )}
                        </div>
                        <input
                          disabled={!canEdit}
                          value={d.label}
                          onChange={(e) => patch({ label: e.target.value })}
                          className="w-full min-w-[180px] rounded border border-slate-200 bg-white px-2 py-1 font-medium text-slate-900"
                        />
                      </td>
                      <td className="px-2 py-2">
                        <input
                          disabled={!canEdit}
                          value={d.unit_label}
                          onChange={(e) => patch({ unit_label: e.target.value })}
                          className="w-24 rounded border border-slate-200 bg-white px-1.5 py-1 text-slate-700"
                        />
                      </td>
                      <td className="px-2 py-2 space-y-1">
                        <select
                          disabled={!canEdit}
                          value={d.payee_audience}
                          onChange={(e) => patch({ payee_audience: e.target.value as RemunerationPayeeAudience })}
                          className="w-full rounded border border-indigo-200 bg-white px-1 py-0.5 text-[11px] font-medium text-indigo-950"
                        >
                          <option value="ANY">Any Payee</option>
                          <option value="INTERNAL_FACULTY">Internal Faculty</option>
                          <option value="INTERNAL_NON_TEACHING">Non-Teaching / Others</option>
                          <option value="INTERNAL_ALL">All Internal</option>
                          <option value="EXTERNAL">Externals</option>
                        </select>
                        <div className="flex gap-1">
                          <select
                            disabled={!canEdit}
                            value={d.program_level}
                            onChange={(e) => patch({ program_level: e.target.value as RemunerationProgramLevel })}
                            className="w-1/2 rounded border border-slate-200 bg-white px-1 py-0.5 text-[10px]"
                          >
                            <option value="ALL">ALL</option>
                            <option value="UG">UG</option>
                            <option value="PG">PG</option>
                          </select>
                          <select
                            disabled={!canEdit}
                            value={d.cycle_type}
                            onChange={(e) => patch({ cycle_type: e.target.value as RemunerationCycleType })}
                            className="w-1/2 rounded border border-slate-200 bg-white px-1 py-0.5 text-[10px]"
                          >
                            <option value="ALL">ALL</option>
                            <option value="REGULAR">REG</option>
                            <option value="ODE">ODE</option>
                            <option value="SUPPLEMENTARY">SUP</option>
                            <option value="SUMMER">SUM</option>
                          </select>
                        </div>
                      </td>
                      <td className="px-2 py-2">
                        <input
                          type="number"
                          min={0}
                          disabled={!canEdit}
                          value={d.rate}
                          onChange={(e) => patch({ rate: e.target.value })}
                          className="w-20 rounded border border-slate-300 bg-white px-2 py-1 font-bold"
                        />
                      </td>
                      <td className="px-2 py-2">
                        <input
                          type="number"
                          min={0}
                          disabled={!canEdit}
                          value={d.minAmt}
                          onChange={(e) => patch({ minAmt: e.target.value })}
                          className="w-20 rounded border border-slate-200 bg-white px-2 py-1"
                        />
                      </td>
                      <td className="px-2 py-2">
                        <input
                          type="number"
                          min={0}
                          disabled={!canEdit}
                          value={d.maxAmt}
                          onChange={(e) => patch({ maxAmt: e.target.value })}
                          placeholder="None"
                          className="w-20 rounded border border-slate-200 bg-white px-2 py-1"
                        />
                      </td>
                      <td className="px-2 py-2 space-y-1">
                        <input
                          type="number"
                          min={0}
                          disabled={!canEdit}
                          value={d.tada}
                          onChange={(e) => patch({ tada: e.target.value })}
                          className="w-full rounded border border-slate-200 bg-white px-2 py-1"
                        />
                        <select
                          disabled={!canEdit}
                          value={d.basis}
                          onChange={(e) => patch({ basis: e.target.value as AllowanceBasis })}
                          className="w-full rounded border border-slate-200 bg-white px-1 py-0.5 text-[11px]"
                        >
                          <option value="PER_DAY">Once / Day</option>
                          <option value="PER_LINE">Per Line</option>
                          <option value="PER_VISIT">Once / Cycle</option>
                        </select>
                      </td>
                      {canEdit && (
                        <td className="px-2 py-2 text-right">
                          <div className="inline-flex items-center gap-1">
                            <button
                              type="button"
                              title={r.is_active ? 'Deactivate rate head' : 'Activate rate head'}
                              onClick={() => onToggleActive(r.id, !r.is_active)}
                              className={cn(
                                'p-1.5 rounded border transition',
                                r.is_active
                                  ? 'border-emerald-200 bg-emerald-50 text-emerald-700 hover:bg-emerald-100'
                                  : 'border-slate-300 bg-white text-slate-400 hover:text-slate-700'
                              )}
                            >
                              <Power className="h-3.5 w-3.5" />
                            </button>
                            {!r.is_system && (
                              <button
                                type="button"
                                title="Delete custom rate head"
                                onClick={() => {
                                  if (window.confirm(`Delete custom rate head "${r.label}"?`)) {
                                    onDeleteRate(r.id)
                                  }
                                }}
                                className="p-1.5 rounded border border-red-200 bg-red-50 text-red-700 hover:bg-red-100"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            )}
                          </div>
                        </td>
                      )}
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        </div>

        <div className="px-5 py-3 border-t border-slate-200 bg-slate-50 flex flex-wrap items-center justify-between gap-2">
          <span className="text-[11px] text-slate-500">
            Heads tagged <strong>Auto</strong> pull from cycle logs; <strong>Manual Assign</strong> heads map to
            Faculty, Non-Teaching/Others, or Externals via <strong>Assign Duty / Claim</strong>.
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="rounded-md border border-slate-300 bg-white px-3 py-1.5 font-medium text-slate-700 hover:bg-slate-100"
            >
              Close
            </button>
            {canEdit && (
              <button
                type="button"
                disabled={isSaving || dirtyUpdates.length === 0}
                onClick={() => onSaveBulk(dirtyUpdates)}
                className="inline-flex items-center gap-1.5 rounded-md bg-indigo-600 px-4 py-1.5 font-bold text-white hover:bg-indigo-700 disabled:opacity-40"
              >
                <Save className="h-3.5 w-3.5" />
                {isSaving
                  ? 'Saving...'
                  : dirtyUpdates.length > 0
                    ? `Save All Changes (${dirtyUpdates.length})`
                    : 'All Saved'}
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  )
}
