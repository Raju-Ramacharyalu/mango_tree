import { useEffect, useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { Save, CheckCircle2, AlertTriangle, Plus, Trash2, SlidersHorizontal } from 'lucide-react'
import { useAppStore } from '@/app/useAppStore'
import { SchemeContextBar } from '@/components/SchemeContextBar'
import { useAcademicSchemeMatrix } from '@/services/schemeContext'
import {
  GENERIC_DEFAULT_POLICY,
  renderPolicyClause,
  saveInstitutionAcademicPolicy,
  useInstitutionPolicy,
  type ClassificationBand,
  type InstitutionAcademicPolicy,
} from '@/services/institutionPolicy'

interface Props {
  institutionId: string
  institutionName?: string
  canManage: boolean
}

export function AcademicPolicyTab({ institutionId, institutionName = 'Institution', canManage }: Props) {
  const queryClient = useQueryClient()
  const { activeAcademicYear, activeTerm } = useAppStore()
  const { data: livePolicy, isLoading } = useInstitutionPolicy(institutionId)
  const { data: schemeMatrixData } = useAcademicSchemeMatrix(institutionId, activeAcademicYear, activeTerm)

  const [affiliationLine, setAffiliationLine] = useState('')
  const [addressLines, setAddressLines] = useState('')
  const [websiteDomain, setWebsiteDomain] = useState('')
  const [supportEmail, setSupportEmail] = useState('')
  const [minAttPct, setMinAttPct] = useState('85')
  const [condAttPct, setCondAttPct] = useState('75')
  const [ugSeeMin, setUgSeeMin] = useState('18')
  const [ugTotMin, setUgTotMin] = useState('40')
  const [pgSeeMin, setPgSeeMin] = useState('20')
  const [pgTotMin, setPgTotMin] = useState('50')
  const [seeDivisor, setSeeDivisor] = useState('2')
  const [seeRounding, setSeeRounding] = useState<'CEIL' | 'ROUND' | 'FLOOR'>('CEIL')
  const [nonCreditGradesText, setNonCreditGradesText] = useState('PP, NP, EX')
  const [firstYearSemsText, setFirstYearSemsText] = useState('1, 2')
  const [bands, setBands] = useState<ClassificationBand[]>(GENERIC_DEFAULT_POLICY.classification_bands)
  const [clausesText, setClausesText] = useState('')
  const [notice, setNotice] = useState<string | null>(null)
  const [errorMsg, setErrorMsg] = useState<string | null>(null)

  useEffect(() => {
    if (!livePolicy) return
    setAffiliationLine(livePolicy.affiliation_line ?? '')
    setAddressLines(livePolicy.address_lines ?? '')
    setWebsiteDomain(livePolicy.website_domain ?? '')
    setSupportEmail(livePolicy.support_email ?? '')
    setMinAttPct(String(livePolicy.min_attendance_pct ?? 85))
    setCondAttPct(String(livePolicy.condonation_attendance_pct ?? 75))
    setUgSeeMin(String(livePolicy.ug_see_min_marks ?? 18))
    setUgTotMin(String(livePolicy.ug_total_min_marks ?? 40))
    setPgSeeMin(String(livePolicy.pg_see_min_marks ?? 20))
    setPgTotMin(String(livePolicy.pg_total_min_marks ?? 50))
    setSeeDivisor(String(livePolicy.see_scaling_divisor ?? 2))
    setSeeRounding(livePolicy.see_scaling_rounding ?? 'CEIL')
    setNonCreditGradesText((livePolicy.non_credit_grades ?? ['PP', 'NP', 'EX']).join(', '))
    setFirstYearSemsText((livePolicy.first_year_semesters ?? [1, 2]).join(', '))
    setBands(
      livePolicy.classification_bands?.length
        ? livePolicy.classification_bands
        : GENERIC_DEFAULT_POLICY.classification_bands
    )
    setClausesText((livePolicy.course_reg_undertaking_clauses ?? []).join('\n'))
  }, [livePolicy])

  const saveMutation = useMutation({
    mutationFn: async () => {
      const minAtt = Number(minAttPct)
      const condAtt = Number(condAttPct)
      if (Number.isNaN(minAtt) || minAtt < 0 || minAtt > 100) {
        throw new Error('Minimum Attendance % must be between 0 and 100.')
      }
      if (Number.isNaN(condAtt) || condAtt < 0 || condAtt > minAtt) {
        throw new Error('Condonation Cutoff % must be between 0 and Minimum Attendance %.')
      }
      const divisor = Number(seeDivisor)
      if (Number.isNaN(divisor) || divisor < 0.5) {
        throw new Error('SEE Scaling Divisor must be >= 0.5 (e.g., 2 for 100->50, 1 for unscaled).')
      }

      const nonCredit = nonCreditGradesText
        .split(',')
        .map((s) => s.trim().toUpperCase())
        .filter(Boolean)
      const firstYearSems = firstYearSemsText
        .split(',')
        .map((s) => Number(s.trim()))
        .filter((n) => Number.isInteger(n) && n >= 1 && n <= 8)
      const clauses = clausesText
        .split(/\r?\n/)
        .map((l) => l.trim())
        .filter(Boolean)
      const cleanBands = bands
        .map((b) => ({
          code: b.code.trim().toUpperCase(),
          label: b.label.trim(),
          min_percentage: Number(b.min_percentage) || 0,
        }))
        .filter((b) => b.code && b.label)
        .sort((a, b) => b.min_percentage - a.min_percentage)

      const payload: Partial<InstitutionAcademicPolicy> = {
        affiliation_line: affiliationLine.trim(),
        address_lines: addressLines.trim(),
        website_domain: websiteDomain.trim(),
        support_email: supportEmail.trim(),
        min_attendance_pct: minAtt,
        condonation_attendance_pct: condAtt,
        ug_see_min_marks: Math.max(0, Number(ugSeeMin) || 0),
        ug_total_min_marks: Math.max(0, Number(ugTotMin) || 0),
        pg_see_min_marks: Math.max(0, Number(pgSeeMin) || 0),
        pg_total_min_marks: Math.max(0, Number(pgTotMin) || 0),
        see_scaling_divisor: divisor,
        see_scaling_rounding: seeRounding,
        non_credit_grades: nonCredit.length > 0 ? nonCredit : ['PP', 'NP', 'EX'],
        first_year_semesters: firstYearSems.length > 0 ? firstYearSems : [1, 2],
        classification_bands: cleanBands.length > 0 ? cleanBands : GENERIC_DEFAULT_POLICY.classification_bands,
        course_reg_undertaking_clauses:
          clauses.length > 0 ? clauses : GENERIC_DEFAULT_POLICY.course_reg_undertaking_clauses,
      }

      return saveInstitutionAcademicPolicy(institutionId, payload)
    },
    onSuccess: () => {
      setErrorMsg(null)
      setNotice('Academic & Examination Policy saved. All portals, prints, attendance checks, and ledgers now use these rules.')
      queryClient.invalidateQueries({ queryKey: ['institution_academic_policy', institutionId] })
    },
    onError: (err) => setErrorMsg(err instanceof Error ? err.message : 'Failed to save policy'),
  })

  if (isLoading && !livePolicy) {
    return <div className="py-8 text-center text-xs text-slate-500">Loading institution policy...</div>
  }

  const previewClauses = clausesText
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean)
    .map((c) =>
      renderPolicyClause(c, {
        institutionName,
        minAttendancePct: Number(minAttPct) || 85,
        condonationPct: Number(condAttPct) || 75,
      })
    )

  return (
    <div className="space-y-5 text-xs">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-sm font-bold text-slate-900 flex items-center gap-1.5">
            <SlidersHorizontal className="h-4 w-4 text-indigo-600" />
            Tenant Academic, Examination &amp; Print Policy
          </h2>
          <p className="text-xs text-slate-500">
            Configure institution-specific affiliation text, attendance cutoffs, UG/PG pass thresholds, classification
            bands, and student undertaking clauses with zero code edits.
          </p>
        </div>
        {canManage && (
          <button
            type="button"
            disabled={saveMutation.isPending}
            onClick={() => saveMutation.mutate()}
            className="inline-flex items-center gap-1.5 rounded-md bg-indigo-600 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-700 disabled:opacity-40"
          >
            <Save className="h-3.5 w-3.5" />
            {saveMutation.isPending ? 'Saving Policy...' : 'Save Tenant Policy'}
          </button>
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

      <div className="rounded-lg border border-slate-200 bg-white p-4 space-y-3">
        <h3 className="font-bold text-slate-900 border-b border-slate-100 pb-2">
          1. Institutional Print Identity &amp; Return Address
        </h3>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          <div className="md:col-span-2">
            <label className="block font-semibold text-slate-700 mb-1">
              Affiliation / Accreditation Subtitle (Used on A3 Ledgers &amp; Official Prints)
            </label>
            <input
              disabled={!canManage}
              value={affiliationLine}
              onChange={(e) => setAffiliationLine(e.target.value)}
              placeholder="e.g. An Autonomous Institution Affiliated to State University"
              className="w-full rounded-md border border-slate-300 px-3 py-1.5 disabled:bg-slate-50"
            />
          </div>
          <div className="md:col-span-2">
            <label className="block font-semibold text-slate-700 mb-1">
              COE Dispatch / Return Postal Address (Populates Envelope Labels)
            </label>
            <textarea
              rows={2}
              disabled={!canManage}
              value={addressLines}
              onChange={(e) => setAddressLines(e.target.value)}
              placeholder="Campus Road, City - Postal Code"
              className="w-full rounded-md border border-slate-300 px-3 py-1.5 disabled:bg-slate-50"
            />
          </div>
          <div>
            <label className="block font-semibold text-slate-700 mb-1">
              Website Domain (Used on Temp ID Card Footer)
            </label>
            <input
              disabled={!canManage}
              value={websiteDomain}
              onChange={(e) => setWebsiteDomain(e.target.value)}
              placeholder="www.institution.edu"
              className="w-full rounded-md border border-slate-300 px-3 py-1.5 disabled:bg-slate-50"
            />
          </div>
          <div>
            <label className="block font-semibold text-slate-700 mb-1">COE / Examination Support Email</label>
            <input
              disabled={!canManage}
              value={supportEmail}
              onChange={(e) => setSupportEmail(e.target.value)}
              placeholder="coe@institution.edu"
              className="w-full rounded-md border border-slate-300 px-3 py-1.5 disabled:bg-slate-50"
            />
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="rounded-lg border border-slate-200 bg-white p-4 space-y-3">
          <h3 className="font-bold text-slate-900 border-b border-slate-100 pb-2">
            2. Attendance Eligibility &amp; Academic Scope
          </h3>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Minimum Safe Attendance (%)</label>
              <input
                type="number"
                min={0}
                max={100}
                disabled={!canManage}
                value={minAttPct}
                onChange={(e) => setMinAttPct(e.target.value)}
                className="w-full rounded-md border border-slate-300 px-2.5 py-1.5 font-mono disabled:bg-slate-50"
              />
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Condonation Cutoff (%)</label>
              <input
                type="number"
                min={0}
                max={100}
                disabled={!canManage}
                value={condAttPct}
                onChange={(e) => setCondAttPct(e.target.value)}
                className="w-full rounded-md border border-slate-300 px-2.5 py-1.5 font-mono disabled:bg-slate-50"
              />
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">First-Year Dean Semesters (CSV)</label>
              <input
                disabled={!canManage}
                value={firstYearSemsText}
                onChange={(e) => setFirstYearSemsText(e.target.value)}
                placeholder="1, 2"
                className="w-full rounded-md border border-slate-300 px-2.5 py-1.5 font-mono disabled:bg-slate-50"
              />
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Non-Credit Grade Codes (CSV)</label>
              <input
                disabled={!canManage}
                value={nonCreditGradesText}
                onChange={(e) => setNonCreditGradesText(e.target.value)}
                placeholder="PP, NP, EX"
                className="w-full rounded-md border border-slate-300 px-2.5 py-1.5 font-mono uppercase disabled:bg-slate-50"
              />
            </div>
          </div>
        </div>

        <div className="rounded-lg border border-slate-200 bg-white p-4 space-y-3">
          <h3 className="font-bold text-slate-900 border-b border-slate-100 pb-2">
            3. SEE Scaling &amp; UG / PG Pass Thresholds
          </h3>
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
            <div>
              <label className="block font-semibold text-slate-700 mb-1">UG Min SEE</label>
              <input
                type="number"
                min={0}
                disabled={!canManage}
                value={ugSeeMin}
                onChange={(e) => setUgSeeMin(e.target.value)}
                className="w-full rounded-md border border-slate-300 px-2.5 py-1.5 font-mono disabled:bg-slate-50"
              />
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">UG Min Total</label>
              <input
                type="number"
                min={0}
                disabled={!canManage}
                value={ugTotMin}
                onChange={(e) => setUgTotMin(e.target.value)}
                className="w-full rounded-md border border-slate-300 px-2.5 py-1.5 font-mono disabled:bg-slate-50"
              />
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Scaling Divisor</label>
              <input
                type="number"
                step="0.5"
                min={0.5}
                disabled={!canManage}
                value={seeDivisor}
                onChange={(e) => setSeeDivisor(e.target.value)}
                className="w-full rounded-md border border-slate-300 px-2.5 py-1.5 font-mono disabled:bg-slate-50"
              />
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">PG Min SEE</label>
              <input
                type="number"
                min={0}
                disabled={!canManage}
                value={pgSeeMin}
                onChange={(e) => setPgSeeMin(e.target.value)}
                className="w-full rounded-md border border-slate-300 px-2.5 py-1.5 font-mono disabled:bg-slate-50"
              />
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">PG Min Total</label>
              <input
                type="number"
                min={0}
                disabled={!canManage}
                value={pgTotMin}
                onChange={(e) => setPgTotMin(e.target.value)}
                className="w-full rounded-md border border-slate-300 px-2.5 py-1.5 font-mono disabled:bg-slate-50"
              />
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Scaling Rounding</label>
              <select
                disabled={!canManage}
                value={seeRounding}
                onChange={(e) => setSeeRounding(e.target.value as 'CEIL' | 'ROUND' | 'FLOOR')}
                className="w-full rounded-md border border-slate-300 bg-white px-2 py-1.5 disabled:bg-slate-50"
              >
                <option value="CEIL">CEIL (Round Up)</option>
                <option value="ROUND">ROUND (Nearest)</option>
                <option value="FLOOR">FLOOR (Round Down)</option>
              </select>
            </div>
          </div>
        </div>
      </div>

      <div className="rounded-lg border border-slate-200 bg-white p-4 space-y-3">
        <div className="flex items-center justify-between border-b border-slate-100 pb-2">
          <h3 className="font-bold text-slate-900">4. Result Classification Bands (A3 Ledgers &amp; Rank Lists)</h3>
          {canManage && (
            <button
              type="button"
              onClick={() => setBands((prev) => [...prev, { code: '', label: '', min_percentage: 40 }])}
              className="inline-flex items-center gap-1 rounded border border-indigo-200 bg-indigo-50 px-2.5 py-1 font-semibold text-indigo-800 hover:bg-indigo-100"
            >
              <Plus className="h-3 w-3" /> Add Band
            </button>
          )}
        </div>
        <div className="space-y-2">
          {bands.map((b, idx) => (
            <div key={idx} className="grid grid-cols-12 gap-2 items-center">
              <input
                disabled={!canManage}
                value={b.code}
                placeholder="Code (FCD)"
                onChange={(e) =>
                  setBands((prev) =>
                    prev.map((row, i) => (i === idx ? { ...row, code: e.target.value.toUpperCase() } : row))
                  )
                }
                className="col-span-3 sm:col-span-2 rounded border border-slate-300 px-2 py-1.5 font-mono uppercase disabled:bg-slate-50"
              />
              <input
                disabled={!canManage}
                value={b.label}
                placeholder="Class Label"
                onChange={(e) =>
                  setBands((prev) => prev.map((row, i) => (i === idx ? { ...row, label: e.target.value } : row)))
                }
                className="col-span-6 sm:col-span-7 rounded border border-slate-300 px-2.5 py-1.5 disabled:bg-slate-50"
              />
              <input
                type="number"
                min={0}
                max={100}
                disabled={!canManage}
                value={b.min_percentage}
                onChange={(e) =>
                  setBands((prev) =>
                    prev.map((row, i) => (i === idx ? { ...row, min_percentage: Number(e.target.value) } : row))
                  )
                }
                className="col-span-2 rounded border border-slate-300 px-2 py-1.5 font-mono text-center disabled:bg-slate-50"
              />
              {canManage && (
                <button
                  type="button"
                  onClick={() => setBands((prev) => prev.filter((_, i) => i !== idx))}
                  className="col-span-1 p-1.5 text-slate-400 hover:text-red-600 justify-self-center"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              )}
            </div>
          ))}
        </div>
      </div>

      <div className="space-y-2">
        <h3 className="font-bold text-slate-900 text-xs">
          5. Running Cohort-to-Scheme Matrix (AY {activeAcademicYear} · {activeTerm})
        </h3>
        <SchemeContextBar
          institutionId={institutionId}
          academicYear={activeAcademicYear}
          term={activeTerm}
          matrix={schemeMatrixData?.rows ?? []}
          isCustomSaved={Boolean(schemeMatrixData?.isCustomSaved)}
          canEdit={canManage}
          defaultExpanded={true}
        />
      </div>

      <div className="rounded-lg border border-slate-200 bg-white p-4 space-y-3">
        <h3 className="font-bold text-slate-900 border-b border-slate-100 pb-2">
          6. Course Registration Print Undertaking Clauses (1 per line)
        </h3>
        <p className="text-[11px] text-slate-500">
          Supports dynamic placeholders: <code>{'{{institution_name}}'}</code> and <code>{'{{min_attendance_pct}}'}</code>.
        </p>
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <textarea
            rows={5}
            disabled={!canManage}
            value={clausesText}
            onChange={(e) => setClausesText(e.target.value)}
            className="w-full rounded-md border border-slate-300 p-2.5 font-mono text-[11px] disabled:bg-slate-50"
          />
          <div className="rounded-md border border-slate-200 bg-slate-50 p-3 space-y-1.5">
            <p className="text-[10px] font-bold uppercase text-slate-500">Live Print Preview</p>
            {previewClauses.map((line, i) => (
              <p key={i} className="text-[11px] text-slate-800">
                &#9744; {line}
              </p>
            ))}
          </div>
        </div>
      </div>
    </div>
  )
}
