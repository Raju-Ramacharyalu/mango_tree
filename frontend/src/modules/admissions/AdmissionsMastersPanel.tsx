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
  ADMISSIONS_MASTER_PRESETS,
  normalizeAdmissionCode,
  type AdmissionsPresetKey,
  type CounsellingRoundOption,
  type EntranceExamOption,
  type InstitutionAdmissionsMasters,
  type KioskBrandingCopy,
  type SeatCategoryOption,
} from './admissionsMasterHelpers'

interface Props {
  institutionId: string
  masters: InstitutionAdmissionsMasters
  isPersisted: boolean
  canManage: boolean
  onSaved?: () => void
}

export function AdmissionsMastersPanel({
  institutionId,
  masters,
  isPersisted,
  canManage,
  onSaved,
}: Props) {
  const queryClient = useQueryClient()
  const [exams, setExams] = useState<EntranceExamOption[]>(masters.entrance_exams_json)
  const [categories, setCategories] = useState<SeatCategoryOption[]>(masters.seat_categories_json)
  const [rounds, setRounds] = useState<CounsellingRoundOption[]>(masters.counselling_rounds_json)
  const [branding, setBranding] = useState<KioskBrandingCopy>(masters.kiosk_branding_json)
  const [presetApplied, setPresetApplied] = useState<string>(masters.preset_applied || 'CUSTOM')
  const [notice, setNotice] = useState<string | null>(null)
  const [errorMsg, setErrorMsg] = useState<string | null>(null)

  useEffect(() => {
    setExams(masters.entrance_exams_json)
    setCategories(masters.seat_categories_json)
    setRounds(masters.counselling_rounds_json)
    setBranding(masters.kiosk_branding_json)
    setPresetApplied(masters.preset_applied || 'CUSTOM')
  }, [masters])

  const applyPreset = (key: AdmissionsPresetKey) => {
    const cfg = ADMISSIONS_MASTER_PRESETS[key].config
    setExams(cfg.entrance_exams_json.map((e) => ({ ...e, fee_routes: [...e.fee_routes] })))
    setCategories(cfg.seat_categories_json.map((c) => ({ ...c })))
    setRounds(cfg.counselling_rounds_json.map((r) => ({ ...r })))
    setBranding({ ...cfg.kiosk_branding_json })
    setPresetApplied(key)
    setErrorMsg(null)
    setNotice(`Loaded "${ADMISSIONS_MASTER_PRESETS[key].name}" draft. Customize below and click Save Admissions Masters.`)
  }

  const saveMutation = useMutation({
    mutationFn: async () => {
      const cleanExams = exams
        .map((e) => {
          const code = normalizeAdmissionCode(e.code || e.label)
          const quotaVal = normalizeAdmissionCode(e.quota_value || code) || code
          const feeRoutes = (e.fee_routes ?? [])
            .map((r) => normalizeAdmissionCode(r))
            .filter((r) => r.length >= 2)
          return {
            code,
            label: e.label.trim() || code,
            quota_value: quotaVal,
            fee_routes: feeRoutes.length > 0 ? feeRoutes : [code],
            entry_level: e.entry_level ?? 'UG_PUC',
          }
        })
        .filter((e) => e.code.length >= 2)
      if (cleanExams.length === 0) throw new Error('Define at least one Entrance Exam / Admission Test.')

      const cleanCats = categories
        .map((c) => ({
          code: normalizeAdmissionCode(c.code || c.label),
          label: c.label.trim() || normalizeAdmissionCode(c.code),
          ...(c.fee_route_override?.trim()
            ? { fee_route_override: normalizeAdmissionCode(c.fee_route_override) }
            : {}),
        }))
        .filter((c) => c.code.length >= 1)
      if (cleanCats.length === 0) throw new Error('Define at least one Seat / Reservation Category.')

      const payload: InstitutionAdmissionsMasters = {
        preset_applied: presetApplied || 'CUSTOM',
        entrance_exams_json: cleanExams,
        seat_categories_json: cleanCats,
        counselling_rounds_json: rounds.map((r) => ({
          id: r.id,
          label: r.label.trim() || r.id,
        })),
        kiosk_branding_json: {
          estimator_title: branding.estimator_title.trim() || 'Entrance Cutoff & Fee Estimator',
          estimator_disclaimer: branding.estimator_disclaimer.trim(),
          green_lane_title: branding.green_lane_title.trim() || 'Seat Allotted (Counselling / Entrance / Merit)',
          standee_headline: branding.standee_headline.trim() || 'ZERO-WAIT ADMISSIONS SELF-REGISTRATION',
          standee_subheadline: branding.standee_subheadline.trim(),
          rank_input_label: branding.rank_input_label.trim() || 'Entrance Exam Rank / Score',
        },
      }

      const { error } = await supabase.rpc('upsert_institution_admissions_masters_atomic', {
        p_institution_id: institutionId,
        p_payload: payload,
      })
      if (error) throw error
      return payload
    },
    onSuccess: () => {
      setErrorMsg(null)
      setNotice('Saved Institution Admissions & Kiosk Masters. Cutoff Estimator, /kiosk, and QR Standee are now synced.')
      queryClient.invalidateQueries({ queryKey: ['institution_admissions_masters', institutionId] })
      queryClient.invalidateQueries({ queryKey: ['public_kiosk_cutoff_estimator', institutionId] })
      queryClient.invalidateQueries({ queryKey: ['admission_cutoff_bands', institutionId] })
      onSaved?.()
    },
    onError: (err) => setErrorMsg(err instanceof Error ? err.message : 'Failed to save admissions masters'),
  })

  return (
    <div className="space-y-4 text-xs">
      {!isPersisted && (
        <div className="rounded-lg border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-amber-950 flex items-start gap-2">
          <Sparkles className="h-4 w-4 text-amber-600 shrink-0 mt-0.5" />
          <div>
            <p className="font-bold">Using Neutral Starter Defaults — Pick a Regional / College Preset or Customize</p>
            <p className="text-[11px] text-amber-800">
              Configure your institution&apos;s own Entrance Exams (KCET, JEE, MHT-CET, EAPCET, CUET, Board Merit),
              Reservation Categories, and Public Kiosk / Standee copy below.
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
        <div className="rounded-xl border border-indigo-200 bg-indigo-50/40 p-3 space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="font-bold text-indigo-950 flex items-center gap-1.5">
              <Sliders className="h-3.5 w-3.5 text-indigo-600" />
              1-Click Regional &amp; Institution Presets (Editable After Loading)
            </p>
            <span className="font-mono text-[10px] text-indigo-700">Active Preset: {presetApplied}</span>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2">
            {(Object.keys(ADMISSIONS_MASTER_PRESETS) as AdmissionsPresetKey[]).map((key) => (
              <button
                key={key}
                type="button"
                onClick={() => applyPreset(key)}
                className="text-left rounded-lg border border-indigo-200 bg-white px-2.5 py-2 hover:border-indigo-500 hover:bg-indigo-50/60 transition"
              >
                <p className="font-bold text-slate-900 text-[11px] leading-snug">{ADMISSIONS_MASTER_PRESETS[key].name}</p>
                <p className="text-[10px] text-slate-500 mt-0.5 line-clamp-2">{ADMISSIONS_MASTER_PRESETS[key].description}</p>
              </button>
            ))}
          </div>
        </div>
      )}

      <div className="rounded-xl border border-slate-200 bg-white p-3.5 space-y-2.5">
        <div className="flex items-center justify-between border-b border-slate-100 pb-2">
          <div>
            <h4 className="font-bold text-slate-900">Entrance Exams / Admission Tests ({exams.length})</h4>
            <p className="text-[10px] text-slate-500">
              Links each entrance exam to Fee Structure routes (comma-separated) and entry level (UG / Lateral / PG)
            </p>
          </div>
          {canManage && (
            <button
              type="button"
              onClick={() => {
                setPresetApplied('CUSTOM')
                setExams((p) => [
                  ...p,
                  { code: '', label: '', quota_value: 'MERIT', fee_routes: ['MERIT'], entry_level: 'UG_PUC' },
                ])
              }}
              className="inline-flex items-center gap-1 rounded bg-indigo-600 px-2.5 py-1 text-[11px] font-bold text-white"
            >
              <Plus className="h-3 w-3" /> Add Exam
            </button>
          )}
        </div>
        <div className="space-y-1.5">
          {exams.map((ex, idx) => (
            <div key={idx} className="grid grid-cols-12 gap-1.5 items-center">
              <input
                disabled={!canManage}
                placeholder="CODE (e.g. JEE_MAIN)"
                value={ex.code}
                onChange={(e) => {
                  setPresetApplied('CUSTOM')
                  setExams((p) => p.map((x, i) => (i === idx ? { ...x, code: e.target.value.toUpperCase() } : x)))
                }}
                className="col-span-2 rounded border border-slate-300 px-2 py-1 font-mono uppercase"
              />
              <input
                disabled={!canManage}
                placeholder="Display Name"
                value={ex.label}
                onChange={(e) => {
                  setPresetApplied('CUSTOM')
                  setExams((p) => p.map((x, i) => (i === idx ? { ...x, label: e.target.value } : x)))
                }}
                className="col-span-4 rounded border border-slate-300 px-2 py-1"
              />
              <input
                disabled={!canManage}
                title="Matching Fee Structure Routes (comma-separated)"
                placeholder="Fee Routes (e.g. KCET,MERIT)"
                value={(ex.fee_routes ?? []).join(',')}
                onChange={(e) => {
                  const arr = e.target.value
                    .split(',')
                    .map((s) => s.trim().toUpperCase())
                    .filter(Boolean)
                  setPresetApplied('CUSTOM')
                  setExams((p) =>
                    p.map((x, i) =>
                      i === idx ? { ...x, fee_routes: arr, quota_value: arr[0] || x.quota_value } : x
                    )
                  )
                }}
                className="col-span-3 rounded border border-slate-300 px-2 py-1 font-mono uppercase"
              />
              <select
                disabled={!canManage}
                value={ex.entry_level ?? 'UG_PUC'}
                onChange={(e) => {
                  setPresetApplied('CUSTOM')
                  setExams((p) =>
                    p.map((x, i) =>
                      i === idx ? { ...x, entry_level: e.target.value as EntranceExamOption['entry_level'] } : x
                    )
                  )
                }}
                className="col-span-2 rounded border border-slate-300 bg-white px-1.5 py-1"
              >
                <option value="UG_PUC">UG / 12th</option>
                <option value="UG_DIPLOMA">Lateral</option>
                <option value="PG_DEGREE">PG</option>
              </select>
              {canManage && (
                <button
                  type="button"
                  onClick={() => setExams((p) => p.filter((_, i) => i !== idx))}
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
              <h4 className="font-bold text-slate-900">Seat / Reservation Categories ({categories.length})</h4>
              <p className="text-[10px] text-slate-500">Optional Fee Route Override (e.g. SNQ / TFW / RTE)</p>
            </div>
            {canManage && (
              <button
                type="button"
                onClick={() => {
                  setPresetApplied('CUSTOM')
                  setCategories((p) => [...p, { code: '', label: '' }])
                }}
                className="inline-flex items-center gap-1 rounded bg-emerald-600 px-2.5 py-1 text-[11px] font-bold text-white"
              >
                <Plus className="h-3 w-3" /> Add Category
              </button>
            )}
          </div>
          <div className="space-y-1.5 max-h-60 overflow-y-auto pr-1">
            {categories.map((c, idx) => (
              <div key={idx} className="grid grid-cols-12 gap-1.5 items-center">
                <input
                  disabled={!canManage}
                  placeholder="CODE"
                  value={c.code}
                  onChange={(e) => {
                    setPresetApplied('CUSTOM')
                    setCategories((p) => p.map((x, i) => (i === idx ? { ...x, code: e.target.value.toUpperCase() } : x)))
                  }}
                  className="col-span-3 rounded border border-slate-300 px-2 py-1 font-mono uppercase"
                />
                <input
                  disabled={!canManage}
                  placeholder="Label"
                  value={c.label}
                  onChange={(e) => {
                    setPresetApplied('CUSTOM')
                    setCategories((p) => p.map((x, i) => (i === idx ? { ...x, label: e.target.value } : x)))
                  }}
                  className="col-span-5 rounded border border-slate-300 px-2 py-1"
                />
                <input
                  disabled={!canManage}
                  placeholder="Fee Route (opt)"
                  value={c.fee_route_override ?? ''}
                  onChange={(e) => {
                    setPresetApplied('CUSTOM')
                    setCategories((p) =>
                      p.map((x, i) => (i === idx ? { ...x, fee_route_override: e.target.value.toUpperCase() } : x))
                    )
                  }}
                  className="col-span-3 rounded border border-slate-300 px-2 py-1 font-mono uppercase"
                />
                {canManage && (
                  <button
                    type="button"
                    onClick={() => setCategories((p) => p.filter((_, i) => i !== idx))}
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
          <div className="border-b border-slate-100 pb-2">
            <h4 className="font-bold text-slate-900">Public /kiosk &amp; QR Standee Copy</h4>
            <p className="text-[10px] text-slate-500">Customizes estimator heading, standee subtitle, and counselling disclaimer</p>
          </div>
          <div className="space-y-2">
            <div>
              <label className="block font-semibold text-slate-700 mb-0.5">Estimator Button / Heading</label>
              <input
                disabled={!canManage}
                value={branding.estimator_title}
                onChange={(e) => setBranding((b) => ({ ...b, estimator_title: e.target.value }))}
                className="w-full rounded border border-slate-300 px-2 py-1"
              />
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-0.5">QR Standee Subheadline</label>
              <input
                disabled={!canManage}
                value={branding.standee_subheadline}
                onChange={(e) => setBranding((b) => ({ ...b, standee_subheadline: e.target.value }))}
                className="w-full rounded border border-slate-300 px-2 py-1"
              />
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-0.5">Rank Input Label</label>
              <input
                disabled={!canManage}
                value={branding.rank_input_label}
                onChange={(e) => setBranding((b) => ({ ...b, rank_input_label: e.target.value }))}
                className="w-full rounded border border-slate-300 px-2 py-1"
              />
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-0.5">Estimator Disclaimer</label>
              <textarea
                disabled={!canManage}
                rows={2}
                value={branding.estimator_disclaimer}
                onChange={(e) => setBranding((b) => ({ ...b, estimator_disclaimer: e.target.value }))}
                className="w-full rounded border border-slate-300 px-2 py-1"
              />
            </div>
          </div>
        </div>
      </div>

      {canManage && (
        <div className="flex justify-end pt-1">
          <button
            type="button"
            disabled={saveMutation.isPending}
            onClick={() => saveMutation.mutate()}
            className="inline-flex items-center gap-1.5 rounded-md bg-indigo-600 px-4 py-2 font-bold text-white hover:bg-indigo-700 disabled:opacity-50"
          >
            <Save className="h-4 w-4" />
            {saveMutation.isPending ? 'Saving Admissions Masters...' : 'Save Admissions & Kiosk Masters'}
          </button>
        </div>
      )}
    </div>
  )
}
