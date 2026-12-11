import { useEffect, useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import {
  AlertTriangle,
  CheckCircle2,
  Plus,
  Save,
  Sliders,
  Sparkles,
  Trash2,
} from 'lucide-react'
import { supabase } from '@/services/supabase'
import {
  FEE_FREQUENCY_OPTIONS,
  FEE_MASTER_PRESETS,
  normalizeLedgerCode,
  normalizeRouteCode,
  type AdmissionRouteOption,
  type FeeHeadCatalogItem,
  type FeeHeadFrequency,
  type FeeMasterPresetKey,
  type InstitutionFeeMasters,
  type ProgramLevelOption,
  type SubsidySchemeOption,
  type TenurePresetOption,
} from './feeMasterHelpers'

interface Props {
  institutionId: string
  masters: InstitutionFeeMasters
  isPersisted: boolean
  canManage: boolean
  onSaved?: () => void
}

export function FeeMastersConfigPanel({
  institutionId,
  masters,
  isPersisted,
  canManage,
  onSaved,
}: Props) {
  const queryClient = useQueryClient()
  const [routes, setRoutes] = useState<AdmissionRouteOption[]>(masters.admission_routes_json)
  const [levels, setLevels] = useState<ProgramLevelOption[]>(masters.program_levels_json)
  const [heads, setHeads] = useState<FeeHeadCatalogItem[]>(masters.fee_heads_catalog_json)
  const [subsidies, setSubsidies] = useState<SubsidySchemeOption[]>(masters.subsidy_schemes_json)
  const [tenures, setTenures] = useState<TenurePresetOption[]>(masters.tenure_presets_json)
  const [presetApplied, setPresetApplied] = useState<string>(masters.preset_applied || 'CUSTOM')
  const [notice, setNotice] = useState<string | null>(null)
  const [errorMsg, setErrorMsg] = useState<string | null>(null)

  useEffect(() => {
    setRoutes(masters.admission_routes_json)
    setLevels(masters.program_levels_json)
    setHeads(masters.fee_heads_catalog_json)
    setSubsidies(masters.subsidy_schemes_json)
    setTenures(masters.tenure_presets_json)
    setPresetApplied(masters.preset_applied || 'CUSTOM')
  }, [masters])

  const applyStarterPreset = (key: FeeMasterPresetKey) => {
    const cfg = FEE_MASTER_PRESETS[key].config
    setRoutes(cfg.admission_routes_json.map((r) => ({ ...r })))
    setLevels(cfg.program_levels_json.map((l) => ({ ...l })))
    setHeads(cfg.fee_heads_catalog_json.map((h) => ({ ...h })))
    setSubsidies(cfg.subsidy_schemes_json.map((s) => ({ ...s })))
    setTenures(cfg.tenure_presets_json.map((t) => ({ ...t, splits_pct: [...t.splits_pct], day_offsets: [...t.day_offsets] })))
    setPresetApplied(key)
    setNotice(`Loaded "${FEE_MASTER_PRESETS[key].name}" starter draft. Review or customize below, then click Save Institution Fee Masters.`)
    setErrorMsg(null)
  }

  const saveMutation = useMutation({
    mutationFn: async () => {
      const cleanRoutes = routes
        .map((r) => ({
          code: normalizeRouteCode(r.code || r.label),
          label: r.label.trim() || normalizeRouteCode(r.code),
        }))
        .filter((r) => r.code.length >= 2)
      if (cleanRoutes.length === 0) throw new Error('Define at least one Admission Route / Quota.')

      const cleanLevels = levels
        .map((l) => ({
          code: normalizeRouteCode(l.code || l.label),
          label: l.label.trim() || normalizeRouteCode(l.code),
          max_years: Math.max(1, Math.min(10, Number(l.max_years) || 4)),
        }))
        .filter((l) => l.code.length >= 2)
      if (cleanLevels.length === 0) throw new Error('Define at least one Program Level.')

      const cleanHeads = heads
        .map((h) => ({
          head_name: h.head_name.trim(),
          ledger_code: normalizeLedgerCode(h.ledger_code || h.head_name || 'FEE-MISC') || 'FEE-MISC',
          default_amount: Math.max(0, Number(h.default_amount) || 0),
          frequency: h.frequency,
        }))
        .filter((h) => h.head_name.length > 0)
      if (cleanHeads.length === 0) throw new Error('Define at least one reusable Fee Head.')

      const cleanSubsidies = subsidies
        .map((s) => ({
          name: s.name.trim(),
          default_mode: s.default_mode,
        }))
        .filter((s) => s.name.length > 0)

      const cleanTenures = tenures
        .map((t, idx) => ({
          id: normalizeRouteCode(t.id || `PLAN_${idx + 1}`),
          label: t.label.trim() || `Plan ${idx + 1}`,
          splits_pct: t.splits_pct.length > 0 ? t.splits_pct.map((n) => Math.max(1, Number(n) || 0)) : [100],
          day_offsets: t.day_offsets.length > 0 ? t.day_offsets.map((n) => Math.max(0, Number(n) || 0)) : [0],
        }))
        .filter((t) => t.id.length >= 2)

      const payload: InstitutionFeeMasters = {
        currency_code: masters.currency_code || 'INR',
        preset_applied: presetApplied || 'CUSTOM',
        admission_routes_json: cleanRoutes,
        program_levels_json: cleanLevels,
        fee_heads_catalog_json: cleanHeads,
        subsidy_schemes_json: cleanSubsidies,
        tenure_presets_json: cleanTenures,
      }

      const { error } = await supabase.rpc('upsert_institution_fee_masters_atomic', {
        p_institution_id: institutionId,
        p_payload: payload,
      })
      if (error) throw error
      return payload
    },
    onSuccess: () => {
      setErrorMsg(null)
      setNotice('Saved Institution Fee Masters. Templates, fee cards, subsidy dropdowns, and tenure presets are now synced.')
      queryClient.invalidateQueries({ queryKey: ['institution_fee_masters', institutionId] })
      onSaved?.()
    },
    onError: (err) => setErrorMsg(err instanceof Error ? err.message : 'Failed to save fee masters'),
  })

  return (
    <div className="space-y-4 text-xs">
      {!isPersisted && (
        <div className="rounded-lg border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-amber-950 flex items-start gap-2">
          <Sparkles className="h-4 w-4 text-amber-600 shrink-0 mt-0.5" />
          <div>
            <p className="font-bold">Using Starter Defaults — Customize &amp; Save for Your Institution</p>
            <p className="text-[11px] text-amber-800">
              Pick a 1-click starter preset below (Karnataka VTU Engineering, Generic Higher-Ed, Degree/PG, or PU/School)
              or define your own Admission Routes, Program Levels, Fee Heads, and Subsidy Schemes—zero hardcoding.
            </p>
          </div>
        </div>
      )}

      {notice && (
        <div className="flex items-center gap-2 rounded-md bg-emerald-50 border border-emerald-200 px-3 py-2 text-emerald-800">
          <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" /> {notice}
        </div>
      )}
      {errorMsg && (
        <div className="flex items-center gap-2 rounded-md bg-red-50 border border-red-200 px-3 py-2 text-red-700">
          <AlertTriangle className="h-4 w-4 shrink-0 text-red-600" /> {errorMsg}
        </div>
      )}

      {canManage && (
        <div className="rounded-xl border border-indigo-200 bg-indigo-50/40 p-3.5 space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="font-bold text-indigo-950 flex items-center gap-1.5">
              <Sliders className="h-3.5 w-3.5 text-indigo-600" />
              1-Click Starter Presets (Fully Editable After Loading)
            </p>
            <span className="font-mono text-[10px] text-indigo-700">Active Preset: {presetApplied}</span>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2">
            {(Object.keys(FEE_MASTER_PRESETS) as FeeMasterPresetKey[]).map((key) => (
              <button
                key={key}
                type="button"
                onClick={() => applyStarterPreset(key)}
                className="text-left rounded-lg border border-indigo-200 bg-white px-3 py-2 hover:border-indigo-500 hover:bg-indigo-50/60 transition"
              >
                <p className="font-bold text-slate-900">{FEE_MASTER_PRESETS[key].name}</p>
                <p className="text-[10px] text-slate-500 mt-0.5 line-clamp-2">{FEE_MASTER_PRESETS[key].description}</p>
              </button>
            ))}
          </div>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="rounded-xl border border-slate-200 bg-white p-3.5 space-y-2.5">
          <div className="flex items-center justify-between border-b border-slate-100 pb-2">
            <div>
              <h4 className="font-bold text-slate-900">Admission Routes / Quotas ({routes.length})</h4>
              <p className="text-[10px] text-slate-500">Any state/central quota (KCET, JEE, CUET, Management, NRI, etc.)</p>
            </div>
            {canManage && (
              <button
                type="button"
                onClick={() => {
                  setPresetApplied('CUSTOM')
                  setRoutes((p) => [...p, { code: '', label: '' }])
                }}
                className="inline-flex items-center gap-1 rounded bg-indigo-600 px-2.5 py-1 text-[11px] font-bold text-white"
              >
                <Plus className="h-3 w-3" /> Add Route
              </button>
            )}
          </div>
          <div className="space-y-1.5 max-h-64 overflow-y-auto pr-1">
            {routes.map((r, idx) => (
              <div key={idx} className="grid grid-cols-12 gap-1.5 items-center">
                <input
                  disabled={!canManage}
                  placeholder="CODE (e.g. KCET)"
                  value={r.code}
                  onChange={(e) => {
                    setPresetApplied('CUSTOM')
                    setRoutes((p) => p.map((x, i) => (i === idx ? { ...x, code: e.target.value.toUpperCase() } : x)))
                  }}
                  className="col-span-4 rounded border border-slate-300 px-2 py-1 font-mono uppercase"
                />
                <input
                  disabled={!canManage}
                  placeholder="Display Label"
                  value={r.label}
                  onChange={(e) => {
                    setPresetApplied('CUSTOM')
                    setRoutes((p) => p.map((x, i) => (i === idx ? { ...x, label: e.target.value } : x)))
                  }}
                  className="col-span-7 rounded border border-slate-300 px-2 py-1"
                />
                {canManage && (
                  <button
                    type="button"
                    onClick={() => setRoutes((p) => p.filter((_, i) => i !== idx))}
                    className="col-span-1 text-red-500 hover:text-red-700 flex justify-center"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>
            ))}
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-3.5 space-y-2.5">
          <div className="flex items-center justify-between border-b border-slate-100 pb-2">
            <div>
              <h4 className="font-bold text-slate-900">Program Levels &amp; Study Years ({levels.length})</h4>
              <p className="text-[10px] text-slate-500">Controls Study Year dropdowns (e.g. 2 yrs PG, 5 yrs B.Arch, 10 yrs School)</p>
            </div>
            {canManage && (
              <button
                type="button"
                onClick={() => {
                  setPresetApplied('CUSTOM')
                  setLevels((p) => [...p, { code: '', label: '', max_years: 4 }])
                }}
                className="inline-flex items-center gap-1 rounded bg-indigo-600 px-2.5 py-1 text-[11px] font-bold text-white"
              >
                <Plus className="h-3 w-3" /> Add Level
              </button>
            )}
          </div>
          <div className="space-y-1.5 max-h-64 overflow-y-auto pr-1">
            {levels.map((l, idx) => (
              <div key={idx} className="grid grid-cols-12 gap-1.5 items-center">
                <input
                  disabled={!canManage}
                  placeholder="CODE (UG/PG)"
                  value={l.code}
                  onChange={(e) => {
                    setPresetApplied('CUSTOM')
                    setLevels((p) => p.map((x, i) => (i === idx ? { ...x, code: e.target.value.toUpperCase() } : x)))
                  }}
                  className="col-span-3 rounded border border-slate-300 px-2 py-1 font-mono uppercase"
                />
                <input
                  disabled={!canManage}
                  placeholder="Display Label"
                  value={l.label}
                  onChange={(e) => {
                    setPresetApplied('CUSTOM')
                    setLevels((p) => p.map((x, i) => (i === idx ? { ...x, label: e.target.value } : x)))
                  }}
                  className="col-span-6 rounded border border-slate-300 px-2 py-1"
                />
                <input
                  disabled={!canManage}
                  type="number"
                  min={1}
                  max={10}
                  title="Max Study Years"
                  value={l.max_years}
                  onChange={(e) => {
                    setPresetApplied('CUSTOM')
                    setLevels((p) => p.map((x, i) => (i === idx ? { ...x, max_years: Number(e.target.value) || 1 } : x)))
                  }}
                  className="col-span-2 rounded border border-slate-300 px-2 py-1 text-center font-mono font-bold"
                />
                {canManage && (
                  <button
                    type="button"
                    onClick={() => setLevels((p) => p.filter((_, i) => i !== idx))}
                    className="col-span-1 text-red-500 hover:text-red-700 flex justify-center"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>
            ))}
          </div>
        </div>
      </div>

      <div className="rounded-xl border border-slate-200 bg-white p-3.5 space-y-2.5">
        <div className="flex items-center justify-between border-b border-slate-100 pb-2">
          <div>
            <h4 className="font-bold text-slate-900">Reusable Fee Head Catalog &amp; Tally Ledger Codes ({heads.length})</h4>
            <p className="text-[10px] text-slate-500">Default heads pre-loaded into new Fee Structure Templates for this institution</p>
          </div>
          {canManage && (
            <button
              type="button"
              onClick={() => {
                setPresetApplied('CUSTOM')
                setHeads((p) => [...p, { head_name: '', ledger_code: 'FEE-MISC', default_amount: 0, frequency: 'ANNUAL' }])
              }}
              className="inline-flex items-center gap-1 rounded bg-emerald-600 px-2.5 py-1 text-[11px] font-bold text-white"
            >
              <Plus className="h-3 w-3" /> Add Catalog Head
            </button>
          )}
        </div>
        <div className="space-y-1.5">
          {heads.map((h, idx) => (
            <div key={idx} className="grid grid-cols-12 gap-1.5 items-center">
              <input
                disabled={!canManage}
                placeholder="Fee Head Name"
                value={h.head_name}
                onChange={(e) => {
                  setPresetApplied('CUSTOM')
                  setHeads((p) => p.map((x, i) => (i === idx ? { ...x, head_name: e.target.value } : x)))
                }}
                className="col-span-4 rounded border border-slate-300 px-2 py-1"
              />
              <input
                disabled={!canManage}
                placeholder="Tally Ledger Code"
                value={h.ledger_code}
                onChange={(e) => {
                  setPresetApplied('CUSTOM')
                  setHeads((p) => p.map((x, i) => (i === idx ? { ...x, ledger_code: e.target.value.toUpperCase() } : x)))
                }}
                className="col-span-3 rounded border border-slate-300 px-2 py-1 font-mono uppercase"
              />
              <input
                disabled={!canManage}
                type="number"
                min={0}
                value={h.default_amount}
                onChange={(e) => {
                  setPresetApplied('CUSTOM')
                  setHeads((p) => p.map((x, i) => (i === idx ? { ...x, default_amount: Number(e.target.value) || 0 } : x)))
                }}
                className="col-span-2 rounded border border-slate-300 px-2 py-1 font-mono font-bold"
              />
              <select
                disabled={!canManage}
                value={h.frequency}
                onChange={(e) => {
                  setPresetApplied('CUSTOM')
                  setHeads((p) =>
                    p.map((x, i) => (i === idx ? { ...x, frequency: e.target.value as FeeHeadFrequency } : x))
                  )
                }}
                className="col-span-2 rounded border border-slate-300 bg-white px-1.5 py-1"
              >
                {FEE_FREQUENCY_OPTIONS.map((f) => (
                  <option key={f.value} value={f.value}>
                    {f.label}
                  </option>
                ))}
              </select>
              {canManage && (
                <button
                  type="button"
                  onClick={() => setHeads((p) => p.filter((_, i) => i !== idx))}
                  className="col-span-1 text-red-500 hover:text-red-700 flex justify-center"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              )}
            </div>
          ))}
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="rounded-xl border border-slate-200 bg-white p-3.5 space-y-2.5">
          <div className="flex items-center justify-between border-b border-slate-100 pb-2">
            <div>
              <h4 className="font-bold text-slate-900">Govt Subsidy &amp; Scholarship Schemes ({subsidies.length})</h4>
              <p className="text-[10px] text-slate-500">Populates Accounts Drawer &amp; Student Portal scholarship dropdown</p>
            </div>
            {canManage && (
              <button
                type="button"
                onClick={() => {
                  setPresetApplied('CUSTOM')
                  setSubsidies((p) => [...p, { name: '', default_mode: 'COLLEGE_OFFSET' }])
                }}
                className="inline-flex items-center gap-1 rounded bg-emerald-600 px-2.5 py-1 text-[11px] font-bold text-white"
              >
                <Plus className="h-3 w-3" /> Add Scheme
              </button>
            )}
          </div>
          <div className="space-y-1.5 max-h-56 overflow-y-auto pr-1">
            {subsidies.map((s, idx) => (
              <div key={idx} className="grid grid-cols-12 gap-1.5 items-center">
                <input
                  disabled={!canManage}
                  placeholder="Scholarship / Subsidy Name"
                  value={s.name}
                  onChange={(e) => {
                    setPresetApplied('CUSTOM')
                    setSubsidies((p) => p.map((x, i) => (i === idx ? { ...x, name: e.target.value } : x)))
                  }}
                  className="col-span-7 rounded border border-slate-300 px-2 py-1"
                />
                <select
                  disabled={!canManage}
                  value={s.default_mode}
                  onChange={(e) => {
                    setPresetApplied('CUSTOM')
                    setSubsidies((p) =>
                      p.map((x, i) =>
                        i === idx ? { ...x, default_mode: e.target.value as 'COLLEGE_OFFSET' | 'STUDENT_DBT' } : x
                      )
                    )
                  }}
                  className="col-span-4 rounded border border-slate-300 bg-white px-1.5 py-1"
                >
                  <option value="COLLEGE_OFFSET">College Offset</option>
                  <option value="STUDENT_DBT">Student DBT</option>
                </select>
                {canManage && (
                  <button
                    type="button"
                    onClick={() => setSubsidies((p) => p.filter((_, i) => i !== idx))}
                    className="col-span-1 text-red-500 hover:text-red-700 flex justify-center"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>
            ))}
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-3.5 space-y-2.5">
          <div className="flex items-center justify-between border-b border-slate-100 pb-2">
            <div>
              <h4 className="font-bold text-slate-900">Installment Tenure Split Presets ({tenures.length})</h4>
              <p className="text-[10px] text-slate-500">Comma-separated % splits (e.g. 50,50 or 40,30,30) &amp; due-day offsets</p>
            </div>
            {canManage && (
              <button
                type="button"
                onClick={() => {
                  setPresetApplied('CUSTOM')
                  setTenures((p) => [
                    ...p,
                    { id: `CUSTOM_${p.length + 1}`, label: '4 Terms (Quarterly 25% each)', splits_pct: [25, 25, 25, 25], day_offsets: [0, 75, 150, 225] },
                  ])
                }}
                className="inline-flex items-center gap-1 rounded bg-indigo-600 px-2.5 py-1 text-[11px] font-bold text-white"
              >
                <Plus className="h-3 w-3" /> Add Split
              </button>
            )}
          </div>
          <div className="space-y-1.5 max-h-56 overflow-y-auto pr-1">
            {tenures.map((t, idx) => (
              <div key={idx} className="grid grid-cols-12 gap-1.5 items-center">
                <input
                  disabled={!canManage}
                  placeholder="Label"
                  value={t.label}
                  onChange={(e) => {
                    setPresetApplied('CUSTOM')
                    setTenures((p) => p.map((x, i) => (i === idx ? { ...x, label: e.target.value } : x)))
                  }}
                  className="col-span-6 rounded border border-slate-300 px-2 py-1"
                />
                <input
                  disabled={!canManage}
                  title="Split percentages (comma-separated)"
                  placeholder="60,40"
                  value={t.splits_pct.join(',')}
                  onChange={(e) => {
                    const nums = e.target.value
                      .split(',')
                      .map((s) => Number(s.trim()))
                      .filter((n) => Number.isFinite(n) && n > 0)
                    setPresetApplied('CUSTOM')
                    setTenures((p) => p.map((x, i) => (i === idx ? { ...x, splits_pct: nums.length ? nums : [100] } : x)))
                  }}
                  className="col-span-3 rounded border border-slate-300 px-2 py-1 font-mono"
                />
                <input
                  disabled={!canManage}
                  title="Day offsets from Term-1 due date (comma-separated)"
                  placeholder="0,150"
                  value={t.day_offsets.join(',')}
                  onChange={(e) => {
                    const nums = e.target.value
                      .split(',')
                      .map((s) => Number(s.trim()))
                      .filter((n) => Number.isFinite(n) && n >= 0)
                    setPresetApplied('CUSTOM')
                    setTenures((p) => p.map((x, i) => (i === idx ? { ...x, day_offsets: nums.length ? nums : [0] } : x)))
                  }}
                  className="col-span-2 rounded border border-slate-300 px-2 py-1 font-mono"
                />
                {canManage && tenures.length > 1 && (
                  <button
                    type="button"
                    onClick={() => setTenures((p) => p.filter((_, i) => i !== idx))}
                    className="col-span-1 text-red-500 hover:text-red-700 flex justify-center"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>
            ))}
          </div>
        </div>
      </div>

      {canManage && (
        <div className="flex justify-end pt-2">
          <button
            type="button"
            disabled={saveMutation.isPending}
            onClick={() => saveMutation.mutate()}
            className="inline-flex items-center gap-1.5 rounded-md bg-indigo-600 px-4 py-2 font-bold text-white hover:bg-indigo-700 disabled:opacity-50"
          >
            <Save className="h-4 w-4" />
            {saveMutation.isPending ? 'Saving Institution Fee Masters...' : 'Save Institution Fee Masters'}
          </button>
        </div>
      )}
    </div>
  )
}
