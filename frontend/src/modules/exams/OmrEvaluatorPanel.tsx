import ExcelJS from 'exceljs'
import { useMemo, useRef, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import Papa from 'papaparse'
import {
  AlertTriangle,
  BarChart3,
  CheckCircle2,
  Download,
  KeyRound,
  Send,
  Sparkles,
  Upload,
} from 'lucide-react'
import { supabase } from '@/services/supabase'
import { useAppStore } from '@/app/useAppStore'
import { OpenBookSelect } from '@/components/OpenBookSelect'
import { OMR_VERSION_CODES, type OmrVersionCode } from '@/modules/qp-vault/jitQpEngine'
import type { ExamCourseResultItem, ExamCycle } from '@/types/exams'
import { normalizeCourseCode } from './bundleEngine'
import type { BlindBundleRow, BlindScriptRow } from './eval-desk/types'
import {
  buildOmrResponseTemplateCsv,
  parseOmrKeyCsvRecords,
  parseOmrResponseRecords,
  scoreOmrResponseBatch,
  type OmrQuestionMarksMap,
  type OmrResponseRowInput,
  type OmrVersionKeyMap,
  type PublishedOmrKeyRecord,
  type ScoredOmrStudentRow,
} from './omrScoringEngine'
import { cn } from '@/utils/cn'

interface BaseProps {
  institutionId: string
  cycle: ExamCycle | null
}

interface ResultsLedgerModeProps extends BaseProps {
  mode: 'RESULTS_LEDGER'
  courseResults: ExamCourseResultItem[]
  canPostMarks: boolean
  onMarksPosted?: (summary: string) => void
}

interface BlindBundleModeProps extends BaseProps {
  mode: 'BLIND_BUNDLE'
  activeBundle: BlindBundleRow
  gradableScripts: BlindScriptRow[]
  isBundleLocked: boolean
  onApplyToBundleDrafts: (
    entries: Array<{ scriptId: string; rawMarks: number; versionCode: OmrVersionCode; seedHash: string }>
  ) => void
}

type Props = ResultsLedgerModeProps | BlindBundleModeProps

async function parseSpreadsheetOrCsvFile(file: File): Promise<Array<Record<string, unknown>>> {
  if (file.name.toLowerCase().endsWith('.xlsx')) {
    const wb = new ExcelJS.Workbook()
    await wb.xlsx.load(await file.arrayBuffer())
    const ws = wb.worksheets[0]
    if (!ws) throw new Error('Uploaded Excel workbook has no worksheets.')
    const headers: string[] = []
    ws.getRow(1).eachCell((cell, colNum) => {
      headers[colNum] = String(cell.value ?? '').trim()
    })
    const rows: Array<Record<string, unknown>> = []
    for (let r = 2; r <= ws.rowCount; r += 1) {
      const rec: Record<string, unknown> = {}
      let hasAny = false
      ws.getRow(r).eachCell((cell, colNum) => {
        const h = headers[colNum]
        if (!h) return
        const rawVal = cell.value
        const val =
          rawVal && typeof rawVal === 'object' && 'result' in rawVal
            ? String((rawVal as { result?: unknown }).result ?? '').trim()
            : String(rawVal ?? '').trim()
        if (val) hasAny = true
        rec[h] = val
      })
      if (hasAny) rows.push(rec)
    }
    return rows
  }

  return new Promise<Array<Record<string, unknown>>>((resolve, reject) => {
    Papa.parse<Record<string, unknown>>(file, {
      header: true,
      skipEmptyLines: true,
      complete: (res) => resolve(res.data),
      error: reject,
    })
  })
}

export function OmrEvaluatorPanel(props: Props) {
  const { institutionId, cycle, mode } = props
  const queryClient = useQueryClient()
  const { session } = useAppStore()
  const respFileRef = useRef<HTMLInputElement | null>(null)
  const keyFileRef = useRef<HTMLInputElement | null>(null)

  const bundleCourseNorm =
    mode === 'BLIND_BUNDLE' ? normalizeCourseCode(props.activeBundle.effective_course_code) : null

  const { data: publishedKeys = [], isLoading: loadingKeys } = useQuery<PublishedOmrKeyRecord[]>({
    queryKey: ['omr_published_keys', institutionId],
    enabled: Boolean(institutionId),
    queryFn: async () => {
      const { data, error } = await supabase
        .from('omr_published_keys')
        .select('*')
        .eq('institution_id', institutionId)
        .eq('is_active', true)
        .order('published_at', { ascending: false })
      if (error) {
        if (error.message.includes('omr_published_keys')) return []
        throw error
      }
      return (data ?? []) as PublishedOmrKeyRecord[]
    },
  })

  const sortedKeys = useMemo(() => {
    return [...publishedKeys].sort((a, b) => {
      const aBundle = bundleCourseNorm && normalizeCourseCode(a.course_code) === bundleCourseNorm ? 0 : 1
      const bBundle = bundleCourseNorm && normalizeCourseCode(b.course_code) === bundleCourseNorm ? 0 : 1
      if (aBundle !== bBundle) return aBundle - bBundle
      const aCyc = cycle?.id && a.exam_cycle_id === cycle.id ? 0 : 1
      const bCyc = cycle?.id && b.exam_cycle_id === cycle.id ? 0 : 1
      if (aCyc !== bCyc) return aCyc - bCyc
      return b.published_at.localeCompare(a.published_at)
    })
  }, [publishedKeys, bundleCourseNorm, cycle?.id])

  const [selectedKeyId, setSelectedKeyId] = useState<string>('')
  const [externalKey, setExternalKey] = useState<{
    label: string
    courseCode: string
    totalQuestions: number
    versionKeys: OmrVersionKeyMap
  } | null>(null)

  const activePublishedKey = useMemo(() => {
    if (externalKey) return null
    if (selectedKeyId) return sortedKeys.find((k) => k.id === selectedKeyId) ?? sortedKeys[0] ?? null
    return sortedKeys[0] ?? null
  }, [externalKey, selectedKeyId, sortedKeys])

  const activeKeyConfig = useMemo<{
    label: string
    courseCode: string
    seedHash: string
    assessmentScope: 'SEE' | 'IA1' | 'IA2' | 'IA3'
    totalQuestions: number
    maxRawMarks: number
    defaultScaleTo: number
    versionKeys: OmrVersionKeyMap
    questionMarks: OmrQuestionMarksMap | null
  } | null>(() => {
    if (externalKey) {
      return {
        label: externalKey.label,
        courseCode: externalKey.courseCode,
        seedHash: 'EXTERNAL-CSV',
        assessmentScope: 'SEE',
        totalQuestions: externalKey.totalQuestions,
        maxRawMarks: externalKey.totalQuestions,
        defaultScaleTo: mode === 'BLIND_BUNDLE' ? props.activeBundle.see_scale_to : 50,
        versionKeys: externalKey.versionKeys,
        questionMarks: null,
      }
    }
    if (!activePublishedKey) return null
    return {
      label: `${activePublishedKey.course_code} · ${activePublishedKey.set_label} (${activePublishedKey.assessment_scope} · ${activePublishedKey.scheme_year}S)`,
      courseCode: activePublishedKey.course_code,
      seedHash: activePublishedKey.seed_hash,
      assessmentScope: activePublishedKey.assessment_scope,
      totalQuestions: activePublishedKey.total_questions,
      maxRawMarks: Number(activePublishedKey.max_raw_marks) || activePublishedKey.total_questions,
      defaultScaleTo:
        mode === 'BLIND_BUNDLE'
          ? props.activeBundle.see_scale_to
          : Number(activePublishedKey.scale_to_marks) || 50,
      versionKeys: activePublishedKey.version_keys_json,
      questionMarks: activePublishedKey.question_marks_json,
    }
  }, [externalKey, activePublishedKey, mode, props])

  const [scaleToInput, setScaleToInput] = useState('')
  const [negMarkInput, setNegMarkInput] = useState('0')
  const [roundingMode, setRoundingMode] = useState<'CEIL' | 'ROUND' | 'EXACT'>('CEIL')
  const [targetLedgerColumn, setTargetLedgerColumn] = useState<'SEE' | 'CIE'>('SEE')
  const [overrideCourseCode, setOverrideCourseCode] = useState('')
  const [responses, setResponses] = useState<OmrResponseRowInput[]>([])
  const [filterMode, setFilterMode] = useState<'ALL' | 'FLAGGED' | OmrVersionCode>('ALL')
  const [showItemAnalysis, setShowItemAnalysis] = useState(false)
  const [notice, setNotice] = useState<string | null>(null)
  const [errorMsg, setErrorMsg] = useState<string | null>(null)

  const effectiveScaleTo = Number(scaleToInput) > 0 ? Number(scaleToInput) : (activeKeyConfig?.defaultScaleTo ?? 50)
  const effectiveCourseCode = normalizeCourseCode(
    overrideCourseCode.trim() ||
      (mode === 'BLIND_BUNDLE' ? props.activeBundle.effective_course_code : activeKeyConfig?.courseCode ?? '')
  )

  const evaluation = useMemo(() => {
    if (!activeKeyConfig || responses.length === 0) return null
    return scoreOmrResponseBatch({
      responses,
      versionKeys: activeKeyConfig.versionKeys,
      questionMarks: activeKeyConfig.questionMarks,
      totalQuestions: activeKeyConfig.totalQuestions,
      maxRawMarks: activeKeyConfig.maxRawMarks,
      scaleToMarks: effectiveScaleTo,
      negativeMarkPerWrong: Math.max(0, Number(negMarkInput) || 0),
      roundingMode,
    })
  }, [activeKeyConfig, responses, effectiveScaleTo, negMarkInput, roundingMode])

  const filteredRows = useMemo(() => {
    if (!evaluation) return []
    return evaluation.rows.filter((r) => {
      if (filterMode === 'FLAGGED') return r.flags.length > 0
      if (filterMode !== 'ALL') return r.version_code === filterMode
      return true
    })
  }, [evaluation, filterMode])

  const ledgerMatchMap = useMemo(() => {
    if (mode !== 'RESULTS_LEDGER') return new Map<string, ExamCourseResultItem>()
    const m = new Map<string, ExamCourseResultItem>()
    for (const r of props.courseResults) {
      if (effectiveCourseCode && normalizeCourseCode(r.effective_course_code) !== effectiveCourseCode) continue
      m.set(r.student_reg_no.trim().toUpperCase(), r)
    }
    return m
  }, [mode, props, effectiveCourseCode])

  const bundleMatchMap = useMemo(() => {
    if (mode !== 'BLIND_BUNDLE') return new Map<string, BlindScriptRow>()
    const m = new Map<string, BlindScriptRow>()
    for (const s of props.gradableScripts) {
      m.set(s.dummy_code.trim().toUpperCase(), s)
      if (s.booklet_number) m.set(s.booklet_number.trim().toUpperCase(), s)
    }
    return m
  }, [mode, props])

  const matchedCount = useMemo(() => {
    if (!evaluation) return 0
    return evaluation.rows.filter((r) => {
      if (!r.version_code) return false
      const key = r.identifier.trim().toUpperCase()
      return mode === 'RESULTS_LEDGER' ? ledgerMatchMap.has(key) : bundleMatchMap.has(key)
    }).length
  }, [evaluation, mode, ledgerMatchMap, bundleMatchMap])

  const handleUploadExternalKey = async (file: File) => {
    setErrorMsg(null)
    setNotice(null)
    try {
      const rows = await parseSpreadsheetOrCsvFile(file)
      const parsed = parseOmrKeyCsvRecords(rows)
      if (parsed.totalQuestions === 0) {
        throw new Error('No answer key rows found. Expected columns: Q_No, Version_A, Version_B, Version_C, Version_D.')
      }
      setExternalKey({
        label: `Uploaded CSV Key: ${file.name} (${parsed.totalQuestions} Qs)`,
        courseCode: mode === 'BLIND_BUNDLE' ? props.activeBundle.effective_course_code : overrideCourseCode || 'OMR',
        totalQuestions: parsed.totalQuestions,
        versionKeys: parsed.versionKeys,
      })
      setNotice(`Loaded external A/B/C/D Answer Key (${parsed.totalQuestions} questions) from ${file.name}.`)
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to parse Answer Key file.')
    }
  }

  const handleUploadResponses = async (file: File) => {
    setErrorMsg(null)
    setNotice(null)
    if (!activeKeyConfig) {
      setErrorMsg('Select a published JIT OMR Master Key (or upload an external Key CSV) first.')
      return
    }
    try {
      const rows = await parseSpreadsheetOrCsvFile(file)
      const parsed = parseOmrResponseRecords(rows, activeKeyConfig.totalQuestions)
      if (parsed.length === 0) {
        throw new Error(
          `No student response rows found. Expected columns: ${mode === 'BLIND_BUNDLE' ? 'Dummy_Code' : 'USN'}, Version, Q1..Q${activeKeyConfig.totalQuestions}.`
        )
      }
      setResponses(parsed)
      setNotice(`Evaluated ${parsed.length} OMR response sheet(s) against ${activeKeyConfig.label}.`)
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to parse OMR response sheet.')
    }
  }

  const handleOverrideRowVersion = (rowIndex: number, nextVer: OmrVersionCode) => {
    setResponses((prev) =>
      prev.map((r) => (r.row_index === rowIndex ? { ...r, version_code: nextVer } : r))
    )
  }

  const handleDownloadTemplate = () => {
    const totalQ = activeKeyConfig?.totalQuestions ?? 50
    const csv = buildOmrResponseTemplateCsv(totalQ, mode === 'BLIND_BUNDLE' ? 'Dummy_Code' : 'USN')
    const blob = new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8;' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `OMR_Responses_Template_${effectiveCourseCode || 'COURSE'}_${totalQ}Q.csv`
    a.click()
    URL.revokeObjectURL(url)
  }

  const handleExportScoredCsv = () => {
    if (!evaluation || !activeKeyConfig) return
    const header = [
      mode === 'BLIND_BUNDLE' ? 'Dummy_Code' : 'USN',
      'Course_Code',
      'Version',
      'Correct',
      'Wrong',
      'Blank',
      'Multi_Fill',
      'Raw_Marks',
      'Max_Raw',
      'Scaled_Marks',
      'Scale_To',
      'SEE_Marks',
      'CIE_Marks',
      'Flags',
      'Seed_Hash',
    ]
    const lines = [header.join(',')]
    for (const r of evaluation.rows) {
      const isSee = targetLedgerColumn === 'SEE'
      lines.push(
        [
          r.identifier,
          effectiveCourseCode,
          r.version_code ?? r.raw_version,
          r.correct_count,
          r.wrong_count,
          r.blank_count,
          r.multi_fill_count,
          r.raw_marks,
          r.max_raw_marks,
          r.scaled_marks,
          r.scale_to_marks,
          isSee ? r.scaled_marks : '',
          !isSee ? r.scaled_marks : '',
          `"${r.flags.join('; ')}"`,
          activeKeyConfig.seedHash,
        ].join(',')
      )
    }
    const blob = new Blob(['\uFEFF' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8;' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `OMR_Evaluated_${effectiveCourseCode || 'COURSE'}_${activeKeyConfig.seedHash}.csv`
    a.click()
    URL.revokeObjectURL(url)
  }

  const postToResultsLedgerMutation = useMutation({
    mutationFn: async () => {
      if (mode !== 'RESULTS_LEDGER' || !evaluation || !activeKeyConfig) {
        throw new Error('Evaluate OMR responses first.')
      }
      if (!effectiveCourseCode) throw new Error('Target Course Code is required.')

      let updated = 0
      let skippedPublished = 0
      let unmatched = 0

      for (const row of evaluation.rows) {
        if (!row.version_code) continue
        const target = ledgerMatchMap.get(row.identifier.trim().toUpperCase())
        if (!target) {
          unmatched += 1
          continue
        }
        if (target.is_published) {
          skippedPublished += 1
          continue
        }

        const isSee = targetLedgerColumn === 'SEE'
        const maxAllowed = isSee ? target.see_max_marks : target.cie_max_marks
        const clamped = Math.min(maxAllowed, Math.max(0, row.scaled_marks))
        const patch: Record<string, unknown> = {
          updated_by: session?.user.id ?? null,
          remarks: `OMR_JIT:${activeKeyConfig.seedHash}:V${row.version_code} (${row.correct_count}/${activeKeyConfig.totalQuestions})`,
        }
        if (isSee) {
          patch.see_marks = clamped
        } else {
          patch.cie_marks = clamped
        }

        const { error } = await supabase.from('exam_course_results').update(patch).eq('id', target.id)
        if (error) throw error
        updated += 1
      }

      return { updated, skippedPublished, unmatched }
    },
    onSuccess: (res) => {
      setErrorMsg(null)
      const msg = `Posted ${targetLedgerColumn} OMR marks for ${res.updated} student(s) in ${effectiveCourseCode}${res.skippedPublished ? ` (${res.skippedPublished} published skipped)` : ''}${res.unmatched ? ` (${res.unmatched} USN unmatched)` : ''}. Click "Compute Grades & SGPA" to recalculate totals.`
      setNotice(msg)
      queryClient.invalidateQueries({ queryKey: ['exam_course_results', institutionId, cycle?.id] })
      if (mode === 'RESULTS_LEDGER' && props.onMarksPosted) {
        props.onMarksPosted(msg)
      }
    },
    onError: (err) => setErrorMsg(err instanceof Error ? err.message : 'Failed to post OMR scores to results ledger.'),
  })

  const handleApplyToBundle = () => {
    if (mode !== 'BLIND_BUNDLE' || !evaluation || !activeKeyConfig) return
    const entries: Array<{ scriptId: string; rawMarks: number; versionCode: OmrVersionCode; seedHash: string }> = []
    for (const r of evaluation.rows) {
      if (!r.version_code) continue
      const script = bundleMatchMap.get(r.identifier.trim().toUpperCase())
      if (!script) continue
      entries.push({
        scriptId: script.id,
        rawMarks: r.raw_marks,
        versionCode: r.version_code,
        seedHash: activeKeyConfig.seedHash,
      })
    }
    if (entries.length === 0) {
      setErrorMsg('No uploaded Dummy_Code / Booklet_Number matched the gradable scripts in this bundle.')
      return
    }
    props.onApplyToBundleDrafts(entries)
    setErrorMsg(null)
    setNotice(
      `Populated raw OMR marks for ${entries.length} blind script(s) in ${props.activeBundle.bundle_code}. Review and click "Save All" to commit.`
    )
  }

  return (
    <div className="rounded-xl border border-violet-200 bg-violet-50/30 p-4 space-y-4 text-xs">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-violet-200 pb-2.5">
        <div>
          <h3 className="text-sm font-bold text-violet-950 flex items-center gap-1.5">
            <Sparkles className="h-4 w-4 text-violet-600" />
            {mode === 'BLIND_BUNDLE'
              ? `OMR A/B/C/D Auto-Scorer — Blind Bundle ${props.activeBundle.bundle_code}`
              : `JIT OMR A/B/C/D Evaluator & Results Pipeline${cycle ? ` — ${cycle.code}` : ''}`}
          </h3>
          <p className="text-[11px] text-violet-900">
            Load published JIT OMR Master Keys (Versions A–D), score student response CSV/XLSX sheets with irregular-mark
            detection, and push verified scores straight into{' '}
            {mode === 'BLIND_BUNDLE' ? 'the active DIRECT_OMR blind bundle.' : 'the CIE / SEE Marks Ledger.'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <input
            ref={keyFileRef}
            type="file"
            accept=".csv,.xlsx"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0]
              if (f) void handleUploadExternalKey(f)
              e.target.value = ''
            }}
          />
          <input
            ref={respFileRef}
            type="file"
            accept=".csv,.xlsx"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0]
              if (f) void handleUploadResponses(f)
              e.target.value = ''
            }}
          />
          <button
            type="button"
            onClick={() => keyFileRef.current?.click()}
            className="inline-flex items-center gap-1 rounded border border-violet-300 bg-white px-2.5 py-1.5 font-semibold text-violet-900 hover:bg-violet-50"
          >
            <KeyRound className="h-3.5 w-3.5" /> Upload External Key CSV
          </button>
          <button
            type="button"
            onClick={handleDownloadTemplate}
            className="inline-flex items-center gap-1 rounded border border-slate-300 bg-white px-2.5 py-1.5 font-semibold text-slate-700 hover:bg-slate-50"
          >
            <Download className="h-3.5 w-3.5" /> Response Template CSV
          </button>
          <button
            type="button"
            disabled={!activeKeyConfig}
            onClick={() => respFileRef.current?.click()}
            className="inline-flex items-center gap-1 rounded bg-violet-700 px-3 py-1.5 font-bold text-white hover:bg-violet-800 disabled:opacity-40"
          >
            <Upload className="h-3.5 w-3.5" /> Upload Student Responses (CSV / XLSX)
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-12 gap-3 bg-white rounded-lg border border-violet-200 p-3">
        <div className="md:col-span-5">
          <label className="block font-semibold text-slate-700 mb-1">
            Published JIT OMR Master Key ({sortedKeys.length} available)
          </label>
          <div className="flex gap-1.5">
            <OpenBookSelect
              value={externalKey ? '__EXTERNAL__' : (activePublishedKey?.id ?? '')}
              onChange={(val) => {
                if (val && val !== '__EXTERNAL__') {
                  setExternalKey(null)
                  setSelectedKeyId(val)
                  const hit = sortedKeys.find((k) => k.id === val)
                  if (hit) {
                    setTargetLedgerColumn(hit.assessment_scope === 'SEE' ? 'SEE' : 'CIE')
                    setScaleToInput(String(hit.scale_to_marks))
                  }
                }
              }}
              options={[
                ...(externalKey
                  ? [{ value: '__EXTERNAL__', label: externalKey.label, folder: 'Uploaded External Key', badge: 'CSV' }]
                  : []),
                ...sortedKeys.map((k) => ({
                  value: k.id,
                  label: `${k.course_code} · ${k.set_label} (${k.total_questions}Q · ${k.scheme_year}S · ${k.seed_hash})`,
                  folder: `${k.assessment_scope} Keys`,
                  badge: k.assessment_scope,
                  searchText: `${k.course_code} ${k.course_title} ${k.set_label} ${k.seed_hash} ${k.assessment_scope}`.toLowerCase(),
                })),
              ]}
              priorityFolder="SEE Keys"
              allowClear={false}
              placeholder={
                loadingKeys
                  ? 'Loading published keys...'
                  : 'No JIT OMR keys published yet — publish from QP Security Vault or upload Key CSV'
              }
              searchPlaceholder="Search course code, set, or seed..."
              className="flex-1"
            />
            {externalKey && sortedKeys.length > 0 && (
              <button
                type="button"
                onClick={() => setExternalKey(null)}
                className="shrink-0 rounded border border-slate-300 px-2 py-1 text-[11px] font-semibold text-slate-600 hover:bg-slate-50"
              >
                Use JIT
              </button>
            )}
          </div>
        </div>

        {mode === 'RESULTS_LEDGER' && (
          <div className="md:col-span-2">
            <label className="block font-semibold text-slate-700 mb-1">Course Code Override</label>
            <input
              value={overrideCourseCode}
              onChange={(e) => setOverrideCourseCode(e.target.value.toUpperCase())}
              placeholder={activeKeyConfig?.courseCode || 'e.g. 1BENG206'}
              className="w-full rounded border border-slate-300 px-2 py-1.5 font-mono uppercase"
            />
          </div>
        )}

        <div className="md:col-span-1">
          <label className="block font-semibold text-slate-700 mb-1">Scale To</label>
          <input
            type="number"
            min={1}
            max={200}
            value={scaleToInput || String(activeKeyConfig?.defaultScaleTo ?? 50)}
            onChange={(e) => setScaleToInput(e.target.value)}
            className="w-full rounded border border-slate-300 px-2 py-1.5 font-mono"
          />
        </div>

        <div className="md:col-span-1">
          <label className="block font-semibold text-slate-700 mb-1">Neg/Wrong</label>
          <input
            type="number"
            min={0}
            step={0.25}
            max={5}
            value={negMarkInput}
            onChange={(e) => setNegMarkInput(e.target.value)}
            className="w-full rounded border border-slate-300 px-2 py-1.5 font-mono"
          />
        </div>

        <div className={mode === 'RESULTS_LEDGER' ? 'md:col-span-1' : 'md:col-span-2'}>
          <label className="block font-semibold text-slate-700 mb-1">Rounding</label>
          <OpenBookSelect
            value={roundingMode}
            onChange={(v) => v && setRoundingMode(v as 'CEIL' | 'ROUND' | 'EXACT')}
            options={[
              { value: 'CEIL', label: 'Ceil', folder: 'Rounding' },
              { value: 'ROUND', label: 'Round', folder: 'Rounding' },
              { value: 'EXACT', label: 'Exact', folder: 'Rounding' },
            ]}
            allowClear={false}
            searchPlaceholder="Rounding..."
          />
        </div>

        {mode === 'RESULTS_LEDGER' && (
          <div className="md:col-span-2">
            <label className="block font-semibold text-slate-700 mb-1">Target Ledger Column</label>
            <OpenBookSelect
              value={targetLedgerColumn}
              onChange={(v) => v && setTargetLedgerColumn(v as 'SEE' | 'CIE')}
              options={[
                { value: 'SEE', label: 'SEE Marks (End-Sem)', folder: 'Target Column', badge: 'SEE' },
                { value: 'CIE', label: 'CIE Marks (Internal IA)', folder: 'Target Column', badge: 'CIE' },
              ]}
              allowClear={false}
              searchPlaceholder="Target..."
            />
          </div>
        )}
      </div>

      {activeKeyConfig && (
        <div className="rounded-lg border border-slate-200 bg-white p-2.5 flex flex-wrap items-center justify-between gap-2 text-[11px]">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-mono font-bold text-indigo-950">{activeKeyConfig.courseCode}</span>
            <span className="rounded bg-violet-100 px-2 py-0.5 font-bold text-violet-900">
              {activeKeyConfig.totalQuestions} Qs · Max Raw {activeKeyConfig.maxRawMarks}M → {effectiveScaleTo}M
            </span>
            <span className="font-mono text-slate-500">Seed: {activeKeyConfig.seedHash}</span>
          </div>
          <div className="flex flex-wrap items-center gap-2 font-mono text-[10px] text-slate-600">
            {OMR_VERSION_CODES.map((v) => {
              const preview = Array.from({ length: Math.min(5, activeKeyConfig.totalQuestions) }, (_, i) =>
                activeKeyConfig.versionKeys[v]?.[String(i + 1)] ?? '-'
              ).join('')
              return (
                <span key={v} className="rounded bg-slate-100 px-1.5 py-0.5">
                  <strong>V{v}:</strong> {preview}…
                </span>
              )
            })}
          </div>
        </div>
      )}

      {notice && (
        <div className="flex items-center gap-2 rounded-md border border-emerald-200 bg-emerald-50 px-3 py-2 text-emerald-800">
          <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
          {notice}
        </div>
      )}
      {errorMsg && (
        <div className="flex items-center gap-2 rounded-md border border-red-200 bg-red-50 px-3 py-2 text-red-700">
          <AlertTriangle className="h-4 w-4 shrink-0 text-red-600" />
          {errorMsg}
        </div>
      )}

      {evaluation && (
        <div className="space-y-3">
          <div className="grid grid-cols-2 sm:grid-cols-6 gap-2">
            <div className="rounded-lg border border-slate-200 bg-white p-2.5">
              <p className="text-[10px] font-bold uppercase text-slate-500">Scripts Scored</p>
              <p className="text-base font-extrabold text-slate-900">{evaluation.summary.total_scripts}</p>
            </div>
            <div className="rounded-lg border border-emerald-200 bg-emerald-50/60 p-2.5">
              <p className="text-[10px] font-bold uppercase text-emerald-700">
                Matched {mode === 'BLIND_BUNDLE' ? 'Bundle' : 'Ledger'}
              </p>
              <p className="text-base font-extrabold text-emerald-900">{matchedCount}</p>
            </div>
            <div className="rounded-lg border border-amber-200 bg-amber-50/60 p-2.5">
              <p className="text-[10px] font-bold uppercase text-amber-700">Flagged Review</p>
              <p className="text-base font-extrabold text-amber-900">{evaluation.summary.flagged_scripts}</p>
            </div>
            <div className="rounded-lg border border-indigo-200 bg-indigo-50/60 p-2.5">
              <p className="text-[10px] font-bold uppercase text-indigo-700">Avg Raw / Scaled</p>
              <p className="text-sm font-extrabold text-indigo-950">
                {evaluation.summary.avg_raw_marks} / {evaluation.summary.avg_scaled_marks}
              </p>
            </div>
            <div className="rounded-lg border border-slate-200 bg-white p-2.5">
              <p className="text-[10px] font-bold uppercase text-slate-500">Min / Max Raw</p>
              <p className="text-sm font-extrabold text-slate-800">
                {evaluation.summary.min_raw_scored} – {evaluation.summary.max_raw_scored}
              </p>
            </div>
            <div className="rounded-lg border border-slate-200 bg-white p-2.5">
              <p className="text-[10px] font-bold uppercase text-slate-500">Versions A/B/C/D</p>
              <p className="text-xs font-mono font-bold text-slate-800 mt-0.5">
                {evaluation.summary.version_counts.A}/{evaluation.summary.version_counts.B}/
                {evaluation.summary.version_counts.C}/{evaluation.summary.version_counts.D}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 bg-white rounded-lg border border-slate-200 p-2.5">
            <div className="flex flex-wrap items-center gap-1.5">
              {(['ALL', 'FLAGGED', 'A', 'B', 'C', 'D'] as const).map((f) => (
                <button
                  key={f}
                  type="button"
                  onClick={() => setFilterMode(f)}
                  className={cn(
                    'rounded px-2 py-1 text-[11px] font-semibold border transition',
                    filterMode === f
                      ? 'bg-violet-700 text-white border-violet-700'
                      : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                  )}
                >
                  {f === 'ALL'
                    ? `All (${evaluation.rows.length})`
                    : f === 'FLAGGED'
                      ? `Flagged (${evaluation.summary.flagged_scripts})`
                      : `Ver ${f}`}
                </button>
              ))}
              <button
                type="button"
                onClick={() => setShowItemAnalysis((v) => !v)}
                className="inline-flex items-center gap-1 rounded border border-indigo-200 bg-indigo-50 px-2 py-1 text-[11px] font-semibold text-indigo-900 hover:bg-indigo-100"
              >
                <BarChart3 className="h-3 w-3" /> {showItemAnalysis ? 'Hide' : 'Show'} Item Analysis
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={handleExportScoredCsv}
                className="inline-flex items-center gap-1 rounded border border-slate-300 bg-white px-3 py-1.5 font-semibold text-slate-700 hover:bg-slate-50"
              >
                <Download className="h-3.5 w-3.5" /> Export Scored CSV
              </button>

              {mode === 'BLIND_BUNDLE' ? (
                <button
                  type="button"
                  disabled={props.isBundleLocked || matchedCount === 0}
                  onClick={handleApplyToBundle}
                  className="inline-flex items-center gap-1.5 rounded bg-emerald-700 px-3.5 py-1.5 font-bold text-white hover:bg-emerald-800 disabled:opacity-40"
                >
                  <Send className="h-3.5 w-3.5" /> Populate Bundle Drafts ({matchedCount})
                </button>
              ) : (
                <button
                  type="button"
                  disabled={!props.canPostMarks || matchedCount === 0 || postToResultsLedgerMutation.isPending}
                  onClick={() => {
                    if (
                      window.confirm(
                        `Post evaluated OMR ${targetLedgerColumn} marks for ${matchedCount} matched student(s) in ${effectiveCourseCode} into the active Results Ledger? (Published rows will be skipped.)`
                      )
                    ) {
                      postToResultsLedgerMutation.mutate()
                    }
                  }}
                  className="inline-flex items-center gap-1.5 rounded bg-emerald-700 px-3.5 py-1.5 font-bold text-white hover:bg-emerald-800 disabled:opacity-40"
                >
                  <Send className="h-3.5 w-3.5" />
                  {postToResultsLedgerMutation.isPending
                    ? 'Posting...'
                    : `Post ${targetLedgerColumn} Marks to Ledger (${matchedCount})`}
                </button>
              )}
            </div>
          </div>

          {showItemAnalysis && (
            <div className="rounded-lg border border-indigo-200 bg-white p-3 space-y-2">
              <p className="font-bold text-indigo-950">Question-Wise Item Analysis (Facility % / Irregular Marks)</p>
              <div className="grid grid-cols-5 sm:grid-cols-10 gap-1.5">
                {evaluation.item_stats.map((st) => (
                  <div
                    key={st.q_no}
                    className={cn(
                      'rounded border p-1.5 text-center text-[10px]',
                      st.facility_pct < 25
                        ? 'border-rose-200 bg-rose-50 text-rose-900'
                        : st.facility_pct > 85
                          ? 'border-emerald-200 bg-emerald-50 text-emerald-900'
                          : 'border-slate-200 bg-slate-50 text-slate-800'
                    )}
                    title={`Q${st.q_no}: ${st.correct} correct, ${st.wrong} wrong, ${st.blank} blank, ${st.multi_fill} multi-fill`}
                  >
                    <p className="font-mono font-bold">Q{st.q_no}</p>
                    <p className="font-semibold">{st.facility_pct}%</p>
                    {st.multi_fill > 0 && <p className="text-[9px] text-amber-800">M:{st.multi_fill}</p>}
                  </div>
                ))}
              </div>
            </div>
          )}

          <div className="rounded-lg border border-slate-200 bg-white overflow-x-auto max-h-[380px] overflow-y-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 border-b border-slate-200 text-slate-600 sticky top-0">
                <tr>
                  <th className="px-3 py-2">{mode === 'BLIND_BUNDLE' ? 'Dummy / Booklet' : 'USN'}</th>
                  <th className="px-2 py-2 text-center">Version</th>
                  <th className="px-2 py-2 text-center">Match</th>
                  <th className="px-2 py-2 text-center">Correct</th>
                  <th className="px-2 py-2 text-center">Wrong</th>
                  <th className="px-2 py-2 text-center">Blank</th>
                  <th className="px-2 py-2 text-center">Multi</th>
                  <th className="px-2 py-2 text-center">Raw</th>
                  <th className="px-2 py-2 text-center">Scaled</th>
                  <th className="px-3 py-2">Review Flags</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredRows.map((row: ScoredOmrStudentRow) => {
                  const key = row.identifier.trim().toUpperCase()
                  const isMatched = mode === 'RESULTS_LEDGER' ? ledgerMatchMap.has(key) : bundleMatchMap.has(key)
                  return (
                    <tr
                      key={`${row.row_index}-${row.identifier}`}
                      className={cn(row.flags.length > 0 && 'bg-amber-50/40')}
                    >
                      <td className="px-3 py-1.5 font-mono font-bold text-slate-900">
                        {row.identifier}
                        {row.student_name && (
                          <span className="block font-sans text-[10px] font-normal text-slate-500">
                            {row.student_name}
                          </span>
                        )}
                      </td>
                      <td className="px-2 py-1.5 text-center">
                        <div className="inline-flex items-center gap-0.5 rounded border border-slate-200 bg-slate-50 p-0.5">
                          {OMR_VERSION_CODES.map((c) => (
                            <button
                              key={c}
                              type="button"
                              onClick={() => handleOverrideRowVersion(row.row_index, c)}
                              title={`Grade ${row.identifier} with Version ${c} key`}
                              className={cn(
                                'h-5 w-5 rounded font-mono text-[10px] font-bold transition',
                                row.version_code === c
                                  ? 'bg-violet-700 text-white'
                                  : !row.version_code
                                    ? 'bg-rose-50 text-rose-700 hover:bg-rose-100'
                                    : 'text-slate-600 hover:bg-white'
                              )}
                            >
                              {c}
                            </button>
                          ))}
                        </div>
                      </td>
                      <td className="px-2 py-1.5 text-center">
                        <span
                          className={cn(
                            'rounded px-1.5 py-0.5 text-[10px] font-bold',
                            isMatched ? 'bg-emerald-100 text-emerald-800' : 'bg-slate-100 text-slate-500'
                          )}
                        >
                          {isMatched ? 'Matched' : 'Unmatched'}
                        </span>
                      </td>
                      <td className="px-2 py-1.5 text-center font-mono text-emerald-700 font-bold">{row.correct_count}</td>
                      <td className="px-2 py-1.5 text-center font-mono text-rose-700">{row.wrong_count}</td>
                      <td className="px-2 py-1.5 text-center font-mono text-slate-500">{row.blank_count}</td>
                      <td className="px-2 py-1.5 text-center font-mono text-amber-800 font-bold">
                        {row.multi_fill_count}
                      </td>
                      <td className="px-2 py-1.5 text-center font-mono font-bold text-slate-900">
                        {row.raw_marks}/{row.max_raw_marks}
                      </td>
                      <td className="px-2 py-1.5 text-center font-mono font-extrabold text-indigo-900">
                        {row.scaled_marks}/{row.scale_to_marks}
                      </td>
                      <td className="px-3 py-1.5">
                        {row.flags.length === 0 ? (
                          <span className="text-[10px] text-emerald-700 font-semibold">Clean</span>
                        ) : (
                          <div className="flex flex-wrap gap-1">
                            {row.flags.map((f) => (
                              <span
                                key={f}
                                className="rounded bg-amber-100 border border-amber-300 px-1.5 py-0.5 text-[10px] font-bold text-amber-900"
                              >
                                {f.replace('_', ' ')}
                              </span>
                            ))}
                            {row.irregular_questions.length > 0 && (
                              <span className="text-[10px] font-mono text-rose-700">
                                Q{row.irregular_questions.slice(0, 5).join(', Q')}
                                {row.irregular_questions.length > 5 ? '…' : ''}
                              </span>
                            )}
                          </div>
                        )}
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  )
}
