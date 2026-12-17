import { OpenBookSelect } from '@/components/OpenBookSelect'
import { useState } from 'react'
import { X } from 'lucide-react'
import type { EvaluationPatternConfig, EvaluationRuleType } from '../evaluationPatterns'

interface Props {
  isSaving: boolean
  onClose: () => void
  onSave: (payload: EvaluationPatternConfig) => void
}

export function CustomPatternModal({ isSaving, onClose, onSave }: Props) {
  const [customName, setCustomName] = useState('')
  const [customCode, setCustomCode] = useState('')
  const [customRuleType, setCustomRuleType] = useState<EvaluationRuleType>('BEST_N_PLUS_MANDATORY')
  const [customTotalQ, setCustomTotalQ] = useState('8')
  const [customSubparts, setCustomSubparts] = useState('a,b,c')
  const [customPickN, setCustomPickN] = useState('4')
  const [customMandatory, setCustomMandatory] = useState('8')
  const [customPerQMax, setCustomPerQMax] = useState('20')
  const [customMaxRaw, setCustomMaxRaw] = useState('100')
  const [customScaleTo, setCustomScaleTo] = useState('50')

  const handleSubmit = () => {
    const code = customCode.trim().toUpperCase().replace(/[^A-Z0-9_]/g, '_')
    const name = customName.trim()
    const totalQ = customRuleType === 'DIRECT_OMR' ? 0 : Math.max(1, Math.min(20, Number(customTotalQ) || 8))
    const subparts =
      customRuleType === 'DIRECT_OMR'
        ? []
        : customSubparts
            .split(',')
            .map((x) => x.trim().toLowerCase())
            .filter(Boolean)
    const mandatory = customMandatory
      .split(',')
      .map((x) => Number(x.trim()))
      .filter((n) => !Number.isNaN(n) && n >= 1 && n <= totalQ)
    const mandSet = new Set(mandatory)
    const optional =
      customRuleType === 'BEST_N_PLUS_MANDATORY'
        ? Array.from({ length: totalQ }, (_, i) => i + 1).filter((q) => !mandSet.has(q))
        : []
    const pairs: Array<[number, number]> =
      customRuleType === 'PAIRED_OR'
        ? Array.from({ length: Math.floor(totalQ / 2) }, (_, idx) => [idx * 2 + 1, idx * 2 + 2])
        : []

    onSave({
      code,
      name,
      rule_type: customRuleType,
      total_questions: totalQ,
      subparts: subparts.length > 0 ? subparts : ['a', 'b', 'c'],
      or_pairs: pairs,
      optional_questions: optional,
      pick_best_n: customRuleType === 'BEST_N_PLUS_MANDATORY' ? Math.max(1, Number(customPickN) || 4) : 0,
      mandatory_questions: mandatory,
      per_question_max: Math.max(1, Number(customPerQMax) || 20),
      question_max_overrides: {},
      max_raw_marks: Math.max(1, Number(customMaxRaw) || 100),
      scale_to_marks: Math.max(1, Number(customScaleTo) || 50),
    })
  }

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
      <div className="bg-white rounded-xl border border-slate-200 shadow-lg w-full max-w-lg">
        <div className="px-4 py-3 border-b border-slate-200 flex items-center justify-between">
          <h3 className="text-sm font-semibold text-slate-900">Create Configurable QP Evaluation Pattern</h3>
          <button type="button" onClick={onClose} className="text-slate-400 hover:text-slate-600">
            <X className="h-4 w-4" />
          </button>
        </div>
        <div className="p-4 space-y-3 text-xs">
          <div className="grid grid-cols-3 gap-2.5">
            <div>
              <label className="block font-medium text-slate-700 mb-1">Code *</label>
              <input
                value={customCode}
                onChange={(e) => setCustomCode(e.target.value)}
                placeholder="MBA_8Q_Q8M"
                className="w-full rounded border border-slate-300 px-2 py-1.5 font-mono uppercase"
              />
            </div>
            <div className="col-span-2">
              <label className="block font-medium text-slate-700 mb-1">Display Name *</label>
              <input
                value={customName}
                onChange={(e) => setCustomName(e.target.value)}
                placeholder="MBA 8Q · Best 4 of Q1–Q7 + Q8 Case Study"
                className="w-full rounded border border-slate-300 px-2 py-1.5"
              />
            </div>
          </div>

          <div>
            <label className="block font-medium text-slate-700 mb-1">Scoring Rule</label>
            <OpenBookSelect
              value={customRuleType}
              onChange={(v) => v && setCustomRuleType(v as EvaluationRuleType)}
              options={[
                {
                  value: 'PAIRED_OR',
                  label: 'Paired Modules (OR) — e.g. Max(Q1,Q2) + Max(Q3,Q4)...',
                  folder: 'Scoring Rules',
                },
                {
                  value: 'BEST_N_PLUS_MANDATORY',
                  label: 'Best N Questions + Mandatory Question(s) — e.g. Q1–Q7 Best 4 + Q8 Mandatory',
                  folder: 'Scoring Rules',
                },
                { value: 'SUM_ALL', label: 'Sum All Questions', folder: 'Scoring Rules' },
                { value: 'DIRECT_OMR', label: 'Direct Score / OMR (No Question Grid)', folder: 'Scoring Rules' },
              ]}
              allowClear={false}
              searchPlaceholder="Select scoring rule..."
            />
          </div>

          {customRuleType !== 'DIRECT_OMR' && (
            <div className="grid grid-cols-3 gap-2.5">
              <div>
                <label className="block font-medium text-slate-700 mb-1">Total Questions</label>
                <input
                  type="number"
                  min={1}
                  max={20}
                  value={customTotalQ}
                  onChange={(e) => setCustomTotalQ(e.target.value)}
                  className="w-full rounded border border-slate-300 px-2 py-1.5"
                />
              </div>
              <div>
                <label className="block font-medium text-slate-700 mb-1">Sub-parts (CSV)</label>
                <input
                  value={customSubparts}
                  onChange={(e) => setCustomSubparts(e.target.value)}
                  placeholder="a,b,c"
                  className="w-full rounded border border-slate-300 px-2 py-1.5 font-mono"
                />
              </div>
              <div>
                <label className="block font-medium text-slate-700 mb-1">Max Marks / Q</label>
                <input
                  type="number"
                  min={1}
                  value={customPerQMax}
                  onChange={(e) => setCustomPerQMax(e.target.value)}
                  className="w-full rounded border border-slate-300 px-2 py-1.5"
                />
              </div>
            </div>
          )}

          {customRuleType === 'BEST_N_PLUS_MANDATORY' && (
            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label className="block font-medium text-slate-700 mb-1">Pick Best N (Optional Pool)</label>
                <input
                  type="number"
                  min={1}
                  value={customPickN}
                  onChange={(e) => setCustomPickN(e.target.value)}
                  className="w-full rounded border border-slate-300 px-2 py-1.5"
                />
              </div>
              <div>
                <label className="block font-medium text-slate-700 mb-1">Mandatory Question(s) (CSV)</label>
                <input
                  value={customMandatory}
                  onChange={(e) => setCustomMandatory(e.target.value)}
                  placeholder="8"
                  className="w-full rounded border border-slate-300 px-2 py-1.5 font-mono"
                />
              </div>
            </div>
          )}

          <div className="grid grid-cols-2 gap-2.5">
            <div>
              <label className="block font-medium text-slate-700 mb-1">Max Raw SEE Marks</label>
              <input
                type="number"
                min={1}
                value={customMaxRaw}
                onChange={(e) => setCustomMaxRaw(e.target.value)}
                className="w-full rounded border border-slate-300 px-2 py-1.5"
              />
            </div>
            <div>
              <label className="block font-medium text-slate-700 mb-1">Scale To Marks</label>
              <input
                type="number"
                min={1}
                value={customScaleTo}
                onChange={(e) => setCustomScaleTo(e.target.value)}
                className="w-full rounded border border-slate-300 px-2 py-1.5"
              />
            </div>
          </div>

          <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
            <button
              type="button"
              onClick={onClose}
              className="rounded border border-slate-300 px-3 py-1.5 text-slate-700 hover:bg-slate-50"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={isSaving}
              onClick={handleSubmit}
              className="rounded bg-indigo-600 px-3.5 py-1.5 font-semibold text-white hover:bg-indigo-700 disabled:opacity-40"
            >
              Save Pattern
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}
