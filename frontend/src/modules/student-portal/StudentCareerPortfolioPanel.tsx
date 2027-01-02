import { useEffect, useMemo, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  AlertTriangle,
  Award,
  Briefcase,
  CheckCircle2,
  ExternalLink,
  Layers,
  Plus,
  Printer,
  Save,
  ShieldCheck,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react'
import { supabase } from '@/services/supabase'
import { useAppStore } from '@/app/useAppStore'
import { cn } from '@/utils/cn'
import {
  ACHIEVEMENT_CATEGORY_META,
  CAREER_TRACK_OPTIONS,
  PO_OUTCOME_CATALOG,
  PO_SHORT_MAP,
  computePortfolioReadiness,
  computeRecruiterFitScore,
  parseCommaTags,
  type AchievementCategoryCode,
  type CareerTrackCode,
  type StudentCareerCopoResponse,
} from '@/modules/placements/careerCopoHelpers'
import { printStudentVerifiedTalentSheetPdf } from '@/modules/placements/studentTalentSheetPrint'

export function StudentCareerPortfolioPanel({
  institutionId,
  institutionName,
  previewUsn,
  signedPhotoUrl,
}: {
  institutionId: string
  institutionName: string
  previewUsn: string
  signedPhotoUrl: string | null
}) {
  const queryClient = useQueryClient()
  const session = useAppStore((s) => s.session)

  const [subTab, setSubTab] = useState<'COPO' | 'JOURNEY' | 'DRIVES'>('COPO')
  const [notice, setNotice] = useState<string | null>(null)
  const [errorMsg, setErrorMsg] = useState<string | null>(null)

  // Career Profile editor state
  const [profileOpen, setProfileOpen] = useState(false)
  const [headline, setHeadline] = useState('')
  const [careerTrack, setCareerTrack] = useState<CareerTrackCode>('UNDECIDED')
  const [skillsText, setSkillsText] = useState('')
  const [githubUrl, setGithubUrl] = useState('')
  const [linkedinUrl, setLinkedinUrl] = useState('')
  const [portfolioUrl, setPortfolioUrl] = useState('')
  const [openIntern, setOpenIntern] = useState(true)
  const [openPlace, setOpenPlace] = useState(true)

  // Achievement composer state
  const [achOpen, setAchOpen] = useState(false)
  const [achCat, setAchCat] = useState<AchievementCategoryCode>('PROJECT')
  const [achSem, setAchSem] = useState(1)
  const [achTitle, setAchTitle] = useState('')
  const [achOrg, setAchOrg] = useState('')
  const [achOutcome, setAchOutcome] = useState('')
  const [achSkills, setAchSkills] = useState('')
  const [achPos, setAchPos] = useState<string[]>(['PO2', 'PO3', 'PO5'])
  const [achProof, setAchProof] = useState('')
  const [achSummary, setAchSummary] = useState('')

  const { data, isLoading, error } = useQuery<StudentCareerCopoResponse>({
    queryKey: ['student_career_copo_profile', institutionId, previewUsn],
    enabled: Boolean(institutionId),
    queryFn: async () => {
      const { data: res, error: rpcErr } = await supabase.rpc('get_student_career_copo_profile', {
        p_institution_id: institutionId,
        p_student_id: null,
        p_preview_usn: previewUsn.trim() || null,
      })
      if (rpcErr) throw rpcErr
      return res as StudentCareerCopoResponse
    },
  })

  useEffect(() => {
    if (!data?.found || !data.student) return
    setAchSem(data.student.current_sem || 1)
    const cp = data.career_profile
    if (cp) {
      setHeadline(cp.headline ?? '')
      setCareerTrack(cp.career_track ?? 'UNDECIDED')
      setSkillsText((cp.skills ?? []).join(', '))
      setGithubUrl(cp.github_url ?? '')
      setLinkedinUrl(cp.linkedin_url ?? '')
      setPortfolioUrl(cp.portfolio_url ?? '')
      setOpenIntern(cp.open_to_internships ?? true)
      setOpenPlace(cp.open_to_placements ?? true)
    }
  }, [data])

  const stu = data?.student
  const acad = data?.academic_summary ?? {
    cgpa: 0,
    passed_courses: 0,
    active_backlogs: 0,
    courses_mapped_to_po: 0,
  }
  const cp = data?.career_profile
  const pos = data?.po_competencies ?? []
  const achievements = data?.achievements ?? []
  const openDrives = data?.open_drives ?? []
  const applications = data?.applications ?? []

  const poScoreMap = useMemo(() => {
    const m: Record<string, number> = {}
    for (const p of pos) m[p.outcome_code] = p.score_pct
    return m
  }, [pos])

  const verifiedCount = useMemo(
    () => achievements.filter((a) => a.verification_status === 'VERIFIED').length,
    [achievements]
  )
  const verifiedProjectsCount = useMemo(
    () => achievements.filter((a) => a.verification_status === 'VERIFIED' && a.category === 'PROJECT').length,
    [achievements]
  )

  const readiness = useMemo(
    () =>
      computePortfolioReadiness({
        hasHeadline: Boolean(cp?.headline?.trim()),
        skillsCount: (cp?.skills ?? []).length,
        hasExternalLink: Boolean(cp?.github_url || cp?.linkedin_url || cp?.portfolio_url),
        achievementsCount: achievements.length,
        verifiedCount,
        poCount: pos.length,
      }),
    [cp, achievements.length, verifiedCount, pos.length]
  )

  const invalidate = () => {
    queryClient.invalidateQueries({ queryKey: ['student_career_copo_profile', institutionId, previewUsn] })
  }

  const saveProfileMutation = useMutation({
    mutationFn: async () => {
      if (!stu) throw new Error('Student record not loaded.')
      const { error: upErr } = await supabase.from('student_career_profiles').upsert(
        {
          student_id: stu.id,
          institution_id: institutionId,
          headline: headline.trim() || null,
          career_track: careerTrack,
          skills: parseCommaTags(skillsText),
          github_url: githubUrl.trim() || null,
          linkedin_url: linkedinUrl.trim() || null,
          portfolio_url: portfolioUrl.trim() || null,
          open_to_internships: openIntern,
          open_to_placements: openPlace,
          updated_by: session?.user.id ?? null,
          updated_at: new Date().toISOString(),
        },
        { onConflict: 'student_id' }
      )
      if (upErr) throw upErr
    },
    onSuccess: () => {
      setErrorMsg(null)
      setNotice('Career profile updated.')
      setProfileOpen(false)
      invalidate()
    },
    onError: (e) => setErrorMsg(e instanceof Error ? e.message : 'Failed to save career profile'),
  })

  const addAchievementMutation = useMutation({
    mutationFn: async () => {
      if (!stu) throw new Error('Student record not loaded.')
      if (!achTitle.trim()) throw new Error('Title is required.')
      const { error: insErr } = await supabase.from('student_career_achievements').insert({
        institution_id: institutionId,
        student_id: stu.id,
        category: achCat,
        semester_number: Math.max(1, Math.min(12, Number(achSem) || 1)),
        title: achTitle.trim(),
        organization_or_platform: achOrg.trim() || null,
        role_or_outcome: achOutcome.trim() || null,
        skills_used: parseCommaTags(achSkills),
        mapped_outcomes: achPos,
        proof_url: achProof.trim() || null,
        summary: achSummary.trim() || null,
        verification_status: 'SELF_DECLARED',
        created_by: session?.user.id ?? null,
        updated_by: session?.user.id ?? null,
      })
      if (insErr) throw insErr
    },
    onSuccess: () => {
      setErrorMsg(null)
      setNotice('Achievement added to your living portfolio. Ask your mentor or Placement Cell to verify it.')
      setAchOpen(false)
      setAchTitle('')
      setAchOrg('')
      setAchOutcome('')
      setAchSkills('')
      setAchProof('')
      setAchSummary('')
      invalidate()
    },
    onError: (e) => setErrorMsg(e instanceof Error ? e.message : 'Failed to log achievement'),
  })

  const deleteAchievementMutation = useMutation({
    mutationFn: async (id: string) => {
      if (!stu) return
      const { error: dErr } = await supabase
        .from('student_career_achievements')
        .delete()
        .eq('id', id)
        .eq('student_id', stu.id)
      if (dErr) throw dErr
    },
    onSuccess: () => invalidate(),
    onError: (e) => setErrorMsg(e instanceof Error ? e.message : 'Could not delete entry'),
  })

  const applyDriveMutation = useMutation({
    mutationFn: async ({ driveId, fitScore }: { driveId: string; fitScore: number }) => {
      if (!stu) throw new Error('Student record not loaded.')
      const { error: aErr } = await supabase.from('placement_applications').insert({
        institution_id: institutionId,
        drive_id: driveId,
        student_id: stu.id,
        stage: 'APPLIED',
        fit_score_snapshot: fitScore,
        updated_by: session?.user.id ?? null,
      })
      if (aErr) throw aErr
    },
    onSuccess: () => {
      setErrorMsg(null)
      setNotice('Applied to campus drive with your verified CO-PO Talent Profile!')
      invalidate()
    },
    onError: (e) => setErrorMsg(e instanceof Error ? e.message : 'Could not apply to drive'),
  })

  const togglePoTag = (code: string) => {
    setAchPos((prev) => (prev.includes(code) ? prev.filter((x) => x !== code) : [...prev, code]))
  }

  if (isLoading) {
    return (
      <div className="rounded-2xl border border-amber-200/80 bg-white p-8 text-center text-xs text-slate-500">
        Computing your live CO-PO Competency Profile &amp; Career Portfolio...
      </div>
    )
  }

  if (error || !data?.found || !stu) {
    return (
      <div className="rounded-2xl border border-amber-200 bg-amber-50 p-6 text-center text-xs text-amber-900">
        {(error as Error)?.message || data?.reason || 'Career portfolio unavailable.'}
      </div>
    )
  }

  return (
    <div className="space-y-4 text-xs">
      {notice && (
        <div className="flex items-center justify-between gap-2 rounded-xl bg-emerald-50 border border-emerald-200 px-3.5 py-2 text-emerald-800">
          <span className="inline-flex items-center gap-1.5">
            <CheckCircle2 className="h-4 w-4 text-emerald-600 shrink-0" /> {notice}
          </span>
          <button type="button" onClick={() => setNotice(null)}>
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}
      {errorMsg && (
        <div className="flex items-center gap-2 rounded-xl bg-red-50 border border-red-200 px-3.5 py-2 text-red-700">
          <AlertTriangle className="h-4 w-4 shrink-0" /> {errorMsg}
        </div>
      )}

      {/* Living Portfolio Hero Card */}
      <div className="rounded-3xl bg-white border border-amber-200/80 p-4 shadow-xs space-y-3.5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="space-y-1 min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1 rounded-full bg-indigo-100 text-indigo-900 px-2.5 py-0.5 text-[10px] font-extrabold">
                <Sparkles className="h-3 w-3" /> Sem 1 → Sem 8 Verified Portfolio
              </span>
              <span className="rounded-full bg-emerald-50 border border-emerald-200 text-emerald-800 px-2 py-0.5 text-[10px] font-bold">
                Readiness {readiness.pct}%
              </span>
            </div>
            <h2 className="text-base font-extrabold text-[#1A1C4B]">
              {cp?.headline || 'Build Your Verified Engineering Competency Profile'}
            </h2>
            <p className="text-[11px] text-slate-600">
              {stu.full_name} · <span className="font-mono font-bold">{stu.registration_number}</span> ·{' '}
              {stu.program_code} Sem {stu.current_sem} · CGPA{' '}
              <strong>{acad.cgpa > 0 ? acad.cgpa.toFixed(2) : 'TBD'}</strong> · Backlogs:{' '}
              <strong>{acad.active_backlogs}</strong>
            </p>
          </div>
          <div className="flex flex-wrap gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setProfileOpen((v) => !v)}
              className="rounded-xl border border-indigo-200 bg-indigo-50 px-3 py-1.5 font-bold text-indigo-900 hover:bg-indigo-100"
            >
              {profileOpen ? 'Close Profile' : 'Edit Skills & Links'}
            </button>
            <button
              type="button"
              onClick={() =>
                void printStudentVerifiedTalentSheetPdf({
                  institutionId,
                  institutionName,
                  data,
                  signedPhotoUrl,
                })
              }
              className="inline-flex items-center gap-1.5 rounded-xl bg-[#1A1C4B] px-3.5 py-1.5 font-bold text-white hover:bg-indigo-900"
            >
              <Printer className="h-3.5 w-3.5 text-amber-300" />
              1-Page Talent Sheet PDF
            </button>
          </div>
        </div>

        {/* Readiness Progress Bar */}
        <div className="space-y-1">
          <div className="h-2 rounded-full bg-slate-100 overflow-hidden">
            <div
              className="h-full rounded-full bg-gradient-to-r from-indigo-600 via-teal-500 to-emerald-500 transition-all"
              style={{ width: `${Math.max(5, readiness.pct)}%` }}
            />
          </div>
          {readiness.nextTips.length > 0 && (
            <p className="text-[11px] text-slate-500">
              <strong>Next milestone:</strong> {readiness.nextTips[0]}
            </p>
          )}
        </div>

        {/* Skills & External Links Preview */}
        {(cp?.skills?.length || cp?.github_url || cp?.linkedin_url) ? (
          <div className="flex flex-wrap items-center gap-1.5 pt-1">
            {(cp?.skills ?? []).map((sk) => (
              <span
                key={sk}
                className="rounded-md bg-indigo-50 border border-indigo-200 px-2 py-0.5 text-[10px] font-bold text-indigo-900"
              >
                {sk}
              </span>
            ))}
            {cp?.github_url && (
              <a
                href={cp.github_url}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1 rounded-md bg-slate-100 px-2 py-0.5 text-[10px] font-semibold text-slate-700 hover:bg-slate-200"
              >
                GitHub <ExternalLink className="h-2.5 w-2.5" />
              </a>
            )}
            {cp?.linkedin_url && (
              <a
                href={cp.linkedin_url}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1 rounded-md bg-sky-50 px-2 py-0.5 text-[10px] font-semibold text-sky-800 hover:bg-sky-100"
              >
                LinkedIn <ExternalLink className="h-2.5 w-2.5" />
              </a>
            )}
          </div>
        ) : null}

        {/* Inline Career Profile Editor */}
        {profileOpen && (
          <div className="rounded-2xl border border-indigo-200 bg-indigo-50/40 p-3.5 space-y-3">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Career Headline</label>
                <input
                  value={headline}
                  onChange={(e) => setHeadline(e.target.value)}
                  placeholder="e.g., Embedded Systems & Python Developer"
                  className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Target Career Track</label>
                <select
                  value={careerTrack}
                  onChange={(e) => setCareerTrack(e.target.value as CareerTrackCode)}
                  className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5"
                >
                  {CAREER_TRACK_OPTIONS.map((o) => (
                    <option key={o.value} value={o.value}>
                      {o.label}
                    </option>
                  ))}
                </select>
              </div>
              <div className="sm:col-span-2">
                <label className="block font-semibold text-slate-700 mb-1">Technical Skills (comma-separated)</label>
                <input
                  value={skillsText}
                  onChange={(e) => setSkillsText(e.target.value)}
                  placeholder="e.g., Python, C++, React, Verilog, AutoCAD, SQL"
                  className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">GitHub URL</label>
                <input
                  value={githubUrl}
                  onChange={(e) => setGithubUrl(e.target.value)}
                  placeholder="https://github.com/username"
                  className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">LinkedIn URL</label>
                <input
                  value={linkedinUrl}
                  onChange={(e) => setLinkedinUrl(e.target.value)}
                  placeholder="https://linkedin.com/in/username"
                  className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="block font-semibold text-slate-700 mb-1">Portfolio / Live Demo URL</label>
                <input
                  value={portfolioUrl}
                  onChange={(e) => setPortfolioUrl(e.target.value)}
                  placeholder="https://..."
                  className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5"
                />
              </div>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap gap-3">
                <label className="inline-flex items-center gap-1.5 font-medium text-slate-700">
                  <input
                    type="checkbox"
                    checked={openIntern}
                    onChange={(e) => setOpenIntern(e.target.checked)}
                    className="rounded border-slate-300"
                  />
                  Open to Internships
                </label>
                <label className="inline-flex items-center gap-1.5 font-medium text-slate-700">
                  <input
                    type="checkbox"
                    checked={openPlace}
                    onChange={(e) => setOpenPlace(e.target.checked)}
                    className="rounded border-slate-300"
                  />
                  Open to Campus Placements
                </label>
              </div>
              <button
                type="button"
                disabled={saveProfileMutation.isPending}
                onClick={() => saveProfileMutation.mutate()}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#1A1C4B] px-3.5 py-1.5 font-bold text-white hover:bg-indigo-900 disabled:opacity-40"
              >
                <Save className="h-3.5 w-3.5 text-amber-300" />
                {saveProfileMutation.isPending ? 'Saving...' : 'Save Career Profile'}
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Sub-Tabs */}
      <div className="inline-flex flex-wrap rounded-xl border border-amber-200 bg-white p-1 gap-1 shadow-xs">
        <button
          type="button"
          onClick={() => setSubTab('COPO')}
          className={cn(
            'inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 font-bold transition',
            subTab === 'COPO' ? 'bg-[#1A1C4B] text-white' : 'text-slate-600 hover:bg-amber-50'
          )}
        >
          <Layers className="h-3.5 w-3.5" />
          CO–PO Competency Core ({pos.length})
        </button>
        <button
          type="button"
          onClick={() => setSubTab('JOURNEY')}
          className={cn(
            'inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 font-bold transition',
            subTab === 'JOURNEY' ? 'bg-[#1A1C4B] text-white' : 'text-slate-600 hover:bg-amber-50'
          )}
        >
          <Award className="h-3.5 w-3.5" />
          Projects &amp; Journey ({achievements.length})
        </button>
        <button
          type="button"
          onClick={() => setSubTab('DRIVES')}
          className={cn(
            'inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 font-bold transition',
            subTab === 'DRIVES' ? 'bg-[#1A1C4B] text-white' : 'text-slate-600 hover:bg-amber-50'
          )}
        >
          <Briefcase className="h-3.5 w-3.5" />
          Campus Drives ({openDrives.length})
        </button>
      </div>

      {/* TAB 1: AUTO-VERIFIED CO-PO COMPETENCY BARS */}
      {subTab === 'COPO' && (
        <div className="rounded-2xl border border-amber-200/80 bg-white p-4 shadow-xs space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-extrabold text-[#1A1C4B]">
                Live CO–PO &amp; PSO Competency Profile
              </h3>
              <p className="text-[11px] text-slate-500">
                Auto-computed from {acad.courses_mapped_to_po} mapped course(s) + {verifiedCount} institution-verified
                project/internship proof(s). Recruiters match you directly on these scores.
              </p>
            </div>
            <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 border border-emerald-200 px-2.5 py-0.5 text-[10px] font-bold text-emerald-800">
              <ShieldCheck className="h-3.5 w-3.5" /> Tamper-Proof
            </span>
          </div>

          {pos.length === 0 ? (
            <div className="rounded-xl border border-dashed border-slate-300 p-6 text-center text-slate-500 space-y-1.5">
              <p className="font-semibold text-slate-700">Your CO–PO Bars Will Grow Automatically</p>
              <p className="text-[11px]">
                As your CIE/SEE marks publish for CO–PO mapped courses — or as you log Projects &amp; Certifications
                tagged to POs under <strong>Projects &amp; Journey</strong> — your verified engineering competency profile appears here.
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
              {pos.map((p) => {
                const short = PO_SHORT_MAP.get(p.outcome_code) || p.outcome_code
                const barCls =
                  p.score_pct >= 75
                    ? 'bg-emerald-600'
                    : p.score_pct >= 60
                      ? 'bg-indigo-600'
                      : 'bg-amber-500'
                return (
                  <div key={p.outcome_code} className="rounded-xl border border-slate-200 bg-slate-50/70 p-3 space-y-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-bold text-slate-900">
                        <span className="font-mono text-indigo-900">{p.outcome_code}</span> · {short}
                      </span>
                      <span className="font-mono font-extrabold text-[#1A1C4B]">{p.score_pct}%</span>
                    </div>
                    <div className="h-2 rounded-full bg-slate-200 overflow-hidden">
                      <div
                        className={cn('h-full rounded-full', barCls)}
                        style={{ width: `${Math.min(100, Math.max(5, p.score_pct))}%` }}
                      />
                    </div>
                    <p className="text-[10px] text-slate-500">
                      Coursework: {p.academic_pct > 0 ? `${p.academic_pct}% (${p.courses_count} subj)` : 'Pending'} ·{' '}
                      Verified Proofs: <strong>{p.verified_evidence_count}</strong>
                    </p>
                  </div>
                )
              })}
            </div>
          )}
        </div>
      )}

      {/* TAB 2: LIVING JOURNEY LEDGER (SEM 1 -> SEM 8) */}
      {subTab === 'JOURNEY' && (
        <div className="rounded-2xl border border-amber-200/80 bg-white overflow-hidden shadow-xs">
          <div className="px-4 py-3 bg-[#FFFBF2] border-b border-amber-200/70 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-extrabold text-[#1A1C4B]">
                Projects, Internships, Certifications &amp; Hackathons ({achievements.length})
              </h3>
              <p className="text-[11px] text-slate-600">
                Build your portfolio semester by semester. Verified items carry an <strong>Institution Verified</strong> stamp for recruiters.
              </p>
            </div>
            <button
              type="button"
              onClick={() => {
                setErrorMsg(null)
                setAchOpen((v) => !v)
              }}
              className="inline-flex items-center gap-1.5 rounded-xl mt-mango-btn px-3.5 py-2 font-bold text-white"
            >
              <Plus className="h-3.5 w-3.5" /> Add Milestone
            </button>
          </div>

          {achOpen && (
            <div className="p-4 bg-indigo-50/40 border-b border-indigo-200 space-y-3">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Category *</label>
                  <select
                    value={achCat}
                    onChange={(e) => {
                      const next = e.target.value as AchievementCategoryCode
                      setAchCat(next)
                      setAchPos(ACHIEVEMENT_CATEGORY_META[next].defaultOutcomes)
                    }}
                    className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5"
                  >
                    {(Object.keys(ACHIEVEMENT_CATEGORY_META) as AchievementCategoryCode[]).map((k) => (
                      <option key={k} value={k}>
                        {ACHIEVEMENT_CATEGORY_META[k].label}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Semester *</label>
                  <select
                    value={achSem}
                    onChange={(e) => setAchSem(Number(e.target.value))}
                    className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5"
                  >
                    {[1, 2, 3, 4, 5, 6, 7, 8].map((n) => (
                      <option key={n} value={n}>
                        Semester {n}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Organization / Platform</label>
                  <input
                    value={achOrg}
                    onChange={(e) => setAchOrg(e.target.value)}
                    placeholder="e.g., Bosch, NPTEL, SIH, College Lab"
                    className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="block font-semibold text-slate-700 mb-1">Title *</label>
                  <input
                    value={achTitle}
                    onChange={(e) => setAchTitle(e.target.value)}
                    placeholder="e.g., Smart Solar Microgrid Inverter Controller"
                    className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Role / Result</label>
                  <input
                    value={achOutcome}
                    onChange={(e) => setAchOutcome(e.target.value)}
                    placeholder="e.g., Team Lead · 1st Place / Elite Gold"
                    className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Tools / Skills Used</label>
                  <input
                    value={achSkills}
                    onChange={(e) => setAchSkills(e.target.value)}
                    placeholder="Python, ESP32, React, MATLAB"
                    className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="block font-semibold text-slate-700 mb-1">Proof / GitHub / Certificate URL</label>
                  <input
                    value={achProof}
                    onChange={(e) => setAchProof(e.target.value)}
                    placeholder="https://github.com/... or certificate link"
                    className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5"
                  />
                </div>
                <div className="sm:col-span-3">
                  <label className="block font-semibold text-slate-700 mb-1">
                    Brief Impact Summary (what you built &amp; measured)
                  </label>
                  <textarea
                    rows={2}
                    value={achSummary}
                    onChange={(e) => setAchSummary(e.target.value)}
                    placeholder="Describe the engineering problem solved and measurable outcome..."
                    className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5"
                  />
                </div>
                <div className="sm:col-span-3">
                  <label className="block font-semibold text-slate-700 mb-1">
                    Map to Program Outcomes (PO / PSO)
                  </label>
                  <div className="flex flex-wrap gap-1.5">
                    {PO_OUTCOME_CATALOG.map((po) => {
                      const active = achPos.includes(po.code)
                      return (
                        <button
                          key={po.code}
                          type="button"
                          onClick={() => togglePoTag(po.code)}
                          className={cn(
                            'rounded-full border px-2 py-0.5 text-[10px] font-bold transition',
                            active
                              ? 'bg-indigo-600 text-white border-indigo-600'
                              : 'bg-white text-slate-600 border-slate-300 hover:bg-slate-50'
                          )}
                        >
                          {po.code} · {po.short}
                        </button>
                      )
                    })}
                  </div>
                </div>
              </div>
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setAchOpen(false)}
                  className="rounded-lg border border-slate-300 bg-white px-3 py-1.5"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={addAchievementMutation.isPending || !achTitle.trim()}
                  onClick={() => addAchievementMutation.mutate()}
                  className="rounded-lg bg-[#1A1C4B] px-4 py-1.5 font-bold text-white hover:bg-indigo-900 disabled:opacity-40"
                >
                  {addAchievementMutation.isPending ? 'Saving...' : 'Add to Portfolio'}
                </button>
              </div>
            </div>
          )}

          <div className="divide-y divide-slate-100">
            {achievements.length === 0 ? (
              <p className="p-8 text-center text-slate-500">
                No milestones logged yet. Start from Semester 1 — log mini-projects, lab innovations, NPTEL certificates, or internships!
              </p>
            ) : (
              achievements.map((a) => {
                const meta = ACHIEVEMENT_CATEGORY_META[a.category] ?? {
                  label: a.category,
                  badgeCls: 'bg-slate-100 text-slate-700',
                }
                return (
                  <div key={a.id} className="p-4 flex flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="rounded bg-[#1A1C4B] text-amber-300 px-1.5 py-0.5 text-[10px] font-bold">
                          Sem {a.semester_number}
                        </span>
                        <span className={cn('rounded-full px-2 py-0.5 text-[10px] font-bold', meta.badgeCls)}>
                          {meta.label}
                        </span>
                        {a.mapped_outcomes.map((oc) => (
                          <span
                            key={oc}
                            className="rounded bg-indigo-50 text-indigo-800 px-1.5 py-0.2 text-[10px] font-mono font-bold"
                          >
                            {oc}
                          </span>
                        ))}
                      </div>
                      <p className="font-bold text-slate-900">
                        {a.title}
                        {a.organization_or_platform ? (
                          <span className="font-normal text-slate-600"> — {a.organization_or_platform}</span>
                        ) : null}
                      </p>
                      {a.role_or_outcome && <p className="text-[11px] font-semibold text-indigo-800">{a.role_or_outcome}</p>}
                      {a.summary && <p className="text-[11px] text-slate-600">{a.summary}</p>}
                      <div className="flex flex-wrap items-center gap-2 pt-0.5">
                        {a.skills_used.map((sk) => (
                          <span key={sk} className="rounded bg-slate-100 px-1.5 py-0.2 text-[10px] text-slate-700">
                            {sk}
                          </span>
                        ))}
                        {a.proof_url && (
                          <a
                            href={a.proof_url}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex items-center gap-0.5 text-[10px] font-bold text-indigo-700 hover:underline"
                          >
                            Proof Link <ExternalLink className="h-2.5 w-2.5" />
                          </a>
                        )}
                      </div>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <span
                        className={cn(
                          'rounded-full px-2.5 py-0.5 text-[10px] font-bold',
                          a.verification_status === 'VERIFIED'
                            ? 'bg-emerald-100 text-emerald-800'
                            : a.verification_status === 'NEEDS_INFO'
                              ? 'bg-amber-100 text-amber-900'
                              : 'bg-slate-100 text-slate-600'
                        )}
                      >
                        {a.verification_status === 'VERIFIED'
                          ? 'Verified'
                          : a.verification_status === 'NEEDS_INFO'
                            ? 'Needs Info'
                            : 'Self-Declared'}
                      </span>
                      {a.verification_status !== 'VERIFIED' && (
                        <button
                          type="button"
                          onClick={() => {
                            if (window.confirm('Remove this milestone from your portfolio?')) {
                              deleteAchievementMutation.mutate(a.id)
                            }
                          }}
                          className="p-1 rounded text-slate-400 hover:bg-red-50 hover:text-red-600"
                          title="Delete milestone"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                )
              })
            )}
          </div>
        </div>
      )}

      {/* TAB 3: ELIGIBLE CAMPUS DRIVES & APPLICATIONS */}
      {subTab === 'DRIVES' && (
        <div className="space-y-4">
          <div className="rounded-2xl border border-amber-200/80 bg-white overflow-hidden shadow-xs">
            <div className="px-4 py-3 bg-[#FFFBF2] border-b border-amber-200/70">
              <h3 className="text-sm font-extrabold text-[#1A1C4B]">
                Open Placement &amp; Internship Drives ({openDrives.length})
              </h3>
              <p className="text-[11px] text-slate-600">
                Each drive shows your live CO–PO Fit Score based on the recruiter&apos;s target outcomes and skills.
              </p>
            </div>
            <div className="divide-y divide-slate-100">
              {openDrives.length === 0 ? (
                <p className="p-8 text-center text-slate-500">
                  No open drives for {stu.program_code} Semester {stu.current_sem} right now. Keep building your CO–PO
                  portfolio and verified projects!
                </p>
              ) : (
                openDrives.map((d) => {
                  const fit = computeRecruiterFitScore({
                    poScores: poScoreMap,
                    targetOutcomes: d.target_outcomes,
                    studentSkills: cp?.skills ?? [],
                    requiredSkills: d.required_skills,
                    cgpa: acad.cgpa,
                    minCgpa: d.min_cgpa,
                    activeBacklogs: acad.active_backlogs,
                    maxBacklogs: d.max_active_backlogs,
                    verifiedProjects: verifiedProjectsCount,
                    minVerifiedProjects: d.min_verified_projects,
                    verifiedAchievements: verifiedCount,
                  })
                  return (
                    <div key={d.id} className="p-4 flex flex-wrap items-start justify-between gap-3">
                      <div className="space-y-1 min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="font-mono font-bold text-indigo-900">{d.drive_code}</span>
                          <span className="rounded-full bg-indigo-50 text-indigo-800 px-2 py-0.5 text-[10px] font-bold">
                            {d.drive_type.replace(/_/g, ' ')}
                          </span>
                          <span
                            className={cn(
                              'rounded-full px-2 py-0.5 text-[10px] font-extrabold',
                              fit.fitScore >= 75
                                ? 'bg-emerald-100 text-emerald-800'
                                : fit.fitScore >= 55
                                  ? 'bg-amber-100 text-amber-900'
                                  : 'bg-slate-100 text-slate-700'
                            )}
                          >
                            CO-PO Fit: {fit.fitScore}%
                          </span>
                        </div>
                        <p className="text-sm font-extrabold text-slate-900">
                          {d.company_name} — {d.role_title}
                        </p>
                        <p className="text-[11px] text-slate-600">
                          {[
                            d.ctc_lpa ? `₹${d.ctc_lpa} LPA` : null,
                            d.stipend_monthly ? `₹${d.stipend_monthly.toLocaleString('en-IN')}/mo` : null,
                            d.location,
                            `Min CGPA ${d.min_cgpa}`,
                            `Max Backlogs ${d.max_active_backlogs}`,
                          ]
                            .filter(Boolean)
                            .join(' · ')}
                        </p>
                        {d.target_outcomes.length > 0 && (
                          <p className="text-[10px] text-indigo-800 font-semibold">
                            Target Outcomes: {d.target_outcomes.join(', ')}
                            {d.required_skills.length > 0 ? ` · Skills: ${d.required_skills.join(', ')}` : ''}
                          </p>
                        )}
                        {!fit.isEligible && (
                          <p className="text-[10px] text-rose-700 font-semibold">
                            Eligibility gap: {fit.eligibilityGaps.join(' · ')}
                          </p>
                        )}
                      </div>
                      <div className="shrink-0">
                        {d.application_stage ? (
                          <span className="inline-block rounded-full bg-emerald-100 text-emerald-800 px-3 py-1 text-[11px] font-bold">
                            {d.application_stage}
                          </span>
                        ) : (
                          <button
                            type="button"
                            disabled={!fit.isEligible || applyDriveMutation.isPending}
                            onClick={() => applyDriveMutation.mutate({ driveId: d.id, fitScore: fit.fitScore })}
                            className="rounded-xl bg-[#1A1C4B] px-3.5 py-2 font-bold text-white hover:bg-indigo-900 disabled:opacity-40"
                          >
                            Apply with Verified Profile
                          </button>
                        )}
                      </div>
                    </div>
                  )
                })
              )}
            </div>
          </div>

          {applications.length > 0 && (
            <div className="rounded-2xl border border-slate-200 bg-white overflow-hidden">
              <div className="px-4 py-2.5 bg-slate-50 border-b border-slate-200 font-bold text-slate-900">
                My Drive Applications ({applications.length})
              </div>
              <div className="divide-y divide-slate-100">
                {applications.map((a) => (
                  <div key={a.id} className="px-4 py-2.5 flex items-center justify-between gap-2">
                    <div>
                      <p className="font-bold text-slate-900">
                        {a.company_name} — {a.role_title}
                      </p>
                      <p className="text-[10px] text-slate-500">
                        {a.drive_code} · Applied {a.applied_at.slice(0, 10)}
                        {a.ctc_lpa ? ` · ₹${a.ctc_lpa} LPA` : ''}
                      </p>
                    </div>
                    <span className="rounded-full bg-indigo-50 text-indigo-800 px-2.5 py-0.5 text-[10px] font-bold">
                      {a.stage}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  )
}
