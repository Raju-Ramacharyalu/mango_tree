import { getDefaultAcademicYear } from '@/utils/academicYear'
import { useEffect, useMemo, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  AlertTriangle,
  Calculator,
  CheckCircle2,
  Plus,
  Sliders,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react'
import { supabase } from '@/services/supabase'
import {
  type CutoffBandRow,
  type CutoffCategoryCode,
  type CutoffExamType,
} from './cutoffEstimatorHelpers'
import { AdmissionsMastersPanel } from './AdmissionsMastersPanel'
import {
  normalizeAdmissionCode,
  resolveInstitutionAdmissionsMasters,
  type InstitutionAdmissionsMasters,
} from './admissionsMasterHelpers'

interface ProgramOption {
  id: string
  code: string
  name: string
  program_level: string
}

interface Props {
  institutionId: string
  institutionName: string
  academicYear: string
  canManage: boolean
  onClose: () => void
}

export function CutoffBandsModal({
  institutionId,
  institutionName,
  academicYear,
  canManage,
  onClose,
}: Props) {
  const queryClient = useQueryClient()
  const [ay, setAy] = useState(academicYear || getDefaultAcademicYear())
  const [modalTab, setModalTab] = useState<'CUTOFFS' | 'MASTERS'>('CUTOFFS')
  const [examFilter, setExamFilter] = useState<string>('ALL')
  const [showAdd, setShowAdd] = useState(false)
  const [progId, setProgId] = useState('')
  const [examType, setExamType] = useState<CutoffExamType>('')
  const [category, setCategory] = useState<CutoffCategoryCode>('')
  const [roundLabel, setRoundLabel] = useState('R2 Closing')
  const [openRank, setOpenRank] = useState('')
  const [closeRank, setCloseRank] = useState('')
  const [tuitionFee, setTuitionFee] = useState('')
  const [otherFee, setOtherFee] = useState('0')
  const [notice, setNotice] = useState<string | null>(null)
  const [errorMsg, setErrorMsg] = useState<string | null>(null)

  const { data: rawMasters } = useQuery<Partial<InstitutionAdmissionsMasters> | null>({
    queryKey: ['institution_admissions_masters', institutionId],
    enabled: Boolean(institutionId),
    staleTime: 120_000,
    queryFn: async () => {
      const { data, error } = await supabase
        .from('institution_admissions_masters')
        .select('*')
        .eq('institution_id', institutionId)
        .maybeSingle()
      if (error) return null
      return (data as Partial<InstitutionAdmissionsMasters> | null) ?? null
    },
  })

  const admissionsMasters = useMemo(() => resolveInstitutionAdmissionsMasters(rawMasters), [rawMasters])
  const isMastersPersisted = Boolean(rawMasters?.institution_id)
  const examOptions = useMemo(
    () =>
      admissionsMasters.entrance_exams_json.map((e) => ({
        id: e.code,
        label: e.label,
        quotaValue: e.quota_value,
      })),
    [admissionsMasters.entrance_exams_json]
  )
  const categoryOptions = useMemo(
    () => admissionsMasters.seat_categories_json.map((c) => ({ id: c.code, label: c.label })),
    [admissionsMasters.seat_categories_json]
  )

  useEffect(() => {
    if (examOptions.length > 0 && (!examType || (examType !== '__CUSTOM__' && !examOptions.some((o) => o.id === examType)))) {
      setExamType(examOptions[0].id)
    }
    if (categoryOptions.length > 0 && (!category || (category !== '__CUSTOM__' && !categoryOptions.some((c) => c.id === category)))) {
      setCategory(categoryOptions[0].id)
    }
  }, [examOptions, categoryOptions, examType, category])

  const { data: programs = [] } = useQuery<ProgramOption[]>({
    queryKey: ['cutoff_modal_programs', institutionId],
    enabled: Boolean(institutionId),
    queryFn: async () => {
      const { data, error } = await supabase
        .from('programs')
        .select('id, code, name, program_level')
        .eq('institution_id', institutionId)
        .eq('is_active', true)
        .is('deleted_at', null)
        .order('program_level')
        .order('code')
      if (error) throw error
      return (data ?? []) as ProgramOption[]
    },
  })

  const { data: rows = [], isLoading } = useQuery<CutoffBandRow[]>({
    queryKey: ['admission_cutoff_bands', institutionId, ay],
    enabled: Boolean(institutionId),
    queryFn: async () => {
      const { data, error } = await supabase.rpc('get_public_kiosk_cutoff_estimator', {
        p_institution_id: institutionId,
        p_academic_year: ay,
      })
      if (error) throw error
      return ((data as { cutoffs?: CutoffBandRow[] })?.cutoffs ?? []) as CutoffBandRow[]
    },
  })

  const invalidate = () => {
    queryClient.invalidateQueries({ queryKey: ['admission_cutoff_bands', institutionId] })
    queryClient.invalidateQueries({ queryKey: ['public_kiosk_cutoff_estimator', institutionId] })
  }

  const seedMutation = useMutation({
    mutationFn: async () => {
      const { data, error } = await supabase.rpc('seed_default_cutoff_bands_atomic', {
        p_institution_id: institutionId,
        p_academic_year: ay,
      })
      if (error) throw error
      return data as { inserted_count: number }
    },
    onSuccess: (res) => {
      setErrorMsg(null)
      setNotice(`Seeded ${res.inserted_count} reference cutoff band(s) for AY ${ay} using your active institution preset.`)
      invalidate()
    },
    onError: (err) => setErrorMsg(err instanceof Error ? err.message : 'Failed to seed cutoffs'),
  })

  const saveMutation = useMutation({
    mutationFn: async () => {
      const targetProg = progId || programs[0]?.id
      if (!targetProg) throw new Error('Select a program first.')
      const closing = parseInt(closeRank, 10)
      if (!Number.isFinite(closing) || closing <= 0) throw new Error('Enter a valid positive closing rank.')
      const opening = openRank.trim() ? parseInt(openRank, 10) : null
      const resolvedEx = normalizeAdmissionCode(examType)
      const resolvedCat = normalizeAdmissionCode(category)
      if (resolvedEx.length < 2) throw new Error('Select or enter a valid Entrance Exam code.')
      if (resolvedCat.length < 1) throw new Error('Select or enter a valid Category code.')

      const { error } = await supabase.from('admission_cutoff_bands').upsert(
        {
          institution_id: institutionId,
          academic_year: ay,
          program_id: targetProg,
          exam_type: normalizeAdmissionCode(examType),
          category_code: normalizeAdmissionCode(category),
          round_label: roundLabel.trim() || 'R2 Closing',
          opening_rank: opening && opening > 0 ? opening : null,
          closing_rank: closing,
          annual_tuition_fee: tuitionFee.trim() ? Number(tuitionFee) : null,
          annual_other_fee: otherFee.trim() ? Number(otherFee) : 0,
          is_active: true,
          updated_at: new Date().toISOString(),
        },
        { onConflict: 'institution_id,academic_year,program_id,exam_type,category_code' }
      )
      if (error) throw error
    },
    onSuccess: () => {
      setErrorMsg(null)
      setNotice('Saved cutoff band — live immediately on /kiosk Estimator.')
      setOpenRank('')
      setCloseRank('')
      setShowAdd(false)
      invalidate()
    },
    onError: (err) => setErrorMsg(err instanceof Error ? err.message : 'Failed to save cutoff band'),
  })

  const deleteMutation = useMutation({
    mutationFn: async (id: string) => {
      const { error } = await supabase
        .from('admission_cutoff_bands')
        .delete()
        .eq('id', id)
        .eq('institution_id', institutionId)
      if (error) throw error
    },
    onSuccess: invalidate,
    onError: (err) => setErrorMsg(err instanceof Error ? err.message : 'Delete failed'),
  })

  const filtered = useMemo(
    () => rows.filter((r) => examFilter === 'ALL' || r.exam_type === examFilter),
    [rows, examFilter]
  )

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-3 sm:p-4">
      <div className="w-full max-w-5xl max-h-[90vh] flex flex-col rounded-xl bg-white shadow-2xl border border-slate-200 text-xs overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-200 bg-slate-50 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-base font-bold text-slate-900 flex items-center gap-1.5">
              <Calculator className="h-4 w-4 text-indigo-600" />
              Entrance Cutoff & Fee Bands — {institutionName}
            </h3>
            <p className="text-xs text-slate-500">
              Drives the live Self-Service Kiosk Rank &amp; Fee Estimator (pulls official Year-1 fees from Fee
              Structures automatically, with optional override).
            </p>
          </div>
          <button type="button" onClick={onClose} className="p-1.5 rounded-md text-slate-500 hover:bg-slate-200">
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="px-5 pt-3 pb-2 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2 text-xs">
          <div className="inline-flex rounded-md border border-slate-300 bg-white p-0.5">
            <button
              type="button"
              onClick={() => setModalTab('CUTOFFS')}
              className={`rounded px-3 py-1.5 font-bold transition ${
                modalTab === 'CUTOFFS' ? 'bg-indigo-600 text-white' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Cutoff Bands ({rows.length})
            </button>
            <button
              type="button"
              onClick={() => setModalTab('MASTERS')}
              className={`inline-flex items-center gap-1 rounded px-3 py-1.5 font-bold transition ${
                modalTab === 'MASTERS' ? 'bg-indigo-600 text-white' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Sliders className="h-3.5 w-3.5" /> Admissions &amp; Kiosk Masters ({examOptions.length} Exams)
            </button>
          </div>
          {!isMastersPersisted && (
            <span className="rounded-full bg-amber-100 border border-amber-300 px-2.5 py-0.5 text-[10px] font-bold text-amber-900">
              Starter Preset Active — Customize in Masters Tab
            </span>
          )}
        </div>

        {modalTab === 'MASTERS' ? (
          <div className="p-5 overflow-y-auto flex-1">
            <AdmissionsMastersPanel
              institutionId={institutionId}
              masters={admissionsMasters}
              isPersisted={isMastersPersisted}
              canManage={canManage}
            />
          </div>
        ) : (


        <div className="p-4 space-y-3 overflow-y-auto flex-1">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <input
                value={ay}
                onChange={(e) => setAy(e.target.value)}
                className="w-24 rounded-md border border-slate-300 px-2.5 py-1.5 font-semibold"
              />
              <select
                value={examFilter}
                onChange={(e) => setExamFilter(e.target.value as 'ALL' | CutoffExamType)}
                className="rounded-md border border-slate-300 bg-white px-2.5 py-1.5 font-semibold"
              >
                <option value="ALL">All Exams ({rows.length})</option>
                {examOptions.map((o) => (
                  <option key={o.id} value={o.id}>
                    {o.id}
                  </option>
                ))}
              </select>
            </div>

            {canManage && (
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={seedMutation.isPending}
                  onClick={() => seedMutation.mutate()}
                  className="inline-flex items-center gap-1.5 rounded-md border border-indigo-300 bg-indigo-50 px-3 py-1.5 font-bold text-indigo-800 hover:bg-indigo-100 disabled:opacity-50"
                >
                  <Sparkles className="h-3.5 w-3.5" />
                  {seedMutation.isPending ? 'Seeding...' : 'Auto-Seed Reference Cutoffs'}
                </button>
                <button
                  type="button"
                  onClick={() => setShowAdd((v) => !v)}
                  className="inline-flex items-center gap-1.5 rounded-md bg-indigo-600 px-3 py-1.5 font-bold text-white hover:bg-indigo-700"
                >
                  <Plus className="h-3.5 w-3.5" /> Add / Update Cutoff
                </button>
              </div>
            )}
          </div>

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

          {showAdd && canManage && (
            <form
              onSubmit={(e) => {
                e.preventDefault()
                saveMutation.mutate()
              }}
              className="rounded-xl border border-indigo-200 bg-indigo-50/40 p-3.5 grid grid-cols-2 sm:grid-cols-4 gap-2.5"
            >
              <div className="col-span-2">
                <label className="block font-semibold text-slate-700 mb-1">Program *</label>
                <select
                  value={progId || programs[0]?.id || ''}
                  onChange={(e) => setProgId(e.target.value)}
                  className="w-full rounded border border-slate-300 bg-white px-2 py-1.5"
                >
                  {programs.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.code} — {p.name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Exam *</label>
                <select
                  value={examType}
                  onChange={(e) => setExamType(e.target.value as CutoffExamType)}
                  className="w-full rounded border border-slate-300 bg-white px-2 py-1.5"
                >
                  {examOptions.map((o) => (
                    <option key={o.id} value={o.id}>
                      {o.id}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Category *</label>
                <select
                  value={category}
                  onChange={(e) => setCategory(e.target.value as CutoffCategoryCode)}
                  className="w-full rounded border border-slate-300 bg-white px-2 py-1.5"
                >
                  {categoryOptions.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.id}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Closing Rank *</label>
                <input
                  required
                  type="number"
                  min={1}
                  value={closeRank}
                  onChange={(e) => setCloseRank(e.target.value)}
                  placeholder="e.g. 48000"
                  className="w-full rounded border border-slate-300 bg-white px-2 py-1.5 font-mono"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Round Label</label>
                <input
                  value={roundLabel}
                  onChange={(e) => setRoundLabel(e.target.value)}
                  className="w-full rounded border border-slate-300 bg-white px-2 py-1.5"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Indicative Tuition (₹, opt)</label>
                <input
                  type="number"
                  min={0}
                  value={tuitionFee}
                  onChange={(e) => setTuitionFee(e.target.value)}
                  placeholder="Auto from Fee Struct"
                  className="w-full rounded border border-slate-300 bg-white px-2 py-1.5 font-mono"
                />
              </div>
              <div className="flex items-end gap-1.5">
                <input
                  type="number"
                  min={0}
                  value={otherFee}
                  onChange={(e) => setOtherFee(e.target.value)}
                  placeholder="Other ₹"
                  title="Optional Other / University Fee"
                  className="w-20 rounded border border-slate-300 bg-white px-2 py-1.5 font-mono"
                />
                <button
                  type="submit"
                  disabled={saveMutation.isPending}
                  className="flex-1 rounded-md bg-indigo-600 px-3 py-1.5 font-bold text-white hover:bg-indigo-700"
                >
                  Save
                </button>
              </div>
            </form>
          )}

          <div className="rounded-lg border border-slate-200 overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                  <tr>
                    <th className="px-3 py-2">Program</th>
                    <th className="px-3 py-2">Exam / Cat</th>
                    <th className="px-3 py-2">Round</th>
                    <th className="px-3 py-2 text-right">Closing Rank</th>
                    <th className="px-3 py-2 text-right">Fee Override (₹)</th>
                    {canManage && <th className="px-3 py-2 text-right">Action</th>}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {isLoading ? (
                    <tr>
                      <td colSpan={6} className="px-4 py-8 text-center text-slate-500">
                        Loading cutoff bands...
                      </td>
                    </tr>
                  ) : filtered.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="px-4 py-8 text-center text-slate-500">
                        No cutoff bands saved for AY {ay} yet. Click <strong>Auto-Seed Reference Cutoffs</strong>{' '}
                        above to populate all open branches in one click.
                      </td>
                    </tr>
                  ) : (
                    filtered.map((r) => (
                      <tr key={r.id} className="hover:bg-slate-50">
                        <td className="px-3 py-2">
                          <span className="font-mono font-bold text-indigo-900">{r.program_code}</span>{' '}
                          <span className="text-slate-600">{r.program_name}</span>
                        </td>
                        <td className="px-3 py-2">
                          <span className="rounded bg-indigo-50 text-indigo-800 px-1.5 py-0.5 font-bold text-[10px]">
                            {r.exam_type}
                          </span>{' '}
                          <span className="rounded bg-slate-100 text-slate-700 px-1.5 py-0.5 font-semibold text-[10px]">
                            {r.category_code}
                          </span>
                        </td>
                        <td className="px-3 py-2 text-slate-600">{r.round_label}</td>
                        <td className="px-3 py-2 text-right font-mono font-bold text-slate-900">
                          {Number(r.closing_rank).toLocaleString('en-IN')}
                        </td>
                        <td className="px-3 py-2 text-right font-mono text-slate-600">
                          {r.annual_tuition_fee != null
                            ? `₹${(Number(r.annual_tuition_fee) + Number(r.annual_other_fee || 0)).toLocaleString('en-IN')}`
                            : 'Auto Fee Struct'}
                        </td>
                        {canManage && (
                          <td className="px-3 py-2 text-right">
                            <button
                              type="button"
                              onClick={() => deleteMutation.mutate(r.id)}
                              className="p-1 rounded border border-red-200 bg-red-50 text-red-700 hover:bg-red-100 inline-flex"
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
        )}
      </div>
    </div>
  )
}
