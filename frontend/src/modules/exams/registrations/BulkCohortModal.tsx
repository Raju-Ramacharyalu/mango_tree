import { OpenBookSelect } from '@/components/OpenBookSelect'
import { useState } from 'react'
import { X } from 'lucide-react'
import type { ExamCycle } from '@/types/exams'
import type { BulkCohortPayload, PeriodOption, ProgramOption } from './helpers'

interface Props {
  cycle: ExamCycle
  programs: ProgramOption[]
  periods: PeriodOption[]
  isGenerating: boolean
  bulkNotice: string | null
  onClose: () => void
  onGenerate: (payload: BulkCohortPayload) => void
}

export function BulkCohortModal({
  cycle,
  programs,
  periods,
  isGenerating,
  bulkNotice,
  onClose,
  onGenerate,
}: Props) {
  const [bulkProgramId, setBulkProgramId] = useState('')
  const [bulkPeriodId, setBulkPeriodId] = useState('')
  const [bulkSchemeBatch, setBulkSchemeBatch] = useState('AUTO')
  const isRegularArrearOnly =
    cycle.cycle_type === 'REGULAR' && (cycle.fee_trigger_mode ?? 'ARREAR_ONLY') === 'ARREAR_ONLY'
  const [autoApproveRegular, setAutoApproveRegular] = useState(isRegularArrearOnly)

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
      <div className="w-full max-w-lg rounded-xl bg-white shadow-xl border border-slate-200 p-5 space-y-4">
        <div className="flex items-center justify-between border-b border-slate-200 pb-3">
          <div>
            <h3 className="text-base font-semibold text-slate-900">Batch Cohort Registrations</h3>
            <p className="text-xs text-slate-500">
              Register all ACTIVE students in a Program (or all cycle programs) &amp; Semester for {cycle.code}.
            </p>
          </div>
          <button type="button" onClick={onClose} className="p-1 text-slate-400 hover:text-slate-600">
            <X className="h-5 w-5" />
          </button>
        </div>

        {bulkNotice && (
          <div className="rounded-md bg-indigo-50 border border-indigo-200 px-3 py-2 text-xs text-indigo-800">
            {bulkNotice}
          </div>
        )}

        <div className="space-y-3">
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Program</label>
            <OpenBookSelect
              value={bulkProgramId}
              onChange={setBulkProgramId}
              options={[
                {
                  value: 'ALL_CYCLE_PROGRAMS',
                  label: 'All Eligible Programs in Cycle (Bulk All Branches)',
                  folder: 'Bulk Scope',
                  badge: cycle.program_level || 'ALL',
                  searchText: 'all eligible programs branches bulk',
                },
                ...programs
                .filter((p) => {
                  const levelOk =
                    !cycle.program_level ||
                    cycle.program_level === 'ALL' ||
                    p.program_level.toUpperCase() === cycle.program_level.toUpperCase()
                  const progOk =
                    !Array.isArray(cycle.target_program_ids) ||
                    cycle.target_program_ids.length === 0 ||
                    cycle.target_program_ids.includes(p.id)
                  return levelOk && progOk
                })
                .map((p) => ({
                  value: p.id,
                  label: `${p.code} — ${p.name}`,
                  folder: `${p.program_level} Programs`,
                  badge: p.program_level,
                  searchText: `${p.code} ${p.name} ${p.program_level}`.toLowerCase(),
                })),
              ]}
              placeholder="Select Program..."
              searchPlaceholder="Search program code or name..."
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Scheme Year Mapping</label>
            <OpenBookSelect
              value={bulkSchemeBatch}
              onChange={(v) => setBulkSchemeBatch(v || 'AUTO')}
              options={[
                { value: 'AUTO', label: 'Auto-Match Student Batch Scheme (Recommended)', folder: 'Scheme Mapping' },
                { value: '26', label: '26 Scheme (2026 Admission Cohort)', folder: 'Scheme Mapping' },
                { value: '25', label: '25 Scheme (2025 Admission Cohort)', folder: 'Scheme Mapping' },
                { value: '24', label: '24 Scheme (2024 Admission Cohort)', folder: 'Scheme Mapping' },
                { value: '22', label: '22 Scheme (NEP 2022 Cohort)', folder: 'Scheme Mapping' },
              ]}
              allowClear={false}
              searchPlaceholder="Select scheme..."
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Academic Period / Semester</label>
            <OpenBookSelect
              value={bulkPeriodId}
              onChange={setBulkPeriodId}
              options={periods
                .filter(
                  (per) =>
                    !Array.isArray(cycle.target_semesters) ||
                    cycle.target_semesters.length === 0 ||
                    cycle.target_semesters.includes(per.sequence_number)
                )
                .map((per) => ({
                  value: per.id,
                  label: `${per.code} — ${per.name}`,
                  folder: 'Academic Periods / Semesters',
                  searchText: `${per.code} ${per.name}`.toLowerCase(),
                }))}
              placeholder="Select Period..."
              searchPlaceholder="Search semester / period..."
            />
          </div>
          {cycle.cycle_type === 'REGULAR' && (
            <label className="flex items-start gap-2 rounded-lg border border-emerald-200 bg-emerald-50/70 p-2.5 text-xs text-emerald-950 cursor-pointer">
              <input
                type="checkbox"
                checked={autoApproveRegular}
                onChange={(e) => setAutoApproveRegular(e.target.checked)}
                className="mt-0.5 rounded border-emerald-400 text-emerald-600"
              />
              <span>
                <strong>Auto-Approve ₹0 Regular Registrations (APPROVED + WAIVED)</strong>
                <span className="block text-[11px] text-emerald-800/90">
                  {isRegularArrearOnly
                    ? 'Cycle is in Arrear-Fees-Only mode (Regular = ₹0). Students will be approved immediately with WAIVED fee status.'
                    : 'Only ₹0 Regular registrations are auto-approved; paid registrations stay DRAFT/PENDING.'}
                </span>
              </span>
            </label>
          )}
          <p className="text-[11px] text-slate-500">
            Already-registered students are skipped automatically. Phase-1 registered courses (or active curriculum
            courses) are attached with ONLINE &amp; AUDIT courses marked exempt.
          </p>
        </div>

        <div className="flex justify-end gap-2 pt-2 border-t border-slate-200">
          <button
            type="button"
            onClick={onClose}
            className="rounded-md border border-slate-300 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
          >
            Close
          </button>
          <button
            type="button"
            disabled={isGenerating}
            onClick={() =>
              onGenerate({
                programId: bulkProgramId,
                periodId: bulkPeriodId,
                schemeBatch: bulkSchemeBatch,
                autoApproveRegular,
              })
            }
            className="rounded-md bg-indigo-600 px-4 py-1.5 text-xs font-medium text-white hover:bg-indigo-700 disabled:opacity-50"
          >
            {isGenerating ? 'Generating...' : autoApproveRegular ? 'Generate & Auto-Approve Regulars' : 'Generate Cohort Drafts'}
          </button>
        </div>
      </div>
    </div>
  )
}
