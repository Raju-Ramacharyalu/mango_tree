import { useMemo, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { Award, Briefcase, ExternalLink, Printer, Search, ShieldCheck } from 'lucide-react'
import { supabase } from '@/services/supabase'
import { cn } from '@/utils/cn'
import { ACHIEVEMENT_CATEGORY_META, PO_SHORT_MAP, type AchievementCategoryCode } from './careerCopoHelpers'

interface PublicRecruiterPayload {
  found: boolean
  reason?: string
  institution?: {
    id: string
    name: string
    short_name: string | null
    university_affiliation: string | null
    logo_url: string | null
  }
  drive?: {
    drive_code: string
    company_name: string
    role_title: string
    drive_type: string
    ctc_lpa: number | null
    stipend_monthly: number | null
    location: string | null
    target_outcomes: string[]
    required_skills: string[]
    drive_date: string | null
  }
  candidates?: Array<{
    application_id: string
    usn: string
    full_name: string
    program_code: string
    program_name: string
    current_sem: number
    stage: string
    fit_score: number | null
    cgpa: number
    active_backlogs: number
    po_scores: Record<string, number>
    headline: string | null
    career_track: string
    skills: string[]
    github_url: string | null
    linkedin_url: string | null
    portfolio_url: string | null
    verified_achievements: Array<{
      category: AchievementCategoryCode
      semester_number: number
      title: string
      organization_or_platform: string | null
      role_or_outcome: string | null
      skills_used: string[]
      mapped_outcomes: string[]
      proof_url: string | null
      summary: string | null
    }>
  }>
}

export function RecruiterShortlistPage() {
  const [params] = useSearchParams()
  const token = (params.get('token') || '').trim()
  const [search, setSearch] = useState('')
  const [branchFilter, setBranchFilter] = useState('ALL')

  const { data, isLoading, error } = useQuery<PublicRecruiterPayload>({
    queryKey: ['public_recruiter_shortlist', token],
    enabled: Boolean(token),
    queryFn: async () => {
      const { data: res, error: rpcErr } = await supabase.rpc('get_public_recruiter_drive_shortlist', {
        p_share_token: token,
      })
      if (rpcErr) throw rpcErr
      return res as PublicRecruiterPayload
    },
  })

  const candidates = data?.candidates ?? []
  const branches = useMemo(
    () => Array.from(new Set(candidates.map((c) => c.program_code))).sort(),
    [candidates]
  )

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase()
    return candidates.filter((c) => {
      if (branchFilter !== 'ALL' && c.program_code !== branchFilter) return false
      if (!q) return true
      const hay = `${c.usn} ${c.full_name} ${c.program_code} ${c.headline ?? ''} ${c.skills.join(' ')}`.toLowerCase()
      return hay.includes(q)
    })
  }, [candidates, branchFilter, search])

  if (!token) {
    return (
      <div className="min-h-dvh bg-slate-50 flex items-center justify-center p-6">
        <div className="max-w-md rounded-2xl border border-slate-200 bg-white p-6 text-center space-y-2 shadow-sm">
          <Briefcase className="h-8 w-8 text-indigo-500 mx-auto" />
          <h1 className="text-base font-extrabold text-slate-900">Missing Recruiter Shortlist Token</h1>
          <p className="text-xs text-slate-500">
            Open the complete shortlist URL shared by the institution&apos;s Placement Office.
          </p>
        </div>
      </div>
    )
  }

  if (isLoading) {
    return (
      <div className="min-h-dvh bg-slate-50 flex items-center justify-center p-6 text-xs text-slate-500">
        Loading Institution-Verified CO–PO Recruiter Shortlist...
      </div>
    )
  }

  if (error || !data?.found || !data.drive || !data.institution) {
    return (
      <div className="min-h-dvh bg-slate-50 flex items-center justify-center p-6">
        <div className="max-w-md rounded-2xl border border-amber-200 bg-white p-6 text-center space-y-2 shadow-sm">
          <ShieldCheck className="h-8 w-8 text-amber-500 mx-auto" />
          <h1 className="text-base font-extrabold text-slate-900">Shortlist Link Unavailable</h1>
          <p className="text-xs text-slate-600">
            {(error as Error)?.message || data?.reason || 'This link has been disabled by the Placement Cell.'}
          </p>
        </div>
      </div>
    )
  }

  const { institution, drive } = data

  return (
    <div className="min-h-dvh bg-slate-50 py-6 px-4">
      <div className="max-w-5xl mx-auto space-y-5">
        {/* Branded Recruiter Header */}
        <div className="rounded-2xl mt-indigo-hero text-white p-6 shadow-md flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3.5">
            {institution.logo_url && (
              <div className="h-14 w-14 rounded-xl bg-white p-1.5 shrink-0 flex items-center justify-center">
                <img src={institution.logo_url} alt={institution.name} className="h-full w-full object-contain" />
              </div>
            )}
            <div>
              <p className="text-[11px] font-bold uppercase tracking-wider text-amber-300">
                {institution.name} · Verified CO–PO Talent Shortlist
              </p>
              <h1 className="text-xl font-extrabold mt-0.5">
                {drive.company_name} — {drive.role_title}
              </h1>
              <p className="text-xs text-indigo-100/85 mt-0.5">
                {drive.drive_code} · Target Outcomes: <strong>{drive.target_outcomes.join(', ')}</strong>
                {drive.required_skills.length > 0 ? ` · Skills: ${drive.required_skills.join(', ')}` : ''}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex items-center gap-1.5 rounded-xl bg-white/15 hover:bg-white/25 border border-white/20 px-3.5 py-2 text-xs font-bold text-white print:hidden"
          >
            <Printer className="h-3.5 w-3.5 text-amber-300" /> Print Shortlist
          </button>
        </div>

        {/* Filter Bar */}
        <div className="rounded-xl border border-slate-200 bg-white p-3.5 flex flex-wrap items-center justify-between gap-2 text-xs print:hidden">
          <div className="flex flex-wrap items-center gap-2 flex-1">
            <div className="relative flex-1 min-w-[200px] max-w-sm">
              <Search className="h-3.5 w-3.5 text-slate-400 absolute left-2.5 top-2" />
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search shortlisted candidate or skill..."
                className="w-full rounded-md border border-slate-300 pl-8 pr-3 py-1.5"
              />
            </div>
            <select
              value={branchFilter}
              onChange={(e) => setBranchFilter(e.target.value)}
              className="rounded-md border border-slate-300 bg-white px-2.5 py-1.5"
            >
              <option value="ALL">All Branches ({candidates.length})</option>
              {branches.map((b) => (
                <option key={b} value={b}>
                  {b}
                </option>
              ))}
            </select>
          </div>
          <span className="inline-flex items-center gap-1 font-bold text-emerald-800">
            <ShieldCheck className="h-4 w-4 text-emerald-600" />
            Showing {filtered.length} Institution-Verified Candidate(s)
          </span>
        </div>

        {/* Candidate Cards */}
        {filtered.length === 0 ? (
          <div className="rounded-xl border border-slate-200 bg-white p-10 text-center text-xs text-slate-500">
            No shortlisted candidates published yet for this drive.
          </div>
        ) : (
          <div className="space-y-4">
            {filtered.map((c, idx) => (
              <div
                key={c.application_id}
                className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs space-y-4 break-inside-avoid"
              >
                <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-100 pb-3">
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="rounded-full bg-[#1A1C4B] text-amber-300 px-2 py-0.5 text-[10px] font-extrabold">
                        #{idx + 1}
                      </span>
                      <h2 className="text-base font-extrabold text-slate-900">{c.full_name}</h2>
                      <span className="font-mono text-xs font-bold text-indigo-800">{c.usn}</span>
                      <span className="rounded-full bg-indigo-50 text-indigo-800 px-2 py-0.5 text-[10px] font-bold">
                        {c.program_code} · Sem {c.current_sem}
                      </span>
                    </div>
                    {c.headline && <p className="text-xs font-semibold text-indigo-900">{c.headline}</p>}
                    <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                      {c.skills.map((sk) => (
                        <span key={sk} className="rounded bg-slate-100 text-slate-800 px-2 py-0.5 text-[10px] font-semibold">
                          {sk}
                        </span>
                      ))}
                      {c.github_url && (
                        <a
                          href={c.github_url}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center gap-0.5 text-[10px] font-bold text-indigo-700 hover:underline ml-1"
                        >
                          GitHub <ExternalLink className="h-2.5 w-2.5" />
                        </a>
                      )}
                      {c.linkedin_url && (
                        <a
                          href={c.linkedin_url}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center gap-0.5 text-[10px] font-bold text-sky-700 hover:underline ml-1"
                        >
                          LinkedIn <ExternalLink className="h-2.5 w-2.5" />
                        </a>
                      )}
                    </div>
                  </div>

                  <div className="flex items-center gap-3 text-right">
                    {c.fit_score != null && (
                      <div className="rounded-xl bg-emerald-50 border border-emerald-200 px-3 py-1.5">
                        <p className="text-[9px] font-bold uppercase text-emerald-700">CO–PO Fit</p>
                        <p className="text-lg font-extrabold text-emerald-900">{c.fit_score}%</p>
                      </div>
                    )}
                    <div className="rounded-xl bg-slate-50 border border-slate-200 px-3 py-1.5">
                      <p className="text-[9px] font-bold uppercase text-slate-500">CGPA</p>
                      <p className="text-lg font-extrabold text-slate-900">
                        {c.cgpa > 0 ? c.cgpa.toFixed(2) : '—'}
                      </p>
                      <p className="text-[9px] text-slate-500">{c.active_backlogs} backlogs</p>
                    </div>
                  </div>
                </div>

                {/* Target PO Bars */}
                <div className="space-y-1.5">
                  <p className="text-[10px] font-bold uppercase tracking-wide text-slate-500">
                    Verified Coursework CO–PO Competency Profile
                  </p>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-[11px]">
                    {(drive.target_outcomes.length > 0 ? drive.target_outcomes : Object.keys(c.po_scores).slice(0, 6)).map(
                      (oc) => {
                        const val = Number(c.po_scores?.[oc] ?? 0)
                        return (
                          <div key={oc} className="rounded-lg bg-slate-50 border border-slate-200 p-2 space-y-1">
                            <div className="flex items-center justify-between">
                              <span className="font-bold text-slate-800">
                                {oc} · {PO_SHORT_MAP.get(oc) ?? ''}
                              </span>
                              <span className="font-mono font-extrabold text-indigo-900">
                                {val > 0 ? `${val}%` : '—'}
                              </span>
                            </div>
                            <div className="h-1.5 rounded-full bg-slate-200 overflow-hidden">
                              <div
                                className={cn(
                                  'h-full rounded-full',
                                  val >= 75 ? 'bg-emerald-600' : val >= 60 ? 'bg-indigo-600' : 'bg-amber-500'
                                )}
                                style={{ width: `${Math.min(100, Math.max(4, val))}%` }}
                              />
                            </div>
                          </div>
                        )
                      }
                    )}
                  </div>
                </div>

                {/* Verified Achievements Only */}
                {c.verified_achievements.length > 0 && (
                  <div className="space-y-1.5">
                    <p className="text-[10px] font-bold uppercase tracking-wide text-emerald-700 inline-flex items-center gap-1">
                      <Award className="h-3.5 w-3.5" /> Institution-Verified Projects, Internships &amp; Proofs ({c.verified_achievements.length})
                    </p>
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-2 text-xs">
                      {c.verified_achievements.map((a, i) => (
                        <div key={`${c.application_id}-${i}`} className="rounded-xl border border-emerald-200/80 bg-emerald-50/30 p-2.5 space-y-0.5">
                          <div className="flex items-center justify-between gap-1">
                            <span className="font-bold text-slate-900">{a.title}</span>
                            <span className="rounded bg-white border border-emerald-200 px-1.5 py-0.2 text-[9px] font-bold text-emerald-800 shrink-0">
                              S{a.semester_number} · {ACHIEVEMENT_CATEGORY_META[a.category]?.label ?? a.category}
                            </span>
                          </div>
                          {a.organization_or_platform && (
                            <p className="text-[10px] text-slate-600">{a.organization_or_platform}</p>
                          )}
                          {a.summary && <p className="text-[10px] text-slate-600">{a.summary}</p>}
                          {a.proof_url && (
                            <a
                              href={a.proof_url}
                              target="_blank"
                              rel="noreferrer"
                              className="inline-flex items-center gap-0.5 text-[10px] font-bold text-indigo-700 hover:underline"
                            >
                              View Proof <ExternalLink className="h-2.5 w-2.5" />
                            </a>
                          )}
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  )
}
