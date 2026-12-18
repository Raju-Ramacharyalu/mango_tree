import { useEffect, useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { Layers, Edit3, Plus, Trash2, Save, CheckCircle2, AlertTriangle, RotateCcw } from 'lucide-react'
import { supabase } from '@/services/supabase'
import { useAppStore } from '@/app/useAppStore'
import { OpenBookSelect } from '@/components/OpenBookSelect'
import { buildDefaultSchemeMatrix, type SchemeMatrixEntry } from '@/services/schemeContext'

interface Props {
  institutionId: string
  academicYear: string
  term: 'ODD' | 'EVEN'
  matrix: SchemeMatrixEntry[]
  isCustomSaved: boolean
  canEdit: boolean
  defaultExpanded?: boolean
}

const LEVEL_OPTIONS = [
  { value: 'UG', label: 'UG (Undergraduate)', folder: 'Program Levels' },
  { value: 'PG', label: 'PG (Postgraduate)', folder: 'Program Levels' },
  { value: 'DIPLOMA', label: 'Diploma', folder: 'Program Levels' },
]

export function SchemeContextBar({
  institutionId,
  academicYear,
  term,
  matrix,
  isCustomSaved,
  canEdit,
  defaultExpanded = false,
}: Props) {
  const queryClient = useQueryClient()
  const { session } = useAppStore()
  const [expanded, setExpanded] = useState(defaultExpanded)
  const [draftRows, setDraftRows] = useState<SchemeMatrixEntry[]>(matrix)
  const [notice, setNotice] = useState<string | null>(null)
  const [errorMsg, setErrorMsg] = useState<string | null>(null)

  useEffect(() => {
    setDraftRows(matrix)
  }, [matrix])

  const ugRows = matrix.filter((r) => r.program_level.toUpperCase() === 'UG')
  const pgRows = matrix.filter((r) => r.program_level.toUpperCase() === 'PG')
  const otherRows = matrix.filter(
    (r) => r.program_level.toUpperCase() !== 'UG' && r.program_level.toUpperCase() !== 'PG'
  )

  const saveMutation = useMutation({
    mutationFn: async () => {
      const cleaned = draftRows
        .map((r) => ({
          program_level: r.program_level.trim().toUpperCase() || 'UG',
          semester_number: Math.max(1, Math.min(16, Math.floor(Number(r.semester_number) || 1))),
          scheme_year: Math.max(10, Math.min(99, Math.floor(Number(r.scheme_year) || 26))),
          cohort_label: r.cohort_label.trim() || `20${Math.floor(Number(r.scheme_year) || 26)} Batch`,
        }))
        .filter((r) => r.semester_number >= 1 && r.scheme_year >= 10)

      if (cleaned.length === 0) {
        throw new Error('Add at least one running semester-to-scheme mapping.')
      }

      const seen = new Set<string>()
      for (const r of cleaned) {
        const key = `${r.program_level}:${r.semester_number}`
        if (seen.has(key)) {
          throw new Error(`Duplicate mapping for ${r.program_level} Sem ${r.semester_number}.`)
        }
        seen.add(key)
      }

      const { error: delErr } = await supabase
        .from('academic_scheme_matrix')
        .delete()
        .eq('institution_id', institutionId)
        .eq('academic_year', academicYear)
        .eq('term', term)
      if (delErr) throw delErr

      const uid = session?.user.id ?? null
      const { error: insErr } = await supabase.from('academic_scheme_matrix').insert(
        cleaned.map((r) => ({
          institution_id: institutionId,
          academic_year: academicYear,
          term,
          program_level: r.program_level,
          semester_number: r.semester_number,
          scheme_year: r.scheme_year,
          cohort_label: r.cohort_label,
          is_active: true,
          created_by: uid,
          updated_by: uid,
        }))
      )
      if (insErr) throw insErr
      return cleaned.length
    },
    onSuccess: (count) => {
      setErrorMsg(null)
      setNotice(`Saved ${count} running cohort-to-scheme mapping(s) for AY ${academicYear} (${term}).`)
      queryClient.invalidateQueries({ queryKey: ['academic_scheme_matrix', institutionId, academicYear, term] })
    },
    onError: (err) => {
      const msg = err instanceof Error ? err.message : 'Failed to save scheme context matrix.'
      if (msg.includes('academic_scheme_matrix')) {
        setErrorMsg(
          'Table academic_scheme_matrix not found. Please run supabase/migrations/0072_scheme_context_and_ay_boe_panels.sql in Supabase SQL Editor.'
        )
      } else {
        setErrorMsg(msg)
      }
    },
  })

  return (
    <div className="rounded-lg border border-indigo-200 bg-indigo-50/50 p-3 space-y-2.5 text-xs">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <span className="inline-flex items-center gap-1.5 font-bold text-indigo-950">
            <Layers className="h-3.5 w-3.5 text-indigo-600" />
            Running Scheme Context ({academicYear} · {term}):
          </span>
          {ugRows.length > 0 && (
            <span className="inline-flex flex-wrap items-center gap-1 rounded-md bg-white border border-indigo-200 px-2 py-0.5 text-[11px] font-medium text-slate-800">
              <strong className="text-indigo-700">UG:</strong>
              {ugRows.map((r) => `S${r.semester_number}→${r.scheme_year}S`).join(' · ')}
            </span>
          )}
          {pgRows.length > 0 && (
            <span className="inline-flex flex-wrap items-center gap-1 rounded-md bg-white border border-purple-200 px-2 py-0.5 text-[11px] font-medium text-slate-800">
              <strong className="text-purple-700">PG:</strong>
              {pgRows.map((r) => `S${r.semester_number}→${r.scheme_year}S`).join(' · ')}
            </span>
          )}
          {otherRows.length > 0 && (
            <span className="inline-flex flex-wrap items-center gap-1 rounded-md bg-white border border-slate-200 px-2 py-0.5 text-[11px] font-medium text-slate-800">
              {otherRows.map((r) => `${r.program_level} S${r.semester_number}→${r.scheme_year}S`).join(' · ')}
            </span>
          )}
          {!isCustomSaved && (
            <span className="rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-semibold text-amber-800">
              Auto-Default
            </span>
          )}
        </div>

        {canEdit && (
          <button
            type="button"
            onClick={() => setExpanded((v) => !v)}
            className="inline-flex items-center gap-1 rounded-md border border-indigo-300 bg-white px-2.5 py-1 text-[11px] font-semibold text-indigo-800 hover:bg-indigo-100"
          >
            <Edit3 className="h-3 w-3" />
            {expanded ? 'Hide Matrix Editor' : 'Edit Scheme Matrix'}
          </button>
        )}
      </div>

      {notice && (
        <div className="flex items-center gap-1.5 rounded bg-emerald-50 border border-emerald-200 px-2.5 py-1.5 text-[11px] text-emerald-800">
          <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-emerald-600" />
          {notice}
        </div>
      )}
      {errorMsg && (
        <div className="flex items-center gap-1.5 rounded bg-red-50 border border-red-200 px-2.5 py-1.5 text-[11px] text-red-700">
          <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-red-600" />
          {errorMsg}
        </div>
      )}

      {expanded && canEdit && (
        <div className="rounded-md border border-indigo-200 bg-white p-3 space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-[11px] text-slate-600">
              Define which <strong>Scheme Year</strong> each running semester follows in{' '}
              <strong>AY {academicYear} ({term})</strong>. BOS &amp; BOE dropdowns automatically filter to these active schemes.
            </p>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => setDraftRows(buildDefaultSchemeMatrix(academicYear, term))}
                className="inline-flex items-center gap-1 rounded border border-slate-300 bg-white px-2 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-50"
              >
                <RotateCcw className="h-3 w-3" /> Reset Defaults
              </button>
              <button
                type="button"
                onClick={() =>
                  setDraftRows((prev) => [
                    ...prev,
                    {
                      program_level: 'UG',
                      semester_number: term === 'EVEN' ? 2 : 1,
                      scheme_year: 26,
                      cohort_label: '2026 Batch',
                    },
                  ])
                }
                className="inline-flex items-center gap-1 rounded border border-indigo-200 bg-indigo-50 px-2 py-1 text-[11px] font-semibold text-indigo-800 hover:bg-indigo-100"
              >
                <Plus className="h-3 w-3" /> Add Row
              </button>
            </div>
          </div>

          <div className="space-y-1.5">
            <div className="grid grid-cols-12 gap-2 text-[10px] font-bold uppercase text-slate-500 px-1">
              <span className="col-span-3">Program Level</span>
              <span className="col-span-2">Running Sem</span>
              <span className="col-span-2">Active Scheme</span>
              <span className="col-span-4">Batch / Cohort Label</span>
              <span className="col-span-1 text-center">Del</span>
            </div>
            {draftRows.map((row, idx) => (
              <div key={idx} className="grid grid-cols-12 gap-2 items-center">
                <div className="col-span-3">
                  <OpenBookSelect
                    value={row.program_level}
                    onChange={(v) =>
                      v &&
                      setDraftRows((prev) =>
                        prev.map((item, i) => (i === idx ? { ...item, program_level: v } : item))
                      )
                    }
                    options={LEVEL_OPTIONS}
                    allowClear={false}
                    searchPlaceholder="Level..."
                  />
                </div>
                <input
                  type="number"
                  min={1}
                  max={16}
                  value={row.semester_number}
                  onChange={(e) =>
                    setDraftRows((prev) =>
                      prev.map((item, i) =>
                        i === idx ? { ...item, semester_number: Number(e.target.value) || 1 } : item
                      )
                    )
                  }
                  className="col-span-2 rounded border border-slate-300 px-2 py-1.5 font-mono text-center"
                />
                <input
                  type="number"
                  min={10}
                  max={99}
                  value={row.scheme_year}
                  onChange={(e) =>
                    setDraftRows((prev) =>
                      prev.map((item, i) =>
                        i === idx ? { ...item, scheme_year: Number(e.target.value) || 26 } : item
                      )
                    )
                  }
                  className="col-span-2 rounded border border-indigo-300 bg-indigo-50/40 px-2 py-1.5 font-mono font-bold text-center text-indigo-900"
                />
                <input
                  type="text"
                  value={row.cohort_label}
                  onChange={(e) =>
                    setDraftRows((prev) =>
                      prev.map((item, i) => (i === idx ? { ...item, cohort_label: e.target.value } : item))
                    )
                  }
                  placeholder="e.g. 2026 Admission Cohort"
                  className="col-span-4 rounded border border-slate-300 px-2.5 py-1.5"
                />
                <button
                  type="button"
                  onClick={() => setDraftRows((prev) => prev.filter((_, i) => i !== idx))}
                  className="col-span-1 p-1.5 text-slate-400 hover:text-red-600 justify-self-center"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
            ))}
          </div>

          <div className="flex justify-end pt-1">
            <button
              type="button"
              disabled={saveMutation.isPending}
              onClick={() => saveMutation.mutate()}
              className="inline-flex items-center gap-1.5 rounded-md bg-indigo-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-indigo-700 disabled:opacity-40"
            >
              <Save className="h-3.5 w-3.5" />
              {saveMutation.isPending ? 'Saving Matrix...' : `Save AY ${academicYear} (${term}) Matrix`}
            </button>
          </div>
        </div>
      )}
    </div>
  )
}
