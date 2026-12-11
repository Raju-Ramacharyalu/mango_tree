import { getDefaultAcademicYear } from '@/utils/academicYear'
import { useEffect, useMemo, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { useMutation, useQuery } from '@tanstack/react-query'
import {
  AlertCircle,
  ArrowLeft,
  BellRing,
  Building2,
  Calculator,
  CheckCircle2,
  Clock,
  GraduationCap,
  RefreshCw,
  ShieldCheck,
  Sparkles,
} from 'lucide-react'
import { supabase } from '@/services/supabase'
import { cn } from '@/utils/cn'
import type { AdmissionDocumentsChecklist } from './types'
import { DOCUMENT_ITEMS } from './helpers'
import {
  COUNSELLING_ROUND_OPTIONS,
  KIOSK_LANE_META,
  type KioskCounsellingRound,
  type KioskTokenStatus,
  type KioskVisitLane,
} from './kioskHelpers'
import {
  ENTRY_QUALIFICATION_OPTIONS,
  getNormalizedQuotaOptions,
  normalizeAdmittingPrograms,
} from './programDisplay'
import { renderQrSvgString } from './qrSvg'
import { KioskCutoffEstimatorPanel } from './KioskCutoffEstimatorPanel'

interface PublicKioskContext {
  organization: { id: string; code: string; name: string } | null
  institutions: Array<{
    id: string
    code: string
    name: string
    short_name: string | null
    university_affiliation: string | null
    institution_type: string
    logo_url: string | null
    city: string | null
  }>
  programs: Array<{
    id: string
    institution_id: string
    code: string
    name: string
    program_level: string
  }>
  default_academic_year: string
}

interface ActiveKioskTokenPass {
  application_id: string
  application_no: string
  queue_token: string
  visit_lane: KioskVisitLane
  token_status: KioskTokenStatus
  assigned_counter: string | null
  waiting_ahead: number
  estimated_wait_mins: number
  target_institution_name: string
  target_institution_code: string
  full_name: string
  existing_reused?: boolean
}

const STORAGE_KEY = 'mt_admissions_kiosk_active_token_v1'

export function AdmissionsKioskPage() {
  const [searchParams] = useSearchParams()
  const orgParam = searchParams.get('org')?.trim() || null
  const instParam = searchParams.get('inst')?.trim() || null
  const roundParam = (searchParams.get('round')?.trim().toUpperCase() || null) as KioskCounsellingRound | null

  const [step, setStep] = useState<'LANE' | 'ESTIMATOR' | 'FORM' | 'PASS'>('LANE')
  const [lane, setLane] = useState<KioskVisitLane>('BLUE_EXPLORE')
  const [counsellingRound, setCounsellingRound] = useState<KioskCounsellingRound>(
    roundParam && COUNSELLING_ROUND_OPTIONS.some((r) => r.id === roundParam) ? roundParam : 'ROUND_1'
  )
  const [entryLevel, setEntryLevel] = useState<'UG_PUC' | 'UG_DIPLOMA' | 'PG_DEGREE'>('UG_PUC')
  const [targetInstitutionId, setTargetInstitutionId] = useState('')
  const [fullName, setFullName] = useState('')
  const [phone, setPhone] = useState('')
  const [email, setEmail] = useState('')
  const [parentPhone, setParentPhone] = useState('')
  const [city, setCity] = useState('')
  const [admissionQuota, setAdmissionQuota] = useState('CET')
  const [qualifyingPct, setQualifyingPct] = useState('')
  const [entranceRank, setEntranceRank] = useState('')
  const [preferredBranches, setPreferredBranches] = useState<string[]>([])
  const [docsChecklist, setDocsChecklist] = useState<AdmissionDocumentsChecklist>({})
  const [formError, setFormError] = useState<string | null>(null)
  const [tokenPass, setTokenPass] = useState<ActiveKioskTokenPass | null>(() => {
    try {
      const raw = window.localStorage.getItem(STORAGE_KEY)
      if (!raw) return null
      const parsed = JSON.parse(raw) as ActiveKioskTokenPass & { saved_date?: string }
      const today = new Date().toISOString().slice(0, 10)
      if (parsed.saved_date === today && parsed.application_id && parsed.queue_token) {
        return parsed
      }
    } catch {
      // ignore storage errors
    }
    return null
  })

  useEffect(() => {
    if (tokenPass && step !== 'PASS') {
      setStep('PASS')
    }
  }, [tokenPass, step])

  const { data: ctx, isLoading: loadingCtx, error: ctxError } = useQuery<PublicKioskContext>({
    queryKey: ['public_kiosk_context', orgParam, instParam],
    staleTime: 180_000,
    queryFn: async () => {
      const { data, error } = await supabase.rpc('get_public_kiosk_context', {
        p_org_code: orgParam,
        p_inst_code: instParam,
      })
      if (error) throw error
      return data as PublicKioskContext
    },
  })

  useEffect(() => {
    if (ctx && ctx.institutions.length > 0 && !targetInstitutionId) {
      setTargetInstitutionId(ctx.institutions[0].id)
      if (!city && ctx.institutions[0].city) setCity(ctx.institutions[0].city)
    }
  }, [ctx, targetInstitutionId, city])

  const selectedInst = useMemo(
    () => ctx?.institutions.find((i) => i.id === targetInstitutionId) ?? ctx?.institutions[0] ?? null,
    [ctx, targetInstitutionId]
  )

  const entryMeta = useMemo(
    () => ENTRY_QUALIFICATION_OPTIONS.find((e) => e.id === entryLevel) ?? ENTRY_QUALIFICATION_OPTIONS[0],
    [entryLevel]
  )

  const allNormalizedPrograms = useMemo(
    () =>
      normalizeAdmittingPrograms(
        (ctx?.programs ?? []).filter((p) => p.institution_id === selectedInst?.id)
      ),
    [ctx, selectedInst?.id]
  )

  const visiblePrograms = useMemo(() => {
    const byLevel = allNormalizedPrograms.filter((p) => p.level === entryMeta.targetLevel)
    return byLevel.length > 0 ? byLevel : allNormalizedPrograms
  }, [allNormalizedPrograms, entryMeta.targetLevel])

  const quotaOptions = useMemo(
    () => getNormalizedQuotaOptions(selectedInst, entryLevel),
    [selectedInst, entryLevel]
  )

  useEffect(() => {
    if (lane === 'AMBER_MANAGEMENT' && quotaOptions.some((q) => q.value === 'MANAGEMENT')) {
      setAdmissionQuota('MANAGEMENT')
    } else if (!quotaOptions.some((q) => q.value === admissionQuota)) {
      setAdmissionQuota(quotaOptions[0]?.value ?? 'MANAGEMENT')
    }
  }, [lane, quotaOptions, admissionQuota])

  useEffect(() => {
    const validCodes = new Set(visiblePrograms.map((p) => p.code))
    setPreferredBranches((prev) => prev.filter((c) => validCodes.has(c)))
  }, [visiblePrograms])

  const { data: liveStatus, refetch: refetchStatus } = useQuery({
    queryKey: ['public_kiosk_token_status', tokenPass?.application_id, tokenPass?.queue_token],
    enabled: step === 'PASS' && Boolean(tokenPass?.application_id && tokenPass?.queue_token),
    refetchInterval: 8000,
    queryFn: async () => {
      const { data, error } = await supabase.rpc('get_public_kiosk_token_status', {
        p_application_id: tokenPass!.application_id,
        p_queue_token: tokenPass!.queue_token,
      })
      if (error) throw error
      return data as {
        queue_token: string
        application_no: string
        visit_lane: KioskVisitLane
        token_status: KioskTokenStatus
        assigned_counter: string | null
        waiting_ahead: number
        estimated_wait_mins: number
        institution_name: string
      }
    },
  })

  const submitMutation = useMutation({
    mutationFn: async () => {
      if (!selectedInst) throw new Error('Select a college first.')
      const digits = phone.replace(/[^0-9]/g, '')
      if (!fullName.trim()) throw new Error('Please enter your full name.')
      if (digits.length < 10) throw new Error('Please enter a valid 10-digit mobile number.')

      const primaryProg = visiblePrograms.find((p) => p.code === preferredBranches[0]) ?? null

      const { data, error } = await supabase.rpc('submit_kiosk_enquiry_atomic', {
        p_target_institution_id: selectedInst.id,
        p_academic_year: ctx?.default_academic_year ?? getDefaultAcademicYear(),
        p_visit_lane: lane,
        p_counselling_round: counsellingRound,
        p_full_name: fullName.trim(),
        p_phone: phone.trim(),
        p_email: email.trim() || null,
        p_parent_phone: parentPhone.trim() || null,
        p_city: city.trim() || null,
        p_target_program_id: primaryProg?.id ?? null,
        p_target_program_code: primaryProg?.code ?? preferredBranches[0] ?? null,
        p_preferred_branches: preferredBranches,
        p_admission_quota: admissionQuota,
        p_qualifying_exam: entryMeta.qualifyingExam,
        p_qualifying_percentage: qualifyingPct ? Number(qualifyingPct) : null,
        p_entrance_rank: entranceRank.trim() || null,
        p_documents_checklist: docsChecklist,
      })
      if (error) throw error
      return data as ActiveKioskTokenPass
    },
    onSuccess: (res) => {
      setFormError(null)
      const pass: ActiveKioskTokenPass = {
        ...res,
        full_name: fullName.trim() || res.full_name,
      }
      setTokenPass(pass)
      setStep('PASS')
      try {
        window.localStorage.setItem(
          STORAGE_KEY,
          JSON.stringify({ ...pass, saved_date: new Date().toISOString().slice(0, 10) })
        )
      } catch {
        // ignore storage quota errors
      }
    },
    onError: (err) => {
      setFormError(err instanceof Error ? err.message : 'Unable to register right now. Please try again.')
    },
  })

  const toggleBranch = (code: string) => {
    setPreferredBranches((prev) => {
      if (prev.includes(code)) return prev.filter((c) => c !== code)
      if (prev.length >= 3) return [...prev.slice(1), code]
      return [...prev, code]
    })
  }

  const resetForNextVisitor = () => {
    try {
      window.localStorage.removeItem(STORAGE_KEY)
    } catch {
      // ignore
    }
    setTokenPass(null)
    setFullName('')
    setPhone('')
    setEmail('')
    setParentPhone('')
    setQualifyingPct('')
    setEntranceRank('')
    setPreferredBranches([])
    setDocsChecklist({})
    setFormError(null)
    setStep('LANE')
  }

  const effectiveStatus = liveStatus?.token_status ?? tokenPass?.token_status ?? 'WAITING'
  const effectiveCounter = liveStatus?.assigned_counter ?? tokenPass?.assigned_counter ?? null
  const effectiveAhead = liveStatus?.waiting_ahead ?? tokenPass?.waiting_ahead ?? 0
  const effectiveWait = liveStatus?.estimated_wait_mins ?? tokenPass?.estimated_wait_mins ?? 5
  const passQrSvg = useMemo(
    () => (tokenPass ? renderQrSvgString(`${tokenPass.queue_token}|${tokenPass.application_no}`, 170) : ''),
    [tokenPass]
  )

  return (
    <div className="min-h-screen bg-gradient-to-b from-indigo-950 via-slate-900 to-slate-950 py-5 px-3 sm:px-4">
      <div className="max-w-lg mx-auto space-y-4">
        <div className="rounded-2xl bg-white/10 backdrop-blur border border-white/15 p-4 text-white text-center space-y-1">
          <div className="inline-flex items-center gap-1.5 rounded-full bg-emerald-400/20 border border-emerald-300/30 px-3 py-0.5 text-[11px] font-bold text-emerald-200">
            <Sparkles className="h-3.5 w-3.5" /> Zero-Wait Self-Service Admissions Kiosk
          </div>
          <h1 className="text-lg sm:text-xl font-extrabold tracking-tight">
            {ctx?.organization?.name ?? selectedInst?.name ?? 'Admissions Welcome Desk'}
          </h1>
          <p className="text-xs text-indigo-200">
            {ctx && ctx.institutions.length > 1
              ? ctx.institutions.map((i) => i.short_name || i.name).join(' · ')
              : selectedInst?.university_affiliation ?? 'Register in 60 seconds · No Queue Waiting'}
          </p>
        </div>

        {loadingCtx && (
          <div className="rounded-2xl bg-white p-8 text-center text-sm text-slate-500">
            Loading live admissions desk...
          </div>
        )}

        {ctxError && (
          <div className="rounded-2xl bg-red-50 border border-red-200 p-5 text-xs text-red-700 flex items-center gap-2">
            <AlertCircle className="h-5 w-5 shrink-0" />
            Unable to load admissions kiosk. Please contact the reception helpdesk.
          </div>
        )}

        {!loadingCtx && ctx && step === 'LANE' && (
          <div className="rounded-2xl bg-white shadow-xl p-5 space-y-4">
            <div className="text-center space-y-1">
              <h2 className="text-base font-bold text-slate-900">Step 1 of 2: How can we help you today?</h2>
              <p className="text-xs text-slate-500">
                Tap your lane below to get routed directly to the right counselor counter.
              </p>
            </div>

            <div className="space-y-2.5">
              {(['GREEN_ALLOTTED', 'BLUE_EXPLORE', 'AMBER_MANAGEMENT'] as KioskVisitLane[]).map((laneId) => {
                const meta = KIOSK_LANE_META[laneId]
                return (
                  <button
                    key={laneId}
                    type="button"
                    onClick={() => {
                      setLane(laneId)
                      if (laneId === 'AMBER_MANAGEMENT') setCounsellingRound('DIRECT')
                      setStep('FORM')
                    }}
                    className={cn(
                      'w-full rounded-xl border-2 p-4 text-left transition flex items-start gap-3 active:scale-[0.99]',
                      meta.cardCls
                    )}
                  >
                    <span className="h-9 w-9 rounded-lg bg-white/90 border border-current/20 flex items-center justify-center font-black text-base shrink-0">
                      {meta.prefix}
                    </span>
                    <div className="min-w-0">
                      <p className="text-sm font-extrabold">{meta.title}</p>
                      <p className="text-xs opacity-80 mt-0.5 leading-snug">{meta.subtitle}</p>
                    </div>
                  </button>
                )
              })}
            </div>

            <button
              type="button"
              onClick={() => setStep('ESTIMATOR')}
              className="w-full rounded-xl border-2 border-indigo-200 bg-indigo-50/70 hover:bg-indigo-100/70 px-4 py-3 text-left flex items-center justify-between gap-3 transition"
            >
              <div className="flex items-center gap-3 min-w-0">
                <span className="h-9 w-9 rounded-lg bg-indigo-600 text-white flex items-center justify-center shrink-0">
                  <Calculator className="h-4 w-4" />
                </span>
                <div className="min-w-0">
                  <p className="text-xs font-extrabold text-indigo-950">
                    Entrance Cutoff &amp; Fee Estimator
                  </p>
                  <p className="text-[11px] text-indigo-800/80">
                    Enter your rank to check eligible branches &amp; Year-1 annual fees instantly
                  </p>
                </div>
              </div>
              <span className="text-xs font-extrabold text-indigo-700 shrink-0">Check →</span>
            </button>

            <p className="text-[11px] text-center text-slate-400">
              Takes under 60 seconds · Your token updates live on your phone and the Lobby TV.
            </p>
          </div>
        )}

        {!loadingCtx && ctx && selectedInst && step === 'ESTIMATOR' && (
          <KioskCutoffEstimatorPanel
            institutionId={selectedInst.id}
            institutionName={selectedInst.short_name || selectedInst.name}
            defaultAcademicYear={ctx.default_academic_year}
            onBack={() => setStep('LANE')}
            onProceedWithSelection={({ examType, quotaValue, rank, branchCode, isManagementRoute, entryLevel: selectedEntry }) => {
              setLane(isManagementRoute ? 'AMBER_MANAGEMENT' : 'BLUE_EXPLORE')
              if (selectedEntry) setEntryLevel(selectedEntry)
                else if (examType === 'PGCET' || examType === 'GATE_PG' || examType === 'CAT_MAT') setEntryLevel('PG_DEGREE')
              else if (examType === 'DCET') setEntryLevel('UG_DIPLOMA')
              else setEntryLevel('UG_PUC')
              setAdmissionQuota(quotaValue)
              setEntranceRank(rank)
              setPreferredBranches([branchCode])
              setStep('FORM')
            }}
          />
        )}

        {!loadingCtx && ctx && step === 'FORM' && (
          <form
            onSubmit={(e) => {
              e.preventDefault()
              submitMutation.mutate()
            }}
            className="rounded-2xl bg-white shadow-xl p-5 space-y-4 text-xs"
          >
            <div className="flex items-center justify-between gap-2 border-b border-slate-200 pb-3">
              <button
                type="button"
                onClick={() => setStep('LANE')}
                className="inline-flex items-center gap-1 text-slate-600 font-semibold hover:text-slate-900"
              >
                <ArrowLeft className="h-4 w-4" /> Change Lane
              </button>
              <span className={cn('rounded-full px-2.5 py-0.5 text-[11px] font-bold', KIOSK_LANE_META[lane].badgeCls)}>
                {KIOSK_LANE_META[lane].shortLabel}
              </span>
            </div>

            {formError && (
              <div className="rounded-lg bg-red-50 border border-red-200 p-2.5 text-red-700 flex items-center gap-2">
                <AlertCircle className="h-4 w-4 shrink-0" /> {formError}
              </div>
            )}

            {ctx.institutions.length > 1 && (
              <div className="space-y-1.5">
                <label className="block font-bold text-slate-800 flex items-center gap-1">
                  <Building2 className="h-3.5 w-3.5 text-indigo-600" /> Choose Target College *
                </label>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {ctx.institutions.map((inst) => (
                    <button
                      key={inst.id}
                      type="button"
                      onClick={() => {
                        setTargetInstitutionId(inst.id)
                        setPreferredBranches([])
                      }}
                      className={cn(
                        'rounded-lg border-2 p-2.5 text-left transition',
                        selectedInst?.id === inst.id
                          ? 'border-indigo-600 bg-indigo-50 text-indigo-950'
                          : 'border-slate-200 bg-white text-slate-700'
                      )}
                    >
                      <p className="font-bold text-xs">{inst.name}</p>
                      <p className="text-[10px] opacity-75 truncate">
                        {inst.university_affiliation || inst.institution_type}
                      </p>
                    </button>
                  ))}
                </div>
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="sm:col-span-2">
                <label className="block font-semibold text-slate-700 mb-1">Student Full Name *</label>
                <input
                  required
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  placeholder="As per 10th / SSLC Marks Card"
                  className="w-full rounded-lg border border-slate-300 px-3 py-2.5 text-sm"
                />
              </div>

              <div>
                <label className="block font-semibold text-slate-700 mb-1">Student Mobile *</label>
                <input
                  required
                  type="tel"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  placeholder="10-digit WhatsApp / Mobile"
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>

              <div>
                <label className="block font-semibold text-slate-700 mb-1">Parent Mobile</label>
                <input
                  type="tel"
                  value={parentPhone}
                  onChange={(e) => setParentPhone(e.target.value)}
                  placeholder="Optional"
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>

              <div className="sm:col-span-2">
                <label className="block font-semibold text-slate-700 mb-1">Applying For (Entry Level)</label>
                <select
                  value={entryLevel}
                  onChange={(e) => setEntryLevel(e.target.value as 'UG_PUC' | 'UG_DIPLOMA' | 'PG_DEGREE')}
                  className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 font-medium"
                >
                  {ENTRY_QUALIFICATION_OPTIONS.map((opt) => (
                    <option key={opt.id} value={opt.id}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block font-semibold text-slate-700 mb-1">Counselling Round</label>
                <select
                  value={counsellingRound}
                  onChange={(e) => setCounsellingRound(e.target.value as KioskCounsellingRound)}
                  className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2"
                >
                  {COUNSELLING_ROUND_OPTIONS.map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.label}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block font-semibold text-slate-700 mb-1">Admission Quota</label>
                <select
                  value={admissionQuota}
                  onChange={(e) => setAdmissionQuota(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2"
                >
                  {quotaOptions.map((q) => (
                    <option key={q.value} value={q.value}>
                      {q.label}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block font-semibold text-slate-700 mb-1">
                  {entryLevel === 'PG_DEGREE' ? 'Degree % / CGPA' : entryLevel === 'UG_DIPLOMA' ? 'Diploma %' : '12th / II PUC %'}
                </label>
                <input
                  type="number"
                  step="0.1"
                  min={0}
                  max={100}
                  value={qualifyingPct}
                  onChange={(e) => setQualifyingPct(e.target.value)}
                  placeholder="e.g. 84.5"
                  className="w-full rounded-lg border border-slate-300 px-3 py-2"
                />
              </div>

              <div>
                <label className="block font-semibold text-slate-700 mb-1">
                  Entrance Exam Rank / Score
                </label>
                <input
                  value={entranceRank}
                  onChange={(e) => setEntranceRank(e.target.value)}
                  placeholder="Optional rank"
                  className="w-full rounded-lg border border-slate-300 px-3 py-2"
                />
              </div>

              <div>
                <label className="block font-semibold text-slate-700 mb-1">Email (for Brochure / Receipt)</label>
                <input
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="student@email.com"
                  className="w-full rounded-lg border border-slate-300 px-3 py-2"
                />
              </div>

              <div>
                <label className="block font-semibold text-slate-700 mb-1">City / Town</label>
                <input
                  value={city}
                  onChange={(e) => setCity(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2"
                />
              </div>
            </div>

            {visiblePrograms.length > 0 && (
              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <label className="block font-bold text-slate-800 flex items-center gap-1">
                    <GraduationCap className="h-4 w-4 text-indigo-600" />
                    Preferred Courses / Branches (Select up to 3)
                  </label>
                  <span className="text-[10px] font-semibold text-indigo-700">
                    {preferredBranches.length}/3 selected
                  </span>
                </div>
                <div className="grid grid-cols-1 gap-1.5 max-h-56 overflow-y-auto pr-0.5">
                  {visiblePrograms.map((p) => {
                    const rankIdx = preferredBranches.indexOf(p.code)
                    const active = rankIdx !== -1
                    return (
                      <button
                        key={p.id}
                        type="button"
                        onClick={() => toggleBranch(p.code)}
                        className={cn(
                          'w-full rounded-lg px-3 py-2 text-left border transition flex items-center justify-between gap-2',
                          active
                            ? 'bg-indigo-600 text-white border-indigo-600 shadow-xs'
                            : 'bg-slate-50 text-slate-800 border-slate-200 hover:bg-slate-100'
                        )}
                      >
                        <div className="min-w-0">
                          <p className="text-xs font-bold leading-snug">{p.displayName}</p>
                        </div>
                        <span
                          className={cn(
                            'rounded-full px-2 py-0.5 text-[10px] font-extrabold shrink-0',
                            active ? 'bg-white text-indigo-700' : 'bg-white border border-slate-300 text-slate-600'
                          )}
                        >
                          {active ? `Choice #${rankIdx + 1}` : p.shortTag}
                        </span>
                      </button>
                    )
                  })}
                </div>
              </div>
            )}

            {lane === 'GREEN_ALLOTTED' && (
              <div className="rounded-xl border border-emerald-200 bg-emerald-50/50 p-3 space-y-2">
                <p className="font-bold text-emerald-950 flex items-center gap-1">
                  <ShieldCheck className="h-4 w-4 text-emerald-600" />
                  Pre-Desk Document Self-Check (Tick originals you have today)
                </p>
                <div className="grid grid-cols-2 gap-1.5">
                  {DOCUMENT_ITEMS.map((item) => (
                    <label
                      key={item.key}
                      className="flex items-center gap-1.5 rounded bg-white border border-emerald-200 px-2 py-1.5 text-[11px]"
                    >
                      <input
                        type="checkbox"
                        checked={Boolean(docsChecklist[item.key])}
                        onChange={() =>
                          setDocsChecklist((prev) => ({ ...prev, [item.key]: !prev[item.key] }))
                        }
                        className="rounded text-emerald-600"
                      />
                      <span>{item.label}</span>
                    </label>
                  ))}
                </div>
              </div>
            )}

            <button
              type="submit"
              disabled={submitMutation.isPending}
              className="w-full rounded-xl bg-indigo-600 py-3 text-sm font-extrabold text-white shadow-md hover:bg-indigo-700 disabled:opacity-50"
            >
              {submitMutation.isPending ? 'Generating Your Token...' : 'Get My Instant Queue Token'}
            </button>
          </form>
        )}

        {step === 'PASS' && tokenPass && (
          <div className="rounded-2xl bg-white shadow-2xl overflow-hidden text-center">
            <div
              className={cn(
                'p-5 text-white space-y-1',
                effectiveStatus === 'CALLED'
                  ? 'bg-emerald-600'
                  : effectiveStatus === 'SERVED'
                    ? 'bg-slate-700'
                    : 'bg-indigo-700'
              )}
            >
              <p className="text-[11px] font-bold uppercase tracking-widest opacity-90">
                {effectiveStatus === 'CALLED'
                  ? 'YOUR TURN — PLEASE PROCEED TO COUNTER'
                  : effectiveStatus === 'SERVED'
                    ? 'SESSION COMPLETED'
                    : 'YOUR LIVE DIGITAL QUEUE TOKEN'}
              </p>
              <p className="text-5xl font-black tracking-wider font-mono">{tokenPass.queue_token}</p>
              <p className="text-xs font-semibold opacity-95">
                {tokenPass.target_institution_name} · App #{tokenPass.application_no}
              </p>
            </div>

            <div className="p-5 space-y-4">
              {effectiveStatus === 'CALLED' ? (
                <div className="rounded-xl bg-emerald-50 border-2 border-emerald-400 p-3.5 text-emerald-950 space-y-1">
                  <p className="text-sm font-extrabold flex items-center justify-center gap-1.5">
                    <BellRing className="h-5 w-5 text-emerald-600 animate-bounce" />
                    Proceed to {effectiveCounter || 'Admissions Counter'}
                  </p>
                  <p className="text-xs">Show this QR pass to the counselor — your details are already on screen.</p>
                </div>
              ) : effectiveStatus === 'SERVED' ? (
                <div className="rounded-xl bg-slate-100 border border-slate-300 p-3.5 text-slate-800 space-y-1">
                  <p className="text-sm font-bold flex items-center justify-center gap-1.5">
                    <CheckCircle2 className="h-5 w-5 text-emerald-600" /> Thank you for visiting!
                  </p>
                  <p className="text-xs">Keep Application #{tokenPass.application_no} for future reference.</p>
                </div>
              ) : (
                <div className="grid grid-cols-2 gap-2.5 text-xs">
                  <div className="rounded-xl bg-slate-50 border border-slate-200 p-3">
                    <p className="text-slate-500">Ahead in Queue</p>
                    <p className="text-2xl font-extrabold text-slate-900 mt-0.5">{effectiveAhead}</p>
                  </div>
                  <div className="rounded-xl bg-slate-50 border border-slate-200 p-3">
                    <p className="text-slate-500 flex items-center justify-center gap-1">
                      <Clock className="h-3.5 w-3.5" /> Est. Wait
                    </p>
                    <p className="text-2xl font-extrabold text-indigo-700 mt-0.5">~{effectiveWait} min</p>
                  </div>
                </div>
              )}

              <div className="flex flex-col items-center gap-2">
                <div
                  className="rounded-xl border-2 border-slate-200 p-2.5 bg-white inline-block"
                  dangerouslySetInnerHTML={{ __html: passQrSvg }}
                />
                <span
                  className={cn(
                    'rounded-full px-3 py-1 text-[11px] font-bold',
                    KIOSK_LANE_META[tokenPass.visit_lane].badgeCls
                  )}
                >
                  {KIOSK_LANE_META[tokenPass.visit_lane].shortLabel}
                </span>
                {tokenPass.existing_reused && (
                  <p className="text-[11px] text-amber-700 font-medium">
                    Existing active token found for this mobile number today.
                  </p>
                )}
              </div>

              <div className="flex items-center justify-center gap-2 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => refetchStatus()}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                >
                  <RefreshCw className="h-3.5 w-3.5" /> Refresh Status
                </button>
                <button
                  type="button"
                  onClick={resetForNextVisitor}
                  className="rounded-lg bg-slate-900 px-3.5 py-2 text-xs font-semibold text-white hover:bg-slate-800"
                >
                  New Registration (Shared Tablet)
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  )
}
