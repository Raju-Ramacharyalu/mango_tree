import { useState } from 'react'
import { Save, X } from 'lucide-react'
import type { RemunerationRateRow } from './types'

interface Props {
  rates: RemunerationRateRow[]
  canEdit: boolean
  isSaving: boolean
  onSaveRate: (id: string, defaultRate: number, taDaAllowance: number) => void
  onClose: () => void
}

export function RateCardModal({ rates, canEdit, isSaving, onSaveRate, onClose }: Props) {
  const [drafts, setDrafts] = useState<Record<string, { rate: string; tada: string }>>(() => {
    const map: Record<string, { rate: string; tada: string }> = {}
    for (const r of rates) {
      map[r.id] = { rate: String(r.default_rate), tada: String(r.ta_da_allowance) }
    }
    return map
  })

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
      <div className="w-full max-w-3xl max-h-[88vh] overflow-y-auto rounded-xl bg-white shadow-xl border border-slate-200 p-5 space-y-4 text-xs">
        <div className="flex items-center justify-between border-b border-slate-200 pb-3">
          <div>
            <h3 className="text-base font-semibold text-slate-900">Examination Remuneration Rate Card</h3>
            <p className="text-xs text-slate-500">
              Configure per-institution honorarium &amp; TA/DA rates used when auto-generating cycle duty bills.
            </p>
          </div>
          <button type="button" onClick={onClose} className="p-1 text-slate-400 hover:text-slate-600">
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
              <tr>
                <th className="px-3 py-2">Category &amp; Duty</th>
                <th className="px-3 py-2">Unit</th>
                <th className="px-3 py-2 w-28">Rate (₹)</th>
                <th className="px-3 py-2 w-28">TA/DA (₹)</th>
                {canEdit && <th className="px-3 py-2 text-right">Save</th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {rates.map((r) => {
                const d = drafts[r.id] ?? { rate: String(r.default_rate), tada: String(r.ta_da_allowance) }
                const isDirty = Number(d.rate) !== Number(r.default_rate) || Number(d.tada) !== Number(r.ta_da_allowance)
                return (
                  <tr key={r.id}>
                    <td className="px-3 py-2">
                      <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-bold text-slate-700 mr-1.5">
                        {r.duty_category}
                      </span>
                      <span className="font-semibold text-slate-900">{r.label}</span>
                    </td>
                    <td className="px-3 py-2 text-slate-500">{r.unit_label}</td>
                    <td className="px-3 py-2">
                      <input
                        type="number"
                        min={0}
                        step="1"
                        disabled={!canEdit}
                        value={d.rate}
                        onChange={(e) =>
                          setDrafts((prev) => ({ ...prev, [r.id]: { ...d, rate: e.target.value } }))
                        }
                        className="w-24 rounded border border-slate-300 px-2 py-1 font-semibold"
                      />
                    </td>
                    <td className="px-3 py-2">
                      <input
                        type="number"
                        min={0}
                        step="1"
                        disabled={!canEdit}
                        value={d.tada}
                        onChange={(e) =>
                          setDrafts((prev) => ({ ...prev, [r.id]: { ...d, tada: e.target.value } }))
                        }
                        className="w-24 rounded border border-slate-300 px-2 py-1"
                      />
                    </td>
                    {canEdit && (
                      <td className="px-3 py-2 text-right">
                        <button
                          type="button"
                          disabled={isSaving || !isDirty}
                          onClick={() => onSaveRate(r.id, Number(d.rate) || 0, Number(d.tada) || 0)}
                          className="inline-flex items-center gap-1 rounded bg-indigo-600 px-2.5 py-1 font-semibold text-white hover:bg-indigo-700 disabled:opacity-40"
                        >
                          <Save className="h-3 w-3" /> Save
                        </button>
                      </td>
                    )}
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  )
}
