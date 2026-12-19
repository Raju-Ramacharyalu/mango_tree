import { useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  ShieldCheck,
  Download,
  Upload,
  Printer,
  Plus,
  Save,
  CheckCircle2,
  AlertTriangle,
  Lock,
  SlidersHorizontal,
  X,
  LayoutGrid,
  Table2,
  Maximize2,
  Minimize2,
  Keyboard,
  ScanEye,
  Sparkles,
} from 'lucide-react'
import { supabase } from '@/services/supabase'
import { OpenBookSelect, buildBundleCourseFolderOptions, buildEvaluationPatternFolderOptions } from '@/components/OpenBookSelect'
import { useAppStore } from '@/app/useAppStore'
import type { ExamCycle } from '@/types/exams'
import {
  BUILTIN_EVALUATION_PATTERNS,
  computeScriptEvaluation,
  marksToDigitWords,
  resolvePattern,
  type EvaluationPatternConfig,
  type EvaluationRuleType,
  type QuestionMarksMap,
} from './evaluationPatterns'
import { exportBundleEvaluationWorkbook, parseEvaluationWorkbookFile } from './evaluationExcel'
import {
  escapeHtml,
  fetchInstitutionBranding,
  openBrandedPrintWindow,
  renderBrandedHeaderHtml,
  renderSignatureBlockHtml,
  renderWatermarkHtml,
  signPrivateAssets,
} from './printBranding'
import { cn } from '@/utils/cn'
import type { BlindBundleRow, BlindScriptRow, LocalScriptDraft } from './eval-desk/types'
import { EvalScriptQueue } from './eval-desk/EvalScriptQueue'
import { EvalFocusCard } from './eval-desk/EvalFocusCard'
import { EvalFullGrid } from './eval-desk/EvalFullGrid'
import { CustomPatternModal } from './eval-desk/CustomPatternModal'
import { OmrEvaluatorPanel } from './OmrEvaluatorPanel'
import { OsmPdfViewer } from './digital-osm/OsmPdfViewer'
import type { BlindOsmBundleMeta, BookletSourceAdapter, OsmAnnotation } from './digital-osm/types'

interface Props {
  institutionId: string
  institutionName: string
  cycle: ExamCycle | null
  canConfigurePatterns: boolean
}

export function EvaluationDeskTab({
  institutionId,
  institutionName,
  cycle,
  canConfigurePatterns,
}: Props) {
  const queryClient = useQueryClient()
  const { session } = useAppStore()
  const xlsxInputRef = useRef<HTMLInputElement | null>(null)
  const focusWorkspaceRef = useRef<HTMLDivElement | null>(null)
  const gridTableRef = useRef<HTMLTableElement | null>(null)

  const [selectedBundleId, setSelectedBundleId] = useState('')
  const [evaluatorNameInput, setEvaluatorNameInput] = useState('')
  const [drafts, setDrafts] = useState<Record<string, LocalScriptDraft>>({})
  const [notice, setNotice] = useState<string | null>(null)
  const [errorMsg, setErrorMsg] = useState<string | null>(null)
  const [viewMode, setViewMode] = useState<'FOCUS' | 'GRID' | 'OSM'>('FOCUS')
  const [osmSourceAdapter, setOsmSourceAdapter] = useState<BookletSourceAdapter | null>(null)
  const [osmVisitedDraft, setOsmVisitedDraft] = useState<Record<string, number[]>>({})
  const [osmAnnDraft, setOsmAnnDraft] = useState<Record<string, OsmAnnotation[]>>({})
  const [isFullscreen, setIsFullscreen] = useState(false)
  const [activeScriptId, setActiveScriptId] = useState<string>('')
  const [showShortcuts, setShowShortcuts] = useState(true)
  const [showCustomModal, setShowCustomModal] = useState(false)
  const [showOmrScorer, setShowOmrScorer] = useState(false)

  const { data: customPatterns = [] } = useQuery<EvaluationPatternConfig[]>({
    queryKey: ['exam_evaluation_patterns', institutionId],
    queryFn: async () => {
      const { data, error } = await supabase
        .from('exam_evaluation_patterns')
        .select('*')
        .eq('institution_id', institutionId)
        .eq('is_active', true)
        .order('created_at', { ascending: false })
      if (error) throw error
      return (data ?? []).map((r) => ({
        id: r.id as string,
        code: r.code as string,
        name: r.name as string,
        rule_type: r.rule_type as EvaluationRuleType,
        total_questions: Number(r.total_questions ?? 10),
        subparts: (r.subparts as string[]) ?? ['a', 'b', 'c'],
        or_pairs: (r.or_pairs as Array<[number, number]>) ?? [],
        optional_questions: (r.optional_questions as number[]) ?? [],
        pick_best_n: Number(r.pick_best_n ?? 0),
        mandatory_questions: (r.mandatory_questions as number[]) ?? [],
        per_question_max: Number(r.per_question_max ?? 20),
        question_max_overrides: (r.question_max_overrides as Record<string, number>) ?? {},
        max_raw_marks: Number(r.max_raw_marks ?? 100),
        scale_to_marks: Number(r.scale_to_marks ?? 50),
        is_system: Boolean(r.is_system),
      }))
    },
  })

  const allPatterns = useMemo(() => {
    const customCodes = new Set(customPatterns.map((p) => p.code))
    return [...customPatterns, ...BUILTIN_EVALUATION_PATTERNS.filter((b) => !customCodes.has(b.code))]
  }, [customPatterns])

  const { data: bundles = [], isLoading: loadingBundles } = useQuery<BlindBundleRow[]>({
    queryKey: ['blind_eval_bundles', institutionId, cycle?.id],
    enabled: Boolean(cycle?.id),
    queryFn: async () => {
      const { data, error } = await supabase.rpc('get_blind_evaluation_bundles', {
        p_institution_id: institutionId,
        p_exam_cycle_id: cycle!.id,
      })
      if (error) throw error
      return (data ?? []) as BlindBundleRow[]
    },
  })

  const bundleFolderOptions = useMemo(() => buildBundleCourseFolderOptions(bundles), [bundles])

  const activeBundle = useMemo(() => {
    if (selectedBundleId) return bundles.find((b) => b.id === selectedBundleId) ?? bundles[0] ?? null
    return bundles[0] ?? null
  }, [bundles, selectedBundleId])

  useEffect(() => {
    setEvaluatorNameInput(activeBundle?.evaluator_name ?? '')
  }, [activeBundle?.id, activeBundle?.evaluator_name])

  const activePattern = useMemo(
    () =>
      resolvePattern(
        activeBundle?.evaluation_pattern_code,
        activeBundle?.evaluation_pattern_config,
        customPatterns
      ),
    [activeBundle, customPatterns]
  )

  const { data: scripts = [], isLoading: loadingScripts } = useQuery<BlindScriptRow[]>({
    queryKey: ['blind_eval_scripts', institutionId, activeBundle?.id],
    enabled: Boolean(activeBundle?.id),
    queryFn: async () => {
      const { data, error } = await supabase.rpc('get_blind_evaluation_bundle_scripts', {
        p_institution_id: institutionId,
        p_bundle_id: activeBundle!.id,
      })
      if (error) throw error
      return (data ?? []) as BlindScriptRow[]
    },
  })

  const { data: osmBundleMeta = null, error: osmBundleQueryError } = useQuery<BlindOsmBundleMeta | null>({
    queryKey: ['blind_osm_bundle_meta', institutionId, activeBundle?.id],
    enabled: Boolean(activeBundle?.id) && viewMode === 'OSM',
    retry: false,
    queryFn: async () => {
      const { data, error } = await supabase.rpc('get_blind_osm_bundle_metadata', {
        p_institution_id: institutionId,
        p_bundle_id: activeBundle!.id,
      })
      if (error) throw error
      return (data as BlindOsmBundleMeta | null) ?? null
    },
  })

  const osmScriptMetaMap = useMemo(() => {
    const m = new Map<string, BlindOsmBundleMeta['scripts'][number]>()
    for (const row of osmBundleMeta?.scripts ?? []) m.set(row.script_id, row)
    return m
  }, [osmBundleMeta])

  const saveOsmStateMutation = useMutation({
    mutationFn: async (args: { scriptId: string; visited: number[]; annotations: OsmAnnotation[] }) => {
      const { error } = await supabase.rpc('save_blind_osm_script_state', {
        p_institution_id: institutionId,
        p_script_id: args.scriptId,
        p_visited_pages: args.visited,
        p_annotations_json: args.annotations,
      })
      if (error) throw error
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['blind_osm_bundle_meta', institutionId, activeBundle?.id] })
    },
  })

  const isBundleLocked = Boolean(
    activeBundle && (activeBundle.status === 'DECODED' || activeBundle.status === 'LOCKED')
  )

  const mpcScripts = useMemo(() => scripts.filter((s) => s.is_malpractice), [scripts])
  const gradableScripts = useMemo(
    () => scripts.filter((s) => !s.is_malpractice && !s.is_absent),
    [scripts]
  )

  const activeScriptIndex = useMemo(() => {
    if (gradableScripts.length === 0) return -1
    const idx = gradableScripts.findIndex((s) => s.id === activeScriptId)
    return idx >= 0 ? idx : 0
  }, [gradableScripts, activeScriptId])

  const activeScript = activeScriptIndex >= 0 ? gradableScripts[activeScriptIndex] : null

  useEffect(() => {
    if (gradableScripts.length > 0 && !gradableScripts.some((s) => s.id === activeScriptId)) {
      const firstPending = gradableScripts.find(
        (s) => s.final_see_marks === null && s.see_marks_raw === null
      )
      setActiveScriptId((firstPending ?? gradableScripts[0]).id)
    }
  }, [gradableScripts, activeScriptId])

  const focusFirstMarkInput = useCallback(() => {
    requestAnimationFrame(() => {
      const root = focusWorkspaceRef.current
      if (!root) return
      const first = root.querySelector<HTMLInputElement>('input[data-eval-input="true"]:not(:disabled)')
      if (first) {
        first.focus()
        first.select()
      }
    })
  }, [])

  const getDraft = useCallback(
    (s: BlindScriptRow): LocalScriptDraft => {
      return (
        drafts[s.id] ?? {
          questionMarks: s.question_marks_json ?? {},
          directRaw: s.see_marks_raw,
          moderation: s.moderation_marks,
          dirty: false,
        }
      )
    },
    [drafts]
  )

  const updateSubpart = (s: BlindScriptRow, qNum: number, subpart: string, rawText: string) => {
    const val = rawText.trim() === '' ? null : Number(rawText)
    if (val !== null && (Number.isNaN(val) || val < 0)) return
    const cur = getDraft(s)
    const qKey = String(qNum)
    const nextQm: QuestionMarksMap = {
      ...cur.questionMarks,
      [qKey]: { ...(cur.questionMarks[qKey] ?? {}), [subpart]: val },
    }
    setDrafts((prev) => ({ ...prev, [s.id]: { ...cur, questionMarks: nextQm, dirty: true } }))
  }

  const updateDirectOrMod = (s: BlindScriptRow, field: 'directRaw' | 'moderation', rawText: string) => {
    const val = rawText.trim() === '' ? null : Number(rawText)
    if (val !== null && (Number.isNaN(val) || val < 0)) return
    const cur = getDraft(s)
    setDrafts((prev) => ({ ...prev, [s.id]: { ...cur, [field]: val, dirty: true } }))
  }

  const clearScriptDraft = (s: BlindScriptRow) => {
    setDrafts((prev) => ({
      ...prev,
      [s.id]: { questionMarks: {}, directRaw: null, moderation: null, dirty: true },
    }))
    focusFirstMarkInput()
  }

  const saveScriptMutation = useMutation({
    mutationFn: async ({ script, advanceAfter }: { script: BlindScriptRow; advanceAfter?: boolean }) => {
      const d = getDraft(script)
      const computed = computeScriptEvaluation(activePattern, d.questionMarks, d.directRaw, d.moderation)
      if (computed.exceededQuestions.length > 0) {
        throw new Error(
          `${script.dummy_code}: Question(s) Q${computed.exceededQuestions.join(', Q')} exceed per-question max marks.`
        )
      }
      const { error } = await supabase.rpc('save_blind_script_evaluation', {
        p_institution_id: institutionId,
        p_script_id: script.id,
        p_question_marks_json: d.questionMarks,
        p_see_marks_raw: computed.totalSeeMarks,
        p_moderation_marks: d.moderation,
        p_final_see_marks: computed.finalSeeMarks,
        p_see_marks_scaled: computed.scaledMarks,
        p_evaluator_remarks: script.evaluator_remarks,
      })
      if (error) throw error
      if (viewMode === 'OSM') {
        const meta = osmScriptMetaMap.get(script.id)
        const visited = osmVisitedDraft[script.id] ?? meta?.osm_visited_pages ?? []
        const anns = osmAnnDraft[script.id] ?? meta?.osm_annotations_json ?? []
        if (osmVisitedDraft[script.id] || osmAnnDraft[script.id]) {
          await supabase.rpc('save_blind_osm_script_state', {
            p_institution_id: institutionId,
            p_script_id: script.id,
            p_visited_pages: visited,
            p_annotations_json: anns,
          })
        }
      }
      return {
        scriptId: script.id,
        dummyCode: script.dummy_code,
        finalMarks: computed.finalSeeMarks,
        scaledMarks: computed.scaledMarks,
        advanceAfter: Boolean(advanceAfter),
      }
    },
    onSuccess: ({ scriptId, dummyCode, finalMarks, scaledMarks, advanceAfter }) => {
      setErrorMsg(null)
      setNotice(
        `Saved ${dummyCode}${finalMarks !== null ? ` · Final ${finalMarks}/${activePattern.max_raw_marks} (Scaled ${scaledMarks}/${activePattern.scale_to_marks})` : ''}.`
      )
      setDrafts((prev) => {
        const next = { ...prev }
        delete next[scriptId]
        return next
      })
      queryClient.invalidateQueries({ queryKey: ['blind_eval_scripts', institutionId, activeBundle?.id] })
      queryClient.invalidateQueries({ queryKey: ['blind_eval_bundles', institutionId, cycle?.id] })

      if (advanceAfter && (viewMode === 'FOCUS' || viewMode === 'OSM')) {
        const curIdx = gradableScripts.findIndex((x) => x.id === scriptId)
        if (curIdx >= 0 && curIdx + 1 < gradableScripts.length) {
          setActiveScriptId(gradableScripts[curIdx + 1].id)
          focusFirstMarkInput()
        }
      }
    },
    onError: (err) => setErrorMsg(err instanceof Error ? err.message : 'Save failed'),
  })

  const saveAllDirtyMutation = useMutation({
    mutationFn: async () => {
      const dirtyRows = scripts.filter((s) => !s.is_malpractice && !s.is_absent && drafts[s.id]?.dirty)
      for (const s of dirtyRows) {
        const d = drafts[s.id]
        const computed = computeScriptEvaluation(activePattern, d.questionMarks, d.directRaw, d.moderation)
        if (computed.exceededQuestions.length > 0) {
          throw new Error(
            `${s.dummy_code}: Q${computed.exceededQuestions.join(', Q')} exceeds max question marks.`
          )
        }
        const { error } = await supabase.rpc('save_blind_script_evaluation', {
          p_institution_id: institutionId,
          p_script_id: s.id,
          p_question_marks_json: d.questionMarks,
          p_see_marks_raw: computed.totalSeeMarks,
          p_moderation_marks: d.moderation,
          p_final_see_marks: computed.finalSeeMarks,
          p_see_marks_scaled: computed.scaledMarks,
          p_evaluator_remarks: s.evaluator_remarks,
        })
        if (error) throw error
      }
      return dirtyRows.length
    },
    onSuccess: (cnt) => {
      setErrorMsg(null)
      setDrafts({})
      setNotice(`Saved question-wise marks for ${cnt} script(s).`)
      queryClient.invalidateQueries({ queryKey: ['blind_eval_scripts', institutionId, activeBundle?.id] })
      queryClient.invalidateQueries({ queryKey: ['blind_eval_bundles', institutionId, cycle?.id] })
    },
    onError: (err) => setErrorMsg(err instanceof Error ? err.message : 'Bulk save failed'),
  })

  const updateBundlePatternMutation = useMutation({
    mutationFn: async ({
      pattern,
      evaluatorName,
    }: {
      pattern?: EvaluationPatternConfig
      evaluatorName?: string
    }) => {
      if (!activeBundle) return
      const { error } = await supabase.rpc('update_blind_bundle_meta', {
        p_institution_id: institutionId,
        p_bundle_id: activeBundle.id,
        p_evaluator_name: evaluatorName ?? null,
        p_pattern_code: pattern?.code ?? null,
        p_pattern_config: pattern ?? null,
        p_see_max_marks: pattern?.max_raw_marks ?? null,
        p_see_scale_to: pattern?.scale_to_marks ?? null,
      })
      if (error) throw error
    },
    onSuccess: () => {
      setErrorMsg(null)
      setNotice('Updated bundle evaluation pattern / evaluator metadata.')
      queryClient.invalidateQueries({ queryKey: ['blind_eval_bundles', institutionId, cycle?.id] })
      queryClient.invalidateQueries({ queryKey: ['exam_script_bundles', institutionId, cycle?.id] })
    },
    onError: (err) => setErrorMsg(err instanceof Error ? err.message : 'Pattern update failed'),
  })

  const saveCustomPatternMutation = useMutation({
    mutationFn: async (payload: EvaluationPatternConfig) => {
      if (!payload.code || !payload.name) throw new Error('Pattern code and label are required.')
      const { error } = await supabase.from('exam_evaluation_patterns').upsert(
        {
          institution_id: institutionId,
          ...payload,
          created_by: session?.user.id ?? null,
          updated_by: session?.user.id ?? null,
        },
        { onConflict: 'institution_id,code' }
      )
      if (error) throw error
      return payload
    },
    onSuccess: (created) => {
      setShowCustomModal(false)
      setNotice(`Saved custom evaluation pattern "${created.name}".`)
      queryClient.invalidateQueries({ queryKey: ['exam_evaluation_patterns', institutionId] })
      if (activeBundle && !isBundleLocked) {
        updateBundlePatternMutation.mutate({ pattern: created })
      }
    },
    onError: (err) => setErrorMsg(err instanceof Error ? err.message : 'Failed to save custom pattern'),
  })

  const selectScriptByIndex = useCallback(
    (nextIdx: number) => {
      if (nextIdx < 0 || nextIdx >= gradableScripts.length) return
      setActiveScriptId(gradableScripts[nextIdx].id)
      if (viewMode === 'FOCUS') focusFirstMarkInput()
    },
    [gradableScripts, viewMode, focusFirstMarkInput]
  )

  const handleSaveAndAdvance = useCallback(() => {
    if (!activeScript || isBundleLocked || saveScriptMutation.isPending) return
    const d = getDraft(activeScript)
    if (d.dirty) {
      saveScriptMutation.mutate({ script: activeScript, advanceAfter: true })
    } else if (activeScriptIndex + 1 < gradableScripts.length) {
      selectScriptByIndex(activeScriptIndex + 1)
    }
  }, [
    activeScript,
    isBundleLocked,
    saveScriptMutation,
    getDraft,
    activeScriptIndex,
    gradableScripts.length,
    selectScriptByIndex,
  ])

  useEffect(() => {
    if (!activeBundle || showCustomModal) return
    const onGlobalKeyDown = (e: globalThis.KeyboardEvent) => {
      if (e.altKey && (e.key === 'f' || e.key === 'F')) {
        e.preventDefault()
        setIsFullscreen((v) => !v)
        return
      }
      if (e.key === 'Escape' && isFullscreen) {
        e.preventDefault()
        setIsFullscreen(false)
        return
      }
      if ((e.ctrlKey || e.metaKey) && (e.key === 'Enter' || e.key.toLowerCase() === 's')) {
        e.preventDefault()
        if (isBundleLocked) return
        if (viewMode === 'FOCUS') {
          handleSaveAndAdvance()
        } else {
          const hasDirty = Object.values(drafts).some((d) => d.dirty)
          if (hasDirty && !saveAllDirtyMutation.isPending) saveAllDirtyMutation.mutate()
        }
        return
      }
      if (viewMode === 'FOCUS' && e.altKey && e.key === 'ArrowDown') {
        e.preventDefault()
        selectScriptByIndex(activeScriptIndex + 1)
        return
      }
      if (viewMode === 'FOCUS' && e.altKey && e.key === 'ArrowUp') {
        e.preventDefault()
        selectScriptByIndex(activeScriptIndex - 1)
      }
    }
    window.addEventListener('keydown', onGlobalKeyDown)
    return () => window.removeEventListener('keydown', onGlobalKeyDown)
  }, [
    activeBundle,
    showCustomModal,
    isFullscreen,
    isBundleLocked,
    viewMode,
    drafts,
    activeScriptIndex,
    handleSaveAndAdvance,
    selectScriptByIndex,
    saveAllDirtyMutation,
  ])

  const handleFocusInputKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if ((e.key === 'ArrowUp' || e.key === 'ArrowDown') && !e.altKey) {
      e.preventDefault()
      return
    }
    const root = focusWorkspaceRef.current
    if (!root) return

    if (e.key === 'PageDown' || (e.altKey && e.key === 'ArrowRight')) {
      e.preventDefault()
      const curGroup = Number(e.currentTarget.dataset.evalGroup ?? -1)
      const allInputs = Array.from(
        root.querySelectorAll<HTMLInputElement>('input[data-eval-input="true"]:not(:disabled)')
      )
      const nextTarget = allInputs.find((inp) => Number(inp.dataset.evalGroup ?? -1) > curGroup)
      if (nextTarget) {
        nextTarget.focus()
        nextTarget.select()
      }
      return
    }

    if (e.key === 'PageUp' || (e.altKey && e.key === 'ArrowLeft')) {
      e.preventDefault()
      const curGroup = Number(e.currentTarget.dataset.evalGroup ?? -1)
      const allInputs = Array.from(
        root.querySelectorAll<HTMLInputElement>('input[data-eval-input="true"]:not(:disabled)')
      )
      const prevGroups = allInputs.filter((inp) => Number(inp.dataset.evalGroup ?? -1) < curGroup)
      if (prevGroups.length > 0) {
        const targetGroup = Number(prevGroups[prevGroups.length - 1].dataset.evalGroup ?? -1)
        const firstInGroup = prevGroups.find((inp) => Number(inp.dataset.evalGroup ?? -1) === targetGroup)
        if (firstInGroup) {
          firstInGroup.focus()
          firstInGroup.select()
        }
      }
      return
    }

    if (e.key === 'Enter' && !e.ctrlKey && !e.metaKey) {
      e.preventDefault()
      const allInputs = Array.from(
        root.querySelectorAll<HTMLInputElement>('input[data-eval-input="true"]:not(:disabled)')
      )
      const curIdx = allInputs.indexOf(e.currentTarget)
      if (curIdx === -1) return
      if (e.shiftKey) {
        if (curIdx > 0) {
          allInputs[curIdx - 1].focus()
          allInputs[curIdx - 1].select()
        }
      } else if (curIdx + 1 < allInputs.length) {
        allInputs[curIdx + 1].focus()
        allInputs[curIdx + 1].select()
      } else {
        handleSaveAndAdvance()
      }
    }
  }

  const handleGridInputKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if ((e.key === 'ArrowUp' || e.key === 'ArrowDown') && !e.altKey) {
      e.preventDefault()
      return
    }
    if (e.key === 'Enter' && !e.ctrlKey && !e.metaKey) {
      e.preventDefault()
      const root = gridTableRef.current
      if (!root) return
      const allInputs = Array.from(
        root.querySelectorAll<HTMLInputElement>('input[data-grid-input="true"]:not(:disabled)')
      )
      const curIdx = allInputs.indexOf(e.currentTarget)
      if (curIdx === -1) return
      const nextIdx = e.shiftKey ? curIdx - 1 : curIdx + 1
      if (nextIdx >= 0 && nextIdx < allInputs.length) {
        allInputs[nextIdx].focus()
        allInputs[nextIdx].select()
      }
    }
  }

  const handleImportXlsx = async (file: File) => {
    if (!activeBundle || isBundleLocked) return
    setErrorMsg(null)
    try {
      const parsed = await parseEvaluationWorkbookFile(file, activePattern)
      const byDummy = new Map(scripts.map((s) => [s.dummy_code.trim().toUpperCase(), s]))
      let saved = 0
      let skippedMpc = 0

      for (const row of parsed.rows) {
        const target = byDummy.get(row.dummyCode)
        if (!target) continue
        if (target.is_malpractice || target.is_absent) {
          skippedMpc += 1
          continue
        }
        const { error } = await supabase.rpc('save_blind_script_evaluation', {
          p_institution_id: institutionId,
          p_script_id: target.id,
          p_question_marks_json: row.questionMarks,
          p_see_marks_raw: row.seeMarksRaw,
          p_moderation_marks: row.moderationMarks,
          p_final_see_marks: row.finalSeeMarks,
          p_see_marks_scaled: row.scaledMarks,
          p_evaluator_remarks: target.evaluator_remarks,
        })
        if (!error) saved += 1
      }

      if (parsed.evaluatorName && parsed.evaluatorName !== activeBundle.evaluator_name) {
        await supabase.rpc('update_blind_bundle_meta', {
          p_institution_id: institutionId,
          p_bundle_id: activeBundle.id,
          p_evaluator_name: parsed.evaluatorName,
        })
      }

      setDrafts({})
      setNotice(
        `Imported question-wise marks for ${saved} script(s) into ${activeBundle.bundle_code}` +
          (skippedMpc > 0 ? ` (${skippedMpc} MPC/Absent script(s) skipped)` : '') +
          (parsed.evaluatorName ? ` · Evaluator: ${parsed.evaluatorName}` : '') +
          '.'
      )
      queryClient.invalidateQueries({ queryKey: ['blind_eval_scripts', institutionId, activeBundle.id] })
      queryClient.invalidateQueries({ queryKey: ['blind_eval_bundles', institutionId, cycle?.id] })
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Workbook import failed')
    }
  }

  const printSignedEvaluationStatement = async () => {
    if (!cycle || !activeBundle) return
    const branding = await fetchInstitutionBranding(institutionId, institutionName)
    const sigs = await signPrivateAssets([branding.coe_signature_path])
    const coeSigUrl = branding.coe_signature_path ? sigs.get(branding.coe_signature_path) : null
    const evalName = evaluatorNameInput.trim() || activeBundle.evaluator_name || '________________________'

    const rowsHtml = gradableScripts
      .map((s, idx) => {
        const d = getDraft(s)
        const c = computeScriptEvaluation(activePattern, d.questionMarks, d.directRaw, d.moderation)
        const finalVal = c.finalSeeMarks ?? s.final_see_marks ?? s.see_marks_raw
        return `<tr>
          <td style="text-align:center">${idx + 1}</td>
          <td style="font-family:monospace;font-weight:700">${escapeHtml(s.dummy_code)}</td>
          <td style="text-align:center;font-weight:700">${finalVal !== null ? finalVal : ''}</td>
          <td>${escapeHtml(marksToDigitWords(finalVal))}</td>
        </tr>`
      })
      .join('')

    openBrandedPrintWindow({
      title: `${activeBundle.bundle_code}_Signed_Marks_Statement`,
      landscape: false,
      branding,
      watermarkMode: 'fixed',
      bodyHtml: `
        ${renderWatermarkHtml(branding, 'per-page')}
        ${renderBrandedHeaderHtml(
          branding,
          `SEE EVALUATION MARKS STATEMENT (${cycle.name})`,
          `Course: ${activeBundle.effective_course_code} — ${activeBundle.course_title} | Bundle: ${activeBundle.bundle_code} | Pattern: ${activePattern.name}`
        )}
        <table>
          <thead>
            <tr>
              <th style="width:45px;text-align:center">Sl. No.</th>
              <th style="width:180px">Answer Booklet Code</th>
              <th style="width:140px;text-align:center">SEE Marks in Figures (${activePattern.max_raw_marks})</th>
              <th>SEE Marks in Words</th>
            </tr>
          </thead>
          <tbody>${rowsHtml}</tbody>
        </table>
        <div class="signatures" style="margin-top:34px">
          ${renderSignatureBlockHtml(`Evaluator: ${evalName}`, null)}
          ${renderSignatureBlockHtml('Chief Valuator / Moderator', null)}
          ${renderSignatureBlockHtml('Controller of Examinations (COE)', coeSigUrl)}
        </div>
      `,
    })
  }

  const dirtyCount = Object.values(drafts).filter((d) => d.dirty).length
  const isDirectOmr = activePattern.rule_type === 'DIRECT_OMR' || activePattern.total_questions === 0
  const subparts = activePattern.subparts.length > 0 ? activePattern.subparts : ['total']

  const completedCount = useMemo(
    () => gradableScripts.filter((s) => s.final_see_marks !== null || s.see_marks_raw !== null).length,
    [gradableScripts]
  )

  const orPairs = useMemo<Array<[number, number]>>(() => {
    if (activePattern.rule_type !== 'PAIRED_OR') return []
    if (activePattern.or_pairs.length > 0) return activePattern.or_pairs
    return Array.from({ length: Math.floor(activePattern.total_questions / 2) }, (_, idx) => [
      idx * 2 + 1,
      idx * 2 + 2,
    ])
  }, [activePattern])

  if (!cycle) {
    return (
      <div className="rounded-lg border border-amber-200 bg-amber-50 p-6 text-center text-sm text-amber-800">
        Select an Exam Cycle to open the Blind Evaluation Marks-Entry Desk.
      </div>
    )
  }

  const activeDraft = activeScript ? getDraft(activeScript) : null
  const activeComputed =
    activeScript && activeDraft
      ? computeScriptEvaluation(
          activePattern,
          activeDraft.questionMarks,
          activeDraft.directRaw,
          activeDraft.moderation
        )
      : null

  return (
    <div
      className={cn(
        'space-y-4',
        isFullscreen && 'fixed inset-0 z-40 bg-slate-50 overflow-y-auto p-4 md:p-6'
      )}
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold text-slate-900 flex items-center gap-2">
            <ShieldCheck className="h-4 w-4 text-emerald-600" />
            Blind Evaluation Marks-Entry Desk — {cycle.code}
          </h2>
          <p className="text-xs text-slate-500">
            Dedicated COE lab marks-entry portal fed from Locked Form A bundles. Student USNs and names are strictly
            masked; Absent scripts are excluded and Malpractice (MPC) scripts are isolated.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded-md border border-slate-300 bg-white p-0.5 text-xs">
            <button
              type="button"
              onClick={() => {
                setViewMode('FOCUS')
                focusFirstMarkInput()
              }}
              className={cn(
                'inline-flex items-center gap-1.5 rounded px-2.5 py-1 font-semibold transition',
                viewMode === 'FOCUS' ? 'bg-indigo-600 text-white' : 'text-slate-600 hover:text-slate-900'
              )}
            >
              <LayoutGrid className="h-3.5 w-3.5" />
              Focus Card
            </button>
            <button
              type="button"
              onClick={() => setViewMode('GRID')}
              className={cn(
                'inline-flex items-center gap-1.5 rounded px-2.5 py-1 font-semibold transition',
                viewMode === 'GRID' ? 'bg-indigo-600 text-white' : 'text-slate-600 hover:text-slate-900'
              )}
            >
              <Table2 className="h-3.5 w-3.5" />
              Full Grid
            </button>
            <button
              type="button"
              onClick={() => setViewMode('OSM')}
              className={cn(
                'inline-flex items-center gap-1.5 rounded px-2.5 py-1 font-semibold transition',
                viewMode === 'OSM' ? 'bg-indigo-600 text-white' : 'text-slate-600 hover:text-slate-900'
              )}
            >
              <ScanEye className="h-3.5 w-3.5" />
              Digital OSM
            </button>
          </div>

          <button
            type="button"
            onClick={() => setIsFullscreen((v) => !v)}
            title="Toggle Lab Fullscreen Mode (Alt+F)"
            className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
          >
            {isFullscreen ? <Minimize2 className="h-3.5 w-3.5" /> : <Maximize2 className="h-3.5 w-3.5" />}
            {isFullscreen ? 'Exit Fullscreen' : 'Fullscreen'}
          </button>

          {dirtyCount > 0 && !isBundleLocked && (
            <button
              type="button"
              disabled={saveAllDirtyMutation.isPending}
              onClick={() => saveAllDirtyMutation.mutate()}
              className="inline-flex items-center gap-1.5 rounded-md bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-40"
            >
              <Save className="h-3.5 w-3.5" />
              {saveAllDirtyMutation.isPending ? 'Saving...' : `Save All (${dirtyCount})`}
            </button>
          )}
        </div>
      </div>

      {notice && (
        <div className="flex items-center justify-between gap-2 rounded-md bg-emerald-50 border border-emerald-200 px-3 py-2 text-xs text-emerald-800">
          <span className="flex items-center gap-2">
            <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
            {notice}
          </span>
          <button type="button" onClick={() => setNotice(null)} className="text-emerald-600 hover:text-emerald-800">
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}
      {errorMsg && (
        <div className="flex items-center justify-between gap-2 rounded-md bg-red-50 border border-red-200 px-3 py-2 text-xs text-red-700">
          <span className="flex items-center gap-2">
            <AlertTriangle className="h-4 w-4 shrink-0 text-red-600" />
            {errorMsg}
          </span>
          <button type="button" onClick={() => setErrorMsg(null)} className="text-red-500 hover:text-red-700">
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {loadingBundles ? (
        <div className="py-10 text-center text-xs text-slate-500">Loading blind evaluation bundles...</div>
      ) : bundles.length === 0 ? (
        <div className="rounded-lg border border-amber-200 bg-amber-50 p-6 text-center text-sm text-amber-800">
          No bundles available for <strong>{cycle.code}</strong> yet. Lock Form A in{' '}
          <strong>A/B Forms &amp; QPDS</strong> and generate bundles in <strong>Bundles &amp; Decoding</strong> first.
        </div>
      ) : activeBundle ? (
        <>
          <div className="rounded-lg border border-slate-200 bg-white p-3.5 space-y-3">
            <div className="grid grid-cols-1 md:grid-cols-12 gap-3 text-xs">
              <div className="md:col-span-4">
                <label className="block font-semibold text-slate-700 mb-1">Active Bundle (Blind)</label>
                <OpenBookSelect
                  value={activeBundle.id}
                  onChange={(nextId) => {
                    if (!nextId) return
                    const next = bundles.find((b) => b.id === nextId)
                    setSelectedBundleId(nextId)
                    setEvaluatorNameInput(next?.evaluator_name ?? '')
                    setDrafts({})
                  }}
                  options={bundleFolderOptions}
                  allowClear={false}
                  searchPlaceholder="Search course code, title, bundle ID..."
                />
              </div>

              <div className="md:col-span-5">
                <label className="block font-semibold text-slate-700 mb-1 flex items-center justify-between">
                  <span className="inline-flex items-center gap-1">
                    <SlidersHorizontal className="h-3 w-3 text-indigo-600" />
                    QP Evaluation Pattern
                  </span>
                  {canConfigurePatterns && (
                    <button
                      type="button"
                      onClick={() => setShowCustomModal(true)}
                      className="text-[11px] font-semibold text-indigo-600 hover:underline inline-flex items-center gap-0.5"
                    >
                      <Plus className="h-3 w-3" /> Custom Pattern
                    </button>
                  )}
                </label>
                <OpenBookSelect
                  disabled={isBundleLocked}
                  value={activePattern.code}
                  onChange={(code) => {
                    const picked = allPatterns.find((p) => p.code === code)
                    if (picked) updateBundlePatternMutation.mutate({ pattern: picked })
                  }}
                  options={buildEvaluationPatternFolderOptions(allPatterns)}
                  allowClear={false}
                  searchPlaceholder="Search QP pattern..."
                />
              </div>

              <div className="md:col-span-3">
                <label className="block font-semibold text-slate-700 mb-1">Evaluator Name</label>
                <div className="flex gap-1">
                  <input
                    type="text"
                    disabled={isBundleLocked}
                    placeholder="Evaluator Name"
                    value={evaluatorNameInput}
                    onChange={(e) => setEvaluatorNameInput(e.target.value)}
                    className="flex-1 rounded-md border border-slate-300 px-2 py-1.5 disabled:bg-slate-100"
                  />
                  <button
                    type="button"
                    disabled={isBundleLocked}
                    onClick={() =>
                      updateBundlePatternMutation.mutate({
                        evaluatorName: evaluatorNameInput.trim(),
                      })
                    }
                    className="rounded-md bg-slate-900 px-2.5 py-1.5 font-medium text-white hover:bg-slate-800 disabled:opacity-40"
                  >
                    Save
                  </button>
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-200 text-xs">
              <div className="flex flex-wrap items-center gap-2">
                <span className="rounded bg-slate-100 px-2 py-1 font-mono font-semibold text-slate-800">
                  {activeBundle.effective_course_code} · {activeBundle.program_code} ({activeBundle.program_level})
                </span>
                {activeBundle.locked_from_form_a && (
                  <span className="inline-flex items-center gap-1 rounded bg-emerald-50 border border-emerald-200 px-2 py-1 font-semibold text-emerald-700">
                    <Lock className="h-3 w-3" /> Locked Form A Verified
                  </span>
                )}
                {mpcScripts.length > 0 && (
                  <span className="rounded bg-amber-50 border border-amber-300 px-2 py-1 font-semibold text-amber-800">
                    {mpcScripts.length} MPC Script(s) Isolated
                  </span>
                )}
                <button
                  type="button"
                  onClick={() => setShowShortcuts((v) => !v)}
                  className="inline-flex items-center gap-1 rounded border border-slate-200 bg-slate-50 px-2 py-1 text-[11px] font-medium text-slate-600 hover:bg-slate-100"
                >
                  <Keyboard className="h-3 w-3 text-indigo-600" />
                  {showShortcuts ? 'Hide Shortcuts' : 'Shortcuts'}
                </button>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() =>
                    exportBundleEvaluationWorkbook({
                      institutionId,
                      institutionName,
                      programCode: activeBundle.program_code,
                      cycleName: cycle.name,
                      bundleCode: activeBundle.bundle_code,
                      courseCode: activeBundle.effective_course_code,
                      courseTitle: activeBundle.course_title,
                      evaluatorName: evaluatorNameInput.trim() || activeBundle.evaluator_name || '',
                      pattern: activePattern,
                      scripts,
                    })
                  }
                  className="inline-flex items-center gap-1.5 rounded-md border border-emerald-300 bg-emerald-50 px-2.5 py-1.5 font-medium text-emerald-900 hover:bg-emerald-100"
                >
                  <Download className="h-3.5 w-3.5" />
                  Export .xlsx
                </button>

                <input
                  ref={xlsxInputRef}
                  type="file"
                  accept=".xlsx,.xls,.csv"
                  className="hidden"
                  onChange={(e) => {
                    const f = e.target.files?.[0]
                    if (f) handleImportXlsx(f)
                    e.target.value = ''
                  }}
                />
                {isDirectOmr && !isBundleLocked && (
                  <button
                    type="button"
                    onClick={() => setShowOmrScorer((v) => !v)}
                    className={cn(
                      'inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1.5 font-semibold transition',
                      showOmrScorer
                        ? 'border-violet-600 bg-violet-700 text-white'
                        : 'border-violet-300 bg-violet-50 text-violet-900 hover:bg-violet-100'
                    )}
                  >
                    <Sparkles className="h-3.5 w-3.5" />
                    {showOmrScorer ? 'Hide OMR A–D Scorer' : 'OMR A–D Auto-Score'}
                  </button>
                )}

                <button
                  type="button"
                  disabled={isBundleLocked}
                  onClick={() => xlsxInputRef.current?.click()}
                  className="inline-flex items-center gap-1.5 rounded-md border border-indigo-300 bg-indigo-50 px-2.5 py-1.5 font-medium text-indigo-900 hover:bg-indigo-100 disabled:opacity-40"
                >
                  <Upload className="h-3.5 w-3.5" />
                  Import Filled .xlsx
                </button>

                <button
                  type="button"
                  onClick={printSignedEvaluationStatement}
                  className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-2.5 py-1.5 font-medium text-slate-700 hover:bg-slate-50"
                >
                  <Printer className="h-3.5 w-3.5" />
                  Print Statement
                </button>
              </div>
            </div>

            {showShortcuts && (
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 rounded-md bg-slate-50 border border-slate-200 px-3 py-2 text-[11px] text-slate-600">
                <span className="font-semibold text-slate-800 inline-flex items-center gap-1">
                  <Keyboard className="h-3.5 w-3.5 text-indigo-600" /> Keyboard Flow:
                </span>
                <span>
                  <kbd className="rounded bg-white border border-slate-300 px-1.5 py-0.5 font-mono text-[10px]">Enter</kbd>{' '}
                  Next Box (<kbd className="rounded bg-white border border-slate-300 px-1 py-0.5 font-mono text-[10px]">Shift+Enter</kbd> Prev)
                </span>
                {viewMode === 'FOCUS' && !isDirectOmr && (
                  <span>
                    <kbd className="rounded bg-white border border-slate-300 px-1.5 py-0.5 font-mono text-[10px]">PgDn</kbd> /{' '}
                    <kbd className="rounded bg-white border border-slate-300 px-1.5 py-0.5 font-mono text-[10px]">Alt+→</kbd> Skip to Next Module
                  </span>
                )}
                <span>
                  <kbd className="rounded bg-white border border-slate-300 px-1.5 py-0.5 font-mono text-[10px]">Ctrl+Enter</kbd> Save &amp; Next Script
                </span>
                {viewMode === 'FOCUS' && (
                  <span>
                    <kbd className="rounded bg-white border border-slate-300 px-1.5 py-0.5 font-mono text-[10px]">Alt+↑/↓</kbd> Prev / Next Script
                  </span>
                )}
                <span>
                  <kbd className="rounded bg-white border border-slate-300 px-1.5 py-0.5 font-mono text-[10px]">Alt+F</kbd> Fullscreen
                </span>
              </div>
            )}
          </div>

          {isDirectOmr && showOmrScorer && (
            <OmrEvaluatorPanel
              mode="BLIND_BUNDLE"
              institutionId={institutionId}
              cycle={cycle}
              activeBundle={activeBundle}
              gradableScripts={gradableScripts}
              isBundleLocked={isBundleLocked}
              onApplyToBundleDrafts={(entries) => {
                setDrafts((prev) => {
                  const next = { ...prev }
                  for (const e of entries) {
                    const sc = gradableScripts.find((s) => s.id === e.scriptId)
                    if (!sc) continue
                    const cur = prev[sc.id] ?? getDraft(sc)
                    next[sc.id] = {
                      ...cur,
                      directRaw: Math.min(activePattern.max_raw_marks, Math.max(0, e.rawMarks)),
                      dirty: true,
                    }
                  }
                  return next
                })
                setNotice(
                  `Auto-scored ${entries.length} blind OMR script(s) using JIT Version A/B/C/D keys. Click "Save All" to persist.`
                )
              }}
            />
          )}

          {viewMode === 'FOCUS' ? (
            loadingScripts ? (
              <div className="rounded-lg border border-slate-200 bg-white py-12 text-center text-xs text-slate-500">
                Loading blind scripts...
              </div>
            ) : !activeScript || !activeDraft || !activeComputed ? (
              <div className="rounded-lg border border-slate-200 bg-white py-12 text-center text-xs text-slate-500">
                No gradable scripts found in this bundle.
              </div>
            ) : (
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
                <EvalScriptQueue
                  gradableScripts={gradableScripts}
                  activeScriptId={activeScript.id}
                  completedCount={completedCount}
                  activePattern={activePattern}
                  drafts={drafts}
                  getDraft={getDraft}
                  onSelectScript={selectScriptByIndex}
                />
                <EvalFocusCard
                  focusWorkspaceRef={focusWorkspaceRef}
                  activeScript={activeScript}
                  activeScriptIndex={activeScriptIndex}
                  totalGradable={gradableScripts.length}
                  activePattern={activePattern}
                  activeDraft={activeDraft}
                  activeComputed={activeComputed}
                  isDirectOmr={isDirectOmr}
                  subparts={subparts}
                  orPairs={orPairs}
                  isBundleLocked={isBundleLocked}
                  isSaving={saveScriptMutation.isPending}
                  onClearScript={clearScriptDraft}
                  onSelectScript={selectScriptByIndex}
                  onInputKeyDown={handleFocusInputKeyDown}
                  onUpdateSubpart={updateSubpart}
                  onUpdateDirectOrMod={updateDirectOrMod}
                  onSaveOnly={() => saveScriptMutation.mutate({ script: activeScript, advanceAfter: false })}
                  onSaveAndAdvance={handleSaveAndAdvance}
                />
              </div>
            )
          ) : viewMode === 'OSM' ? (
            loadingScripts ? (
              <div className="rounded-lg border border-slate-200 bg-white py-12 text-center text-xs text-slate-500">
                Loading blind scripts for Digital OSM...
              </div>
            ) : !activeScript || !activeDraft || !activeComputed ? (
              <div className="rounded-lg border border-slate-200 bg-white py-12 text-center text-xs text-slate-500">
                No gradable scripts found in this bundle.
              </div>
            ) : (
              <div className="space-y-3">
                {/* Compact Horizontal Blind Script Strip */}
                <div className="rounded-lg border border-slate-200 bg-white px-3 py-2 flex items-center gap-1.5 overflow-x-auto">
                  <span className="text-[11px] font-bold text-slate-600 shrink-0 mr-1">
                    Scripts ({completedCount}/{gradableScripts.length}):
                  </span>
                  {gradableScripts.map((s, idx) => {
                    const isCur = s.id === activeScript.id
                    const hasSaved = s.final_see_marks !== null || s.see_marks_raw !== null
                    const sMeta = osmScriptMetaMap.get(s.id)
                    const isIndexed = Boolean(sMeta?.scan_page_start && sMeta?.scan_page_end)
                    return (
                      <button
                        key={s.id}
                        type="button"
                        onClick={() => {
                          if (activeScript && (osmVisitedDraft[activeScript.id] || osmAnnDraft[activeScript.id]) && !isBundleLocked) {
                            const curMeta = osmScriptMetaMap.get(activeScript.id)
                            saveOsmStateMutation.mutate({
                              scriptId: activeScript.id,
                              visited: osmVisitedDraft[activeScript.id] ?? curMeta?.osm_visited_pages ?? [],
                              annotations: osmAnnDraft[activeScript.id] ?? curMeta?.osm_annotations_json ?? [],
                            })
                          }
                          selectScriptByIndex(idx)
                        }}
                        className={cn(
                          'shrink-0 rounded-md px-2.5 py-1 text-[11px] font-mono font-semibold border transition',
                          isCur
                            ? 'bg-indigo-600 text-white border-indigo-600'
                            : hasSaved
                              ? 'bg-emerald-50 text-emerald-800 border-emerald-200 hover:bg-emerald-100'
                              : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                        )}
                      >
                        {s.dummy_code}
                        {isIndexed ? ' · PDF' : ''}
                      </button>
                    )
                  })}
                </div>

                {/* Split-Screen Digital OSM: Left Blind Booklet Viewer + Right Existing Question Rubric */}
                <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
                  <OsmPdfViewer
                    bundleCode={activeBundle.bundle_code}
                    courseCode={activeBundle.effective_course_code}
                    osmMeta={osmBundleMeta}
                    osmMetaError={
                      osmBundleQueryError
                        ? 'Run supabase/migrations/0071_digital_osm_scan_index.sql in Supabase SQL Editor to enable Digital OSM indexing.'
                        : null
                    }
                    activeScriptMeta={osmScriptMetaMap.get(activeScript.id) ?? null}
                    activeDummyCode={activeScript.dummy_code}
                    isBundleLocked={isBundleLocked}
                    sourceAdapter={osmSourceAdapter}
                    onChangeSourceAdapter={setOsmSourceAdapter}
                    visitedPages={
                      osmVisitedDraft[activeScript.id] ??
                      osmScriptMetaMap.get(activeScript.id)?.osm_visited_pages ??
                      []
                    }
                    annotations={
                      osmAnnDraft[activeScript.id] ??
                      osmScriptMetaMap.get(activeScript.id)?.osm_annotations_json ??
                      []
                    }
                    onVisitPage={(relPage) => {
                      const prevList =
                        osmVisitedDraft[activeScript.id] ??
                        osmScriptMetaMap.get(activeScript.id)?.osm_visited_pages ??
                        []
                      if (!prevList.includes(relPage)) {
                        setOsmVisitedDraft((prev) => ({
                          ...prev,
                          [activeScript.id]: [...prevList, relPage].sort((a, b) => a - b),
                        }))
                      }
                    }}
                    onUpdateAnnotations={(nextAnns) => {
                      setOsmAnnDraft((prev) => ({ ...prev, [activeScript.id]: nextAnns }))
                    }}
                  />

                  <EvalFocusCard
                    containerClassName="lg:col-span-5"
                    focusWorkspaceRef={focusWorkspaceRef}
                    activeScript={activeScript}
                    activeScriptIndex={activeScriptIndex}
                    totalGradable={gradableScripts.length}
                    activePattern={activePattern}
                    activeDraft={activeDraft}
                    activeComputed={activeComputed}
                    isDirectOmr={isDirectOmr}
                    subparts={subparts}
                    orPairs={orPairs}
                    isBundleLocked={isBundleLocked}
                    isSaving={saveScriptMutation.isPending}
                    onClearScript={clearScriptDraft}
                    onSelectScript={selectScriptByIndex}
                    onInputKeyDown={handleFocusInputKeyDown}
                    onUpdateSubpart={updateSubpart}
                    onUpdateDirectOrMod={updateDirectOrMod}
                    onSaveOnly={() => saveScriptMutation.mutate({ script: activeScript, advanceAfter: false })}
                    onSaveAndAdvance={handleSaveAndAdvance}
                  />
                </div>
              </div>
            )
          ) : (
            <EvalFullGrid
              gridTableRef={gridTableRef}
              loadingScripts={loadingScripts}
              gradableScripts={gradableScripts}
              activePattern={activePattern}
              isDirectOmr={isDirectOmr}
              subparts={subparts}
              isBundleLocked={isBundleLocked}
              isSaving={saveScriptMutation.isPending}
              getDraft={getDraft}
              onOpenFocusScript={(id) => {
                setActiveScriptId(id)
                setViewMode('FOCUS')
                focusFirstMarkInput()
              }}
              onInputKeyDown={handleGridInputKeyDown}
              onUpdateSubpart={updateSubpart}
              onUpdateDirectOrMod={updateDirectOrMod}
              onSaveScript={(s) => saveScriptMutation.mutate({ script: s, advanceAfter: false })}
            />
          )}

          {mpcScripts.length > 0 && (
            <div className="rounded-lg border border-amber-300 bg-amber-50/70 p-3.5 space-y-2">
              <p className="text-xs font-bold text-amber-900 flex items-center gap-1.5">
                <AlertTriangle className="h-4 w-4 text-amber-700" />
                Isolated Malpractice (MPC) Scripts ({mpcScripts.length}) — Blocked from Evaluation
              </p>
              <div className="flex flex-wrap gap-2">
                {mpcScripts.map((m) => (
                  <span
                    key={m.id}
                    className="rounded-md bg-white border border-amber-300 px-2.5 py-1 text-xs font-mono font-semibold text-amber-900"
                  >
                    {m.dummy_code} · MPC / WITHHELD
                  </span>
                ))}
              </div>
            </div>
          )}
        </>
      ) : null}

      {showCustomModal && (
        <CustomPatternModal
          isSaving={saveCustomPatternMutation.isPending}
          onClose={() => setShowCustomModal(false)}
          onSave={(payload) => saveCustomPatternMutation.mutate(payload)}
        />
      )}
    </div>
  )
}
